import {
  nestedPublicCanvasMemberFor, formatDslReferencePath, moduleGeometryInterfaceTypeOfElement, resolveAuthoredSourceGeometryDeclaration, resolveSourceLexicalPath,
  sourceNamedScopePath, staticSourceOwnerForStatement, staticExampleTailDeclarationPath, exactAuthoredRuntimeSourceOccurrenceFor, createExactAuthoredRuntimeSourceOccurrenceLookup,
  type CompiledDslDocument, type DslStatement
} from "@nuinuicad/nui-language";
import type { ComputedGeometry, EvaluationResult } from "../types/geometry";
import type { NumericComputedGeometryProperty } from "../geometry/numericExpressions";
import { isPrivateModuleSourceGeometryForCopy, sourceReferenceBaseForProvenMember, sourceReferenceForProvenGeneratedPart, type CanonicalGeometrySourceReference } from "../model/moduleSemanticCandidateBoundary";
import {
  referencePickCandidateOptionKey, scopedExampleBodyCopyFor, createScopedExampleBodyCopyLookup,
  type ReferencePickCandidateOption,
  type ReferencePickSelectedCandidate
} from "../model/referencePickCandidates";
import {
  isCanonicalReferencePickReference,
  isValidNumericReferencePickCandidate,
  referencePickReferenceKey,
  referencePickAuthoredText
} from "./referencePickProtocol";

export type CanvasReferenceCopyLeaf = {
  key: string;
  optionKey: string;
  presentation: ReferencePickCandidateOption;
  reference: CanonicalGeometrySourceReference;
  /** Already canonical Source, not the UI label or the property's evaluated value. */
  sourceText: string;
  /** Only a Host-proven local definition copy may require this scope. */
  moduleDefinitionScope?: string;
  /** Copying this Example coordinate must recheck saved imports at native commit. */
  ownExampleCoordinate?: true;
  /** Authored spelling valid only at the owning Example tail. */
  exampleTailScope?: true;
} & (
  | { kind: "geometry" | "point" }
  | { kind: "numericProperty"; property: NumericComputedGeometryProperty }
);

/** Convert one proven drawable's existing Pick options to actual copyable leaves. */
export const canvasReferenceCopyLeavesForCandidate = (
  candidate: ReferencePickSelectedCandidate | null,
  stagedAuthoredGeometry?: true
): readonly CanvasReferenceCopyLeaf[] => {
  if (!candidate || candidate.elementId !== candidate.identity.runtimeElementId ||
      candidate.authority?.status === "unidentifiable" ||
      candidate.authority?.status === "incompatible") return [];

  const leaves = new Map<string, CanvasReferenceCopyLeaf>();
  const context = candidate.ownExampleCoordinate ? { ownExampleCoordinate: true } as const
    : candidate.exampleTailScope ? { exampleTailScope: true } as const : {};
  for (const option of candidate.options) {
    const { reference } = option;
    const generatedIndex = candidate.identity.generated?.ordinal;
    if (option.authority?.status === "incompatible" ||
        (generatedIndex !== undefined && (!Number.isSafeInteger(generatedIndex) || generatedIndex < 0)) ||
        reference.occurrenceIndex !== generatedIndex) continue;
    const referenceKey = referencePickReferenceKey(reference);
    const optionKey = referencePickCandidateOptionKey(option);
    if (option.kind === "numericProperty") {
      if (!isValidNumericReferencePickCandidate(option)) continue;
      for (const property of option.properties) {
        const key = JSON.stringify([referenceKey, property]);
        if (!leaves.has(key)) leaves.set(key, {
          ...context, key, optionKey, kind: option.kind, reference, property,
          presentation: { ...option, properties: [property] },
          sourceText: referencePickAuthoredText(reference, property, stagedAuthoredGeometry)
        });
      }
    } else {
      if (!isCanonicalReferencePickReference(reference)) continue;
      const key = JSON.stringify([referenceKey, null]);
      if (!leaves.has(key)) leaves.set(key, {
        ...context, key, optionKey, kind: option.kind, reference, presentation: option,
        sourceText: referencePickAuthoredText(reference, undefined, stagedAuthoredGeometry)
      });
    }
  }
  return [...leaves.values()];
};

/** One exact static Example-relative receiver, independent of named depth.
 * For the migration only, anonymous/dynamic scopes still fail closed. */
const namespaceExampleInstanceSite = (
  compiled: { sourceLexicalNamespace?: CompiledDslDocument["sourceLexicalNamespace"]; statements: readonly DslStatement[] },
  instanceIndex: number
) => {
  const namespace=compiled.sourceLexicalNamespace;
  if(!namespace)return null;
  const site=staticExampleTailDeclarationPath(namespace,compiled.statements,instanceIndex);
  return site?.declaration.kind==="moduleInstance"
    ? {example:site.example,receiver:site.path,instanceId:site.declaration.statementId,groupIndex:site.namedScopeIndex}
    :null;
};

/** A graph-backed selected runtime ID must round-trip to its current
 * authored owner before any copy-specific scope/public-member proof runs.
 * Local presentation-only frames retain their existing non-authorizing
 * origin lookup; the Host still re-proves any eventual clipboard write. */
const canvasCopyModuleOrigin=(compiled:CompiledDslDocument,runtimeElementId:string,
  exactOccurrenceFor?:ReturnType<typeof createExactAuthoredRuntimeSourceOccurrenceLookup>)=>{
  const origin=compiled.moduleMaterialization?.originByRuntimeElementId.get(runtimeElementId);
  if(!compiled.moduleRuntimeContext)return origin;
  if(!origin||!compiled.statementMap)return undefined;
  const owner=(exactOccurrenceFor?exactOccurrenceFor(runtimeElementId):
    exactAuthoredRuntimeSourceOccurrenceFor({...compiled,statementMap:compiled.statementMap},runtimeElementId))?.owner;
  return owner?.origin===origin&&owner.sourceStatementId===origin.sourceStatementId&&
    owner.sourceStatementIndex===origin.sourceStatementIndex?origin:undefined;
};

