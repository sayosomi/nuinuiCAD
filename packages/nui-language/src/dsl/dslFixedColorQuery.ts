import { exactPhysicalSpan } from "./dslDiagnosticSpan";
import { modifierConstReference, parseModifierConstLiteral } from "./dslModifierAuthoring";
import { resolveSourceLexicalDeclaration, sourceStyleIdentity } from "./sourceLexicalNamespaceIndex";
import { isContainerElementType } from "../model/containers";
import { effectiveDrawingModifierResolutionById } from "../model/elementActivity";
import type { DrawingModifierBackground } from "../types/geometry";
import { createModifierAuthoringIndex } from "./dslModifierAuthoringIndex";
import type { CompiledDslDocument } from "./dslDocument";
import type { SourceRevision, SourceSnapshot } from "./logicalStatementSourceMap";

export type DslFixedColor = { red: number; green: number; blue: number; alpha: 1 };
export type DslFixedColorRange = { from: number; to: number };
type DslFixedColorUse = { kind: "canvas" } | { kind: "text"; name: string; background: DrawingModifierBackground };
export type DslFixedColorResult = {
  color: DslFixedColor; hex: string; range: DslFixedColorRange;
  /** Canonical effective uses for the warning query only, not Source swatches. */
  contrastUses?: readonly DslFixedColorUse[];
};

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
  const authoring = createModifierAuthoringIndex(compiled);
  const strokeProperties = authoring.properties.filter(({ key }) => key === "color");
  if (!strokeProperties.length) return [];
  const namespace = compiled.sourceLexicalNamespace;
  if (!namespace) return directStyleColors(source, strokeProperties);
  const styleIds = new Map(authoring.definitions.map(definition => [definition.statementIndex,
    sourceStyleIdentity(definition.declarationId, compiled.moduleRuntimeContext?.rootDocumentId)]));
  const styleAt = (statementIndex: number) => {
    const ownerIndex = compiled.statements[statementIndex]?.enclosing?.statementIndex;
    return ownerIndex === undefined ? undefined : styleIds.get(ownerIndex);
  };
  const usesByStyle = new Map<string, { hex: string; use: DslFixedColorUse }[]>();
  if (compiled.document) {
    const { elements, modifiers } = compiled.document;
    // The compiled Style cascade is the same one the Canvas uses. Match its
    // actual winner by declaration identity, not paint hex or display name.
    const effective = effectiveDrawingModifierResolutionById(elements, modifiers);
    for (const element of elements) {
      const style = effective.get(element.id);
      const winner = style?.color.winner?.modifierSourceIdentity;
      if (!winner || style?.color.value.kind !== "fixed" ||
          isContainerElementType(element.type)) continue;
      if (element.type === "text" && !/[^\r\n]/u.test(element.text)) continue;
      const slots = usesByStyle.get(winner) ?? [];
      slots.push({ hex: style.color.value.hex.toLowerCase(), use: element.type === "text"
        ? { kind: "text", name: element.name, background: style.background.value } : { kind: "canvas" } });
      usesByStyle.set(winner, slots);
    }
  }
  const annotate = (color: DslFixedColorResult, owners: Iterable<string>): DslFixedColorResult => {
    const uses: DslFixedColorUse[] = [];
    const hex = color.hex.toLowerCase();
    for (const owner of owners) {
      for (const entry of usesByStyle.get(owner) ?? []) if (entry.hex === hex) uses.push(entry.use);
    }
    return uses.length ? { ...color, contrastUses: uses } : color;
  };
  const literals = strokeProperties.flatMap(property => {
    const identity = styleAt(property.statementIndex);
    return directStyleColors(source, [property]).map(color => annotate(color, identity ? [identity] : []));
  });
  const referenced = new Map<number, { color: DslFixedColorResult; owners: Set<string> }>();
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
    if (target?.kind !== "typedDeclaration" || target.valueType?.kind !== "string") continue;
    const identity = styleIds.get(ownerIndex);
    const existing = referenced.get(declaration.statementIndex);
    if (existing) {
      if (identity) existing.owners.add(identity);
      continue;
    }
    const value = parseModifierConstLiteral(property.key, target.initializer);
    const span = target.payloadSpans?.initializer;
    if (value.kind !== "fixed" || !span) continue;
    // A warning belongs to the editable definition, not its reference.
    const exact = exactPhysicalSpan(compiled.spans, target, { start: span.start + 1, end: span.end - 1 });
    if (exact?.segments.length !== 1) continue;
    const range = exact.segments[0]!;
    const hex = source.normalizedSource.slice(range.from, range.to);
    const color = parseFixedColor(hex);
    if (color) referenced.set(declaration.statementIndex, {
      color: { color, hex, range }, owners: new Set(identity ? [identity] : []),
    });
  }
  return [...literals, ...[...referenced.values()].map(entry => annotate(entry.color, entry.owners))]
    .sort((left, right) => left.range.from - right.range.from);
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
    const tokens = statement.kind === "recordDefinition" && !statement.enclosing
      ? statement.fields.flatMap(field => field.type?.kind === "string" && field.defaultInitializer ? [field.defaultInitializer] : [])
      : statement.kind === "typedDeclaration" && statement.bindingKind === "const" && statement.valueType?.kind === "string" &&
        statement.payloadSpans?.initializer ? [{ text: statement.initializer, span: statement.payloadSpans.initializer }] : [];
    for (const { text: initializer, span } of tokens) {
      const quote = initializer[0];
      if ((quote !== '"' && quote !== "'") || !initializer.endsWith(quote)) continue;
      const hex = initializer.slice(1, -1);
      const color = hex.length === 7 ? parseFixedColor(hex) : null;
      if (!color) continue;
      const physical = exactPhysicalSpan(compiled.spans, statement, span);
      if (physical?.segments.length !== 1) continue;
      const token = physical.segments[0]!;
      if (source.normalizedSource.slice(token.from, token.to) !== initializer) continue;
      swatches.push({ color, hex, range: { from: token.from + 1, to: token.to - 1 } });
    }
  }
  return swatches.sort((left, right) => left.range.from - right.range.from);
};
