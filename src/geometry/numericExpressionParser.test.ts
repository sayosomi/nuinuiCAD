import { describe, expect, it } from "vitest";
import { findNumericExpressionLiteralSpanAt } from "@nuinuicad/nui-language";
import { normalizeNumericExpressionInput, Parser, tokenize } from "@nuinuicad/nui-language";

const evaluate = (expression: string) => new Parser(
  tokenize(expression),
  () => 7,
  () => 11,
  () => 13
).parse();

const legacyTokenShape = (expression: string) => tokenize(expression).map((token) => {
  const legacy = { ...token };
  Reflect.deleteProperty(legacy, "start");
  Reflect.deleteProperty(legacy, "end");
  return legacy;
});

it("#1831 preserves arithmetic precedence with source-only numeric annotations", () => {
  const input = normalizeNumericExpressionInput("8 - 3(step: 0.5, max: 10) * 2", []);
  expect(input).toBe("8 - 3 * 2");
  expect(evaluate(input)).toBe(2);
});

describe("numeric expression token spans", () => {
  it("adds source offsets without changing the existing tokenization or evaluation semantics", () => {
    const cases = [
      {
        expression: "-1 + 2 * 3",
        tokens: [
          { type: "operator", value: "-" },
          { type: "number", value: 1 },
          { type: "operator", value: "+" },
          { type: "number", value: 2 },
          { type: "operator", value: "*" },
          { type: "number", value: 3 }
        ],
        value: 5
      },
      {
        expression: "1-2 + -3",
        tokens: [
          { type: "number", value: 1 },
          { type: "operator", value: "-" },
          { type: "number", value: 2 },
          { type: "operator", value: "+" },
          { type: "operator", value: "-" },
          { type: "number", value: 3 }
        ],
        value: -4
      },
      {
        expression: "-(2 + 3) / +5",
        tokens: [
          { type: "operator", value: "-" },
          { type: "leftParen" },
          { type: "number", value: 2 },
          { type: "operator", value: "+" },
          { type: "number", value: 3 },
          { type: "rightParen" },
          { type: "operator", value: "/" },
          { type: "operator", value: "+" },
          { type: "number", value: 5 }
        ],
        value: -1
      }
    ];

    for (const { expression, tokens, value } of cases) {
      expect(legacyTokenShape(expression)).toEqual(tokens);
      expect(evaluate(expression)).toBe(value);
    }
    expect(tokenize("-1 + 2").map(({ start, end }) => ({ start, end }))).toEqual([
      { start: 0, end: 1 },
      { start: 1, end: 2 },
      { start: 3, end: 4 },
      { start: 5, end: 6 }
    ]);
  });
});

describe("legacy numeric sqrt", () => {
  it("keeps the existing negative-argument error", () => {
    expect(() => evaluate("sqrt(-1)")).toThrow("sqrt の引数は0以上である必要があります。");
  });

  it("uses shared sqrt semantics and rejects a non-finite argument", () => {
    const parser = new Parser(
      tokenize("sqrt(value.length)"),
      () => Number.POSITIVE_INFINITY,
      () => 0,
      () => 0
    );
    expect(() => parser.parse()).toThrow("sqrt の計算結果が不正です。");
  });

  it("continues to evaluate valid legacy sqrt expressions", () => {
    expect(evaluate("sqrt(9) + 1")).toBe(4);
  });
});

describe("legacy numeric pi constant", () => {
  it("reuses the canonical constant value while retaining the legacy number token", () => {
    expect(legacyTokenShape("pi")).toEqual([{ type: "number", value: Math.PI }]);
    expect(evaluate("2 * pi")).toBe(2 * Math.PI);
  });
});

describe("numeric expression literal spans", () => {
  it("selects only lexer-proven numeric literals, including contiguous unary signs", () => {
    expect(findNumericExpressionLiteralSpanAt("-0.5 + 2", { start: 1, end: 1 })).toEqual({ start: 0, end: 4 });
    expect(findNumericExpressionLiteralSpanAt("-0.5 + 2", { start: 7, end: 8 })).toEqual({ start: 7, end: 8 });
  });

  it("#2141 a binary operator is not a numeric value-step target at an adjacent terminal", () => {
    expect(findNumericExpressionLiteralSpanAt("12+3", { start: 2, end: 2 })).toEqual({ start: 0, end: 2 });
    expect(findNumericExpressionLiteralSpanAt("12+3", { start: 4, end: 4 })).toEqual({ start: 3, end: 4 });
  });

  it("rejects exponent, units, identifier fragments, and non-numeric tokens", () => {
    for (const expression of ["1e3", "10mm", "version 2", "@value1", "pi", "name2"]) {
      for (let position = 0; position <= expression.length; position += 1) {
        expect(findNumericExpressionLiteralSpanAt(expression, { start: position, end: position })).toBeNull();
      }
    }
  });
});

describe("#2152 same-parse additive reduction", () => {
  const parser = (expression: string, measurement = () => 3) =>
    new Parser(tokenize(expression), () => 7, () => 11, measurement);

  it("observes the selected cumulative reduction, not the final value or a repeated measurement", () => {
    const expression = "distance(A, B) + -12 + 1";
    let calls = 0;
    const measurement = () => { calls++; return 3; };
    expect(parser(expression, measurement).parseWithSelectedArithmeticReduction({ start: 15, end: 16 }))
      .toEqual({ value: -8, arithmeticReduction: { span: { start: 0, end: 20 }, value: -9 } });
    expect(calls).toBe(1);
    expect(parser(expression, measurement).parseWithSelectedArithmeticReduction({ start: 21, end: 22 }))
      .toEqual({ value: -8, arithmeticReduction: { span: { start: 0, end: 24 }, value: -8 } });
    expect(calls).toBe(2);
    expect(parser(expression).parse()).toBe(-8);
  });

  it("observes an authored unary sign but not wrong ranges or a finite child of an invalid root", () => {
    expect(parser("2 + -3").parseWithSelectedArithmeticReduction({ start: 2, end: 4 })).toEqual({ value: -1 });
    expect(parser("2 + -3").parseWithSelectedArithmeticReduction({ start: 4, end: 5 })).toEqual({
      value: -1, arithmeticReduction: { span: { start: 4, end: 6 }, value: -3 }
    });
    expect(() => parser("2 + 3 + 1 / 0").parseWithSelectedArithmeticReduction({ start: 2, end: 3 })).toThrow();
    expect(() => parser("2 + 3 4").parseWithSelectedArithmeticReduction({ start: 2, end: 3 })).toThrow();
    expect(parser("2 + 3 + distance(A, B)", () => Infinity)
      .parseWithSelectedArithmeticReduction({ start: 2, end: 3 })).toEqual({ value: Infinity });
  });
});
