import { describe, expect, it } from "vitest";
import { compileFreshCanonicalText } from "../document/canonicalDocument";
import { buildSourceLexicalNamespaceIndex } from "./sourceLexicalNamespaceIndex";
import { analyzeModuleSemantics } from "./moduleSemanticAnalysis";
import { moduleExplicitExportTargets } from "./moduleLexicalResolution";
import { parseDslSnapshot } from "./dslParser";
import { parseDslModuleExportBlock } from "./dslExportParser";
import { createDslSemanticOccurrenceIndex } from "./dslSemanticOccurrenceIndex";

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

  it.each(["A#start", "A[1]", "A.member"])("preserves complete geometry operand %s for semantic binding", operand => {
    const authored = `export { tip: ${operand} }`;
    const parsed = parseDslModuleExportBlock(authored)!;
    expect(parsed.diagnostics).toEqual([]);
    expect(parsed.entries[0]?.referenceOperand).toBe(operand);
    const span = parsed.entries[0]!.targetSpan;
    expect(authored.slice(span.start, span.end)).toBe(operand);
  });

  it.each([
    ["export { group::tip }", "module-export-entry-invalid", "group::tip"],
    ["export { tip#start }", "module-export-entry-invalid", "tip#start"],
    ["export { tip[1] }", "module-export-entry-invalid", "tip[1]"],
    ["export { tip: A#length }", "module-export-target-invalid", "A#length"],
    ["export { tip: A?.member }", "module-export-target-invalid", "A?.member"],
    ["export { tip: 2+3 }", "module-export-target-invalid", "2+3"],
    ["export { " + '"tip"' + ": A }", "module-export-entry-invalid", '"tip": A'],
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
    "  namespace Group {",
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
  ["module M() {\n  namespace G {\n    export {}\n  }\n}\n", "module-export-block-scope", 4],
  ["module M() {\n  export {}\n  export {}\n}\n", "module-export-block-duplicate", 4]
] as const)("#1967 rejects misplaced or duplicate tables without changing module-head export", (source, code, line) => {
  const parsed = parseDslSnapshot({ normalizedSource: "nui 1\n" + source, sourceRevision: 3 });
  expect(parsed.diagnostics.filter(row => row.severity === "error").map(row => [row.line, row.code])).toEqual([[line, code]]);
});

it.each(["::P", '"tip": P', "123"].flatMap(entry => [true, false].map(sameLine => ({ entry, sameLine }))))(
  "#1967 keeps a closed malformed multiline table within the Module ($entry; inline close=$sameLine)",
  ({ entry, sameLine }) => {
    const closingLines = sameLine ? ["    " + entry + ", }"] :
      ["    " + entry + ",", "    // keep the closing brace with the table", "  }"];
    const endLine = sameLine ? 4 : 6;
    const normalizedSource = ["nui 1", "module M() {", "  export {", ...closingLines, "  point P = coordinate(x: 0, y: 0)",
      "}", "point Outside = coordinate(x: 1, y: 1)"].join("\n");
    const parsed = parseDslSnapshot({ normalizedSource, sourceRevision: 21 });
    const from = normalizedSource.indexOf("    " + entry + ",") + 4;
    expect(parsed.diagnostics.filter(row => row.severity === "error")).toEqual([
      expect.objectContaining({
        code: "module-export-entry-invalid",
        physicalSpan: { sourceRevision: 21, segments: [{ from, to: from + entry.length }] }
      })
    ]);
    expect(parsed.statements.find(row => row.kind === "moduleExportBlock")).toMatchObject({
      line: 3, endLine, entries: [], enclosing: { statementIndex: 1, branch: "then" }
    });
    expect(parsed.statements.find(row => row.name === "P")).toMatchObject({
      kind: "element", line: endLine + 1, enclosing: { statementIndex: 1, branch: "then" }
    });
    expect(parsed.statements.filter(row => row.kind === "blockEnd").map(row => row.line)).toEqual([endLine + 2]);
    expect(parsed.statements.find(row => row.name === "Outside")?.enclosing).toBeFalsy();
  }
);

