import { authoredFromDrawable } from "./authoredFromMove";
import { staticSourceOwnerForStatement } from "./sourceLexicalNamespaceIndex";
import type { TypedDependencyEdge, TypedDependencyEndpoint, TypedTransformationDependency } from "../scalars/typedDependencyGraph";
import type { ElementId } from "../types/geometry";
import type { CompiledDslDocument } from "./dslDocument";
import type { DslStatement } from "./dslTypes";
import {
  collidingChildRootStage,
  transformationPrefixName,
  transformationStageKey,
  type TransformationRecipe
} from "./transformationRecipes";

type TransformProofInput = Pick<CompiledDslDocument, "document" | "moduleMaterialization" |
  "moduleRuntimeContext" | "runtimeTransformationRecipes" | "transformationRecipes" | "typedDependencyGraph"> &
  Partial<Pick<CompiledDslDocument,"statements"|"statementMap">>;

export type StaticSegmentMoveRefusal = "scope" | "graph" | "occurrence" | "execution-order" | "stage-producer" | "dependency";

export type AuthoredFromStageReadChange = {
  readerId: ElementId; ownerId: ElementId; pointKey: string;
  beforeStage: readonly string[]; afterStage: readonly string[];
};
type SegmentMovePrecondition =
  | { kind: "rejected"; reason: StaticSegmentMoveRefusal }
  | {
      kind: "requires-runtime-proof";
      moved: readonly ElementId[];
      scope: Omit<StaticSegmentMoveInput, "movedRuntimeIds">;
      snapshots: { before: CompiledDslDocument; after: CompiledDslDocument };
      /** Native snapshot stage keys are positional. Only this compiler
       * correspondence may rename them when comparing Rust results. */
      stageIdentity: {
        before: ReadonlyMap<string, string>;
        after: ReadonlyMap<string, string>;
      };
      stageReadChanges?: readonly AuthoredFromStageReadChange[];
      orderCrossings: ReadonlyArray<{
        moved: ElementId;
        other: ElementId;
        movedWasBefore: boolean;
      }>;
    };

/** Compare only compiler-owned JSON data. Unexpected runtime values are
 * not a premise for admitting a Source edit. */
const key = (input: unknown): string => {
  const encode = (value: unknown): unknown => {
    if (value === null) return ["null"];
    if (value === undefined) return ["undefined"];
    if (typeof value === "boolean" || typeof value === "string") return [typeof value, value];
    if (typeof value === "number" && Number.isFinite(value)) return ["number", Object.is(value, -0) ? "-0" : value];
    if (Array.isArray(value)) return ["array", value.map(encode)];
    if (typeof value !== "object" || Object.getPrototypeOf(value) !== Object.prototype) throw Error("non-canonical value");
    const entries = Object.entries(value).filter(([, item]) => item !== undefined);
    return ["record", entries.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([name, item]) => [name, encode(item)])];
  };
  return JSON.stringify(encode(input));
};

const unique = <T, K>(items: readonly T[], keyFor: (item: T) => K): Map<K, T> => {
  const map = new Map<K, T>();
  for (const item of items) {
    const id = keyFor(item);
    if (map.has(id)) throw Error("non-unique occurrence");
    map.set(id, item);
  }
  return map;
};

const requireEvidence = (condition: unknown): void => {
  if (!condition) throw Error("missing compiler evidence");
};

type StageKey = ReadonlyArray<string | { readonly producer: string; readonly alias: boolean }>;
const rawStageKey = (owner: ElementId, occurrence: string | undefined, path: readonly string[]) =>
  key([owner, occurrence, path]);

/**
 * Stage numbers are physical positions, not an equality oracle for an
 * anonymous checkpoint. Only a uniquely published concrete checkpoint may
 * correspond across two compiler snapshots. Named stages and both base/final
 * remain literal and their incoming/outgoing edges must still match.
 */
