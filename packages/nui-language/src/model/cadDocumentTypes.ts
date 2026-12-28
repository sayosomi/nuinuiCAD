import type { TypedScalarExpression } from "../scalars/typedExpressionAst";
import type { ScalarExpressionType } from "../scalars/types";
import type { RecordIterationFrameReceipt } from "../scalars/recordIterationFrame";
import type { ScalarProgramRecordField } from "../scalars/scalarProgram";
import type { DslNonArrayValueType } from "../dsl/dslValueTypes";
import type { printOrientationValues, printPaperOptions } from "../dsl/dslPrintLayoutAttributes";

export type ElementId = string;

/** Compiler-derived ordered attributes. These remain runtime projections, not
 * authored element options and not additional geometry or container identity. */
export type EffectiveApplyLayer = {
  layerIdentity:string;
  layerName:string;
  layerDocumentId?:string;
  ownerInstancePath:readonly string[];
};
export type OrderedStyleContribution = {
  modifierSourceIdentity:string;
  ownerElementId:ElementId;
  applyStatementId?:string;
  applyDocumentId?:string;
};


export type DrawingModifierStrokeStyle = "solid" | "dashed" | "dotted";

export type DrawingModifierThemeRole =
  | "foreground"
  | "muted"
  | "accent"
  | "info"
  | "warning"
  | "error";

export type DrawingModifierStrokeColor =
  | { kind: "themeRole"; role: DrawingModifierThemeRole }
  | { kind: "fixed"; hex: string };

/** Internal presentation value for a fill contribution. `none` is distinct
 * from omission so a later modifier can explicitly clear an inherited fill. */
export type DrawingModifierFillColor =
  | DrawingModifierStrokeColor
  | { kind: "none" };

export type DrawingModifierFill = DrawingModifierFillColor;

/** A resolved string, whose effective paint depends on the drawing surface.
 * This recipe is valid only in the text backdrop slot, never on shape fill. */
export type DrawingModifierBackground = DrawingModifierFill
  | { kind: "autoContrast"; foreground: string };

export type DrawingModifierStroke = {
  widthPx: number;
  /** Runtime renderer spelling; the DSL source property is `lineType`. */
  style: DrawingModifierStrokeStyle;
  color: DrawingModifierStrokeColor;
};

export type DrawingModifierProperties = {
  /** Presentation-only Style visibility. It never disables evaluation. */
  visible?: boolean;
  widthPx?: number;
  lineType?: DrawingModifierStrokeStyle;
  color?: DrawingModifierStrokeColor;
  /** Internal presentation-only fill contribution. Omission means no contribution. */
  fill?: DrawingModifierFill;
  /** Text-only presentation paint; explicit none clears inherited paint. */
  background?: DrawingModifierBackground;
  /** Internal presentation-only fill opacity contribution, valid in [0, 1]. */
  fillOpacity?: number;
};

/** The proven authored supplier, distinct from the winning Style declaration. */
export type DrawingModifierScalarSource = {
  identity: string;
  name: string;
};

export type DrawingModifierScalarSources = Partial<Record<
  "color" | "fill" | "background" | "widthPx" | "fillOpacity", DrawingModifierScalarSource
>>;

/** A compiler-proven typed read, not authored text or a rendering lookup. */
export type DrawingModifierPaintRead = {
  read: Extract<import("../scalars/typedExpressionAst").TypedScalarExpression, { kind: "geometryProperty" | "reference" | "binary" }>;
  /** Proven authored origin of an optional scalar binding, not its syntax name. */
  scalarSourceName?: string;
  fallback?: Extract<DrawingModifierStrokeColor, { kind: "fixed" }>;
};

export type DrawingModifierPaintReads = Partial<Record<"color" | "fill", DrawingModifierPaintRead>>;

export type DrawingModifierDefinition = {
  name: string;
  /** Canonical source identity; absent only in presentation-only model input. */
  sourceIdentity?: string;
  scalarSources?: DrawingModifierScalarSources;
  paintReads?: DrawingModifierPaintReads;
} & DrawingModifierProperties;

export type ExampleDrawingStyleContext = {
  sourceIdentity: string;
  modifierSourceIdentities: readonly string[];
};

