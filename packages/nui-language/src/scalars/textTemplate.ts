import { loopMemberReferencesForAst } from "../dsl/moduleSemanticAnalysis";
import { TEXT_TEMPLATE_INTERPOLATION_TYPES } from "./textTemplateTypes";
import {
  hasGeometryBuiltinCall, resolveBuiltinGeometryArguments,
  type ResolveBuiltinGeometryArgumentsInput
} from "./builtinGeometryArgumentResolution";
// Parses the canonical `label(text: ...)` raw string value into a
// TextTemplateAst that evaluation, dependency analysis, completion, and source
// span consumers can all use without re-parsing, re-resolving, || re-scanning
// raw source.
//
// Runs for every canonical `label(text: "...")` occurrence in a nui 1
// document regardless of whether the document has any typed declaration at
// all - brace/escape structure && numeric-vs-typed hole classification never
// depend on `bindingAnalysis` being present. Only a hole that actually
// contains a lexical reference needing resolution touches the binding
// catalog, && only when one is available; a document with zero typed
// declarations keeps syntactically-plain numeric holes on the numeric path;
// geometry-property holes are classified from the same typed geometry metadata
// used by the other scalar frontends.

import { scanDslNumericLiteralMetadata } from "../dsl/dslNumericLiteralMetadata";
import { scalarTypeOfDslValueType } from "../dsl/dslValueTypes";
import { scanDslNesting } from "../dsl/dslArgScanner";
import { numericExpressionSyntaxIsValid } from "../geometry/numericExpressionParser";
import { lowerAuthoredGeometryNumeric } from "../geometry/numericExpressions";
import type { CadElement, ElementId } from "../types/geometry";
import type { DslDiagnostic, DslSpan, DslStatement } from "../dsl/dslTypes";
import type { DslStatementInclusion } from "../dsl/dslCompilationGuard";
import { exactPhysicalSpan, type DiagnosticSpanContext } from "../dsl/dslDiagnosticSpan";
import type { BindingAnalysis, InitializerReference } from "./bindingAnalysis";
import type { BindingId } from "./bindingCatalog";
import { resolveReferencesAtSites, type BindingResolution, type SiteReferenceRequest } from "./bindingResolution";
import { describeScalarType } from "./expressionTypecheck";
import { containsScalarNamedCall, parseScalarExpression } from "./expressionParser";
import { numericLiteralSourceProjection, tokenizeScalarExpression } from "./expressionTokenizer";
import { typecheckScalarExpression } from "./expressionTypecheck";
import { propertyBindingOccurrenceKey } from "./propertyBindingCompiler";
import {
  collectReferences,
  collectionIndexResolutionsFor,
  projectAuthoredInitializerAccesses,
  referenceResolutionsForAst,
  containsNonNumericScalarSyntax,
  unresolvedReferenceMessage
} from "./typedDeclarationAnalysis";
import { collectScalarExpressionReferences } from "./expressionReferenceCollector";
import { projectDeferredBuiltinLoopOperands, projectAuthoredConstructionInput, projectAuthoredOrdinaryMember, type ScalarExpressionAst, type ScalarGeometryPropertyReferenceNode, type ScalarStringLiteralNode } from "./expressionAst";
import type { ScalarExpressionResolvedGeometryTarget, TypedScalarExpression } from "./typedExpressionAst";
import type { TransformationStageSelection } from "../dsl/transformationRecipes";
import { IDENTIFIER_PATTERN, scanScalarLiteral, type ScalarSpan } from "./literalScanner";
import { getBuiltinFunctionDefinition } from "./builtinFunctions";
import { scanLabelTextTemplate, type TextTemplateRawHoleSegment, type TextTemplateRawLiteralSegment } from "./textTemplateScan";
import { prepareRecordScalarExpressionFromCatalog } from "./recordScalarLowering";
import { resolveGeometryPropertyMetadata, type TypedGeometryPropertyResolutionContext } from "./typedGeometryPropertyResolution";

export type TextTemplateLiteralSegment = TextTemplateRawLiteralSegment;

type TextTemplateHoleSegmentBase = {
  readonly kind: "hole";
  readonly span: ScalarSpan;
  readonly contentSpan: ScalarSpan;
  readonly cookedInsertOffset: number;
};

export type TextTemplateStringHoleSegment = TextTemplateHoleSegmentBase & {
  readonly holeKind: "string";
  readonly expression: TypedScalarExpression;
  /** Compile-only: schedule dependencies from the canonical typed tree. */
  readonly canonicalRootValue?: true;
};
export type TextTemplateNumberHoleSegment = TextTemplateHoleSegmentBase & {
  readonly holeKind: "number";
  readonly expression: TypedScalarExpression;
  /** Compile-only: schedule dependencies from the canonical typed tree. */
  readonly canonicalRootValue?: true;
};
export type TextTemplateBooleanHoleSegment = TextTemplateHoleSegmentBase & {
  readonly holeKind: "boolean";
  readonly expression: TypedScalarExpression;
  /** Compile-only: schedule dependencies from the canonical typed tree. */
  readonly canonicalRootValue?: true;
};
/** A raw numeric expression evaluated in the text element's geometry/local
 * numeric context, independently of the typed binding catalog. */