/**
 * Definition-only spelling for one exact authored body declaration in its own
 * Example. Named static generated parts are eligible here only when not exported.
 */
const canvasModuleDefinitionReferenceCopyLeafWithLookup = (
  compiled: CompiledDslDocument,
  runtimeElementId: string,
  expectedGraphRoot?: string,
  exactOccurrenceFor?:ReturnType<typeof createExactAuthoredRuntimeSourceOccurrenceLookup>
): CanvasReferenceCopyLeaf | null => {
  const namespace = compiled.sourceLexicalNamespace;
  const origin = canvasCopyModuleOrigin(compiled,runtimeElementId,exactOccurrenceFor);
  const rootDocumentId = compiled.moduleRuntimeContext?.rootDocumentId ?? null;
  if (!namespace || origin?.kind !== "moduleBody" || origin.instancePath.length !== 1 ||
      (expectedGraphRoot !== undefined && rootDocumentId !== expectedGraphRoot) ||
      (origin.sourceDocumentId ?? null) !== rootDocumentId ||
      (origin.moduleDefinitionIdentity?.documentId ?? origin.moduleDefinitionDocumentId ?? null) !== rootDocumentId) return null;

  const instance = namespace.allDeclarations.find(item => item.statementId === origin.instancePath[0]);
  const definition = namespace.declarationsByScope.get(namespace.scopeIndex.rootScopeId)
    ?.find(item => item.statementId === origin.moduleDefinitionStatementId);
  const declarationScope = namespace.scopeIndex.scopeOfStatement.get(origin.sourceStatementIndex);
  const declaration = declarationScope === undefined ? undefined : namespace.declarationsByScope.get(declarationScope)
    ?.find(item => item.statementId === origin.sourceStatementId && item.statementIndex === origin.sourceStatementIndex);
  if (instance?.kind !== "moduleInstance" || (compiled.namespaceTransition
      ? namespaceExampleInstanceSite(compiled,instance.statementIndex)?.instanceId!==instance.statementId
      : namespace.scopeIndex.scopes.get(instance.scopeId)?.kind !== "example") ||
      definition?.kind !== "moduleDefinition" || definition.scopeId !== namespace.scopeIndex.rootScopeId ||
      declaration?.kind !== "geometry" || declaration.statement.kind !== "element" ||
      !moduleGeometryInterfaceTypeOfElement(declaration.statement)) return null;

  const part = declaration.statement.extractPart;
  const generatedType = declaration.statement.type === "materializedPath" &&
      (part?.declaration === "extract" || part?.declaration === "transformCopy") ? "path"
    : declaration.statement.type === "materializedPoint" && part?.declaration === "transformCopy" ? "point" : null;
  if (part && (!generatedType || !isPrivateModuleSourceGeometryForCopy(runtimeElementId, compiled, generatedType))) return null;
  const head = part ? namespace.allDeclarations
    .find(item => item.kind === "extract" && item.statementIndex === part.declarationIndex) : undefined;
  if (part && !head) return null;

  // The same authored Group chain applies to ordinary declarations and
  // generated heads. Non-static scopes cannot resolve through this route.
  const moduleScope = `module:${definition.statementId}`;
  const segments = head ? [head.name, declaration.name] : [declaration.name];
  let anchor = head ?? declaration;
  if (compiled.namespaceTransition) {
    const owner = staticSourceOwnerForStatement(namespace, anchor.statementIndex);
    const names = sourceNamedScopePath(compiled.statements, namespace, anchor.scopeId, moduleScope, false);
    if (owner?.boundary.id !== moduleScope || !names) return null;
    segments.unshift(...names);
  } else while (anchor.scopeId !== moduleScope) {
    const scope = namespace.scopeIndex.scopes.get(anchor.scopeId);
    if (scope?.kind !== "group" || !scope.parentId) return null;
    const owner = namespace.declarationsByScope.get(scope.parentId)
      ?.find(item => item.kind === "group" && item.statementIndex === scope.openingStatementIndex);
    if (!owner || `group:${owner.statementId}` !== anchor.scopeId) return null;
    segments.unshift(owner.name);
    anchor = owner;
  }
  const path = { absolute: false, segments };
  const reference = part ? sourceReferenceForProvenGeneratedPart(namespace, anchor.statementIndex, path, declaration)
    : resolveAuthoredSourceGeometryDeclaration(namespace, anchor.statementIndex, path)?.statementId === declaration.statementId
      ? { base: formatDslReferencePath(path) } : null;
  if (!reference) return null;
  const base = referencePickAuthoredText(reference, undefined, true);
  if (!isCanonicalReferencePickReference(reference)) return null;
  const presentation: ReferencePickCandidateOption = { kind: "geometry", label: declaration.name, reference };
  return {
    key: JSON.stringify([referencePickReferenceKey(reference), null]),
    optionKey: referencePickCandidateOptionKey(presentation),
    kind: "geometry", presentation, reference, sourceText: base, moduleDefinitionScope: definition.name
  };
};

export const canvasModuleDefinitionReferenceCopyLeaf=(compiled:CompiledDslDocument,runtimeElementId:string,expectedGraphRoot?:string)=>
  canvasModuleDefinitionReferenceCopyLeafWithLookup(compiled,runtimeElementId,expectedGraphRoot);

/** Host-published correspondence across independently compiled exact Source. */
export type CanvasExampleCopyOccurrence = {
  declarationIndex: number;
  instanceIndex: number;
  definitionIndex: number;
  runtimeElementId: string;
} | {
  exampleTail: true; declarationIndex: number; groupIndex: number; exampleIndex: number; runtimeElementId: string;
} | {
  exampleTailPublic: true;
  declarationIndex: number; groupIndex: number | null; exampleIndex: number;
  instanceIndex: number; definitionIndex: number; runtimeElementId: string;
};

