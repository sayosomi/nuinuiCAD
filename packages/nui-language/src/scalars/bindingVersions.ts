// Evaluation-neutral binding version graph. This module consumes compiler
// products only; it never parses source || resolves a target/reference.
import { encodeIdentityTuple } from "../document/identityTuple";
import type { BindingAnalysis, BindingAnalysisEntry } from "./bindingAnalysis";
import { bindingIdForStableStatementId, type BindingCatalogOrder, type BindingId } from "./bindingCatalog";
import { scalarExpressionTypeOfDslValueType, type DslArrayValueType, type DslGeometryValueType } from "../dsl/dslValueTypes";
import type { ScopeId, LexicalScopeIndex } from "./lexicalScopeIndex";
import type { ScalarProgram, ScalarProgramStatement } from "./scalarProgram";
import type { ScalarExpressionType } from "./types";
import type { TypedScalarExpression } from "./typedExpressionAst";
import type { ScalarExpressionResolvedGeometryTarget } from "./typedExpressionAst";
import type { GeometryInputCollectionNode } from "../model/cadDocumentTypes";
import type { GeometryValueOccurrence } from "../model/cadDocumentTypes";
import type { GeometryValueProgramNode } from "../dsl/moduleGeometryValueProgram";

export type BindingVersionId = string;

export type BindingControlOwner =
  | {
      kind: "conditionalBranch";
      ownerStatementId: string;
      branch: "then" | "else";
      scopeId: ScopeId;
      /** Explicit lexical close from Task 30's scope metadata, never inferred at runtime. */
      exitSourceOrder: number;
    }
  | {
      kind: "forGroup";
      ownerStatementId: string;
      scopeId: ScopeId;
      exitSourceOrder: number;
      /** Position immediately before the first body execution. */
      entrySourceOrder?: number;
      /** Instance-qualified loop slots are supplied by module lowering. */
      iterationBindingId?: BindingId;
      /** Compiler-proven direct parent for the bounded ordered Record carry lane. */
      requiredDirectParentOwnerStatementId?: string;
    };

export type BindingControlMetadata = {
  scopeId: ScopeId;
  /** Explicit lexical close for this version's own declaration/set scope. */
  scopeExitSourceOrder: number;
  /** Outer-to-inner executable control owners; groups deliberately add none. */
  ownerChain: readonly BindingControlOwner[];
  /** The innermost owner, || linear execution when the chain is empty. */
  kind: "linear" | "conditionalBranch" | "forGroup";
};

export type BindingVersionState =
  | { kind: "uncomputed" }
  | { kind: "poisoned"; reason: "invalid-declaration" | "invalid-dependency" };

type BindingVersionBase = {
  id: BindingVersionId;
  bindingId: BindingId;
  declaredType: ScalarExpressionType;
  sourceOrder: number;
  catalogOrder?: BindingCatalogOrder;
  scopeId: ScopeId;
  scopeExitSourceOrder: number;
  control: BindingControlMetadata;
  predecessorId?: BindingVersionId;
  initialState: BindingVersionState;
};

export type DeclarationBindingVersion = BindingVersionBase & {
  kind: "declare";
  bindingKind: "const";
  initializer?: TypedScalarExpression;
};

export type BindingVersion = DeclarationBindingVersion;

export type BeforeStatementPosition = { kind: "beforeStatement"; sourceOrder: number; dependencyExecutionPosition?: number };
export type AfterStatementPosition = { kind: "afterStatement"; sourceOrder: number; dependencyExecutionPosition?: number };
export type BindingReadPosition = BeforeStatementPosition | AfterStatementPosition;

export const beforeStatement = (sourceOrder: number): BeforeStatementPosition => ({ kind: "beforeStatement", sourceOrder });
export const afterStatement = (sourceOrder: number): AfterStatementPosition => ({ kind: "afterStatement", sourceOrder });

type BindingVersionTimeline = {
  sourceOrders: readonly number[];
  versionIds: readonly BindingVersionId[];
};

