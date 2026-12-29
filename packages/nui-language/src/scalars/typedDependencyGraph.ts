import { staticGeneratedReadOwnership } from "./generatedReadOwnership";
import { mapCollectionSelection } from "./typedExpressionAst";
import { collectionCardinalityUpperBound } from "./collectionCardinality";
import { isSingletonScalarExpressionMember } from "./scalarExpressionCollection";
// Static typed dependency projection for Task 36. This consumes compiler
// records only: it deliberately never parses DSL source || resolves names.
import type { DslSpan } from "../dsl/dslTypes";
import { styleOriginValueSelector } from "../model/drawingModifierInspection";
import { effectiveDrawingModifierRuntimeById, effectiveElementActivityById } from "../model/elementActivity";
import type {
  CadElement,
  DrawingModifierDefinition,
  ElementId,
  GeometryInputCollectionNode,
  GeometryInputTarget,
  NumericValue,
  PointAnchor
} from "../types/geometry";
import { getDirectParentIds } from "../model/dependencies";
import { getParameterValue } from "../parameters/parameterAccess";
import { isNumericExpression } from "../geometry/numericExpressions";
import type { BindingAnalysis, BindingIssue } from "./bindingAnalysis";
import type { BindingId } from "./bindingCatalog";
import type { BindingVersionGraph, ImmutableGeometryCarryTargetPlan, ImmutableForGroupPlan } from "./bindingVersions";
import type { ScalarValueSource } from "./propertyBindingCompiler";
import type { CompiledNumericBinding, CompiledTransformationNumericBinding } from "./numericBindingCompiler";
import type { TextTemplateAst } from "./textTemplate";
import { inheritedCallLocalArgument } from "./typedExpressionAst";
import type {
  ScalarExpressionResolvedGeometryTarget,
  TypedScalarExpression
} from "./typedExpressionAst";
import type { ScalarProgram, ScalarProgramCollection, ScalarProgramRecordField } from "./scalarProgram";
import { isDirectIndexedRecordReadId, recordFieldCollectionValueIdFor } from "./recordScalarLowering";
import { collisionSafeRootRecipeStage, transformationRecipesByOwner, type TransformationOperation, type TransformationRecipe, type TransformationTargetSelector } from "../dsl/transformationRecipes";
import { moduleOwnerIdFor } from "../dsl/moduleMaterialization";
import type { ModuleMaterialization } from "../dsl/moduleMaterialization";
import { encodeIdentityTuple } from "../document/identityTuple";
import type { GeometryValueProgramEntry, GeometryValueProgramNode, GeometryValueProgramPoint, GeometryValueProgramPath, GeometryValueProgramTarget } from "../dsl/moduleGeometryValueProgram";
import { geometryValueOccurrenceKey } from "../model/geometryValueOccurrence";
import type { GeometryValueOccurrence } from "../model/cadDocumentTypes";

export type TypedDependencyReason = "missing" | "invalid" | "disabled";
export type TypedDependencyKind = "initializer" | "geometry" | "geometry-property" | "property-binding" | "numeric-expression" | "template-hole";
export type TypedDependencyRequiredness = "required" | "conditional";
export type TypedDependencyActivationGuard = {
  controllerId: string;
  branch: string;
  /** Geometry-value coalesce selects its fallback after the left expression
   * has been evaluated. Other guarded edges use the typed scalar controller. */
  controllerKind?: "scalar" | "geometry-value-coalesce";
  /** Literal control-flow facts are compiler-owned. Dynamic controls remain
   * conditional until the typed evaluator reaches the controller. */
  staticSelection?: "selected" | "unselected";
  /** The compiler-owned controller AST for dynamic runtime activation. */
  controllerExpression?: TypedScalarExpression;
  /** Compiler-owned local introduced by the selected optional-match arm. */
  controllerBinderId?: BindingId;
};

export type TypedDependencyActivation = {
  /** Guards are ordered from the outermost lazy expression to the innermost. */
  guards: readonly TypedDependencyActivationGuard[];
};

export type TypedDependencyEndpoint =
  | { kind: "binding"; id: BindingId; name: string; statementIndex: number; span: DslSpan | null }
  | { kind: "version"; id: string; bindingId: BindingId; statementIndex: number }
  | { kind: "element"; id: ElementId; name: string; statementIndex: number }
  | {
      kind: "geometry-stage";
      id: string;
      ownerId: ElementId;
      name: string;
      stagePath: readonly string[];
      occurrenceIndex?: string;
      statementIndex: number;
    }
  | {
      kind: "transformation-recipe";
      id: string;
      name: string;
      ownerId: ElementId;
      branchKey: string;
      statementIndex: number;
    }
  | { kind: "module-occurrence"; id: string; name: string; statementIndex: number }
  | {
      kind: "geometry-value"; id: string; name: string; statementIndex: number;
      /** Scalar event clock of this occurrence, not its dependency rank. */
      readonly sourceExecutionPosition?: number;
      /** Borrowed from the same snapshot; dependency edges deduplicate spans. */
      readonly rootConstruction?: GeometryValueProgramNode;
    }
  | { kind: "style-property"; id: string; ownerId: ElementId; property:"color"|"fill"; name: string; statementIndex: number }
  | { kind: "missing"; id: string; name: string; statementIndex: number };

/** Compiler provenance of an ordinary Module-wide completion prerequisite.
 * These edges are not reads of an individual exported value. A data-demand
 * projection must distinguish them from the resolved argument/member edges,
 * while ordinary scheduling and static validation retain the full graph. */
export type ModuleCompletionDependency = "snapshot-member" | "snapshot-reader" | "eager-export";

/** Exact runtime selection on a compiler-resolved collection. The ordinary
 * static graph retains every potential member; only calculation demand uses
 * these alternatives. A missing requirement means an unconditional read. */
export type ModuleDemandIndex = {
  id: string;
  sourceEndpointId: string;
  expression: TypedScalarExpression;
  target: {kind:"collection";valueId:string;length:number|null} |
    {kind:"generated";templateElementId:ElementId;stagePath:readonly string[]};
};
export type ModuleDemandIndexRequirement = {
  selector: ModuleDemandIndex;
  ordinal?: number;
  /** A map frame must be selected before its own controller is evaluated,
   * after any controlling outer collection branches. Other member reads
   * default to checking the complete existing activation guard chain. */
  afterGuardCount?:number;
};
export type ModuleGeneratedOccurrenceDemand = {
  templateElementId: ElementId;
  stagePath: readonly string[];
  index: TypedScalarExpression;
  requirements?: readonly ModuleDemandIndexRequirement[];
  /** A frame capture needs its gates and binder, never a drawable stage. */
  loopMemberBinderId?:BindingId;
  singletonLoopMember?:true;
};
export type TypedDependencyEdge = {
  kind: TypedDependencyKind;
  from: TypedDependencyEndpoint;
  to: TypedDependencyEndpoint;
  span: DslSpan | null;
  reason?: TypedDependencyReason;
  /** Conditional edges remain in the canonical graph but are activated only
   * after the controlling value/scrutinee selects their branch. */
  requiredness?: TypedDependencyRequiredness;
  activation?: TypedDependencyActivation;
  /** Present only if the dependency is exclusively a Module-wide completion
   * prerequisite; a coincident actual value dependency always takes priority. */
  moduleCompletion?: ModuleCompletionDependency;
  demandIndexAlternatives?: readonly (readonly ModuleDemandIndexRequirement[])[];
  generatedOccurrenceDemands?: readonly ModuleGeneratedOccurrenceDemand[];
  /** A concrete indexed generated read waits on its expansion owner. Static
   * stage readiness is retained for ordinary scheduling/refactor proof, but
   * demand reaches that template only via the selected occurrence receipt. */
  generatedSelectionStage?:true;
  /** A recurrence read is a prior-frame dependency, never a same-frame cycle. */
  temporalCarryDemand?:true;
  moduleCarryDemandOnly?:true;
  /** Conservative ordinary scheduler prerequisite, replaced by precise
   * typed conditional or temporal dependencies in a selectively evaluated Module. */
  moduleConservativeSchedulingOwner?:ElementId;
  /** Dispatch an actual selected collection index to a finite compiler-owned member phase. */
  moduleCarryAccessDispatch?:{bindingId:BindingId;accessKind:string;selectorId:string};
  moduleCarryPhaseIdentity?:{bindingId:BindingId;accessEndpointId:string;role:"access"|"initializer"|"next";collectionAccess?:ModuleCarryCollectionAccess};
};

export type TypedTransformationDependency = {
  ownerId: ElementId;
  stagePath: readonly string[];
  occurrenceIndex?: string;
};

/** Compiler-owned runtime facts for one transformation recipe. Evaluators
 * consume this plan; they do not rediscover operation argument dependencies
 * or same-branch predecessor ordering from recipe payloads. */
export type TypedTransformationDependencyPlan = {
  recipeId: string;
  recipeIndex: number;
  branchKey: string;
  branchKeys?: readonly string[];
  statementIndex: number;
  ownerIds: readonly ElementId[];
  prerequisites: readonly TypedTransformationDependency[];
  argumentDependencies: readonly TypedTransformationDependency[];
  /** Canonical scalar BindingIds used by numeric operation arguments. Kept
   * separate from geometry-stage argumentDependencies. */
  scalarPrerequisites: readonly BindingId[];
  geometryValuePrerequisites?: readonly GeometryValueOccurrence[];
  predecessorRecipeIndices: readonly number[];
  outputStages: readonly TypedTransformationDependency[];
};

/** Compiler identity of a temporal operand root. The binding endpoint is
 * incoming state; phase endpoints are distinct execution demands. */
export type ModuleCarryCollectionAccess={valueId:string;kind:string;ordinal:number};
export type ModuleCarryPhase = {bindingId:BindingId;ownerElementId:ElementId;instanceId:ElementId|null;scalarCarry?:true;accessEndpointId:string;initializerEndpointId:string;nextEndpointId:string;collectionAccess?:ModuleCarryCollectionAccess};
/** Exact authored occurrence already resolved by the scalar compiler.
 * Runtime uses this for carry reads because pure namespaces have no drawable
 * parent and must not be recovered from names or geometric containment. */
export type GeometryCarryPropertyRead = {
  elementId: ElementId;
  parameterKey: string;
  start: number;
  end: number;
  bindingId: BindingId;
  elementName: string;
  property: string;
  pointKey?: string;
};
/** A same-frame indexed generated read is an actual selected ordinal, not
 * a loop completion or static stage dependency. Preserve this compiler fact
 * without adding an edge to ordinary scheduling/SCC. */
export type OrderedGeneratedOccurrenceRead={
  sourceEndpointId:string;
  templateElementId:ElementId;
  index:TypedScalarExpression;
  stagePath:readonly string[];
  targetSourceOrder:number;
  stageFenceOnly?:true;
  stageEdgeKind?:TypedDependencyKind;
  stageActivation?:TypedDependencyActivation;
  activation?:TypedDependencyActivation;
};

export const orderedGeneratedReadOwnsStage=(read:OrderedGeneratedOccurrenceRead,edge:TypedDependencyEdge):boolean=>{
  const target=edge.to;
  return read.stageFenceOnly===true&&read.stageEdgeKind===edge.kind&&target.kind==="geometry-stage"&&
  read.templateElementId===target.ownerId&&read.stagePath.length===target.stagePath.length&&read.stagePath.every((step,i)=>step===target.stagePath[i])&&
  ((read.stageActivation??read.activation)?.guards.length??0)===(edge.activation?.guards.length??0)&&
  ((read.stageActivation??read.activation)?.guards??[]).every((guard,i)=>{
    const other=edge.activation!.guards[i]!;
    return guard.controllerId===other.controllerId&&guard.branch===other.branch&&guard.staticSelection===other.staticSelection;
  });
};

/** Selected frame read, distinct from a drawable stage prerequisite. */
export type LoopMemberDemand = {
  target:import("../dsl/moduleSemanticTypes").LoopMemberRuntimeTarget;
  index:TypedScalarExpression|null;
  sourceEndpointId:string;
  activation?:TypedDependencyActivation;
};

/** Candidate for ordinary ordered frame preparation. The actual compiler read
 * witnesses the external producer; runtime may add only the scheduling
 * prerequisite once all potentially active feedback paths are excluded. */
export type ConditionalFramePreparation = {
  ownerElementId: ElementId;
  producerEndpointId: string;
  readerEndpointId: string;
};

export type TypedDependencyGraph = {
  edges: readonly TypedDependencyEdge[];
  directByEndpointId: ReadonlyMap<string, readonly TypedDependencyEdge[]>;
  reverseByEndpointId: ReadonlyMap<string, readonly TypedDependencyEdge[]>;
  /** Stable dependency-first order for drawable/runtime element evaluation. */
  evaluationOrder: readonly ElementId[];
  /** Explicit strongly connected components, retained for diagnostics and tooling. */
  cycles: readonly TypedDependencyCycle[];
  /** Recipe/stage plan consumed by both reference and Rust evaluators. */
  transformationPlans: readonly TypedTransformationDependencyPlan[];
  /** Compiler-owned baseline endpoint rank for each immutable geometry value.
   * Runtime conditional activation projects the selected rank from this graph. */
  geometryValueExecutionPositionByOccurrence: ReadonlyMap<string, number>;
  /** The graph's existing final-program index, borrowed for exact source-slot queries. */
  readonly scalarCollectionOccurrences?: ReadonlyMap<string, ScalarProgramCollection>;
  /** Compiler-owned internal endpoints of each concrete Module snapshot,
   * using the same membership proof as snapshot dependency closure. */
  readonly moduleOccurrenceOwnedEndpoints?: ReadonlyMap<ElementId,readonly TypedDependencyEndpoint[]>;
  /** Direct call ownership supplied by scalar lowering (not inferred from
   * runtime binding ID syntax, and not the transitive edit-impact membership). */
  readonly moduleBindingOwnerById?: ReadonlyMap<BindingId, ElementId>;
  readonly geometryCarryPropertyReads?: readonly GeometryCarryPropertyRead[];
  readonly temporalCarryDemandEdges?: readonly TypedDependencyEdge[];
  readonly moduleCarryPhases?:readonly ModuleCarryPhase[];
  readonly orderedGeneratedOccurrenceReads?:ReadonlyMap<string,readonly OrderedGeneratedOccurrenceRead[]>;
  readonly loopMemberDemands?:readonly LoopMemberDemand[];
  /** Logical RHS activation for retained admission; ordinary graph/SCC stays unchanged. */
  readonly retainedLogicalActivationByEdge?:ReadonlyMap<string,readonly TypedDependencyActivation[]>;
  readonly conditionalFramePreparations?: readonly ConditionalFramePreparation[];
};

export type TypedDependencyBranchSelection = ReadonlyMap<string, string>;

export type TypedDependencyCycle = {
  endpointIds: readonly string[];
  names: readonly string[];
  statementIndices: readonly number[];
};

export type TypedDependencyGraphInput = {
  elements: readonly CadElement[];
  drawingModifiers?: readonly DrawingModifierDefinition[];
  elementIdByStatementIndex: ReadonlyMap<number, ElementId>;
  /** Stable compiler statement identities used to join root control owners to
   * their compiled runtime elements. */
  statementIdByStatementIndex?: ReadonlyMap<number, string>;
  bindingAnalysis?: BindingAnalysis;
  bindingVersions?: BindingVersionGraph;
  propertyBindings?: ReadonlyMap<string, ScalarValueSource>;
  materializedPropertyBindings?: readonly {elementId:ElementId;parameterKey:string;source:ScalarValueSource}[];
  numericBindings?: ReadonlyMap<string, CompiledNumericBinding>;
  /** Already-materialized numeric occurrences keep their exact runtime owner. */
  materializedNumericBindings?: readonly { elementId: ElementId; binding: CompiledNumericBinding }[];
  transformationNumericBindings?: readonly CompiledTransformationNumericBinding[];
  textTemplates?: ReadonlyMap<string, TextTemplateAst>;
  materializedTextTemplates?: readonly {elementId:ElementId;template:TextTemplateAst}[];
  scalarProgram?: ScalarProgram;
  /** Compiler-resolved Module collection members used by scalar geometry endpoints. */
  geometryCollectionNodesByValueId?: ReadonlyMap<string, GeometryInputCollectionNode>;
  optionalGeometryIterationSources?:ReadonlyMap<string,import("../dsl/moduleGeometryRuntime").OptionalGeometryIterationSource>;
  conditionalGroupConditions?: ReadonlyMap<string, TypedScalarExpression>;
  materializedConditionalGroupConditions?: readonly {elementId:ElementId;expression:TypedScalarExpression}[];
  geometryInputTargets?: ReadonlyMap<ElementId, ReadonlyMap<string, GeometryInputTarget | readonly GeometryInputTarget[]>>;
  /** Construction-input aliases may legitimately lower to a consumer's own
   * original input expression. Keep that self edge in the canonical graph so
   * alias cycles use the ordinary SCC diagnosis; ordinary geometry self reads
   * retain their established semantic handling. */
  constructionInputConsumerElementIds?: ReadonlySet<ElementId>;
  transformationRecipes?: readonly TransformationRecipe[];
  geometryValueProgram?: readonly GeometryValueProgramEntry[];
  /** Language Core's resolved export facts for Module-owned immutable values. */
  moduleExportedGeometryValueStatementIds?: ReadonlySet<string>;
  moduleMaterialization?: Pick<ModuleMaterialization, "instanceBaseGeometrySnapshots" | "executionStatements">;
  moduleBindingOwnerById?: ReadonlyMap<BindingId, ElementId>;
};

/** Shared exact runtime owner/paint field identity; presentation names are not identities. */
export const stylePropertyDependencyId=(ownerId:ElementId,key:"color"|"fill")=>encodeIdentityTuple([ownerId,key]);

const endpointId = (endpoint: TypedDependencyEndpoint) => `${endpoint.kind}:${endpoint.id}`;
const moduleOccurrenceDependencyId=(instanceId:ElementId)=>`module-occurrence:${instanceId}`;
export const typedModuleOccurrenceEndpointId=(instanceId:ElementId)=>`module-occurrence:${moduleOccurrenceDependencyId(instanceId)}`;
/** Canonical graph topology identity; physical span and display names are
 * not dependency identity. The compiler's activation identity is ordered. */
export const typedDependencyEdgeIdentity=(edge:TypedDependencyEdge):string=>{
  const activationKey=edge.activation
    ? `|${edge.activation.guards.map(guard=>`${guard.controllerId}:${guard.controllerKind??"scalar"}:${guard.branch}:${guard.staticSelection??"dynamic"}`).join(">")}`
    : "";
  return `${endpointId(edge.from)}|${edge.kind}|${endpointId(edge.to)}${activationKey}`;
};


const bindingEndpoint = (analysis: BindingAnalysis, bindingId: BindingId): TypedDependencyEndpoint => {
  const binding = analysis.catalog.bindingsById.get(bindingId);
  if (!binding) throw new Error(`typedDependencyGraph: missing catalog binding ${bindingId}`);
  return { kind: "binding", id: binding.id, name: binding.name, statementIndex: binding.statementIndex, span: binding.nameSpan };
};

const elementEndpoint = (
  elementsById: ReadonlyMap<ElementId, CadElement>,
  elementId: ElementId,
  statementIndex: number
): TypedDependencyEndpoint => {
  const element = elementsById.get(elementId);
  return { kind: "element", id: elementId, name: element?.name ?? elementId, statementIndex };
};

const issueReason = (issue: BindingIssue): TypedDependencyReason => {
  if (issue.code === "undefined-binding") return "missing";
  return "invalid";
};

const staticDisabledBindingIds = (
  analysis: BindingAnalysis,
  elements: readonly CadElement[],
  drawingModifiers: readonly DrawingModifierDefinition[] = []
): ReadonlySet<BindingId> => {
  const activities = effectiveElementActivityById(elements, drawingModifiers);
  const disabled = new Set<BindingId>();
  for (const binding of analysis.catalog.bindings) {
    const ownerId = analysis.catalog.containerIndex.ownerContainerIdByStatementIndex.get(binding.statementIndex);
    if (ownerId && activities.get(ownerId)?.activity === "disabled") disabled.add(binding.id);
  }
  return disabled;
};

/** Shared with Task 37's rename occurrence gathering (src/scalars/typedRenameOccurrences.ts) - the sole reference-node walker for a typed AST, never forked. */
type TypedDependencyReferenceNode = Extract<TypedScalarExpression, { kind: "reference" }> & { readonly lazy?: boolean; readonly activation?: TypedDependencyActivation };
type TypedDependencyGeometryPropertyNode = Extract<TypedScalarExpression, { kind: "geometryProperty" }> & { readonly lazy?: boolean; readonly activation?: TypedDependencyActivation };

const appendActivationGuard = (
  activation: TypedDependencyActivation | undefined,
  guard: TypedDependencyActivationGuard
): TypedDependencyActivation => ({
  guards: [...(activation?.guards ?? []), guard]
});

const logicalRhsGuard=(node:Extract<TypedScalarExpression,{kind:"binary"}>):TypedDependencyActivationGuard|undefined=>{
  if(node.operator!=="&&"&&node.operator!=="||")return undefined;
  const branch=node.operator==="&&"?"then":"else";
  const selected=node.left.kind==="booleanLiteral"?node.left.value:undefined;
  return {controllerId:`scalar:${node.span.start}`,branch,...(selected===undefined?{controllerExpression:node.left}:
    {staticSelection:selected===(branch==="then")?"selected":"unselected"})};
};

const scalarMatchArmGuard = (
  node: Extract<TypedScalarExpression, { kind: "valueMatch" }>,
  arm: Extract<TypedScalarExpression, { kind: "valueMatch" }>["arms"][number]
): TypedDependencyActivationGuard => {
  const selected = node.scrutinee.kind === "choiceLiteral" ? node.scrutinee.value : undefined;
  return {
    controllerId: `scalar:${node.span.start}`,
    branch: `match:${arm.label}`,
    ...(arm.label === "some" && arm.binderId ? { controllerBinderId: arm.binderId } : {}),
    ...(selected === undefined
      ? { controllerExpression: node.scrutinee }
      : { staticSelection: arm.label === selected ? "selected" : "unselected" })
  };
};

export const scopedTypedDependencyControllerId=(sourceEndpointId:string,controllerId:string,occurrenceNamespace?:string)=>
  `${sourceEndpointId}${occurrenceNamespace!==undefined?`\u0000${occurrenceNamespace}`:""}\u0000${controllerId}`;

const scopeActivationToSource = (
  activation: TypedDependencyActivation | undefined,
  source: TypedDependencyEndpoint,
  occurrenceNamespace?: string
): TypedDependencyActivation | undefined => activation
  ? {
      guards: activation.guards.map((guard) => ({
        ...guard,
        controllerId: scopedTypedDependencyControllerId(endpointId(source),guard.controllerId,occurrenceNamespace)
      }))
    }
  : undefined;

type CollectionExpressionProjection = (expression: TypedScalarExpression, activation?: TypedDependencyActivation, carrier?: "record-map") => void;
type ScalarCollectionRead = {valueId:string;index?:TypedScalarExpression;field?:ScalarProgramRecordField};
type CollectionReadProjection=(read:ScalarCollectionRead,activation?:TypedDependencyActivation)=>void;

const replaceScalarBindingReference=(expression:TypedScalarExpression,bindingId:BindingId,replacement:TypedScalarExpression):TypedScalarExpression=>{
  const replace=(node:TypedScalarExpression):TypedScalarExpression=>{
        switch (node.kind) {
          case "reference": return node.bindingId === bindingId ? replacement : node;
          case "unary": return { ...node, operand: replace(node.operand) };
          case "binary": return { ...node, left: replace(node.left), right: replace(node.right) };
          case "group": return { ...node, expression: replace(node.expression) };
          case "valueIf": return { ...node, condition: replace(node.condition), thenBranch: replace(node.thenBranch), elseBranch: replace(node.elseBranch) };
          case "valueMatch": return { ...node, scrutinee: replace(node.scrutinee), arms: node.arms.map(arm => ({ ...arm, expression: replace(arm.expression) })) };
          case "collectionIndex": return { ...node, index: replace(node.index), ...(node.collectionSelection ? { collectionSelection: mapCollectionSelection(node.collectionSelection, replace) } : {}) };
          case "call": return { ...node, args: node.args.map(arg => arg.kind === "scalar" ? { ...arg, expression: replace(arg.expression) } : arg) };
          default: return node;
        }
      };
  return replace(expression);
};

export const referencesIn = (
  expression: TypedScalarExpression,
  collections: ReadonlyMap<string, ScalarProgramCollection> = new Map(),
  canonicalRootText = false,retainedLogical=false
): readonly TypedDependencyReferenceNode[] => referencesInSelectedCollections(expression, collections, canonicalRootText,undefined,undefined,undefined,retainedLogical);

const referencesInSelectedCollections = (
  expression: TypedScalarExpression,
  collections: ReadonlyMap<string, ScalarProgramCollection>,
  canonicalRootText: boolean,
  projectCollectionExpression?: CollectionExpressionProjection,
  projectCollectionRead?:CollectionReadProjection,
  rootCollectionRead?:ScalarCollectionRead,retainedLogical=false
): readonly TypedDependencyReferenceNode[] => {
  const result: TypedDependencyReferenceNode[] = [];
  // A Record map binder is a read of the corresponding source field, not
  // an independent scalar binding in the caller's graph.
  const recordMapFieldReads = new Map<BindingId, {
    sourceValueId: string; index: TypedScalarExpression; field: ScalarProgramRecordField; seen: ReadonlySet<string>;
  }>();
  const visit = (
    node: TypedScalarExpression,
    lazy = false,
    activation?: TypedDependencyActivation,
    localBindingIds: ReadonlySet<BindingId> = new Set()
  ): void => {
    if (node.kind === "reference") {
      const projected = node.bindingId ? recordMapFieldReads.get(node.bindingId) : undefined;
      if (projected) {
        visitCollection(projected.sourceValueId, projected.index, lazy, activation, localBindingIds, projected.seen, projected.field);
      } else if (node.bindingId === null || !localBindingIds.has(node.bindingId)) {
        result.push({ ...node, ...((lazy || activation?.guards.length) ? { lazy: true } : {}), ...(activation ? { activation } : {}) });
      }
    }
    else if (node.kind === "loopMember") { if (node.index) visit(node.index,lazy,activation,localBindingIds); }
    else if (node.kind === "unary") visit(node.operand, lazy, activation, localBindingIds);
    else if (node.kind === "binary") {
      visit(node.left, lazy, activation, localBindingIds);
      if (node.operator === "??") {
        const rightSelection = node.left.kind === "noneLiteral" ? "selected" :
          node.left.kind === "numberLiteral" || node.left.kind === "stringLiteral" || node.left.kind === "booleanLiteral" || node.left.kind === "choiceLiteral" ? "unselected" : undefined;
        visit(node.right, true, appendActivationGuard(activation, {
          controllerId: `scalar:${node.span.start}`,
          branch: "right",
          ...(rightSelection ? { staticSelection: rightSelection } : { controllerExpression: node.left })
        }), localBindingIds);
      } else {
        const guard=retainedLogical?logicalRhsGuard(node):undefined;
        visit(node.right,lazy||!!guard,guard?appendActivationGuard(activation,guard):activation,localBindingIds);
      }
    }
    else if (node.kind === "group") visit(node.expression, lazy, activation, localBindingIds);
    else if (node.kind === "valueIf") {
      visit(node.condition, lazy, activation, localBindingIds);
      const selection = node.condition.kind === "booleanLiteral" ? node.condition.value : undefined;
      visit(node.thenBranch, true, appendActivationGuard(activation, {
        controllerId: `scalar:${node.span.start}`,
        branch: "then",
        ...(selection === undefined ? { controllerExpression: node.condition } : { staticSelection: selection ? "selected" : "unselected" })
      }), localBindingIds);
      visit(node.elseBranch, true, appendActivationGuard(activation, {
        controllerId: `scalar:${node.span.start}`,
        branch: "else",
        ...(selection === undefined ? { controllerExpression: node.condition } : { staticSelection: selection ? "unselected" : "selected" })
      }), localBindingIds);
    }
    else if (node.kind === "valueMatch") {
      visit(node.scrutinee, lazy, activation, localBindingIds);
      node.arms.forEach((arm) => {
        const armLocalBindingIds = arm.binderId
          ? new Set([...localBindingIds, arm.binderId])
          : localBindingIds;
        visit(arm.expression, true, appendActivationGuard(activation, scalarMatchArmGuard(node, arm)), armLocalBindingIds);
      });
    }
    else if (node.kind === "collectionIndex") {
      if (node.collectionSelection) {
        const selector = node.collectionSelection.index;
        visit(selector, lazy, activation, localBindingIds);
        for (const [ordinal, valueId] of node.collectionSelection.candidateValueIds.entries()) {
          if (selector.kind === "numberLiteral" && selector.value !== ordinal) continue;
          const selectionActivation = selector.kind === "numberLiteral" ? activation : appendActivationGuard(activation, {
            controllerId: `collection-selection:${node.span.start}:${node.span.end}:${ordinal}`, branch: "then",
            controllerExpression: { kind: "binary", span: selector.span, operator: "==", type: { kind: "boolean" },
              left: selector, right: { kind: "numberLiteral", span: selector.span, value: ordinal, type: { kind: "number" } } }
          });
          visitCollection(valueId, node.index, true, selectionActivation, localBindingIds, new Set());
        }
      }
      visit(node.index, lazy, activation, localBindingIds);
      if (node.collectionValueId) visitCollection(node.collectionValueId, node.index, lazy, activation, localBindingIds, new Set());
    } else if (node.kind === "optionalMember" && node.target?.kind === "collectionLength") {
      visitCollection(node.target.collectionValueId, undefined, lazy, activation, localBindingIds, new Set());
    } else if (node.kind === "optionalMember" && node.target?.kind === "recordField") {
      const field = collections.get(node.target.collectionValueId);
      if (field?.kind === "recordField" && (canonicalRootText || isDirectIndexedRecordReadId(field.sourceValueId))) {
        // A root record value or a direct indexed record read projects ordinal
        // zero of its singleton, not
        // ordinal zero of the authored array. Its descriptor owns the index.
        const zero: TypedScalarExpression = { kind: "numberLiteral", span: node.receiverSpan,
          type: { kind: "number" }, value: 0 };
        visitCollection(field.valueId, zero, lazy, activation, localBindingIds, new Set());
      }
    }
    else if (node.kind === "geometryProperty") {
      if (node.collectionValueId) {
        visitCollection(node.collectionValueId, undefined, lazy, activation, localBindingIds, new Set());
      }
      if (node.forGroupOccurrenceIndex) visit(node.forGroupOccurrenceIndex, lazy, activation, localBindingIds);
      const target = node.geometryCollectionPropertyArgument?.target;
      if (target?.kind === "geometryCollectionIndex" && target.index) visit(target.index, lazy, activation, localBindingIds);
    }
    else if (node.kind === "call") node.args.forEach((argument) => {
      if (argument.kind === "scalar") visit(argument.expression, lazy, activation, localBindingIds);
      else if(argument.target?.kind==="loopMemberGeometry"&&argument.target.index)visit(argument.target.index,lazy,activation,localBindingIds);
    });
  };
  const loopMemberCollectionMemo=new Map<string,boolean>();
  const hasLoopMemberCollection=(id:string,seen=new Set<string>()):boolean=>{
    const previous=loopMemberCollectionMemo.get(id);
    if(previous!==undefined)return previous;
    if(seen.has(id))return false;seen.add(id);
    const value=collections.get(id);
    const children=value?.kind==="alias"?[value.targetValueId]:value?.kind==="coalesce"?[value.leftValueId,value.rightValueId]:
      value?.kind==="if"?[value.thenValueId,value.elseValueId]:value?.kind==="match"?value.arms.map(arm=>arm.valueId):[];
    const result=value?.kind==="loopMemberRecord"||children.some(child=>hasLoopMemberCollection(child,seen));
    loopMemberCollectionMemo.set(id,result);return result;
  };
  // Follow compiler-owned collection descriptors, retaining the requested
  // member and branch guards. A length/presence read visits controllers only.
  const visitCollection = (
    valueId: string, index: TypedScalarExpression | undefined, lazy: boolean,
    activation: TypedDependencyActivation | undefined, locals: ReadonlySet<BindingId>,
    seen: ReadonlySet<string>, field?: ScalarProgramRecordField
  ): void => {
    if (seen.has(valueId)) return;
    projectCollectionRead?.({valueId,index,field},activation);
    const value = collections.get(valueId);
    if (!value) return;
    const nextSeen = new Set([...seen, valueId]);
    const follow = (id: string, nextActivation = activation, nextField = field) =>
      visitCollection(id, index, lazy, nextActivation, locals, nextSeen, nextField);
    const guard = (branch: string, controllerExpression: TypedScalarExpression) => appendActivationGuard(activation, {
      controllerId: `collection:${valueId}`, branch, controllerExpression
    });
    if(value.kind==="loopMemberRecord"){if(value.index)visit(value.index,lazy,activation,locals);}
    else if (value.kind === "alias") follow(value.targetValueId);
    else if (value.kind === "range") {
      for (const bound of [value.min, value.max, value.step]) visit(bound, lazy, activation, locals);
    }
    else if (value.kind === "recordField") follow(value.sourceValueId, activation, { ...value.field, bindingId: "" });
    else if (value.kind === "if") {
      projectCollectionExpression?.(value.condition, activation, field ? "record-map" : undefined);
      visit(value.condition, lazy, activation, locals);
      follow(value.thenValueId, guard("then", value.condition));
      follow(value.elseValueId, guard("else", value.condition));
    } else if (value.kind === "match") {
      if (field) projectCollectionExpression?.(value.scrutinee, activation, "record-map");
      visit(value.scrutinee, lazy, activation, locals);
      for (const arm of value.arms) {
        const armLocals = arm.binderId ? new Set([...locals, arm.binderId]) : locals;
        visitCollection(arm.valueId, index, lazy, guard(`match:${arm.label}`, value.scrutinee), armLocals, nextSeen, field);
      }
    } else if(value.kind==="coalesce"&&projectCollectionRead&&hasLoopMemberCollection(valueId)){
      // Presence is itself the selected whole-frame read. The fallback is
      // reached only when the existing optional collection reports none.
      follow(value.leftValueId);
      const presence:TypedScalarExpression={kind:"optionalMember",span:index?.span??{start:0,end:0},receiverSpan:index?.span??{start:0,end:0},
        operatorSpan:{start:0,end:0},memberSpan:{start:0,end:0},member:"length",type:{kind:"optional",valueType:{kind:"number"}},
        target:{kind:"collectionLength",collectionValueId:value.leftValueId,collectionLength:1,targetSourceOrder:-1}};
      follow(value.rightValueId,guard("right",presence));
    } else if (value.kind === "map") {
      // A range source is needed even when the body ignores its binder.
      if (!index || collections.get(value.sourceValueId)?.kind === "range") follow(value.sourceValueId);
      if (!index) return;
      // Bind the map variable to the same selected source occurrence in any
      // controller AST, so conditional graph edges remain evaluable outside
      // the member's local frame. This is a typed projection, not evaluation.
      const binder: TypedScalarExpression = { kind: "collectionIndex", span: index.span, nameSpan: index.span,
        name: value.sourceValueId, collectionValueId: value.sourceValueId, collectionLength: null,
        targetSourceOrder: value.sourceOrder, index, type: value.sourceElementType };
      const body = replaceScalarBindingReference(value.body,value.binderId,binder);
      // Scalar expression members are represented as a map over a fixed
      // literal ordinal source. Use the same chosen branch/member, not a
      // second collection traversal or an evaluator probe.
      if (projectCollectionExpression && isSingletonScalarExpressionMember(value, collections.get(value.sourceValueId), index)) {
        projectCollectionExpression?.(body, activation);
      }
      visit(body, lazy, activation, locals);
    } else if (value.kind === "recordMap" && index && field) {
      const selected = value.fields.find(candidate => candidate.recordStatementId === field.recordStatementId &&
        candidate.fieldIndex === field.fieldIndex &&
        JSON.stringify(candidate.fieldPath) === JSON.stringify(field.fieldPath));
      if (!selected) return;
      const previous = new Map(value.binderFields.map(binder => [binder.bindingId, recordMapFieldReads.get(binder.bindingId)]));
      const fieldLocals = new Set([...locals, ...value.binderFields.map(binder => binder.bindingId)]);
      for (const binder of value.binderFields) recordMapFieldReads.set(binder.bindingId,
        { sourceValueId: value.sourceValueId, index, field: binder, seen: nextSeen });
      try {
        // Local Record fields appearing in an activation controller must
        // refer to the same selected source occurrence when that controller
        // runs outside the map frame. The compiler publishes only the
        // projections needed by such guards.
        let body = selected.body;
        for (const binder of value.binderFields) {
          const projectionId = recordFieldCollectionValueIdFor(value.sourceValueId, binder, binder.fieldPath);
          if (collections.get(projectionId)?.kind !== "recordField") continue;
          body = replaceScalarBindingReference(body, binder.bindingId, {
            kind: "collectionIndex", span: index.span, nameSpan: index.span, name: projectionId,
            collectionValueId: projectionId, collectionLength: null, targetSourceOrder: -1, index, type: binder.type
          });
        }
        projectCollectionExpression?.(body, activation, "record-map");
        visit(body, lazy, activation, fieldLocals);
      } finally {
        for (const [id, reader] of previous) {
          if (reader) recordMapFieldReads.set(id, reader);
          else recordMapFieldReads.delete(id);
        }
      }
    } else if (value.kind === "literal" && index) {
      value.members.forEach((member, ordinal) => {
        if (index.kind === "numberLiteral" && index.value !== ordinal) return;
        const memberActivation = index.kind === "numberLiteral" ? activation : appendActivationGuard(activation, {
          controllerId: `collection:${valueId}:index:${index.span.start}:${index.span.end}${rootCollectionRead?`:${ordinal}`:""}`, branch: "then",
          controllerExpression: { kind: "binary", span: index.span, operator: "==", type: { kind: "boolean" },
            left: index, right: { kind: "numberLiteral", span: index.span, value: ordinal, type: { kind: "number" } } }
        });
        if (member.kind === "binding") visit({ kind: "reference", span: index.span, nameSpan: index.span,
          name: member.bindingId, bindingId: member.bindingId, type: member.type }, lazy, memberActivation, locals);
        if (member.kind === "recordReference" && field) {
          const zero:TypedScalarExpression={kind:"numberLiteral",span:index.span,type:{kind:"number"},value:0};
          visitCollection(member.targetValueId,zero,lazy,memberActivation,locals,nextSeen,field);
        }
        if (member.kind === "record" && field) for (const leaf of member.fields) {
          if (leaf.recordStatementId !== field.recordStatementId || leaf.fieldIndex !== field.fieldIndex ||
              JSON.stringify(leaf.fieldPath) !== JSON.stringify(field.fieldPath)) continue;
          visit({ kind: "reference", span: index.span, nameSpan: index.span,
            name: leaf.bindingId, bindingId: leaf.bindingId, type: leaf.type }, lazy, memberActivation, locals);
        }
      });
    }
  };
  if(rootCollectionRead)visitCollection(rootCollectionRead.valueId,rootCollectionRead.index,false,undefined,new Set(),new Set(),rootCollectionRead.field);
  else visit(expression);
  return result;
};