const canvasExampleCopyOccurrenceWithLookup = (
  compiled: CompiledDslDocument, runtimeElementId: string, expectedGraphRoot?: string,
  exactOccurrenceFor?:ReturnType<typeof createExactAuthoredRuntimeSourceOccurrenceLookup>,
  tailFor?:ReturnType<typeof createScopedExampleBodyCopyLookup>
): CanvasExampleCopyOccurrence | null => {
  const graphRoot = compiled.moduleRuntimeContext?.rootDocumentId;
  if (expectedGraphRoot !== undefined && expectedGraphRoot !== graphRoot) return null;
  const tail = tailFor?tailFor(runtimeElementId):scopedExampleBodyCopyFor(compiled, runtimeElementId);
  if (tail) return {
    exampleTail: true, runtimeElementId, declarationIndex: tail.declarationIndex,
    groupIndex: tail.groupIndex, exampleIndex: tail.exampleIndex
  };
  const publicLine = resolveCanvasExampleTailPublicMember(compiled, runtimeElementId,"ordinary",exactOccurrenceFor);
  if (publicLine) return publicLine.occurrence;
  const origin = canvasCopyModuleOrigin(compiled,runtimeElementId,exactOccurrenceFor);
  const ids = compiled.statementMap?.statementIndexByStatementId;
  const namespace = compiled.sourceLexicalNamespace;
  const root = compiled.moduleRuntimeContext?.rootDocumentId ?? null;
  if (!ids || !namespace || origin?.kind !== "moduleBody" || origin.instancePath.length !== 1 ||
      (expectedGraphRoot !== undefined && root !== expectedGraphRoot) ||
      (origin.sourceDocumentId ?? null) !== root ||
      (origin.moduleDefinitionIdentity?.documentId ?? origin.moduleDefinitionDocumentId ?? null) !== root) return null;
  const instanceIndex = ids.get(origin.instancePath[0]!);
  const definitionIndex = ids.get(origin.moduleDefinitionStatementId);
  if (instanceIndex === undefined || definitionIndex === undefined ||
      compiled.statements[instanceIndex]?.kind !== "moduleInstance" ||
      compiled.statements[definitionIndex]?.kind !== "moduleDefinition") return null;
  const scopes = namespace.scopeIndex;
  const instanceScopeId = scopes.scopeOfStatement.get(instanceIndex);
  const instanceScope = instanceScopeId ? scopes.scopes.get(instanceScopeId) : undefined;
  if (!instanceScope || scopes.scopeOfStatement.get(definitionIndex) !== scopes.rootScopeId) return null;
  const declaration = compiled.statements[origin.sourceStatementIndex];
  const namespaceSite=compiled.namespaceTransition?namespaceExampleInstanceSite(compiled,instanceIndex):null;
  if(compiled.namespaceTransition&&!namespaceSite)return null;
  const localOrdinary=declaration?.kind==="element"&&!declaration.extractPart
    ? declaration.type==="line"&&declaration.construction==="segment"?"line":
      declaration.type==="freePoint"&&declaration.construction==="coordinate"?"point":null
    :null;
  if(namespaceSite&&expectedGraphRoot===undefined&&!compiled.moduleRuntimeContext&&localOrdinary&&
      staticSourceOwnerForStatement(namespace,origin.sourceStatementIndex)?.boundary.id===`module:${origin.moduleDefinitionStatementId}`){
    const definition=compiled.moduleSemanticAnalysis?.definitionsByStatementId.get(origin.moduleDefinitionStatementId);
    const exported=definition?.exports.filter(entry=>entry.kind==="geometry"&&entry.interfaceType===localOrdinary&&
      entry.sourceSlot?.targetStatementId===origin.sourceStatementId&&entry.sourceSlot?.targetStatementIndex===origin.sourceStatementIndex);
    if(exported?.length===1)return {exampleTailPublic:true,runtimeElementId,declarationIndex:origin.sourceStatementIndex,
      groupIndex:namespaceSite.groupIndex,exampleIndex:namespaceSite.example.openingStatementIndex!,instanceIndex,definitionIndex};
  }
  // A local rendered frame deliberately has no document-qualified semantic
  // runtime. Match only its physical owner sites to a unique Host-published
  // public occurrence from the same source; the local side supplies no leaf.
  if (expectedGraphRoot === undefined && !compiled.moduleRuntimeContext &&
      !compiled.namespaceTransition && instanceScope.kind === "group" && instanceScope.openingStatementIndex != null &&
      declaration?.kind === "element" && declaration.type === "line" && declaration.construction === "segment" &&
      !declaration.extractPart && declaration.enclosing?.statementIndex === definitionIndex &&
      compiled.statements[instanceIndex]?.enclosing?.statementIndex === instanceScope.openingStatementIndex) {
    const example = instanceScope.parentId ? scopes.scopes.get(instanceScope.parentId) : undefined;
    if (example?.kind === "example" && example.parentId === scopes.rootScopeId && example.openingStatementIndex != null &&
        compiled.statements[instanceScope.openingStatementIndex]?.enclosing?.statementIndex === example.openingStatementIndex) {
      return {
        exampleTailPublic: true, runtimeElementId, declarationIndex: origin.sourceStatementIndex,
        groupIndex: instanceScope.openingStatementIndex, exampleIndex: example.openingStatementIndex,
        instanceIndex, definitionIndex
      };
    }
  }
  // Local unqualified Webview proof for a nested Example must establish a
  // public slot. A graph-owned exact definition can still authorize a
  // definition-only copy (never a caller-visible public name).
  if (compiled.namespaceTransition
      ? namespaceSite?.groupIndex !== null && !compiled.moduleRuntimeContext
      : instanceScope.kind !== "example") return null;
  if (declaration?.kind !== "element" ||
      !moduleGeometryInterfaceTypeOfElement(declaration)) return null;
  if (declaration.extractPart) return canvasModuleDefinitionReferenceCopyLeafWithLookup(compiled, runtimeElementId, expectedGraphRoot,exactOccurrenceFor)
    ? { declarationIndex: origin.sourceStatementIndex, instanceIndex, definitionIndex, runtimeElementId } : null;
  if (compiled.namespaceTransition) {
    if (staticSourceOwnerForStatement(namespace, origin.sourceStatementIndex)?.boundary.id !==
        `module:${origin.moduleDefinitionStatementId}`) return null;
  } else {
    let owner = scopes.scopeOfStatement.get(origin.sourceStatementIndex);
    while (owner && scopes.scopes.get(owner)?.kind === "group") owner = scopes.scopes.get(owner)?.parentId ?? undefined;
    if (owner !== `module:${origin.moduleDefinitionStatementId}`) return null;
  }
  return { declarationIndex: origin.sourceStatementIndex, instanceIndex, definitionIndex, runtimeElementId };
};

