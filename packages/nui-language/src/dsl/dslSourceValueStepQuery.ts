import { targetsRetiredActivityValue } from "./activityGateTransition";
import { extractDeclarationArgumentsFor } from "./dslExtractParser";
import { classifyDslCaretHit, selectDslCaretTarget } from "./dslCaretTarget";
import type { CompiledDslDocument } from "./dslDocument";
import { createModifierAuthoringIndex } from "./dslModifierAuthoringIndex";
import { parseModifierFillOpacityValue, parseModifierWidthValue, resolveModifierValueStep } from "./dslModifierAuthoring";
import {
  physicalSpanForLogicalRange,
  physicalToLogicalOffset,
  type DslPhysicalSegment,
  type SourceRevision,
  type SourceSnapshot
} from "./logicalStatementSourceMap";
import { steppedNumberWithinBounds, choiceAfterStep, resolveDslValueStep, type DslValueStepDirection } from "./dslValueStep";
import {
  resolveTypedValueStep,
  typedValueStepTargetForBinding,
  typedValueStepTargetForStatement
} from "./dslTypedValueStep";
import { authoredNumericLiteralParts, scanDslNumericLiteralMetadata } from "./dslNumericLiteralMetadata";
import type { DslNumericLiteralOptions } from "./dslNumericTypeOptions";
import type { DslSpan, DslStatement } from "./dslTypes";
import { resolveSourceLexicalDeclaration, staticSourceOwnerForStatement } from "./sourceLexicalNamespaceIndex";
import { dslRequiredValueTypeOf, type DslRequiredValueType } from "./dslValueTypes";
import { parseGeometryArrayExpression } from "./geometryArrayExpression";
import {
  isPlaceMirrorNumericAlias, layoutNumericAttrKeys, outputChoiceOptions, placeMirrorAttrKey,
  placeNumericAttrKeys, printNumericAttrKeys, svgNumericAttrKeys
} from "./dslPrintLayoutAttributes";
import { parseRecordConstructorFields, type RecordConstructorFieldSemantic } from "./recordSemanticAnalysis";
import { parseScalarExpression } from "../scalars/expressionParser";
import { tokenizeScalarExpression } from "../scalars/expressionTokenizer";
import { resolveParameterTargetAt } from "./dslParameterSpans";
import {
  commonParameterDefinitionFor, findParameterDefinition, offsetLineSideParameterDefinition, polylineClosedParameterDefinition,
  textAnchorPositionParameterDefinition
} from "../parameters/parameterDefinitions";
import { commonArgSpecs, constructionFor, isGeometryDeclarationCategory } from "./dslConstructions";
import { findNumericExpressionLiteralSpanAt } from "../geometry/numericExpressionLiteralSpan";
import { propertyBindingOccurrenceKey } from "../scalars/propertyBindingCompiler";
import { bindingIdForStableStatementId } from "../scalars/bindingCatalog";

const isNumericCollection = (type: DslRequiredValueType | null | undefined): boolean =>
  type?.kind === "array" && dslRequiredValueTypeOf(type.elementType)?.kind === "number";

export type DslSourceValueStepSemanticSnapshot = {
  sourceRevision: SourceRevision;
  sourceText?: string;
  compiled?: CompiledDslDocument;
};

export type DslSourceValueStepQueryInput = {
  source: SourceSnapshot;
  semantic?: DslSourceValueStepSemanticSnapshot;
  selections: readonly DslSpan[];
  direction: DslValueStepDirection;
};

export type DslSourceValueStepPlan = {
  sourceRevision: SourceRevision;
  edit: { from: number; to: number; expectedText: string; newText: string };
  selection: DslSpan;
};

const semanticSourceText = (semantic: DslSourceValueStepSemanticSnapshot) =>
  semantic.sourceText ?? semantic.compiled?.spans.sourceMap.source;

export const isExactDslSourceSemantic = (
  source: SourceSnapshot,
  semantic: DslSourceValueStepSemanticSnapshot | undefined
): semantic is DslSourceValueStepSemanticSnapshot & { compiled: CompiledDslDocument } => Boolean(
  semantic?.compiled &&
  semantic.sourceRevision === source.sourceRevision &&
  semanticSourceText(semantic) === source.normalizedSource
);

const singleSegment = (segments: readonly DslPhysicalSegment[]): DslPhysicalSegment | null =>
  segments.length === 1 ? segments[0] ?? null : null;

const containsSelection = (range: DslPhysicalSegment, selection: DslSpan, sourceLength: number) =>
  selection.start === selection.end
    ? classifyDslCaretHit(range, selection.start, sourceLength) !== "none"
    : selection.start === range.from && selection.end === range.to;

const statementContainsSelection = (
  segments: readonly DslPhysicalSegment[],
  selection: DslSpan
) => segments.some((segment) =>
  selection.start >= segment.from && selection.end <= segment.to
);

const planFor = (
  source: SourceSnapshot,
  range: DslPhysicalSegment,
  newText: string
): DslSourceValueStepPlan | null => {
  const expectedText = source.normalizedSource.slice(range.from, range.to);
  if (expectedText === newText) return null;
  return {
    sourceRevision: source.sourceRevision,
    edit: { ...range, expectedText, newText },
    selection: { start: range.from, end: range.from + newText.length }
  };
};

