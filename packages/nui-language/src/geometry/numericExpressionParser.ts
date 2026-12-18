import { scanDslNumericLiteralMetadata, type DslNumericLiteralMetadata } from "../dsl/dslNumericLiteralMetadata";
import type { ElementId } from "../types/geometry";
import { evaluateBuiltinFunction } from "../scalars/builtinFunctionSemantics";
import { getBuiltinConstantDefinition } from "../scalars/builtinConstants";
import type { NumericExpressionReference } from "./numericExpressionTypes";

export type NumericExpressionMeasurementFunctionName = "distance" | "angle" | "lineDistance";
export type NumericExpressionFunctionName = NumericExpressionMeasurementFunctionName | "sqrt";
export type ArithmeticOperator = "+" | "-" | "*" | "/";
export const isNumericArithmeticOperator = (token: unknown): token is ArithmeticOperator =>
  token === "+" || token === "-" || token === "*" || token === "/";
type ComparisonOperator = ">" | ">=" | "<" | "<=" | "==" | "!=";
type LogicalOperator = "&&" | "||";

type TokenSpan = { start: number; end: number };

export type Token = TokenSpan & (
  | { type: "number"; value: number; metadata?: DslNumericLiteralMetadata }
  | { type: "reference"; elementId: ElementId; property: string }
  | { type: "element"; elementId: ElementId }
  | { type: "localVariable"; variableId: string }
  | { type: "function"; name: NumericExpressionFunctionName }
  | { type: "operator"; value: ArithmeticOperator }
  | { type: "comparisonOperator"; value: ComparisonOperator }
  | { type: "logicalOperator"; value: LogicalOperator }
  | { type: "comma" }
  | { type: "leftParen" }
  | { type: "rightParen" }
);

const functionNames = new Map<string, NumericExpressionFunctionName>([
  ["distance", "distance"],
  ["距離", "distance"],
  ["angle", "angle"],
  ["角度", "angle"],
  ["lineDistance", "lineDistance"],
  ["点線距離", "lineDistance"],
  ["sqrt", "sqrt"]
]);

const piDefinition = getBuiltinConstantDefinition("pi");
const piMatchPattern = new RegExp(`^${piDefinition.name}(?=$|[\\s(),+*/<>!=&|])`);
const piMatch = (expression: string, index: number) =>
  expression.slice(index).match(piMatchPattern);

