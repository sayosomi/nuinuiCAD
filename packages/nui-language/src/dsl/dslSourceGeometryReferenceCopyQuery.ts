import type { CompiledDslDocument } from "./dslDocument";
import type { SourceSnapshot } from "./logicalStatementSourceMap";
import { authoredGeometrySemanticCandidates, exactAuthoredGeometryRange, sourceAndCompiledMatch } from "./dslAuthoredGeometrySemanticSites";
import { preferredDslCaretHits } from "./dslCaretTarget";
import { referenceSpellingGroupPath } from "./dslReferenceSpellingSite";
import { formatDslReferencePath, parseDslAuthoredGeometryOperandReference, parseDslSourceReference, type DslReferencePath } from "./dslReferenceTokens";
import { resolveAuthoredSourceGeometryDeclaration, resolveSourceGeneratedPart, resolveSourceLexicalPath } from "./sourceLexicalNamespaceIndex";
import { resolveModuleLexicalPath } from "./moduleLexicalResolution";
import type { ModuleGeometrySourceTarget } from "./moduleSemanticTypes";

export type DslSourceGeometryReferenceCopyChoice = { text: string; kind: "full" | "equivalent" | "whole" };

export const queryDslSourceGeometryReferenceCopy = (
  source: SourceSnapshot, compiled: CompiledDslDocument, caret: number
): DslSourceGeometryReferenceCopyChoice[] => {
  const namespace = compiled.sourceLexicalNamespace;
  const analysis = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
  const map = compiled.statementMap;
  if (!sourceAndCompiledMatch(source, compiled) || compiled.majorVersion !== 1 || !namespace || !map ||
      !Number.isSafeInteger(caret) || caret < 0 || caret > source.normalizedSource.length) return [];
  type Hit = {
    index: number; range: { from: number; to: number };
    declaration?: string; operand?: { text: string; target: ModuleGeometrySourceTarget | null };
  };
  const hits: Hit[] = [];
  for (const declaration of namespace.allDeclarations) {
    if (declaration.kind !== "geometry" || !declaration.nameSpan || declaration.statement.kind !== "element" ||
        declaration.statement.extractPart) continue;
    const range = exactAuthoredGeometryRange(source, compiled, declaration.statementIndex, declaration.nameSpan);
    if (range) hits.push({ range, index: declaration.statementIndex, declaration: declaration.statementId });
  }
  if (analysis) {
    for (const site of authoredGeometrySemanticCandidates(source, compiled, analysis, true, true)) {
      if (site.kind !== "geometry-reference" || site.exactOccurrence === "export-entry") continue;
      const { reference } = site;
      hits.push({ index: site.sourceStatementIndex, range: site.range, operand: {
        text: reference.source, target: !reference.coordinate &&
          (reference.resolution === "resolved" || reference.resolution === "deferred") ? reference.target : null
      } });
    }
  }
  const preferred = preferredDslCaretHits(hits, x => x.range, caret, source.normalizedSource.length);
  const [hit] = preferred;
  if (!hit || preferred.some(other => other.index !== hit.index || other.range.from !== hit.range.from ||
    other.range.to !== hit.range.to || other.declaration !== hit.declaration ||
    other.operand?.target !== hit.operand?.target)) return [];
  const useScope = namespace.scopeIndex.scopeOfStatement.get(hit.index);
  if (!useScope) return [];
  const closedOwner = (index: number) => {
    let scope = namespace.scopeIndex.scopes.get(namespace.scopeIndex.scopeOfStatement.get(index) ?? "");
    while (scope?.kind === "group") scope = scope.parentId ? namespace.scopeIndex.scopes.get(scope.parentId) : undefined;
    return scope?.kind === "root" || scope?.kind === "module" || scope?.kind === "example" ? scope : undefined;
  };
  const owner = closedOwner(hit.index);
  if (!owner) return [];

  const target = hit.operand?.target;
  const simple = hit.operand && parseDslSourceReference(hit.operand.text);
  const parsed = hit.operand && (parseDslAuthoredGeometryOperandReference(hit.operand.text) ??
    (simple?.kind === "valid" && !simple.reference.postfix?.length ? simple.reference : null));
  if (hit.operand && (!target || !parsed || parsed.occurrenceIndex !== null ||
      parsed.postfix?.some(step => step.kind === "index" || step.optional))) return [];
  const property = parsed?.property ?? null;
  if (property && property !== "start" && property !== "end") return [];
  if (target && "stagePath" in target && target.stagePath?.length &&
      (target.stagePath.length !== 1 || target.stagePath[0] !== "final")) return [];
  if (target && "pointKey" in target && (target.pointKey ?? null) !== property) return [];
  const moduleDefinition = owner.kind === "module" ? analysis?.definitions.find(x => x.bodyScopeId === owner.id) : undefined;
  const lexicalModule = moduleDefinition && map.statementIdByStatementIndex ? {
    sourceNamespace: namespace, stableStatementIdByIndex: map.statementIdByStatementIndex,
    parameterOverlays: [{ bodyScopeId: moduleDefinition.bodyScopeId, value: moduleDefinition,
      parameters: moduleDefinition.parameters.map(value => ({ index: value.parameterIndex, name: value.name, value })) }]
  } : undefined;
  if (owner.kind === "module" && !lexicalModule) return [];
  if (target?.kind === "parameter") {
    const lookup = lexicalModule && parsed && !parsed.path.absolute && !parsed.postfix?.length
      ? resolveModuleLexicalPath(lexicalModule, hit.index, parsed.path) : null;
    return lookup?.kind === "parameter" && lookup.definition.value.statementId === target.definitionStatementId &&
      lookup.parameter.index === target.parameterIndex &&
      (!target.definitionIdentity || (target.definitionIdentity.documentId === analysis?.documentId &&
        target.definitionIdentity.localIdentity === target.definitionStatementId))
      ? [{ text: lookup.parameter.name, kind: "full" }] : [];
  }

  const member = parsed?.postfix?.[0]?.kind === "member" ? parsed.postfix[0].name : undefined;
  if (target?.kind === "deferredModuleExport") {
    if (!analysis || !parsed || member !== target.exportName) return [];
    const graph = compiled.moduleRuntimeContext;
    const instance = target.instanceIdentity ? graph?.instanceFor(target.instanceIdentity)
      : analysis.instancesByStatementId.get(target.instanceStatementId);
    const definitionId = instance?.callee?.definitionIdentity;
    const definition = definitionId ? graph?.definitionFor(definitionId)
      : instance?.callee && analysis.definitionsByStatementId.get(instance.callee.definitionStatementId);
    if (!definition || !instance || instance.calleeResolution !== "resolved" ||
        instance.statementId !== target.instanceStatementId || instance.statementIndex !== target.instanceStatementIndex ||
        instance.callerModuleDefinitionStatementId !== (moduleDefinition?.statementId ?? null)) return [];
    if (definitionId && definitionId.documentId !== graph?.rootDocumentId) {
      const saved = graph?.documentFor(definitionId.documentId);
      if (!graph?.valid || target.instanceIdentity?.documentId !== graph.rootDocumentId ||
          saved?.source.kind !== "dependency-saved" || saved.sourceIdentity.kind !== "dependency-saved" ||
          !target.exportedIdentity || target.exportedIdentity.documentId !== definitionId.documentId ||
          saved.source.savedSourceFingerprint !== saved.sourceIdentity.savedSourceFingerprint) return [];
    }
    const exports = definition.exports.filter(item => item.kind === "geometry" && item.name === member);
    const exported = exports.length === 1 ? exports[0] : undefined;
    if (exported?.kind !== "geometry" || property && exported.interfaceType === "point" ||
        (target.exportedIdentity && (exported.exportedIdentity?.localIdentity !== target.exportedIdentity.localIdentity ||
          exported.exportedIdentity?.documentId !== target.exportedIdentity.documentId))) return [];
    const resolveInstance = (path: DslReferencePath) => {
      const resolved = lexicalModule ? !path.absolute && resolveModuleLexicalPath(lexicalModule, hit.index, path)
        : resolveSourceLexicalPath(namespace, hit.index, path);
      return resolved && resolved.kind === "resolved" && resolved.declaration.kind === "moduleInstance" &&
        resolved.declaration.statementId === instance.statementId && resolved.declaration.statementIndex === instance.statementIndex
        ? resolved.declaration : null;
    };
    const receiver = resolveInstance(parsed.path);
    const provider = receiver && closedOwner(receiver.statementIndex);
    const groups = receiver && provider && referenceSpellingGroupPath(compiled, namespace, receiver.scopeId, provider.id);
    if (!receiver || !provider || !groups) return [];
    const segments = [...groups, receiver.name];
    const choices: DslSourceGeometryReferenceCopyChoice[] = [];
    const add = (path: DslReferencePath) => {
      if (!resolveInstance(path)) return;
      const text = formatDslReferencePath(path) + "." + member + (property ? "#" + property : "");
      if (!choices.some(choice => choice.text === text)) choices.push({ text, kind: choices.length ? "equivalent" : "full" });
    };
    if (provider.kind === "root") add({ absolute: true, segments });
    for (let index = 0; index < segments.length; index++) add({ absolute: false, segments: segments.slice(index) });
    if (property && choices[0]) choices.push({ text: choices[0].text.slice(0, -(property.length + 1)), kind: "whole" });
    return choices;
  }
  if (target && target.kind !== "sourceGeometry") return [];
  if (target?.identity && (target.identity.localIdentity !== target.statementId ||
      target.identity.documentId !== analysis?.documentId)) return [];
  const targetId = target?.statementId ?? hit.declaration;
  const targetIndex = targetId && map.statementIndexByStatementId?.get(targetId);
  if (typeof targetIndex !== "number" || (target && target.statementIndex !== targetIndex)) return [];
  const destination = compiled.statements[targetIndex];
  const provider = closedOwner(targetIndex);
  if (!provider || (owner.kind === "module" || provider.kind !== "root") && provider.id !== owner.id ||
      destination?.kind !== "element" || (property && destination.category !== "line" && destination.category !== "path")) return [];

  const siteIndex = hit.index;
  const resolve = (path: DslReferencePath) => {
    if (!lexicalModule) return resolveAuthoredSourceGeometryDeclaration(namespace, siteIndex, path, member);
    if (path.absolute) return null;
    const lookup = resolveModuleLexicalPath(lexicalModule, siteIndex, path);
    if (lookup.kind !== "resolved") return null;
    const selected = member ? resolveSourceGeneratedPart(namespace, lookup.declaration, member) : lookup;
    return selected.kind === "resolved" && selected.declaration.kind === "geometry" ? selected.declaration : null;
  };
  const resolveOwner = (path: DslReferencePath) => {
    const resolved = resolveSourceLexicalPath(namespace, siteIndex, path, { authoredRolePath: true });
    return resolved.kind === "resolved" ? resolved.declaration : null;
  };
  const receiver = parsed ? resolveOwner(parsed.path) : namespace.allDeclarations.find(d => d.statementId === targetId && d.kind === "geometry");
  if (!receiver || (parsed && resolve(parsed.path)?.statementId !== targetId)) return [];
  const groups = referenceSpellingGroupPath(compiled, namespace, receiver.scopeId, provider.id);
  if (!groups) return [];
  const segments = [...groups, receiver.name];
  const choices: DslSourceGeometryReferenceCopyChoice[] = [];
  const add = (path: DslReferencePath) => {
    if (resolve(path)?.statementId !== targetId) return;
    const text = formatDslReferencePath(path) + (member ? "." + member : "") + (property ? "#" + property : "");
    if (!choices.some(choice => choice.text === text)) choices.push({ text, kind: choices.length ? "equivalent" : "full" });
  };
  if (provider.kind === "root") add({ absolute: true, segments });
  for (let index = 0; index < segments.length; index++) add({ absolute: false, segments: segments.slice(index) });
  if (property && choices[0]) choices.push({ text: choices[0].text.slice(0, -(property.length + 1)), kind: "whole" });
  return choices;
};
