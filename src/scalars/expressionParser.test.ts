import { describe, expect, it } from "vitest";
import { collectScalarExpressionReferences, isScalarExpressionCandidateSource, MAX_SCALAR_EXPRESSION_DEPTH, parseScalarExpression } from "@nuinuicad/nui-language";
import type { ScalarExpressionAst, ScalarExpressionDiagnostic } from "@nuinuicad/nui-language";

const fullSpan = (source: string) => ({ start: 0, end: source.length });

const parseOk = (source: string): ScalarExpressionAst => {
  const result = parseScalarExpression(source, fullSpan(source));
  if (!result.ast || result.diagnostics.length !== 0) {
    throw new Error(`expected a successful parse, got ${JSON.stringify(result)}`);
  }
  return result.ast;
};

const parseErr = (source: string): ScalarExpressionDiagnostic => {
  const result = parseScalarExpression(source, fullSpan(source));
  if (result.ast !== null || result.diagnostics.length !== 1) {
    throw new Error(`expected exactly one failure diagnostic, got ${JSON.stringify(result)}`);
  }
  return result.diagnostics[0];
};

describe("parseScalarExpression / exclusive success-failure contract", () => {
  it("returns a non-null ast and empty diagnostics on success", () => {
    const result = parseScalarExpression("1", fullSpan("1"));
    expect(result.ast).not.toBeNull();
    expect(result.diagnostics).toEqual([]);
  });

  it("returns a null ast and exactly one diagnostic on any failure, including trailing tokens", () => {
    const result = parseScalarExpression("1 2", fullSpan("1 2"));
    expect(result.ast).toBeNull();
    expect(result.diagnostics).toHaveLength(1);
    expect(result.diagnostics[0].code).toBe("trailing-token");
  });
});

describe("point offset operand syntax", () => {
  it("parses only in a geometry-value context and retains authored component spans", () => {
    const source = "Outer::P - (max(2, width) * 3, -height)";
    expect(parseScalarExpression(source, fullSpan(source)).ast).toBeNull();
    const parsed = parseScalarExpression(source, fullSpan(source), { allowPointOffsetPair: true });
    expect(parsed.diagnostics).toEqual([]);
    expect(parsed.ast?.kind).toBe("pointOffset");
    if (parsed.ast?.kind !== "pointOffset") throw new Error("expected a point offset");
    expect(parsed.ast.operator).toBe("-");
    expect([parsed.ast.from, parsed.ast.dx, parsed.ast.dy].map(node => source.slice(node.span.start, node.span.end)))
      .toEqual(["Outer::P", "max(2, width) * 3", "-height"]);
  });

  it.each(["P + (1,)", "P - (,1)", "P + (1, 2, 3)", "P - (1, 2"])("rejects malformed offset %s", source => {
    expect(parseScalarExpression(source, fullSpan(source), { allowPointOffsetPair: true }).ast).toBeNull();
  });

  it("does not reinterpret a regular grouped scalar addition", () => {
    const source = "2 + (max(1, 2)) * 3";
    expect(parseScalarExpression(source, fullSpan(source), { allowPointOffsetPair: true }))
      .toEqual(parseScalarExpression(source, fullSpan(source)));
  });
});

