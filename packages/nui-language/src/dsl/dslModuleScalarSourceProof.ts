import { directScalarParameterForExport, directExportParameterName, scalarPublicSlotBackingMatches } from "./moduleDirectParameterExport";
import { sourceOperationGraphDocument } from "../document/sourceOperationAuthority";
import { sameDocumentSourceIdentity, type DocumentQualifiedSemanticIdentity } from "../document/multiDocumentPrimitives";
import { moduleOwnerIndexOf } from "./moduleSemanticAnalysis";
import { materializedRuntimeIdentityKey, materializedRuntimeElementId } from "./moduleMaterialization";
import { moduleScalarExportBindingIdentityFor } from "../scalars/moduleScalarRuntime";
import type { ModuleInstanceSemantic, ModuleScalarReference } from "./moduleSemanticTypes";
import type { CompiledDslDocument } from "./dslDocument";
import { proveImportedModuleCallee } from "./dslReferenceSpellingImportedCallee";
import { referenceSpellingGroupPath } from "./dslReferenceSpellingSite";
import type { SourceSnapshot } from "./logicalStatementSourceMap";
import type { DslSpan } from "./dslTypes";
import type { TypedScalarExpression } from "../scalars/typedExpressionAst";

type Primitive = "number" | "boolean" | "string";
const primitive = (kind: string | undefined): kind is Primitive =>
  kind === "number" || kind === "boolean" || kind === "string";
const sameSpan = (left: DslSpan, right: DslSpan) => left.start === right.start && left.end === right.end;

/** Reads only the selected parsed statement and its existing compiler identities. */
export const sameRuntimePath = (left: readonly string[] | undefined, right: readonly string[]) =>
  !!left && left.length === right.length && left.every((value, i) => value === right[i]);

export const proveModuleInstance = (compiled: CompiledDslDocument, instance: ModuleInstanceSemantic | undefined) => {
  const semantic = compiled.moduleSemanticAnalysis;
  const runtime = compiled.moduleRuntimeContext;
  const materialization = compiled.moduleMaterialization;
  if (!semantic || !materialization || !instance?.callee || instance.calleeResolution !== "resolved" ||
      instance.callerModuleDefinitionStatementId !== null ||
      compiled.statements[instance.statementIndex]?.kind !== "moduleInstance" ||
      compiled.statementMap?.statementIdByStatementIndex?.get(instance.statementIndex) !== instance.statementId) return null;
  const callee = instance.callee;
  const definition = runtime
    ? runtime.definitionFor(callee.definitionIdentity)
    : semantic.definitionsByStatementId.get(callee.definitionStatementId);
  if (!definition || definition.statementId !== callee.definitionStatementId) return null;
  const path = runtime ? runtime.runtimePathForInstance([], instance) : [instance.statementId];
  const id = materializedRuntimeElementId("moduleInstance", path);
  const origin = materialization.originByRuntimeElementId.get(id);
  const identity = materialization.runtimeIdentityByElementId.get(id);
  if (origin?.kind !== "moduleInstance" || identity?.kind !== "moduleInstance" ||
      origin.sourceStatementId !== instance.statementId || origin.sourceStatementIndex !== instance.statementIndex ||
      origin.moduleDefinitionStatementId !== definition.statementId ||
      origin.callerModuleDefinitionStatementId !== null || !sameRuntimePath(origin.instancePath, [instance.statementId]) ||
      !sameRuntimePath(origin.runtimeInstancePath ?? origin.instancePath, path) || !sameRuntimePath(identity.path, path) ||
      runtime && (!instance.identity || !callee.definitionIdentity ||
        instance.identity.documentId !== runtime.rootDocumentId ||
        !origin.sourceIdentity || origin.sourceIdentity.documentId !== instance.identity.documentId ||
        origin.sourceIdentity.localIdentity !== instance.identity.localIdentity ||
        !origin.moduleDefinitionIdentity || origin.moduleDefinitionIdentity.documentId !== callee.definitionIdentity.documentId ||
        origin.moduleDefinitionIdentity.localIdentity !== callee.definitionIdentity.localIdentity)) return null;
  return { id, path, definition };
};

/** Prove a materialized body's complete graph-backed call chain from an
 * exact root instance. Verify every document-qualified call/definition and
 * the terminal authored owner against independent runtime identity maps.
 * This is bounded by the selected occurrence depth, not by all geometry. */
