import { analyzeMultiDocumentModuleSemantics, moduleDeclarationContributor } from "../document/multiDocumentModuleSemantics";
import { projectAuthoringRootOnSavedGraph } from "../document/multiDocumentImportGraph";
import { typedDependencyEndpointId, type TypedDependencyEndpoint } from "../scalars/typedDependencyGraph";
import { collectTransformationPrefixDeclarationsForSource } from "./dslCompiler";
import type { CompiledDslDocument, CompileDslDocumentOptions } from "./dslDocument";
import { parseDslAuthoredTransformationTarget, parseDslSourceReference } from "./dslReferenceTokens";
import { exactStageUnassignedSlots } from "./dslRootStageUnassignedReference";
import { rootStageReferenceLayoutFor } from "./dslRootStageReferenceLayout";
import type { ParseDslResult } from "./dslTypes";
import { projectUnassignedAuthoredStatements } from "./dslUnassignedReferenceProjection";
import { projectStatementIndexMap } from "./exampleSourceProjection";
import type { DslReferencePickSourceAnchor, DslReferencePickTarget } from "./dslReferencePickQuery";
import type { GraphUnassignedReferenceTarget } from "./moduleUnassignedReference";
import { createModuleRuntimeContext } from "./moduleRuntimeContext";
import { resolveSourceLexicalPath } from "./sourceLexicalNamespaceIndex";
import { sourceOwnerForRuntimeElementId } from "./sourceOwnership";
import { resolveTransformationStageSelection, transformationPrefixName } from "./transformationRecipes";

export type ModuleStagePointDraft = {
  ownerStatementId: string;
  moduleStatementId: string;
  exampleInstanceId: string;
  targetOwnerStatementId: string;
  operation: { kind: "extend"; endpoint: "start" | "end" } | {
    kind: "move" | "mirrorMove";
    fixedPoint: { ordinal: number; ownerStatementId: string };
  };
  predecessorStatementId?: string;
  pointOwnerIds: ReadonlySet<string>;
};

/** An occupied operand is not a new unassigned marker. Recover its exact cell
 * from the already-proved fixed point of the existing Module stage draft. */
export const occupiedModuleStagePointSlotAt = (
  compiled: CompiledDslDocument, anchor: DslReferencePickSourceAnchor
) => {
  const draft = compiled.unassignedReferenceDraft;
  const stage = draft?.moduleStagePoint;
  const operation = stage?.operation;
  const sourceMap = compiled.spans.sourceMap;
  const namespace = compiled.sourceLexicalNamespace;
  const statement = compiled.statements[anchor.statementIndex];
  const graph = compiled.moduleRuntimeContext?.graph;
  if (!stage || !operation || operation.kind === "extend" || draft?.rootStagePhase ||
      stage.ownerStatementId !== anchor.statementId || !namespace ||
      compiled.statementMap?.statementIdByStatementIndex?.get(anchor.statementIndex) !== anchor.statementId ||
      namespace.scopeIndex.scopeOfStatement.get(anchor.statementIndex) !== anchor.scopeId ||
      sourceMap.sourceRevision !== anchor.sourceRevision || graph?.rootSource.sourceRevision !== anchor.sourceRevision ||
      graph.rootSource.normalizedSource !== sourceMap.source ||
      statement?.kind !== "transformation" || statement.construction !== operation.kind) return null;
  const layout = rootStageReferenceLayoutFor(operation.kind);
  const ordinal = operation.fixedPoint.ordinal;
  const label = layout?.pointParameters[ordinal];
  const holeLabel = layout?.pointParameters[1 - ordinal];
  const markers = compiled.graphUnassignedReferenceTargets;
  const holes = markers?.get(anchor.statementIndex);
  const hole = holes?.[0];
  if (!label || !holeLabel || markers?.size !== 1 || holes?.length !== 1 ||
      hole?.label !== holeLabel || hole.phase !== "stagePoint" || hole.role !== "geometry" ||
      hole.geometryInterface !== "point" || hole.exampleInstanceIds?.length !== 1 ||
      hole.exampleInstanceIds[0] !== stage.exampleInstanceId ||
      hole.physicalSpan.sourceRevision !== anchor.sourceRevision ||
      hole.physicalSpan.segments.length !== 1 ||
      hole.physicalSpan.segments[0]?.from !== hole.range.from || hole.physicalSpan.segments[0]?.to !== hole.range.to ||
      sourceMap.source.slice(hole.range.from, hole.range.to) !== "<?>") return null;
  const attributes = statement.attrs.filter(item => item.key === label);
  const attr = attributes[0];
  const physical = attr?.physicalSpan;
  const range = physical?.segments[0];
  if (attributes.length !== 1 || !attr || !range || physical.sourceRevision !== anchor.sourceRevision ||
      physical.segments.length !== 1 || range.from >= range.to ||
      range.from < anchor.statementRange.from || range.to > anchor.statementRange.to ||
      sourceMap.source.slice(range.from, range.to) !== attr.value ||
      !stage.pointOwnerIds.has(operation.fixedPoint.ownerStatementId)) return null;
  const parsed = parseDslSourceReference(attr.value);
  if (parsed.kind !== "valid" || parsed.reference.property !== null || parsed.reference.occurrenceIndex !== null ||
      parsed.reference.postfix?.length) return null;
  const resolved = resolveSourceLexicalPath(namespace, anchor.statementIndex, parsed.reference.path);
  if (resolved.kind !== "resolved" || resolved.declaration.kind !== "geometry" ||
      resolved.declaration.statementId !== operation.fixedPoint.ownerStatementId) return null;
  return { stage, operation, label, range, logicalSpan: { start: attr.valueStart, end: attr.valueEnd } };
};

