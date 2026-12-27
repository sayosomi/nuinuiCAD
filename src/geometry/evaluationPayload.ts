import {parseGeneratedOccurrenceInputInspectionResult} from "./generatedOccurrenceInputInspection";
import type { LabelPresentation } from "./labelFontPresentation";
import { parseGeneratedLegacyRangeResult, type GeneratedLegacyRangeResult } from "./generatedLegacyRangeInspection";
import type { ModuleLoopInspectionBatchResult } from "../scalars/localLoopInspectionBatch";
import type { LocalLoopInspectionResult } from "../scalars/localLoopInspectionCapture";
import { parseLocalLoopInspectionResult, parseModuleLoopInspectionBatchResult } from "../scalars/localLoopInspectionPayload";
import { parseScalarInspectionResult } from "../scalars/scalarInspection";
import type { ScalarInspectionResult } from "@nuinuicad/nui-language";
import type {
  DrawingModifierBackground,
  DrawingModifierFill,
  ComputedGeometry,
  DependencyError,
  DrawingModifierStroke,
  ElementId,
  EvaluationResult,
  EvaluationWarning,
  ForGroupGeneratedRow,
  GeometryValueEvaluationError,
  GeometryMutationExecution,
  ConsumedGeometryInputReceipt
} from "../types/geometry";
import type { ForGroupGeneratedOccurrenceStep, ComputedBezierSegment, ComputedGeometryValue, ComputedGeometryValueEntry, ComputedGeometryValueOffsetLineSegment,
  ComputedGeometryValueBezierSegment, ComputedGeometryValuePolylineSegment, ComputedOffsetLineSegment,
  MirrorCopyPreviewGroup, ComputedPolylineSegment, MirrorCopyPreview } from "./evaluationTypes";
import { geometryValueOccurrenceKey, isTextAnchorPosition, runtimeElementPublicationContracts } from "@nuinuicad/nui-language";
import type { BindingId } from "@nuinuicad/nui-language";
import type { BindingVersionId } from "@nuinuicad/nui-language";
import type { BindingVersionRuntimeHistory } from "../scalars/linearMutationEvaluator";
import { parseScalarEvaluationJson } from "@nuinuicad/nui-language";
import { parseConditionEvaluationTraceJson, type ConditionEvaluationTrace } from "../scalars/conditionEvaluationTrace";
import type { ScalarEvaluation } from "@nuinuicad/nui-language";
import {
  effectiveDrawingModifierResolutionsFromResult,
  type DrawingModifierPropertyWinner,
  type EffectiveDrawingModifierResolution,
  type EvaluationResultWithDrawingModifierInspection
} from "../model/drawingModifierInspection";

export type ScalarBindingEvaluationPayload = { bindingId: BindingId; evaluation: ScalarEvaluation };
export type ScalarBindingVersionEvaluationPayload = BindingVersionRuntimeHistory;

/** A Rust scalar-output failure is never eligible for reference fallback. */
type DuplicateSpecializedPublicationField = "computedScalarBindings" | "computedScalarBindingVersions" |
  "conditionEvaluationTraces" | "effectiveDrawingModifierResolutions" | "dependencyActivationSelections" | "consumedGeometryInputs";

export class ScalarOutputDecodeError extends Error {
  readonly duplicatePublicationField?: DuplicateSpecializedPublicationField;
  constructor(message: string, duplicatePublicationField?: DuplicateSpecializedPublicationField) {
    super(`invalid computedScalarBindings payload: ${message}`);
    this.name = "ScalarOutputDecodeError";
    if(duplicatePublicationField)this.duplicatePublicationField=duplicatePublicationField;
  }
}

export class ConsumedGeometryInputsDecodeError extends ScalarOutputDecodeError {
  constructor(message: string, duplicate = false) {
    super(message, duplicate ? "consumedGeometryInputs" : undefined);
    this.name = "ConsumedGeometryInputsDecodeError";
    this.message = `invalid consumedGeometryInputs payload: ${message}`;
  }
}

