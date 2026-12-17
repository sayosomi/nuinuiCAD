import { formatDslReferencePath, resolveSourceLexicalPath, sourceNamespaceScopeIdForDeclaration } from "@nuinuicad/nui-language";
import type { DslReferencePickSourceAnchor, SourceLexicalNamespaceIndex } from "@nuinuicad/nui-language";
import type { ModuleOrigin, ModuleMaterialization } from "@nuinuicad/nui-language";
import type { ElementId } from "../types/geometry";
import {
  isSemanticGeometryCandidateAllowed,
  sourceReferenceForRuntimeElement,
  sourceReferenceBaseForProvenMember,
  sourceReferenceForProvenGeneratedPart,
  type CanonicalGeometrySourceReference,
  type ModuleSemanticCandidateContext
} from "./moduleSemanticCandidateBoundary";

const moduleDefinitionForScope = (
  context: ModuleSemanticCandidateContext,
  scopeId: string
): string | null => {
  const scopes = context.sourceLexicalNamespace?.scopeIndex.scopes;
  if (!scopes) return null;
  let current: string | null = scopeId;
  while (current) {
    if (current.startsWith("module:")) return current.slice("module:".length);
    current = scopes.get(current)?.parentId ?? null;
  }
  return null;
};

const lexicalDeclarationPath = (
  namespace: SourceLexicalNamespaceIndex,
  useIndex: number,
  statementId: string
) => {
  const declaration = namespace.allDeclarations.find((item) => item.statementId === statementId);
  if (!declaration) return null;
  const segments = [declaration.name];
  const resolves = (absolute: boolean) => {
    const lookup = resolveSourceLexicalPath(namespace, useIndex, { absolute, segments });
    return lookup.kind === "resolved" && lookup.declaration.statementId === statementId;
  };
  let scopeId: string | null = declaration.scopeId;
  while (scopeId !== null) {
    if (resolves(false)) return { path: { absolute: false, segments }, declaration };
    if (scopeId === namespace.scopeIndex.rootScopeId && resolves(true)) return { path: { absolute: true, segments }, declaration };
    const scope = namespace.scopeIndex.scopes.get(scopeId);
    if (!scope || (scope.kind !== "group" && scope.kind !== "extract")) break;
    const owner = namespace.allDeclarations.find((item) => sourceNamespaceScopeIdForDeclaration(item) === scopeId);
    if (!owner) break;
    segments.unshift(owner.name);
    scopeId = scope.parentId;
  }
  return null;
};

const proxyTargetOrigin = ({
  candidateOrigin,
  target,
  context
}: {
  candidateOrigin: ModuleOrigin | undefined;
  target: DslReferencePickSourceAnchor;
  context: ModuleSemanticCandidateContext;
}): ModuleOrigin | null => {
  if (!candidateOrigin || candidateOrigin.kind !== "moduleBody") return null;
  const targetModuleDefinitionStatementId = moduleDefinitionForScope(context, target.scopeId);
  if (!targetModuleDefinitionStatementId) return null;

  if (candidateOrigin.moduleDefinitionStatementId === targetModuleDefinitionStatementId) {
    return {
      kind: "moduleBody",
      sourceStatementId: target.statementId,
      sourceStatementIndex: target.statementIndex,
      moduleDefinitionStatementId: targetModuleDefinitionStatementId,
      callerModuleDefinitionStatementId: null,
      instancePath: candidateOrigin.instancePath
    };
  }

  const nestedInstanceStatementId = candidateOrigin.instancePath.at(-1);
  const nestedInstance = nestedInstanceStatementId
    ? context.moduleSemanticAnalysis?.instancesByStatementId.get(nestedInstanceStatementId)
    : undefined;
  if (nestedInstance?.callerModuleDefinitionStatementId !== targetModuleDefinitionStatementId) {
    return null;
  }

  return {
    kind: "moduleBody",
    sourceStatementId: target.statementId,
    sourceStatementIndex: target.statementIndex,
    moduleDefinitionStatementId: targetModuleDefinitionStatementId,
    callerModuleDefinitionStatementId: null,
    instancePath: candidateOrigin.instancePath.slice(0, -1)
  };
};