export const canvasExampleCopyOccurrenceFor=(compiled:CompiledDslDocument,runtimeElementId:string,expectedGraphRoot?:string)=>
  canvasExampleCopyOccurrenceWithLookup(compiled,runtimeElementId,expectedGraphRoot);

/** Fresh proof index for one publication of many Example occurrences. */
export const createCanvasExampleCopyOccurrenceLookup=(compiled:CompiledDslDocument,expectedGraphRoot?:string)=>{
  const exact=compiled.statementMap?createExactAuthoredRuntimeSourceOccurrenceLookup({...compiled,statementMap:compiled.statementMap}):undefined;
  const tail=createScopedExampleBodyCopyLookup(compiled);
  return (runtimeElementId:string)=>canvasExampleCopyOccurrenceWithLookup(compiled,runtimeElementId,expectedGraphRoot,exact,tail);
};

export const hostCanvasExampleCopyOccurrenceFor = (
  compiled: CompiledDslDocument, runtimeElementId: string, publication: readonly CanvasExampleCopyOccurrence[]
): CanvasExampleCopyOccurrence | null => {
  const local = canvasExampleCopyOccurrenceFor(compiled, runtimeElementId);
  if (!local) return null;
  const matching = publication.filter(occurrence => {
    if (occurrence.declarationIndex !== local.declarationIndex) return false;
    if ("exampleTail" in local) return "exampleTail" in occurrence &&
      occurrence.groupIndex === local.groupIndex && occurrence.exampleIndex === local.exampleIndex;
    if ("exampleTailPublic" in local) return "exampleTailPublic" in occurrence &&
      occurrence.groupIndex === local.groupIndex && occurrence.exampleIndex === local.exampleIndex &&
      occurrence.instanceIndex === local.instanceIndex && occurrence.definitionIndex === local.definitionIndex;
    return !("exampleTail" in occurrence) && !("exampleTailPublic" in occurrence) &&
      occurrence.instanceIndex === local.instanceIndex && occurrence.definitionIndex === local.definitionIndex;
  });
  return matching.length === 1 ? matching[0]! : null;
};

/** Re-prove the Host-published ordinary occurrence; never accept local spelling. */
export const canvasExampleTailCopyLeaf = (
  compiled: CompiledDslDocument, runtimeElementId: string
): CanvasReferenceCopyLeaf | null => {
  const tail = scopedExampleBodyCopyFor(compiled, runtimeElementId);
  if (!tail || !isCanonicalReferencePickReference(tail.reference)) return null;
  const { reference } = tail;
  const presentation: ReferencePickCandidateOption = { kind: "geometry", label: reference.base, reference };
  return {
    key: JSON.stringify([referencePickReferenceKey(reference), null]),
    optionKey: referencePickCandidateOptionKey(presentation),
    kind: presentation.kind, presentation, reference, sourceText: reference.base, exampleTailScope: true
  };
};

/** Body copy currently uses the existing drawable reference candidate families. */
export const canvasReferenceCopyBodyGeometrySupported = (geometry: ComputedGeometry): boolean =>
  geometry.kind === "point" || geometry.kind === "line" || geometry.kind === "arcLine" ||
  geometry.kind === "bezierCurve" || geometry.kind === "offsetLine" ||
  geometry.kind === "joinedPath" || geometry.kind === "polyline";

type ExampleTailReceiver = Parameters<typeof resolveSourceLexicalPath>[2];

/** Resolve the author-side occurrence for both Host-graph and local-frame
 * presentation. This does not prove a frame or authorize clipboard writes. */