it.each(["tip: P", '"tip": P'])(
  "#1967 does not swallow independently authored statements after an unclosed table with %s", entry => {
  const normalizedSource = `nui 1\nmodule M() {\n  export {\n    ${entry},\n  point P = coordinate(x: 0, y: 0)\n}`;
  const parsed = parseDslSnapshot({ normalizedSource, sourceRevision: 12 });
  expect(parsed.diagnostics.map(row => row.code)).toContain("module-export-block-unclosed");
  expect(parsed.statements.find(row => row.name === "P")).toMatchObject({ line: 5, kind: "element",
    enclosing: { statementIndex: 1, branch: "then" } });
  expect(parsed.statements.at(-1)?.kind).toBe("blockEnd");
});

it.each([true, false])("#1967 resolves each public slot to its own authored target (table first=%s)", tableFirst => {
  const table = "  export { centerPoint: center, centerLine: result::center, amount: Amount, same: same, data: Data, }";
  const lines = ["nui 1", "record Nominal(x: number)", "module Notch() {",
    ...(tableFirst ? [table] : []),
    "  point center = coordinate(x: 0, y: 0)",
    "  namespace result {",
    "    line center = segment(start: (0, 0), end: (30, 0))",
    "  }",
    "  const Amount: number = 5",
    "  const same: number = 5",
    "  const Data: Nominal = Nominal(x: 5)",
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
    ["same", doc.statements.findIndex(row => row.name === "same"), 3, slotId],
    ["data", doc.statements.findIndex(row => row.name === "Data"), 4, slotId]
  ]);
  const groupIndex = doc.statements.findIndex(row => row.kind === "namespace" && row.name === "result");
  const groupId = doc.statementMap!.statementIdByStatementIndex!.get(groupIndex);
  expect(groupId).toBeTruthy();
  expect(entries[1]?.declarationStatementIds).toEqual([groupId, entries[1]!.targetStatementId]);
  for (const entry of entries) {
    expect(doc.statementMap!.statementIndexByStatementId!.get(entry.targetStatementId)).toBe(entry.targetStatementIndex);
    expect(entry.targetStatementId).not.toBe(slotId);
  }
  expect(new Set(entries.map(entry => entry.targetStatementId)).size).toBe(5);
  expect(definition!.bodyStatementIds).not.toContain(slotId);
  expect(doc.statementMap!.elementIdByStatementIndex.has(slotIndex)).toBe(false);
});

it.each([
  ["first: P, again: P", "module-export-target-duplicate", "P"],
  ["tip: Missing", "module-export-reference-unresolved", "Missing"],
  ["tip: maybe", "module-export-reference-ineligible", "maybe"],
  ["tip: G", "module-export-reference-ineligible", "G"],
  ["tip: Outer", "module-export-reference-ineligible", "Outer"]
] as const)("#1967 rejects %s at the canonical target boundary", (entries, code, token) => {
  const source = ["nui 1", "point Outer = coordinate(x: 8, y: 9)", "module M(n: number, maybe: number?) {",
    "  point P = coordinate(x: n, y: 0)", "  namespace G {", "    point Q = coordinate(x: 0, y: 1)", "  }",
    "  export { " + entries + " }", "}"].join("\n");
  const result = compileFreshCanonicalText(source);
  const found = result.diagnostics.filter(row => row.code === code);
  expect(found).toHaveLength(1);
  const from = source.lastIndexOf(token);
  expect(found[0]?.physicalSpan?.segments).toEqual([{ from, to: from + token.length }]);
});

