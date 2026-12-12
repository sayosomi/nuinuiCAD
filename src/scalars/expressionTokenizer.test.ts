import { describe, expect, it } from "vitest";
import { tokenizeScalarExpression, type ScalarExpressionToken } from "@nuinuicad/nui-language";

const fullSpan = (source: string) => ({ start: 0, end: source.length });

const tokenizeOk = (source: string): readonly ScalarExpressionToken[] => {
  const result = tokenizeScalarExpression(source, fullSpan(source));
  if (result.error) throw new Error(`expected no tokenizer error, got ${JSON.stringify(result.error)}`);
  return result.tokens;
};

it("distinguishes an annotated index operand from indexing an annotated number", () => {
  const bad = "3(step: 1)[0]";
  expect(tokenizeScalarExpression(bad, fullSpan(bad), { rolePostfix: true }).error)
    .toMatchObject({ code: "invalid-number-literal-options", span: { start: 1, end: 10 } });
  const indexed = "values[2(step: 1)]";
  expect(tokenizeScalarExpression(indexed, fullSpan(indexed), { rolePostfix: true }).error).toBeNull();
});

describe("tokenizeScalarExpression / parens and operators", () => {
  it("tokenizes parentheses with exact spans", () => {
    expect(tokenizeOk("(")).toEqual([{ kind: "leftParen", span: { start: 0, end: 1 } }]);
    expect(tokenizeOk(")")).toEqual([{ kind: "rightParen", span: { start: 0, end: 1 } }]);
  });

  it("tokenizes comma separators with exact argument-list spans", () => {
    expect(tokenizeOk("max(1, 2)")).toEqual([
      { kind: "literal", literal: { kind: "choice", span: { start: 0, end: 3 }, raw: "max" } },
      { kind: "leftParen", span: { start: 3, end: 4 } },
      { kind: "literal", literal: { kind: "number", span: { start: 4, end: 5 }, raw: "1", value: 1 } },
      { kind: "comma", span: { start: 5, end: 6 } },
      { kind: "literal", literal: { kind: "number", span: { start: 7, end: 8 }, raw: "2", value: 2 } },
      { kind: "rightParen", span: { start: 8, end: 9 } }
    ]);
  });

  it("tokenizes match arrows as a distinct two-character token", () => {
    expect(tokenizeOk("@small => 5")).toEqual([
      { kind: "literal", literal: { kind: "choice", span: { start: 0, end: 6 }, raw: "small" }, choiceMarker: true },
      { kind: "arrow", span: { start: 7, end: 9 } },
      { kind: "literal", literal: { kind: "number", span: { start: 10, end: 11 }, raw: "5", value: 5 } }
    ]);
  });

  it("tokenizes a named argument colon without changing the identifier token", () => {
    expect(tokenizeOk("name: expression")).toEqual([
      { kind: "literal", literal: { kind: "choice", span: { start: 0, end: 4 }, raw: "name" } },
      { kind: "colon", span: { start: 4, end: 5 } },
      { kind: "reference", name: "expression", nameSpan: { start: 6, end: 16 }, span: { start: 6, end: 16 } }
    ]);
  });

  it("prefers the 2-char operator over splitting into two 1-char tokens", () => {
    expect(tokenizeOk(" and ")).toEqual([{ kind: "operator", value: "&&", span: { start: 1, end: 4 } }]);
    expect(tokenizeOk(" or ")).toEqual([{ kind: "operator", value: "||", span: { start: 1, end: 3 } }]);
    expect(tokenizeOk("==")).toEqual([{ kind: "operator", value: "==", span: { start: 0, end: 2 } }]);
    expect(tokenizeOk("!=")).toEqual([{ kind: "operator", value: "!=", span: { start: 0, end: 2 } }]);
    expect(tokenizeOk(">=")).toEqual([{ kind: "operator", value: ">=", span: { start: 0, end: 2 } }]);
    expect(tokenizeOk("<=")).toEqual([{ kind: "operator", value: "<=", span: { start: 0, end: 2 } }]);
  });

  it("disambiguates >= from > followed by a literal", () => {
    expect(tokenizeOk(">=5")).toEqual([
      { kind: "operator", value: ">=", span: { start: 0, end: 2 } },
      { kind: "literal", literal: { kind: "number", span: { start: 2, end: 3 }, raw: "5", value: 5 } }
    ]);
    expect(tokenizeOk(">5")).toEqual([
      { kind: "operator", value: ">", span: { start: 0, end: 1 } },
      { kind: "literal", literal: { kind: "number", span: { start: 1, end: 2 }, raw: "5", value: 5 } }
    ]);
  });

  it("tokenizes each 1-char operator with an exact span", () => {
    for (const operator of ["+", "-", "*", "/", "%", "^", "<", ">", "!"] as const) {
      expect(tokenizeOk(operator)).toEqual([{ kind: "operator", value: operator, span: { start: 0, end: 1 } }]);
    }
  });

  it("tokenizes power and remainder with exact source ranges", () => {
    expect(tokenizeOk("2 ^ 3")).toEqual([
      { kind: "literal", literal: { kind: "number", span: { start: 0, end: 1 }, raw: "2", value: 2 } },
      { kind: "operator", value: "^", span: { start: 2, end: 3 } },
      { kind: "literal", literal: { kind: "number", span: { start: 4, end: 5 }, raw: "3", value: 3 } }
    ]);
    expect(tokenizeOk("10 % 3")).toEqual([
      { kind: "literal", literal: { kind: "number", span: { start: 0, end: 2 }, raw: "10", value: 10 } },
      { kind: "operator", value: "%", span: { start: 3, end: 4 } },
      { kind: "literal", literal: { kind: "number", span: { start: 5, end: 6 }, raw: "3", value: 3 } }
    ]);
  });

  it("uses the Unicode identifier grammar for nui1 word-operator boundaries", () => {
    expect(tokenizeOk("and")).toEqual([{ kind: "operator", value: "&&", span: { start: 0, end: 3 } }]);
    expect(tokenizeOk("or")).toEqual([{ kind: "operator", value: "||", span: { start: 0, end: 2 } }]);
    expect(tokenizeOk("not")).toEqual([{ kind: "operator", value: "!", span: { start: 0, end: 3 } }]);

    for (const source of ["android", "notch", "orange", "and縫う", "縫うand", "not幅"]) {
      expect(tokenizeOk(source)).toEqual([
        { kind: "reference", name: source, nameSpan: fullSpan(source), span: fullSpan(source) }
      ]);
    }
  });

  it("skips whitespace including tabs and newlines", () => {
    expect(tokenizeOk(" \t1\n+\r2 ")).toEqual([
      { kind: "literal", literal: { kind: "number", span: { start: 2, end: 3 }, raw: "1", value: 1 } },
      { kind: "operator", value: "+", span: { start: 4, end: 5 } },
      { kind: "literal", literal: { kind: "number", span: { start: 6, end: 7 }, raw: "2", value: 2 } }
    ]);
  });

  it("reports an unrecognized bare character as an error, not a token", () => {
    const result = tokenizeScalarExpression("=", fullSpan("="));
    expect(result.tokens).toEqual([]);
    expect(result.error).toMatchObject({ code: "unexpected-token", span: { start: 0, end: 1 } });
  });
});

