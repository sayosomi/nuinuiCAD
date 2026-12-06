import type { CompiledDslDocument } from "./dslDocument";
import { modifierPropertyMetadata, modifierPropertySchema } from "./dslModifierAuthoring";
import { scanDslSource } from "./dslTokens";
import { createLogicalStatementSourceMap, physicalSpanForLogicalRange, physicalToLogicalOffset } from "./logicalStatementSourceMap";

export type DslModifierCompletionContext =
  | { kind: "modifierReference"; from: number; to: number }
  | { kind: "modifierProperty"; from: number; to: number; options: readonly string[] }
  | { kind: "modifierValue"; from: number; to: number; modifierLine: number; property: "visible" | "width" | "lineType" | "color" | "fill" | "fillOpacity" };

const lineAt = (source: string, offset: number) => {
  const before = source.slice(0, offset);
  const start = before.lastIndexOf("\n") + 1;
  const end = source.indexOf("\n", offset);
  return { start, text: source.slice(start, end < 0 ? source.length : end), local: offset - start, line: before.split("\n").length };
};

const tokenRange = (text: string, cursor: number, allowed: RegExp) => {
  let from = cursor;
  let to = cursor;
  while (from > 0 && allowed.test(text[from - 1]!)) from -= 1;
  while (to < text.length && allowed.test(text[to]!)) to += 1;
  return { from, to };
};

const isInComment = (source: string, line: number, local: number) =>
  scanDslSource(source).lines[line - 1]?.comments.some((comment) => local >= comment.start && local <= comment.end) ?? true;

const modifierFrameAt = (source: string, offset: number): number | null => {
  const lines = scanDslSource(source).lines;
  const target = lineAt(source, offset).line;
  const frames: number[] = [];
  for (let lineIndex = 0; lineIndex < target; lineIndex += 1) {
    const code = lines[lineIndex]?.code ?? "";
    let quote: string | null = null;
    for (let index = 0; index < code.length; index += 1) {
      const character = code[index]!;
      if (quote) {
        if (character === quote && code[index - 1] !== "\\") quote = null;
        continue;
      }
      if (character === '"' || character === "'") { quote = character; continue; }
      if (character === "{") {
        const before = code.slice(0, index);
        if (/^\s*style\b/.test(before)) frames.push(lineIndex + 1);
      } else if (character === "}" && frames.length > 0) {
        frames.pop();
      }
    }
  }
  return frames.at(-1) ?? null;
};

const authoredProperties = (compiled: CompiledDslDocument | undefined, modifierLine: number, currentLine: number) => {
  if (!compiled) return new Set<string>();
  const modifierIndex = compiled.statements.findIndex((statement) => statement.kind === "modifierDefinition" && statement.line === modifierLine);
  if (modifierIndex < 0) return new Set<string>();
  return new Set(compiled.statements.flatMap((statement) =>
    statement.kind === "modifierProperty" && statement.enclosing?.statementIndex === modifierIndex && statement.line !== currentLine
      ? [statement.property.key]
      : []
  ));
};

