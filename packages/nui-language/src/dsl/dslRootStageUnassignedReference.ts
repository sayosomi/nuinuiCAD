import { isStaticNamedAuthoredScope } from "./sourceOwnership";
import { sourceOwnerForRuntimeElementId } from "./sourceOwnership";
import type { TypedDependencyEndpoint, TypedDependencyEdge } from "../scalars/typedDependencyGraph";
import type { CadElement } from "../model/cadDocumentTypes";
import { projectAuthoringRootOnSavedGraph } from "../document/multiDocumentImportGraph";
import { analyzeMultiDocumentModuleSemantics, moduleDeclarationContributor } from "../document/multiDocumentModuleSemantics";
import type { CompileDslDocumentOptions, CompiledDslDocument } from "./dslDocument";
import { parseDslAuthoredTransformationTarget, parseDslSourceReference } from "./dslReferenceTokens";
import type { DslDiagnostic, DslStatement, ParseDslResult } from "./dslTypes";
import { projectUnassignedAuthoredStatements, sameRetainedEdges, type UnassignedReferenceDraft } from "./dslUnassignedReferenceProjection";
import { UNASSIGNED_GEOMETRY_REFERENCE_CODE, UNASSIGNED_GEOMETRY_REFERENCE_TOKEN } from "./dslUnassignedReference";
import { projectStatementIndexMap } from "./exampleSourceProjection";
import { createModuleRuntimeContext } from "./moduleRuntimeContext";
import { rootOrdinarySegmentDraftSlot, type GraphUnassignedReferenceTarget } from "./moduleUnassignedReference";
import { propertyBindingOccurrenceKey } from "../scalars/propertyBindingCompiler";
import { canonicalRetainedTransformationGraphMatches } from "./moduleSegmentMoveProof";
import { rootStageReferenceLayoutFor } from "./dslRootStageReferenceLayout";
import { sameStageMarkerSource, stageReferenceSlotsInStatement, stageReferenceSourceForAnchor, stageSlotMatchesTarget, type StageReferenceTarget } from "./dslStageReferenceSource";
import { resolveTransformationStageSelection, transformationPrefixName } from "./transformationRecipes";
import { buildSourceLexicalNamespaceIndex, resolveSourceLexicalPath } from "./sourceLexicalNamespaceIndex";

type SavedStageTarget = { id: string; endpoint?: "start" | "end" };
type SavedStageReceipt = {
  moduleId?: string;
  exampleInstanceId?: string;
  exampleStatementId?: string;
  scopeId: string;
  fixedTargets: ReadonlyMap<number, SavedStageTarget>;
  fixedPoints: ReadonlyMap<string, string>;
  potential: ReadonlySet<string>;
  affected: ReadonlySet<string>;
};

export type RootStageUnassignedPhase = {
  ownerStatementId: string;
  construction: "edge" | "extend" | "move" | "mirrorMove";
  directGroupStatementId?: string;
  exampleStatementId?: string;
  /** Private selection geometry only; never the current Canvas or Output. */
  headerCandidate: CompiledDslDocument;
  targetOwnerIds: ReadonlySet<string>;
  /** Exact known Edge operand owners; a marker cannot pick either of a sibling's endpoints. */
  edgeKnownOwnersByOrdinal?: ReadonlyMap<number, string>;
  pointOwnerIds: ReadonlySet<string>;
  slots: readonly GraphUnassignedReferenceTarget[];
  /** Exact source and occurrence receipts for a saved-graph stage projection. */
  savedStage?: SavedStageReceipt;
};

export const rootStageSlotForPick = (compiled: CompiledDslDocument, target: StageReferenceTarget) => {
  const phase = compiled.unassignedReferenceDraft?.rootStagePhase;
  const source = phase && stageReferenceSourceForAnchor(compiled, target.sourceAnchor);
  if (!phase || !source || source.statementId !== phase.ownerStatementId || source.statement.construction !== phase.construction) return;
  const slots = source.slots.filter(candidate => candidate.state === "hole" && stageSlotMatchesTarget(candidate, target));
  const slot = slots.length === 1 ? slots[0] : undefined;
  const markers = slot ? phase.slots.filter(marker => sameStageMarkerSource(slot, marker)) : [];
  return markers.length === 1 ? markers[0] : undefined;
};

type StageStatement = Extract<DslStatement, { kind: "transformation" }>;

export const exactStageUnassignedSlots = (statement: StageStatement, authored: ParseDslResult): GraphUnassignedReferenceTarget[] => {
  const layout = rootStageReferenceLayoutFor(statement.construction);
  if (!layout || !statement.targets.length || (!layout.headerList && (
      statement.targets.length !== 1 || statement.targets[0]?.span.start !== statement.targetSpan.start ||
      statement.targets[0]?.span.end !== statement.targetSpan.end))) return [];
  const params = layout.pointParameters;
  const named = params.map(key => statement.attrs.filter(attr => attr.key === key));
  if (statement.construction === "edge") {
    const index = statement.attrs[0];
    if (statement.targets.length !== 2 || statement.attrs.length !== 1 ||
        index?.key !== "index" || index.value !== "0") return [];
  } else if (statement.attrs.length !== params.length || named.some(matches => matches.length !== 1)) return [];
  const leaves = stageReferenceSlotsInStatement(authored, statement);
  if (leaves.length !== statement.targets.length + named.length) return [];
  const holes = leaves.filter(slot => slot.state === "hole");
  const expectedHoles = statement.targets.filter(target => target.source === UNASSIGNED_GEOMETRY_REFERENCE_TOKEN).length +
    named.filter(([attr]) => attr?.value === UNASSIGNED_GEOMETRY_REFERENCE_TOKEN).length;
  if (holes.length !== expectedHoles) return [];
  return holes.map(({ label, logicalSpan, physicalSpan, range, phase, geometryInterface, role, stageOrdinal }) => ({
    label, logicalSpan, physicalSpan, range, phase, geometryInterface, role,
    ...(stageOrdinal !== undefined ? { stageOrdinal } : {})
  }));
};

