import { describe, expect, it } from "vitest";
import { parseGeometryArrayExpression } from "@nuinuicad/nui-language";

describe("geometry array expression parser", () => {
  it.each(["", " ", "\n  "])("keeps trailing-comma members and their spans with suffix %j (Issue 1583)", (suffix) => {
    const source = `[A, B, C,${suffix}]`;
    const result = parseGeometryArrayExpression(source);
    expect(result.diagnostics).toEqual([]);
    expect(result.expression?.kind).toBe("literal");
    if (result.expression?.kind !== "literal") throw new Error("expected literal");
    expect(result.expression.members.map(member => member.text)).toEqual(["A", "B", "C"]);
    expect(result.expression.members.map(member => source.slice(member.span.start, member.span.end))).toEqual(["A", "B", "C"]);
  });

  it.each(["[,A]", "[A,,]", "[A, ,B]", "[,]"])("retains empty-member errors for %s", (source) => {
    expect(parseGeometryArrayExpression(source).diagnostics).toContainEqual(
      expect.objectContaining({ code: "geometry-array-empty-member" })
    );
  });

  it("preserves empty literals, source order, duplicates, and exact member spans", () => {
    const empty = parseGeometryArrayExpression("[]");
    expect(empty).toEqual({
      expression: { kind: "literal", span: { start: 0, end: 2 }, members: [] },
      diagnostics: []
    });

    const source = "[ A, B, A ]";
    const result = parseGeometryArrayExpression(source);
    expect(result.diagnostics).toEqual([]);
    expect(result.expression?.kind).toBe("literal");
    if (result.expression?.kind !== "literal") return;
    expect(result.expression.members.map((member) => member.text)).toEqual(["A", "B", "A"]);
    expect(result.expression.members.map((member) => source.slice(member.span.start, member.span.end))).toEqual(["A", "B", "A"]);
  });

  it("preserves nested call syntax as one member for point-value semantic checking", () => {
    const result = parseGeometryArrayExpression("[coordinate(x: 1, y: 2), B]");
    expect(result.diagnostics).toEqual([]);
    expect(result.expression?.kind === "literal" ? result.expression.members.map((member) => member.text) : []).toEqual([
      "coordinate(x: 1, y: 2)",
      "B"
    ]);
  });

  it("accepts whole-value geometry-array references", () => {
    expect(parseGeometryArrayExpression(" edges ")).toEqual({
      expression: { kind: "reference", span: { start: 1, end: 6 }, text: "edges" },
      diagnostics: []
    });
    expect(parseGeometryArrayExpression("instance::edges").diagnostics).toEqual([]);
  });

  it("recognizes value-for contextually and keeps a marked for choice literal out of the collection grammar", () => {
    const source = "for item in values { item * 2 }";
    expect(parseGeometryArrayExpression(source)).toEqual({
      expression: {
        kind: "valueFor",
        span: { start: 0, end: source.length },
        binder: "item",
        binderSpan: { start: 4, end: 8 },
        sourceText: "values",
        sourceSpan: { start: 12, end: 18 },
        bodySpan: { start: 21, end: 29 }
      },
      diagnostics: []
    });
    const choiceLiteral = parseGeometryArrayExpression("[@for]");
    expect(choiceLiteral.diagnostics).toEqual([]);
    expect(choiceLiteral.expression).toMatchObject({ kind: "literal", members: [{ text: "@for" }] });
  });

  it("#2373 preserves the authored range source, binder and body spans", () => {
    const source = [
      "for i in range(",
      "  step: stepSize, max: bound + 1,",
      "  min: i",
      ") { i * 10 }",
    ].join("\n");
    const result = parseGeometryArrayExpression(source);
    expect(result.diagnostics).toEqual([]);
    const expression = result.expression;
    expect(expression?.kind).toBe("valueFor");
    if (expression?.kind !== "valueFor") throw new Error("expected a range-backed value-for");
    expect(source.slice(expression.binderSpan.start, expression.binderSpan.end)).toBe("i");
    expect(source.slice(expression.sourceSpan.start, expression.sourceSpan.end))
      .toBe(source.slice(source.indexOf("range"), source.indexOf(" {")));
    expect(source.slice(expression.bodySpan.start, expression.bodySpan.end).trim()).toBe("i * 10");
    for (const [key, text] of [["min", "i"], ["max", "bound + 1"], ["step", "stepSize"]] as const) {
      const bound = expression.rangeSource?.[key];
      expect(bound?.text).toBe(text);
      expect(source.slice(bound!.span.start, bound!.span.end)).toBe(text);
    }
  });

  it.each([
    ["min: 0, max: 2", "missing-construction-argument"],
    ["min: 0, max: 2, step: 1, min: 1", "construction-argument-duplicate"],
    ["min: 0, max: 2, step: 1, showGenerated: true", "unknown-construction-argument"],
    ["min: 0, max: 2, step: 1, visible: true", "unknown-construction-argument"],
    ["0, max: 2, step: 1", "construction-positional-argument-not-accepted"],
  ])("#2373 diagnoses invalid range arguments: %s", (args, code) => {
    const result = parseGeometryArrayExpression(`for i in range(${args}) { i }`);
    expect(result.expression).toBeNull();
    expect(result.diagnostics).toContainEqual(expect.objectContaining({ code }));
  });

  it("#2373 does not turn the existing name range into a reserved collection", () => {
    const result = parseGeometryArrayExpression("for i in range { i }");
    expect(result.diagnostics).toEqual([]);
    expect(result.expression).toMatchObject({ kind: "valueFor", sourceText: "range" });
    expect(result.expression).not.toHaveProperty("rangeSource");
    expect(parseGeometryArrayExpression("for i in range(min: 0, max: 2, step: 1 { i }").diagnostics)
      .toContainEqual(expect.objectContaining({ code: "unclosed-range-call" }));
  });

  it("uses the shared Unicode identifier grammar for astral match labels and binders", () => {
    const label = "𐐀";
    const match = parseGeometryArrayExpression(`match side { @${label} => points }`);
    expect(match.diagnostics).toEqual([]);
    expect(match.expression).toMatchObject({ kind: "match", arms: [{ label }] });

    const valueFor = parseGeometryArrayExpression(`for ${label} in values { ${label} }`);
    expect(valueFor.diagnostics).toEqual([]);
    expect(valueFor.expression).toMatchObject({ kind: "valueFor", binder: label });
  });

  it("reports the entire quoted source segment, including the brace inside it", () => {
    const source = 'for item in "values{draft" { item }';
    const result = parseGeometryArrayExpression(source);
    expect(result.expression).toBeNull();
    expect(result.diagnostics).toEqual([expect.objectContaining({
      code: "geometry-array-value-for-invalid",
      span: { start: "for item in ".length, end: source.indexOf(" { item }") }
    })]);
  });

  it("reports malformed, empty-member, nested-array, and non-array expressions", () => {
    expect(parseGeometryArrayExpression("[A").diagnostics).toContainEqual(
      expect.objectContaining({ code: "geometry-array-unclosed-literal" })
    );
    expect(parseGeometryArrayExpression("[A,,B]").diagnostics).toContainEqual(
      expect.objectContaining({ code: "geometry-array-empty-member" })
    );
    expect(parseGeometryArrayExpression("[[A], B]").diagnostics).toContainEqual(
      expect.objectContaining({ code: "geometry-array-nested-array" })
    );
    expect(parseGeometryArrayExpression("A + B").diagnostics).toContainEqual(
      expect.objectContaining({ code: "geometry-array-invalid-expression" })
    );
    expect(parseGeometryArrayExpression("[] trailing").diagnostics).toContainEqual(
      expect.objectContaining({ code: "geometry-array-trailing-token" })
    );
  });
});