describe("tokenizeScalarExpression / bare and qualified references", () => {
  it("tokenizes a single ASCII reference with its exact span", () => {
    expect(tokenizeOk("width")).toEqual([
      { kind: "reference", name: "width", nameSpan: { start: 0, end: 5 }, span: { start: 0, end: 5 } }
    ]);
  });

  it("tokenizes a Unicode (Japanese) reference name", () => {
    expect(tokenizeOk("ラベル")).toEqual([
      { kind: "reference", name: "ラベル", nameSpan: { start: 0, end: 3 }, span: { start: 0, end: 3 } }
    ]);
  });

  it("allows underscore and digits after the first character", () => {
    expect(tokenizeOk("名前_1")).toEqual([
      { kind: "reference", name: "名前_1", nameSpan: { start: 0, end: 4 }, span: { start: 0, end: 4 } }
    ]);
  });

  it("errors with an exact span on a bare @ with no following name", () => {
    const result = tokenizeScalarExpression("@", fullSpan("@"));
    expect(result.tokens).toEqual([]);
    expect(result.error).toMatchObject({ code: "unexpected-token", span: { start: 0, end: 1 } });
  });

  it("errors when @ is followed by a character that cannot start an identifier", () => {
    const result = tokenizeScalarExpression("@(x)", fullSpan("@(x)"));
    expect(result.tokens).toEqual([]);
    expect(result.error).toMatchObject({ code: "unexpected-token", span: { start: 0, end: 1 } });
  });

  it("tokenizes Name.property as a typed geometry property reference", () => {
    const source = "AB.length";
    const result = tokenizeScalarExpression(source, fullSpan(source));
    expect(result.error).toBeNull();
    expect(result.tokens[0]).toMatchObject({ kind: "geometryProperty", elementName: "AB", property: "length", span: { start: 0, end: source.length } });
  });

  it("tokenizes a multi-segment property path", () => {
    const source = "AB.startPoint.x";
    const result = tokenizeScalarExpression(source, fullSpan(source));
    expect(result.tokens[0]).toMatchObject({ kind: "geometryProperty", property: "startPoint.x", span: { start: 0, end: source.length } });
  });

  it("tokenizes a qualified path without a property as one reference", () => {
    for (const source of ["foo::実高さ", "::実高さ"]) {
      expect(tokenizeOk(source)).toEqual([
        { kind: "reference", name: source, nameSpan: { start: 0, end: source.length }, span: { start: 0, end: source.length } }
      ]);
    }
  });

  it("tokenizes a qualified path with a property as one geometry-property head", () => {
    const elementName = "G::H::AB";
    const source = `${elementName}.endAngleDeg`;
    const result = tokenizeScalarExpression(source, fullSpan(source));
    expect(result.error).toBeNull();
    expect(result.tokens[0]).toEqual({
      kind: "geometryProperty",
      elementName,
      elementNameSpan: { start: 0, end: elementName.length },
      property: "endAngleDeg",
      propertySpan: { start: elementName.length + 1, end: source.length },
      span: { start: 0, end: source.length }
    });
  });

  it("reports an invalid scoped separator at its exact source position", () => {
    const source = "G:::AB.length";
    const result = tokenizeScalarExpression(source, fullSpan(source));
    expect(result.tokens).toEqual([]);
    expect(result.error).toMatchObject({ code: "unexpected-token", span: { start: source.indexOf("::"), end: source.indexOf("::") + 1 } });
  });

  it("continues tokenizing a property reference mid-expression", () => {
    const source = "1 + AB.length";
    const result = tokenizeScalarExpression(source, fullSpan(source));
    expect(result.tokens).toHaveLength(3);
    expect(result.tokens[2]).toMatchObject({ kind: "geometryProperty", span: { start: 4, end: source.length } });
  });

  it("tokenizes optional member access with exact operator and member spans", () => {
    const source = "piece.outline?.length ?? 0";
    const result = tokenizeScalarExpression(source, fullSpan(source));
    expect(result.error).toBeNull();
    expect(result.tokens).toEqual([
      {
        kind: "geometryProperty",
        elementName: "piece",
        elementNameSpan: { start: 0, end: 5 },
        property: "outline",
        propertySpan: { start: 6, end: 13 },
        span: { start: 0, end: 13 }
      },
      {
        kind: "optionalPostfixProperty",
        property: "length",
        propertySpan: { start: 15, end: 21 },
        operatorSpan: { start: 13, end: 15 },
        span: { start: 13, end: 21 }
      },
      { kind: "operator", value: "??", span: { start: 22, end: 24 } },
      { kind: "literal", literal: { kind: "number", span: { start: 25, end: 26 }, raw: "0", value: 0 } }
    ]);
  });

  it.each([
    ["Mark[0].length+1", "+"],
    ["Mark[0].length==1", "=="],
    ["Mark[0].length&&flag", "&&"]
  ] as const)("terminates an indexed postfix property before the %s operator", (source, operator) => {
    const result = tokenizeScalarExpression(source, fullSpan(source));
    expect(result.error).toBeNull();
    expect(result.tokens.find((token) => token.kind === "postfixProperty")).toMatchObject({ property: "length" });
    expect(result.tokens.find((token) => token.kind === "operator")).toMatchObject({ value: operator });
  });
});