it.each([
  [["export { tip: P, again: P }"], "module-export-target-duplicate", []],
  [["export { tip: P, missing: Missing }"], "module-export-reference-unresolved", []],
  [["export { tip: P, bad: G }"], "module-export-reference-ineligible", []],
  [["export { tip: P }", "export { other: Q }"], "module-export-block-duplicate", []],
  [["export { tip: P, other: Q }"], null, [["tip", "P"], ["other", "Q"]]]
] as const)("#1967 agrees on complete table authority: %j", (tables, code, expected) => {
  const source = ["nui 1", "module Provider() {",
    "  point P = coordinate(x: 10, y: 0)", "  point Q = coordinate(x: 20, y: 0)",
    "  namespace G {", "    point R = coordinate(x: 30, y: 0)", "  }",
    ...tables.map(table => "  " + table), "}", "instance A = Provider()"].join("\n");
  const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: 21 });
  const ids = new Map(parsed.statements.map((_, index) => [index, "s" + index]));
  const namespace = buildSourceLexicalNamespaceIndex(parsed.statements, ids);
  const lexical = moduleExplicitExportTargets({ sourceNamespace: namespace, stableStatementIdByIndex: ids },
    parsed.statements, 1, "s1");
  expect(lexical).toBeDefined();
  expect([...lexical!].map(([name, slot]) => [name, slot.target.statement.name])).toEqual(expected);

  const current = compileFreshCanonicalText(source).currentCompiled;
  // The compiler skips semantic publication on duplicate-block parser errors;
  // the semantic producer itself must fail closed even when invoked directly.
  const semantics = code === "module-export-block-duplicate" ? analyzeModuleSemantics({
    statements: parsed.statements, sourceNamespace: namespace, stableStatementIdByIndex: ids, spans: current.spans
  }) : current.moduleSemanticAnalysis;
  const definition = semantics?.definitions.find(row => row.name === "Provider");
  const statements = code === "module-export-block-duplicate" ? parsed.statements : current.statements;
  expect(definition).toBeDefined();
  expect(current.diagnostics.filter(row => row.severity === "error").map(row => row.code))
    .toEqual(code ? [code] : []);
  expect(definition!.exports.map(slot => [slot.name, statements[slot.exportedStatementIndex]?.name])).toEqual(expected);
  expect(definition!.sourceExportEntries?.map(slot => [slot.name, statements[slot.targetStatementIndex]?.name])).toEqual(expected);
});

it("#1967 connects the public slot name to the canonical local Module export descriptor", () => {
  const source = [
    "nui 1",
    "record Box(x: number)",
    "module Provider(n: number) {",
    "  namespace result {",
    "    point P = coordinate(x: n, y: 0)",
    "    line L = segment(start: (0, 0), end: (n, 0))",
    "  }",
    "  const G: line = segment(start: (0, 10), end: (n, 10))",
    "  const Amount: number = n + 1",
    "  const Data: Box = Box(x: n)",
    "  const Values: number[] = [n, n + 1, n]",
    "  point Hidden = coordinate(x: 99, y: 99)",
    "  export { tip: result::P, edge: result::L, fixed: G, amount: Amount, data: Data, values: Values, }",
    "}",
    "instance A = Provider(n: 10)", "instance B = Provider(n: 20)",
    "point AProbe = coordinate(x: A.amount, y: A.data.x)",
    "point BProbe = coordinate(x: B.values[1], y: B.values.length)",
    "line Use = segment(start: A.tip, end: A.fixed#end)"
  ].join("\n");
  const result = compileFreshCanonicalText(source);
  expect(result.diagnostics.filter(row => row.severity === "error")).toEqual([]);
  if (result.status === "fatal") throw new Error("missing compiled root");
  const doc = result.doc;
  const def = doc.moduleSemanticAnalysis?.definitions.find(value => value.name === "Provider");
  const map = doc.statementMap!;
  const expected = [
    ["tip", "geometry", "P"], ["edge", "geometry", "L"], ["fixed", "geometry", "G"],
    ["amount", "scalar", "Amount"], ["data", "record", "Data"], ["values", "collection", "Values"]
  ].map(([name, kind, target]) => {
    const index = doc.statements.findIndex(row => row.name === target);
    expect(index).toBeGreaterThan(0);
    return [name, kind, map.statementIdByStatementIndex!.get(index)];
  });
  expect(def?.exports.map(e => [e.name, e.kind, e.exportedStatementId])).toEqual(expected);
});