const exactRootStageUnassignedSlots = (statement: StageStatement, authored: ParseDslResult) =>
  statement.enclosing && statement.construction !== "extend" ? [] : exactStageUnassignedSlots(statement, authored);

export const rootStageUnassignedDiagnostic = (
  slot: GraphUnassignedReferenceTarget, statementIndex: number, line: number
): DslDiagnostic => ({
  severity: "error", code: UNASSIGNED_GEOMETRY_REFERENCE_CODE,
  message: `引数「${slot.label}」の参照が未指定です。`, line, column: 1, statementIndex,
  logicalSpan: slot.logicalSpan, physicalSpan: slot.physicalSpan, exactSpanOnly: true,
  presentation: { key: `diagnostic.${UNASSIGNED_GEOMETRY_REFERENCE_CODE}`, parameters: { parameter: slot.label } }
});

type Compile = (parsed: ParseDslResult, options: CompileDslDocumentOptions) => CompiledDslDocument;

const hasProjectionIssues = (compiled: CompiledDslDocument) =>
  [...compiled.diagnostics, ...(compiled.bindingIssueDiagnostics ?? [])].some(diagnostic => diagnostic.severity === "error" || diagnostic.severity === "warning");

const projectSavedStageUnassignedReference = (authored: ParseDslResult, options: CompileDslDocumentOptions, compile: Compile) => {
  const context = options.moduleRuntimeContext;
  const root = context?.documentFor(context.rootDocumentId);
  if (options.sourcePurpose === "formal-output" || !options.stagedRootScalarReferenceRoles || !context?.graph.valid ||
    !root || context.analysis.graph !== context.graph || root.statements !== authored.statements || root.source !== context.graph.rootSource || context.graph.rootSource.normalizedSource !== authored.sourceMap.source || context.graph.rootSource.sourceRevision !== authored.sourceRevision ||
    authored.diagnostics.some(x => x.severity === "error")) return;
  const allOperations = authored.statements.flatMap((s,i)=>s.kind==="transformation"?[{s,i}]:[]);
  // Preserve the existing saved-dependency multi-operation admission route.
  // This expansion establishes same-file recipe correspondence; imported
  // multi-operation drafts still use their proven concrete Module receipt.
  if(context.graph.dependencyFingerprints.size&&allOperations.length!==1)return;
  const ops = allOperations.filter(({s})=>exactStageUnassignedSlots(s,authored).length);
  if (ops.length !== 1) return;
  const { s: statement, i: statementIndex } = ops[0]!;
  const construction = statement.construction;
  if (construction !== "edge" && construction !== "move" && construction !== "mirrorMove" && construction !== "extend") return;
  const rawSlots = exactStageUnassignedSlots(statement, authored);
  if (!rawSlots.length || statement.stageName || authored.unassignedReferenceStatementIndexes?.length) return;
  const stableIds = root.statementIdByStatementIndex, ownerStatementId = stableIds.get(statementIndex);
  if (!ownerStatementId) return;
  const namespace = root.sourceLexicalNamespace;
  const scopeId = namespace.scopeIndex.scopeOfStatement.get(statementIndex);
  if (!scopeId || namespace.diagnostics.some(diagnostic => diagnostic.severity === "error")) return;
  let moduleId: string | undefined, exampleInstanceId: string | undefined, exampleStatementId: string | undefined, parent = statement.enclosing, depth = 0;
  const directGroup = parent?.statementIndex;
  while (parent && isStaticNamedAuthoredScope(authored.statements[parent.statementIndex]) && parent.branch === "then" && (++depth <= 2 || authored.namespaceTransition)) parent = authored.statements[parent.statementIndex]?.enclosing;
  if (parent?.branch === "then" && authored.statements[parent.statementIndex]?.kind === "example") {
    if (authored.statements[parent.statementIndex]!.enclosing || authored.statements.filter(s => s.kind === "example").length !== 1) return;
    exampleStatementId = stableIds.get(parent.statementIndex); if (!exampleStatementId) return;
  } else if (parent) {
    if (parent.branch !== "then" || authored.statements[parent.statementIndex]?.kind !== "moduleDefinition") return;
    moduleId = stableIds.get(parent.statementIndex); if (!moduleId) return;
    const def = root.moduleSemanticAnalysis.definitionsByStatementId.get(moduleId);
    if (!def?.bodyStatementIds.includes(ownerStatementId)) return;
    const calls = context.analysis.instances.filter(i => i.callee?.definitionIdentity?.documentId === context.rootDocumentId && i.callee.definitionIdentity.localIdentity === moduleId);
    const call = calls[0], instance = call && authored.statements[call.statementIndex];
    if (calls.length !== 1 || call?.calleeResolution !== "resolved" || call.identity?.documentId !== context.rootDocumentId || call.identity.localIdentity !== call.statementId || stableIds.get(call.statementIndex) !== call.statementId || instance?.kind !== "moduleInstance" || instance.enclosing?.branch !== "then" ||
      authored.statements[instance.enclosing.statementIndex]?.kind !== "example" || authored.statements[instance.enclosing.statementIndex]?.enclosing || authored.statements.filter(s => s.kind === "example").length !== 1) return;
    exampleInstanceId = call.statementId;
  }
  const directGroupStatementId = directGroup !== undefined && isStaticNamedAuthoredScope(authored.statements[directGroup]) ? stableIds.get(directGroup) : undefined;
  if (directGroup !== undefined && isStaticNamedAuthoredScope(authored.statements[directGroup]) && !directGroupStatementId) return;
  const sameScope = (i: number) => namespace.scopeIndex.scopeOfStatement.get(i) === namespace.scopeIndex.scopeOfStatement.get(statementIndex);
  const slots = rawSlots.map(slot => ({ ...slot, ...(exampleInstanceId ? { exampleInstanceIds: [exampleInstanceId] } : {}) }));
  const project = (excluded: Set<string>) => {
    const kept = projectUnassignedAuthoredStatements(authored, stableIds, excluded);
    if (!kept) return;
    const ids = projectStatementIndexMap(stableIds, kept.indexes); if (!ids) return;
    const g = projectAuthoringRootOnSavedGraph(context.graph, kept.parsed, ids, [moduleDeclarationContributor]);
    if (!g || g.dependencyFingerprints !== context.graph.dependencyFingerprints) return;
    const rc = createModuleRuntimeContext(g, analyzeMultiDocumentModuleSemantics(g, { stagedRootScalarReferenceRoles: true }));
    if (!rc.valid) return;
    const b = compile(kept.parsed, { ...options, assignedStatementIds: ids, assignedElementIds: projectStatementIndexMap(options.assignedElementIds, kept.indexes), assignedIntermediateIds: projectStatementIndexMap(options.assignedIntermediateIds, kept.indexes), moduleRuntimeContext: rc });
    if (!b.document || !b.typedDependencyGraph || hasProjectionIssues(b) || [...ids].some(([i, k]) => b.statementMap?.statementIdByStatementIndex?.get(i) !== k)) return;
    return { b: { ...b, document: b.document, typedDependencyGraph: b.typedDependencyGraph }, ids, kept };
  };
  // Remove the unfinished stage without substituting any write. The intermediate result is only a proof input.
  const baseline = project(new Set([ownerStatementId])); if (!baseline) return;
  const b = baseline.b, originalById = new Map([...stableIds].map(([i, k]) => [k, i]));
  const owner = (c: CompiledDslDocument, runtimeId: string) => {
    if (!c.statementMap) return;
    const resolved = sourceOwnerForRuntimeElementId({ ...c, statementMap: c.statementMap }, runtimeId);
    if (!resolved) return;
    if (resolved.origin) {
      const origin = resolved.origin;
      return origin.kind === "moduleBody" && origin.sourceDocumentId === context.rootDocumentId &&
        origin.moduleDefinitionIdentity?.documentId === context.rootDocumentId &&
        origin.moduleDefinitionIdentity.localIdentity === moduleId &&
        origin.instancePath.length === 1 && origin.instancePath[0] === exampleInstanceId &&
        origin.runtimeInstancePath?.length === 1 && origin.runtimeInstancePath[0] === exampleInstanceId
        ? resolved.sourceStatementId : undefined;
    }
    return resolved.kind === "ordinary" &&
      c.statementMap.statementIdByStatementIndex?.get(resolved.sourceStatementIndex) === resolved.sourceStatementId
      ? resolved.sourceStatementId : undefined;
  };
  const targetOwnerIds = new Set(authored.statements.flatMap((x, i) => {
    const k = stableIds.get(i); return k && i < statementIndex && sameScope(i) && x.kind === "element" && x.category === "line" && x.construction === "segment" && !x.extractPart && !x.exported ? [k] : [];
  }));
  if (targetOwnerIds.size < (construction === "edge" ? 2 : 1) || [...targetOwnerIds].some(id => b.document!.elements.filter(x => owner(b, x.id) === id && x.type === "line").length !== 1)) return;
  const fixedTargets = new Map<number, SavedStageTarget>();
  const fixedPoints = new Map<string, string>();
  const sourceSlots = stageReferenceSlotsInStatement(authored, statement);
  for (const t of sourceSlots.filter(slot => slot.phase === "stageHeader" && slot.state === "occupied")) {
    const ordinal = t.ordinal;
    const parsed = parseDslSourceReference(t.source);
    const selectsEndpoint = t.role === "endpoint";
    const ref = selectsEndpoint ? parseDslAuthoredTransformationTarget(t.source) : parsed.kind === "valid" ? parsed.reference : null;
    if (!ref || ref.path.absolute || ref.path.segments.length !== 1 || ref.occurrenceIndex !== null) return;
    const endpoint = selectsEndpoint ? ref.property ?? undefined : undefined;
    if (selectsEndpoint ? (endpoint !== "start" && endpoint !== "end") : ref.property !== null) return;
    const r = resolveSourceLexicalPath(namespace, statementIndex, ref.path);
    if (r.kind !== "resolved" || r.declaration.kind !== "geometry" || !targetOwnerIds.has(r.declaration.statementId) || [...fixedTargets.values()].some(f => f.id === r.declaration.statementId)) return;
    fixedTargets.set(ordinal, { id: r.declaration.statementId, ...(endpoint === "start" || endpoint === "end" ? { endpoint } : {}) });
  }
  // While a target is missing, any eligible owner may be changed by the completed write.
  const potential = new Set([...fixedTargets.values()].map(f => f.id));
  if (slots.some(s => s.phase === "stageHeader")) for (const id of targetOwnerIds) potential.add(id);
  const affected = new Set<string>([ownerStatementId]), priorRefs = new Map<string, Set<string>>();
  const existingRecipes = b.runtimeTransformationRecipes ?? b.transformationRecipes ?? [];
  const retainedRecipeOwners = new Set<string>();
  const endpointOwner = (ep: TypedDependencyEndpoint) => ep.kind === "element" ? owner(b, ep.id) : ep.kind === "geometry-stage" ? owner(b, ep.ownerId) : undefined;
  // Close potential writes and their readers to a fixed point using the
  // compiler's actual dependencies and complete recipe output census.
  // A coupled later recipe is not limited to the original candidate set.
  for (let size=-1;size!==potential.size+affected.size;) {
    size=potential.size+affected.size;
    for (const edge of b.typedDependencyGraph!.edges) {
      if (edge.reason) continue;
      const prod=endpointOwner(edge.to);
      if(!prod||(!potential.has(prod)&&!affected.has(prod))||
         (edge.to.kind!=="geometry-stage"&&!affected.has(prod)))continue;
      if (edge.from.kind === "module-occurrence" && moduleId && exampleInstanceId) {
        const entry = b.moduleMaterialization?.originByRuntimeElementId.get(edge.from.name);
        if (entry?.kind === "moduleInstance" && entry.sourceStatementId === exampleInstanceId && entry.sourceDocumentId === context.rootDocumentId) continue;
      }
      if (edge.from.kind === "transformation-recipe") {
        const id=edge.from.id;
        const recipes=existingRecipes.filter(recipe=>id===`recipe:${recipe.id}`);
        const recipe=recipes[0], index=recipe?.sourceStatementId===undefined?undefined:originalById.get(recipe.sourceStatementId);
        // Existing earlier effects remain executable. Subsequent recipes
        // may publish several dependent outputs, including a line that was
        // never a direct candidate of the unfinished operation.
        if(recipes.length!==1||index===undefined)return;
        if(index>=statementIndex){
          const plan=b.typedDependencyGraph!.transformationPlans.find(item=>item.recipeId===recipe!.id);
          const outputs=plan?.ownerIds.map(id=>owner(b,id));
          if(!outputs?.length||outputs.some(id=>!id))return;
          for(const output of outputs){potential.add(output!);retainedRecipeOwners.add(output!);}
        }
        retainedRecipeOwners.add(prod);
        continue;
      }
      const cons = endpointOwner(edge.from); if (!cons) return;
      if (prod === cons) continue;
      const i = originalById.get(cons); if (i === undefined) return;
      if(affected.has(prod)||edge.to.kind!=="geometry-stage"){affected.add(cons);continue;}
      const stage = !edge.to.occurrenceIndex && edge.to.stagePath.length === 1 ? edge.to.stagePath[0] : undefined;
      // A concrete published checkpoint of a prior recipe is immutable to
      // this new write, even when its generated positional prefix changes in
      // the projected document. Never infer the producer from its spelling.
      const checkpoint = edge.to;
      const producers = stage !== "base" && stage !== "final" && stage !== "input" ?
        b.typedDependencyGraph!.transformationPlans.filter(plan=>plan.outputStages.some(output=>
          output.ownerId===checkpoint.ownerId&&output.occurrenceIndex===checkpoint.occurrenceIndex&&
          JSON.stringify(output.stagePath)===JSON.stringify(checkpoint.stagePath))) : [];
      const priorRecipe=producers.length===1?existingRecipes[producers[0]!.recipeIndex]:undefined;
      const producerIndex=priorRecipe?.sourceStatementId===undefined?undefined:originalById.get(priorRecipe.sourceStatementId);
      const unchangedCheckpoint=producerIndex!==undefined&&producerIndex<statementIndex;
      const unchangedBase = unchangedCheckpoint || stage === "base" || stage === "input" || (stage === "final" &&
        resolveTransformationStageSelection({
          ownerId: edge.to.ownerId, members: [], recipes: [], useStatementIndex: i,
          stageDeclarations: [{ ownerId: edge.to.ownerId, stagePath: [transformationPrefixName(statementIndex)] }]
        }).stagePath[0] === "base");
      if (unchangedBase) {
        const readers = priorRefs.get(prod) ?? new Set<string>();
        readers.add(cons);
        priorRefs.set(prod, readers);
      } else affected.add(cons);
    }
  }
  // Readers needed internally by a retained recipe still require their own
  // canonical inputs, even when those readers are not current publications.
  for(let size=-1;size!==retainedRecipeOwners.size;){
    size=retainedRecipeOwners.size;
    for(const edge of b.typedDependencyGraph!.edges){
      const consumer=endpointOwner(edge.from),producer=endpointOwner(edge.to);
      if(consumer&&producer&&retainedRecipeOwners.has(consumer)&&(potential.has(producer)||affected.has(producer)))
        retainedRecipeOwners.add(producer);
    }
  }
  // Only the authored stage and its private ordinary drawable readers are
  // admitted. In particular, never hide a generated/exported part or another
  // authored obligation just because it is reachable.
  for (const id of new Set([...affected,...potential])) {
    if (id === ownerStatementId) continue;
    const index = originalById.get(id);
    const reader = index === undefined ? undefined : authored.statements[index];
    if (reader?.kind !== "element" || reader.exported || reader.extractPart || reader.opensBlock) return;
  }
  if (moduleId && root.moduleSemanticAnalysis.definitionsByStatementId.get(moduleId)?.exports.some(e => affected.has(e.exportedStatementId) || potential.has(e.exportedStatementId))) return;
  // Keep executable recipes and only the affected rows they need as
  // private hidden inputs. Neither those rows nor their dependent results
  // become current Canvas/candidate publications.
  const keptAffected = new Set([...affected].filter(id=>retainedRecipeOwners.has(id)));
  const hd = project(new Set([...affected].filter(id=>!keptAffected.has(id)))); if (!hd) return;
  const hidden = new Set([...keptAffected,...[...potential].filter(id => retainedRecipeOwners.has(id) ||
    [...(priorRefs.get(id) ?? [])].some(reader => !affected.has(reader)||keptAffected.has(reader)))]);
  const omitted = new Set([...affected, ...potential].filter(id=>!hidden.has(id)));
  const ed = project(omitted); if (!ed) return;
  const sameRetained = (other: CompiledDslDocument) => {
    if(existingRecipes.length)return canonicalRetainedTransformationGraphMatches(b,other);
    const present = new Set(other.document!.elements.map(e => e.id));
    const includes = (ep: TypedDependencyEndpoint) => ep.kind === "element" ? present.has(ep.id) : ep.kind === "geometry-stage" ? present.has(ep.ownerId) : true;
    const identity = (endpoint: TypedDependencyEndpoint) => {
      const { statementIndex, ...rest } = endpoint;
      void statementIndex;
      return rest;
    };
    const key = (edge: TypedDependencyEdge) => JSON.stringify([
      edge.kind, identity(edge.from), identity(edge.to), edge.requiredness, edge.activation, edge.reason
    ]);
    const left = b.typedDependencyGraph!.edges.filter(e => includes(e.from) && includes(e.to)).map(key).sort(), right = other.typedDependencyGraph!.edges.map(key).sort();
    return JSON.stringify(left) === JSON.stringify(right);
  };
  if (!sameRetained(hd.b) || !sameRetained(ed.b)) return;
  // Keep base readers evaluable, but never expose their potentially changed owner as current drawing geometry.
  const internal = ed.b.document!.elements.filter(x => hidden.has(owner(ed.b, x.id) ?? ""));
  if (internal.length !== hidden.size || internal.some(x => x.visibleFromScalar)) return;
  const independent = { ...ed.b, document: { ...ed.b.document!, elements: ed.b.document!.elements.map(x => internal.includes(x) ? { ...x, visible: false, activity: "hidden" as const } : x) } };
  const headerCandidate = { ...hd.b, document: { ...hd.b.document!, elements: hd.b.document!.elements.map(x =>
    keptAffected.has(owner(hd.b,x.id)??"")?{...x,visible:false,activity:"hidden" as const}:x) } };
  const pointOwnerIds = new Set(authored.statements.flatMap((x, i) => { const k = stableIds.get(i); return k && i < statementIndex && sameScope(i) && x.kind === "element" && x.category === "point" && !x.exported && !x.extractPart && !affected.has(k) && !potential.has(k) && independent.document.elements.filter(el => owner(independent, el.id) === k).length === 1 ? [k] : [] }));
  for (const slot of sourceSlots.filter(slot => slot.phase === "stagePoint" && slot.state === "occupied")) {
    const p = parseDslSourceReference(slot.source);
    if (p?.kind !== "valid" || p.reference.property !== null || p.reference.occurrenceIndex !== null || p.reference.postfix?.length || p.reference.path.absolute || p.reference.path.segments.length !== 1) return;
    const r = resolveSourceLexicalPath(namespace, statementIndex, p.reference.path);
    if (r.kind !== "resolved" || r.declaration.kind !== "geometry" || !pointOwnerIds.has(r.declaration.statementId)) return;
    fixedPoints.set(slot.label, r.declaration.statementId);
  }
  const sourceElements = new Map<number, CadElement>();
  if (!moduleId) for (const e of hd.b.document!.elements) { const i = originalById.get(owner(hd.b, e.id) ?? ""); if (i !== undefined) sourceElements.set(i, e); }
  return {
    statementIndex, stableIds, namespace, sourceElements, draft: {
      compiled: independent, excludedStatementIds: new Set([...affected, ...potential]),
      rootStagePhase: {
        ownerStatementId, construction, directGroupStatementId, exampleStatementId, headerCandidate, targetOwnerIds, pointOwnerIds, slots,
        edgeKnownOwnersByOrdinal: construction === "edge" ? new Map([...fixedTargets].map(([i, f]) => [i, f.id])) : undefined,
        savedStage: { moduleId, exampleInstanceId, exampleStatementId, scopeId, fixedTargets, fixedPoints, potential, affected }
      }
    }
  };
};

