import { formatDslReferencePath, sourceModuleBodyGeometryScope, resolveSourceLexicalPath, sourceNamespaceScopeIdForDeclaration } from "@nuinuicad/nui-language";
import type { CompiledDslDocument, DslReferencePickTarget, DslReferencePickSourceAnchor, SourceLexicalNamespaceIndex } from "@nuinuicad/nui-language";
import type { ModuleOrigin, ModuleMaterialization } from "@nuinuicad/nui-language";
import type { ElementId } from "../types/geometry";
import {
  sourceReferenceForRuntimeElement,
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

/** This populated static slot is the only Pick surface proved for a
 * shadowed direct Module line. Use the physical operand, not caret spelling. */
export const shadowedModuleLinePickScope = (
  compiled: CompiledDslDocument, target: DslReferencePickTarget
): string | null => {
  const { sourceAnchor, range } = target;
  const namespace = compiled.sourceLexicalNamespace;
  const statement = compiled.statements[sourceAnchor.statementIndex];
  if (!namespace || target.expectedGeometryInterface !== "path" || target.role !== "geometry" ||
      statement?.kind !== "element" || statement.construction !== "intersection" || statement.extractPart) return null;
  const operand = statement.attrs.find(attr => attr.key === "line2");
  const span = operand?.physicalSpan ?? statement.payloadPhysicalSpans?.line2Id;
  if (!operand?.value || operand.value === "<?>" || span?.sourceRevision !== sourceAnchor.sourceRevision ||
      span.segments.length !== 1 || span.segments[0]?.from !== range.from || span.segments[0]?.to !== range.to) return null;
  const scope = namespace.scopeIndex.scopes.get(sourceAnchor.scopeId);
  const owner = sourceModuleBodyGeometryScope(namespace, sourceAnchor.statementIndex);
  return owner?.staticUse && scope?.kind === "group" && scope.parentId === owner.scopeId ? owner.scopeId : null;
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
  occurrenceIndex,
  shadowedLineScope
}: {
  runtimeElementId: ElementId;
  target: DslReferencePickSourceAnchor;
  context: ModuleSemanticCandidateContext;
  pointKey?: string;
  occurrenceIndex?: number;
  shadowedLineScope?: string | null;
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
    if (!lexical && shadowedLineScope === `module:${localDefinition}`) {
      const declaration = namespace.allDeclarations.find(item => item.statementId === origin.sourceStatementId);
      if (declaration?.scopeId !== shadowedLineScope || declaration.kind !== "geometry" ||
          declaration.statement.kind !== "element" || declaration.statement.construction !== "segment") return null;
      const bare = resolveSourceLexicalPath(namespace, target.statementIndex, { absolute: false, segments: [declaration.name] });
      if (bare.kind !== "resolved" || bare.declaration.kind !== "geometry" || bare.declaration.scopeId !== target.scopeId ||
          bare.declaration.statementId === declaration.statementId || bare.declaration.statement.kind !== "element" ||
          bare.declaration.statement.category !== "line" || bare.declaration.statement.extractPart) return null;
      const path = { absolute: false, moduleBody: true as const, segments: ["module", declaration.name] };
      const rooted = resolveSourceLexicalPath(namespace, target.statementIndex, path, { moduleBodyGeometry: true });
      return rooted.kind === "resolved" && rooted.declaration.statementId === declaration.statementId
        ? { base: formatDslReferencePath(path) } : null;
    }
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
  const reference = sourceReferenceForRuntimeElement({
    runtimeElementId,
    targetElementId: proxyElementId,
    context: proxyContext,
    pointKey,
    occurrenceIndex
  });
  if (!reference) return null;
  const definition = origin.moduleDefinitionIdentity && context.moduleRuntimeContext
    ? context.moduleRuntimeContext.definitionFor(origin.moduleDefinitionIdentity)
    : context.moduleSemanticAnalysis?.definitionsByStatementId.get(origin.moduleDefinitionStatementId);
  const exported = definition?.exports.find((item) => item.exportedStatementId === origin.sourceStatementId);
  // Reuse the boundary's exact instance spelling rather than choosing a
  // second path here. This Source-anchor route still requires a public export.
  return exported ? reference : null;
};