export const occupiedModuleStagePointSlotForTarget = (
  compiled: CompiledDslDocument, target: DslReferencePickTarget
) => {
  if (target.syntax === "transformationTarget" || target.multiplicity !== "single" ||
      target.role !== "geometry" || target.expectedGeometryInterface !== "point") return null;
  const slot = occupiedModuleStagePointSlotAt(compiled, target.sourceAnchor);
  return slot && slot.range.from === target.range.from && slot.range.to === target.range.to ? slot : null;
};

export const projectModuleStagePointDraft = (
  authored: ParseDslResult,
  options: CompileDslDocumentOptions,
  compile: (parsed: ParseDslResult, options: CompileDslDocumentOptions) => CompiledDslDocument
) => {
  const context = options.moduleRuntimeContext;
  const root = context?.documentFor(context.rootDocumentId);
  if (options.sourcePurpose === "formal-output" || !options.stagedRootScalarReferenceRoles || !context?.graph.valid ||
      context.analysis.graph !== context.graph || root?.source.kind !== "root-current" ||
      root.source !== context.graph.rootSource || root.source.normalizedSource !== authored.sourceMap.source ||
      root.source.sourceRevision !== authored.sourceRevision || root.statements !== authored.statements ||
      authored.diagnostics.some(item => item.severity === "error")) return;

  const ids = root.statementIdByStatementIndex;
  const pending = authored.statements.flatMap((statement, index) => {
    if (statement.kind !== "transformation" || statement.targets.length !== 1) return [];
    const construction = statement.construction;
    if (construction !== "extend" && (statement.stageName || construction !== "move" && construction !== "mirrorMove")) return [];
    const slots = exactStageUnassignedSlots(statement, authored);
    const slot = slots[0];
    if (slots.length !== 1 || !slot || slot.phase !== "stagePoint") return [];
    let parent = statement.enclosing;
    while (parent && parent.branch === "then" && authored.statements[parent.statementIndex]?.kind === "group") {
      parent = authored.statements[parent.statementIndex]?.enclosing;
    }
    const moduleIndex = parent?.statementIndex;
    return parent?.branch === "then" && moduleIndex !== undefined &&
      authored.statements[moduleIndex]?.kind === "moduleDefinition" ? [{ statement, construction, index, moduleIndex, slot }] : [];
  });
  const entry = pending[0];
  if (!entry || pending.length !== 1) return;
  const { statement, construction, index, moduleIndex, slot } = entry;
  const ownerStatementId = ids.get(index);
  const moduleStatementId = ids.get(moduleIndex);
  const definition = moduleStatementId ? root.moduleSemanticAnalysis.definitionsByStatementId.get(moduleStatementId) : undefined;
  if (!ownerStatementId || !moduleStatementId || definition?.identity?.documentId !== context.rootDocumentId ||
      !definition.bodyStatementIds.includes(ownerStatementId)) return;
  const bodyIds = new Set(definition.bodyStatementIds);

  const instances = root.moduleSemanticAnalysis.instances.filter(instance =>
    instance.callee?.definitionIdentity?.documentId === context.rootDocumentId &&
    instance.callee.definitionIdentity.localIdentity === moduleStatementId);
  const instance = instances[0];
  const authoredInstance = instance && authored.statements[instance.statementIndex];
  const exampleIndex = authoredInstance?.enclosing?.statementIndex;
  if (instances.length !== 1 || !instance || instance.calleeResolution !== "resolved" ||
      instance.identity?.documentId !== context.rootDocumentId || instance.identity.localIdentity !== instance.statementId ||
      authoredInstance?.kind !== "moduleInstance" || authoredInstance.enclosing?.branch !== "then" || exampleIndex === undefined ||
      authored.statements[exampleIndex]?.kind !== "example" || authored.statements[exampleIndex]?.enclosing) return;
  const exampleInstanceId = instance.statementId;

  const targetSource = statement.targets[0]!.source;
  const plainTarget = parseDslSourceReference(targetSource);
  const target = construction === "extend" ? parseDslAuthoredTransformationTarget(targetSource)
    : plainTarget.kind === "valid" && !plainTarget.reference.postfix?.length ? plainTarget.reference : undefined;
  if (!target || target.occurrenceIndex !== null) return;
  const namespace = root.sourceLexicalNamespace;
  const lookup = resolveSourceLexicalPath(namespace, index, target.path);
  if (lookup.kind !== "resolved" || lookup.declaration.kind !== "geometry" ||
      !bodyIds.has(lookup.declaration.statementId) || lookup.declaration.statementIndex >= index) return;
  const targetOwnerStatementId = lookup.declaration.statementId;
  let operation: ModuleStagePointDraft["operation"];
  if (construction === "extend") {
    if (target.property !== "start" && target.property !== "end") return;
    operation = { kind: construction, endpoint: target.property };
  } else {
    const line = authored.statements[lookup.declaration.statementIndex];
    if (target.property !== null || line?.kind !== "element" || line.category !== "line" || line.extractPart) return;
    const layout = rootStageReferenceLayoutFor(construction);
    if (!layout) return;
    const params = layout.pointParameters;
    const ordinal = params[0] === slot.label ? 1 : 0;
    const parameter = statement.attrs.find(attr => attr.key === params[ordinal]);
    const point = parameter && parseDslSourceReference(parameter.value);
    if (point?.kind !== "valid" || point.reference.property !== null || point.reference.occurrenceIndex !== null ||
        point.reference.postfix?.length) return;
    const resolved = resolveSourceLexicalPath(namespace, index, point.reference.path);
    if (resolved.kind !== "resolved" || resolved.declaration.kind !== "geometry" ||
        !bodyIds.has(resolved.declaration.statementId)) return;
    const declaration = authored.statements[resolved.declaration.statementIndex];
    if (declaration?.kind !== "element" || declaration.category !== "point") return;
    operation = { kind: construction, fixedPoint: { ordinal, ownerStatementId: resolved.declaration.statementId } };
  }
  const originalIndices = new Map([...ids].map(([i, id]) => [id, i]));
  const prefixes = collectTransformationPrefixDeclarationsForSource({
    statements: authored.statements, stableStatementIdByIndex: ids, sourceNamespace: namespace, stagedAuthoredEndpoint: true
  }).get(targetOwnerStatementId) ?? [];
  const ownPrefix = transformationPrefixName(index);
  if (prefixes.filter(prefix => prefix.occurrenceIndex === undefined && prefix.stagePath.length === 1 &&
      prefix.stagePath[0] === ownPrefix).length !== 1) return;
  const predecessorStage = resolveTransformationStageSelection({
    ownerId: targetOwnerStatementId, recipes: [], stageDeclarations: prefixes, members: [], useStatementIndex: index
  }).stagePath;
  const predecessorIndex = [...ids.keys()].find(i => transformationPrefixName(i) === predecessorStage[0]);
  const predecessorStatementId = predecessorIndex === undefined ? undefined : ids.get(predecessorIndex);
  if (!predecessorStatementId && (predecessorStage.length !== 1 || predecessorStage[0] !== "base")) return;

  const project = (excluded: ReadonlySet<string>) => {
    const retained = projectUnassignedAuthoredStatements(authored, ids, excluded);
    if (!retained) return;
    const assigned = projectStatementIndexMap(ids, retained.indexes);
    if (!assigned) return;
    const graph = projectAuthoringRootOnSavedGraph(context.graph, retained.parsed, assigned, [moduleDeclarationContributor]);
    if (!graph || graph.dependencyFingerprints !== context.graph.dependencyFingerprints) return;
    const projection = createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph, {
      stagedRootScalarReferenceRoles: true
    }));
    if (!projection.valid) return;
    const result = compile(retained.parsed, {
      ...options, assignedStatementIds: assigned,
      assignedElementIds: projectStatementIndexMap(options.assignedElementIds, retained.indexes),
      assignedIntermediateIds: projectStatementIndexMap(options.assignedIntermediateIds, retained.indexes),
      moduleRuntimeContext: projection
    });
    if (!result.document || !result.typedDependencyGraph || result.diagnostics.some(item => item.severity === "error") ||
        result.bindingIssueDiagnostics?.some(item => item.severity === "error") ||
        [...assigned].some(([i, id]) => result.statementMap?.statementIdByStatementIndex?.get(i) !== id)) return;
    return result;
  };

  const excluded = new Set([ownerStatementId]);
  const baseline = project(excluded);
  const graph = baseline?.typedDependencyGraph;
  const materialization = baseline?.moduleMaterialization;
  const baselineMap = baseline?.statementMap;
  if (!baseline || !baselineMap || !graph || !materialization) return;
  const origins = materialization.originByRuntimeElementId;
  const inInstance = (origin: NonNullable<ReturnType<typeof origins.get>>) =>
    origin.kind === "moduleBody" && origin.sourceDocumentId === context.rootDocumentId &&
    origin.moduleDefinitionIdentity?.documentId === context.rootDocumentId &&
    origin.moduleDefinitionIdentity.localIdentity === moduleStatementId &&
    origin.instancePath.length === 1 && origin.instancePath[0] === exampleInstanceId;
  const targetMatches = [...origins].filter(([, origin]) => origin.sourceStatementId === targetOwnerStatementId &&
    origin.sourceDocumentId === context.rootDocumentId);
  const winner = targetMatches[0];
  if (!winner || targetMatches.length !== 1 || !inInstance(winner[1]) ||
      baseline.document?.elements.find(element => element.id === winner[0])?.type !== "line") return;
  const [runtimeTarget] = winner;
  const recipes = baseline.runtimeTransformationRecipes ?? [];
  const byRecipeEndpointId = new Map(recipes.map(recipe => [`recipe:${recipe.id}`, recipe]));
  const authoredOwner = (ep: TypedDependencyEndpoint) => {
    if (ep.kind === "element") {
      const owner = sourceOwnerForRuntimeElementId({ ...baseline, statementMap: baselineMap }, ep.id);
      return owner?.origin && inInstance(owner.origin) ? owner.sourceStatementId : undefined;
    }
    if (ep.kind !== "transformation-recipe") return;
    const recipe = byRecipeEndpointId.get(ep.id);
    return recipe?.runtimeInstancePath?.length === 1 && recipe.runtimeInstancePath[0] === exampleInstanceId ? recipe.sourceStatementId : undefined;
  };
  const queue: TypedDependencyEndpoint[] = [];
  // The baseline keeps the same authored statements/IDs except the hole. Any
  // non-input read on this branch authored after the missing write must not
  // silently rebind to the earlier checkpoint in the ordinary editor frame.
  for (const edge of graph.edges) {
    const { from, to } = edge;
    if (edge.reason || to.kind !== "geometry-stage" || to.ownerId !== runtimeTarget ||
        to.stagePath[0] === "input" || (from.kind === "geometry-stage" && from.ownerId === runtimeTarget)) continue;
    const sourceId = authoredOwner(from);
    const sourceIndex = sourceId ? originalIndices.get(sourceId) : undefined;
    if (sourceIndex === undefined) return;
    if (sourceIndex > index) queue.push(from);
  }
  // Later writes on the same branch must be withheld even if they have no
  // operands of their own other than the writer selector.
  const laterPrefixIds = new Map([...ids].flatMap(([i, id]) =>
    i > index && authored.statements[i]?.kind === "transformation" ? [[transformationPrefixName(i), id] as const] : []));
  const laterStageIds = new Set(prefixes.flatMap(prefix => {
    const id = prefix.occurrenceIndex === undefined && prefix.stagePath.length === 1
      ? laterPrefixIds.get(prefix.stagePath[0]!) : undefined;
    return id ? [id] : [];
  }));
  const seen = new Set<string>();
  for (let cursor = 0; cursor < queue.length; cursor++) {
    const ep = queue[cursor]!;
    const key = typedDependencyEndpointId(ep);
    if (seen.has(key)) continue;
    seen.add(key);
    if (ep.kind !== "geometry-stage" && ep.kind !== "module-occurrence") {
      const sourceId = authoredOwner(ep);
      if (!sourceId || !bodyIds.has(sourceId) || sourceId === targetOwnerStatementId) return;
      excluded.add(sourceId);
    }
    for (const edge of graph.reverseByEndpointId.get(key) ?? []) if (!edge.reason) queue.push(edge.from);
  }
  if ([...laterStageIds].some(id => !excluded.has(id)) ||
      (predecessorStatementId && excluded.has(predecessorStatementId)) ||
      definition.exports.some(item => item.exportedStatementId === targetOwnerStatementId || excluded.has(item.exportedStatementId))) return;

  const independent = excluded.size === 1 ? baseline : project(excluded);
  const independentDocument = independent?.document;
  const independentOrigins = independent?.moduleMaterialization?.originByRuntimeElementId;
  if (!independent || !independentDocument || !independentOrigins) return;
  const targetElement = independentDocument.elements.find(element => element.id === runtimeTarget);
  if (!targetElement || targetElement.visibleFromScalar) return;
  const independentRecipes = independent.runtimeTransformationRecipes ?? [];
  const retainedRecipes = recipes.filter(recipe => !recipe.sourceStatementId || !excluded.has(recipe.sourceStatementId));
  const recipeIdentity = (recipe: (typeof recipes)[number]) => JSON.stringify([
    recipe.sourceStatementId, recipe.runtimeInstancePath, recipe.construction, recipe.enabled,
    recipe.targets.map(item => [item.ownerId, item.occurrenceIndex, item.endpointKey])
  ]);
  if (independentRecipes.length !== retainedRecipes.length ||
      retainedRecipes.some((recipe, i) => recipeIdentity(recipe) !== recipeIdentity(independentRecipes[i]!))) return;
  const independentIds = new Set(independentDocument.elements.map(element => element.id));
  const pointOwnerIds = new Set([...independentOrigins].flatMap(([runtimeId, origin]) => {
    const ownerIndex = originalIndices.get(origin.sourceStatementId);
    const item = ownerIndex !== undefined && authored.statements[ownerIndex];
    return inInstance(origin) && item && item.kind === "element" && item.category === "point" &&
      independentIds.has(runtimeId) ? [origin.sourceStatementId] : [];
  }));
  if (!pointOwnerIds.size || (operation.kind !== "extend" && !pointOwnerIds.has(operation.fixedPoint.ownerStatementId))) return;
  const moduleStagePoint: ModuleStagePointDraft = { ownerStatementId, moduleStatementId, exampleInstanceId,
    targetOwnerStatementId, operation, ...(predecessorStatementId ? { predecessorStatementId } : {}), pointOwnerIds };
  const marker: GraphUnassignedReferenceTarget = { ...slot, exampleInstanceIds: [exampleInstanceId] };
  return {
    statementIndex: index, marker, ids, namespace,
    draft: {
      compiled: { ...independent, document: { ...independentDocument,
        elements: independentDocument.elements.map(element => element.id === runtimeTarget
          ? { ...element, visible: false, activity: "hidden" as const } : element)
      } },
      excludedStatementIds: excluded, moduleStagePoint
    }
  };
};