const resolveCanvasExampleTailPublicMember = (
  compiled: CompiledDslDocument, runtimeElementId: string, member: "ordinary" | "transformCopyPath" = "ordinary",
  exactOccurrenceFor?:ReturnType<typeof createExactAuthoredRuntimeSourceOccurrenceLookup>
): { occurrence: Extract<CanvasExampleCopyOccurrence, { exampleTailPublic: true }>; leaf: CanvasReferenceCopyLeaf; receiver: ExampleTailReceiver; authorDocumentId: NonNullable<CompiledDslDocument["moduleRuntimeContext"]>["rootDocumentId"]; slot: { name: string; blockId: string; entryIndex: number; sourceSpans: string } } | null => {
  const namespace = compiled.sourceLexicalNamespace;
  const runtime = compiled.moduleRuntimeContext;
  const materialization = compiled.moduleMaterialization;
  const root = runtime?.rootDocumentId;
  const origin = canvasCopyModuleOrigin(compiled,runtimeElementId,exactOccurrenceFor);
  if (!namespace || !runtime?.valid || !root || materialization?.rootDocumentId !== root ||
      origin?.kind !== "moduleBody" || !origin.sourceIdentity ||
      origin.sourceIdentity.localIdentity !== origin.sourceStatementId || origin.moduleDefinitionIdentity?.documentId !== origin.sourceIdentity.documentId ||
      origin.instancePath.length !== 1 || origin.runtimeInstancePath?.length !== 1 ||
      compiled.diagnostics.some(d => d.severity === "error") ||
      compiled.bindingIssueDiagnostics?.some(d => d.severity === "error")) return null;
  const instance = runtime.instanceFor({ documentId: root, localIdentity: origin.instancePath[0]! });
  const authorId=origin.sourceIdentity.documentId;
  const author=runtime.documentFor(authorId);
  const artifact=runtime.graph.nodes.get(authorId)?.artifact;
  if(!author||!artifact||author.source!==artifact.source||
      (authorId===root ? author.source!==runtime.graph.rootSource :
        author.source.kind!=="dependency-saved"||runtime.graph.dependencyFingerprints.get(authorId)!==author.source.savedSourceFingerprint))return null;
  const definition = runtime.definitionFor(origin.moduleDefinitionIdentity);
  const instanceStatement = instance && compiled.statements[instance.statementIndex];
  const body = author.statements[origin.sourceStatementIndex];
  const authorNamespace=author.sourceLexicalNamespace;
  if (!instance || instanceStatement?.kind !== "moduleInstance" || instance.identity?.documentId !== root ||
      instance.identity.localIdentity !== origin.instancePath[0] || instance.calleeResolution !== "resolved" ||
      instance.callee?.definitionIdentity?.documentId !== authorId ||
      instance.callee.definitionIdentity.localIdentity !== definition?.statementId ||
      runtime.runtimePathForInstance([], instance)[0] !== origin.runtimeInstancePath[0] ||
      !definition || body?.kind !== "element") return null;

  const moduleScope=`module:${definition.statementId}`;
  const moduleNamesAt=(index:number)=>{
    const statement=author.statements[index];
    if(!compiled.namespaceTransition)return statement?.enclosing?.statementIndex===definition.statementIndex?[]:null;
    const owner=staticSourceOwnerForStatement(authorNamespace,index);
    return owner?.boundary.id===moduleScope
      ?sourceNamedScopePath(author.statements,authorNamespace,authorNamespace.scopeIndex.scopeOfStatement.get(index),moduleScope,false)
      :null;
  };
  let operand = body.name;
  let operandSegments:string[]=[];
  const ordinaryInterface=body.type==="freePoint"&&body.construction==="coordinate"?"point":
    body.type==="line"&&body.construction==="segment"?"line":null;
  if (member === "ordinary") {
    const names=moduleNamesAt(origin.sourceStatementIndex);
    if (body.extractPart || !ordinaryInterface || !body.name || !names) return null;
    operandSegments=[...names,body.name];
    operand=formatDslReferencePath({absolute:false,segments:operandSegments});
  } else {
    if(authorId!==root)return null;
    const part = body.extractPart;
    const head = part && compiled.statements[part.declarationIndex];
    const slot = head?.kind === "extract" && part ? head.parts[part.partIndex] : undefined;
    const names=part?moduleNamesAt(part.declarationIndex):null;
    const value = compiled.moduleSemanticAnalysis?.geometryValuesByStatementIndex.get(origin.sourceStatementIndex);
    const source = value?.construction?.kind === "transformCopy" ? value.construction.source : undefined;
    const target = source?.target;
    const sourceBody = target?.kind === "sourceGeometry" ? compiled.statements[target.statementIndex] : undefined;
    if (!runtime.graph.dependencyFingerprints.size || body.type !== "materializedPath" || !body.name ||
        part?.declaration !== "transformCopy" || head?.kind !== "extract" || head.declaration !== "transformCopy" ||
        !head.name || !names ||
        body.enclosing?.statementIndex !== part.declarationIndex || slot?.kind !== "source" || slot.name !== body.name ||
        value?.statementId !== origin.sourceStatementId || value.declaredInterfaceType !== "path" ||
        value.ownerModuleDefinitionStatementId !== definition.statementId ||
        source?.resolution !== "resolved" || source.span.start !== slot.sourceSpan.start || source.span.end !== slot.sourceSpan.end ||
        target?.kind !== "sourceGeometry" || target.geometryKind !== "line" ||
        target.identity?.documentId !== root || target.pointKey !== undefined ||
        (target.stagePath !== undefined && (target.stagePath.length !== 1 || target.stagePath[0] !== "final")) ||
        compiled.statementMap?.statementIdByStatementIndex?.get(target.statementIndex) !== target.statementId ||
        sourceBody?.kind !== "element" || sourceBody.extractPart ||
        !moduleNamesAt(target.statementIndex) ||
        !((sourceBody.type === "line" && sourceBody.construction === "segment") || sourceBody.type === "bezierCurve" && sourceBody.construction === "bezier")) return null;
    operandSegments=[...names,head.name];
    operand = `${formatDslReferencePath({absolute:false,segments:operandSegments})}.${body.name}`;
  }

  const { scopes, scopeOfStatement, rootScopeId } = namespace.scopeIndex;
  const groupId = scopeOfStatement.get(instance.statementIndex);
  const group = groupId ? scopes.get(groupId) : undefined;
  const staticSite=compiled.namespaceTransition?namespaceExampleInstanceSite(compiled,instance.statementIndex):null;
  const example=compiled.namespaceTransition?staticSite?.example:
    group?.parentId ? scopes.get(group.parentId) : undefined;
  let receiver:ExampleTailReceiver;
  let groupIndex:number|null;
  if(compiled.namespaceTransition){
    if(!staticSite||staticSite.instanceId!==instance.statementId||member==="transformCopyPath"&&staticSite.groupIndex===null)return null;
    receiver=staticSite.receiver;
    groupIndex=staticSite.groupIndex;
  }else{
    if (group?.kind !== "group" || group.openingStatementIndex == null ||
        instanceStatement.enclosing?.statementIndex !== group.openingStatementIndex ||
        example?.kind !== "example" || example.parentId !== rootScopeId || example.openingStatementIndex == null ||
        compiled.statements[group.openingStatementIndex]?.enclosing?.statementIndex !== example.openingStatementIndex ||
        example.exitStatementIndex <= instance.statementIndex || scopeOfStatement.get(example.exitStatementIndex) !== example.id) return null;
    const groupDeclaration = namespace.declarationsByScope.get(example.id)?.find(declaration =>
      declaration.kind === "group" && declaration.statementIndex === group.openingStatementIndex &&
      `group:${declaration.statementId}` === groupId);
    if (!groupDeclaration) return null;
    receiver = { absolute: false, segments: [groupDeclaration.name, instance.name] };
    groupIndex=group.openingStatementIndex;
  }
  if(!example||example.openingStatementIndex===null)return null;
  const receiverProof = resolveSourceLexicalPath(namespace, example.exitStatementIndex, receiver);
  if (receiverProof.kind !== "resolved" || receiverProof.declaration.kind !== "moduleInstance" ||
      receiverProof.declaration.statementId !== instance.statementId ||
      receiverProof.declaration.statementIndex !== instance.statementIndex) return null;

  const sameSourceToken = (span: NonNullable<NonNullable<typeof definition.sourceExportEntries>[number]["targetPhysicalSpan"]> | null | undefined, token: string) => {
    const segment = span?.segments[0];
    const { source, sourceRevision } = artifact.parsed.sourceMap;
    return span?.sourceRevision === sourceRevision && span.segments.length === 1 &&
      !!segment && source.slice(segment.from, segment.to) === token;
  };
  const matches = definition.exports.filter(entry => {
    const slot = entry.sourceSlot;
    if (entry.kind !== "geometry" || entry.ownerModuleDefinitionStatementId !== definition.statementId ||
        entry.exportedIdentity?.documentId !== authorId || !slot || slot.name !== entry.name || slot.shorthand ||
        slot.moduleBodyPath || slot.directConstSpan || slot.layerKeywordSpan ||
        slot.targetStatementId !== origin.sourceStatementId || slot.targetStatementIndex !== origin.sourceStatementIndex) return false;
    if (member === "ordinary") {
      if (entry.interfaceType !== ordinaryInterface || entry.backingTarget || slot.geometryOperand || slot.referenceOperand ||
          entry.exportedIdentity.localIdentity !== origin.sourceStatementId ||
          entry.exportedStatementIndex !== origin.sourceStatementIndex ||
          slot.targetSegments.length !== operandSegments.length ||
          !slot.targetSegments.every((segment,index)=>segment.name===operandSegments[index])) return false;
    } else {
      const target = entry.backingTarget;
      if (entry.interfaceType !== "path" || target?.kind !== "sourceGeometry" || target.geometryKind !== "line" ||
          target.statementId !== origin.sourceStatementId || target.statementIndex !== origin.sourceStatementIndex ||
          target.pointKey !== undefined || target.stagePath?.length !== 1 || target.stagePath[0] !== "final" ||
          slot.geometryOperand?.target !== target || slot.referenceOperand !== operand) return false;
    }
    const block = author.statements[slot.blockStatementIndex];
    return block?.kind === "moduleExportBlock" && block.enclosing?.statementIndex === definition.statementIndex &&
      author.statementIdByStatementIndex.get(slot.blockStatementIndex) === slot.blockStatementId &&
      block.entries[slot.entryIndex]?.name === slot.name &&
      sameSourceToken(slot.namePhysicalSpan, slot.name) && sameSourceToken(slot.targetPhysicalSpan, operand);
  });
  if (matches.length !== 1) return null;
  const authoredRoles = compiled.moduleSemanticAnalysis?.stagedRootScalarReferenceRoles;
  if (!authoredRoles) return null;
  const exported = matches[0]!;
  const sourceSlot = exported.sourceSlot!;
  const reference = sourceReferenceBaseForProvenMember(receiver, exported.name, authoredRoles);
  if (!isCanonicalReferencePickReference(reference)) return null;
  const sourceText = referencePickAuthoredText(reference, undefined, authoredRoles);
  const presentation: ReferencePickCandidateOption = { kind: "geometry", label: sourceText, reference };
  return {
    receiver, authorDocumentId:authorId, slot: { name: exported.name, blockId: sourceSlot.blockStatementId, entryIndex: sourceSlot.entryIndex,
      sourceSpans: JSON.stringify([sourceSlot.namePhysicalSpan, sourceSlot.targetPhysicalSpan]) },
    occurrence: {
      exampleTailPublic: true, runtimeElementId, declarationIndex: origin.sourceStatementIndex,
      groupIndex, exampleIndex: example.openingStatementIndex,
      instanceIndex: instance.statementIndex, definitionIndex: definition.statementIndex
    },
    leaf: {
      key: JSON.stringify([referencePickReferenceKey(reference), null]),
      optionKey: referencePickCandidateOptionKey(presentation),
      kind: "geometry", presentation, reference, sourceText, exampleTailScope: true
    }
  };
};

