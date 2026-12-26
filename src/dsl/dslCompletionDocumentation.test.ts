import { describe, expect, it } from "vitest";
import { compileDslDocument } from "@nuinuicad/nui-language";
import { queryDslCompletion } from "@nuinuicad/nui-language";
import { parseDsl } from "@nuinuicad/nui-language";

const compileSource = (source: string) => {
  const parsed = parseDsl(source);
  return compileDslDocument(source, {
    preparsed: parsed,
    assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `completion-doc:${index}`] as const))
  });
};

const semanticFor = (source: string) => {
  const compiled = compileSource(source);
  return {
    compiled,
    snapshot: {
      sourceRevision: compiled.spans.sourceMap.sourceRevision,
      sourceText: source,
      compiled
    }
  };
};

const base = [
  "nui 1",
  "/// @ja",
  "/// ポケット。",
  "/// @en",
  "/// Pocket.",
  "module Pocket(",
  "  /// @ja",
  "  /// 幅。",
  "  /// @en",
  "  /// Width.",
  "  width: number = 10",
  ") {",
  "  point Public = coordinate(x: 0, y: 0)",
  "  export {",
  "    /// @ja",
  "    /// 公開点。",
  "    /// @en",
  "    /// Public point.",
  "    Public: Public,",
  "  }",
  "}"
];

describe("DSL completion Module documentation metadata", () => {
  it("attaches docs to Module callees from exact-current semantics", () => {
    const source = [...base, "instance Use = Pocket()"].join("\n");
    const { compiled, snapshot } = semanticFor(source);
    const position = source.lastIndexOf("Pocket") + 3;
    const result = queryDslCompletion({
      source: { normalizedSource: source, sourceRevision: compiled.spans.sourceMap.sourceRevision },
      position,
      semantic: snapshot
    });
    const candidate = result?.candidates.find((entry) => entry.kind === "module" && entry.label === "Pocket");
    expect(candidate?.documentation?.variants).toEqual([
      { locale: "ja", markdown: "ポケット。" },
      { locale: "en", markdown: "Pocket." }
    ]);
  });

  it("attaches docs to explicit Module argument labels from exact-current semantics", () => {
    const source = [...base, "instance Use = Pocket()"].join("\n");
    const { compiled, snapshot } = semanticFor(source);
    const position = source.lastIndexOf("Pocket(") + "Pocket(".length;
    const result = queryDslCompletion({
      source: { normalizedSource: source, sourceRevision: compiled.spans.sourceMap.sourceRevision },
      position,
      semantic: snapshot
    });
    const candidate = result?.candidates.find((entry) => entry.kind === "argumentName" && entry.label === "width");
    expect(candidate?.documentation?.variants).toEqual([
      { locale: "ja", markdown: "幅。" },
      { locale: "en", markdown: "Width." }
    ]);
  });

  it("attaches docs to qualified Module exports from exact-current semantics", () => {
    const source = [...base, "instance Use = Pocket()", "point Copy = offset(from: Use.Public, dx: 1, dy: 0)"].join("\n");
    const { compiled, snapshot } = semanticFor(source);
    const position = source.lastIndexOf("Public") + 3;
    const result = queryDslCompletion({
      source: { normalizedSource: source, sourceRevision: compiled.spans.sourceMap.sourceRevision },
      position,
      semantic: snapshot
    });
    const candidate = result?.candidates.find((entry) => entry.label === "Public");
    expect(candidate?.documentation?.variants).toEqual([
      { locale: "ja", markdown: "公開点。" },
      { locale: "en", markdown: "Public point." }
    ]);
  });

  it("does not project docs from a stale semantic snapshot", () => {
    const source = [...base, "instance Use = Pocket()"].join("\n");
    const { compiled, snapshot } = semanticFor(source);
    const live = `${source} // live edit`;
    const position = source.lastIndexOf("Pocket") + 3;
    const result = queryDslCompletion({
      source: { normalizedSource: live, sourceRevision: compiled.spans.sourceMap.sourceRevision },
      position,
      semantic: snapshot
    });
    expect(result?.candidates.some((entry) => entry.documentation) ?? false).toBe(false);
  });
});

it("#3054 documents compatible whole-record and geometry-collection candidates by exact public slot",()=>{
 const source=[
  "nui 1","record Pair(x:number)","record Other(x:number)",
  "module Make() {"," const R:Pair=Pair(x:1)"," const Wrong:Other=Other(x:2)",
  " point A=coordinate(x:0,y:0)"," const Points:point[]=[A]",
  " export {"," /// @en"," /// Pair value"," RecordValue:R,"," /// @en"," /// Array value"," Pins:Points,",
  " Wrong:Wrong"," }","}","instance I=Make()",
  "const copy: Pair = I.RecordValue","const points: point[] = I.Pins"
 ].join("\n");
 const {compiled,snapshot}=semanticFor(source);
 expect(compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
 for(const [marker,member,kind,doc] of [
  ["const copy: Pair = I.","RecordValue","record","Pair value"],
  ["const points: point[] = I.","Pins","binding","Array value"]
 ] as const){
  const start=source.indexOf(marker)+marker.length;
  const result=queryDslCompletion({source:{normalizedSource:source,sourceRevision:snapshot.sourceRevision},position:start,semantic:snapshot});
  expect(result?.candidates.map(c=>c.label),member).toEqual([member]);
  expect(result?.candidates[0]).toMatchObject({kind,documentation:{variants:[{locale:"en",markdown:doc}]}});
 }
});