describe("parseScalarExpression / literal nodes", () => {
  it("parses a number literal", () => {
    expect(parseOk("42")).toEqual({ kind: "numberLiteral", span: { start: 0, end: 2 }, value: 42 });
  });

  it("#1831 keeps number annotations out of scalar expression semantics", () => {
    const source = "8 - 3(step: 0.5, max: 10)";
    const ast = parseOk(source);
    expect(ast).toMatchObject({
      kind: "binary", operator: "-",
      left: { kind: "numberLiteral", value: 8 },
      right: { kind: "numberLiteral", value: 3, span: { start: 4, end: source.length } }
    });
    expect(collectScalarExpressionReferences(ast)).toEqual([]);
  });

  it.each(["5()", "5(step: 0)", "5(step: 1, step: 2)", "5(min: 10, max: 1)",
    "5(step: -1)", "5(step: 1e999)", "5(min: 1e999)", "5(step: 1 + 2)", "5(step: (1))",
    "5(step: 1)6", "5(step: 1).2", "5(unknown: 1)", "5(step: 1", "pi(step: 1)", "(5)(step: 1)"
  ])("#1831 rejects metadata on invalid syntax: %s", source => {
    expect(parseErr(source).span.start).toBeGreaterThanOrEqual(0);
  });

  it.each(['"5"(step: 1)', "Base.x(step: 1)"])("#1831 forbids a numeric suffix on %s", source => {
    expect(parseErr(source)).toMatchObject({ code: "invalid-number-literal-options", span: { start: source.indexOf("("), end: source.length } });
  });

  it("#1831 leaves annotation-like spelling inside a quoted scalar", () => {
    expect(parseOk('"5(step: 0)"')).toMatchObject({ kind: "stringLiteral", value: "5(step: 0)" });
  });

  it("lowers the pi spelling through the ordinary number literal node", () => {
    expect(parseOk("pi")).toEqual({ kind: "numberLiteral", span: { start: 0, end: 2 }, value: Math.PI });
  });

  it("does not parse pi() as a builtin function form", () => {
    expect(parseErr("pi()").code).toBe("trailing-token");
  });

  it("parses a double- and single-quoted string literal", () => {
    expect(parseOk('"hello"')).toEqual({ kind: "stringLiteral", span: { start: 0, end: 7 }, value: "hello" });
    expect(parseOk("'hello'")).toEqual({ kind: "stringLiteral", span: { start: 0, end: 7 }, value: "hello" });
  });

  it("parses boolean literals", () => {
    expect(parseOk("true")).toEqual({ kind: "booleanLiteral", span: { start: 0, end: 4 }, value: true });
    expect(parseOk("false")).toEqual({ kind: "booleanLiteral", span: { start: 0, end: 5 }, value: false });
  });

  it("parses none as the first-class absence node", () => {
    expect(parseOk("none")).toEqual({ kind: "noneLiteral", span: { start: 0, end: 4 } });
  });

  it("parses a sigiled choice token as an unresolved node, guessing no type", () => {
    expect(parseOk("@right")).toEqual({ kind: "unresolvedChoiceLiteral", span: { start: 0, end: 6 }, raw: "right" });
  });

  it("parses ?? at the loosest binary precedence with exact source spans", () => {
    const source = "value ?? 10 + 2";
    expect(parseOk(source)).toEqual({
      kind: "binary",
      operator: "??",
      span: { start: 0, end: source.length },
      left: { kind: "reference", span: { start: 0, end: 5 }, nameSpan: { start: 0, end: 5 }, name: "value" },
      right: {
        kind: "binary",
        operator: "+",
        span: { start: 9, end: source.length },
        left: { kind: "numberLiteral", span: { start: 9, end: 11 }, value: 10 },
        right: { kind: "numberLiteral", span: { start: 14, end: 15 }, value: 2 }
      }
    });
    expect(isScalarExpressionCandidateSource(source)).toBe(true);
  });

  it("parses optional member access as a first-class node without consuming ??", () => {
    const source = "piece.outline?.length ?? 0";
    expect(parseOk(source)).toEqual({
      kind: "binary",
      operator: "??",
      span: fullSpan(source),
      left: {
        kind: "optionalMember",
        span: { start: 0, end: 21 },
        receiver: {
          kind: "geometryProperty",
          span: { start: 0, end: 13 },
          elementNameSpan: { start: 0, end: 5 },
          propertySpan: { start: 6, end: 13 },
          elementName: "piece",
          property: "outline"
        },
        operatorSpan: { start: 13, end: 15 },
        memberSpan: { start: 15, end: 21 },
        member: "length"
      },
      right: { kind: "numberLiteral", span: { start: 25, end: 26 }, value: 0 }
    });
  });

  describe("string escapes (Task 09 delegation)", () => {
    const cases: Array<[string, string]> = [
      ["\\\\", "\\"],
      ['\\"', "\""],
      ["\\'", "'"],
      ["\\n", "\n"],
      ["\\r", "\r"],
      ["\\t", "\t"],
      ["\\{", "{"],
      ["\\}", "}"]
    ];

    it.each(cases)("unescapes %j inside a parsed string literal", (raw, cooked) => {
      const source = `"x${raw}y"`;
      const ast = parseOk(source);
      expect(ast).toMatchObject({ kind: "stringLiteral", value: `x${cooked}y` });
    });
  });
});