const existingDefinitionChoiceForPublicMember = (
  compiled:CompiledDslDocument,runtimeElementId:string,
  proof:NonNullable<ReturnType<typeof resolveCanvasExampleTailPublicMember>>
):CanvasReferenceCopyLeaf[]=>{
  // The previous complete copy route already prioritized the public segment
  // for a named Example namespace. Preserve that established choice. For
  // ordinary points and Example-direct instances, retain the definition
  // spelling that the existing command could already prove.
  if(proof.authorDocumentId!==compiled.moduleRuntimeContext?.rootDocumentId)return [];
  const body=compiled.statements[proof.occurrence.declarationIndex];
  if(proof.occurrence.groupIndex!==null&&body?.kind==="element"&&body.type==="line")return [];
  const definition=canvasModuleDefinitionReferenceCopyLeaf(compiled,runtimeElementId,proof.authorDocumentId);
  return definition?[definition]:[];
};

/** Host-local published occurrence: public and previously legitimate
 * definition-side choices are both re-proved against the exact graph. */
export const canvasLocalExampleTailPublicCopyLeaves = (
  compiled: CompiledDslDocument, runtimeElementId: string
): readonly CanvasReferenceCopyLeaf[] => {
  const proof=resolveCanvasExampleTailPublicMember(compiled,runtimeElementId);
  return proof?[proof.leaf,...existingDefinitionChoiceForPublicMember(compiled,runtimeElementId,proof)]:[];
};

