import { describe, expect, it } from "vitest";
import { compileDslDocument } from "@nuinuicad/nui-language";
import { queryDslFixedColors, queryDslSourceColorSwatches } from "@nuinuicad/nui-language";
import { parseDslSnapshot } from "@nuinuicad/nui-language";

const compile = (source: string, revision = 1) => {
  const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: revision });
  return compileDslDocument(source, {
    preparsed: parsed,
    assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `fixed-color:${index}`]))
  });
};

const query = (source: string, revision = 1) => queryDslFixedColors({
  source: { normalizedSource: source, sourceRevision: revision },
  semantic: { sourceRevision: revision, compiled: compile(source, revision) }
});

describe("DSL fixed-color query", () => {
  it("#2281 keeps exact stroke warning ranges and all authored swatches", () => {
    const hex = "#D0FBB2";
    const source = [
      "nui 1",
      'const Ink: string = "#EEEEEE"',
      'const FillOnly: string = "#FFFFFF"',
      'const SharedFillFirst: string = "#F0F0F0"',
      'const SharedColorFirst: string = "#EFEFEF"',
      'const Unused: string = "#F2F2F2"',
      "style Fill {", `  fill: ${hex},`, "}",
      "style Stroke {", `  color: ${hex},`, "}",
      "style FillRef {", "  fill: FillOnly,", "}",
      "style InkRef {", "  color: Ink,", "}",
      "style SharedFill {", "  fill: SharedFillFirst,", "}",
      "style SharedStroke {", "  color: SharedFillFirst,", "}",
      "style SharedStrokeAgain {", "  color: SharedFillFirst,", "}",
      "style OtherStroke {", "  color: SharedColorFirst,", "}",
      "style OtherFill {", "  fill: SharedColorFirst,", "}"
    ].join("\n");
    const compiled = compile(source);
    expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    const input = { source: { normalizedSource: source, sourceRevision: 1 },
      semantic: { sourceRevision: 1, compiled } };
    const expected = (value: string, rgb: readonly [number, number, number], after = "") => {
      const from = source.indexOf(value, source.indexOf(after));
      return { hex: value, range: { from, to: from + 7 },
        color: { red: rgb[0] / 255, green: rgb[1] / 255, blue: rgb[2] / 255, alpha: 1 } };
    };
    const ink = expected("#EEEEEE", [238, 238, 238]);
    const sharedFillFirst = expected("#F0F0F0", [240, 240, 240]);
    const sharedColorFirst = expected("#EFEFEF", [239, 239, 239]);
    const stroke = expected(hex, [208, 251, 178], "style Stroke");
    expect(queryDslSourceColorSwatches(input)).toEqual([
      ink, expected("#FFFFFF", [255, 255, 255]), sharedFillFirst, sharedColorFirst,
      expected("#F2F2F2", [242, 242, 242]), expected(hex, [208, 251, 178], "style Fill"), stroke
    ]);
    expect(queryDslFixedColors(input)).toEqual([ink, sharedFillFirst, sharedColorFirst, stroke]);
  });

  it("#2254 finds direct string const colors without Style consumers, including nested scopes", () => {
    const source = [
      "nui 1",
      'const Shade: string = "#D0FbB2" // #AbAbAb',
      "namespace Part {",
      '  const Shade: string = "#6F2F00"',
      "}",
      "module Stamp() {",
      '  const Shade: string = "#FFC9c9"',
      "}",
      'const Ordinary: string = "a #123456"',
      'const Short: string = "#123"',
      'const WithAlpha: string = "#12345678"',
      'const Alias: string = Shade',
      "const Single: string = '#102030'",
      "style Fixed {",
      "  fill: #010203,",
      "}"
    ].join("\n");
    const compiled = compile(source);
    expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    const input = { source: { normalizedSource: source, sourceRevision: 1 },
      semantic: { sourceRevision: 1, compiled } };
    const expected = (hex: string, red: number, green: number, blue: number) => ({
      hex, range: { from: source.indexOf(hex), to: source.indexOf(hex) + hex.length },
      color: { red: red / 255, green: green / 255, blue: blue / 255, alpha: 1 }
    });
    expect(queryDslSourceColorSwatches(input)).toEqual([
      expected("#D0FbB2", 208, 251, 178), expected("#6F2F00", 111, 47, 0),
      expected("#FFC9c9", 255, 201, 201), expected("#102030", 16, 32, 48), expected("#010203", 1, 2, 3)
    ]);
  });

  it("#2254 requires exact source, revision and whole literal even on partial Source", () => {
    const source = [
      "nui 1",
      'const Keep: string = "#102030"',
      'const Joined: string = "#" + "123456"',
      'const Escaped: string = "#12\\n3456"',
      'const Wrapped: string = ("#445566")',
      'const Unclosed: string = "#8799AA',
      "point Broken = coordinate(x: nope, y: 0)"
    ].join("\n");
    const compiled = compile(source);
    const current = { normalizedSource: source, sourceRevision: 1 };
    const semantic = { sourceRevision: 1, compiled };
    const from = source.indexOf("#102030");
    expect(queryDslSourceColorSwatches({ source: current, semantic })).toEqual([{
      hex: "#102030", range: { from, to: from + 7 },
      color: { red: 16 / 255, green: 32 / 255, blue: 48 / 255, alpha: 1 }
    }]);
    expect(queryDslSourceColorSwatches({ source: { ...current, sourceRevision: 2 },
      semantic: { ...semantic, sourceRevision: 2 } })).toEqual([]);
    const newer = source.replace("#102030", "#102031");
    expect(queryDslSourceColorSwatches({ source: { ...current, normalizedSource: newer },
      semantic: { ...semantic, sourceText: newer } })).toEqual([]);
    const unsupported = source.replace("nui 1", "nui 2");
    expect(queryDslSourceColorSwatches({ source: { ...current, normalizedSource: unsupported },
      semantic: { ...semantic, compiled: compile(unsupported) } })).toEqual([]);
  });

  it("returns exact style fixed-color ranges and normalized RGB values", () => {
    const source = [
      "nui 1",
      "style Guide {",
      "  width: 1.5px,",
      "  lineType: dotted,",
      "  color: #Ab10fF,",
      "}",
      "// #abcdef must not be a color token",
      'style "#112233" {',
      "  color: #Ab10fF",
      "}",
      "style Theme {",
      "  color: accent",
      "}"
    ].join("\n");

    expect(query(source)).toEqual([{
      range: { from: source.indexOf("#Ab10fF"), to: source.indexOf("#Ab10fF") + "#Ab10fF".length },
      hex: "#Ab10fF",
      color: { red: 171 / 255, green: 16 / 255, blue: 1, alpha: 1 }
    }, {
      range: { from: source.lastIndexOf("#Ab10fF"), to: source.lastIndexOf("#Ab10fF") + "#Ab10fF".length },
      hex: "#Ab10fF",
      color: { red: 171 / 255, green: 16 / 255, blue: 1, alpha: 1 }
    }]);
  });

  it("fails closed for stale source semantics and incomplete fixed-color authoring", () => {
    const source = [
      "nui 1",
      "style Guide {",
      "  color: #123456",
      "}"
    ].join("\n");
    const stale = queryDslFixedColors({
      source: { normalizedSource: source, sourceRevision: 2 },
      semantic: { sourceRevision: 1, compiled: compile(source, 1) }
    });
    expect(stale).toEqual([]);
    expect(query(source.replace("#123456", "#12"))).toEqual([]);
  });

  it("keeps exact fixed colors available from the current partial source", () => {
    const source = [
      "nui 1",
      "style Guide {",
      "  color: #123456",
      "}",
      "point Broken = coordinate(x: nope, y: 0)"
    ].join("\n");

    expect(query(source)).toEqual([expect.objectContaining({
      hex: "#123456",
      range: { from: source.indexOf("#123456"), to: source.indexOf("#123456") + "#123456".length }
    })]);
  });
});
