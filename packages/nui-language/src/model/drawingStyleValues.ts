import type {
  DrawingModifierFill,
  DrawingModifierStrokeColor,
  DrawingModifierStrokeStyle
} from "./cadDocumentTypes";

// Presentation values are shared by the old authoring syntax and TypeScript
// applications. Grammar, units and source diagnostics belong to each frontend.
export const drawingLineTypes = ["solid", "dashed", "dotted"] as const;
export const drawingThemeRoles = ["foreground", "muted", "accent", "info", "warning", "error"] as const;
const styles = new Set<string>(drawingLineTypes);
const themeRoles = new Set<string>(drawingThemeRoles);
const fixedColor = /^#[0-9a-fA-F]{6}$/;

export const isDrawingLineType = (value: unknown): value is DrawingModifierStrokeStyle =>
  typeof value === "string" && styles.has(value);

export const isDrawingThemeRole = (value: string): value is (typeof drawingThemeRoles)[number] => themeRoles.has(value);

export const drawingColor = (value: string): DrawingModifierStrokeColor | undefined => {
  if (isDrawingThemeRole(value)) return { kind: "themeRole", role: value };
  return fixedColor.test(value) ? { kind: "fixed", hex: value.toLowerCase() } : undefined;
};

export const drawingFill = (value: string): DrawingModifierFill | undefined =>
  value === "none" ? { kind: "none" } : drawingColor(value);