export type CadElementBase = {
  id: ElementId;
  name: string;
  /** Computation gate. Omitted legacy model values mean enabled. */
  enabled?: boolean;
  /** Presentation gate. Omitted legacy model values mean visible. */
  visible?: boolean;
  /** Authored visible is a nonliteral source placeholder, not a literal hard hide. */
  visibleFromScalar?: true;
  /** User-facing status projection retained for existing outline affordances. */
  activity: "visible" | "hidden" | "disabled";
  /** Authored names, retained for source presentation and serialization. */
  modifierNames?: string[];
  /** Compiler-resolved identities in cascade order. Present empty means no valid binding. */
  modifierSourceIdentities?: string[];
  /** A complete resolved contribution order for a drawable touched by apply. */
  orderedStyleContributions?: readonly OrderedStyleContribution[];
  /** Effective source Layer selection, distinct from direct authored membership. */
  effectiveApplyLayer?: EffectiveApplyLayer;
  /** Compiler-owned prefix for directly authored example drawables, never inherited. */
  exampleDrawingStyle?: ExampleDrawingStyleContext;
  parentGroupId?: ElementId;
  conditionalBranch?: ConditionalBranch;
};

export type NumericExpression = {
  kind: "expression";
  expression: string;
  /** Compiler-resolved geometry selectors used by recipe/runtime numeric
   * evaluation. The expression text remains the canonical serialized form. */
  resolvedReferences?: readonly {
    elementId: ElementId;
    property?: string;
    stagePath: readonly string[];
  }[];
};

export type NumericValue = number | NumericExpression;

export type PrintPaperSizeId = (typeof printPaperOptions)[number]["id"];
export type PrintOrientation = (typeof printOrientationValues)[number];

export type LayoutOrigin =
  | { kind: "localOrigin" }
  | { kind: "point"; pointId: ElementId };

/** Source-only Group selection retains its declaration identity, never a
 * manufactured runtime container. The reference is the authored spelling. */
export type LayoutGeometrySetTarget = {statementId:string;reference:string};
export type LayoutPlacementTarget =
  | {groupId:ElementId;geometrySetTarget?:never}
  | {groupId?:never;geometrySetTarget:LayoutGeometrySetTarget};
export type LayoutPlacement = LayoutPlacementTarget & {
  /** Reconciler-owned identity of the source `place` statement. */
  id: string;
  origin: LayoutOrigin;
  at: { x: NumericValue; y: NumericValue };
  scale?: NumericValue;
  angleDeg: NumericValue;
  mirror: boolean | "both";
};

export type Layout = {
  /** Reconciler-owned identity of the source `layout` declaration. */
  id: string;
  name: string;
  scale: NumericValue;
  placements: LayoutPlacement[];
};

export type PrintOutput = {
  /** Reconciler-owned identity of the source `print` declaration. */
  id: string;
  name: string;
  layoutId: string;
  layers: OutputLayerSelector[];
  paper: PrintPaperSizeId;
  orientation: PrintOrientation;
  overlap: NumericValue;
};

export type SvgOutput = {
  /** Reconciler-owned identity of the source `svg` declaration. */
  id: string;
  name: string;
  layoutId: string;
  layers: OutputLayerSelector[];
  margin: NumericValue;
};

/** A by-name selector is not a reference to any one Layer declaration. */
export type OutputLayerSelector = OutputLayerReference | {
  kind: "allByName";
  name: string;
  sourceSpan: { start: number; end: number };
  identity?: never;
  scopeId?: never;
  reference?: never;
  publicLayer?: never;
};

/** An authored Layer selector, with separate source slot and runtime receiver proof for public Layers. */
export type OutputLayerReference = {
  kind?: never;
  identity: string;
  name: string;
  scopeId: string;
  /** Authored qualified source path without the leading `@`. */
  reference: string;
  sourceSpan: { start: number; end: number };
  publicLayer?: {
    receiverStatementId: string;
    instancePath: readonly string[];
    moduleStatementId: string;
    slotBlockStatementId: string;
    slotEntryIndex: number;
    slotName: string;
    layerStatementId: string;
    /** The exact defining document, absent for standalone compilation. */
    documentId?: string;
  };
};

