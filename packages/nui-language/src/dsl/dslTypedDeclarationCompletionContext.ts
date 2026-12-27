// Pure, catalog-free typed declaration initializer completion context
// Re-parses only the single statement the cursor is in - never
// the document - && never resolves `@name` types itself; it delegates to
// src/scalars/scalarExpressionPositionClassifier.ts for the shared
// operand/operator position analysis this delegates to.

import { scanCallArgs } from "./dslArgScanner";
import { isBareDslIdentifierChar } from "./dslTokens";
import { parseDslTypedDeclarationStatement } from "./dslDeclarationParser";
import type { DslSpan } from "./dslTypes";
import { isWholeScalarReferenceOperand, scalarExpressionCompletionContextAt, type ScalarExpressionCompletionContext } from "../scalars/scalarExpressionPositionClassifier";
import type { ScalarType,ScalarExpressionType } from "../scalars/types";
import { dslRequiredValueTypeOf, isDslArrayValueType, isDslGeometryValueType, isDslOptionalValueType, nominalRecordTypeOfDslValueType, scalarTypeOfDslValueType } from "./dslValueTypes";
import { parseGeometryArrayExpression } from "./geometryArrayExpression";
import {
  typedGeometryPropertyCompletionContextAt,
  type TypedGeometryPropertyCompletionContext
} from "./dslTypedGeometryPropertyCompletionContext";

export type TypedDeclarationInitializerCompletionContext = {
  declaredType: ScalarType;
  positionContext: ScalarExpressionCompletionContext;
  geometryProperty?: TypedGeometryPropertyCompletionContext;
  expectedPropertyExpressionType?: ScalarExpressionType;
  optionalInitializerStart?: true;
};

export type RecordDeclarationInitializerCompletionContext = {
  kind: "recordInitializer";
  from: number;
  to: number;
  initializerFrom: number;
  initializerEnd: number;
  recordTypeName: string;
  slot: "whole" | "label" | "fieldValue";
  constructorSpelling?: string;
  existingColon?: boolean;
  editWhitespace?: {leading:string;trailing:string};
  fieldLabel: boolean;
  providedFieldNames: readonly string[];
};

/**
 * `parseDslTypedDeclarationStatement`'s own `payloadSpans.initializer`, when
 * present, is trimmed of trailing whitespace (mirrors every other payload
 * span's convention), && is entirely absent when the trimmed text is empty -
 * exactly the common "cursor right after `=`, nothing typed yet" completion
 * moment. Rather than changing that established parser contract (other
 * consumers, e.g. Source Editor value-span navigation, rely on the trimmed
 * span/its absence), this always widens the end boundary to the end of
 * `logicalText` (nothing follows an initializer in this statement grammar,
 * so trailing whitespace - || a not-yet-typed operator - is always fair
 * completion territory) and, when the span is entirely absent, falls back to
 * the text after the first `=` for its start - safe here specifically
 * because that branch only ever runs when nothing meaningful has been typed
 * after it yet (no quoted content exists yet to contain a confounding `=`).
 */
const initializerSpanIncludingEmpty = (logicalText: string, existing: DslSpan | undefined): DslSpan | null => {
  if (existing) return { start: existing.start, end: logicalText.length };
  const equalsIndex = logicalText.indexOf("=");
  if (equalsIndex < 0) return null;
  return { start: equalsIndex + 1, end: logicalText.length };
};

/**
 * `logicalText` is the statement's own logical projection (or a single
 * physical line - this function has no opinion on which, matching
 * dslCompletionContext.ts's own convention), `pos` a local offset into it.
 * Returns `null` whenever the statement isn't a typed declaration, its type
 * annotation didn't parse, || the cursor sits outside the initializer.
 */