export type BindingVersionGraph = {
  versions: readonly BindingVersion[];
  versionsById: ReadonlyMap<BindingVersionId, BindingVersion>;
  versionIdsByBindingId: ReadonlyMap<BindingId, readonly BindingVersionId[]>;
  timelinesByBindingId: ReadonlyMap<BindingId, BindingVersionTimeline>;
  /** Module calls can require ordered execution even when no set exists. */
  requiresExecutionOrdering?: boolean;
  /** Canonical materialized Module loop owners, including owners with no scalar
   * version. Runtime element joins are checked against this compiler snapshot. */
  moduleForGroupExecutionOwnersByStatementId?: ReadonlyMap<string, Extract<BindingControlOwner, { kind: "forGroup" }>>;
  /** Immutable statement-for carry plans. This is a value snapshot/commit
   * contract, not a version timeline and is deliberately separate from the
   * retired let/set mutation model. */
  immutableForGroups?: ReadonlyMap<string, ImmutableForGroupPlan>;
  recordIterationSourceAuthority?:readonly import("./recordIterationFrame").RecordIterationSourceAuthority[];
  /** Compiler-resolved caller edges for direct required Record field reads in Module loops. */
  moduleLocalOptionalRecordIterations?: readonly ModuleLocalOptionalRecordIteration[];
  rootOptionalRecordIterations?: readonly RootOptionalRecordIteration[];
  moduleRecordIterationAuthority?: readonly ModuleRecordIterationAuthority[];
  moduleRequiredRecordCallerAuthority?: readonly ModuleRequiredRecordCallerAuthority[];
  moduleOptionalRecordCallerAuthority?: readonly ModuleOptionalRecordCallerAuthority[];
  /** Independently resolved Source authority for optional root Record projections. */
  optionalRecordIterationAuthority?: {
    owners: readonly {
      ownerId: string;
      source: string;
      sourceValueId: string;
      sourceOrder: number;
      typeIdentity: string;
    }[];
    schemas: readonly { typeIdentity: string; requiredNumericFields: readonly number[] }[];
  };
};

export type ModuleRequiredRecordCallerAuthority = {
  sourceValueId: string;
  typeIdentity: string;
  memberStatementIds: readonly string[];
};

export type ModuleOptionalRecordCallerAuthority = {
  sourceValueId: string;
  typeIdentity: string;
  members: readonly { kind: "named" | "inline" | "none"; valueId: string }[];
};

/** Internal compiler authority for one direct typed whole-Record alias. */
export type ModuleLocalOptionalRecordIteration = {
  elementId: string;
  ownerId: string;
  iterationBindingId: string;
  instancePath: readonly string[];
  definitionId: string;
  authoredLoopId: string;
  sourceStatementId: string;
  sourceValueId: string;
  source: string;
  sourceOrder: number;
  aliasStatementId: string;
  aliasValueId: string;
  typeIdentity: string;
  /** Every member refers to its exact compiled constructor or explicit none. */
  memberValueIds: readonly string[];
};

/** One root literal loop's direct, read-only whole Record alias. */
export type RootOptionalRecordIteration = Omit<ModuleLocalOptionalRecordIteration,
  "instancePath" | "definitionId" | "authoredLoopId"> & {
  aliasScopeId: string;
  explicitNoneOrdinals: readonly number[];
};

/** The selected nominal Record belongs to the loop binder, not a particular local alias. */
export const recordIterationBinderValueIdFor = (iterationBindingId: string) =>
  `record-iteration-binder:${encodeIdentityTuple([iterationBindingId])}`;

export const rootIterationRecordAliasValueId = (ownerId: string, aliasStatementId: string) =>
  `root-iteration-record-alias:${encodeIdentityTuple([ownerId, aliasStatementId])}`;

export type ModuleRecordIterationAuthority = {
  elementId: string;
  ownerId: string;
  iterationBindingId: string;
  parameterValueId: string;
  instancePath: readonly string[];
  definitionId: string;
  parameterIndex: number;
  authoredLoopId: string;
  callerSourceValueId: string;
  source: string;
  sourceOrder: number;
  typeIdentity: string;
  numericFields: readonly number[];
};

export type ImmutableForGroupCarry = {
  bindingId: BindingId;
  /** The initializer is evaluated once when the loop is entered. */
  initializer: TypedScalarExpression;
  /** Synthetic checker binding; never executed as a mutable slot. */
  nextBindingId?: BindingId;
  declaredType: ScalarExpressionType;
  nextExpression: TypedScalarExpression;
  nextSourceOrder: number;
};