export type ConditionalBranch = "then" | "else";

export type FreePointElement = CadElementBase & {
  type: "freePoint";
  x: NumericValue;
  y: NumericValue;
};

/** Drawable identities materialized from immutable geometry values or stages.
 * Their live source is compiler-owned in geometryInputTargetsByElementId;
 * source coordinates and construction arguments do not belong in the element. */
export type MaterializedPointElement = CadElementBase & { type: "materializedPoint" };
export type MaterializedLineElement = CadElementBase & { type: "materializedLine" };
export type MaterializedPathElement = CadElementBase & { type: "materializedPath" };

export type OffsetPointElement = CadElementBase & {
  type: "offsetPoint";
  fromPoint?: PointAnchor;
  fromPointId?: ElementId;
  dx: NumericValue;
  dy: NumericValue;
};

export type PolarOffsetPointElement = CadElementBase & {
  type: "polarOffsetPoint";
  fromPoint?: PointAnchor;
  fromPointId?: ElementId;
  angleDeg: NumericValue;
  distance: NumericValue;
};

export type DivisionPlacement =
  | { kind: "distance"; value: NumericValue }
  | { kind: "ratio"; value: NumericValue };

export type DivisionPointElement = CadElementBase & {
  type: "divisionPoint";
  startPoint: PointAnchor;
  endPoint: PointAnchor;
  placement: DivisionPlacement;
};

export type LineEndpointReference = {
  lineId: ElementId;
  endpointKey: "start" | "end";
};

/** Runtime occurrence identity for an immutable geometry value. This is
 * intentionally not an ElementId: values are source-owned and may occur once
 * at the root or once per existing Module instance path. */
export type GeometryValueOccurrence = {
  sourceStatementId: string;
  instancePath: readonly string[];
  /** Present only for a member produced by a geometry collection map. This is
   * a separate occurrence namespace from Module instance identity. */
  mappedMemberIndex?: number;
  /** Runtime generation for a deferred immutable carry map. This is separate
   * from both the Module instance path and authored statement identity. */
  runtimeGeneration?: number;
};

export type GeometryInputCollectionSource =
  | { kind: "scalar"; valueId: string; capturedMembers?: readonly number[] }
  | { kind: "value"; valueId: string }
  | { kind: "node"; node: GeometryInputCollectionNode };

/** Runtime-only input for a read-only geometry consumer. This is deliberately
 * separate from persisted ElementId fields and is never a drawable identity. */
export type GeometryInputCollectionNode =
  | { kind: "none" }
  | { kind: "leaf"; targets: readonly Exclude<GeometryInputTarget, { kind: "collectionIndex" } | { kind: "collectionValue" }>[] }
  /** Resolves the active immutable collection snapshot by canonical identity. */
  | { kind: "carryReference"; collectionValueId: string; geometryType: "point" | "line" | "path" }
  | {
      kind: "geometryValueMap";
      source: GeometryInputCollectionSource;
      sourceStatementId: string;
      instancePath: readonly string[];
      binderId: string;
      geometryType: "point" | "line" | "path";
      declaredInterfaceType: "point" | "line" | "path";
      program: import("../dsl/moduleGeometryValueProgram").GeometryValueProgramNode;
      executionPosition: number;
      runtimeGeneration?: number;
      /** The compiler-owned frame templates that retire uncaptured map members. */
      frameOwnerIds?: readonly string[];
    }
  | { kind: "if"; condition: TypedScalarExpression; sourceOrder: number; thenBranch: GeometryInputCollectionNode; elseBranch: GeometryInputCollectionNode }
  | { kind: "match"; matchValueId: string; scrutinee: TypedScalarExpression; sourceOrder: number; arms: readonly { label: string; binderId?: string; value: GeometryInputCollectionNode }[] }
  | { kind: "coalesce"; leftBranch: GeometryInputCollectionNode; rightBranch: GeometryInputCollectionNode }
  /** Evaluation-only frozen lexical frame, never accepted from compiler IPC. */
  | { kind: "capturedMatch"; bindings: readonly (readonly [string,import("../scalars/types").ScalarEvaluation])[]; branch: GeometryInputCollectionNode };

