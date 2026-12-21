import { TEXT_ANCHOR_POSITIONS } from "../model/cadDocumentTypes";
import { pointAnchorForElement } from "../model/pointAnchors";
import type { CadElement, PointAnchor } from "../types/geometry";
import type { ScalarType } from "../scalars/types";
import type { GeometryArrayType } from "../dsl/geometryArrayTypes";
import type { DslValueType } from "../dsl/dslValueTypes";

export type ParameterValueKind =
  | "text"
  | "boolean"
  | "number"
  | "reference"
  | "lineEndpointReference"
  | "lineReference"
  | "lineReferenceList"
  | "pointReferenceList"
  | "choice";

export type ParameterKey = string;

export type ParameterDefinition = {
  key: ParameterKey;
  label: string;
  kind: ParameterValueKind;
  allowCoordinate?: boolean;
  /** Canonical source-level value type when it differs from the UI kind. */
  valueType?: DslValueType;
  emptyInputDefaultValue?: number;
  stepLevels?: readonly number[];
  choiceOptions?: readonly string[];
  /** Source-level geometry-array type for broad path-list parameters. */
  geometryArrayType?: GeometryArrayType;
};

/**
 * The scalar type of a parameter is part of the parameter schema itself.
 * Consumers that compile typed values must use this helper as the single
 * schema-to-scalar-type mapping.
 */
export const scalarTypeForParameterDefinition = (
  definition: ParameterDefinition | undefined
): ScalarType | null => {
  if (!definition) return null;
  switch (definition.kind) {
    case "number":
      return { kind: "number" };
    case "boolean":
      return { kind: "boolean" };
    case "text":
      return { kind: "string" };
    case "choice":
      return { kind: "choice", options: definition.choiceOptions ?? [] };
    default:
      return null;
  }
};

/**
 * Projects the parameter schema into the canonical source-level value model.
 * `kind` remains the editor/runtime input kind; `valueType` is the semantic
 * override used for cases such as the optional text anchor.
 */
export const dslValueTypeForParameterDefinition = (
  definition: ParameterDefinition | undefined
): DslValueType | null => {
  if (!definition) return null;
  if (definition.valueType) return definition.valueType;
  switch (definition.kind) {
    case "number":
      return { kind: "number" };
    case "boolean":
      return { kind: "boolean" };
    case "text":
      return { kind: "string" };
    case "choice":
      return { kind: "choice", options: definition.choiceOptions ?? [] };
    case "reference":
    case "lineEndpointReference":
      return { kind: "point" };
    case "lineReference":
      return { kind: "path" };
    case "lineReferenceList":
      return { kind: "array", elementType: { kind: "path" } };
    case "pointReferenceList":
      return { kind: "array", elementType: { kind: "point" } };
  }
};

export const defaultNumericParameterStep = 1;
export const defaultNumericParameterStepLevels = [0.1, 1, 10, 100] as const;
export const ratioNumericParameterStepLevels = [0.01, 0.1, 1, 10] as const;
export const angleNumericParameterStepLevels = [0.1, 1, 15, 60, 90] as const;

const commonParameters: ParameterDefinition[] = [
  { key: "name", label: "名前", kind: "text" },
  { key: "enabled", label: "有効", kind: "boolean" },
  { key: "visible", label: "表示", kind: "boolean" },
];

/** Common parameter schema does not require a materialized element. */
export const commonParameterDefinitionFor = (key: string): ParameterDefinition | undefined =>
  commonParameters.find(definition => definition.key === key);

const pointAnchorParameters = ({
  anchor,
  key,
  label,
  allowCoordinate,
  valueType,
}: {
  anchor: PointAnchor | null;
  key: string;
  label: string;
  allowCoordinate: boolean;
  valueType?: DslValueType;
}): ParameterDefinition[] => [
  { key, label, kind: "reference", allowCoordinate, ...(valueType ? { valueType } : {}) },
  ...(anchor?.mode === "coordinate"
    ? [
        { key: `${key}:x`, label: `${label} x`, kind: "number" as const },
        { key: `${key}:y`, label: `${label} y`, kind: "number" as const },
      ]
    : []),
];

