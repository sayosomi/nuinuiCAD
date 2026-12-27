// Precedence-climbing parser for typed scalar expressions. Builds on
// expressionTokenizer.ts (literal, reference, operator, and delimiter tokens).
//
// Fixed precedence, loosest to tightest:
// ?? || &&   ==/!=  </<=/>/>=  +/-  * / %   unary (!, -, +),
// then power (^), then primary. Power is right-associative and deliberately
// sits above unary so `-2 ^ 2` parses as `-(2 ^ 2)`.
// (including named calls).
// This differs from the local numeric parser (src/geometry/numericExpressionParser.ts,
// not imported here), which conflates comparison+equality into a single
// non-chained tier - this parser splits them into two tiers, &&
// keeps both non-chaining: a second comparison/equality operator applied
// directly to the result of the first (e.g. `1 < 2 < 3`) is rejected with
// `chained-comparison-not-supported` rather than silently producing an AST
// that the typechecker would always reject anyway. ` || `, ` && `, `+`/`-`,
// `*`/`/`/`%` all chain left-associatively; unary operators are right-associative
// via recursion.
//
// BINARY_PRECEDENCE_TIERS is the single source of truth for this ordering -
// the generic parseTier() below is the only code that consumes it, so
// precedence/associativity is never redefined elsewhere.

import {
  projectAuthoredBuiltinEndpoint,
  projectAuthoredBuiltinGeometryMember,
  projectAuthoredCollectionIndex,
  type ScalarBinaryOperator,
  type ScalarCallArgumentNode,
  type ScalarExpressionAst,
  type ScalarExpressionDiagnostic,
  type ScalarExpressionIssueCode,
  type ScalarExpressionParseResult,
  type ScalarSpan,
  type ScalarReferenceAccessPostfix,
  type ScalarUnaryOperator,
  type ScalarValueMatchArmNode
} from "./expressionAst";
import { containsScalarWordOperator, tokenizeScalarExpression, type ScalarExpressionToken } from "./expressionTokenizer";
import type { ScalarLiteralToken } from "./literalScanner";
import { IDENTIFIER_PATTERN } from "./literalScanner";
import { getBuiltinFunctionDefinition } from "./builtinFunctions";
import { constructionSpecsFor } from "../dsl/dslConstructions";

/**
 * Bounds recursion depth for parenthesis nesting, unary-prefix chains, and
 * right-associative power chains -
 * these constructs that grow the real call stack proportionally to user
 * input (the fixed 6-tier precedence ladder && same-tier chaining loops do
 * not, so wide flat expressions are unaffected). Kept comfortably below
 * typical JS stack limits: each nested level costs roughly one call through
 * the full tier ladder (~8-9 frames), && this parser may run inside an embedded
 * Webview whose default stack can be shallower than Node's.
 */
export const MAX_SCALAR_EXPRESSION_DEPTH = 128;

/**
 * Returns whether a property value should be offered to the shared typed
 * expression frontend. Literal-only values remain owned by the normal model
 * lowering path; this predicate only identifies expression-shaped input,
 * including the nui1 word spellings && the migration-era symbolic aliases.
 */
