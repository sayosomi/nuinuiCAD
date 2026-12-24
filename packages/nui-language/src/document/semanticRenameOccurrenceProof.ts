import type { CompiledDslDocument } from "../dsl/dslDocument";
import {
  createDslSemanticOccurrenceIndex, dslSemanticIdentityKey, semanticIdentityForModuleTarget, type DslSemanticOccurrence, type DslSemanticOccurrenceIndex
} from "../dsl/dslSemanticOccurrenceIndex";
import { moduleExportShorthandSlotAt, moduleShorthandParameterTargetAt } from "../dsl/moduleSemanticEditor";
import { exactRenameEditsMatchSource, type ExactRenameEdit } from "./typedRenameSplice";
import { authoredLogicalStatementIndexForRange } from "../dsl/sourceOwnership";
import { extractOperandLookupIndex } from "../dsl/extractSemantic";
import { readDslReferencePathSegments } from "../dsl/dslReferenceTokens";
import { resolveSourceLexicalPath, resolveSourceLexicalPathSegments, sourceNamespaceForKind, type SourceLexicalDeclaration, type ResolveSourceLexicalPathOptions } from "../dsl/sourceLexicalNamespaceIndex";

export type RenameQualification = { from: number; to: number; declarationStatementId: string };
type ProjectedOccurrence = { from: number; to: number; kind: string; identity: string };

/** Exact identity of one lexical declaration, witnessed by its authored token
 * in the same canonical occurrence index used by every Source operation. */
export const lexicalDeclarationOccurrence = (
  declaration: SourceLexicalDeclaration, index: DslSemanticOccurrenceIndex,
  byRange?: ReadonlyMap<string,readonly DslSemanticOccurrence[]>
): DslSemanticOccurrence | null => {
  const spans=declaration.statement.namePhysicalSpan?.segments;
  if(spans?.length!==1)return null;
  const [span]=spans;
  const candidates=byRange?.get(`${span!.from}:${span!.to}`)??(!byRange?index.occurrences:[]);
  const matches=candidates.filter(item=>item.kind==="declaration"&&item.from===span!.from&&item.to===span!.to);
  return matches.length===1?matches[0]!:null;
};
export const lexicalQualificationUseIndex = (compiled: CompiledDslDocument, range:{from:number;to:number}) => {
  const source={normalizedSource:compiled.spans.sourceMap.source,sourceRevision:compiled.spans.sourceMap.sourceRevision};
  const statementIndex=authoredLogicalStatementIndexForRange(source,compiled,range);
  return statementIndex===null?null:extractOperandLookupIndex(compiled.statements,statementIndex);
};

export const lexicalQualificationOptions=(declaration:SourceLexicalDeclaration):ResolveSourceLexicalPathOptions=>{
  const namespace=sourceNamespaceForKind(declaration.kind);
  return {authoredRolePath:true,...(namespace==="ordinary"?{}:{terminalNamespace:namespace})};
};

