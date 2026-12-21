import type { ScalarExpressionType } from "../scalars/types";
import type {
  DrawingModifierBackground,
  DrawingModifierFill,
  DrawingModifierStrokeColor,
  DrawingModifierStrokeStyle,
  ElementId
} from "../types/geometry";

/** Exact-current authored winner for one effective Drawing Modifier property.
 * Authored display name is not a source identity. */
export type DrawingModifierPropertyWinner = {
  ownerElementId: ElementId;
  ownerExampleSourceIdentity?: never;
  modifierName: string;
  modifierSourceIdentity?: string;
} | {
  ownerExampleSourceIdentity: string;
  ownerElementId?: never;
  modifierName: string;
  modifierSourceIdentity: string;
};

export type DrawingModifierPropertyResolution<T> = {
  value: T;
  winner: DrawingModifierPropertyWinner | null;
};

/**
 * Winner-only Style inspection for one runtime element.
 * Built-in defaults deliberately use `winner: null` rather than inventing a
 * source location. Style visibility is presentation-only and cannot disable
 * computation or override a direct/ancestor visible:false hard gate.
 */
export type EffectiveDrawingModifierResolution = {
  visible: DrawingModifierPropertyResolution<boolean>;
  widthPx: DrawingModifierPropertyResolution<number>;
  lineType: DrawingModifierPropertyResolution<DrawingModifierStrokeStyle>;
  color: DrawingModifierPropertyResolution<DrawingModifierStrokeColor>;
  fill: DrawingModifierPropertyResolution<DrawingModifierFill | null>;
  fillOpacity: DrawingModifierPropertyResolution<number>;
  background: DrawingModifierPropertyResolution<DrawingModifierBackground>;
};

/** The authored Style read schema, independent of rendering and paint eligibility. */
const styleReadPropertyTypes = {
  "style.color": { kind: "string" },
  "style.fill": { kind: "optional", valueType: { kind: "string" } },
  "style.width": { kind: "number" },
  "style.lineType": { kind: "choice", options: ["solid", "dashed", "dotted"] },
  "style.fillOpacity": { kind: "number" }
} as const satisfies Record<string, ScalarExpressionType>;

export const styleReadProperties = () => Object.entries(styleReadPropertyTypes)
  .map(([property, type]) => ({ name: property.slice("style.".length), type }));

export const styleReadPropertyType = (property: string): ScalarExpressionType | null =>
  Object.hasOwn(styleReadPropertyTypes, property)
    ? styleReadPropertyTypes[property as keyof typeof styleReadPropertyTypes]
    : null;

/** Internal typed wire selector. The authored grammar never admits it. */
const styleOriginPrefix = "style-origin:";
export const styleOriginSelector = (valueProperty: string): string | null =>
  styleReadPropertyType(valueProperty) ? styleOriginPrefix + valueProperty : null;

export const styleOriginValueSelector = (property: string): string | null => {
  if (!property.startsWith(styleOriginPrefix)) return null;
  const key = property.slice(styleOriginPrefix.length);
  return styleReadPropertyType(key) ? key : null;
};

export const styleRuntimePropertyType = (property: string): ScalarExpressionType | null =>
  styleOriginValueSelector(property) ? { kind: "optional", valueType: { kind: "string" } } : styleReadPropertyType(property);