/** Completed saved Graph only for the public transformCopy member and for
 * segment selectors. Local and partial copies keep whole-segment behavior. */
export const canvasExampleTailPublicCopyLeaves = (
  compiled: CompiledDslDocument, geometry: ComputedGeometry | undefined, runtimeElementId: string
): readonly CanvasReferenceCopyLeaf[] => {
  if (geometry?.elementId !== runtimeElementId || (geometry.kind !== "point" && geometry.kind !== "line" && geometry.kind !== "offsetLine")) return [];
  const nested = geometry.kind==="line" ? nestedPublicCanvasMemberFor(compiled,runtimeElementId) : null;
  if (nested && compiled.moduleSemanticAnalysis?.stagedRootScalarReferenceRoles) {
    const reference=sourceReferenceBaseForProvenMember(nested.receiver,nested.memberName,true);
    if(!isCanonicalReferencePickReference(reference))return [];
    const sourceText=referencePickAuthoredText(reference,undefined,true);
    const presentation:ReferencePickCandidateOption={kind:"geometry",label:sourceText,reference};
    return [{key:JSON.stringify([referencePickReferenceKey(reference),null]),optionKey:referencePickCandidateOptionKey(presentation),
      kind:"geometry",presentation,reference,sourceText,moduleDefinitionScope:nested.moduleDefinitionScope}];
  }
  const proof = resolveCanvasExampleTailPublicMember(compiled, runtimeElementId,
    geometry.kind === "offsetLine" ? "transformCopyPath" : "ordinary");
  if (!proof) return [];
  const whole=proof.leaf;
  const definitionChoices=geometry.kind==="offsetLine"?[]:existingDefinitionChoiceForPublicMember(compiled,runtimeElementId,proof);
  if (geometry.kind !== "line") return [whole,...definitionChoices];
  const { start, end } = geometry;
  if (!compiled.moduleRuntimeContext?.graph.dependencyFingerprints.size ||
      ![start.x, start.y, end.x, end.y].every(Number.isFinite) ||
      (start.x === end.x && start.y === end.y) ||
      !compiled.moduleSemanticAnalysis?.stagedRootScalarReferenceRoles) return [whole,...definitionChoices];

  // Keep the existing proved public receiver/member, and append only the
  // two standard endpoint selectors of this exact selected segment.
  const endpoints = (["start", "end"] as const).flatMap(pointKey => {
    const reference = { ...whole.reference, pointKey };
    if (!isCanonicalReferencePickReference(reference)) return [];
    const presentation: ReferencePickCandidateOption = {
      kind: "point",
      label: pointKey,
      anchor: { mode: "derived", elementId: runtimeElementId, pointKey },
      point: geometry[pointKey],
      reference
    };
    return [{
      ...whole,
      key: JSON.stringify([referencePickReferenceKey(reference), null]),
      optionKey: referencePickCandidateOptionKey(presentation),
      kind: "point" as const,
      presentation,
      reference,
      sourceText: referencePickAuthoredText(reference, undefined, true)
    }];
  });
  return endpoints.length === 2 ? [whole, ...endpoints,...definitionChoices] : [whole,...definitionChoices];
};

/** Re-prove the selected drawable in the original and excluded-draft
 * Example tails. The sole missing transformCopy source is not copied or
 * filled. Root declarations and public Module members share this authority. */
