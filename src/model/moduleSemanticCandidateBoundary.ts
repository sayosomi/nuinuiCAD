import type { CompiledDslDocument, DslReferencePath, DslReferencePickTarget, StatementInfo } from "@nuinuicad/nui-language";
import { formatDslReferencePath, parseDslAuthoredGeometryOperandReference, parseDslSourceReference, occupiedConstructionPickSource, pureConstructionDraftSourceAt, ordinaryConstructionDraftSource, completedModuleArgumentSourceAt, moduleArgumentDraftSourceAt, resolveSourceGeneratedPart, resolveSourceLexicalDeclaration, resolveSourceLexicalPath, sourceNamespaceScopeIdForDeclaration, staticSourceOwnerForStatement, staticExampleTailDeclarationPath } from "@nuinuicad/nui-language";
import type { ModuleDefinitionSemantic, ModuleGeometrySourceTarget, ModuleInstanceSemantic, ModuleMaterialization } from "@nuinuicad/nui-language";
import type { ModuleSemanticAnalysis } from "@nuinuicad/nui-language";
import type { ModuleRuntimeContext } from "@nuinuicad/nui-language";
import type { SourceLexicalDeclaration, SourceLexicalNamespaceIndex } from "@nuinuicad/nui-language";
import { proveGraphModuleBodyOrigin, proveModuleInstance, sameRuntimePath, isModuleGeometryInterfaceAssignable, isDslOptionalValueType, isDerivedPointKeyForGeometryCategory } from "@nuinuicad/nui-language";
import { runtimeGeometryStagePublication } from "../geometry/runtimeGeometryStagePublication";
import { equalFinite } from "../geometry/runtimePublicationEquality";
import type { EvaluationResult } from "../geometry/evaluationTypes";
import { derivedAnchor, referenceAnchor } from "./pointAnchors";
import type { CadElement, ElementId, PointAnchor } from "../types/geometry";

export type CanonicalGeometrySourceReference = {
  /** Canonical authored reference without a derived-point accessor. */
  base: string;
  /** Receiver and member proven independently by the current Source resolver. */
  authoredMember?: { receiver: string; name: string };
  /** Zero-based occurrence ordinal for an explicitly selected statement-for
   * drawable. This is evaluator-owned provenance, never parsed from a
   * generated runtime element id. */
  occurrenceIndex?: number | string;
  /** Structured accessor; never recovered by splitting the formatted token. */
  pointKey?: string;
};

/** Canvas draft and confirmation identity. The candidate owns spelling
 * metadata. Numeric and textual occurrence ordinals share one key. */
export const referencePickReferenceKey = (
  reference: CanonicalGeometrySourceReference
): string => JSON.stringify([
  reference.base,
  reference.pointKey ?? null,
  ...(reference.occurrenceIndex === undefined ? [] : [String(reference.occurrenceIndex)])
]);

export const sourceReferenceBaseForProvenMember = (
  receiver: DslReferencePath, name: string, stagedAuthoredMembers?: true
): Pick<CanonicalGeometrySourceReference, "base" | "authoredMember"> => ({
  base: formatDslReferencePath({ absolute: receiver.absolute, segments: [...receiver.segments, name] }),
  ...(stagedAuthoredMembers ? { authoredMember: { receiver: formatDslReferencePath(receiver), name } } : {})
});

/** A lexical path alone cannot prove the authored selector of a generated part. */
export const sourceReferenceForProvenGeneratedPart = (
  namespace: SourceLexicalNamespaceIndex,
  useIndex: number,
  path: DslReferencePath,
  declaration: SourceLexicalDeclaration
): Pick<CanonicalGeometrySourceReference, "base" | "authoredMember"> | null => {
  const part = declaration.statement.kind === "element" ? declaration.statement.extractPart : undefined;
  if (!part || path.segments.length < 2) return null;
  const receiver = { absolute: path.absolute, segments: path.segments.slice(0, -1) };
  const head = resolveSourceLexicalPath(namespace, useIndex, receiver);
  if (head.kind !== "resolved" || head.declaration.statementIndex !== part.declarationIndex) return null;
  const found = resolveSourceGeneratedPart(namespace, head.declaration, declaration.name);
  return found.kind === "resolved" && found.declaration.statementId === declaration.statementId
    ? sourceReferenceBaseForProvenMember(receiver, declaration.name, true)
    : null;
};

/** Provenance required at the semantic-reference boundary. Runtime element
 * type/name is deliberately not used to infer Module visibility. */
export type ModuleSemanticCandidateContext = {
  stagedAuthoredMembers?: true;
  moduleMaterialization?: ModuleMaterialization;
  moduleSemanticAnalysis?: ModuleSemanticAnalysis;
  /** Exact graph-owned definitions for imported Module origins. */
  moduleRuntimeContext?: ModuleRuntimeContext;
  /** Parser/compiler-owned lexical scope tree. */
  sourceLexicalNamespace?: SourceLexicalNamespaceIndex;
  /** Source identity for ordinary (non-materialized) runtime elements. */
  statementInfoByElementId?: ReadonlyMap<ElementId, Pick<StatementInfo, "statementIndex">>;
};

const sameInstancePath = (left: readonly string[], right: readonly string[]) =>
  left.length === right.length && left.every((entry, index) => entry === right[index]);

const originFor = (elementId: ElementId, context: ModuleSemanticCandidateContext) =>
  context.moduleMaterialization?.originByRuntimeElementId.get(elementId);

const definitionForOrigin = (
  origin: NonNullable<ReturnType<typeof originFor>>,
  context: ModuleSemanticCandidateContext
) => {
  const definition = origin.moduleDefinitionIdentity && context.moduleRuntimeContext
    ? context.moduleRuntimeContext.definitionFor(origin.moduleDefinitionIdentity)
    : context.moduleSemanticAnalysis?.definitionsByStatementId.get(origin.moduleDefinitionStatementId);
  if (origin.moduleDefinitionIdentity && definition?.documentId !== origin.moduleDefinitionIdentity.documentId) return undefined;
  return definition;
};

const exportForOrigin = (origin: NonNullable<ReturnType<typeof originFor>>, context: ModuleSemanticCandidateContext) =>
  definitionForOrigin(origin, context)?.exports.find(entry => entry.exportedStatementId === origin.sourceStatementId);