const projectLocalRootStageUnassignedReference = (
  authored: ParseDslResult, options: CompileDslDocumentOptions, compile: Compile
): {
  draft: UnassignedReferenceDraft;
  statementIndex: number;
  stableIds: ReadonlyMap<number, string>;
  namespace: ReturnType<typeof buildSourceLexicalNamespaceIndex>;
  sourceElements: CompiledDslDocument["sourceElementsByStatementIndex"];
  ordinarySlots?: NonNullable<ReturnType<typeof rootOrdinarySegmentDraftSlot>>;
} | undefined => {
  if (options.sourcePurpose === "formal-output" || authored.diagnostics.some(diagnostic => diagnostic.severity === "error")) return;
  const operations = authored.statements.flatMap((statement, index) => statement.kind === "transformation" ? [{ index, statement }] : []);
  const operation = operations[0];
  if (operations.length !== 1 || !operation) return;
  const { index: statementIndex, statement } = operation;
  const construction = statement.construction;
  if (construction !== "edge" && construction !== "extend" && construction !== "move" && construction !== "mirrorMove") return;
  const slots = exactRootStageUnassignedSlots(statement, authored);
  const directGroup = statement.enclosing?.statementIndex;
  if (!slots.length || !options.stagedRootScalarReferenceRoles) return;
  const ordinaryGroups = new Set<number>();
  const stageContainers = new Set<number>();
  let exampleIndex: number | undefined;
  let ancestor = statement.enclosing;
  while (ancestor) {
    const index = ancestor.statementIndex;
    const declaration = authored.statements[index];
    if (declaration?.kind === "example" && !declaration.enclosing && ancestor.branch === "then") {
      exampleIndex = index;
      break;
    }
    if (!isStaticNamedAuthoredScope(declaration) || ancestor.branch !== "then" || index >= statementIndex) break;
    ancestor = declaration.enclosing;
  }
  for (const [index, item] of authored.statements.entries()) {
    const parent = item.enclosing;
    if (parent && (parent.branch !== "then" || !stageContainers.has(parent.statementIndex))) return;
    if (item.kind === "example" && index === exampleIndex && directGroup !== exampleIndex) {
      stageContainers.add(index);
      continue;
    }
    if (isStaticNamedAuthoredScope(item) && directGroup !== undefined) {
      ordinaryGroups.add(index);
      stageContainers.add(index);
      continue;
    }
    if (item.kind === "blockEnd" && parent && directGroup !== undefined) continue;
    if (!(item.kind === "version" || item === statement ||
        (item.kind === "element" && !item.exported && !item.extractPart &&
          (item.category === "point" || (item.category === "line" && item.construction === "segment"))))) return;
  }
  if (directGroup !== undefined && !ordinaryGroups.has(directGroup)) return;
  const context = options.moduleRuntimeContext;
  const root = context?.documentFor(context.rootDocumentId);
  if (context && (!root || !context.graph.valid || root.statements !== authored.statements ||
      context.graph.rootSource.kind !== "root-current" || context.graph.nodes.size !== 1 ||
      context.graph.dependencyFingerprints.size || context.graph.rootSource.normalizedSource !== authored.sourceMap.source ||
      context.graph.rootSource.sourceRevision !== authored.sourceRevision)) return;
  const stableIds = root?.statementIdByStatementIndex ?? options.assignedStatementIds;
  const ordinary = context && construction === "edge" && directGroup === undefined &&
      authored.unassignedReferenceStatementIndexes?.length ? rootOrdinarySegmentDraftSlot(authored, context) : null;
  if (authored.unassignedReferenceStatementIndexes?.length && !ordinary) return;
  const ownerStatementId = stableIds?.get(statementIndex);
  const directGroupStatementId = directGroup === undefined ? undefined : stableIds?.get(directGroup);
  const exampleStatementId = exampleIndex === undefined ? undefined : stableIds?.get(exampleIndex);
  if ((exampleIndex !== undefined && !exampleStatementId) || (directGroup !== undefined && !directGroupStatementId) || !stableIds || !ownerStatementId || authored.statements.some((item, index) => item.kind !== "version" && item.kind !== "blockEnd" && !stableIds.has(index))) return;
  const namespace = root?.sourceLexicalNamespace ?? buildSourceLexicalNamespaceIndex(authored.statements, stableIds, {
    namespaceTransition: authored.namespaceTransition,
    stagedAuthoredEndpoint: options.stagedRootScalarReferenceRoles
  });
  if (namespace.diagnostics.some(diagnostic => diagnostic.severity === "error")) return;
  const directScope = namespace.scopeIndex.scopeOfStatement.get(statementIndex);
  if (!directScope) return;
  const inOwnerScope = (index: number) => authored.statements[index]?.enclosing?.statementIndex === directGroup &&
    namespace.scopeIndex.scopeOfStatement.get(index) === directScope;
  // An independent ordinary hole has its own compiler proof. Withhold the
  // unfinished stage by its ID (not by substituting a legal write) to get
  // that proof; then project the union of both obligations in each frame.
  const ordinaryProof = (() => {
    if (!ordinary || !context) return;
    const withoutStage = projectUnassignedAuthoredStatements(authored, stableIds, new Set([ownerStatementId]));
    if (!withoutStage) return;
    const ids = projectStatementIndexMap(stableIds, withoutStage.indexes);
    const index = withoutStage.indexes.get(ordinary.index);
    if (!ids || index === undefined) return;
    const parsed = { ...withoutStage.parsed, unassignedReferenceStatementIndexes: [index] };
    const graph = projectAuthoringRootOnSavedGraph(context.graph, parsed, ids, [moduleDeclarationContributor]);
    if (!graph) return;
    const current = createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph, {
      stagedRootScalarReferenceRoles: options.stagedRootScalarReferenceRoles
    }));
    const result = compile(parsed, { ...options, assignedStatementIds: ids, moduleRuntimeContext: current,
      assignedElementIds: projectStatementIndexMap(options.assignedElementIds, withoutStage.indexes),
      assignedIntermediateIds: projectStatementIndexMap(options.assignedIntermediateIds, withoutStage.indexes) });
    const excluded = result.unassignedReferenceDraft?.excludedStatementIds;
    const typed = result.typedDependencyGraph;
    const projectedSlots = result.graphUnassignedReferenceTargets?.get(index);
    if (!excluded?.has(stableIds.get(ordinary.index) ?? "") || !typed ||
        projectedSlots?.length !== ordinary.slots.length ||
        JSON.stringify(projectedSlots) !== JSON.stringify(ordinary.slots)) return;
    return { excluded, typed, ids };
  })();
  if (ordinary && !ordinaryProof) return;
  const project = (excluded: ReadonlySet<string>) => {
    const combined = ordinaryProof ? new Set([...excluded, ...ordinaryProof.excluded]) : excluded;
    const retained = projectUnassignedAuthoredStatements(authored, stableIds, combined);
    if (!retained) return null;
    const ids = projectStatementIndexMap(stableIds, retained.indexes);
    if (!ids) return null;
    const graph = context && projectAuthoringRootOnSavedGraph(context.graph, retained.parsed, ids, [moduleDeclarationContributor]);
    if (context && !graph) return null;
    const projectedContext = graph && createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph, {
      stagedRootScalarReferenceRoles: options.stagedRootScalarReferenceRoles
    }));
    if (projectedContext && !projectedContext.valid) return null;
    const compiled = compile(retained.parsed, {
      ...options, assignedStatementIds: ids,
      assignedElementIds: projectStatementIndexMap(options.assignedElementIds, retained.indexes),
      assignedIntermediateIds: projectStatementIndexMap(options.assignedIntermediateIds, retained.indexes),
      moduleRuntimeContext: projectedContext || undefined
    });
    if (!compiled.document || hasProjectionIssues(compiled) || !compiled.typedDependencyGraph ||
        [...ids].some(([index, id]) => compiled.statementMap?.statementIdByStatementIndex?.get(index) !== id)) return null;
    return { compiled, indexes: retained.indexes, ids };
  };
  const header = project(new Set([ownerStatementId]));
  if (!header) return;
  const targetOwnerIds = new Set<string>();
  for (const [original, index] of header.indexes) {
    const item = authored.statements[original];
    const id = stableIds.get(original);
    const source = header.compiled.sourceElementsByStatementIndex.get(index);
    if (id && original < statementIndex && inOwnerScope(original) && item?.kind === "element" && item.construction === "segment" &&
        item.category === "line" && source?.type === "line") targetOwnerIds.add(id);
  }
  if (targetOwnerIds.size < (construction === "edge" ? 2 : 1)) return;
  const affected = new Set<string>([ownerStatementId]);
  const edgeKnownOwnersByOrdinal = construction === "edge" ? new Map<number, string>() : undefined;
  const sourceSlots = stageReferenceSlotsInStatement(authored, statement);
  for (const operand of sourceSlots.filter(slot => slot.phase === "stageHeader")) {
    const ordinal = operand.ordinal;
    if (operand.state === "hole") {
      for (const owner of targetOwnerIds) affected.add(owner);
      continue;
    }
    const ordinary = parseDslSourceReference(operand.source);
    const selectsEndpoint = operand.role === "endpoint";
    const target = selectsEndpoint ? parseDslAuthoredTransformationTarget(operand.source)
      : ordinary.kind === "valid" ? ordinary.reference : null;
    if (!target || target.path.absolute || target.path.segments.length !== 1 || target.occurrenceIndex !== null ||
        (selectsEndpoint ? target.property !== "start" && target.property !== "end" : target.property !== null)) return;
    const lookup = resolveSourceLexicalPath(namespace, statementIndex, target.path);
    if (lookup.kind !== "resolved" || lookup.declaration.kind !== "geometry" ||
        !targetOwnerIds.has(lookup.declaration.statementId)) return;
    if (edgeKnownOwnersByOrdinal && [...edgeKnownOwnersByOrdinal.values()].includes(lookup.declaration.statementId)) return;
    edgeKnownOwnersByOrdinal?.set(ordinal, lookup.declaration.statementId);
    affected.add(lookup.declaration.statementId);
  }
  const possibleWrites = new Set(affected);
  possibleWrites.delete(ownerStatementId);
  const originalIndexes = new Map([...header.indexes].map(([original, projected]) => [projected, original]));
  const consumers = new Map<string, Set<string>>();
  const baseReaders = new Map<string, Set<string>>();
  for (const edge of header.compiled.typedDependencyGraph!.edges) {
    if (edge.reason) continue;
    const before = header.ids.get(edge.to.statementIndex);
    const after = header.ids.get(edge.from.statementIndex);
    const useStatementIndex = originalIndexes.get(edge.from.statementIndex);
    if (!before || !after || useStatementIndex === undefined) return;
    if (before === after) continue;
    // Interpret only genuine non-generated geometry-stage edges. The
    // production stage resolver distinguishes a read of the base before the
    // sole possible write from a read of its resulting prefix. Any other
    // role stays conservatively affected. Downstream of an affected reader,
    // dependencies propagate regardless of its own statement position.
    const to = edge.to;
    const stage = to.kind === "geometry-stage" && !to.occurrenceIndex && to.stagePath.length === 1
      ? to.stagePath[0] : undefined;
    const unchangedBase = possibleWrites.has(before) && to.kind === "geometry-stage" &&
      (stage === "base" || stage === "input" || (stage === "final" && resolveTransformationStageSelection({
        ownerId: to.ownerId, members: [], recipes: [], useStatementIndex,
        stageDeclarations: [{ ownerId: to.ownerId, stagePath: [transformationPrefixName(statementIndex)] }]
      }).stagePath[0] === "base"));
    const map = unchangedBase ? baseReaders : consumers;
    const children = map.get(before) ?? new Set<string>();
    children.add(after);
    map.set(before, children);
  }
  for (const id of affected) for (const consumer of consumers.get(id) ?? []) affected.add(consumer);

  if (ordinaryProof?.typed.edges.some(edge => {
    if (edge.reason) return false;
    const reader = ordinaryProof.ids.get(edge.from.statementIndex);
    const producer = ordinaryProof.ids.get(edge.to.statementIndex);
    return reader && ordinaryProof.excluded.has(reader) && (!producer || affected.has(producer));
  })) return;

  // Use the unchanged canonical A geometry as a dependency, not as an
  // available drawing. No source value or enabled flag is substituted.
  // Its existing presentation-only gate keeps it out of ordinary Canvas,
  // hit testing, bounds and Copy. The narrow header picker has its own frame.
  const internalOwners = new Set([...baseReaders].flatMap(([id, readers]) =>
    [...readers].some(reader => !affected.has(reader)) ? [id] : []));
  const independentOmitted = new Set([...affected].filter(id => !internalOwners.has(id)));
  const independent = project(independentOmitted);
  if (!independent || !sameRetainedEdges(header.compiled.typedDependencyGraph!.edges,
    independent.compiled.typedDependencyGraph!.edges, header.ids, independent.ids, independentOmitted)) return;
  const internalElementIds = new Set([...internalOwners].map(id => {
    const index = independent.compiled.statementMap?.statementIndexByStatementId?.get(id);
    return index === undefined ? undefined : independent.compiled.statementMap?.elementIdByStatementIndex.get(index);
  }));
  if (internalElementIds.has(undefined) || internalElementIds.size !== internalOwners.size) return;
  const independentDocument = independent.compiled.document!;
  const internalElements = independentDocument.elements.filter(element => internalElementIds.has(element.id));
  if (internalElements.length !== internalOwners.size || internalElements.some(element => element.visibleFromScalar ||
      independent.compiled.propertyBindings?.has(propertyBindingOccurrenceKey(
        independent.compiled.statementMap!.byElementId.get(element.id)!.statementIndex, "visible")))) return;
  const independentCandidate = internalElements.length ? {
    ...independent.compiled,
    document: { ...independentDocument, elements: independentDocument.elements.map(element => internalElementIds.has(element.id)
      ? { ...element, visible: false, activity: "hidden" as const } : element) }
  } : independent.compiled;

  // The private header chooser can show prior endpoints but no downstream
  // consumers whose authoring state depends on this unfinished stage.
  const headerOmitted = new Set([ownerStatementId]);
  for (const id of affected) if (!possibleWrites.has(id)) headerOmitted.add(id);
  const headerCandidate = headerOmitted.size === 1 ? header : project(headerOmitted);
  if (!headerCandidate || !sameRetainedEdges(header.compiled.typedDependencyGraph!.edges,
    headerCandidate.compiled.typedDependencyGraph!.edges, header.ids, headerCandidate.ids, headerOmitted)) return;
  const pointOwnerIds = new Set<string>();
  const sourceElements = new Map<number, NonNullable<ReturnType<typeof header.compiled.sourceElementsByStatementIndex.get>>>();
  for (const [original, index] of header.indexes) {
    const element = header.compiled.sourceElementsByStatementIndex.get(index);
    if (!element) continue;
    sourceElements.set(original, element);
    const id = stableIds.get(original);
    const item = authored.statements[original];
    if (id && inOwnerScope(original) && !affected.has(id) && item?.kind === "element" && item.category === "point") pointOwnerIds.add(id);
  }
  if (!pointOwnerIds.size && construction !== "edge") return;
  for (const slot of sourceSlots.filter(slot => slot.phase === "stagePoint" && slot.state === "occupied")) {
    const accepted = parseDslSourceReference(slot.source);
    if (accepted.kind !== "valid" || accepted.reference.path.absolute || accepted.reference.path.segments.length !== 1 ||
        accepted.reference.occurrenceIndex !== null || accepted.reference.property) return;
    const lookup = resolveSourceLexicalPath(namespace, statementIndex, accepted.reference.path);
    if (lookup.kind !== "resolved" || lookup.declaration.kind !== "geometry" || !pointOwnerIds.has(lookup.declaration.statementId)) return;
  }
  return {
    statementIndex, stableIds, namespace, sourceElements,
    ...(ordinary ? { ordinarySlots: ordinary } : {}),
    draft: { compiled: independentCandidate,
      excludedStatementIds: ordinaryProof ? new Set([...affected, ...ordinaryProof.excluded]) : affected,
      rootStagePhase: { ownerStatementId, construction, ...(directGroupStatementId ? { directGroupStatementId } : {}),
        ...(exampleStatementId ? { exampleStatementId } : {}), headerCandidate: headerCandidate.compiled, targetOwnerIds, pointOwnerIds, slots,
        ...(edgeKnownOwnersByOrdinal ? { edgeKnownOwnersByOrdinal } : {}) } }
  };
};

/** Preserve the already-proven local ordinary stage path. The graph
 * projector additionally supports Module scopes and richer documents, even
 * without imports. Both routes still require their own exact evidence. */
export const projectRootStageUnassignedReference = (
  authored: ParseDslResult, options: CompileDslDocumentOptions, compile: Compile
): ReturnType<typeof projectLocalRootStageUnassignedReference> => {
  if (!options.moduleRuntimeContext?.graph.dependencyFingerprints.size) {
    return projectLocalRootStageUnassignedReference(authored, options, compile) ??
      projectSavedStageUnassignedReference(authored, options, compile);
  }
  return projectSavedStageUnassignedReference(authored, options, compile);
};