export type TextTemplateNumericExpressionHoleSegment = TextTemplateHoleSegmentBase & {
  readonly holeKind: "numeric";
  readonly raw: string;
};
export type TextTemplateHoleSegment =
  | TextTemplateStringHoleSegment
  | TextTemplateNumberHoleSegment
  | TextTemplateBooleanHoleSegment
  | TextTemplateNumericExpressionHoleSegment;
export type TextTemplateSegment = TextTemplateLiteralSegment | TextTemplateHoleSegment;

/** One resolved `@name` reference inside a typed hole - flat &&
 * precomputed so dependency analysis can build edges by reading this array
 * directly, without walking each hole's `expression` tree || re-resolving
 * anything. Only ever produced for a reference that resolved to a usable
 * typed binding; numeric-expression holes never contribute (their runtime
 * dependency extraction remains local to the numeric evaluator). */
export type TextTemplateDependency = {
  readonly holeSpan: ScalarSpan;
  readonly bindingId: BindingId;
  readonly name: string;
  readonly span: ScalarSpan;
  /** The text element owning this hole, when known. */
  readonly elementId?: ElementId;
};

export type TextTemplateAst = {
  readonly span: ScalarSpan;
  readonly quote: '"' | "'";
  readonly raw: string;
  readonly segments: readonly TextTemplateSegment[];
  readonly dependencies: readonly TextTemplateDependency[];
  readonly staticNameReferences?: readonly NonNullable<ScalarStringLiteralNode["staticNameReference"]>[];
};

export const TEXT_TEMPLATE_HOLE_UNRESOLVED_CODE = "text-template-hole-unresolved";
export const TEXT_TEMPLATE_HOLE_INVALID_CODE = "text-template-hole-invalid";
export const TEXT_TEMPLATE_HOLE_TYPE_MISMATCH_CODE = "interpolation-type-mismatch";

type OccurrenceDiagnostic = {
  readonly span: ScalarSpan;
  readonly code: string;
  readonly message: string;
  readonly presentation?: DslDiagnostic["presentation"];
};

type ParsedHole = {
  readonly raw: TextTemplateRawHoleSegment;
  readonly ast: ReturnType<typeof parseScalarExpression>["ast"];
  readonly loopMemberReferences: ReturnType<typeof loopMemberReferencesForAst>;
  readonly parseDiagnostic?: ReturnType<typeof parseScalarExpression>["diagnostics"][number];
  readonly references: ReturnType<typeof collectReferences>;
  readonly authoredGeometryBuiltin?: boolean;
  readonly collectionIndexResolutions?: ReturnType<typeof collectionIndexResolutionsFor>;
};

/** A quote-aware inspection of one hole. Unlike the strict scalar tokenizer,
 * this still sees option-shaped parentheses after an unrelated token error. */
const optionLikeListSpans = (expression: string): Array<ScalarSpan & { afterNumber: boolean }> => {
  if (!expression.includes("(")) return [];
  const { matchedDelimiters, unmatchedOpeners } = scanDslNesting(expression);
  return [
    ...matchedDelimiters.map(pair => ({ open: pair.open, end: pair.close.index + 1 })),
    ...unmatchedOpeners.map(open => ({ open, end: expression.length }))
  ].flatMap(({ open, end }) => {
    if (open.delimiter !== "(") return [];
    // Examine the immediate lexical owner, not the outcome of tokenizing
    // the whole hole. The shared literal scanner decides numeric grammar.
    const before = expression.slice(0, open.index).trimEnd();
    const tail = /[\p{L}\p{N}\p{M}_.$:@]+$/u.exec(before);
    const literal = tail && /^[.0-9]/.test(tail[0])
      ? scanScalarLiteral(before, { start: tail.index, end: before.length }) : null;
    const afterNumber = literal?.kind === "number" && literal.span.end === before.length;
    const inner = expression.slice(open.index + 1, end).trimStart();
    const key = IDENTIFIER_PATTERN.exec(inner)?.[0];
    return afterNumber || (key && /^:(?!:)/.test(inner.slice(key.length).trimStart()))
      ? [{ start: open.index, end, afterNumber }] : [];
  }).sort((a, b) => a.start - b.start);
};

