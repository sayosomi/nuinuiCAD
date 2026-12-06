import { describe, expect, it } from "vitest";
import { parseDslSnapshot } from "@nuinuicad/nui-language";
import { constructionInputMetadata } from "../../packages/nui-language/src/dsl/dslConstructionInputMetadata";

const parse = (declaration: string) => {
  const parsed = parseDslSnapshot({ normalizedSource: ["nui 1", declaration, ""].join("\n"), sourceRevision: 1 });
  const statement = parsed.statements.find(candidate => candidate.kind === "element");
  if (!statement) throw new Error("Missing parsed geometry");
  return statement;
};

describe("compiler construction-input metadata", () => {
  it.each([
    ["point P = onLine(from: Center.end, distance: offset + 5)", "distance", "distance", "offset + 5"],
    ["point P = onLine(from: Center.end, ratio: 0.25)", "ratio", "ratio", "0.25"],
    ["point P = offset(from: A, dx: Width + 1, dy: 0)", "dx", "dx", "Width + 1"],
    ["point P = polar(from: A, angle: 30, distance: 2 * Width)", "angle", "angleDeg", "30"]
  ])("keeps the authored expression and mapped key of %s", (line, argument, parameterKey, expression) => {
    const start = line.indexOf(expression, line.indexOf(argument + ":"));
    expect(constructionInputMetadata(parse(line), argument)).toEqual({
      kind: "number", parameterKey, authored: {
        source: expression, sourceSpan: { start, end: start + expression.length }
      }
    });
  });

  it("separates omitted and unknown keys from an unsupported known gate", () => {
    const statement = parse("point P = onLine(from: Center.end, ratio: 0.5, visible: false)");
    expect(constructionInputMetadata(statement, "distance")).toEqual({ kind: "number", parameterKey: "distance" });
    expect(constructionInputMetadata(statement, "radius")).toEqual({ kind: "unknown" });
    expect(constructionInputMetadata(statement, "visible")).toEqual({ kind: "unsupported", parameterKey: "visible" });
    expect(constructionInputMetadata(undefined, "distance")).toEqual({ kind: "unknown" });
  });

  it("preserves the geometry interface and authored argument", () => {
    const line = "point P = offset(from: A, dx: 0, dy: 0)";
    const start = line.indexOf("A");
    expect(constructionInputMetadata(parse(line), "from")).toMatchObject({
      kind: "geometry", interfaceType: "point", parameterKey: "fromPoint",
      authored: { source: "A", sourceSpan: { start, end: start + 1 } }
    });
  });
});