const logicalSelectionFor = (
  compiled: CompiledDslDocument,
  statement: DslStatement,
  selection: DslSpan
): DslSpan | null => {
  const logical = compiled.spans.logicalStatementByRangeFrom.get(statement.documentRange.from);
  if (!logical) return null;
  const start = physicalToLogicalOffset(compiled.spans.sourceMap, logical, selection.start);
  const end = physicalToLogicalOffset(compiled.spans.sourceMap, logical, selection.end);
  return start === null || end === null ? null : { start, end };
};

const physicalEditRange = (
  compiled: CompiledDslDocument,
  statement: DslStatement,
  span: DslSpan
): DslPhysicalSegment | null => {
  const logical = compiled.spans.logicalStatementByRangeFrom.get(statement.documentRange.from);
  if (!logical) return null;
  const physical = physicalSpanForLogicalRange(compiled.spans.sourceMap, logical, span);
  return physical ? singleSegment(physical.segments) : null;
};

const typedPlan = (
  source: SourceSnapshot,
  compiled: CompiledDslDocument,
  statement: DslStatement,
  statementIndex: number,
  selection: DslSpan,
  direction: DslValueStepDirection
): DslSourceValueStepPlan | null => {
  if (statement.kind !== "typedDeclaration" && statement.kind !== "next") return null;
  const valueSpan = statement.kind === "typedDeclaration"
    ? statement.payloadSpans.initializer
    : statement.expressionSpan;
  if (!valueSpan) return null;
  const logicalSelection = logicalSelectionFor(compiled, statement, selection);
  if (!logicalSelection) return null;
  const target = statement.kind === "typedDeclaration"
    ? typedValueStepTargetForStatement(compiled, statementIndex)
    : (() => {
        const namespace = compiled.sourceLexicalNamespace;
        const declaration = namespace
          ? resolveSourceLexicalDeclaration(namespace, statementIndex, statement.name)
          : null;
        if (!declaration || declaration.kind !== "resolved" || declaration.declaration.kind !== "carry") return null;
        return typedValueStepTargetForBinding(compiled, bindingIdForStableStatementId(declaration.declaration.statementId));
      })();
  if (!target) return null;
  const logical = compiled.spans.logicalStatementByRangeFrom.get(statement.documentRange.from);
  if (!logical) return null;
  const value = logical.logicalText.slice(valueSpan.start, valueSpan.end);
  const change = resolveTypedValueStep(
    value,
    target.declaredType,
    { from: valueSpan.start, to: valueSpan.end },
    logicalSelection,
    direction
  );
  if (!change) return null;
  const range = physicalEditRange(compiled, statement, { start: change.from, end: change.to });
  return range ? planFor(source, range, change.insert) : null;
};

const elementPlan = (
  source: SourceSnapshot,
  compiled: CompiledDslDocument,
  statement: DslStatement,
  statementIndex: number,
  selection: DslSpan,
  direction: DslValueStepDirection
): DslSourceValueStepPlan | null => {
  if (statement.kind !== "element") return null;
  const element = compiled.sourceElementsByStatementIndex.get(statementIndex);
  if (!element) return null;
  const logical = compiled.spans.logicalStatementByRangeFrom.get(statement.documentRange.from);
  const logicalSelection = logicalSelectionFor(compiled, statement, selection);
  if (!logical || !logicalSelection) return null;
  const change = resolveDslValueStep(logical.logicalText, element, logicalSelection, direction);
  if (!change) return null;
  const range = physicalEditRange(compiled, statement, { start: change.from, end: change.to });
  return range ? planFor(source, range, change.insert) : null;
};

/** Exact-current host-neutral Source Value Step query. It never mutates source. */
export const queryDslSourceValueStep = ({
  source,
  semantic,
  selections,
  direction
}: DslSourceValueStepQueryInput): DslSourceValueStepPlan | null => {
  if (!isExactDslSourceSemantic(source, semantic) || selections.length !== 1) return null;
  const selection = selections[0]!;
  if (
    selection.start < 0 || selection.end < selection.start ||
    selection.end > source.normalizedSource.length
  ) return null;
  const compiled = semantic.compiled;

  if (compiled.namespaceTransition && compiled.statements.some(statement =>
    statementContainsSelection(statement.physicalSpan.segments, selection) && targetsRetiredActivityValue(statement, selection)
  )) return null;
  const modifierIndex = createModifierAuthoringIndex(compiled);
  for (const property of modifierIndex.properties) {
    for (const token of property.tokens) {
      if (!containsSelection(token.range, selection, source.normalizedSource.length)) continue;
      const value = source.normalizedSource.slice(token.range.from, token.range.to);
      const change = resolveModifierValueStep(property.key, token.kind, value, direction);
      return change ? planFor(source, token.range, change.insert) : null;
    }
  }

  for (const [statementIndex, statement] of compiled.statements.entries()) {
    if (!statementContainsSelection(statement.physicalSpan.segments, selection)) continue;
    return typedPlan(source, compiled, statement, statementIndex, selection, direction) ??
      elementPlan(source, compiled, statement, statementIndex, selection, direction);
  }
  return null;
};

const authoredDrawableModuleScope = (compiled: CompiledDslDocument, statement: DslStatement, index: number) => {
  if (compiled.namespaceTransition && compiled.sourceLexicalNamespace) {
    const owner = staticSourceOwnerForStatement(compiled.sourceLexicalNamespace, index);
    if (owner?.boundary.kind !== "module" || owner.boundary.openingStatementIndex === null) return null;
    return { moduleIndex: owner.boundary.openingStatementIndex, groupDepth: owner.scopes.length };
  }
  let groupDepth = 0;
  for (let enclosing = statement.enclosing, child = index; enclosing;) {
    if (enclosing.branch !== "then" || enclosing.statementIndex >= child) return null;
    const parent = compiled.statements[enclosing.statementIndex];
    if (parent?.kind === "moduleDefinition") return { moduleIndex: enclosing.statementIndex, groupDepth };
    if (parent?.kind !== "group") return null;
    groupDepth++;
    child = enclosing.statementIndex;
    enclosing = parent.enclosing;
  }
  return null;
};