export type GeometryInputTarget =
  /** Evaluator-only failure of one frozen collection member. It is not a
   * compiler-authored operand and must not invalidate unselected members. */
  | { kind: "capturedUnavailable"; geometryType: "point" | "line" | "path"; issueCode: string }
  | { kind: "drawable"; elementId: ElementId; geometryType: "point" | "line" | "path"; pointKey?: string; stagePath?: readonly string[]; sourceText?: string }
  | {
      /** Immutable statement-for geometry carry resolved by the evaluator's
       * active carry snapshot. It is never persisted as a drawable id. */
      kind: "geometryCarry";
      bindingId: string;
      geometryType: "point" | "line" | "path";
      pointKey?: string;
      stagePath?: readonly string[];
      sourceText?: string;
    }
  | {
      /** A source/template drawable materialized by statement-for. The
       * evaluator resolves the ordinal against explicit provenance rows; it
       * never parses a generated element id. */
      kind: "forGroupOccurrence";
      templateElementId: ElementId;
      geometryType: "point" | "line" | "path";
      pointKey?: string;
      stagePath?: readonly string[];
      targetSourceOrder: number;
      index: TypedScalarExpression | null;
      sourceText?: string;
    }
  | { kind: "geometryValue"; occurrence: GeometryValueOccurrence; geometryType: "point" | "line" | "path"; pointKey?: string; stagePath?: readonly string[]; sourceText?: string }
  | {
      kind: "geometryValueMap";
      occurrence: GeometryValueOccurrence;
      binderId: string;
      geometryType: "point" | "line" | "path";
      pointKey?: string;
      stagePath?: readonly string[];
      source: Exclude<GeometryInputTarget, { kind: "collectionIndex" | "geometryValueMap" }> | { kind: "rangeNumber"; value: number };
      program: import("../dsl/moduleGeometryValueProgram").GeometryValueProgramNode;
      executionPosition: number;
      declaredInterfaceType: "point" | "line" | "path";
    }
  | { kind: "coordinate"; anchor: Extract<PointAnchor, { mode: "coordinate" }>; sourceText?: string }
  | {
      kind: "collectionValue";
      collectionValueId: string;
      targetSourceOrder: number;
      value: GeometryInputCollectionNode;
    }
  | {
      kind: "collectionIndex";
      /** Authored endpoint applied only after selecting the exact member. */
      pointKey?: "start" | "end";
      stagePath?: readonly string[];
      collectionValueId: string;
      collectionLength: number | null;
      targetSourceOrder: number;
      index: TypedScalarExpression;
      members: readonly GeometryInputTarget[];
      value?: GeometryInputCollectionNode;
    };

export type LineDivisionPointElement = CadElementBase & {
  type: "lineDivisionPoint";
  endpoint: LineEndpointReference;
  placement: DivisionPlacement;
};

export type IntersectionPointElement = CadElementBase & {
  type: "intersectionPoint";
  line1Id: ElementId;
  line2Id: ElementId;
  intersectionIndex: NumericValue;
  useExtensions: boolean;
};

export type LineTangentOffsetPointElement = CadElementBase & {
  type: "lineTangentOffsetPoint";
  baseLineId: ElementId;
  basePoint: PointAnchor;
  tangentAngleDeg: NumericValue;
  curveSide?: "convex" | "concave";
  distance: NumericValue;
};

export type BezierExtremePointElement = CadElementBase & {
  type: "bezierExtremePoint";
  baseLineId: ElementId;
  segmentIndex: NumericValue;
  directionDeg: NumericValue;
};

export type BezierBulgePointElement = CadElementBase & {
  type: "bezierBulgePoint";
  baseLineId: ElementId;
  segmentIndex: NumericValue;
};

export type PointAnchor =
  | {
      mode: "reference";
      pointId: ElementId;
      stagePath?: readonly string[];
    }
  | {
      mode: "derived";
      elementId: ElementId;
      pointKey: string;
      stagePath?: readonly string[];
    }
  | {
      mode: "coordinate";
      x: NumericValue;
      y: NumericValue;
    }
  | {
      mode: "geometryValue";
      occurrence: GeometryValueOccurrence;
      pointKey?: string;
      stagePath?: readonly string[];
    };

