import { referenceSpellingCandidateEdits } from "./dslReferenceSpellingCandidates";
import { sourceOperationGraphContext, sourceOperationGraphDocument } from "../document/sourceOperationAuthority";
import { classifyDslCaretHit } from "./dslCaretTarget";
import { exactPhysicalSpan } from "./dslDiagnosticSpan";
import type { CompiledDslDocument } from "./dslDocument";
import { parseDslAuthoredGeometryOperandReference } from "./dslReferenceTokens";
import type { SourceSnapshot } from "./logicalStatementSourceMap";

const sameSpan = (a: { start: number; end: number }, b: { start: number; end: number }) =>
  a.start === b.start && a.end === b.end;

/** Exact imported public point in a root drawable's offset anchor. Borrow
 * the selected deferred source role, public runtime table and lowered anchor. */
export const importedPublicPointSpellingEdits = (
  source: SourceSnapshot, compiled: CompiledDslDocument, index: number, caret: number
) => {
  const use = compiled.statements[index];
  const authority=sourceOperationGraphContext(compiled);
  if(authority.status!=="ready")return null;
  const runtime=authority.context;
  const analysis = compiled.moduleSemanticAnalysis;
  const namespace = compiled.sourceLexicalNamespace;
  const map = compiled.statementMap;
  if (use?.kind !== "element" || use.type !== "offsetPoint" || use.construction !== "offset" || use.enclosing ||
      use.sourceRevision !== source.sourceRevision || map?.sourceRevision !== source.sourceRevision ||
      !namespace || !runtime?.valid || analysis?.documentId !== runtime.rootDocumentId) return null;
  const rootOwner=sourceOperationGraphDocument(runtime,runtime.rootDocumentId);
  if(rootOwner.status!=="ready")return null;
  const root=rootOwner.document;
  const useId = map.statementIdByStatementIndex?.get(index);
  if (!useId || map.statementIndexByStatementId?.get(useId) !== index ||
      root?.source.kind !== "root-current" || root.source.normalizedSource !== source.normalizedSource ||
      root.source.sourceRevision !== source.sourceRevision || root.statementIdByStatementIndex.get(index) !== useId) return null;
  const sites = analysis.rootGeometryReferencesByStatementId.get(useId)?.filter(site => site.parameterKey === "fromPoint");
  if (sites?.length !== 1) return null;
  const site = sites[0]!;
  const { reference } = site;
  const target = reference.target;
  if (site.runtimeOnly || reference.role !== "pointReference" || reference.resolution !== "deferred" ||
      target?.kind !== "deferredModuleExport" || target.expectedGeometryKind !== "point" ||
      target.pointKey !== undefined || !reference.nameSpan || !sameSpan(site.span, reference.span) ||
      !sameSpan(target.referenceSpan, site.span)) return null;
  const instanceIdentity = target.instanceIdentity;
  const instance = instanceIdentity ? runtime.instanceFor(instanceIdentity) : undefined;
  const definitionIdentity = instance?.callee?.definitionIdentity;
  const exportedIdentity = target.exportedIdentity;
  if (!instanceIdentity || instanceIdentity.documentId !== runtime.rootDocumentId ||
      instanceIdentity.localIdentity !== target.instanceStatementId ||
      instance?.statementId !== target.instanceStatementId || instance.statementIndex !== target.instanceStatementIndex ||
      instance.callerModuleDefinitionStatementId !== null || instance.calleeResolution !== "resolved" ||
      root.statementIdByStatementIndex.get(instance.statementIndex) !== instance.statementId ||
      !definitionIdentity || definitionIdentity.documentId === runtime.rootDocumentId ||
      exportedIdentity?.documentId !== definitionIdentity.documentId) return null;
  const savedOwner=sourceOperationGraphDocument(runtime,definitionIdentity.documentId);
  if(savedOwner.status!=="ready"||savedOwner.document.source.kind!=="dependency-saved")return null;
  const parsed = parseDslAuthoredGeometryOperandReference(reference.source);
  const member = parsed?.postfix?.length === 1 ? parsed.postfix[0] : undefined;
  if (!parsed || parsed.path.segments.length !== 1 || parsed.path.segments[0] !== target.instanceName ||
      member?.kind !== "member" || member.optional || member.name !== target.exportName ||
      !sameSpan(target.memberSpan, { start: site.span.start + member.nameRange.start, end: site.span.start + member.nameRange.end }) ||
      !sameSpan(reference.nameSpan, { start: site.span.start + parsed.pathRange.start, end: site.span.start + parsed.pathRange.end })) return null;
  const physical = exactPhysicalSpan(compiled.spans, use, reference.nameSpan);
  const range = physical?.segments[0];
  if (!range || physical?.sourceRevision !== source.sourceRevision || physical.segments.length !== 1 ||
      source.normalizedSource.slice(range.from, range.to) !== parsed.pathText ||
      classifyDslCaretHit(range, caret, source.normalizedSource.length) === "none" ||
      (!parsed.path.absolute && source.normalizedSource[range.from - 1] === ":")) return null;
  const elementId = map.elementIdByStatementIndex.get(index);
  if (!elementId || map.byElementId.get(elementId)?.statementIndex !== index) return null;
  const lowered = compiled.sourceElementsByStatementIndex.get(index);
  if (lowered?.id !== elementId || lowered.type !== "offsetPoint" || lowered.fromPoint?.mode !== "reference") return null;
  const pointId = lowered.fromPoint.pointId;
  const origin = compiled.moduleMaterialization?.originByRuntimeElementId.get(pointId);
  if (origin?.kind !== "moduleBody" || origin.sourceDocumentId !== exportedIdentity.documentId ||
      origin.sourceStatementId !== exportedIdentity.localIdentity ||
      origin.moduleDefinitionStatementId !== definitionIdentity.localIdentity ||
      origin.instancePath.length !== 1 || origin.instancePath[0] !== instance.statementId) return null;
  const resolve = compiled.moduleGeometryRuntime?.resolveRootAuthoredDrawableMember;
  for (const absolute of [false, true]) {
    if (resolve?.(index, { absolute, segments: parsed.path.segments }, member.name) !== pointId) return null;
  }
  return referenceSpellingCandidateEdits({
    source,range,expectedText:parsed.pathText,segments:parsed.path.segments,expansionAbsolute:true,
    proveCandidate:candidate=>resolve?.(index,candidate,member.name)===pointId
  });
};