const contextForSourceTarget = ({
  candidateElementId,
  target,
  context,
  proxyElementId
}: {
  candidateElementId: ElementId;
  target: DslReferencePickSourceAnchor;
  context: ModuleSemanticCandidateContext;
  proxyElementId: ElementId;
}): ModuleSemanticCandidateContext => {
  const statementInfoByElementId = new Map(context.statementInfoByElementId ?? []);
  statementInfoByElementId.set(proxyElementId, { statementIndex: target.statementIndex });

  const materialization = context.moduleMaterialization;
  if (!materialization) return { ...context, statementInfoByElementId };
  const candidateOrigin = materialization.originByRuntimeElementId.get(candidateElementId);
  const targetOrigin = proxyTargetOrigin({ candidateOrigin, target, context });
  if (!targetOrigin) return { ...context, statementInfoByElementId };

  const originByRuntimeElementId = new Map(materialization.originByRuntimeElementId);
  originByRuntimeElementId.set(proxyElementId, targetOrigin);
  const moduleMaterialization: ModuleMaterialization = {
    ...materialization,
    originByRuntimeElementId
  };
  return { ...context, moduleMaterialization, statementInfoByElementId };
};

/**
 * Reuses the existing element-target Module semantic boundary for a Source
 * target that does not necessarily have runtime geometry. The proxy target is
 * candidate-local: when the target is inside a Module definition its concrete
 * instance path is projected from that candidate, so private and direct nested
 * export rules remain exactly the rules owned by moduleSemanticCandidateBoundary.
 */
export const sourceReferenceForRuntimeElementAtSourceAnchor = ({
  runtimeElementId,
  target,
  context,
  pointKey,
  occurrenceIndex
}: {
  runtimeElementId: ElementId;
  target: DslReferencePickSourceAnchor;
  context: ModuleSemanticCandidateContext;
  pointKey?: string;
  occurrenceIndex?: number;
}): CanonicalGeometrySourceReference | null => {
  const origin = context.moduleMaterialization?.originByRuntimeElementId.get(runtimeElementId);
  const namespace = context.sourceLexicalNamespace;
  if (origin?.kind !== "moduleBody" || !namespace) return null;
  const localDefinition = moduleDefinitionForScope(context, target.scopeId);
  const originDocumentId = origin.moduleDefinitionIdentity?.documentId ?? origin.moduleDefinitionDocumentId;
  if (localDefinition === origin.moduleDefinitionStatementId &&
      (originDocumentId === undefined || originDocumentId === context.moduleRuntimeContext?.rootDocumentId)) {
    if (origin.sourceStatementId === target.statementId) return null;
    const lexical = lexicalDeclarationPath(namespace, target.statementIndex, origin.sourceStatementId);
    if (!lexical) return null;
    const { path, declaration } = lexical;
    const reference = context.stagedAuthoredMembers && declaration.statement.kind === "element" && declaration.statement.extractPart
      ? sourceReferenceForProvenGeneratedPart(namespace, target.statementIndex, path, declaration)
      : { base: formatDslReferencePath(path) };
    return reference ? {
      ...reference,
      ...(pointKey ? { pointKey } : {}),
      ...(occurrenceIndex !== undefined ? { occurrenceIndex } : {})
    } : null;
  }
  const proxyElementId = `__reference-pick-source-target__:${target.statementId}`;
  const proxyContext = contextForSourceTarget({
    candidateElementId: runtimeElementId,
    target,
    context,
    proxyElementId
  });
  if (!isSemanticGeometryCandidateAllowed({
    candidateElementId: runtimeElementId,
    targetElementId: proxyElementId,
    context: proxyContext
  })) return null;
  const reference = sourceReferenceForRuntimeElement({
    runtimeElementId,
    targetElementId: proxyElementId,
    context: proxyContext,
    pointKey,
    occurrenceIndex
  });
  if (!reference) return null;
  const instanceId = origin.instancePath.at(-1);
  const definition = origin.moduleDefinitionIdentity && context.moduleRuntimeContext
    ? context.moduleRuntimeContext.definitionFor(origin.moduleDefinitionIdentity)
    : context.moduleSemanticAnalysis?.definitionsByStatementId.get(origin.moduleDefinitionStatementId);
  const exported = definition?.exports.find((item) => item.exportedStatementId === origin.sourceStatementId);
  const lexical = instanceId && lexicalDeclarationPath(namespace, target.statementIndex, instanceId);
  return lexical && exported ? {
    ...reference,
    ...sourceReferenceBaseForProvenMember(lexical.path, exported.name, context.stagedAuthoredMembers)
  } : null;
};