describe("tokenizeScalarExpression / literal delegation", () => {
  it("delegates number/string/boolean/choice literals to scanScalarLiteral", () => {
    expect(tokenizeOk("42")).toEqual([
      { kind: "literal", literal: { kind: "number", span: { start: 0, end: 2 }, raw: "42", value: 42 } }
    ]);
    expect(tokenizeOk('"hi"')).toEqual([
      {
        kind: "literal",
        literal: { kind: "string", span: { start: 0, end: 4 }, quote: "\"", raw: "hi", cooked: "hi", escapes: [] }
      }
    ]);
    expect(tokenizeOk("true")).toEqual([
      { kind: "literal", literal: { kind: "boolean", span: { start: 0, end: 4 }, raw: "true", value: true } }
    ]);
    expect(tokenizeOk("@right")).toEqual([
      { kind: "literal", literal: { kind: "choice", span: { start: 0, end: 6 }, raw: "right" }, choiceMarker: true }
    ]);
  });

  it("propagates a literal-scan error, remapping invalid-literal-token to unexpected-token", () => {
    const result = tokenizeScalarExpression(".", fullSpan("."));
    expect(result.tokens).toEqual([]);
    expect(result.error).toMatchObject({ code: "unexpected-token" });
  });

  it("propagates an unterminated-string error unchanged, stopping at that point", () => {
    const source = '1 + "oops';
    const result = tokenizeScalarExpression(source, fullSpan(source));
    expect(result.tokens).toEqual([
      { kind: "literal", literal: { kind: "number", span: { start: 0, end: 1 }, raw: "1", value: 1 } },
      { kind: "operator", value: "+", span: { start: 2, end: 3 } }
    ]);
    expect(result.error).toMatchObject({ code: "unterminated-string", span: { start: 4, end: 9 } });
  });
});

