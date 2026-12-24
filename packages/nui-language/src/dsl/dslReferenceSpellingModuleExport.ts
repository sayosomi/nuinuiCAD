import { sourceOperationGraphRootForSnapshot } from "../document/sourceOperationAuthority";
import { selectDslCaretTarget } from "./dslCaretTarget";
import { exactPhysicalSpan } from "./dslDiagnosticSpan";
import type { CompiledDslDocument } from "./dslDocument";
import type { DslSpan } from "./dslTypes";
import type { SourceSnapshot } from "./logicalStatementSourceMap";
import { referenceSpellingCandidateEdits } from "./dslReferenceSpellingCandidates";
import { parseDslSourceReference } from "./dslReferenceTokens";
import { sourceNamedScopePath, sameSourceLexicalDeclaration } from "./sourceLexicalNamespaceIndex";
import { resolveModuleExportEntryTarget } from "./moduleLexicalResolution";

/** The same-name collapse changes the entry form, not its public namespace
 * or internal binding. For explicit paths the compiler-owned export table
 * supplies the exact declaration identity before either direction is offered. */
export const moduleExportReferenceSpellingEdits = (
  source: SourceSnapshot, compiled: CompiledDslDocument, useIndex: number, caret: number
) => {
  const use = compiled.statements[useIndex];
  const map = compiled.statementMap;
  const runtime = compiled.moduleRuntimeContext;
  const graph = runtime?sourceOperationGraphRootForSnapshot(compiled,source):null;
  if(graph&&graph.status!=="ready")return {};
  const root=graph?.rootDocument;
  const namespace = compiled.sourceLexicalNamespace;
  const analysis = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
  const ids = map?.statementIdByStatementIndex;
  const indexes = map?.statementIndexByStatementId;
  if (use?.kind !== "moduleExportBlock" || use.sourceRevision !== source.sourceRevision ||
      !use.enclosing || !compiled.document ||
      map?.sourceRevision !== source.sourceRevision || !namespace || !ids || !indexes || !analysis) return {};
  const owner = use.enclosing.statementIndex;
  if (compiled.statements[owner]?.kind !== "moduleDefinition") return {};
  const ownerId = ids.get(owner);
  const id = ids.get(useIndex);
  const definition = ownerId ? analysis.definitionsByStatementId.get(ownerId) : undefined;
  if (runtime && (!root || root.documentId !== analysis.documentId || root.statementIdByStatementIndex.get(owner) !== ownerId ||
      root.statementIdByStatementIndex.get(useIndex) !== id || definition?.identity?.documentId !== root.documentId ||
      definition.identity.localIdentity !== ownerId)) return {};
  if (!id || !ownerId || indexes.get(id) !== useIndex || indexes.get(ownerId) !== owner ||
      definition?.statementId !== ownerId || definition.statementIndex !== owner ||
      (definition.documentId && definition.documentId !== analysis.documentId) ||
      namespace.scopeIndex.scopeOfStatement.get(useIndex) !== definition.bodyScopeId) return {};

  const rangeFor = (span: DslSpan) => {
    const projection = exactPhysicalSpan(compiled.spans, use, span);
    return projection?.sourceRevision === source.sourceRevision && projection.segments.length === 1
      ? projection.segments[0] : undefined;
  };
  const textAt = (range: { from: number; to: number }) => source.normalizedSource.slice(range.from, range.to);
  const input={sourceNamespace:namespace,stableStatementIdByIndex:ids,
    parameterOverlays:[{bodyScopeId:definition.bodyScopeId,value:definition,
      parameters:definition.parameters.map(parameter=>({index:parameter.parameterIndex,name:parameter.name,value:parameter}))}]};
  const paths=selectDslCaretTarget((definition.sourceExportEntries??[]).flatMap(slot=>{
    if(slot.blockStatementId!==id||slot.blockStatementIndex!==useIndex||slot.shorthand||slot.directConstSpan||
      slot.referenceOperand||slot.moduleBodyPath||slot.optionalMarkerSpan||slot.geometryOperand||slot.conditionalPoint)return [];
    const authored=use.entries[slot.entryIndex];
    if(!authored||authored.name!==slot.name||authored.shorthand||authored.referenceOperand||authored.directConstSpan||
      authored.optionalMarkerSpan||authored.moduleBodyPath||authored.targetSegments.length!==slot.targetSegments.length||
      authored.targetSegments.some((seg,i)=>seg.name!==slot.targetSegments[i]?.name||
        seg.start!==slot.targetSegments[i]?.start||seg.end!==slot.targetSegments[i]?.end))return [];
    const first=authored.targetSegments[0];
    if(!first)return [];
    const full=rangeFor(authored.targetSpan);
    if(!full)return [];
    const text=textAt(full),typedLayer=!!authored.layerKeywordSpan;
    if(typedLayer!==!!authored.publicLayerKeywordSpan||typedLayer!==!!slot.layerKeywordSpan||typedLayer!==!!slot.publicLayerKeywordSpan)return [];
    const prefix=typedLayer?/^layer[ \t]+/.exec(text)?.[0]: "";
    if(prefix===undefined)return [];
    const range={from:full.from+prefix.length,to:full.to};
    const parsed=parseDslSourceReference(textAt(range));
    if(parsed.kind!=="valid"||parsed.reference.pathText!==textAt(range)||
      parsed.reference.path.segments.length!==slot.targetSegments.length||
      parsed.reference.path.segments.some((seg,i)=>seg!==slot.targetSegments[i]?.name))return [];
    // Keep existing same-name explicit entry collapse as the first choice.
    if(!parsed.reference.path.absolute&&parsed.reference.path.segments.length===1&&first.name===slot.name)return [];
    return [{span:range,slot,reference:parsed.reference,typedLayer}];
  }),caret,source.normalizedSource.length);
  if(paths){
    const {slot,reference,span:range,typedLayer}=paths;
    const resolved=resolveModuleExportEntryTarget(input,useIndex,definition.bodyScopeId,reference.path.segments,typedLayer);
    const target=resolved.kind==="resolved"?resolved.declarations.at(-1):undefined;
    if(resolved.kind!=="resolved"||!target||target.statementId!==slot.targetStatementId||
      target.statementIndex!==slot.targetStatementIndex||indexes.get(target.statementId)!==target.statementIndex||
      resolved.declarations.length!==slot.declarationStatementIds.length||
      resolved.declarations.some((row,i)=>row.statementId!==slot.declarationStatementIds[i])||
      (root&&root.statementIdByStatementIndex.get(target.statementIndex)!==target.statementId))return {};
    const parents=sourceNamedScopePath(compiled.statements,namespace,target.scopeId,definition.bodyScopeId);
    if(!parents)return {};
    return referenceSpellingCandidateEdits({source,range,expectedText:reference.pathText,
      segments:[...parents,target.name],expansionAbsolute:true,proveCandidate:candidate=>{
        const next=resolveModuleExportEntryTarget(input,useIndex,definition.bodyScopeId,candidate.segments,typedLayer);
        return next.kind==="resolved"&&sameSourceLexicalDeclaration(next.declarations.at(-1),target);
      }});
  }
  const selected = selectDslCaretTarget((definition.sourceExportEntries ?? []).flatMap(slot => {
    if (slot.blockStatementId !== id || slot.blockStatementIndex !== useIndex ||
        slot.shorthand || slot.directConstSpan || slot.targetSegments.length !== 1 ||
        slot.declarationStatementIds.length !== 1) return [];
    const authored = use.entries[slot.entryIndex];
    const backing = slot.targetSegments[0]!;
    const original = authored?.targetSegments[0];
    if (!authored || authored.name !== slot.name || authored.shorthand !== slot.shorthand ||
        authored.directConstSpan || authored.targetSegments.length !== 1 || !original ||
        original.name !== backing.name || original.start !== backing.start || original.end !== backing.end ||
        backing.name !== slot.name) return [];
    const span = rangeFor(backing);
    return span && textAt(span) === slot.name ? [{ span, slot, authored }] : [];
  }), caret, source.normalizedSource.length);
  if (!selected) return {};
  const { slot, authored, span } = selected;
  const typedLayer = Boolean(authored.layerKeywordSpan);
  if (typedLayer !== Boolean(authored.publicLayerKeywordSpan) ||
      typedLayer !== Boolean(slot.layerKeywordSpan) || typedLayer !== Boolean(slot.publicLayerKeywordSpan)) return {};
  const target = resolveModuleExportEntryTarget({
    sourceNamespace: namespace,
    stableStatementIdByIndex: ids,
    parameterOverlays: [{ bodyScopeId: definition.bodyScopeId, value: definition,
      parameters: definition.parameters.map(parameter => ({ index: parameter.parameterIndex, name: parameter.name, value: parameter })) }]
  }, useIndex, definition.bodyScopeId, [slot.name], typedLayer);
  if (target.kind !== "resolved" || target.declarations.length !== 1 ||
      target.declarations[0]?.statementId !== slot.targetStatementId ||
      target.declarations[0]?.statementId !== slot.declarationStatementIds[0] ||
      target.declarations[0]?.statementIndex !== slot.targetStatementIndex ||
      indexes.get(slot.targetStatementId) !== slot.targetStatementIndex ||
      (root && root.statementIdByStatementIndex.get(slot.targetStatementIndex) !== slot.targetStatementId)) return {};

  const publicName = rangeFor(authored.nameSpan);
  if (!publicName || textAt(publicName) !== slot.name) return {};
  const first = authored.publicLayerKeywordSpan ?? authored.nameSpan;
  const whole = rangeFor({ start: first.start, end: authored.targetSpan.end });
  if (!whole || whole.to !== span.to) return {};
  const expectedText = textAt(whole);
  const keyword = typedLayer ? "layer" : "";
  const identifier = keyword + slot.name;
  if (expectedText.replace(/[ \t]+/gu, "") !== `${identifier}:${identifier}`) return {};
  return { shorten: { ...whole, expectedText, newText: typedLayer ? `layer ${slot.name}` : slot.name } };
};
