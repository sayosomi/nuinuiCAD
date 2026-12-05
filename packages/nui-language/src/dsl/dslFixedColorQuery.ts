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

/** Exact-current fixed style colors only. Theme-role colors intentionally remain host-owned. */
export const queryDslFixedColors = ({ source, semantic }: DslFixedColorQueryInput): readonly DslFixedColorResult[] => {
  if (!semantic?.compiled || !semanticIsExact(source, semantic)) return [];
  const compiled = semantic.compiled;
  const index = createModifierAuthoringIndex(compiled);
  const literals = index.properties.flatMap((property) =>
    property.tokens.flatMap((token) => {
      if (token.kind !== "fixedColor") return [];
      const value = source.normalizedSource.slice(token.range.from, token.range.to);
      const color = parseFixedColor(value);
      return color ? [{ color, hex: value, range: token.range }] : [];
    })
  );
  const namespace = compiled.sourceLexicalNamespace;
  if (!namespace) return literals;
  const referenced = new Map<number, DslFixedColorResult>();
  for (const property of index.properties) {
    if (property.key !== "color" && property.key !== "fill") continue;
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
