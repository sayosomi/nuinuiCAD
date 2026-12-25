import type { CompiledDslDocument } from "./dslDocument";
import type { SourceSnapshot } from "./logicalStatementSourceMap";
import { authoredGeometrySemanticCandidates, authoredGeometryReadOnlyAuthority, authoredGeometryDeclarationCandidates, authoredGeometrySiteOwner, authoredGeometryOperandTarget } from "./dslAuthoredGeometrySemanticSites";
import { constructionInputMetadata } from "./dslConstructionInputMetadata";
import { preferredDslCaretHits } from "./dslCaretTarget";
import { referenceSpellingGroupPath } from "./dslReferenceSpellingSite";
import { relativeReferenceSpellingPaths } from "./dslReferenceSpellingCandidates";
import { formatDslSourceReference, parseDslAuthoredConstructionInputReference, parseDslAuthoredGeometryOperandReference, parseDslSourceReference, type DslReferencePath, type DslSourceReference } from "./dslReferenceTokens";
import { resolveSourceGeneratedPart, resolveSourceLexicalPath, resolveSourcePublicModuleMemberReceiver, staticSourceOwnerForStatement } from "./sourceLexicalNamespaceIndex";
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
  for (const path of relativeReferenceSpellingPaths(segments)) add(path);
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
  const authority=authoredGeometryReadOnlyAuthority(source,compiled);
  if (!authority || compiled.majorVersion !== 1 || !namespace || !map ||
      !Number.isSafeInteger(caret) || caret < 0 || caret > source.normalizedSource.length) return [];
  type Hit = {
    index: number; range: { from: number; to: number };
    declaration?: string; operand?: { text: string; target: ModuleGeometrySourceTarget | null };
  };
  const hits: Hit[] = [];
  for(const declaration of authoredGeometryDeclarationCandidates(authority))hits.push(declaration);
  if (analysis) {
    for (const site of authoredGeometrySemanticCandidates(source, compiled, analysis, true, "reference-copy")) {
      if (site.kind !== "geometry-reference" || site.exactOccurrence === "export-entry") continue;
      const { reference,authoredEndpoint } = site;
      // Inline coordinates have no drawable target, but their input slot does.
      const target = authoredGeometryOperandTarget(site) ?? (
        !authoredEndpoint && reference.resolution === "resolved" && reference.target?.kind === "constructionInput" &&
        reference.target.coordinate ? reference.target : null
      );
      hits.push({ index: site.sourceStatementIndex, range: site.range, operand: {
        text: authoredEndpoint?.text??reference.source,target
      } });
    }
  }
  const preferred = preferredDslCaretHits(hits, x => x.range, caret, source.normalizedSource.length);
  const [hit] = preferred;
  if (!hit || preferred.some(other => other.index !== hit.index || other.range.from !== hit.range.from ||
    other.range.to !== hit.range.to || other.declaration !== hit.declaration ||
    other.operand?.target !== hit.operand?.target)) return [];
  const hitOwner=authoredGeometrySiteOwner(authority,hit.index,hit.range);
  if(!hitOwner||(hit.declaration!==undefined&&hit.declaration!==hitOwner.statementId))return [];
  const useScope = namespace.scopeIndex.scopeOfStatement.get(hit.index);
  if (!useScope) return [];
  const closedOwner = (index: number) => staticSourceOwnerForStatement(namespace, index)?.boundary;
  const absoluteOwner = (provider: NonNullable<ReturnType<typeof closedOwner>>) =>
    provider.kind === "root" || (namespace.namespaceTransition === true && provider.kind === "module");
  const owner = closedOwner(hit.index);
  if (!owner) return [];

  const target = hit.operand?.target;
  const input = target?.kind === "constructionInput" ? target : undefined;
  const simple = !input && hit.operand ? parseDslSourceReference(hit.operand.text) : null;
  const parsed = hit.operand && (input ? parseDslAuthoredConstructionInputReference(hit.operand.text)
    : parseDslAuthoredGeometryOperandReference(hit.operand.text) ??
    (simple?.kind === "valid" && !simple.reference.postfix?.length ? simple.reference : null));
  if (hit.operand && (!target || !parsed || parsed.occurrenceIndex !== null ||
      parsed.postfix?.some(step => step.kind === "index" || step.optional))) return [];
  if (input && (parsed?.property !== "input." + input.argument || !input.sourceTarget && !input.coordinate)) return [];
  const property = input ? null : parsed?.property ?? null;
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
      // Module lexical lookup additionally excludes a formal parameter
      // shadowing an instance name. The canonical public-member receiver
      // proves namespace, callee document and exact instance for every
      // proposed spelling, the same as other public-member operations.
      if(lexicalModule){
        const local=(!path.absolute||namespace.namespaceTransition)&&resolveModuleLexicalPath(lexicalModule,hit.index,path);
        if(!local||local.kind!=="resolved"||local.declaration.statementId!==instance.statementId||
           local.declaration.statementIndex!==instance.statementIndex)return null;
      }
      const proof=resolveSourcePublicModuleMemberReceiver(namespace,hit.index,path,analysis,graph,authority.root);
      if(!proof||proof.instance.statementId!==instance.statementId||proof.instance.statementIndex!==instance.statementIndex||
         proof.definition.statementId!==definition.statementId||
         proof.definition.identity?.documentId!==definition.identity?.documentId)return null;
      return proof.receiver.lookup.kind==="resolved"?proof.receiver.lookup.declaration:null;
    };
    const receiver = resolveInstance(parsed.path);
    const provider = receiver && closedOwner(receiver.statementIndex);
    const groups = receiver && provider && referenceSpellingGroupPath(compiled, namespace, receiver.scopeId, provider.id);
    if (!receiver || !provider || !groups) return [];
    return provedSpellings([...groups, receiver.name], absoluteOwner(provider), parsed,
      path => resolveInstance(path) !== null);
  }
  if (target && target.kind !== "constructionInput" && target.kind !== "sourceGeometry" && target.kind !== "geometryValue") return [];
  const direct = target?.kind === "constructionInput" ? null : target;
  if (direct?.identity && (direct.identity.localIdentity !== direct.statementId ||
      direct.identity.documentId !== analysis?.documentId)) return [];
  const targetId = input?.ownerStatementId ?? direct?.statementId ?? hit.declaration;
  const expectedIndex = input?.ownerStatementIndex ?? direct?.statementIndex;
  const targetIndex = targetId && map.statementIndexByStatementId?.get(targetId);
  if (typeof targetIndex !== "number" || (target && expectedIndex !== targetIndex)) return [];
  const destination = compiled.statements[targetIndex];
  // Re-resolving the same declaration with an unchanged selector preserves
  // the supplier's stage at the owner's argument, even for a narrower value.
  if (input) {
    const slot = constructionInputMetadata(destination, input.argument);
    if (slot.kind !== "geometry" || !slot.authored || slot.parameterKey !== input.parameterKey ||
        slot.interfaceType !== input.interfaceType) return [];
  }
  const geometryValue = destination?.kind === "typedDeclaration" && isDslGeometryValueType(destination.valueType);
  if (!destination || !geometryValue && !moduleGeometryInterfaceTypeOfElement(destination) ||
      property && (target?.kind === "sourceGeometry" ? target.geometryKind !== "line"
        : target?.kind !== "geometryValue" || target.declaredInterfaceType === "point")) return [];

  const siteIndex = hit.index;
  const resolveOwner = (path: DslReferencePath) => {
    if (lexicalModule && path.absolute && !namespace.namespaceTransition) return null;
    const resolved = path.moduleBody
      ? lexicalModule && !member && !property && target?.kind === "sourceGeometry"
        ? resolveSourceLexicalPath(namespace, siteIndex, path, { moduleBodyGeometry: true }) : null
      : lexicalModule && !member ? resolveModuleLexicalPath(lexicalModule, siteIndex, path)
        : resolveSourceLexicalPath(namespace, siteIndex, path, { authoredRolePath: true });
    if (lexicalModule && member && !path.absolute && resolveModuleLexicalPath(lexicalModule, siteIndex,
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
  return provedSpellings([...groups, receiver.name], absoluteOwner(provider), parsed,
    path => {
      const resolved = resolve(path);
      return resolved?.statementId === targetId && resolved?.statementIndex === targetIndex;
    });
};