it("#1967 rejects declaration exports throughout a Module at the exact authored keyword", () => {
  const lines = [
    "nui 1",
    "export record Box(x: number)",
    "export module M() {",
    "  export const Num: number = 3",
    "  namespace G {",
    "    export point Old = coordinate(x: 0, y: 0)",
    "    point Current = coordinate(x: 1, y: 2)",
    "  }",
    "  export { current: G::Current }",
    "}"
  ];
  const normalizedSource = lines.join("\n");
  const parsed = parseDslSnapshot({ normalizedSource, sourceRevision: 19 });
  const errors = parsed.diagnostics.filter(row => row.severity === "error");
  const expected = [4, 6].map(line => {
    const from = normalizedSource.indexOf(lines[line - 1]!) + lines[line - 1]!.indexOf("export");
    return { line, code: "module-declaration-export-retired", segments: [{ from, to: from + 6 }] };
  });
  expect(errors.map(row => ({ line: row.line, code: row.code, segments: row.physicalSpan?.segments }))).toEqual(expected);
  expect(errors.map(row => row.physicalSpan?.sourceRevision)).toEqual([19, 19]);
  expect(parsed.statements.find(row => row.name === "Num")).toMatchObject({ kind: "typedDeclaration", exported: false });
  expect(parsed.statements.find(row => row.name === "Old")).toMatchObject({ kind: "element", exported: false });
  expect(parsed.statements.find(row => row.name === "Box")).toMatchObject({ kind: "recordDefinition", exported: true });
  expect(parsed.statements.find(row => row.name === "M")).toMatchObject({ kind: "moduleDefinition", exported: true });
  expect(parsed.statements.filter(row => row.kind === "moduleExportBlock").flatMap(row => row.entries.map(entry => entry.name))).toEqual(["current"]);
});

describe("#2257 typed public Layer slot syntax", () => {
  it("projects the keyword, group and Layer terminal separately from the public name", () => {
    const normalizedSource = [
      "nui 1", "module Piece() {", "  // 🧵",
      "  export {", "    layer seam: layer Group::縫い目, // retained",
      "    shape: Group::縫い目,", "  }", "}"
    ].join("\n");
    const parsed = parseDslSnapshot({ normalizedSource, sourceRevision: 31 });
    expect(parsed.diagnostics).toEqual([]);
    const block = parsed.statements.find(row => row.kind === "moduleExportBlock");
    expect(block?.entries).toHaveLength(2);
    const [layer, ordinary] = block!.entries;
    const publicLayerFrom = normalizedSource.indexOf("layer seam");
    expect(layer?.publicLayerKeywordPhysicalSpan).toEqual({
      sourceRevision: 31, segments: [{ from: publicLayerFrom, to: publicLayerFrom + 5 }]
    });
    const layerFrom = normalizedSource.indexOf("layer Group");
    expect(layer?.layerKeywordPhysicalSpan).toEqual({ sourceRevision: 31, segments: [{ from: layerFrom, to: layerFrom + 5 }] });
    const tokens = [layer?.namePhysicalSpan, ...layer?.targetSegmentPhysicalSpans ?? []];
    expect(tokens.map(span => {
      expect(span?.sourceRevision).toBe(31);
      expect(span?.segments).toHaveLength(1);
      const range = span!.segments[0]!;
      return normalizedSource.slice(range.from, range.to);
    })).toEqual(["seam", "Group", "縫い目"]);
    expect(ordinary?.layerKeywordSpan).toBeUndefined();
    expect(ordinary?.targetSegments.map(segment => segment.name)).toEqual(["Group", "縫い目"]);
  });

  it.each(["layer Group.S", "layer Group?.S", "layer Group::S#x", "layer Group::S[1]", "layer Group::"])(
    "refuses unsupported typed target %s without publishing it", target => {
      const source = "export { layer seam: " + target + " }";
      const result = parseDslModuleExportBlock(source)!;
      expect(result.entries).toEqual([]);
      const from = source.indexOf(target);
      expect(result.diagnostics).toMatchObject([{ code: "module-export-target-invalid", span: { start: from, end: from + target.length } }]);
    }
  );

  it("rejects duplicates within a namespace and keeps a bare ordinary target named layer", () => {
    for (const table of ["export { seam: Shape, seam: Other }", "export { layer seam: layer Seam, layer seam: layer Other }"]) {
      const duplicate = parseDslModuleExportBlock(table)!;
      expect(duplicate.diagnostics.map(row => row.code)).toEqual(["module-export-name-duplicate"]);
    }
    const ordinary = parseDslModuleExportBlock("export { shape: layer }")!;
    expect(ordinary.diagnostics).toEqual([]);
    expect(ordinary.entries[0]?.layerKeywordSpan).toBeUndefined();
    expect(ordinary.entries[0]?.targetSegments.map(segment => segment.name)).toEqual(["layer"]);
  });
});

