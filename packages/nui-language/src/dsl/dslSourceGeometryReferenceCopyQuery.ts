import type { CompiledDslDocument } from "./dslDocument";
import type { SourceSnapshot } from "./logicalStatementSourceMap";
import { authoredGeometrySemanticCandidates, exactAuthoredGeometryRange, sourceAndCompiledMatch } from "./dslAuthoredGeometrySemanticSites";
import { preferredDslCaretHits } from "./dslCaretTarget";
import { referenceSpellingGroupPath } from "./dslReferenceSpellingSite";
import { formatDslSourceReference, parseDslAuthoredGeometryOperandReference, parseDslSourceReference, type DslReferencePath, type DslSourceReference } from "./dslReferenceTokens";
import { resolveSourceGeneratedPart, resolveSourceLexicalPath } from "./sourceLexicalNamespaceIndex";
import { resolveModuleLexicalPath } from "./moduleLexicalResolution";
import { transformationPrefixName } from "./transformationRecipes";
import { moduleGeometryInterfaceTypeOfElement } from "./moduleGeometryInterfaces";
import { isDslGeometryValueType } from "./dslValueTypes";
import type { ModuleGeometrySourceTarget } from "./moduleSemanticTypes";

export type DslSourceGeometryReferenceCopyChoice = { text: string; kind: "full" | "equivalent" | "whole" };