const canonicalTransformationEvidence = (compiled: TransformProofInput, allowOrdinaryRoot = false, retainEdge?: (edge: import("../scalars/typedDependencyGraph").TypedDependencyEdge) => boolean,
  omitPredecessorIdentity?: string) => {
  const graph = compiled.typedDependencyGraph;
  const materialization = compiled.moduleMaterialization;
  const context = compiled.moduleRuntimeContext;
  const elements = compiled.document?.elements;
  if (!graph || graph.cycles.length || (!materialization && !allowOrdinaryRoot) || !elements ||
      (context?!context.valid:!allowOrdinaryRoot||
        !!materialization?.executionStatements.some(entry=>entry.type==="moduleInstance")||
        !compiled.statements||!compiled.statementMap?.statementIdByStatementIndex)) return null;
  const recipes = compiled.runtimeTransformationRecipes ?? compiled.transformationRecipes ?? [];
  const plans = graph.transformationPlans;
  requireEvidence(plans.length === recipes.length);

  const runtimeElements = unique(elements, item => item.id);
  const instanceForPath = unique(
    (materialization?.executionStatements??[]).filter(entry => entry.type === "moduleInstance"),
    entry => key(entry.runtimeInstancePath)
  );
  const planAt = unique(plans, plan => plan.recipeIndex);
  const recipeId = (recipe: TransformationRecipe) => {
    const path = recipe.runtimeInstancePath ?? [];
    const instance = path.length > 0 ? instanceForPath.get(key(path)) : undefined;
    const definition = instance?.origin?.moduleDefinitionIdentity;
    if (path.length > 0 && !definition) throw Error("unknown recipe instance");
    const sourceDocument = context?context.documentFor(definition?.documentId ?? context.rootDocumentId):
      {documentId:"local-root",statements:compiled.statements!,statementIdByStatementIndex:compiled.statementMap!.statementIdByStatementIndex!};
    const author = sourceDocument?.statements[recipe.sourceStatementIndex];
    requireEvidence(recipe.sourceStatementId && author?.kind === "transformation" &&
      sourceDocument?.statementIdByStatementIndex.get(recipe.sourceStatementIndex) === recipe.sourceStatementId);
    requireEvidence(recipe.targets.length &&
      recipe.targets.every(target => runtimeElements.has(target.ownerId)));
    return key([definition, path, sourceDocument?.documentId, recipe.sourceStatementId, recipe.construction,
      recipe.targets.map(target => [target.ownerId, target.occurrenceIndex, target.endpointKey])]);
  };
  const identities = recipes.map(recipeId);
  requireEvidence(new Set(identities).size === recipes.length);
  const idByRuntimeRecipe = unique(recipes.map((recipe, index) => ({ recipe, identity: identities[index]! })), pair => pair.recipe.id);
  const producers = new Map<string, Set<string>>();
  const addPublished = (dependency: TypedTransformationDependency, identity: string) => {
    const k = rawStageKey(dependency.ownerId, dependency.occurrenceIndex, dependency.stagePath);
    const existing = producers.get(k) ?? new Set<string>();
    existing.add(identity);
    producers.set(k, existing);
  };
  for (const [index, recipe] of recipes.entries()) {
    const plan = planAt.get(index);
    if (!plan || plan.recipeId !== recipe.id || plan.statementIndex !== recipe.sourceStatementIndex)
      throw Error("inconsistent recipe plan");
    requireEvidence(plan.outputStages.every(output => plan.ownerIds.includes(output.ownerId)));
    for (const output of plan.outputStages) {
      const last = output.stagePath.at(-1);
      if ((last === recipe.stageName && last === transformationPrefixName(recipe.sourceStatementIndex)) ||
          (last !== undefined && last === collidingChildRootStage(recipe, output.ownerId, recipes))) {
        addPublished(output, identities[index]!);
      }
    }
  }

  const canonicalStage = (owner: ElementId, occurrence: string | undefined, path: readonly string[]): StageKey => {
    requireEvidence(runtimeElements.has(owner));
    return path.map((part, index) => {
      if (!part.startsWith("$prefix:") && !part.startsWith("$recipe-prefix:")) return part;
      const matches = producers.get(rawStageKey(owner, occurrence, path.slice(0, index + 1)));
      if (matches?.size !== 1) throw Error("unproved stage producer");
      return { producer: [...matches][0]!, alias: part.startsWith("$recipe-prefix:") };
    });
  };
  const dependency = (item: TypedTransformationDependency) =>
    [item.ownerId, item.occurrenceIndex, canonicalStage(item.ownerId, item.occurrenceIndex, item.stagePath)];
  const branches = (recipe: TransformationRecipe) =>
    recipe.targets.map(target => `${target.ownerId}\u0000${target.stagePath.join(".")}`);
  const canonicalEndpoint = (endpoint: TypedDependencyEndpoint) => {
    if (endpoint.kind === "geometry-stage") {
      requireEvidence(endpoint.id === `${endpoint.ownerId}\u0000${endpoint.occurrenceIndex ?? "*"}\u0000${endpoint.stagePath.join(".")}`);
      return [endpoint.kind, dependency(endpoint)];
    }
    if (endpoint.kind === "transformation-recipe") {
      if (!endpoint.id.startsWith("recipe:")) throw Error("non-canonical recipe endpoint");
      const pair = idByRuntimeRecipe.get(endpoint.id.slice("recipe:".length));
      if (!pair || pair.recipe.targets[0]?.ownerId !== endpoint.ownerId ||
          endpoint.branchKey !== branches(pair.recipe).join("|")) throw Error("unproved recipe endpoint");
      return [endpoint.kind, pair.identity, endpoint.ownerId];
    }
    if (endpoint.kind === "missing") throw Error("unresolved dependency");
    return Object.fromEntries(Object.entries(endpoint).filter(([field]) => field !== "statementIndex"));
  };
  const canonicalPlans = plans.map(plan => {
    const recipe = recipes[plan.recipeIndex]!;
    const expectedBranches = branches(recipe);
    requireEvidence(plan.branchKey === expectedBranches.join("|") &&
      (plan.branchKeys === undefined || key(plan.branchKeys) === key(expectedBranches)));
    return key([
      identities[plan.recipeIndex], plan.ownerIds,
      plan.prerequisites.map(dependency), plan.argumentDependencies.map(dependency),
      plan.scalarPrerequisites, plan.geometryValuePrerequisites,
      plan.predecessorRecipeIndices.map(index => {
        requireEvidence(index < plan.recipeIndex && identities[index] !== undefined);
        return identities[index];
      }).filter(identity=>identity!==omitPredecessorIdentity),
      plan.outputStages.map(dependency), recipe.enabled,
      // Do not strip or guess a stage encoded in a value AST. The typed
      // dependencies above own the permitted positional normalization;
      // further equivalences in this payload must have their own proof.
      recipe.operation,
      recipe.targets.map(target => [dependency(target), target.endpointKey])
    ]);
  });
  const canonicalEdges = graph.edges.filter(edge => !retainEdge || retainEdge(edge)).map(edge => {
    requireEvidence(!edge.reason);
    return key([edge.kind, canonicalEndpoint(edge.from), canonicalEndpoint(edge.to),
      edge.requiredness, edge.activation]);
  }).sort();
  const stageIdentity = new Map<string, string>();
  const publishIdentity = (stage: TypedTransformationDependency) => {
    const raw = transformationStageKey(stage.ownerId, stage.occurrenceIndex, stage.stagePath);
    const identity = key(dependency(stage));
    const prior = stageIdentity.get(raw);
    requireEvidence(prior === undefined || prior === identity);
    stageIdentity.set(raw, identity);
  };
  for (const plan of plans) plan.outputStages.forEach(publishIdentity);
  for (const edge of graph.edges) {
    if (edge.from.kind === "geometry-stage") publishIdentity(edge.from);
    if (edge.to.kind === "geometry-stage") publishIdentity(edge.to);
  }
  return { identities, plans: canonicalPlans, edges: canonicalEdges, stageIdentity };
};

