import { geometryValueOccurrenceKey } from "../model/geometryValueOccurrence";
import { bindingIdForStableStatementId } from "../scalars/bindingCatalog";
import type { TypedScalarExpression } from "../scalars/typedExpressionAst";
import { moduleCollectionValueIdFor, moduleScalarBindingIdFor, moduleScalarDeclarationVersionIdFor } from "../scalars/moduleScalarRuntime";
import { parseGeometryArrayDeferredModuleExportId } from "./geometryArraySemanticAnalysis";
import type { ModuleDefinitionSemantic } from "./moduleSemanticTypes";
import type { CompiledDslDocument } from "./dslDocument";
import { proveModuleInstance, sameRuntimePath } from "./dslModuleScalarSourceProof";
import type { DslSpan } from "./dslTypes";
import { materializedRuntimeElementId, moduleOwnerIdFor } from "./moduleMaterialization";
import { moduleCarryBindingIdFor } from "./moduleGeometryRuntimeLowering";

const sameSpan = (a: DslSpan, b: DslSpan) => a.start === b.start && a.end === b.end;
const finalStage = (path: readonly string[] | undefined) => !path || sameRuntimePath(path, ["final"]);
type QualifiedIdentity = { documentId: string; localIdentity: string };
const sameIdentity = (a: QualifiedIdentity | undefined, b: QualifiedIdentity | undefined) =>
  !!a && !!b && a.documentId === b.documentId && a.localIdentity === b.localIdentity;

type Selection =
  | { kind: "property"; span: DslSpan }
  | { kind: "generatedProperty"; span: DslSpan; loopId: string; indexSpan: DslSpan }
  | { kind: "builtinArgument"; span: DslSpan; slot: number }
  | { kind: "carryProperty"; span: DslSpan; carryBindingId: string; ownerStatementId: string; nextElementId: string; generatedNextTemplateId?: string };

const graphReadAuthority = (compiled: CompiledDslDocument) => {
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
  return { runtime, semantic, materialization, root, map };
};

const makeReceipt = (
  materialization: NonNullable<CompiledDslDocument["moduleMaterialization"]>,
  node: TypedScalarExpression, selection: Selection,
  carrier: { elementId: string; callerInstanceId: string; ids: readonly string[];
    backingSource: QualifiedIdentity; backing: "root" | "module" },
  version: { bindingId: string; sourceOrder: number }
) => Object.freeze({
  node, selection: Object.freeze({ ...selection, span: Object.freeze({ ...selection.span }) }),
  elementId: carrier.elementId, callerInstanceId: carrier.callerInstanceId,
  selectedModuleInstanceIds: Object.freeze([...carrier.ids]),
  backingSource: Object.freeze({ ...carrier.backingSource }), backing: carrier.backing, stagePath: Object.freeze(["final"] as const),
  bindingId: version.bindingId, sourceOrder: version.sourceOrder,
  acceptsExactFrame: (artifact: CompiledDslDocument["moduleMaterialization"], candidate: TypedScalarExpression) =>
    artifact === materialization && candidate === node
});

const plainLength = (node: TypedScalarExpression): node is Extract<TypedScalarExpression, { kind: "geometryProperty" }> =>
  node.kind === "geometryProperty" && node.property === "length" && !!node.elementId && finalStage(node.stagePath) &&
  !node.collectionValueId && !node.geometryCollectionPropertyArgument && !node.geometryValueOccurrence &&
  !node.geometryValueBinderId && !node.geometryCarryBindingId && !node.forGroupOccurrenceTemplateElementId;

/** A forwarded public length is a read of an authored value occurrence,
 * not merely a read of the caller's backing line. The ordinary native wire
 * carries both the selected instance and that value, so a second scoped
 * inspection evaluator/selector is not required. */