const recordPropertiesFor = (
  ast: ScalarExpressionAst,
  bindingAnalysis: BindingAnalysis | undefined,
  statementIndex: number,
  additionalPropertyIssue?: AuthoredTextTemplateGeometry["scalarPropertyIssue"]
) => {
  const catalog = bindingAnalysis?.catalog;
  const scopeId = catalog?.scopeIndex.scopeOfStatement.get(statementIndex) ?? catalog?.scopeIndex.rootScopeId;
  const recordPropertySpanStarts = new Set<number>();
  const authoredRecordMembers = new Map<number, ScalarGeometryPropertyReferenceNode>();
  const recordProperty = (node: ScalarGeometryPropertyReferenceNode): boolean => {
    if (node.occurrenceIndex && node.property.startsWith("input.")) return false;
    if (additionalPropertyIssue?.(node)) return true;
    const lookup = catalog?.sourceNamespaceBindingResolver?.(`${node.elementName}.${node.property}`, statementIndex, scopeId!);
    return lookup?.kind === "resolved" || (lookup?.kind === "blocked" && lookup.declarationKind === "recordValue");
  };
  const visit = (node: ScalarExpressionAst): void => {
    switch (node.kind) {
      case "referenceAccess": {
        // Only a scalar slot proven by the catalog (or its diagnostic)
        // bypasses drawable receiver resolution. Indexed reads keep their
        // own occurrence identity.
        const input = projectAuthoredConstructionInput(node);
        const member = input && !input.occurrenceIndex ? input : node.postfix.every(part => part.kind === "member")
          ? projectAuthoredOrdinaryMember(node) : null;
        if (member && recordProperty(member)) {
          recordPropertySpanStarts.add(node.span.start);
          authoredRecordMembers.set(node.span.start, member);
        }
        for (const part of node.postfix) if (part.kind === "index") visit(part.index);
        return;
      }
      case "geometryProperty":
        if (recordProperty(node)) recordPropertySpanStarts.add(node.span.start);
        return;
      case "unary": visit(node.operand); return;
      case "binary": visit(node.left); visit(node.right); return;
      case "group": visit(node.expression); return;
      case "valueIf": visit(node.condition); visit(node.thenBranch); if (node.elseBranch) visit(node.elseBranch); return;
      case "valueMatch": visit(node.scrutinee); node.arms.forEach((arm) => visit(arm.expression)); return;
      case "call": node.args.forEach((argument) => visit(argument.expression)); return;
      default: return;
    }
  };
  visit(ast);
  return { recordPropertySpanStarts, authoredRecordMembers };
};

/**
 * Analyzes one `text:` value's already-isolated span. `source` must be the
 * same offset-preserving padded text every sibling compiler in this
 * directory builds (`" ".repeat(valueStart) + value`), since none of these
 * compilers see the full document source - only a `DslAttribute.value`.
 * `bindingAnalysis` is optional: absent whenever the document has no typed
 * declarations at all. Numeric-expression holes contain no typed `@name`
 * binding reference; geometry-property metadata is resolved from the document
 * element list and source order before deciding whether a hole is numeric.
 */
type AuthoredTextTemplateGeometry = {
  resolveLoopMember?: (access:import("./expressionAst").AuthoredLoopMemberAccess)=>import("../dsl/moduleSemanticTypes").LoopMemberSourceTarget|null;
  loopMemberRuntimeFor?: import("./typedExpressionAst").ScalarExpressionTypecheckContext["loopMemberRuntimeFor"];
  rootTypedValue?: {
    index: Parameters<typeof collectionIndexResolutionsFor>[2];
    property: NonNullable<TypedGeometryPropertyResolutionContext["additionalGeometryPropertyResolver"]>;
    optionalHoles?: readonly {
      span: DslSpan; contentSpan: DslSpan; expression: TypedScalarExpression;
      references: readonly InitializerReference[];
    }[];
  };
  loweredHoles?: NonNullable<NonNullable<AuthoredTextTemplateGeometry["rootTypedValue"]>["optionalHoles"]>;
  resolveReceiver: TypedGeometryPropertyResolutionContext["resolveAuthoredGeometryReceiver"];
  builtinContext?: Pick<ResolveBuiltinGeometryArgumentsInput,
    "sourceDeclarationsByStatementId" | "resolveSourceGeometryPath" | "resolveGeometryStageSelection" | "additionalGeometryResolver">;
  elementIdForStatementIndex?: (index: number) => ElementId | undefined;
  isRuntimeDrawableId?: (id: ElementId) => boolean;
  projectStaticName?: Parameters<typeof projectAuthoredInitializerAccesses>[6];
  scalarSourceName?: (bindingId: BindingId) => string | null | undefined;
  scalarPropertyIssue?: Parameters<typeof prepareRecordScalarExpressionFromCatalog>[0]["additionalPropertyIssue"];
};