describe("tokenizeScalarExpression / span boundaries", () => {
  it("only tokenizes within the given span, ignoring source outside it", () => {
    const source = "xx 1 + 2 yy";
    const result = tokenizeScalarExpression(source, { start: 3, end: 8 });
    expect(result.error).toBeNull();
    expect(result.tokens).toEqual([
      { kind: "literal", literal: { kind: "number", span: { start: 3, end: 4 }, raw: "1", value: 1 } },
      { kind: "operator", value: "+", span: { start: 5, end: 6 } },
      { kind: "literal", literal: { kind: "number", span: { start: 7, end: 8 }, raw: "2", value: 2 } }
    ]);
  });
});

describe("#2178 compact operators", () => {
  it.each([["n", "+", "3"], ["n", "-", "3"], ["n", "*", "3"], ["n", "/", "2"],
    ["n", "%", "3"], ["n", "^", "3"], ["幅", "+", "3"], ["n", "==", "2"], ["n", "!=", "3"],
    ["n", ">", "2"], ["n", "<=", "3"]])("keeps the bounded operand/operator/operand spans for %s%s%s", (left, operator, right) => {
    const start = 6;
    const expr = left + operator + right;
    const opStart = start + left.length, rightStart = opStart + operator.length, end = start + expr.length;
    const { tokens, error } = tokenizeScalarExpression("prefix" + expr + "suffix", { start, end });
    expect(error).toBeNull();
    expect(tokens).toEqual([
      { kind: "reference", name: left, span: { start, end: opStart }, nameSpan: { start, end: opStart } },
      { kind: "operator", value: operator, span: { start: opStart, end: rightStart } },
      { kind: "literal", literal: { kind: "number", raw: right, value: Number(right), span: { start: rightStart, end } } }
    ]);
  });
  it("retains compact precedence and optional/logical boundaries without swallowing later operators", () => {
    expect(tokenizeOk("n+3*2").filter(token => token.kind === "operator")).toEqual([
      { kind: "operator", value: "+", span: { start: 1, end: 2 } },
      { kind: "operator", value: "*", span: { start: 3, end: 4 } }
    ]);
    expect(tokenizeOk("rec?.value??n").map(token => token.kind)).toEqual([
      "reference", "optionalPostfixProperty", "operator", "reference"
    ]);
    expect(tokenizeOk("rec?.value??n").find(token => token.kind === "operator")).toMatchObject({
      value: "??", span: { start: 10, end: 12 }
    });
  });

  it.each([["n+3", "+"], ["AB.length-1", "-"], ["G::AB.length+1", "+"], ["::AB.length^2", "^"],
    ["Mark[0].length%3", "%"], ["n<=3", "<="], ["flag||other", "||"]])(
    "preserves the exact operator span in %s", (source, operator) => {
      const start = source.indexOf(operator);
      expect(tokenizeOk(source).find(token => token.kind === "operator"))
        .toEqual({ kind: "operator", value: operator, span: { start, end: start + operator.length } });
    }
  );
});
