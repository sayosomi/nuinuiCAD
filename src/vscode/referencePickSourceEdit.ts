import {proveTemporarilyCompletedExtract,type TemporaryExtractGraphEvidence} from "./referencePickExtractProjectionProof";
import { orderedConstructionReferenceSelectionCount, wholeMeasurementCheckedSourceAtTarget, wholeMeasurementDraftSourceAtTarget } from "@nuinuicad/nui-language";
import { shadowedModuleLinePickScope } from "../model/sourceAnchoredModuleSemanticCandidate";
import { candidateReferenceForSeed, retainedReferenceForSeed } from "./referencePickSeedIdentity";
import { authorizeReferencePickOccurrences, type ReferencePickOccurrenceSelection } from "../model/referencePickOrderedOccurrences";
import { rootStageSlotForPick } from "./referencePickDraftExecution";
import { localTerminalGeometryCompletionIsValid, proveTerminalTangentLineHole, type TerminalGeometryHoleParserEvidence } from "./referencePickTerminalGeometryHole";
import type { CompiledDslDocument } from "@nuinuicad/nui-language";
import {
  sewingPickSpellings, pureConstructionDraftSourceAt, pureConstructionPickTargetRequiresReceipt,
  queryDslReferencePickTarget,
  concreteEdgeOperandOrdinalAtPickTarget,
  occupiedModuleStagePointSlotForTarget,
  completedStagePointSlotForTarget, completedModuleArgumentSourceAt, moduleArgumentDraftSourceAt, occupiedConstructionPickSource, ordinaryConstructionDraftSource,
  compileDslDocument, sourceInterpretationFor,
  createLogicalStatementSourceMap,
  type SourceSnapshot
} from "@nuinuicad/nui-language";
import { referencePickSourceIdentityAtTarget } from "../model/referencePickCandidates";
import type { CanonicalGeometrySourceReference } from "../model/moduleSemanticCandidateBoundary";
import { isNumericComputedGeometryProperty } from "../geometry/numericExpressions";
import {
  isCanonicalReferencePickReference,
  multilineReferencePickList,
  orderedReferencePickList,
  referencePickAuthoredText,
  referencePickReferenceKey,
  referencePickAuthoredReferenceKey,
  referencePickReplacementText,
  referencePickSeedReferences,
  referencePickTargetMatchesProof,
  type VscodeReferencePickNumericCandidate,
  type VscodeReferencePickNumericPropertyDraft,
  type VscodeReferencePickTargetProof
} from "./referencePickProtocol";

export type VscodeReferencePickSourceEditPlan = {
  sewingChoices?: readonly string[];
  range: { from: number; to: number };
  replacement: string;
  caretNormalizedOffset: number;
  preserveWhitespace?: true;
};

const referenceMatchesTargetShape = (
  proof: VscodeReferencePickTargetProof,
  reference: CanonicalGeometrySourceReference
): boolean => {
  if (!isCanonicalReferencePickReference(reference)) return false;
  if (proof.role === "endpoint") return reference.pointKey !== undefined;
  // Header branches are carried in the canonical reference's dotted suffix.
  // Exact candidate membership below remains authoritative for legal stages.
  if (proof.syntax === "transformationTarget") return true;
  if (proof.expectedGeometryInterface !== "point") return reference.pointKey === undefined;
  return true;
};

/** A reordered commented list can move rows only when each authored member
 * has an independently identified physical line. Standalone comments remain
 * in their original gaps; a removed member's comments remain as comment-only
 * trivia. Never split a token containing an embedded comment. */