export const analyzeTextTemplate = (
  source: string,
  valueSpan: ScalarSpan,
  bindingAnalysis: BindingAnalysis | undefined,
  scopeId: string | undefined,
  statementIndex: number,
  elementId: ElementId | undefined,
  elements: readonly CadElement[] = [],
  sourceOrderByElementId: ReadonlyMap<ElementId, number> = new Map(),
  resolveGeometryStageSelection?: (input: { elementId: ElementId; useStatementIndex: number; members: readonly string[] }) => TransformationStageSelection,
  authoredGeometry?: AuthoredTextTemplateGeometry
): { template: TextTemplateAst | null; diagnostics: readonly OccurrenceDiagnostic[] } => {
  const scanned = scanLabelTextTemplate(source, valueSpan);
  if (!scanned) return { template: null, diagnostics: [] };
  if (scanned.kind === "error") {
    return { template: null, diagnostics: [{ span: scanned.span, code: scanned.issueCode, message: scanned.message }] };
  }

  const staticNameReferences: NonNullable<ScalarStringLiteralNode["staticNameReference"]>[] = [];
  const parsedHoles: ParsedHole[] = scanned.segments
    .filter((segment): segment is TextTemplateRawHoleSegment => segment.kind === "hole")
    .map((raw) => {
      const parsed = parseScalarExpression(source, raw.contentSpan, { rolePostfix: authoredGeometry ? true : undefined });
      const authoredGeometryBuiltin = !!authoredGeometry?.builtinContext &&
        hasGeometryBuiltinCall(source.slice(raw.contentSpan.start, raw.contentSpan.end), true);
      const rootTypedValue = !authoredGeometryBuiltin ? authoredGeometry?.rootTypedValue : undefined;
      const loopMemberReferences=parsed.ast?loopMemberReferencesForAst(parsed.ast,access=>authoredGeometry?.resolveLoopMember?.(access)??null):new Map();
      const projectedAst=parsed.ast?projectDeferredBuiltinLoopOperands(parsed.ast,loopMemberReferences):parsed.ast;
      const ast = projectedAst && (rootTypedValue || authoredGeometry?.projectStaticName)
        ? projectAuthoredInitializerAccesses(projectedAst, undefined, undefined, undefined,
          node => rootTypedValue?.property({ node })?.kind === "collection", true,
          (call, localBinders) => {
            const projected = authoredGeometry?.projectStaticName?.(call, localBinders) ?? null;
            if (projected?.staticNameReference) staticNameReferences.push(projected.staticNameReference);
            return projected;
          })
        : projectedAst;
      const collectionIndexResolutions = ast && rootTypedValue
        ? collectionIndexResolutionsFor(ast, statementIndex, rootTypedValue.index, undefined, new Map())
        : undefined;
      const references = (ast ? authoredGeometry
        ? collectScalarExpressionReferences(ast, { authoredReceiversAreBoundSeparately: true })
        : collectReferences(ast) : []).filter(reference => !collectionIndexResolutions?.has(reference.span.start));
      return { raw, ast, loopMemberReferences, parseDiagnostic: parsed.diagnostics[0], references, authoredGeometryBuiltin, collectionIndexResolutions };
    });

  const requestKey = (holeIndex: number, referenceIndex: number) => `${holeIndex}:${referenceIndex}`;
  const canResolve = bindingAnalysis !== undefined && scopeId !== undefined;
  const requests: SiteReferenceRequest[] = [];
  if (canResolve) {
    parsedHoles.forEach((hole, holeIndex) => {
      hole.references.forEach((reference, referenceIndex) => {
        requests.push({
          key: requestKey(holeIndex, referenceIndex),
          name: reference.name,
          site: {
            scopeId: scopeId!,
            statementIndex
          }
        });
      });
    });
  }
  const resolutions = canResolve && requests.length > 0
    ? resolveReferencesAtSites(bindingAnalysis!.catalog, requests)
    : new Map<string, BindingResolution>();
  const resolutionAt = (holeIndex: number, referenceIndex: number) => resolutions.get(requestKey(holeIndex, referenceIndex));
  // A lexically resolved string collection member already has a typed
  // occurrence value. Sending its name through the numeric fallback loses
  // that binding identity and can read the iteration ordinal instead.
  const isStringIteration = (resolution: BindingResolution | undefined) =>
    resolution?.kind === "resolved" && resolution.binding.kind === "iteration" &&
    scalarTypeOfDslValueType(resolution.binding.declaredType)?.kind === "string";
  const currentElement = elementId === undefined ? undefined : elements.find((element) => element.id === elementId);

  const diagnostics: OccurrenceDiagnostic[] = [];
  const dependencies: TextTemplateDependency[] = [];
  const segments: TextTemplateSegment[] = [];
  let holeIndex = -1;

  const appendNumericExpressionHole = (hole: ParsedHole): void => {
    const { start, end } = hole.raw.contentSpan;
    const authored = source.slice(start, end);
    const raw = lowerAuthoredGeometryNumeric(authored);
    // The legacy numeric fallback cannot carry source-only annotation syntax.
    // Refuse to emit a hole if its numeric lexer could not lower a suffix.
    const remaining = numericLiteralSourceProjection(raw);
    // Geometry argument IDs like Line:start are legal. Prove that option-like
    // text belongs to a raw call before permitting it, without relying on an
    // earlier part of the expression being lexically valid.
    const optionList = optionLikeListSpans(raw).find(part => {
      if (part.afterNumber) return true;
      const functionStart = /[^\s(),+*/.<>!=&|-]+\s*$/.exec(raw.slice(0, part.start))?.index;
      return functionStart === undefined || !numericExpressionSyntaxIsValid(raw.slice(functionStart, part.end));
    });
    if (remaining.annotations.length || remaining.error?.code === "invalid-number-literal-options" || optionList) {
      const original = numericLiteralSourceProjection(authored);
      const matchingList = optionList && optionLikeListSpans(authored).find(part =>
        authored.slice(part.start, part.end) === raw.slice(optionList.start, optionList.end));
      const validation = matchingList?.afterNumber
        ? scanDslNumericLiteralMetadata(authored, matchingList.start, matchingList.end) : null;
      const span = (validation?.kind === "invalid" ? validation.span : undefined)
        ?? matchingList ?? original.annotations[0]?.span ?? original.error?.span ?? { start: 0, end: authored.length };
      diagnostics.push({
        span: { start: start + span.start, end: start + span.end },
        code: "invalid-number-literal-options",
        message: "テキスト内の数値リテラルの設定を解釈できません。"
      });
      return;
    }
    segments.push({
      kind: "hole",
      holeKind: "numeric",
      span: hole.raw.span,
      contentSpan: hole.raw.contentSpan,
      cookedInsertOffset: hole.raw.cookedInsertOffset,
      raw
    });
  };

  for (const segment of scanned.segments) {
    if (segment.kind === "literal") {
      segments.push(segment);
      continue;
    }
    holeIndex += 1;
    const hole = parsedHoles[holeIndex];
    const lowered = (authoredGeometry?.loweredHoles ?? authoredGeometry?.rootTypedValue?.optionalHoles)?.find(site =>
      site.span.start === segment.span.start && site.span.end === segment.span.end &&
      site.contentSpan.start === segment.contentSpan.start && site.contentSpan.end === segment.contentSpan.end);
    if (lowered) {
      const kind = lowered.expression.type?.kind;
      if ((kind === "number" || kind === "boolean" || kind === "string") && (!segment.stringOperand || kind === "string")) {
        for (const reference of lowered.references) {
          if (reference.resolution.kind !== "resolved" || !reference.span) continue;
          dependencies.push({ holeSpan: segment.span, bindingId: reference.resolution.binding.id,
            name: reference.name, span: reference.span, ...(elementId !== undefined ? { elementId } : {}) });
        }
        segments.push({ kind: "hole", holeKind: kind, span: segment.span, contentSpan: segment.contentSpan,
          cookedInsertOffset: segment.cookedInsertOffset, expression: lowered.expression, canonicalRootValue: true });
        continue;
      }
    }

    if (!hole.ast) {
      const diagnostic = hole.parseDiagnostic;
      if (hole.raw.stringOperand || hole.authoredGeometryBuiltin || diagnostic?.code === "invalid-number-literal-options") {
        diagnostics.push({
          span: diagnostic?.span ?? hole.raw.contentSpan,
          code: diagnostic?.code ?? "unexpected-token",
          message: diagnostic?.message ?? "expected a string expression"
        });
        continue;
      }
      const { tokens, error } = tokenizeScalarExpression(source, hole.raw.contentSpan);
      const marked = tokens.find(token => token.kind === "literal" && token.choiceMarker);
      const quoted = tokens.find((token, index) =>
        token.kind === "literal" && token.literal.kind === "string" && tokens[index + 1]?.kind === "postfixProperty");
      const invalidReference = marked?.kind === "literal" ? marked.literal.span
        : quoted?.kind === "literal" ? quoted.literal.span
          : error && source[error.span.start - 1] === "@"
            ? { start: error.span.start - 1, end: error.span.start } : null;
      if (invalidReference) {
        diagnostics.push({
          span: invalidReference,
          code: TEXT_TEMPLATE_HOLE_INVALID_CODE,
          message: "text埋め込みの参照名は引用符や「@」を付けずに指定してください。",
          presentation: { key: "diagnostic.text-template-hole-invalid" }
        });
        continue;
      }
      appendNumericExpressionHole(hole);
      continue;
    }
    const ast = hole.ast;
    const { recordPropertySpanStarts, authoredRecordMembers } = recordPropertiesFor(ast, bindingAnalysis, statementIndex, authoredGeometry?.scalarPropertyIssue);
    const builtinResolution = hole.authoredGeometryBuiltin && authoredGeometry?.builtinContext
      ? resolveBuiltinGeometryArguments({
        ...authoredGeometry.builtinContext,
        ast, statementIndex, collectAuthoredAccessIndices: true,
        scalarReferenceResolutions: hole.references.map(({ name }, index) => {
          const existing = resolutionAt(holeIndex, index);
          if (existing) return existing;
          const lookup = authoredGeometry.builtinContext?.resolveSourceGeometryPath?.(name);
          return lookup?.kind === "resolved" ? {
            kind: "namespace", reason: "incompatible", name, statementIndex,
            scopeId: lookup.declaration.scopeId, declarationKind: lookup.declaration.kind,
            statementId: lookup.declaration.statementId
          } : { kind: "undefined", name, statementIndex, scopeId: scopeId ?? "" };
        })
      }) : undefined;
    if (builtinResolution?.issues.length) {
      diagnostics.push(...builtinResolution.issues.map(issue => ({ ...issue, code: TEXT_TEMPLATE_HOLE_INVALID_CODE })));
      continue;
    }
    const runtimeGeometry = (target: ScalarExpressionResolvedGeometryTarget | null): ScalarExpressionResolvedGeometryTarget | null => {
      if (!target || (target.kind && target.kind !== "drawable") || authoredGeometry?.isRuntimeDrawableId?.(target.statementId)) return target;
      const id = authoredGeometry?.elementIdForStatementIndex?.(target.statementIndex);
      return id ? { ...target, statementId: id } : target;
    };
    const builtinOperandStarts = builtinResolution ? new Set([
      ...builtinResolution.geometryPropertyTargets.keys(), ...builtinResolution.geometryEndpointTargets.keys()
    ]) : undefined;
    const loopMemberReferences=hole.loopMemberReferences;
    const geometryResolution = resolveGeometryPropertyMetadata(ast, elements, sourceOrderByElementId, {
      currentElement,
      currentSourceOrder: statementIndex,
      skipPropertySpanStarts: new Set([...recordPropertySpanStarts,...builtinOperandStarts??[],...loopMemberReferences.keys()]),
      // A later drawable in the nearest lexical scope already owns the
      // template reference; dependency ordering schedules that exact target.
      allowLaterAuthoredGeometryReceiver: authoredGeometry ? true : undefined,
      resolveAuthoredGeometryReceiver: authoredGeometry?.resolveReceiver,
      additionalGeometryPropertyResolver: hole.authoredGeometryBuiltin ? undefined : authoredGeometry?.rootTypedValue?.property,
      resolveStageSelection: resolveGeometryStageSelection
    });
    if (geometryResolution.issues.length > 0) {
      diagnostics.push(...geometryResolution.issues.map((issue) => ({
        span: issue.span,
        code: TEXT_TEMPLATE_HOLE_INVALID_CODE,
        message: issue.message,
        presentation: issue.presentation
      })));
      continue;
    }
    const hasChoiceGeometryProperty = [...geometryResolution.geometryPropertyReferences.values()]
      .some((reference) => reference?.type.kind === "choice");
    const hasNumericGeometryProperty = [...geometryResolution.geometryPropertyReferences.values()]
      .some((reference) => reference?.type.kind === "number");

    // Preserve the compiler's lexical owner and selected stage. A raw numeric
    // expression would leave the runtime to resolve the authored name again.
    const isNumericEligible =
      !hole.raw.stringOperand &&
      !builtinResolution &&
      // Canonical collection reads need their typed lookup even when the
      // index is reference-free and the ordinary reference list is empty.
      !hole.collectionIndexResolutions?.size &&
      !hasNumericGeometryProperty &&
      recordPropertySpanStarts.size === 0 &&
      !hasChoiceGeometryProperty &&
      !containsScalarNamedCall(ast, call => call.args.some(arg => arg.kind === "named") &&
        (getBuiltinFunctionDefinition(call.name)?.signatures.some(signature => signature.callingStyle === "named") ?? false)) &&
      !containsNonNumericScalarSyntax(ast) &&
      (hole.references.length === 0 ||
        !canResolve ||
        hole.references.every((_, referenceIndex) => {
          const resolution = resolutionAt(holeIndex, referenceIndex);
          return resolution?.kind === "resolved" && resolution.binding.kind !== "typed" && !isStringIteration(resolution);
        }));

    if (isNumericEligible) {
      appendNumericExpressionHole(hole);
      continue;
    }

    // Canonical geometry holes may also read a resolved numeric iteration binding.
    let hasReferenceDiagnostic = false;
    const referenceResolutions: (BindingResolution | import("./typedExpressionAst").ScalarExpressionResolvedReference)[] = [];
    hole.references.forEach((reference, referenceIndex) => {
      const builtin = builtinResolution?.references[referenceIndex];
      if (builtin?.kind === "resolvedGeometry") {
        referenceResolutions.push({ ...builtin, target: runtimeGeometry(builtin.target) });
        return;
      }
      const resolution = canResolve ? resolutionAt(holeIndex, referenceIndex) : undefined;
      if (!resolution || resolution.kind !== "resolved") {
        diagnostics.push({
          span: reference.span,
          code: TEXT_TEMPLATE_HOLE_UNRESOLVED_CODE,
          message: unresolvedReferenceMessage(reference.name, resolution),
          presentation: { key: "diagnostic.text-template-hole-unresolved", parameters: { reference: reference.name } }
        });
        hasReferenceDiagnostic = true;
        return;
      }
      const isCanonicalNumericIteration =
        hasNumericGeometryProperty &&
        resolution.binding.kind === "iteration" &&
        scalarTypeOfDslValueType(resolution.binding.declaredType)?.kind === "number";
      if (resolution.binding.kind !== "typed" && !isCanonicalNumericIteration && !isStringIteration(resolution)) {
        diagnostics.push({
          span: reference.span,
          code: TEXT_TEMPLATE_HOLE_UNRESOLVED_CODE,
          message: `"${reference.name}" は型付き宣言ではないため、型付き参照を含むtext埋め込みの中では使用できません。`,
          presentation: { key: "diagnostic.text-template-hole-unresolved", parameters: { reference: reference.name } }
        });
        hasReferenceDiagnostic = true;
        return;
      }
      referenceResolutions.push(resolution);
      const entry = bindingAnalysis!.entriesById.get(resolution.binding.id);
      if (entry?.status.kind === "invalid") {
        diagnostics.push({
          span: reference.span,
          code: TEXT_TEMPLATE_HOLE_INVALID_CODE,
          message: `"${reference.name}" は無効な宣言のため参照できません。`,
          presentation: { key: "diagnostic.text-template-hole-invalid", parameters: { reference: reference.name } }
        });
        hasReferenceDiagnostic = true;
        return;
      }
      dependencies.push({
        holeSpan: hole.raw.span,
        bindingId: resolution.binding.id,
        name: reference.name,
        span: reference.span,
        ...(elementId !== undefined ? { elementId } : {})
      });
    });
    if (hasReferenceDiagnostic) continue;

    const resolvedReferences = hole.collectionIndexResolutions?.size
      ? referenceResolutionsForAst(ast, hole.collectionIndexResolutions, referenceResolutions, new Map())
      : referenceResolutions;
    const prepared = bindingAnalysis
      ? prepareRecordScalarExpressionFromCatalog({
          ast,
          statementIndex,
          catalog: bindingAnalysis.catalog,
          authoredRecordMembers,
          skipPropertySpanStarts: builtinOperandStarts,
          referenceResolutions: resolvedReferences,
          additionalPropertyIssue: authoredGeometry?.scalarPropertyIssue
        })
      : null;
    if (prepared?.issues.length) {
      diagnostics.push(...prepared.issues.map((issue) => ({
        span: issue.span,
        code: TEXT_TEMPLATE_HOLE_INVALID_CODE,
        message: issue.message,
        presentation: issue.presentation
      })));
      continue;
    }
    if (prepared) {
      for (const dependency of prepared.dependencies) {
        dependencies.push({
          holeSpan: hole.raw.span,
          bindingId: dependency.bindingId,
          name: dependency.name,
          span: dependency.span,
          ...(elementId !== undefined ? { elementId } : {})
        });
      }
    }

    const checked = typecheckScalarExpression(prepared?.ast ?? ast, {
      expectedType: hole.raw.stringOperand ? { kind: "string" } : null,
      resolveSourceName: authoredGeometry?.scalarSourceName && (operand => operand.kind === "reference" && operand.bindingId
        ? authoredGeometry.scalarSourceName?.(operand.bindingId) : undefined),
      references: prepared?.references ?? resolvedReferences,
      geometryPropertyReferences: geometryResolution.geometryPropertyReferences,
      loopMemberReferences,
      loopMemberRuntimeFor:authoredGeometry?.loopMemberRuntimeFor,
      geometryBuiltinArguments: builtinResolution && new Map([...builtinResolution.geometryPropertyTargets].map(([start, target]) =>
        [start, runtimeGeometry(target)])),
      geometryEndpointArguments: builtinResolution && new Map([...builtinResolution.geometryEndpointTargets].map(([start, endpoint]) =>
        [start, { ...endpoint, target: runtimeGeometry(endpoint.target) }]))
    });
    if (checked.diagnostics.length > 0) {
      diagnostics.push(...checked.diagnostics.map((diagnostic) => ({
        span: diagnostic.span,
        code: hole.raw.stringOperand ? diagnostic.code : TEXT_TEMPLATE_HOLE_TYPE_MISMATCH_CODE,
        message: diagnostic.message,
        presentation: diagnostic.presentation
      })));
      continue;
    }
    const canonicalRootValue = authoredGeometry?.rootTypedValue && (hole.collectionIndexResolutions?.size ||
      [...geometryResolution.geometryPropertyReferences.values()].some(reference =>
        reference?.kind === "geometryValue" || reference?.kind === "collection"));
    const holeSegmentBase = { span: hole.raw.span, contentSpan: hole.raw.contentSpan,
      cookedInsertOffset: hole.raw.cookedInsertOffset, ...(canonicalRootValue ? { canonicalRootValue: true as const } : {}) } as const;
    const holeType = TEXT_TEMPLATE_INTERPOLATION_TYPES.find(type=>type.kind===checked.type?.kind);
    if (holeType) {
      segments.push({ kind: "hole", holeKind: holeType.kind, ...holeSegmentBase, expression: checked.typed });
    } else {
      const actual = checked.type ? describeScalarType(checked.type) : "unresolved";
      diagnostics.push({
        span: hole.raw.contentSpan,
        code: TEXT_TEMPLATE_HOLE_TYPE_MISMATCH_CODE,
        message: `テキスト埋め込みはstring、number、またはbooleanである必要があります(実際: ${actual})。`,
        presentation: { key: "diagnostic.interpolation-type-mismatch", parameters: { actual } }
      });
    }
  }

  if (diagnostics.length > 0) return { template: null, diagnostics };
  return {
    template: { span: scanned.span, quote: scanned.quote, raw: scanned.raw, segments, dependencies,
      ...(staticNameReferences.length ? { staticNameReferences } : {}) },
    diagnostics: []
  };
};