export const tokenize = (expression: string, authored = false): Token[] => {
  const tokens: Token[] = [];
  let index = 0;

  while (index < expression.length) {
    const char = expression[index];
    if (/\s/.test(char)) {
      index += 1;
      continue;
    }
    if (char === "(") {
      tokens.push({ type: "leftParen", start: index, end: index + 1 });
      index += 1;
      continue;
    }
    if (char === ")") {
      tokens.push({ type: "rightParen", start: index, end: index + 1 });
      index += 1;
      continue;
    }
    if (char === ",") {
      tokens.push({ type: "comma", start: index, end: index + 1 });
      index += 1;
      continue;
    }
    if (char === "+" || char === "-" || char === "*" || char === "/") {
      tokens.push({ type: "operator", value: char, start: index, end: index + 1 });
      index += 1;
      continue;
    }
    const logicalMatch = expression.slice(index).match(/^(&&|\|\|)/);
    if (logicalMatch) {
      tokens.push({
        type: "logicalOperator",
        value: logicalMatch[0] as LogicalOperator,
        start: index,
        end: index + logicalMatch[0].length
      });
      index += logicalMatch[0].length;
      continue;
    }
    const comparisonMatch = expression.slice(index).match(/^(>=|<=|==|!=|>|<)/);
    if (comparisonMatch) {
      tokens.push({
        type: "comparisonOperator",
        value: comparisonMatch[0] as ComparisonOperator,
        start: index,
        end: index + comparisonMatch[0].length
      });
      index += comparisonMatch[0].length;
      continue;
    }

    const numberMatch = expression.slice(index).match(/^\d+(?:\.\d+)?|^\.\d+/);
    if (numberMatch) {
      const end = index + numberMatch[0].length;
      const suffix = authored ? scanDslNumericLiteralMetadata(expression, end, expression.length) : null;
      if (suffix?.kind === "invalid") throw new Error(suffix.message);
      const metadata = suffix?.metadata;
      if (metadata && !/^(?:$|[\s),+*/<>=!&|-])/.test(expression.slice(metadata.span.end))) {
        throw new Error("数値リテラルの設定の後に余分なトークンがあります。");
      }
      tokens.push({
        type: "number", value: Number(numberMatch[0]), start: index, end,
        ...(metadata ? { metadata } : {})
      });
      index = metadata?.span.end ?? end;
      continue;
    }

    const localVariableMatch = expression.slice(index).match(/^@([^\s()+*/.<>!=&|]+)/);
    if (localVariableMatch) {
      tokens.push({
        type: "localVariable",
        variableId: localVariableMatch[1],
        start: index,
        end: index + localVariableMatch[0].length
      });
      index += localVariableMatch[0].length;
      continue;
    }

    const functionMatch = expression.slice(index).match(/^([^\s(),+*/.<>!=&|]+)\s*(?=\()/);
    const functionName = functionMatch ? functionNames.get(functionMatch[1]) : undefined;
    if (functionMatch && functionName) {
      tokens.push({ type: "function", name: functionName, start: index, end: index + functionMatch[1].length });
      index += functionMatch[1].length;
      continue;
    }

    const referenceMatch = expression
      .slice(index)
      .match(/^([^\s()+*/.<>!=&|]+)\.([^\s()+*/<>!=&|]+)/);
    if (referenceMatch) {
      const property = referenceMatch[2];
      tokens.push({
        type: "reference",
        elementId: referenceMatch[1],
        property,
        start: index,
        end: index + referenceMatch[0].length
      });
      index += referenceMatch[0].length;
      continue;
    }

    const constantMatch = piMatch(expression, index);
    if (constantMatch) {
      tokens.push({ type: "number", value: piDefinition.value, start: index, end: index + constantMatch[0].length });
      index += constantMatch[0].length;
      continue;
    }

    const elementMatch = expression.slice(index).match(/^([^\s(),+*/<>!=&|]+)/);
    if (elementMatch) {
      tokens.push({ type: "element", elementId: elementMatch[1], start: index, end: index + elementMatch[0].length });
      index += elementMatch[0].length;
      continue;
    }

    throw new Error(`式を解釈できません: ${expression.slice(index)}`);
  }

  return tokens;
};

/** Exact UTF-16 token interval in the runtime expression passed to tokenize. */
export type NumericArithmeticReductionSelection = Readonly<TokenSpan>;
export type NumericArithmeticReduction = { span: TokenSpan; value: number };

export class Parser {
  private index = 0;
  // Present only for the explicitly selected parse; normal instances allocate no trace state.
  declare private arithmeticObservation?: {
    operatorSpan: NumericArithmeticReductionSelection;
    consumedOperand?: true;
    reduction?: NumericArithmeticReduction;
  };

  constructor(
    private readonly tokens: Token[],
    private readonly referenceValue: (reference: NumericExpressionReference) => number,
    private readonly localVariableValue: (variableId: string) => number,
    private readonly functionValue: (
      name: NumericExpressionMeasurementFunctionName,
      args: ElementId[]
    ) => number,
    private readonly bareLocalVariableValue?: (name: string) => number | undefined
  ) {}

  parse() {
    const value = this.parseLogicalOr();
    if (this.index < this.tokens.length) throw new Error("式の末尾を解釈できません。");
    return value;
  }