/** Compiler-owned checkpoint correspondence shared by source-preserving
 * projection and native result comparison. Ordinary file/Example graphs
 * need no Module materialization, but an actual Module recipe still needs
 * its concrete instance and exact published producer. */
export const canonicalTransformationStageIdentity=(compiled:TransformProofInput):ReadonlyMap<string,string>|null=>{
  try{return canonicalTransformationEvidence(compiled,true)?.stageIdentity??null;}catch{return null;}
};

/** Preserve the exact existing recipes and all edges between retained
 * runtime owners when privately omitting draft-only drawables. Generated
 * checkpoint positions are compared through their unique authored producer. */
export const canonicalRetainedTransformationGraphMatches = (before: TransformProofInput, after: TransformProofInput): boolean => {
  try {
    const present = new Set(after.document?.elements.map(element=>element.id));
    const retained = (endpoint: TypedDependencyEndpoint) =>
      endpoint.kind === "element" ? present.has(endpoint.id) :
      endpoint.kind === "geometry-stage" ? present.has(endpoint.ownerId) : true;
    const a = canonicalTransformationEvidence(before,true,edge=>retained(edge.from)&&retained(edge.to));
    const b = canonicalTransformationEvidence(after,true);
    return !!a&&!!b&&key(a.identities)===key(b.identities)&&key(a.plans)===key(b.plans)&&key(a.edges)===key(b.edges);
  } catch { return false; }
};

