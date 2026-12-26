import { describe, expect, it } from "vitest";
import { AutomationDocument } from "@nuinuicad/nui-language/document";
import { analyzeDslLintDiagnostics, createNuiDiagnosticSourceProjection, type DslDiagnostic } from "@nuinuicad/nui-language";
import {
  compilerDiagnosticsForState,
  toCompilerDiagnostic
} from "./compilerDiagnostics";

const diagnostic = (overrides: Partial<DslDiagnostic> = {}): DslDiagnostic => ({
  severity: "error",
  line: 1,
  column: 1,
  message: "production message",
  ...overrides
});

describe("VS Code compiler diagnostics adapter", () => {
  it("projects a bare continuation diagnostic onto the physical reference (#1535)", () => {
    const source = "nui 1\nconst result: number = // header\n// retained\n  8 + /* retained */ missing\nconst intact: number = 20";
    const document = AutomationDocument.fromSource(source);
    expect(compilerDiagnosticsForState(source, document.getState())).toContainEqual(expect.objectContaining({
      code: "undefined-binding", range: { start: { line: 3, character: 21 }, end: { line: 3, character: 28 } }
    }));
  });
  it("publishes the exact physical identifier for an undefined binding", () => {
    const source = "nui 1\nconst x: number = missing";
    const state = AutomationDocument.fromSource(source).getState();
    expect(compilerDiagnosticsForState(source, state)).toContainEqual(expect.objectContaining({
      code: "undefined-binding",
      range: { start: { line: 1, character: 18 }, end: { line: 1, character: 25 } }
    }));
  });

  it("uses current-source production compiler errors", () => {
    const source = "nui 1\npoint A = coordinate(x: 0, y: )\n";
    const document = AutomationDocument.fromSource(source);

    expect(compilerDiagnosticsForState(document.getSource(), document.getState())).toEqual([
      expect.objectContaining({
        severity: "error",
        message: "引数「y」の値がありません。",
        code: "missing-attribute-value",
        source: "nuinuiCAD",
        range: {
          start: { line: 1, character: 0 },
          end: { line: 1, character: 1 }
        }
      })
    ]);
  });

  it("flows an unused Style warning through the production diagnostic adapter", () => {
    const source = "nui 1\nstyle Unused {\n  width: 2px,\n}\n";
    const document = AutomationDocument.fromSource(source);

    expect(compilerDiagnosticsForState(document.getSource(), document.getState())).toEqual([
      {
        severity: "warning",
        message: "Style「Unused」はどこからも使用されていません。",
        presentation: { key: "diagnostic.unused-drawing-style", parameters: { name: "Unused" } },
        code: "unused-drawing-style",
        source: "nuinuiCAD",
        range: {
          start: { line: 1, character: 6 },
          end: { line: 1, character: 12 }
        }
      }
    ]);
  });

  it("publishes non-gating bindingIssueDiagnostics after compiler diagnostics", () => {
    const source = "nui 1\nconst x: number = 1\nconst x: number = 2\n";
    const state = AutomationDocument.fromSource(source).getState();
    const diagnostics = compilerDiagnosticsForState(source, state);

    expect(diagnostics).toHaveLength(2);
    expect(diagnostics.every((item) => item.code === "duplicate-binding")).toBe(true);
    expect(diagnostics.every((item) => item.severity === "error")).toBe(true);
    expect(diagnostics.map((item) => item.range)).toEqual([
      { start: { line: 1, character: 6 }, end: { line: 1, character: 7 } },
      { start: { line: 2, character: 6 }, end: { line: 2, character: 7 } }
    ]);
  });

  it("maps severity, message, code, source, and presentation without rewriting production data", () => {
    expect(toCompilerDiagnostic("abc", diagnostic({
      severity: "error",
      message: "そのまま",
      code: "E",
      presentation: { key: "diagnostic.example", parameters: { count: 2 } }
    }))).toEqual({
      severity: "error",
      message: "そのまま",
      presentation: { key: "diagnostic.example", parameters: { count: 2 } },
      code: "E",
      source: "nuinuiCAD",
      range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } }
    });
    expect(toCompilerDiagnostic("abc", diagnostic({ severity: "warning", message: "warning" }))).toEqual({
      severity: "warning",
      message: "warning",
      source: "nuinuiCAD",
      range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } }
    });
  });

  it("projects explicitly inspected lint through the production diagnostic adapter", () => {
    const source = "nui 1\nconst Unused: number = 1\n";
    const document = AutomationDocument.fromSource(source);

    expect(compilerDiagnosticsForState(document.getSource(), document.getState())).toEqual([]);
    expect(analyzeDslLintDiagnostics(document.getState().currentCompiled)
      .map(warning => toCompilerDiagnostic(source, warning))).toEqual([
      expect.objectContaining({
        severity: "warning",
        code: "unused-typed-declaration",
        presentation: { key: "diagnostic.unused-typed-declaration", parameters: { name: "Unused" } },
        range: {
          start: { line: 1, character: 6 },
          end: { line: 1, character: 12 }
        }
      })
    ]);
  });

  it("preserves presentation metadata on the main diagnostic and related information", () => {
    const projected = toCompilerDiagnostic("abc\ndef", diagnostic({
      code: "source-namespace-collision",
      presentation: {
        key: "diagnostic.source-namespace-collision",
        parameters: { name: "A", firstLine: 1, firstKind: "point", secondKind: "group" }
      },
      physicalSpan: { segments: [{ from: 0, to: 1 }], sourceRevision: 1 },
      relatedInformation: [{
        message: "First export with this name",
        physicalSpan: { segments: [{ from: 4, to: 5 }], sourceRevision: 1 },
        presentation: { key: "diagnostic.related.first-export" }
      }]
    }));

    expect(projected).toMatchObject({
      presentation: {
        key: "diagnostic.source-namespace-collision",
        parameters: { name: "A" }
      },
      relatedInformation: [{
        presentation: { key: "diagnostic.related.first-export" }
      }]
    });
  });

  it("uses a single exact physical span", () => {
    expect(toCompilerDiagnostic("nui 1\npoint A", diagnostic({
      physicalSpan: { segments: [{ from: 6, to: 11 }], sourceRevision: 1 },
      exactSpanOnly: true
    }))).toMatchObject({
      range: { start: { line: 1, character: 0 }, end: { line: 1, character: 5 } }
    });
  });

  it("uses the first valid segment for an exact multi-segment span", () => {
    expect(toCompilerDiagnostic("abc\ndef", diagnostic({
      physicalSpan: {
        segments: [
          { from: -1, to: 0 },
          { from: 4, to: 5 }
        ],
        sourceRevision: 1
      },
      exactSpanOnly: true
    }))).toMatchObject({
      range: { start: { line: 1, character: 0 }, end: { line: 1, character: 1 } }
    });
  });

  it("drops exact diagnostics without a usable physical span", () => {
    expect(toCompilerDiagnostic("abc", diagnostic({
      line: 1,
      column: 1,
      physicalSpan: { segments: [{ from: 20, to: 21 }], sourceRevision: 1 },
      exactSpanOnly: true
    }))).toBeNull();
  });

  it("falls back to a minimal legacy line/column range", () => {
    expect(toCompilerDiagnostic("abc\n日本語", diagnostic({ line: 2, column: 2 }))).toMatchObject({
      range: { start: { line: 1, character: 1 }, end: { line: 1, character: 2 } }
    });
    expect(toCompilerDiagnostic("abc\n日本語", diagnostic({ line: 2, column: 4 }))).toMatchObject({
      range: { start: { line: 1, character: 3 }, end: { line: 1, character: 3 } }
    });
  });

  it("projects normalized CRLF offsets without shifting later lines", () => {
    const source = "nui 1\r\npoint 日本 = coordinate(x: 0, y: 1)\r\n";
    const normalized = source.replace(/\r\n/g, "\n");
    const from = normalized.indexOf("日本");
    expect(toCompilerDiagnostic(source, diagnostic({
      physicalSpan: { segments: [{ from, to: from + 2 }], sourceRevision: 1 },
      exactSpanOnly: true
    }))).toMatchObject({
      range: { start: { line: 1, character: 6 }, end: { line: 1, character: 8 } }
    });
  });

  it("keeps UTF-16 character positions for Japanese identifiers", () => {
    const source = "nui 1\nconst 日本: number = 1\n";
    const from = source.indexOf("日本");
    expect(toCompilerDiagnostic(source, diagnostic({
      physicalSpan: { segments: [{ from, to: from + 2 }], sourceRevision: 1 },
      exactSpanOnly: true
    }))).toMatchObject({
      range: { start: { line: 1, character: 6 }, end: { line: 1, character: 8 } }
    });
  });

  it("fails closed for invalid spans without throwing", () => {
    expect(() => toCompilerDiagnostic("abc", diagnostic({
      physicalSpan: { segments: [{ from: Number.NaN, to: Number.POSITIVE_INFINITY }], sourceRevision: 1 },
      exactSpanOnly: true
    }))).not.toThrow();
    expect(toCompilerDiagnostic("abc", diagnostic({
      physicalSpan: { segments: [{ from: Number.NaN, to: Number.POSITIVE_INFINITY }], sourceRevision: 1 },
      exactSpanOnly: true
    }))).toBeNull();
  });

  it("projects related ranges with CRLF/UTF-16 semantics and drops only invalid related entries", () => {
    const source = "nui 1\r\n😀required\r\n";
    const normalized = source.replace(/\r\n/g, "\n");
    const from = normalized.indexOf("required");
    const projected = toCompilerDiagnostic(source, diagnostic({
      physicalSpan: { segments: [{ from: 0, to: 5 }], sourceRevision: 1 },
      exactSpanOnly: true,
      relatedInformation: [
        {
          message: "invalid cause",
          physicalSpan: { segments: [{ from: 999, to: 1000 }], sourceRevision: 1 }
        },
        {
          message: "valid cause",
          physicalSpan: {
            segments: [{ from, to: from + "required".length }],
            sourceRevision: 1
          }
        }
      ]
    }));

    expect(projected).not.toBeNull();
    expect(projected?.message).toBe("production message");
    expect(projected?.relatedInformation).toEqual([
      {
        message: "valid cause",
        range: {
          start: { line: 1, character: 2 },
          end: { line: 1, character: 10 }
        }
      }
    ]);
  });

});