export const offsetLineSideParameterDefinition = {
  key: "side",
  label: "位置",
  kind: "choice",
  choiceOptions: ["right", "left"],
} as const satisfies ParameterDefinition;

export const polylineClosedParameterDefinition = {
  key: "closed",
  label: "閉じる",
  kind: "boolean",
} as const satisfies ParameterDefinition;

export const textAnchorPositionParameterDefinition = {
  key: "anchorPosition",
  label: "文字の基準位置",
  kind: "choice",
  choiceOptions: TEXT_ANCHOR_POSITIONS,
} as const satisfies ParameterDefinition;

const parameterDefinitionsForElement = (
  element: CadElement,
): ParameterDefinition[] => {
  switch (element.type) {
    case "materializedPoint":
      return [
        ...commonParameters,
        { key: "source", label: "ソース", kind: "reference", allowCoordinate: false, valueType: { kind: "point" } }
      ];
    case "materializedLine":
      return [
        ...commonParameters,
        { key: "source", label: "ソース", kind: "lineReference", valueType: { kind: "line" } }
      ];
    case "materializedPath":
      return [
        ...commonParameters,
        { key: "source", label: "ソース", kind: "lineReference", valueType: { kind: "path" } }
      ];
    case "group":
      return [
        ...commonParameters
      ];
    case "conditionalGroup":
      return [
        ...commonParameters,
        {
          key: "condition",
          label: "条件",
          kind: "number",
          emptyInputDefaultValue: 1,
        },
      ];
    case "forGroup":
      return [
        ...commonParameters,
        { key: "variableName", label: "変数名", kind: "text" },
        { key: "min", label: "最小", kind: "number" },
        { key: "max", label: "最大", kind: "number" },
        {
          key: "step",
          label: "ステップ",
          kind: "number",
          emptyInputDefaultValue: 1,
        },
      ];
    case "moduleInstance":
      return [...commonParameters];
    case "text":
      return [
        ...commonParameters,
        { key: "text", label: "テキスト", kind: "text" },
        ...pointAnchorParameters({
          anchor: element.anchor,
          key: "anchor",
          label: "基準点",
          allowCoordinate: true,
          valueType: { kind: "optional", valueType: { kind: "point" } },
        }),
        { key: "fontSize", label: "文字サイズ", kind: "number" },
        textAnchorPositionParameterDefinition,
        { key: "angleDeg", label: "角度", kind: "number" },
      ];
    case "freePoint":
      return [
        ...commonParameters,
        { key: "x", label: "x", kind: "number" },
        { key: "y", label: "y", kind: "number" },
      ];
    case "offsetPoint":
      return [
        ...commonParameters,
        ...pointAnchorParameters({
          anchor: pointAnchorForElement(element),
          key: "fromPoint",
          label: "基準点",
          allowCoordinate: false,
        }),
        { key: "dx", label: "dx", kind: "number" },
        { key: "dy", label: "dy", kind: "number" },
      ];
    case "polarOffsetPoint":
      return [
        ...commonParameters,
        ...pointAnchorParameters({
          anchor: pointAnchorForElement(element),
          key: "fromPoint",
          label: "基準点",
          allowCoordinate: false,
        }),
        {
          key: "angleDeg",
          label: "角度",
          kind: "number",
          stepLevels: angleNumericParameterStepLevels,
        },
        { key: "distance", label: "距離", kind: "number" },
      ];
    case "divisionPoint":
      return [
        ...commonParameters,
        ...pointAnchorParameters({
          anchor: element.startPoint,
          key: "startPoint",
          label: "始点",
          allowCoordinate: false,
        }),
        ...pointAnchorParameters({
          anchor: element.endPoint,
          key: "endPoint",
          label: "終点",
          allowCoordinate: false,
        }),
        {
          key: "placementMode",
          label: "方式",
          kind: "choice",
          choiceOptions: ["distance", "ratio"],
        },
        { key: "distance", label: "距離", kind: "number" },
        {
          key: "ratio",
          label: "割合",
          kind: "number",
          emptyInputDefaultValue: 1,
          stepLevels: ratioNumericParameterStepLevels,
        },
      ];
    case "lineDivisionPoint":
      return [
        ...commonParameters,
        { key: "endpoint", label: "端点", kind: "lineEndpointReference" },
        {
          key: "placementMode",
          label: "方式",
          kind: "choice",
          choiceOptions: ["distance", "ratio"],
        },
        { key: "distance", label: "距離", kind: "number" },
        {
          key: "ratio",
          label: "割合",
          kind: "number",
          emptyInputDefaultValue: 1,
          stepLevels: ratioNumericParameterStepLevels,
        },
      ];
    case "intersectionPoint":
      return [
        ...commonParameters,
        { key: "line1Id", label: "線1", kind: "lineReference" },
        { key: "line2Id", label: "線2", kind: "lineReference" },
        { key: "intersectionIndex", label: "番号", kind: "number" },
        { key: "useExtensions", label: "延長", kind: "boolean" },
      ];
    case "lineTangentOffsetPoint":
      return [
        ...commonParameters,
        { key: "baseLineId", label: "基準線", kind: "lineReference" },
        {
          key: "basePoint",
          label: "基準点",
          kind: "reference",
          allowCoordinate: false,
        },
        {
          key: "tangentAngleDeg",
          label: "接線角度",
          kind: "number",
          stepLevels: angleNumericParameterStepLevels,
        },
        {
          key: "curveSide",
          label: "曲率側",
          kind: "choice",
          choiceOptions: ["convex", "concave"],
        },
        { key: "distance", label: "距離", kind: "number" },
      ];
    case "bezierExtremePoint":
      return [
        ...commonParameters,
        { key: "baseLineId", label: "ベジェ線", kind: "lineReference" },
        { key: "segmentIndex", label: "区間番号", kind: "number" },
        {
          key: "directionDeg",
          label: "方向",
          kind: "number",
          stepLevels: angleNumericParameterStepLevels,
        },
      ];
    case "bezierBulgePoint":
      return [
        ...commonParameters,
        { key: "baseLineId", label: "ベジェ線", kind: "lineReference" },
        { key: "segmentIndex", label: "区間番号", kind: "number" },
      ];
    case "splitLine":
      return [
        ...commonParameters,
        { key: "baseLineId", label: "基準線", kind: "lineReference" },
        {
          key: "splitPoint",
          label: "点",
          kind: "reference",
          allowCoordinate: false,
        },
      ];
    case "line":
      return [
        ...commonParameters,
        ...pointAnchorParameters({
          anchor: element.startPoint,
          key: "startPoint",
          label: "始点",
          allowCoordinate: true,
        }),
        ...pointAnchorParameters({
          anchor: element.endPoint,
          key: "endPoint",
          label: "終点",
          allowCoordinate: true,
        }),
      ];
    case "polyline":
      return [
        ...commonParameters,
        { key: "points", label: "点", kind: "pointReferenceList" },
        ...(element.points ?? []).flatMap((anchor, index) => pointAnchorParameters({
          anchor, key: `points:${index}`, label: `点 ${index + 1}`, allowCoordinate: true
        }).filter(definition => definition.kind === "number")),
        polylineClosedParameterDefinition,
      ];
    case "angleLengthLine":
      return [
        ...commonParameters,
        ...pointAnchorParameters({
          anchor: element.startPoint,
          key: "startPoint",
          label: "始点",
          allowCoordinate: true,
        }),
        {
          key: "angleDeg",
          label: "角度",
          kind: "number",
          stepLevels: angleNumericParameterStepLevels,
        },
        { key: "length", label: "長さ", kind: "number" },
      ];
    case "commonTangentLine":
      return [
        ...commonParameters,
        { key: "firstLineId", label: "1つ目の円弧", kind: "lineReference" },
        { key: "secondLineId", label: "2つ目の円弧", kind: "lineReference" },
        { key: "kind", label: "接線種別", kind: "choice", choiceOptions: ["external", "internal"] },
        { key: "side", label: "側", kind: "choice", choiceOptions: ["left", "right"] },
      ];
    case "arcLine":
      return [
        ...commonParameters,
        ...pointAnchorParameters({
          anchor: element.centerPoint,
          key: "centerPoint",
          label: "中心点",
          allowCoordinate: true,
        }),
        { key: "radius", label: "半径", kind: "number" },
        {
          key: "startAngleDeg",
          label: "中心から始点への角度",
          kind: "number",
          stepLevels: angleNumericParameterStepLevels,
        },
        {
          key: "endAngleDeg",
          label: "中心から終点への角度",
          kind: "number",
          stepLevels: angleNumericParameterStepLevels,
        },
        {
          key: "direction",
          label: "進行方向",
          kind: "choice",
          choiceOptions: ["counterclockwise", "clockwise"],
        },
      ];
    case "threePointArcLine":
      return [
        ...commonParameters,
        ...pointAnchorParameters({
          anchor: element.point1,
          key: "point1",
          label: "点1",
          allowCoordinate: true,
        }),
        ...pointAnchorParameters({
          anchor: element.point2,
          key: "point2",
          label: "点2",
          allowCoordinate: true,
        }),
        ...pointAnchorParameters({
          anchor: element.point3,
          key: "point3",
          label: "点3",
          allowCoordinate: true,
        }),
        {
          key: "startAngleDeg",
          label: "中心から始点への角度",
          kind: "number",
          stepLevels: angleNumericParameterStepLevels,
        },
        {
          key: "endAngleDeg",
          label: "中心から終点への角度",
          kind: "number",
          stepLevels: angleNumericParameterStepLevels,
        },
      ];
    case "cornerRadiusArcLine":
      return [
        ...commonParameters,
        { key: "endpoint1", label: "端点1", kind: "lineEndpointReference" },
        { key: "endpoint2", label: "端点2", kind: "lineEndpointReference" },
        { key: "radius", label: "半径", kind: "number" },
        { key: "intersectionIndex", label: "番号", kind: "number" },
      ];
    case "edge":
      return [
        { key: "endpoint1", label: "端点1", kind: "lineEndpointReference" },
        { key: "endpoint2", label: "端点2", kind: "lineEndpointReference" },
        { key: "intersectionIndex", label: "番号", kind: "number" },
      ];
    case "extendTrim":
      return [
        { key: "endpoint", label: "端点", kind: "lineEndpointReference" },
        {
          key: "point",
          label: "点",
          kind: "reference",
          allowCoordinate: false,
        },
      ];
    case "pathReverse":
      return [
        { key: "targetLineId", label: "対象線", kind: "lineReference" },
      ];
    case "bezierCurve":
      return [
        ...commonParameters,
        ...pointAnchorParameters({
          anchor: element.startPoint,
          key: "startPoint",
          label: "始点",
          allowCoordinate: true,
        }),
        {
          key: "startHandleAngleDeg",
          label: "始点ハンドル角度",
          kind: "number",
          stepLevels: angleNumericParameterStepLevels,
        },
        { key: "startHandleLength", label: "始点ハンドル長", kind: "number" },
        ...element.intermediatePoints.flatMap((point, index) => [
          ...pointAnchorParameters({
            anchor: point.point,
            key: `intermediate:${point.id}:point`,
            label: `中間点${index + 1}`,
            allowCoordinate: true,
          }),
          {
            key: `intermediate:${point.id}:handleAngleDeg`,
            label: `中間点${index + 1}角度`,
            kind: "number" as const,
            stepLevels: angleNumericParameterStepLevels,
          },
          {
            key: `intermediate:${point.id}:incomingHandleLength`,
            label: `中間点${index + 1}前長さ`,
            kind: "number" as const,
          },
          {
            key: `intermediate:${point.id}:outgoingHandleLength`,
            label: `中間点${index + 1}後長さ`,
            kind: "number" as const,
          },
        ]),
        ...pointAnchorParameters({
          anchor: element.endPoint,
          key: "endPoint",
          label: "終点",
          allowCoordinate: true,
        }),
        {
          key: "endHandleAngleDeg",
          label: "終点ハンドル角度",
          kind: "number",
          stepLevels: angleNumericParameterStepLevels,
        },
        { key: "endHandleLength", label: "終点ハンドル長", kind: "number" },
      ];
    case "offsetLine":
      return [
        ...commonParameters,
        { key: "baseLineIds", label: "基準線", kind: "lineReferenceList" },
        { key: "offset", label: "オフセット量", kind: "number" },
        offsetLineSideParameterDefinition,
        { key: "closed", label: "閉じる", kind: "boolean" },
        {
          key: "suppressTrimWarnings",
          label: "トリム警告を表示しない",
          kind: "boolean",
        },
      ];
    case "joinedPath":
      return [
        ...commonParameters,
        { key: "pathIds", label: "パス", kind: "lineReferenceList", geometryArrayType: { kind: "geometryArray", elementType: "path" } },
        { key: "closed", label: "閉じる", kind: "boolean" },
      ];
    case "copyLine":
    case "move":
      return [
        ...(element.type === "move" ? [] : commonParameters),
        ...pointAnchorParameters({
          anchor: element.startPoint,
          key: "startPoint",
          label: "始点",
          allowCoordinate: false,
        }),
        ...pointAnchorParameters({
          anchor: element.endPoint ?? null,
          key: "endPoint",
          label: "終点",
          allowCoordinate: false,
        }),
        {
          key: "scale",
          label: "倍率",
          kind: "number",
          emptyInputDefaultValue: 1,
          stepLevels: ratioNumericParameterStepLevels,
        },
        {
          key: "angleDeg",
          label: "角度",
          kind: "number",
          stepLevels: angleNumericParameterStepLevels,
        },
        { key: "mirrorX", label: "左右反転", kind: "boolean" },
        {
          key: "baseLineIds",
          label: element.type === "move" ? "対象線" : "基準線",
          kind: "lineReferenceList",
        },
      ];
    case "symmetricCopyLine":
    case "symmetricMove":
      return [
        ...(element.type === "symmetricMove" ? [] : commonParameters),
        ...pointAnchorParameters({
          anchor: element.axisPoint1,
          key: "axisPoint1",
          label: "対称点1",
          allowCoordinate: false,
        }),
        ...pointAnchorParameters({
          anchor: element.axisPoint2,
          key: "axisPoint2",
          label: "対称点2",
          allowCoordinate: false,
        }),
        {
          key: "baseLineIds",
          label: element.type === "symmetricMove" ? "対象線" : "基準線",
          kind: "lineReferenceList",
        },
      ];
    case "image":
      return [
        ...commonParameters,
        { key: "sourcePath", label: "画像ファイル", kind: "text" },
        ...pointAnchorParameters({
          anchor: element.originPoint,
          key: "originPoint",
          label: "基準点",
          allowCoordinate: true,
        }),
        { key: "naturalWidthPx", label: "元画像幅", kind: "number" },
        { key: "naturalHeightPx", label: "元画像高", kind: "number" },
        { key: "sourceDpi", label: "元画像DPI", kind: "number" },
        { key: "targetPixelsPerMm", label: "目標 pixels/mm", kind: "number" },
        {
          key: "scale",
          label: "倍率",
          kind: "number",
          emptyInputDefaultValue: 1,
          stepLevels: ratioNumericParameterStepLevels,
        },
        {
          key: "angleDeg",
          label: "角度",
          kind: "number",
          stepLevels: angleNumericParameterStepLevels,
        },
        { key: "mirrorX", label: "左右反転", kind: "boolean" },
      ];
  }
};

export const getParameterDefinitions = (
  element: CadElement,
): ParameterDefinition[] =>
  parameterDefinitionsForElement(element);

export const findParameterDefinition = (
  element: CadElement,
  key: string | null,
) =>
  getParameterDefinitions(element).find((definition) => definition.key === key);

export const getNumericParameterStepLevels = (
  definition: ParameterDefinition,
) => definition.stepLevels ?? defaultNumericParameterStepLevels;

export const getEmptyNumericInputDefaultValue = (
  definition?: ParameterDefinition,
) => definition?.emptyInputDefaultValue ?? 0;