/** Admit one new recipe without changing any retained recipe's owner,
 * operation or typed publication plan. Only the compiler-proved new
 * same-branch predecessor may be added to a later retained recipe. */
export const canonicalRetainedTransformationPlansMatch = (before: TransformProofInput, after: TransformProofInput): boolean => {
  try {
    const a=canonicalTransformationEvidence(before,true),b=canonicalTransformationEvidence(after,true);
    if(!a||!b||b.identities.length!==a.identities.length+1||
       key(a.identities)!==key(b.identities.filter(identity=>a.identities.includes(identity))))return false;
    const added=b.identities.find(identity=>!a.identities.includes(identity));
    if(!added)return false;
    const addedIndex=b.identities.indexOf(added);
    const plans=after.typedDependencyGraph!.transformationPlans;
    const newPlan=plans.find(plan=>plan.recipeIndex===addedIndex);
    if(!newPlan)return false;
    // The existing compiler orders same-branch effects. The only new
    // predecessor of an existing recipe may be this exact earlier addition
    // on a shared branch, never a new dependency on another branch.
    const branches=new Set(newPlan.branchKeys??[newPlan.branchKey]);
    for(const plan of plans){
      if(new Set(plan.predecessorRecipeIndices).size!==plan.predecessorRecipeIndices.length)return false;
      if(plan.recipeIndex===addedIndex)continue;
      const shared=(plan.branchKeys??[plan.branchKey]).some(branch=>branches.has(branch));
      if(plan.predecessorRecipeIndices.includes(addedIndex)!==(plan.recipeIndex>addedIndex&&shared))return false;
    }
    const normalized=canonicalTransformationEvidence(after,true,undefined,added);
    return !!normalized&&key(a.plans)===key(normalized.plans.filter((_,index)=>a.identities.includes(b.identities[index]!)));
  } catch { return false; }
};

const statementIndex = (document: CompiledDslDocument, id: string) =>
  document.statementMap?.statementIndexByStatementId?.get(id);

const staticGroupParents = (document: CompiledDslDocument, groupIndex: number): string[] | null => {
  const ns = document.sourceLexicalNamespace;
  const ids = document.statementMap?.statementIdByStatementIndex;
  const statement = document.statements[groupIndex];
  if (!ns || !ids || !statement?.name) return null;
  if (statement.kind === "moduleDefinition") return statement.enclosing === null && ids.has(groupIndex) ? [ids.get(groupIndex)!] : null;
  if (statement.kind !== "namespace") return null;
  const owner = staticSourceOwnerForStatement(ns,groupIndex);
  if (owner?.boundary.kind !== "module" || owner.boundary.openingStatementIndex == null ||
      document.statements[owner.boundary.openingStatementIndex]?.enclosing !== null) return null;
  const path = [groupIndex,...owner.scopes.map(scope=>scope.openingStatementIndex),owner.boundary.openingStatementIndex]
    .map(index=>index==null?undefined:ids.get(index));
  return path.every(id=>id!==undefined) ? path as string[] : null;
};

const ordinarySegment = (
  statement: DslStatement | undefined
): statement is Extract<DslStatement, { kind: "element" }> =>
  statement?.kind === "element" && statement.category === "line" && statement.type === "line" &&
  statement.construction === "segment" && Boolean(statement.name) &&
  !statement.exported && !statement.opensBlock && !statement.extractPart;