describe("#2994 shared diagnostic position projection",()=>{
  it("round-trips explicitly located UTF-16 spans, CRLF and multiple lines without clamping",()=>{
    // Normalized source: A + two UTF-16 units of emoji + two Japanese
    // characters + newline + BB + newline. Positions are hand-authored.
    const projection=createNuiDiagnosticSourceProjection("A😀日本\r\nBB\r\n");
    const cases=[
      [{from:3,to:5},{start:{line:0,character:3},end:{line:0,character:5}}],
      [{from:5,to:8},{start:{line:0,character:5},end:{line:1,character:2}}],
      [{from:9,to:9},{start:{line:2,character:0},end:{line:2,character:0}}]
    ] as const;
    for(const [span,range] of cases){
      expect(projection.fromOffsets(span)).toEqual(range);
      expect(projection.toOffsets(range)).toEqual(span);
    }
  });

  it("refuses bad main or related offset/range, with valid legacy EOF position retained",()=>{
    const projection=createNuiDiagnosticSourceProjection("😀日\n");
    for(const span of [{from:-1,to:3},{from:3,to:2},{from:0,to:5},{from:0.5,to:1},{from:NaN,to:1}])
      expect(projection.fromOffsets(span)).toBeNull();
    for(const range of [
      {start:{line:0,character:4},end:{line:0,character:4}},
      {start:{line:1,character:0},end:{line:0,character:3}},
      {start:{line:2,character:0},end:{line:2,character:0}},
      {start:{line:0,character:1.5},end:{line:0,character:2}}
    ])expect(projection.toOffsets(range)).toBeNull();
    expect(projection.toDiagnostic(diagnostic({line:1,column:4}))).toMatchObject({
      range:{start:{line:0,character:3},end:{line:0,character:3}}
    });
  });

  it("retains exact multi-segment and related policy instead of inventing legacy locations",()=>{
    const projection=createNuiDiagnosticSourceProjection("x😀\r\n日本");
    const physicalSpan={sourceRevision:5,segments:[{from:99,to:100},{from:4,to:6}]};
    const main=projection.toDiagnostic(diagnostic({exactSpanOnly:true,physicalSpan,relatedInformation:[
      {message:"bad",physicalSpan:{sourceRevision:5,segments:[{from:-1,to:1}]}},
      {message:"valid",physicalSpan:{sourceRevision:5,segments:[{from:1,to:3}]}}
    ]}));
    expect(main).toMatchObject({
      range:{start:{line:1,character:0},end:{line:1,character:2}},
      relatedInformation:[{message:"valid",range:{start:{line:0,character:1},end:{line:0,character:3}}}]
    });
    expect(main?.relatedInformation).toHaveLength(1);
    expect(projection.toDiagnostic(diagnostic({exactSpanOnly:true,line:1,column:1,physicalSpan:{sourceRevision:5,segments:[{from:99,to:100}]}}))).toBeNull();
  });
  it("rejects stale exact main ranges and keeps only related spans from the current revision",()=>{
    const projection=createNuiDiagnosticSourceProjection("😀ab\n");
    expect(projection.toOwnedDiagnostic(diagnostic({sourceRevision:3,line:1,column:1}),4)).toBeNull();
    expect(projection.toOwnedDiagnostic(diagnostic({exactSpanOnly:true,physicalSpan:{sourceRevision:3,segments:[{from:2,to:3}]}}),4)).toBeNull();
    const row=projection.toOwnedDiagnostic(diagnostic({
      sourceRevision:4,exactSpanOnly:true,physicalSpan:{sourceRevision:4,segments:[{from:2,to:3}]},
      relatedInformation:[
        {message:"stale",physicalSpan:{sourceRevision:3,segments:[{from:0,to:2}]}},
        {message:"current",physicalSpan:{sourceRevision:4,segments:[{from:3,to:4}]}}
      ]
    }),4);
    expect(row?.relatedInformation).toEqual([{message:"current",range:{start:{line:0,character:3},end:{line:0,character:4}}}]);
  });
});
