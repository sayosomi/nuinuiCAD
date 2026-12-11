import type {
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
};
