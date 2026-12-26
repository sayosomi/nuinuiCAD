import { DSL_GEOMETRY_DECLARATION_CATEGORIES } from "./dslConstructions";
import { extractPartSegments,parseDslExtract } from "./dslExtractParser";
import { scanDslNesting } from "./dslArgScanner";
import { instanceCompletionLine } from "./dslStatementKeywords";
import type { DslReferencePath } from "./dslReferenceTokens";
import type { CompiledDslDocument } from "./dslDocument";
import { matchingSquareClose, parseNameWithModifiers, type DslCallDiagnostic } from "./dslCallParser";
import { scanDslTypedDeclarationHeader } from "./dslDeclarationParser";
import { directModuleExportConstAuthoringSpanAt } from "./dslExportParser";
import { parseDslDeclaredValueType } from "./dslTypeParser";
import { isDslGeometryValueType } from "./dslValueTypes";
import { isModifierColorProperty, modifierPublicColorReference, modifierPropertyMetadata, modifierPropertySchema, type ModifierPropertyKey } from "./dslModifierAuthoring";
import { scanDslSource } from "./dslTokens";
import {
  logicalSubstatement, logicalTextWithPhysicalNewlines, physicalSpanForLogicalRange, physicalToLogicalOffset
} from "./logicalStatementSourceMap";

export type DslModifierCompletionContext =
  | { kind: "modifierReference"; from: number; to: number }
  | { kind: "modifierProperty"; from: number; to: number; options: readonly string[] }
  | { kind: "modifierValue"; from: number; to: number; modifierLine: number; property: ModifierPropertyKey; publicColorReceiver?: DslReferencePath };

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