export const proveGraphModuleBodyOrigin = (
  compiled:CompiledDslDocument, rootInstance:ModuleInstanceSemantic, elementId:string
) => {
  const runtime=compiled.moduleRuntimeContext,materialization=compiled.moduleMaterialization;
  const selected=proveModuleInstance(compiled,rootInstance);
  const origin=materialization?.originByRuntimeElementId.get(elementId);
  if(!runtime||!materialization||!selected||origin?.kind!=="moduleBody"||
    !rootInstance.callee?.definitionIdentity||!origin.instancePath.length||
    origin.instancePath[0]!==rootInstance.statementId)return null;
  const sameIdentity=(a:DocumentQualifiedSemanticIdentity<string>|null|undefined,b:DocumentQualifiedSemanticIdentity<string>|null|undefined)=>
    !!a&&!!b&&a.documentId===b.documentId&&a.localIdentity===b.localIdentity;
  const root=sourceOperationGraphDocument(runtime,runtime.rootDocumentId);
  const rootOrigin=materialization.originByRuntimeElementId.get(selected.id);
  const rootIdentity=materialization.runtimeIdentityByElementId.get(selected.id);
  if(root.status!=="ready"||root.document.statementIdByStatementIndex.get(rootInstance.statementIndex)!==rootInstance.statementId||
    root.document.statements[rootInstance.statementIndex]?.kind!=="moduleInstance"||
    moduleOwnerIndexOf(root.document.statements,rootInstance.statementIndex)!==null||
    rootOrigin?.kind!=="moduleInstance"||rootOrigin.sourceDocumentId!==root.document.documentId||
    !rootOrigin.source||!sameDocumentSourceIdentity(rootOrigin.source,root.document.sourceIdentity)||
    rootOrigin.callerModuleDefinitionIdentity!=null||rootOrigin.callerModuleDefinitionDocumentId!=null||
    rootIdentity?.kind!=="moduleInstance"||rootIdentity.key!==materializedRuntimeIdentityKey("moduleInstance",selected.path)||
    !sameRuntimePath(rootIdentity.path,selected.path))return null;
  let call=rootInstance,definition=selected.definition,definitionIdentity=rootInstance.callee.definitionIdentity;
  let path=selected.path;
  for(let i=1;i<origin.instancePath.length;i++){
    const owner=sourceOperationGraphDocument(runtime,definitionIdentity.documentId);
    if(owner.status!=="ready"||owner.document.statementIdByStatementIndex.get(definition.statementIndex)!==definition.statementId)return null;
    const childId=origin.instancePath[i]!;
    const child=runtime.instanceFor({documentId:definitionIdentity.documentId,localIdentity:childId});
    if(!child?.identity||child.identity.documentId!==definitionIdentity.documentId||child.statementId!==childId||
      child.calleeResolution!=="resolved"||!child.callee?.definitionIdentity||
      child.callerModuleDefinitionStatementId!==definition.statementId||
      !sameIdentity(child.callerModuleDefinitionIdentity,definitionIdentity)||
      owner.document.statements[child.statementIndex]?.kind!=="moduleInstance"||
      owner.document.statementIdByStatementIndex.get(child.statementIndex)!==childId||
      moduleOwnerIndexOf(owner.document.statements,child.statementIndex)!==definition.statementIndex)return null;
    path=runtime.runtimePathForInstance(path,child);
    const containerId=materializedRuntimeElementId("moduleInstance",path);
    const childOrigin=materialization.originByRuntimeElementId.get(containerId);
    const childIdentity=materialization.runtimeIdentityByElementId.get(containerId);
    const next=runtime.definitionFor(child.callee.definitionIdentity);
    if(!next||next.statementId!==child.callee.definitionStatementId||
      childOrigin?.kind!=="moduleInstance"||childIdentity?.kind!=="moduleInstance"||
      !sameRuntimePath(childOrigin.instancePath,origin.instancePath.slice(0,i+1))||
      !sameRuntimePath(childOrigin.runtimeInstancePath,path)||!sameRuntimePath(childIdentity.path,path)||
      childIdentity.key!==materializedRuntimeIdentityKey("moduleInstance",path)||
      childOrigin.sourceStatementIndex!==child.statementIndex||childOrigin.sourceStatementId!==childId||
      childOrigin.sourceDocumentId!==owner.document.documentId||!childOrigin.source||
      !sameDocumentSourceIdentity(childOrigin.source,owner.document.sourceIdentity)||
      childOrigin.moduleDefinitionStatementId!==next.statementId||childOrigin.callerModuleDefinitionStatementId!==definition.statementId||
      !sameIdentity(childOrigin.sourceIdentity,child.identity)||
      !sameIdentity(childOrigin.moduleDefinitionIdentity,child.callee.definitionIdentity)||
      !sameIdentity(childOrigin.callerModuleDefinitionIdentity,definitionIdentity))return null;
    call=child;definition=next;definitionIdentity=child.callee.definitionIdentity;
  }
  const terminal=sourceOperationGraphDocument(runtime,definitionIdentity.documentId);
  if(terminal.status!=="ready"||!origin.source||!origin.sourceIdentity||
    origin.sourceDocumentId!==definitionIdentity.documentId||
    !sameDocumentSourceIdentity(terminal.document.sourceIdentity,origin.source)||
    terminal.document.statementIdByStatementIndex.get(definition.statementIndex)!==definition.statementId||
    !sameIdentity(origin.moduleDefinitionIdentity,definitionIdentity)||
    origin.moduleDefinitionStatementId!==definition.statementId||
    origin.callerModuleDefinitionStatementId!==call.callerModuleDefinitionStatementId||
    origin.sourceIdentity.documentId!==definitionIdentity.documentId||origin.sourceIdentity.localIdentity!==origin.sourceStatementId||
    terminal.document.statementIdByStatementIndex.get(origin.sourceStatementIndex)!==origin.sourceStatementId||
    moduleOwnerIndexOf(terminal.document.statements,origin.sourceStatementIndex)!==definition.statementIndex||
    !sameRuntimePath(origin.runtimeInstancePath,path))return null;
  const bodyPath=[...path,origin.sourceStatementId];
  const identity=materialization.runtimeIdentityByElementId.get(elementId);
  if(identity?.kind!=="moduleBody"||!sameRuntimePath(identity.path,bodyPath)||
    identity.key!==materializedRuntimeIdentityKey("moduleBody",bodyPath)||
    elementId!==materializedRuntimeElementId("moduleBody",bodyPath))return null;
  return {origin,document:terminal.document,path,definition};
};