const isSupportedExtractAuthoringScope = (
  compiled: CompiledDslDocument, statement: Extract<DslStatement, { kind: "extract" }>
): boolean => {
  if (compiled.namespaceTransition && compiled.sourceLexicalNamespace) {
    return staticSourceOwnerForStatement(compiled.sourceLexicalNamespace, compiled.statements.indexOf(statement)) !== null;
  }
  const edge = statement.enclosing;
  if (!edge) return true;
  if (edge.branch !== "then") return false;
  const parent = compiled.statements[edge.statementIndex];
  if (parent?.kind === "moduleDefinition" || parent?.kind === "example") return !parent.enclosing;
  const ownerEdge = parent?.kind === "group" ? parent.enclosing : undefined;
  const owner = ownerEdge?.branch === "then" ? compiled.statements[ownerEdge.statementIndex] : undefined;
  return owner?.kind === "moduleDefinition" && !owner.enclosing;
};

type SourceValueStepStatement = { statement: DslStatement; index: number };
const authoredSourceValueStepStatement = (matches: readonly SourceValueStepStatement[]): SourceValueStepStatement | undefined => {
  if (matches.length === 1) return matches[0];
  const heads = matches.filter(item => item.statement.kind === "extract");
  if (heads.length !== 1) return undefined;
  const head = heads[0]!;
  const authored = head.statement;
  if (authored.kind !== "extract") return undefined;
  // Every generated part repeats the head's physical span. Only collapse
  // matches whose canonical part links resolve back to this exact head.
  const partIndexes = new Set<number>();
  for (const candidate of matches) {
    if (candidate === head) continue;
    const member = candidate.statement;
    if (member.kind !== "element" || member.extractPart?.declarationIndex !== head.index ||
        member.extractPart.declaration !== authored.declaration || member.enclosing?.statementIndex !== head.index ||
        member.enclosing.branch !== "then" || partIndexes.has(member.extractPart.partIndex) ||
        authored.parts[member.extractPart.partIndex]?.name !== member.name) return undefined;
    partIndexes.add(member.extractPart.partIndex);
  }
  return head;
};

/** Source command intent, distinct from the legacy custom-edit query. A
 * correctly classified no-op must never authorize the editor's native step. */
export type DslSourceValueStepIntent =
  | { kind: "edit"; plan: DslSourceValueStepPlan }
  | { kind: "native"; sourceRevision: SourceRevision; range: DslPhysicalSegment }
  | { kind: "noop" }
  | { kind: "none"; needsGraph?: true };