export const typedDeclarationInitializerCompletionContext = (
  logicalText: string,
  pos: number,
  authoredGeometry?: true
): TypedDeclarationInitializerCompletionContext | null => {
  const { statement } = parseDslTypedDeclarationStatement(logicalText);
  const valueSpan = initializerSpanIncludingEmpty(logicalText, statement?.payloadSpans.initializer);
  const requiredType = dslRequiredValueTypeOf(statement?.valueType);
  const arrayElementType = scalarTypeOfDslValueType(
    isDslArrayValueType(requiredType) ? dslRequiredValueTypeOf(requiredType.elementType) : null
  );
  if (statement && valueSpan && arrayElementType) {
    const parsed = parseGeometryArrayExpression(logicalText.slice(valueSpan.start, valueSpan.end));
    if (parsed.expression?.kind === "valueFor") {
      const bodySpan = {
        start: parsed.expression.bodySpan.start + valueSpan.start,
        end: parsed.expression.bodySpan.end + valueSpan.start
      };
      if (pos >= bodySpan.start && pos <= bodySpan.end) {
        const positionContext = scalarExpressionCompletionContextAt(logicalText, pos, bodySpan, arrayElementType, authoredGeometry);
        if (positionContext) return { declaredType: arrayElementType, positionContext };
      }
    }
  }
  const declaredType = scalarTypeOfDslValueType(requiredType);
  if (!statement || declaredType === null) return null;
  const span = valueSpan;
  if (!span || pos < span.start || pos > span.end) return null;
  const geometryProperty = typedGeometryPropertyCompletionContextAt(logicalText, pos, span, declaredType, authoredGeometry);
  if (geometryProperty) {
    return {
      declaredType,
      geometryProperty,
      ...(isDslOptionalValueType(statement.valueType)?{expectedPropertyExpressionType:statement.valueType}:{}),
      positionContext: {
        kind: "operand",
        from: geometryProperty.from,
        to: geometryProperty.to,
        literalOnly: false,
        expectedType: declaredType
      }
    };
  }
  const positionContext = scalarExpressionCompletionContextAt(logicalText, pos, span, declaredType, authoredGeometry, isDslOptionalValueType(statement.valueType)?{kind:"optional",valueType:declaredType}:declaredType);
  if (!positionContext) return null;
  return { declaredType, positionContext,
    ...(isDslOptionalValueType(statement.valueType) && positionContext.kind === "operand" &&
      isWholeScalarReferenceOperand(logicalText,span,pos) ? { optionalInitializerStart: true as const } : {})
  };
};

export const geometryValueInitializerCompletionContextAt = (
  logicalText: string,
  pos: number
): { from: number; to: number; declaredType: "point" | "line" | "path"; optional?: true } | null => {
  const { statement } = parseDslTypedDeclarationStatement(logicalText);
  const requiredType = dslRequiredValueTypeOf(statement?.valueType);
  const declaredType = isDslGeometryValueType(requiredType) ? requiredType.kind : null;
  if (!statement || !declaredType) return null;
  const span = initializerSpanIncludingEmpty(logicalText, statement.payloadSpans.initializer);
  if (!span || pos < span.start || pos > span.end) return null;
  return { from: span.start, to: span.end, declaredType, ...(isDslOptionalValueType(statement.valueType) ? { optional: true } : {}) };
};

const topLevelColon = (source: string, from: number, to: number) => {
  let depth = 0;
  let quote: string | null = null;
  for (let index = from; index < to; index += 1) {
    const character = source[index];
    if (quote) {
      if (character === quote && source[index - 1] !== "\\") quote = null;
      continue;
    }
    if (character === '"' || character === "'") quote = character;
    else if (character === "(" || character === "[") depth += 1;
    else if (character === ")" || character === "]") depth = Math.max(0, depth - 1);
    else if (character === ":" && depth === 0) return index;
  }
  return -1;
};

const constructorArgumentSegments = (source: string, open: number, end: number) => {
  const segments: { start: number; end: number }[] = [];
  let start = open + 1;
  let depth = 0;
  let quote: string | null = null;
  for (let index = start; index < end; index += 1) {
    const character = source[index];
    if (quote) {
      if (character === quote && source[index - 1] !== "\\") quote = null;
      continue;
    }
    if (character === '"' || character === "'") quote = character;
    else if (character === "(" || character === "[") depth += 1;
    else if (character === ")" && depth === 0) { segments.push({ start, end: index }); return segments; }
    else if (character === ")" || character === "]") depth = Math.max(0, depth - 1);
    else if (character === "," && depth === 0) {
      segments.push({ start, end: index });
      start = index + 1;
    }
  }
  segments.push({ start, end });
  return segments;
};

/** Complete one owned identifier token, including any suffix beyond the
 * caret. If VS Code requires a range spanning whitespace before or after
 * that token, carry those exact bytes into the inserted text. */
