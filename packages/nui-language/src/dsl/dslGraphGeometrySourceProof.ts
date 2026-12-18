import { bindingIdForStableStatementId } from "../scalars/bindingCatalog";
import type { TypedScalarExpression } from "../scalars/typedExpressionAst";
import type { CompiledDslDocument } from "./dslDocument";
import { proveModuleInstance, sameRuntimePath } from "./dslModuleScalarSourceProof";
import type { DslSpan } from "./dslTypes";
import { materializedRuntimeElementId } from "./moduleMaterialization";

const sameSpan = (a: DslSpan, b: DslSpan) => a.start === b.start && a.end === b.end;
const finalStage = (path: readonly string[] | undefined) => !path || sameRuntimePath(path, ["final"]);
type QualifiedIdentity = { documentId: string; localIdentity: string };
const sameIdentity = (a: QualifiedIdentity | undefined, b: QualifiedIdentity | undefined) =>
  !!a && !!b && a.documentId === b.documentId && a.localIdentity === b.localIdentity;

type Selection =
  | { kind: "property"; span: DslSpan }
  | { kind: "builtinArgument"; span: DslSpan; slot: number };

/** A host-side proof for an existing canonical node, not a selector or evaluation receipt.
 * The caller must still validate the exact current Graph and observed terminal outcome.
 */