it("#2257 publishes a typed Layer slot without adding a value export, even with an identically named line", () => {
  const source = [
    "nui 1", "module Piece() {", "  namespace G {", "    layer Seam",
    "    line Seam = segment(start: (0, 0), end: (20, 0))",
    "    line Stitch in Seam = segment(start: (0, 5), end: (20, 5))",
    "  }", "  export { layer seamLayer: layer G::Seam, seamLine: G::Seam }", "}",
    "instance A = Piece()"
  ].join("\r\n");
  const { currentCompiled: doc, diagnostics } = compileFreshCanonicalText(source);
  expect(diagnostics).toEqual([]);
  const layerIndex = doc.statements.findIndex(row => row.kind === "layerDeclaration" && row.name === "Seam");
  const lineIndex = doc.statements.findIndex(row => row.kind === "element" && row.name === "Seam");
  const groupIndex = doc.statements.findIndex(row => row.kind === "namespace" && row.name === "G");
  const blockIndex = doc.statements.findIndex(row => row.kind === "moduleExportBlock");
  const ids = doc.statementMap!.statementIdByStatementIndex!;
  const [layerId, lineId, groupId, blockId] = [layerIndex, lineIndex, groupIndex, blockIndex].map(index => ids.get(index));
  expect(new Set([layerId, lineId, groupId, blockId]).size).toBe(4);
  expect([layerId, lineId, groupId, blockId].every(Boolean)).toBe(true);
  const definition = doc.moduleSemanticAnalysis?.definitions.find(row => row.name === "Piece");
  expect(definition?.sourceExportEntries?.map(slot => [slot.name, slot.targetStatementId, slot.declarationStatementIds,
    slot.blockStatementId, slot.entryIndex])).toEqual([
    ["seamLayer", layerId, [groupId, layerId], blockId, 0],
    ["seamLine", lineId, [groupId, lineId], blockId, 1]
  ]);
  expect(definition?.exports.map(slot => [slot.name, slot.kind, slot.exportedStatementId]))
    .toEqual([["seamLine", "geometry", lineId]]);
  const { occurrences } = createDslSemanticOccurrenceIndex(doc);
  const normalized = source.replaceAll("\r\n", "\n");
  const matches = (name: string, context: string) => {
    const from = normalized.indexOf(context) + context.lastIndexOf(name);
    return occurrences.filter(row => row.from === from && row.to === from + name.length)
      .map(row => [row.kind, row.identity]);
  };
  expect(matches("Seam", "layer G::Seam")).toEqual([["reference", { kind: "source", statementId: layerId }]]);
  const lineElementId = doc.statementMap!.elementIdByStatementIndex.get(lineIndex);
  const lineRhs = matches("Seam", "seamLine: G::Seam");
  expect(lineRhs).toEqual([[ "reference", lineElementId
    ? { kind: "element", elementId: lineElementId } : { kind: "module", target: { kind: "moduleSource", statementId: lineId }}]]);
  expect(matches("seamLayer", "seamLayer:")).toEqual([["declaration", { kind: "module", target: {
    kind: "moduleExportSlot", statementId: blockId, moduleStatementId: definition!.statementId, entryIndex: 0, namespace: "layer"
  } }]]);
});