export const canvasPartialExampleTailCopyLeaf = (
  authored: CompiledDslDocument, evaluation: EvaluationResult, runtimeElementId: string
): CanvasReferenceCopyLeaf | null => {
  const original = authored.moduleRuntimeContext;
  const projection = authored.unassignedReferenceDraft;
  const draft = projection?.compiled;
  const graph = original?.graph;
  const root = original?.documentFor(original.rootDocumentId);
  const projected = draft?.moduleRuntimeContext?.graph;
  if (authored.document !== null || !original || !graph || !root || !projection || !draft?.document ||
      root.source !== graph.rootSource || projected?.rootSource !== graph.rootSource ||
      projected.dependencyFingerprints !== graph.dependencyFingerprints ||
      draft.spans.sourceMap.source !== graph.rootSource.normalizedSource ||
      draft.spans.sourceMap.sourceRevision !== graph.rootSource.sourceRevision ||
      draft.statementMap?.sourceRevision !== graph.rootSource.sourceRevision ||
      evaluation.errors.length || evaluation.geometryValueErrors?.length ||
      !evaluation.effectiveEnabledElementIds?.has(runtimeElementId) ||
      !evaluation.effectiveVisibleElementIds?.has(runtimeElementId) ||
      !evaluation.evaluatedElementIds?.has(runtimeElementId)) return null;
  const geometry = evaluation.computedGeometry.get(runtimeElementId);
  if ((geometry?.kind !== "point" && geometry?.kind !== "line") || geometry.elementId !== runtimeElementId) return null;
  const draftIds = draft.statementMap.statementIdByStatementIndex;
  const markers = authored.graphUnassignedReferenceTargets;
  const entry = markers?.size === 1 ? markers.entries().next().value : undefined;
  const marker = entry?.[1].length === 1 ? entry[1][0] : undefined;
  if (!draftIds || !marker || !entry) return null;
  const head = root.statements[entry[0]];
  const headId = root.statementIdByStatementIndex.get(entry[0]);
  if (head?.kind !== "extract" || head.declaration !== "transformCopy" || !head.name ||
      marker.label !== "parts" || marker.geometryInterface !== "path" ||
      marker.structuredSlot?.field !== "source" || !marker.structuredSlot.name ||
      !headId || !projection.excludedStatementIds.has(headId)) return null;
  const originalIndex = (projectedIndex: number) => {
    const id = draftIds.get(projectedIndex);
    if (!id || projection.excludedStatementIds.has(id)) return undefined;
    const matches = [...root.statementIdByStatementIndex].filter(([, authoredId]) => authoredId === id);
    return matches.length === 1 ? matches[0]?.[0] : undefined;
  };
  const exampleTail = (exampleIndex:number,groupIndex:number) => {
    const exampleAt=originalIndex(exampleIndex),groupAt=originalIndex(groupIndex);
    if(exampleAt===undefined||groupAt===undefined||marker.authoredExampleStatementId!==draftIds.get(exampleIndex)||
      root.statements[exampleAt]?.kind!=="example"||root.statements[exampleAt]?.enclosing)return null;
    const scope=[...root.sourceLexicalNamespace.scopeIndex.scopes.values()].find(scope=>scope.kind==="example"&&scope.openingStatementIndex===exampleAt);
    return scope?{exampleAt,groupAt,scope}:null;
  };

  const ordinary=scopedExampleBodyCopyFor(draft,runtimeElementId);
  if(ordinary){
    const at=originalIndex(ordinary.declarationIndex);
    const tail=exampleTail(ordinary.exampleIndex,ordinary.groupIndex);
    if(at===undefined||!tail)return null;
    const originalSite=staticExampleTailDeclarationPath(root.sourceLexicalNamespace,root.statements,at);
    if(!originalSite||originalSite.declaration.kind!=="geometry"||
        originalSite.declaration.statementId!==draftIds.get(ordinary.declarationIndex)||
        originalSite.namedScopeIndex!==tail.groupAt||originalSite.example.openingStatementIndex!==tail.exampleAt||
        formatDslReferencePath(originalSite.path)!==ordinary.reference.base)return null;
    return canvasExampleTailCopyLeaf(draft,runtimeElementId);
  }

  const result=resolveCanvasExampleTailPublicMember(draft,runtimeElementId);
  if(!result||result.occurrence.groupIndex===null)return null;
  const {exampleIndex,groupIndex,definitionIndex,instanceIndex,declarationIndex}=result.occurrence;
  const tail=exampleTail(exampleIndex,groupIndex);
  const instanceAt=originalIndex(instanceIndex);
  if(!tail||instanceAt===undefined||root.statements[instanceAt]?.kind!=="moduleInstance")return null;
  const site=namespaceExampleInstanceSite(root,instanceAt);
  if(!site||site.groupIndex!==tail.groupAt||site.example.openingStatementIndex!==tail.exampleAt||
      site.instanceId!==draftIds.get(instanceIndex))return null;
  const receiver=resolveSourceLexicalPath(root.sourceLexicalNamespace,tail.scope.exitStatementIndex,result.receiver);
  if(receiver.kind!=="resolved"||receiver.declaration.kind!=="moduleInstance"||
      receiver.declaration.statementId!==draftIds.get(instanceIndex)||receiver.declaration.statementIndex!==instanceAt)return null;
  const author=original.documentFor(result.authorDocumentId);
  const projectedAuthor=draft.moduleRuntimeContext?.documentFor(result.authorDocumentId);
  if(!author||!projectedAuthor)return null;
  const sameRoot=result.authorDocumentId===graph.rootDocumentId;
  // Saved authors are shared exact artifacts, not root-index projections.
  if(!sameRoot&&(author.source.kind!=="dependency-saved"||projectedAuthor.source!==author.source||
      graph.dependencyFingerprints.get(result.authorDocumentId)!==author.source.savedSourceFingerprint||
      graph.nodes.get(result.authorDocumentId)?.artifact!==projected?.nodes.get(result.authorDocumentId)?.artifact))return null;
  const definitionAt=sameRoot?originalIndex(definitionIndex):definitionIndex;
  const declarationAt=sameRoot?originalIndex(declarationIndex):declarationIndex;
  if(definitionAt===undefined||declarationAt===undefined||author.statements[definitionAt]?.kind!=="moduleDefinition"||
      author.statements[declarationAt]?.kind!=="element")return null;
  const definitionId=projectedAuthor.statementIdByStatementIndex.get(definitionIndex);
  const declarationId=projectedAuthor.statementIdByStatementIndex.get(declarationIndex);
  if(!definitionId||!declarationId||author.statementIdByStatementIndex.get(definitionAt)!==definitionId||
      author.statementIdByStatementIndex.get(declarationAt)!==declarationId||
      staticSourceOwnerForStatement(author.sourceLexicalNamespace,declarationAt)?.boundary.id!==`module:${definitionId}`)return null;
  const authoredInstance=root.moduleSemanticAnalysis.instancesByStatementId.get(receiver.declaration.statementId);
  const callee=authoredInstance?.callee?.definitionIdentity;
  const authoredDefinition=callee&&author.moduleSemanticAnalysis.definitionsByStatementId.get(callee.localIdentity);
  if(authoredInstance?.calleeResolution!=="resolved"||callee?.documentId!==result.authorDocumentId||
      authoredDefinition?.statementId!==definitionId)return null;
  const slots=authoredDefinition.exports.filter(slot=>slot.kind==="geometry"&&slot.interfaceType===geometry.kind&&
    slot.exportedStatementId===declarationId&&slot.name===result.slot.name&&
    slot.sourceSlot?.blockStatementId===result.slot.blockId&&slot.sourceSlot.entryIndex===result.slot.entryIndex&&
    JSON.stringify([slot.sourceSlot.namePhysicalSpan,slot.sourceSlot.targetPhysicalSpan])===result.slot.sourceSpans);
  return slots.length===1?result.leaf:null;
};