const selectorOpening = (code: string): number | null => {
  code = instanceCompletionLine(code);
  const constPrefix = /^\s*(?:export\s+)?(?=const\b)/.exec(code);
  if (constPrefix) {
    const offset = constPrefix[0].length;
    const source = code.slice(offset);
    const { colon, styleAt } = scanDslTypedDeclarationHeader(source);
    if (colon < 0 || styleAt < 0) return null;
    const diagnostics: DslCallDiagnostic[] = [];
    const type = parseDslDeclaredValueType(source, { start: colon + 1, end: styleAt }, diagnostics);
    return diagnostics.length === 0 && isDslGeometryValueType(type.valueType) ? styleAt + offset : null;
  }
  const example = /^\s*example\s*\[/.exec(code);
  if (example) return example[0].length - 1;
  const header = /^\s*(?:export\s+)?([A-Za-z]+)\s+([^=()[\]]*?)\[/.exec(code);
  if (!header || ![...DSL_GEOMETRY_DECLARATION_CATEGORIES,"group","instance","extract","transformCopy"].includes(header[1]!) || (header[1] === "instance" && !header[2]?.trim())) return null;
  return header[0].length - 1;
};

const selectorTokenRange=(code:string,cursor:number,open:number,limit=code.length)=>{
  const close=matchingSquareClose(code,open);
  const end=close<0?limit:Math.min(close,limit);
  const prefix=code.slice(open+1,cursor);
  if(cursor<=open||cursor>end||/["'=():]/.test(prefix))return null;
  return tokenRange(code,cursor,/[^\s,[\]]/);
};

const selectorRangeAt = (code: string, cursor: number) => {
  const open=selectorOpening(code);
  const declarationRange=open===null?null:selectorTokenRange(code,cursor,open);
  if(declarationRange)return declarationRange;
  const header=/^\s*(extract|transformCopy)\b/.exec(code);
  if(!header)return null;
  const offset=header[0].indexOf(header[1]!),source=code.slice(offset);
  const declaration=header[1] as "extract"|"transformCopy";
  const parsed=parseDslExtract(source,declaration);
  const parts=parsed.payloadSpans.parts;
  if(!parts)return null;
  const at=cursor-offset;
  const segment=extractPartSegments(source,parts).find(row=>row.span.start<=at&&at<=row.span.end);
  if(!segment)return null;
  const end=segment.colon<0?segment.span.end:segment.colon;
  if(at>end)return null;
  const scan=scanDslNesting(source,{start:segment.span.start,end});
  const partOpen=[...scan.topLevelPositions].find(index=>source[index]==="[");
  if(partOpen===undefined||!source.slice(segment.span.start,partOpen).trim())return null;
  // Confirm the actual name with the parser's declaration-head grammar.
  const head=parseNameWithModifiers(source,{start:segment.span.start,end:partOpen},[],true);
  if(!head.name||!head.nameSpan||head.layerReference)return null;
  const range=selectorTokenRange(source,at,partOpen,end);
  return range?{from:range.from+offset,to:range.to+offset}:null;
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
    const table = compiled?.statements.find(statement => statement.kind === "moduleExportBlock" &&
      statement.documentRange.from === logical.range.from);
    const owner = table?.enclosing?.statementIndex;
    if (table && owner !== undefined && compiled?.statements[owner]?.kind === "moduleDefinition") {
      const direct = compiled.statements.find(statement => statement.kind === "typedDeclaration" &&
        statement.directModuleExportConst && statement.enclosing?.statementIndex === owner &&
        statement.documentRange.from <= position && position <= statement.documentRange.to);
      let sub = direct && compiled.spans.logicalStatementByRangeFrom.get(direct.documentRange.from);
      if (!sub) {
        // A whitespace-only gap has no mapped caret offset. Start at the
        // adjacent preceding code in this table, but still require the
        // resulting entry to physically contain the caret.
        const prior = offset === null ? logical.segments.filter(segment => segment.to < position).at(-1) : undefined;
        const probeOffset = offset ?? (prior && !source.slice(prior.to, position).trim()
          ? physicalToLogicalOffset(map, logical, prior.to) : null);
        if (probeOffset !== null) {
          const tableText = logicalTextWithPhysicalNewlines(source, logical);
          const partial = directModuleExportConstAuthoringSpanAt(tableText, probeOffset);
          const entry = partial && logicalSubstatement(map, logical, partial);
          if (entry && entry.range.from <= position && position <= entry.range.to) sub = entry;
        }
      }
      if (sub) {
        const entryOffset = physicalToLogicalOffset(map, sub, position);
        if (entryOffset !== null) {
          const range = selectorRangeAt(sub.logicalText, entryOffset);
          if (range) {
            if (range.from === range.to) return { kind: "modifierReference", from: position, to: position };
            const physical = physicalSpanForLogicalRange(map, sub, { start: range.from, end: range.to });
            const segment = physical?.segments.length === 1 ? physical.segments[0] : undefined;
            if (segment) return { kind: "modifierReference", ...segment };
          }
        } else {
          // A blank/indented continuation has no mapped offset. Only an
          // adjacent code boundary in the same direct const can prove it.
          const previous = sub.segments.filter(segment => segment.to < position).at(-1);
          const boundary = previous ? physicalToLogicalOffset(map, sub, previous.to) : null;
          if (previous && boundary !== null && !source.slice(previous.to, position).trim() &&
              selectorRangeAt(sub.logicalText, boundary)) {
            return { kind: "modifierReference", from: position, to: position };
          }
        }
      }
    } else {
      const range = offset === null ? null : selectorRangeAt(logical.logicalText, offset);
      if (range) {
        if (range.from === range.to) return { kind: "modifierReference", from: position, to: position };
        const physical = physicalSpanForLogicalRange(map, logical, { start: range.from, end: range.to });
        const segment = physical?.segments.length === 1 ? physical.segments[0] : undefined;
        if (segment) return { kind: "modifierReference", ...segment };
      }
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
    // The normal map can stop at a blank before a split selector's call
    // tail. The preceding envelope and a whitespace-only gap prove the
    // current header. The existing selector parser then proves the slot:
    // parsing stops at the first close; unrelated text is not a valid entry.
    const preceding = !inEnvelope
      ? map.statements.filter(statement =>
        statement.range.to < position && map.invalidContinuationLines.includes(statement.range.endLine) &&
        !source.slice(statement.range.to, position).trim()
      ).at(-1)
      : undefined;
    const last = preceding?.segments.at(-1);
    const open = preceding ? selectorOpening(preceding.logicalText) : null;
    const stillInSelector = preceding && last && open !== null && !source.slice(last.to, position).trim() &&
      selectorRangeAt(preceding.logicalText, preceding.logicalText.length);
    const atUnfinishedEnd = stillInSelector && !source.slice(position).trim();
    const close = stillInSelector && !atUnfinishedEnd ? source.indexOf("]", position) : -1;
    let provenSplitGap = false;
    if (preceding && open !== null && close >= position) {
      const prefix = `StyleOwner${preceding.logicalText.slice(open)} `;
      const slot = "StyleCompletionSlot";
      const probe = `${prefix}${slot}${source.slice(position, close + 1)}`;
      const diagnostics: DslCallDiagnostic[] = [];
      const result = parseNameWithModifiers(probe, { start: 0, end: probe.length }, diagnostics);
      provenSplitGap = diagnostics.length === 0 &&
        result.modifierNameSpans.some(span => span.start === prefix.length && span.end === prefix.length + slot.length);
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
    if (isModifierColorProperty(key)) {
      const start = Math.max(colon + 1, range.from);
      const token = code.slice(start, range.to);
      if (token.startsWith("#")) return null;
      if (token.includes(".")) {
        const reference = modifierPublicColorReference(key, token, true);
        if (!reference) return null;
        const from = start + reference.member.nameRange.start;
        const to = start + reference.member.nameRange.end;
        if (current.local < from || current.local > to) return null;
        return { kind: "modifierValue", from: current.start + from, to: current.start + to,
          modifierLine, property: key, publicColorReceiver: reference.receiver.path };
      }
    }
    return { kind: "modifierValue", from: current.start + range.from, to: current.start + range.to, modifierLine, property: key as ModifierPropertyKey };
  }
  if (colon < 0) {
    const range = tokenRange(code, current.local, /[A-Za-z0-9_]/);
    const used = authoredProperties(compiled, modifierLine, current.line);
    return { kind: "modifierProperty", from: current.start + range.from, to: current.start + range.to, options: modifierPropertySchema.map((entry) => entry.key).filter((entry) => !used.has(entry)) };
  }
  return null;
};