type StaticSegmentMoveInput = {
  // These IDs are the result of the ordinary planner's target/destination
  // lookup and source-preserving position and reference rewrites. This
  // comparison does not generate any candidate text or resolve names.
  statementId: string;
  destinationId: string;
  moduleId: string;
  movedRuntimeIds: readonly ElementId[];
};

/** The expressly admitted stage-changing lane is a static from(point)
 * reading the same endpoint across one ordinary move of its provider.
 * Compare exact compiler-owned input slots and the unique published move,
 * not a stage name/computed position shortcut. Every other graph edge and
 * recipe must remain identical under canonical authored stage identities. */
const authoredFromStageReadChanges = (
  before: CompiledDslDocument, after: CompiledDslDocument, moved: ReadonlySet<ElementId>
) => {
  const oldRecipes = before.runtimeTransformationRecipes ?? before.transformationRecipes ?? [];
  const newRecipes = after.runtimeTransformationRecipes ?? after.transformationRecipes ?? [];
  if ([...oldRecipes, ...newRecipes].some(recipe => recipe.targets.some(target => moved.has(target.ownerId)))) return null;
  const input = (doc: CompiledDslDocument, readerId: ElementId) => {
    const target = doc.moduleGeometryRuntime?.geometryInputTargetsByRuntimeElementId.get(readerId)?.get("source");
    return target && "kind" in target && target.kind === "drawable" && target.geometryType === "point" &&
      (target.pointKey === "start" || target.pointKey === "end") && target.stagePath?.length === 1 ? target : null;
  };
  const changes: AuthoredFromStageReadChange[] = [];
  const oldEdges = new Set<TypedDependencyEdge>(), newEdges = new Set<TypedDependencyEdge>();
  for (const readerId of moved) {
    const a = input(before, readerId), b = input(after, readerId);
    if (!a || !b || !a.stagePath || !b.stagePath || !a.pointKey ||
        a.elementId !== b.elementId || a.pointKey !== b.pointKey || moved.has(a.elementId)) return null;
    const ownerId = a.elementId;
    const recipesFor = (recipes: readonly TransformationRecipe[]) => recipes.filter(recipe =>
      recipe.targets.some(target => target.ownerId === ownerId));
    const oldMoves = recipesFor(oldRecipes), newMoves = recipesFor(newRecipes);
    if (oldMoves.length !== 1 || newMoves.length !== 1) return null;
    const old = oldMoves[0]!, next = newMoves[0]!;
    if (old.construction !== "move" || next.construction !== "move" || old.sourceStatementId !== next.sourceStatementId ||
        old.targets.length !== 1 || next.targets.length !== 1 || old.targets[0]?.endpointKey || next.targets[0]?.endpointKey ||
        old.stageName !== transformationPrefixName(old.sourceStatementIndex) ||
        next.stageName !== transformationPrefixName(next.sourceStatementIndex)) return null;
    const forward = a.stagePath[0] === "base" && b.stagePath[0] === next.stageName;
    const backward = b.stagePath[0] === "base" && a.stagePath[0] === old.stageName;
    if (!forward && !backward) return null;
    const selectedEdge = (document: CompiledDslDocument, stage: readonly string[]) =>
      document.typedDependencyGraph?.edges.filter(edge => edge.kind === "geometry" &&
        edge.from.kind === "element" && edge.from.id === readerId && edge.to.kind === "geometry-stage" &&
        edge.to.ownerId === ownerId && edge.to.occurrenceIndex === undefined && key(edge.to.stagePath) === key(stage) &&
        edge.requiredness === "required" && !edge.reason && !edge.activation);
    const ae = selectedEdge(before, a.stagePath), be = selectedEdge(after, b.stagePath);
    if (ae?.length !== 1 || be?.length !== 1) return null;
    oldEdges.add(ae[0]!); newEdges.add(be[0]!);
    changes.push({ readerId, ownerId, pointKey: a.pointKey, beforeStage: a.stagePath, afterStage: b.stagePath });
  }
  if (!changes.length) return null;
  const a = canonicalTransformationEvidence(before, false, edge => !oldEdges.has(edge));
  const b = canonicalTransformationEvidence(after, false, edge => !newEdges.has(edge));
  return a && b && key(a.edges) === key(b.edges) ? changes : null;
};