const reorderCommentedOccurrenceRows=(
  list:NonNullable<ReturnType<typeof orderedReferencePickList>>,
  selection:readonly number[],
  spellAt:(index:number)=>string
):string|null=>{
  const {text,code,entries}=list;
  const lines=entries.map(entry=>{
    const from=text.lastIndexOf("\n",entry.from-1)+1;
    const end=text.indexOf("\n",entry.to);
    if(from===0||end<0||entry.comma!==null&&(entry.comma>=end||entry.comma<entry.to)||
      code.slice(from,entry.from).trim()||
      code.slice(entry.to,end).replace(",","").trim()||text.slice(entry.from,entry.to)!==code.slice(entry.from,entry.to))return null;
    const raw=text.slice(from,end+1);
    return {from,to:end+1,raw,tokenFrom:entry.from-from,tokenTo:entry.to-from,
      comma:entry.comma===null?null:entry.comma-from,indent:raw.match(/^[ \t]*/)?.[0]??""};
  });
  if(lines.some(line=>!line))return null;
  const rows=lines as NonNullable<typeof lines[number]>[];
  if(rows.some((row,index)=>index>0&&rows[index-1]!.to>row.from))return null;
  const trailing=entries.at(-1)?.comma!=null;
  const used=new Set(selection.filter(index=>index>=0));
  const render=(index:number)=>{
    const row=rows[selection[index]!];
    const comma=index<selection.length-1||trailing;
    if(!row)return (rows[0]?.indent??"  ")+spellAt(index)+(comma?",":"")+"\n";
    if(comma&&row.comma===null)return row.raw.slice(0,row.tokenTo)+","+row.raw.slice(row.tokenTo);
    if(!comma&&row.comma!==null)return row.raw.slice(0,row.comma)+row.raw.slice(row.comma+1);
    return row.raw;
  };
  let output="",cursor=0,next=0;
  for(const [ordinal,row] of rows.entries()){
    output+=text.slice(cursor,row.from);
    if(used.has(ordinal)){
      if(next<selection.length)output+=render(next++);
    }else{
      const removedToken=row.raw.slice(0,row.tokenFrom)+row.raw.slice(row.tokenTo);
      const commaOffset=row.comma===null?null:row.comma-(row.tokenTo-row.tokenFrom);
      const trivia=commaOffset===null?removedToken:removedToken.slice(0,commaOffset)+removedToken.slice(commaOffset+1);
      if(trivia.trim())output+=trivia;
    }
    cursor=row.to;
  }
  const close=text.length-1,closeLine=text.lastIndexOf("\n",close-1)+1;
  if(closeLine<cursor||text.slice(closeLine,close).trim())return null;
  output+=text.slice(cursor,closeLine);
  while(next<selection.length)output+=render(next++);
  return output+text.slice(closeLine);
};

