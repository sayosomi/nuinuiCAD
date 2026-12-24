import { referenceSpellingCandidateEdits } from "./dslReferenceSpellingCandidates";
import { sourceOperationGraphRootForSnapshot, sourceOperationGraphDocument } from "../document/sourceOperationAuthority";
import { sameDocumentSourceIdentity } from "../document/multiDocumentPrimitives";
import { resolveSourceLexicalPath, sameSourceLexicalDeclaration, sourceNamedScopePath, staticSourceOwnerForStatement } from "./sourceLexicalNamespaceIndex";
import { classifyDslCaretHit } from "./dslCaretTarget";
import { exactPhysicalSpan } from "./dslDiagnosticSpan";
import type { CompiledDslDocument } from "./dslDocument";
import { parseDslAuthoredGeometryOperandReference } from "./dslReferenceTokens";
import type { SourceSnapshot } from "./logicalStatementSourceMap";

const sameSpan = (a: { start: number; end: number }, b: { start: number; end: number }) =>
  a.start === b.start && a.end === b.end;

/** Exact imported public point in a root drawable's offset anchor. Borrow
 * the selected deferred source role, canonical published binding and lowered anchor.
 * A forwarding export may end at a deeper, document-qualified body origin. */
export const importedPublicPointSpellingEdits = (
  source: SourceSnapshot, compiled: CompiledDslDocument, index: number, caret: number
) => {
  const use = compiled.statements[index];
  const authority=sourceOperationGraphRootForSnapshot(compiled,source);
  if(authority.status!=="ready")return null;
  const runtime=authority.context;
  const analysis = compiled.moduleSemanticAnalysis;
  const namespace = compiled.sourceLexicalNamespace;
  const map = compiled.statementMap;
  if (use?.kind !== "element" || use.type !== "offsetPoint" || use.construction !== "offset" ||
      use.sourceRevision !== source.sourceRevision || map?.sourceRevision !== source.sourceRevision ||
      !namespace || !runtime?.valid || analysis?.documentId !== runtime.rootDocumentId) return null;
  const root=authority.rootDocument;
  const scope=staticSourceOwnerForStatement(namespace,index);
  if(scope?.boundary.kind!=="root")return null;
  const useId = map.statementIdByStatementIndex?.get(index);
  if (!useId || map.statementIndexByStatementId?.get(useId) !== index ||
      root.statementIdByStatementIndex.get(index) !== useId) return null;
  const sites = analysis.rootGeometryReferencesByStatementId.get(useId)?.filter(site => site.parameterKey === "fromPoint");
  if (sites?.length !== 1) return null;
  const site = sites[0]!;
  const { reference } = site;
  const target = reference.target;
  if (site.runtimeOnly || reference.role !== "pointReference" || reference.resolution !== "deferred" ||
      target?.kind !== "deferredModuleExport" || target.expectedGeometryKind !== "point" ||
      target.pointKey !== undefined || target.stagePath?.length || !reference.nameSpan || !sameSpan(site.span, reference.span) ||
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
  if (!parsed || parsed.path.moduleBody ||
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
  if(lowered.fromPoint.stagePath?.length)return null;
  const resolved=resolveSourceLexicalPath(namespace,index,parsed.path,{authoredRolePath:true});
  const declaration=resolved.kind==="resolved"?resolved.declaration:null;
  if(!declaration||declaration.kind!=="moduleInstance"||
    declaration.statementId!==instance.statementId||declaration.statementIndex!==instance.statementIndex)return null;
  const parents=sourceNamedScopePath(compiled.statements,namespace,declaration.scopeId,scope.boundary.id);
  if(!parents)return null;

  // The very same published binding used by evaluation is stronger than
  // assuming the export's source owner must equal its terminal drawable.
  // In particular a forwarding export may identify a point in a descendant
  // Module, but never another root instance or a coordinate/value alias.
  const published=compiled.moduleGeometryRuntime?.resolvePublishedGeometryInput?.(target,[]);
  const exported=published?.exported;
  const path=runtime.runtimePathForInstance([],instance);
  if(!published||exported?.name!==target.exportName||exported.exportedIdentity?.documentId!==exportedIdentity.documentId||
    exported.exportedIdentity.localIdentity!==exportedIdentity.localIdentity||
    published.instancePath.length!==path.length||!path.every((part,i)=>part===published.instancePath[i])||
    published.input.kind!=="drawable"||published.input.geometryType!=="point"||
    published.input.elementId!==pointId||published.input.pointKey!==undefined||published.input.stagePath?.length)return null;
  const origin=compiled.moduleMaterialization?.originByRuntimeElementId.get(pointId);
  if(origin?.kind!=="moduleBody"||!origin.sourceDocumentId||!origin.source||!origin.sourceIdentity||
    !origin.moduleDefinitionIdentity||!origin.runtimeInstancePath||
    origin.runtimeInstancePath.length<path.length||!path.every((part,i)=>part===origin.runtimeInstancePath?.[i]))return null;
  const terminal=sourceOperationGraphDocument(runtime,origin.sourceDocumentId);
  if(terminal.status!=="ready"||terminal.document.source.kind!=="dependency-saved"||
    !sameDocumentSourceIdentity(terminal.document.sourceIdentity,origin.source)||
    terminal.document.statementIdByStatementIndex.get(origin.sourceStatementIndex)!==origin.sourceStatementId||
    origin.sourceIdentity.documentId!==origin.sourceDocumentId||origin.sourceIdentity.localIdentity!==origin.sourceStatementId||
    !runtime.definitionFor(origin.moduleDefinitionIdentity))return null;
  // The candidate edits only the receiver; its canonical declaration and
  // the already-proved public slot/occurrence remain unchanged.
  const proveCandidate=(candidate:typeof parsed.path)=>{
    const next=resolveSourceLexicalPath(namespace,index,candidate,{authoredRolePath:true});
    return next.kind==="resolved"&&sameSourceLexicalDeclaration(next.declaration,declaration);
  };
  return referenceSpellingCandidateEdits({
    source,range,expectedText:parsed.pathText,segments:[...parents,declaration.name],expansionAbsolute:true,
    proveCandidate
  });
};