export const queryDslSourceValueStepIntent = (
  input: DslSourceValueStepQueryInput
): DslSourceValueStepIntent => {
  const { source, semantic, selections, direction } = input;
  if (!isExactDslSourceSemantic(source, semantic) || selections.length !== 1) return { kind: "none" };
  const selection = selections[0]!;
  const { compiled } = semantic;
  if (compiled.spans.sourceMap.source !== source.normalizedSource ||
      compiled.spans.sourceMap.sourceRevision !== source.sourceRevision) return { kind: "none" };
  const matches = compiled.statements.flatMap((statement, index) =>
    statementContainsSelection(statement.physicalSpan.segments, selection) ? [{ statement, index }] : []
  );
  if (compiled.namespaceTransition && matches.some(({ statement }) => targetsRetiredActivityValue(statement, selection))) {
    return { kind: "noop" };
  }
  const target = authoredSourceValueStepStatement(matches);
  if (!target) return { kind: "none" };
  const { index, statement } = target;
  const logical = compiled.spans.logicalStatementByRangeFrom.get(statement.documentRange.from);
  const caret = logicalSelectionFor(compiled, statement, selection);
  if (!logical || !caret) return { kind: "none" };

  const inSpan = (span: DslSpan) => caret.start === caret.end
    ? classifyDslCaretHit({ from: span.start, to: span.end }, caret.start, logical.logicalText.length) !== "none"
    : caret.start >= span.start && caret.end <= span.end;
  type NumericTarget = { range: DslPhysicalSegment; options: DslNumericLiteralOptions | null };
  const numericAt = (
    span: DslSpan,
    syntax: "geometry" | "scalar" | "collection" | "output" = "geometry"
  ): NumericTarget | null => {
    if (!inSpan(span)) return null;
    const expression = logical.logicalText.slice(span.start, span.end);
    const authoredRoles = (compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis)?.stagedRootScalarReferenceRoles;
    // The exact compiler and the literal query must use the same lexer.
    // In a geometry expression, a # property has no legacy numeric token
    // form; prove ordinary adjacent literals with the bounded scalar parse.
    const scalarPlain = syntax === "scalar" || syntax === "collection" ||
      (syntax === "geometry" && authoredRoles && expression.includes("#"));
    const selectionInExpression = { start: caret.start - span.start, end: caret.end - span.start };
    const collapsed = selectionInExpression.start === selectionInExpression.end;
    const selectsValue = (literal: DslSpan) => collapsed
      ? classifyDslCaretHit({ from: literal.start, to: literal.end }, selectionInExpression.start, expression.length) !== "none"
      : selectionInExpression.start === literal.start && selectionInExpression.end === literal.end;
    if (syntax === "output") {
      // The production Output compiler admits this whole-value fast path,
      // including exponents and a trailing dot, outside the expression lexer.
      const trimmed = expression.trim();
      const parts = authoredNumericLiteralParts(trimmed);
      if (parts && Number.isFinite(Number(parts.raw))) {
        const start = expression.indexOf(trimmed);
        const literal = { start, end: start + parts.raw.length };
        if (!selectsValue(literal) || (collapsed && parts.metadata && selectionInExpression.start === literal.end)) return null;
        const range = physicalEditRange(compiled, statement, { start: span.start + literal.start, end: span.start + literal.end });
        return range ? { range, options: parts.metadata?.options ?? null } : null;
      }
    }
    const needsLexicalProof = scalarPlain || (expression.includes("(") && expression.includes(":")) ||
      expression.includes('"') || expression.includes("'");
    const lexical = needsLexicalProof ? tokenizeScalarExpression(expression, { start: 0, end: expression.length },
      { rolePostfix: authoredRoles }) : null;
    if (lexical?.error) return null;
    const tokens = lexical?.tokens ?? [];
    // The scalar lexer retains literals in indexed and typed operands that
    // the geometry lexer cannot see. Plain literals in this route additionally
    // require the bounded scalar expression to parse; a valid authored suffix
    // is carried only by its owning number token.
    const authored = tokens.flatMap((token, tokenIndex) => {
      if (token.kind !== "literal" || token.literal.kind !== "number" ||
          !/^[.0-9]/.test(token.literal.raw) || (!token.numericMetadata && !scalarPlain)) return [];
      const sign = tokens[tokenIndex - 1];
      const previous = tokens[tokenIndex - 2];
      const unarySign = sign?.kind === "operator" && (sign.value === "+" || sign.value === "-") &&
        sign.span.end === token.literal.span.start && (!previous ||
          ["operator", "leftParen", "leftBracket", "leftBrace", "comma", "colon", "arrow"].includes(previous.kind));
      const literal = { start: unarySign ? sign.span.start : token.literal.span.start, end: token.literal.span.end };
      if (!selectsValue(literal) || (collapsed && token.numericMetadata && selectionInExpression.start === literal.end)) return [];
      if (!token.numericMetadata) {
        // Collections have their own production grammar (including literal
        // lists and value-for). A scalar parser alone cannot prove them.
        const parsed = syntax === "collection" ? parseGeometryArrayExpression(expression, undefined, authoredRoles) : null;
        if (parsed ? !parsed.expression || parsed.diagnostics.length > 0
          : !parseScalarExpression(expression, { start: 0, end: expression.length }, { rolePostfix: authoredRoles }).ast) return [];
      }
      return [{ literal, options: token.numericMetadata?.options ?? null }];
    });
    const selectedAuthored = collapsed
      ? selectDslCaretTarget(authored.map(item => ({ ...item, span: { from: item.literal.start, to: item.literal.end } })),
        selectionInExpression.start, expression.length)
      : authored.length === 1 ? authored[0] : undefined;
    if (authored.length && !selectedAuthored) return null;
    const literal = selectedAuthored?.literal ?? findNumericExpressionLiteralSpanAt(expression, selectionInExpression);
    if (!literal || (!selectedAuthored && lexical?.tokens.some(token => token.kind === "literal" &&
        (token.literal.kind === "string" && literal.start < token.literal.span.end && literal.end > token.literal.span.start ||
          token.numericMetadata && literal.end === token.numericMetadata.span.start)))) return null;
    const range = physicalEditRange(compiled, statement, {
      start: span.start + literal.start, end: span.start + literal.end
    });
    return range ? { range, options: selectedAuthored?.options ?? null } : null;
  };
  const hasStatementError = () => compiled.diagnostics.some(diagnostic =>
    diagnostic.severity === "error" && (
      diagnostic.physicalSpan?.segments.some(segment =>
        segment.from < statement.documentRange.to && segment.to > statement.documentRange.from
      ) ?? (diagnostic.line >= statement.documentRange.startLine && diagnostic.line <= statement.documentRange.endLine)
    )
  );
  const custom = (plan: DslSourceValueStepPlan | null): DslSourceValueStepIntent =>
    plan ? { kind: "edit", plan } : { kind: "noop" };
  const numericIntent = (target: NumericTarget | null, accepts: (value: string) => boolean = () => true): DslSourceValueStepIntent => {
    if (!target || hasStatementError()) return { kind: "none" };
    const { range, options } = target;
    if (!options) return { kind: "native", sourceRevision: source.sourceRevision, range };
    const current = source.normalizedSource.slice(range.from, range.to);
    const next = steppedNumberWithinBounds(current, options.step ?? 1, direction, options.min, options.max);
    return custom(next !== null && next !== current && accepts(next) ? planFor(source, range, next) : null);
  };
  const nativeAt = (span: DslSpan): DslSourceValueStepIntent => numericIntent(numericAt(span));

  const finiteAt = (span: DslSpan, options: readonly string[], prefix = ""): DslSourceValueStepIntent => {
    const raw = logical.logicalText.slice(span.start, span.end);
    const token = raw.trim();
    const tokenStart = span.start + raw.indexOf(token);
    const range = physicalEditRange(compiled, statement, { start: tokenStart, end: tokenStart + token.length });
    if (!range || !containsSelection(range, selection, source.normalizedSource.length) || hasStatementError() ||
        !token.startsWith(prefix) || !options.includes(token.slice(prefix.length))) return { kind: "noop" };
    const next = choiceAfterStep(token.slice(prefix.length), options, direction);
    return custom(next === null || prefix + next === token ? null : planFor(source, range, prefix + next));
  };

  // Layer visibility is Source-owned here. Canvas view switches do not
  // enter this command, nor do scoped declarations or public configuration.
  if (statement.kind === "layerDeclaration") {
    const span = statement.payloadSpans.visible;
    if (!span || !inSpan(span)) return { kind: "none" };
    const form = statement.configuration?.kind;
    if (statement.enclosing || !statement.name ||
        (form !== undefined && form !== "default" && form !== "name") ||
        statement.attrs.length !== 1 || statement.attrs[0]?.key !== "visible" ||
        statement.attrs[0]?.valueStart !== span.start || statement.attrs[0]?.valueEnd !== span.end) return { kind: "noop" };
    const value = logical.logicalText.slice(span.start, span.end);
    if ((value !== "true" && value !== "false") || hasStatementError()) return { kind: "noop" };
    const context = compiled.moduleRuntimeContext;
    if (!context && compiled.statements.some(item => item.kind === "import")) return { kind: "none", needsGraph: true };
    const statementId = compiled.statementMap?.statementIdByStatementIndex?.get(index);
    if (!statementId) return { kind: "noop" };
    if (context) {
      const root = context.documentFor(context.rootDocumentId);
      if (!context.valid || !context.graph.valid || context.analysis.graph !== context.graph ||
          !root || root.source !== context.graph.rootSource || root.source.kind !== "root-current" ||
          root.source.normalizedSource !== source.normalizedSource || root.source.sourceRevision !== source.sourceRevision ||
          root.statements[index] !== statement || root.statementIdByStatementIndex.get(index) !== statementId) return { kind: "noop" };
    }
    return finiteAt(span, ["false", "true"]);
  }

  if (statement.kind === "extract") {
    const schema = extractDeclarationArgumentsFor(statement.declaration);
    const hits = statement.attrs.filter(attribute => schema.some(argument =>
      argument.name === attribute.key && "type" in argument && argument.type === "boolean") &&
      inSpan({ start: attribute.valueStart, end: attribute.valueEnd }));
    if (!hits.length) return { kind: "none" };
    const option = hits[0]!;
    if (hits.length !== 1 || statement.attrs.filter(attribute => attribute.key === option.key).length !== 1 ||
        compiled.diagnostics.some(diagnostic => diagnostic.severity === "error" &&
          (diagnostic.statementIndex === index || (diagnostic.physicalSpan?.segments.length === 0 &&
            diagnostic.line >= statement.documentRange.startLine && diagnostic.line <= statement.documentRange.endLine)))) return { kind: "noop" };
    const span = { start: option.valueStart, end: option.valueEnd };
    const raw = logical.logicalText.slice(span.start, span.end);
    if (raw !== "true" && raw !== "false") return { kind: "noop" };
    // Use the authored head identity, not any of its generated members.
    if (!isSupportedExtractAuthoringScope(compiled, statement)) return { kind: "noop" };
    const context = compiled.moduleRuntimeContext;
    if (!context && compiled.statements.some(item => item.kind === "import")) return { kind: "none", needsGraph: true };
    const statementId = compiled.statementMap?.statementIdByStatementIndex?.get(index);
    const declarations = compiled.sourceLexicalNamespace?.allDeclarations.filter(item =>
      item.statementIndex === index && item.kind === "extract" && item.statementId === statementId);
    if (!statementId || declarations?.length !== 1 || declarations[0]?.statement !== statement) {
      return { kind: "noop" };
    }
    if (context) {
      const root = context.documentFor(context.rootDocumentId);
      if (!context.valid || !context.graph.valid || context.analysis.graph !== context.graph ||
          !root || root.source !== context.graph.rootSource || root.source.kind !== "root-current" ||
          root.source.sourceRevision !== source.sourceRevision || root.source.normalizedSource !== source.normalizedSource ||
          root.statements[index] !== statement || root.statementIdByStatementIndex.get(index) !== statementId) return { kind: "noop" };
    }
    return finiteAt(span, ["false", "true"]);
  }

  if (statement.kind === "print" || statement.kind === "place") {
    const kind = statement.kind;
    const authored = statement.attrs.flatMap(attr => {
      const span = { start: attr.valueStart, end: attr.valueEnd };
      const choices = outputChoiceOptions(kind, attr.key);
      return choices && inSpan(span) ? [{ span, choices, key: attr.key }] : [];
    });
    if (authored.length === 1) {
      const { span, choices, key } = authored[0]!;
      const isLegacyNumericMirror = kind === "place" && key === placeMirrorAttrKey &&
        isPlaceMirrorNumericAlias(logical.logicalText.slice(span.start, span.end).trim());
      // Leave the legacy numeric spelling to the original range and
      // diagnostic checks below rather than treating it as a choice.
      if (!isLegacyNumericMirror) return finiteAt(span, choices);
    }
    if (authored.length > 1) return { kind: "noop" };
  }

  const typedFiniteAt = (span: DslSpan, type: Parameters<typeof dslRequiredValueTypeOf>[0]): DslSourceValueStepIntent | null => {
    const required = dslRequiredValueTypeOf(type);
    if (required?.kind === "choice") return finiteAt(span, required.options, "@");
    if (required?.kind === "boolean") return finiteAt(span, ["false", "true"]);
    return null;
  };

  if (statement.kind === "moduleDefinition") {
    const defaults = statement.parameters.filter(parameter => parameter.defaultSpan && inSpan(parameter.defaultSpan));
    if (defaults.length !== 1) return { kind: "none" };
    const parameter = defaults[0]!;
    const numeric = numericAt(parameter.defaultSpan!, isNumericCollection(dslRequiredValueTypeOf(parameter.valueType)) ? "collection" : "scalar");
    if (numeric && dslRequiredValueTypeOf(parameter.valueType)?.kind !== "record") return numericIntent(numeric);
    return typedFiniteAt(parameter.defaultSpan!, parameter.valueType) ?? { kind: "none" };
  }

  if (statement.kind === "typedDeclaration" && dslRequiredValueTypeOf(statement.valueType)?.kind === "number") {
    const span = statement.payloadSpans.initializer;
    if (!span || !inSpan(span)) return { kind: "none" };
    return numericIntent(numericAt(span, "scalar"));
  }

  if (statement.kind === "typedDeclaration" && statement.payloadSpans.initializer) {
    const span = statement.payloadSpans.initializer;
    if (inSpan(span)) {
      const declared = dslRequiredValueTypeOf(statement.valueType);
      if (declared?.kind === "boolean" || declared?.kind === "choice") {
        const numeric = numericAt(span, "scalar");
        if (numeric) return numericIntent(numeric);
      }
      const finite = typedFiniteAt(span, statement.valueType);
      if (finite) return finite;
    }
  }

  if (statement.kind === "typedDeclaration" && statement.payloadSpans.initializer &&
      dslRequiredValueTypeOf(statement.valueType)?.kind !== "record") {
    const declared = dslRequiredValueTypeOf(statement.valueType);
    const numericMembers = isNumericCollection(declared);
    const numeric = numericAt(statement.payloadSpans.initializer, numericMembers ? "collection" : "geometry");
    if (numeric && (numeric.options || numericMembers)) return numericIntent(numeric);
  }

  if (statement.kind === "typedDeclaration" && dslRequiredValueTypeOf(statement.valueType)?.kind === "record") {
    const initializer = statement.payloadSpans.initializer;
    if (!initializer || !inSpan(initializer)) return { kind: "none" };
    const records = compiled.sourceLexicalNamespace?.recordSemanticAnalysis;
    const record = records?.valuesByStatementIndex.get(index);
    if (!record?.typeIdentity) return { kind: "none", needsGraph: true };
    const ctor = record.constructor;
    if (!ctor?.targetTypeIdentity) return { kind: "none" };
    let recordIdentity = ctor.targetTypeIdentity;
    let fields: readonly RecordConstructorFieldSemantic[] = ctor.fields;
    // Follow the selected constructor field using the canonical nominal
    // field identity and the existing named-field parser, not digit scanning.
    for (;;) {
      const matching = fields.filter(field => inSpan(field.valueSpan));
      if (matching.length !== 1) return { kind: "none" };
      const selected = matching[0]!;
      if (selected.field.recordStatementId !== recordIdentity) return { kind: "none" };
      const definition = records?.definitionsByStatementId.get(recordIdentity);
      const field = definition?.fields.find(field => field.fieldIndex === selected.field.fieldIndex);
      if (!field) return { kind: "none", needsGraph: true };
      // An omitted default has no authored value in this constructor.
      if (selected.defaultOrigin) return { kind: "none" };
      const requiredType = dslRequiredValueTypeOf(field.type);
      const numericMembers = isNumericCollection(requiredType);
      const numeric = requiredType?.kind === "record" ? null : numericAt(selected.valueSpan, numericMembers ? "collection" : "scalar");
      if (numeric && (numeric.options || requiredType?.kind === "boolean" || requiredType?.kind === "choice")) return numericIntent(numeric);
      if (requiredType?.kind === "number" || numericMembers) {
        return numericIntent(numeric);
      }
      const finite = typedFiniteAt(selected.valueSpan, field.type);
      if (finite) return finite;
      if (requiredType?.kind !== "record") return { kind: "none" };
      if (!requiredType.identity) return requiredType.name.includes("::")
        ? { kind: "none", needsGraph: true }
        : { kind: "none" };
      const nested = records?.definitionsByStatementId.get(requiredType.identity);
      if (!nested) return { kind: "none", needsGraph: true };
      const parsed = parseRecordConstructorFields({
        initializer: selected.value, initializerSpan: selected.valueSpan, definition: nested
      });
      if (!parsed || parsed.issues.length || parsed.name.split("::").at(-1) !== nested.name) return { kind: "none" };
      recordIdentity = nested.statementId;
      fields = parsed.fields;
    }
  }

  if (statement.kind === "next") {
    const namespace = compiled.sourceLexicalNamespace;
    const resolved = namespace ? resolveSourceLexicalDeclaration(namespace, index, statement.name) : null;
    if (!resolved || resolved.kind !== "resolved" || resolved.declaration.kind !== "carry") return { kind: "none" };
    const owner = resolved.declaration.statement;
    const carry = owner.kind === "element" ? owner.forCarries?.find(candidate => candidate.name === resolved.declaration.name) : null;
    if (!carry || dslRequiredValueTypeOf(carry.valueType)?.kind !== "number") {
      return custom(typedPlan(source, compiled, statement, index, selection, direction));
    }
    return nativeAt(statement.expressionSpan);
  }

  if (statement.kind === "modifierProperty") {
    const property = statement.property;
    const token = property.authoringTokens?.find(token => inSpan(token.span));
    if (!token || token.kind === "fixedColor" || token.kind === "unit") return { kind: "none" };
    if (token.kind === "width" || property.key === "fillOpacity") {
      const suffixStart = token.span.end + (token.kind === "width" ? 2 : 0);
      const metadata = scanDslNumericLiteralMetadata(logical.logicalText, suffixStart, property.valueSpan.end);
      if (metadata?.kind === "invalid") return { kind: "noop" };
      const range = physicalEditRange(compiled, statement, token.span);
      const accepts = (value: string) => !("message" in (token.kind === "width"
        ? parseModifierWidthValue(value + "px") : parseModifierFillOpacityValue(value)));
      return range && containsSelection(range, selection, source.normalizedSource.length)
        ? numericIntent({ range, options: metadata?.metadata.options ?? null }, accepts) : { kind: "none" };
    }
    return custom(hasStatementError() ? null : queryDslSourceValueStep(input));
  }

  if (statement.kind === "moduleInstance") {
    const options = statement.options.filter(option => inSpan(option.valueSpan));
    const authored = statement.arguments.filter(argument => inSpan(argument.valueSpan));
    if (!options.length && authored.length !== 1) return { kind: "none" };
    const option = options[0];
    let optionSpan: DslSpan | undefined;
    if (option) {
      if (options.length !== 1 || authored.length || (option.name !== "enabled" && option.name !== "visible")) {
        return { kind: "noop" };
      }
      // Own options are not callee arguments. Only an authored bare literal
      // can be stepped; never turn a reference or an unquoted parser value
      // into a literal edit or a native fallback.
      const span = option.rawValueSpan ?? option.valueSpan;
      const raw = logical.logicalText.slice(span.start, span.end);
      const token = raw.trim();
      if (token !== "true" && token !== "false") return { kind: "noop" };
      const start = span.start + raw.indexOf(token);
      optionSpan = { start, end: start + token.length };
      const range = physicalEditRange(compiled, statement, optionSpan);
      if (!range || !containsSelection(range, selection, source.normalizedSource.length)) return { kind: "noop" };
    }
    const instance = compiled.moduleSemanticAnalysis?.instances.find(instance => instance.statementIndex === index);
    if (!instance?.callee || instance.calleeResolution !== "resolved") return { kind: "none", needsGraph: true };
    if (optionSpan) {
      // A missing sibling value has no physical segments. Scope the line
      // fallback to this invocation, so other commands and statements keep
      // their existing diagnostic behavior.
      if (compiled.diagnostics.some(diagnostic => diagnostic.severity === "error" &&
          diagnostic.physicalSpan?.segments.length === 0 &&
          diagnostic.line >= statement.documentRange.startLine &&
          diagnostic.line <= statement.documentRange.endLine)) {
        return { kind: "noop" };
      }
      return finiteAt(optionSpan, ["false", "true"]);
    }
    const definition = instance.callee.definition ??
      compiled.moduleRuntimeContext?.definitionFor(instance.callee.definitionIdentity) ??
      (!instance.callee.definitionDocumentId ||
        instance.callee.definitionDocumentId === compiled.moduleSemanticAnalysis?.documentId
        ? compiled.moduleSemanticAnalysis?.definitionsByStatementId.get(instance.callee.definitionStatementId)
        : undefined);
    const binding = instance.parameterBindings.find(binding => binding.argumentSpan?.start === authored[0]!.valueSpan.start &&
      binding.argumentSpan.end === authored[0]!.valueSpan.end);
    const parameter = binding && definition?.parameters[binding.parameterIndex];
    if (!definition) return { kind: "none", needsGraph: true };
    if (!parameter) return { kind: "none" };
    const requiredType = dslRequiredValueTypeOf(parameter.valueType);
    const { valueSpan } = authored[0]!;
    const numericMembers = isNumericCollection(requiredType);
    const numeric = requiredType?.kind === "record" ? null : numericAt(valueSpan, numericMembers ? "collection" : "scalar");
    if (numeric && (numeric.options || requiredType?.kind === "boolean" || requiredType?.kind === "choice")) return numericIntent(numeric);
    const finite = typedFiniteAt(valueSpan, parameter.valueType);
    if (finite) return finite;
    if (requiredType?.kind !== "number" && !numericMembers) return { kind: "none" };
    return numericIntent(numeric);
  }

  if (statement.kind === "element") {
    const textTemplate = compiled.textTemplates?.get(propertyBindingOccurrenceKey(index, "text"));
    const matchingHole = textTemplate?.segments.find(segment => segment.kind === "hole" && inSpan(segment.contentSpan));
    if (matchingHole?.kind === "hole") {
      return numericIntent(numericAt(matchingHole.contentSpan, "scalar"));
    }
    const carries = statement.forCarries?.filter(carry => inSpan(carry.initializerSpan));
    if (carries?.length === 1 && dslRequiredValueTypeOf(carries[0]!.valueType)?.kind === "number") {
      return nativeAt(carries[0]!.initializerSpan);
    }
    if (statement.forCarries?.some(carry => inSpan(carry.typeSpan))) return { kind: "none" };
    const element = compiled.sourceElementsByStatementIndex.get(index);
    const target = element ? resolveParameterTargetAt(logical.logicalText, element, caret) : null;
    if (target && element) {
      const definition = findParameterDefinition(element, target.parameterKey);
      if (definition && definition.kind !== "number") return custom(hasStatementError() ? null :
        elementPlan(source, compiled, statement, index, selection, direction));
      return nativeAt(target);
    }

    // A Module's authored drawable is not an entry in the runtime-backed
    // Source element map. Prove finite literals in the current authored body,
    // without substituting an occurrence from a Module instance.
    if (!element && !statement.extractPart && isGeometryDeclarationCategory(statement.category) && statement.type) {
      const moduleScope = authoredDrawableModuleScope(compiled, statement, index);
      const spec = constructionFor(statement.category, statement.construction);
      if (moduleScope && spec?.elementType === statement.type) {
        const { moduleIndex, groupDepth } = moduleScope;
        const options = statement.attrs.flatMap(attribute => {
          const span = { start: attribute.valueStart, end: attribute.valueEnd };
          if (!inSpan(span)) return [];
          const argument = [...spec.args, ...commonArgSpecs].find(arg => arg.arg === attribute.key);
          if (!argument || argument.special) return [];
          const key = argument.parameterKey ?? argument.arg;
          const token = logical.logicalText.slice(span.start, span.end);
          // Leave number tokens inside a gate expression to existing numeric Step.
          const booleanDefinition = spec.elementType === "polyline" && key === polylineClosedParameterDefinition.key
            ? polylineClosedParameterDefinition
            : key === "enabled" || key === "visible" ? commonParameterDefinitionFor(key) : undefined;
          if (booleanDefinition?.kind === "boolean" && (token === "false" || token === "true")) {
            return [{ attribute, choices: ["false", "true"] as readonly string[], prefix: "" }];
          }

          const anchorChoices: readonly string[] = textAnchorPositionParameterDefinition.choiceOptions;
          if (spec.elementType === "text" && spec.construction === "label" &&
              key === textAnchorPositionParameterDefinition.key && token.startsWith("@") &&
              anchorChoices.includes(token.slice(1))) {
            return [{ attribute, choices: anchorChoices, prefix: "@" }];
          }

          // Legacy public admission remains bounded until cutover. The
          // internal mode uses the same exact Module owner at any static lexical depth.
          const definition = offsetLineSideParameterDefinition;
          const choices: readonly string[] = definition.choiceOptions;
          return spec.elementType === "offsetLine" && statement.name && (compiled.namespaceTransition || groupDepth <= 2) &&
            key === definition.key && token.startsWith("@") && choices.includes(token.slice(1))
            ? [{ attribute, choices, prefix: "@" }]
            : [];
        });
        const target = options[0];
        if (target) {
          const option = target.attribute;
          const span = { start: option.valueStart, end: option.valueEnd };
          const range = physicalEditRange(compiled, statement, span);
          if (options.length !== 1 || statement.attrs.filter(attr => attr.key === option.key).length !== 1 ||
              !range || !containsSelection(range, selection, source.normalizedSource.length)) return { kind: "noop" };
          const context = compiled.moduleRuntimeContext;
          if (!context && compiled.statements.some(item => item.kind === "import")) return { kind: "none", needsGraph: true };
          const ids = compiled.statementMap?.statementIdByStatementIndex;
          const statementId = ids?.get(index);
          const moduleId = ids?.get(moduleIndex);
          if (!statementId || !moduleId) return { kind: "noop" };
          const analysis = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
          const owner = analysis?.definitionsByStatementId.get(moduleId);
          const body = owner?.bodyStatements.filter(item => item.statementId === statementId);
          if (!owner || owner.statementIndex !== moduleIndex || body?.length !== 1 ||
              body[0]?.statementIndex !== index || body[0].statementKind !== "element") return { kind: "noop" };
          if (context) {
            const root = context.documentFor(context.rootDocumentId);
            if (!context.valid || !context.graph.valid || context.analysis.graph !== context.graph ||
                !root || root.source !== context.graph.rootSource || root.source.kind !== "root-current" ||
                root.source.sourceRevision !== source.sourceRevision || root.source.normalizedSource !== source.normalizedSource ||
                root.statements[index] !== statement || root.statementIdByStatementIndex.get(index) !== statementId ||
                root.statementIdByStatementIndex.get(moduleIndex) !== moduleId ||
                owner.identity?.documentId !== root.documentId || body[0].identity?.documentId !== root.documentId) return { kind: "noop" };
          }
          return finiteAt(span, target.choices, target.prefix);
        }
      }
    }
  }

  if (statement.kind === "layout" || statement.kind === "print" || statement.kind === "svg" ||
      statement.kind === "place" || statement.kind === "element") {
    const outputKeys = statement.kind === "layout" ? layoutNumericAttrKeys
      : statement.kind === "place" ? placeNumericAttrKeys
      : statement.kind === "print" ? printNumericAttrKeys
      : statement.kind === "svg" ? svgNumericAttrKeys : [];
    const decimalAttr = statement.attrs.filter(attr =>
      outputKeys.includes(attr.key) && inSpan({ start: attr.valueStart, end: attr.valueEnd }));
    if (decimalAttr.length === 1) {
      const attr = decimalAttr[0]!;
      return numericIntent(numericAt({ start: attr.valueStart, end: attr.valueEnd }, "output"));
    }
    const regions = [
      ...Object.values(statement.payloadSpans),
      ...statement.attrs.map(attr => ({ start: attr.valueStart, end: attr.valueEnd })),
      ...(statement.kind === "element" && statement.forSourceSpan ? [statement.forSourceSpan] : [])
    ];
    const numeric = regions.map(span => numericAt(span)).filter((target): target is NumericTarget => target !== null);
    const unique = [...new Map(numeric.map(target => [`${target.range.from}:${target.range.to}`, target])).values()];
    if (unique.length === 1) return numericIntent(unique[0]!);
  }
  return { kind: "none" };
};