  /** Uses the existing parse once. Geometry/attempt publication is the caller's responsibility. */
  parseWithSelectedArithmeticReduction(operatorSpan: NumericArithmeticReductionSelection, consumedOperand = false) {
    const observation: NonNullable<Parser["arithmeticObservation"]> = {
      operatorSpan, ...(consumedOperand ? { consumedOperand: true } : {})
    };
    this.arithmeticObservation = observation;
    // Install the group tap only for a selected consumed range. The shared
    // grammar still validates and consumes its own closing delimiter.
    if (consumedOperand) {
      const evaluateLogical = this.parseLogicalOr;
      this.parseLogicalOr = () => {
        const opening = this.tokens[this.index - 1];
        const preceding = this.tokens[this.index - 2];
        const value = evaluateLogical.call(this);
        const closing = this.tokens[this.index];
        if (opening?.type === "leftParen" && preceding?.type !== "function" && closing?.type === "rightParen" &&
            opening.start === operatorSpan.start && closing.end === operatorSpan.end && Number.isFinite(value)) {
          observation.reduction = { span: { start: opening.start, end: closing.end }, value };
        }
        return value;
      };
    }
    try {
      const value = this.parse();
      return Number.isFinite(value) && observation.reduction
        ? { value, arithmeticReduction: observation.reduction }
        : { value };
    } finally {
      if (consumedOperand) Reflect.deleteProperty(this, "parseLogicalOr");
      delete this.arithmeticObservation;
    }
  }

  private parseLogicalOr() {
    let value = this.parseLogicalAnd();
    while (this.peekLogicalOperator("||")) {
      this.consumeLogicalOperator();
      const right = this.parseLogicalAnd();
      value = value !== 0 || right !== 0 ? 1 : 0;
    }
    return value;
  }

  private parseLogicalAnd() {
    let value = this.parseComparison();
    while (this.peekLogicalOperator("&&")) {
      this.consumeLogicalOperator();
      const right = this.parseComparison();
      value = value !== 0 && right !== 0 ? 1 : 0;
    }
    return value;
  }

  private parseComparison() {
    const left = this.parseExpression();
    if (!this.peekComparisonOperator()) return left;

    const operator = this.consumeComparisonOperator();
    const right = this.parseExpression();
    const result =
      operator === ">" ? left > right :
      operator === ">=" ? left >= right :
      operator === "<" ? left < right :
      operator === "<=" ? left <= right :
      operator === "!=" ? left !== right :
      left === right;
    return result ? 1 : 0;
  }

  private parseExpression() {
    const observation = this.arithmeticObservation;
    const firstToken = observation ? this.tokens[this.index] : undefined;
    let value = this.parseTerm();
    while (this.peekOperator("+") || this.peekOperator("-")) {
      const token = observation ? this.tokens[this.index] : undefined;
      const operator = this.consumeOperator();
      const right = this.parseTerm();
      value = operator === "+" ? value + right : value - right;
      if (observation) this.observeArithmeticReduction(observation, firstToken, token, value);
    }
    return value;
  }

  private parseTerm() {
    const observation = this.arithmeticObservation;
    const firstToken = observation ? this.tokens[this.index] : undefined;
    let value = this.parseFactor();
    while (this.peekOperator("*") || this.peekOperator("/")) {
      const token = observation ? this.tokens[this.index] : undefined;
      const operator = this.consumeOperator();
      const right = this.parseFactor();
      if (operator === "/" && right === 0) throw new Error("0で割ることはできません。");
      value = operator === "*" ? value * right : value / right;
      if (observation) this.observeArithmeticReduction(observation, firstToken, token, value);
    }
    return value;
  }

  private observeArithmeticReduction(
    observation: NonNullable<Parser["arithmeticObservation"]>,
    first: Token | undefined, operator: Token | undefined, value: number
  ) {
    if (!first || !operator || !Number.isFinite(value)) return;
    const last = this.tokens[this.index - 1];
    if (!last) return;
    if (observation.consumedOperand ? first !== operator || first.start !== observation.operatorSpan.start ||
      last.end !== observation.operatorSpan.end : operator.start !== observation.operatorSpan.start ||
      operator.end !== observation.operatorSpan.end) return;
    observation.reduction = { span: { start: first.start, end: last.end }, value };
  }