describe("parseScalarExpression / scalar value-if", () => {
  it("parses the inline value-if form with source spans for all branches", () => {
    const source = "if (flag) { 10 } else { 20 }";
    expect(parseOk(source)).toEqual({
      kind: "valueIf",
      span: { start: 0, end: source.length },
      condition: {
        kind: "reference",
        span: { start: 4, end: 8 },
        nameSpan: { start: 4, end: 8 },
        name: "flag"
      },
      thenBranch: { kind: "numberLiteral", span: { start: 12, end: 14 }, value: 10 },
      elseBranch: { kind: "numberLiteral", span: { start: 24, end: 26 }, value: 20 }
    });
  });

  it("allows nested value-if expressions in branch expression positions", () => {
    const ast = parseOk("if (true) { if (false) { 1 } else { 2 } } else { 3 }");
    expect(ast.kind).toBe("valueIf");
    if (ast.kind !== "valueIf") return;
    expect(ast.thenBranch.kind).toBe("valueIf");
    expect(ast.elseBranch).toMatchObject({ kind: "numberLiteral", value: 3 });
  });

  it("represents an omitted else while retaining malformed branch diagnostics", () => {
    expect(parseOk("if (true) { 10 }")).toMatchObject({ kind: "valueIf", elseBranch: null });
    expect(parseErr("if (true) 10 else { 20 }").code).toBe("value-if-malformed-branch");
  });

  it("recognizes value-if source as a typed scalar expression candidate", () => {
    expect(isScalarExpressionCandidateSource("if (flag) { 10 } else { 20 }")).toBe(true);
  });
});

describe("parseScalarExpression / exhaustive choice value-match", () => {
  it("parses an authored optional some binder", () => {
    expect(parseOk("match note { none => 0 some note => note }")).toMatchObject({
      kind: "valueMatch",
      arms: [
        { label: "none" },
        { label: "some", binder: "note", expression: { kind: "reference", name: "note" } }
      ]
    });
  });
  it("parses an inline match with exact scrutinee, arm-label, and result spans", () => {
    const source = "match size { @small => 5 @large => 10 }";
    expect(parseOk(source)).toEqual({
      kind: "valueMatch",
      span: fullSpan(source),
      scrutinee: {
        kind: "reference",
        span: { start: 6, end: 10 },
        nameSpan: { start: 6, end: 10 },
        name: "size"
      },
      arms: [
        {
          label: "small",
          choiceMarker: true,
          labelSpan: { start: 13, end: 19 },
          expression: { kind: "numberLiteral", span: { start: 23, end: 24 }, value: 5 }
        },
        {
          label: "large",
          choiceMarker: true,
          labelSpan: { start: 25, end: 31 },
          expression: { kind: "numberLiteral", span: { start: 35, end: 37 }, value: 10 }
        }
      ]
    });
  });

  it("allows value-if and value-match nesting in arm result positions", () => {
    const ast = parseOk("match size { @small => if (flag) { 5 } else { 6 } @large => 7 }");
    expect(ast.kind).toBe("valueMatch");
    if (ast.kind !== "valueMatch") return;
    expect(ast.arms[0]?.expression.kind).toBe("valueIf");
    expect(parseOk("if (true) { match size { @small => 1 @large => 2 } } else { 3 }")).toMatchObject({
      kind: "valueIf",
      thenBranch: { kind: "valueMatch" }
    });
  });

  it("recognizes match as a scalar expression candidate and rejects malformed arms", () => {
    expect(isScalarExpressionCandidateSource("match size { @small => 5 @large => 10 }")).toBe(true);
    expect(parseErr("match size { @small > 5 }").code).toBe("value-match-missing-arrow");
    expect(parseErr("match size { @small => 5").code).toBe("value-match-missing-closing-brace");
  });

  it("treats a bare match as a reference outside value-match syntax", () => {
    expect(isScalarExpressionCandidateSource("match")).toBe(false);
    expect(parseOk("match")).toEqual({
      kind: "reference",
      span: { start: 0, end: 5 },
      nameSpan: { start: 0, end: 5 },
      name: "match"
    });
    expect(parseOk("if (true) { match } else { other }")).toMatchObject({
      kind: "valueIf",
      thenBranch: { kind: "reference", name: "match" }
    });
    expect(parseOk("match == match")).toMatchObject({
      kind: "binary",
      operator: "==",
      left: { kind: "reference", name: "match" },
      right: { kind: "reference", name: "match" }
    });
  });
});