export const recordIdentifierEditAt=(source:string,start:number,end:number,pos:number,qualified=false)=>{
  let tokenStart=start;
  while(tokenStart<end&&/\s/.test(source[tokenStart]??""))tokenStart++;
  let token:string;
  if(qualified) {
    token=source.slice(tokenStart,end).match(/^(?:::)?[\p{L}\p{N}_]+(?:(?:::|\.)[\p{L}\p{N}_]+)*/u)?.[0]??"";
  }else{
    // Constructor label tokens share the lexer's actual identifier boundary.
    let cursor=tokenStart;while(cursor<end&&isBareDslIdentifierChar(source[cursor]!))cursor++;
    token=source.slice(tokenStart,cursor);
  }
  if(!token)return {from:pos,to:pos,leading:"",trailing:""};
  const tokenEnd=tokenStart+token.length,from=Math.min(pos,tokenStart),to=Math.max(pos,tokenEnd);
  if(pos<start||pos>end||source.slice(tokenEnd,to).trim())return null;
  return {from,to,leading:source.slice(from,tokenStart),trailing:source.slice(tokenEnd,to)};
};

/** Locate the actively edited field, and exclude all other supplied labels,
 * including labels after the caret. Root and Module arguments use this same
 * syntax-only projection. */
export const recordConstructorLabelContextAt = (source:string,open:number,end:number,pos:number) => {
  const segments=constructorArgumentSegments(source,open,end);
  const current=segments.find(row=>row.start<=pos&&pos<=row.end);
  if(!current)return null;
  // Use the same named-argument scanner as Record construction, including
  // non-ASCII names and recovery of supplied arguments after the cursor.
  const providedFieldNames=segments.filter(row=>row!==current).flatMap(row=>
    scanCallArgs(source,row).args.flatMap(argument=>argument.key===null?[]:[argument.key]));
  const currentColon=topLevelColon(source,current.start,current.end);
  const edit=recordIdentifierEditAt(source,current.start,currentColon<0?current.end:currentColon,Math.min(pos,currentColon<0?current.end:currentColon));
  if(!edit)return null;
  return {fieldLabel:currentColon<0||pos<=currentColon,...edit,existingColon:currentColon>=0,providedFieldNames};
};

/** Record constructor field-label completion is deliberately syntax-only
 * here. Nominal identity and the set of legal fields are supplied by the
 * semantic query; this helper only finds the active label token/range. */
export const recordDeclarationInitializerCompletionContextAt = (
  logicalText: string,
  pos: number
): RecordDeclarationInitializerCompletionContext | null => {
  const { statement } = parseDslTypedDeclarationStatement(logicalText);
  const requiredType = dslRequiredValueTypeOf(statement?.valueType);
  const recordTypeName = nominalRecordTypeOfDslValueType(requiredType)?.name ??
    (isDslArrayValueType(requiredType)
      ? nominalRecordTypeOfDslValueType(dslRequiredValueTypeOf(requiredType.elementType))?.name
      : undefined);
  if (!statement || !recordTypeName) return null;
  const span = initializerSpanIncludingEmpty(logicalText, statement.payloadSpans.initializer);
  if(!span)return null;
  const initializerFrom=span.start;
  while(span.start>0&&/\s/.test(logicalText[span.start-1]??""))span.start--;
  if(pos<span.start||pos>span.end)return null;

  const prefix = logicalText.slice(span.start, pos);
  const open = prefix.indexOf("(");
  if (open < 0) {
    const edit=recordIdentifierEditAt(logicalText,span.start,span.end,pos,true);
    return {
      kind: "recordInitializer",
      from: edit?.from??span.start,
      to: edit?.to??pos,
      ...(edit?{editWhitespace:{leading:edit.leading,trailing:edit.trailing}}:{}),
      initializerFrom,
      initializerEnd:span.end,slot:"whole",
      recordTypeName,
      fieldLabel: false,
      providedFieldNames: []
    };
  }

  const label=recordConstructorLabelContextAt(logicalText,span.start+open,span.end,pos);
  if(!label)return null;
  return {kind:"recordInitializer",from:label.fieldLabel?label.from:pos,to:label.fieldLabel?label.to:pos,existingColon:label.existingColon,editWhitespace:{leading:label.leading,trailing:label.trailing},
    initializerFrom,initializerEnd:span.end,recordTypeName,slot:label.fieldLabel?"label":"fieldValue",constructorSpelling:prefix.slice(0,open).trim(),fieldLabel:label.fieldLabel,providedFieldNames:label.providedFieldNames};
};