const qualificationProjection = (
  before:CompiledDslDocument, after:CompiledDslDocument, beforeIndex:DslSemanticOccurrenceIndex, afterIndex:DslSemanticOccurrenceIndex,
  overlaps:readonly DslSemanticOccurrence[], edit:ExactRenameEdit, witness:RenameQualification, start:number
): ProjectedOccurrence[] | null => {
  if(before.spans.sourceMap.source.slice(edit.from-2,edit.from)==="::")return null;
  const oldNamespace=before.sourceLexicalNamespace, nextNamespace=after.sourceLexicalNamespace;
  if(!oldNamespace||!nextNamespace)return null;
  const oldDeclaration=oldNamespace.allDeclarations.find(item=>item.statementId===witness.declarationStatementId);
  if(!oldDeclaration)return null;
  const oldIdentity=lexicalDeclarationOccurrence(oldDeclaration,beforeIndex);
  if(!oldIdentity)return null;
  const backingKey=dslSemanticIdentityKey(oldIdentity.identity);
  const backings=overlaps.filter(item=>item.kind==="reference"&&dslSemanticIdentityKey(item.identity)===backingKey);
  if(backings.length!==1)return null;
  const occurrence=backings[0]!;
  const result:ProjectedOccurrence[]=[];
  let pathStart=0;
  if(overlaps.length===2){
    const exportSlot=moduleExportShorthandSlotAt(before,edit.from,edit.to);
    const label=exportSlot??moduleShorthandParameterTargetAt(before,edit.from,edit.to);
    const identity=label&&semanticIdentityForModuleTarget(before,label);
    if(!identity)return null;
    const labelKey=dslSemanticIdentityKey(identity);
    const labels=overlaps.filter(item=>dslSemanticIdentityKey(item.identity)===labelKey);
    if(labelKey===backingKey||labels.length!==1)return null;
    const prefix=`${edit.expectedText}: ${exportSlot?.namespace==="layer"?"layer ":""}`;
    if(!edit.newText.startsWith(prefix))return null;
    pathStart=prefix.length;
    result.push({kind:labels[0]!.kind,identity:labelKey,from:start,to:start+edit.expectedText.length});
  }else if(overlaps.length!==1)return null;
  else if(edit.newText.startsWith(" ")){
    if(before.spans.sourceMap.source[edit.from-1]!==":"||!edit.newText.startsWith(" ::"))return null;
    pathStart=1;
  }
  const use=lexicalQualificationUseIndex(before,{from:edit.from,to:edit.to});
  const nextUse=lexicalQualificationUseIndex(after,{from:start+pathStart,to:start+edit.newText.length});
  if(use===null||nextUse===null||before.statementMap?.statementIdByStatementIndex?.get(use)===undefined||
    before.statementMap.statementIdByStatementIndex.get(use)!==after.statementMap?.statementIdByStatementIndex?.get(nextUse))return null;
  const prior=resolveSourceLexicalPath(oldNamespace,use,{absolute:false,segments:[edit.expectedText]},lexicalQualificationOptions(oldDeclaration));
  if(prior.kind!=="resolved"||prior.declaration.statementId!==witness.declarationStatementId)return null;
  const path=readDslReferencePathSegments(edit.newText,pathStart,edit.newText.length);
  if(path.kind!=="valid"||path.end!==edit.newText.length||(!path.absolute&&path.segments.length<2))return null;
  const resolved=resolveSourceLexicalPathSegments(nextNamespace,nextUse,{absolute:path.absolute,segments:path.segments.map(segment=>segment.name)},lexicalQualificationOptions(oldDeclaration));
  if(resolved.lookup.kind!=="resolved"||resolved.lookup.declaration.statementId!==witness.declarationStatementId||resolved.segments.length!==path.segments.length)return null;
  for(const [index,segment] of path.segments.entries()){
    const declaration=resolved.segments[index]!;
    const identity=lexicalDeclarationOccurrence(declaration,afterIndex);
    if(!identity)return null;
    const key=dslSemanticIdentityKey(identity.identity);
    if(index===path.segments.length-1&&key!==dslSemanticIdentityKey(occurrence.identity))return null;
    result.push({kind:"reference",identity:key,from:start+segment.start,to:start+segment.end});
  }
  return result;
};

/** Compare the entire canonical occurrence set after a token-only rename;
 * not only occurrences of the selected declaration. The candidate compiler
 * must preserve the exact bindings of all untouched identifiers. Shorthand
 * edits may separate two canonical roles; structural moves use their separate
 * physical relocation proof. */