describe("parseScalarExpression / qualifiedName reference", () => {
  it("parses a single ASCII reference with the full lexical nameSpan", () => {
    expect(parseOk("width")).toEqual({
      kind: "reference",
      span: { start: 0, end: 5 },
      nameSpan: { start: 0, end: 5 },
      name: "width"
    });
  });

  it("parses a Unicode (Japanese) reference name", () => {
    expect(parseOk("ラベル")).toEqual({
      kind: "reference",
      span: { start: 0, end: 3 },
      nameSpan: { start: 0, end: 3 },
      name: "ラベル"
    });
  });

  it.each(["foo::実高さ", "::foo::実高さ"])("parses a qualified reference path without resolving its namespace", (source) => {
    expect(parseOk(source)).toEqual({
      kind: "reference",
      span: { start: 0, end: source.length },
      nameSpan: { start: 0, end: source.length },
      name: source
    });
  });

  it("parses a collection index as an expression with an independently parsed numeric index", () => {
    expect(parseOk("marks[index + 1]")).toEqual({
      kind: "collectionIndex",
      span: { start: 0, end: 16 },
      nameSpan: { start: 0, end: 5 },
      name: "marks",
      index: {
        kind: "binary",
        span: { start: 6, end: 15 },
        operator: "+",
        left: {
          kind: "reference",
          span: { start: 6, end: 11 },
          nameSpan: { start: 6, end: 11 },
          name: "index"
        },
        right: { kind: "numberLiteral", span: { start: 14, end: 15 }, value: 1 }
      }
    });
  });

  it("parses an index after a collection-valued field on an indexed record with exact ranges", () => {
    const source = "records[0].xs[1]";
    expect(parseOk(source)).toEqual({
      kind: "recordFieldCollectionIndex",
      span: fullSpan(source),
      receiver: {
        kind: "geometryProperty",
        span: { start: 0, end: 13 },
        elementNameSpan: { start: 0, end: 7 },
        propertySpan: { start: 11, end: 13 },
        elementName: "records",
        property: "xs",
        occurrenceIndex: { kind: "numberLiteral", span: { start: 8, end: 9 }, value: 0 },
        occurrenceIndexSpan: { start: 8, end: 9 },
        occurrenceRange: { start: 7, end: 10 }
      },
      index: { kind: "numberLiteral", span: { start: 14, end: 15 }, value: 1 },
      indexRange: { start: 13, end: 16 }
    });
  });

  it("keeps both index expressions in source order and does not generalize indexing to arbitrary receivers", () => {
    const source = "records[recordIndex].xs[fieldIndex + 1]";
    const ast = parseOk(source);
    expect(ast).toMatchObject({
      kind: "recordFieldCollectionIndex",
      receiver: {
        kind: "geometryProperty",
        occurrenceIndex: { kind: "reference", name: "recordIndex" }
      },
      index: {
        kind: "binary",
        operator: "+",
        left: { kind: "reference", name: "fieldIndex" },
        right: { kind: "numberLiteral", value: 1 }
      }
    });
    expect(collectScalarExpressionReferences(ast)).toEqual([
      {
        name: "recordIndex",
        span: { start: source.indexOf("recordIndex"), end: source.indexOf("recordIndex") + "recordIndex".length }
      },
      {
        name: "fieldIndex",
        span: { start: source.indexOf("fieldIndex"), end: source.indexOf("fieldIndex") + "fieldIndex".length }
      }
    ]);
    expect(parseErr("(value)[0]").code).toBe("trailing-token");
  });

  it.each([
    ["Mark[0].length+1", "+", { kind: "numberLiteral", value: 1 }],
    ["Mark[0].length==1", "==", { kind: "numberLiteral", value: 1 }],
    ["Mark[0].length&&flag", "&&", { kind: "reference", name: "flag" }]
  ] as const)("keeps an indexed geometry property separate from the immediate %s operator", (source, operator, right) => {
    expect(parseOk(source)).toMatchObject({
      kind: "binary",
      operator,
      left: {
        kind: "geometryProperty",
        elementName: "Mark",
        property: "length",
        occurrenceIndex: { kind: "numberLiteral", value: 0 }
      },
      right
    });
  });

  it.each(["marks[]", "marks[0"])("rejects malformed collection index syntax %j", (source) => {
    expect(parseErr(source).code).toBe(source.endsWith("[]") ? "empty-index" : "unterminated-index");
  });
});

describe("parseScalarExpression / unary", () => {
  it("parses unary !", () => {
    expect(parseOk("!true")).toEqual({
      kind: "unary",
      operator: "!",
      span: { start: 0, end: 5 },
      operand: { kind: "booleanLiteral", span: { start: 1, end: 5 }, value: true }
    });
  });

  it("is right-associative for chained unary !", () => {
    const ast = parseOk("!!true");
    expect(ast).toMatchObject({
      kind: "unary",
      operator: "!",
      operand: { kind: "unary", operator: "!", operand: { kind: "booleanLiteral", value: true } }
    });
  });

  it("is right-associative for chained unary -", () => {
    const ast = parseOk("--5");
    expect(ast).toMatchObject({
      kind: "unary",
      operator: "-",
      operand: { kind: "unary", operator: "-", operand: { kind: "numberLiteral", value: 5 } }
    });
  });

  it("parses unary + and - over a reference", () => {
    expect(parseOk("-x")).toMatchObject({ kind: "unary", operator: "-", operand: { kind: "reference", name: "x" } });
    expect(parseOk("+x")).toMatchObject({ kind: "unary", operator: "+", operand: { kind: "reference", name: "x" } });
  });
});

