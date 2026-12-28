import { DSL_GEOMETRY_DECLARATION_CATEGORIES } from "./dslConstructions";
import { extractPartSegments } from "./dslExtractParser";
import { instanceCompletionLine } from "./dslStatementKeywords";
import { parsePureGeometryConstructionInvocation } from "./dslPureGeometryConstruction";
import { isPointOffsetPairCandidateSource, parseScalarExpression } from "../scalars/expressionParser";
import { tokenizeScalarExpression } from "../scalars/expressionTokenizer";
import { scanScalarLiteral } from "../scalars/literalScanner";
import { scanLabelTextTemplate } from "../scalars/textTemplateScan";
import { transformationElementType } from "./transformationRecipes";
import { bezierKnotAuthoringAt, bezierKnotFields, knotSpans, knotField } from "./dslBezierKnots";
import { parseDsl, dslStatementKeywordCompletions } from "./dslParser";
import { dslCallCompletionContextAt } from "./dslCallCompletionContext";
import type { DslConstructionCategory, DslConstructionSpec } from "./dslConstructions";
import {
  dslLineElementStatement,
  dslLineLabeledValueSpans,
  dslLinePrintLayoutStatement,
  dslLinePrintLayoutValueSpans,
  type DslLabeledValueSpan
} from "./dslValueSpans";
import { isAuthoredDslName, isBareDslName, isBareDslIdentifierChar, scanDslSource, splitDslTerms } from "./dslTokens";
import { dslCompletionMetadataForType, dslStatementElementType, type DslCompletionParameter } from "./dslCompletionMetadata";
import { expressionReferenceTokenEndingAt } from "./expressionReferenceToken";
import { coordinateComponent, splitDslTopLevelSpans } from "./dslParameterSpanScanner";
import {
  placeCoordinateAttrKeys,
  placeNumericAttrKeys,
  layoutNumericAttrKeys,
  outputChoiceOptions,
  printNumericAttrKeys,
  svgNumericAttrKeys
} from "./dslPrintLayoutAttributes";
import {
  geometryValueInitializerCompletionContextAt,
  recordDeclarationInitializerCompletionContextAt,
  type RecordDeclarationInitializerCompletionContext,
  typedDeclarationInitializerCompletionContext
} from "./dslTypedDeclarationCompletionContext";
import {
  geometryArrayDeclarationCompletionContextAt,
  geometryArrayValueCompletionContextAt,
  type GeometryArrayCompletionContext
} from "./dslGeometryArrayCompletionContext";
import { declaredTypeCompletionContextAt } from "./dslDeclaredTypeCompletionContext";
import { numericLiteralOptionCompletionContextAt } from "./dslNumericTypeOptionsCompletionContext";
import { propertyScalarValueCompletionContext, type PropertyScalarValueCompletionContext } from "./dslPropertyScalarCompletionContext";
import { templateHoleContentSpanAt } from "./dslTemplateHoleCompletionContext";
import { authoredModuleMemberCompletionContextAt, dslModuleCompletionContextAt, dslModuleParameterTypeCompletionContextAt } from "./dslModuleCompletionContext";
import { scalarExpressionCompletionContextAt, type ScalarExpressionCompletionContext } from "../scalars/scalarExpressionPositionClassifier";
import type { DslSpan } from "./dslTypes";
import type { ScalarType } from "../scalars/types";
import type { DslModifierCompletionContext } from "./dslModifierCompletionContext";
import { typedGeometryPropertyCompletionContextAt } from "./dslTypedGeometryPropertyCompletionContext";
import { scanCallArgs, scanDslNesting } from "./dslArgScanner";
import { parseDslValueForRangeCall, parseNameWithModifiers, topLevelWordIndex } from "./dslCallParser";
import { parseDslModuleStatement } from "./dslModuleParser";
import { parseDslTypedDeclarationStatement, scanDslTypedDeclarationHeader } from "./dslDeclarationParser";
import { dslRequiredValueTypeOf, isDslGeometryValueType, isDslScalarValueType } from "./dslValueTypes";
import { parseDslSourceReferenceAt, qualifiedDslCompletionPrefix } from "./dslReferenceTokens";
import { parseGeometryArrayExpression, type GeometryArrayExpression } from "./geometryArrayExpression";

export type DslCompletionContext =
  | { kind: "layerReference"; from: number; to: number; prefix: string | null }
  | { kind: "layerVisibilityOperand"; from: number; to: number; prefix: string }
  | { kind: "publicLayerMember"; from: number; to: number; prefix: string; receiver: string }
  | { kind: "exportLayerTarget"; from: number; to: number; prefix: string; groupPath?: string }
  | { kind: "knotArgument"; from: number; to: number; used: ReadonlySet<string> }
  | { kind: "transformCopyArgument"; from: number; to: number; used: ReadonlySet<string> }
  | { kind: "keyword"; from: number; to: number; options: readonly string[]; candidateKind?: "literal" }
  | { kind: "construction"; from: number; to: number; category: DslConstructionCategory }
  | { kind: "argument"; from: number; to: number; spec: DslConstructionSpec; usedArgumentNames: ReadonlySet<string> }
  | { kind: "parameter"; from: number; to: number; parameter: DslCompletionParameter; extractBoundary?: true; copySource?: true }
  | {
      kind: "elementParameter";
      from: number;
      to: number;
      elementToken: string;
      tokenStart: number;
      sigil: boolean;
      expectedScalarType: ScalarType | null;
      expectedPropertyExpressionType?: import("../scalars/types").ScalarExpressionType;
      occurrenceIndex?: string;
      authoredGeometryMember?: string;
      authoredGeometryMemberOptional?: true;
      authoredMemberAccess?: true;
      authoredGeometryValueType?: "point" | "line" | "path";
      authoredGeometryValueOptional?: true;
      authoredRecordTypeName?:string;
      authoredGeometryArray?: GeometryArrayCompletionContext;
      authoredGeometrySelectors?: readonly (string | number)[];
      optional?: true;
      expectedGeometryEndpoint?: true;
      extractBoundaryEndpoint?: true;
      expectedGeometryEndpointStageMembers?: readonly string[];
    }
  | { kind: "declaredType"; from: number; to: number; bindingKind: "const" }
  | { kind: "typedInitializer"; from: number; to: number; declaredType: ScalarType; positionContext: ScalarExpressionCompletionContext; optionalInitializerStart?: true }
  | { kind: "geometryValueInitializer"; from: number; to: number; declaredType: "point" | "line" | "path" }
  | RecordDeclarationInitializerCompletionContext
  | ({ kind: "geometryArrayValue" } & GeometryArrayCompletionContext)
  | { kind: "conditionExpression"; from: number; to: number; positionContext: ScalarExpressionCompletionContext }
  | { kind: "numericLiteralOption"; from: number; to: number; options: readonly ("step" | "min" | "max")[] }
  | { kind: "propertyScalarValue"; from: number; to: number; propertyContext: PropertyScalarValueCompletionContext }
  | { kind: "templateHole"; from: number; to: number; contentSpan: DslSpan }
  | { kind: "moduleCallee"; from: number; to: number }
  | { kind: "moduleParameterType"; from: number; to: number }
  | { kind: "moduleArgumentLabel"; from: number; to: number; argumentIndex: number }
  | { kind: "moduleArgumentValue"; from: number; to: number; argumentIndex: number }
  | { kind: "moduleQualifiedMember"; from: number; to: number; qualifiedInstanceName: string; authoredModuleMember?: true; argumentIndex?: number; expectedScalarType?: ScalarType; expectedRecordTypeName?: string; expectedGeometryKind?: DslGeometryReferenceKind; geometryArrayContext?: GeometryArrayCompletionContext; targetSyntax?: boolean }
  | { kind: "moduleReference"; from: number; to: number }
  | { kind: "transformationTarget"; from: number; to: number; operation: string; targetList: boolean }
  | { kind: "transformationAs"; from: number; to: number; operation: string }
  | { kind: "transformationStageName"; from: number; to: number; operation: string }
  | { kind: "transformationStageReference"; from: number; to: number; base: string }
  | DslModifierCompletionContext
  | null;

export type DslGeometryReferenceKind =
  | "point"
  | "line"
  | "strictLine"
  | "path"
  | "lineEndpointReference"
  | "lineReference"
  | "lineReferenceList"
  | "pointReferenceList";

/** Reuses the existing element parameter schema for source geometry references. */
export const dslGeometryReferenceKindForParameter = (
  parameter: DslCompletionParameter | undefined
): DslGeometryReferenceKind | null => {
  switch (parameter?.definition.kind) {
    case "lineEndpointReference":
      return "lineEndpointReference";
    case "lineReference":
      if (parameter.definition.valueType?.kind === "line") return "strictLine";
      if (parameter.definition.valueType?.kind === "path") return "path";
      return parameter.definition.kind;
    case "lineReferenceList":
      return parameter.definition.kind;
    case "pointReferenceList":
      return parameter.definition.kind;
    case "reference":
      return "point";
    default:
      return null;
  }
};