export const semanticRenameOccurrencesRemainStable = (
  before: CompiledDslDocument,
  after: CompiledDslDocument,
  edits: readonly ExactRenameEdit[], qualifications: readonly RenameQualification[] = [],
  indexFor:(compiled:CompiledDslDocument)=>DslSemanticOccurrenceIndex=createDslSemanticOccurrenceIndex
): boolean => {
  if (!exactRenameEditsMatchSource(before.spans.sourceMap.source, edits)) return false;
  const orderedEdits = [...edits].sort((left, right) => left.from - right.from || left.to - right.to);
  const candidateText = orderedEdits.reduceRight((text, edit) =>
    text.slice(0, edit.from) + edit.newText + text.slice(edit.to), before.spans.sourceMap.source);
  if (candidateText !== after.spans.sourceMap.source) return false;
  const mapOffset = (offset: number): number | null => {
    let delta = 0;
    for (const edit of orderedEdits) {
      if (edit.to <= offset) {
        delta += edit.newText.length - (edit.to - edit.from);
        continue;
      }
      if (edit.from < offset) return null;
      break;
    }
    return offset + delta;
  };
  const beforeIndex=indexFor(before),afterIndex=indexFor(after);
  const beforeOccurrences=beforeIndex.occurrences,afterOccurrences=afterIndex.occurrences;
  const projected:ProjectedOccurrence[]=[];
  const qualificationByRange=new Map(qualifications.map(item=>[`${item.from}:${item.to}`,item]));
  if(qualificationByRange.size!==qualifications.length)return false;
  const consumedQualifications=new Set<string>();

  for (const occurrence of beforeOccurrences) {
    const matchingEdit = orderedEdits.find((edit) => edit.from === occurrence.from && edit.to === occurrence.to);
    let from: number | null;
    let to: number | null;
    if (matchingEdit) {
      from = mapOffset(matchingEdit.from);
      const qualificationKey=`${occurrence.from}:${occurrence.to}`;
      const witness=qualificationByRange.get(qualificationKey);
      if(witness){
        if(consumedQualifications.has(qualificationKey))continue;
        if(from===null)return false;
        const overlaps=beforeOccurrences.filter(item=>item.from===occurrence.from&&item.to===occurrence.to);
        const result=qualificationProjection(before,after,beforeIndex,afterIndex,overlaps,matchingEdit,witness,from);
        if(!result)return false;
        projected.push(...result);
        consumedQualifications.add(qualificationKey);
        continue;
      }
      to = from === null ? null : from + matchingEdit.newText.length;
      const slot = moduleExportShorthandSlotAt(before, occurrence.from, occurrence.to);
      const label = slot ?? moduleShorthandParameterTargetAt(before, occurrence.from, occurrence.to);
      if (label && from !== null && to !== null && matchingEdit.newText.includes(":")) {
        const labelIdentity = semanticIdentityForModuleTarget(before, label);
        if (!labelIdentity) return false;
        const overlapping = beforeOccurrences.filter(item =>
          item.from === occurrence.from && item.to === occurrence.to);
        const labelKey = dslSemanticIdentityKey(labelIdentity);
        if (overlapping.length !== 2 || overlapping.filter(item =>
          dslSemanticIdentityKey(item.identity) === labelKey).length !== 1) return false;
        const suffix = slot?.namespace === "layer" ? "layer " : "";
        const leftUnchanged = `${matchingEdit.expectedText}: ${suffix}`;
        const rightUnchanged = `: ${suffix}${matchingEdit.expectedText}`;
        const keepLeft = matchingEdit.newText.startsWith(leftUnchanged);
        const keepRight = matchingEdit.newText.endsWith(rightUnchanged);
        if (keepLeft === keepRight) return false;
        const leftLength = keepLeft ? matchingEdit.expectedText.length
          : matchingEdit.newText.length - rightUnchanged.length;
        if (leftLength <= 0 || leftLength + 2 + suffix.length >= matchingEdit.newText.length) return false;
        if (dslSemanticIdentityKey(occurrence.identity) === labelKey) to = from + leftLength;
        else from += leftLength + 2 + suffix.length;
      } else if (matchingEdit.newText.includes(":")) {
        // Only the serializer's canonical shorthand widening can split an
        // identifier into two authored token ranges. Relocation is separate.
        return false;
      }
    } else {
      if (orderedEdits.some((edit) => occurrence.from < edit.to && edit.from < occurrence.to)) return false;
      from = mapOffset(occurrence.from);
      to = mapOffset(occurrence.to);
    }
    if (from === null || to === null) return false;
    projected.push({
      from,
      to,
      kind: occurrence.kind,
      identity: dslSemanticIdentityKey(occurrence.identity)
    });
  }

  if(consumedQualifications.size!==qualifications.length)return false;
  const order = (left: typeof projected[number], right: typeof projected[number]) =>
    left.from - right.from || left.to - right.to || left.kind.localeCompare(right.kind) || left.identity.localeCompare(right.identity);
  projected.sort(order);
  const actual = afterOccurrences.map((occurrence) => ({
    from: occurrence.from,
    to: occurrence.to,
    kind: occurrence.kind,
    identity: dslSemanticIdentityKey(occurrence.identity)
  })).sort(order);
  return projected.length === actual.length && projected.every((occurrence, index) => {
    const candidate = actual[index];
    return candidate !== undefined &&
      occurrence.from === candidate.from &&
      occurrence.to === candidate.to &&
      occurrence.kind === candidate.kind &&
      occurrence.identity === candidate.identity;
  });
};