export const geometryPropertiesIn = (
  expression: TypedScalarExpression,
  options?: { readonly authoredOnly?: boolean; readonly collections?: ReadonlyMap<string, ScalarProgramCollection>;readonly retainedLogical?:boolean }
): readonly TypedDependencyGeometryPropertyNode[] => {
  const result: TypedDependencyGeometryPropertyNode[] = [];
  const walkSelectedRecord = (
    id: string, lazy: boolean, activation: TypedDependencyActivation | undefined, seen: ReadonlySet<string>
  ): void => {
    if (seen.has(id)) return;
    const value = options?.collections?.get(id);
    if (!value) return;
    const next = new Set([...seen, id]);
    const follow = (child: string, guarded = activation) => walkSelectedRecord(child, lazy || guarded !== activation, guarded, next);
    if (value.kind === "alias") follow(value.targetValueId);
    else if (value.kind === "if") {
      visit(value.condition, lazy, activation);
      for (const [branch, child] of [["then", value.thenValueId], ["else", value.elseValueId]] as const) {
        follow(child, appendActivationGuard(activation, { controllerId: `collection:${id}`, branch, controllerExpression: value.condition }));
      }
    } else if (value.kind === "match") {
      visit(value.scrutinee, lazy, activation);
      for (const arm of value.arms) follow(arm.valueId, appendActivationGuard(activation, {
        controllerId: `collection:${id}`, branch: `match:${arm.label}`, controllerExpression: value.scrutinee
      }));
    }
  };
  const visit = (node: TypedScalarExpression, lazy = false, activation?: TypedDependencyActivation): void => {
    if (node.kind === "loopMember") { if (node.index) visit(node.index,lazy,activation); }
    else if (node.kind === "geometryProperty") {
      result.push({ ...node, ...(lazy ? { lazy: true } : {}), ...(activation ? { activation } : {}) });
      if (node.forGroupOccurrenceIndex) visit(node.forGroupOccurrenceIndex, lazy, activation);
      const target = node.geometryCollectionPropertyArgument?.target;
      if (target?.kind === "geometryCollectionIndex" && target.index) visit(target.index, lazy, activation);
    }
    else if (node.kind === "optionalMember" && node.target?.kind === "recordField") {
      const field = options?.collections?.get(node.target.collectionValueId);
      if (field?.kind === "recordField" && isDirectIndexedRecordReadId(field.sourceValueId)) {
        walkSelectedRecord(field.sourceValueId, lazy, activation, new Set());
      }
    }
    else if (node.kind === "optionalMember" && node.target?.kind === "geometryProperty") {
      // Optional reads need the same compiled geometry prerequisite as ordinary
      // reads. Otherwise an early drawable consumer caches an unevaluated
      // receiver as none. Project the resolved target into the existing graph
      // path, preserving surrounding lazy-branch activation and source spans.
      const reference = node.target.reference;
      visit({
        kind: "geometryProperty",
        span: node.span,
        elementNameSpan: node.receiverSpan,
        propertySpan: node.memberSpan,
        elementName: "",
        elementId: "elementId" in reference ? reference.elementId : null,
        property: reference.kind === "collection" ? "length" : reference.property,
        targetSourceOrder: reference.targetSourceOrder,
        type: reference.type,
        ...("stagePath" in reference ? { stagePath: reference.stagePath } : {}),
        ...(reference.kind === "geometryValue" ? { geometryValueOccurrence: reference.occurrence } : {}),
        ...(reference.kind === "geometryCarry" ? { geometryCarryBindingId: reference.bindingId } : {}),
        ...(reference.kind === "geometryValueForBinder" ? { geometryValueBinderId: reference.binderId } : {}),
        ...(reference.kind === "forGroupOccurrence" ? {
          forGroupOccurrenceTemplateElementId: reference.templateElementId,
          forGroupOccurrenceIndex: reference.index
        } : {}),
        ...(reference.kind === "geometryCollectionIndex" ? {
          geometryCollectionPropertyArgument: {
            kind: "geometryReference" as const,
            expectedGeometryType: "path" as const,
            target: reference.target
          },
          geometryCollectionDeclaredMemberType: reference.declaredMemberGeometryType,
          ...(reference.pointKey ? { geometryCollectionPointKey: reference.pointKey } : {}),
          ...(reference.target.stagePath ? { stagePath: reference.target.stagePath } : {})
        } : {})
      }, lazy, activation);
    }
    else if (node.kind === "unary") visit(node.operand, lazy, activation);
    else if (node.kind === "binary") {
      visit(node.left, lazy, activation);
      if (node.operator === "??") {
        const rightSelection = node.left.kind === "noneLiteral" ? "selected" :
          node.left.kind === "numberLiteral" || node.left.kind === "stringLiteral" || node.left.kind === "booleanLiteral" || node.left.kind === "choiceLiteral" ? "unselected" : undefined;
        visit(node.right, true, appendActivationGuard(activation, {
          controllerId: `scalar:${node.span.start}`,
          branch: "right",
          ...(rightSelection ? { staticSelection: rightSelection } : { controllerExpression: node.left })
        }));
      } else {const guard=options?.retainedLogical?logicalRhsGuard(node):undefined;visit(node.right,lazy||!!guard,guard?appendActivationGuard(activation,guard):activation);}
    }
    else if (node.kind === "group") {
      // All inherited properties are still required for evaluation/dependencies.
      // Only Source consumers must stay within the originating span carrier.
      if (!options?.authoredOnly || !node[inheritedCallLocalArgument]) visit(node.expression, lazy, activation);
    }
    else if (node.kind === "valueIf") {
      visit(node.condition, lazy, activation);
      const selection = node.condition.kind === "booleanLiteral" ? node.condition.value : undefined;
      visit(node.thenBranch, true, appendActivationGuard(activation, {
        controllerId: `scalar:${node.span.start}`,
        branch: "then",
        ...(selection === undefined ? { controllerExpression: node.condition } : { staticSelection: selection ? "selected" : "unselected" })
      }));
      visit(node.elseBranch, true, appendActivationGuard(activation, {
        controllerId: `scalar:${node.span.start}`,
        branch: "else",
        ...(selection === undefined ? { controllerExpression: node.condition } : { staticSelection: selection ? "unselected" : "selected" })
      }));
    }
    else if (node.kind === "valueMatch") {
      visit(node.scrutinee, lazy, activation);
      node.arms.forEach((arm) => visit(arm.expression, true, appendActivationGuard(activation, scalarMatchArmGuard(node, arm))));
    }
    else if (node.kind === "collectionIndex") {
      if (node.collectionSelection) visit(node.collectionSelection.index, lazy, activation);
      visit(node.index, lazy, activation);
    }
    else if (node.kind === "call") node.args.forEach((argument) => {
      if (argument.kind === "scalar") visit(argument.expression, lazy, activation);
      else if(argument.target?.kind==="loopMemberGeometry"&&argument.target.index)visit(argument.target.index,lazy,activation);
    });
  };
  visit(expression);
  if (options?.collections && !options.authoredOnly) referencesInSelectedCollections(expression, options.collections, false, (member, activation, carrier) => {
    if (carrier === "record-map") visit(member, Boolean(activation?.guards.length), activation);
  });
  return result;
};

type GeometryValueProgramDependency = {
  kind: "target";
  target: GeometryValueProgramTarget;
  guards: readonly TypedDependencyActivationGuard[];
} | {
  kind: "collection";
  target: Extract<GeometryInputTarget, { kind: "collectionValue" }>;
  guards: readonly TypedDependencyActivationGuard[];
} | {
  kind: "scalar";
  expression: TypedScalarExpression;
  role: "construction-argument" | "control";
  guards: readonly TypedDependencyActivationGuard[];
};

const geometryScalarDependencyKind=(dependency:Extract<GeometryValueProgramDependency,{kind:"scalar"}>):TypedDependencyKind=>
  dependency.role==="construction-argument"&&dependency.expression.type?.kind==="number"?"numeric-expression":"initializer";

/** Walk the compiler-owned geometry-value AST by its declared node shapes.
 * This preserves control-flow activation instead of treating branch payloads
 * as an unconditional structural object graph. */
/** Canonical controller identity shared by the compiler graph and native
 * schedule evidence. A coalesce site is structural, not a text/name lookup. */
export const geometryValueControllerId=(occurrence:GeometryValueOccurrence,node:GeometryValueProgramNode,path:readonly string[]):string|undefined=>{
  const root=`geometry-value:${geometryValueOccurrenceKey(occurrence)}`;
  return node.kind==="if"||node.kind==="match"||node.kind==="coalesce" ? `${root}:controller:${JSON.stringify(path)}` : undefined;
};

export const geometryValueProgramDependencies = (
  entry: GeometryValueProgramEntry
): readonly GeometryValueProgramDependency[] => {
  const dependencies: GeometryValueProgramDependency[] = [];
  const scalar = (expression: TypedScalarExpression, guards: readonly TypedDependencyActivationGuard[],
    role: "construction-argument" | "control" = "construction-argument") => {
    dependencies.push({ kind: "scalar", expression, guards, role });
  };
  const target = (
    value: GeometryValueProgramPoint | GeometryValueProgramPath,
    guards: readonly TypedDependencyActivationGuard[]
  ) => {
    if (value.kind === "target") dependencies.push({ kind: "target", target: value.target, guards });
    else {
      scalar(value.x, guards);
      scalar(value.y, guards);
    }
  };
  const pathTarget = (value: GeometryValueProgramPath, guards: readonly TypedDependencyActivationGuard[]) => {
    dependencies.push({ kind: "target", target: value.target, guards });
  };
  const point = (value: GeometryValueProgramPoint, guards: readonly TypedDependencyActivationGuard[]) => target(value, guards);
  const points = (values: readonly GeometryValueProgramPoint[], guards: readonly TypedDependencyActivationGuard[]) => values.forEach((value) => point(value, guards));
  const paths = (values: readonly GeometryValueProgramPath[], guards: readonly TypedDependencyActivationGuard[]) => values.forEach((value) => pathTarget(value, guards));
  const collection = (
    value: Extract<GeometryInputTarget, { kind: "collectionValue" }> | undefined,
    guards: readonly TypedDependencyActivationGuard[]
  ) => {
    if (value) dependencies.push({ kind: "collection", target: value, guards });
  };
  const construction = (
    node: GeometryValueProgramNode,
    guards: readonly TypedDependencyActivationGuard[],
    path: readonly string[] = []
  ): void => {
    if (node.kind === "none") return;
    if (node.kind === "reference") {
      dependencies.push({ kind: "target", target: node.target, guards });
      return;
    }
    if (node.kind === "if") {
      scalar(node.condition, guards,"control");
      const selection = node.condition.kind === "booleanLiteral" ? node.condition.value : undefined;
      const controllerId = geometryValueControllerId(entry.occurrence,node,path)!;
      construction(node.thenBranch, [...guards, {
        controllerId,
        branch: "then",
        ...(selection === undefined
          ? { controllerExpression: node.condition }
          : { staticSelection: selection ? "selected" as const : "unselected" as const })
      }], [...path, "then"]);
      construction(node.elseBranch, [...guards, {
        controllerId,
        branch: "else",
        ...(selection === undefined
          ? { controllerExpression: node.condition }
          : { staticSelection: selection ? "unselected" as const : "selected" as const })
      }], [...path, "else"]);
      return;
    }
    if (node.kind === "match") {
      scalar(node.scrutinee, guards,"control");
      const selected = node.scrutinee.kind === "choiceLiteral" ? node.scrutinee.value : undefined;
      const controllerId = geometryValueControllerId(entry.occurrence,node,path)!;
      for (const arm of node.arms) construction(arm.expression, [...guards, {
        controllerId,
        branch: `match:${arm.label}`,
        ...(arm.label==="some"&&arm.binderId?{controllerBinderId:arm.binderId}:{}),
        ...(selected === undefined
          ? { controllerExpression: node.scrutinee }
          : { staticSelection: arm.label === selected ? "selected" as const : "unselected" as const })
      }], [...path, `match:${arm.label}`]);
      return;
    }
    if (node.kind === "coalesce") {
      construction(node.left, guards, [...path, "left"]);
      const controllerId = geometryValueControllerId(entry.occurrence,node,path)!;
      construction(node.right, [...guards, {
        controllerId,
        controllerKind: "geometry-value-coalesce",
        branch: "right"
      }], [...path, "right"]);
      return;
    }
    switch (node.kind) {
      case "coordinate": scalar(node.x, guards); scalar(node.y, guards); return;
      case "offsetPoint": point(node.from, guards); scalar(node.dx, guards); scalar(node.dy, guards); return;
      case "polarPoint": point(node.from, guards); scalar(node.angleDeg, guards); scalar(node.distance, guards); return;
      case "between": point(node.start, guards); point(node.end, guards); scalar(node.placement.value, guards); return;
      case "onLine": pathTarget(node.line, guards); scalar(node.placement.value, guards); return;
      case "intersection": pathTarget(node.line1, guards); pathTarget(node.line2, guards); scalar(node.index, guards); scalar(node.extensions, guards); return;
      case "commonTangent": pathTarget(node.first, guards); pathTarget(node.second, guards); scalar(node.tangentKind, guards); scalar(node.side, guards); return;
      case "tangentOffset": pathTarget(node.line, guards); point(node.base, guards); if (node.angleDeg) scalar(node.angleDeg, guards); if (node.curveSide) scalar(node.curveSide, guards); scalar(node.distance, guards); return;
      case "bezierExtremePoint": pathTarget(node.source, guards); scalar(node.segmentIndex, guards); scalar(node.direction, guards); return;
      case "bezierBulgePoint": pathTarget(node.source, guards); scalar(node.segmentIndex, guards); return;
      case "segment": point(node.start, guards); point(node.end, guards); return;
      case "polarLine": point(node.start, guards); scalar(node.angleDeg, guards); scalar(node.length, guards); return;
      case "arc": point(node.center, guards); scalar(node.radius, guards); scalar(node.startAngleDeg, guards); scalar(node.endAngleDeg, guards); scalar(node.direction, guards); return;
      case "through": point(node.point1, guards); point(node.point2, guards); point(node.point3, guards); scalar(node.startAngleDeg, guards); scalar(node.endAngleDeg, guards); return;
      case "bezier":
        point(node.start, guards); point(node.end, guards); scalar(node.startAngleDeg, guards); scalar(node.startLength, guards); scalar(node.endAngleDeg, guards); scalar(node.endLength, guards);
        for (const intermediate of node.intermediates) { point(intermediate.point, guards); scalar(intermediate.angleDeg, guards); scalar(intermediate.incomingLength, guards); scalar(intermediate.outgoingLength, guards); }
        return;
      case "polyline": points(node.points, guards); collection(node.collection, guards); scalar(node.closed, guards); return;
      case "offsetPath": paths(node.sources, guards); collection(node.collection, guards); scalar(node.distance, guards); scalar(node.side, guards); scalar(node.closed, guards); scalar(node.suppressTrimWarnings, guards); return;
      case "extractInterval":
        pathTarget(node.source, guards);
        if (typeof node.left !== "string") point(node.left, guards);
        if (typeof node.right !== "string") point(node.right, guards);
        return;
      case "joinedPath": paths(node.paths, guards); collection(node.collection, guards); scalar(node.closed, guards); return;
      case "transformCopy":
        point(node.startPoint, guards);
        if (node.endPoint) point(node.endPoint, guards);
        scalar(node.scale, guards);
        scalar(node.angleDeg, guards);
        scalar(node.mirrorX, guards);
        paths([node.source], guards);
        return;
      case "mirrorCopy": point(node.axis1, guards); point(node.axis2, guards); paths(node.baseLines, guards); return;
    }
  };
  construction(entry.construction, []);
  return dependencies;
};

type TypedNumericBindingReference = {
  typed: TypedDependencyReferenceNode;
  source: CompiledNumericBinding["references"][number];
};

/**
 * Joins the typed scalar reference semantics to the compiler's authored
 * numeric occurrence metadata. The typed walker owns lazy activation, while
 * the compiled occurrence owns the statement-relative diagnostic span.
 *
 * A BindingId may occur more than once in one expression, so matching only by
 * BindingId would be ambiguous. The compiler emits both external lists in
 * source order; consume one source occurrence per typed occurrence and fail
 * closed if that invariant is ever broken. Canonical iteration references
 * are included in the external occurrence list and use the same mapping.
 */
const typedNumericBindingReferences = (
  source: CompiledNumericBinding
): readonly TypedNumericBindingReference[] => {
  if (!source.typedExpression) return [];
  const sourceReferencesByBindingId = new Map<BindingId, CompiledNumericBinding["references"][number][]>();
  for (const reference of source.references) {
    const references = sourceReferencesByBindingId.get(reference.bindingId);
    if (references) references.push(reference);
    else sourceReferencesByBindingId.set(reference.bindingId, [reference]);
  }
  const typedReferences = referencesIn(source.typedExpression)
    .filter((reference): reference is TypedDependencyReferenceNode =>
      reference.bindingId !== null
    );
  const result: TypedNumericBindingReference[] = [];
  for (const typed of typedReferences) {
    const references = sourceReferencesByBindingId.get(typed.bindingId!);
    const sourceReference = references?.shift();
    if (!sourceReference) {
      throw new Error(
        `typedDependencyGraph: numeric binding reference mapping mismatch for ${typed.bindingId}`
      );
    }
    result.push({ typed, source: sourceReference });
  }
  if ([...sourceReferencesByBindingId.values()].some((references) => references.length > 0)) {
    throw new Error("typedDependencyGraph: numeric binding reference mapping has unmatched source occurrences");
  }
  return result;
};

const stageEndpointId = (ownerId: ElementId, occurrenceIndex: string | undefined, stagePath: readonly string[]) =>
  `${ownerId}\u0000${occurrenceIndex ?? "*"}\u0000${stagePath.join(".") || "base"}`;

export const typedGeometryStageEndpointId = (ownerId:ElementId,stagePath:readonly string[]) =>
  `geometry-stage:${stageEndpointId(ownerId,undefined,stagePath)}`;

const recipeBranchKeys = (recipe: TransformationRecipe): readonly string[] => recipe.targets.map((target) =>
  `${target.ownerId}\u0000${target.stagePath.join(".")}`
);

const recipeBranchKey = (recipe: TransformationRecipe) => recipeBranchKeys(recipe).join("|");

const numericReferenceDependencies = (value: NumericValue): readonly TypedTransformationDependency[] => {
  if (typeof value === "object" && value !== null && value.kind === "expression" && value.resolvedReferences) {
    return value.resolvedReferences.map((reference) => ({
      ownerId: reference.elementId,
      stagePath: reference.stagePath
    }));
  }
  // Transformation recipes are compiled through dslCompiler, which attaches
  // the resolved reference sidecar while source names and stage symbols are
  // available. A graph must never recover semantic stage identity by parsing
  // the legacy expression string after that compiler boundary.
  return [];
};

const pointAnchorsIn = (value: unknown, result: PointAnchor[] = []): readonly PointAnchor[] => {
  if (!value || typeof value !== "object") return result;
  if (Array.isArray(value)) value.forEach(item => pointAnchorsIn(item, result));
  else if ("mode" in value && ["reference", "derived", "coordinate", "geometryValue"].includes(String(value.mode))) result.push(value as PointAnchor);
  else Object.values(value).forEach(item => pointAnchorsIn(item, result));
  return result;
};

const anchorDependencies = (anchor: PointAnchor): readonly TypedTransformationDependency[] => {
  if (anchor.mode === "reference") return [{ ownerId: anchor.pointId, stagePath: anchor.stagePath ?? ["final"] }];
  if (anchor.mode === "derived") {
    if (anchor.stagePath) return [{ ownerId: anchor.elementId, stagePath: anchor.stagePath }];
    const path = anchor.stagePath ?? anchor.pointKey.split(".");
    const property = path.pop();
    return property ? [{ ownerId: anchor.elementId, stagePath: path.length ? path : ["final"] }] : [];
  }
  if (anchor.mode === "coordinate") return [...numericReferenceDependencies(anchor.x), ...numericReferenceDependencies(anchor.y)];
  return [];
};

const operationDependencies = (operation: TransformationOperation): readonly TypedTransformationDependency[] => {
  switch (operation.kind) {
    case "edge": return [...numericReferenceDependencies(operation.intersectionIndex)];
    case "extend": return [...anchorDependencies(operation.point)];
    case "move": return [
      ...anchorDependencies(operation.startPoint),
      ...(operation.endPoint === undefined ? [] : anchorDependencies(operation.endPoint)),
      ...numericReferenceDependencies(operation.scale),
      ...numericReferenceDependencies(operation.angleDeg)
    ];
    case "mirrorMove": return [...anchorDependencies(operation.axisPoint1), ...anchorDependencies(operation.axisPoint2)];
    case "reverse": return [];
  }
};

const dedupe = <T>(values: readonly T[], key: (value: T) => string): T[] => {
  const seen = new Set<string>();
  return values.filter((value) => {
    const valueKey = key(value);
    if (seen.has(valueKey)) return false;
    seen.add(valueKey);
    return true;
  });
};

const targetDependency = (target: TransformationTargetSelector): TypedTransformationDependency => ({
  ownerId: target.ownerId,
  occurrenceIndex: target.occurrenceIndex,
  stagePath: target.stagePath
});

type StructuredGeometryDependency = { id: ElementId; requiredness: TypedDependencyRequiredness; stagePath?: readonly string[] };

type GeometryValueInputDependency = {
  occurrence: GeometryValueOccurrence;
  guards: readonly TypedDependencyActivationGuard[];
};

const geometryValueOccurrencesInInput = (
  input: GeometryInputTarget | readonly GeometryInputTarget[],
  nodesByValueId: ReadonlyMap<string, GeometryInputCollectionNode> = new Map()
): readonly GeometryValueInputDependency[] => {
  const dependencies: GeometryValueInputDependency[] = [];
  const activeCollectionIds = new Set<string>();
  const visitCollection = (node: GeometryInputCollectionNode, guards: readonly TypedDependencyActivationGuard[]): void => {
    if (node.kind === "leaf") node.targets.forEach((target) => visitTarget(target, guards));
    else if (node.kind === "carryReference") {
      if (activeCollectionIds.has(node.collectionValueId)) return;
      const sourceNode = nodesByValueId.get(node.collectionValueId);
      if (sourceNode) {
        activeCollectionIds.add(node.collectionValueId);
        visitCollection(sourceNode, guards);
        activeCollectionIds.delete(node.collectionValueId);
      }
    }
    else if (node.kind === "if") {
      const selection = node.condition.kind === "booleanLiteral" ? node.condition.value : undefined;
      const controllerId = `geometry-input:if:${node.condition.span.start}`;
      visitCollection(node.thenBranch, [...guards, {
        controllerId,
        branch: "then",
        ...(selection === undefined
          ? { controllerExpression: node.condition }
          : { staticSelection: selection ? "selected" as const : "unselected" as const })
      }]);
      visitCollection(node.elseBranch, [...guards, {
        controllerId,
        branch: "else",
        ...(selection === undefined
          ? { controllerExpression: node.condition }
          : { staticSelection: selection ? "unselected" as const : "selected" as const })
      }]);
    } else if (node.kind === "match") {
      const selected = node.scrutinee.kind === "choiceLiteral" ? node.scrutinee.value : undefined;
      const controllerId = `geometry-input:match:${node.scrutinee.span.start}`;
      node.arms.forEach((arm) => visitCollection(arm.value, [...guards, {
        controllerId,
        branch: `match:${arm.label}`,
        ...(selected === undefined
          ? { controllerExpression: node.scrutinee }
          : { staticSelection: arm.label === selected ? "selected" as const : "unselected" as const })
      }]));
    } else if (node.kind === "coalesce") {
      visitCollection(node.leftBranch, guards);
      visitCollection(node.rightBranch, guards);
    }
  };
  const visitTarget = (target: GeometryInputTarget, guards: readonly TypedDependencyActivationGuard[]): void => {
    if (target.kind === "geometryValue") dependencies.push({ occurrence: target.occurrence, guards });
    else if (target.kind === "geometryValueMap") {
      visitTarget(target.source as GeometryInputTarget, guards);
    } else if (target.kind === "collectionValue") visitCollection(target.value, guards);
    else if (target.kind === "collectionIndex") {
      target.members.forEach((member) => visitTarget(member, guards));
      if (target.value) visitCollection(target.value, guards);
    }
  };
  if (Array.isArray(input)) input.forEach((target) => visitTarget(target, []));
  else visitTarget(input as GeometryInputTarget, []);
  return dependencies;
};

type GeometryInputTargetDependency = {
  target: GeometryInputTarget;
  guards: readonly TypedDependencyActivationGuard[];
  ordinal?: number;
};