export const proveGraphLineRead = (
  compiled: CompiledDslDocument,
  statementId: string,
  node: TypedScalarExpression,
  selection: Selection
) => {
  const runtime = compiled.moduleRuntimeContext;
  const semantic = compiled.moduleSemanticAnalysis;
  const materialization = compiled.moduleMaterialization;
  const root = runtime?.graph.rootSource;
  const map = compiled.statementMap;
  if (!runtime?.valid || !runtime.graph.valid || !runtime.graph.dependencyFingerprints.size || !semantic ||
      !materialization || !map || root?.documentId !== runtime.rootDocumentId ||
      runtime.graph.rootDocumentId !== root.documentId || root.kind !== "root-current" ||
      runtime.graph.nodes.get(root.documentId)?.artifact.source !== root ||
      root.normalizedSource !== compiled.spans.sourceMap.source || root.sourceRevision !== map.sourceRevision ||
      root.sourceRevision !== compiled.spans.sourceMap.sourceRevision) return null;
  const index = map.statementIndexByStatementId?.get(statementId);
  const statement = index === undefined ? undefined : compiled.statements[index];
  const version = compiled.bindingVersions?.versionsById.get(statementId);
  const site = semantic.rootScalarExpressionsByStatementId.get(statementId)?.expression;
  if (statement?.kind !== "typedDeclaration" || statement.bindingKind !== "const" ||
      statement.valueType?.kind !== "number" || index === undefined ||
      map.statementIdByStatementIndex?.get(index) !== statementId ||
      !site || version?.kind !== "declare" || version.id !== statementId ||
      version.initialState.kind === "poisoned" ||
      version.bindingId !== bindingIdForStableStatementId(statementId) || version.control.kind !== "linear" ||
      version.control.ownerChain.length || version.initializer !== node || !sameSpan(site.ast.span, node.span)) return null;

  let source;
  let elementId: string;
  if (selection.kind === "property" && node.kind === "geometryProperty" && node.property === "length" &&
      node.elementId && finalStage(node.stagePath) && !node.geometryCollectionPropertyArgument &&
      !node.geometryValueOccurrence && !node.geometryCarryBindingId && !node.forGroupOccurrenceTemplateElementId) {
    const sites = site.geometryProperties;
    if (sites.length !== 1) return null;
    const property = sites[0]!;
    if (!property.authoredModuleMember || property.resolution !== "deferred" || property.target?.kind !== "deferredModuleExportProperty" ||
        property.target.property !== node.property || property.property !== node.property ||
        property.geometryName !== node.elementName || !sameSpan(property.span, node.span) ||
        !sameSpan(property.elementNameSpan, node.elementNameSpan) || !sameSpan(property.propertySpan, node.propertySpan) ||
        !sameSpan(selection.span, node.propertySpan) || !sameSpan(property.target.referenceSpan, node.span)) return null;
    source = property.target;
    elementId = node.elementId;
  } else if (selection.kind === "builtinArgument" && node.kind === "call" && node.name === "distance" &&
      node.target?.kind === "builtin" && node.target.name === node.name && site.ast.kind === "call" &&
      site.ast.name === node.name && sameSpan(site.ast.nameSpan, node.nameSpan) &&
      site.ast.args.length === 2 && node.args.length === 2) {
    const authored = site.ast.args[selection.slot];
    const typed = node.args[selection.slot];
    const sites = site.geometryBuiltinArguments.filter(arg => arg.argumentIndex === selection.slot);
    const argument = sites[0];
    const target = argument?.reference.target;
    if (sites.length !== 1 || !authored || argument?.builtinName !== node.name ||
        argument.expectedGeometryType !== "point" || argument.reference.resolution !== "deferred" || target?.kind !== "deferredModuleExport" ||
        !sameSpan(argument.span, authored.span) || !sameSpan(target.referenceSpan, selection.span) ||
        !sameSpan(argument.span, selection.span) || !sameSpan(argument.reference.span, selection.span) ||
        typed?.kind !== "geometryReference" || typed.expectedGeometryType !== "point" ||
        !typed.target || (typed.target.kind !== undefined && typed.target.kind !== "drawable") || typed.target.geometryType !== "point" ||
        (target.pointKey !== "start" && target.pointKey !== "end") ||
        typed.target.pointKey !== target.pointKey || !finalStage(typed.target.stagePath)) return null;
    source = target;
    elementId = typed.target.statementId;
  } else return null;

  if (!finalStage(source.stagePath)) return null;
  const instance = semantic.instancesByStatementId.get(source.instanceStatementId);
  const caller = proveModuleInstance(compiled, instance);
  if (!caller || caller.path.length !== 1 || instance?.statementIndex !== source.instanceStatementIndex ||
      !sameIdentity(source.instanceIdentity, instance.identity)) return null;
  const entry = compiled.moduleGeometryRuntime?.compiledLineExport?.(caller.path, source.exportName);
  if (!entry || entry.elementId !== elementId || !finalStage(entry.stagePath) ||
      !sameIdentity(entry.exported.exportedIdentity, source.exportedIdentity) ||
      !sameIdentity(entry.exported.ownerModuleDefinitionIdentity, caller.definition.identity)) return null;

  const origin = materialization.originByRuntimeElementId.get(elementId);
  const path = origin?.runtimeInstancePath;
  const backingIdentity = materialization.runtimeIdentityByElementId.get(elementId);
  const receipt = (backingSource: QualifiedIdentity, ids: readonly string[], backing: "root" | "module") => Object.freeze({
    node, selection: Object.freeze({ ...selection, span: Object.freeze({ ...selection.span }) }),
    elementId, callerInstanceId: caller.id, selectedModuleInstanceIds: Object.freeze([...ids]),
    backingSource: Object.freeze({ ...backingSource }), backing, stagePath: Object.freeze(["final"] as const),
    bindingId: version.bindingId, sourceOrder: version.sourceOrder,
    acceptsExactFrame: (artifact: CompiledDslDocument["moduleMaterialization"], candidate: TypedScalarExpression) =>
      artifact === materialization && candidate === node
  });
  // A forwarded parameter can point back into the root. Its geometry does not
  // inherit the caller's identity, enabled state, or terminal outcome.
  if (!origin && !backingIdentity && entry.exported.backingTarget) {
    const info = map.byElementId.get(elementId);
    if (!info || info.kind !== "element" || info.enclosing !== null || info.sourceRevision !== root.sourceRevision ||
        map.statements[info.statementIndex] !== info || map.elementIdByStatementIndex.get(info.statementIndex) !== elementId ||
        materialization.elementIdBySourceStatementIndex.get(info.statementIndex) !== elementId) return null;
    const sourceId = map.statementIdByStatementIndex?.get(info.statementIndex);
    const rootArtifact = runtime.graph.nodes.get(root.documentId)?.artifact;
    const element = compiled.sourceElementsByStatementIndex.get(info.statementIndex);
    if (!sourceId || rootArtifact?.statementIdByStatementIndex.get(info.statementIndex) !== sourceId ||
        map.statementIndexByStatementId?.get(sourceId) !== info.statementIndex ||
        compiled.statements[info.statementIndex]?.kind !== "element" || element?.type !== "line" || element.id !== elementId) return null;
    return receipt({ documentId: root.documentId, localIdentity: sourceId }, [caller.id], "root");
  }
  if (origin?.kind !== "moduleBody" || !path || path.length < caller.path.length || path.length > 256 ||
      !sameRuntimePath(path.slice(0, caller.path.length), caller.path) ||
      backingIdentity?.kind !== "moduleBody" ||
      !sameRuntimePath(backingIdentity.path, [...path, origin.sourceStatementId]) ||
      elementId !== materializedRuntimeElementId("moduleBody", [...path, origin.sourceStatementId])) return null;
  if (!entry.exported.backingTarget &&
      (!sameIdentity(entry.exported.exportedIdentity, origin.sourceIdentity) || !sameRuntimePath(path, caller.path))) return null;
  const ids = [];
  let parentDefinition: QualifiedIdentity | undefined;
  for (let depth = 1; depth <= path.length; depth++) {
    const prefix = path.slice(0, depth);
    const id = materializedRuntimeElementId("moduleInstance", prefix);
    const owner = materialization.originByRuntimeElementId.get(id);
    const identity = materialization.runtimeIdentityByElementId.get(id);
    if (owner?.kind !== "moduleInstance" || identity?.kind !== "moduleInstance" ||
        !sameRuntimePath(identity.path, prefix) || !sameRuntimePath(owner.runtimeInstancePath, prefix) ||
        (depth > 1 && !sameIdentity(owner.callerModuleDefinitionIdentity ?? undefined, parentDefinition))) return null;
    ids.push(id);
    parentDefinition = owner.moduleDefinitionIdentity;
  }
  if (!sameIdentity(origin.moduleDefinitionIdentity, parentDefinition)) return null;
  if (!origin.sourceIdentity) return null;
  return receipt(origin.sourceIdentity, ids, "module");
};