const selectorRangeAt = (code: string, cursor: number) => {
  const header = /^\s*(?:export\s+)?(point|line|arc|curve|path|group|text|instance|extract|transformCopy)\s+([^=()[\]]*?)\[/.exec(code);
  if (!header || (header[1] === "instance" && !header[2]?.trim())) return null;
  const open = header[0].length - 1;
  const close = code.indexOf("]", open + 1);
  const end = close < 0 ? code.length : close;
  const prefix = code.slice(open + 1, cursor);
  if (cursor <= open || cursor > end || /["'=():]/.test(prefix)) return null;
  return tokenRange(code, cursor, /[^\s,[\]]/);
};

/** Tolerant modifier-only authoring classifier. It never validates grammar. */
export const dslModifierCompletionContextAt = (
  source: string,
  position: number,
  compiled: CompiledDslDocument | undefined
): DslModifierCompletionContext | null => {
  const current = lineAt(source, position);
  if (isInComment(source, current.line, current.local)) return null;
  const code = scanDslSource(source).lines[current.line - 1]?.code ?? current.text;
  const modifierLine = modifierFrameAt(source, position);

  // Project multiline selectors through the same logical/physical source
  // map as the parser. Keep a physical-line fallback for an unfinished list.
  const map = compiled?.spans.sourceMap;
  const logical = map?.source === source
    ? map.statements.find(statement => statement.range.from <= position && position <= statement.range.to)
    : undefined;
  if (map && logical) {
    const offset = physicalToLogicalOffset(map, logical, position);
    const range = offset === null ? null : selectorRangeAt(logical.logicalText, offset);
    if (range) {
      if (range.from === range.to) return { kind: "modifierReference", from: position, to: position };
      const physical = physicalSpanForLogicalRange(map, logical, { start: range.from, end: range.to });
      const segment = physical?.segments.length === 1 ? physical.segments[0] : undefined;
      if (segment) return { kind: "modifierReference", ...segment };
    }
  }
  if (map?.source === source) {
    // An indentation/blank-line gap has no token range. The last code
    // boundary before it can prove that the caret is inside the selector.
    const previous = logical?.segments.filter(segment => segment.to < position).at(-1);
    const previousOffset = logical && previous
      ? physicalToLogicalOffset(map, logical, previous.to)
      : null;
    const inEnvelope = previous && previousOffset !== null && logical &&
      !source.slice(previous.to, position).trim() &&
      selectorRangeAt(logical.logicalText, previousOffset);
    // An unmatched opener may end the parser's envelope before trailing
    // blank lines. Only extend over actual whitespace through EOF, never
    // across a comment or into a following declaration.
    const preceding = !inEnvelope && current.text.trim() === ""
      ? map.statements.filter(statement =>
        statement.range.to < position && map.invalidContinuationLines.includes(statement.range.endLine) &&
        !source.slice(statement.range.to, position).trim()
      ).at(-1)
      : undefined;
    const last = preceding?.segments.at(-1);
    const stillInSelector = preceding && last && !source.slice(last.to, position).trim() &&
      selectorRangeAt(preceding.logicalText, preceding.logicalText.length);
    const atUnfinishedEnd = stillInSelector && !source.slice(position).trim();

    // The parser deliberately splits a blank boundary whose close is followed
    // by a call tail. Prove the close in a completion-only projection: replace
    // only the intervening whitespace with one candidate token and ask the
    // canonical mapper whether it belongs to this selector. Never reuse that
    // projection for bindings, and never step past intervening live text.
    const next = stillInSelector && !atUnfinishedEnd
      ? map.statements.find(statement => statement.range.from > position && statement.logicalText.trim())
      : undefined;
    let provenSplitGap = false;
    if (preceding && next && next.logicalText.trimStart().startsWith("]") && !source.slice(position, next.range.from).trim()) {
      const prefix = `${preceding.logicalText}\n`;
      const probe = createLogicalStatementSourceMap({
        normalizedSource: `${prefix}StyleCompletionSlot\n${next.logicalText}`, sourceRevision: map.sourceRevision
      });
      const envelope = probe.statements[0];
      const offset = envelope ? physicalToLogicalOffset(probe, envelope, prefix.length) : null;
      provenSplitGap = Boolean(envelope && envelope.range.endLine === 3 && offset !== null && selectorRangeAt(envelope.logicalText, offset));
    }
    if (inEnvelope || atUnfinishedEnd || provenSplitGap) return { kind: "modifierReference", from: position, to: position };
  }
  const rangeInLine = selectorRangeAt(code, current.local);
  if (rangeInLine) {
    return { kind: "modifierReference", from: current.start + rangeInLine.from, to: current.start + rangeInLine.to };
  }
  if (modifierLine === null) return null;

  if (/^\s*for\s+@/.test(code)) return null;
  const property = code.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)?\s*(?::\s*([^,\s]*))?/);
  if (!property) return null;
  const key = property[1] ?? "";
  const colon = code.indexOf(":");
  if (colon >= 0 && current.local >= colon + 1 && modifierPropertyMetadata(key)) {
    const range = tokenRange(code, current.local, /[^\s,]/);
    if ((key === "color" || key === "fill") && code.slice(range.from, range.to).startsWith("#")) return null;
    return { kind: "modifierValue", from: current.start + range.from, to: current.start + range.to, modifierLine, property: key as "visible" | "width" | "lineType" | "color" | "fill" | "fillOpacity" };
  }
  if (colon < 0) {
    const range = tokenRange(code, current.local, /[A-Za-z0-9_]/);
    const used = authoredProperties(compiled, modifierLine, current.line);
    return { kind: "modifierProperty", from: current.start + range.from, to: current.start + range.to, options: modifierPropertySchema.map((entry) => entry.key).filter((entry) => !used.has(entry)) };
  }
  return null;
};