export type CompileTextTemplatesInput = {
  statements: readonly DslStatement[];
  elementIdByStatementIndex: ReadonlyMap<number, ElementId>;
  elements: readonly CadElement[];
  bindingAnalysis: BindingAnalysis | undefined;
  spans: DiagnosticSpanContext;
  includeStatement?: DslStatementInclusion;
  authoredGeometryForStatement?: (statementIndex: number) => AuthoredTextTemplateGeometry;
  resolveGeometryStageSelection?: (input: { elementId: ElementId; useStatementIndex: number; members: readonly string[] }) => TransformationStageSelection;
};

export type TextTemplateCompilation = {
  templatesByOccurrenceKey: ReadonlyMap<string, TextTemplateAst>;
  diagnostics: readonly DslDiagnostic[];
};

/** Exact-span-or-nothing - see typedDeclarationAnalysis.ts's
 * compileDiagnostic. No navigationTarget: a failed hole occurrence never
 * reaches templatesByOccurrenceKey, so there is no resolved index entry to
 * jump to for it. */
const diagnosticAt = (
  spans: DiagnosticSpanContext,
  statement: DslStatement,
  span: DslSpan,
  code: string,
  message: string,
  presentation?: DslDiagnostic["presentation"]
): DslDiagnostic => {
  const physicalSpan = exactPhysicalSpan(spans, statement, span);
  return {
    severity: "error",
    line: statement.line,
    column: span.start + 1,
    code,
    message,
    presentation: presentation ?? { key: `diagnostic.${code}` },
    exactSpanOnly: true,
    ...(physicalSpan ? { physicalSpan } : {})
  };
};

