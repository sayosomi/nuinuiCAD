import { describe, expect, it } from "vitest";
import { compileDslDocument } from "@nuinuicad/nui-language";
import { parseDslSnapshot } from "@nuinuicad/nui-language";
import type { DslDiagnostic } from "@nuinuicad/nui-language";

const exactText = (source: string, diagnostic: DslDiagnostic): string => {
  expect(diagnostic.exactSpanOnly).toBe(true);
  expect(diagnostic.physicalSpan?.segments).toHaveLength(1);
  const segment = diagnostic.physicalSpan!.segments[0]!;
  return source.slice(segment.from, segment.to);
};

const parsedDiagnostic = (source: string, code: string) => {
  const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: 17 });
  const diagnostic = parsed.diagnostics.find((item) => item.code === code);
  expect(diagnostic, `missing ${code}`).toBeDefined();
  return diagnostic!;
};

describe("stable unknown-name diagnostics", () => {
  it("marks an unknown DSL keyword with a stable code and exact token span", () => {
    const source = "nui 1\npont P = coordinate(x: 0, y: 0)";
    const diagnostic = parsedDiagnostic(source, "unknown-dsl-keyword");
    expect(exactText(source, diagnostic)).toBe("pont");
  });

  it("marks an unknown declaration type with a stable code and exact token span", () => {
    const source = "nui 1\nconst x: numbr = 10";
    const diagnostic = parsedDiagnostic(source, "unknown-type");
    expect(exactText(source, diagnostic)).toBe("numbr");
  });

  it("marks an unknown Module parameter type with the same stable code", () => {
    const source = "nui 1\nmodule M(value: numbr) {\n}";
    const diagnostic = parsedDiagnostic(source, "unknown-type");
    expect(exactText(source, diagnostic)).toBe("numbr");
  });

  it("marks an unknown construction with a stable code and exact construction span", () => {
    const source = "nui 1\nline L = segmnt(start: A, end: B)";
    const diagnostic = parsedDiagnostic(source, "unknown-construction");
    expect(exactText(source, diagnostic)).toBe("segmnt");
  });

  it("marks a known construction in the wrong category with a separate exact diagnostic", () => {
    const source = "nui 1\npoint P = segment(start: A, end: B)";
    const diagnostic = parsedDiagnostic(source, "construction-category-mismatch");
    expect(exactText(source, diagnostic)).toBe("segment");
  });

  it("marks an unknown construction argument with a stable code and exact key span", () => {
    const source = "nui 1\npoint P = coordinate(xx: 0, y: 0)";
    const diagnostic = parsedDiagnostic(source, "unknown-construction-argument");
    expect(exactText(source, diagnostic)).toBe("xx");
  });

  it("marks undefined geometry without misclassifying a valid forward reference", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "line L = segment(start: A, end: Missng)",
      "line F = segment(start: A, end: Later)",
      "point Later = coordinate(x: 10, y: 10)"
    ].join("\n");
    const compiled = compileDslDocument(source, { sourceRevision: 23 });
    const undefinedDiagnostic = compiled.diagnostics.find((item) => item.code === "undefined-geometry-reference");
    expect(undefinedDiagnostic).toBeDefined();
    expect(undefinedDiagnostic!.severity).toBe("warning");
    expect(exactText(source, undefinedDiagnostic!)).toBe("Missng");
    expect(compiled.diagnostics.some((item) => item.code === "undefined-geometry-reference" && item.message.includes("Later"))).toBe(false);
    expect(compiled.diagnostics.some((item) => item.message.includes("この位置より後"))).toBe(false);
  });
});

describe("#3063 unknown-name facts stay attached to their original token", () => {
  it.each([
    { line: "const Value: numbr = 10", token: "numbr", parameters: { type: "numbr" } },
    { line: "module Pattern(value: numbr) {\n}", token: "numbr", parameters: { type: "numbr" } }
  ])("retains the same type diagnostic contract for $line", ({ line, token, parameters }) => {
    const source = "nui 1\n// 日本語😀\n" + line;
    const rows = parseDslSnapshot({ normalizedSource: source, sourceRevision: 17 }).diagnostics.filter(row => row.code === "unknown-type");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ severity: "error", presentation: { key: "diagnostic.unknown-type", parameters },
      physicalSpan: { sourceRevision: 17, segments: [{ from: source.indexOf(token), to: source.indexOf(token) + token.length }] } });
  });

  it("distinguishes identical argument spellings in separate authored calls", () => {
    const raw = ["nui 1", "// 日本語😀", "point A = coordinate(xx: 1, y: 2)", "point B = coordinate(",
      "  xx: 3, y: 4)", ""].join("\n");
    const expected = [...raw.matchAll(/xx/g)].map(hit => ({ from: hit.index!, to: hit.index! + 2 }));
    const rows = parseDslSnapshot({ normalizedSource: raw, sourceRevision: 31 }).diagnostics.filter(row => row.code === "unknown-construction-argument");
    expect(rows.map(row => row.physicalSpan?.segments[0])).toEqual(expected);
    for (const row of rows) expect(row).toMatchObject({ severity: "error", presentation: {
      key: "diagnostic.unknown-construction-argument", parameters: { construction: "coordinate", argument: "xx" }
    } });
    const repaired = raw.replace("xx: 1", "x: 1");
    const remaining = parseDslSnapshot({ normalizedSource: repaired, sourceRevision: 32 }).diagnostics.filter(row => row.code === "unknown-construction-argument");
    expect(remaining).toHaveLength(1);
    expect(remaining[0]?.physicalSpan).toEqual({ sourceRevision: 32, segments: [{ from: repaired.indexOf("xx"), to: repaired.indexOf("xx") + 2 }] });
  });

  it("preserves the nested knot's own argument candidates and exact name", () => {
    const source = ["nui 1", "point A=coordinate(x:0,y:0)", "point B=coordinate(x:10,y:0)",
      "curve C=bezier(start:A,end:B,intermediates:[knot(point:A,angle:0,incoming:1,outgoing:2,wrong:3)])"].join("\n");
    const rows = parseDslSnapshot({ normalizedSource: source, sourceRevision: 17 }).diagnostics.filter(row => row.code === "unknown-construction-argument");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ severity: "error", presentation: {
      key: "diagnostic.unknown-construction-argument", parameters: { construction: "knot", argument: "wrong", candidates: "point, angle, incoming, outgoing" }
    } });
    expect(exactText(source, rows[0]!)).toBe("wrong");
  });
});

it("#3063 normalizes LF and CRLF without moving diagnostic tokens around Unicode",()=>{
  const normalized=["nui 1","// 日本語😀","point A=coordinate(","  xx:0, y:1)", ""].join("\n");
  const from=normalized.indexOf("xx");
  for(const source of [normalized,normalized.replace(/\n/g,"\r\n")]){
    const compiled=compileDslDocument(source,{sourceRevision:39});
    const diagnostics=compiled.diagnostics.filter(row=>row.code==="unknown-construction-argument");
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]?.physicalSpan).toEqual({sourceRevision:39,segments:[{from,to:from+2}]});
    expect(compiled.spans.sourceMap.source).toBe(normalized);
  }
});