const orderedListReplacement = (
  proof: VscodeReferencePickTargetProof,
  references: readonly CanonicalGeometrySourceReference[],
  authoredRoles?: true,
  occurrences?: readonly ReferencePickOccurrenceSelection[]
): string | null => {
  const list = occurrences?orderedReferencePickList(proof,authoredRoles):multilineReferencePickList(proof, authoredRoles);
  if (!list) return null;
  const { text, code, entries, hasComments } = list;
  const sourceKey = authoredRoles ? referencePickAuthoredReferenceKey : referencePickReferenceKey;
  const keys = entries.map(entry => sourceKey(entry.reference));
  const desired = references.map(sourceKey);
  if(occurrences&&occurrences.length!==references.length)return null;
  const spellAt=(index:number)=>{
    const ordinal=occurrences?.[index]?.sourceOrdinal;
    const entry=ordinal===null||ordinal===undefined?undefined:entries[ordinal];
    return entry?text.slice(entry.from,entry.to):referencePickAuthoredText(references[index]!,undefined,authoredRoles);
  };
  const checkedReplacement=(replacement:string)=>{
    const checked=orderedReferencePickList({...proof,oldText:replacement},authoredRoles);
    return checked?.entries.length===desired.length&&checked.entries.every((entry,index)=>sourceKey(entry.reference)===desired[index])?replacement:null;
  };
  if (keys.length === desired.length && keys.every((key, index) => key === desired[index])&&
      (!occurrences||occurrences.every((row,index)=>row.sourceOrdinal===index))) return text;
  if(occurrences&&!hasComments&&!text.includes("\n")){
    const prefix=entries.length?text.slice(0,entries[0]!.from):"[";
    const suffix=entries.length?text.slice(entries.at(-1)!.to):text.slice(1);
    const separator=(ordinal:number)=>entries[ordinal+1]?text.slice(entries[ordinal]!.to,entries[ordinal+1]!.from):", ";
    const fallback=entries.length>1?separator(0):", ";
    let body="";
    for(const [index,row] of occurrences.entries()){
      if(index>0){
        const previous=occurrences[index-1]!.sourceOrdinal;
        body+=previous!==null&&row.sourceOrdinal===previous+1?separator(previous):fallback;
      }
      body+=spellAt(index);
    }
    return checkedReplacement(prefix+body+(occurrences.length?suffix:suffix.replace(",","")));
  }
  const edits: { from: number; to: number; value: string }[] = [];
  const insert = (from: number, value: string) => edits.push({ from, to: from, value });
  const replace = (from: number, to: number, value: string) => edits.push({ from, to, value });
  const indentAt = (offset: number) => {
    const start = text.lastIndexOf("\n", offset - 1) + 1;
    const prefix = text.slice(start, offset);
    return /^[ \t]*$/.test(prefix) ? { start, prefix } : null;
  };
  const selection = desired.map(() => -1);
  const used = new Set<number>();
  let reordered = false;
  let previous = -1;
  for (let index = 0; index < desired.length; index += 1) {
    let matched = occurrences?occurrences[index]!.sourceOrdinal??-1:
      keys.findIndex((key, candidate) => key === desired[index] && !used.has(candidate));
    if(occurrences&&matched>=0&&(used.has(matched)||keys[matched]!==desired[index]))return null;
    if (!occurrences&&matched < 0 && authoredRoles) {
      // Explicitly selecting a proven spelling can repair its old separator
      // in place, but must not keep the wrong-role source text verbatim.
      const selected = referencePickReferenceKey(references[index]!);
      matched = entries.findIndex((entry, candidate) =>
        !used.has(candidate) && referencePickReferenceKey(entry.reference) === selected);
    }
    if (matched < 0) continue;
    selection[index] = matched;
    used.add(matched);
    if (matched < previous) reordered = true;
    previous = matched;
  }
  // One-for-one replacement without moving a surviving member preserves
  // the authored ordinal and its attached trivia. A remove+append edit
  // would detach surviving inline comments from those exact slots.
  if(!occurrences&&keys.length===desired.length&&!reordered&&selection.every((entry,index)=>entry<0||entry===index)){
    for(const [index,entry] of selection.entries())if(entry<0&&!used.has(index)){
      selection[index]=index;
      used.add(index);
    }
  }
  // Do not guess which entry owns a comment when moving existing entries.
  if(hasComments&&reordered&&occurrences){
    const replacement=reorderCommentedOccurrenceRows(list,selection,spellAt);
    return replacement===null?null:checkedReplacement(replacement);
  }
  if (!occurrences&&hasComments && (reordered || keys.some((key, index) =>
    keys.indexOf(key) !== index && keys.filter(item => item === key).length !== desired.filter(item => item === key).length))) return null;
  if (reordered) {
    selection.fill(-1);
    used.clear();
    for (let index = 0; index < Math.min(entries.length, desired.length); index += 1) {
      selection[index] = index;
      used.add(index);
      const entry = entries[index]!;
      replace(entry.from, entry.to, spellAt(index));
    }
  }
  const trailing = entries.at(-1)?.comma != null;
  const selectedIndexByEntry = new Map(selection.flatMap((entry, index) => entry < 0 ? [] : [[entry, index] as const]));
  for (const [index, entry] of entries.entries()) {
    const selectedIndex = selectedIndexByEntry.get(index);
    const removeToken = (from: number, to: number) => {
      const indent = indentAt(from);
      const lineEnd = text.indexOf("\n", to);
      if (indent && indent.start > 0 && lineEnd >= 0 && !text.slice(to, lineEnd).trim()) {
        replace(indent.start, lineEnd + 1, "");
      } else {
        replace(from, to, "");
      }
    };
    if (selectedIndex === undefined) {
      if (text.slice(entry.from, entry.to) !== code.slice(entry.from, entry.to)) return null;
      if (entry.comma !== null && /^[ \t]*$/.test(text.slice(entry.to, entry.comma))) {
        removeToken(entry.from, entry.comma + 1);
      } else {
        removeToken(entry.from, entry.to);
        if (entry.comma !== null) removeToken(entry.comma, entry.comma + 1);
      }
      continue;
    }
    if (!reordered && keys[index] !== desired[selectedIndex]) {
      if (text.slice(entry.from, entry.to) !== code.slice(entry.from, entry.to)) return null;
      replace(entry.from, entry.to, spellAt(selectedIndex));
    }
    const needsComma = selectedIndex < desired.length - 1 || trailing;
    if (needsComma && entry.comma === null) insert(entry.to, ",");
    if (!needsComma && entry.comma !== null) removeToken(entry.comma, entry.comma + 1);
  }
  let added: string[] = [];
  for (const [index] of references.entries()) {
    const matched = selection[index]!;
    if (matched < 0) {
      added.push(spellAt(index));
      continue;
    }
    if (added.length === 0) continue;
    const entry = entries[matched]!;
    const indent = indentAt(entry.from);
    if (indent) insert(indent.start, added.map(item => indent.prefix + item + ",\n").join(""));
    else {
      // Inserting between inline comment text and an existing token could
      // silently associate that comment with a different reference.
      const lineStart = text.lastIndexOf("\n", entry.from - 1) + 1;
      if (hasComments && /\*\//.test(text.slice(lineStart, entry.from))) return null;
      insert(entry.from, added.join(", ") + ", ");
    }
    added = [];
  }
  if (added.length > 0) {
    const close = text.length - 1;
    const closeIndent = indentAt(close);
    const tail = trailing ? "," : "";
    if (closeIndent) {
      const itemIndent = entries.map(entry => indentAt(entry.from)?.prefix)
        .find((prefix): prefix is string => prefix !== undefined) ?? closeIndent.prefix + "  ";
      insert(closeIndent.start, added.map((item, index) =>
        itemIndent + item + (index < added.length - 1 ? "," : tail) + "\n").join(""));
    } else {
      // Insert at the bracket, not after an authored reference or its comment.
      insert(close, (entries.length > 0 ? " " : "") + added.join(", ") + tail);
    }
  }
  let replacement = text;
  for (const edit of edits.sort((a, b) => b.from - a.from || b.to - a.to)) {
    replacement = replacement.slice(0, edit.from) + edit.value + replacement.slice(edit.to);
  }
  // Self-check the exact selected sequence through the same scanner used to
  // seed the draft. Unsupported trivia/placement therefore fails closed.
  return checkedReplacement(replacement);
};

/**
 * Revalidates the exact current Source target immediately before the Extension
 * Host applies a confirmed Canvas pick. Candidate references are accepted only
 * from the Canvas candidate snapshot captured for this request. Existing
 * multi-value value references can also be retained; transformation header
 * seeds must belong to that authorized snapshot before any replacement.
 */
const unassignedDraftReplacementIsValid = (
  source: SourceSnapshot,
  compiled: CompiledDslDocument,
  range: { from: number; to: number },
  replacement: string
): boolean => {
  const markers = (doc: CompiledDslDocument) => doc.diagnostics.filter(
    item => item.code === "unassigned-geometry-reference");
  const before = markers(compiled);
  if (!before.length) return true;
  if (!compiled.unassignedReferenceDraft || compiled.moduleRuntimeContext) return false;
  const replaced = before.filter(item => item.physicalSpan?.segments.length === 1 &&
    item.physicalSpan.segments[0]?.from === range.from && item.physicalSpan.segments[0]?.to === range.to);
  if (replaced.length > 1) return false;
  const result = compileDslDocument(
    source.normalizedSource.slice(0, range.from) + replacement + source.normalizedSource.slice(range.to),
    { ...sourceInterpretationFor(compiled), sourceRevision: source.sourceRevision + 1, assignedStatementIds: compiled.statementMap?.statementIdByStatementIndex,
      assignedElementIds: compiled.statementMap?.elementIdByStatementIndex }
  );
  const remaining = before.length - replaced.length;
  const shift = replacement.length - (range.to - range.from);
  const signature = (doc: CompiledDslDocument, diagnostics: typeof before, beforeEdit: boolean) =>
    diagnostics.map(item => [item.statementIndex === undefined ? undefined :
      doc.statementMap?.statementIdByStatementIndex?.get(item.statementIndex),
      item.physicalSpan?.segments.map(segment => {
        const delta = beforeEdit && segment.from >= range.to ? shift : 0;
        return [segment.from + delta, segment.to + delta];
      })]);
  return markers(result).length === remaining &&
    JSON.stringify(signature(compiled, before.filter(item => !replaced.includes(item)), true)) ===
      JSON.stringify(signature(result, markers(result), false)) &&
    ![...result.diagnostics, ...result.bindingIssueDiagnostics ?? []].some(
      item => item.severity === "error" && item.code !== "unassigned-geometry-reference") &&
    Boolean(remaining ? result.unassignedReferenceDraft : result.document);
};

export const planVscodeReferencePickSourceEdit = ({
  source,
  compiled,
  normalizedSourceOffset,
  targetProof,
  references,
  occurrences,
  allowedCandidateReferences,
  retainedImmutableReferences=[],
  numericProperty,
  allowedNumericCandidates,
  terminalGraphRoot,
  temporaryExtractRecovery,
  requiresGraphDraftValidation = false
}: {
  source: SourceSnapshot;
  compiled: CompiledDslDocument;
  normalizedSourceOffset: number;
  targetProof: VscodeReferencePickTargetProof | null;
  references: readonly CanonicalGeometrySourceReference[];
  occurrences?: readonly ReferencePickOccurrenceSelection[];
  allowedCandidateReferences: readonly CanonicalGeometrySourceReference[];
  retainedImmutableReferences?: readonly CanonicalGeometrySourceReference[];
  numericProperty?: VscodeReferencePickNumericPropertyDraft;
  allowedNumericCandidates?: readonly VscodeReferencePickNumericCandidate[];
  terminalGraphRoot?: TerminalGeometryHoleParserEvidence;
  temporaryExtractRecovery?:{candidate:CompiledDslDocument;evidence:TemporaryExtractGraphEvidence};
  requiresGraphDraftValidation?: boolean;
}): VscodeReferencePickSourceEditPlan | null => {
  const target = queryDslReferencePickTarget({
    source,
    position: normalizedSourceOffset,
    semantic: {
      sourceRevision: source.sourceRevision,
      sourceText: source.normalizedSource,
      compiled
    }
  });
  if (!targetProof || !target || !referencePickTargetMatchesProof(source.normalizedSource, target, targetProof)) return null;
  if ((completedStagePointSlotForTarget(compiled,target)||completedModuleArgumentSourceAt(compiled,target)||
      occupiedConstructionPickSource(compiled,target)?.slotKind==="stageHeader"||pureConstructionPickTargetRequiresReceipt(compiled,target)) && !requiresGraphDraftValidation) return null;
  if (target.sewing) {
    if (!requiresGraphDraftValidation || !target.sewing.geometry || references.length !== 1 || numericProperty ||
        occurrences || !isCanonicalReferencePickReference(references[0])) return null;
    const key = referencePickAuthoredReferenceKey(references[0]);
    const allowed = allowedCandidateReferences.find(item=>referencePickAuthoredReferenceKey(item)===key);
    if (!allowed) return null;
    const text = referencePickAuthoredText(allowed, undefined, compiled.stagedRootScalarReferenceRoles);
    const choices = sewingPickSpellings(compiled, target)(text);
    if (!choices.length) return null;
    return { range:target.range, replacement:choices[0], caretNormalizedOffset:target.range.from+choices[0].length,
      preserveWhitespace:true, ...(choices.length>1 ? {sewingChoices:choices} : {}) };
  }
  if (targetProof.oldText === "<?>" && (!compiled.unassignedReferenceDraft ||
      !compiled.diagnostics.some(item => item.code === "unassigned-geometry-reference" &&
        item.physicalSpan?.sourceRevision === source.sourceRevision &&
        item.physicalSpan.segments.length === 1 &&
        item.physicalSpan.segments[0]?.from === target.range.from &&
        item.physicalSpan.segments[0]?.to === target.range.to))) return null;
  const authoredRoles = compiled.stagedRootScalarReferenceRoles;
  if (target.role === "numericPropertyBase") {
    const numericSource=occupiedConstructionPickSource(compiled,target);
    if((numericSource?.slotKind==="numericProperty"||numericSource?.slotKind==="numericBinding"||numericSource?.slotKind==="numericGenerated")&&!requiresGraphDraftValidation)return null;
    if (
      !target.numericProperty ||
      !numericProperty ||
      references.length !== 0 || occurrences!==undefined ||
      !isCanonicalReferencePickReference(numericProperty.reference) ||
      numericProperty.reference.pointKey !== undefined ||
      !isNumericComputedGeometryProperty(numericProperty.property)
    ) return null;
    const allowedCandidate = allowedNumericCandidates?.find((candidate) =>
      referencePickReferenceKey(candidate.reference) === referencePickReferenceKey(numericProperty.reference)
    );
    if (!allowedCandidate || !allowedCandidate.properties.includes(numericProperty.property)) return null;
    // Confirmation identifies a published candidate; it cannot supply its
    // own spelling metadata, even when the canonical key is identical.
    const replacement = referencePickAuthoredText(allowedCandidate.reference, numericProperty.property, authoredRoles);
    const exactVacancy=requiresGraphDraftValidation&&compiled.unassignedReferenceDraft&&compiled.graphUnassignedReferenceTargets?.get(target.sourceAnchor.statementIndex)?.some(slot=>slot.numericVacancy&&slot.range.from===target.range.from&&slot.range.to===target.range.to);
    if (!exactVacancy&&!unassignedDraftReplacementIsValid(source, compiled, target.range, replacement)) return null;
    return {
      range: { ...target.range },
      replacement,
      caretNormalizedOffset: target.range.from + replacement.length,
      ...(requiresGraphDraftValidation?{preserveWhitespace:true as const}:{})
    };
  }
  if (numericProperty) return null;
  if (target.selectionCount && (
    references.length < target.selectionCount.min ||
    (target.selectionCount.max !== undefined && references.length > target.selectionCount.max)
  )) return null;
  if (!references.every((reference) => referenceMatchesTargetShape(targetProof, reference))) return null;

  const stageSlot = rootStageSlotForPick(compiled, target);
  const authoredSeeds = stageSlot?.phase === "stageHeader" ? [] : referencePickSeedReferences(targetProof, authoredRoles);
  const sourceKey = authoredRoles ? referencePickAuthoredReferenceKey : referencePickReferenceKey;
  const candidateKeys = new Set(allowedCandidateReferences.map(sourceKey));
  const concreteEdgeOperand = !stageSlot && concreteEdgeOperandOrdinalAtPickTarget(compiled, target) !== null;
  if (target.syntax === "transformationTarget" && (!authoredSeeds || authoredSeeds.some(reference =>
    !candidateKeys.has(sourceKey(reference)) && (!concreteEdgeOperand ||
      !candidateReferenceForSeed(reference, allowedCandidateReferences, compiled, target))
  ))) return null;
  const allowed = new Map<string, CanonicalGeometrySourceReference>();
  const ordinaryList = target.syntax !== "transformationTarget" && target.multiplicity === "multiple";
  if(retainedImmutableReferences.length){
    if(!ordinaryList||!requiresGraphDraftValidation||occupiedConstructionPickSource(compiled,target)?.slotKind!=="pure"||
      !retainedImmutableReferences.every(reference=>isCanonicalReferencePickReference(reference)&&
        authoredSeeds?.some(seed=>referencePickAuthoredReferenceKey(seed)===referencePickAuthoredReferenceKey(reference))))return null;
    for(const reference of retainedImmutableReferences)allowed.set(referencePickReferenceKey(reference),reference);
  }
  if (ordinaryList) {
    for (const seed of authoredSeeds ?? []) {
      if (!authoredRoles || candidateKeys.has(sourceKey(seed)) || referencePickSourceIdentityAtTarget(compiled, target, seed)) {
        allowed.set(referencePickReferenceKey(seed), seed);
      }
    }
  }
  for (const candidate of allowedCandidateReferences) allowed.set(referencePickReferenceKey(candidate), candidate);
  // A multiple-choice Canvas draft toggles references by key. Consume
  // each authorization once so a repeated reply cannot add a second copy.
  const selected: CanonicalGeometrySourceReference[] = [];
  let authorizedRows:readonly ReferencePickOccurrenceSelection[]|undefined;
  const closedList=ordinaryList?orderedReferencePickList(targetProof,authoredRoles):null;
  const canonicalOriginal=closedList?.entries.map(({reference})=>
    candidateReferenceForSeed(reference,allowedCandidateReferences,compiled,target)??
    retainedReferenceForSeed(reference,retainedImmutableReferences,compiled,target));
  const duplicateOriginal=canonicalOriginal&&canonicalOriginal.every((ref):ref is CanonicalGeometrySourceReference=>ref!==null)&&
    new Set(canonicalOriginal.map(referencePickReferenceKey)).size!==canonicalOriginal.length;
  if(occurrences!==undefined){
    if(!requiresGraphDraftValidation||!duplicateOriginal)return null;
    const count=orderedConstructionReferenceSelectionCount(compiled,target);
    if(references.length<count.min||(count.max!==undefined&&references.length>count.max))return null;
    if(!closedList||!canonicalOriginal||canonicalOriginal.some(ref=>ref===null)||!Array.isArray(occurrences)||
      occurrences.length!==references.length||!occurrences.every((row,index)=>row&&isCanonicalReferencePickReference(row.reference)&&
        referencePickReferenceKey(row.reference)===referencePickReferenceKey(references[index]!)&&
        (row.sourceOrdinal===null||Number.isSafeInteger(row.sourceOrdinal))))return null;
    const rows=authorizeReferencePickOccurrences({selections:occurrences,
      originalReferences:canonicalOriginal as CanonicalGeometrySourceReference[],candidates:allowedCandidateReferences});
    if(!rows)return null;
    authorizedRows=rows;
    for(const row of rows){
      const chosen=row.sourceOrdinal===null?row.reference:closedList.entries[row.sourceOrdinal]!.reference;
      if(!referenceMatchesTargetShape(targetProof,chosen))return null;
      selected.push(chosen);
    }
  }else{
    if(duplicateOriginal||closedList&&new Set(closedList.entries.map(entry=>sourceKey(entry.reference))).size!==closedList.entries.length)return null;
    for (const reference of references) {
      const key = referencePickReferenceKey(reference);
      const authorized = allowed.get(key);
      if (!authorized || !referenceMatchesTargetShape(targetProof, authorized)) return null;
      if (ordinaryList) allowed.delete(key);
      selected.push(authorized);
    }
  }
  const isMultilineList = ordinaryList &&
    targetProof.oldText.startsWith("[") && targetProof.oldText.endsWith("]") && targetProof.oldText.includes("\n");
  if (authoredRoles && target.syntax === "transformationTarget" && selected.some(reference =>
    (reference.authoredMember && reference.occurrenceIndex !== undefined) ||
    (reference.pointKey && reference.pointKey !== "start" && reference.pointKey !== "end"))) return null;
  const selectedText = referencePickReplacementText(target.multiplicity, selected, authoredRoles);
  if (selectedText === null) return null;
  const replacement = isMultilineList||authorizedRows ? orderedListReplacement(targetProof, selected, authoredRoles, authorizedRows) :
    target.syntax === "transformationTarget" && /^as\b/.test(source.normalizedSource.slice(target.range.to))
      ? `${selectedText} ` : selectedText;
  if (replacement === null) return null;
  const exactGraphDraftSlot = requiresGraphDraftValidation && compiled.unassignedReferenceDraft &&
    compiled.graphUnassignedReferenceTargets && (target.multiplicity === "single"||!!moduleArgumentDraftSourceAt(compiled,target)||!!pureConstructionDraftSourceAt(compiled,target)||!!ordinaryConstructionDraftSource(compiled,target)) &&
    (target.syntax !== "transformationTarget" || stageSlot?.phase === "stageHeader");
  const privateExtract=temporaryExtractRecovery&&requiresGraphDraftValidation&&proveTemporarilyCompletedExtract({
    target,currentCompiled:compiled,canvasSnapshot:{compiled:temporaryExtractRecovery.candidate,
      source:temporaryExtractRecovery.evidence.candidateGraph.rootSource},graphEvidence:temporaryExtractRecovery.evidence});
  if(temporaryExtractRecovery&&!privateExtract)return null;
  if (!exactGraphDraftSlot && !privateExtract && !unassignedDraftReplacementIsValid(source, compiled, target.range, replacement)) return null;
  const terminalHole = proveTerminalTangentLineHole(source, compiled, target, terminalGraphRoot);
  if (terminalGraphRoot && !terminalHole) return null;
  if (terminalHole && !terminalGraphRoot && !compiled.statements.some(statement => statement.kind === "import") &&
      !localTerminalGeometryCompletionIsValid(source, compiled, target, replacement)) return null;
  if (isMultilineList && replacement !== targetProof.oldText) {
    // The isolated list can parse even when the owning statement's physical
    // continuation breaks. Reprove that boundary before any Source mutation.
    const { from, to } = target.sourceAnchor.statementRange;
    const candidate = source.normalizedSource.slice(from, target.range.from) + replacement +
      source.normalizedSource.slice(target.range.to, to);
    const map = createLogicalStatementSourceMap({ normalizedSource: candidate, sourceRevision: source.sourceRevision });
    if (map.invalidContinuationLines.length || map.statements.length !== 1 ||
        map.statements[0]?.range.from !== 0 || map.statements[0]?.range.to !== candidate.length) return null;
  }
  // Workbench snippet insertion can decline or mirror an already active
  // snippet's placeholders. A proved draft marker is a literal one-cell
  // document transaction, regardless of the construct that owns the slot.
  const literalDraftMarker = (targetProof.oldText === "<?>"||targetProof.oldText === "") && exactGraphDraftSlot &&
    compiled.graphUnassignedReferenceTargets?.get(target.sourceAnchor.statementIndex)?.some(slot =>
      slot.range.from === target.range.from && slot.range.to === target.range.to &&
      slot.role === target.role && slot.geometryInterface === target.expectedGeometryInterface&&(slot.multiplicity??"single")===target.multiplicity);
  const literalOccupiedStage = exactGraphDraftSlot && occupiedModuleStagePointSlotForTarget(compiled, target);
  const literalOccupiedConstruction = exactGraphDraftSlot && (ordinaryConstructionDraftSource(compiled,target)?.state==="occupied"||moduleArgumentDraftSourceAt(compiled,target)?.marker===false||!!pureConstructionDraftSourceAt(compiled,target)||!!ordinaryConstructionDraftSource(compiled,target));
  const literalCompletedReference = requiresGraphDraftValidation && (occupiedConstructionPickSource(compiled,target)||completedModuleArgumentSourceAt(compiled,target));
  const literalMeasurement = wholeMeasurementCheckedSourceAtTarget(compiled,target) || wholeMeasurementDraftSourceAtTarget(compiled,target);
  const literalShadowedModuleLine = shadowedModuleLinePickScope(compiled, target) &&
    allowedCandidateReferences.some(reference => reference.base.startsWith("module::"));
  return {
    range: { ...target.range },
    replacement,
    caretNormalizedOffset: target.range.from + replacement.length,
    ...(requiresGraphDraftValidation || literalShadowedModuleLine || isMultilineList || terminalHole || stageSlot || literalDraftMarker || literalOccupiedStage || literalOccupiedConstruction || literalCompletedReference || literalMeasurement || completedStagePointSlotForTarget(compiled,target) || concreteEdgeOperand ? { preserveWhitespace: true } : {})
  };
};