const wholeSourceGeometryExportMatches = (
  entry: NonNullable<ReturnType<typeof definitionForOrigin>>["exports"][number],
  origin: NonNullable<ReturnType<typeof originFor>>,
  interfaceType: "point" | "path"
): boolean => {
  if (entry.kind !== "geometry" || entry.interfaceType !== interfaceType) return false;
  const target = entry.backingTarget;
  return target?.kind === "sourceGeometry" && !target.pointKey &&
    (!target.stagePath || (target.stagePath.length === 1 && target.stagePath[0] === "final")) &&
    target.statementId === origin.sourceStatementId && target.statementIndex === origin.sourceStatementIndex &&
    entry.sourceSlot?.targetStatementId === target.statementId;
};

/** Generated decl IDs can differ from their resolved export slot IDs. */
export const isPrivateModuleSourceGeometryForCopy = (
  elementId: ElementId, context: ModuleSemanticCandidateContext, interfaceType: "point" | "path"
): boolean => {
  const origin = originFor(elementId, context);
  if (origin?.kind !== "moduleBody" || origin.instancePath.length !== 1) return false;
  const definition = definitionForOrigin(origin, context);
  return Boolean(definition && definition.statementId === origin.moduleDefinitionStatementId &&
    !definition.exports.some(entry => entry.exportedStatementId === origin.sourceStatementId ||
      wholeSourceGeometryExportMatches(entry, origin, interfaceType)));
};

/** Copy in the caller's Example has no insertion anchor. Only a direct
 * transformCopy part can use this route. The export slot has its own ID,
 * so match the compiler-resolved operand, never the slot or display name. */
export const exampleTransformCopyReference = (
  compiled: CompiledDslDocument, elementId: ElementId
): CanonicalGeometrySourceReference | null => {
  const origin = compiled.moduleMaterialization?.originByRuntimeElementId.get(elementId);
  const namespace = compiled.sourceLexicalNamespace;
  const root = compiled.moduleRuntimeContext?.rootDocumentId ?? null;
  if (!namespace || origin?.kind !== "moduleBody" || origin.instancePath.length !== 1 ||
      (origin.sourceDocumentId ?? null) !== root ||
      (origin.moduleDefinitionIdentity?.documentId ?? origin.moduleDefinitionDocumentId ?? null) !== root) return null;
  const part = compiled.statements[origin.sourceStatementIndex];
  if (part?.kind !== "element" || part.type !== "materializedPath" ||
      part.extractPart?.declaration !== "transformCopy" || !part.name) return null;
  const instance = compiled.moduleSemanticAnalysis?.instancesByStatementId.get(origin.instancePath[0]!);
  const definition = definitionForOrigin(origin, compiled);
  const scopes = namespace.scopeIndex;
  if (!definition || definition.statementId !== origin.moduleDefinitionStatementId ||
      instance?.calleeResolution !== "resolved" || instance.callee?.definitionStatementId !== definition.statementId ||
      scopes.scopeOfStatement.get(instance.callee.definitionStatementIndex) !== scopes.rootScopeId) return null;
  const site=compiled.namespaceTransition?staticExampleTailDeclarationPath(namespace,compiled.statements,instance.statementIndex):null;
  if(compiled.namespaceTransition?site?.declaration.statementId!==instance.statementId:
      scopes.scopes.get(scopes.scopeOfStatement.get(instance.statementIndex) ?? "")?.kind !== "example")return null;
  const owner = staticSourceOwnerForStatement(namespace, part.extractPart.declarationIndex)?.boundary;
  if (owner?.id !== `module:${definition.statementId}`) return null;

  const matches = definition.exports.filter(entry => wholeSourceGeometryExportMatches(entry, origin, "path"));
  return matches.length === 1
    ? sourceReferenceBaseForProvenMember(site?.path??{ absolute: false, segments: [instance.name] }, matches[0]!.name, true)
    : null;
};

/** A bound Module body origin and its resolved definition, not a failed
 * root lookup alone, establish the private refusal. */
export const isPrivateModuleReferenceOrigin = (elementId: ElementId, context: ModuleSemanticCandidateContext): boolean => {
  const origin = originFor(elementId, context);
  if (origin?.kind !== "moduleBody" || !origin.instancePath.length || !origin.sourceStatementId) return false;
  const definition = definitionForOrigin(origin, context);
  return Boolean(definition && definition.statementId === origin.moduleDefinitionStatementId &&
    (origin.instancePath.length > 1 || !definition.exports.some(entry => entry.exportedStatementId === origin.sourceStatementId)));
};

const sourceNameCache = new WeakMap<object, ReadonlyMap<string, string>>();

const sourceNameForOrigin = (
  origin: NonNullable<ReturnType<typeof originFor>>,
  context: ModuleSemanticCandidateContext
) => {
  const namespace = context.sourceLexicalNamespace;
  if (!namespace) return null;
  let names = sourceNameCache.get(namespace);
  if (!names) {
    names = new Map(namespace.allDeclarations.map((declaration) => [declaration.statementId, declaration.name]));
    sourceNameCache.set(namespace, names);
  }
  return names.get(origin.sourceStatementId) ?? null;
};

const extractPathForOrigin = (
  origin: NonNullable<ReturnType<typeof originFor>>, context: ModuleSemanticCandidateContext
): string[] | null => {
  const declarations = context.sourceLexicalNamespace?.allDeclarations;
  const declaration = declarations?.find(item => item.statementId === origin.sourceStatementId);
  const statement = declaration?.statement;
  if (statement?.kind !== "element" || !statement.extractPart) return null;
  const head = declarations?.find(item => item.statementIndex === statement.extractPart!.declarationIndex && item.kind === "extract");
  return head ? [head.name, declaration!.name] : null;
};

type SourcePosition = {
  statementIndex: number;
  moduleDefinitionStatementId: string | null;
  scopeId: string;
};

const scopeForStatement = (
  statementIndex: number,
  context: ModuleSemanticCandidateContext
) => context.sourceLexicalNamespace?.scopeIndex.scopeOfStatement.get(statementIndex);

const scopeChainIncludingSelf = (
  context: ModuleSemanticCandidateContext,
  scopeId: string
) => {
  const scopes = context.sourceLexicalNamespace?.scopeIndex.scopes;
  if (!scopes) return [];
  const chain: string[] = [];
  let current: string | null = scopeId;
  while (current) {
    chain.push(current);
    current = scopes.get(current)?.parentId ?? null;
  }
  return chain;
};

