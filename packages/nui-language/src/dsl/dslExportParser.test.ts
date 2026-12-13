import { describe, expect, it } from "vitest";
import { compileFreshCanonicalText } from "../document/canonicalDocument";
import { parseDslSnapshot } from "./dslParser";
import { parseDslModuleExportBlock } from "./dslExportParser";

describe("#1967 explicit Module export-block grammar", () => {
  it("keeps separate logical ranges for the public slot and each internal segment", () => {
    const text = 'export { tip: result::P, 輪郭: result::外側, same: same, }';
    const block = parseDslModuleExportBlock(text)!;
    expect(block.diagnostics).toEqual([]);
    expect(block.entries.map(entry => ({
      name: entry.name, nameToken: text.slice(entry.nameSpan.start, entry.nameSpan.end),
      target: entry.targetSegments.map(segment => [segment.name, text.slice(segment.start, segment.end)])
    }))).toEqual([
      { name: "tip", nameToken: "tip", target: [["result", "result"], ["P", "P"]] },
      { name: "輪郭", nameToken: "輪郭", target: [["result", "result"], ["外側", "外側"]] },
      { name: "same", nameToken: "same", target: [["same", "same"]] }
    ]);
    expect(block.entries[0]?.nameSpan).toEqual({ start: 9, end: 12 });
    expect(block.entries[0]?.targetSpan).toEqual({ start: 14, end: 23 });
    expect(parseDslModuleExportBlock("export {}")).toEqual({ entries: [], diagnostics: [] });
    for (const unrelated of ["export module M() {", "export record Box(x: number)", "export alias::Name", "export point P"]) {
      expect(parseDslModuleExportBlock(unrelated)).toBeNull();
    }
  });

  it.each([
    ["export { tip }", "module-export-entry-invalid", "tip"],
    ["export { tip: A#start }", "module-export-target-invalid", "A#start"],
    ["export { tip: A[1] }", "module-export-target-invalid", "A[1]"],
    ["export { tip: A.member }", "module-export-target-invalid", "A.member"],
    ["export { tip: 2+3 }", "module-export-target-invalid", "2+3"],
    ["export { " + '"tip"' + ": A }", "module-export-entry-invalid", '"tip": A'],
    ["export { tip: ::A }", "module-export-target-invalid", "::A"],
    ["export { tip: A, tip: B, }", "module-export-name-duplicate", "tip"],
    ["export { tip: A,, edge: B }", "module-export-entry-invalid", ""],
    ["export { tip: A", "module-export-block-unclosed", "{"]
  ] as const)("rejects %s at the independent authored range", (text, code, token) => {
    const block = parseDslModuleExportBlock(text)!;
    expect(block.diagnostics.map(row => row.code)).toEqual([code]);
    const position = block.diagnostics[0]!.span;
    expect(text.slice(position.start, position.end)).toBe(token);
    if (code === "module-export-name-duplicate") expect(position.start).toBe(text.lastIndexOf("tip"));
  });
});

it("#1967 keeps a multiline table in its Module and projects individual physical spans", () => {
  const normalizedSource = [
    "nui 1",
    "export module Provider() {",
    "  // 🧵 preceding comment",
    "  export {",
    "    tip: Group::P, // comment",
    "",
    "    輪郭: Group::外側,",
    "  }",
    "  group Group {",
    "    point P = coordinate(x: 0, y: 0)",
    "    point 外側 = coordinate(x: 1, y: 2)",
    "  }",
    "}"
  ].join("\n");
  const parsed = parseDslSnapshot({ normalizedSource, sourceRevision: 17 });
  expect(parsed.diagnostics.filter(row => row.severity === "error")).toEqual([]);
  const statement = parsed.statements.find(row => row.kind === "moduleExportBlock");
  expect(statement).toMatchObject({ line: 4, endLine: 8, sourceRevision: 17, opensBlock: false,
    enclosing: { statementIndex: 1, branch: "then" } });
  expect(parsed.statements[1]).toMatchObject({ kind: "moduleDefinition", exported: true });
  expect(parsed.statements.slice(-2).map(row => row.kind)).toEqual(["blockEnd", "blockEnd"]);
  const actual = statement?.entries.map(entry => {
    const spans = [entry.namePhysicalSpan, ...entry.targetSegmentPhysicalSpans ?? []];
    return spans.map(span => {
      expect(span?.sourceRevision).toBe(17);
      expect(span?.segments).toHaveLength(1);
      const range = span!.segments[0]!;
      return normalizedSource.slice(range.from, range.to);
    });
  });
  expect(actual).toEqual([["tip", "Group", "P"], ["輪郭", "Group", "外側"]]);
});