/** Completion replaces only the key, but duplicate detection needs the
 * rest of the recoverable hole even when its closing brace is missing. */
const numericOptionsInTemplateHole = (code: string, hole: DslSpan, pos: number) => {
  const closer = scanDslNesting(code, hole).unquotedBracePositions.find(index => code[index] === "}" && index >= pos);
  const end = closer ?? hole.end;
  const options = numericLiteralOptionCompletionContextAt(code.slice(hole.start, end), pos - hole.start);
  return options ? { ...options, from: hole.start + options.from, to: hole.start + options.to } : null;
};

/** Recover the value past the caret but not the enclosing quote. Scanning
 * the current quoted operand also covers single quotes and concatenations. */
const recoverableTemplateHole = (code: string, text: DslSpan, open: DslSpan, pos: number): DslSpan => {
  const plus = [...scanDslNesting(code, text).topLevelPositions]
    .filter(index => index < open.start && code[index] === "+").at(-1);
  let operandStart = plus === undefined ? text.start : plus + 1;
  while (operandStart < open.start && /\s/.test(code[operandStart])) operandStart++;
  const quoted = scanScalarLiteral(code, { start: operandStart, end: text.end });
  const quoteEnd = quoted.kind === "string" ? quoted.span.end - 1 : null;
  return { start: open.start, end: quoteEnd !== null && pos <= quoteEnd ? quoteEnd : text.end };
};