/**
 * Scans every canonical `label(text: "...")` occurrence in the document -
 * `label` is the sole construction producing `CadElementType "text"`
 * (src/dsl/dslConstructions.ts). Runs whenever this is called at all
 * (callers gate on nui 1, not on typed declarations existing - see
 * dslDocument.ts): a document with zero typed declarations still gets full
 * brace/escape/numeric-vs-typed classification, just with `bindingAnalysis`
 * absent for every occurrence.
 */
export const compileTextTemplates = ({
  statements,
  elementIdByStatementIndex,
  elements,
  bindingAnalysis,
  spans,
  includeStatement,
  authoredGeometryForStatement,
  resolveGeometryStageSelection
}: CompileTextTemplatesInput): TextTemplateCompilation => {
  const elementsById = new Map(elements.map((element) => [element.id, element]));
  const sourceOrderByElementId = new Map<ElementId, number>(
    [...elementIdByStatementIndex].map(([statementIndex, elementId]) => [elementId, statementIndex])
  );
  const diagnostics: DslDiagnostic[] = [];
  const templatesByOccurrenceKey = new Map<string, TextTemplateAst>();

  statements.forEach((statement, statementIndex) => {
    if (includeStatement && !includeStatement(statement, statementIndex)) return;
    if (statement.kind !== "element" || statement.type !== "text") return;
    const elementId = elementIdByStatementIndex.get(statementIndex);
    if (!elementId || !elementsById.has(elementId)) return;

    const attr = statement.attrs.find((item) => item.key === "text");
    if (!attr) return;

    const paddedSource = " ".repeat(attr.valueStart) + attr.value;
    const span: DslSpan = { start: attr.valueStart, end: attr.valueEnd };
    const scopeId = bindingAnalysis
      ? bindingAnalysis.catalog.scopeIndex.scopeOfStatement.get(statementIndex) ?? bindingAnalysis.catalog.scopeIndex.rootScopeId
      : undefined;

    const { template, diagnostics: occurrenceDiagnostics } = analyzeTextTemplate(
      paddedSource,
      span,
      bindingAnalysis,
      scopeId,
      statementIndex,
      elementId,
      elements,
      sourceOrderByElementId,
      resolveGeometryStageSelection,
      authoredGeometryForStatement?.(statementIndex)
    );
    if (occurrenceDiagnostics.length > 0) {
      diagnostics.push(...occurrenceDiagnostics.map((diagnostic) => diagnosticAt(spans, statement, diagnostic.span, diagnostic.code, diagnostic.message, diagnostic.presentation)));
      return;
    }
    if (template) templatesByOccurrenceKey.set(propertyBindingOccurrenceKey(statementIndex, "text"), template);
  });

  return { templatesByOccurrenceKey, diagnostics };
};