/**
 * Invoked only on the stock planner's provisional whole Source candidate.
 * Never substitutes for its lexical occurrence, diagnostics or output-owner
 * checks. A passing result is NOT authority to write: native evaluation,
 * activity, presentation, formal outputs and freshness are separate gates.
 */
export const proveStaticSiblingSegmentMovePreconditions = (
  before: CompiledDslDocument,
  after: CompiledDslDocument,
  input: StaticSegmentMoveInput,
  allowUnmaterialized = false
): SegmentMovePrecondition => {
  const reject = (reason: StaticSegmentMoveRefusal): SegmentMovePrecondition => ({ kind: "rejected", reason });
  let failed: StaticSegmentMoveRefusal = "scope";
  try {
    const priorIndex = statementIndex(before, input.statementId);
    const nextIndex = statementIndex(after, input.statementId);
    const destination = statementIndex(before, input.destinationId);
    const nextDestination = statementIndex(after, input.destinationId);
    if (priorIndex === undefined || nextIndex === undefined || destination === undefined || nextDestination === undefined)
      return reject("scope");
    const priorStatement = before.statements[priorIndex];
    const nextStatement = after.statements[nextIndex];
    const fromMove=priorStatement?.kind==="element"&&nextStatement?.kind==="element"&&
      !priorStatement.exported&&!nextStatement.exported&&authoredFromDrawable(priorStatement)&&authoredFromDrawable(nextStatement)&&
      priorStatement.type===nextStatement.type;
    if (!(ordinarySegment(priorStatement) && ordinarySegment(nextStatement) || fromMove) ||
        priorStatement?.name !== nextStatement?.name || priorStatement?.enclosing?.branch !== "then" ||
        nextStatement?.enclosing?.branch !== "then" || nextStatement.enclosing.statementIndex !== nextDestination) return reject("scope");
    const origin = staticGroupParents(before, priorStatement.enclosing.statementIndex);
    const dest = staticGroupParents(before, destination);
    const nextTrail = staticGroupParents(after, nextDestination);
    if (!origin || !dest || !nextTrail || dest.length < 2 || origin[0] === dest[0] ||
        origin.at(-1) !== input.moduleId || dest.at(-1)!==input.moduleId || key(dest) !== key(nextTrail) ||
        (!fromMove&&(origin.length<2||key(origin.slice(1))!==key(dest.slice(1))))) return reject("scope");
    // Ordinary sibling segments retain the original tail-insertion contract.
    // Authored from() is verified at the actual chosen static boundary.
    if (!fromMove&&after.statements.some((statement, index) => index > nextIndex && statement.kind !== "blockEnd" &&
        statement.enclosing?.statementIndex === nextDestination)) return reject("scope");

    failed = "graph";
    const oldContext = before.moduleRuntimeContext;
    const newContext = after.moduleRuntimeContext;
    if (!oldContext?.valid || !newContext?.valid || oldContext.rootDocumentId !== newContext.rootDocumentId ||
        !oldContext.graph.valid || !newContext.graph.valid ||
        oldContext.graph.rootSource.normalizedSource !== before.spans.sourceMap.source ||
        newContext.graph.rootSource.normalizedSource !== after.spans.sourceMap.source ||
        oldContext.graph.rootSource.sourceRevision !== before.spans.sourceMap.sourceRevision ||
        newContext.graph.rootSource.sourceRevision !== after.spans.sourceMap.sourceRevision ||
        key([...oldContext.graph.dependencyFingerprints].sort()) !==
          key([...newContext.graph.dependencyFingerprints].sort())) return reject("graph");

    failed = "occurrence";
    const oldPlan = before.moduleMaterialization;
    const newPlan = after.moduleMaterialization;
    const oldElements = before.document?.elements;
    const newElements = after.document?.elements;
    if (!oldPlan || !newPlan || !oldElements || !newElements ||
        oldPlan.rootDocumentId !== oldContext.rootDocumentId || newPlan.rootDocumentId !== newContext.rootDocumentId)
      return reject("occurrence");
    const oldRows = unique(oldPlan.executionStatements, row => row.runtimeElementId);
    const newRows = unique(newPlan.executionStatements, row => row.runtimeElementId);
    const oldById = unique(oldElements, element => element.id);
    const newById = unique(newElements, element => element.id);
    if (oldRows.size !== newRows.size || oldById.size !== newById.size ||
        [...oldById].some(([id, element]) => newById.get(id)?.type !== element.type)) return reject("occurrence");
    const moved = new Set(input.movedRuntimeIds);
    if ((!allowUnmaterialized && !moved.size) || moved.size !== input.movedRuntimeIds.length) return reject("occurrence");
    const isSourceOccurrence = (row: typeof oldPlan.executionStatements[number]) =>
      row.origin?.kind === "moduleBody" && row.origin.sourceDocumentId === oldContext.rootDocumentId &&
      row.origin.moduleDefinitionStatementId === input.moduleId && row.origin.sourceStatementId === input.statementId;
    const occurrences = (table: typeof oldPlan) =>
      table.executionStatements.filter(isSourceOccurrence).map(row => row.runtimeElementId).sort();
    if (key(occurrences(oldPlan)) !== key([...moved].sort()) || key(occurrences(newPlan)) !== key([...moved].sort()))
      return reject("occurrence");
    const parentMatches = (
      compiled: CompiledDslDocument, table: typeof oldPlan, row: typeof oldPlan.executionStatements[number], groupId: string
    ) => {
      const owner = row.parentGroupId ? table.originByRuntimeElementId.get(row.parentGroupId) : undefined;
      const lexical = compiled.sourceLexicalNamespace && staticSourceOwnerForStatement(compiled.sourceLexicalNamespace, row.sourceStatementIndex);
      const ids = compiled.statementMap?.statementIdByStatementIndex;
      const scopeIndex = lexical?.scopes[0]?.openingStatementIndex;
      const moduleIndex = lexical?.boundary.openingStatementIndex;
      return lexical?.boundary.kind === "module" && moduleIndex != null &&
        ids?.get(scopeIndex??moduleIndex) === groupId && ids.get(moduleIndex) === input.moduleId &&
        owner?.kind === "moduleInstance" && owner.moduleDefinitionStatementId === input.moduleId &&
        !row.sourceBlockChild && row.runtimeInstancePath?.length &&
        key(row.runtimeInstancePath) === key(owner.runtimeInstancePath);
    };
    const paths = new Set<string>();
    for (const id of moved) {
      const old = oldRows.get(id);
      const next = newRows.get(id);
      if (!old || !next || old.type !== priorStatement.type || next.type !== nextStatement.type || !parentMatches(before, oldPlan, old, origin[0]!) ||
          !parentMatches(after, newPlan, next, input.destinationId)) return reject("occurrence");
      paths.add(key(old.runtimeInstancePath));
    }
    if (paths.size !== moved.size) return reject("occurrence");

    failed = "execution-order";
    const signature = (plan: typeof oldPlan, row: typeof oldPlan.executionStatements[number]) => [
      row.runtimeElementId, row.sourceStatementId, row.type, row.instancePath, row.runtimeInstancePath, row.runtimeIdentity,
      row.conditionalBranch, moved.has(row.runtimeElementId) ? null : [row.parentGroupId, row.sourceBlockChild],
      plan.sourceExecutionPositionByRuntimeElementId.get(row.runtimeElementId),
      row.origin?.sourceIdentity, row.origin?.moduleDefinitionIdentity, row.origin?.callerModuleDefinitionIdentity
    ];
    for (const [id, previous] of oldRows) {
      const next = newRows.get(id);
      if (!next || key(signature(oldPlan, previous)) !== key(signature(newPlan, next))) return reject("execution-order");
    }
    const clock = (plan: typeof oldPlan) => key([...plan.sourceExecutionPositionByRuntimeElementId].sort());
    if (clock(oldPlan) !== clock(newPlan)) return reject("execution-order");
    const snapshot = (plan: typeof oldPlan) =>
      plan.instanceBaseGeometrySnapshots.map(row =>
        [row.instanceId, row.endRuntimeIndex, row.instancePath,
          row.descendantIds.filter(id => !moved.has(id)),
          row.descendantIds.filter(id => moved.has(id)).sort()]);
    if (key(snapshot(oldPlan)) !== key(snapshot(newPlan))) return reject("execution-order");
    const withoutMoved = (list: readonly { id: ElementId }[]) => list.map(item => item.id).filter(id => !moved.has(id));
    if (key(withoutMoved(oldElements)) !== key(withoutMoved(newElements))) return reject("execution-order");

    failed = "stage-producer";
    const oldGraph = canonicalTransformationEvidence(before);
    const newGraph = canonicalTransformationEvidence(after);
    if (!oldGraph || !newGraph || key(oldGraph.identities) !== key(newGraph.identities) ||
        key(oldGraph.plans) !== key(newGraph.plans)) return reject("stage-producer");
    const stageReadChanges = key(oldGraph.edges) !== key(newGraph.edges)
      ? fromMove && priorStatement.category === "point" ? authoredFromStageReadChanges(before, after, moved) : null
      : undefined;
    if (stageReadChanges === null) return reject("dependency");

    const oldRank = new Map(oldElements.map((element, rank) => [element.id, rank]));
    const newRank = new Map(newElements.map((element, rank) => [element.id, rank]));
    const reverses = (a: ElementId, b: ElementId) =>
      oldRank.has(a) && oldRank.has(b) &&
      ((oldRank.get(a)! < oldRank.get(b)!) !== (newRank.get(a)! < newRank.get(b)!));
    // A different typed runtime reader/writer order is not paint-only.
    // Stage endpoint IDs are graph node IDs, not runtime owner IDs.
    const owner = (endpoint: TypedDependencyEndpoint) =>
      "ownerId" in endpoint ? endpoint.ownerId : endpoint.kind === "element" ? endpoint.id : undefined;
    if (before.typedDependencyGraph?.edges.some(edge => {
      const a = owner(edge.from), b = owner(edge.to);
      return a !== undefined && b !== undefined && (moved.has(a) || moved.has(b)) && reverses(a, b);
    })) return reject("dependency");
    const orderCrossings = [...moved].flatMap(id => oldElements.flatMap(other =>
      !moved.has(other.id) && reverses(id, other.id)
        ? [{ moved: id, other: other.id, movedWasBefore: oldRank.get(id)! < oldRank.get(other.id)! }]
        : []
    ));
    // The stage-changing lane does not also admit crossing unrelated
    // drawable order. That wider combination needs its own contract.
    if (stageReadChanges && orderCrossings.length) return reject("execution-order");
    return {
      kind: "requires-runtime-proof", moved: [...moved], orderCrossings, snapshots: { before, after },
      ...(stageReadChanges ? { stageReadChanges } : {}),
      scope: { statementId: input.statementId, destinationId: input.destinationId, moduleId: input.moduleId },
      stageIdentity: { before: oldGraph.stageIdentity, after: newGraph.stageIdentity }
    };
  } catch {
    return reject(failed);
  }
};


