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
import { isBareDslIdentifierChar, isBareDslName, scanDslSource, type DslLexedLine } from "./dslTokens";
import {
  logicalSubstatement, logicalTextWithPhysicalNewlines, physicalSpanForLogicalRange, physicalToLogicalOffset
} from "./logicalStatementSourceMap";

export type DslModifierCompletionContext =
  | { kind: "modifierReference"; from: number; to: number }
  | { kind: "modifierProperty"; from: number; to: number; options: readonly string[] }
  | { kind: "modifierValue"; from: number; to: number; modifierLine: number; property: ModifierPropertyKey; valueSpan?:{from:number;to:number}; valueCode?:string; publicColorReceiver?: DslReferencePath };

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

const modifierFrameAt = (lines:readonly DslLexedLine[],target:number): number | null => {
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
    const { rest, colon, styleAt } = scanDslTypedDeclarationHeader(source);
    if (colon < 0 || styleAt < 0 || !isBareDslName(source.slice(rest.start,colon).trim())) return null;
    const diagnostics: DslCallDiagnostic[] = [];
    const type = parseDslDeclaredValueType(source, { start: colon + 1, end: styleAt }, diagnostics);
    return diagnostics.length === 0 && isDslGeometryValueType(type.valueType) ? styleAt + offset : null;
  }
  const example = /^\s*example\s*\[/.exec(code);
  if (example) return example[0].length - 1;
  const header = /^\s*(?:export\s+)?([A-Za-z]+)\s+([^=()[\]]*?)\[/.exec(code);
  if(!header)return null;
  const category=header[1]!,rawName=header[2]?.trim()??"";
  const drawable=DSL_GEOMETRY_DECLARATION_CATEGORIES.some(value=>value===category);
  if(!drawable&&!["instance","extract","transformCopy"].includes(category))return null;
  if(rawName?!isBareDslName(rawName):!drawable)return null;
  return header[0].length-1;
};

type SelectorOwner={open:number;limit:number};
const selectorRangeWithin=(code:string,cursor:number,owner:SelectorOwner)=>{
  const {open,limit}=owner;
  const close=matchingSquareClose(code,open);
  const rawEnd=close<0?limit:Math.min(close,limit);
  const content=scanDslNesting(code,{start:open+1,end:rawEnd});
  // A missing close must not absorb the following part operand or call.
  const structural=[...content.topLevelPositions].find(index=>/[:=(){}]/.test(code[index]??""));
  const end=structural===undefined?rawEnd:Math.min(rawEnd,structural);
  if(cursor<=open||cursor>end)return null;
  const isNameChar=(char:string)=>char!== "@"&&isBareDslIdentifierChar(char);
  let from=cursor,to=cursor;
  while(from>open+1&&isNameChar(code[from-1]!))from--;
  while(to<end&&isNameChar(code[to]!))to++;
  // The rest of the current comma-delimited slot must be whitespace.
  // A later independent modifier or the boundary of an unfinished
  // selector is not part of the token being replaced.
  const nextComma=content.topLevelCommas.find(index=>index>=to&&index<end);
  if(code.slice(to,nextComma??end).trim())return null;
  // Reuse the real Style list grammar to prove the prefix and empty slot.
  const prefix=code.slice(open+1,from);
  const probe="Owner["+prefix+"StyleCompletionSlot]";
  const diagnostics:DslCallDiagnostic[]=[];
  const parsed=parseNameWithModifiers(probe,{start:0,end:probe.length},diagnostics);
  if(diagnostics.length||!parsed.modifierNameSpans.some(span=>span.start===6+prefix.length))return null;
  return {from,to};
};

const selectorOwnerAt = (code: string, cursor: number):SelectorOwner|null => {
  const open=selectorOpening(code);
  if(open!==null){
    const owner={open,limit:code.length};
    if(selectorRangeWithin(code,cursor,owner))return owner;
  }
  const header=/^\s*(extract|transformCopy)\b/.exec(code);
  if(!header)return null;
  const offset=header[0].indexOf(header[1]!),source=code.slice(offset);
  const declaration=header[1] as "extract"|"transformCopy";
  const parsed=parseDslExtract(source,declaration);
  const parts=parsed.payloadSpans.parts;
  if(!parts)return null;
  const at=cursor-offset;
  const segment=extractPartSegments(source,parts).find(row=>row.rawSpan.start<=at&&at<=row.rawSpan.end);
  if(!segment)return null;
  const end=segment.colon<0?segment.rawSpan.end:segment.colon;
  if(at>end)return null;
  const scan=scanDslNesting(source,{start:segment.span.start,end});
  const partOpen=[...scan.topLevelPositions].find(index=>source[index]==="[");
  if(partOpen===undefined||!source.slice(segment.span.start,partOpen).trim())return null;
  // Require the same single authored part name as the declaration grammar.
  const diagnostics:DslCallDiagnostic[]=[];
  const head=parseNameWithModifiers(source,{start:segment.span.start,end:partOpen},diagnostics,true);
  if(diagnostics.length||!head.name||!head.nameSpan||!isBareDslName(source.slice(head.nameSpan.start,head.nameSpan.end))||head.layerReference)return null;
  const owner={open:partOpen+offset,limit:end+offset};
  return selectorRangeWithin(code,cursor,owner)?owner:null;
};
const selectorRangeAt=(code:string,cursor:number)=>{
  const owner=selectorOwnerAt(code,cursor);
  return owner?selectorRangeWithin(code,cursor,owner):null;
};

/** Resolve an authored direct const entry inside a Module export table,
 * shared by Style and Layer completion. All offsets are projected using
 * the same compiled logical source map. */
export const directModuleExportConstLogicalAt=(source:string,position:number,compiled:CompiledDslDocument|undefined,maskedSource=scanDslSource(source).lines.map(line=>line.code).join("\n"))=>{
  const map=compiled?.spans.sourceMap;
  if(!compiled||map?.source!==source)return null;
  const logical=map.statements.find(statement=>statement.range.from<=position&&position<=statement.range.to);
  if(!logical)return null;
  const table=compiled.statements.find(statement=>statement.kind==="moduleExportBlock"&&statement.documentRange.from===logical.range.from);
  const owner=table?.enclosing?.statementIndex;
  if(!table||owner===undefined||compiled.statements[owner]?.kind!=="moduleDefinition")return null;
  const offset=physicalToLogicalOffset(map,logical,position);
      const direct = compiled.statements.find(statement => statement.kind === "typedDeclaration" &&
        statement.directModuleExportConst && statement.enclosing?.statementIndex === owner &&
        statement.documentRange.from <= position && position <= statement.documentRange.to);
      let sub = direct && compiled.spans.logicalStatementByRangeFrom.get(direct.documentRange.from);
      if (!sub) {
        // A whitespace-only gap has no mapped caret offset. Start at the
        // adjacent preceding code in this table, but still require the
        // resulting entry to physically contain the caret.
        const prior = offset === null ? logical.segments.filter(segment => segment.to < position).at(-1) : undefined;
        const probeOffset = offset ?? (prior && !maskedSource.slice(prior.to, position).trim()
          ? physicalToLogicalOffset(map, logical, prior.to) : null);
        if (probeOffset !== null) {
          const tableText = logicalTextWithPhysicalNewlines(source, logical);
          const partial = directModuleExportConstAuthoringSpanAt(tableText, probeOffset);
          const entry = partial && logicalSubstatement(map, logical, partial);
          if (entry && entry.range.from <= position && position <= entry.range.to) sub = entry;
        }
      }
  return sub?{map,sub,offset:physicalToLogicalOffset(map,sub,position)}:null;
};

// A physical gap has no mapped token to replace. Only a truly empty
// comma-delimited slot can authorize a zero-width insertion there.
const emptySelectorSlotAt = (code: string, cursor: number): boolean => {
  const range = selectorRangeAt(code, cursor);
  return range !== null && range.from === range.to;
};

/** Tolerant modifier-only authoring classifier. It never validates grammar. */
export const dslModifierCompletionContextAt = (
  source: string,
  position: number,
  compiled: CompiledDslDocument | undefined
): DslModifierCompletionContext | null => {
  const current = lineAt(source, position);
  const lexed=scanDslSource(source);
  if(lexed.lines[current.line-1]?.comments.some(comment=>current.local>=comment.start&&current.local<=comment.end)??true)return null;
  const code = lexed.lines[current.line - 1]?.code ?? current.text;
  const maskedSource=lexed.lines.map(line=>line.code).join("\n");
  const modifierLine = modifierFrameAt(lexed.lines,current.line);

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
      const sub=directModuleExportConstLogicalAt(source,position,compiled,maskedSource)?.sub;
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
          if (previous && boundary !== null && !maskedSource.slice(previous.to, position).trim() &&
              emptySelectorSlotAt(sub.logicalText, boundary)) {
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
      !maskedSource.slice(previous.to, position).trim() &&
      emptySelectorSlotAt(logical.logicalText, previousOffset);
    // The normal map can stop at a blank before a split selector's call
    // tail. The preceding envelope and a whitespace-only gap prove the
    // current header. The existing selector parser then proves the slot:
    // parsing stops at the first close; unrelated text is not a valid entry.
    const preceding = !inEnvelope
      ? map.statements.filter(statement =>
        statement.range.to < position &&
        !maskedSource.slice(statement.range.to, position).trim()
      ).at(-1)
      : undefined;
    const last = preceding?.segments.at(-1);
    const owner = preceding ? selectorOwnerAt(preceding.logicalText,preceding.logicalText.length) : null;
    const open=owner?.open??null;
    const stillInSelector = preceding && last && open !== null && !maskedSource.slice(last.to, position).trim() &&
      emptySelectorSlotAt(preceding.logicalText, preceding.logicalText.length);
    const atUnfinishedEnd = stillInSelector && !maskedSource.slice(position).trim();
    const close = stillInSelector && !atUnfinishedEnd ? maskedSource.indexOf("]", position) : -1;
    let provenSplitGap = false;
    if (preceding && open !== null && close >= position) {
      const prefix = `StyleOwner${preceding.logicalText.slice(open)} `;
      const slot = "StyleCompletionSlot";
      const probe = `${prefix}${slot}${maskedSource.slice(position, close + 1)}`;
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
    const token = tokenRange(code, current.local, /[^\s,]/);
    const range={from:Math.max(colon+1,token.from),to:token.to};
    const end=scanDslNesting(code,{start:colon+1,end:code.length}).topLevelCommas[0]??code.length;
    const valueSpan={from:current.start+colon+1,to:current.start+end};
    const valueCode=code.slice(colon+1,end);
    if (isModifierColorProperty(key)) {
      const start = Math.max(colon + 1, range.from);
      const value = code.slice(start, range.to);
      if (value.startsWith("#")) return null;
      if (value.includes(".")&&!value.includes("#")) {
        const reference = modifierPublicColorReference(key, value, true);
        if (!reference) return null;
        const from = start + reference.member.nameRange.start;
        const to = start + reference.member.nameRange.end;
        if (current.local < from || current.local > to) return null;
        return { kind: "modifierValue", from: current.start + from, to: current.start + to,
          modifierLine, property: key, valueSpan, valueCode, publicColorReceiver: reference.receiver.path };
      }
    }
    return { kind: "modifierValue", from: current.start + range.from, to: current.start + range.to, modifierLine, property: key as ModifierPropertyKey,valueSpan,valueCode };
  }
  if (colon < 0 || current.local <= colon) {
    const range = tokenRange(code, current.local, /[A-Za-z0-9_]/);
    const used = authoredProperties(compiled, modifierLine, current.line);
    return { kind: "modifierProperty", from: current.start + range.from, to: current.start + range.to, options: modifierPropertySchema.map((entry) => entry.key).filter((entry) => !used.has(entry)) };
  }
  return null;
};