it.each([
  ["bad: G::Seam", "module-export-reference-unresolved", "Seam"],
  ["layer bad: layer G::Shape", "module-export-reference-ineligible", "Shape"],
  ["layer bad: layer default", "module-export-reference-unresolved", "default"],
  ["layer bad: layer Missing", "module-export-reference-unresolved", "Missing"],
  ["layer bad: layer Outer", "module-export-reference-unresolved", "Outer"],
  ["layer first: layer G::Seam, layer again: layer G::Seam", "module-export-target-duplicate", "layer G::Seam"]
] as const)("#2257 rejects %s without partial source or value export authority", (entry, code, token) => {
  const source = [
    "nui 1", "layer Outer", "module Piece() {",
    "  point P = coordinate(x: 3, y: 4)", "  namespace G {", "    layer Seam",
    "    line Shape = segment(start: (0, 0), end: (20, 0))",
    "  }", "  export { valid: P, " + entry + " }", "}"
  ].join("\n");
  const { currentCompiled: doc, diagnostics } = compileFreshCanonicalText(source);
  const from = source.lastIndexOf(token);
  expect(diagnostics.filter(row => row.severity === "error").map(row => [row.code, row.physicalSpan?.segments]))
    .toEqual([[code, [{ from, to: from + token.length }]]]);
  const definition = doc.moduleSemanticAnalysis?.definitions.find(row => row.name === "Piece");
  expect(definition?.sourceExportEntries).toEqual([]);
  expect(definition?.exports).toEqual([]);
});

describe("#2257 disjoint public Layer and ordinary namespaces", () => {
  it.each([false, true])("allows a shared public and backing spelling in either order (Layer first=%s)", layerFirst => {
    const entries = layerFirst ? "layer Outline: layer Outline, Outline: Outline" :
      "Outline: Outline, layer Outline: layer Outline";
    const source = [
      "nui 1", "module Pattern() {", "  layer Outline",
      "  line Outline = segment(start: (0, 0), end: (20, 0))",
      "  export { " + entries + " }", "}", "instance A = Pattern()",
      "const Length: number = A.Outline#length"
    ].join("\r\n");
    const { currentCompiled: doc, diagnostics } = compileFreshCanonicalText(source);
    expect(diagnostics).toEqual([]);
    const definition = doc.moduleSemanticAnalysis?.definitions.find(row => row.name === "Pattern");
    const layerIndex = doc.statements.findIndex(row => row.kind === "layerDeclaration" && row.name === "Outline");
    const lineIndex = doc.statements.findIndex(row => row.kind === "element" && row.name === "Outline");
    expect(layerIndex).toBeGreaterThan(0);
    expect(lineIndex).toBeGreaterThan(layerIndex);
    const ids = doc.statementMap?.statementIdByStatementIndex;
    expect(definition?.sourceExportEntries?.map(row => [row.name, row.targetStatementId, row.entryIndex])).toEqual([
      ["Outline", ids?.get(layerFirst ? layerIndex : lineIndex), 0],
      ["Outline", ids?.get(layerFirst ? lineIndex : layerIndex), 1]
    ]);
    expect(definition?.exports.map(row => [row.name, row.kind, row.exportedStatementId])).toEqual([
      ["Outline", "geometry", ids?.get(lineIndex)]
    ]);
  });

  it.each(["Outline: layer Outline", "layer Outline: Outline"])("refuses the one-sided mapping %s", entry => {
    const source = "export { " + entry + " }";
    expect(parseDslModuleExportBlock(source)?.diagnostics).toMatchObject([
      { code: "module-export-entry-invalid", span: { start: 9, end: 9 + entry.length } }
    ]);
  });
});

it("#2257 does not take the next Layer declaration into a genuinely unclosed export table", () => {
  const normalizedSource = [
    "nui 1", "module M() {", "  export {", "    layer Seam: layer Backing,",
    "  layer Separate", "  point P = coordinate(x: 1, y: 2)", "}"
  ].join("\n");
  const parsed = parseDslSnapshot({ normalizedSource, sourceRevision: 42 });
  expect(parsed.diagnostics.map(row => row.code)).toEqual(["module-export-block-unclosed"]);
  expect(parsed.statements.find(row => row.kind === "moduleExportBlock")).toMatchObject({
    line: 3, endLine: 4, entries: []
  });
  expect(parsed.statements.find(row => row.name === "Separate")).toMatchObject({
    kind: "layerDeclaration", line: 5, enclosing: { statementIndex: 1, branch: "then" }
  });
  expect(parsed.statements.find(row => row.name === "P")).toMatchObject({
    kind: "element", line: 6, enclosing: { statementIndex: 1, branch: "then" }
  });
});