export type LineElement = CadElementBase & {
  type: "line";
  startPoint: PointAnchor;
  endPoint: PointAnchor;
};

export type PolylineElement = CadElementBase & {
  type: "polyline";
  points: PointAnchor[];
  closed: boolean;
};

export type AngleLengthLineElement = CadElementBase & {
  type: "angleLengthLine";
  startPoint: PointAnchor;
  angleDeg: NumericValue;
  length: NumericValue;
};

export type CommonTangentLineKind = "external" | "internal";
export type CommonTangentLineSide = "left" | "right";

export type CommonTangentLineElement = CadElementBase & {
  type: "commonTangentLine";
  firstLineId: ElementId;
  secondLineId: ElementId;
  kind: CommonTangentLineKind;
  side: CommonTangentLineSide;
};

export type ArcDirection = "counterclockwise" | "clockwise";

export type ArcLineElement = CadElementBase & {
  type: "arcLine";
  centerPoint: PointAnchor;
  radius: NumericValue;
  startAngleDeg: NumericValue;
  endAngleDeg: NumericValue;
  direction?: ArcDirection;
};

export type ThreePointArcLineElement = CadElementBase & {
  type: "threePointArcLine";
  point1: PointAnchor;
  point2: PointAnchor;
  point3: PointAnchor;
  startAngleDeg: NumericValue;
  endAngleDeg: NumericValue;
};

export type CornerRadiusArcLineElement = CadElementBase & {
  type: "cornerRadiusArcLine";
  endpoint1: LineEndpointReference;
  endpoint2: LineEndpointReference;
  radius: NumericValue;
  intersectionIndex: NumericValue;
};

export type EdgeElement = CadElementBase & {
  type: "edge";
  endpoint1: LineEndpointReference;
  endpoint2: LineEndpointReference;
  intersectionIndex: NumericValue;
};

export type ExtendTrimElement = CadElementBase & {
  type: "extendTrim";
  endpoint: LineEndpointReference;
  point: PointAnchor;
};

/** Reverses the traversal direction of an already-evaluated line-like
 * element in place; produces no geometry under its own id. */
export type PathReverseElement = CadElementBase & {
  type: "pathReverse";
  targetLineId: ElementId;
};

export type BezierIntermediatePoint = {
  id: string;
  point: PointAnchor;
  handleAngleDeg: NumericValue;
  incomingHandleLength: NumericValue;
  outgoingHandleLength: NumericValue;
};

export type BezierCurveElement = CadElementBase & {
  type: "bezierCurve";
  startPoint: PointAnchor;
  startHandleAngleDeg: NumericValue;
  startHandleLength: NumericValue;
  intermediatePoints: BezierIntermediatePoint[];
  endPoint: PointAnchor;
  endHandleAngleDeg: NumericValue;
  endHandleLength: NumericValue;
};

export type OffsetLineSide = "right" | "left";

export type OffsetLineElement = CadElementBase & {
  type: "offsetLine";
  baseLineIds: ElementId[];
  offset: NumericValue;
  side: OffsetLineSide;
  closed: boolean;
  suppressTrimWarnings?: boolean;
};

export type JoinedPathElement = CadElementBase & {
  type: "joinedPath";
  pathIds: ElementId[];
  closed: boolean;
};

export type SplitLineElement = CadElementBase & {
  type: "splitLine";
  baseLineId: ElementId;
  splitPoint: PointAnchor;
};

export type CopyLineElement = CadElementBase & {
  type: "copyLine";
  startPoint: PointAnchor;
  endPoint: PointAnchor;
  scale: NumericValue;
  angleDeg: NumericValue;
  mirrorX: boolean;
  baseLineIds: ElementId[];
};

export type SymmetricCopyLineElement = CadElementBase & {
  type: "symmetricCopyLine";
  axisPoint1: PointAnchor;
  axisPoint2: PointAnchor;
  baseLineIds: ElementId[];
};

export type MoveElement = CadElementBase & {
  type: "move";
  startPoint: PointAnchor;
  /** Absent on a recipe using the evaluated start point as its destination. */
  endPoint?: PointAnchor;
  scale: NumericValue;
  angleDeg: NumericValue;
  mirrorX: boolean;
  baseLineIds: ElementId[];
};