/** The explicit source edit borrows the existing current graph, never a
 * live dependency read. Imported callers also borrow the verified Example route. */
export const proveGraphArgumentCallee = (
  source: SourceSnapshot, compiled: CompiledDslDocument, useIndex: number, instance: ModuleInstanceSemantic | undefined
) => {
  const runtime = compiled.moduleRuntimeContext;
  const namespace = compiled.sourceLexicalNamespace;
  const root = runtime?.documentFor(runtime.rootDocumentId);
  const callee = instance?.callee;
  if (!runtime?.valid || !namespace || root?.source.kind !== "root-current" || root.source.sourceRevision !== source.sourceRevision ||
      root.source.normalizedSource !== source.normalizedSource || !instance || !callee ||
      instance.statementIndex !== useIndex || instance.callerModuleDefinitionStatementId !== null ||
      root.statementIdByStatementIndex.get(useIndex) !== instance.statementId) return null;
  if (instance.authoredCalleeImport) return proveImportedModuleCallee(source, compiled, useIndex);
  if (referenceSpellingGroupPath(compiled, namespace, namespace.scopeIndex.scopeOfStatement.get(useIndex),
    namespace.scopeIndex.rootScopeId, false) === null) return null;
  const proof = proveModuleInstance(compiled, instance);
  return proof && callee.definitionIdentity?.documentId === root.documentId &&
    root.statementIdByStatementIndex.get(proof.definition.statementIndex) === proof.definition.statementId ? proof : null;
};

export const proveModuleScalarBinding = (compiled: CompiledDslDocument, bindingId: string, versionId: string,
  type: Primitive, statementIndex: number) => {
  const binding = compiled.bindingAnalysis?.catalog.bindingsById.get(bindingId);
  const ids = compiled.bindingVersions?.versionIdsByBindingId.get(bindingId);
  const version = ids?.length === 1 && ids[0] === versionId ? compiled.bindingVersions?.versionsById.get(versionId) : undefined;
  if (!binding || binding.kind !== "typed" || binding.mutability !== "const" || binding.resolutionMode !== "preResolvedOnly" ||
      binding.declarationVersionId !== versionId || binding.statementIndex !== statementIndex || binding.declaredType?.kind !== type ||
      !version || version.kind !== "declare" || version.id !== versionId || version.bindingId !== bindingId ||
      version.declaredType.kind !== type || version.control.kind !== "linear" || version.control.ownerChain.length !== 0 ||
      version.initialState.kind === "poisoned" || !version.initializer) return null;
  return { proof: { bindingId, statementId: versionId, versionId, type }, version, initializer: version.initializer };
};