export class DrawingModifierInspectionDecodeError extends Error {
  readonly duplicatePublicationField?: DuplicateSpecializedPublicationField;
  constructor(message: string, duplicatePublicationField?: DuplicateSpecializedPublicationField) {
    super(`invalid effectiveDrawingModifierResolutions payload: ${message}`);
    this.name = "DrawingModifierInspectionDecodeError";
    if(duplicatePublicationField)this.duplicatePublicationField=duplicatePublicationField;
  }
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const failScalarOutput = (message: string, duplicateField?: DuplicateSpecializedPublicationField): never => {
  throw new ScalarOutputDecodeError(message,duplicateField);
};

const failModifierInspection = (message: string, duplicateField?: DuplicateSpecializedPublicationField): never => {
  throw new DrawingModifierInspectionDecodeError(message,duplicateField);
};

const parseComputedScalarBindings = (value: unknown): Map<BindingId, ScalarEvaluation> => {
  if (!Array.isArray(value)) return failScalarOutput("must be an array");

  const bindings = new Map<BindingId, ScalarEvaluation>();
  for (const [index, entry] of value.entries()) {
    if (!isPlainObject(entry) || Object.keys(entry).length !== 2 || !("bindingId" in entry) || !("evaluation" in entry)) {
      return failScalarOutput(`entry at index ${index} must contain only bindingId && evaluation`);
    }
    if (typeof entry.bindingId !== "string" || entry.bindingId.length === 0) {
      return failScalarOutput(`entry at index ${index} has an invalid bindingId`);
    }
    if (bindings.has(entry.bindingId)) {
      return failScalarOutput(`entry at index ${index} duplicates bindingId ${entry.bindingId}`,"computedScalarBindings");
    }
    try {
      bindings.set(entry.bindingId, parseScalarEvaluationJson(entry.evaluation));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return failScalarOutput(`entry at index ${index} has an invalid evaluation: ${message}`);
    }
  }
  return bindings;
};

const parseComputedScalarBindingVersions = (value: unknown): Map<BindingVersionId, BindingVersionRuntimeHistory> => {
  if (!Array.isArray(value)) return failScalarOutput("computedScalarBindingVersions must be an array");
  const history = new Map<BindingVersionId, BindingVersionRuntimeHistory>();
  for (const [index, entry] of value.entries()) {
    if (!isPlainObject(entry) || typeof entry.versionId !== "string" || !entry.versionId ||
      typeof entry.statementId !== "string" || !entry.statementId ||
      typeof entry.bindingId !== "string" || !entry.bindingId ||
      (entry.status !== "executed" && entry.status !== "poisoned" && entry.status !== "skipped-control" && entry.status !== "inactive-control")) {
      return failScalarOutput(`computedScalarBindingVersions entry at index ${index} is malformed`);
    }
    if (history.has(entry.versionId)) return failScalarOutput(`computedScalarBindingVersions duplicates versionId ${entry.versionId}`,"computedScalarBindingVersions");
    if (entry.status === "skipped-control" || entry.status === "inactive-control") {
      if (Object.keys(entry).length !== 4) return failScalarOutput(`skipped history entry at index ${index} has unexpected fields`);
      history.set(entry.versionId, entry as BindingVersionRuntimeHistory);
      continue;
    }
    if (Object.keys(entry).length !== 5 || !("evaluation" in entry)) {
      return failScalarOutput(`executed history entry at index ${index} must contain evaluation`);
    }
    try {
      history.set(entry.versionId, { ...entry, evaluation: parseScalarEvaluationJson(entry.evaluation) } as BindingVersionRuntimeHistory);
    } catch (error) {
      return failScalarOutput(`history entry at index ${index} has invalid evaluation: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return history;
};

export const isConsumedGeometryInputPublicationShape = (entry: unknown): entry is ConsumedGeometryInputReceipt => {
  if (!isPlainObject(entry) || entry.kind !== "polar" || typeof entry.elementId !== "string" || !entry.elementId ||
      typeof entry.angleDeg !== "number" || !Number.isFinite(entry.angleDeg) ||
      typeof entry.distance !== "number" || !Number.isFinite(entry.distance) || !isPlainObject(entry.origin) ||
      Object.keys(entry.origin).length !== 2 || typeof entry.origin.x !== "number" || !Number.isFinite(entry.origin.x) ||
      typeof entry.origin.y !== "number" || !Number.isFinite(entry.origin.y)) return false;
  const keys = Object.keys(entry);
  return Object.hasOwn(entry, "originElementId")
    ? keys.length === 6 && typeof entry.originElementId === "string" && !!entry.originElementId
    : keys.length === 5;
};
const parseConsumedGeometryInputs = (value: unknown): ReadonlyMap<ElementId, ConsumedGeometryInputReceipt> => {
  if (!Array.isArray(value)) throw new ConsumedGeometryInputsDecodeError("expected an array");
  const rows = new Map<ElementId, ConsumedGeometryInputReceipt>();
  for (const entry of value) {
    if (!isConsumedGeometryInputPublicationShape(entry)) throw new ConsumedGeometryInputsDecodeError("malformed receipt");
    if (rows.has(entry.elementId)) throw new ConsumedGeometryInputsDecodeError("duplicate runtime element", true);
    rows.set(entry.elementId, entry);
  }
  return rows;
};

const parseDependencyActivationSelections=(value:unknown):ReadonlyMap<string,string>=>{
  if(!Array.isArray(value))return failScalarOutput("dependencyActivationSelections must be an array");
  const selections=new Map<string,string>();
  for(const entry of value){
    if(!isPlainObject(entry)||Object.keys(entry).length!==2||typeof entry.controllerId!=="string"||!entry.controllerId||
      typeof entry.branch!=="string"||!entry.branch)return failScalarOutput("Malformed dependency activation selection");
    if(selections.has(entry.controllerId))return failScalarOutput(`dependencyActivationSelections duplicates controllerId ${entry.controllerId}`,"dependencyActivationSelections");
    selections.set(entry.controllerId,entry.branch);
  }
  return selections;
};

const parseConditionEvaluationTraces = (value: unknown): Map<ElementId, ConditionEvaluationTrace> => {
  if (!Array.isArray(value)) return failScalarOutput("conditionEvaluationTraces must be an array");
  const traces = new Map<ElementId, ConditionEvaluationTrace>();
  for (const [index, entry] of value.entries()) {
    if (!isPlainObject(entry) || Object.keys(entry).length !== 2 || !("elementId" in entry) || !("trace" in entry)) {
      return failScalarOutput(`conditionEvaluationTraces entry at index ${index} must contain only elementId && trace`);
    }
    if (typeof entry.elementId !== "string" || entry.elementId.length === 0) {
      return failScalarOutput(`conditionEvaluationTraces entry at index ${index} has an invalid elementId`);
    }
    if (traces.has(entry.elementId)) {
      return failScalarOutput(`conditionEvaluationTraces duplicates elementId ${entry.elementId}`,"conditionEvaluationTraces");
    }
    try {
      traces.set(entry.elementId, parseConditionEvaluationTraceJson(entry.trace));
    } catch (error) {
      return failScalarOutput(`conditionEvaluationTraces entry at index ${index} has an invalid trace: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return traces;
};

const parseModifierWinner = (value: unknown, path: string): DrawingModifierPropertyWinner | null => {
  if (value === null) return null;
  if (!isPlainObject(value) ||
    Object.keys(value).some(key => key !== "ownerElementId" && key !== "ownerExampleSourceIdentity" &&
      key !== "modifierName" && key !== "modifierSourceIdentity") ||
    ("modifierSourceIdentity" in value && (typeof value.modifierSourceIdentity !== "string" || !value.modifierSourceIdentity)) ||
    typeof value.modifierName !== "string" || !value.modifierName) {
    return failModifierInspection(`${path}.winner is malformed`);
  }
  if ("ownerExampleSourceIdentity" in value) {
    if ("ownerElementId" in value ||
      typeof value.ownerExampleSourceIdentity !== "string" || !value.ownerExampleSourceIdentity ||
      typeof value.modifierSourceIdentity !== "string" || !value.modifierSourceIdentity) {
      return failModifierInspection(`${path}.winner is malformed`);
    }
    return { ownerExampleSourceIdentity: value.ownerExampleSourceIdentity,
      modifierName: value.modifierName, modifierSourceIdentity: value.modifierSourceIdentity };
  }
  if (typeof value.ownerElementId !== "string" || !value.ownerElementId) {
    return failModifierInspection(`${path}.winner is malformed`);
  }
  return {
    ownerElementId: value.ownerElementId,
    modifierName: value.modifierName,
    ...(typeof value.modifierSourceIdentity === "string" ? { modifierSourceIdentity: value.modifierSourceIdentity } : {})
  };
};

const parseModifierProperty = (
  value: unknown,
  path: string,
  parseValue: (nested: unknown) => unknown
) => {
  if (!isPlainObject(value) || Object.keys(value).length !== 2 || !("value" in value) || !("winner" in value)) {
    return failModifierInspection(`${path} must contain only value && winner`);
  }
  return {
    value: parseValue(value.value),
    winner: parseModifierWinner(value.winner, path)
  };
};

const parseModifierVisible = (value: unknown, path: string) => {
  if (typeof value !== "boolean") {
    return failModifierInspection(`${path}.value is not a boolean visibility value`);
  }
  return value;
};

const parseModifierWidth = (value: unknown, path: string) => {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    return failModifierInspection(`${path}.value is not a finite non-negative number`);
  }
  return value;
};

const parseModifierStyle = (value: unknown, path: string) => {
  if (value !== "solid" && value !== "dashed" && value !== "dotted") {
    return failModifierInspection(`${path}.value is not a stroke style`);
  }
  return value;
};

const parseModifierColor = (value: unknown, path: string) => {
  if (!isPlainObject(value) || typeof value.kind !== "string") {
    return failModifierInspection(`${path}.value is not a stroke color`);
  }
  if (value.kind === "fixed" && Object.keys(value).length === 2 && typeof value.hex === "string") {
    return { kind: "fixed" as const, hex: value.hex };
  }
  if (value.kind === "themeRole" && Object.keys(value).length === 2 &&
    (value.role === "foreground" || value.role === "muted" || value.role === "accent" ||
      value.role === "info" || value.role === "warning" || value.role === "error")) {
    return { kind: "themeRole" as const, role: value.role };
  }
  return failModifierInspection(`${path}.value is not a supported stroke color`);
};

const parseModifierFill = (value: unknown, path: string): DrawingModifierFill | null => {
  if (value === null) return null;
  if (!isPlainObject(value) || typeof value.kind !== "string") {
    return failModifierInspection(`${path}.value is not a fill color`);
  }
  if (value.kind === "none" && Object.keys(value).length === 1) {
    return { kind: "none" };
  }
  if (value.kind === "fixed" && Object.keys(value).length === 2 &&
    typeof value.hex === "string" && /^#[0-9A-Fa-f]{6}$/.test(value.hex)) {
    return { kind: "fixed", hex: value.hex };
  }
  if (value.kind === "themeRole" && Object.keys(value).length === 2 &&
    (value.role === "foreground" || value.role === "muted" || value.role === "accent" ||
      value.role === "info" || value.role === "warning" || value.role === "error")) {
    return { kind: "themeRole", role: value.role };
  }
  return failModifierInspection(`${path}.value is not a supported fill color`);
};

const parseModifierFillOpacity = (value: unknown, path: string) => {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1) {
    return failModifierInspection(`${path}.value is not a finite fill opacity in the range 0..1`);
  }
  return value;
};

const parseEffectiveDrawingModifierResolutions = (
  value: unknown
): Map<ElementId, EffectiveDrawingModifierResolution> => {
  if (!Array.isArray(value)) return failModifierInspection("must be an array");
  const resolutions = new Map<ElementId, EffectiveDrawingModifierResolution>();
  for (const [index, entry] of value.entries()) {
    if (!isPlainObject(entry) || Object.keys(entry).length !== 2 ||
      typeof entry.elementId !== "string" || !entry.elementId || !("resolution" in entry)) {
      return failModifierInspection(`entry at index ${index} must contain only elementId && resolution`);
    }
    if (resolutions.has(entry.elementId)) {
      return failModifierInspection(`entry at index ${index} duplicates elementId ${entry.elementId}`,"effectiveDrawingModifierResolutions");
    }
    const resolution = entry.resolution;
    if (!isPlainObject(resolution) || Object.keys(resolution).length !== 7 ||
      !("visible" in resolution) || !("widthPx" in resolution) || !("lineType" in resolution) ||
      !("color" in resolution) || !("fill" in resolution) || !("fillOpacity" in resolution) || !("background" in resolution)) {
      return failModifierInspection(`entry at index ${index} has a malformed resolution`);
    }
    resolutions.set(entry.elementId, {
      visible: parseModifierProperty(
        resolution.visible,
        `entry at index ${index}.resolution.visible`,
        (nested) => parseModifierVisible(nested, `entry at index ${index}.resolution.visible`)
      ) as EffectiveDrawingModifierResolution["visible"],
      widthPx: parseModifierProperty(
        resolution.widthPx,
        `entry at index ${index}.resolution.widthPx`,
        (nested) => parseModifierWidth(nested, `entry at index ${index}.resolution.widthPx`)
      ) as EffectiveDrawingModifierResolution["widthPx"],
      lineType: parseModifierProperty(
        resolution.lineType,
        `entry at index ${index}.resolution.lineType`,
        (nested) => parseModifierStyle(nested, `entry at index ${index}.resolution.lineType`)
      ) as EffectiveDrawingModifierResolution["lineType"],
      color: parseModifierProperty(
        resolution.color,
        `entry at index ${index}.resolution.color`,
        (nested) => parseModifierColor(nested, `entry at index ${index}.resolution.color`)
      ) as EffectiveDrawingModifierResolution["color"],
      fill: parseModifierProperty(
        resolution.fill,
        `entry at index ${index}.resolution.fill`,
        (nested) => parseModifierFill(nested, `entry at index ${index}.resolution.fill`)
      ) as EffectiveDrawingModifierResolution["fill"],
      fillOpacity: parseModifierProperty(
        resolution.fillOpacity,
        `entry at index ${index}.resolution.fillOpacity`,
        (nested) => parseModifierFillOpacity(nested, `entry at index ${index}.resolution.fillOpacity`)
      ) as EffectiveDrawingModifierResolution["fillOpacity"],
      background: parseModifierProperty(
        resolution.background,
        `entry at index ${index}.resolution.background`,
        (nested) => {
          const path = `entry at index ${index}.resolution.background`;
          if (isPlainObject(nested) && nested.kind === "autoContrast" &&
              Object.keys(nested).length === 2 && typeof nested.foreground === "string") {
            return { kind: "autoContrast", foreground: nested.foreground } satisfies DrawingModifierBackground;
          }
          return parseModifierFill(nested, path) ?? failModifierInspection(`${path}.value must be an explicit paint or none`);
        }
      ) as EffectiveDrawingModifierResolution["background"]
    });
  }
  return resolutions;
};

export type EvaluationPayload = {
  labelPresentation?: LabelPresentation;
  computedGeometry: ComputedGeometry[];
  mirrorCopyPreviews?: Array<{ elementId: ElementId; preview: MirrorCopyPreview }>;
  transformationStageGeometry?: Array<{ key: string; geometry: ComputedGeometry }>;
  computedGeometryValues?: ComputedGeometryValueEntry[];
  geometryValueErrors?: GeometryValueEvaluationError[];
  preMutationGeometry?: ComputedGeometry[];
  consumedGeometryInputs?: ConsumedGeometryInputReceipt[];
  geometryMutationExecutions?: GeometryMutationExecution[];
  instanceBaseGeometry?: Array<{ instanceId: ElementId; geometry: ComputedGeometry[] }>;
  errors: DependencyError[];
  warnings: EvaluationWarning[];
  evaluatedElementIds: ElementId[];
  evaluationLimitIndex: number;
  effectiveVisibleElementIds: ElementId[];
  calculationOnlyElementIds?: ElementId[];
  effectiveEnabledElementIds: ElementId[];
  effectiveDrawingModifierStrokes?: Array<{ elementId: ElementId; stroke: DrawingModifierStroke }>;
  effectiveDrawingModifierResolutions?: Array<{
    elementId: ElementId;
    resolution: EffectiveDrawingModifierResolution;
  }>;
  conditionInactiveElementIds?: ElementId[];
  conditionEvaluationTraces?: Array<{ elementId: ElementId; trace: ConditionEvaluationTrace }>;
  dependencyActivationSelections?: Array<{controllerId:string;branch:string}>;
  forGroupGeneratedRows?: ForGroupGeneratedRow[];
  moduleParameterOccurrences?: Array<{ bindingKey: string; elementId: ElementId }>;
  /** Task 21: Rust && TypeScript share this JSON-friendly binding output. */
  inspectionResult?: ScalarInspectionResult;
  localLoopInspectionResult?: LocalLoopInspectionResult;
  generatedLegacyRangeInspectionResult?: GeneratedLegacyRangeResult;
  /** Selective native receipt, decoded only by the caller of that inspection. */
  generatedOccurrenceInputInspectionResult?: unknown;
  moduleLoopInspectionBatchResult?: ModuleLoopInspectionBatchResult;
  computedScalarBindings?: ScalarBindingEvaluationPayload[];
  computedScalarBindingVersions?: ScalarBindingVersionEvaluationPayload[];
};

export const evaluationResultToPayload = (result: EvaluationResult): EvaluationPayload => {
  const modifierResolutions = effectiveDrawingModifierResolutionsFromResult(result);
  return {
    computedGeometry: Array.from(result.computedGeometry.values()),
    ...(result.consumedGeometryInputs?.size?{consumedGeometryInputs:[...result.consumedGeometryInputs.values()]
      .sort((left,right)=>left.elementId<right.elementId?-1:left.elementId>right.elementId?1:0)}:{}),
    ...(result.labelPresentation ? { labelPresentation: result.labelPresentation } : {}),
    mirrorCopyPreviews: result.mirrorCopyPreviews?.size
      ? Array.from(result.mirrorCopyPreviews, ([elementId, preview]) => ({ elementId, preview }))
        .sort((left, right) => left.elementId.localeCompare(right.elementId))
      : undefined,
    transformationStageGeometry: result.transformationStageGeometry?.size
      ? Array.from(result.transformationStageGeometry, ([key, geometry]) => ({ key, geometry }))
        .sort((left, right) => left.key.localeCompare(right.key))
      : undefined,
    computedGeometryValues: result.computedGeometryValues?.size
      ? Array.from(result.computedGeometryValues.values())
      : undefined,
    geometryValueErrors: result.geometryValueErrors?.length
      ? result.geometryValueErrors
      : undefined,
    preMutationGeometry: result.preMutationGeometry?.size
      ? Array.from(result.preMutationGeometry.values())
      : undefined,
    geometryMutationExecutions: result.geometryMutationExecutions?.length
      ? result.geometryMutationExecutions
      : undefined,
    instanceBaseGeometry: result.instanceBaseGeometry?.size
      ? Array.from(result.instanceBaseGeometry, ([instanceId, geometry]) => ({ instanceId, geometry }))
      : undefined,
    errors: result.errors,
    warnings: result.warnings,
    evaluatedElementIds: Array.from(result.evaluatedElementIds ?? []),
    evaluationLimitIndex: result.evaluationLimitIndex ?? result.evaluatedElementIds?.size ?? 0,
    effectiveVisibleElementIds: Array.from(result.effectiveVisibleElementIds ?? []),
    ...(result.calculationOnlyElementIds?{calculationOnlyElementIds:[...result.calculationOnlyElementIds]}:{}),
    effectiveEnabledElementIds: Array.from(result.effectiveEnabledElementIds ?? []),
    effectiveDrawingModifierStrokes: result.effectiveDrawingModifierStrokes?.size
      ? Array.from(result.effectiveDrawingModifierStrokes, ([elementId, stroke]) => ({ elementId, stroke }))
      : undefined,
    effectiveDrawingModifierResolutions: modifierResolutions.size
      ? Array.from(modifierResolutions, ([elementId, resolution]) => ({ elementId, resolution }))
      : undefined,
    conditionInactiveElementIds: Array.from(result.conditionInactiveElementIds ?? []),
    conditionEvaluationTraces: result.conditionEvaluationTraces?.size
      ? Array.from(result.conditionEvaluationTraces, ([elementId, trace]) => ({ elementId, trace }))
      : undefined,
    dependencyActivationSelections: result.dependencyActivationSelections?.size
      ? [...result.dependencyActivationSelections].sort(([a],[b])=>a<b?-1:a>b?1:0).map(([controllerId,branch])=>({controllerId,branch}))
      : undefined,
    forGroupGeneratedRows: result.forGroupGeneratedRows?.length
      ? result.forGroupGeneratedRows
      : undefined,
    ...(result.moduleParameterOccurrences?.size ? {
      moduleParameterOccurrences: Array.from(result.moduleParameterOccurrences, ([bindingKey, elementId]) => ({ bindingKey, elementId }))
    } : {}),
    ...(result.inspectionResult ? { inspectionResult: result.inspectionResult } : {}),
    ...(result.localLoopInspectionResult ? { localLoopInspectionResult: result.localLoopInspectionResult } : {}),
    ...(result.generatedLegacyRangeInspectionResult ? { generatedLegacyRangeInspectionResult: result.generatedLegacyRangeInspectionResult } : {}),
    ...(result.generatedOccurrenceInputInspectionResult ? { generatedOccurrenceInputInspectionResult: result.generatedOccurrenceInputInspectionResult } : {}),
    ...(result.moduleLoopInspectionBatchResult ? { moduleLoopInspectionBatchResult: result.moduleLoopInspectionBatchResult } : {}),
    computedScalarBindings: result.computedScalarBindings
      ? Array.from(result.computedScalarBindings, ([bindingId, evaluation]) => ({ bindingId, evaluation }))
      : undefined,
    computedScalarBindingVersions: result.computedScalarBindingVersions
      ? Array.from(result.computedScalarBindingVersions.values())
      : undefined
  };
};

const inspectionFieldFor = (input: unknown): { inspectionResult?: ScalarInspectionResult } => {
  const inspectionResult = parseScalarInspectionResult(input);
  return inspectionResult ? { inspectionResult } : {};
};

const localLoopInspectionFieldFor = (input: unknown): { localLoopInspectionResult?: LocalLoopInspectionResult } => {
  const localLoopInspectionResult = parseLocalLoopInspectionResult(input);
  return localLoopInspectionResult ? { localLoopInspectionResult } : {};
};

const generatedLegacyRangeFieldFor = (input: unknown) => {
  const generatedLegacyRangeInspectionResult = parseGeneratedLegacyRangeResult(input);
  return generatedLegacyRangeInspectionResult ? { generatedLegacyRangeInspectionResult } : {};
};

const moduleLoopInspectionBatchFieldFor = (input: unknown): { moduleLoopInspectionBatchResult?: ModuleLoopInspectionBatchResult } => {
  const moduleLoopInspectionBatchResult = parseModuleLoopInspectionBatchResult(input);
  return moduleLoopInspectionBatchResult ? { moduleLoopInspectionBatchResult } : {};
};

type TerminalField = (value: unknown) => boolean;
type TerminalShape<T> = { [K in keyof T]-?: TerminalField };

const finite: TerminalField = value => typeof value === "number" && Number.isFinite(value);
const string: TerminalField = value => typeof value === "string";
const bool: TerminalField = value => typeof value === "boolean";
const nullable = (check: TerminalField): TerminalField => value => value === null || check(value);
const optional = (check: TerminalField): TerminalField => value => value === undefined || check(value);
const arrayOf = (check: TerminalField): TerminalField => value => {
  if(!Array.isArray(value)||Object.keys(value).length!==value.length)return false;
  for(let index=0;index<value.length;index++)if(!Object.hasOwn(value,index)||!check(value[index]))return false;
  return true;
};
const literal = (expected: string): TerminalField => value => value === expected;
const fields = (shape: Readonly<Record<string, TerminalField>>): TerminalField => {
  const entries = Object.entries(shape);
  return value => isPlainObject(value) && entries.every(([key, check]) => check(value[key]));
};

const nonemptyId:TerminalField=value=>typeof value==="string"&&value.length>0;
const nonnegativeIndex:TerminalField=value=>typeof value==="number"&&Number.isSafeInteger(value)&&value>=0;
const generatedStep=fields({templateForGroupId:nonemptyId,iterationIndex:nonnegativeIndex} satisfies TerminalShape<ForGroupGeneratedOccurrenceStep>);
const generatedRow=fields({forGroupId:nonemptyId,templateElementId:nonemptyId,generatedElementId:nonemptyId,
  iterationIndex:nonnegativeIndex,occurrencePath:value=>Array.isArray(value)&&value.length>0&&arrayOf(generatedStep)(value),
  variableName:string,variableValue:finite,elementName:string,elementType:value=>typeof value==="string"&&Object.hasOwn(runtimeElementPublicationContracts,value)
} satisfies TerminalShape<ForGroupGeneratedRow>);
export const isGeneratedOccurrencePublicationShape=arrayOf(generatedRow);

const xy = fields({ x: finite, y: finite } satisfies TerminalShape<{ x: number; y: number }>);
const identityFields = { elementId: string, name: string };
const nullableId = nullable(string);
const nullableNumber = nullable(finite);
const tangents = { startTangentAngleDeg: nullableNumber, endTangentAngleDeg: nullableNumber };
const pointShape = { ...identityFields, kind: literal("point"), x: finite, y: finite } satisfies
  TerminalShape<Extract<ComputedGeometry, { kind: "point" }>>;
const point = fields(pointShape);
const ends = { start: point, end: point };
const openEnds = { start: nullable(point), end: nullable(point) };
const pathSegmentShapesFor=(coordinate:TerminalField)=>({
  line:{kind:literal("line"),start:coordinate,end:coordinate,length:finite},
  bezier:{kind:literal("bezier"),start:coordinate,control1:xy,control2:xy,end:coordinate,length:finite},
  arc:{kind:literal("arc"),center:coordinate,start:coordinate,end:coordinate,radius:finite,startAngleDeg:finite,sweepAngleDeg:finite,length:finite}
});
const pathSegmentShapes=pathSegmentShapesFor(point) satisfies {
  [K in ComputedOffsetLineSegment["kind"]]:TerminalShape<Extract<ComputedOffsetLineSegment,{kind:K}>>
};
const polylineSegmentShape=pathSegmentShapes.line satisfies TerminalShape<ComputedPolylineSegment>;
const polylineSegment=fields(polylineSegmentShape);
const bezierSegment=fields({...ends,startPointId:nullableId,endPointId:nullableId,control1:xy,control2:xy} satisfies TerminalShape<ComputedBezierSegment>);
const arcCenter={center:point,radius:finite,startAngleDeg:finite,sweepAngleDeg:finite};

const byKind = (shapes: Readonly<Record<string, Readonly<Record<string, TerminalField>>>>): TerminalField => {
  const checks = new Map(Object.entries(shapes).map(([kind, shape]) => [kind, fields(shape)]));
  return value => isPlainObject(value) && typeof value.kind === "string" && (checks.get(value.kind)?.(value) ?? false);
};
const pathSegment = byKind(pathSegmentShapes);
const pathFields = { ...identityFields, ...openEnds, ...tangents, segments: arrayOf(pathSegment), closed: bool, length: finite };
type ExtractionStations = NonNullable<Extract<ComputedGeometry, { kind: "joinedPath" }>["extractionStations"]>;
const station = fields({ segmentIndex: finite, t: finite } satisfies TerminalShape<ExtractionStations["left"]>);
const extractionStations = fields({ left: station, right: station } satisfies TerminalShape<ExtractionStations>);

// Validate the selected receipt's declared wire shape, not the semantics
// of its geometry. The mapped type makes newly added required fields explicit.
const terminalGeometryShapes = {
  point: pointShape,
  line: {
    ...identityFields, ...ends, ...tangents, kind: literal("line"), startPointId: nullableId, endPointId: nullableId,
    length: finite, startAngleDeg: nullableNumber, endAngleDeg: nullableNumber
  },
  arcLine: {
    ...identityFields, ...ends, ...arcCenter, kind: literal("arcLine"), centerPointId: nullableId,
    length: finite, endAngleDeg: finite, startTangentAngleDeg: finite, endTangentAngleDeg: finite
  },
  bezierCurve: {
    ...identityFields, ...tangents, kind: literal("bezierCurve"), startPointId: nullableId, endPointId: nullableId,
    intermediatePointIds: arrayOf(string), intermediateSlotIds: arrayOf(string), segments: arrayOf(bezierSegment),
    length: finite, startHandleAngleDeg: finite, startHandleLength: finite, endHandleAngleDeg: finite, endHandleLength: finite
  },
  polyline: {
    ...identityFields, ...ends, ...tangents, kind: literal("polyline"), segments: arrayOf(polylineSegment),
    closed: bool, length: finite
  },
  offsetLine: { ...pathFields, kind: literal("offsetLine"), baseLineIds: arrayOf(string) },
  joinedPath: {
    ...pathFields, kind: literal("joinedPath"), pathIds: arrayOf(string),
    extractionStations: optional(extractionStations)
  },
  text: {
    ...identityFields, kind: literal("text"), text: string, anchor: nullable(point),
    fontSize: finite, angleDeg: optional(finite), anchorPosition: optional(isTextAnchorPosition)
  },
  image: {
    ...identityFields, kind: literal("image"), sourcePath: string, origin: point, naturalWidthPx: finite,
    naturalHeightPx: finite, sourceDpi: finite, targetPixelsPerMm: finite, scale: finite, angleDeg: finite,
    mirrorX: bool, widthMm: finite, heightMm: finite
  }
} satisfies { [K in ComputedGeometry["kind"]]: TerminalShape<Extract<ComputedGeometry, { kind: K }>> };
export const isComputedGeometryPublicationShape = byKind(terminalGeometryShapes);

// Immutable drawing values and mirror previews have no drawable identity;
// use their declared coordinate-only wire representation, with the same
// primitive path segment validation as ordinary drawables.
const geometryValueSegment=byKind(pathSegmentShapesFor(xy) satisfies {
  [K in ComputedGeometryValueOffsetLineSegment["kind"]]:TerminalShape<Extract<ComputedGeometryValueOffsetLineSegment,{kind:K}>>
});
const valueEnds={start:xy,end:xy};
const valuePathFields={start:nullable(xy),end:nullable(xy),segments:arrayOf(geometryValueSegment),closed:bool,length:finite,...tangents};
const valueShapes={
  point:{kind:literal("point"),x:finite,y:finite},
  line:{kind:literal("line"),...valueEnds,length:finite,startAngleDeg:nullableNumber,endAngleDeg:nullableNumber,...tangents},
  arcLine:{kind:literal("arcLine"),...valueEnds,center:xy,radius:finite,startAngleDeg:finite,endAngleDeg:finite,sweepAngleDeg:finite,
    startTangentAngleDeg:finite,endTangentAngleDeg:finite,length:finite},
  bezierCurve:{kind:literal("bezierCurve"),length:finite,segments:arrayOf(fields({...valueEnds,control1:xy,control2:xy} satisfies TerminalShape<ComputedGeometryValueBezierSegment>))},
  polyline:{kind:literal("polyline"),...valueEnds,...tangents,length:finite,closed:bool,
    segments:arrayOf(fields({...valueEnds,length:finite} satisfies TerminalShape<ComputedGeometryValuePolylineSegment>))},
  offsetLine:{kind:literal("offsetLine"),...valuePathFields},
  joinedPath:{kind:literal("joinedPath"),...valuePathFields,extractionStations:optional(extractionStations)}
} satisfies {[K in ComputedGeometryValue["kind"]]:TerminalShape<Extract<ComputedGeometryValue,{kind:K}>>};
export const isComputedGeometryValuePublicationShape=byKind(valueShapes);

const validatedBy=(parse:(value:unknown,path:string)=>unknown):TerminalField=>value=>{
  try{parse(value,"preview");return true;}catch{return false;}
};
const previewStroke=fields({widthPx:validatedBy(parseModifierWidth),style:validatedBy(parseModifierStyle),color:validatedBy(parseModifierColor)} satisfies TerminalShape<DrawingModifierStroke>);
const previewGroup=fields({sourceElementId:optional(string),closed:bool,segments:value=>Array.isArray(value)&&value.length>0&&arrayOf(geometryValueSegment)(value),
  stroke:previewStroke,fill:nullable(fields({color:validatedBy(parseModifierColor),opacity:validatedBy(parseModifierFillOpacity)}))} satisfies TerminalShape<MirrorCopyPreviewGroup>);
export const isMirrorCopyPreviewPublicationShape=fields({groups:value=>Array.isArray(value)&&value.length>0&&arrayOf(previewGroup)(value)} satisfies TerminalShape<MirrorCopyPreview>);


const selectedModuleBaseGeometry = (
  entries: EvaluationPayload["instanceBaseGeometry"], selected: readonly ElementId[]
): Map<ElementId, ComputedGeometry[]> => {
  const remaining = new Set(selected);
  const chosen = new Set(selected);
  const values = new Map<ElementId, ComputedGeometry[]>();
  if (entries !== undefined && !Array.isArray(entries)) throw new Error("Malformed Module terminal geometry table");
  // Prove raw uniqueness before the canonical Map can hide duplicated keys.
  for (const { instanceId, geometry } of entries ?? []) {
    if (chosen.has(instanceId) && (!remaining.delete(instanceId) || !Array.isArray(geometry) ||
        !geometry.every(isComputedGeometryPublicationShape))) {
      throw new Error("Ambiguous or malformed selected Module terminal geometry");
    }
    values.set(instanceId, geometry);
  }
  if (remaining.size !== 0) throw new Error("Missing selected Module terminal geometry");
  return values;
};

export const evaluationPayloadToResult = (
  payload: EvaluationPayload,
  selectedModuleInstanceIds?: readonly ElementId[]
): EvaluationResultWithDrawingModifierInspection => ({
  ...inspectionFieldFor(payload.inspectionResult),
  ...localLoopInspectionFieldFor(payload.localLoopInspectionResult),
  ...(payload.generatedLegacyRangeInspectionResult === undefined ? {}
    : generatedLegacyRangeFieldFor(payload.generatedLegacyRangeInspectionResult)),
  ...(payload.generatedOccurrenceInputInspectionResult===undefined?{}:{
    generatedOccurrenceInputInspectionResult:parseGeneratedOccurrenceInputInspectionResult(payload.generatedOccurrenceInputInspectionResult)
  }),
  ...moduleLoopInspectionBatchFieldFor(payload.moduleLoopInspectionBatchResult),
  computedGeometry: new Map(payload.computedGeometry.map((geometry) => [geometry.elementId, geometry])),
  ...(payload.consumedGeometryInputs===undefined?{}:{consumedGeometryInputs:parseConsumedGeometryInputs(payload.consumedGeometryInputs)}),
  ...(payload.labelPresentation ? { labelPresentation: payload.labelPresentation } : {}),
  mirrorCopyPreviews: new Map((payload.mirrorCopyPreviews ?? []).map(({ elementId, preview }) => [elementId, preview])),
  transformationStageGeometry: new Map(
    (payload.transformationStageGeometry ?? []).map(({ key, geometry }) => [key, geometry])
  ),
  computedGeometryValues: new Map(
    (payload.computedGeometryValues ?? []).map((entry) => [geometryValueOccurrenceKey(entry.occurrence), entry])
  ),
  geometryValueErrors: payload.geometryValueErrors ?? [],
  preMutationGeometry: new Map(
    (payload.preMutationGeometry ?? []).map((geometry) => [geometry.elementId, geometry])
  ),
  geometryMutationExecutions: payload.geometryMutationExecutions ?? [],
  instanceBaseGeometry: selectedModuleInstanceIds
    ? selectedModuleBaseGeometry(payload.instanceBaseGeometry, selectedModuleInstanceIds)
    : new Map((payload.instanceBaseGeometry ?? []).map(({ instanceId, geometry }) => [instanceId, geometry])),
  errors: payload.errors,
  warnings: payload.warnings,
  evaluatedElementIds: new Set(payload.evaluatedElementIds),
  evaluationLimitIndex: payload.evaluationLimitIndex,
  effectiveVisibleElementIds: new Set(payload.effectiveVisibleElementIds),
  ...(payload.calculationOnlyElementIds?{calculationOnlyElementIds:new Set(payload.calculationOnlyElementIds)}:{}),
  effectiveEnabledElementIds: new Set(payload.effectiveEnabledElementIds),
  effectiveDrawingModifierStrokes: new Map(
    (payload.effectiveDrawingModifierStrokes ?? []).map(({ elementId, stroke }) => [elementId, stroke])
  ),
  effectiveDrawingModifierResolutions: payload.effectiveDrawingModifierResolutions !== undefined
    ? parseEffectiveDrawingModifierResolutions(payload.effectiveDrawingModifierResolutions)
    : new Map(),
  conditionInactiveElementIds: new Set(payload.conditionInactiveElementIds ?? []),
  conditionEvaluationTraces: payload.conditionEvaluationTraces !== undefined
    ? parseConditionEvaluationTraces(payload.conditionEvaluationTraces)
    : new Map(),
  ...(payload.dependencyActivationSelections!==undefined?{
    dependencyActivationSelections:parseDependencyActivationSelections(payload.dependencyActivationSelections)
  }:{}),
  forGroupGeneratedRows: payload.forGroupGeneratedRows ?? [],
  ...(payload.moduleParameterOccurrences?.length ? {
    moduleParameterOccurrences: new Map(payload.moduleParameterOccurrences.map(({ bindingKey, elementId }) => [bindingKey, elementId]))
  } : {}),
  ...(payload.computedScalarBindings !== undefined
    ? {
        computedScalarBindings: parseComputedScalarBindings(payload.computedScalarBindings)
      }
    : {}),
  ...(payload.computedScalarBindingVersions !== undefined
    ? { computedScalarBindingVersions: parseComputedScalarBindingVersions(payload.computedScalarBindingVersions) }
    : {})
});
