import type {
  DrawingModifierFill,
  DrawingModifierStrokeColor,
  DrawingModifierStrokeStyle
} from "../types/geometry";
import type { DslSpan } from "./dslTypes";
import { parseDslSourceReferenceAt } from "./dslReferenceTokens";
import { authoredNumericLiteralParts } from "./dslNumericLiteralMetadata";
import { IDENTIFIER_PATTERN, scanScalarSourceLiteral } from "../scalars/literalScanner";
import { choiceAfterStep, stepDslNumericLiteral, type DslValueStepDirection } from "./dslValueStep";

const visibleOptions = ["true", "false"] as const;
const lineTypeOptions = ["solid", "dashed", "dotted"] as const;
const noFill = "none";
const themeColorOptions = ["foreground", "muted", "accent", "info", "warning", "error"] as const;

export const modifierPropertySchema = [
  { key: "visible", kind: "choice", options: visibleOptions },
  { key: "width", kind: "numeric", unit: "px", step: 0.1, options: ["0px", "0.5px", "1px", "1.5px", "2px"] },
  { key: "lineType", kind: "choice", options: lineTypeOptions },
  { key: "color", kind: "color", options: themeColorOptions },
  { key: "fill", kind: "color", options: [...themeColorOptions, noFill] },
  { key: "fillOpacity", kind: "numeric", step: 0.1, options: ["0", "0.25", "0.5", "0.75", "1"] }
] as const;

export type ModifierPropertyKey = (typeof modifierPropertySchema)[number]["key"];
export type ModifierAuthoringTokenKind = "value" | "width" | "unit" | "style" | "themeRole" | "fixedColor";
export type ModifierAuthoringToken = { kind: ModifierAuthoringTokenKind; span: DslSpan };
export type ModifierValueParseFailure = { message: string; code: string };

export const modifierPropertyMetadata = (key: string) =>
  modifierPropertySchema.find((property) => property.key === key) ?? null;

const styles = new Set<string>(lineTypeOptions);
const themeRoles = new Set<string>(themeColorOptions);
const fixedColor = /^#[0-9a-fA-F]{6}$/;

const widthLiteral = /^(\d+(?:\.\d*)?|\.\d+)(px)/;
export const parseModifierWidthValue = (value: string): { value: number } | ModifierValueParseFailure => {
  const parts = authoredNumericLiteralParts(value.trim(), widthLiteral);
  const width = parts ? Number(parts.raw.slice(0, -2)) : NaN;
  return Number.isFinite(width) && width >= 0
    ? { value: width }
    : { message: "style の width は有限な非負の10進数pxリテラルで指定してください(例: 0px、1.5px)。", code: "style-width-invalid" };
};

export const parseModifierLineTypeValue = (value: string): { value: DrawingModifierStrokeStyle } | ModifierValueParseFailure =>
  styles.has(value)
    ? { value: value as DrawingModifierStrokeStyle }
    : { message: `style の lineType は ${lineTypeOptions.join(" / ")} のいずれかで指定してください。`, code: "style-line-type-invalid" };

export const parseModifierVisibleValue = (value: string): { value: boolean } | ModifierValueParseFailure =>
  (visibleOptions as readonly string[]).includes(value)
    ? { value: value === "true" }
    : { message: `style の visible は ${visibleOptions.join(" / ")} のいずれかで指定してください。`, code: "style-visible-invalid" };

export const parseModifierColorValue = (value: string): { value: DrawingModifierStrokeColor } | ModifierValueParseFailure => {
  if (themeRoles.has(value)) return { value: { kind: "themeRole", role: value as (typeof themeColorOptions)[number] } };
  if (value.startsWith("#")) {
    return fixedColor.test(value)
      ? { value: { kind: "fixed", hex: value.toLowerCase() } }
      : { message: "style の color 固定色は #RRGGBB の形式で指定してください。", code: "style-color-fixed-invalid" };
  }
  return { message: `style の color は ${themeColorOptions.join(" / ")} または #RRGGBB で指定してください。`, code: "style-color-invalid" };
};

export const parseModifierFillValue = (value: string): { value: DrawingModifierFill } | ModifierValueParseFailure => {
  if (value === noFill) return { value: { kind: "none" } };
  const parsed = parseModifierColorValue(value);
  return "message" in parsed
    ? { message: `style の fill は ${themeColorOptions.join(" / ")}、#RRGGBB、または ${noFill} で指定してください。`, code: "style-fill-invalid" }
    : { value: parsed.value };
};

// A direct literal keeps its existing grammar, even if a const has the same
// name as a reserved color. Only defer a bare Source name to compilation.
export const modifierConstExpectedType = (key: string): "string" | "number" | null =>
  key === "color" || key === "fill" ? "string" :
    key === "width" || key === "fillOpacity" ? "number" : null;

export const modifierConstReference = (key: string, value: string): string | null => {
  if (!modifierConstExpectedType(key)) return null;
  const name = value.trim();
  if (IDENTIFIER_PATTERN.exec(name)?.[0] !== name) return null;
  if ((key === "color" || key === "fill") &&
      (themeRoles.has(name) || name === noFill)) return null;
  return name;
};

/** Color properties may defer exactly one authored public instance member.
 * Parsing preserves the receiver and public slot as separate tokens. */
export const modifierPublicColorReference = (key: string, value: string, allowIncompleteProperty = false) => {
  if (key !== "color" && key !== "fill") return null;
  const start = value.length - value.trimStart().length;
  const end = value.trimEnd().length;
  const read = parseDslSourceReferenceAt(value, start, end, { rolePostfix: true, allowIncompleteProperty });
  if (read.kind !== "valid" || read.end !== end) return null;
  const [member] = read.reference.postfix ?? [];
  return read.reference.postfix?.length === 1 && member?.kind === "member" && !member.optional
    ? { receiver: read.reference, member }
    : null;
};