/** The formal projection omits Example instances. Prove its own concrete
 * scope, runtime identities, dependency edges and authored stage producers
 * instead of borrowing the authoring comparison for a different graph. */
export const proveFormalStaticSegmentMoveCorrespondence = (
  authoring: Extract<SegmentMovePrecondition, { kind: "requires-runtime-proof" }>,
  before: CompiledDslDocument, after: CompiledDslDocument
): SegmentMovePrecondition => {
  const authoringRoot = authoring.snapshots.before.moduleRuntimeContext?.rootDocumentId;
  if (!authoringRoot || before.moduleRuntimeContext?.rootDocumentId !== authoringRoot ||
      after.moduleRuntimeContext?.rootDocumentId !== authoringRoot ||
      before.spans.sourceMap.source !== authoring.snapshots.before.spans.sourceMap.source ||
      after.spans.sourceMap.source !== authoring.snapshots.after.spans.sourceMap.source) {
    return { kind: "rejected", reason: "graph" };
  }
  const movedRuntimeIds = [...before.moduleMaterialization?.originByRuntimeElementId ?? []]
    .filter(([, origin]) => origin.kind === "moduleBody" && origin.sourceDocumentId === authoringRoot &&
      origin.sourceStatementId === authoring.scope.statementId &&
      origin.moduleDefinitionStatementId === authoring.scope.moduleId)
    .map(([id]) => id);
  return proveStaticSiblingSegmentMovePreconditions(before, after, { ...authoring.scope, movedRuntimeIds }, true);
};