export type ImmutableForGroupPlan = {
  ownerStatementId: string;
  /** Canonical execution-owner join for loops whose body has no ordinary
   * scalar declaration version. */
  executionOwner?: {
    scopeId: ScopeId;
    exitSourceOrder: number;
    entrySourceOrder?: number;
    iterationBindingId?: BindingId;
    requiredDirectParentOwnerStatementId?: string;
  };
  carries: readonly ImmutableForGroupCarry[];
  geometryCarries?: readonly ImmutableGeometryCarry[];
  /** Collection-valued carry projections use the existing collection graph;
   * the runtime only swaps the resolved descriptor identity at the immutable
   * iteration commit boundary. */
  collectionCarries?: readonly ImmutableCollectionCarry[];
  geometryCollectionCarries?: readonly ImmutableGeometryCollectionCarry[];
};

export type ImmutableCollectionCarry = {
  bindingId: BindingId;
  collectionValueId: string;
  initializerValueId: string;
  nextValueId: string;
  declaredType: DslArrayValueType;
  nextSourceOrder: number;
};

export type ImmutableGeometryCarry = {
  bindingId: BindingId;
  declaredType: DslGeometryValueType;
  initializerTarget: ScalarExpressionResolvedGeometryTarget;
  nextTarget: ImmutableGeometryCarryTargetPlan;
  nextSourceOrder: number;
};

/** A geometry carry next value is lowered to canonical targets before it
 * crosses the compiler/runtime boundary. Conditional nodes retain only their
 * typed controller and resolved child descriptors; evaluators never parse
 * source text or resolve a geometry name. */
export type ImmutableGeometryCarryTargetPlan =
  | ScalarExpressionResolvedGeometryTarget
  | {
      readonly kind: "geometryValueConstruction";
      readonly sourceStatementId: string;
      readonly sourceStatementIndex: number;
      readonly occurrence: GeometryValueOccurrence;
      readonly geometryType: DslGeometryValueType["kind"];
      readonly construction: GeometryValueProgramNode;
    }
  | {
      readonly kind: "if";
      readonly condition: TypedScalarExpression;
      readonly thenTarget: ImmutableGeometryCarryTargetPlan;
      readonly elseTarget: ImmutableGeometryCarryTargetPlan;
    }
  | {
      readonly kind: "match";
      readonly scrutinee: TypedScalarExpression;
      readonly arms: readonly {
        readonly label: string;
        readonly target: ImmutableGeometryCarryTargetPlan;
      }[];
    };

/** Stable scalar-cardinality authority for each immutable geometry carry edge. */
export const geometryCollectionCarrySourceIdFor = (collectionValueId:string, phase:"initializer"|"next") =>
  `geometry-carry-source:${encodeIdentityTuple([collectionValueId,phase])}`;

export type ImmutableGeometryCollectionSource =
  | { kind: "node"; node: GeometryInputCollectionNode }
  | { kind: "value"; valueId: string };

export type ImmutableGeometryCollectionCarry = {
  bindingId: BindingId;
  collectionValueId: string;
  initializer: ImmutableGeometryCollectionSource;
  next: ImmutableGeometryCollectionSource;
  declaredType: DslArrayValueType;
  nextSourceOrder: number;
};

export type BindingVersionBuildInput = {
  scalarProgram: ScalarProgram;
  bindingAnalysis: BindingAnalysis;
  controlByScopeId: ReadonlyMap<ScopeId, BindingControlMetadata>;
  /** Canonical root execution positions for bindings omitted from the scalar program. */
  sourceOrderByBindingId?: ReadonlyMap<BindingId, number>;
  /** Compiler-classified lexical bindings that must not become executable declarations. */
  nonProgramBindingIds?: ReadonlySet<BindingId>;
  requiresExecutionOrdering?: boolean;
};

const stableStatementIdForBinding = (bindingId: BindingId): string => {
  const prefix = "binding:";
  if (!bindingId.startsWith(prefix) || bindingId.length === prefix.length) {
    throw new Error(`bindingVersions: binding ${bindingId} has no reversible stable statement identity`);
  }
  const statementId = bindingId.slice(prefix.length);
  if (bindingIdForStableStatementId(statementId) !== bindingId) {
    throw new Error(`bindingVersions: binding ${bindingId} does not use the canonical stable identity format`);
  }
  return statementId;
};

const declarationVersionIdForBinding = (binding: { id: BindingId; declarationVersionId?: string }): string =>
  binding.declarationVersionId ?? stableStatementIdForBinding(binding.id);