export const parseModifierFillOpacityValue = (value: string): { value: number } | ModifierValueParseFailure => {
  const parts = authoredNumericLiteralParts(value.trim());
  const opacity = parts ? Number(parts.raw) : NaN;
  if (!Number.isFinite(opacity)) {
    return { message: "style の fillOpacity は有限な数値で指定してください。", code: "style-fill-opacity-invalid-number" };
  }
  if (opacity < 0 || opacity > 1) {
    return { message: "style の fillOpacity は 0 以上 1 以下で指定してください。", code: "style-fill-opacity-out-of-range" };
  }
  return { value: opacity };
};

type ModifierConstLiteralResult =
  | { kind: "fixed"; color: Extract<DrawingModifierStrokeColor, { kind: "fixed" }> }
  | { kind: "numeric"; value: number }
  | { kind: "error"; code: string; message: string };

export const parseModifierConstLiteral = (key: string, initializer: string): ModifierConstLiteralResult => {
  const source = initializer.trim();
  const notLiteral = (type: "文字列" | "数値"): ModifierConstLiteralResult => ({
    kind: "error", code: "style-const-not-literal", message: `${type}リテラルで初期化してください。`
  });
  if (modifierConstExpectedType(key) === "string") {
    const token = scanScalarSourceLiteral(source);
    if (token?.kind !== "string") return notLiteral("文字列");
    const color = parseModifierColorValue(token.cooked);
    return "value" in color && color.value.kind === "fixed" ? { kind: "fixed", color: color.value } : {
      kind: "error", code: "style-const-invalid-color", message: "#RRGGBB の固定色で指定してください。"
    };
  }
  const parts = authoredNumericLiteralParts(source);
  if (!parts) return notLiteral("数値");
  const value = Number(parts.raw);
  if (key === "width") {
    return Number.isFinite(value) && value >= 0 ? { kind: "numeric", value } : {
      kind: "error", code: "style-const-invalid-width", message: "有限な非負の数値で指定してください。"
    };
  }
  const opacity = parseModifierFillOpacityValue(source);
  return "value" in opacity ? { kind: "numeric", value: opacity.value } : {
    kind: "error", code: "style-const-invalid-fill-opacity", message: "0 以上 1 以下の有限な数値で指定してください。"
  };
};

/** Exact logical sub-token spans; the strict parser and editor queries share this owner. */
export const modifierPropertyAuthoringTokens = (key: string, value: string, valueSpan: DslSpan): readonly ModifierAuthoringToken[] => {
  const leading = value.search(/\S/);
  if (leading < 0) return [];
  const start = valueSpan.start + leading;
  const trimmed = value.trim();
  if (modifierConstReference(key, trimmed) || modifierPublicColorReference(key, trimmed)) return [];
  if (key === "width") {
    const parts = authoredNumericLiteralParts(trimmed, widthLiteral);
    if (!parts) return [];
    const unit = start + parts.raw.length - 2;
    return [
      { kind: "width", span: { start, end: unit } },
      { kind: "unit", span: { start: unit, end: unit + 2 } }
    ];
  }
  if (key === "lineType") return [{ kind: "style", span: { start, end: start + trimmed.length } }];
  if (key === "color" || key === "fill") {
    return [{ kind: trimmed.startsWith("#") ? "fixedColor" : trimmed === noFill ? "value" : "themeRole", span: { start, end: start + trimmed.length } }];
  }
  if (key === "visible") return [{ kind: "value", span: { start, end: start + trimmed.length } }];
  if (key === "fillOpacity") {
    const parts = authoredNumericLiteralParts(trimmed);
    return [{ kind: "value", span: { start, end: start + (parts?.raw.length ?? trimmed.length) } }];
  }
  return [];
};

export type ModifierValueStepResult = {
  insert: string;
};

/** Steps one parser/index-owned style sub-token using the shared property metadata. */
export const resolveModifierValueStep = (
  key: string,
  tokenKind: ModifierAuthoringTokenKind,
  value: string,
  direction: DslValueStepDirection
): ModifierValueStepResult | null => {
  const metadata = modifierPropertyMetadata(key);
  if (!metadata || tokenKind === "fixedColor" || tokenKind === "unit") return null;

  if (key === "width" && metadata.kind === "numeric" && tokenKind === "width") {
    const insert = stepDslNumericLiteral(value, metadata.step, direction);
    if (insert === null || insert === value || "message" in parseModifierWidthValue(`${insert}px`)) return null;
    return { insert };
  }

  if (key === "fillOpacity" && metadata.kind === "numeric" && tokenKind === "value") {
    const insert = stepDslNumericLiteral(value, metadata.step, direction);
    if (insert === null || insert === value || "message" in parseModifierFillOpacityValue(insert)) return null;
    return { insert };
  }

  if (
    metadata.kind === "choice" &&
    ((key === "visible" && tokenKind === "value") || (key === "lineType" && tokenKind === "style"))
  ) {
    const insert = choiceAfterStep(value, metadata.options, direction);
    return insert && insert !== value ? { insert } : null;
  }

  if ((key === "color" || key === "fill") && metadata.kind === "color" && (tokenKind === "themeRole" || (key === "fill" && tokenKind === "value"))) {
    const insert = choiceAfterStep(value, metadata.options, direction);
    return insert && insert !== value ? { insert } : null;
  }
  return null;
};