it.each([
  ["export {}\n", "module-export-block-scope", 2],
  ["module M() {\n  group G {\n    export {}\n  }\n}\n", "module-export-block-scope", 4],
  ["module M() {\n  export {}\n  export {}\n}\n", "module-export-block-duplicate", 4]
] as const)("#1967 rejects misplaced or duplicate tables without changing module-head export", (source, code, line) => {
  const parsed = parseDslSnapshot({ normalizedSource: "nui 1\n" + source, sourceRevision: 3 });
  expect(parsed.diagnostics.filter(row => row.severity === "error").map(row => [row.line, row.code])).toEqual([[line, code]]);
});

it("#1967 does not swallow independently authored statements after an unclosed table", () => {
  const normalizedSource = "nui 1\nmodule M() {\n  export {\n    tip: P,\n  point P = coordinate(x: 0, y: 0)\n}";
  const parsed = parseDslSnapshot({ normalizedSource, sourceRevision: 12 });
  expect(parsed.diagnostics.map(row => row.code)).toContain("module-export-block-unclosed");
  expect(parsed.statements.find(row => row.name === "P")).toMatchObject({ line: 5, kind: "element" });
  expect(parsed.statements.at(-1)?.kind).toBe("blockEnd");
});

it.each([true, false])("#1967 resolves each public slot to its own authored target (table first=%s)", tableFirst => {
  const table = "  export { centerPoint: center, centerLine: result::center, amount: Amount, same: same, }";
  const lines = ["nui 1", "module Notch() {",
    ...(tableFirst ? [table] : []),
    "  point center = coordinate(x: 0, y: 0)",
    "  group result {",
    "    line center = segment(start: (0, 0), end: (30, 0))",
    "  }",
    "  const Amount: number = 5",
    "  const same: number = 5",
    ...(tableFirst ? [] : [table]),
    "}", "instance A = Notch()"];
  const result = compileFreshCanonicalText(lines.join("\r\n"));
  expect(result.diagnostics.filter(row => row.severity === "error")).toEqual([]);
  if (result.status === "fatal") throw new Error("missing compiled Module");
  const doc = result.doc;
  const definition = doc.moduleSemanticAnalysis?.definitions.find(item => item.name === "Notch");
  expect(definition).toBeDefined();
  const entries = definition!.sourceExportEntries!;
  const slotIndex = doc.statements.findIndex(row => row.kind === "moduleExportBlock");
  const slotId = doc.statementMap!.statementIdByStatementIndex!.get(slotIndex);
  expect(slotId).toBeTruthy();
  expect(entries.map(entry => [entry.name, entry.targetStatementIndex, entry.entryIndex, entry.blockStatementId])).toEqual([
    ["centerPoint", doc.statements.findIndex(row => row.kind === "element" && row.category === "point" && row.name === "center"), 0, slotId],
    ["centerLine", doc.statements.findIndex(row => row.kind === "element" && row.category === "line" && row.name === "center"), 1, slotId],
    ["amount", doc.statements.findIndex(row => row.name === "Amount"), 2, slotId],
    ["same", doc.statements.findIndex(row => row.name === "same"), 3, slotId]
  ]);
  const groupIndex = doc.statements.findIndex(row => row.kind === "group" && row.name === "result");
  const groupId = doc.statementMap!.statementIdByStatementIndex!.get(groupIndex);
  expect(groupId).toBeTruthy();
  expect(entries[1]?.declarationStatementIds).toEqual([groupId, entries[1]!.targetStatementId]);
  for (const entry of entries) {
    expect(doc.statementMap!.statementIndexByStatementId!.get(entry.targetStatementId)).toBe(entry.targetStatementIndex);
    expect(entry.targetStatementId).not.toBe(slotId);
  }
  expect(new Set(entries.map(entry => entry.targetStatementId)).size).toBe(4);
  expect(definition!.bodyStatementIds).not.toContain(slotId);
  expect(doc.statementMap!.elementIdByStatementIndex.has(slotIndex)).toBe(false);
});

it.each([
  ["first: P, again: P", "module-export-target-duplicate", "P"],
  ["tip: Missing", "module-export-reference-unresolved", "Missing"],
  ["tip: n", "module-export-reference-ineligible", "n"],
  ["tip: G", "module-export-reference-ineligible", "G"],
  ["tip: Outer", "module-export-reference-ineligible", "Outer"]
] as const)("#1967 rejects %s at the canonical target boundary", (entries, code, token) => {
  const source = ["nui 1", "point Outer = coordinate(x: 8, y: 9)", "module M(n: number) {",
    "  point P = coordinate(x: n, y: 0)", "  group G {", "    point Q = coordinate(x: 0, y: 1)", "  }",
    "  export { " + entries + " }", "}"].join("\n");
  const result = compileFreshCanonicalText(source);
  const found = result.diagnostics.filter(row => row.code === code);
  expect(found).toHaveLength(1);
  const from = source.lastIndexOf(token);
  expect(found[0]?.physicalSpan?.segments).toEqual([{ from, to: from + token.length }]);
});