describe("parseScalarExpression / named calls", () => {
  it.each(["abs(-1)", "max(1, 2)", "round(12.34, 1)", "roundTo(length, 0.5)", "foo(10)", "unknownFunction(10)", "foo()", "関数(10)"]) (
    "parses %j without builtin-name resolution",
    (source) => {
      expect(parseScalarExpression(source, fullSpan(source)).diagnostics).toEqual([]);
      expect(parseScalarExpression(source, fullSpan(source)).ast).toMatchObject({ kind: "call" });
    }
  );

  it("parses nested calls and multiline arguments", () => {
    const source = "max(\n  abs(a),\n  round(b, 2)\n)";
    expect(parseOk(source)).toMatchObject({
      kind: "call",
      name: "max",
      args: [
        { kind: "positional", expression: { kind: "call", name: "abs", args: [{ kind: "positional", expression: { kind: "reference", name: "a" } }] } },
        { kind: "positional", expression: { kind: "call", name: "round", args: [{ kind: "positional", expression: { kind: "reference", name: "b" } }, { kind: "positional", expression: { kind: "numberLiteral", value: 2 } }] } }
      ]
    });
  });

  it("wraps positional arguments with their source spans", () => {
    expect(parseOk("atan2(1, 0)")).toMatchObject({
      kind: "call",
      args: [
        { kind: "positional", span: { start: 6, end: 7 }, expression: { kind: "numberLiteral", value: 1 } },
        { kind: "positional", span: { start: 9, end: 10 }, expression: { kind: "numberLiteral", value: 0 } }
      ]
    });
  });

  it("parses named arguments with nameSpan and preserves reversed source order", () => {
    const source = "unknown(\n  second: 2,\n  first: 1,\n)";
    expect(parseOk(source)).toMatchObject({
      kind: "call",
      args: [
        {
          kind: "named",
          name: "second",
          nameSpan: { start: 11, end: 17 },
          expression: { kind: "numberLiteral", value: 2 }
        },
        {
          kind: "named",
          name: "first",
          nameSpan: { start: 24, end: 29 },
          expression: { kind: "numberLiteral", value: 1 }
        }
      ]
    });
  });

  it("allows trailing commas for positional and named calls", () => {
    expect(parseOk("atan2(1, 0,)")).toMatchObject({ kind: "call", args: [{ kind: "positional" }, { kind: "positional" }] });
    expect(parseOk("unknown(first: 1, second: 2,)")).toMatchObject({ kind: "call", args: [{ kind: "named" }, { kind: "named" }] });
  });

  it("parses mixed positional and named syntax without resolving its semantics", () => {
    expect(parseOk("unknown(1, second: 2)")).toMatchObject({
      kind: "call",
      args: [{ kind: "positional" }, { kind: "named", name: "second" }]
    });
  });

  it("keeps calls at primary precedence", () => {
    expect(parseOk("1 + max(2, 3) * 4")).toMatchObject({
      kind: "binary",
      operator: "+",
      left: { value: 1 },
      right: { kind: "binary", operator: "*", left: { kind: "call", name: "max" }, right: { value: 4 } }
    });
    expect(parseOk("-max(1, 2)")).toMatchObject({ kind: "unary", operator: "-", operand: { kind: "call", name: "max" } });
    expect(parseOk("max(1 + 2, 3 * 4)")).toMatchObject({
      kind: "call",
      args: [
        { kind: "positional", expression: { kind: "binary", operator: "+" } },
        { kind: "positional", expression: { kind: "binary", operator: "*" } }
      ]
    });
  });

  it("preserves the call, name, and argument spans", () => {
    const source = "max(1, abs(2))";
    expect(parseOk(source)).toEqual({
      kind: "call",
      span: { start: 0, end: source.length },
      nameSpan: { start: 0, end: 3 },
      name: "max",
      args: [
        { kind: "positional", span: { start: 4, end: 5 }, expression: { kind: "numberLiteral", span: { start: 4, end: 5 }, value: 1 } },
        {
          kind: "positional",
          span: { start: 7, end: 13 },
          expression: {
            kind: "call",
            span: { start: 7, end: 13 },
            nameSpan: { start: 7, end: 10 },
            name: "abs",
            args: [{ kind: "positional", span: { start: 11, end: 12 }, expression: { kind: "numberLiteral", span: { start: 11, end: 12 }, value: 2 } }]
          }
        }
      ]
    });
  });

  it("recognizes only identifier-plus-paren fragments as expression candidates", () => {
    expect(isScalarExpressionCandidateSource("foo(10)")).toBe(true);
    expect(isScalarExpressionCandidateSource("foo (10)")).toBe(true);
    expect(isScalarExpressionCandidateSource("foo")).toBe(false);
  });
});