const geometryInputTargetsInCollectionNode = (
  node: GeometryInputCollectionNode,
  selectedIndex?: number,
  nodesByValueId: ReadonlyMap<string, GeometryInputCollectionNode> = new Map(),
  visitMap?: (
    node: Extract<GeometryInputCollectionNode, { kind: "geometryValueMap" }>,
    guards: readonly TypedDependencyActivationGuard[]
  ) => void,
  visitController?:(expression:TypedScalarExpression,ancestorGuards:readonly TypedDependencyActivationGuard[])=>void,
  visitCarry?:(valueId:string,guards:readonly TypedDependencyActivationGuard[],index?:number)=>void
): readonly GeometryInputTargetDependency[] => {
  const dependencies: GeometryInputTargetDependency[] = [];
  const activeValues = new Set<string>();
  type GuardPath=readonly TypedDependencyActivationGuard[];
  type PresencePaths={present:readonly GuardPath[];absent:readonly GuardPath[]};
  const merge=(paths:readonly PresencePaths[]):PresencePaths=>({
    present:paths.flatMap(path=>path.present),absent:paths.flatMap(path=>path.absent)
  });
  // An unresolved carry has a runtime collection identity. Use the same
  // optional-length presence test as an authored optional collection match
  // instead of assuming absence (or eagerly demanding the fallback).
  const runtimePresence=(valueId:string,guards:GuardPath):PresencePaths=>{
    const span={start:0,end:0};
    const expression:TypedScalarExpression={kind:"optionalMember",span,receiverSpan:span,operatorSpan:span,
      memberSpan:span,member:"length",type:{kind:"optional",valueType:{kind:"number"}},
      target:{kind:"collectionLength",collectionValueId:valueId,collectionLength:null,targetSourceOrder:-1}};
    visitController?.(expression,guards);
    const controllerId=`geometry-input:presence:${valueId}`;
    return {present:[[...guards,{controllerId,branch:"match:some",controllerExpression:expression}]],
      absent:[[...guards,{controllerId,branch:"match:none",controllerExpression:expression}]]};
  };
  const visitSource=(valueId:string,guards:GuardPath,index?:number):PresencePaths=>{
    const source=nodesByValueId.get(valueId);
    if(!source||activeValues.has(valueId))return runtimePresence(valueId,guards);
    activeValues.add(valueId);
    try{return visit(source,guards,index);}finally{activeValues.delete(valueId);}
  };
  const visit = (
    current: GeometryInputCollectionNode,
    guards: GuardPath,
    index?: number
  ): PresencePaths => {
    if (current.kind === "none") return {present:[],absent:[guards]};
    if (current.kind === "leaf") {
      const targets = index === undefined ? current.targets : [current.targets[index]].filter((target) => target !== undefined);
      targets.forEach((target, ordinal) => dependencies.push({ target, guards, ordinal: index ?? ordinal }));
      // Empty collection or an absent ordinal does not make the collection
      // itself absent: coalesce never substitutes a different member.
      return {present:[guards],absent:[]};
    }
    if (current.kind === "carryReference") {visitCarry?.(current.collectionValueId,guards,index);return visitSource(current.collectionValueId,guards,index);}
    if (current.kind === "geometryValueMap") {
      const paths=current.source.kind==="node"?visit(current.source.node,guards,index):
        current.source.kind==="value"?visitSource(current.source.valueId,guards,index):{present:[guards],absent:[]};
      for(const path of paths.present)visitMap?.(current,path);
      return paths;
    }
    if (current.kind === "capturedMatch") throw new Error("Runtime collection scope cannot enter compiler dependency graph");
    if (current.kind === "if") {
      visitController?.(current.condition,guards);
      const selection = current.condition.kind === "booleanLiteral" ? current.condition.value : undefined;
      const controllerId = `geometry-input:if:${current.condition.span.start}`;
      return merge([visit(current.thenBranch, [...guards, {
        controllerId,
        branch: "then",
        ...(selection === undefined
          ? { controllerExpression: current.condition }
          : { staticSelection: selection ? "selected" as const : "unselected" as const })
      }], index),visit(current.elseBranch, [...guards, {
        controllerId,
        branch: "else",
        ...(selection === undefined
          ? { controllerExpression: current.condition }
          : { staticSelection: selection ? "unselected" as const : "selected" as const })
      }], index)]);
    }
    if (current.kind === "match") {
      visitController?.(current.scrutinee,guards);
      const selected = current.scrutinee.kind === "choiceLiteral" ? current.scrutinee.value : undefined;
      const controllerId = `geometry-input:match:${current.scrutinee.span.start}`;
      return merge(current.arms.map((arm) => visit(arm.value, [...guards, {
        controllerId,
        branch: `match:${arm.label}`,
        ...(selected === undefined
          ? { controllerExpression: current.scrutinee }
          : { staticSelection: arm.label === selected ? "selected" as const : "unselected" as const })
      }], index)));
    }
    const left=visit(current.leftBranch,guards,index);
    // Every right-hand candidate inherits the exact path on which the left
    // collection is absent. This single recursive traversal also handles
    // nested coalesce, if, match, empty and mapped collection producers.
    const right=merge((left.absent.length?left.absent:[[...guards,{
      controllerId:"geometry-input:coalesce:present",branch:"right",staticSelection:"unselected" as const
    }]]).map(path=>visit(current.rightBranch,path,index)));
    return {present:[...left.present,...right.present],absent:right.absent};
  };
  visit(node, [], selectedIndex);
  return dependencies;
};

/** Collection snapshots retain occurrence identities. Their eager source
 * producers must be released by the authored execution clock rather than a
 * topological rank perturbed by a subsequent completed-carry read. */
export const geometryCollectionCarryReleaseOccurrenceKeys=(
  plans: BindingVersionGraph["immutableForGroups"],nodes:ReadonlyMap<string,GeometryInputCollectionNode>
):ReadonlySet<string>=>{
  const keys=new Set<string>();
  for(const plan of plans?.values()??[])for(const carry of plan.geometryCollectionCarries??[]){
    for(const source of [carry.initializer,carry.next]){
      const node=source.kind==="node"?source.node:nodes.get(source.valueId);
      if(!node)continue;
      for(const {target} of geometryInputTargetsInCollectionNode(node,undefined,nodes)){
        if(target.kind==="geometryValue")keys.add(geometryValueOccurrenceKey(target.occurrence));
      }
    }
  }
  return keys;
};


type GeometryReferenceRead = {
  target: ScalarExpressionResolvedGeometryTarget | null;
  kind: "measurement" | "presence";
  guards: readonly TypedDependencyActivationGuard[];
};

// Keep the resolved operand identity and the selected scalar-expression path
// together. Geometry prerequisites obey the same lazy activation as scalar reads.
const geometryReferenceReadsIn = (expression: TypedScalarExpression, retainedLogical=false, collections?: ReadonlyMap<string, ScalarProgramCollection>,
  loopMemberRead?:(node:Extract<TypedScalarExpression,{kind:"loopMember"}>|Extract<ScalarExpressionResolvedGeometryTarget,{kind:"loopMemberGeometry"}>,guards:readonly TypedDependencyActivationGuard[])=>void
): GeometryReferenceRead[] => {
  const result: GeometryReferenceRead[] = [];
  const visit = (node: TypedScalarExpression, guards: readonly TypedDependencyActivationGuard[] = [],loopGuards=guards): void => {
    const descend=(child:TypedScalarExpression,guard?:TypedDependencyActivationGuard)=>visit(child,guard?[...guards,guard]:guards,guard?[...loopGuards,guard]:loopGuards);
    if(node.kind==="loopMember"){loopMemberRead?.(node,loopGuards);if(node.index)descend(node.index);}
    else if (node.kind === "unary") descend(node.operand);
    else if (node.kind === "binary") {
      descend(node.left);
      if (node.operator === "??") {
        const rightSelection = node.left.kind === "noneLiteral" ? "selected" :
          node.left.kind === "numberLiteral" || node.left.kind === "stringLiteral" || node.left.kind === "booleanLiteral" || node.left.kind === "choiceLiteral" ? "unselected" : undefined;
        descend(node.right, {
          controllerId: `scalar:${node.span.start}`,
          branch: "right",
          ...(rightSelection ? { staticSelection: rightSelection } : { controllerExpression: node.left })
        });
      } else {
        const loopGuard=logicalRhsGuard(node),guard=retainedLogical?loopGuard:undefined;
        visit(node.right,guard?[...guards,guard]:guards,loopGuard?[...loopGuards,loopGuard]:loopGuards);
      }
    } else if (node.kind === "group") descend(node.expression);
    else if (node.kind === "collectionIndex") {
      if (node.collectionSelection) descend(node.collectionSelection.index);
      descend(node.index);
    }
    else if (node.kind === "geometryProperty") {
      const argument = node.geometryCollectionPropertyArgument;
      if (argument?.target?.kind === "geometryCollectionIndex") {
        result.push({ target: argument.target, kind: "measurement", guards });
        if (argument.target.index) descend(argument.target.index);
      }
    }
    else if (node.kind === "optionalMember" && node.target?.kind === "geometryPresence") {
      const target = node.target.target;
      result.push({ target, kind: "presence", guards });
      if ((target.kind === "geometryCollectionIndex" || target.kind === "forGroupOccurrence") && target.index) descend(target.index);
    }
    else if (node.kind === "call") {
      node.args.forEach((argument) => {
        if (argument.kind === "scalar") descend(argument.expression);
        else {
          result.push({ target: argument.target, kind: "measurement", guards });
          const target = argument.target;
          if(target?.kind==="loopMemberGeometry")loopMemberRead?.(target,loopGuards);
          if ((target?.kind === "geometryCollectionIndex" || target?.kind === "forGroupOccurrence" || target?.kind==="loopMemberGeometry") && target.index) descend(target.index);
        }
      });
    }
    else if (node.kind === "valueIf") {
      descend(node.condition);
      const selection = node.condition.kind === "booleanLiteral" ? node.condition.value : undefined;
      descend(node.thenBranch, {
        controllerId: `scalar:${node.span.start}`,
        branch: "then",
        ...(selection === undefined ? { controllerExpression: node.condition } : { staticSelection: selection ? "selected" : "unselected" })
      });
      descend(node.elseBranch, {
        controllerId: `scalar:${node.span.start}`,
        branch: "else",
        ...(selection === undefined ? { controllerExpression: node.condition } : { staticSelection: selection ? "unselected" : "selected" })
      });
    } else if (node.kind === "valueMatch") {
      descend(node.scrutinee);
      node.arms.forEach((arm) => descend(arm.expression, scalarMatchArmGuard(node, arm)));
    }
  };
  visit(expression);
  if (collections) referencesInSelectedCollections(expression, collections, false, (member, activation, carrier) => {
    if (carrier === "record-map") visit(member, activation?.guards ?? []);
  });
  return result;
};

/** Materialize only the canonical field reads that a Record-map activation
 * controller needs outside its local binder frame. Field bodies remain lazy
 * and ordinary member reads continue through the same map binder. */
export const recordMapGuardFieldProjections = (
  map: Extract<ScalarProgramCollection, {kind:"recordMap"}>
): readonly Extract<ScalarProgramCollection, {kind:"recordField"}>[] => {
  if (!map.binderFields.length) return [];
  const guardBindings = new Set<BindingId>();
  const record = (guards: readonly TypedDependencyActivationGuard[] = []) => {
    for (const guard of guards) if (guard.controllerExpression) {
      for (const reference of referencesIn(guard.controllerExpression)) if (reference.bindingId) guardBindings.add(reference.bindingId);
    }
  };
  for (const field of map.fields) {
    for (const reference of referencesIn(field.body)) record(reference.activation?.guards);
    for (const reference of geometryPropertiesIn(field.body)) record(reference.activation?.guards);
    for (const reference of geometryReferenceReadsIn(field.body)) record(reference.guards);
  }
  return map.binderFields.filter(binder => guardBindings.has(binder.bindingId)).map(binder => ({
    kind: "recordField", valueId: recordFieldCollectionValueIdFor(map.sourceValueId, binder, binder.fieldPath),
    sourceValueId: map.sourceValueId, field: { recordStatementId: binder.recordStatementId, fieldIndex: binder.fieldIndex,
      type: binder.type, ...(binder.fieldPath ? { fieldPath: binder.fieldPath } : {}) }, sourceOrder: map.sourceOrder
  }));
};


/** Root recipe plans currently schedule concrete, eager geometry stages. A
 * guarded or non-drawable measurement cannot use that binding path. */
export const eagerRecipeMeasurementDependencies = (expression: TypedScalarExpression) => {
  const dependencies: { ownerId: ElementId; stagePath: readonly string[] }[] = [];
  for (const { target, guards, kind } of geometryReferenceReadsIn(expression)) {
    if (kind !== "measurement") return undefined;
    if (guards.length || !target || (target.kind && target.kind !== "drawable") || !target.stagePath?.length) return undefined;
    dependencies.push({ ownerId: target.statementId, stagePath: target.stagePath });
  }
  return dependencies;
};

/** Module recipe admission is restricted to a direct eager pathDistance call.
 * The materializer proves that its resolved drawable operands belong to the
 * exact instance; the graph consumes the same existing stage-dependency walk. */
export const eagerDirectPathDistanceRecipeDependencies = (expression: TypedScalarExpression) => {
  if (expression.kind !== "call" || expression.target?.kind !== "builtin" ||
      expression.target.name !== "pathDistance" || expression.args.length !== 3) return undefined;
  const dependencies = eagerRecipeMeasurementDependencies(expression);
  return dependencies?.length === 3 ? dependencies : undefined;
};

const collectStructuredGeometryDependencies = (
  value: unknown,
  result: StructuredGeometryDependency[],
  requiredness: TypedDependencyRequiredness = "required"
): void => {
  if (!value || typeof value !== "object") return;
  if (Array.isArray(value)) {
    value.forEach((item) => collectStructuredGeometryDependencies(item, result, requiredness));
    return;
  }
  const target = value as {
    kind?: string;
    stagePath?: readonly string[];
    elementId?: unknown;
    templateElementId?: unknown;
    source?: unknown;
    value?: unknown;
    members?: unknown;
    thenBranch?: unknown;
    elseBranch?: unknown;
    arms?: unknown;
    leftBranch?: unknown;
    rightBranch?: unknown;
  };
  if (typeof target.elementId === "string") result.push({ id: target.elementId, requiredness, ...(target.stagePath ? { stagePath: target.stagePath } : {}) });
  if (typeof target.templateElementId === "string") result.push({ id: target.templateElementId, requiredness, ...(target.stagePath ? { stagePath: target.stagePath } : {}) });
  if (target.kind === "geometryValueMap" && target.source) collectStructuredGeometryDependencies(target.source, result, requiredness);
  if (target.kind === "collectionValue" || target.kind === "collectionIndex") collectStructuredGeometryDependencies(target.value, result, requiredness);
  if (target.members) collectStructuredGeometryDependencies(target.members, result, requiredness);
  if (target.kind === "if") {
    collectStructuredGeometryDependencies(target.thenBranch, result, "conditional");
    collectStructuredGeometryDependencies(target.elseBranch, result, "conditional");
  }
  if (target.kind === "match") collectStructuredGeometryDependencies(target.arms, result, "conditional");
  if (target.kind === "coalesce") {
    collectStructuredGeometryDependencies(target.leftBranch, result, requiredness);
    collectStructuredGeometryDependencies(target.rightBranch, result, "conditional");
  }
};

export const typedDependencyEdgeIsActive = (
  edge: TypedDependencyEdge,
  branchSelections: TypedDependencyBranchSelection
): boolean => {
  if (edge.requiredness !== "conditional") return true;
  // Some structured geometry products are conditional without exposing a
  // scalar controller AST at this owner boundary. Preserve their established
  // readiness behavior; only compiler-resolved activation facts are filtered.
  if (!edge.activation) return true;
  return edge.activation.guards.every((guard) => {
    if (guard.staticSelection === "selected") return true;
    if (guard.staticSelection === "unselected") return false;
    return branchSelections.get(guard.controllerId) === guard.branch;
  });
};

/** Shared reverse-index traversal. Edge activation is an explicit
 * consumer policy: inspection can skip unavailable branches; edit-impact
 * proof refuses unresolved dependencies instead of treating them as absent. */
const walkTypedDependencyEdges=(
  index:TypedDependencyGraph["directByEndpointId"],
  target:(edge:TypedDependencyEdge)=>TypedDependencyEndpoint,
  seeds:readonly string[],
  decide:(edge:TypedDependencyEdge)=>"follow"|"skip"|"reject"
):{status:"reached";endpointIds:ReadonlySet<string>;reached:readonly TypedDependencyEndpoint[]}|
  {status:"unproved-edge";edge:TypedDependencyEdge}=>{
  const queue=[...seeds], endpointIds=new Set(queue),reached:TypedDependencyEndpoint[]=[];
  for(let i=0;i<queue.length;i++){
    for(const edge of index.get(queue[i]!)??[]){
      const decision=decide(edge);
      if(decision==="reject")return {status:"unproved-edge",edge};
      if(decision==="skip")continue;
      const endpoint=target(edge),key=endpointId(endpoint);
      if(endpointIds.has(key))continue;
      endpointIds.add(key);queue.push(key);reached.push(endpoint);
    }
  }
  return {status:"reached",endpointIds,reached};
};

export const walkTypedDependencyDependents=(
  graph:TypedDependencyGraph,
  seeds:readonly string[],
  decide:(edge:TypedDependencyEdge)=>"follow"|"skip"|"reject"
)=>walkTypedDependencyEdges(graph.reverseByEndpointId,edge=>edge.from,seeds,decide);

/** Forward walk over the very same canonical dependency graph. It projects
 * an explicit demand; it does not resolve names or derive scheduling order. */
export const walkTypedDependencyPrerequisites=(
  graph:TypedDependencyGraph,
  seeds:readonly string[],
  decide:(edge:TypedDependencyEdge)=>"follow"|"skip"|"reject"
)=>walkTypedDependencyEdges(graph.directByEndpointId,edge=>edge.to,seeds,decide);

/** Value dependence is distinct from waiting for an ordinary foreign Module
 * to finish. The compiler explicitly tags aggregate snapshot-reader fences;
 * it retains separate concrete value-read edges, and removes the tag if a
 * scheduling edge coincides with a genuine read. Keep all actual value and
 * temporal relationships, and leave the full schedule graph intact. */
export const walkTypedValuePrerequisites=(
  graph:TypedDependencyGraph,seeds:readonly string[],
  decide:(edge:TypedDependencyEdge)=>"follow"|"skip"|"reject"
)=>walkTypedDependencyPrerequisites(graph,seeds,edge=>{
  const decision=decide(edge);
  return decision==="follow"&&edge.moduleCompletion==="snapshot-reader"?"skip":decision;
});

/** Canonical geometry stages that would carry a dependency back to an
 * authored drawable. Match the compiler's static cycle admission and index. */
export const typedGeometryStagesDependingOnOwners = (
  graph: TypedDependencyGraph,
  owners:{drawables:readonly ElementId[];values?:readonly string[]}
): ReadonlySet<string> => {
  const branches: TypedDependencyBranchSelection = new Map();
  const seeds=[...owners.drawables.map(id=>`element:${id}`),...owners.values?.map(id=>`geometry-value:${id}`)??[]];
  const walk=walkTypedDependencyDependents(graph,seeds,edge=>
    edge.reason||!typedDependencyEdgeIsActive(edge,branches)?"skip":"follow");
  return new Set(walk.status==="reached"?walk.reached.flatMap(endpoint=>endpoint.kind==="geometry-stage"?[endpoint.id]:[]):[]);
};

export const typedGeometryStagesDependingOnDrawables=(graph:TypedDependencyGraph,drawableIds:readonly ElementId[])=>
  typedGeometryStagesDependingOnOwners(graph,{drawables:drawableIds});

export const typedDependencyBindingHasActiveGeometryPrerequisite = (
  graph: TypedDependencyGraph,
  bindingId: BindingId,
  branchSelections: TypedDependencyBranchSelection
): boolean => (graph.directByEndpointId.get(`binding:${bindingId}`) ?? []).some((edge) =>
  typedDependencyEdgeIsActive(edge, branchSelections) &&
  (edge.to.kind === "geometry-value" || edge.to.kind === "geometry-stage" || edge.to.kind === "module-occurrence")
);

const activationPathMatches = (
  guards: readonly TypedDependencyActivationGuard[],
  prefix: readonly TypedDependencyActivationGuard[]
): boolean => guards.length === prefix.length && guards.every((guard, index) =>
  guard.controllerId === prefix[index]?.controllerId &&
  guard.branch === prefix[index]?.branch &&
  guard.controllerKind === prefix[index]?.controllerKind &&
  guard.staticSelection === prefix[index]?.staticSelection
);

const activationPathIsActive = (
  guards: readonly TypedDependencyActivationGuard[],
  branchSelections: TypedDependencyBranchSelection
): boolean => guards.every((guard) => {
  if (guard.staticSelection === "selected") return true;
  if (guard.staticSelection === "unselected") return false;
  return branchSelections.get(guard.controllerId) === guard.branch;
});

export type TypedDependencyControllerCandidate = {
  controllerId: string;
  sourceEndpointId: string;
  kind: "scalar" | "geometry-value-coalesce";
  expression?: TypedScalarExpression;
  branches: readonly string[];
  prerequisiteEndpointIds: readonly string[];
  lexicalGuards?: readonly TypedDependencyActivationGuard[];
};

/**
 * Returns only controllers whose enclosing guard path is active. Required
 * prerequisites are taken from the same compiler-owned edge source at the
 * path prefix preceding that controller, so a controller is not probed until
 * its scalar/geometry inputs are ready.
 */
export const typedDependencyControllerCandidates = (
  graph: TypedDependencyGraph,
  branchSelections: TypedDependencyBranchSelection,
  allowsPrerequisite: (edge:TypedDependencyEdge)=>boolean = ()=>true
): readonly TypedDependencyControllerCandidate[] => {
  const candidates = new Map<string, {
    sourceEndpointId: string;
    kind: "scalar" | "geometry-value-coalesce";
    expression?: TypedScalarExpression;
    branches: Set<string>;
    prerequisites: Set<string>;
    lexicalGuards?: readonly TypedDependencyActivationGuard[];
  }>();
  const controllerPrerequisites = new Map<string, TypedDependencyEdge[]>();
  for (const edge of graph.edges) {
    const key = endpointId(edge.from);
    const list = controllerPrerequisites.get(key) ?? [];
    list.push(edge);
    controllerPrerequisites.set(key, list);
  }
  for (const edge of graph.edges) {
    const guards = edge.activation?.guards ?? [];
    guards.forEach((guard, guardIndex) => {
      const kind = guard.controllerKind ?? "scalar";
      if (!guard.controllerExpression && kind !== "geometry-value-coalesce") return;
      const prefix = guards.slice(0, guardIndex);
      if (!activationPathIsActive(prefix, branchSelections)) return;
      const candidate = candidates.get(guard.controllerId) ?? {
        sourceEndpointId: endpointId(edge.from),
        kind,
        ...(guard.controllerExpression ? { expression: guard.controllerExpression } : {}),
        branches: new Set<string>(),
        prerequisites: new Set<string>(),
        ...(prefix.some(item=>item.controllerBinderId) ? {lexicalGuards:prefix} : {})
      };
      // Module atomicity forwards the producer's activation onto downstream
      // consumers. Those consumers do not own the controller: adding their
      // prerequisites here would make selection wait for its own output (or
      // for the completed Module containing it).
      if (candidate.sourceEndpointId !== endpointId(edge.from)) return;
      candidate.branches.add(guard.branch);
      for (const prerequisite of controllerPrerequisites.get(endpointId(edge.from)) ?? []) {
        const prerequisiteGuards = prerequisite.activation?.guards ?? [];
        if (!activationPathMatches(prerequisiteGuards, prefix)) continue;
        if (!allowsPrerequisite(prerequisite)||!typedDependencyEdgeIsActive(prerequisite, branchSelections)) continue;
        candidate.prerequisites.add(endpointId(prerequisite.to));
      }
      candidates.set(guard.controllerId, candidate);
    });
  }
  return [...candidates.entries()].map(([controllerId, candidate]) => ({
    controllerId,
    sourceEndpointId: candidate.sourceEndpointId,
    kind: candidate.kind,
    ...(candidate.expression ? { expression: candidate.expression } : {}),
    branches: [...candidate.branches],
    prerequisiteEndpointIds: [...candidate.prerequisites],
    ...(candidate.lexicalGuards ? {lexicalGuards:candidate.lexicalGuards} : {})
  }));
};

/** Resolves the compiler-owned graph for one runtime branch selection. The
 * edge set remains the canonical graph; this only projects its already
 * resolved activation facts into readiness/cycle behavior. */
export const resolveTypedDependencyGraphOrder = (
  edges: readonly TypedDependencyEdge[],
  endpointById: ReadonlyMap<string, TypedDependencyEndpoint>,
  branchSelections: TypedDependencyBranchSelection = new Map()
): { evaluationOrder: readonly ElementId[]; dependencyOrder: readonly string[]; cycles: readonly TypedDependencyCycle[] } => {
  const dependenciesByNode = new Map<string, string[]>();
  for (const edge of edges) {
    if (!typedDependencyEdgeIsActive(edge, branchSelections)) continue;
    const dependencies = dependenciesByNode.get(endpointId(edge.from)) ?? [];
    if (!dependencies.includes(endpointId(edge.to))) dependencies.push(endpointId(edge.to));
    dependenciesByNode.set(endpointId(edge.from), dependencies);
  }
  const visitState = new Map<string, "visiting" | "visited">();
  const stack: string[] = [];
  const orderedEndpoints: string[] = [];
  const cycles: TypedDependencyCycle[] = [];
  const cycleKeys = new Set<string>();
  const visit = (nodeId: string): void => {
    if (visitState.get(nodeId) === "visited") return;
    if (visitState.get(nodeId) === "visiting") {
      const start = stack.indexOf(nodeId);
      const cycleIds = [...stack.slice(Math.max(0, start)), nodeId];
      const key = cycleIds.join("|");
      if (!cycleKeys.has(key)) {
        cycleKeys.add(key);
        const cycleEndpoints = cycleIds
          .map((id) => endpointById.get(id))
          .filter((endpoint): endpoint is TypedDependencyEndpoint => Boolean(endpoint));
        cycles.push({
          endpointIds: cycleIds,
          names: cycleEndpoints.map((endpoint) => endpoint.kind === "version" ? endpoint.id : endpoint.name),
          statementIndices: cycleEndpoints.map((endpoint) => endpoint.statementIndex)
        });
      }
      return;
    }
    visitState.set(nodeId, "visiting");
    stack.push(nodeId);
    for (const dependencyId of dependenciesByNode.get(nodeId) ?? []) visit(dependencyId);
    stack.pop();
    visitState.set(nodeId, "visited");
    orderedEndpoints.push(nodeId);
  };
  for (const nodeId of endpointById.keys()) visit(nodeId);
  const evaluationOrder = orderedEndpoints
    .map((id) => endpointById.get(id))
    .filter((endpoint): endpoint is Extract<TypedDependencyEndpoint, { kind: "element" }> => endpoint?.kind === "element")
    .map((endpoint) => endpoint.id);
  return { evaluationOrder, dependencyOrder: orderedEndpoints, cycles };
};

/** The same graph and selections used by runtime ordering, except an
 * unresolved controller is still a possible feedback path. This traversal
 * never resolves a controller, reads the collection, or schedules a value. */
const conditionalFramePreparationEdges = (
  graph: TypedDependencyGraph,
  branchSelections: TypedDependencyBranchSelection,
  endpoints: ReadonlyMap<string,TypedDependencyEndpoint>
): readonly TypedDependencyEdge[] => {
  if(!graph.conditionalFramePreparations?.length)return [];
  const reverse=new Map<string,Set<string>>();
  const remember=(from:string,to:string)=>{
    const readers=reverse.get(to)??new Set<string>();
    readers.add(from);reverse.set(to,readers);
  };
  for(const edge of graph.edges){
    if(edge.requiredness==="conditional"&&edge.activation?.guards.some(guard=>
      guard.staticSelection==="unselected"||(guard.staticSelection!=="selected"&&
        branchSelections.has(guard.controllerId)&&branchSelections.get(guard.controllerId)!==guard.branch)))continue;
    remember(endpointId(edge.from),endpointId(edge.to));
  }
  const byOwner=new Map<ElementId,ConditionalFramePreparation[]>();
  for(const preparation of graph.conditionalFramePreparations){
    const list=byOwner.get(preparation.ownerElementId)??[];
    list.push(preparation);byOwner.set(preparation.ownerElementId,list);
  }
  const admitted:TypedDependencyEdge[]=[];
  for(const [ownerId, candidates] of byOwner){
    const fromId=`element:${ownerId}`,from=endpoints.get(fromId);
    if(from?.kind!=="element")continue;
    const pending=[fromId],readers=new Set<string>();
    while(pending.length){
      const current=pending.pop()!;
      if(readers.has(current))continue;
      readers.add(current);
      for(const dependent of reverse.get(current)??[])pending.push(dependent);
    }
    for(const candidate of candidates){
      const to=endpoints.get(candidate.producerEndpointId);
      if(to?.kind!=="geometry-value"||readers.has(candidate.producerEndpointId))continue;
      admitted.push({kind:"geometry",from,to,span:null,requiredness:"required"});
      // A safe edge from this owner cannot create a new reader of itself;
      // subsequent owners must see the already admitted scheduling edge.
      remember(fromId,candidate.producerEndpointId);
    }
  }
  return admitted;
};

export const resolveTypedDependencyGraphRuntime = (
  graph: TypedDependencyGraph,
  branchSelections: TypedDependencyBranchSelection
): { evaluationOrder: readonly ElementId[]; dependencyOrder: readonly string[]; cycles: readonly TypedDependencyCycle[] } => {
  const endpointById = new Map<string, TypedDependencyEndpoint>();
  for (const edge of graph.edges) {
    endpointById.set(endpointId(edge.from), edge.from);
    endpointById.set(endpointId(edge.to), edge.to);
  }
  const preparations=conditionalFramePreparationEdges(graph,branchSelections,endpointById);
  return resolveTypedDependencyGraphOrder(preparations.length?[...graph.edges,...preparations]:graph.edges, endpointById, branchSelections);
};