  private parseFactor(): number {
    const token = this.consume();
    if (!token) throw new Error("式が途中で終わっています。");
    if (token.type === "number") {
      if (this.arithmeticObservation?.consumedOperand) this.observeArithmeticReduction(this.arithmeticObservation, token, token, token.value);
      return token.value;
    }
    if (token.type === "reference") return this.referenceValue(token);
    if (token.type === "localVariable") return this.localVariableValue(token.variableId);
    if (token.type === "element") {
      const value = this.bareLocalVariableValue?.(token.elementId);
      if (value !== undefined) return value;
    }
    if (token.type === "function") return this.parseFunctionCall(token.name);
    if (token.type === "operator" && (token.value === "+" || token.value === "-")) {
      const operand = this.parseFactor();
      const value = token.value === "+" ? operand : -operand;
      if (this.arithmeticObservation) this.observeArithmeticReduction(this.arithmeticObservation, token, token, value);
      return value;
    }
    if (token.type === "leftParen") {
      const value = this.parseLogicalOr();
      if (this.consume()?.type !== "rightParen") throw new Error("閉じ括弧がありません。");
      return value;
    }
    throw new Error("数値、参照、または括弧が必要です。");
  }

  private parseFunctionCall(name: NumericExpressionFunctionName) {
    if (name === "sqrt") return this.parseSqrtFunctionCall();
    return this.parseMeasurementFunctionCall(name);
  }

  private parseSqrtFunctionCall() {
    if (this.consume()?.type !== "leftParen") throw new Error("関数の開始括弧がありません。");
    const value = this.parseLogicalOr();
    if (this.consume()?.type !== "rightParen") throw new Error("閉じ括弧がありません。");
    const result = evaluateBuiltinFunction("sqrt", [value]);
    if (result.status === "error") {
      if (result.reason === "sqrt-negative-input") {
        throw new Error("sqrt の引数は0以上である必要があります。");
      }
      throw new Error("sqrt の計算結果が不正です。");
    }
    if (typeof result.value !== "number") throw new Error("sqrt の計算結果が不正です。");
    return result.value;
  }

  private parseMeasurementFunctionCall(name: NumericExpressionMeasurementFunctionName) {
    if (this.consume()?.type !== "leftParen") throw new Error("関数の開始括弧がありません。");

    const args: ElementId[] = [];
    while (true) {
      const token = this.consume();
      if (token?.type !== "element") throw new Error("関数の引数には要素名または要素IDが必要です。");
      args.push(token.elementId);

      const separator = this.consume();
      if (separator?.type === "rightParen") break;
      if (separator?.type !== "comma") throw new Error("関数の引数はカンマで区切ってください。");
    }

    return this.functionValue(name, args);
  }

  private peekOperator(value: ArithmeticOperator) {
    const token = this.tokens[this.index];
    return token?.type === "operator" && token.value === value;
  }

  private consumeOperator() {
    const token = this.consume();
    if (token?.type !== "operator") throw new Error("演算子が必要です。");
    return token.value;
  }

  private peekComparisonOperator() {
    return this.tokens[this.index]?.type === "comparisonOperator";
  }

  private consumeComparisonOperator() {
    const token = this.consume();
    if (token?.type !== "comparisonOperator") throw new Error("比較演算子が必要です。");
    return token.value;
  }

  private peekLogicalOperator(value: LogicalOperator) {
    const token = this.tokens[this.index];
    return token?.type === "logicalOperator" && token.value === value;
  }

  private consumeLogicalOperator() {
    const token = this.consume();
    if (token?.type !== "logicalOperator") throw new Error("論理演算子が必要です。");
    return token.value;
  }

  private consume() {
    const token = this.tokens[this.index];
    this.index += 1;
    return token;
  }
}

/**
 * Syntax-only validity check: does the expression tokenize && parse without
 * needing any real computed value? The stub callbacks always return 0 && are
 * never used to produce a real value, so this never requires evaluation,
 * computedGeometry — it only proves operator/paren/token
 * structure, independent of whether references resolve.
 */
export const numericExpressionSyntaxIsValid = (expression: string): boolean => {
  try {
    new Parser(tokenize(expression), () => 0, () => 0, () => 0).parse();
    return true;
  } catch {
    return false;
  }
};
