import { describe, it, expect } from "vitest";
import { MAX_SCALAR_EXPRESSION_DEPTH, parseScalarExpression } from "./expressionParser";
import { collectScalarExpressionReferences } from "./expressionReferenceCollector";

const parse = (text: string, start = 0, end = text.length) =>
  parseScalarExpression(text, { start, end }, { rolePostfix: true });

describe("#2320 authored scalar access AST", () => {
  it("keeps each operation in order and preserves independent index dependencies", () => {
    const text = "pad instances[i + 1].outline#intermediatePoints[j]#x + 2.5;";
    const result = parse(text, 4, text.length - 1);
    expect(result.diagnostics).toEqual([]);
    expect(result.ast).toMatchObject({
      kind: "binary", operator: "+",
      left: { kind: "referenceAccess", receiver: { kind: "reference", name: "instances" },
        postfix: [
          { kind: "index", index: { kind: "binary", operator: "+", left: { kind: "reference", name: "i" } } },
          { kind: "member", name: "outline", optional: false },
          { kind: "geometry", name: "intermediatePoints", optional: false },
          { kind: "index", index: { kind: "reference", name: "j" } },
          { kind: "geometry", name: "x", optional: false }
        ] }, right: { kind: "numberLiteral", value: 2.5 }
    });
    const ast = result.ast;
    if (ast?.kind !== "binary" || ast.left.kind !== "referenceAccess") throw new Error("Expected parsed access chain");
    expect(ast.left.postfix.map(part => part.kind === "index"
      ? text.slice(part.range.start, part.range.end)
      : text.slice(part.markerRange.start, part.nameRange.end))).toEqual(["[i + 1]", ".outline", "#intermediatePoints", "[j]", "#x"]);
    expect(collectScalarExpressionReferences(ast).map(r => r.name)).toEqual(["instances", "i", "j"]);
  });

  it("holds optional roles under grouping and coalesce without collapsing authored operators", () => {
    const result = parse("(Root?.outline)?#start?#x ?? 17");
    expect(result.diagnostics).toEqual([]);
    expect(result.ast).toMatchObject({
      kind: "binary", operator: "??",
      left: { kind: "referenceAccess",
        receiver: { kind: "group", expression: { kind: "referenceAccess", postfix: [{ kind: "member", optional: true }] } },
        postfix: [{ kind: "geometry", name: "start", optional: true }, { kind: "geometry", name: "x", optional: true }]
      }, right: { kind: "numberLiteral", value: 17 }
    });
  });

  it("retains call-local .name as a primary, not a receiver access", () => {
    const result = parseScalarExpression(".x + 1", { start: 0, end: 6 }, { rolePostfix: true, allowLocalArgumentReference: true });
    expect(result.diagnostics).toEqual([]);
    expect(result.ast).toMatchObject({ kind: "binary", left: { kind: "reference", name: "x", localArgumentDotSpan: { start: 0, end: 1 } } });
    expect(parse(".x").diagnostics[0]?.code).toBe("missing-operand");
  });

  it("retains exact index diagnostics and bounds recursion without bounding a flat chain", () => {
    expect(parse("L[]#x").diagnostics[0]).toMatchObject({ code: "empty-index", span: { start: 1, end: 2 } });
    expect(parse("L[i").diagnostics[0]).toMatchObject({ code: "unterminated-index", span: { start: 1, end: 2 } });
    const depth = MAX_SCALAR_EXPRESSION_DEPTH + 1;
    const nested = "L[".repeat(depth) + "1" + "]".repeat(depth);
    expect(parse(nested).diagnostics[0]?.code).toBe("expression-depth-exceeded");
    expect(parse("L" + "#x".repeat(depth)).ast?.kind).toBe("referenceAccess");
  });
});
