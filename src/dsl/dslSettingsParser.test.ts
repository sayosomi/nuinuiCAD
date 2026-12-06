import { describe, expect, it } from "vitest";
import { parseDslSettingsStatement } from "@nuinuicad/nui-language";

const parse = (source: string, opensBlock = false) => parseDslSettingsStatement(source, { opensBlock });
const messages = (source: string) => parse(source).diagnostics.map((diagnostic) => diagnostic.message);

describe("nui1 settings parser", () => {
  it("parses every short-form settings statement", () => {
    expect(parse("nui 2").statement).toMatchObject({ kind: "version", value: "2", payloadSpans: { value: { start: 4, end: 5 } } });
    expect(parse("layout A4 {", true).statement).toMatchObject({ kind: "layout", name: "A4", opensBlock: true });
    expect(parse("stop").statement).toBeNull();
  });

  it("parses call settings with positional and named arguments", () => {
    expect(parse("place @前身頃(at: (0, margin),angle: 0,mirrorX: false)").statement).toMatchObject({ kind: "place", name: "", payloadSpans: { group: { start: 6, end: 10 } } });
  });

  it("parses one-line print and SVG outputs", () => {
    const print = parse("print A4 (layout: @L,layers: [@default],paper: a4,overlap: 10)").statement!;
    expect(print).toMatchObject({ kind: "print", name: "A4", opensBlock: false });
    expect(print.attrs.map((attr) => attr.key)).toEqual(["layout", "layers", "paper", "overlap"]);
    expect(parse("svg A4 (layout: @L,layers: [@default])").statement).toMatchObject({ kind: "svg", name: "A4" });
  });

  it("requires commas for settings calls", () => {
    const strict = parseDslSettingsStatement("print A4 (layout: L layers: [default], paper: a4)");
    expect(strict.diagnostics).toContainEqual(expect.objectContaining({
      code: "missing-argument-comma",
      span: { start: 20, end: 26 },
      presentation: { key: "diagnostic.missing-argument-comma", parameters: { parameter: "layers" } }
    }));
    expect(parseDslSettingsStatement("print A4 (layout: L, layers: [default], paper: a4, overlap: 5,)").diagnostics).toEqual([]);
  });

  it("keeps version values available without deciding supported versions", () => {
    expect(parse("nui 1").diagnostics).toEqual([]);
    expect(parse("nui 1").statement?.value).toBe("1");
  });

  it("reports recoverable argument and statement diagnostics with spans", () => {
    expect(messages("place (at: (0, 0))").join("\n")).toContain("必須の位置引数「group」");
    expect(messages("layout L (scale: 1 ,scale: 2) {").join("\n")).toContain("重複");
    expect(messages("layout L (scale: ) {").join("\n")).toContain("値がありません");
    expect(messages("print A4 (paper: a4, overlap: 10)").join("\n")).toContain("必須引数「layout」");
    expect(messages("stop extra").join("\n")).toContain("有効な構文ではありません");
  });

  it("attaches structured identities and parameters to settings diagnostics", () => {
    const cases = [
      ["print A4 (extra)", "settings-positional-argument-not-accepted", { keyword: "print" }],
      ["place @Group (@Other)", "settings-duplicate-positional-argument", { keyword: "place", parameter: "group" }],
      ["place (group: @Group)", "settings-positional-argument-named", { keyword: "place", parameter: "group" }],
      ["print A4 (unknown: true)", "settings-unknown-argument", { keyword: "print", argument: "unknown", candidates: "layout, layers, paper, orientation, overlap" }],
      ["print A4 (paper: a4, paper: a3)", "settings-duplicate-argument", { keyword: "print", argument: "paper" }],
      ["place (at: (0, 0))", "settings-missing-positional-argument", { keyword: "place", parameter: "group" }],
      ["print A4 (paper: a4)", "settings-missing-named-argument", { keyword: "print", parameter: "layout" }],
      ["print (paper: a4)", "settings-missing-statement-name", { keyword: "print" }],
      ["stop", "settings-invalid-stop", { token: "stop" }],
      ["print Output", "settings-missing-call-open", { keyword: "print" }],
      ["print Output (", "unclosed-call", undefined],
      ["print Output () trailing", "settings-trailing-token-after-call", { keyword: "print" }],
      ["print Output () {", "settings-block-not-allowed", { keyword: "print" }],
      ["layout A4 (scale: 1)", "settings-layout-block-required", { keyword: "layout" }],
    ] as const;

    for (const [source, code, parameters] of cases) {
      const diagnostic = parse(source).diagnostics.find((candidate) => candidate.code === code);
      expect(diagnostic, `missing ${code} for ${source}`).toBeDefined();
      expect(diagnostic?.presentation).toEqual({
        key: `diagnostic.${code}`,
        ...(parameters ? { parameters } : {})
      });
      expect(diagnostic?.message).toContain("。");
    }

    const source = "print A4 (paper: a4, paper: a3)";
    const duplicate = parse(source).diagnostics.find((candidate) => candidate.code === "settings-duplicate-argument");
    expect(duplicate?.span).toEqual({ start: source.indexOf("paper: a3"), end: source.indexOf("paper: a3") + 5 });
    expect(duplicate?.message).toBe("引数「paper」が重複しています。");
  });
});