export type SymmetricMoveElement = CadElementBase & {
  type: "symmetricMove";
  axisPoint1: PointAnchor;
  axisPoint2: PointAnchor;
  baseLineIds: ElementId[];
};

export type ImageElement = CadElementBase & {
  type: "image";
  sourcePath: string;
  originPoint: PointAnchor;
  naturalWidthPx: number;
  naturalHeightPx: number;
  sourceDpi: number;
  targetPixelsPerMm: number;
  scale: NumericValue;
  angleDeg: NumericValue;
  mirrorX: boolean;
};

export const TEXT_ANCHOR_POSITIONS = ["topLeft", "bottomLeft", "topRight", "bottomRight", "topCenter", "bottomCenter"] as const;
export type TextAnchorPosition = typeof TEXT_ANCHOR_POSITIONS[number];
export const isTextAnchorPosition = (value: unknown): value is TextAnchorPosition =>
  TEXT_ANCHOR_POSITIONS.some(position => position === value);

export type TextElement = CadElementBase & {
  type: "text";
  text: string;
  anchor: PointAnchor | null;
  fontSize: NumericValue;
  angleDeg?: NumericValue;
  anchorPosition?: TextAnchorPosition;
};

export type GroupElement = CadElementBase & {
  type: "group";
};

export type ConditionalGroupElement = CadElementBase & {
  type: "conditionalGroup";
  condition: NumericValue;
};

export type ForGroupElement = CadElementBase & {
  type: "forGroup";
  variableName: string;
  min: NumericValue;
  max: NumericValue;
  step: NumericValue;
  /** Present for immutable collection iteration. Range iteration continues
   * to use min/max/step as its canonical source. */
  iterationSource?: string;
  iterationSourceValueId?: string;
  iterationSourceOrder?: number;
  /** Exact nui1 source-level element type for collection iteration, including
   * geometry and nominal-record members that are not ScalarType values. */
  iterationElementValueType?: DslNonArrayValueType;
  /** Canonical selected Record frame receipt, independent from the evaluator. */
  recordIterationFrame?: RecordIterationFrameReceipt;
  /** Compiler-only receipt from the root loop's lexical declaration and literal members. */
  rootOptionalRecordUse?: {
    aliasStatementId: string;
    coalesceUses: readonly { valueId: string; leftValueId: string }[];
    explicitNoneOrdinals: readonly number[];
  };

  /** Canonical readonly scalar leaves of a root nominal-record iteration binder. */
  iterationRecordProjection?: {
    typeIdentity: string;
    fields: readonly ScalarProgramRecordField[];
    /** Optional direct root literal: the ordinal scaffold selects exactly this singleton. */
    optionalMemberValueIds?: readonly string[];
  };
  iterationElementType?: ScalarExpressionType;
  carries?: readonly { name: string; typeText: string; initializer: string }[];
};

export type ModuleInstanceElement = CadElementBase & {
  type: "moduleInstance";
};

export type CadElement =
  | GroupElement
  | ConditionalGroupElement
  | ForGroupElement
  | ModuleInstanceElement
  | FreePointElement
  | MaterializedPointElement
  | MaterializedLineElement
  | MaterializedPathElement
  | OffsetPointElement
  | PolarOffsetPointElement
  | DivisionPointElement
  | LineDivisionPointElement
  | IntersectionPointElement
  | LineTangentOffsetPointElement
  | BezierExtremePointElement
  | BezierBulgePointElement
  | LineElement
  | PolylineElement
  | AngleLengthLineElement
  | CommonTangentLineElement
  | ArcLineElement
  | ThreePointArcLineElement
  | CornerRadiusArcLineElement
  | EdgeElement
  | ExtendTrimElement
  | PathReverseElement
  | BezierCurveElement
  | OffsetLineElement
  | JoinedPathElement
  | SplitLineElement
  | CopyLineElement
  | SymmetricCopyLineElement
  | MoveElement
  | SymmetricMoveElement
  | ImageElement
  | TextElement;

export type CadElementType = CadElement["type"];

/** Runtime-only elements do not have a nui 1 source construction yet. */
export const runtimeOnlyElementTypes = new Set<CadElementType>(["moduleInstance"]);