describe("parseScalarExpression / precedence and associativity", () => {
  it("binds * tighter than +", () => {
    const ast = parseOk("1 + 2 * 3");
    expect(ast).toMatchObject({
      kind: "binary",
      operator: "+",
      left: { kind: "numberLiteral", value: 1 },
      right: { kind: "binary", operator: "*", left: { value: 2 }, right: { value: 3 } }
    });
  });

  it("parses power as a right-associative operator", () => {
    expect(parseOk("2 ^ 3 ^ 2")).toEqual({
      kind: "binary",
      operator: "^",
      span: { start: 0, end: 9 },
      left: { kind: "numberLiteral", span: { start: 0, end: 1 }, value: 2 },
      right: {
        kind: "binary",
        operator: "^",
        span: { start: 4, end: 9 },
        left: { kind: "numberLiteral", span: { start: 4, end: 5 }, value: 3 },
        right: { kind: "numberLiteral", span: { start: 8, end: 9 }, value: 2 }
      }
    });
  });

  it("places power above unary while allowing a unary right operand", () => {
    expect(parseOk("-2 ^ 2")).toMatchObject({
      kind: "unary",
      operator: "-",
      operand: { kind: "binary", operator: "^", left: { value: 2 }, right: { value: 2 } }
    });
    expect(parseOk("(-2) ^ 2")).toMatchObject({
      kind: "binary",
      operator: "^",
      left: { kind: "group", expression: { kind: "unary", operator: "-", operand: { value: 2 } } },
      right: { value: 2 }
    });
    expect(parseOk("2 ^ -2")).toMatchObject({
      kind: "binary",
      operator: "^",
      left: { value: 2 },
      right: { kind: "unary", operator: "-", operand: { value: 2 } }
    });
  });

  it("left-associates remainder with multiplication and division", () => {
    expect(parseOk("20 % 6 % 4")).toMatchObject({
      kind: "binary",
      operator: "%",
      left: { kind: "binary", operator: "%", left: { value: 20 }, right: { value: 6 } },
      right: { value: 4 }
    });
    expect(parseOk("2 * 3 ^ 2")).toMatchObject({
      kind: "binary",
      operator: "*",
      left: { value: 2 },
      right: { kind: "binary", operator: "^", left: { value: 3 }, right: { value: 2 } }
    });
    expect(parseOk("10 + 7 % 4 * 2")).toMatchObject({
      kind: "binary",
      operator: "+",
      left: { value: 10 },
      right: {
        kind: "binary",
        operator: "*",
        left: { kind: "binary", operator: "%", left: { value: 7 }, right: { value: 4 } },
        right: { value: 2 }
      }
    });
  });

  it("binds + tighter than comparison", () => {
    const ast = parseOk("1 + 2 < 3 + 4");
    expect(ast).toMatchObject({
      kind: "binary",
      operator: "<",
      left: { kind: "binary", operator: "+", left: { value: 1 }, right: { value: 2 } },
      right: { kind: "binary", operator: "+", left: { value: 3 }, right: { value: 4 } }
    });
  });

  it("binds comparison tighter than equality", () => {
    const ast = parseOk("1 < 2 == true");
    expect(ast).toMatchObject({
      kind: "binary",
      operator: "==",
      left: { kind: "binary", operator: "<", left: { value: 1 }, right: { value: 2 } },
      right: { kind: "booleanLiteral", value: true }
    });
  });

  it("binds equality tighter than  and ", () => {
    const ast = parseOk("1 == 1  and  true");
    expect(ast).toMatchObject({
      kind: "binary",
      operator: "&&",
      left: { kind: "binary", operator: "==" },
      right: { kind: "booleanLiteral", value: true }
    });
  });

  it("binds  and  tighter than  or ", () => {
    const ast = parseOk("true  or  false  and  false");
    expect(ast).toMatchObject({
      kind: "binary",
      operator: "||",
      left: { kind: "booleanLiteral", value: true },
      right: { kind: "binary", operator: "&&" }
    });
  });

  it("binds ! tighter than arithmetic (unary applies to the immediate operand only)", () => {
    const ast = parseOk("!true == false");
    expect(ast).toMatchObject({
      kind: "binary",
      operator: "==",
      left: { kind: "unary", operator: "!", operand: { value: true } },
      right: { kind: "booleanLiteral", value: false }
    });
  });

  it("accepts nui1 word operators while retaining the internal operator representation", () => {
    const ast = parseOk("a or b and not c");
    expect(ast).toMatchObject({
      kind: "binary",
      operator: "||",
      right: {
        kind: "binary",
        operator: "&&",
        right: { kind: "unary", operator: "!", operand: { kind: "reference", name: "c" } }
      }
    });
    expect(parseOk("(a and b) or c")).toMatchObject({
      kind: "binary",
      operator: "||",
      left: { kind: "group", expression: { kind: "binary", operator: "&&" } }
    });
  });

  it("does not split Unicode choice literals that contain a word-operator spelling", () => {
    for (const name of ["and縫う", "縫うand", "not幅"]) {
      const source = `@${name}`;
      expect(parseOk(source)).toEqual({
        kind: "unresolvedChoiceLiteral",
        raw: name,
        span: { start: 0, end: source.length }
      });
    }
  });

  it("left-associates a chain of + and -", () => {
    const ast = parseOk("1 - 2 - 3");
    expect(ast).toMatchObject({
      kind: "binary",
      operator: "-",
      left: { kind: "binary", operator: "-", left: { value: 1 }, right: { value: 2 } },
      right: { value: 3 }
    });
  });

  it("left-associates a chain of * and /", () => {
    const ast = parseOk("8 / 4 / 2");
    expect(ast).toMatchObject({
      kind: "binary",
      operator: "/",
      left: { kind: "binary", operator: "/", left: { value: 8 }, right: { value: 4 } },
      right: { value: 2 }
    });
  });

  it("left-associates a chain of  and ", () => {
    const ast = parseOk("true  and  true  and  true");
    expect(ast).toMatchObject({
      kind: "binary",
      operator: "&&",
      left: { kind: "binary", operator: "&&" }
    });
  });

  it("left-associates a chain of  or ", () => {
    const ast = parseOk("false  or  false  or  true");
    expect(ast).toMatchObject({
      kind: "binary",
      operator: "||",
      left: { kind: "binary", operator: "||" }
    });
  });

  it("rejects a chained comparison as unsupported", () => {
    const diagnostic = parseErr("1 < 2 < 3");
    expect(diagnostic.code).toBe("chained-comparison-not-supported");
  });

  it("rejects a chained equality as unsupported", () => {
    const diagnostic = parseErr("1 == 2 == 3");
    expect(diagnostic.code).toBe("chained-comparison-not-supported");
  });

  it("allows a chained comparison when explicitly parenthesized", () => {
    const ast = parseOk("(1 < 2) == true");
    expect(ast).toMatchObject({ kind: "binary", operator: "==", left: { kind: "group" } });
  });
});