it.each(["layer:", "layer :", "layer\t:"])("#2257 keeps an ordinary public identifier in %j", lhs => {
  const text = "export { " + lhs + " Edge, layer layer: layer Edge }";
  const { diagnostics, entries } = parseDslModuleExportBlock(text)!;
  expect(diagnostics).toEqual([]);
  expect(entries.map(entry => [entry.name, Boolean(entry.layerKeywordSpan),
    text.slice(entry.nameSpan.start, entry.nameSpan.end)])).toEqual([
    ["layer", false, "layer"], ["layer", true, "layer"]
  ]);
});

it("#2393 retains the one authored token for ordinary and Layer shorthand, without an invented keyword", () => {
  const text = "export { 輪郭, layer 輪郭, Alias: Point, layer Public: layer Ink }";
  const result = parseDslModuleExportBlock(text)!;
  expect(result.diagnostics).toEqual([]);
  const tokens = result.entries.map(entry => ({
    name: text.slice(entry.nameSpan.start, entry.nameSpan.end),
    target: text.slice(entry.targetSpan.start, entry.targetSpan.end),
    shared: entry.nameSpan.start === entry.targetSegments[0]?.start &&
      entry.nameSpan.end === entry.targetSegments[0]?.end,
    shorthand: entry.shorthand ?? false,
    keywordRange: entry.layerKeywordSpan
  }));
  expect(tokens).toEqual([
    { name: "輪郭", target: "輪郭", shared: true, shorthand: true, keywordRange: undefined },
    { name: "輪郭", target: "layer 輪郭", shared: true, shorthand: true, keywordRange: { start: 13, end: 18 } },
    { name: "Alias", target: "Point", shared: false, shorthand: false, keywordRange: undefined },
    { name: "Public", target: "layer Ink", shared: false, shorthand: false, keywordRange: { start: 51, end: 56 } }
  ]);
  expect(result.entries[1]?.publicLayerKeywordSpan).toEqual(result.entries[1]?.layerKeywordSpan);
});

it("#2393 contains bare Layer entries only within a closed table", () => {
  const normalizedSource = [
    "nui 1", "module M() {", "  export {", "    layer Ink, DMC14, // comment", "  }",
    "  layer Ink", '  const DMC14: string = "#d0fbb2"', "}"
  ].join("\n");
  const parsed = parseDslSnapshot({ normalizedSource, sourceRevision: 38 });
  expect(parsed.diagnostics).toEqual([]);
  const table = parsed.statements.find(row => row.kind === "moduleExportBlock");
  expect(table).toMatchObject({ line: 3, endLine: 5, entries: [
    { name: "Ink", shorthand: true }, { name: "DMC14", shorthand: true }
  ] });
  expect(parsed.statements.find(row => row.name === "Ink")).toMatchObject({ kind: "layerDeclaration", line: 6 });
});
it.each([["  ", "    "], ["", ""]])(
  "#2393 keeps a terminal Layer declaration and Module close after an unclosed table (%j)",
  (bodyIndent, entryIndent) => {
    const normalizedSource = [
      "nui 1", "module M() {", bodyIndent + "layer Backing", bodyIndent + "export {",
      entryIndent + "layer Seam: layer Backing,", bodyIndent + "layer Separate",
      "}", "point Outside = coordinate(x: 1, y: 2)"
    ].join("\n");
    const parsed = parseDslSnapshot({ normalizedSource, sourceRevision: 43 });
    expect(parsed.diagnostics.map(row => row.code)).toEqual(["module-export-block-unclosed"]);
    expect(parsed.statements.find(row => row.kind === "moduleExportBlock")).toMatchObject({
      line: 4, endLine: 5, entries: []
    });
    expect(parsed.statements.find(row => row.name === "Separate")).toMatchObject({
      kind: "layerDeclaration", line: 6, enclosing: { statementIndex: 1, branch: "then" }
    });
    expect(parsed.statements.filter(row => row.kind === "blockEnd").map(row => row.line)).toEqual([7]);
    expect(parsed.statements.find(row => row.name === "Outside")?.enclosing).toBeFalsy();
  }
);