const controlFor = (controls: ReadonlyMap<ScopeId, BindingControlMetadata>, scopeId: ScopeId): BindingControlMetadata => {
  const control = controls.get(scopeId);
  if (!control) throw new Error(`bindingVersions: missing control metadata for scope ${scopeId}`);
  return control;
};

const declarationSeedFor = (
  bindingId: BindingId,
  entry: BindingAnalysisEntry,
  programByBindingId: ReadonlyMap<BindingId, ScalarProgramStatement>
): { initializer?: TypedScalarExpression; initialState: BindingVersionState } => {
  const programStatement = programByBindingId.get(bindingId);
  if (programStatement) return { initializer: programStatement.declaration.initializer, initialState: { kind: "uncomputed" } };
  if (entry.programEligibility.kind === "eligible") {
    throw new Error(`bindingVersions: eligible binding ${bindingId} is missing its scalar program declaration`);
  }
  return {
    initialState: {
      kind: "poisoned",
      reason: entry.programEligibility.reason === "invalid-dependency" ? "invalid-dependency" : "invalid-declaration"
    }
  };
};

/**
 * Normalizes opaque lexical scopes once. No scope ID string is interpreted:
 * all control semantics come from LexicalScope.kind/parent/opening metadata.
 */
export const buildBindingControlMetadata = (
  scopeIndex: LexicalScopeIndex,
  stableStatementIdByIndex: ReadonlyMap<number, string>,
  sourceOrderByStatementIndex?: ReadonlyMap<number, number>
): ReadonlyMap<ScopeId, BindingControlMetadata> => {
  const orderOf = (statementIndex: number) => sourceOrderByStatementIndex?.get(statementIndex) ?? statementIndex;
  const controls = new Map<ScopeId, BindingControlMetadata>();
  for (const [scopeId, scope] of scopeIndex.scopes) {
    const parentControl = scope.parentId === null
      ? []
      : controls.get(scope.parentId)?.ownerChain;
    if (!parentControl) throw new Error(`bindingVersions: missing parent control metadata for scope ${scopeId}`);
    const ownerChain = [...parentControl];
    if (scope.kind === "then" || scope.kind === "else" || scope.kind === "forGroup") {
      if (scope.openingStatementIndex === null) {
        throw new Error(`bindingVersions: control scope ${scopeId} has no opening statement`);
      }
      const ownerStatementId = stableStatementIdByIndex.get(scope.openingStatementIndex);
      if (!ownerStatementId) {
        throw new Error(`bindingVersions: control scope ${scopeId} has no stable owner statement identity`);
      }
      ownerChain.push(scope.kind === "forGroup"
        ? { kind: "forGroup", ownerStatementId, scopeId, exitSourceOrder: orderOf(scope.exitStatementIndex) }
        : {
            kind: "conditionalBranch",
            ownerStatementId,
            branch: scope.kind,
            scopeId,
            exitSourceOrder: orderOf(scope.exitStatementIndex)
          });
    }
    const owner = ownerChain[ownerChain.length - 1];
    controls.set(scopeId, {
      scopeId,
      scopeExitSourceOrder: orderOf(scope.exitStatementIndex),
      ownerChain,
      kind: owner?.kind ?? "linear"
    });
  }
  return controls;
};

const lowerBound = (values: readonly number[], needle: number): number => {
  let low = 0;
  let high = values.length;
  while (low < high) {
    const middle = low + Math.floor((high - low) / 2);
    if (values[middle] < needle) low = middle + 1;
    else high = middle;
  }
  return low;
};

const upperBound = (values: readonly number[], needle: number): number => {
  let low = 0;
  let high = values.length;
  while (low < high) {
    const middle = low + Math.floor((high - low) / 2);
    if (values[middle] <= needle) low = middle + 1;
    else high = middle;
  }
  return low;
};

/** O(log versions for this binding), never a chain walk. */
export const readBindingVersionAtPosition = (
  graph: BindingVersionGraph,
  bindingId: BindingId,
  position: BindingReadPosition
): BindingVersion | undefined => {
  const timeline = graph.timelinesByBindingId.get(bindingId);
  if (!timeline) return undefined;
  const insertion = position.kind === "beforeStatement"
    ? lowerBound(timeline.sourceOrders, position.sourceOrder)
    : upperBound(timeline.sourceOrders, position.sourceOrder);
  const versionId = timeline.versionIds[insertion - 1];
  return versionId === undefined ? undefined : graph.versionsById.get(versionId);
};

