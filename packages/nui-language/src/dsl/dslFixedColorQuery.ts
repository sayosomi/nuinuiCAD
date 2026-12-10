import { exactPhysicalSpan } from "./dslDiagnosticSpan";
import { modifierConstReference, parseModifierConstLiteral } from "./dslModifierAuthoring";
import { resolveSourceLexicalDeclaration } from "./sourceLexicalNamespaceIndex";
import { createModifierAuthoringIndex } from "./dslModifierAuthoringIndex";
import type { CompiledDslDocument } from "./dslDocument";
import type { SourceRevision, SourceSnapshot } from "./logicalStatementSourceMap";

export type DslFixedColor = { red: number; green: number; blue: number; alpha: 1 };
export type DslFixedColorRange = { from: number; to: number };
export type DslFixedColorResult = { color: DslFixedColor; hex: string; range: DslFixedColorRange };

export type DslFixedColorSemanticSnapshot = {
  sourceRevision: SourceRevision;
  sourceText?: string;
  compiled?: CompiledDslDocument;
};

export type DslFixedColorQueryInput = {
  source: SourceSnapshot;
  semantic?: DslFixedColorSemanticSnapshot;
};

const fixedColor = /^#([0-9a-fA-F]{2})([0-9a-fA-F]{2})([0-9a-fA-F]{2})$/;

const semanticSourceText = (semantic: DslFixedColorSemanticSnapshot) =>
  semantic.sourceText ?? semantic.compiled?.spans.sourceMap.source;

const semanticIsExact = (source: SourceSnapshot, semantic: DslFixedColorSemanticSnapshot | undefined) =>
  Boolean(
    semantic?.compiled &&
    semantic.sourceRevision === source.sourceRevision &&
    semanticSourceText(semantic) === source.normalizedSource
  );

const parseFixedColor = (value: string): DslFixedColor | null => {
  const match = fixedColor.exec(value);
  if (!match) return null;
  return {
    red: Number.parseInt(match[1]!, 16) / 255,
    green: Number.parseInt(match[2]!, 16) / 255,
    blue: Number.parseInt(match[3]!, 16) / 255,
    alpha: 1
  };
};

const directStyleColors = (
  source: SourceSnapshot,
  properties: ReturnType<typeof createModifierAuthoringIndex>["properties"]
) =>
  properties.flatMap((property) =>
    property.tokens.flatMap((token) => {
      if (token.kind !== "fixedColor") return [];
      const value = source.normalizedSource.slice(token.range.from, token.range.to);
      const color = parseFixedColor(value);
      return color ? [{ color, hex: value, range: token.range }] : [];
    })
  );

/** Exact-current fixed stroke colors for Canvas contrast warnings. Theme roles remain host-owned. */
export const queryDslFixedColors = ({ source, semantic }: DslFixedColorQueryInput): readonly DslFixedColorResult[] => {
  if (!semantic?.compiled || !semanticIsExact(source, semantic)) return [];
  const compiled = semantic.compiled;
  const strokeProperties = createModifierAuthoringIndex(compiled).properties.filter(({ key }) => key === "color");
  const literals = directStyleColors(source, strokeProperties);
  const namespace = compiled.sourceLexicalNamespace;
  if (!namespace) return literals;
  const referenced = new Map<number, DslFixedColorResult>();
  for (const property of strokeProperties) {
    const use = compiled.statements[property.statementIndex];
    const ownerIndex = use?.enclosing?.statementIndex;
    if (use?.kind !== "modifierProperty" || ownerIndex === undefined) continue;
    const owner = compiled.statements[ownerIndex];
    if (owner?.kind !== "modifierDefinition" || owner.enclosing) continue;
    const name = modifierConstReference(property.key, use.property.value);
    if (!name) continue;
    const resolution = resolveSourceLexicalDeclaration(namespace, ownerIndex, name);
    if (resolution.kind !== "resolved") continue;
    const declaration = resolution.declaration;
    const target = compiled.statements[declaration.statementIndex];
    if (target?.kind !== "typedDeclaration" || target.valueType?.kind !== "string" ||
        referenced.has(declaration.statementIndex)) continue;
    const value = parseModifierConstLiteral(property.key, target.initializer);
    const span = target.payloadSpans?.initializer;
    if (value.kind !== "fixed" || !span) continue;
    // A swatch/warning belongs to the editable value at the definition, not
    // the reference. A literal-presentation edit must keep the quote marks.
    const exact = exactPhysicalSpan(compiled.spans, target, { start: span.start + 1, end: span.end - 1 });
    if (exact?.segments.length !== 1) continue;
    const range = exact.segments[0]!;
    const hex = source.normalizedSource.slice(range.from, range.to);
    const color = parseFixedColor(hex);
    if (color) referenced.set(declaration.statementIndex, { color, hex, range });
  }
  return [...literals, ...referenced.values()].sort((left, right) => left.range.from - right.range.from);
};

/** Source editor swatches: direct Style hex tokens and authored string consts.
 * Contrast warnings deliberately keep their separate, reference-based query. */
export const queryDslSourceColorSwatches = ({ source, semantic }: DslFixedColorQueryInput): readonly DslFixedColorResult[] => {
  const compiled = semantic?.compiled;
  if (!compiled || !semanticIsExact(source, semantic) || compiled.majorVersion !== 1 ||
      compiled.spans.sourceMap.sourceRevision !== source.sourceRevision ||
      compiled.spans.sourceMap.source !== source.normalizedSource) return [];
  const swatches = directStyleColors(source, createModifierAuthoringIndex(compiled).properties);
  for (const statement of compiled.statements) {
    if (statement.kind !== "typedDeclaration" || statement.bindingKind !== "const" ||
        statement.valueType?.kind !== "string") continue;
    const { initializer } = statement;
    const span = statement.payloadSpans?.initializer;
    const quote = initializer[0];
    if (!span || (quote !== '"' && quote !== "'") || !initializer.endsWith(quote)) continue;
    const hex = initializer.slice(1, -1);
    const color = hex.length === 7 ? parseFixedColor(hex) : null;
    if (!color) continue;
    // Prove the entire token, including its quotes, before returning only its editable contents.
    const physical = exactPhysicalSpan(compiled.spans, statement, span);
    if (physical?.segments.length !== 1) continue;
    const token = physical.segments[0]!;
    if (source.normalizedSource.slice(token.from, token.to) !== initializer) continue;
    swatches.push({ color, hex, range: { from: token.from + 1, to: token.to - 1 } });
  }
  return swatches.sort((left, right) => left.range.from - right.range.from);
};