const provedSpellings = (
  segments: readonly string[], absolute: boolean, parsed: DslSourceReference | null | undefined,
  sameReceiver: (path: DslReferencePath) => boolean
): DslSourceGeometryReferenceCopyChoice[] => {
  const choices: DslSourceGeometryReferenceCopyChoice[] = [];
  const postfix = parsed?.postfix ?? [];
  const format = (path: DslReferencePath, steps = postfix) => {
    try {
      return formatDslSourceReference({ path, property: null, postfix: steps });
    } catch {
      return null;
    }
  };
  let fullPath: DslReferencePath | undefined;
  const add = (path: DslReferencePath) => {
    if (!sameReceiver(path)) return;
    const text = format(path);
    if (!text || choices.some(choice => choice.text === text)) return;
    fullPath ??= path;
    choices.push({ text, kind: choices.length ? "equivalent" : "full" });
  };
  if (parsed?.path.moduleBody) add(parsed.path);
  if (absolute) add({ absolute: true, segments: [...segments] });
  for (let index = 0; index < segments.length; index++) add({ absolute: false, segments: segments.slice(index) });
  if (fullPath && (parsed?.property === "start" || parsed?.property === "end")) {
    const whole = format(fullPath, postfix.slice(0, -1));
    if (whole && !choices.some(choice => choice.text === whole)) choices.push({ text: whole, kind: "whole" });
  }
  return choices;
};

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
    if (!declaration.nameSpan || !(declaration.kind === "geometry" && declaration.statement.kind === "element" &&
        !declaration.statement.extractPart && moduleGeometryInterfaceTypeOfElement(declaration.statement) || declaration.kind === "typedDeclaration" &&
        declaration.statement.kind === "typedDeclaration" && isDslGeometryValueType(declaration.statement.valueType))) continue;
    const range = exactAuthoredGeometryRange(source, compiled, declaration.statementIndex, declaration.nameSpan);
    if (range) hits.push({ range, index: declaration.statementIndex, declaration: declaration.statementId });
  }
  if (analysis) {
    for (const site of authoredGeometrySemanticCandidates(source, compiled, analysis, true, "reference-copy")) {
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
  // An implicit compiler prefix is tied to the original use site and owner,
  // not to how the receiver is written. Explicit stage selectors are excluded.
  if (target && "stagePath" in target && target.stagePath?.length) {
    const [stage] = target.stagePath;
    const prefix = Number(stage?.slice(transformationPrefixName(0).length - 1));
    if (target.stagePath.length !== 1 || stage !== "final" && stage !== "base" &&
        (!Number.isSafeInteger(prefix) || prefix < 0 || prefix >= hit.index || stage !== transformationPrefixName(prefix))) return [];
  }
  if (target && "pointKey" in target && (target.pointKey ?? null) !== property) return [];
  const moduleDefinition = owner.kind === "module" ? analysis?.definitions.find(x => x.bodyScopeId === owner.id) : undefined;
  const lexicalModule = moduleDefinition && map.statementIdByStatementIndex ? {
    sourceNamespace: namespace, stableStatementIdByIndex: map.statementIdByStatementIndex,
    parameterOverlays: [{ bodyScopeId: moduleDefinition.bodyScopeId, value: moduleDefinition,
      parameters: moduleDefinition.parameters.map(value => ({ index: value.parameterIndex, name: value.name, value })) }]
  } : undefined;
  if (owner.kind === "module" && !lexicalModule) return [];
  if (target?.kind === "parameter") {
    const lookup = lexicalModule && parsed && !parsed.path.absolute && (property
      ? parsed.postfix?.length === 1 && parsed.postfix[0]?.kind === "geometry" && target.geometryKind === "line"
      : !parsed.postfix?.length)
      ? resolveModuleLexicalPath(lexicalModule, hit.index, parsed.path) : null;
    return lookup?.kind === "parameter" && lookup.definition.value.statementId === target.definitionStatementId &&
      lookup.parameter.index === target.parameterIndex &&
      (!target.definitionIdentity || (target.definitionIdentity.documentId === analysis?.documentId &&
        target.definitionIdentity.localIdentity === target.definitionStatementId))
      ? provedSpellings([lookup.parameter.name], false, parsed, path =>
        path.segments.length === 1 && path.segments[0] === lookup.parameter.name) : [];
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
    return provedSpellings([...groups, receiver.name], provider.kind === "root", parsed,
      path => resolveInstance(path) !== null);
  }
  if (target && target.kind !== "sourceGeometry" && target.kind !== "geometryValue") return [];
  if (target?.identity && (target.identity.localIdentity !== target.statementId ||
      target.identity.documentId !== analysis?.documentId)) return [];
  const targetId = target?.statementId ?? hit.declaration;
  const targetIndex = targetId && map.statementIndexByStatementId?.get(targetId);
  if (typeof targetIndex !== "number" || (target && target.statementIndex !== targetIndex)) return [];
  const destination = compiled.statements[targetIndex];
  const geometryValue = destination?.kind === "typedDeclaration" && isDslGeometryValueType(destination.valueType);
  if (!destination || !geometryValue && !moduleGeometryInterfaceTypeOfElement(destination) ||
      property && (target?.kind === "sourceGeometry" ? target.geometryKind !== "line"
        : target?.kind !== "geometryValue" || target.declaredInterfaceType === "point")) return [];

  const siteIndex = hit.index;
  const resolveOwner = (path: DslReferencePath) => {
    if (lexicalModule && path.absolute) return null;
    const resolved = path.moduleBody
      ? lexicalModule && !member && !property && target?.kind === "sourceGeometry" && target.geometryKind === "point"
        ? resolveSourceLexicalPath(namespace, siteIndex, path, { moduleBodyGeometry: true }) : null
      : lexicalModule && !member ? resolveModuleLexicalPath(lexicalModule, siteIndex, path)
        : resolveSourceLexicalPath(namespace, siteIndex, path, { authoredRolePath: true });
    if (lexicalModule && member && resolveModuleLexicalPath(lexicalModule, siteIndex,
      { absolute: false, segments: path.segments.slice(0, 1) }).kind !== "resolved") return null;
    return resolved?.kind === "resolved" ? resolved.declaration : null;
  };
  const resolve = (path: DslReferencePath) => {
    if (!member) return resolveOwner(path);
    const receiver = resolveOwner(path);
    const selected = receiver && resolveSourceGeneratedPart(namespace, receiver, member);
    return selected?.kind === "resolved" && selected.declaration.kind === "geometry" ? selected.declaration : null;
  };
  const receiver = parsed ? resolveOwner(parsed.path) : namespace.allDeclarations.find(d =>
    d.statementId === targetId && d.statementIndex === targetIndex &&
    d.kind === (geometryValue ? "typedDeclaration" : "geometry"));
  const provider = receiver && closedOwner(receiver.statementIndex);
  if (!receiver || !provider || ((owner.kind === "module" || provider.kind !== "root") && provider.id !== owner.id) ||
      (parsed && (resolve(parsed.path)?.statementId !== targetId || resolve(parsed.path)?.statementIndex !== targetIndex))) return [];
  const groups = referenceSpellingGroupPath(compiled, namespace, receiver.scopeId, provider.id);
  if (!groups) return [];
  return provedSpellings([...groups, receiver.name], provider.kind === "root", parsed,
    path => {
      const resolved = resolve(path);
      return resolved?.statementId === targetId && resolved?.statementIndex === targetIndex;
    });
};