it.each(["", "  "])("#2393 accepts a comma-less Layer when the Module has its own close (%j)", indent => {
  const normalizedSource = [
    "nui 1", "module M() {", indent + "export {", indent + "layer Ink", indent + "}",
    indent + "layer Ink", "}", "point Outside = coordinate(x: 1, y: 2)"
  ].join("\n");
  const parsed = parseDslSnapshot({ normalizedSource, sourceRevision: 44 });
  expect(parsed.diagnostics).toEqual([]);
  expect(parsed.statements.find(row => row.kind === "moduleExportBlock")).toMatchObject({
    line: 3, endLine: 5, entries: [{ name: "Ink", shorthand: true }]
  });
  expect(parsed.statements.find(row => row.name === "Ink")).toMatchObject({ kind: "layerDeclaration", line: 6 });
  expect(parsed.statements.filter(row => row.kind === "blockEnd").map(row => row.line)).toEqual([7]);
  expect(parsed.statements.find(row => row.name === "Outside")?.enclosing).toBeFalsy();
});

describe("#2835 conditional point export marker", () => {
  it("preserves names and entry order alongside direct const and ordinary mappings", () => {
    const text = "export { const Ink: string = \"dark\"\nlabel?: colored::P, regular: Q }";
    const result = parseDslModuleExportBlock(text)!;
    expect(result.diagnostics).toEqual([]);
    expect(result.entries.map(entry => entry.name)).toEqual(["Ink","label","regular"]);
    const entry = result.entries[1]!;
    expect(entry.optionalMarkerSpan && text.slice(entry.optionalMarkerSpan.start, entry.optionalMarkerSpan.end)).toBe("?");
    expect(text.slice(entry.nameSpan.start, entry.nameSpan.end)).toBe("label");
    expect(text.slice(entry.targetSpan.start, entry.targetSpan.end)).toBe("colored::P");
    expect(result.entries[2]?.optionalMarkerSpan).toBeUndefined();
  });
  it("parses an arbitrary-depth conditional export operand",()=>{
    const result=parseDslModuleExportBlock("export { label?: colored::nested::P }");
    expect(result?.diagnostics).toEqual([]);
    expect(result?.entries).toHaveLength(1);
  });
  it.each([
    "export { label?: P }",
    "export { layer label?: layer P }", "export { label?: colored::P#x }",
    "export { label? }", "export { label?: colored::P, label: P }"
  ])("rejects unsupported or duplicate marker syntax %s", text => {
    expect(parseDslModuleExportBlock(text)?.diagnostics.length).toBeGreaterThan(0);
  });
});


it("accepts defining-root public geometry and Layer slots under the single nui1 interpretation",()=>{
  const source=["nui 1","point P=coordinate(x:99,y:0)","layer Ink","module Piece() {","layer Ink",
    "point P in Ink=coordinate(x:1,y:0)","export { tip: ::P, layer ink: layer ::Ink }","}","instance I=Piece()"].join("\n");
  const compiled=compileFreshCanonicalText(source).doc;
  expect(compiled.diagnostics).toEqual([]);
  const localPoint=compiled.statements.findIndex((s,i)=>i>3&&s.kind==="element"&&s.name==="P");
  const layer=compiled.statements.findIndex((s,i)=>i>3&&s.kind==="layerDeclaration"&&s.name==="Ink");
  expect(compiled.moduleSemanticAnalysis?.definitions[0]?.sourceExportEntries?.map(e=>e.targetStatementIndex)).toEqual([localPoint,layer]);
});