const moduleDefinitionForScope = (
  scopeId: string,
  context: ModuleSemanticCandidateContext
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

const sourcePositionFor = (
  elementId: ElementId,
  context: ModuleSemanticCandidateContext
): SourcePosition | null => {
  const origin = originFor(elementId, context);
  const statementIndex = origin?.sourceStatementIndex ?? context.statementInfoByElementId?.get(elementId)?.statementIndex;
  if (statementIndex === undefined) return null;
  return sourcePositionForStatementIndex(statementIndex, origin?.moduleDefinitionStatementId ?? null, context);
};

const sourcePositionForStatementIndex = (
  statementIndex: number,
  moduleDefinitionStatementId: string | null,
  context: ModuleSemanticCandidateContext
): SourcePosition | null => {
  const scopeId = scopeForStatement(statementIndex, context);
  if (!scopeId) return null;
  return {
    statementIndex,
    scopeId,
    moduleDefinitionStatementId: moduleDefinitionStatementId ?? moduleDefinitionForScope(scopeId, context)
  };
};

const lexicallyVisibleFrom = (
  declaration: SourcePosition,
  target: SourcePosition,
  context: ModuleSemanticCandidateContext
) => declaration.statementIndex < target.statementIndex &&
  scopeChainIncludingSelf(context, target.scopeId).includes(declaration.scopeId);

const instanceForPath = (
  instancePath: readonly string[],
  context: ModuleSemanticCandidateContext
) => {
  const statementId = instancePath.at(-1);
  return statementId
    ? context.moduleSemanticAnalysis?.instancesByStatementId.get(statementId)
    : undefined;
};

const referenceSegmentsForModuleInstance = (
  instanceStatementId: string,
  instanceName: string,
  namespace: SourceLexicalNamespaceIndex
): string[] | null => {
  const instanceDeclaration = namespace.allDeclarations.find(declaration =>
    declaration.kind === "moduleInstance" && declaration.statementId === instanceStatementId
  );
  if (!instanceDeclaration) return null;

  const groupNames: string[] = [];
  let scopeId: string | null = instanceDeclaration.scopeId;
  while (scopeId && scopeId !== namespace.scopeIndex.rootScopeId) {
    const scope = namespace.scopeIndex.scopes.get(scopeId);
    if (!scope) return null;
    if (scope.kind === "group" || namespace.namespaceTransition && scope.kind === "namespace") {
      const groupDeclaration = namespace.allDeclarations.find(declaration =>
        (declaration.kind === "group" || namespace.namespaceTransition && declaration.kind === "namespace") && sourceNamespaceScopeIdForDeclaration(declaration) === scopeId
      );
      if (!groupDeclaration) return null;
      groupNames.unshift(groupDeclaration.name);
    }
    scopeId = scope.parentId;
  }
  return [...groupNames, instanceName];
};

/** Choose the shortest spelling that resolves to this exact authored
 * instance from the target's Source position. Qualification may traverse a
 * sibling Group, but only within the same caller Module (or document root).
 * Declaration order remains an independent requirement. */
const instanceReferenceAtTarget = (
  candidatePath: readonly string[],
  target: SourcePosition,
  context: ModuleSemanticCandidateContext
) => {
  const instance = instanceForPath(candidatePath, context);
  const namespace = context.sourceLexicalNamespace;
  if (!instance || !namespace || instance.callerModuleDefinitionStatementId !== target.moduleDefinitionStatementId ||
      instance.statementIndex >= target.statementIndex) return null;
  const resolves = (path: { absolute: boolean; segments: string[] }) => {
    const lookup = resolveSourceLexicalPath(namespace, target.statementIndex, path);
    return lookup.kind === "resolved" && lookup.declaration.kind === "moduleInstance" &&
      lookup.declaration.statementId === instance.statementId &&
      lookup.declaration.statementIndex === instance.statementIndex;
  };
  const direct = { absolute: false, segments: [instance.name] };
  if (resolves(direct)) return direct;
  const segments = referenceSegmentsForModuleInstance(instance.statementId, instance.name, namespace);
  if (!segments) return null;
  for (let start = segments.length - 2; start >= 0; start -= 1) {
    const relative = { absolute: false, segments: segments.slice(start) };
    if (resolves(relative)) return relative;
  }
  if (namespace.namespaceTransition) {
    const absolute = { absolute: true, segments };
    return resolves(absolute) ? absolute : null;
  }
  if (target.moduleDefinitionStatementId !== null) return null;
  // The Module export compiler first resolves the head relatively. It
  // traverses a qualified instance prefix (and honors its absolute flag)
  // only if that first declaration is a group. A shadowing instance or
  // ordinary drawable must not turn this spelling into another export or
  // an invalid reference. Do not change compiler lookup here.
  if (segments.length < 2) return null;
  const head = resolveSourceLexicalDeclaration(namespace, target.statementIndex, segments[0]!);
  if (head.kind !== "resolved" || head.declaration.kind !== "group") return null;
  const absolute = { absolute: true, segments };
  return resolves(absolute) ? absolute : null;
};

/** A whole occupied point input in a root XY offset, not a selector,
 * numeric expression, nested declaration, or marker. */
export const isOccupiedRootOffsetFrom = (compiled: CompiledDslDocument, target: DslReferencePickTarget) => {
  const source=occupiedConstructionPickSource(compiled,target);
  const statement=compiled.statements[target.sourceAnchor.statementIndex];
  if(source?.slotKind!=="ordinary"||source.label!=="from"||source.type!=="offsetPoint"||source.scope.kind!=="file"||
    statement?.kind!=="element"||statement.enclosing||target.role!=="geometry"||target.expectedGeometryInterface!=="point")return false;
  // Preserve the already-proved forwarded publication boundary: a plain
  // named point, not a projected accessor or indexed runtime collection.
  const raw=compiled.spans.sourceMap.source.slice(target.range.from,target.range.to);
  const plain=parseDslSourceReference(raw);
  const text=parseDslAuthoredGeometryOperandReference(raw)??(plain.kind==="valid"?plain.reference:null);
  return !!text&&text.property===null&&text.occurrenceIndex===null&&
    (text.postfix??[]).every(part=>part.kind==="member"&&!part.optional);
};



const finalUnprojectedDrawable = (
  input: ReturnType<NonNullable<NonNullable<CompiledDslDocument["moduleGeometryRuntime"]>["resolveInputTarget"]>>,
  runtimeElementId: ElementId,
  type: "line" | "path" | "point"
) => input?.kind === "drawable" && input.elementId === runtimeElementId &&
  (input.geometryType === type || (type === "path" && input.geometryType === "line")) &&
  !input.pointKey && (!input.stagePath || (input.stagePath.length === 1 && input.stagePath[0] === "final"));

type DeferredGeometryPublication = Extract<ModuleGeometrySourceTarget, { kind: "deferredModuleExport" }>;

const directForwardingChild = (
  graph: ModuleRuntimeContext, definition: ModuleDefinitionSemantic, publication: DeferredGeometryPublication
) => {
  const document = definition.documentId && graph.documentFor(definition.documentId);
  if (!document) return undefined;
  const child = document.moduleSemanticAnalysis.instancesByStatementId.get(publication.instanceStatementId);
  const source = child && document.statements[child.statementIndex];
  if (child?.identity?.documentId !== document.documentId ||
      child.identity.localIdentity !== publication.instanceStatementId ||
      child.statementIndex !== publication.instanceStatementIndex ||
      child.callerModuleDefinitionStatementId !== definition.statementId ||
      child.calleeResolution !== "resolved" || !child.callee?.definitionIdentity ||
      source?.kind !== "moduleInstance" ||
      staticSourceOwnerForStatement(document.sourceLexicalNamespace,child.statementIndex)?.boundary.id!==`module:${definition.statementId}`) return undefined;
  return { child, identity: child.callee.definitionIdentity };
};

/** Prove the entire public forwarding chain against the canonical runtime
 * and current saved graph. The terminal declaration and the public alias
 * are different identities; intermediate modules may not bypass their
 * own declared exports. Each resolved edge must name the same drawable. */
export const proveGraphPublishedDrawableForPick = (
  compiled: CompiledDslDocument, instance: ModuleInstanceSemantic, runtimeElementId: ElementId,
  expected: "point" | "line" | "path", evaluation: EvaluationResult, receiverDepth=0, requireFinalStage=false
) => {
  const graph=compiled.moduleRuntimeContext,runtime=compiled.moduleGeometryRuntime;
  const terminal=proveGraphModuleBodyOrigin(compiled,instance,runtimeElementId);
  const root=proveModuleInstance(compiled,instance);
  if(!graph?.graph.valid||!runtime||!terminal||!root||evaluation.errors.length)return [];
  const final=evaluation.computedGeometry.get(runtimeElementId);
  if(!final||final.elementId!==runtimeElementId)return [];
  const origin=terminal.origin;
  if(receiverDepth<0||receiverDepth>=origin.instancePath.length)return [];
  let receivingDefinition=root.definition,receivingPath=root.path,receivingCall=instance;
  for(let depth=1;depth<=receiverDepth;depth++){
    const childId=origin.instancePath[depth],documentId=receivingDefinition.documentId;
    const child=documentId&&childId?graph.instanceFor({documentId,localIdentity:childId}):undefined;
    if(!child?.callee?.definitionIdentity||child.callerModuleDefinitionStatementId!==receivingDefinition.statementId)return [];
    const definition=graph.definitionFor(child.callee.definitionIdentity);
    if(!definition)return [];
    receivingDefinition=definition;receivingPath=graph.runtimePathForInstance(receivingPath,child);receivingCall=child;
  }
  const provesInput=(input:ReturnType<NonNullable<typeof runtime.resolveInputTarget>>) => {
    if(input?.kind!=="drawable"||input.elementId!==runtimeElementId||input.pointKey!==undefined||
      (input.geometryType!==expected&&!(expected==="path"&&input.geometryType==="line")))return false;
    const stagePath=input.stagePath??["final"];
    if(requireFinalStage&&!(stagePath.length===1&&stagePath[0]==="final")){
      // A saved export after processing is normally lowered to a compiler
      // prefix, not the literal final stage. The typed schedule, not equal
      // coordinates, must prove that it is the last root recipe's output.
      const plans=compiled.typedDependencyGraph?.transformationPlans;
      const rootOutput=(output:NonNullable<typeof plans>[number]["outputStages"][number])=>
        output.ownerId===runtimeElementId&&output.occurrenceIndex===undefined;
      const rootPlans=plans?.filter(plan=>plan.outputStages.some(output=>rootOutput(output)&&
        sameRuntimePath(output.stagePath,["final"])))??[];
      const last=rootPlans.at(-1);
      const stageOwners=plans?.filter(plan=>plan.outputStages.some(output=>rootOutput(output)&&
        sameRuntimePath(output.stagePath,stagePath)))??[];
      if(!last||stageOwners.length!==1||stageOwners[0]!==last)return false;
    }
    const stage=runtimeGeometryStagePublication(evaluation,runtimeElementId,stagePath);
    return !!stage&&stage.elementId===runtimeElementId&&equalFinite(stage,final);
  };
  return receivingDefinition.exports.filter(entry=>{
    if(entry.kind!=="geometry"||!isModuleGeometryInterfaceAssignable(entry.interfaceType,expected)||!entry.sourceSlot||!receivingCall.identity||!entry.exportedIdentity)return false;
    const publication=runtime.resolvePublishedGeometryInput?.({instanceStatementId:receivingCall.statementId,
      instanceIdentity:receivingCall.identity,exportName:entry.name},receivingPath.slice(0,-1));
    if(!publication||!sameRuntimePath(publication.instancePath,receivingPath)||!provesInput(publication.input)||
      publication.exported.exportedStatementId!==entry.exportedStatementId||
      publication.exported.exportedIdentity?.documentId!==entry.exportedIdentity.documentId||publication.exported.name!==entry.name)return false;
    let exported=entry,definition=receivingDefinition,path=receivingPath;
    for(let depth=receiverDepth;depth<origin.instancePath.length;depth++){
      if(exported.kind!=="geometry"||!isModuleGeometryInterfaceAssignable(exported.interfaceType,expected)||!exported.sourceSlot||
        !definition.documentId||exported.ownerModuleDefinitionStatementId!==definition.statementId||
        exported.exportedIdentity?.documentId!==definition.documentId)return false;
      const backing=exported.backingTarget;
      if(!backing){
        return depth===origin.instancePath.length-1&&sameRuntimePath(path,terminal.path)&&
          definition.statementId===terminal.definition.statementId&&definition.documentId===terminal.document.documentId&&
          exported.exportedStatementId===origin.sourceStatementId&&exported.exportedStatementIndex===origin.sourceStatementIndex&&
          exported.exportedIdentity.localIdentity===origin.sourceStatementId&&
          exported.sourceSlot.targetStatementId===origin.sourceStatementId&&exported.sourceSlot.targetStatementIndex===origin.sourceStatementIndex;
      }
      if(!exported.sourceSlot.geometryOperand||!provesInput(runtime.resolveInputTarget?.(backing,path)??null))return false;
      if(backing.kind==="sourceGeometry"){
        return depth===origin.instancePath.length-1&&sameRuntimePath(path,terminal.path)&&
          definition.statementId===terminal.definition.statementId&&definition.documentId===terminal.document.documentId&&
          !backing.pointKey&&backing.statementId===origin.sourceStatementId&&backing.statementIndex===origin.sourceStatementIndex&&
          (!backing.identity||backing.identity.documentId===origin.sourceDocumentId)&&
          exported.sourceSlot.targetStatementId===backing.statementId&&exported.sourceSlot.targetStatementIndex===backing.statementIndex;
      }
      if(backing.kind!=="deferredModuleExport"||backing.pointKey||!isModuleGeometryInterfaceAssignable(backing.expectedInterfaceType,expected)||
        backing.instanceStatementId!==origin.instancePath[depth+1])return false;
      const next=directForwardingChild(graph,definition,backing);
      const nextDefinition=next&&graph.definitionFor(next.identity);
      if(!next||!nextDefinition)return false;
      const nextPath=graph.runtimePathForInstance(path,next.child);
      const bound=runtime.resolvePublishedGeometryInput?.(backing,path);
      if(!bound||!sameRuntimePath(bound.instancePath,nextPath)||!sameRuntimePath(nextPath,terminal.path.slice(0,nextPath.length))||
        !provesInput(bound.input)||bound.exported.name!==backing.exportName||
        !nextDefinition.exports.some(candidate=>candidate.kind==="geometry"&&candidate.name===bound.exported.name&&
          candidate.exportedStatementId===bound.exported.exportedStatementId&&candidate.exportedIdentity?.documentId===bound.exported.exportedIdentity?.documentId))return false;
      exported=bound.exported;definition=nextDefinition;path=nextPath;
    }
    return false;
  });
};

/** A single Canvas copy is a read of the current published member, not a
 * Pick at an invented Source position. Reuse the graph publication chain;
 * the selected generated body must be the final drawable of a saved Module. */
export const savedGeneratedPublicCopyReference = (
  compiled: CompiledDslDocument, evaluation: EvaluationResult, runtimeElementId: ElementId
) => {
  const graph=compiled.moduleRuntimeContext,namespace=compiled.sourceLexicalNamespace;
  const origin=originFor(runtimeElementId,compiled);
  if(!graph?.valid||!namespace||origin?.kind!=="moduleBody"||origin.sourceDocumentId===graph.rootDocumentId||
    compiled.diagnostics.some(item=>item.severity==="error")||compiled.bindingIssueDiagnostics?.some(item=>item.severity==="error"))return null;
  const instance=compiled.moduleSemanticAnalysis?.instancesByStatementId.get(origin.instancePath[0]!);
  if(!instance)return null;
  const terminal=proveGraphModuleBodyOrigin(compiled,instance,runtimeElementId);
  const part=terminal?.document.statements[origin.sourceStatementIndex];
  if(!terminal||terminal.document.source.kind!=="dependency-saved"||part?.kind!=="element"||
    !part.extractPart||part.type!=="materializedPath")return null;
  const owner=terminal.document.statements[part.extractPart.declarationIndex];
  if(owner?.kind!=="extract"||owner.declaration!==part.extractPart.declaration||
    !owner.parts[part.extractPart.partIndex])return null;
  const matches=proveGraphPublishedDrawableForPick(compiled,instance,runtimeElementId,"path",evaluation,0,true);
  if(matches.length!==1)return null;
  const exported=matches[0]!;
  if(exported.kind!=="geometry"||isDslOptionalValueType(exported.declaredValueType))return null;
  const site=staticSourceOwnerForStatement(namespace,instance.statementIndex);
  let path:DslReferencePath;
  let exampleTailScope=false;
  if(site?.boundary.kind==="root"){
    const segments=referenceSegmentsForModuleInstance(instance.statementId,instance.name,namespace);
    if(!segments)return null;
    path={absolute:false,segments};
    const resolved=resolveSourceLexicalPath(namespace,0,path);
    if(resolved.kind!=="resolved"||resolved.declaration.kind!=="moduleInstance"||
      resolved.declaration.statementId!==instance.statementId||resolved.declaration.statementIndex!==instance.statementIndex)return null;
  }else{
    const example=staticExampleTailDeclarationPath(namespace,compiled.statements,instance.statementIndex);
    if(example?.declaration.kind!=="moduleInstance"||example.declaration.statementId!==instance.statementId)return null;
    path=example.path;
    exampleTailScope=true;
  }
  const category=exported.category??(exported.interfaceType==="point"?"point":"path");
  return {reference:sourceReferenceBaseForProvenMember(path,exported.name,true),exampleTailScope,
    endpointKeys:(["start","end"] as const).filter(key=>isDerivedPointKeyForGeometryCategory(category,key))};
};

/** Pick of an occupied whole-geometry slot may use a directly published
 * member. Its public slot is not the rendered statement. */
export const directPublishedGeometryResolverForPick = (
  compiled: CompiledDslDocument,
  target: DslReferencePickTarget,
  context: ModuleSemanticCandidateContext,
  evaluation: EvaluationResult
): ((runtimeElementId: ElementId) => CanonicalGeometrySourceReference | null) | null => {
  const anchor = target.sourceAnchor;
  const { from, to } = target.range;
  const source = compiled.spans.sourceMap;
  const scope = sourcePositionForStatementIndex(anchor.statementIndex, null, context);
  const expected = target.expectedGeometryInterface;
  const exactWholeSlot=!!(occupiedConstructionPickSource(compiled,target)||pureConstructionDraftSourceAt(compiled,target)||
    ordinaryConstructionDraftSource(compiled,target)||completedModuleArgumentSourceAt(compiled,target)||moduleArgumentDraftSourceAt(compiled,target));
  if (!context.stagedAuthoredMembers || target.syntax === "transformationTarget" ||
      target.role !== "geometry" || target.multiplicity !== "single" ||
      (expected !== "path" && expected !== "line" && (expected !== "point" || !(compiled.moduleRuntimeContext?exactWholeSlot:isOccupiedRootOffsetFrom(compiled,target)))) ||
      anchor.sourceRevision !== source.sourceRevision ||
      compiled.statementMap?.statementIdByStatementIndex?.get(anchor.statementIndex) !== anchor.statementId ||
      !scope || scope.scopeId !== anchor.scopeId || (!compiled.moduleRuntimeContext&&scope.moduleDefinitionStatementId!==null) ||
      !Number.isSafeInteger(from) || !Number.isSafeInteger(to) ||
      from < anchor.statementRange.from || to > anchor.statementRange.to || from > to ||
      (from===to&&!(compiled.moduleRuntimeContext&&exactWholeSlot)) ||
      (!compiled.moduleRuntimeContext&&source.source.slice(from, to).trim() === "<?>")) return null;
  const scopes = scopeChainIncludingSelf(context, scope.scopeId)
    .map(id => context.sourceLexicalNamespace?.scopeIndex.scopes.get(id)?.kind);
  if (!scopes.length || scopes.at(-1) !== "root" ||
      scopes.some(kind => kind !== "group" && !(compiled.namespaceTransition && kind === "namespace") && kind !== "example" && kind !== "module" && kind !== "root")) return null;
  const runtime = compiled.moduleGeometryRuntime;
  if (!runtime) return null;
  return runtimeElementId => {
    const origin = originFor(runtimeElementId, context);
    if (origin?.kind !== "moduleBody" || !origin.instancePath.length) return null;
    const outer = origin.instancePath.slice(0, 1);
    const instance = instanceForPath(outer, context);
    if(compiled.moduleRuntimeContext&&instance){
      // A Source Module can see only its directly authored nested receiver,
      // never the terminal descendant or a disjoint root occurrence.
      const graph=compiled.moduleRuntimeContext,rootId=graph.rootDocumentId;
      let receiverDepth=scope.moduleDefinitionStatementId===null?0:-1;
      let owner=instance.callee?.definitionIdentity&&graph.definitionFor(instance.callee.definitionIdentity);
      for(let depth=1;receiverDepth<0&&owner&&depth<origin.instancePath.length;depth++){
        const id=origin.instancePath[depth],documentId=owner.documentId;
        const child=id&&documentId?graph.instanceFor({documentId,localIdentity:id}):undefined;
        if(!child?.callee?.definitionIdentity||child.callerModuleDefinitionStatementId!==owner.statementId)break;
        if(child.identity?.documentId===rootId&&child.callerModuleDefinitionStatementId===scope.moduleDefinitionStatementId)receiverDepth=depth;
        owner=graph.definitionFor(child.callee.definitionIdentity);
      }
      if(receiverDepth<0)return null;
      const receiverPath=origin.instancePath.slice(0,receiverDepth+1);
      // Draft candidate presentation borrows authored Source scopes, while
      // provenance must be checked against the exact projected execution.
      const draft=compiled.unassignedReferenceDraft?.compiled;
      const execution=draft?.moduleMaterialization===compiled.moduleMaterialization&&
        draft?.moduleGeometryRuntime===compiled.moduleGeometryRuntime?draft:compiled;
      const selected=instance.identity&&execution?.moduleRuntimeContext?.instanceFor(instance.identity);
      const matches=execution&&selected?proveGraphPublishedDrawableForPick(execution,selected,runtimeElementId,expected,evaluation,receiverDepth):[];
      const instancePath=matches.length===1?instanceReferenceAtTarget(receiverPath,scope,context):null;
      return instancePath?sourceReferenceBaseForProvenMember(instancePath,matches[0]!.name,true):null;
    }
    if(origin.instancePath.length!==(expected==="path"?1:2))return null;
    const callee = instance?.callee;
    const definition = callee && (context.moduleRuntimeContext?.definitionFor(callee.definitionIdentity) ??
      callee.definition ?? context.moduleSemanticAnalysis?.definitionsByStatementId.get(callee.definitionStatementId));
    const originDefinition = definitionForOrigin(origin, context);
    if (!definition || !originDefinition || instance?.calleeResolution !== "resolved" ||
        callee?.definitionStatementId !== definition.statementId ||
        (definition.documentId !== undefined && callee.definitionDocumentId !== definition.documentId)) return null;
    if (expected === "point" && (!definition.documentId || !origin.sourceDocumentId ||
        originDefinition.documentId !== origin.sourceDocumentId || origin.moduleDefinitionStatementId !== originDefinition.statementId ||
        !sameInstancePath(origin.runtimeInstancePath ?? origin.instancePath, origin.instancePath))) return null;
    const sameAuthoredGeometry = (backing: { statementId: string; statementIndex: number; identity?: { documentId: string } }) =>
      backing.statementId === origin.sourceStatementId && backing.statementIndex === origin.sourceStatementIndex &&
      (!backing.identity || backing.identity.documentId === origin.sourceDocumentId);
    const matches = definition.exports.filter(entry => {
      if (entry.kind !== "geometry" || entry.interfaceType !== expected || !entry.sourceSlot?.geometryOperand ||
          entry.ownerModuleDefinitionStatementId !== definition.statementId ||
          (entry.exportedIdentity && entry.exportedIdentity.documentId !== definition.documentId)) return false;
      const backing = entry.backingTarget;
      if (expected === "path") {
        return definition.statementId === originDefinition.statementId && definition.documentId === originDefinition.documentId && backing?.kind === "sourceGeometry" &&
          backing.category === "path" && !backing.pointKey && entry.sourceSlot.targetStatementId === backing.statementId &&
          entry.sourceSlot.targetStatementIndex === backing.statementIndex && sameAuthoredGeometry(backing) &&
          finalUnprojectedDrawable(runtime.resolveInputTarget?.(backing, outer) ?? null, runtimeElementId, "path");
      }
      if (backing?.kind !== "deferredModuleExport" || backing.expectedInterfaceType !== expected ||
          backing.pointKey || backing.instanceStatementId !== origin.instancePath[1]) return false;
      if (expected === "point") {
        const documentId = definition.documentId;
        if (!documentId) return false;
        const owner = context.moduleRuntimeContext?.documentFor(documentId)?.moduleSemanticAnalysis ??
          (context.moduleSemanticAnalysis?.documentId === documentId ? context.moduleSemanticAnalysis : undefined);
        const nested = owner?.instancesByStatementId.get(backing.instanceStatementId);
        if (!nested || nested.identity?.documentId !== documentId ||
            nested.identity?.localIdentity !== backing.instanceStatementId || nested.statementIndex !== backing.instanceStatementIndex ||
            nested.callerModuleDefinitionStatementId !== definition.statementId || nested.calleeResolution !== "resolved") return false;
      }
      const child = runtime.resolvePublishedGeometryInput?.(backing, outer);
      if (!child || !sameInstancePath(child.instancePath, origin.instancePath) || child.exported.interfaceType !== expected ||
          child.exported.ownerModuleDefinitionStatementId !== originDefinition.statementId ||
          (child.exported.exportedIdentity && child.exported.exportedIdentity.documentId !== origin.sourceDocumentId) ||
          !finalUnprojectedDrawable(child.input, runtimeElementId, expected)) return false;
      if (expected === "point" && (child.exported.exportedIdentity?.documentId !== origin.sourceDocumentId ||
          child.exported.exportedIdentity?.localIdentity !== origin.sourceStatementId)) return false;
      const childBacking = child.exported.backingTarget;
      return (child.exported.exportedStatementId === origin.sourceStatementId &&
          (expected === "line" || child.exported.exportedStatementIndex === origin.sourceStatementIndex)) ||
        (childBacking?.kind === "sourceGeometry" && childBacking.category === expected &&
          !childBacking.pointKey && sameAuthoredGeometry(childBacking));
    });
    if (matches.length !== 1) return null;
    const instancePath = instanceReferenceAtTarget(outer, scope, context);
    return instancePath ? sourceReferenceBaseForProvenMember(instancePath, matches[0]!.name, true) : null;
  };
};

const isExportVisible = (
  candidateOrigin: NonNullable<ReturnType<typeof originFor>>,
  targetOrigin: NonNullable<ReturnType<typeof originFor>> | undefined,
  targetPosition: SourcePosition | null,
  context: ModuleSemanticCandidateContext
) => {
  if (!exportForOrigin(candidateOrigin, context)) return false;
  const candidatePath = candidateOrigin.instancePath;

  // A root module instance is the only exported runtime member that may cross
  // the document/Module boundary. Its declaration is checked when the target
  // has a known source position; an unknown virtual root target remains the
  // established direct-root export path.
  if (candidatePath.length === 1) {
    const instance = instanceForPath(candidatePath, context);
    if (!instance || instance.callerModuleDefinitionStatementId !== null) return false;
    if (!targetPosition) return true;
    return instanceReferenceAtTarget(candidatePath, targetPosition, context) !== null;
  }

  // A nested export is visible only from the caller Module body in which its
  // module instance was authored. It must not leak through materialization to
  // the root document || to a sibling/outer Module body.
  if (!targetOrigin || !targetPosition) return false;
  // Only the instance authored directly in the target Module body may expose
  // one of its callee's exports. A deeper runtime path is transitive && must
  // first be re-exported by each intermediate Module definition.
  if (candidatePath.length !== targetOrigin.instancePath.length + 1) return false;
  if (!targetOrigin.instancePath.every((id, index) => candidatePath[index] === id)) return false;
  const nestedInstanceId = candidatePath.at(-1);
  if (!nestedInstanceId) return false;
  const nestedInstance = context.moduleSemanticAnalysis?.instancesByStatementId.get(nestedInstanceId);
  if (!nestedInstance || nestedInstance.callerModuleDefinitionStatementId !== targetOrigin.moduleDefinitionStatementId) return false;
  return instanceReferenceAtTarget(candidatePath, targetPosition, context) !== null;
};

/** Returns false only at the semantic candidate boundary. Drawing && normal
 * hit testing remain independent && continue to see the runtime geometry. */
export const isSemanticGeometryCandidateAllowed = ({
  candidateElementId,
  targetElementId,
  context
}: {
  candidateElementId: ElementId;
  targetElementId: ElementId;
  context: ModuleSemanticCandidateContext;
}) => {
  const candidateOrigin = originFor(candidateElementId, context);
  if (!candidateOrigin || candidateOrigin.kind !== "moduleBody") return true;
  const targetOrigin = originFor(targetElementId, context);
  const targetPosition = sourcePositionFor(targetElementId, context);
  if (isExportVisible(candidateOrigin, targetOrigin, targetPosition, context)) return true;
  if (exportForOrigin(candidateOrigin, context)) return false;

  // Private materialized geometry remains ordinary runtime geometry, but a
  // semantic source reference may cross neither a Module boundary nor a
  // lexical scope. Missing compiler scope metadata is intentionally fail-closed.
  const candidatePosition = sourcePositionFor(candidateElementId, context);
  const extractPath = extractPathForOrigin(candidateOrigin, context);
  const extractLookup = extractPath && targetPosition && context.sourceLexicalNamespace
    ? resolveSourceLexicalPath(context.sourceLexicalNamespace, targetPosition.statementIndex, { absolute: false, segments: extractPath }) : null;
  const extractVisible = candidatePosition && targetPosition && candidatePosition.statementIndex < targetPosition.statementIndex &&
    extractLookup?.kind === "resolved" && extractLookup.declaration.statementId === candidateOrigin.sourceStatementId;
  return Boolean(
    targetOrigin?.kind === "moduleBody" &&
    candidatePosition &&
    targetPosition &&
    sameInstancePath(targetOrigin.instancePath, candidateOrigin.instancePath) &&
    candidateOrigin.moduleDefinitionStatementId === targetOrigin.moduleDefinitionStatementId &&
    (extractVisible || lexicallyVisibleFrom(candidatePosition, targetPosition, context))
  );
};

/** Resolve the structured source token that semantic candidate adoption must
 * persist. Exported Module members use the existing qualified Module syntax;
 * private members use their authored lexical name only inside that Module. */
export const sourceReferenceForRuntimeElement = ({
  runtimeElementId,
  targetElementId,
  context,
  pointKey,
  occurrenceIndex
}: {
  runtimeElementId: ElementId;
  targetElementId?: ElementId;
  context: ModuleSemanticCandidateContext;
  pointKey?: string;
  occurrenceIndex?: number;
}): CanonicalGeometrySourceReference | null => {
  const origin = originFor(runtimeElementId, context);
  if (!origin || origin.kind !== "moduleBody") return null;
  if (targetElementId !== undefined
    ? !isSemanticGeometryCandidateAllowed({ candidateElementId: runtimeElementId, targetElementId, context })
    : !isExportVisible(origin, undefined, null, context)) return null;
  const exported = exportForOrigin(origin, context);

  if (exported) {
    const instanceStatementId = origin.instancePath.at(-1);
    const instanceName = instanceStatementId
      ? context.moduleSemanticAnalysis?.instancesByStatementId.get(instanceStatementId)?.name
      : undefined;
    if (!instanceStatementId || !instanceName) return null;
    if (targetElementId === undefined) {
      const namespace = context.sourceLexicalNamespace;
      if (!namespace) return null;
      const instanceSegments = referenceSegmentsForModuleInstance(instanceStatementId, instanceName, namespace);
      if (!instanceSegments) return null;
      const resolved = resolveSourceLexicalPath(namespace, 0, { absolute: false, segments: instanceSegments });
      if (resolved?.kind !== "resolved" || resolved.declaration.statementId !== instanceStatementId) return null;
      return {
        ...sourceReferenceBaseForProvenMember({ segments: instanceSegments, absolute: false }, exported.name, context.stagedAuthoredMembers),
        ...(occurrenceIndex === undefined ? {} : { occurrenceIndex }),
        ...(pointKey ? { pointKey } : {})
      };
    }
    const targetPosition = sourcePositionFor(targetElementId, context);
    const instancePath = targetPosition
      ? instanceReferenceAtTarget(origin.instancePath, targetPosition, context)
      : null;
    if (targetPosition && !instancePath) return null;
    return {
      ...sourceReferenceBaseForProvenMember(instancePath ?? { segments: [instanceName], absolute: false }, exported.name, context.stagedAuthoredMembers),
      ...(occurrenceIndex === undefined ? {} : { occurrenceIndex }),
      ...(pointKey ? { pointKey } : {})
    };
  }

  // Private source names come from the stable source statement identity, not
  // from the materialized runtime element's display name.
  const sourceName = sourceNameForOrigin(origin, context);
  if (!sourceName) return null;
  const base = formatDslReferencePath({ segments: extractPathForOrigin(origin, context) ?? [sourceName], absolute: false });
  return {
    base,
    ...(occurrenceIndex === undefined ? {} : { occurrenceIndex }),
    ...(pointKey ? { pointKey } : {})
  };
};

/** Builds the authored root-document spelling for a generated row. Root
 * templates have no Module origin, so the source name comes from the template
 * declaration while the ordinal comes from evaluator-owned row order. */
export const sourceReferenceForRootTemplate = ({
  templatePath,
  occurrenceIndex,
  pointKey
}: {
  templatePath: readonly string[];
  occurrenceIndex: number;
  pointKey?: string;
}): CanonicalGeometrySourceReference | null => {
  if (templatePath.length === 0 || templatePath.some((part) => !part.trim())) return null;
  return {
    base: formatDslReferencePath({ segments: [...templatePath], absolute: false }),
    occurrenceIndex,
    ...(pointKey ? { pointKey } : {})
  };
};

export const sourceReferenceForAnchor = ({
  anchor,
  targetElementId,
  context,
  occurrenceIndex
}: {
  anchor: PointAnchor;
  targetElementId: ElementId;
  context: ModuleSemanticCandidateContext;
  occurrenceIndex?: number;
}): CanonicalGeometrySourceReference | null => {
  if (anchor.mode === "reference") {
    return sourceReferenceForRuntimeElement({
      runtimeElementId: anchor.pointId,
      targetElementId,
      context,
      occurrenceIndex
    });
  }
  if (anchor.mode === "derived") {
    return sourceReferenceForRuntimeElement({
      runtimeElementId: anchor.elementId,
      targetElementId,
      context,
      pointKey: anchor.pointKey,
      occurrenceIndex
    });
  }
  return null;
};

export const sourceReferenceBaseText = (reference: CanonicalGeometrySourceReference) => {
  const member = reference.authoredMember;
  const base = member ? `${member.receiver}.${member.name}` : reference.base;
  return `${base}${reference.occurrenceIndex === undefined ? "" : `[${reference.occurrenceIndex}]`}`;
};

export const pointAnchorForSourceReference = (
  sourceReference: CanonicalGeometrySourceReference
): PointAnchor => {
  const sourceToken = sourceReferenceBaseText(sourceReference);
  return sourceReference.pointKey
    ? derivedAnchor(sourceToken, sourceReference.pointKey)
    : referenceAnchor(sourceToken);
};

/** Direct point selectors do not include evaluator-owned Bézier knot IDs.
 * Knots still expose indexed numeric properties through the Source resolver. */
export const isAuthoredDirectPointKey = (key: string): key is "start" | "end" | "center" =>
  key === "start" || key === "end" || key === "center";

export const sourceReferenceText = (
  reference: CanonicalGeometrySourceReference | null,
  authoredGeometry?: true
) => {
  if (!reference) return null;
  const base = sourceReferenceBaseText(reference);
  if (!reference.pointKey) return base;
  if (authoredGeometry && !isAuthoredDirectPointKey(reference.pointKey)) return null;
  return `${base}${authoredGeometry || reference.authoredMember ? "#" : "."}${reference.pointKey}`;
};

export const sourceReferenceForElement = ({
  element,
  targetElementId,
  context,
  property,
  occurrenceIndex
}: {
  element: CadElement;
  targetElementId: ElementId;
  context: ModuleSemanticCandidateContext;
  property?: string;
  occurrenceIndex?: number;
}) => {
  const base = sourceReferenceForRuntimeElement({
    runtimeElementId: element.id,
    targetElementId,
    context,
    occurrenceIndex
  });
  const text = sourceReferenceText(base);
  return text && property ? `${text}.${property}` : text;
};
