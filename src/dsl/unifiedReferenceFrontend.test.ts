import { describe, expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, serializeDocumentToDsl } from "@nuinuicad/nui-language";
import { dslReferenceCompletionOptions } from "./dslCompletionCandidates";
import { parseScalarExpression } from "@nuinuicad/nui-language";

describe("ordinary source-reference frontend", () => {
  it("accepts every ordinary geometry reference role through the shared syntax", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "line AB = segment(start: A, end: B)",
      "point C = offset(from: AB#start, dx: 1, dy: 0)",
      "line D = offset(sources: [AB], distance: 1, side: @left, closed: false)"
    ].join("\n");
    const preparsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: 0 }, true);
    const compiled = compileDslDocument(source, {
      preparsed,
      stagedRootScalarReferenceRoles: true,
      assignedStatementIds: new Map(preparsed.statements.map((_, index) => [index, `unified-reference:${index}`]))
    });
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(compiled.document).not.toBeNull();
  });

  it.each([
    ["point Read = offset(from: AB.start, dx: 1, dy: 0)", "point Read = offset(from: AB#start, dx: 1, dy: 0)"],
    ["point Read = from(source: AB.end)", "point Read = from(source: AB#end)"],
    ["line Read = segment(start: AB.start, end: AB.end)", "line Read = segment(start: AB#start, end: AB#end)"],
    ["const Read: point = AB.end", "const Read: point = AB#end"],
    ["point Read = coordinate(x: AB.startPoint.x, y: 0)", "point Read = coordinate(x: AB#start#x, y: 0)"],
    ["extend AB.end(to: Far)", "extend AB#end(to: Far)"],
    ["path Read = from(source: Cut::Part)", "path Read = from(source: Cut.Part)"],
    ["point Read = offset(from: Use::Tip, dx: 1, dy: 0)", "point Read = offset(from: Use.Tip, dx: 1, dy: 0)"]
  ])("rejects retired reference spelling: %s", (retired, authored) => {
    const compile = (row: string) => {
      const source = [
        "nui 1",
        "line AB = segment(start: (0, 0), end: (10, 0))",
        "point Far = coordinate(x: 15, y: 0)",
        "extract Cut(source: AB, parts: [Part: start..end])",
        "module Shape() {", "  point Tip = coordinate(x: 3, y: 4)", "  export { Tip: Tip }", "}",
        "instance Use = Shape()",
        row
      ].join("\n");
      const preparsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: 0 }, true);
      return compileDslDocument(source, {
        preparsed, stagedRootScalarReferenceRoles: true,
        assignedStatementIds: new Map(preparsed.statements.map((_, index) => [index, `reference-role-negative:${index}`]))
      });
    };
    const accepted = compile(authored);
    expect(accepted.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    expect(accepted.document).not.toBeNull();
    const rejected = compile(retired);
    expect(rejected.document).toBeNull();
    expect(rejected.diagnostics.some(diagnostic => diagnostic.severity === "error" && diagnostic.line === 10)).toBe(true);
  });

  it("rejects a marked geometry reference with an exact source span", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "line AB = segment(start: A, end: @A)"
    ].join("\n");
    const error = compileDslDocument(source).diagnostics.find((diagnostic) => diagnostic.code === "invalid-source-reference");
    expect(error).toMatchObject({ severity: "error", exactSpanOnly: true });
    const segment = error?.physicalSpan?.segments[0];
    expect(segment && source.slice(segment.from, segment.to)).toBe("@");
  });

  it("round-trips bare geometry references", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "line AB = segment(start: A, end: B)"
    ].join("\n");
    const compiled = compileDslDocument(source);
    expect(compiled.document).not.toBeNull();
    const serialized = serializeDocumentToDsl(compiled.document!, 1);
    expect(serialized).toContain("start: A");
    expect(serialized).toContain("end: B");
    expect(compileDslDocument(serialized).diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
  });

  it("inserts the same bare name that completion displays", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "line AB = segment(start: A, end: B)",
      "point C = offset(from: A, dx: 1, dy: 0)"
    ].join("\n");
    const compiled = compileDslDocument(source);
    const line = source.split("\n").length;
    const options = dslReferenceCompletionOptions({
      source,
      cursorLine: line,
      kind: "reference",
      query: "",
      statementElementIds: new Map(Array.from(compiled.statementMap!.byElementId.entries(), ([elementId, statement]) => [statement.line, elementId] as const)),
      elements: compiled.document!.elements
    });
    const a = options.find((option) => option.label === "A");
    expect(a).toMatchObject({ label: "A", sourceToken: "A" });
  });

  it("uses the same bare qualified path grammar for typed scalar properties", () => {
    const source = "Outer::Inner.length";
    const result = parseScalarExpression(source, { start: 0, end: source.length });
    expect(result.diagnostics).toEqual([]);
    expect(result.ast).toMatchObject({
      kind: "geometryProperty",
      elementName: "Outer::Inner",
      property: "length"
    });
  });
  it.each(['"Outer name"::Inner.length', 'Outer::"Inner name".length'])("rejects a quoted path segment in %s", source => {
    const result = parseScalarExpression(source, { start: 0, end: source.length });
    expect(result.ast).toBeNull();
    expect(result.diagnostics).toHaveLength(1);
  });
});