/** Builds once during compilation; query consumers only read its adjacency maps. */
export const buildTypedDependencyGraph = ({
  elements,
  drawingModifiers,
  elementIdByStatementIndex,
  statementIdByStatementIndex,
  bindingAnalysis,
  bindingVersions,
  propertyBindings,
  materializedPropertyBindings,
  numericBindings,
  materializedNumericBindings,
  transformationNumericBindings,
  textTemplates,
  materializedTextTemplates,
  scalarProgram,
  geometryCollectionNodesByValueId,
  optionalGeometryIterationSources,
  geometryInputTargets,
  constructionInputConsumerElementIds,
  transformationRecipes,
  geometryValueProgram,
  moduleExportedGeometryValueStatementIds,
  moduleMaterialization,
  moduleBindingOwnerById,
  conditionalGroupConditions,
  materializedConditionalGroupConditions
}: TypedDependencyGraphInput): TypedDependencyGraph | undefined => {
  const elementsById = new Map(elements.map((element) => [element.id, element]));
  const disabledBindingIds = bindingAnalysis
    ? staticDisabledBindingIds(bindingAnalysis, elements, drawingModifiers)
    : new Set<BindingId>();
  const edges: TypedDependencyEdge[] = [];
  // Scope demand provenance to the same compiler traversal that emits edges.
  // Capture it on deferred edges before leaving the current selection.
  type DemandMetadata = Pick<TypedDependencyEdge, "demandIndexAlternatives" | "generatedOccurrenceDemands" | "temporalCarryDemand" | "moduleCarryDemandOnly" | "moduleConservativeSchedulingOwner">;
  const temporalEdges:TypedDependencyEdge[]=[];
  const temporalSeen=new Set<string>();
  let temporalCarryDemand=false;
  let moduleCarryDemandOnly=false;
  let moduleConservativeSchedulingOwner:ElementId|undefined;
  let demandRequirements: readonly ModuleDemandIndexRequirement[] = [];
  const withDemandRequirements = <T>(requirements:readonly ModuleDemandIndexRequirement[],run:()=>T):T=>{
    if(!requirements.length)return run();
    const previous=demandRequirements;
    demandRequirements=[...previous,...requirements];
    try{return run();}finally{demandRequirements=previous;}
  };
  const withDemandIndex=<T>(requirement:ModuleDemandIndexRequirement|undefined,run:()=>T):T=>
    withDemandRequirements(requirement?[requirement]:[],run);
  const demandMetadata = (): DemandMetadata => ({...(demandRequirements.length
    ? {demandIndexAlternatives:[demandRequirements]} : {}),...(temporalCarryDemand?{temporalCarryDemand:true as const}:{}),...(moduleCarryDemandOnly?{moduleCarryDemandOnly:true as const}:{}),...(moduleConservativeSchedulingOwner?{moduleConservativeSchedulingOwner}:{})});
  const indexSelector = (from: TypedDependencyEndpoint, valueId: string, length:number|null,expression: TypedScalarExpression | null | undefined, namespace?: string): ModuleDemandIndex | undefined =>
    expression ? {
      id: encodeIdentityTuple([endpointId(from),namespace??"",valueId,String(expression.span.start),String(expression.span.end)]),
      sourceEndpointId:endpointId(from),target:{kind:"collection",valueId,length},expression
    } : undefined;
  const generatedModuleScopeCache=new Map<ElementId,boolean>();
  const isGeneratedModuleScopedTemplate=(template:ElementId)=>{
    const cached=generatedModuleScopeCache.get(template);if(cached!==undefined)return cached;
    let current=elementsById.get(template),module=current?.type==="moduleInstance";
    const seen=new Set<ElementId>();
    while(current?.parentGroupId&&!seen.has(current.parentGroupId)){
      seen.add(current.parentGroupId);current=elementsById.get(current.parentGroupId);
      if(current?.type==="moduleInstance")module=true;
      else if(module&&current?.type==="forGroup"){generatedModuleScopeCache.set(template,true);return true;}
    }
    generatedModuleScopeCache.set(template,false);return false;
  };
  const retainedLogicalSource=(source:TypedDependencyEndpoint)=>{
    const owner=source.kind==="binding"?moduleBindingOwnerById?.get(source.id):source.kind==="version"?moduleBindingOwnerById?.get(source.bindingId):source.kind==="element"?source.id:undefined;
    return owner!==undefined&&isGeneratedModuleScopedTemplate(owner);
  };
  const retainedLogicalActivationByEdge=new Map<string,TypedDependencyActivation[]>();
  const retainedLogicalOrdinaryPath=new Set<string>();
  const registerLogicalActivation=(edge:TypedDependencyEdge,namespace:string|undefined,retained:TypedDependencyActivation|undefined)=>{
    if(!retained||!retainedLogicalSource(edge.from))return;
    const ordinary=edge.activation?scopeActivationToSource(edge.activation,edge.from,namespace):undefined;
    const scoped=scopeActivationToSource(retained,edge.from,namespace)!;
    const key=typedDependencyEdgeIdentity({...edge,activation:ordinary});
    if(JSON.stringify(scoped)===JSON.stringify(ordinary??{guards:[]}))retainedLogicalOrdinaryPath.add(key);
    else{
      const paths=retainedLogicalActivationByEdge.get(key)??[];
      if(!paths.some(path=>JSON.stringify(path)===JSON.stringify(scoped)))paths.push(scoped);
      retainedLogicalActivationByEdge.set(key,paths);
    }
  };
  const scalarReadIdentity=(reference:TypedDependencyReferenceNode)=>JSON.stringify([reference.span,reference.bindingId]);
  const generatedPropertyIdentity=(reference:TypedDependencyGeometryPropertyNode)=>JSON.stringify([reference.span,reference.elementId,reference.forGroupOccurrenceTemplateElementId,reference.forGroupOccurrenceIndex,reference.geometryValueOccurrence]);
  type LogicalProjection={bindings:Map<string,TypedDependencyActivation>;properties:Map<string,TypedDependencyActivation>;geometryReads:GeometryReferenceRead[]};
  const logicalProjectionCache=new WeakMap<TypedScalarExpression,LogicalProjection|undefined>();
  const logicalProjection=(expression:TypedScalarExpression):LogicalProjection|undefined=>{
    if(logicalProjectionCache.has(expression))return logicalProjectionCache.get(expression);
    const pending:unknown[]=[expression];let logical=false;
    while(pending.length&&!logical){
      const node=pending.pop();
      if(!node||typeof node!=="object")continue;
      if(Array.isArray(node)){pending.push(...node);continue;}
      const row=node as Record<string,unknown>;
      if(row.kind==="binary"&&(row.operator==="&&"||row.operator==="||")){logical=true;break;}
      pending.push(...Object.values(row).filter(value=>value&&typeof value==="object"));
    }
    if(!logical){logicalProjectionCache.set(expression,undefined);return undefined;}
    const result:LogicalProjection={
      bindings:new Map(referencesIn(expression,new Map(),false,true).map(reference=>[scalarReadIdentity(reference),reference.activation??{guards:[]} ])),
      properties:new Map(geometryPropertiesIn(expression,{retainedLogical:true}).map(reference=>[generatedPropertyIdentity(reference),reference.activation??{guards:[]} ])),
      geometryReads:geometryReferenceReadsIn(expression,true,scalarCollectionsById)
    };
    logicalProjectionCache.set(expression,result);return result;
  };
  const deferredStageEdges: Array<{
    kind: TypedDependencyKind;
    from: TypedDependencyEndpoint;
    ownerId: ElementId;
    stagePath: readonly string[];
    span: DslSpan | null;
    requiredness: TypedDependencyRequiredness;
    activation?: TypedDependencyActivation;
    occurrenceNamespace?: string;
    styleProperty?: string;
    targetSourceOrder?:number;
    retainedActivation?:TypedDependencyActivation;
  } & DemandMetadata> = [];
  // Indexed scalar property readers need the completed generation owner,
  // but not an independently evaluated template-stage edge.
  const deferredGenerationEdges: Array<{
    from:TypedDependencyEndpoint;ownerId:ElementId;requiredness:TypedDependencyRequiredness;
    activation?:TypedDependencyActivation;occurrenceNamespace?:string;targetSourceOrder?:number;retainedActivation?:TypedDependencyActivation;
  } & DemandMetadata> = [];
  const orderedGeneratedOccurrenceReads=new Map<string,OrderedGeneratedOccurrenceRead[]>();
  const loopMemberDemands:LoopMemberDemand[]=[];
  const loopMemberDemandKeys=new Set<string>();
  const loopMemberSourcePrerequisites:Array<{target:LoopMemberDemand["target"];index:TypedScalarExpression|null;guards:readonly TypedDependencyActivationGuard[];namespace?:string}>=[];
  const deferredGeometryValueEdges: Array<{
    kind?: "geometry-property";
    from: TypedDependencyEndpoint;
    occurrence: GeometryValueOccurrence;
    span: DslSpan | null;
    requiredness: TypedDependencyRequiredness;
    activation?: TypedDependencyActivation;
    occurrenceNamespace?: string;
  } & DemandMetadata> = [];
  const seen = new Map<string, number>();
  const add = (edge: TypedDependencyEdge, occurrenceNamespace?: string, activationIsScoped = false) => {
    if(demandRequirements.length||temporalCarryDemand||moduleCarryDemandOnly||moduleConservativeSchedulingOwner)edge = {...demandMetadata(),...edge};
    const carryTarget=(edge.to as TypedDependencyEndpoint&{carryBindingId?:string}).carryBindingId;
    if(carryTarget){
      const owner={...edge.to} as TypedDependencyEndpoint&{carryBindingId?:string};delete owner.carryBindingId;
      // Preserve the ordinary loop-owner readiness edge, and supply the
      // exact binding read only to selective execution.
      add({...edge,to:{kind:"binding",id:carryTarget,name:carryTarget,statementIndex:owner.statementIndex,span:null},moduleCarryDemandOnly:true},occurrenceNamespace,activationIsScoped);
      edge={...edge,to:owner};
    }
    const scopedEdge = edge.activation && !activationIsScoped
      ? { ...edge, activation: scopeActivationToSource(edge.activation, edge.from, occurrenceNamespace) }
      : edge;
    const key=typedDependencyEdgeIdentity(scopedEdge);
    if(scopedEdge.temporalCarryDemand||scopedEdge.moduleCarryDemandOnly){
      // Preserve alternative occurrence selectors as distinct rows. Temporal
      // edges must not enter the ordinary graph's SCC or readiness census.
      const temporalKey=encodeIdentityTuple([key,JSON.stringify(scopedEdge.demandIndexAlternatives??[]),JSON.stringify(scopedEdge.generatedOccurrenceDemands??[])]);
      if(!temporalSeen.has(temporalKey)){temporalSeen.add(temporalKey);temporalEdges.push(scopedEdge);}
      return;
    }
    const existingIndex = seen.get(key);
    if (existingIndex !== undefined) {
      // A required path dominates a conditional path when both compiler
      // products describe the same dependency.
      const existing = edges[existingIndex]!;
      const requiredness = scopedEdge.requiredness === "required" && existing.requiredness === "conditional"
        ? "required" : existing.requiredness;
      const moduleCompletion = existing.moduleCompletion === scopedEdge.moduleCompletion
        ? existing.moduleCompletion : undefined;
      const moduleConservativeSchedulingOwner=existing.moduleConservativeSchedulingOwner===scopedEdge.moduleConservativeSchedulingOwner
        ?existing.moduleConservativeSchedulingOwner:undefined;
      const demandIndexAlternatives = existing.demandIndexAlternatives && scopedEdge.demandIndexAlternatives
        ? dedupe([...existing.demandIndexAlternatives,...scopedEdge.demandIndexAlternatives],alternative=>
            encodeIdentityTuple(alternative.flatMap(({selector,ordinal,afterGuardCount})=>[selector.id,String(ordinal),String(afterGuardCount)]))) : undefined;
      const generatedSelectionStage=existing.generatedSelectionStage===scopedEdge.generatedSelectionStage
        ?existing.generatedSelectionStage:undefined;
      const generatedOccurrenceDemands = scopedEdge.generatedOccurrenceDemands
        ? dedupe([...(existing.generatedOccurrenceDemands??[]),...scopedEdge.generatedOccurrenceDemands],request=>
            encodeIdentityTuple([request.templateElementId,...request.stagePath,request.loopMemberBinderId??"",String(request.singletonLoopMember??false),String(request.index.span.start),
              String(request.index.span.end),...(request.requirements??[]).flatMap(({selector,ordinal})=>[selector.id,String(ordinal)])]))
        : existing.generatedOccurrenceDemands;
      if (requiredness !== existing.requiredness || moduleCompletion !== existing.moduleCompletion || moduleConservativeSchedulingOwner!==existing.moduleConservativeSchedulingOwner ||
          existing.demandIndexAlternatives!==demandIndexAlternatives || scopedEdge.generatedOccurrenceDemands||existing.generatedSelectionStage!==generatedSelectionStage) {
        const replacement = { ...existing, requiredness };
        if(demandIndexAlternatives)replacement.demandIndexAlternatives=demandIndexAlternatives;
        else delete replacement.demandIndexAlternatives;
        if(generatedOccurrenceDemands?.length)replacement.generatedOccurrenceDemands=generatedOccurrenceDemands;
        if(generatedSelectionStage===undefined)delete replacement.generatedSelectionStage;
        if (moduleCompletion === undefined) delete replacement.moduleCompletion;
        if(moduleConservativeSchedulingOwner===undefined)delete replacement.moduleConservativeSchedulingOwner;
        edges[existingIndex] = replacement;
      }
      return;
    }
    seen.set(key, edges.length);
    edges.push(scopedEdge);
  };
  const scalarCollectionsById = new Map((scalarProgram?.collectionValues ?? []).map(value => [value.valueId, value]));
  const reasonFor = (bindingId: BindingId): TypedDependencyReason | undefined => {
    if (!bindingAnalysis) return undefined;
    const entry = bindingAnalysis.entriesById.get(bindingId);
    if (entry?.status.kind === "invalid" || entry?.programEligibility.kind === "ineligible") return "invalid";
    return disabledBindingIds.has(bindingId) ? "disabled" : undefined;
  };

  const elementStatementIndex = new Map<ElementId, number>();
  for (const [statementIndex, elementId] of elementIdByStatementIndex) elementStatementIndex.set(elementId, statementIndex);
  // An ordinary property read of a generated sibling is represented by
  // its template identity, not elementId. Its result/stage edge must survive
  // when the same typed expression also reads an independent authored slot.
  const sameFrameGeometryPropertyOwner = (reference: TypedDependencyGeometryPropertyNode) =>
    !reference.forGroupInputBindingId && !reference.forGroupOccurrenceIndex
      ? reference.forGroupOccurrenceTemplateElementId
      : undefined;

  const addIndexedInputOwnerDependency = (
    from: TypedDependencyEndpoint,
    reference: TypedDependencyGeometryPropertyNode,
    namespace?: string
  ): boolean => {
    if (!reference.forGroupInputBindingId || !reference.forGroupOccurrenceTemplateElementId) return false;
    let ownerId: ElementId | undefined;
    let parent = elementsById.get(reference.forGroupOccurrenceTemplateElementId)?.parentGroupId;
    while (parent) {
      const container = elementsById.get(parent);
      if (container?.type === "forGroup") ownerId = parent;
      parent = container?.parentGroupId;
    }
    // An indexed read observes the completed outer expansion, not the
    // selected template's result geometry (which may be disabled).
    if (ownerId) add({
      kind: "geometry-property", from,
      to: elementEndpoint(elementsById, ownerId, elementStatementIndex.get(ownerId) ?? 0),
      span: reference.span, requiredness: reference.lazy ? "conditional" : "required",
      ...(reference.activation ? { activation: reference.activation } : {})
    }, namespace);
    return true;
  };

  const generatedReadOwnership=moduleMaterialization?staticGeneratedReadOwnership(elementsById,moduleMaterialization.instanceBaseGeometrySnapshots):null;
  const independentlyOwnedGeneratedRead=(from:TypedDependencyEndpoint,template:ElementId)=>{
    const producer=generatedReadOwnership?.producer(template);
    if(!producer)return false;
    const binding=from.kind==="binding"?from.id:from.kind==="version"?from.bindingId:undefined;
    if(binding&&bindingVersions?.versionIdsByBindingId.get(binding)?.some(id=>
       bindingVersions.versionsById.get(id)?.control.ownerChain.some(owner=>owner.kind==="forGroup")))return false;
    const owner=from.kind==="element"?generatedReadOwnership?.elementConsumerOwner(from.id):
      binding?generatedReadOwnership?.staticBindingOwner(moduleBindingOwnerById?.get(binding)):undefined;
    return owner!==undefined&&owner!==producer.instance;
  };
  const deferIndexedGeometryOwner = (from:TypedDependencyEndpoint,reference:TypedDependencyGeometryPropertyNode,namespace?:string,readerSourceOrder?:number,orderedDirectAuthority=false,retainedActivation?:TypedDependencyActivation):boolean=>{
    if(!reference.forGroupOccurrenceTemplateElementId||!reference.forGroupOccurrenceIndex)return false;
    // Scheduling an expansion is not authority to read a future occurrence.
    // Ordered scalar readers already carry the compiler's authored execution
    // positions; retain the existing unavailable-read semantics for them.
    const independent=independentlyOwnedGeneratedRead(from,reference.forGroupOccurrenceTemplateElementId);
    if(reference.targetSourceOrder===null||
      (readerSourceOrder!==undefined&&reference.targetSourceOrder>=readerSourceOrder&&!independent))return true;
    // A graph-scheduled independent Module read needs both the generation
    // owner and the exact selected template stage, not merely a loop edge.
    if(independent){
      deferredStageEdges.push({...demandMetadata(),kind:"geometry-property",from,
        ownerId:reference.forGroupOccurrenceTemplateElementId,stagePath:reference.stagePath??["final"],span:reference.span,
        generatedOccurrenceDemands:[{templateElementId:reference.forGroupOccurrenceTemplateElementId,
          stagePath:reference.stagePath??["final"],index:reference.forGroupOccurrenceIndex}],
        requiredness:reference.lazy?"conditional":"required",...(reference.activation?{activation:reference.activation}:{}),
        ...(namespace?{occurrenceNamespace:namespace}:{})});
      return true;
    }
    deferredGenerationEdges.push({...demandMetadata(),from,ownerId:reference.forGroupOccurrenceTemplateElementId,...(orderedDirectAuthority?{targetSourceOrder:reference.targetSourceOrder,retainedActivation}:{}),
      generatedOccurrenceDemands:[{templateElementId:reference.forGroupOccurrenceTemplateElementId,
        stagePath:reference.stagePath??["final"],index:reference.forGroupOccurrenceIndex}],
      requiredness:reference.lazy?"conditional":"required",...(reference.activation?{activation:reference.activation}:{}),
      ...(namespace?{occurrenceNamespace:namespace}:{})});
    return true;
  };

  // The binding-analysis graph is intentionally conservative for ordinary
  // readiness. Selective evaluation can instead follow the canonical typed
  // references when all authored reads of a target are guarded. Never infer
  // laziness from names or suppress a coincident unconditional typed read.
  const typedInitializerReferences = new Map<BindingId, Map<BindingId, boolean>>();
  for (const statement of scalarProgram?.statements ?? []) {
    const targets = typedInitializerReferences.get(statement.bindingId) ?? new Map<BindingId, boolean>();
    for (const reference of referencesIn(statement.declaration.initializer, scalarCollectionsById)) {
      if (!reference.bindingId) continue;
      const guarded = Boolean(reference.lazy && reference.activation?.guards.length);
      targets.set(reference.bindingId, (targets.get(reference.bindingId) ?? true) && guarded);
    }
    typedInitializerReferences.set(statement.bindingId, targets);
  }
  if (bindingAnalysis) for (const binding of bindingAnalysis.catalog.bindings) {
    if (binding.kind !== "typed") continue;
    const from = bindingEndpoint(bindingAnalysis, binding.id);
    for (const edge of bindingAnalysis.graph.edgesByFromBindingId.get(binding.id) ?? []) {
      const owner = typedInitializerReferences.get(binding.id)?.get(edge.toBindingId) === true
        ? moduleBindingOwnerById?.get(binding.id) : undefined;
      add({ kind: "initializer", from, to: bindingEndpoint(bindingAnalysis, edge.toBindingId), span: edge.reference.span, reason: reasonFor(edge.toBindingId), requiredness: "required",
        ...(owner ? { moduleConservativeSchedulingOwner:owner } : {}) });
    }
  }
  if (bindingAnalysis) for (const statement of scalarProgram?.statements ?? []) {
    const from = bindingEndpoint(bindingAnalysis, statement.bindingId);
    const logical=retainedLogicalSource(from)?logicalProjection(statement.declaration.initializer):undefined;
    const indexedIdentity=(reference:TypedDependencyGeometryPropertyNode)=>JSON.stringify([reference.span,reference.forGroupOccurrenceTemplateElementId,reference.forGroupOccurrenceIndex,reference.activation]);
    const directIndexed=new Set(geometryPropertiesIn(statement.declaration.initializer).filter(reference=>reference.forGroupOccurrenceIndex).map(indexedIdentity));
    for (const reference of geometryPropertiesIn(statement.declaration.initializer, { collections: scalarCollectionsById })) {
      if (addIndexedInputOwnerDependency(from, reference)||deferIndexedGeometryOwner(from,reference,undefined,statement.sourceOrder,directIndexed.has(indexedIdentity(reference)),logical?.properties.get(generatedPropertyIdentity(reference)))) continue;
      const requiredness = reference.lazy ? "conditional" : "required";
      const ownerId = reference.elementId ?? sameFrameGeometryPropertyOwner(reference);
      if (ownerId && reference.targetSourceOrder !== null) {
        deferredStageEdges.push({...demandMetadata(),
          kind: "geometry-property",
          from,
          ownerId,
          stagePath: reference.stagePath ?? ["final"],
          styleProperty: reference.property,
          retainedActivation:logical?.properties.get(generatedPropertyIdentity(reference)),
          span: reference.span,
          requiredness,
          ...(reference.activation ? { activation: reference.activation } : {})
        });
      } else if (reference.geometryValueOccurrence) {
        deferredGeometryValueEdges.push({...demandMetadata(),
          kind: "geometry-property",
          from,
          occurrence: reference.geometryValueOccurrence,
          span: reference.span,
          requiredness,
          ...(reference.activation ? { activation: reference.activation } : {})
        });
      }
    }
    // Binding-analysis intentionally keeps the unconditional graph small. The
    // canonical graph also retains conditional value-branch references so the
    // selected branch can be scheduled later by either evaluator.
    for (const reference of referencesIn(statement.declaration.initializer, scalarCollectionsById)) {
      if (!reference.bindingId || !bindingAnalysis.catalog.bindingsById.has(reference.bindingId)) continue;
      const edge:TypedDependencyEdge={ kind: "initializer", from, to: bindingEndpoint(bindingAnalysis, reference.bindingId), span: reference.span, reason: reasonFor(reference.bindingId), requiredness: reference.lazy ? "conditional" : "required", ...(reference.activation ? { activation: reference.activation } : {}) };
      registerLogicalActivation(edge,undefined,logical?.bindings.get(scalarReadIdentity(reference))??edge.activation??{guards:[]});add(edge);
    }
  }
  if (bindingAnalysis) for (const issue of bindingAnalysis.issues) {
    if (issue.origin.kind !== "reference") continue;
    const reference = issue.origin.reference;
    const from = bindingEndpoint(bindingAnalysis, issue.bindingId);
    const target = issue.code === "undefined-binding" || issue.code === "forward-binding-reference"
      ? { kind: "missing" as const, id: `${issue.code}:${issue.bindingId}:${reference.occurrenceIndex}`, name: reference.name, statementIndex: from.statementIndex }
      : bindingEndpoint(bindingAnalysis, issue.relatedBindingIds[0] ?? issue.bindingId);
    add({ kind: "initializer", from, to: target, span: issue.span, reason: issueReason(issue), requiredness: reference.lazy ? "conditional" : "required" });
  }

  // Root source slots and lowered Module slots share exact runtime owner
  // occurrences. A Module's lowered condition is not represented by its
  // definition's statement index in the caller document.
  const conditionOccurrences=new Map<ElementId,{elementId:ElementId;expression:TypedScalarExpression;namespace:string}>();
  for(const [key,expression] of conditionalGroupConditions??[]){
    const elementId=elementIdByStatementIndex.get(Number(key.slice(0,key.indexOf(":"))));
    if(elementId)conditionOccurrences.set(elementId,{elementId,expression,namespace:key});
  }
  for(const {elementId,expression} of materializedConditionalGroupConditions??[]){
    if(elementsById.has(elementId))conditionOccurrences.set(elementId,{elementId,expression,namespace:`${elementId}\0condition`});
  }

  // Persist every resolved drawable dependency in the same graph. This uses
  // the structured compiler products rather than searching arbitrary strings
  // against every element id (which made graph construction quadratic).
  const rootForGroupElementIdByStatementId = new Map<string, ElementId>();
  for (const [statementIndex, statementId] of statementIdByStatementIndex ?? []) {
    const elementId = elementIdByStatementIndex.get(statementIndex);
    if (elementId && elementsById.get(elementId)?.type === "forGroup") {
      rootForGroupElementIdByStatementId.set(statementId, elementId);
    }
  }
  const moduleForGroupExecutionStatementByOwnerStatementId = new Map<string, ModuleMaterialization["executionStatements"][number]>();
  for (const executionStatement of moduleMaterialization?.executionStatements ?? []) {
    if (executionStatement.type !== "forGroup" || executionStatement.instancePath.length === 0) continue;
    moduleForGroupExecutionStatementByOwnerStatementId.set(
      moduleOwnerIdFor(executionStatement.instancePath, executionStatement.sourceStatementId),
      executionStatement
    );
  }
  const scalarOwnedParameterKeysByElementId = new Map<ElementId, ReadonlySet<string>>();
  const typedScalarGeometryDependencyIdsByElementId = new Map<ElementId, Set<ElementId>>();
  const numericOccurrences = new Map<string, { elementId: ElementId; source: CompiledNumericBinding; namespace: string; materialized: boolean }>();
  for (const [key, source] of numericBindings ?? []) {
    const elementId = elementIdByStatementIndex.get(Number(key.slice(0, key.indexOf(":"))));
    if (elementId) numericOccurrences.set(`${elementId}\0${source.parameterKey}`, { elementId, source, namespace: key, materialized: false });
  }
  for (const { elementId, binding: source } of materializedNumericBindings ?? []) {
    if (elementsById.has(elementId)) {
      const occurrenceKey = `${elementId}\0${source.parameterKey}`;
      numericOccurrences.set(occurrenceKey, { elementId, source,
        namespace: numericOccurrences.get(occurrenceKey)?.namespace ?? occurrenceKey, materialized: true });
    }
  }
  const addTypedScalarGeometryDependenciesForElement = (elementId: ElementId, parameterKey: string, expression: TypedScalarExpression | undefined) => {
    if (!expression) return;
    const dependencyIds = typedScalarGeometryDependencyIdsByElementId.get(elementId) ?? new Set<ElementId>();
    for (const reference of geometryPropertiesIn(expression, { collections: scalarCollectionsById })) {
      if (reference.elementId) dependencyIds.add(reference.elementId);
    }
    for (const { target } of geometryReferenceReadsIn(expression,false,scalarCollectionsById)) {
      if (target?.kind === undefined || target?.kind === "drawable") {
        if (target) dependencyIds.add(target.statementId);
      } else if (target.kind === "forGroupOccurrence") dependencyIds.add(target.templateElementId);
    }
    if (dependencyIds.size > 0) {
      const owned = new Set(scalarOwnedParameterKeysByElementId.get(elementId) ?? []);
      owned.add(parameterKey);
      scalarOwnedParameterKeysByElementId.set(elementId, owned);
    }
    typedScalarGeometryDependencyIdsByElementId.set(elementId, dependencyIds);
  };
  const addTypedScalarGeometryDependencies = (key: string, expression: TypedScalarExpression | undefined) => {
    const separator = key.indexOf(":");
    if (separator < 0) return;
    const elementId = elementIdByStatementIndex.get(Number(key.slice(0, separator)));
    if (elementId) addTypedScalarGeometryDependenciesForElement(elementId, key.slice(separator + 1), expression);
  };
  for (const [key, source] of propertyBindings ?? []) {
    if (source.kind === "expression") addTypedScalarGeometryDependencies(key, source.expression);
  }
  const canonicalNumericSlotValuesByElementId = new Map<ElementId, Set<NumericValue>>();
  for (const { elementId, source } of numericOccurrences.values()) {
    addTypedScalarGeometryDependenciesForElement(elementId, source.parameterKey, source.typedExpression);
    if (source.typedExpression?.type?.kind !== "number") continue;
    const authoredGeometrySlot = source.expression.includes("#") &&
      geometryPropertiesIn(source.typedExpression).some(reference => reference.elementId !== undefined);
    if (!source.hasTypedNumericInputSlot && !authoredGeometrySlot) continue;
    const element = elementsById.get(elementId);
    if (!element) continue;
    const value = getParameterValue(element, source.parameterKey) as NumericValue | undefined;
    if (value === undefined || !isNumericExpression(value) || value.expression !== source.expression) continue;
    // The typed slot already proves its exact geometry dependency. The legacy
    // scan can mistake the receiver segment of One.Anchor#x for a dependency
    // on the entire Module instance. Skip only this matched raw slot.
    const ownedValues = canonicalNumericSlotValuesByElementId.get(elementId) ?? new Set<NumericValue>();
    ownedValues.add(value);
    canonicalNumericSlotValuesByElementId.set(elementId, ownedValues);
    const owned = new Set(scalarOwnedParameterKeysByElementId.get(elementId) ?? []);
    owned.add(source.parameterKey);
    scalarOwnedParameterKeysByElementId.set(elementId, owned);
  }
  for(const {elementId,expression} of conditionOccurrences.values())addTypedScalarGeometryDependenciesForElement(elementId,"condition",expression);
  for(const {elementId,parameterKey,source} of materializedPropertyBindings??[]){
    if(source.kind==="expression")addTypedScalarGeometryDependenciesForElement(elementId,parameterKey,source.expression);
  }
  for(const {elementId,template} of materializedTextTemplates??[]){
    for(const segment of template.segments)if(segment.kind==="hole"&&segment.holeKind!=="numeric")
      addTypedScalarGeometryDependenciesForElement(elementId,"text",segment.expression);
  }
  const textTemplatesByRuntimeElementId=new Map<ElementId,TextTemplateAst>();
  for(const [key,template] of textTemplates??[]){
    const id=elementIdByStatementIndex.get(Number(key.slice(0,key.indexOf(":"))));
    if(id)textTemplatesByRuntimeElementId.set(id,template);
  }
  for(const {elementId,template} of materializedTextTemplates??[])textTemplatesByRuntimeElementId.set(elementId,template);
  const directLineCollisionOwners=new Set<ElementId>();
  const directGeometryCarryReaders:Array<{from:TypedDependencyEndpoint;target:Extract<GeometryInputTarget,{kind:"geometryCarry"}>;namespace:string}>=[];
  const indexedGeometryInputReaders:Array<{from:TypedDependencyEndpoint;target:Extract<GeometryInputTarget,{kind:"collectionIndex"|"forGroupOccurrence"}>;namespace:string}>=[];
  const lineListCollections: {
    from: TypedDependencyEndpoint;
    target: Extract<GeometryInputTarget, { kind: "collectionValue" }>;
    occurrenceNamespace: string;
  }[] = [];
  for (const element of elements) {
    const from = elementEndpoint(elementsById, element.id, elementStatementIndex.get(element.id) ?? 0);
    // Lazy-branch activation can change the graph's topological order. A
    // descendant must still wait for every enclosing statement condition,
    // including across ordinary groups or Module materialization boundaries.
    const visitedOwners = new Set<ElementId>();
    let owner = element.parentGroupId ? elementsById.get(element.parentGroupId) : undefined;
    while (owner && !visitedOwners.has(owner.id)) {
      visitedOwners.add(owner.id);
      if (owner.type === "conditionalGroup") add({
        kind: "geometry",
        from,
        to: elementEndpoint(elementsById, owner.id, elementStatementIndex.get(owner.id) ?? 0),
        span: null,
        requiredness: "required"
      });
      owner = owner.parentGroupId ? elementsById.get(owner.parentGroupId) : undefined;
    }
    const typedScalarGeometryDependencyIds = typedScalarGeometryDependencyIdsByElementId.get(element.id) ?? new Set<ElementId>();
    const dependencies = new Map<ElementId, TypedDependencyRequiredness>((getDirectParentIds(element, {
      skipNumericValues: canonicalNumericSlotValuesByElementId.get(element.id),
      textTemplatesByElementId:textTemplatesByRuntimeElementId
    }) ?? []).filter((dependencyId) => !typedScalarGeometryDependencyIds.has(dependencyId)).map((dependencyId) => [dependencyId, "required"] as const));
    for (const anchor of pointAnchorsIn(element)) {
      if (anchor.mode === "geometryValue") deferredGeometryValueEdges.push({...demandMetadata(), from, occurrence: anchor.occurrence, span: null, requiredness: "required" });
      if ((anchor.mode === "reference" || anchor.mode === "derived") && anchor.stagePath) {
        for (const dependency of anchorDependencies(anchor)) {
          dependencies.delete(dependency.ownerId);
          deferredStageEdges.push({...demandMetadata(), kind: "geometry", from, ownerId: dependency.ownerId, stagePath: dependency.stagePath, span: null, requiredness: "required" });
        }
      }
    }
    const targetMap = geometryInputTargets?.get(element.id);
    if (targetMap) {
      const scalarOwnedParameterKeys = scalarOwnedParameterKeysByElementId.get(element.id) ?? new Set<string>();
      const structuredDependencies: StructuredGeometryDependency[] = [];
      for (const [parameterKey, target] of targetMap) {
        if (scalarOwnedParameterKeys.has(parameterKey)) continue;
        // Publish the additional caller/provider collision checkpoint only when
        // the exact materialized line source input actually demands it.
        if(element.type==="materializedLine"&&parameterKey==="source"&&"kind" in target&&target.kind==="drawable"&&
            target.geometryType==="line"&&target.stagePath?.length===1&&target.stagePath[0]?.startsWith("$recipe-prefix:"))
          directLineCollisionOwners.add(target.elementId);
        for(const input of Array.isArray(target)?target:[target])if(input.kind==="geometryCarry")
          directGeometryCarryReaders.push({from,target:input,namespace:`${element.id}:${parameterKey}`});
        // The compiler's indexed input is authoritative. Use the same typed
        // member/branch graph walk as scalar measurements rather than the
        // legacy whole-array dependency collector.
        if("kind" in target&&(target.kind==="collectionIndex"||(target.kind==="forGroupOccurrence"&&target.index))){
          indexedGeometryInputReaders.push({from,target,namespace:`${element.id}:${parameterKey}`});
          continue;
        }
        // The whole collection owns its guarded member dependencies, including
        // the exact stages of drawable members in each branch.
        if ((element.type === "joinedPath" || element.type === "offsetLine") &&
          "kind" in target && target.kind === "collectionValue") {
          lineListCollections.push({ from, target, occurrenceNamespace: `${element.id}:${parameterKey}` });
          continue;
        }
        collectStructuredGeometryDependencies(target, structuredDependencies);
        for (const dependency of geometryValueOccurrencesInInput(target, geometryCollectionNodesByValueId)) {
          deferredGeometryValueEdges.push({
            from,
            occurrence: dependency.occurrence,
            span: null,
            requiredness: dependency.guards.length ? "conditional" : "required",
            ...(dependency.guards.length ? { activation: { guards: dependency.guards } } : {}),
            occurrenceNamespace: `${element.id}:${parameterKey}`
          });
        }
      }
      for (const dependency of structuredDependencies) {
        if (dependency.stagePath) {
          dependencies.delete(dependency.id);
          deferredStageEdges.push({ kind: "geometry", from, ownerId: dependency.id, stagePath: dependency.stagePath, span: null, requiredness: dependency.requiredness });
          continue;
        }
        const existing = dependencies.get(dependency.id);
        dependencies.set(dependency.id, existing === "required" ? existing : dependency.requiredness);
      }
    }
    for (const [dependencyId, requiredness] of dependencies) {
      if (!elementsById.has(dependencyId) ||
          (dependencyId === element.id && !constructionInputConsumerElementIds?.has(element.id))) continue;
      deferredStageEdges.push({
        kind: "geometry",
        from,
        ownerId: dependencyId,
        stagePath: ["final"],
        span: null,
        requiredness
      });
    }
  }

  for (const snapshot of moduleMaterialization?.instanceBaseGeometrySnapshots ?? []) {
    const occurrence: TypedDependencyEndpoint = {
      kind: "module-occurrence",
      id: moduleOccurrenceDependencyId(snapshot.instanceId),
      name: snapshot.instanceId,
      statementIndex: elementStatementIndex.get(snapshot.instanceId) ?? 0
    };
    for (const descendantId of snapshot.descendantIds) {
      if (!elementsById.has(descendantId)) continue;
      add({
        kind: "geometry",
        from: occurrence,
        to: elementEndpoint(elementsById, descendantId, elementStatementIndex.get(descendantId) ?? 0),
        span: null,
        requiredness: "required",
        moduleCompletion: "snapshot-member"
      });
    }
    const instancePath = snapshot.instancePath ?? moduleMaterialization?.executionStatements.find((entry) =>
      entry.runtimeElementId === snapshot.instanceId
    )?.runtimeIdentity?.path ?? [];
    for (const entry of geometryValueProgram ?? []) {
      // Inline operands belong to the selected consumer, not to the Module's
      // eagerly completed snapshot (there may be no reached lexical frame).
      if (entry.inlineCaptureBindingIds !== undefined) continue;
      if (entry.occurrence.instancePath.length < instancePath.length ||
        !instancePath.every((part, index) => entry.occurrence.instancePath[index] === part)) continue;
      const geometryValue: TypedDependencyEndpoint = {
        kind: "geometry-value",
        id: geometryValueOccurrenceKey(entry.occurrence),
        name: entry.sourceStatementId,
        statementIndex: entry.sourceStatementIndex
      };
      add({
        kind: "geometry",
        from: occurrence,
        to: geometryValue,
        span: null,
        requiredness: "required",
        moduleCompletion: "snapshot-member"
      });
    }
  }

  if (bindingAnalysis) for (const [key, source] of propertyBindings ?? []) {
    const statementIndex = Number(key.slice(0, key.indexOf(":")));
    const elementId = elementIdByStatementIndex.get(statementIndex);
    if (!elementId) continue;
    const references = source.kind === "binding"
      ? [{ bindingId: source.bindingId, span: source.span, requiredness: "required" as const }]
      : source.kind === "expression"
        ? referencesIn(source.expression).flatMap((reference) => reference.bindingId ? [{
            bindingId: reference.bindingId,
            span: reference.span,
            requiredness: reference.lazy ? "conditional" as const : "required" as const,
            ...(reference.activation ? { activation: reference.activation } : {})
          }] : [])
        : [];
    for (const reference of references) {
      add({
        kind: "property-binding",
        from: elementEndpoint(elementsById, elementId, statementIndex),
        to: bindingEndpoint(bindingAnalysis, reference.bindingId),
        span: reference.span,
        reason: reasonFor(reference.bindingId),
        requiredness: reference.requiredness ?? "required",
        ...(reference.activation ? { activation: reference.activation } : {})
      }, key);
    }
    if (source.kind === "expression") for (const reference of geometryPropertiesIn(source.expression)) {
      if (!reference.elementId) continue;
      deferredStageEdges.push({...demandMetadata(),
        kind: "geometry-property",
        from: elementEndpoint(elementsById, elementId, statementIndex),
        ownerId: reference.elementId,
        stagePath: reference.stagePath ?? ["final"],
        styleProperty: reference.property,
        span: reference.span,
        requiredness: reference.lazy ? "conditional" : "required",
        ...(reference.activation ? { activation: reference.activation } : {}),
        occurrenceNamespace: key
      });
    }
  }
  const geometryCarryPropertyReads: GeometryCarryPropertyRead[] = [];
  if (bindingAnalysis) for (const { elementId, source, namespace: key, materialized } of numericOccurrences.values()) {
    const statementIndex = elementStatementIndex.get(elementId) ?? 0;
    // Module lowering has already projected field/property occurrences into
    // typed binding nodes. They need no legacy source-splice occurrence join;
    // the resolved typed nodes retain the original statement-relative spans.
    const logical=source.typedExpression&&isGeneratedModuleScopedTemplate(elementId)?logicalProjection(source.typedExpression):undefined;
    const references = source.typedExpression && materialized
      ? referencesIn(source.typedExpression, scalarCollectionsById).filter(reference => reference.bindingId !== null)
        .map(typed => ({ typed, source: { bindingId: typed.bindingId!, span: typed.span } }))
      : source.typedExpression
        ? typedNumericBindingReferences(source)
        : source.references.map((reference) => ({ typed: undefined, source: reference }));
    for (const reference of references) {
      const typed = reference.typed;
      const sourceReference = reference.source;
      const edge:TypedDependencyEdge={
        kind: "numeric-expression",
        from: elementEndpoint(elementsById, elementId, statementIndex),
        to: bindingEndpoint(bindingAnalysis, sourceReference.bindingId),
        span: sourceReference.span,
        reason: reasonFor(sourceReference.bindingId),
        requiredness: typed?.lazy ? "conditional" : "required",
        ...(typed?.activation ? { activation: typed.activation } : {})
      };
      registerLogicalActivation(edge,key,(typed?logical?.bindings.get(scalarReadIdentity(typed)):undefined)??edge.activation??{guards:[]});add(edge,key);
    }
    if (source.typedExpression) for (const reference of geometryPropertiesIn(source.typedExpression, { collections: scalarCollectionsById })) {
      if (reference.geometryCarryBindingId && reference.elementName) geometryCarryPropertyReads.push({
        elementId, parameterKey: source.parameterKey, start: reference.span.start, end: reference.span.end,
        bindingId: reference.geometryCarryBindingId, elementName: reference.elementName, property: reference.property,
        ...(reference.geometryCarryPointKey ? { pointKey: reference.geometryCarryPointKey } : {})
      });
      const reader=elementEndpoint(elementsById,elementId,statementIndex);
      if (addIndexedInputOwnerDependency(reader, reference, key)||deferIndexedGeometryOwner(reader,reference,key,undefined,true,logical?.properties.get(generatedPropertyIdentity(reference)))) continue;
      const ownerId = reference.elementId ?? sameFrameGeometryPropertyOwner(reference);
      if (ownerId) {
        deferredStageEdges.push({...demandMetadata(),
          kind: "geometry-property",
          from: elementEndpoint(elementsById, elementId, statementIndex),
          ownerId,
          stagePath: reference.stagePath ?? ["final"],
          styleProperty: reference.property,
          retainedActivation:logical?.properties.get(generatedPropertyIdentity(reference)),
          span: reference.span,
          requiredness: reference.lazy ? "conditional" : "required",
          ...(reference.activation ? { activation: reference.activation } : {}),
          occurrenceNamespace: key
        });
      } else if (reference.geometryValueOccurrence) {
        // Every immutable geometry property needs its compiler-resolved value
        // before the numeric input is evaluated, including optional reads.
        deferredGeometryValueEdges.push({...demandMetadata(),
          kind: "geometry-property",
          from: elementEndpoint(elementsById, elementId, statementIndex),
          occurrence: reference.geometryValueOccurrence,
          span: reference.span,
          requiredness: reference.lazy ? "conditional" : "required",
          ...(reference.activation ? { activation: reference.activation } : {}),
          occurrenceNamespace: key
        });
      }
    }
  }
  for (const [key, template] of textTemplates ?? []) {
    const statementIndex = Number(key.slice(0, key.indexOf(":")));
    const elementId = elementIdByStatementIndex.get(statementIndex);
    if (!elementId) continue;
    const from = elementEndpoint(elementsById, elementId, statementIndex);
    const canonicalHoleStarts = new Set(template.segments.flatMap(segment =>
      segment.kind === "hole" && segment.holeKind !== "numeric" && segment.canonicalRootValue ? [segment.span.start] : []));
    if (bindingAnalysis) for (const dependency of template.dependencies) {
      if (canonicalHoleStarts.has(dependency.holeSpan.start)) continue;
      add({
        kind: "template-hole",
        from,
        to: bindingEndpoint(bindingAnalysis, dependency.bindingId),
        span: dependency.span,
        reason: reasonFor(dependency.bindingId)
      });
    }
    for (const segment of template.segments) {
      if (segment.kind !== "hole" || segment.holeKind === "numeric") continue;
      if (bindingAnalysis && segment.canonicalRootValue) {
        for (const reference of referencesIn(segment.expression, scalarCollectionsById, true)) {
          if (!reference.bindingId || !bindingAnalysis.catalog.bindingsById.has(reference.bindingId)) continue;
          add({
            kind: "template-hole", from, to: bindingEndpoint(bindingAnalysis, reference.bindingId),
            span: reference.span, reason: reasonFor(reference.bindingId),
            requiredness: reference.lazy ? "conditional" : "required",
            ...(reference.activation ? { activation: reference.activation } : {})
          }, key);
        }
      }
      for (const reference of geometryPropertiesIn(segment.expression,
        segment.canonicalRootValue ? { collections: scalarCollectionsById } : undefined)) {
        if (reference.elementId) {
          deferredStageEdges.push({...demandMetadata(),
            kind: "geometry-property",
            from,
            ownerId: reference.elementId,
            stagePath: reference.stagePath ?? ["final"],
            styleProperty: reference.property,
            span: reference.span,
            requiredness: reference.lazy ? "conditional" : "required",
            ...(reference.activation ? { activation: reference.activation } : {}),
            occurrenceNamespace: key
          });
        } else if (reference.geometryValueOccurrence) {
          deferredGeometryValueEdges.push({...demandMetadata(),
            kind: "geometry-property",
            from,
            occurrence: reference.geometryValueOccurrence,
            span: reference.span,
            requiredness: reference.lazy ? "conditional" : "required",
            ...(reference.activation ? { activation: reference.activation } : {}),
            occurrenceNamespace: key
          });
        }
      }
    }
  }
  const directByEndpointId = new Map<string, TypedDependencyEdge[]>();
  const reverseByEndpointId = new Map<string, TypedDependencyEdge[]>();
  const endpointById = new Map<string, TypedDependencyEndpoint>();
  for (const element of elements) {
    const endpoint = elementEndpoint(elementsById, element.id, elementStatementIndex.get(element.id) ?? 0);
    endpointById.set(endpointId(endpoint), endpoint);
  }
  for (const binding of bindingAnalysis?.catalog.bindings ?? []) {
    const endpoint = bindingEndpoint(bindingAnalysis!, binding.id);
    endpointById.set(endpointId(endpoint), endpoint);
  }

  const geometryValueEndpointsByOccurrence = new Map<string, TypedDependencyEndpoint>();
  for (const entry of geometryValueProgram ?? []) {
    const key = geometryValueOccurrenceKey(entry.occurrence);
    const endpoint: TypedDependencyEndpoint = {
      kind: "geometry-value",
      id: key,
      name: entry.sourceStatementId,
      statementIndex: entry.sourceStatementIndex
    };
    if (entry.occurrence.instancePath.length === 0 && entry.occurrence.mappedMemberIndex === undefined &&
        entry.sourceExecutionPosition !== undefined) {
      // This evidence belongs to authored occurrence queries, not endpoint
      // identity. Existing semantic comparisons serialize endpoint keys.
      Object.defineProperties(endpoint, {
        sourceExecutionPosition: { value: entry.sourceExecutionPosition },
        rootConstruction: { value: entry.construction }
      });
    }
    geometryValueEndpointsByOccurrence.set(key, endpoint);
    endpointById.set(endpointId(endpoint), endpoint);
  }

  const transformationPlans: TypedTransformationDependencyPlan[] = [];
  const stageEndpoints = new Map<string, TypedDependencyEndpoint>();
  const recipeEndpoints = new Map<number, TypedDependencyEndpoint>();
  const recipes = transformationRecipes ?? [];
  const recipesByOwner=transformationRecipesByOwner(recipes);
  const stageEndpoint = (dependency: TypedTransformationDependency): TypedDependencyEndpoint => {
    const id = stageEndpointId(dependency.ownerId, dependency.occurrenceIndex, dependency.stagePath);
    const existing = stageEndpoints.get(id);
    if (existing) return existing;
    const owner = elementsById.get(dependency.ownerId);
    const path = dependency.stagePath.length === 0 ? ["base"] : dependency.stagePath;
    const endpoint: TypedDependencyEndpoint = {
      kind: "geometry-stage",
      id,
      ownerId: dependency.ownerId,
      name: `${owner?.name ?? dependency.ownerId}.${path.join(".")}`,
      stagePath: path,
      ...(dependency.occurrenceIndex !== undefined ? { occurrenceIndex: dependency.occurrenceIndex } : {}),
      statementIndex: elementStatementIndex.get(dependency.ownerId) ?? 0
    };
    stageEndpoints.set(id, endpoint);
    endpointById.set(endpointId(endpoint), endpoint);
    return endpoint;
  };
  const addStageDependency = (from: TypedDependencyEndpoint, dependency: TypedTransformationDependency, kind: TypedDependencyKind = "geometry") => {
    add({ kind, from, to: stageEndpoint(dependency), span: null, requiredness: "required" });
  };
  const addGeometryValueDependency = (
    from: TypedDependencyEndpoint,
    occurrence: GeometryValueOccurrence,
    span: DslSpan | null,
    guards: readonly TypedDependencyActivationGuard[],
    occurrenceNamespace?: string,
    kind: TypedDependencyKind = "geometry"
  ) => {
    const target = geometryValueEndpointsByOccurrence.get(geometryValueOccurrenceKey(occurrence));
    if (!target) return;
    add({
      kind,
      from,
      to: target,
      span,
      requiredness: guards.length ? "conditional" : "required",
      ...(guards.length ? { activation: { guards } } : {})
    }, occurrenceNamespace);
  };
  const moduleCarryPhases:ModuleCarryPhase[]=[];
  const phaseEndpoint=(bindingId:string,phase:"initializer"|"next",owner:TypedDependencyEndpoint):TypedDependencyEndpoint=>
    ({kind:"binding",id:encodeIdentityTuple(["module-carry-phase",bindingId,phase]),name:bindingId,statementIndex:owner.statementIndex,span:null});
  const phaseByBinding=new Map<string,{initializer:TypedDependencyEndpoint;next:TypedDependencyEndpoint}>();
  const scalarCollectionCarryByValueId=new Map<string,{carry:NonNullable<ImmutableForGroupPlan["collectionCarries"]>[number];owner:TypedDependencyEndpoint;instanceId:ElementId;ownerStatementId:string}>();
  const geometryCollectionCarryByValueId=new Map<string,{carry:NonNullable<ImmutableForGroupPlan["geometryCollectionCarries"]>[number];owner:TypedDependencyEndpoint;instanceId:ElementId;ownerStatementId:string}>();
  const geometryCarryOwnerByBindingId = new Map<string, TypedDependencyEndpoint>();
  const scalarCarryOwnerByBindingId = new Map<string, { endpoint: TypedDependencyEndpoint; ownerStatementId: string }>();
  const geometryCollectionOwnerByValueId = new Map<string, TypedDependencyEndpoint>();
  for (const plan of bindingVersions?.immutableForGroups?.values() ?? []) {
    const moduleStatement = moduleForGroupExecutionStatementByOwnerStatementId.get(plan.ownerStatementId);
    const ownerId = rootForGroupElementIdByStatementId.get(plan.ownerStatementId) ?? moduleStatement?.runtimeElementId;
    if (!ownerId) continue;
    const endpoint = elementEndpoint(elementsById, ownerId,
      moduleStatement?.executionUnitStatementIndex ?? elementStatementIndex.get(ownerId) ?? 0);
    for (const carry of plan.carries) scalarCarryOwnerByBindingId.set(carry.bindingId, { endpoint, ownerStatementId: plan.ownerStatementId });
    for (const carry of plan.geometryCarries ?? []) geometryCarryOwnerByBindingId.set(carry.bindingId, endpoint);
    for(const carry of plan.collectionCarries??[]){
      const instanceId=moduleBindingOwnerById?.get(carry.bindingId);
      if(instanceId)scalarCollectionCarryByValueId.set(carry.collectionValueId,{carry,owner:endpoint,instanceId,ownerStatementId:plan.ownerStatementId});
    }
    for(const carry of plan.geometryCollectionCarries??[]){
      const instanceId=moduleBindingOwnerById?.get(carry.bindingId);
      if(instanceId)geometryCollectionCarryByValueId.set(carry.collectionValueId,{carry,owner:endpoint,instanceId,ownerStatementId:plan.ownerStatementId});
    }
    const scalarCarryIds=new Set(plan.carries.map(carry=>carry.bindingId));
    for(const carry of [...plan.carries,...(plan.geometryCarries??[])]){
      const instanceId=moduleBindingOwnerById?.get(carry.bindingId);
      const rootPhase=!instanceId&&rootForGroupElementIdByStatementId.has(plan.ownerStatementId)&&
        !!moduleMaterialization?.instanceBaseGeometrySnapshots?.length&&scalarCarryIds.has(carry.bindingId);
      if(!instanceId&&!rootPhase)continue;
      const initializer=phaseEndpoint(carry.bindingId,"initializer",endpoint),next=phaseEndpoint(carry.bindingId,"next",endpoint);
      phaseByBinding.set(carry.bindingId,{initializer,next});
      moduleCarryPhases.push({bindingId:carry.bindingId,instanceId:instanceId??null,...(scalarCarryIds.has(carry.bindingId)?{scalarCarry:true as const}:{}),ownerElementId:ownerId,accessEndpointId:`binding:${carry.bindingId}`,initializerEndpointId:endpointId(initializer),nextEndpointId:endpointId(next)});
      const binding:TypedDependencyEndpoint={kind:"binding",id:carry.bindingId,name:carry.bindingId,statementIndex:endpoint.statementIndex,span:null};
      for(const [from,role] of [[binding,"access"],[initializer,"initializer"],[next,"next"]] as const)add({kind:"geometry",from,to:endpoint,span:null,requiredness:"required",moduleCarryDemandOnly:true,
        moduleCarryPhaseIdentity:{bindingId:carry.bindingId,accessEndpointId:endpointId(binding),role}});
    }
    // Module collection owners already use materialized execution events. This
    // join supplies the missing root collection boundary without reordering
    // Module-local conditional binding events.
    if (rootForGroupElementIdByStatementId.has(plan.ownerStatementId)) {
      for (const carry of plan.geometryCollectionCarries ?? []) geometryCollectionOwnerByValueId.set(carry.collectionValueId, endpoint);
    }
  }
  // Every carry consumer uses the same frame boundary. A direct scalar
  // controller in a collection is no different from a scalar declaration:
  // outside the owner it waits for completion, inside it reads the incoming
  // snapshot without adding an edge back to the running loop.
  const carryReadEscapesOwner = (
    from: TypedDependencyEndpoint, owner: TypedDependencyEndpoint, ownerStatementId: string
  ): boolean => {
    const fromBindingId=from.kind==="binding"?from.id:from.kind==="version"?from.bindingId:undefined;
    const localBindingRead=fromBindingId!==undefined&&(bindingVersions?.versionIdsByBindingId.get(fromBindingId)??[]).some(id=>
      bindingVersions?.versionsById.get(id)?.control.ownerChain.some(control=>control.kind==="forGroup"&&control.ownerStatementId===ownerStatementId));
    const localValueRead=from.kind==="geometry-value"&&geometryValueProgram?.some(entry=>
      geometryValueOccurrenceKey(entry.occurrence)===from.id&&(entry.lazy||entry.frameOwnerIds?.includes(ownerStatementId)));
    let current=from.kind==="element"?from.id:
      from.kind==="style-property"||from.kind==="geometry-stage"||from.kind==="transformation-recipe"?from.ownerId:undefined;
    while(current&&current!==owner.id)current=elementsById.get(current)?.parentGroupId;
    return !moduleCarryDemandOnly&&!temporalCarryDemand&&!localBindingRead&&!localValueRead&&current!==owner.id;
  };
  const addScalarCarryReadiness = (
    from: TypedDependencyEndpoint, bindingId: BindingId, span: DslSpan | null,
    guards: readonly TypedDependencyActivationGuard[], lazy: boolean | undefined, namespace?: string
  ) => {
    const owner=scalarCarryOwnerByBindingId.get(bindingId);
    if(!owner||!carryReadEscapesOwner(from,owner.endpoint,owner.ownerStatementId))return;
    add({kind:"initializer",from,to:owner.endpoint,span,
      requiredness:guards.length||lazy?"conditional":"required",
      ...(guards.length?{activation:{guards}}:{})},namespace);
  };
  if (bindingAnalysis) for (const statement of scalarProgram?.statements ?? []) {
    const from=bindingEndpoint(bindingAnalysis,statement.bindingId);
    for(const reference of referencesIn(statement.declaration.initializer,scalarCollectionsById)){
      if(reference.bindingId)addScalarCarryReadiness(from,reference.bindingId,reference.span,reference.activation?.guards??[],reference.lazy);
    }
  }
  const addGeometryCollectionOwnerDependency = (from: TypedDependencyEndpoint, valueId: string, guards: readonly TypedDependencyActivationGuard[], namespace?: string) => {
    const to = geometryCollectionOwnerByValueId.get(valueId);
    if (!to || to.kind !== "element" || endpointId(to) === endpointId(from)) return;
    // Frame-local aliases read the incoming collection inside the owner; only
    // escaped consumers wait for the completed loop, avoiding a body/owner cycle.
    if (from.kind === "geometry-value" && geometryValueProgram?.some(entry =>
      geometryValueOccurrenceKey(entry.occurrence) === from.id && entry.lazy)) return;
    let current = from.kind === "element" ? elementsById.get(from.id) : undefined;
    while (current?.parentGroupId) {
      if (current.parentGroupId === to.id) return;
      current = elementsById.get(current.parentGroupId);
    }
    add({ kind: "geometry", from, to, span: null, requiredness: guards.length ? "conditional" : "required",
      ...(guards.length ? { activation: { guards } } : {}) }, namespace);
  };
  const geometryBindingEndpoint = (bindingId: string) => {
    const owner=geometryCarryOwnerByBindingId.get(bindingId);
    if(owner&&moduleBindingOwnerById?.has(bindingId))return {...owner,carryBindingId:bindingId};
    return owner??(bindingAnalysis?.catalog.bindingsById.has(bindingId) ? bindingEndpoint(bindingAnalysis, bindingId) : undefined);
  };
  for(const reader of directGeometryCarryReaders){
    if(!phaseByBinding.has(reader.target.bindingId))continue;
    add({kind:"geometry",from:reader.from,to:{kind:"binding",id:reader.target.bindingId,name:reader.target.bindingId,statementIndex:reader.from.statementIndex,span:null},span:null,requiredness:"required",moduleCarryDemandOnly:true},reader.namespace);
  }
  if (bindingAnalysis) for (const statement of scalarProgram?.statements ?? []) {
    const from = bindingEndpoint(bindingAnalysis, statement.bindingId);
    for (const reference of geometryPropertiesIn(statement.declaration.initializer, { collections: scalarCollectionsById })) {
      const to = reference.geometryCarryBindingId ? geometryBindingEndpoint(reference.geometryCarryBindingId) : undefined;
      if (to && typedDependencyEndpointId(to) !== typedDependencyEndpointId(from)) add({
        kind: "geometry-property", from, to, span: reference.span,
        requiredness: reference.lazy ? "conditional" : "required",
        ...(reference.activation ? { activation: reference.activation } : {})
      });
    }
  }
  // Indexed seed operands need the shared collection dependency visitor,
  // initialized below. Keep the existing direct seed path unchanged.
  const indexedGeometryCarrySeeds: (()=>void)[]=[];
  // An immutable geometry carry is initialized at loop entry. Make its
  // resolved geometry source a prerequisite of the compiled loop execution
  // owner so both evaluators release the same seed first. Module owners join
  // through the materialized source statement identity and call path.
  for (const plan of bindingVersions?.immutableForGroups?.values() ?? []) {
    const moduleExecutionStatement = moduleForGroupExecutionStatementByOwnerStatementId.get(plan.ownerStatementId);
    const ownerElementId = rootForGroupElementIdByStatementId.get(plan.ownerStatementId)
      ?? moduleExecutionStatement?.runtimeElementId;
    if (!ownerElementId) continue;
    const from = elementEndpoint(
      elementsById,
      ownerElementId,
      moduleExecutionStatement?.executionUnitStatementIndex ?? elementStatementIndex.get(ownerElementId) ?? 0
    );
    for (const carry of plan.geometryCarries ?? []) {
      const call=moduleBindingOwnerById?.get(carry.bindingId);
      const carryEndpoint=phaseByBinding.get(carry.bindingId)?.initializer;
      const addSeed=(from:TypedDependencyEndpoint)=>{
      const target = carry.initializerTarget;
      const namespace = `${plan.ownerStatementId}:${carry.bindingId}:initializer`;
      if(target.kind==="loopMemberGeometry"){
        indexedGeometryCarrySeeds.push(()=>{addLoopMemberDemand(from,target,[],namespace);if(target.index)addScalarProgramDependencies(from,target.index,[],namespace);});
        return;
      }
      if (target.kind === "geometryCollectionIndex") {
        // The collection ID is a value owner, never a drawable stage ID.
        // Reinstall the phase's demand metadata when the shared visitor is ready.
        const seedDemandOnly=moduleCarryDemandOnly;
        const conservativeOwner=moduleConservativeSchedulingOwner;
        indexedGeometryCarrySeeds.push(()=>{
          const previousDemandOnly=moduleCarryDemandOnly,previousOwner=moduleConservativeSchedulingOwner;
          moduleCarryDemandOnly=seedDemandOnly;
          moduleConservativeSchedulingOwner=conservativeOwner;
          try{addResolvedGeometryTargetDependency(from,target,[],namespace);}
          finally{moduleCarryDemandOnly=previousDemandOnly;moduleConservativeSchedulingOwner=previousOwner;}
        });
      } else if (target.kind === "geometryValue") {
        addGeometryValueDependency(from, target.occurrence, null, [], namespace);
      } else if (target.kind === "geometryCarry" || target.kind === "geometryValueForBinder") {
        const bindingId = target.kind === "geometryCarry" ? target.bindingId : target.binderId;
        const to = geometryBindingEndpoint(bindingId);
        if (to && typedDependencyEndpointId(to) !== typedDependencyEndpointId(from)) add({
          kind: "geometry",
          from,
          to,
          span: null,
          requiredness: "required"
        }, namespace);
      } else if (target.kind === "forGroupOccurrence") {
        deferredStageEdges.push({...demandMetadata(),
          kind: "geometry",
          from,
          ownerId: target.templateElementId,
          stagePath: target.stagePath ?? ["final"],
          span: null,
          requiredness: "required",
          occurrenceNamespace: namespace
        });
      } else {
        deferredStageEdges.push({...demandMetadata(),
          kind: "geometry",
          from,
          ownerId: target.statementId,
          stagePath: target.stagePath ?? ["final"],
          span: null,
          requiredness: "required",
          occurrenceNamespace: namespace
        });
      }
      };
      moduleConservativeSchedulingOwner=call;
      try{addSeed(from);}finally{moduleConservativeSchedulingOwner=undefined;}
      if(call&&carryEndpoint){
        moduleCarryDemandOnly=true;
        try{addSeed(carryEndpoint);}
        finally{moduleCarryDemandOnly=false;}
      }
    }
  }
  type CollectionCarryAccessPhase={access:TypedDependencyEndpoint;initializer:TypedDependencyEndpoint;next:TypedDependencyEndpoint};
  const collectionAccessByKey=new Map<string,CollectionCarryAccessPhase>();
  const dispatchBounds=new Map<string,number>();
  const pendingScalarCarryAccesses:Array<{read:ScalarCollectionRead;initializer:TypedDependencyEndpoint;next:TypedDependencyEndpoint;carry:NonNullable<ImmutableForGroupPlan["collectionCarries"]>[number]}> = [];
  const pendingGeometryCarryAccesses:Array<{index?:TypedScalarExpression;initializer:TypedDependencyEndpoint;next:TypedDependencyEndpoint;carry:NonNullable<ImmutableForGroupPlan["geometryCollectionCarries"]>[number]}> = [];
  const collectionCardinalitySources={
    scalar:(id:string)=>scalarCollectionsById.get(id),geometry:(id:string)=>geometryCollectionNodesByValueId?.get(id),
    scalarCarry:(id:string)=>scalarCollectionCarryByValueId.get(id)?.carry,geometryCarry:(id:string)=>geometryCollectionCarryByValueId.get(id)?.carry
  };
  const cardinalityBounds=new Map<string,number|undefined>();
  const cardinalityBound=(id:string)=>{
    if(!cardinalityBounds.has(id))cardinalityBounds.set(id,collectionCardinalityUpperBound({kind:scalarCollectionCarryByValueId.has(id)?"scalar":"geometry",id},collectionCardinalitySources));
    return cardinalityBounds.get(id);
  };
  const joinCollectionCarryRead=(from:TypedDependencyEndpoint,slot:{carry:{bindingId:BindingId;collectionValueId:string};owner:TypedDependencyEndpoint;instanceId:ElementId;ownerStatementId:string},
    index:TypedScalarExpression|undefined,accessKind:string,guards:readonly TypedDependencyActivationGuard[],namespace:string|undefined,
    onNew:(phase:CollectionCarryAccessPhase,index:TypedScalarExpression|undefined)=>void)=>{
    const {carry,owner,instanceId}=slot;
    const binding:TypedDependencyEndpoint={kind:"binding",id:carry.bindingId,name:carry.bindingId,statementIndex:owner.statementIndex,span:null};
    const createPhase=(member:TypedScalarExpression|undefined)=>{
      const ordinal=member?.kind==="numberLiteral"?member.value:undefined;
      const key=encodeIdentityTuple([carry.bindingId,ordinal===undefined?"all":`literal:${ordinal}`,accessKind]);
      let phase=collectionAccessByKey.get(key);
      if(phase)return phase;
      const endpoint=(role:string):TypedDependencyEndpoint=>({kind:"binding",id:encodeIdentityTuple(["module-collection-carry",key,role]),name:carry.bindingId,statementIndex:owner.statementIndex,span:null});
      phase={access:endpoint("access"),initializer:endpoint("initializer"),next:endpoint("next")};collectionAccessByKey.set(key,phase);
      const collectionAccess=ordinal!==undefined&&Number.isSafeInteger(ordinal)&&ordinal>=0?{valueId:carry.collectionValueId,kind:accessKind,ordinal}:undefined;
      moduleCarryPhases.push({bindingId:carry.bindingId,instanceId,ownerElementId:owner.id,accessEndpointId:endpointId(phase.access),initializerEndpointId:endpointId(phase.initializer),nextEndpointId:endpointId(phase.next),...(collectionAccess?{collectionAccess}:{})});
      const previousTemporal=temporalCarryDemand,previousDemandOnly=moduleCarryDemandOnly,previousRequirements=demandRequirements;
      temporalCarryDemand=false;moduleCarryDemandOnly=true;demandRequirements=[];
      try{
      add({kind:"initializer",from:phase.access,to:binding,span:null,requiredness:"required",moduleCarryDemandOnly:true,moduleCarryPhaseIdentity:{bindingId:carry.bindingId,accessEndpointId:endpointId(phase.access),role:"access",...(collectionAccess?{collectionAccess}:{})}});
      add({kind:"geometry",from:binding,to:owner,span:null,requiredness:"required",moduleCarryDemandOnly:true});
      for(const [root,role] of [[phase.initializer,"initializer"],[phase.next,"next"]] as const)add({kind:"geometry",from:root,to:owner,span:null,requiredness:"required",moduleCarryDemandOnly:true,moduleCarryPhaseIdentity:{bindingId:carry.bindingId,accessEndpointId:endpointId(phase.access),role,...(collectionAccess?{collectionAccess}:{})}});
      }finally{temporalCarryDemand=previousTemporal;moduleCarryDemandOnly=previousDemandOnly;demandRequirements=previousRequirements;}
      onNew(phase,member);
      return phase;
    };
    // An escaped collection read cannot run merely because its index is
    // known: the selected runtime carry must have completed. Body-local
    // reads instead observe the incoming frame and must not introduce a cycle.
    const escaped=carryReadEscapesOwner(from,owner,slot.ownerStatementId);
    const addReadiness=()=>{if(escaped)add({kind:"geometry",from,to:owner,span:index?.span??null,requiredness:guards.length?"conditional":"required",...(guards.length?{activation:{guards}}:{})},namespace);};
    const common={kind:"initializer" as const,from,span:index?.span??null,requiredness:guards.length?"conditional" as const:"required" as const,
      ...(guards.length?{activation:{guards}}:{}),moduleCarryDemandOnly:true as const};
    if(index&&index.kind!=="numberLiteral"){
      const dispatchKey=encodeIdentityTuple([carry.bindingId,accessKind]);
      let bound=dispatchBounds.get(dispatchKey);
      if(bound===undefined){
        bound=cardinalityBound(carry.collectionValueId);
        if(bound===undefined){add({...common,to:binding,reason:"invalid"},namespace);return;}
        // Memoize before scheduling the descriptor walk; every dynamic read
        // shares the same finite member phases, including self/mutual carry.
        dispatchBounds.set(dispatchKey,bound);
        for(let ordinal=0;ordinal<bound;ordinal++)createPhase({kind:"numberLiteral",span:index.span,type:{kind:"number"},value:ordinal});
      }
      const selector:ModuleDemandIndex={id:encodeIdentityTuple([endpointId(from),namespace??"",dispatchKey,JSON.stringify(index)]),sourceEndpointId:endpointId(from),target:{kind:"collection",valueId:carry.collectionValueId,length:bound},expression:index};
      withDemandIndex({selector},()=>{addReadiness();add({...common,to:binding,moduleCarryAccessDispatch:{bindingId:carry.bindingId,accessKind,selectorId:selector.id}},namespace);});
      return;
    }
    const phase=createPhase(index);
    // Static members and whole-value reads cross the same completed loop
    // fence as dynamic dispatches. They must survive controller reordering.
    addReadiness();
    add({...common,to:phase.access},namespace);
  };
  const addScalarCollectionRead=(from:TypedDependencyEndpoint,read:ScalarCollectionRead,guards:readonly TypedDependencyActivationGuard[],namespace?:string)=>{
    const value=scalarCollectionsById.get(read.valueId);
    if(value?.kind==="loopMemberRecord"){addLoopMemberDemand(from,value,guards,namespace);return;}
    const slot=scalarCollectionCarryByValueId.get(read.valueId);if(!slot)return;
    joinCollectionCarryRead(from,slot,read.index,read.field?JSON.stringify([read.field.recordStatementId,read.field.fieldIndex,read.field.fieldPath]):read.index?"member":"length",guards,namespace,
      (phase,index)=>pendingScalarCarryAccesses.push({read:{...read,index},initializer:phase.initializer,next:phase.next,carry:slot.carry}));
  };
  const addGeometryCollectionCarryRead=(from:TypedDependencyEndpoint,valueId:string,index:TypedScalarExpression|undefined,guards:readonly TypedDependencyActivationGuard[],namespace?:string)=>{
    const slot=geometryCollectionCarryByValueId.get(valueId);if(!slot)return;
    joinCollectionCarryRead(from,slot,index,index?"geometry-member":"geometry-whole",guards,namespace,
      (phase,member)=>pendingGeometryCarryAccesses.push({index:member,initializer:phase.initializer,next:phase.next,carry:slot.carry}));
  };
  const addLoopMemberDemand=(
    from:TypedDependencyEndpoint,
    node:Extract<TypedScalarExpression,{kind:"loopMember"}>|Extract<ScalarExpressionResolvedGeometryTarget,{kind:"loopMemberGeometry"}>|Extract<ScalarProgramCollection,{kind:"loopMemberRecord"}>,
    guards:readonly TypedDependencyActivationGuard[],occurrenceNamespace?:string
  )=>{
    const target=node.runtime;
    if(!target)return;
    const sourceEndpointId=endpointId(from),activation=guards.length?scopeActivationToSource({guards},from,occurrenceNamespace):undefined;
    const key=encodeIdentityTuple([sourceEndpointId,occurrenceNamespace??"",target.templateElementId,target.binderId,
      JSON.stringify(node.index),JSON.stringify(activation)??""]);
    if(loopMemberDemandKeys.has(key))return;
    loopMemberDemandKeys.add(key);
    loopMemberDemands.push({target,index:node.index,sourceEndpointId,...(activation?{activation}:{})});
    loopMemberSourcePrerequisites.push({target,index:node.index,guards,namespace:occurrenceNamespace});
    deferredGenerationEdges.push({...demandMetadata(),from,ownerId:target.templateElementId,
      generatedOccurrenceDemands:[{templateElementId:target.templateElementId,stagePath:[],
        index:node.index??{kind:"numberLiteral",span:{start:0,end:0},type:{kind:"number"},value:0},
        loopMemberBinderId:target.binderId,...(node.index===null?{singletonLoopMember:true as const}:{})}],
      requiredness:guards.length?"conditional":"required",...(guards.length?{activation:{guards}}:{}),occurrenceNamespace});
  };
  const addScalarProgramDependencies = (
    from: TypedDependencyEndpoint,
    expression: TypedScalarExpression,
    guards: readonly TypedDependencyActivationGuard[],
    occurrenceNamespace?: string,
    ignoredBindingIds: ReadonlySet<BindingId> = new Set(),
    bindingEdgeKind:TypedDependencyKind="initializer",
    orderedDirectAuthority=false
  ) => {
    const logical=orderedDirectAuthority&&retainedLogicalSource(from)?logicalProjection(expression):undefined;
    for (const reference of referencesInSelectedCollections(expression, scalarCollectionsById,false,undefined,(read,activation)=>
      addScalarCollectionRead(from,read,[...guards,...(activation?.guards??[])],occurrenceNamespace))) {
      if (!reference.bindingId || ignoredBindingIds.has(reference.bindingId) || !bindingAnalysis?.catalog.bindingsById.has(reference.bindingId)) continue;
      const mergedGuards = [...guards, ...(reference.activation?.guards ?? [])];
      addScalarCarryReadiness(from,reference.bindingId,reference.span,mergedGuards,reference.lazy,occurrenceNamespace);
      const edge:TypedDependencyEdge={
        kind: bindingEdgeKind,
        from,
        to: bindingEndpoint(bindingAnalysis, reference.bindingId),
        span: reference.span,
        reason: reasonFor(reference.bindingId),
        requiredness: mergedGuards.length || reference.lazy ? "conditional" : "required",
        ...(mergedGuards.length ? { activation: { guards: mergedGuards } } : {})
      };
      if(orderedDirectAuthority)registerLogicalActivation(edge,occurrenceNamespace,logical?.bindings.get(scalarReadIdentity(reference))??edge.activation??{guards:[]});add(edge,occurrenceNamespace);
    }
    for (const reference of geometryPropertiesIn(expression, { collections: scalarCollectionsById })) {
      const mergedGuards = [...guards, ...(reference.activation?.guards ?? [])];
      const requiredness = mergedGuards.length || reference.lazy ? "conditional" : "required";
      if (reference.elementId) {
        deferredStageEdges.push({...demandMetadata(),
          kind: "geometry-property",
          from,
          ownerId: reference.elementId,
          stagePath: reference.stagePath ?? ["final"],
          styleProperty: reference.property,
          retainedActivation:logical?.properties.get(generatedPropertyIdentity(reference)),
          span: reference.span,
          requiredness,
          ...(mergedGuards.length ? { activation: { guards: mergedGuards } } : {}),
          occurrenceNamespace
        });
      } else if (reference.geometryValueOccurrence) {
        addGeometryValueDependency(from, reference.geometryValueOccurrence, reference.span, mergedGuards, occurrenceNamespace, "geometry-property");
      } else {
        const bindingId = reference.geometryCarryBindingId ?? reference.geometryValueBinderId;
        const to = bindingId ? geometryBindingEndpoint(bindingId) : undefined;
        if (bindingId && !ignoredBindingIds.has(bindingId) && to && typedDependencyEndpointId(to) !== typedDependencyEndpointId(from)) {
          add({
            kind: "geometry-property",
            from,
            to,
            span: reference.span,
            requiredness,
            ...(mergedGuards.length ? { activation: { guards: mergedGuards } } : {})
          }, occurrenceNamespace);
        } else if (reference.forGroupOccurrenceTemplateElementId) {
          deferredStageEdges.push({...demandMetadata(),
            kind: "geometry-property",
            from,
            ownerId: reference.forGroupOccurrenceTemplateElementId,
            ...(reference.forGroupOccurrenceIndex?{generatedOccurrenceDemands:[{templateElementId:reference.forGroupOccurrenceTemplateElementId,stagePath:reference.stagePath??["final"],index:reference.forGroupOccurrenceIndex}],...(orderedDirectAuthority?{targetSourceOrder:reference.targetSourceOrder??undefined}:{})}:{}),
            stagePath: reference.stagePath ?? ["final"],
            styleProperty: reference.property,
            retainedActivation:logical?.properties.get(generatedPropertyIdentity(reference)),
            span: reference.span,
            requiredness,
            ...(mergedGuards.length ? { activation: { guards: mergedGuards } } : {}),
            occurrenceNamespace
          });
        }
      }
      if (reference.forGroupOccurrenceIndex) addScalarProgramDependencies(from, reference.forGroupOccurrenceIndex, mergedGuards, occurrenceNamespace, ignoredBindingIds);
    }
    geometryReferenceReadsIn(expression,false,scalarCollectionsById,(node,readGuards)=>addLoopMemberDemand(from,node,[...guards,...readGuards],occurrenceNamespace))
      .forEach(({target,guards:argumentGuards},index)=>{
      if(target)addResolvedGeometryTargetDependency(from,target,[...guards,...argumentGuards],occurrenceNamespace,ignoredBindingIds,
        orderedDirectAuthority,logical?{guards:logical.geometryReads[index]?.guards??argumentGuards}:undefined);
    });
  };
  // The same cascade that owns paint presentation selects the winning read.
  // A Style cell is independent of its recipient's computed geometry.
  const styleRuntime = drawingModifiers?.some(modifier => modifier.paintReads)
    ? effectiveDrawingModifierRuntimeById(elements, drawingModifiers) : undefined;
  const paintEndpoint = (id: ElementId, property: string | undefined):
    Extract<TypedDependencyEndpoint, { kind: "style-property" }> | undefined => {
    if (!property) return undefined;
    const valueProperty = styleOriginValueSelector(property) ?? property;
    const key = valueProperty === "style.color" ? "color" : valueProperty === "style.fill" ? "fill" : undefined;
    const element = elementsById.get(id);
    if (!key || !element || !styleRuntime?.get(id)?.paintReads[key]) return undefined;
    return { kind: "style-property", id: stylePropertyDependencyId(id,key), ownerId: id, property:key,
      name: `${element.name}#style#${key}`, statementIndex: elementStatementIndex.get(id) ?? 0 };
  };
  for (const [id, runtime] of styleRuntime ?? []) {
    for (const key of ["color", "fill"] as const) {
      const read = runtime.paintReads[key]?.read;
      const from = read && paintEndpoint(id, `style.${key}`);
      if (!read || !from) continue;
      addScalarProgramDependencies(from, read, []);
      if (key !== "color") continue;
      const guards: TypedDependencyActivationGuard[] = [];
      let controller = read;
      for (const {cell} of runtime.previousColorPaints ?? []) {
        guards.push({
          controllerId: `style-color:${from.id}:${guards.length}`,
          branch: "right",
          controllerExpression: controller
        });
        addScalarProgramDependencies(from, cell.read, guards.slice());
        controller = cell.read;
      }
    }
  }
  const addProgramTargetDependency = (
    from: TypedDependencyEndpoint,
    target: GeometryValueProgramTarget,
    guards: readonly TypedDependencyActivationGuard[],
    occurrenceNamespace?: string,
    ignoredBindingIds: ReadonlySet<BindingId> = new Set()
  ) => {
    if(target.kind==="geometryInputTarget"){
      addGeometryInputTargetDependency(from,target.target,guards,occurrenceNamespace,ignoredBindingIds);
      return;
    }
    if(target.kind==="loopMemberGeometry"){
      addLoopMemberDemand(from,target,guards,occurrenceNamespace);
      if(target.index)addScalarProgramDependencies(from,target.index,guards,occurrenceNamespace,ignoredBindingIds);
      return;
    }
    if (target.kind === "geometryValue") {
      addGeometryValueDependency(from, target.occurrence, null, guards, occurrenceNamespace);
    } else if (target.kind === "geometryCarry" || target.kind === "geometryValueForBinder") {
      const bindingId = target.kind === "geometryCarry" ? target.bindingId : target.binderId;
      const to = geometryBindingEndpoint(bindingId);
      if (!ignoredBindingIds.has(bindingId) && to && typedDependencyEndpointId(to) !== typedDependencyEndpointId(from)) add({
        kind: "geometry",
        from,
        to,
        span: null,
        requiredness: guards.length ? "conditional" : "required",
        ...(guards.length ? { activation: { guards } } : {})
      }, occurrenceNamespace);
    } else if (target.kind === "forGroupOccurrence") {
      deferredStageEdges.push({...demandMetadata(),
        kind: "geometry",
        from,
        ownerId: target.templateElementId,
        ...(target.index?{generatedOccurrenceDemands:[{templateElementId:target.templateElementId,stagePath:target.stagePath??["final"],index:target.index}]}:{}),
        stagePath: target.stagePath ?? ["final"],
        span: null,
        requiredness: guards.length ? "conditional" : "required",
        ...(guards.length ? { activation: { guards } } : {}),
        occurrenceNamespace
      });
      if (target.index) addScalarProgramDependencies(from, target.index, guards, occurrenceNamespace,ignoredBindingIds);
    } else {
      deferredStageEdges.push({...demandMetadata(),
        kind: "geometry",
        from,
        ownerId: target.statementId,
        stagePath: target.stagePath ?? ["final"],
        span: null,
        requiredness: guards.length ? "conditional" : "required",
        ...(guards.length ? { activation: { guards } } : {}),
        occurrenceNamespace
      });
    }
  };
  const addGeometryInputTargetDependency = (
    from: TypedDependencyEndpoint,
    target: GeometryInputTarget,
    guards: readonly TypedDependencyActivationGuard[],
    occurrenceNamespace?: string,
    ignoredBindingIds:ReadonlySet<BindingId>=new Set()
  ): void => {
    if (target.kind === "drawable") {
      deferredStageEdges.push({...demandMetadata(),
        kind: "geometry",
        from,
        ownerId: target.elementId,
        stagePath: target.stagePath ?? ["final"],
        span: null,
        requiredness: guards.length ? "conditional" : "required",
        ...(guards.length ? { activation: { guards } } : {}),
        occurrenceNamespace
      });
    } else if (target.kind === "geometryCarry") {
      if (!ignoredBindingIds.has(target.bindingId)&&geometryBindingEndpoint(target.bindingId)) add({
        kind: "geometry",
        from,
        to: geometryBindingEndpoint(target.bindingId)!,
        span: null,
        requiredness: guards.length ? "conditional" : "required",
        ...(guards.length ? { activation: { guards } } : {})
      }, occurrenceNamespace);
    } else if (target.kind === "forGroupOccurrence") {
      deferredStageEdges.push({...demandMetadata(),
        kind: "geometry",
        from,
        ownerId: target.templateElementId,
        ...(target.index?{generatedOccurrenceDemands:[{templateElementId:target.templateElementId,stagePath:target.stagePath??["final"],index:target.index}]}:{}),
        stagePath: target.stagePath ?? ["final"],
        span: null,
        requiredness: guards.length ? "conditional" : "required",
        ...(guards.length ? { activation: { guards } } : {}),
        occurrenceNamespace
      });
      if (target.index) addScalarProgramDependencies(from, target.index, guards, occurrenceNamespace,ignoredBindingIds);
    } else if (target.kind === "geometryValue") {
      addGeometryValueDependency(from, target.occurrence, null, guards, occurrenceNamespace);
    } else if (target.kind === "geometryValueMap") {
      addGeometryValueDependency(from, target.occurrence, null, guards, occurrenceNamespace);
      if (target.source.kind !== "rangeNumber") addGeometryInputTargetDependency(from, target.source, guards, occurrenceNamespace,ignoredBindingIds);
    } else if (target.kind === "collectionValue") {
      addGeometryCollectionNodeDependencies(from, target.value, undefined, guards, occurrenceNamespace);
    } else if (target.kind === "collectionIndex") {
      addGeometryCollectionOwnerDependency(from, target.collectionValueId, guards, occurrenceNamespace);
      addGeometryCollectionCarryRead(from,target.collectionValueId,target.index,guards,occurrenceNamespace);
      addScalarProgramDependencies(from, target.index, guards, occurrenceNamespace,ignoredBindingIds);
      const index = target.index.kind === "numberLiteral" ? target.index.value : undefined;
      const members = index === undefined ? target.members : [target.members[index]].filter((member) => member !== undefined);
      const selector=index===undefined?indexSelector(from,target.collectionValueId,target.collectionLength,target.index,occurrenceNamespace):undefined;
      members.forEach((member,ordinal) => withDemandIndex(selector?{selector,ordinal}:undefined,
        ()=>addGeometryInputTargetDependency(from,member,guards,occurrenceNamespace,ignoredBindingIds)));
      if (target.value) addGeometryCollectionNodeDependencies(from, target.value, index, guards, occurrenceNamespace,selector);
    }
  };
  const addGeometryRangeBounds = (
    from: TypedDependencyEndpoint,
    node: Extract<GeometryInputCollectionNode, { kind: "geometryValueMap" }>,
    guards: readonly TypedDependencyActivationGuard[],
    occurrenceNamespace?: string
  ) => {
    if (node.source.kind !== "scalar" || node.source.capturedMembers) return;
    const range = scalarCollectionsById.get(node.source.valueId);
    if (range?.kind !== "range") return;
    for (const bound of [range.min, range.max, range.step]) {
      addScalarProgramDependencies(from, bound, guards, occurrenceNamespace);
    }
  };
  const addGeometryCollectionNodeDependencies = (
    from: TypedDependencyEndpoint,
    node: GeometryInputCollectionNode,
    selectedIndex: number | undefined,
    guards: readonly TypedDependencyActivationGuard[],
    occurrenceNamespace?: string,
    selector?: ModuleDemandIndex,
    skipMember?: (target:GeometryInputTarget)=>boolean
  ): void => {
    for (const dependency of geometryInputTargetsInCollectionNode(node, selectedIndex, geometryCollectionNodesByValueId, (mapped, branchGuards) => {
      if (mapped.source.kind !== "scalar") return;
      const scopedGuards = [...guards, ...branchGuards];
      addGeometryRangeBounds(from, mapped, scopedGuards, occurrenceNamespace);
      // These edges belong to a demanded geometry value, not its length or
      // the carry snapshot. Do not turn a lexical binder into a graph owner.
      const entry: GeometryValueProgramEntry = {
        sourceStatementId: mapped.sourceStatementId,
        sourceStatementIndex: mapped.executionPosition,
        declaredInterfaceType: mapped.declaredInterfaceType,
        occurrence: { sourceStatementId: mapped.sourceStatementId, instancePath: mapped.instancePath },
        sourceExecutionPosition: mapped.executionPosition, executionPosition: mapped.executionPosition,
        construction: mapped.program
      };
      // A mapped scalar is a different frame for each referenced ordinal.
      // Use the scalar collection's typed index read as the controller's
      // binder substitution, with identity scoped to this exact read.
      const readIndex:TypedScalarExpression|undefined=selector?.expression??(selectedIndex!==undefined?
        {kind:"numberLiteral",span:{start:0,end:0},value:selectedIndex,type:{kind:"number"}}:undefined);
      const mappedNamespace=readIndex?encodeIdentityTuple([occurrenceNamespace??"",mapped.sourceStatementId,
        ...mapped.instancePath,selector?.id??String(selectedIndex)]):occurrenceNamespace;
      const source=mapped.source;
      const sourceValue=scalarCollectionsById.get(source.valueId);
      const mappedBinder:TypedScalarExpression|undefined=readIndex?{
        kind:"collectionIndex",span:readIndex.span,nameSpan:readIndex.span,name:source.valueId,
        collectionValueId:source.valueId,collectionLength:null,
        targetSourceOrder:sourceValue&&"sourceOrder" in sourceValue?sourceValue.sourceOrder:mapped.executionPosition,index:readIndex,type:{kind:"number"}
      }:undefined;
      const replaceBinder=(expression:TypedScalarExpression)=>mappedBinder?
        replaceScalarBindingReference(expression,mapped.binderId,mappedBinder):expression;
      withDemandIndex(selector?{selector,afterGuardCount:scopedGuards.length}:undefined,()=>{
        for (const dependency of geometryValueProgramDependencies(entry)) {
        const mergedGuards = [...scopedGuards, ...dependency.guards.map(guard=>guard.controllerExpression?
          {...guard,controllerExpression:replaceBinder(guard.controllerExpression)}:guard)];
        if (dependency.kind === "scalar") {
          addScalarProgramDependencies(from, replaceBinder(dependency.expression), mergedGuards, mappedNamespace, new Set([mapped.binderId]),geometryScalarDependencyKind(dependency));
        } else if (dependency.kind === "collection") {
          addGeometryInputTargetDependency(from, dependency.target, mergedGuards, mappedNamespace);
        } else {
          addProgramTargetDependency(from, dependency.target, mergedGuards, mappedNamespace);
        }
      }});
    },(expression,ancestorGuards)=>{
      // A nested controller is itself a lazy read. Its prerequisites are
      // available only under the active outer branch, even for maps or an
      // empty collection: leaf visitation is not the authority to demand it.
      addScalarProgramDependencies(from,expression,[...guards,...ancestorGuards],occurrenceNamespace);
    },(valueId,branchGuards,index)=>{
      const read=selector?.expression??(index===undefined?undefined:{kind:"numberLiteral" as const,span:{start:0,end:0},value:index,type:{kind:"number" as const}});
      addGeometryCollectionCarryRead(from,valueId,read,[...guards,...branchGuards],occurrenceNamespace);
    })) {
      if(skipMember?.(dependency.target))continue;
      const mergedGuards = [...guards, ...dependency.guards];
      withDemandIndex(selector?{selector,ordinal:dependency.ordinal}:undefined,
        ()=>addGeometryInputTargetDependency(from,dependency.target,mergedGuards,occurrenceNamespace));
    }
  };
  const addResolvedGeometryTargetDependency = (
    from: TypedDependencyEndpoint,
    target: ScalarExpressionResolvedGeometryTarget,
    guards: readonly TypedDependencyActivationGuard[],
    occurrenceNamespace?: string,
    ignoredBindingIds: ReadonlySet<BindingId> = new Set(),
    orderedDirectAuthority=false,retainedActivation?:TypedDependencyActivation,
    skipCollectionMember?: (target:GeometryInputTarget)=>boolean
  ): void => {
    if(target.kind==="loopMemberGeometry"){
      if(target.index)addScalarProgramDependencies(from,target.index,guards,occurrenceNamespace,ignoredBindingIds);
      return;
    }
    if (target.kind === "geometryCollectionIndex") {
      addGeometryCollectionOwnerDependency(from, target.collectionValueId, guards, occurrenceNamespace);
      addGeometryCollectionCarryRead(from,target.collectionValueId,target.index??undefined,guards,occurrenceNamespace);
      if (target.index) addScalarProgramDependencies(from, target.index, guards, occurrenceNamespace, ignoredBindingIds);
      const collectionNode = geometryCollectionNodesByValueId?.get(target.collectionValueId);
      if (collectionNode) {
        const selectedIndex = target.index?.kind === "numberLiteral" ? target.index.value : undefined;
        addGeometryCollectionNodeDependencies(from, collectionNode, selectedIndex, guards, occurrenceNamespace, selectedIndex===undefined?indexSelector(from,target.collectionValueId,target.collectionLength,target.index,occurrenceNamespace):undefined,skipCollectionMember);
      }
    } else if (target.kind === "geometryValue") {
      addGeometryValueDependency(from, target.occurrence, null, guards, occurrenceNamespace);
    } else if (target.kind === "geometryCarry" || target.kind === "geometryValueForBinder") {
      const bindingId = target.kind === "geometryCarry" ? target.bindingId : target.binderId;
      if (!ignoredBindingIds.has(bindingId) && geometryBindingEndpoint(bindingId)) add({
        kind: "geometry",
        from,
        to: geometryBindingEndpoint(bindingId)!,
        span: null,
        requiredness: guards.length ? "conditional" : "required",
        ...(guards.length ? { activation: { guards } } : {})
      }, occurrenceNamespace);
    } else if (target.kind === "forGroupOccurrence") {
      deferredStageEdges.push({...demandMetadata(),
        kind: "geometry",
        from,
        ownerId: target.templateElementId,
        ...(target.index?{generatedOccurrenceDemands:[{templateElementId:target.templateElementId,stagePath:target.stagePath??["final"],index:target.index}],...(orderedDirectAuthority?{targetSourceOrder:target.targetSourceOrder}:{})}:{}),
        retainedActivation,
        stagePath: target.stagePath ?? ["final"],
        span: null,
        requiredness: guards.length ? "conditional" : "required",
        ...(guards.length ? { activation: { guards } } : {}),
        occurrenceNamespace
      });
      if (target.index) addScalarProgramDependencies(from, target.index, guards, occurrenceNamespace, ignoredBindingIds);
    } else {
      deferredStageEdges.push({...demandMetadata(),
        kind: "geometry",
        from,
        ownerId: target.statementId,
        retainedActivation,
        stagePath: target.stagePath ?? ["final"],
        span: null,
        requiredness: guards.length ? "conditional" : "required",
        ...(guards.length ? { activation: { guards } } : {}),
        occurrenceNamespace
      });
    }
  };
  // Same compiler traversal, distinct phase root: a next operand that
  // reads a carry reaches the incoming binding, not that binding's next.
  if(bindingAnalysis)for(const plan of bindingVersions?.immutableForGroups?.values()??[]){
    for(const carry of plan.carries){
      const phase=phaseByBinding.get(carry.bindingId);if(!phase)continue;
      moduleCarryDemandOnly=true;
      try{addScalarProgramDependencies(phase.initializer,carry.initializer,[],`${plan.ownerStatementId}:${carry.bindingId}:initializer`);}
      finally{moduleCarryDemandOnly=false;}
      temporalCarryDemand=true;
      try{addScalarProgramDependencies(phase.next,carry.nextExpression,[],`${plan.ownerStatementId}:${carry.bindingId}:next`);}
      finally{temporalCarryDemand=false;}
    }
  }
  if(bindingAnalysis)for(const statement of scalarProgram?.statements??[]){
    const from=bindingEndpoint(bindingAnalysis,statement.bindingId);
    referencesInSelectedCollections(statement.declaration.initializer,scalarCollectionsById,false,undefined,(read,activation)=>addScalarCollectionRead(from,read,activation?.guards??[]));
  }
  for(const {elementId,source,namespace} of numericOccurrences.values())if(source.typedExpression){
    const from=elementEndpoint(elementsById,elementId,elementStatementIndex.get(elementId)??0);
    referencesInSelectedCollections(source.typedExpression,scalarCollectionsById,false,undefined,(read,activation)=>addScalarCollectionRead(from,read,activation?.guards??[],namespace));
  }
  for(const {from,target,namespace} of indexedGeometryInputReaders)
    addGeometryInputTargetDependency(from,target,[],namespace);
  for (const { from, target, occurrenceNamespace } of lineListCollections) {
    addGeometryInputTargetDependency(from, target, [], occurrenceNamespace);
  }
  // One typed dependency walker for lowered scalar carriers: control,
  // property expressions and template holes. Their exact element owner is
  // compiler supplied; no scope-wide permission or raw-name dependency.
  const scalarSiteOwner=(elementId:ElementId)=>elementEndpoint(elementsById,elementId,elementStatementIndex.get(elementId)??0);
  for(const {elementId,expression,namespace} of conditionOccurrences.values())
    addScalarProgramDependencies(scalarSiteOwner(elementId),expression,[],namespace,new Set(),"property-binding",true);
  for(const {elementId,parameterKey,source} of materializedPropertyBindings??[]){
    if(!elementsById.has(elementId))continue;
    const from=scalarSiteOwner(elementId),namespace=`${elementId}\0${parameterKey}`;
    if(source.kind==="expression")addScalarProgramDependencies(from,source.expression,[],namespace,new Set(),"property-binding",true);
    else if(source.kind==="binding"&&bindingAnalysis?.catalog.bindingsById.has(source.bindingId))add({
      kind:"property-binding",from,to:bindingEndpoint(bindingAnalysis,source.bindingId),span:source.span,
      reason:reasonFor(source.bindingId),requiredness:"required"
    },namespace);
  }
  for(const {elementId,template} of materializedTextTemplates??[]){
    if(!elementsById.has(elementId))continue;
    const from=scalarSiteOwner(elementId),namespace=`${elementId}\0text`;
    const loweredHoleStarts=new Set(template.segments.flatMap(segment=>segment.kind==="hole"&&segment.holeKind!=="numeric"?[segment.span.start]:[]));
    if(bindingAnalysis)for(const dependency of template.dependencies){
      if(loweredHoleStarts.has(dependency.holeSpan.start)||!bindingAnalysis.catalog.bindingsById.has(dependency.bindingId))continue;
      add({kind:"template-hole",from,to:bindingEndpoint(bindingAnalysis,dependency.bindingId),span:dependency.span,
        reason:reasonFor(dependency.bindingId),requiredness:"required"},namespace);
    }
    for(const segment of template.segments)if(segment.kind==="hole"&&segment.holeKind!=="numeric")
      addScalarProgramDependencies(from,segment.expression,[],`${namespace}:${segment.span.start}`,new Set(),"template-hole",true);
  }
  if (bindingAnalysis) for (const statement of scalarProgram?.statements ?? []) {
    const from = bindingEndpoint(bindingAnalysis, statement.bindingId);
    const logical=retainedLogicalSource(from)?logicalProjection(statement.declaration.initializer):undefined;
    geometryReferenceReadsIn(statement.declaration.initializer,false,scalarCollectionsById,(node,guards)=>addLoopMemberDemand(from,node,guards)).forEach(({target,guards},index)=>{
      if(target)addResolvedGeometryTargetDependency(from,target,guards,undefined,new Set(),true,logical?{guards:logical.geometryReads[index]?.guards??guards}:undefined);
    });
  }
  const materializedModuleElementIds = new Set(moduleMaterialization?.executionStatements.flatMap(entry =>
    entry.instancePath.length > 0 ? [entry.runtimeElementId] : []) ?? []);
  for (const { elementId, source, namespace } of numericOccurrences.values()) {
    if (!source.typedExpression) continue;
    const from = elementEndpoint(elementsById, elementId, elementStatementIndex.get(elementId) ?? 0);
    const logical=retainedLogicalSource(from)?logicalProjection(source.typedExpression):undefined;
    geometryReferenceReadsIn(source.typedExpression,false,scalarCollectionsById,(node,guards)=>addLoopMemberDemand(from,node,guards,namespace)).forEach(({target,guards},index)=>{
      if(target)addResolvedGeometryTargetDependency(from,target,guards,namespace,new Set(),true,logical?{guards:logical.geometryReads[index]?.guards??guards}:undefined);
    });
    const owner = elementsById.get(elementId);
    const parent = owner?.parentGroupId && elementsById.get(owner.parentGroupId);
    if (materializedModuleElementIds.has(elementId)) continue;
    if (!owner || owner.parentGroupId && (!parent || parent.type !== "group" || parent.parentGroupId) ||
        source.typedExpression.kind !== "collectionIndex" || !source.typedExpression.collectionValueId ||
        source.typedExpression.index.kind !== "numberLiteral" || source.typedExpression.index.value !== 0 ||
        scalarCollectionsById.get(source.typedExpression.collectionValueId)?.kind !== "if") continue;
    referencesInSelectedCollections(source.typedExpression, scalarCollectionsById, false, (member, activation) => {
      for (const property of geometryPropertiesIn(member)) {
        if (!property.geometryValueOccurrence || property.geometryValueOccurrence.instancePath.length !== 0) continue;
        const guards = [...(activation?.guards ?? []), ...(property.activation?.guards ?? [])];
        addGeometryValueDependency(from, property.geometryValueOccurrence, property.span, guards, namespace, "geometry-property");
      }
      const operands = geometryReferenceReadsIn(member);
      if (operands.some(({ target }) =>
        target?.kind === "geometryValue" && target.occurrence.instancePath.length === 0)) {
        for (const { target, guards } of operands) {
          if (!target || !(target.kind === undefined || target.kind === "drawable" ||
              target.kind === "geometryValue" && target.occurrence.instancePath.length === 0)) continue;
          addResolvedGeometryTargetDependency(from, target, [...(activation?.guards ?? []), ...guards], namespace);
        }
      }
    });
  }

  for (const [key, template] of textTemplates ?? []) {
    const statementIndex = Number(key.slice(0, key.indexOf(":")));
    const elementId = elementIdByStatementIndex.get(statementIndex);
    if (!elementId) continue;
    const from = elementEndpoint(elementsById, elementId, statementIndex);
    for (const segment of template.segments) {
      if (segment.kind !== "hole" || segment.holeKind === "numeric") continue;
      for (const { target, guards } of geometryReferenceReadsIn(segment.expression)) {
        if (target) addResolvedGeometryTargetDependency(from, target, guards, key);
      }
    }
  }

  for(const addSeed of indexedGeometryCarrySeeds)addSeed();
  const lazyGeometryValueOccurrenceKeys=new Set((geometryValueProgram??[]).filter(entry=>entry.lazy).map(entry=>geometryValueOccurrenceKey(entry.occurrence)));
  const addImmutableGeometryCarryPlanDependencies = (
    plan: ImmutableForGroupPlan,
    ownerElementId: ElementId,
    carry: NonNullable<ImmutableForGroupPlan["geometryCarries"]>[number],
    precise=false
  ) => {
    const from:TypedDependencyEndpoint = precise?phaseByBinding.get(carry.bindingId)!.next:elementEndpoint(
      elementsById,
      ownerElementId,
      elementStatementIndex.get(ownerElementId) ?? 0
    );
    const namespace = `${plan.ownerStatementId}:${carry.bindingId}:next`;
    const loopCarryBindingIds = new Set([
      ...plan.carries.map((candidate) => candidate.bindingId),
      ...(plan.geometryCarries ?? []).map((candidate) => candidate.bindingId)
    ]);
    const targetIsOwnedByLoop = (targetId: string, loopId = ownerElementId): boolean => {
      let current = elementsById.get(targetId);
      while (current?.parentGroupId) {
        if (current.parentGroupId === loopId) return true;
        current = elementsById.get(current.parentGroupId);
      }
      return false;
    };
    const targetDependency = (
      target: import("./typedExpressionAst").ScalarExpressionResolvedGeometryTarget,
      guards: readonly TypedDependencyActivationGuard[]
    ) => {
      if(target.kind==="loopMemberGeometry"){
        addLoopMemberDemand(from,target,guards,namespace);
        if(target.index)addScalarProgramDependencies(from,target.index,guards,namespace,loopCarryBindingIds);
        return;
      }
      if (target.kind === "geometryCollectionIndex") {
        // Conservative owner scheduling waits for external producers only;
        // members authored within this iteration are read from its incoming
        // or current frame, not by creating a loop-to-body dependency cycle.
        const skipMember=precise?undefined:(member:GeometryInputTarget)=>
          member.kind==="drawable"?targetIsOwnedByLoop(member.elementId):
          member.kind==="forGroupOccurrence"?targetIsOwnedByLoop(member.templateElementId):
          member.kind==="geometryValue"?lazyGeometryValueOccurrenceKeys.has(geometryValueOccurrenceKey(member.occurrence)):
          member.kind==="geometryCarry"?loopCarryBindingIds.has(member.bindingId):false;
        addResolvedGeometryTargetDependency(from,target,guards,namespace,precise?new Set():loopCarryBindingIds,false,undefined,skipMember);
        return;
      }
      if (target.kind === "geometryValue") {
        addGeometryValueDependency(from, target.occurrence, null, guards, namespace);
        return;
      }
      if (target.kind === "geometryCarry" || target.kind === "geometryValueForBinder") {
        const bindingId = target.kind === "geometryCarry" ? target.bindingId : target.binderId;
        if (loopCarryBindingIds.has(bindingId)&&!precise) return;
        const to = geometryBindingEndpoint(bindingId);
        if (!to) return;
        // Nested body carries are produced inside this loop; enclosing carries
        // are its incoming immutable views. Neither waits for the whole owner.
        if (!precise&&to.kind === "element" && (to.id === ownerElementId ||
            targetIsOwnedByLoop(to.id) || targetIsOwnedByLoop(ownerElementId, to.id))) return;
        add({
          kind: "geometry",
          from,
          to,
          span: null,
          requiredness: guards.length ? "conditional" : "required",
          ...(guards.length ? { activation: { guards } } : {})
        }, namespace);
        return;
      }
      if (target.kind === "forGroupOccurrence") {
        if (!targetIsOwnedByLoop(target.templateElementId)) {
          let current = elementsById.get(target.templateElementId);
          let generationOwner: ElementId | undefined;
          while (current?.parentGroupId) {
            current = elementsById.get(current.parentGroupId);
            if (current?.type === "forGroup") generationOwner = current.id;
          }
          if (generationOwner) add({ kind: "geometry", from,
            to: elementEndpoint(elementsById, generationOwner, elementStatementIndex.get(generationOwner) ?? 0),
            span: null, requiredness: guards.length ? "conditional" : "required",
            ...(guards.length ? { activation: { guards } } : {}) }, namespace);
        }
        if (precise||!targetIsOwnedByLoop(target.templateElementId)) deferredStageEdges.push({...demandMetadata(),
          kind: "geometry",
          from,
          ownerId: target.templateElementId,
          stagePath: target.stagePath ?? ["final"],
          span: null,
          requiredness: guards.length ? "conditional" : "required",
          ...(guards.length ? { activation: { guards } } : {}),
          occurrenceNamespace: namespace
        });
        if (target.index) addScalarProgramDependencies(from, target.index, guards, namespace);
        return;
      }
      if (!precise&&targetIsOwnedByLoop(target.statementId)) return;
      deferredStageEdges.push({...demandMetadata(),
        kind: "geometry",
        from,
        ownerId: target.statementId,
        stagePath: target.stagePath ?? ["final"],
        span: null,
        requiredness: guards.length ? "conditional" : "required",
        ...(guards.length ? { activation: { guards } } : {}),
        occurrenceNamespace: namespace
      });
    };
    const visit = (
      targetPlan: ImmutableGeometryCarryTargetPlan,
      guards: readonly TypedDependencyActivationGuard[]
    ): void => {
      if (targetPlan.kind === "if") {
        addScalarProgramDependencies(from, targetPlan.condition, guards, namespace);
        const selected = targetPlan.condition.kind === "booleanLiteral" ? targetPlan.condition.value : undefined;
        const controllerId = `geometry-carry:${namespace}:if:${targetPlan.condition.span.start}`;
        visit(targetPlan.thenTarget, [...guards, {
          controllerId,
          branch: "then",
          ...(selected === undefined
            ? { controllerExpression: targetPlan.condition }
            : { staticSelection: selected ? "selected" : "unselected" })
        }]);
        visit(targetPlan.elseTarget, [...guards, {
          controllerId,
          branch: "else",
          ...(selected === undefined
            ? { controllerExpression: targetPlan.condition }
            : { staticSelection: selected ? "unselected" : "selected" })
        }]);
        return;
      }
      if (targetPlan.kind === "match") {
        addScalarProgramDependencies(from, targetPlan.scrutinee, guards, namespace);
        const selectedLabel = targetPlan.scrutinee.kind === "choiceLiteral"
          ? targetPlan.scrutinee.value
          : targetPlan.scrutinee.kind === "noneLiteral" ? "none" : undefined;
        const controllerId = `geometry-carry:${namespace}:match:${targetPlan.scrutinee.span.start}`;
        targetPlan.arms.forEach((arm) => visit(arm.target, [...guards, {
          controllerId,
          branch: `match:${arm.label}`,
          ...(selectedLabel === undefined
            ? { controllerExpression: targetPlan.scrutinee }
            : { staticSelection: arm.label === selectedLabel ? "selected" : "unselected" })
        }]));
        return;
      }
      if (targetPlan.kind === "geometryValueConstruction") {
        const entry: GeometryValueProgramEntry = {
          sourceStatementId: targetPlan.sourceStatementId,
          sourceStatementIndex: targetPlan.sourceStatementIndex,
          declaredInterfaceType: targetPlan.geometryType,
          occurrence: targetPlan.occurrence,
          sourceExecutionPosition: targetPlan.sourceStatementIndex,
          executionPosition: targetPlan.sourceStatementIndex,
          construction: targetPlan.construction
        };
        for (const dependency of geometryValueProgramDependencies(entry)) {
          const mergedGuards = [...guards, ...dependency.guards];
          if (dependency.kind === "scalar") {
            addScalarProgramDependencies(from, dependency.expression, mergedGuards, namespace, precise?new Set():loopCarryBindingIds,geometryScalarDependencyKind(dependency));
          } else if (dependency.kind === "collection") {
            addGeometryInputTargetDependency(from, dependency.target, mergedGuards, namespace);
          } else {
            addProgramTargetDependency(from, dependency.target, mergedGuards, namespace, precise?new Set():loopCarryBindingIds);
          }
        }
        return;
      }
      targetDependency(targetPlan, guards);
    };
    visit(carry.nextTarget, []);
  };
  for (const plan of bindingVersions?.immutableForGroups?.values() ?? []) {
    const ownerElementId = rootForGroupElementIdByStatementId.get(plan.ownerStatementId) ??
      moduleForGroupExecutionStatementByOwnerStatementId.get(plan.ownerStatementId)?.runtimeElementId;
    if (!ownerElementId) continue;
    const from = elementEndpoint(elementsById, ownerElementId, elementStatementIndex.get(ownerElementId) ?? 0);
    for (const carry of plan.geometryCollectionCarries ?? []) {
      const call=moduleBindingOwnerById?.get(carry.bindingId);
      moduleConservativeSchedulingOwner=call;
      // Keep ordinary scheduling conservative without expanding sparse Module
      // demand: actual selected member edges remain owned by the phase visitor.
      try {
        for (const source of [carry.initializer, carry.next]) {
          const node = source.kind === "node" ? source.node : geometryCollectionNodesByValueId?.get(source.valueId);
          // Snapshotting a collection captures identities, not selected geometry.
          // Initializer and next snapshots may capture external eager values.
          // Only an unconditional eager value needs release here. Conditional and
          // lazy leaves keep their existing consumer-owned activation boundary.
          if (node) for (const dependency of geometryInputTargetsInCollectionNode(node, undefined, geometryCollectionNodesByValueId,
            (mapped, guards) => addGeometryRangeBounds(from, mapped, guards, `${plan.ownerStatementId}:${carry.bindingId}:range-source`)
          )) {
            for (const [index, guard] of dependency.guards.entries()) {
              if (guard.controllerExpression) addScalarProgramDependencies(from, guard.controllerExpression, dependency.guards.slice(0, index), `${plan.ownerStatementId}:${carry.bindingId}:selector`);
            }
            const target = dependency.target;
            if (dependency.guards.length || target.kind !== "geometryValue") continue;
            if (geometryValueProgram?.some(entry => geometryValueOccurrenceKey(entry.occurrence) === geometryValueOccurrenceKey(target.occurrence) && entry.lazy)) continue;
            addGeometryInputTargetDependency(from, target, [], `${plan.ownerStatementId}:${carry.bindingId}:${source === carry.initializer ? "initializer" : "next"}`);
          }
        }
      } finally {
        moduleConservativeSchedulingOwner=undefined;
      }
    }
    for (const carry of plan.geometryCarries ?? []) {
      const call=moduleBindingOwnerById?.get(carry.bindingId);
      moduleConservativeSchedulingOwner=call;
      try{addImmutableGeometryCarryPlanDependencies(plan,ownerElementId,carry);}finally{moduleConservativeSchedulingOwner=undefined;}
      if(call){
        temporalCarryDemand=true;
        try{addImmutableGeometryCarryPlanDependencies(plan,ownerElementId,carry,true);}finally{temporalCarryDemand=false;}
      }
    }
  }
  for (const entry of geometryValueProgram ?? []) {
    const from = geometryValueEndpointsByOccurrence.get(geometryValueOccurrenceKey(entry.occurrence));
    if (!from) continue;
    const occurrenceNamespace = geometryValueOccurrenceKey(entry.occurrence);
    for (const dependency of geometryValueProgramDependencies(entry)) {
      if (dependency.kind === "scalar") addScalarProgramDependencies(from, dependency.expression, dependency.guards, occurrenceNamespace,new Set(),geometryScalarDependencyKind(dependency));
      else if (dependency.kind === "collection") addGeometryInputTargetDependency(from, dependency.target, dependency.guards, occurrenceNamespace);
      else addProgramTargetDependency(from, dependency.target, dependency.guards, occurrenceNamespace);
    }
    if (entry.occurrence.instancePath.length > 0 &&
        moduleExportedGeometryValueStatementIds?.has(entry.sourceStatementId)) {
      const moduleInstance = moduleMaterialization?.executionStatements.find((candidate) =>
        candidate.type === "moduleInstance" &&
        JSON.stringify(candidate.instancePath) === JSON.stringify(entry.occurrence.instancePath)
      );
      if (moduleInstance) {
        add({
          kind: "geometry",
          from: elementEndpoint(elementsById, moduleInstance.runtimeElementId, moduleInstance.sourceStatementIndex),
          to: from,
          span: null,
          requiredness: "required",
          moduleCompletion: "eager-export"
        });
      }
    }
  }
  // Recurrence reads enqueue a phase access, and the existing collection
  // visitor follows that exact member/length through source descriptors.
  // Identical accesses share phase roots, including self/mutual recurrence.
  const processScalarCarryAccess=({read,initializer,next,carry}:(typeof pendingScalarCarryAccesses)[number])=>{
    for(const [from,valueId,temporal] of [[initializer,carry.initializerValueId,false],[next,carry.nextValueId,true]] as const){
      moduleCarryDemandOnly=!temporal;temporalCarryDemand=temporal;
      try{
        const span={start:0,end:0},placeholder:TypedScalarExpression={kind:"numberLiteral",span,value:0,type:{kind:"number"}};
        for(const reference of referencesInSelectedCollections(placeholder,scalarCollectionsById,false,
          (expression,activation)=>addScalarProgramDependencies(from,expression,activation?.guards??[],carry.bindingId),
          (child,activation)=>addScalarCollectionRead(from,child,activation?.guards??[],carry.bindingId),{...read,valueId})){
          if(reference.bindingId&&bindingAnalysis?.catalog.bindingsById.has(reference.bindingId))add({kind:"initializer",from,to:bindingEndpoint(bindingAnalysis,reference.bindingId),span:reference.span,
            requiredness:reference.lazy?"conditional":"required",...(reference.activation?{activation:reference.activation}:{})},carry.bindingId);
        }
      }finally{moduleCarryDemandOnly=false;temporalCarryDemand=false;}
    }
  };
  const processGeometryCarryAccess=({index,initializer,next,carry}:(typeof pendingGeometryCarryAccesses)[number])=>{
    for(const [from,source,temporal] of [[initializer,carry.initializer,false],[next,carry.next,true]] as const){
      moduleCarryDemandOnly=!temporal;temporalCarryDemand=temporal;
      try{
        if(source.kind==="value")addGeometryCollectionCarryRead(from,source.valueId,index,[],carry.bindingId);
        const node=source.kind==="node"?source.node:geometryCollectionNodesByValueId?.get(source.valueId);
        if(node){
          const selected=index?.kind==="numberLiteral"?index.value:undefined;
          addGeometryCollectionNodeDependencies(from,node,selected,[],carry.bindingId,index&&selected===undefined?indexSelector(from,carry.collectionValueId,null,index,carry.bindingId):undefined);
        }
      }finally{moduleCarryDemandOnly=false;temporalCarryDemand=false;}
    }
  };
  // The loop-member consumer needs the selected input value at the actual
  // binder frame, not the Mark drawable. Join the existing typed collection
  // producer to the lexical loop owner before generated frame execution.
  const loopMemberSourceKeys=new Set<string>();
  for(const {target,index,guards,namespace} of loopMemberSourcePrerequisites){
    const owner=elementsById.get(target.binderOwnerElementId);
    if(owner?.type!=="forGroup"||!owner.iterationSourceValueId||guards.some(guard=>guard.staticSelection==="unselected"))continue;
    const collection=geometryCollectionNodesByValueId?.get(owner.iterationSourceValueId);
    const optional=optionalGeometryIterationSources?.get(owner.iterationSourceValueId);
    if(!collection&&!optional)continue;
    const singleLoop=target.templateOwnerElementId===target.executionOwnerElementId;
    const ordinal=singleLoop?(index?.kind==="numberLiteral"?index.value:index===null?0:undefined):undefined;
    const source=elementEndpoint(elementsById,owner.id,elementStatementIndex.get(owner.id)??0);
    const key=encodeIdentityTuple([owner.id,JSON.stringify(index),String(ordinal),JSON.stringify(guards)]);
    if(loopMemberSourceKeys.has(key))continue;
    loopMemberSourceKeys.add(key);
    const selector=singleLoop&&ordinal===undefined?indexSelector(source,owner.iterationSourceValueId,null,index,namespace):undefined;
    addGeometryCollectionOwnerDependency(source,owner.iterationSourceValueId,guards,namespace);
    if(collection)addGeometryCollectionNodeDependencies(source,collection,ordinal,guards,namespace,selector);
    else if(optional)optional.members.forEach((member,memberOrdinal)=>{
      if(member.kind!=="some"||(ordinal!==undefined&&ordinal!==memberOrdinal))return;
      withDemandIndex(selector?{selector,ordinal:memberOrdinal}:undefined,
        ()=>addGeometryInputTargetDependency(source,member.target,guards,namespace));
    });
  }
  let scalarCursor=0,geometryCursor=0;
  while(scalarCursor<pendingScalarCarryAccesses.length||geometryCursor<pendingGeometryCarryAccesses.length){
    if(scalarCursor<pendingScalarCarryAccesses.length)processScalarCarryAccess(pendingScalarCarryAccesses[scalarCursor++]!);
    if(geometryCursor<pendingGeometryCarryAccesses.length)processGeometryCarryAccess(pendingGeometryCarryAccesses[geometryCursor++]!);
  }
  for (const deferred of deferredGeometryValueEdges) {
    const to = geometryValueEndpointsByOccurrence.get(geometryValueOccurrenceKey(deferred.occurrence));
    if (!to) continue;
    add({
      kind: deferred.kind ?? "geometry",
      from: deferred.from,
      to,
      span: deferred.span,
      requiredness: deferred.requiredness,
      ...(deferred.activation ? { activation: deferred.activation } : {}),
      ...(deferred.temporalCarryDemand?{temporalCarryDemand:true as const}:{}),
      ...(deferred.moduleCarryDemandOnly?{moduleCarryDemandOnly:true as const}:{}),
      ...(deferred.moduleConservativeSchedulingOwner?{moduleConservativeSchedulingOwner:deferred.moduleConservativeSchedulingOwner}:{}),
      ...(deferred.demandIndexAlternatives ? {demandIndexAlternatives:deferred.demandIndexAlternatives}:{})
    }, deferred.occurrenceNamespace);
  }
  // A generated primitive's template stage is not an independently scheduled
  // root drawable. Every reader outside its actual frame must wait for the
  // enclosing expansion owner as well as the selected stage. In particular,
  // a dependency-first schedule must not move a Module consumer before its
  // caller's loop simply because the leaf template ranks earlier.
  const loopOwnersOfElement = (id:ElementId):ElementId[] => {
    const result:ElementId[]=[];
    const visited=new Set<ElementId>();
    let current=elementsById.get(id);
    while(current&&!visited.has(current.id)){
      visited.add(current.id);
      if(current.type==="forGroup")result.push(current.id);
      current=current.parentGroupId?elementsById.get(current.parentGroupId):undefined;
    }
    return result.reverse();
  };
  const loopElementForOwner=(owner:string)=>rootForGroupElementIdByStatementId.get(owner)??
    moduleForGroupExecutionStatementByOwnerStatementId.get(owner)?.runtimeElementId??owner;
  const loopByBinder=new Map<string,ElementId>();
  for(const [owner,id] of rootForGroupElementIdByStatementId)loopByBinder.set(`binding:iteration:${owner}`,id);
  for(const [owner,control] of bindingVersions?.moduleForGroupExecutionOwnersByStatementId??[]){
    if(control.iterationBindingId)loopByBinder.set(control.iterationBindingId,loopElementForOwner(owner));
  }
  const valueFrameOwners=new Map((geometryValueProgram??[]).map(entry=>[geometryValueOccurrenceKey(entry.occurrence),entry.frameOwnerIds??[]]));
  const scalarFrameOwners=new Map((scalarProgram?.statements??[]).flatMap(row=>row.iterationOwnerBindingId?
    [[row.bindingId,row.iterationOwnerBindingId] as const]:[]));
  const loopsOfEndpoint=(endpoint:TypedDependencyEndpoint):Set<ElementId>|undefined=>{
    if(endpoint.kind==="element")return new Set(loopOwnersOfElement(endpoint.id));
    if(endpoint.kind==="geometry-stage"||endpoint.kind==="transformation-recipe"||endpoint.kind==="style-property")
      return new Set(loopOwnersOfElement(endpoint.ownerId));
    if(endpoint.kind==="geometry-value"){
      const owners=valueFrameOwners.get(endpoint.id as ReturnType<typeof geometryValueOccurrenceKey>);
      return owners?new Set(owners.flatMap(owner=>loopOwnersOfElement(loopElementForOwner(owner)))):undefined;
    }
    if(endpoint.kind==="binding"||endpoint.kind==="version"){
      const id=endpoint.kind==="binding"?endpoint.id:endpoint.bindingId;
      const version=endpoint.kind==="version"?bindingVersions?.versionsById.get(endpoint.id):
        (bindingVersions?.versionIdsByBindingId.get(id)??[]).map(versionId=>bindingVersions?.versionsById.get(versionId)).find(value=>value!==undefined);
      if(version)return new Set(version.control.ownerChain.flatMap(owner=>owner.kind==="forGroup"?loopOwnersOfElement(loopElementForOwner(owner.ownerStatementId)):[]));
      const binder=scalarFrameOwners.get(id),owner=binder?loopByBinder.get(binder):undefined;
      return binder&&!owner?undefined:new Set(owner?loopOwnersOfElement(owner):[]);
    }
    return undefined;
  };
  const addGenerationOwnerDependency=(deferred:(typeof deferredGenerationEdges)[number])=>{
    const readerLoops=loopsOfEndpoint(deferred.from);
    const producerLoop=readerLoops&&loopOwnersOfElement(deferred.ownerId).find(owner=>!readerLoops.has(owner));
    if(!producerLoop||producerLoop===deferred.ownerId)return false;
    add({
      // The scheduling prerequisite is the same loop owner regardless
      // of whether the consuming expression reads a point or a property.
      // Reuse the existing generated-owner geometry edge identity.
      kind:"geometry",from:deferred.from,
      to:elementEndpoint(elementsById,producerLoop,elementStatementIndex.get(producerLoop)??0),
      span:null,requiredness:deferred.requiredness,
      ...(deferred.activation?{activation:deferred.activation}:{}),
      ...(deferred.temporalCarryDemand?{temporalCarryDemand:true as const}:{}),
      ...(deferred.moduleCarryDemandOnly?{moduleCarryDemandOnly:true as const}:{}),
      ...(deferred.moduleConservativeSchedulingOwner?{moduleConservativeSchedulingOwner:deferred.moduleConservativeSchedulingOwner}:{}),
      ...(deferred.demandIndexAlternatives?{demandIndexAlternatives:deferred.demandIndexAlternatives}:{}),
      ...(deferred.generatedOccurrenceDemands?{generatedOccurrenceDemands:deferred.generatedOccurrenceDemands.flatMap(request=>
        (deferred.demandIndexAlternatives??[[]]).map(requirements=>({...request,requirements})))}:{})
    },deferred.occurrenceNamespace);
    return true;
  };
  for(const deferred of deferredGenerationEdges){
    if(addGenerationOwnerDependency(deferred)||!isGeneratedModuleScopedTemplate(deferred.ownerId)||deferred.targetSourceOrder===undefined||deferred.temporalCarryDemand||deferred.moduleCarryDemandOnly||deferred.moduleConservativeSchedulingOwner)continue;
    const sourceEndpointId=typedDependencyEndpointId(deferred.from),reads=orderedGeneratedOccurrenceReads.get(sourceEndpointId)??[];
    for(const request of deferred.generatedOccurrenceDemands??[]){
      reads.push({sourceEndpointId,templateElementId:request.templateElementId,index:request.index,stagePath:request.stagePath,targetSourceOrder:deferred.targetSourceOrder,
        ...((deferred.retainedActivation??deferred.activation)?{activation:scopeActivationToSource(deferred.retainedActivation??deferred.activation,deferred.from,deferred.occurrenceNamespace)}:{})});
    }
    if(reads.length)orderedGeneratedOccurrenceReads.set(sourceEndpointId,reads);
  }
  const directStageIdentities=new Set<string>(),indexedStageReads=new Map<string,OrderedGeneratedOccurrenceRead[]>();
  for (const deferred of deferredStageEdges) {
    const hasGenerationOwner=addGenerationOwnerDependency(deferred);
    const paint = paintEndpoint(deferred.ownerId, deferred.styleProperty);
    if (paint) add({
      kind: "geometry-property", from: deferred.from, to: paint, span: deferred.span,
      requiredness: deferred.requiredness,
      ...(deferred.activation ? { activation: deferred.activation } : {}),
      ...(deferred.temporalCarryDemand?{temporalCarryDemand:true as const}:{}),
      ...(deferred.moduleCarryDemandOnly?{moduleCarryDemandOnly:true as const}:{}),
      ...(deferred.moduleConservativeSchedulingOwner?{moduleConservativeSchedulingOwner:deferred.moduleConservativeSchedulingOwner}:{}),
      ...(deferred.demandIndexAlternatives ? {demandIndexAlternatives:deferred.demandIndexAlternatives}:{})
    }, deferred.occurrenceNamespace);
    const stageEdge:TypedDependencyEdge={
      kind: deferred.kind,
      from: deferred.from,
      to: stageEndpoint({ ownerId: deferred.ownerId, stagePath: deferred.stagePath }),
      ...(hasGenerationOwner&&deferred.generatedOccurrenceDemands?.length?{generatedSelectionStage:true as const}:{}),
      span: deferred.span,
      requiredness: deferred.requiredness,
      ...(deferred.activation ? { activation: deferred.activation } : {}),
      ...(deferred.temporalCarryDemand?{temporalCarryDemand:true as const}:{}),
      ...(deferred.moduleCarryDemandOnly?{moduleCarryDemandOnly:true as const}:{}),
      ...(deferred.moduleConservativeSchedulingOwner?{moduleConservativeSchedulingOwner:deferred.moduleConservativeSchedulingOwner}:{}),
      ...(deferred.demandIndexAlternatives ? {demandIndexAlternatives:deferred.demandIndexAlternatives}:{})
    };
    const activation=deferred.activation?scopeActivationToSource(deferred.activation,deferred.from,deferred.occurrenceNamespace):undefined;
    const identity=typedDependencyEdgeIdentity({...stageEdge,activation});
    const indexedMetadata=!hasGenerationOwner&&(deferred.from.kind==="binding"||deferred.from.kind==="element"||deferred.from.kind==="version")&&isGeneratedModuleScopedTemplate(deferred.ownerId)&&deferred.targetSourceOrder!==undefined&&!!deferred.generatedOccurrenceDemands?.length&&
       !deferred.temporalCarryDemand&&!deferred.moduleCarryDemandOnly&&!deferred.moduleConservativeSchedulingOwner;
    if(indexedMetadata){
      const sourceEndpointId=typedDependencyEndpointId(deferred.from),reads=orderedGeneratedOccurrenceReads.get(sourceEndpointId)??[];
      const indexed=indexedStageReads.get(identity)??[];
      for(const request of deferred.generatedOccurrenceDemands??[]){
        const read:OrderedGeneratedOccurrenceRead={sourceEndpointId,templateElementId:request.templateElementId,index:request.index,stagePath:request.stagePath,
          targetSourceOrder:deferred.targetSourceOrder!,stageFenceOnly:true,stageEdgeKind:deferred.kind,stageActivation:activation??{guards:[]},...((deferred.retainedActivation??deferred.activation)?{activation:scopeActivationToSource(deferred.retainedActivation??deferred.activation,deferred.from,deferred.occurrenceNamespace)}:{})};
        reads.push(read);indexed.push(read);
      }
      orderedGeneratedOccurrenceReads.set(sourceEndpointId,reads);indexedStageReads.set(identity,indexed);
    }else directStageIdentities.add(identity);
    if(!indexedMetadata)registerLogicalActivation(stageEdge,deferred.occurrenceNamespace,deferred.retainedActivation??stageEdge.activation??{guards:[]});
    add(stageEdge,deferred.occurrenceNamespace);
  }
  for(const [identity,reads] of indexedStageReads)if(directStageIdentities.has(identity))for(const read of reads)delete read.stageFenceOnly;
  // A loop evaluates its templates within the loop's own scheduler turn.
  // The owner must wait for each external input of a named-copy template.
  const frameCopies = (geometryValueProgram ?? []).filter(entry =>
    entry.construction.kind === "transformCopy" && entry.frameOwnerIds?.length);
  if (frameCopies.length > 0) {
    const valueEdges = new Map<string, TypedDependencyEdge[]>();
    for (const edge of edges) {
      if (edge.from.kind !== "geometry-value") continue;
      const direct = valueEdges.get(edge.from.id) ?? [];
      direct.push(edge);
      valueEdges.set(edge.from.id, direct);
    }
    for (const entry of frameCopies) {
      const occurrence = geometryValueOccurrenceKey(entry.occurrence);
      for (const frameId of entry.frameOwnerIds ?? []) {
        const ownerId = rootForGroupElementIdByStatementId.get(frameId) ??
          moduleForGroupExecutionStatementByOwnerStatementId.get(frameId)?.runtimeElementId ?? frameId;
        if (elementsById.get(ownerId)?.type !== "forGroup") continue;
        const from = elementEndpoint(elementsById, ownerId, elementStatementIndex.get(ownerId) ?? 0);
        for (const edge of valueEdges.get(occurrence) ?? []) {
          if (edge.to.kind !== "geometry-stage") continue;
          let input = elementsById.get(edge.to.ownerId);
          while (input && input.id !== ownerId && input.parentGroupId) input = elementsById.get(input.parentGroupId);
          if (input?.id === ownerId) continue;
          add({ ...edge, from }, occurrence);
        }
      }
    }
  }
  for (const [recipeIndex, recipe] of recipes.entries()) {
    const target = recipe.targets[0];
    if (!target) continue;
    const recipeEndpoint: TypedDependencyEndpoint = {
      kind: "transformation-recipe",
      id: `recipe:${recipe.id}`,
      name: recipe.construction,
      ownerId: target.ownerId,
      branchKey: recipeBranchKey(recipe),
      statementIndex: recipe.sourceStatementIndex
    };
    recipeEndpoints.set(recipeIndex, recipeEndpoint);
    endpointById.set(endpointId(recipeEndpoint), recipeEndpoint);
    // Even a skipped operation must publish its unchanged source-position
    // checkpoint. Wait for the exact enclosing controller before consumers
    // can observe the recipe's output.
    for (const guard of recipe.runtimeConditionalGuards ?? []) {
      if (!elementsById.has(guard.controllerId)) continue;
      add({ kind: "geometry", from: recipeEndpoint,
        to: elementEndpoint(elementsById, guard.controllerId, elementStatementIndex.get(guard.controllerId) ?? 0),
        span: null, requiredness: "required" });
    }
    const branchKeys = recipeBranchKeys(recipe);
    const predecessors = recipes
      .slice(0, recipeIndex)
      .map((prior, priorIndex) => ({ prior, priorIndex }))
      .filter(({ prior }) => recipeBranchKeys(prior).some((branchKey) => branchKeys.includes(branchKey)))
      .map(({ priorIndex }) => priorIndex);
    const prerequisites = recipe.targets.map((target) => {
      if (target.stagePath.length > 0) return targetDependency(target);
      return {
        ownerId: target.ownerId,
        occurrenceIndex: target.occurrenceIndex,
        // Bare target syntax is ownership, not a value read. The predecessor
        // list carries same-branch local ordering for later root recipes;
        // every root target's construction prerequisite remains Base.
        stagePath: ["base"]
      };
    });
    const recipeScalarBindings = (transformationNumericBindings ?? []).filter((binding) => binding.recipeId === recipe.id);
    const typedArgumentDependencies = recipeScalarBindings.flatMap(({ binding }) =>
      binding.typedExpression && binding.expression.includes("#")
        ? geometryPropertiesIn(binding.typedExpression).flatMap(reference =>
            reference.elementId && !reference.lazy ? [{ ownerId: reference.elementId, stagePath: reference.stagePath ?? ["final"] }] : [])
        : []);
    // Builtins carry their own resolved targets, including an exact earlier
    // stage for a self-read. No source-spelling check applies to these operands.
    const measurementDependencies = recipeScalarBindings.flatMap(({ binding }) => {
      if (!binding.typedExpression) return [];
      return recipe.runtimeInstancePath
        ? (binding.references.length === 0 ? eagerDirectPathDistanceRecipeDependencies(binding.typedExpression) ?? [] : [])
        : eagerRecipeMeasurementDependencies(binding.typedExpression) ?? [];
    });
    const argumentDependencies = dedupe([...operationDependencies(recipe.operation), ...typedArgumentDependencies, ...measurementDependencies],
      (dependency) => `${dependency.ownerId}|${dependency.stagePath.join(".")}`);
    const geometryValuePrerequisites = dedupe(pointAnchorsIn(recipe.operation).flatMap(anchor => anchor.mode === "geometryValue" ? [anchor.occurrence] : []), geometryValueOccurrenceKey);
    for (const occurrence of geometryValuePrerequisites) addGeometryValueDependency(recipeEndpoint, occurrence, null, []);
    const scalarPrerequisites = dedupe(
      recipeScalarBindings.flatMap((binding) => binding.binding.references.map((reference) => reference.bindingId)),
      (bindingId) => bindingId
    );
    const outputStages = recipe.targets.flatMap((target) => {
      const stagePath = recipe.stageName
        ? [...target.stagePath, recipe.stageName]
        : [...target.stagePath, "final"];
      const output = { ownerId: target.ownerId, occurrenceIndex: target.occurrenceIndex, stagePath };
      return recipe.stageName
        ? [
            output,
            ...((target.stagePath.length === 0 && target.occurrenceIndex === undefined)
              ? [collisionSafeRootRecipeStage(recipe,target.ownerId,recipesByOwner.get(target.ownerId)??[],directLineCollisionOwners.has(target.ownerId))].flatMap(alias => alias ? [{ ...output, stagePath: [alias] }] : [])
              : []),
            ...(target.occurrenceIndex !== undefined ? [{ ...output, occurrenceIndex: undefined }] : []),
            { ...output, stagePath: [...stagePath, "final"] },
            ...(target.stagePath.length === 0 ? [{ ...output, stagePath: ["final"] }] : [])
          ]
        : [output];
    });
    const plan = {
      recipeId: recipe.id,
      recipeIndex,
      branchKey: recipeBranchKey(recipe),
      branchKeys,
      statementIndex: recipe.sourceStatementIndex,
      ownerIds: dedupe(recipe.targets.map((target) => target.ownerId), (value) => value),
      prerequisites,
      argumentDependencies,
      scalarPrerequisites,
      ...(geometryValuePrerequisites.length ? { geometryValuePrerequisites } : {}),
      predecessorRecipeIndices: predecessors,
      outputStages
    } satisfies TypedTransformationDependencyPlan;
    transformationPlans.push(plan);
    for (const prerequisite of prerequisites) addStageDependency(recipeEndpoint, prerequisite);
    for (const dependency of argumentDependencies) addStageDependency(recipeEndpoint, dependency);
    for (const binding of recipeScalarBindings) for (const reference of binding.binding.references) {
      add({
        kind: "numeric-expression",
        from: recipeEndpoint,
        to: bindingEndpoint(bindingAnalysis!, reference.bindingId),
        span: reference.span,
        reason: reasonFor(reference.bindingId),
        requiredness: "required"
      }, `${recipe.id}:${binding.parameterPath}`);
    }
    for (const priorIndex of predecessors) {
      const priorEndpoint = recipeEndpoints.get(priorIndex);
      if (priorEndpoint) add({ kind: "geometry", from: recipeEndpoint, to: priorEndpoint, span: null, requiredness: "required" });
    }
    for (const output of outputStages) {
      add({ kind: "geometry", from: stageEndpoint(output), to: recipeEndpoint, span: null, requiredness: "required" });
    }
  }
  const rootOwners = new Set<ElementId>();
  for (const recipe of recipes) {
    for (const target of recipe.targets) if (target.stagePath.length === 0) rootOwners.add(target.ownerId);
  }
  for (const ownerId of rootOwners) {
    const final = { ownerId, stagePath: ["final"] };
    const finalEndpoint = stageEndpoint(final);
    const ownerRecipes = recipes.filter((recipe) => recipe.targets.some((target) =>
      target.ownerId === ownerId && target.stagePath.length === 0
    ));
    const last = ownerRecipes.at(-1);
    const lastIndex = last ? recipes.indexOf(last) : -1;
    const lastPlan = lastIndex >= 0 ? transformationPlans.find((plan) => plan.recipeIndex === lastIndex) : undefined;
    const lastOutput = lastPlan?.outputStages.find((output) =>
      output.ownerId === ownerId && output.stagePath.length === 1 && output.stagePath[0] === "final"
    );
    const finalOutput = lastOutput ?? { ownerId, stagePath: ["base"] };
    if (stageEndpointId(finalOutput.ownerId, finalOutput.occurrenceIndex, finalOutput.stagePath) !==
        stageEndpointId(final.ownerId, undefined, final.stagePath)) {
      addStageDependency(finalEndpoint, finalOutput);
    }
  }
  const ownersWithRootRecipe = new Set(
    recipes
      .flatMap((recipe) => recipe.targets.filter((target) => target.stagePath.length === 0).map((target) => target.ownerId))
  );
  for (const element of elements) {
    const construction = elementEndpoint(elementsById, element.id, elementStatementIndex.get(element.id) ?? 0);
    const base = { ownerId: element.id, stagePath: ["base"] };
    add({ kind: "geometry", from: stageEndpoint(base), to: construction, span: null, requiredness: "required" });
    if (!ownersWithRootRecipe.has(element.id)) {
      addStageDependency(stageEndpoint({ ownerId: element.id, stagePath: ["final"] }), base, "geometry");
    }
  }

  // A consumer of one exported member must wait for the owning instance's
  // entire materialization boundary. The snapshot already owns the canonical
  // instance identity and descendant set; this adds that prerequisite to the
  // same graph used by both evaluator schedulers.
  const instancePathById = new Map(
    (moduleMaterialization?.executionStatements ?? [])
      .filter((entry) => entry.type === "moduleInstance" || entry.runtimeIdentity?.kind === "moduleBody")
      .map((entry) => [
        entry.runtimeElementId,
        entry.runtimeIdentity?.path ?? entry.runtimeInstancePath ?? entry.instancePath
      ] as const)
  );
  const geometryValuePathByEndpointId = new Map<string, readonly string[]>(
    (geometryValueProgram ?? []).map((entry) => [
      `geometry-value:${geometryValueOccurrenceKey(entry.occurrence)}`,
      entry.occurrence.instancePath
    ] as const)
  );
  const instancePathFor = (snapshot: ModuleMaterialization["instanceBaseGeometrySnapshots"][number]) =>
    snapshot.instancePath ?? instancePathById.get(snapshot.instanceId) ?? [];
  const pathStartsWith = (path: readonly string[] | undefined, prefix: readonly string[]) =>
    Boolean(path && path.length >= prefix.length && prefix.every((part, index) => path[index] === part));
  const endpointBelongsToInstance = (
    endpoint: TypedDependencyEndpoint,
    snapshot: ModuleMaterialization["instanceBaseGeometrySnapshots"][number],
    instancePath: readonly string[]
  ) => {
    if (endpoint.kind === "element") {
      return endpoint.id === snapshot.instanceId || snapshot.descendantIds.includes(endpoint.id) ||
        pathStartsWith(instancePathById.get(endpoint.id), instancePath);
    }
    if (endpoint.kind === "geometry-stage" || endpoint.kind === "transformation-recipe" || endpoint.kind === "style-property") {
      return snapshot.descendantIds.includes(endpoint.ownerId) ||
        pathStartsWith(instancePathById.get(endpoint.ownerId), instancePath);
    }
    if (endpoint.kind === "geometry-value") {
      return pathStartsWith(geometryValuePathByEndpointId.get(endpointId(endpoint)), instancePath);
    }
    if (endpoint.kind === "binding" || endpoint.kind === "version") {
      const bindingId = endpoint.kind === "binding" ? endpoint.id : endpoint.bindingId;
      return bindingId.startsWith(`module-binding:${encodeIdentityTuple(["local", ...instancePath])}`);
    }
    if (endpoint.kind === "module-occurrence") {
      const endpointInstanceId = endpoint.id.replace(/^module-occurrence:/, "");
      return endpointInstanceId === snapshot.instanceId ||
        pathStartsWith(instancePathById.get(endpointInstanceId), instancePath);
    }
    return false;
  };
  // Materialized Module readers can be re-ordered by foreign snapshot
  // completion, unlike the root linear mutation timeline. Explicitly join
  // escaped reads to the actual runtime loop commit. Incoming frame reads
  // must not acquire a feedback edge.
  for (const edge of [...edges]) {
    if (edge.to.kind !== "binding") continue;
    const owner = scalarCarryOwnerByBindingId.get(edge.to.id);
    if (!owner || !moduleForGroupExecutionStatementByOwnerStatementId.has(owner.ownerStatementId)) continue;
    const from = edge.from;
    const sourceBinding = from.kind === "binding" ? from.id : from.kind === "version" ? from.bindingId : undefined;
    if (sourceBinding && (scalarCarryOwnerByBindingId.get(sourceBinding)?.ownerStatementId === owner.ownerStatementId ||
      (bindingVersions?.versionIdsByBindingId.get(sourceBinding) ?? []).some(id =>
        bindingVersions?.versionsById.get(id)?.control.ownerChain.some(control =>
          control.kind === "forGroup" && control.ownerStatementId === owner.ownerStatementId)))) continue;
    if (from.kind === "geometry-value" && geometryValueProgram?.some(entry =>
      geometryValueOccurrenceKey(entry.occurrence) === from.id && (entry.lazy || entry.frameOwnerIds?.includes(owner.ownerStatementId)))) continue;
    let cursor = from.kind === "element" ? from.id : from.kind === "geometry-stage" || from.kind === "style-property" ? from.ownerId : undefined;
    const visited = new Set<ElementId>();
    while (cursor && cursor !== owner.endpoint.id && !visited.has(cursor)) {
      visited.add(cursor);
      cursor = elementsById.get(cursor)?.parentGroupId;
    }
    if (cursor === owner.endpoint.id) continue;
    add({kind:"geometry",from,to:owner.endpoint,span:edge.span,requiredness:edge.requiredness,
      ...(edge.activation?{activation:edge.activation}:{})},undefined,true);
  }
  const dependentsByEndpointId = new Map<string, TypedDependencyEdge[]>();
  const endpointsById = new Map<string, TypedDependencyEndpoint>();
  for (const edge of edges) {
    const dependents = dependentsByEndpointId.get(endpointId(edge.to)) ?? [];
    dependents.push(edge);
    dependentsByEndpointId.set(endpointId(edge.to), dependents);
    endpointsById.set(endpointId(edge.from), edge.from);
    endpointsById.set(endpointId(edge.to), edge.to);
  }

  const originalEndpoints = [...endpointsById.values()];
  const originalPositionByEndpointId = new Map<string, number>();
  for (let index = 0; index < originalEndpoints.length; index += 1) {
    originalPositionByEndpointId.set(endpointId(originalEndpoints[index]!), index);
  }
  type SnapshotOwnerPathNode = {
    children: Map<string, SnapshotOwnerPathNode>;
    ownerIds: Set<string>;
  };
  type ModuleBindingPrefixNode = {
    children: Map<string, ModuleBindingPrefixNode>;
    path?: readonly string[];
  };
  const newSnapshotOwnerPathNode = (): SnapshotOwnerPathNode => ({
    children: new Map(),
    ownerIds: new Set()
  });
  const newModuleBindingPrefixNode = (): ModuleBindingPrefixNode => ({ children: new Map() });
  const endpointIdsByOwnerId = new Map<string, Set<string>>();
  const endpointIdsByRootAndOwnerId = new Map<string, Map<string, Set<string>>>();
  const ownerPathTreeByRoot = new Map<string, SnapshotOwnerPathNode>();
  const conservativeFallbackEndpointIds = new Set<string>();
  const moduleBindingPrefixTree = newModuleBindingPrefixNode();
  const moduleBindingPrefixes = new Set<string>();
  const rememberedModuleBindingPathArrays = new Set<readonly string[]>();
  const rememberModuleBindingPath = (path: readonly string[] | undefined) => {
    if (!path || path.length === 0 || rememberedModuleBindingPathArrays.has(path) ||
        !path.every((part) => typeof part === "string")) return;
    rememberedModuleBindingPathArrays.add(path);
    const prefix = `module-binding:${encodeIdentityTuple(["local", ...path])}`;
    if (moduleBindingPrefixes.has(prefix)) return;
    moduleBindingPrefixes.add(prefix);
    let node = moduleBindingPrefixTree;
    for (let index = 0; index < prefix.length; index += 1) {
      const character = prefix[index]!;
      let child = node.children.get(character);
      if (!child) {
        child = newModuleBindingPrefixNode();
        node.children.set(character, child);
      }
      node = child;
    }
    node.path = path;
  };
  for (const path of instancePathById.values()) rememberModuleBindingPath(path);
  for (const snapshot of moduleMaterialization?.instanceBaseGeometrySnapshots ?? []) {
    rememberModuleBindingPath(instancePathFor(snapshot));
  }
  const moduleBindingPathFor = (bindingId: string): readonly string[] | undefined => {
    let node: ModuleBindingPrefixNode | undefined = moduleBindingPrefixTree;
    let matchedPath: readonly string[] | undefined;
    for (let index = 0; index < bindingId.length; index += 1) {
      node = node.children.get(bindingId[index]!);
      if (!node) break;
      if (node.path) matchedPath = node.path;
    }
    return matchedPath;
  };
  const addOwnerPath = (ownerId: string, path: readonly string[], candidateId: string) => {
    const rootId = path[0];
    if (rootId === undefined) return;
    const endpointsByOwner = endpointIdsByRootAndOwnerId.get(rootId) ?? new Map<string, Set<string>>();
    const ownerEndpoints = endpointsByOwner.get(ownerId) ?? new Set<string>();
    ownerEndpoints.add(candidateId);
    endpointsByOwner.set(ownerId, ownerEndpoints);
    endpointIdsByRootAndOwnerId.set(rootId, endpointsByOwner);

    const rootNode = ownerPathTreeByRoot.get(rootId) ?? newSnapshotOwnerPathNode();
    ownerPathTreeByRoot.set(rootId, rootNode);
    let node: SnapshotOwnerPathNode = rootNode;
    for (const part of path) {
      const existingChild = node.children.get(part);
      if (existingChild) {
        node = existingChild;
      } else {
        const childNode = newSnapshotOwnerPathNode();
        node.children.set(part, childNode);
        node = childNode;
      }
    }
    node.ownerIds.add(ownerId);
  };
  for (const endpoint of originalEndpoints) {
    const currentEndpointId = endpointId(endpoint);
    let ownerId: string | undefined;
    let ownerPath: readonly string[] | undefined;
    let safelyExternal = false;
    switch (endpoint.kind) {
      case "element":
        ownerId = endpoint.id;
        ownerPath = instancePathById.get(endpoint.id);
        break;
      case "geometry-stage":
      case "transformation-recipe":
        ownerId = endpoint.ownerId;
        ownerPath = instancePathById.get(endpoint.ownerId);
        break;
      case "geometry-value":
        ownerId = endpoint.id;
        ownerPath = geometryValuePathByEndpointId.get(currentEndpointId);
        break;
      case "module-occurrence": {
        const runtimeInstanceId = endpoint.id.replace(/^module-occurrence:/, "");
        ownerId = runtimeInstanceId;
        ownerPath = instancePathById.get(runtimeInstanceId);
        break;
      }
      case "binding":
      case "version": {
        const bindingId = endpoint.kind === "binding" ? endpoint.id : endpoint.bindingId;
        if (!bindingId.startsWith("module-binding:")) {
          safelyExternal = true;
          break;
        }
        ownerId = bindingId;
        ownerPath = moduleBindingPathFor(bindingId);
        break;
      }
      case "missing":
        safelyExternal = true;
        break;
      default:
        conservativeFallbackEndpointIds.add(currentEndpointId);
        break;
    }
    if (ownerId !== undefined) {
      const ownerEndpoints = endpointIdsByOwnerId.get(ownerId) ?? new Set<string>();
      ownerEndpoints.add(currentEndpointId);
      endpointIdsByOwnerId.set(ownerId, ownerEndpoints);
      if (ownerPath && ownerPath.length > 0) {
        addOwnerPath(ownerId, ownerPath, currentEndpointId);
      } else if (!safelyExternal && ownerPath === undefined) {
        conservativeFallbackEndpointIds.add(currentEndpointId);
      }
    } else if (!safelyExternal && endpoint.kind !== "missing") {
      conservativeFallbackEndpointIds.add(currentEndpointId);
    }
  }
  const endpointsForSnapshot = (
    snapshot: ModuleMaterialization["instanceBaseGeometrySnapshots"][number],
    instancePath: readonly string[]
  ): TypedDependencyEndpoint[] => {
    if (instancePath.length === 0) return originalEndpoints;
    const candidateEndpointIds = new Set(conservativeFallbackEndpointIds);
    const rootId = instancePath[0];
    const rootOwnerBuckets = endpointIdsByRootAndOwnerId.get(rootId);
    let pathNode = ownerPathTreeByRoot.get(rootId);
    for (const part of instancePath) {
      pathNode = pathNode?.children.get(part);
      if (!pathNode) break;
    }
    if (pathNode && rootOwnerBuckets) {
      const pendingPathNodes = [pathNode];
      while (pendingPathNodes.length > 0) {
        const currentNode = pendingPathNodes.pop()!;
        for (const ownerId of currentNode.ownerIds) {
          for (const candidateId of rootOwnerBuckets.get(ownerId) ?? []) candidateEndpointIds.add(candidateId);
        }
        pendingPathNodes.push(...currentNode.children.values());
      }
    }
    for (const ownerId of [snapshot.instanceId, ...snapshot.descendantIds]) {
      for (const candidateId of endpointIdsByOwnerId.get(ownerId) ?? []) candidateEndpointIds.add(candidateId);
    }
    return [...candidateEndpointIds]
      .map((candidateId) => ({
        candidateId,
        position: originalPositionByEndpointId.get(candidateId)
      }))
      .filter((candidate): candidate is { candidateId: string; position: number } => candidate.position !== undefined)
      .sort((left, right) => left.position - right.position)
      .map(({ candidateId }) => endpointsById.get(candidateId)!)
      .filter((endpoint): endpoint is TypedDependencyEndpoint => endpoint !== undefined);
  };
  // Snapshot closure visits a conjunction of compiler-owned guards. Taking
  // another trip around a conditional cycle does not add a new assumption.
  // Preserve the first occurrence/order for controller prefix evaluation, but
  // never visit a statically impossible or contradictory path.
  const extendSnapshotActivation = (
    current: TypedDependencyActivation | undefined,
    next: TypedDependencyActivation | undefined
  ): TypedDependencyActivation | undefined | null => {
    if (!next?.guards.length) return current;
    const guards = [...(current?.guards ?? [])];
    const branches = new Map(guards.map(guard => [guard.controllerId, guard.branch]));
    for (const guard of next.guards) {
      if (guard.staticSelection === "unselected") return null;
      const branch = branches.get(guard.controllerId);
      if (branch !== undefined) {
        if (branch !== guard.branch) return null;
        continue;
      }
      branches.set(guard.controllerId, guard.branch);
      guards.push(guard);
    }
    return guards.length === current?.guards.length ? current : { guards };
  };
  const directGeometryConstructionKeys=new Set<string>((geometryValueProgram??[]).filter(entry=>
    !entry.lazy&&!["none","reference","if","match","coalesce"].includes(entry.construction.kind))
    .map(entry=>geometryValueOccurrenceKey(entry.occurrence)));
  const moduleOccurrenceOwnedEndpoints=new Map<ElementId,readonly TypedDependencyEndpoint[]>();
  for (const snapshot of moduleMaterialization?.instanceBaseGeometrySnapshots ?? []) {
    const instancePath = instancePathFor(snapshot);
    const occurrence: TypedDependencyEndpoint = {
      kind: "module-occurrence",
      id: moduleOccurrenceDependencyId(snapshot.instanceId),
      name: snapshot.instanceId,
      statementIndex: elementStatementIndex.get(snapshot.instanceId) ?? 0
    };
    type SnapshotVisit = {
      endpoint: TypedDependencyEndpoint;
      activation?: TypedDependencyActivation;
      span: DslSpan | null;
    };
    const pending: SnapshotVisit[] = [];
    const reached = new Map<string, SnapshotVisit[]>();
    const implies = (
      stronger: TypedDependencyActivation | undefined,
      weaker: TypedDependencyActivation | undefined
    ): boolean => {
      if (!weaker?.guards.length) return true;
      if (!stronger || stronger.guards.length < weaker.guards.length) return false;
      return weaker.guards.every(assumption => stronger.guards.some(guard =>
        guard.controllerId === assumption.controllerId && guard.branch === assumption.branch &&
        guard.staticSelection === assumption.staticSelection && guard.controllerKind === assumption.controllerKind
      ));
    };
    const enqueue = (visit: SnapshotVisit) => {
      const id = endpointId(visit.endpoint);
      const known = reached.get(id) ?? [];
      // A weaker path covers all continuations of a stronger path. Evaluate
      // this as a set of branch assignments, without changing guard order
      // on the representative path used by controller evaluation.
      if (known.some(prior => implies(visit.activation, prior.activation))) return;
      reached.set(id, [...known.filter(prior => !implies(prior.activation, visit.activation)), visit]);
      pending.push(visit);
    };

    // Register every internal seed before following feedback edges. All
    // paths back into a seed are already covered by its empty conjunction.
    const internalEndpoints=endpointsForSnapshot(snapshot,instancePath).filter(endpoint=>
      endpointBelongsToInstance(endpoint,snapshot,instancePath));
    if(instancePath.length>0)moduleOccurrenceOwnedEndpoints.set(snapshot.instanceId,Object.freeze(internalEndpoints));
    for (const endpoint of internalEndpoints) enqueue({endpoint,span:null});
    while (pending.length > 0) {
      const current = pending.pop()!;
      const currentId = endpointId(current.endpoint);
      if (!reached.get(currentId)?.includes(current)) continue;
      for (const edge of dependentsByEndpointId.get(currentId) ?? []) {
        const activation = extendSnapshotActivation(current.activation, edge.activation);
        if (activation === null) continue;
        enqueue({ endpoint: edge.from, activation, span: edge.span });
      }
    }
    for (const visits of reached.values()) for (const { endpoint: source, activation, span } of visits) {
      // A pure geometry value reading a completed foreign Module has the
      // same occurrence prerequisite as a drawable construction.
      if ((source.kind !== "element" &&
          (source.kind !== "geometry-value"||!directGeometryConstructionKeys.has(source.id))) ||
          endpointBelongsToInstance(source, snapshot, instancePath)) continue;
      add({
        kind: "geometry",
        from: source,
        to: occurrence,
        span,
        requiredness: activation?.guards.length ? "conditional" : "required",
        moduleCompletion: "snapshot-reader",
        ...(activation ? { activation } : {})
      }, undefined, true);
    }
  }

  for(const edge of edges){
    if(edge.from.kind==="binding"&&phaseByBinding.has(edge.from.id)&&!edge.moduleConservativeSchedulingOwner){
      const owner=moduleBindingOwnerById?.get(edge.from.id);
      if(owner)edge.moduleConservativeSchedulingOwner=owner;
    }
  }
  // A generated child executes during the owner's scheduler turn. External
  // eager consts must publish at their authored timeline before that turn,
  // even when the child's selector is known only after entering the frame.
  // The original guarded member read remains the selective demand authority;
  // this additional edge is ordinary scheduling only, never demand for a
  // lazy branch or an unrelated declaration.
  const eagerValueKeys = new Set((geometryValueProgram ?? []).filter(entry => !entry.lazy)
    .map(entry => geometryValueOccurrenceKey(entry.occurrence)));
  const eagerRootValueKeys=new Set((geometryValueProgram??[]).filter(entry=>!entry.lazy&&
    !entry.occurrence.instancePath.length&&!entry.frameOwnerIds?.length).map(entry=>geometryValueOccurrenceKey(entry.occurrence)));
  const framePreparationByOwner = new Map<ElementId, Map<string, {edge:TypedDependencyEdge;readerEndpointId:string}>>();
  const conditionalFramePreparations:ConditionalFramePreparation[]=[];
  const orderedRootLoopIds=new Set([...bindingVersions?.immutableForGroups?.keys()??[]]
    .flatMap(owner=>{const id=rootForGroupElementIdByStatementId.get(owner);return id?[id]:[];}));
  const endpointLoops = new Map<string, Set<ElementId> | undefined>();
  const cachedLoopsOfEndpoint = (endpoint: TypedDependencyEndpoint) => {
    const key = endpointId(endpoint);
    if (!endpointLoops.has(key)) endpointLoops.set(key, loopsOfEndpoint(endpoint));
    return endpointLoops.get(key);
  };
  const inactive = (edge: TypedDependencyEdge) =>
    edge.activation?.guards.some(guard => guard.staticSelection === "unselected");
  for (const edge of edges) {
    if (edge.to.kind !== "geometry-value" || !eagerValueKeys.has(edge.to.id as ReturnType<typeof geometryValueOccurrenceKey>) ||
        inactive(edge)) continue;
    const readerLoops = cachedLoopsOfEndpoint(edge.from);
    const producerLoops = cachedLoopsOfEndpoint(edge.to);
    if (!readerLoops || !producerLoops) continue;
    for (const ownerId of readerLoops) {
      if (producerLoops.has(ownerId) || (edge.from.kind === "element" && edge.from.id === ownerId)) continue;
      const candidates = framePreparationByOwner.get(ownerId) ?? new Map<string, {edge:TypedDependencyEdge;readerEndpointId:string}>();
      const from = elementEndpoint(elementsById, ownerId, elementStatementIndex.get(ownerId) ?? 0);
      const preparation: TypedDependencyEdge = { kind: edge.kind, from, to: edge.to, span: null, requiredness: "required" };
      candidates.set(typedDependencyEdgeIdentity(preparation), {edge:preparation,readerEndpointId:endpointId(edge.from)});
      framePreparationByOwner.set(ownerId, candidates);
    }
  }
  if (framePreparationByOwner.size) {
    // Module snapshots list drawable descendants, not control owners.
    // The existing execution identity path is the exact owning invocation;
    // using the snapshot's drawable list would leak preparation into sparse
    // calculation-only demand for a Module-local loop.
    const instanceOwnerByPath = new Map((moduleMaterialization?.instanceBaseGeometrySnapshots ?? [])
      .map(snapshot => [encodeIdentityTuple(instancePathFor(snapshot)), snapshot.instanceId] as const));
    const invocationPathByLoop = new Map([...moduleForGroupExecutionStatementByOwnerStatementId.values()]
      .map(row => [row.runtimeElementId, row.runtimeInstancePath ?? row.instancePath] as const));
    // A conservative prerequisite is admissible only when the external
    // producer cannot depend on the consumer frame. Otherwise hoisting it
    // would fabricate a cycle on a valid unselected path. Traverse the
    // reverse index once per affected owner, not once per member read.
    // Added edges originate at that owner and cannot change who reaches it;
    // subsequent owners see the updated index, including earlier admission.
    const preparationDependents = new Map<string, Set<string>>();
    const unconditionalDependents = new Map<string,Set<string>>();
    const noBranches:TypedDependencyBranchSelection=new Map();
    const rememberPreparationEdge = (edge: TypedDependencyEdge) => {
      if (inactive(edge)) return;
      const key = endpointId(edge.to);
      const dependents = preparationDependents.get(key) ?? new Set<string>();
      dependents.add(endpointId(edge.from));
      preparationDependents.set(key, dependents);
      if(typedDependencyEdgeIsActive(edge,noBranches)){
        const unconditional=unconditionalDependents.get(key)??new Set<string>();
        unconditional.add(endpointId(edge.from));unconditionalDependents.set(key,unconditional);
      }
    };
    const reachableReaders=(owner:string,index:ReadonlyMap<string,ReadonlySet<string>>)=>{
      const pending=[owner],readers=new Set<string>();
      while(pending.length){
        const current=pending.pop()!;
        if(readers.has(current))continue;
        readers.add(current);
        for(const dependent of index.get(current)??[])pending.push(dependent);
      }
      return readers;
    };
    edges.forEach(rememberPreparationEdge);
    for (const [ownerId, candidates] of framePreparationByOwner) {
      const ownerEndpointId=endpointId(candidates.values().next().value!.edge.from);
      const readers=reachableReaders(ownerEndpointId,preparationDependents);
      let unconditionalReaders:ReadonlySet<string>|undefined;
      const deferredProducers=new Set<string>();
      const ownerPath = invocationPathByLoop.get(ownerId);
      const moduleOwner = ownerPath?.length ? instanceOwnerByPath.get(encodeIdentityTuple(ownerPath)) : undefined;
      if (ownerPath?.length && !moduleOwner) continue;
      for (const {edge:preparation,readerEndpointId} of candidates.values()) {
        const producerEndpointId=endpointId(preparation.to);
        if(readers.has(producerEndpointId)){
          // Ordinary ordered Root/Example frames cannot prepare a member
          // from a possibly recursive producer. Retain only the conditional
          // candidate; the actual guard selection will admit its rank edge.
          // The Module-local and sparse frame authorities are unchanged.
          if(!moduleOwner&&orderedRootLoopIds.has(ownerId)&&
              preparation.to.statementIndex<preparation.from.statementIndex&&
              eagerRootValueKeys.has(preparation.to.id as ReturnType<typeof geometryValueOccurrenceKey>)&&
              !deferredProducers.has(producerEndpointId)){
            unconditionalReaders??=reachableReaders(ownerEndpointId,unconditionalDependents);
            if(!unconditionalReaders.has(producerEndpointId)){
              deferredProducers.add(producerEndpointId);
              conditionalFramePreparations.push({ownerElementId:ownerId,producerEndpointId,readerEndpointId});
            }
          }
          continue;
        }
        if (moduleOwner) preparation.moduleConservativeSchedulingOwner = moduleOwner;
        add(preparation);
        rememberPreparationEdge(preparation);
      }
    }
  }
  directByEndpointId.clear();
  reverseByEndpointId.clear();
  for (const edge of edges) {
    // Compiler-only provenance at this integration boundary. Ordinary graph
    // serialization and native input stay byte-for-byte compatible; a later
    // explicit calculation-only request will transport this role separately.
    if (edge.moduleCompletion !== undefined)
      Object.defineProperty(edge, "moduleCompletion", { value: edge.moduleCompletion, enumerable: false });
    for(const field of ["demandIndexAlternatives","generatedOccurrenceDemands","generatedSelectionStage","moduleConservativeSchedulingOwner"] as const)
      if(edge[field]!==undefined)Object.defineProperty(edge,field,{value:edge[field],enumerable:false});
    const direct = directByEndpointId.get(endpointId(edge.from)) ?? [];
    direct.push(edge); directByEndpointId.set(endpointId(edge.from), direct);
    const reverse = reverseByEndpointId.get(endpointId(edge.to)) ?? [];
    reverse.push(edge); reverseByEndpointId.set(endpointId(edge.to), reverse);
  }
  for (const edge of edges) {
    endpointById.set(endpointId(edge.from), edge.from);
    endpointById.set(endpointId(edge.to), edge.to);
  }
  const { evaluationOrder, dependencyOrder, cycles } = resolveTypedDependencyGraphOrder(edges, endpointById);
  const dependencyPositionByEndpointId = new Map(dependencyOrder.map((id, index) => [id, index] as const));
  const geometryValueExecutionPositionByOccurrence = new Map<string, number>();
  for (const [occurrenceKey, endpoint] of geometryValueEndpointsByOccurrence) {
    const position = dependencyPositionByEndpointId.get(endpointId(endpoint));
    if (position !== undefined) geometryValueExecutionPositionByOccurrence.set(occurrenceKey, position);
  }
  const result: TypedDependencyGraph = {
    edges,
    directByEndpointId,
    reverseByEndpointId,
    evaluationOrder,
    cycles,
    transformationPlans,
    geometryValueExecutionPositionByOccurrence
  };
  if (scalarCollectionsById.size)
    Object.defineProperty(result, "scalarCollectionOccurrences", { value: scalarCollectionsById });
  if(moduleOccurrenceOwnedEndpoints.size)
    Object.defineProperty(result,"moduleOccurrenceOwnedEndpoints",{value:moduleOccurrenceOwnedEndpoints});
  if(geometryCarryPropertyReads.length)Object.defineProperty(result,"geometryCarryPropertyReads",{value:geometryCarryPropertyReads});
  if(temporalEdges.length)Object.defineProperty(result,"temporalCarryDemandEdges",{value:temporalEdges});
  if(moduleCarryPhases.length)Object.defineProperty(result,"moduleCarryPhases",{value:moduleCarryPhases});
  if(orderedGeneratedOccurrenceReads.size)Object.defineProperty(result,"orderedGeneratedOccurrenceReads",{value:orderedGeneratedOccurrenceReads});
  if(loopMemberDemands.length)Object.defineProperty(result,"loopMemberDemands",{value:loopMemberDemands});
  for(const key of retainedLogicalOrdinaryPath)retainedLogicalActivationByEdge.delete(key);
  if(retainedLogicalActivationByEdge.size){
    const identities=new Set(edges.map(typedDependencyEdgeIdentity));
    for(const key of retainedLogicalActivationByEdge.keys())if(!identities.has(key))retainedLogicalActivationByEdge.delete(key);
    if(retainedLogicalActivationByEdge.size)Object.defineProperty(result,"retainedLogicalActivationByEdge",{value:retainedLogicalActivationByEdge});
  }
  if(conditionalFramePreparations.length)
    Object.defineProperty(result,"conditionalFramePreparations",{value:conditionalFramePreparations});
  if(moduleBindingOwnerById?.size)
    Object.defineProperty(result,"moduleBindingOwnerById",{value:moduleBindingOwnerById});
  return result;
};

export const typedDependencyEndpointId = endpointId;