const valueForRangeSourceCompletionAt = (
  code: string,
  pos: number,
  authoredGeometry?: true
): DslCompletionContext => {
  if (!/\bfor\s+[^\s]+\s+in\s+(?:r|(?=\{|$))/.test(code)) return null;
  const { statement } = parseDslTypedDeclarationStatement(code);
  const initializer = statement?.payloadSpans.initializer;
  const type = dslRequiredValueTypeOf(statement?.valueType);
  if (statement?.bindingKind !== "const" || !initializer || pos < initializer.start ||
      type?.kind !== "array" || (!isDslScalarValueType(type.elementType) && !isDslGeometryValueType(type.elementType))) return null;

  const head = /^for\s+(\S+)\s+in\s+/.exec(code.slice(initializer.start));
  let sourceStart: number | undefined;
  if (head && isAuthoredDslName(head[1]!)) {
    sourceStart = initializer.start + head[0].length;
  } else {
    // The same parsed collection branches that own evaluation select the
    // exact range occurrence at the caret. Never scan bodies or quoted text.
    const sourceAt = (expression: GeometryArrayExpression | null, caret: number): number | undefined => {
      if (!expression || caret < expression.span.start || caret > expression.span.end) return undefined;
      if (expression.kind === "valueFor" && expression.rangeSource &&
          caret >= expression.sourceSpan.start && caret <= expression.sourceSpan.end) return expression.sourceSpan.start;
      if (expression.kind === "if") return sourceAt(expression.thenBranch, caret) ?? sourceAt(expression.elseBranch, caret);
      if (expression.kind === "coalesce") return sourceAt(expression.left, caret) ?? sourceAt(expression.right, caret);
      if (expression.kind === "match") {
        for (const arm of expression.arms) {
          const found = sourceAt(arm.expression, caret);
          if (found !== undefined) return found;
        }
      }
      return undefined;
    };
    const parsedSourceAt = (text: string, span: DslSpan, caret: number) =>
      sourceAt(parseGeometryArrayExpression(text, span, authoredGeometry).expression, caret);
    sourceStart = parsedSourceAt(code, initializer, pos);
    if (sourceStart === undefined) {
      // Prove a dirty nested site by repairing only its incomplete token in a
      // scratch string. The canonical parser, not the prefix scan, decides
      // whether this is a collection branch (and not a string or a body).
      const starts = [...code.slice(initializer.start, pos).matchAll(/\bfor\s+(\S+)\s+in\s+/gu)].reverse();
      for (const match of starts) {
        if (!isAuthoredDslName(match[1]!)) continue;
        const candidate = initializer.start + match.index + match[0].length;
        let edits: { from: number; to: number; text: string }[];
        if (/^(?:r|ra|ran|rang|range)?$/.test(code.slice(candidate, pos)) && /^\s*\{/.test(code.slice(pos))) {
          edits = [{ from: candidate, to: pos, text: "range(min: 0, max: 0, step: 1)" }];
        } else {
          const call = /^range\s*\(/.exec(code.slice(candidate));
          if (!call) continue;
          const open = candidate + call[0].length - 1;
          const close = scanDslNesting(code).matchedDelimiters.find(pair => pair.open.index === open)?.close.index;
          if (close === undefined || pos <= open || pos > close) continue;
          const args = scanCallArgs(code, { start: open + 1, end: close }).args;
          if (!args.some(arg => arg.rawValueSpan && pos >= arg.rawValueSpan.start && pos <= arg.rawValueSpan.end)) continue;
          edits = args.flatMap(arg => arg.rawValueSpan && (arg.key === "min" || arg.key === "max" || arg.key === "step")
            ? [{ from: arg.rawValueSpan.end, to: arg.rawValueSpan.end, text: arg.key === "step" ? "1" : "0" }]
            : []);
        }
        let repaired = code;
        let end = initializer.end;
        for (const edit of edits.reverse()) {
          repaired = repaired.slice(0, edit.from) + edit.text + repaired.slice(edit.to);
          end += edit.text.length - (edit.to - edit.from);
        }
        if (edits.length && parsedSourceAt(repaired, { start: initializer.start, end }, candidate) === candidate) {
          sourceStart = candidate;
          break;
        }
      }
    }
  }
  if (sourceStart === undefined || pos < sourceStart) return null;
  const callHead = /^range\s*\(/.exec(code.slice(sourceStart, initializer.end));
  if (callHead) {
    const start = sourceStart + callHead[0].length;
    const call = parseDslValueForRangeCall(code, { start: sourceStart, end: initializer.end });
    const end = call?.range ? call.end - 1 :
      scanDslNesting(code).matchedDelimiters.find(pair => pair.open.index === start - 1)?.close.index ?? initializer.end;
    if (pos < start || pos > end) return null;
    const argument = scanCallArgs(code, { start, end }).args.find(arg => {
      const span = arg.rawValueSpan ?? arg.valueSpan;
      return (arg.key === "min" || arg.key === "max" || arg.key === "step") && pos >= span.start && pos <= span.end;
    });
    if (!argument) return null;
    const operand = argument.rawValueSpan ?? argument.valueSpan;
    const declaredType = { kind: "number" as const };
    const property = typedGeometryPropertyCompletionContextAt(code, pos, operand, declaredType, authoredGeometry);
    if (property) return { kind: "elementParameter", ...property, sigil: false, expectedScalarType: declaredType };
    const positionContext = scalarExpressionCompletionContextAt(code, pos, operand, declaredType);
    if (positionContext?.kind === "operand") {
      return { kind: "typedInitializer", from: positionContext.from, to: positionContext.to, declaredType, positionContext };
    }
    return null;
  }

  // Recover only an unfinished source token, not an existing reference or call.
  if (!/^(?:r|ra|ran|rang|range)?$/.test(code.slice(sourceStart, pos)) || !/^\s*(?:\{|$)/.test(code.slice(pos))) return null;
  return { kind: "keyword", from: sourceStart, to: pos, options: ["range(min: 0, max: 0, step: 1)"] };
};

/**
 * Task 51 / Issue 1697: the shared cursor classifier narrows a bare scalar
 * reference to typed bindings and a bare `Element.property` to geometry
 * property candidates. `@` remains reserved for choice literals.
 */
const numberFieldCompletionContext = (
  code: string,
  pos: number,
  boundaryStart: number,
  parameter: DslCompletionParameter,
  authoredGeometry?: true,
  directGeometryValue = false
): DslCompletionContext => {
  // Construction numeric operands use the shared typed call classifier. Other
  // numeric surfaces retain their existing completion boundary.
  if (directGeometryValue || /^\s*(?:export\s+)?(?:point|line|path|curve|arc)\s/.test(code)) {
    const expressionSpan = { start: boundaryStart, end: pos };
    const property = typedGeometryPropertyCompletionContextAt(code, pos, expressionSpan, { kind: "number" }, authoredGeometry);
    if (property) return {
      kind: "elementParameter", ...property, sigil: false, expectedScalarType: { kind: "number" }
    };
    const positionContext = scalarExpressionCompletionContextAt(code, pos, expressionSpan, { kind: "number" });
    if (positionContext?.kind === "operand") {
      return { kind: "typedInitializer", from: positionContext.from, to: positionContext.to, declaredType: { kind: "number" }, positionContext };
    }
  }
  const match = expressionReferenceTokenEndingAt(code, pos, { boundaryStart });
  if (!match) return null;
  if (match.kind === "binding") {
    return { kind: "parameter", from: match.from, to: match.to, parameter };
  }
  if (match.kind !== "elementProperty") return null;
  return {
    kind: "elementParameter",
    from: match.from,
    to: match.to,
    elementToken: match.elementToken,
    tokenStart: match.tokenStart,
    sigil: match.sigil,
    ...(match.optional ? { optional: true as const } : {}),
    ...(match.occurrenceIndex !== undefined ? { occurrenceIndex: match.occurrenceIndex } : {}),
    expectedScalarType: { kind: "number" }
  };
};

/** intermediates=[...]-list marker used by the shared numeric completion path. */
export const dslIntermediatesAttributeParameterKey = "intermediates";

/**
 * A "reference" kind field may also be authored as a coordinate literal `(x, y)`
 * (the same form freePoint's own x/y already accept as plain "number" fields).
 * Returns `undefined` when `pos` isn't inside either sub-span (not a coordinate
 * literal at all, || cursor elsewhere in it) so the caller falls back to normal
 * reference-name completion; returns `null` when `pos` is inside a coordinate
 * sub-span but not at a scalar operand position (where geometry-name completion
 * would mask a coordinate expression).
 */
const dslCoordinateLiteralCompletionContext = (
  code: string,
  pos: number,
  span: DslLabeledValueSpan,
  parameter: DslCompletionParameter
): DslCompletionContext | undefined => {
  const xSpan = coordinateComponent(code, span, "x");
  const ySpan = coordinateComponent(code, span, "y");
  const subSpan = [xSpan, ySpan].find((candidate) => candidate && pos >= candidate.start && pos <= candidate.end);
  if (!subSpan) return undefined;
  return numberFieldCompletionContext(code, pos, subSpan.start, {
    source: parameter.source,
    key: parameter.key,
    definition: { key: parameter.definition.key, label: parameter.definition.label, kind: "number" }
  });
};

/** Numeric-field fallback for complete Bezier knot arrays. */
const dslIntermediatesFieldCompletionContext = (
  code: string,
  pos: number,
  span: DslLabeledValueSpan
): DslCompletionContext => {
  const records = knotSpans(code, span);
  if (!records) return null;
  const record = records.find((item) => pos >= item.start && pos <= item.end);
  if (!record) return null;
  const pointSpan = knotField(code, record, 0);
  if (pointSpan && pos >= pointSpan.start && pos <= pointSpan.end) return { kind: "parameter", from: pointSpan.start, to: pos, parameter: { source: "attr", key: "intermediates", definition: { key: "intermediates", label: "point", kind: "reference" } } };
  for (const fieldIndex of [1, 2, 3] as const) {
    const fieldSpan = knotField(code, record, fieldIndex);
    if (!fieldSpan || pos < fieldSpan.start || pos > fieldSpan.end) continue;
    return numberFieldCompletionContext(code, pos, fieldSpan.start, {
      source: "attr",
      key: dslIntermediatesAttributeParameterKey,
      definition: { key: dslIntermediatesAttributeParameterKey, label: "中間点", kind: "number" }
    });
  }
  return null;
};

/**
 * `place`/`printLayout` have no CadElement/ParameterDefinition to
 * derive metadata from (dslCompletionMetadataForType is unusable), so the
 * accepted attribute-key set comes from dslPrintLayoutAttributes.ts — the same
 * constants dslCompiler.ts's buildBlockPrintLayouts compiles against — rather
 * than a separate hand-written table that could drift from the compiler.
 * Attribute-NAME completion (autocompleting `col` -> `columns: `) is out of
 * scope: it would need dslCompletionMetadataForType's sample-round-trip
 * machinery, which cannot exist for these non-CadElement kinds. Only
 * scalar completion inside already-typed attribute VALUES is added.
 */
const dslPrintLayoutCompletionContextAt = (code: string, pos: number, lineText: string): DslCompletionContext => {
  const mirror = outputChoiceValueCompletionContextAt(code, pos);
  if (mirror) return mirror;
  const statement = dslLinePrintLayoutStatement(lineText);
  if (!statement) return null;

  const numericKeys = statement.kind === "place"
    ? placeNumericAttrKeys
    : statement.kind === "layout"
      ? layoutNumericAttrKeys
      : statement.kind === "print"
        ? printNumericAttrKeys
        : svgNumericAttrKeys;
  const coordinateKeys = statement.kind === "place" ? placeCoordinateAttrKeys : [];
  const span = dslLinePrintLayoutValueSpans(lineText).find((item) => pos >= item.start && pos <= item.end);
  if (!span || span.source !== "attr") return null;

  if (numericKeys.includes(span.key)) {
    return numberFieldCompletionContext(code, pos, span.start, {
      source: "printLayoutBlock",
      key: span.key,
      definition: { key: span.key, label: span.key, kind: "number" }
    });
  }
  if (coordinateKeys.includes(span.key)) {
    const parameter: DslCompletionParameter = {
      source: "printLayoutBlock",
      key: span.key,
      definition: { key: span.key, label: span.key, kind: "reference" }
    };
    // at=/canvas= are always coordinate pairs (dslCompiler.ts rejects any other
    // form with a diagnostic), so unlike element "reference"-kind fields there
    // is no non-coordinate fallback to offer — undefined collapses to null.
    return dslCoordinateLiteralCompletionContext(code, pos, span, parameter) ?? null;
  }
  return null;
};

const outputChoiceValueCompletionContextAt = (code: string, pos: number): DslCompletionContext => {
  const head = /^\s*(place|print)\b/.exec(code);
  if (!head) return null;
  const kind = head[1] === "place" ? "place" : "print";
  const open = code.indexOf("(", head[0].length);
  if (open < 0 || pos <= open) return null;
  const nesting = scanDslNesting(code, { start: open, end: code.length });
  const close = nesting.matchedDelimiters.find((pair) => pair.open.index === open)?.close.index ?? code.length;
  if (pos > close) return null;
  const argument = scanCallArgs(code, { start: open + 1, end: close }).args
    .find(candidate => {
      if (!outputChoiceOptions(kind, candidate.key)) return false;
      const span = candidate.valueSpan;
      const range = span.start === span.end ? candidate.rawValueSpan ?? span : span;
      return pos >= range.start && pos <= range.end;
    });
  if (!argument) return null;
  const options = outputChoiceOptions(kind, argument.key);
  if (!options) return null;
  const span = argument.valueSpan;
  const raw = argument.rawValueSpan;
  const emptyValue = span.start === span.end;
  const active = emptyValue && raw
    ? pos >= raw.start && pos <= raw.end
    : pos >= span.start && pos <= span.end;
  if (!active) return null;
  if (code.slice(span.start, span.end).includes("\"") || code.slice(span.start, span.end).includes("'")) return null;
  const token = code.slice(span.start, span.end);
  if (token && !/^[\p{L}\p{N}_]*$/u.test(token)) return null;
  if (!emptyValue) return { kind: "keyword", from: span.start, to: span.end, options, candidateKind: "literal" };
  const insertion = Math.max(raw?.start ?? span.start, Math.min(pos, raw?.end ?? span.end));
  return { kind: "keyword", from: insertion, to: insertion, options, candidateKind: "literal" };
};

/**
 * Entry point for text/choice/boolean-kind labeled value spans. Eligibility
 * comes from the parameter schema.
 * Tries the property-scalar shape
 * first (a whole-value bare reference, || a bare boolean literal on an
 * opted-in boolean field) since that is the only shape every one of the
 * three kinds can carry; only a "text"-kind value that isn't a bare reference
 * reference can additionally be a quoted string with template holes.
 * Returns `null` for every other case (a non-opted-in property, || a choice
 * literal being typed - the existing enum-literal branch in cmAutocomplete.ts
 * still owns that, unchanged).
 */
const scalarPropertyOrHoleCompletionContext = (
  code: string,
  pos: number,
  span: DslLabeledValueSpan,
  parameter: DslCompletionParameter
): DslCompletionContext => {
  const { definition } = parameter;
  if (definition.kind !== "text" && definition.kind !== "choice" && definition.kind !== "boolean") return null;

  const openHole = definition.kind === "text" ? templateHoleContentSpanAt(code, span, pos) : null;
  if (openHole) {
    const options = numericOptionsInTemplateHole(code, recoverableTemplateHole(code, span, openHole, pos), pos);
    if (options) return { kind: "numericLiteralOption", ...options };
  }
  const propertyContext = propertyScalarValueCompletionContext(code, span, pos, definition);
  if (propertyContext?.kind === "geometryProperty") {
    return {
      kind: "elementParameter",
      from: propertyContext.geometryProperty.from,
      to: propertyContext.geometryProperty.to,
      elementToken: propertyContext.geometryProperty.elementToken,
      tokenStart: propertyContext.geometryProperty.tokenStart,
      ...(propertyContext.geometryProperty.optional ? { optional: true as const } : {}),
      sigil: false,
      expectedScalarType: propertyContext.expectedType
    };
  }
  if (propertyContext) return { kind: "propertyScalarValue", from: propertyContext.from, to: propertyContext.to, propertyContext };

  if (definition.kind !== "text") return null;
  const contentSpan = templateHoleContentSpanAt(code, span, pos);
  if (!contentSpan) return null;
  // rootType is irrelevant here - `from`/`to` never depend on it (only
  // `expectedType` does); the real renderable-scalar candidate generation runs
  // downstream (typedValueCandidates.ts's templateHoleScalarCandidates),
  // which tries each supported root type itself.
  const positionSpan = scalarExpressionCompletionContextAt(code, pos, contentSpan, null, true);
  return positionSpan ? { kind: "templateHole", from: positionSpan.from, to: positionSpan.to, contentSpan } : null;
};

/** The condition after an `if (` is a typed boolean expression, including
 * nested builtin calls. The ordinary construction-argument detector only
 * owns the outer argument slot and intentionally declines nested depth, so
 * this narrow adapter keeps the shared scalar expression classifier in charge
 * of the condition's inner position. */
const conditionalExpressionCompletionContextAt = (
  code: string,
  pos: number
): DslCompletionContext => {
  const head = /^\s*if\s*\(/.exec(code);
  if (!head) return null;
  const open = head[0].lastIndexOf("(");
  let depth = 0;
  let close = code.length;
  for (let index = open; index < code.length; index += 1) {
    if (code[index] === "(") depth += 1;
    if (code[index] === ")") {
      depth -= 1;
      if (depth === 0) {
        close = index;
        break;
      }
    }
  }
  if (pos < open + 1 || pos > close) return null;
  const positionContext = scalarExpressionCompletionContextAt(code, pos, { start: open + 1, end: close }, { kind: "boolean" });
  return positionContext
    ? { kind: "conditionExpression", from: positionContext.from, to: positionContext.to, positionContext }
    : null;
};

const leadingIdentifierPattern = /^[A-Za-z_][A-Za-z0-9_]*/;

/**
 * A bare mutation statement (`edge(...)`, `reverse(...)`, ...) has no
 * `<category> <name> =` head, so splitDslTerms - which only flushes a term
 * on depth-0 whitespace - collapses the entire statement into a single term
 * once its `(` opens. Matching against the leading identifier's own extent
 * (not the whole term, which can swallow the parenthesized argument list)
 * keeps keyword completion scoped to the keyword itself: once `(` is typed,
 * this falls through to dslCallCompletionContextAt's own bare-call branch.
 */
const lineHeadContext = (code: string, pos: number): DslCompletionContext | null => {
  const prefix = /^\s*const\s+(\w*)$/.exec(code.slice(0, pos));
  if (prefix && "instance".startsWith(prefix[1]!)) {
    return { kind: "keyword", from: pos - prefix[1]!.length, to: pos, options: ["instance"] };
  }
  const terms = splitDslTerms(code);
  if (terms.length === 0) return { kind: "keyword", from: pos, to: pos, options: dslStatementKeywordCompletions };
  const first = terms[0];
  if (terms.length !== 1) return null;
  const identifierLength = first.text.match(leadingIdentifierPattern)?.[0].length ?? first.text.length;
  const identifierEnd = first.start + identifierLength;
  if (pos >= first.start && pos <= identifierEnd) {
    return { kind: "keyword", from: first.start, to: pos, options: dslStatementKeywordCompletions };
  }
  return null;
};

const referenceCompletionSpan = (
  code: string,
  pos: number,
  span: DslLabeledValueSpan,
  kind: DslCompletionParameter["definition"]["kind"]
) => {
  // An empty value has no already-typed prefix to replace - `span.start` is
  // only the trimmed (possibly collapsed-past-`pos`) span's edge here, not a
  // real prefix boundary. Insert at the cursor instead.
  if (span.start === span.end) return { from: pos, to: pos };
  if ((kind !== "lineReferenceList" && kind !== "pointReferenceList") || code[span.start] !== "[" || code[span.end - 1] !== "]") {
    return { from: span.start, to: pos };
  }
  const item = splitDslTopLevelSpans(
    code,
    { start: span.start + 1, end: span.end - 1 },
    ","
  ).find((candidate) => pos >= candidate.start && pos <= candidate.end);
  return item ? { from: item.start, to: pos } : { from: pos, to: pos };
};

const dslQualifiedGeometryKindAt = (
  lineText: string,
  pos: number
): DslGeometryReferenceKind | null => {
  const statement = dslLineElementStatement(lineText);
  const elementType = statement ? dslStatementElementType(statement) : null;
  if (!statement || !elementType) return null;
  const metadata = dslCompletionMetadataForType(elementType);
  const span = dslLineLabeledValueSpans(lineText).find((item) => {
    const bounds = item.start === item.end && item.rawValueSpan ? item.rawValueSpan : item;
    return pos >= bounds.start && pos <= bounds.end;
  });
  if (!span) return null;
  const parameters = metadata.parameters.filter((parameter) =>
    parameter.source === span.source && parameter.key === span.key
  );
  return parameters.length === 1 ? dslGeometryReferenceKindForParameter(parameters[0]) : null;
};

const dslQualifiedGeometryArrayContextAt = (
  lineText: string,
  pos: number
): GeometryArrayCompletionContext | null => {
  const statement = dslLineElementStatement(lineText);
  const elementType = statement ? dslStatementElementType(statement) : null;
  if (!statement || !elementType) return null;
  const metadata = dslCompletionMetadataForType(elementType);
  const span = dslLineLabeledValueSpans(lineText).find((item) => {
    const bounds = item.start === item.end && item.rawValueSpan ? item.rawValueSpan : item;
    return pos >= bounds.start && pos <= bounds.end;
  });
  if (!span) return null;
  const parameters = metadata.parameters.filter((parameter) =>
    parameter.source === span.source && parameter.key === span.key
  );
  const parameter = parameters.length === 1 ? parameters[0] : undefined;
  if (!parameter?.definition.geometryArrayType) return null;
  return geometryArrayValueCompletionContextAt(
    lineText,
    pos,
    { start: span.start, end: Math.max(span.end, pos) },
    parameter.definition.geometryArrayType
  );
};

/** Tolerant reference-site projection using the production head/call scanners.
 * It classifies syntax only; the source namespace owns Layer eligibility. */
const layerReferenceContextAt = (code: string, pos: number): DslCompletionContext => {
  const referenceAt = (start: number, end: number): DslCompletionContext => {
    while (start < pos && /\s/.test(code[start]!)) start++;
    if (pos < start) return null;
    const from = start;
    if (code.slice(from, end).trim() === "") {
      return { kind: "layerReference", from, to: pos, prefix: "" };
    }
    const read = parseDslSourceReferenceAt(code, from, end);
    if (read.kind !== "valid") return { kind: "layerReference", from, to: pos, prefix: null };
    const { path, property, occurrenceIndex } = read.reference;
    const simpleName = !path.absolute && path.segments.length === 1 && property === null && occurrenceIndex === null;
    return { kind: "layerReference", from, to: Math.max(read.end, pos),
      prefix: simpleName && pos <= read.end && code.slice(read.end, end).trim() === "" ? code.slice(from, pos) : null };
  };
  const headAt = (start: number, end: number, allowAnonymous = false): DslCompletionContext => {
    while(start<end&&/\s/.test(code[start]!))start++;
    const layerAt=topLevelWordIndex(code,"in",start,end);
    if(layerAt<0||(layerAt===start&&!allowAnonymous)||!/\s/.test(code[layerAt+2]??""))return null;
    const diagnostics: Parameters<typeof parseNameWithModifiers>[2] = [];
    const head = parseNameWithModifiers(code, { start, end: layerAt }, diagnostics, false, allowAnonymous);
    if(diagnostics.length||(head.name? !isBareDslName(head.name):!allowAnonymous))return null;
    const reference=referenceAt(layerAt+2,end);
    if(reference?.kind!=="layerReference"||reference.prefix===null)return reference;
    const marker="LayerCompletionSlot";
    const probe=code.slice(0,reference.from)+marker+code.slice(reference.to,end);
    const proofDiagnostics:Parameters<typeof parseNameWithModifiers>[2]=[];
    const proof=parseNameWithModifiers(probe,{start,end:probe.length},proofDiagnostics,true,allowAnonymous);
    return !proofDiagnostics.length&&proof.layerReference===marker&&proof.layerReferenceSpan?.start===reference.from?reference:null;
  };
  const apply = /^\s*apply\s+[^\s(]+\s*\(/.exec(code);
  if (apply) {
    const open = apply[0].length - 1;
    const end = scanDslNesting(code).matchedDelimiters.find(pair => pair.open.index === open)?.close.index ?? code.length;
    const argument = scanCallArgs(code, { start: open + 1, end }).args.find(arg => {
      const span = arg.rawValueSpan ?? arg.valueSpan;
      return (arg.key === "layer" || arg.key === "style") && pos >= span.start && pos <= span.end;
    });
    if (!argument) return null;
    const span = argument.rawValueSpan ?? argument.valueSpan;
    const reference = referenceAt(span.start, span.end);
    if (argument.key === "layer") return reference;
    if (reference?.kind !== "layerReference" || reference.prefix === null) return null;
    return { kind: "modifierReference", from: reference.from, to: reference.to };
  }
  code = instanceCompletionLine(code);
  const declaration = /^\s*(?:export\s+)?(const)\s+/.exec(code);
  if (declaration) {
    const declarationStart = declaration[0].lastIndexOf("const");
    const header = scanDslTypedDeclarationHeader(code.slice(declarationStart));
    if (header.layerAt < 0) return null;
    const layerAt = declarationStart + header.layerAt;
    const headerEnd = declarationStart + header.headerEnd;
    if (pos <= layerAt + 2 || pos > headerEnd || !/\s/.test(code[layerAt + 2] ?? "")) return null;
    const prefix = parseDslTypedDeclarationStatement(code.slice(declarationStart, layerAt));
    if (!prefix.statement?.name || !isDslGeometryValueType(prefix.statement.valueType) ||
        prefix.diagnostics.some(diagnostic => diagnostic.code !== "missing-declaration-initializer")) return null;
    return referenceAt(layerAt + 2, headerEnd);
  }
  const keyword = /^\s*(?:export\s+)?([A-Za-z]+)\s+/.exec(code);
  if (!keyword||![...DSL_GEOMETRY_DECLARATION_CATEGORIES,"extract","transformCopy","instance","print","svg"].includes(keyword[1]!)) return null;
  const kind = keyword[1]!;
  const nesting = scanDslNesting(code);
  if (kind === "instance") {
    const headerEnd = [...nesting.topLevelPositions].find(index => code[index] === "=") ?? code.length;
    const optionOpen = [...nesting.topLevelPositions].find(index => code[index] === "(" && index < headerEnd);
    const candidates=[...nesting.topLevelPositions].filter(index=>
      index<headerEnd&&code.slice(index,index+2)==="in"&&index>=keyword[0].length&&
      /\s/.test(code[index-1]!)&&/\s/.test(code[index+2]??""));
    for(const layerAt of candidates){
      const limit=optionOpen!==undefined&&layerAt<optionOpen?optionOpen:headerEnd;
      if(pos>limit||pos<=layerAt+2)continue;
      const reference=referenceAt(layerAt+2,limit);
      if(reference?.kind!=="layerReference"||reference.prefix===null)continue;
      // The real Module header grammar owns the choice of the first in
      // token, the options and the exact layer reference span.
      const marker="LayerCompletionSlot";
      const probe=code.slice(0,reference.from)+marker+code.slice(reference.to);
      const start=probe.search(/\S/);
      const proof=parseDslModuleStatement(probe.slice(start));
      const instance=proof.statement?.kind==="moduleInstance"?proof.statement:null;
      if(instance?.name&&isBareDslName(instance.name)&&instance.layerReference===marker&&instance.layerReferenceSpan?.start===reference.from-start)return reference;
    }
    return null;
  }
  if (kind !== "print" && kind !== "svg") {
    const boundaries = new Set(["=", "("]);
    const headEnd = [...nesting.topLevelPositions].find(index => boundaries.has(code[index]!)) ?? code.length;
    if (pos <= headEnd) return headAt(keyword[0].length, headEnd, DSL_GEOMETRY_DECLARATION_CATEGORIES.some(category=>category===kind));
    if (kind !== "extract" && kind !== "transformCopy") return null;
  }
  const callOpen = [...nesting.topLevelPositions].find(index => code[index] === "(");
  if (callOpen === undefined) return null;
  const callEnd = nesting.matchedDelimiters.find(pair => pair.open.index === callOpen)?.close.index ?? code.length;
  const key = kind === "extract" || kind === "transformCopy" ? "parts" : "layers";
  const argument = scanCallArgs(code, { start: callOpen + 1, end: callEnd }).args.find(arg => arg.key === key);
  if (!argument || code[argument.valueSpan.start] !== "[") return null;
  const open = argument.valueSpan.start;
  const end = nesting.matchedDelimiters.find(pair => pair.open.index === open)?.close.index ?? callEnd;
  if(kind==="extract"||kind==="transformCopy"){
    const segment=extractPartSegments(code,{start:argument.valueSpan.start,end:Math.max(argument.valueSpan.end,end)}).find(row=>row.rawSpan.start<=pos&&pos<=row.rawSpan.end);
    return segment?headAt(segment.rawSpan.start,segment.colon<0?segment.rawSpan.end:segment.colon):null;
  }
  const list = scanDslNesting(code, { start: open + 1, end });
  const limits = [open, ...list.topLevelCommas, end];
  for (let i = 1; i < limits.length; i++) {
    const start = limits[i - 1]! + 1;
    const stop = limits[i]!;
    if (pos < start || pos > stop) continue;
    return referenceAt(start, stop);
  }
  return null;
};

/** Classify a coordinate component only inside a caller-proven point slot. */
export const pointOffsetNumericCompletionAt = (
  code: string, pos: number, span: DslSpan
): Extract<DslCompletionContext, { kind: "typedInitializer" }> | null => {
  if (!isPointOffsetPairCandidateSource(code.slice(span.start, span.end))) return null;
  const parse = (source: string, range: DslSpan) => {
    let node = parseScalarExpression(source, range, { allowPointOffsetPair: true, allowOpaqueNamedCalls: true }).ast;
    while (node?.kind === "group") node = node.expression;
    return node?.kind === "pointOffset" ? node : null;
  };
  let node = parse(code, span);
  if (!node) {
    // Complete only the delimiters of the live value for classification.
    // The compiler still parses the untouched, possibly unfinished Source.
    const { unmatchedOpeners, unmatchedClosers } = scanDslNesting(code, span);
    if (unmatchedClosers.length || !unmatchedOpeners.length) return null;
    const suffix = [...unmatchedOpeners].reverse().map(opener => opener.delimiter === "(" ? ")" : "]").join("");
    node = parse(code.slice(0, span.end) + suffix, { ...span, end: span.end + suffix.length });
  }
  const active = node && [node.dx.span, node.dy.span].find(component => pos >= component.start && pos <= component.end && component.end <= span.end);
  if (!active) return null;
  const declaredType = { kind: "number" } as const;
  const positionContext = scalarExpressionCompletionContextAt(code, pos, active, declaredType);
  if (!positionContext) return null;
  // The shared scalar classifier describes the prefix at the caret. Here the
  // point pair gives us an exact token boundary, so don't leave a suffix behind.
  const fullReference = positionContext.kind === "operand" && positionContext.from < pos
    ? tokenizeScalarExpression(code, active).tokens.find(token => token.kind === "reference" &&
        token.nameSpan.start === positionContext.from && token.nameSpan.end > pos)
    : undefined;
  const to = fullReference?.kind === "reference" ? fullReference.nameSpan.end : positionContext.to;
  return { kind: "typedInitializer", from: positionContext.from, to, declaredType, positionContext };
};

const pointOffsetComponentCompletionAt = (code: string, pos: number): DslCompletionContext => {
  if (!isPointOffsetPairCandidateSource(code)) return null;
  const declaration = geometryValueInitializerCompletionContextAt(code, pos);
  let span: DslSpan | null = declaration?.declaredType === "point"
    ? { start: declaration.from, end: declaration.to } : null;
  if (!span) {
    const statement = dslLineElementStatement(code);
    const elementType = statement ? dslStatementElementType(statement) : null;
    if (!elementType) return null;
    const metadata = dslCompletionMetadataForType(elementType);
    const slot = dslLineLabeledValueSpans(code).find(candidate =>
      pos >= candidate.start && pos <= candidate.end &&
      metadata.parameters.some(parameter => parameter.source === candidate.source &&
        parameter.key === candidate.key && parameter.definition.kind === "reference"));
    if (!slot) return null;
    span = { start: slot.start, end: slot.end };
  }
  return pointOffsetNumericCompletionAt(code, pos, span);
};

const publicLayerContextAt = (code: string, pos: number): DslCompletionContext => {
  const exportHead = /^\s*export\s*\{/.exec(code);
  if (exportHead) {
    const open = exportHead[0].length - 1;
    const end = scanDslNesting(code).matchedDelimiters.find(pair => pair.open.index === open)?.close.index ?? code.length;
    if (pos <= open || pos > end) return null;
    const commas = scanDslNesting(code, { start: open + 1, end }).topLevelCommas;
    const itemStart = ([...commas].reverse().find(index => index < pos) ?? open) + 1;
    const itemEnd = commas.find(index => index >= pos) ?? end;
    const text = code.slice(itemStart, itemEnd);
    const prefix = /^\s*layer\s+([^\s:"']+)\s*:\s*layer(\s+)/.exec(text);
    if (!prefix || !isAuthoredDslName(prefix[1]!)) return null;
    const tokenStart = itemStart + prefix[0].length;
    const firstInsertion = tokenStart - prefix[2]!.length + 1;
    if (pos >= firstInsertion && pos <= tokenStart && !code.slice(tokenStart, itemEnd).trim()) {
      return { kind: "exportLayerTarget", from: pos, to: pos, prefix: "" };
    }
    const from = tokenStart;
    const to = Math.max(from, pos, itemStart + text.trimEnd().length);
    if (pos < from || pos > to) return null;
    const target = code.slice(from, to);
    const split = target.lastIndexOf("::");
    const groupPath = split < 0 ? undefined : target.slice(0, split);
    const nameStart = split < 0 ? from : from + split + 2;
    const name = code.slice(nameStart, to);
    if (pos < nameStart || (name !== "" && !isAuthoredDslName(name))) return null;
    return { kind: "exportLayerTarget", from: nameStart, to, prefix: code.slice(nameStart, pos), groupPath };
  }
  const publicMemberAt = (from: number, to: number): DslCompletionContext => {
    const read = parseDslSourceReferenceAt(code, from, to, { rolePostfix: true, allowIncompleteProperty: true });
    if (read.kind !== "valid" || read.end !== to) return null;
    const member = read.reference.postfix?.length === 1 ? read.reference.postfix[0] : null;
    if (!member || member.kind !== "member" || member.optional || pos < member.nameRange.start || pos > member.nameRange.end) return null;
    return { kind: "publicLayerMember", from: member.nameRange.start, to: member.nameRange.end,
      prefix: code.slice(member.nameRange.start, pos), receiver: read.reference.pathText };
  };
  const output = /^\s*(?:svg|print)\s+[^\s(]+\s*\(/.exec(code);
  if (!output) return null;
  const open = output[0].length - 1;
  const end = scanDslNesting(code).matchedDelimiters.find(pair => pair.open.index === open)?.close.index ?? code.length;
  if (pos <= open || pos > end) return null;
  const arg = scanCallArgs(code, { start: open + 1, end }).args.find(entry =>
    entry.key === "layers" && pos >= entry.valueSpan.start && pos <= entry.valueSpan.end);
  if (!arg || code[arg.valueSpan.start] !== "[") return null;
  const listEnd = code[arg.valueSpan.end - 1] === "]" ? arg.valueSpan.end - 1 : arg.valueSpan.end;
  if (pos <= arg.valueSpan.start || pos > listEnd) return null;
  const item = splitDslTopLevelSpans(code, { start: arg.valueSpan.start + 1, end: listEnd }, ",")
    .find(span => pos >= span.start && pos <= span.end);
  if (!item) return null;
  return publicMemberAt(item.start, item.end);
};

/** Classifies one logical statement (or physical line when projection is unavailable). */
export const dslCompletionContextAt = (
  lineText: string,
  pos: number,
  startsInBlockComment = false,
  authoredGeometry?: true
): DslCompletionContext => {
  const lexedLine = scanDslSource(lineText, { startsInBlockComment }).lines[0]!;
  if (lexedLine.comments.some((comment) => (
    pos >= comment.start && (
      pos < comment.end ||
      (pos === comment.end && lineText.slice(comment.end).trim().length === 0)
    )
  ))) return null;
  const code = lexedLine.code;
  const rangeSource = valueForRangeSourceCompletionAt(code, pos, authoredGeometry);
  if (rangeSource) return rangeSource;
  const publicLayer = publicLayerContextAt(code, pos);
  if (publicLayer) return publicLayer;
  let numericOptions = numericLiteralOptionCompletionContextAt(code, pos);
  if (!numericOptions && /^\s*(?:export\s+)?text\b/.test(code)) {
    const text = dslLineLabeledValueSpans(code).find(span => span.key === "text" && pos >= span.start && pos <= span.end);
    const template = text ? scanLabelTextTemplate(code, text) : null;
    const segment = template?.kind === "string" ? template.segments.find(
      part => part.kind === "hole" && pos >= part.contentSpan.start && pos <= part.contentSpan.end
    ) : null;
    const open = text ? templateHoleContentSpanAt(code, text, pos) : null;
    const hole = segment?.kind === "hole" ? segment.contentSpan : open && text ? recoverableTemplateHole(code, text, open, pos) : null;
    if (hole) numericOptions = numericOptionsInTemplateHole(code, hole, pos);
  }
  if (numericOptions) return { kind: "numericLiteralOption", ...numericOptions };
  const offsetComponent = pointOffsetComponentCompletionAt(code, pos);
  if (offsetComponent) return offsetComponent;
  const layer = layerReferenceContextAt(code, pos);
  if (layer) return layer;
  if (/^(extract|transformCopy)\b/.test(code.trimStart())) {
    const head = parseDsl(code).statements.find(s => s.kind === "extract");
    if (head?.kind === "extract") {
      const atCursor = (span: DslSpan | undefined): span is DslSpan => Boolean(span && pos >= span.start && pos <= span.end);
      const sourceSpan = [head.payloadSpans.source, ...head.parts.flatMap(part => part.kind === "source" ? [part.sourceSpan] : [])].find(atCursor);
      const pointSpan = [head.payloadSpans.startPoint, head.payloadSpans.endPoint,
        ...head.parts.flatMap(part => part.kind === "interval" ? [part.leftSpan, part.rightSpan] : [])].find(atCursor);
      const span = pointSpan ?? sourceSpan;
      if (span) {
        const point = Boolean(pointSpan);
        const token = code.slice(span.start, pos).trimStart();
        if (authoredGeometry && pointSpan && head.declaration === "extract" && token.includes("#")) {
          const endpoint = typedGeometryPropertyCompletionContextAt(code, pos, pointSpan, null, authoredGeometry);
          if (!endpoint || endpoint.optional || endpoint.authoredGeometryMemberOptional ||
              endpoint.authoredGeometrySelectors?.length !== 0) return null;
          const suffix = code.slice(pos, pointSpan.end);
          const selectorTail = /^[\p{L}\p{N}_]*/u.exec(suffix)![0];
          if (suffix.slice(selectorTail.length).trim()) return null;
          return { kind: "elementParameter", ...endpoint, to: pos + selectorTail.length, sigil: false,
            expectedScalarType: null, expectedGeometryEndpoint: true, extractBoundaryEndpoint: true };
        }
        const qualified = token.lastIndexOf("::");
        if (qualified >= 0 && !token.startsWith("@")) return { kind: "moduleQualifiedMember", from: pos - (token.length - qualified - 2), to: pos,
          qualifiedInstanceName: token.slice(0, qualified), expectedGeometryKind: point ? "point" : head.declaration === "extract" ? "path" : undefined };
        return { kind: "parameter", from: span.start, to: pos, ...(!point && head.declaration === "transformCopy" ? { copySource: true as const } : {}), ...(point && head.declaration === "extract" ? { extractBoundary: true as const } : {}), parameter: { source: "attr", key: point ? "left" : "source",
          definition: point ? { key: "startPoint", label: "point", kind: "reference", allowCoordinate: head.declaration === "transformCopy" } : { key: "source", label: "path", kind: "lineReference" } } };
      }
      if (head.declaration === "transformCopy") {
        const start = code.indexOf("(") + 1;
        if (start > 0 && start <= pos) {
          const end = scanDslNesting(code).matchedDelimiters.find(pair => pair.open.index === start - 1)?.close.index ?? code.length;
          if (pos > end) return null;
          const nesting = scanDslNesting(code, { start, end });
          const from = ([...nesting.topLevelCommas].reverse().find(comma => comma < pos) ?? start - 1) + 1;
          const prefix = code.slice(from, pos);
          const fragment = prefix.trimStart();
          const topArg = scanCallArgs(code, { start, end }).args.find(arg => pos >= arg.valueSpan.start && pos <= arg.valueSpan.end);
          if (topArg?.key === "scale" || topArg?.key === "angleDeg") {
            return numberFieldCompletionContext(code, pos, topArg.valueSpan.start, {
              source: "attr", key: topArg.key, definition: { key: topArg.key, label: topArg.key, kind: "number" }
            });
          }
          if (/^\w*$/.test(fragment)) return {
            kind: "transformCopyArgument", from: pos - fragment.length, to: pos,
            used: new Set(head.attrs.map(attr => attr.key))
          };
        }
      }
    }
  }
  const knot = bezierKnotAuthoringAt(code, pos);
  if (knot?.kind === "constructor") return { kind: "keyword", from: knot.from, to: knot.to, options: ["knot"] };
  if (knot?.kind === "field") return { kind: "knotArgument", from: knot.from, to: knot.to, used: knot.used };
  if (knot?.kind === "value") {
    if (knot.field === "point") {
      return { kind: "parameter", from: Math.min(knot.span.start, pos), to: pos,
        parameter: { source: "attr", key: "intermediates", definition: { key: "intermediates", label: "point", kind: "reference" } } };
    }
    if (bezierKnotFields.includes(knot.field as typeof bezierKnotFields[number])) return numberFieldCompletionContext(code, pos, knot.span.start, {
      source: "attr", key: "intermediates", definition: { key: "intermediates", label: knot.field, kind: "number" }
    });
    return null;
  }
  const head = lineHeadContext(code, pos);
  if (head) return head;

  const moduleParameterTypeContext = dslModuleParameterTypeCompletionContextAt(code, pos);
  if (moduleParameterTypeContext) return moduleParameterTypeContext;

  const moduleContext = dslModuleCompletionContextAt(code, pos, authoredGeometry);
  if (moduleContext) return moduleContext;

  const qualified=qualifiedDslCompletionPrefix(code,0,pos);
  if(qualified){
    const typedDeclarationContext = typedDeclarationInitializerCompletionContext(code, pos, authoredGeometry);
    const recordDeclarationContext = recordDeclarationInitializerCompletionContextAt(code, pos);
    const header = dslCallCompletionContextAt(code, pos);
    const targetHeader = header?.kind === "transformationTarget" ? header : null;
    const expectedGeometryKind = targetHeader
      ? targetHeader.operation === "edge" || targetHeader.operation === "extend" ? "lineEndpointReference" : "lineReference"
      : dslQualifiedGeometryKindAt(lineText, pos);
    const geometryArrayContext = dslQualifiedGeometryArrayContextAt(lineText, pos);
    return {
      kind: "moduleQualifiedMember",
      from: qualified.from,
      to: pos,
      qualifiedInstanceName: qualified.qualifier,
      ...(typedDeclarationContext ? { expectedScalarType: typedDeclarationContext.declaredType } : {}),
      ...(recordDeclarationContext?.slot==="whole" ? { expectedRecordTypeName: recordDeclarationContext.recordTypeName } : {}),
      ...(expectedGeometryKind ? { expectedGeometryKind } : {}),
      ...(geometryArrayContext ? { geometryArrayContext } : {}),
      ...(targetHeader ? { targetSyntax: true } : {})
    };
  }

  const recordInitializerContext = recordDeclarationInitializerCompletionContextAt(code, pos);
  if (recordInitializerContext) {
    if(authoredGeometry&&recordInitializerContext.slot==="whole"){
      const token=expressionReferenceTokenEndingAt(code,pos,{boundaryStart:recordInitializerContext.initializerFrom,authoredGeometry});
      if(token?.kind==="elementProperty"&&token.authoredMemberAccess&&!token.optional&&
        (token.authoredGeometryMember==="loop"||token.occurrenceIndex!==undefined&&!token.authoredGeometryMember)){
        return {kind:"elementParameter",from:token.from,to:token.to,tokenStart:token.tokenStart,elementToken:token.elementToken,
          sigil:false,expectedScalarType:null,authoredMemberAccess:true,authoredRecordTypeName:recordInitializerContext.recordTypeName,
          ...(token.authoredGeometryMember?{authoredGeometryMember:token.authoredGeometryMember}:{}),
          ...(token.occurrenceIndex!==undefined?{occurrenceIndex:token.occurrenceIndex}:{})};
      }
    }
    const member = authoredGeometry && recordInitializerContext.slot==="whole" ? authoredModuleMemberCompletionContextAt(code, recordInitializerContext.initializerFrom, pos) : null;
    if (member) return { ...member, expectedRecordTypeName: recordInitializerContext.recordTypeName };
    return recordInitializerContext;
  }

  const conditionContext = conditionalExpressionCompletionContextAt(code, pos);
  if (conditionContext) return conditionContext;

  const callContext = dslCallCompletionContextAt(code, pos);
  if (callContext?.kind === "transformationTarget") return callContext;
  if (authoredGeometry) {
    const array = geometryArrayDeclarationCompletionContextAt(code, pos) ?? dslQualifiedGeometryArrayContextAt(lineText, pos);
    const geometry = array ? null : dslQualifiedGeometryKindAt(lineText, pos);
    const expected = geometry === "point" ? "point" : geometry === "strictLine" || geometry === "line" ? "line"
      : geometry === "path" || geometry === "lineReference" ? "path" : undefined;
    if (array || expected) {
      const reference = expressionReferenceTokenEndingAt(code, pos, {
        authoredGeometry, ...(array ? { boundaryStart: array.from } : {})
      });
      if (reference?.kind === "elementProperty" && reference.authoredMemberAccess &&
          (!reference.authoredGeometryMember||reference.authoredGeometryMember==="loop") && !reference.optional &&
          (!array || reference.tokenStart === array.from)) {
        return {
          kind: "elementParameter", from: reference.from, to: reference.to, tokenStart: reference.tokenStart,
          elementToken: reference.elementToken, sigil: false, expectedScalarType: null, authoredMemberAccess: true,
          ...(reference.authoredGeometryMember?{authoredGeometryMember:reference.authoredGeometryMember}:{}),
          ...(reference.occurrenceIndex!==undefined?{occurrenceIndex:reference.occurrenceIndex}:{}),
          ...(expected ? { authoredGeometryValueType: expected } : {}),
          ...(array ? { authoredGeometryArray: array } : {})
        };
      }
    }
  }

  if (callContext?.kind === "argument" && /^\s*(?:export\s+)?(?:point|line|path|curve|arc)\s/.test(code)) {
    const metadata = dslCompletionMetadataForType(callContext.spec.elementType);
    const span = dslLineLabeledValueSpans(lineText).find(span => pos >= span.end &&
      /^\s*$/.test(code.slice(span.end, pos)));
    const parameter = span && metadata.parameters.find(parameter =>
      parameter.source === span.source && parameter.key === span.key && parameter.definition.kind === "number");
    if (span && parameter) {
      const numeric = numberFieldCompletionContext(code, pos, span.start, parameter, authoredGeometry);
      if (numeric) return numeric;
    }
  }
  if (callContext) return callContext;

  const declaredTypeContext = declaredTypeCompletionContextAt(code, pos);
  if (declaredTypeContext) return { kind: "declaredType", ...declaredTypeContext };

  const geometryArrayContext = geometryArrayDeclarationCompletionContextAt(code, pos);
  if (geometryArrayContext) return { kind: "geometryArrayValue", ...geometryArrayContext };

  const typedDeclarationContext = typedDeclarationInitializerCompletionContext(code, pos, authoredGeometry);
  const geometryValueContext = geometryValueInitializerCompletionContextAt(code, pos);
  if (geometryValueContext) {
    // A direct const constructor has the same typed argument completion
    // roles as its drawable surface. Use the parser's exact argument spans,
    // rather than treating every caret inside the call as its constructor head.
    const raw=code.slice(geometryValueContext.from,geometryValueContext.to);
    const call=parsePureGeometryConstructionInvocation(raw,geometryValueContext.declaredType,geometryValueContext.from);
    const active=call?.parsed.invocation?.args.find(arg=>{
      const span=arg.valueSpan.start===arg.valueSpan.end?arg.rawValueSpan??arg.valueSpan:arg.valueSpan;
      return arg.key!==null&&pos>=span.start&&pos<=span.end;
    });
    if(call&&active){
      const parameter=dslCompletionMetadataForType(call.spec.elementType).parameters.find(row=>
        row.source==="attr"&&row.key===active.key);
      if(parameter?.definition.kind==="number"){
        const numeric=numberFieldCompletionContext(code,pos,Math.min(active.valueSpan.start,pos),parameter,authoredGeometry,true);
        if(numeric)return numeric;
      }
      if(parameter&&(parameter.definition.kind==="reference"||parameter.definition.kind==="lineReference"||
          parameter.definition.kind==="lineEndpointReference")){
        const span={source:"attr" as const,key:active.key!,start:active.valueSpan.start,end:active.valueSpan.end};
        const coordinate=dslCoordinateLiteralCompletionContext(code,pos,span,parameter);
        if(coordinate!==undefined)return coordinate;
        return {kind:"parameter",from:Math.min(active.valueSpan.start,pos),to:pos,parameter};
      }
    }
    if (authoredGeometry) {
      const reference = expressionReferenceTokenEndingAt(code, pos, { boundaryStart: geometryValueContext.from, authoredGeometry });
      if (reference?.kind === "elementProperty" && reference.authoredMemberAccess &&
          (!reference.authoredGeometryMember||reference.authoredGeometryMember==="loop") && !reference.optional && reference.tokenStart === geometryValueContext.from) {
        return {
          kind: "elementParameter", from: reference.from, to: reference.to, tokenStart: reference.tokenStart,
          elementToken: reference.elementToken, sigil: false, expectedScalarType: null,
          authoredMemberAccess: true, authoredGeometryValueType: geometryValueContext.declaredType,
          ...(reference.authoredGeometryMember?{authoredGeometryMember:reference.authoredGeometryMember}:{}),
          ...(reference.occurrenceIndex!==undefined?{occurrenceIndex:reference.occurrenceIndex}:{}),
          ...(geometryValueContext.optional ? { authoredGeometryValueOptional: true } : {})
        };
      }
    }
    return { kind: "geometryValueInitializer", ...geometryValueContext };
  }
  if (typedDeclarationContext) {
    if (typedDeclarationContext.geometryProperty) {
      return {
        kind: "elementParameter",
        from: typedDeclarationContext.geometryProperty.from,
        to: typedDeclarationContext.geometryProperty.to,
        elementToken: typedDeclarationContext.geometryProperty.elementToken,
        tokenStart: typedDeclarationContext.geometryProperty.tokenStart,
        ...(typedDeclarationContext.geometryProperty.authoredMemberAccess ? { authoredMemberAccess: true as const } : {}),
        ...(typedDeclarationContext.geometryProperty.authoredGeometryMember
          ? { authoredGeometryMember: typedDeclarationContext.geometryProperty.authoredGeometryMember } : {}),
        ...(typedDeclarationContext.geometryProperty.authoredGeometryMemberOptional
          ? { authoredGeometryMemberOptional: true as const } : {}),
        ...(typedDeclarationContext.geometryProperty.authoredGeometrySelectors
          ? { authoredGeometrySelectors: typedDeclarationContext.geometryProperty.authoredGeometrySelectors } : {}),
        ...(typedDeclarationContext.geometryProperty.optional ? { optional: true as const } : {}),
        sigil: false,
        expectedScalarType: typedDeclarationContext.declaredType,
        ...(typedDeclarationContext.expectedPropertyExpressionType?{expectedPropertyExpressionType:typedDeclarationContext.expectedPropertyExpressionType}:{}),
        ...(typedDeclarationContext.geometryProperty.occurrenceIndex !== undefined
          ? { occurrenceIndex: typedDeclarationContext.geometryProperty.occurrenceIndex }
          : {}),
        ...(typedDeclarationContext.geometryProperty.expectedGeometryEndpoint
          ? { expectedGeometryEndpoint: true as const }
          : {}),
        ...(typedDeclarationContext.geometryProperty.expectedGeometryEndpointStageMembers
          ? { expectedGeometryEndpointStageMembers: typedDeclarationContext.geometryProperty.expectedGeometryEndpointStageMembers }
          : {})
      };
    }
    return {
      kind: "typedInitializer",
      from: typedDeclarationContext.positionContext.from,
      to: typedDeclarationContext.positionContext.to,
      declaredType: typedDeclarationContext.declaredType,
      positionContext: typedDeclarationContext.positionContext,
      ...(typedDeclarationContext.optionalInitializerStart ? { optionalInitializerStart: true as const } : {})
    };
  }

  const transformation = parseDsl(lineText).statements.find((candidate) => candidate.kind === "transformation");
  const statement = dslLineElementStatement(lineText) ?? transformation;
  const elementType = transformation?.kind === "transformation"
    ? transformationElementType(transformation.construction) : statement ? dslStatementElementType(statement) : null;
  if (!statement || !elementType) return dslPrintLayoutCompletionContextAt(code, pos, lineText);
  const metadata = dslCompletionMetadataForType(elementType);
  // Same rawValueSpan fallback as dslCallCompletionContextAt's own
  // containment check (dslCallCompletionContext.ts): an empty value's
  // trimmed span can collapse past `pos`, so a zero-length span is matched
  // via its untrimmed raw gap instead.
  const labeledSpans = transformation
    ? transformation.attrs.map((attr) => ({ source: "attr" as const, key: attr.key,
        start: attr.valueStart, end: attr.valueEnd, ...(attr.rawValueSpan ? { rawValueSpan: attr.rawValueSpan } : {}) }))
    : dslLineLabeledValueSpans(lineText);
  const emptyValueSpan = labeledSpans.find((item, index) => {
    if (item.start !== item.end || !item.rawValueSpan) return false;
    if (pos >= item.rawValueSpan.start && pos <= item.rawValueSpan.end) return true;
    const next = labeledSpans[index + 1];
    if (!next) return false;
    const nextKeyStart = lineText.lastIndexOf(`${next.key}:`, next.start);
    return nextKeyStart >= 0 && pos > item.rawValueSpan.end && pos <= nextKeyStart;
  });
  const span = labeledSpans.find((item) => {
    const bounds = item.start === item.end && item.rawValueSpan ? item.rawValueSpan : item;
    return pos >= bounds.start && pos <= bounds.end;
  });
  if (emptyValueSpan) {
    const parameter = metadata.parameters.find((candidate) =>
      candidate.source === emptyValueSpan.source && candidate.key === emptyValueSpan.key
    );
    if (parameter?.definition.geometryArrayType) {
      const valueSpan = emptyValueSpan.rawValueSpan ?? emptyValueSpan;
      const context = geometryArrayValueCompletionContextAt(
        code,
        pos,
        { start: valueSpan.start, end: Math.max(valueSpan.end, pos) },
        parameter.definition.geometryArrayType
      );
      if (context) return { kind: "geometryArrayValue", ...context };
    }
    if (parameter?.definition.kind === "number" && /^\s*(?:export\s+)?(?:point|line|path|curve|arc)\s/.test(code)) {
      return numberFieldCompletionContext(code, pos, pos, parameter);
    }
    if (parameter?.definition.kind === "text") {
      const context = scalarPropertyOrHoleCompletionContext(code, pos, {
        ...emptyValueSpan, start: pos, end: pos
      }, parameter);
      if (context) return context;
    }
    if (parameter) return { kind: "parameter", from: pos, to: pos, parameter };
  }
  if (span) {
    if (span.source === "attr" && span.key === dslIntermediatesAttributeParameterKey) {
      return dslIntermediatesFieldCompletionContext(code, pos, span);
    }
    const parameters = metadata.parameters.filter((parameter) =>
      parameter.source === span.source && parameter.key === span.key
    );
    if (parameters.length !== 1) return null;
    const parameter = parameters[0];
    if (parameter.definition.geometryArrayType) {
      const context = geometryArrayValueCompletionContextAt(
        code,
        pos,
        { start: span.start, end: Math.max(span.end, pos) },
        parameter.definition.geometryArrayType
      );
      if (context) return { kind: "geometryArrayValue", ...context };
    }
    if (parameter.definition.kind === "number") {
      return numberFieldCompletionContext(code, pos, span.start, parameter, authoredGeometry);
    }
    if (parameter.definition.kind === "reference") {
      const property = typedGeometryPropertyCompletionContextAt(code, pos, span, null);
      if (transformation && property && !code.slice(property.from, pos).startsWith("input")) return { kind: "elementParameter", ...property, sigil: false, expectedScalarType: { kind: "number" }, expectedGeometryEndpoint: true };
      const coordinateContext = dslCoordinateLiteralCompletionContext(code, pos, span, parameter);
      if (coordinateContext !== undefined) return coordinateContext;
      // See referenceCompletionSpan's matching comment: an empty value has
      // no typed prefix at `span.start` to replace.
      return { kind: "parameter", from: span.start === span.end ? pos : span.start, to: pos, parameter };
    }
    const scalarContext = scalarPropertyOrHoleCompletionContext(code, pos, span, parameter);
    if (scalarContext) return scalarContext;
    return {
      kind: "parameter",
      ...referenceCompletionSpan(code, pos, span, parameter.definition.kind),
      parameter
    };
  }
  let moduleReferenceStart = pos;
  while (moduleReferenceStart > 0 && isBareDslIdentifierChar(code[moduleReferenceStart - 1])) moduleReferenceStart -= 1;
  if (moduleReferenceStart < pos && code[moduleReferenceStart - 1] !== "@") {
    return { kind: "moduleReference", from: moduleReferenceStart, to: pos };
  }
  return null;
};