export const isScalarNamedCallCandidateSource = (source: string): boolean => {
  const trimmed = source.trim();
  const identifier = IDENTIFIER_PATTERN.exec(trimmed)?.[0];
  return !!identifier && /^\s*\(/.test(trimmed.slice(identifier.length));
};

export const isScalarExpressionCandidateSource = (source: string): boolean => {
  const trimmed = source.trim();
  if (trimmed.length === 0) return false;
  if (trimmed.startsWith("\"") || trimmed.startsWith("'")) return false;
  if (trimmed.startsWith("@") || trimmed.startsWith("(") || trimmed.startsWith("!")) return true;
  if (/^if\s*\(/.test(trimmed)) return true;
  if (/^match\b/.test(trimmed)) return trimmed !== "match";
  if (isScalarNamedCallCandidateSource(trimmed)) return true;
  if (containsScalarWordOperator(trimmed) || /\?\.|\?\?|&&|\|\||==|!=|<=|>=|[<>]/.test(trimmed)) return true;
  if (!/[-+*/%^]/.test(trimmed)) return false;
  return tokenizeScalarExpression(trimmed, { start: 0, end: trimmed.length }).tokens
    .some((token) => token.kind === "operator");
};

/** Cheap admission for the geometry-value parser; the tokenizer owns syntax. */
export const isPointOffsetPairCandidateSource = (source: string): boolean => /[+-]\s*\(/u.test(source);

/** Syntax-only guard for consumers that still own legacy named-call syntax. */
export const containsScalarNamedCall = (
  ast: ScalarExpressionAst,
  matches: (call: Extract<ScalarExpressionAst, { kind: "call" }>) => boolean = () => true
): boolean => {
  switch (ast.kind) {
    case "call":
      return matches(ast) || ast.args.some(arg => containsScalarNamedCall(arg.expression, matches));
    case "unary":
      return containsScalarNamedCall(ast.operand, matches);
    case "binary":
      return containsScalarNamedCall(ast.left, matches) || containsScalarNamedCall(ast.right, matches);
    case "group":
      return containsScalarNamedCall(ast.expression, matches);
    case "referenceAccess":
      return containsScalarNamedCall(ast.receiver, matches) ||
        ast.postfix.some(part => part.kind === "index" && containsScalarNamedCall(part.index, matches));
    case "collectionIndex":
      return containsScalarNamedCall(ast.index, matches);
    case "geometryProperty":
      return ast.occurrenceIndex ? containsScalarNamedCall(ast.occurrenceIndex, matches) : false;
    case "recordFieldCollectionIndex":
      return Boolean(ast.receiver.occurrenceIndex && containsScalarNamedCall(ast.receiver.occurrenceIndex, matches)) || containsScalarNamedCall(ast.index, matches);
    case "optionalMember":
      return containsScalarNamedCall(ast.receiver, matches);
    case "valueIf":
      return containsScalarNamedCall(ast.condition, matches) || containsScalarNamedCall(ast.thenBranch, matches) || (ast.elseBranch ? containsScalarNamedCall(ast.elseBranch, matches) : false);
    case "valueMatch":
      return containsScalarNamedCall(ast.scrutinee, matches) || ast.arms.some((arm) => containsScalarNamedCall(arm.expression, matches));
    default:
      return false;
  }
};

class ParseFailure extends Error {
  constructor(readonly diagnostic: ScalarExpressionDiagnostic) {
    super(diagnostic.message);
  }
}

const fail = (code: ScalarExpressionIssueCode, span: ScalarSpan, message: string): never => {
  throw new ParseFailure({ code, span, message });
};

const literalToNode = (literal: ScalarLiteralToken, authoredSpan: ScalarSpan = literal.span): ScalarExpressionAst => {
  if (literal.kind === "number") return { kind: "numberLiteral", span: authoredSpan, value: literal.value };
  if (literal.kind === "string") return { kind: "stringLiteral", span: literal.span, value: literal.cooked };
  if (literal.kind === "boolean") return { kind: "booleanLiteral", span: literal.span, value: literal.value };
  if (literal.kind === "choice" && literal.raw === "none") return { kind: "noneLiteral", span: literal.span };
  return { kind: "unresolvedChoiceLiteral", span: literal.span, raw: literal.raw };
};

// Every ScalarExpressionToken variant carries a span, but "literal" nests
// its own span one level deeper (inside its wrapped ScalarLiteralToken)
// rather than duplicating it - this reads it back out uniformly for the one
// call site (trailing-token detection) that needs a span from an
// un-narrowed token.
const tokenSpan = (token: ScalarExpressionToken): ScalarSpan =>
  token.kind !== "literal" ? token.span : token.numericMetadata
    ? { start: token.literal.span.start, end: token.numericMetadata.span.end }
    : token.literal.span;

const UNARY_OPERATORS: readonly ScalarUnaryOperator[] = ["!", "-", "+"];

interface BinaryTier {
  readonly operators: readonly ScalarBinaryOperator[];
  /** true: left-associative chain (while-loop). false: single application only. */
  readonly chain: boolean;
}

const BINARY_PRECEDENCE_TIERS: readonly BinaryTier[] = [
  { operators: ["??"], chain: true },
  { operators: ["||"], chain: true },
  { operators: ["&&"], chain: true },
  { operators: ["==", "!="], chain: false },
  { operators: ["<", "<=", ">", ">="], chain: false },
  { operators: ["+", "-"], chain: true },
  { operators: ["*", "/", "%"], chain: true }
];

type OperatorToken = Extract<ScalarExpressionToken, { kind: "operator" }>;

interface OperatorMatch {
  readonly token: OperatorToken;
  readonly operator: ScalarBinaryOperator;
}

export type ScalarExpressionParserOptions = {
  readonly allowOpaqueNamedCalls?: boolean;
  readonly allowPointOffsetPair?: boolean;
  readonly allowLocalArgumentReference?: boolean;
  readonly rolePostfix?: boolean;
  /** Only a non-evaluated Source authoring query may accept explicit Pick markers. */
  readonly referencePickAuthoringMarkers?: boolean;
};

class Parser {
  private index = 0;
  private depth = 0;
  private matchScrutineeDepth = 0;
  private localArgumentCall: "named-builtin" | "other" | null = null;

  constructor(
    private readonly tokens: readonly ScalarExpressionToken[],
    private readonly boundaryEnd: number,
    private readonly options: ScalarExpressionParserOptions
  ) {}

  parse(): ScalarExpressionAst {
    const expression = this.parseTier(0);
    const trailing = this.peek();
    if (trailing) return fail("trailing-token", tokenSpan(trailing), "式の末尾に余分なトークンがあります。");
    return expression;
  }

  private parseTier(tierIndex: number): ScalarExpressionAst {
    if (tierIndex >= BINARY_PRECEDENCE_TIERS.length) return this.parseUnary();

    const tier = BINARY_PRECEDENCE_TIERS[tierIndex];
    let left = this.parseTier(tierIndex + 1);

    for (;;) {
      const match = this.peekBinaryOperator(tier.operators);
      if (!match) return left;

      this.consume();
      if (this.options.allowPointOffsetPair && (match.operator === "+" || match.operator === "-") &&
          this.hasPointOffsetPair()) {
        left = this.parsePointOffsetPair(left, match.operator);
        continue;
      }
      const right = this.parseTier(tierIndex + 1);
      left = {
        kind: "binary",
        operator: match.operator,
        span: { start: left.span.start, end: right.span.end },
        left,
        right
      };

      if (!tier.chain) {
        const again = this.peekBinaryOperator(tier.operators);
        if (again) {
          return fail(
            "chained-comparison-not-supported",
            again.token.span,
            "比較・equality演算子は連続して適用できません。括弧で明示してください。"
          );
        }
        return left;
      }
    }
  }

  /** The comma belongs to this pair, not a nested call, collection or branch. */
  private hasPointOffsetPair(): boolean {
    if (this.peek()?.kind !== "leftParen") return false;
    let depth = 0;
    for (let offset = 1; ; offset++) {
      const token = this.peek(offset);
      if (!token) return false;
      if (token.kind === "comma" && depth === 0) return true;
      if (token.kind === "leftParen" || token.kind === "leftBracket" || token.kind === "leftBrace") depth += 1;
      if (token.kind === "rightParen" || token.kind === "rightBracket" || token.kind === "rightBrace") {
        if (depth === 0) return false;
        depth -= 1;
      }
    }
  }

  private parsePointOffsetPair(from: ScalarExpressionAst, operator: "+" | "-"): ScalarExpressionAst {
    const opening = this.consume();
    this.enterNesting(tokenSpan(opening));
    try {
      const dx = this.parseTier(0);
      const comma = this.peek();
      if (comma?.kind !== "comma") {
        return fail("unexpected-token", comma ? tokenSpan(comma) : tokenSpan(opening), "座標オフセットには dx と dy が必要です。");
      }
      this.consume();
      const dy = this.parseTier(0);
      const closing = this.peek();
      if (closing?.kind !== "rightParen") {
        return fail("unterminated-group", closing ? tokenSpan(closing) : tokenSpan(opening), "座標オフセットの閉じ括弧 ')' が必要です。");
      }
      this.consume();
      return { kind: "pointOffset", operator, from, dx, dy, span: { start: from.span.start, end: tokenSpan(closing).end } };
    } finally {
      this.depth -= 1;
    }
  }

  private parseUnary(): ScalarExpressionAst {
    const token = this.peek();
    if (token?.kind === "operator" && (UNARY_OPERATORS as readonly string[]).includes(token.value)) {
      this.enterNesting(token.span);
      this.consume();
      const operand = this.parseUnary();
      this.depth -= 1;
      return {
        kind: "unary",
        operator: token.value as ScalarUnaryOperator,
        span: { start: token.span.start, end: operand.span.end },
        operand
      };
    }
    return this.parsePower();
  }

  private parsePower(): ScalarExpressionAst {
    const left = this.parsePostfix(this.parsePrimary());
    const token = this.peek();
    if (token?.kind !== "operator" || token.value !== "^") return left;

    this.enterNesting(token.span);
    this.consume();
    try {
      const right = this.parseUnary();
      return {
        kind: "binary",
        operator: "^",
        span: { start: left.span.start, end: right.span.end },
        left,
        right
      };
    } finally {
      this.depth -= 1;
    }
  }

  private parseRolePostfix(receiver: ScalarExpressionAst): ScalarExpressionAst {
    const postfix: ScalarReferenceAccessPostfix[] = [];
    let end = receiver.span.end;
    for (;;) {
      const token = this.peek();
      if (token?.kind === "rolePostfixProperty") {
        this.consume();
        postfix.push({ kind: token.role, optional: token.optional, name: token.property,
          markerRange: token.operatorSpan, nameRange: token.propertySpan });
        end = token.span.end;
      } else if (token?.kind === "leftBracket") {
        this.enterNesting(token.span);
        this.consume();
        try {
          if (this.peek()?.kind === "rightBracket") return fail("empty-index", token.span, "collection index の式が必要です。");
          const index = this.parseTier(0);
          const closing = this.peek();
          if (closing?.kind !== "rightBracket") return fail("unterminated-index", token.span, "閉じ括弧 ']' がありません。");
          this.consume();
          end = closing.span.end;
          postfix.push({ kind: "index", range: { start: token.span.start, end }, index });
        } finally {
          this.depth -= 1;
        }
      } else {
        return postfix.length === 0
          ? receiver
          : { kind: "referenceAccess", receiver, postfix, span: { start: receiver.span.start, end } };
      }
    }
  }

  private parsePostfix(base: ScalarExpressionAst): ScalarExpressionAst {
    if (this.options.rolePostfix) return this.parseRolePostfix(base);
    let expression = base;
    for (;;) {
      const postfix = this.peek();
      if (postfix?.kind === "optionalPostfixProperty") {
        this.consume();
        expression = {
          kind: "optionalMember",
          span: { start: expression.span.start, end: postfix.span.end },
          receiver: expression,
          operatorSpan: postfix.operatorSpan,
          memberSpan: postfix.propertySpan,
          member: postfix.property
        };
        continue;
      }
      if (postfix?.kind === "leftBracket" && expression.kind === "geometryProperty") {
        expression = this.parseRecordFieldCollectionIndex(expression);
        continue;
      }
      return expression;
    }
  }

  private parseRecordFieldCollectionIndex(receiver: Extract<ScalarExpressionAst, { kind: "geometryProperty" }>): ScalarExpressionAst {
    const opening = this.consume();
    this.enterNesting(tokenSpan(opening));
    try {
      if (this.peek()?.kind === "rightBracket") return fail("empty-index", tokenSpan(opening), "collection index の式が必要です。");
      const index = this.parseTier(0);
      const closing = this.peek();
      if (!closing || closing.kind !== "rightBracket") return fail("unterminated-index", tokenSpan(opening), "閉じ括弧 ']' がありません。");
      this.consume();
      return {
        kind: "recordFieldCollectionIndex",
        span: { start: receiver.span.start, end: closing.span.end },
        receiver,
        index,
        indexRange: { start: tokenSpan(opening).start, end: tokenSpan(closing).end }
      };
    } finally {
      this.depth -= 1;
    }
  }

  private parsePrimary(): ScalarExpressionAst {
    const token = this.peek();
    if (!token) return fail("missing-operand", { start: this.boundaryEnd, end: this.boundaryEnd }, "式が必要です。");

    if (token.kind === "literal") {
      if (token.choiceMarker && token.literal.kind === "choice") {
        this.consume();
        return { kind: "unresolvedChoiceLiteral", span: token.literal.span, raw: token.literal.raw };
      }
      if (token.literal.kind === "choice" && token.literal.raw === "if" && this.peek(1)?.kind === "leftParen") {
        return this.parseValueIf(token);
      }
      if (token.literal.kind === "choice" && token.literal.raw === "match" && this.hasMatchBody()) {
        return this.parseValueMatch(token);
      }
      if (token.literal.kind === "choice" && this.peek(1)?.kind === "leftParen") {
        const outer = this.localArgumentCall;
        const builtin = getBuiltinFunctionDefinition(token.literal.raw);
        this.localArgumentCall = builtin?.signatures.every(signature => signature.callingStyle === "named")
          ? "named-builtin" : "other";
        try { return this.parseCall(token); }
        finally { this.localArgumentCall = outer; }
      }
      this.consume();
      if (token.literal.kind === "choice" && token.literal.raw !== "none") {
        const { raw, span } = token.literal;
        return { kind: "reference", span, nameSpan: span, name: raw };
      }
      return literalToNode(token.literal, tokenSpan(token));
    }

    if (token.kind === "reference") {
      this.consume();
      if (!this.options.rolePostfix && this.peek()?.kind === "leftBracket") return this.parseCollectionIndex(token);
      return { kind: "reference", span: token.span, nameSpan: token.nameSpan, name: token.name };
    }

    if (token.kind === "postfixProperty" && (this.options.allowLocalArgumentReference || this.localArgumentCall === "named-builtin")) {
      if (this.localArgumentCall === "other") {
        return fail("local-argument-nested-call", token.span, "ネストした呼び出しから外側の数値引数を参照できません。");
      }
      this.consume();
      return {
        kind: "reference", name: token.property, span: token.span, nameSpan: token.propertySpan,
        localArgumentDotSpan: { start: token.span.start, end: token.span.start + 1 }
      };
    }

    if (token.kind === "geometryProperty") {
      this.consume();
      return { kind: "geometryProperty", span: token.span, elementNameSpan: token.elementNameSpan, propertySpan: token.propertySpan, elementName: token.elementName, property: token.property };
    }

    if (token.kind === "leftParen") {
      this.enterNesting(token.span);
      this.consume();
      const expression = this.parseTier(0);
      const closing = this.peek();
      if (!closing || closing.kind !== "rightParen") {
        return fail("unterminated-group", token.span, "閉じ括弧 ')' がありません。");
      }
      this.consume();
      this.depth -= 1;
      return { kind: "group", span: { start: token.span.start, end: closing.span.end }, expression };
    }

    return fail("missing-operand", token.span, "式が必要です。");
  }

  private parseValueIf(ifToken: Extract<ScalarExpressionToken, { kind: "literal" }>): ScalarExpressionAst {
    const keyword = ifToken.literal;
    if (keyword.kind !== "choice") return fail("missing-operand", keyword.span, "式が必要です。");
    this.enterNesting(keyword.span);
    try {
      this.consume();
      const openingParen = this.peek();
      if (!openingParen || openingParen.kind !== "leftParen") {
        return fail("value-if-malformed-condition", keyword.span, "value-if の条件は「if (条件)」の形で指定してください。");
      }
      this.consume();
      const condition = this.parseTier(0);
      const closingParen = this.peek();
      if (!closingParen || closingParen.kind !== "rightParen") {
        return fail("value-if-malformed-condition", openingParen.span, "value-if の条件を閉じる「)」がありません。");
      }
      this.consume();

      const thenOpening = this.peek();
      if (!thenOpening || thenOpening.kind !== "leftBrace") {
        return fail("value-if-malformed-branch", thenOpening ? tokenSpan(thenOpening) : { start: this.boundaryEnd, end: this.boundaryEnd }, "value-if の then ブランチは「{ 式 }」の形で指定してください。");
      }
      this.consume();
      const thenBranch = this.parseTier(0);
      const thenClosing = this.peek();
      if (!thenClosing || thenClosing.kind !== "rightBrace") {
        return fail("value-if-malformed-branch", thenOpening.span, "value-if の then ブランチを閉じる「}」がありません。");
      }
      this.consume();

      const elseKeyword = this.peek();
      if (!elseKeyword || elseKeyword.kind !== "literal" || elseKeyword.choiceMarker || elseKeyword.literal.kind !== "choice" || elseKeyword.literal.raw !== "else") {
        return { kind: "valueIf", span: { start: keyword.span.start, end: thenClosing.span.end }, condition, thenBranch, elseBranch: null };
      }
      this.consume();
      const elseOpening = this.peek();
      if (!elseOpening || elseOpening.kind !== "leftBrace") {
        return fail("value-if-malformed-branch", elseOpening ? tokenSpan(elseOpening) : { start: this.boundaryEnd, end: this.boundaryEnd }, "value-if の else ブランチは「{ 式 }」の形で指定してください。");
      }
      this.consume();
      const elseBranch = this.parseTier(0);
      const elseClosing = this.peek();
      if (!elseClosing || elseClosing.kind !== "rightBrace") {
        return fail("value-if-malformed-branch", elseOpening.span, "value-if の else ブランチを閉じる「}」がありません。");
      }
      this.consume();
      return {
        kind: "valueIf",
        span: { start: keyword.span.start, end: elseClosing.span.end },
        condition,
        thenBranch,
        elseBranch
      };
    } finally {
      this.depth -= 1;
    }
  }

  private parseValueMatch(matchToken: Extract<ScalarExpressionToken, { kind: "literal" }>): ScalarExpressionAst {
    const keyword = matchToken.literal;
    if (keyword.kind !== "choice") return fail("value-match-malformed", keyword.span, "value-match の構文が不正です。");
    this.enterNesting(keyword.span);
    try {
      this.consume();
      const scrutinee = (() => {
        this.matchScrutineeDepth += 1;
        try {
          return this.peek()?.kind === "leftBrace"
            ? fail("value-match-missing-scrutinee", tokenSpan(this.peek()!), "match にはscrutinee式が必要です。")
            : this.parseTier(0);
        } finally { this.matchScrutineeDepth -= 1; }
      })();
      const opening = this.peek();
      if (!opening || opening.kind !== "leftBrace") {
        return fail("value-match-malformed", opening ? tokenSpan(opening) : { start: this.boundaryEnd, end: this.boundaryEnd }, "match には「{ ケース }」の本体が必要です。");
      }
      this.consume();
      const arms: ScalarValueMatchArmNode[] = [];
      for (;;) {
        const label = this.peek();
        if (!label) return fail("value-match-missing-closing-brace", opening.span, "match を閉じる「}」がありません。");
        if (label.kind === "rightBrace") {
          this.consume();
          return {
            kind: "valueMatch",
            span: { start: keyword.span.start, end: label.span.end },
            scrutinee,
            arms
          };
        }
        if (label.kind !== "literal" || label.literal.kind !== "choice") {
          return fail("value-match-malformed-arm", tokenSpan(label), "match ケースはchoice optionラベルで始めてください。");
        }
        const { raw: option } = label.literal;
        if (label.choiceMarker ? option === "none" : option !== "none" && option !== "some") {
          return fail("value-match-malformed-arm", label.literal.span, "choice の match ケースには「@」を付けてください。");
        }
        const binderToken = !label.choiceMarker && option === "some" ? this.peek(1) : null;
        const hasBinder = binderToken?.kind === "reference" && this.peek(2)?.kind === "arrow";
        if (hasBinder && binderToken.name === "module") {
          return fail("reserved-module-identifier", binderToken.nameSpan, "「module」は予約語です。宣言名を変更してください。");
        }
        const arrow = hasBinder ? this.peek(2) : this.peek(1);
        if (!arrow || arrow.kind !== "arrow") {
          return fail("value-match-missing-arrow", arrow ? tokenSpan(arrow) : { start: this.boundaryEnd, end: this.boundaryEnd }, "match ケースには「=>」が必要です。");
        }
        this.consume();
        if (hasBinder) this.consume();
        this.consume();
        const expression = this.parseTier(0);
        const binder = hasBinder && binderToken?.kind === "reference" ? binderToken : null;
        arms.push({
          label: label.literal.raw,
          labelSpan: label.literal.span,
          ...(label.choiceMarker ? { choiceMarker: true } : {}),
          ...(binder ? { binder: binder.name, binderSpan: binder.nameSpan } : {}),
          expression
        });
        const next = this.peek();
        if (!next) return fail("value-match-missing-closing-brace", opening.span, "match を閉じる「}」がありません。");
        if (next.kind === "rightBrace") continue;
        if (next.kind === "literal" && next.literal.kind === "choice" && (this.peek(1)?.kind === "arrow" || (next.literal.raw === "some" && this.peek(2)?.kind === "arrow"))) continue;
        return fail("value-match-malformed-arm", tokenSpan(next), "match ケースの式の後に次のchoice optionと「=>」または「}」が必要です。");
      }
    } finally {
      this.depth -= 1;
    }
  }

  private hasMatchBody(): boolean {
    let parenthesisDepth = 0;
    let bracketDepth = 0;
    for (const token of this.tokens.slice(this.index + 1)) {
      if (token.kind === "leftParen") {
        parenthesisDepth += 1;
        continue;
      }
      if (token.kind === "rightParen") {
        if (parenthesisDepth === 0) return false;
        parenthesisDepth -= 1;
        continue;
      }
      if (token.kind === "leftBracket") {
        bracketDepth += 1;
        continue;
      }
      if (token.kind === "rightBracket") {
        if (bracketDepth === 0) return false;
        bracketDepth -= 1;
        continue;
      }
      if (parenthesisDepth > 0 || bracketDepth > 0) continue;
      if (token.kind === "leftBrace") return true;
      if (token.kind === "rightBrace" || token.kind === "arrow" || token.kind === "comma") return false;
      if (token.kind === "operator" && !["!", "+", "-"].includes(token.value)) return false;
    }
    return false;
  }

  private parseCollectionIndex(reference: Extract<ScalarExpressionToken, { kind: "reference" }>): ScalarExpressionAst {
    const opening = this.consume();
    if (this.peek()?.kind === "rightBracket") return fail("empty-index", tokenSpan(opening), "collection index の式が必要です。");
    const index = this.parseTier(0);
    const closing = this.peek();
    if (!closing || closing.kind !== "rightBracket") return fail("unterminated-index", tokenSpan(opening), "閉じ括弧 ']' がありません。");
    this.consume();
    const property = this.peek();
    if (property?.kind === "postfixProperty") {
      this.consume();
      return {
        kind: "geometryProperty",
        span: { start: reference.span.start, end: property.span.end },
        elementNameSpan: reference.nameSpan,
        propertySpan: property.propertySpan,
        elementName: reference.name,
        property: property.property,
        occurrenceIndex: index,
        occurrenceIndexSpan: index.span,
        occurrenceRange: { start: tokenSpan(opening).start, end: tokenSpan(closing).end }
      };
    }
    return {
      kind: "collectionIndex",
      span: { start: reference.span.start, end: closing.span.end },
      nameSpan: reference.nameSpan,
      name: reference.name,
      index
    };
  }

  private projectAuthoredBuiltinOperands(name: string, args: ScalarCallArgumentNode[]): ScalarCallArgumentNode[] {
    if (!this.options.rolePostfix) return args;
    const signature = getBuiltinFunctionDefinition(name)?.signatures.find(candidate =>
      candidate.callingStyle === "named" ? args.every(argument => argument.kind === "named")
        : candidate.parameters.length === args.length && args.every(argument => argument.kind === "positional"));
    if (!signature) return args;
    return args.map((argument, index) => {
      const expected = signature.callingStyle === "named" && argument.kind === "named"
        ? signature.parameters.find(parameter => parameter.name === argument.name)?.type
        : signature.parameters[index]?.type;
      const { expression } = argument;
      if (expression.kind !== "referenceAccess") return argument;
      const isEndpoint = typeof expected === "object" && expected?.kind === "geometryEndpoint";
      const projected = isEndpoint || expected === "point" ? projectAuthoredBuiltinEndpoint(expression, expected === "point") : null;
      const indexed = expected === "point" || expected === "line" || expected === "path"
        ? projectAuthoredCollectionIndex(expression) : null;
      const member = expected === "point" || expected === "line" || expected === "path"
        ? projectAuthoredBuiltinGeometryMember(expression) : null;
      const operand = projected ?? indexed ?? member;
      return operand ? { ...argument, expression: operand } : argument;
    });
  }

  private parseCall(nameToken: Extract<ScalarExpressionToken, { kind: "literal" }>): ScalarExpressionAst {
    const nameLiteral = nameToken.literal;
    if (nameLiteral.kind !== "choice") return fail("missing-operand", nameLiteral.span, "式が必要です。");

    const opening = this.peek(1);
    if (!opening || opening.kind !== "leftParen") return fail("missing-operand", nameLiteral.span, "式が必要です。");
    this.enterNesting(opening.span);
    this.consume();
    this.consume();

    // The scalar parser owns the match/control syntax; a registered geometry
    // construction owns its own argument grammar (including coordinate tuples
    // and polyline arrays). Keep its exact span for the semantic construction
    // parser rather than trying to parse geometry arguments as scalar calls.
    if (this.options.allowOpaqueNamedCalls || (this.matchScrutineeDepth>0 &&
      !getBuiltinFunctionDefinition(nameLiteral.raw) && constructionSpecsFor(nameLiteral.raw).some(spec=>spec.pureValueInterface))) {
      for (let parenthesisDepth = 1; ; ) {
        const token = this.peek();
        if (!token) return fail("unterminated-group", opening.span, "閉じ括弧 ')' がありません。");
        this.consume();
        if (token.kind === "leftParen") {
          parenthesisDepth += 1;
        } else if (token.kind === "rightParen") {
          parenthesisDepth -= 1;
          if (parenthesisDepth === 0) {
            this.depth -= 1;
            return {
              kind: "call",
              span: { start: nameLiteral.span.start, end: token.span.end },
              nameSpan: nameLiteral.span,
              name: nameLiteral.raw,
              args: []
            };
          }
        }
      }
    }

    const args: ScalarCallArgumentNode[] = [];
    const closing = this.peek();
    if (closing?.kind === "rightParen") {
      this.consume();
      this.depth -= 1;
      return {
        kind: "call",
        span: { start: nameLiteral.span.start, end: closing.span.end },
        nameSpan: nameLiteral.span,
        name: nameLiteral.raw,
        args
      };
    }

    for (;;) {
      const namedName = this.peek();
      const namedColon = this.peek(1);
      let argument: ScalarCallArgumentNode;
      if (namedName?.kind === "literal" && !namedName.choiceMarker && namedName.literal.kind === "choice" && namedColon?.kind === "colon") {
        this.consume();
        this.consume();
        const expression = this.parseTier(0);
        argument = {
          kind: "named",
          span: { start: namedName.literal.span.start, end: expression.span.end },
          nameSpan: namedName.literal.span,
          name: namedName.literal.raw,
          expression
        };
      } else {
        const expression = this.parseTier(0);
        argument = { kind: "positional", span: expression.span, expression };
      }
      args.push(argument);

      const separator = this.peek();
      if (separator?.kind === "comma") {
        this.consume();
        const trailingClosing = this.peek();
        if (trailingClosing?.kind === "rightParen") {
          this.consume();
          this.depth -= 1;
          return {
            kind: "call",
            span: { start: nameLiteral.span.start, end: trailingClosing.span.end },
            nameSpan: nameLiteral.span,
            name: nameLiteral.raw,
            args: this.projectAuthoredBuiltinOperands(nameLiteral.raw, args)
          };
        }
        continue;
      }
      if (separator?.kind === "rightParen") {
        this.consume();
        this.depth -= 1;
        return {
          kind: "call",
          span: { start: nameLiteral.span.start, end: separator.span.end },
          nameSpan: nameLiteral.span,
          name: nameLiteral.raw,
          args: this.projectAuthoredBuiltinOperands(nameLiteral.raw, args)
        };
      }
      if (!separator) return fail("unterminated-group", opening.span, "閉じ括弧 ')' がありません。");
      return fail("trailing-token", tokenSpan(separator), "引数の区切りまたは閉じ括弧 ')' が必要です。");
    }
  }

  private enterNesting(span: ScalarSpan): void {
    this.depth += 1;
    if (this.depth > MAX_SCALAR_EXPRESSION_DEPTH) {
      fail("expression-depth-exceeded", span, `式のネストが深すぎます(上限 ${MAX_SCALAR_EXPRESSION_DEPTH})。`);
    }
  }

  private peek(offset = 0): ScalarExpressionToken | undefined {
    return this.tokens[this.index + offset];
  }

  private peekBinaryOperator(operators: readonly ScalarBinaryOperator[]): OperatorMatch | undefined {
    const token = this.peek();
    if (token?.kind !== "operator") return undefined;
    const operator = operators.find((candidate) => candidate === token.value);
    return operator ? { token, operator } : undefined;
  }

  private consume(): ScalarExpressionToken {
    const token = this.tokens[this.index];
    this.index += 1;
    return token;
  }
}

/**
 * Parses exactly the range `[span.start, span.end)` of `source` as a typed
 * scalar expression. Mirrors scanScalarLiteral's absolute-offset convention:
 * a future caller passes the full statement/document text plus the
 * initializer's span (e.g. `parseScalarExpression(logicalText, declaration.payloadSpans.initializer)`).
 *
 * Strictly exclusive result: on success `ast` is non-null && `diagnostics`
 * is empty; on any failure `ast` is `null` && `diagnostics` has exactly one
 * entry. There is no partial-AST-plus-diagnostic case - error recovery is
 * out of scope for this parser.
 */
export const parseScalarExpression = (
  source: string,
  span: ScalarSpan,
  options: ScalarExpressionParserOptions = {}
): ScalarExpressionParseResult => {
  const tokenized = tokenizeScalarExpression(source, span, { rolePostfix: options.rolePostfix,referencePickAuthoringMarkers:options.referencePickAuthoringMarkers });
  if (tokenized.error) {
    const { code, span: errorSpan, message } = tokenized.error;
    return { ast: null, diagnostics: [{ code, span: errorSpan, message }] };
  }

  try {
    const ast = new Parser(tokenized.tokens, span.end, options).parse();
    return { ast, diagnostics: [] };
  } catch (error) {
    if (error instanceof ParseFailure) return { ast: null, diagnostics: [error.diagnostic] };
    throw error;
  }
};
