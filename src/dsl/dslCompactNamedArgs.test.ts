import { describe, expect, it } from "vitest";
import { dslCompletionInsertionTextFor, queryDslCompletion } from "@nuinuicad/nui-language";
import { compileDslDocument } from "@nuinuicad/nui-language";
import { parseDsl } from "@nuinuicad/nui-language";
import { dslLineLabeledValueSpans } from "@nuinuicad/nui-language";

const errors = (source: string) =>
  parseDsl(source).diagnostics.filter((diagnostic) => diagnostic.severity === "error");

describe("compact named arguments", () => {
  it("compiles compact nui1 element arguments without whitespace diagnostics", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x:10,y:-20)"
    ].join("\n");
    const compiled = compileDslDocument(source);

    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(compiled.document?.elements[0]).toMatchObject({
      type: "freePoint",
      x: 10,
      y: -20,
      activity: "visible"
    });
  });

  it("keeps missing compact values invalid", () => {
    const compact = errors("nui 1\npoint A = coordinate(x:10,y:)");
    const spaced = errors("nui 1\npoint A = coordinate(x:10,y:   )");

    expect(compact).toContainEqual(expect.objectContaining({ code: "missing-attribute-value" }));
    expect(spaced).toContainEqual(expect.objectContaining({ code: "missing-attribute-value" }));
  });

  it("parses compact module parameters, and instance arguments", () => {
    const source = [
      "nui 1",
      "module M(value: number?, flag:boolean = false) {",
      "}",
      "instance X = M(value:1,flag:true)"
    ].join("\n");
    const parsed = parseDsl(source);

    expect(parsed.diagnostics).toEqual([]);
    expect(parsed.statements[1]).toMatchObject({
      kind: "moduleDefinition",
      parameters: [
        { name: "value", valueType: { kind: "optional", valueType: { kind: "number" } }, type: { kind: "number" } },
        { name: "flag", valueType: { kind: "boolean" }, type: { kind: "boolean" }, defaultValue: "false" }
      ]
    });
    expect(parsed.statements[3]).toMatchObject({
      kind: "moduleInstance",
      options: [],
      arguments: [
        { label: "value", value: "1" },
        { label: "flag", value: "true" }
      ]
    });
  });

  it("keeps editor value spans exact for compact named values", () => {
    const source = "line L = polyline(points:[(0,0),(10,0)],closed:false)";
    const spans=dslLineLabeledValueSpans(source);
    const span=spans.find(value=>value.key==="closed");
    const start=source.indexOf("false");
    expect(span).toMatchObject({source:"attr",key:"closed",start,end:start+5});
    expect(source.slice(span!.start,span!.end)).toBe("false");
  });

  it("replaces only the compact value token during completion", () => {
    const source = "nui 1\nline L = offset(sources:[A],distance:1,side:@le)";
    const position = source.indexOf("side:@le") + "side:@le".length;
    const result = queryDslCompletion({
      source: { normalizedSource: source, sourceRevision: 1 },
      position
    });

    expect(result?.category).toBe("parameter");
    expect(result?.candidates.map((candidate) => candidate.label)).toEqual(
      expect.arrayContaining(["left", "right"])
    );
    expect(result && source.slice(result.replacementRange.from, result.replacementRange.to)).toBe("le");
    const left = result?.candidates.find(candidate => candidate.label === "left");
    expect(left).toMatchObject({ kind: "literal", identity: "left", sourceText: "@left" });
    if (!result || !left) throw new Error("missing choice completion");
    const { from, to } = result.replacementRange;
    const insert = dslCompletionInsertionTextFor(left, result.category, result.replacementRange, source);
    expect(source.slice(0, from) + insert + source.slice(to)).toBe(source.replace("side:@le", "side:@left"));
  });
});