export const proveGraphPublicLengthRead = (
  compiled:CompiledDslDocument,statementId:string,node:TypedScalarExpression
)=>{
  const authority=graphReadAuthority(compiled);
  if(!authority||node.kind!=="geometryProperty"||node.property!=="length"||
      node.type?.kind!=="number"||!node.geometryValueOccurrence||!finalStage(node.stagePath)||
      node.geometryValueOccurrence.mappedMemberIndex!==undefined||node.geometryValueOccurrence.runtimeGeneration!==undefined||
      node.collectionValueId||node.geometryCollectionPropertyArgument||node.geometryValueBinderId||
      node.geometryCarryBindingId||node.forGroupOccurrenceTemplateElementId)return null;
  const {semantic,map}=authority;
  const index=map.statementIndexByStatementId?.get(statementId);
  const statement=index===undefined?undefined:compiled.statements[index];
  const version=compiled.bindingVersions?.versionsById.get(statementId);
  const site=semantic.rootScalarExpressionsByStatementId.get(statementId)?.expression;
  if(statement?.kind!=="typedDeclaration"||statement.bindingKind!=="const"||statement.valueType?.kind!=="number"||
      index===undefined||map.statementIdByStatementIndex?.get(index)!==statementId||!site||
      version?.kind!=="declare"||version.id!==statementId||version.initialState.kind==="poisoned"||
      version.bindingId!==bindingIdForStableStatementId(statementId)||version.control.kind!=="linear"||
      version.control.ownerChain.length||version.initializer!==node||!sameSpan(site.ast.span,node.span))return null;
  const property=site.geometryProperties.length===1?site.geometryProperties[0]:undefined;
  const source=property?.target;
  if(!property?.authoredModuleMember||property.resolution!=="deferred"||source?.kind!=="deferredModuleExportProperty"||
      source.property!==node.property||property.property!==node.property||property.geometryName!==node.elementName||
      !sameSpan(property.span,node.span)||!sameSpan(property.elementNameSpan,node.elementNameSpan)||
      !sameSpan(property.propertySpan,node.propertySpan)||!sameSpan(source.referenceSpan,node.span)||
      source.pointKey||!finalStage(source.stagePath))return null;
  const instance=semantic.instancesByStatementId.get(source.instanceStatementId);
  const caller=proveModuleInstance(compiled,instance);
  if(!caller||caller.path.length!==1||instance?.statementIndex!==source.instanceStatementIndex||
      !sameIdentity(source.instanceIdentity,instance.identity))return null;
  const binding=compiled.moduleGeometryRuntime?.resolvePublishedGeometryInput?.(source,[]);
  const occurrence=node.geometryValueOccurrence;
  if(!binding||!sameRuntimePath(binding.instancePath,caller.path)||!sameRuntimePath(occurrence.instancePath,caller.path)||
      occurrence.sourceStatementId!==binding.exported.exportedStatementId||
      !sameIdentity(binding.exported.exportedIdentity,source.exportedIdentity)||
      !sameIdentity(binding.exported.ownerModuleDefinitionIdentity,caller.definition.identity))return null;
  const entries=compiled.geometryValueProgram?.filter(entry=>geometryValueOccurrenceKey(entry.occurrence)===geometryValueOccurrenceKey(occurrence));
  if(entries?.length!==1||entries[0]?.construction.kind!=="reference"||
      entries[0].declaredInterfaceType==="point"||entries[0].sourceStatementId!==binding.exported.exportedStatementId)return null;
  // For a drawable backing, the public occurrence and its reference
  // program must still prove the same exact runtime owner. Follow only the
  // authored reference chain (never substitute a value based on length).
  if(binding.input.kind==="drawable"){
    if(binding.input.pointKey||!finalStage(binding.input.stagePath))return null;
    const programs=new Map<string,typeof entries>();
    for(const entry of compiled.geometryValueProgram??[]){
      const key=geometryValueOccurrenceKey(entry.occurrence),list=programs.get(key)??[];
      list.push(entry);programs.set(key,list);
    }
    let read=entries[0].construction.target;
    const visited=new Set<string>([geometryValueOccurrenceKey(occurrence)]);
    while(read.kind==="geometryValue"){
      if(read.pointKey||!finalStage(read.stagePath)||visited.size>=256)return null;
      const key=geometryValueOccurrenceKey(read.occurrence),next=programs.get(key);
      if(visited.has(key)||next?.length!==1||next[0]?.construction.kind!=="reference")return null;
      visited.add(key);read=next[0].construction.target;
    }
    if((read.kind!==undefined&&read.kind!=="drawable")||read.statementId!==binding.input.elementId||
       read.geometryType!==binding.input.geometryType||read.pointKey||!finalStage(read.stagePath))return null;
    const materialization=compiled.moduleMaterialization;
    const origin=materialization?.originByRuntimeElementId.get(binding.input.elementId);
    if(!origin){
      const info=map.byElementId.get(binding.input.elementId),root=authority.root;
      const rootId=info&&map.statementIdByStatementIndex?.get(info.statementIndex);
      if(!info||!rootId||info.kind!=="element"||info.sourceRevision!==root.sourceRevision||
         map.statementIndexByStatementId?.get(rootId)!==info.statementIndex||
         materialization?.elementIdBySourceStatementIndex.get(info.statementIndex)!==binding.input.elementId||
         compiled.sourceElementsByStatementIndex.get(info.statementIndex)?.id!==binding.input.elementId)return null;
    }
  }
  return Object.freeze({occurrence:Object.freeze({...occurrence,instancePath:Object.freeze([...occurrence.instancePath])}),
    callerInstanceId:caller.id,bindingId:version.bindingId,statementId:version.id});
};

/** A host-side proof for an existing canonical node, not a selector or evaluation receipt.
 * The caller must still validate the exact current Graph and observed terminal outcome.
 */