describe("parseScalarExpression / parentheses and group span", () => {
  it("parses a group node whose span includes both parentheses", () => {
    const ast = parseOk("(1 + 2)");
    expect(ast).toEqual({
      kind: "group",
      span: { start: 0, end: 7 },
      expression: {
        kind: "binary",
        operator: "+",
        span: { start: 1, end: 6 },
        left: { kind: "numberLiteral", span: { start: 1, end: 2 }, value: 1 },
        right: { kind: "numberLiteral", span: { start: 5, end: 6 }, value: 2 }
      }
    });
  });

  it("lets parentheses override default precedence", () => {
    const ast = parseOk("(1 + 2) * 3");
    expect(ast).toMatchObject({
      kind: "binary",
      operator: "*",
      left: { kind: "group", expression: { kind: "binary", operator: "+" } },
      right: { value: 3 }
    });
  });
});

describe("parseScalarExpression / error scenarios", () => {
  it("reports a malformed token", () => {
    expect(parseErr("1 $ 2").code).toBe("unexpected-token");
  });

  it("reports a missing left operand", () => {
    expect(parseErr("* 2").code).toBe("missing-operand");
    expect(parseErr(" and  true").code).toBe("missing-operand");
  });

  it("reports a missing right operand", () => {
    const diagnostic = parseErr("1 +");
    expect(diagnostic.code).toBe("missing-operand");
    expect(diagnostic.span).toEqual({ start: 3, end: 3 });
  });

  it("reports a missing closing parenthesis anchored at the opening paren", () => {
    const diagnostic = parseErr("(1 + 2");
    expect(diagnostic.code).toBe("unterminated-group");
    expect(diagnostic.span).toEqual({ start: 0, end: 1 });
  });

  it("reports a trailing token anchored at the first unconsumed token", () => {
    const diagnostic = parseErr("1 + 2 3");
    expect(diagnostic.code).toBe("trailing-token");
    expect(diagnostic.span).toEqual({ start: 6, end: 7 });
  });

  it("propagates an unterminated string from the tokenizer", () => {
    expect(parseErr('"oops').code).toBe("unterminated-string");
  });

  it.each(["round(", "round(1", "round(, 1)", "round(1 2)"]) (
    "rejects malformed call syntax %j",
    (source) => {
      expect(parseErr(source)).toBeDefined();
    }
  );

  it("does not treat arbitrary callees as named calls", () => {
    for (const source of ["(someFunction)(10)", "object.function(10)", "array[0](10)", "getFunction()(10)"]) {
      expect(parseErr(source).code).toBeDefined();
    }
  });
});