export const proveModuleScalarExportIdentity = (compiled: CompiledDslDocument, node: TypedScalarExpression, site: ModuleScalarReference | undefined) => {
  const semantic = compiled.moduleSemanticAnalysis;
  const target = site?.resolution === "resolved" ? site.target : undefined;
  if (!semantic || node.kind !== "reference" || !site || target?.kind !== "deferredModuleScalarExport" ||
      !sameSpan(site.nameSpan, node.nameSpan) || !sameSpan(target.referenceSpan, node.span) ||
      !primitive(target.declaredType.kind) || node.type?.kind !== target.declaredType.kind) return null;
  const instance = semantic.instancesByStatementId.get(target.instanceStatementId);
  const selected = proveModuleInstance(compiled, instance);
  if (!selected || !instance || instance.statementIndex !== target.instanceStatementIndex ||
      compiled.moduleRuntimeContext && (!target.instanceIdentity || !instance.identity ||
        target.instanceIdentity.documentId !== instance.identity.documentId ||
        target.instanceIdentity.localIdentity !== instance.identity.localIdentity ||
        target.exportedIdentity?.localIdentity !== target.exportedStatementId)) return null;
  // The public pre-resolved catalog seed is attached to the call site; the
  // declaration identity encoded in the runtime binding and version is foreign/local definition-owned.
  const exported = selected.definition.exports.find(item => item.kind === "scalar" &&
    item.name === target.exportName && item.exportedStatementId === target.exportedStatementId &&
    item.exportedStatementIndex === target.exportedStatementIndex);
  if (!exported || exported.kind !== "scalar" || exported.declaredType.kind !== target.declaredType.kind) return null;
  const identity=moduleScalarExportBindingIdentityFor(selected.path,selected.definition,exported);
  if(!identity||node.bindingId!==identity.bindingId)return null;
  const {bindingId,versionId}=identity;
  const direct=exported.sourceSlot?.directParameter&&directScalarParameterForExport(selected.definition,exported.sourceSlot);
  const runtime = compiled.moduleRuntimeContext;
  if (runtime) {
    const definitionIdentity = instance.callee?.definitionIdentity;
    const definingDocument = runtime.documentFor(definitionIdentity?.documentId);
    const declaration = definingDocument?.statements[target.exportedStatementIndex];
    if (!definitionIdentity || !definingDocument ||
        (!direct&&(declaration?.kind !== "typedDeclaration" ||
        definingDocument.statementIdByStatementIndex.get(target.exportedStatementIndex) !== target.exportedStatementId)) ||
        exported.exportedIdentity && (exported.exportedIdentity.documentId !== definitionIdentity.documentId ||
          exported.exportedIdentity.localIdentity !== target.exportedStatementId)) return null;
    const slot = exported.sourceSlot;
    if (slot) {
      const block = definingDocument.statements[slot.blockStatementIndex];
      const authored = block?.kind === "moduleExportBlock" ? block.entries[slot.entryIndex] : undefined;
      if (target.exportedIdentity?.documentId !== definitionIdentity.documentId ||
          exported.exportedIdentity?.documentId !== definitionIdentity.documentId ||
          !scalarPublicSlotBackingMatches(selected.definition,exported,slot)||
          (direct&&(declaration?.kind!=="moduleExportBlock"||!authored||directExportParameterName(authored)!==direct.name))||
          selected.definition.sourceExportEntries?.[slot.entryIndex] !== slot ||
          definingDocument.statementIdByStatementIndex.get(slot.blockStatementIndex) !== slot.blockStatementId ||
          block?.enclosing?.statementIndex !== selected.definition.statementIndex || authored?.name !== exported.name) return null;
    } else if (declaration?.kind!=="typedDeclaration"||!declaration.exported ||
        (target.exportedIdentity?.documentId !== definitionIdentity.documentId &&
          target.exportedIdentity?.documentId !== runtime.rootDocumentId)) return null;
  }
  const binding = proveModuleScalarBinding(compiled, bindingId, versionId, target.declaredType.kind, instance.statementIndex);
  if (!binding) return null;
  return { binding, selected, exported, target, instance, runtime };
};