export const proveGraphLineRead = (
  compiled: CompiledDslDocument,
  statementId: string,
  node: TypedScalarExpression,
  selection: Selection
) => {
  const authority = graphReadAuthority(compiled);
  if (!authority) return null;
  const { runtime, semantic, materialization, root, map } = authority;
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
  const generated = selection.kind === "property" && node.kind === "geometryProperty" && node.property === "length" &&
    node.type?.kind === "number" && node.elementId === null && node.forGroupOccurrenceTemplateElementId &&
    node.forGroupOccurrenceIndex?.type?.kind === "number" && Number.isFinite(node.targetSourceOrder) &&
    !node.collectionValueId && !node.geometryCollectionPropertyArgument && !node.geometryValueOccurrence &&
    !node.geometryValueBinderId && !node.geometryCarryBindingId && !node.forGroupInputBindingId &&
    !node.forGroupOccurrencePointKey && finalStage(node.stagePath) ? node : undefined;
  if (selection.kind === "property" && node.kind === "geometryProperty" && (generated || plainLength(node))) {
    const sites = site.geometryProperties;
    if (sites.length !== 1) return null;
    const property = sites[0]!;
    if (!property.authoredModuleMember || property.resolution !== "deferred" || property.target?.kind !== "deferredModuleExportProperty" ||
        property.target.property !== node.property || property.property !== node.property ||
        property.geometryName !== node.elementName || !sameSpan(property.span, node.span) ||
        !sameSpan(property.elementNameSpan, node.elementNameSpan) || !sameSpan(property.propertySpan, node.propertySpan) ||
        !(sameSpan(selection.span, node.propertySpan) || generated && sameSpan(selection.span, node.elementNameSpan)) ||
        !sameSpan(property.target.referenceSpan, node.span)) return null;
    source = property.target;
    elementId = generated?.forGroupOccurrenceTemplateElementId ?? node.elementId!;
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

  if (generated) {
    if (!entry.generated || !sameRuntimePath(entry.generated.indexPath, caller.path) ||
        !sameRuntimePath(entry.generated.templateOwnerPath, caller.path) ||
        compiled.bindingVersions?.requiresExecutionOrdering !== true) return null;
    const templateOrigin = materialization.originByRuntimeElementId.get(elementId);
    const templateIdentity = materialization.runtimeIdentityByElementId.get(elementId);
    const loopId = entry.generated.loopId;
    const loopOrigin = loopId ? materialization.originByRuntimeElementId.get(loopId) : undefined;
    const loopIdentity = materialization.runtimeIdentityByElementId.get(loopId);
    const loopStatement = loopOrigin?.sourceDocumentId
      ? runtime.graph.nodes.get(loopOrigin.sourceDocumentId)?.artifact.parsed.statements[loopOrigin.sourceStatementIndex] : undefined;
    if (loopStatement?.kind !== "element" || loopStatement.type !== "forGroup" ||
        templateOrigin?.kind !== "moduleBody" || loopOrigin?.kind !== "moduleBody" ||
        !templateOrigin.sourceIdentity || !loopOrigin.sourceIdentity ||
        !sameRuntimePath(templateOrigin.runtimeInstancePath, caller.path) ||
        !sameRuntimePath(loopOrigin.runtimeInstancePath, caller.path) ||
        !sameIdentity(templateOrigin.moduleDefinitionIdentity, caller.definition.identity) ||
        !sameIdentity(loopOrigin.moduleDefinitionIdentity, caller.definition.identity) ||
        templateIdentity?.kind !== "moduleBody" ||
        !sameRuntimePath(templateIdentity.path, [...caller.path, templateOrigin.sourceStatementId]) ||
        loopIdentity?.kind !== "moduleBody" ||
        !sameRuntimePath(loopIdentity.path, [...caller.path, loopOrigin.sourceStatementId])) return null;
    return makeReceipt(materialization, generated, {
      kind: "generatedProperty", span: selection.span, loopId, indexSpan: generated.forGroupOccurrenceIndex!.span
    }, { elementId, callerInstanceId: caller.id, ids: [caller.id], backingSource: templateOrigin.sourceIdentity, backing: "module" }, version);
  }
  if (entry.generated) return null;

  const origin = materialization.originByRuntimeElementId.get(elementId);
  const path = origin?.runtimeInstancePath;
  const backingIdentity = materialization.runtimeIdentityByElementId.get(elementId);
  const receipt = (backingSource: QualifiedIdentity, ids: readonly string[], backing: "root" | "module") =>
    makeReceipt(materialization, node, selection, { elementId, callerInstanceId: caller.id, ids, backingSource, backing }, version);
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


/** Definition-local Source borrows the already proven unique runtime path,
 * never a nearby declaration, another instance or a public-name guess. */
export const proveGraphDefinitionLineRead = (
  compiled: CompiledDslDocument, definition: ModuleDefinitionSemantic, statementId: string,
  node: TypedScalarExpression, selected: { path: readonly string[]; ids: readonly string[] }
) => {
  const authority = graphReadAuthority(compiled);
  if (!authority || !plainLength(node) || !node.elementId) return null;
  const { runtime, materialization, root, map } = authority;
  const rootDoc = runtime.documentFor(root.documentId);
  if (definition.identity?.documentId !== root.documentId || definition.identity.localIdentity !== definition.statementId ||
      rootDoc?.moduleSemanticAnalysis.definitionsByStatementId.get(definition.statementId) !== definition ||
      rootDoc.statementIdByStatementIndex.get(definition.statementIndex) !== definition.statementId || !selected.ids.length ||
      selected.ids.length !== selected.path.length || definition.localScalars.length + selected.ids.length + 1 > 20_000) return null;
  const index = map.statementIndexByStatementId?.get(statementId);
  if (index === undefined || rootDoc.statementIdByStatementIndex.get(index) !== statementId ||
      map.statementIdByStatementIndex?.get(index) !== statementId) return null;
  const local = definition.localScalars.find(local => local.statementId === statementId && local.statementIndex === index);
  const ast = local?.initializer;
  const property = ast?.geometryProperties.length === 1 ? ast.geometryProperties[0] : undefined;
  const target = property?.target;
  if (!property || !ast || property.resolution !== "resolved" || target?.kind !== "sourceGeometryProperty" ||
      target.category !== "line" || target.property !== "length" || property.property !== "length" || !finalStage(target.stagePath) ||
      target.pointKey !== undefined || target.identity?.documentId !== root.documentId ||
      target.identity.localIdentity !== target.statementId ||
      rootDoc.statementIdByStatementIndex.get(target.statementIndex) !== target.statementId ||
      !sameSpan(ast.ast.span, node.span) || !sameSpan(property.span, node.span) ||
      !sameSpan(property.propertySpan, node.propertySpan) || !sameSpan(property.elementNameSpan, node.elementNameSpan)) return null;
  const versionId = moduleScalarDeclarationVersionIdFor(selected.path, definition.statementId, statementId);
  const version = compiled.bindingVersions?.versionsById.get(versionId);
  if (version?.kind !== "declare" || version.initializer !== node || version.id !== versionId ||
      version.bindingId !== moduleScalarBindingIdFor(selected.path, definition.statementId, statementId) ||
      version.control.kind !== "linear" || version.control.ownerChain.length ||
      version.initialState.kind === "poisoned") return null;
  const backing = materialization.originByRuntimeElementId.get(node.elementId);
  const backingIdentity = materialization.runtimeIdentityByElementId.get(node.elementId);
  const expectedPath = [...selected.path, target.statementId];
  if (backing?.kind !== "moduleBody" || backingIdentity?.kind !== "moduleBody" ||
      backing.sourceStatementIndex !== target.statementIndex || backing.sourceStatementId !== target.statementId ||
      !sameIdentity(backing.sourceIdentity, target.identity) || !sameIdentity(backing.moduleDefinitionIdentity, definition.identity) ||
      !sameRuntimePath(backing.runtimeInstancePath, selected.path) || !sameRuntimePath(backingIdentity.path, expectedPath) ||
      node.elementId !== materializedRuntimeElementId("moduleBody", expectedPath)) return null;
  return makeReceipt(materialization, node, { kind: "property", span: node.propertySpan }, {
    elementId: node.elementId, callerInstanceId: selected.ids[0]!, ids: selected.ids, backingSource: target.identity, backing: "module"
  }, version);
};

/** Exact root-owned mapped point read in a saved Graph. The actual selected
 * index/property are observed by the existing indexed-property evaluator. */
export const proveGraphRootMappedPointRead = (
  compiled: CompiledDslDocument, statementId: string, node: TypedScalarExpression
) => {
  const authority = graphReadAuthority(compiled);
  if (!authority || node.kind !== "geometryProperty" || node.type?.kind !== "number" || node.elementId !== null ||
      (node.property !== "x" && node.property !== "y") || node.geometryCollectionDeclaredMemberType !== "point" ||
      node.collectionValueId !== undefined || node.geometryValueOccurrence || node.geometryValueBinderId ||
      node.geometryCarryBindingId || node.forGroupOccurrenceTemplateElementId || node.stagePath !== undefined) return null;
  const { semantic, map, runtime, root } = authority;
  const namespace = compiled.sourceLexicalNamespace;
  const rootDoc = runtime.documentFor(root.documentId);
  const index = map.statementIndexByStatementId?.get(statementId);
  const version = compiled.bindingVersions?.versionsById.get(statementId);
  const statement = index === undefined ? undefined : compiled.statements[index];
  if (!namespace || !rootDoc || statement?.kind !== "typedDeclaration" || statement.bindingKind !== "const" ||
      statement.valueType?.kind !== "number" || index === undefined ||
      namespace.scopeIndex.scopeOfStatement.get(index) !== namespace.scopeIndex.rootScopeId ||
      map.statementIdByStatementIndex?.get(index) !== statementId || rootDoc.statementIdByStatementIndex.get(index) !== statementId ||
      compiled.bindingVersions?.requiresExecutionOrdering !== true || version?.kind !== "declare" ||
      version.bindingId !== bindingIdForStableStatementId(statementId) || version.initializer !== node ||
      version.control.kind !== "linear" || version.control.ownerChain.length || version.initialState.kind === "poisoned") return null;
  const argument = node.geometryCollectionPropertyArgument;
  const typed = argument?.target;
  const site = semantic.rootScalarExpressionsByStatementId.get(statementId)?.expression;
  const property = site?.geometryProperties.length === 1 ? site.geometryProperties[0] : undefined;
  const target = property?.target;
  if (argument?.kind !== "geometryReference" || argument.expectedGeometryType !== "point" ||
      typed?.kind !== "geometryCollectionIndex" || typed.geometryType !== "point" || !typed.index ||
      typed.index.kind !== "numberLiteral" || typed.index.type.kind !== "number" ||
      !Number.isSafeInteger(typed.index.value) || typed.index.value < 0 ||
      typed.stagePath !== undefined || typed.pointKey !== undefined || !typed.collectionValueId ||
      typed.statementId !== typed.collectionValueId || typed.targetSourceOrder !== node.targetSourceOrder ||
      typed.statementIndex !== typed.targetSourceOrder || property?.resolution !== "resolved" ||
      target?.kind !== "geometryCollectionIndexProperty" || target.elementInterfaceType !== "point" ||
      target.index.kind !== "numberLiteral" || !Object.is(target.index.value, typed.index.value) ||
      target.collectionLength !== typed.collectionLength ||
      property.property !== node.property || target.property !== node.property || target.stagePath !== undefined ||
      target.pointKey !== undefined || property.geometryName !== node.elementName ||
      !sameSpan(property.span, node.span) || !sameSpan(target.referenceSpan, node.span) ||
      !sameSpan(property.elementNameSpan, node.elementNameSpan) || !sameSpan(target.nameSpan, node.elementNameSpan) ||
      !sameSpan(property.propertySpan, node.propertySpan) || !sameSpan(target.index.span, typed.index.span) ||
      !target.occurrenceRange || target.occurrenceRange.start < node.elementNameSpan.end ||
      target.occurrenceRange.start >= typed.index.span.start || target.occurrenceRange.end <= typed.index.span.end ||
      target.occurrenceRange.end >= node.propertySpan.start) return null;

  const collections = compiled.moduleGeometryRuntime?.geometryCollectionNodesByValueId;
  const imported = target.collectionValueId.length <= 1_048_576
    ? parseGeometryArrayDeferredModuleExportId(target.collectionValueId) : null;
  let sourceCollectionId = typed.collectionValueId;
  let callerPath: readonly string[] = [];
  let selectedModuleInstanceIds: readonly string[] | undefined;
  let receiver: { nameSpan: DslSpan; memberSpan: DslSpan; member: string } | undefined;
  let ownerNamespace = namespace;
  let ownerDocument = rootDoc;
  let definitionIndex: number | null = null;
  if (imported) {
    const instance = semantic.instancesByStatementId.get(imported.instanceStatementId);
    const caller = proveModuleInstance(compiled, instance);
    const ast = site?.ast;
    const member = ast?.kind === "referenceAccess" ? ast.postfix[0] : undefined;
    if (!caller || caller.path.length !== 1 || !instance || caller.definition.exports.length > 20_000 ||
        target.targetSourceOrder !== instance.statementIndex ||
        ast?.kind !== "referenceAccess" || ast.postfix.length !== 3 || ast.receiver.kind !== "reference" ||
        ast.receiver.name !== instance.name || member?.kind !== "member" || member.optional ||
        member.name !== imported.exportName || ast.postfix[1]?.kind !== "index" || ast.postfix[2]?.kind !== "geometry" ||
        !sameSpan(ast.postfix[1].range, target.occurrenceRange) || !sameSpan(ast.postfix[2].nameRange, node.propertySpan) ||
        ast.receiver.nameSpan.start !== node.elementNameSpan.start || member.nameRange.end !== node.elementNameSpan.end) return null;
    const exports = caller.definition.exports.filter(candidate => candidate.name === imported.exportName);
    const exported = exports[0];
    const document = runtime.documentFor(caller.definition.identity?.documentId);
    if (exports.length !== 1 || exported?.kind !== "collection" || exported.valueType.elementType.kind !== "point" ||
        !document || !sameIdentity(exported.ownerModuleDefinitionIdentity, caller.definition.identity) ||
        exported.exportedIdentity?.documentId !== document.documentId ||
        exported.exportedIdentity.localIdentity !== exported.exportedStatementId ||
        document.statementIdByStatementIndex.get(exported.exportedStatementIndex) !== exported.exportedStatementId ||
        typed.collectionValueId !== moduleCollectionValueIdFor(caller.path, exported.exportedStatementId)) return null;
    sourceCollectionId = exported.exportedStatementId;
    callerPath = caller.path;
    selectedModuleInstanceIds = [caller.id];
    receiver = { nameSpan: ast.receiver.nameSpan, memberSpan: member.nameRange, member: member.name };
    ownerNamespace = document.sourceLexicalNamespace;
    ownerDocument = document;
    definitionIndex = caller.definition.statementIndex;
  } else if (target.collectionValueId !== typed.collectionValueId) return null;

  const arrays = ownerNamespace.geometryArraySemanticAnalysis;
  const owner = arrays?.valuesByStatementId.get(sourceCollectionId);
  if (!owner || arrays?.valuesByStatementIndex.get(owner.statementIndex) !== owner ||
      owner.statementId !== sourceCollectionId || owner.ownerModuleDefinitionStatementIndex !== definitionIndex ||
      owner.type.elementType !== "point" || owner.declaredValueType.kind !== "array" ||
      owner.declaredValueType.elementType.kind !== "point" ||
      ownerDocument.statementIdByStatementIndex.get(owner.statementIndex) !== owner.statementId ||
      !imported && (owner.statementIndex !== target.targetSourceOrder || owner.name !== node.elementName ||
        ownerNamespace.scopeIndex.scopeOfStatement.get(owner.statementIndex) !== ownerNamespace.scopeIndex.rootScopeId ||
        map.statementIdByStatementIndex?.get(owner.statementIndex) !== owner.statementId)) return null;

  const memberIndex = typed.index.value;
  const collection = collections?.get(typed.collectionValueId);
  const member = collection?.kind === "leaf" &&
    (typed.collectionLength === null || collection.targets.length === typed.collectionLength)
    ? collection.targets[typed.index.value] : undefined;
  const occurrence = member?.kind === "geometryValueMap" && member.declaredInterfaceType === "point"
    ? member.occurrence : undefined;
  const matchesMember = (candidate: typeof occurrence) => !!candidate && candidate.sourceStatementId === owner.statementId &&
    sameRuntimePath(candidate.instancePath, callerPath) && candidate.mappedMemberIndex === memberIndex &&
    candidate.runtimeGeneration === undefined;
  if (!occurrence || !matchesMember(occurrence)) return null;
  if (imported) {
    const alias = collections?.get(target.collectionValueId);
    const aliasMember = alias?.kind === "leaf" && collection?.kind === "leaf" && alias.targets.length === collection.targets.length
      ? alias.targets[typed.index.value] : undefined;
    if (aliasMember?.kind !== "geometryValueMap" || aliasMember.declaredInterfaceType !== "point" ||
        !matchesMember(aliasMember.occurrence)) return null;
  }
  return { node, index: typed.index, brackets: target.occurrenceRange, occurrence, receiver, selectedModuleInstanceIds,
    property: node.property === "x" ? "x" as const : "y" as const };
};

/** Root-range template identity for a Graph-selected generated length. Only
 * one real loop owns this first route; the evaluator supplies the ordinal. */
export const proveGraphRootGeneratedLineRead = (
  compiled: CompiledDslDocument, statementId: string, node: TypedScalarExpression
) => {
  const authority = graphReadAuthority(compiled);
  if (!authority || node.kind !== "geometryProperty" || node.type?.kind !== "number" ||
      node.property !== "length" || node.elementId !== null || !node.forGroupOccurrenceTemplateElementId ||
      node.forGroupOccurrenceIndex?.type?.kind !== "number" || node.forGroupOccurrencePointKey !== undefined ||
      node.forGroupInputBindingId !== undefined || node.geometryCarryBindingId !== undefined ||
      node.geometryValueOccurrence !== undefined || node.geometryValueBinderId !== undefined ||
      node.collectionValueId !== undefined || node.geometryCollectionPropertyArgument !== undefined ||
      !finalStage(node.stagePath)) return null;
  const { semantic, materialization, map, runtime, root } = authority;
  const rootDoc = runtime.documentFor(root.documentId);
  const namespace = compiled.sourceLexicalNamespace;
  const consumer = map.statementIndexByStatementId?.get(statementId);
  const version = compiled.bindingVersions?.versionsById.get(statementId);
  if (!rootDoc || !namespace || consumer === undefined || rootDoc.statementIdByStatementIndex.get(consumer) !== statementId ||
      map.statementIdByStatementIndex?.get(consumer) !== statementId ||
      namespace.scopeIndex.scopeOfStatement.get(consumer) !== namespace.scopeIndex.rootScopeId ||
      compiled.bindingVersions?.requiresExecutionOrdering !== true || version?.kind !== "declare" ||
      version.bindingId !== bindingIdForStableStatementId(statementId) || version.initializer !== node ||
      version.control.kind !== "linear" || version.control.ownerChain.length || version.initialState.kind === "poisoned") return null;
  const site = semantic.rootScalarExpressionsByStatementId.get(statementId)?.expression;
  const property = site?.geometryProperties.length === 1 ? site.geometryProperties[0] : undefined;
  const authored = property?.target;
  const templateId = node.forGroupOccurrenceTemplateElementId;
  const index = node.forGroupOccurrenceIndex;
  if (property?.resolution !== "resolved" || authored?.kind !== "forGroupOccurrenceProperty" ||
      authored.statementId !== templateId || authored.category !== "line" || authored.pointKey !== undefined ||
      authored.numericInputParameterKey !== undefined || !authored.index || !authored.occurrenceIndexSpan ||
      !authored.occurrenceRange || !finalStage(authored.stagePath) ||
      authored.identity?.documentId !== root.documentId || authored.identity.localIdentity !== authored.statementId ||
      property.property !== node.property || authored.property !== node.property || property.geometryName !== node.elementName ||
      !sameSpan(property.span, node.span) || !sameSpan(property.propertySpan, node.propertySpan) ||
      !sameSpan(property.elementNameSpan, node.elementNameSpan) || !sameSpan(authored.index.ast.span, index.span) ||
      !sameSpan(authored.occurrenceIndexSpan, index.span) || authored.occurrenceRange.start < node.elementNameSpan.end ||
      authored.occurrenceRange.end >= node.propertySpan.start || authored.occurrenceRange.start >= index.span.start ||
      authored.occurrenceRange.end <= index.span.end ||
      rootDoc.statementIdByStatementIndex.get(authored.statementIndex) !== templateId ||
      map.statementIdByStatementIndex?.get(authored.statementIndex) !== templateId ||
      map.elementIdByStatementIndex.get(authored.statementIndex) !== templateId ||
      materialization.originByRuntimeElementId.has(templateId) ||
      !Number.isFinite(node.targetSourceOrder) || node.targetSourceOrder! < 0 ||
      node.targetSourceOrder !== compiled.scalarExecutionPositionByRuntimeElementId?.get(templateId)) return null;
  const template = compiled.sourceElementsByStatementIndex.get(authored.statementIndex);
  const scope = namespace.scopeIndex.scopes.get(namespace.scopeIndex.scopeOfStatement.get(authored.statementIndex) ?? "");
  const statementInfo = map.byElementId.get(templateId);
  const parentIndex = statementInfo?.enclosing?.statementIndex;
  const loop = parentIndex === undefined ? undefined : compiled.sourceElementsByStatementIndex.get(parentIndex);
  const loopStatement = parentIndex === undefined ? undefined : compiled.statements[parentIndex];
  if (template?.type !== "line" || template.id !== templateId || scope?.kind !== "forGroup" ||
      scope.parentId !== namespace.scopeIndex.rootScopeId || statementInfo?.kind !== "element" ||
      statementInfo.statementIndex !== authored.statementIndex || statementInfo.sourceRevision !== root.sourceRevision ||
      parentIndex === undefined || scope.openingStatementIndex !== parentIndex ||
      loop?.type !== "forGroup" || template.parentGroupId !== loop.id ||
      rootDoc.statementIdByStatementIndex.get(parentIndex) !== loop.id ||
      map.elementIdByStatementIndex.get(parentIndex) !== loop.id ||
      materialization.originByRuntimeElementId.has(loop.id) || loopStatement?.kind !== "element" ||
      loopStatement.type !== "forGroup" || !loopStatement.payloadSpans.min || !loopStatement.payloadSpans.max ||
      !loopStatement.payloadSpans.step || loopStatement.forCarries?.length) return null;
  return { node, index, brackets: authored.occurrenceRange, templateId, loopId: loop.id };
};


/** Exact Graph-local final carry consumer. This establishes the plan and
 * actual Module owner, not successful retirement (observed by each engine). */
export const proveGraphDefinitionCarryRead = (
  compiled: CompiledDslDocument, definition: ModuleDefinitionSemantic, statementId: string,
  node: TypedScalarExpression, selected: { path: readonly string[]; ids: readonly string[] }
) => {
  const authority = graphReadAuthority(compiled);
  if (!authority || node.kind !== "geometryProperty" || node.type?.kind !== "number" ||
      node.elementId !== null || node.property !== "startAngleDeg" || !node.geometryCarryBindingId ||
      node.geometryCarryPointKey !== undefined || node.geometryValueOccurrence || node.geometryValueBinderId ||
      node.collectionValueId !== undefined || node.geometryCollectionPropertyArgument ||
      node.forGroupOccurrenceTemplateElementId || node.stagePath !== undefined) return null;
  const { runtime, materialization, root, map } = authority;
  const rootDoc = runtime.documentFor(root.documentId);
  const index = map.statementIndexByStatementId?.get(statementId);
  const planCost = definition.localScalars.length + (definition.immutableCarries?.length ?? 0) + selected.ids.length;
  if (!rootDoc || !selected.ids.length || selected.ids.length !== selected.path.length || planCost >= 20_000 ||
      definition.identity?.documentId !== root.documentId || definition.identity.localIdentity !== definition.statementId ||
      rootDoc.moduleSemanticAnalysis.definitionsByStatementId.get(definition.statementId) !== definition ||
      rootDoc.statementIdByStatementIndex.get(definition.statementIndex) !== definition.statementId ||
      index === undefined || rootDoc.statementIdByStatementIndex.get(index) !== statementId ||
      map.statementIdByStatementIndex?.get(index) !== statementId) return null;
  const ast = definition.localScalars.find(local => local.statementId === statementId && local.statementIndex === index)?.initializer;
  const property = ast?.geometryProperties.length === 1 ? ast.geometryProperties[0] : undefined;
  const target = property?.target;
  if (!ast || property?.resolution !== "resolved" || target?.kind !== "geometryCarry" || target.geometryKind !== "path" ||
      target.bindingId !== bindingIdForStableStatementId(target.statementId) ||
      target.pointKey !== undefined || target.property !== node.property || property.property !== node.property ||
      !sameSpan(ast.ast.span, node.span) || !sameSpan(property.span, node.span) ||
      !sameSpan(property.propertySpan, node.propertySpan) || !sameSpan(property.elementNameSpan, node.elementNameSpan)) return null;
  const carry = definition.immutableCarries?.find(entry => entry.bindingId === target.bindingId &&
    entry.statementIndex === target.statementIndex);
  const owner = carry && compiled.statements[carry.statementIndex];
  if (!carry || carry.valueType.kind !== "path" || carry.statementIndex >= index ||
      rootDoc.statementIdByStatementIndex.get(carry.statementIndex) !== carry.statementId ||
      owner?.kind !== "element" || owner.type !== "forGroup" || !owner.forCarries?.[carry.carryIndex] ||
      owner.forCarries[carry.carryIndex]!.name !== carry.name) return null;
  const elementId = materializedRuntimeElementId("moduleBody", [...selected.path, carry.statementId]);
  const origin = materialization.originByRuntimeElementId.get(elementId);
  const identity = materialization.runtimeIdentityByElementId.get(elementId);
  const execution = compiled.moduleForGroupExecutionOwnerByElementId?.get(elementId);
  const ownerStatementId = moduleOwnerIdFor(selected.path, carry.statementId);
  const carryBindingId = moduleCarryBindingIdFor(selected.path, target.bindingId);
  const plan = compiled.bindingVersions?.immutableForGroups?.get(ownerStatementId);
  if (origin?.kind !== "moduleBody" || identity?.kind !== "moduleBody" ||
      origin.sourceStatementIndex !== carry.statementIndex || origin.sourceStatementId !== carry.statementId ||
      !sameIdentity(origin.moduleDefinitionIdentity, definition.identity) ||
      !sameIdentity(origin.sourceIdentity, { documentId: root.documentId, localIdentity: carry.statementId }) ||
      !sameRuntimePath(origin.runtimeInstancePath, selected.path) || !sameRuntimePath(identity.path, [...selected.path, carry.statementId]) ||
      !execution || execution.elementId !== elementId || execution.ownerStatementId !== ownerStatementId ||
      !plan || plan.ownerStatementId !== ownerStatementId || execution.scopeId !== plan.executionOwner?.scopeId ||
      execution.iterationBindingId !== plan.executionOwner.iterationBindingId ||
      plan.geometryCarries?.length !== 1 || plan.geometryCarries[0]?.bindingId !== carryBindingId ||
      node.geometryCarryBindingId !== carryBindingId) return null;
  const lowered = plan.geometryCarries[0]!;
  const next = lowered.nextTarget;
  // Only direct next targets are eligible. An implicit generated target
  // needs an exact compile-owned template under this exact Module loop.
  if (lowered.declaredType.kind !== "path" ||
      (next.kind !== undefined && next.kind !== "drawable" && next.kind !== "forGroupOccurrence") ||
      !next.statementId || next.geometryType !== "path" || next.pointKey !== undefined || !finalStage(next.stagePath)) return null;
  let generatedNextTemplateId: string | undefined;
  if (next.kind === "forGroupOccurrence") {
    const elements = compiled.document?.elements;
    // Charge the complete possible search before looking at any template.
    if (!elements || elements.length > 20_000 - planCost) return null;
    const template = elements.find(candidate => candidate.id === next.templateElementId);
    const templateOrigin = materialization.originByRuntimeElementId.get(next.templateElementId);
    if (next.index !== null || next.statementId !== next.templateElementId ||
        !template || template.parentGroupId !== elementId || templateOrigin?.kind !== "moduleBody" ||
        !sameRuntimePath(templateOrigin.runtimeInstancePath, selected.path) ||
        !sameIdentity(templateOrigin.moduleDefinitionIdentity, definition.identity)) return null;
    generatedNextTemplateId = next.templateElementId;
  }
  const versionId = moduleScalarDeclarationVersionIdFor(selected.path, definition.statementId, statementId);
  const version = compiled.bindingVersions?.versionsById.get(versionId);
  if (version?.kind !== "declare" || version.initializer !== node || version.id !== versionId ||
      version.bindingId !== moduleScalarBindingIdFor(selected.path, definition.statementId, statementId) ||
      version.control.kind !== "linear" || version.control.ownerChain.length || version.initialState.kind === "poisoned" ||
      version.sourceOrder < lowered.nextSourceOrder) return null;
  // The immutable carry plan may place its exit just before the first
  // post-loop scalar read, while the same scope's scheduler owner spans
  // the full loop. Admit that exact compiler boundary only for the
  // generated direct-next case and its immediate scalar consumer.
  if (plan.executionOwner.exitSourceOrder !== execution.exitSourceOrder &&
      (!generatedNextTemplateId || plan.executionOwner.exitSourceOrder !== version.sourceOrder - 0.5 ||
        plan.executionOwner.exitSourceOrder >= execution.exitSourceOrder)) return null;
  return makeReceipt(materialization, node, {
    kind: "carryProperty", span: node.propertySpan, carryBindingId, ownerStatementId, nextElementId: next.statementId,
    ...(generatedNextTemplateId ? { generatedNextTemplateId } : {})
  }, { elementId, callerInstanceId: selected.ids[0]!, ids: selected.ids, backingSource: origin.sourceIdentity!, backing: "module" }, version);
};