describe("parseScalarExpression / exact spans", () => {
  it("fixes exact spans through a nested expression", () => {
    const ast = parseOk("a + 2 * 3");
    expect(ast).toEqual({
      kind: "binary",
      operator: "+",
      span: { start: 0, end: 9 },
      left: { kind: "reference", span: { start: 0, end: 1 }, nameSpan: { start: 0, end: 1 }, name: "a" },
      right: {
        kind: "binary",
        operator: "*",
        span: { start: 4, end: 9 },
        left: { kind: "numberLiteral", span: { start: 4, end: 5 }, value: 2 },
        right: { kind: "numberLiteral", span: { start: 8, end: 9 }, value: 3 }
      }
    });
  });

  it("uses absolute offsets into source when parsing a sub-span, not offsets relative to the span", () => {
    const source = "xx width + 1 yy";
    const result = parseScalarExpression(source, { start: 3, end: 12 });
    expect(result.diagnostics).toEqual([]);
    expect(result.ast).toEqual({
      kind: "binary",
      operator: "+",
      span: { start: 3, end: 12 },
      left: { kind: "reference", span: { start: 3, end: 8 }, nameSpan: { start: 3, end: 8 }, name: "width" },
      right: { kind: "numberLiteral", span: { start: 11, end: 12 }, value: 1 }
    });
  });
});

describe("parseScalarExpression / JSON round-trip", () => {
  const sources = ['1 + 2 * 3 == 4  and  not flag  or  (5 - 1)', '"hi" ', "@right", "名前_1"];

  it.each(sources)("round-trips %j through JSON.stringify/JSON.parse", (source) => {
    const ast = parseOk(source);
    const roundTripped = JSON.parse(JSON.stringify(ast));
    expect(roundTripped).toEqual(ast);
  });
});

describe("parseScalarExpression / depth guard", () => {
  it("returns expression-depth-exceeded instead of crashing on deeply nested parentheses", () => {
    const source = "(".repeat(5000) + "1" + ")".repeat(5000);
    const result = parseScalarExpression(source, fullSpan(source));
    expect(result.ast).toBeNull();
    expect(result.diagnostics).toHaveLength(1);
    expect(result.diagnostics[0].code).toBe("expression-depth-exceeded");
  });

  it("returns expression-depth-exceeded instead of crashing on a long unary chain", () => {
    const source = "!".repeat(5000) + "true";
    const result = parseScalarExpression(source, fullSpan(source));
    expect(result.ast).toBeNull();
    expect(result.diagnostics[0].code).toBe("expression-depth-exceeded");
  });

  it("returns expression-depth-exceeded instead of recursing without a guard on a power chain", () => {
    const source = `${"2 ^ ".repeat(5000)}2`;
    const result = parseScalarExpression(source, fullSpan(source));
    expect(result.ast).toBeNull();
    expect(result.diagnostics).toHaveLength(1);
    expect(result.diagnostics[0].code).toBe("expression-depth-exceeded");
  });

  it("parses successfully well under the depth limit", () => {
    const depth = MAX_SCALAR_EXPRESSION_DEPTH - 10;
    const source = "(".repeat(depth) + "1" + ")".repeat(depth);
    const result = parseScalarExpression(source, fullSpan(source));
    expect(result.diagnostics).toEqual([]);
    let node = result.ast;
    let count = 0;
    while (node && node.kind === "group") {
      count += 1;
      node = node.expression;
    }
    expect(count).toBe(depth);
  });
});