export const buildBindingVersionGraph = ({
  scalarProgram,
  bindingAnalysis,
  controlByScopeId,
  sourceOrderByBindingId,
  nonProgramBindingIds,
  requiresExecutionOrdering = false
}: BindingVersionBuildInput): BindingVersionGraph => {
  // Immutable statement-for carries and their `next` expressions are
  // evaluated by the carry snapshot/commit runtime. They are not temporal
  // binding versions and must not enter this execution-order graph.
  const isImmutableCarryBinding = (bindingId: BindingId): boolean =>
    bindingId.includes(":carry:") ||
    bindingId.startsWith("binding:next:") ||
    bindingId.startsWith("module-collection-binder-field:");
  const programByBindingId = new Map<BindingId, ScalarProgramStatement>();
  for (const statement of scalarProgram.statements) {
    if (programByBindingId.has(statement.bindingId)) throw new Error(`bindingVersions: duplicate scalar program binding ${statement.bindingId}`);
    programByBindingId.set(statement.bindingId, statement);
  }

  const declarations: DeclarationBindingVersion[] = [];
  for (const binding of bindingAnalysis.catalog.bindings) {
    if (nonProgramBindingIds?.has(binding.id)) continue;
    if (isImmutableCarryBinding(binding.id)) continue;
    const declaredType = scalarExpressionTypeOfDslValueType(binding.declaredType);
    if (binding.kind !== "typed" || declaredType === null) continue;
    const entry = bindingAnalysis.entriesById.get(binding.id);
    if (!entry) throw new Error(`bindingVersions: missing analysis entry for ${binding.id}`);
    const seed = declarationSeedFor(binding.id, entry, programByBindingId);
    const id = declarationVersionIdForBinding(binding);
    declarations.push({
      id,
      kind: "declare",
      bindingId: binding.id,
      bindingKind: "const",
      declaredType,
      sourceOrder: programByBindingId.get(binding.id)?.sourceOrder ?? sourceOrderByBindingId?.get(binding.id) ?? binding.rank,
      ...(binding.catalogOrder ? { catalogOrder: binding.catalogOrder } : {}),
      scopeId: binding.effectiveScopeId,
      scopeExitSourceOrder: controlFor(controlByScopeId, binding.effectiveScopeId).scopeExitSourceOrder,
      control: controlFor(controlByScopeId, binding.effectiveScopeId),
      initialState: seed.initialState,
      ...(seed.initializer ? { initializer: seed.initializer } : {})
    });
  }
  declarations.sort((left, right) => left.sourceOrder - right.sourceOrder);

  const versions: BindingVersion[] = [];
  const currentVersionByBindingId = new Map<BindingId, BindingVersionId>();
  const versionIdsByBindingId = new Map<BindingId, BindingVersionId[]>();
  const timelineSourceOrdersByBindingId = new Map<BindingId, number[]>();
  let declarationIndex = 0;
  const appendTo = <T>(map: Map<BindingId, T[]>, bindingId: BindingId, value: T): void => {
    const values = map.get(bindingId);
    if (values) values.push(value);
    else map.set(bindingId, [value]);
  };
  const append = (version: BindingVersion) => {
    if (currentVersionByBindingId.has(version.bindingId)) version.predecessorId = currentVersionByBindingId.get(version.bindingId);
    currentVersionByBindingId.set(version.bindingId, version.id);
    versions.push(version);
    appendTo(versionIdsByBindingId, version.bindingId, version.id);
    appendTo(timelineSourceOrdersByBindingId, version.bindingId, version.sourceOrder);
  };

  while (declarationIndex < declarations.length) {
    append(declarations[declarationIndex]!);
    declarationIndex += 1;
  }

  const versionsById = new Map<BindingVersionId, BindingVersion>();
  for (const version of versions) {
    if (versionsById.has(version.id)) throw new Error(`bindingVersions: duplicate version identity ${version.id}`);
    versionsById.set(version.id, version);
  }
  const timelinesByBindingId = new Map<BindingId, BindingVersionTimeline>();
  for (const [bindingId, sourceOrders] of timelineSourceOrdersByBindingId) {
    timelinesByBindingId.set(bindingId, { sourceOrders, versionIds: versionIdsByBindingId.get(bindingId)! });
  }
  return {
    versions,
    versionsById,
    versionIdsByBindingId,
    timelinesByBindingId,
    ...(requiresExecutionOrdering ? { requiresExecutionOrdering: true } : {})
  };
};
