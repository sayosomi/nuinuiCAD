import { compileFreshCanonicalText } from "@nuinuicad/nui-language/document";
import { describe, expect, it } from "vitest";
import { compileDslDocument, createModuleRuntimeContext, queryDslCompletion, queryDslDefinition, queryDslFormatting, queryDslReferences, planDslRenameEditsResult } from "@nuinuicad/nui-language";
import {
  analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, buildMultiDocumentSemanticOccurrenceIndex,
  createMultiDocumentModuleRenameDocumentProof, documentIdFromHost, planMultiDocumentRename,
  projectMultiDocumentModuleSemanticDocumentView, queryMultiDocumentDefinition, queryMultiDocumentReferences,
  moduleDeclarationContributor, savedSourceFingerprintFromHost, type MultiDocumentSavedSourceLoader
} from "@nuinuicad/nui-language/workspace";

const paletteBody = [
  "  const Bright: string = \"#D0FBB2\"",
  "  const Dark: string = \"#6F2F00\"",
  "  export { DMC14: Bright, DMC300: Dark }"
];
const palette = ["nui 1", "export module ThreadPalette() {", ...paletteBody, "}"].join("\n");
const face = (callee: string, fill: string, color: string) => [
  "module FaceColor() {",
  `  instance Palette = ${callee}()`,
  "  const DMC14: string = \"#123456\"",
  "  style Hair {", "    width: 0px,", `    fill: ${fill},`, "  }",
  "  style Edge {", `    color: ${color},`, "  }",
  "  line Closed[Hair] = polyline(points: [(0,0),(20,0),(20,20)], closed: true)",
  "  line Stroke[Edge] = segment(start: (0,0), end: (20,0))",
  "}",
  "instance Face = FaceColor()"
];
const assertFixedStyle = (compiled: ReturnType<typeof compileDslDocument>, fillHex: string, strokeHex: string) => {
  expect(compiled.diagnostics).toEqual([]);
  expect(compiled.document?.modifiers).toEqual(expect.arrayContaining([
    expect.objectContaining({ name: "Hair", widthPx: 0, fill: { kind: "fixed", hex: fillHex.toLowerCase() } }),
    expect.objectContaining({ name: "Edge", color: { kind: "fixed", hex: strokeHex.toLowerCase() } })
  ]));
};

const compileSavedPalette = async (saved: string, fingerprint: string) => {
  const source = ["nui 1", 'import "./palette.nui" as paletteLib',
    ...face("paletteLib::ThreadPalette", "Palette.DMC14", "Palette.DMC300")].join("\n");
  const documentId = documentIdFromHost("file:///style-public-palette/color.nui");
  const paletteId = documentIdFromHost("file:///style-public-palette/palette.nui");
  const loader: MultiDocumentSavedSourceLoader = {
    async loadSavedDependency(importer, path) {
      return importer === documentId && path === "./palette.nui" ? { status: "loaded", snapshot: {
        kind: "dependency-saved", documentId: paletteId, normalizedSource: saved,
        savedSourceFingerprint: savedSourceFingerprintFromHost(fingerprint)
      } } : { status: "failed", reason: "missing" };
    }
  };
  const graph = await buildMultiDocumentImportGraph({
    root: { kind: "root-current", documentId, normalizedSource: source, sourceRevision: 1 },
    stagedAuthoredEndpoint: true, loader, declarationContributors: [moduleDeclarationContributor]
  });
  const semantics = analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles: true });
  const artifact = graph.nodes.get(documentId)!.artifact;
  return compileDslDocument(source, {
    preparsed: artifact.parsed, sourceRevision: 1, assignedStatementIds: artifact.statementIdByStatementIndex,
    moduleRuntimeContext: createModuleRuntimeContext(graph, semantics), stagedRootScalarReferenceRoles: true
  });
};

describe("#2391 public fixed palette colors", () => {
  it("uses the exact aliased public slots in an instance of a local Module", () => {
    const source = ["nui 1", "module ThreadPalette() {", ...paletteBody, "}",
      ...face("ThreadPalette", "Palette.DMC14", "Palette.DMC300")].join("\n");
    assertFixedStyle(compileDslDocument(source, { stagedRootScalarReferenceRoles: true }), "#D0FBB2", "#6F2F00");
  });

  it("uses the exact saved palette and updates its consumers when the saved color changes", async () => {
    assertFixedStyle(await compileSavedPalette(palette, "palette-v1"), "#D0FBB2", "#6F2F00");
    assertFixedStyle(await compileSavedPalette(palette.replace("#D0FBB2", "#FE9821"), "palette-v2"), "#FE9821", "#6F2F00");
  });

  it("navigates and safely renames the saved public color slot, never the backing const", async () => {
    const caller = await compileSavedPalette(palette, "palette-v1");
    expect(caller.diagnostics).toEqual([]);
    const context = caller.moduleRuntimeContext;
    if (!context) throw new Error("Expected canonical saved graph");
    const source = context.graph.rootSource;
    const paletteId = documentIdFromHost("file:///style-public-palette/palette.nui");
    const saved = context.graph.nodes.get(paletteId)!.artifact;
    const definingSource = { kind: "root-current" as const, documentId: paletteId, normalizedSource: palette, sourceRevision: 1 };
    const definingGraph = await buildMultiDocumentImportGraph({
      root: definingSource, stagedAuthoredEndpoint: true, rootStatementIdByStatementIndex: saved.statementIdByStatementIndex,
      loader: { async loadSavedDependency() { return { status: "failed", reason: "missing" }; } },
      declarationContributors: [moduleDeclarationContributor]
    });
    const definingAnalysis = analyzeMultiDocumentModuleSemantics(definingGraph, { stagedRootScalarReferenceRoles: true });
    const defining = compileDslDocument(palette, {
      preparsed: definingGraph.nodes.get(paletteId)!.artifact.parsed, sourceRevision: 1,
      assignedStatementIds: saved.statementIdByStatementIndex,
      moduleRuntimeContext: createModuleRuntimeContext(definingGraph, definingAnalysis), stagedRootScalarReferenceRoles: true
    });
    const index = buildMultiDocumentSemanticOccurrenceIndex({
      graph: context.graph, documentViews: [projectMultiDocumentModuleSemanticDocumentView({ source, compiled: caller })]
    });
    const definingIndex = buildMultiDocumentSemanticOccurrenceIndex({
      graph: definingGraph, documentViews: [projectMultiDocumentModuleSemanticDocumentView({ source: definingSource, compiled: defining })]
    });
    const from = source.normalizedSource.indexOf("Palette.DMC14") + "Palette.".length;
    const slot = palette.indexOf("DMC14:");
    const range = (offset: number) => ({ from: offset, to: offset + 5 });
    expect(queryMultiDocumentDefinition({ index, documentId: source.documentId, position: from + 1 })).toMatchObject({
      reference: { range: range(from) }, target: { source: { documentId: paletteId }, range: range(slot) }
    });
    const reverseImporters = { status: "complete" as const, indexes: [definingIndex] };
    expect(queryMultiDocumentReferences({ index, documentId: source.documentId, position: from + 1, reverseImporters })?.references)
      .toMatchObject([{ source: { documentId: source.documentId }, range: range(from) }]);
    const renamed = planMultiDocumentRename({
      index, documentId: source.documentId, position: from + 1, newName: "LightGreen", reverseImporters,
      proveDocument: createMultiDocumentModuleRenameDocumentProof({
        graph: context.graph, analysis: context.analysis, graphs: [definingGraph],
        compiledByDocument: new Map([[source.documentId, caller], [paletteId, defining]])
      })
    });
    expect(renamed.status).toBe("ok");
    if (renamed.status !== "ok") throw new Error(JSON.stringify(renamed));
    expect(new Map(renamed.plan.documents.map(document => [document.source.documentId, document.edits]))).toEqual(new Map([
      [paletteId, [{ ...range(slot), expectedText: "DMC14", newText: "LightGreen" }]],
      [source.documentId, [{ ...range(from), expectedText: "DMC14", newText: "LightGreen" }]]
    ]));
    const stale = buildMultiDocumentSemanticOccurrenceIndex({
      graph: context.graph, documentViews: [projectMultiDocumentModuleSemanticDocumentView({
        source: { ...source, sourceRevision: source.sourceRevision + 1 }, compiled: caller
      })]
    });
    expect(queryMultiDocumentDefinition({ index: stale, documentId: source.documentId, position: from + 1 })).toBeNull();
  });

  it("completes only the public fixed-color slot without rewriting the receiver", () => {
    const source = ["nui 1", "module ThreadPalette() {", ...paletteBody, "}",
      ...face("ThreadPalette", "Palette.", "Palette.DMC300")].join("\n");
    const compiled = compileFreshCanonicalText(source, true).currentCompiled;
    const sourceRevision = compiled.spans.sourceMap.sourceRevision;
    const position = source.indexOf("fill: Palette.") + "fill: Palette.".length;
    const result = queryDslCompletion({
      source: { normalizedSource: source, sourceRevision }, semantic: { compiled, sourceRevision }, position
    });
    expect(result?.replacementRange).toEqual({ from: position, to: position });
    expect(result?.candidates.map(candidate => candidate.label)).toEqual(["DMC14", "DMC300"]);
    const stale = queryDslCompletion({
      source: { normalizedSource: source, sourceRevision: sourceRevision + 1 },
      semantic: { compiled, sourceRevision }, position
    });
    expect(stale?.candidates).toEqual([]);
  });

  it("formats the authored palette token without replacing it with the resolved hex", () => {
    const source = ["nui 1", "module ThreadPalette() {", ...paletteBody, "}",
      ...face("ThreadPalette", "Palette.DMC14", "Palette.DMC300")].join("\n");
    const edits = queryDslFormatting({ normalizedSource: source, options: { tabSize: 2, insertSpaces: true } });
    const edited = [...edits].sort((a, b) => b.range.from - a.range.from).reduce((text, edit) =>
      text.slice(0, edit.range.from) + edit.newText + text.slice(edit.range.to), source);
    expect(edited).toContain("fill: Palette.DMC14,");
    expect(edited).toContain("color: Palette.DMC300,");
    assertFixedStyle(compileDslDocument(edited, { stagedRootScalarReferenceRoles: true }), "#D0FBB2", "#6F2F00");
  });

  it("never publishes a color when no final Module analysis can resolve the receiver", () => {
    const compiled = compileDslDocument("nui 1\nstyle Hair {\n  fill: Missing.Light,\n}\n",
      { stagedRootScalarReferenceRoles: true });
    expect(compiled.document).toBeNull();
    expect(compiled.diagnostics.filter(item => item.severity === "error")).toMatchObject([
      { code: "style-public-color-reference-unavailable", exactSpanOnly: true }
    ]);
  });

  it("keeps the receiver, public slot and backing declaration distinct in native source queries", () => {
    const source = ["nui 1", "module ThreadPalette() {", ...paletteBody, "}",
      ...face("ThreadPalette", "Palette.DMC14", "Palette.DMC300")].join("\n");
    const compiled = compileFreshCanonicalText(source, true).currentCompiled;
    const sourceRevision = compiled.spans.sourceMap.sourceRevision;
    const context = { source: { normalizedSource: source, sourceRevision }, semantic: { compiled, sourceRevision } };
    const slot = source.indexOf("DMC14: Bright");
    const backing = source.indexOf("Bright: string");
    const receiverDeclaration = source.indexOf("Palette = ThreadPalette");
    const receiver = source.indexOf("Palette.DMC14");
    const publicUse = receiver + "Palette.".length;
    const range = (from: number, length: number) => ({ from, to: from + length });
    expect(queryDslDefinition({ ...context, position: publicUse + 1 })).toMatchObject({
      referenceRange: range(publicUse, 5), declarationRange: range(slot, 5)
    });
    expect(queryDslDefinition({ ...context, position: receiver + 1 })).toMatchObject({
      referenceRange: range(receiver, 7), declarationRange: range(receiverDeclaration, 7)
    });
    expect(queryDslReferences({ ...context, position: slot + 1 })?.referenceRanges).toEqual([range(publicUse, 5)]);
    const rename = planDslRenameEditsResult(context, publicUse + 1, "LightGreen");
    expect(rename.status).toBe("ok");
    if (rename.status !== "ok") throw new Error(JSON.stringify(rename));
    expect(rename.plan.edits).toEqual([slot, publicUse].map(from => ({
      ...range(from, 5), expectedText: "DMC14", newText: "LightGreen"
    })));
    expect(rename.plan.edits.some(edit => edit.from === backing || edit.from === receiver)).toBe(false);
  });

  it.each([
    ["Palette.Bright", undefined, "style-const-unresolved"],
    ["Palette.Unknown", undefined, "style-const-unresolved"],
    ["Palette::DMC14", undefined, "style-fill-invalid"],
    ["Palette?.DMC14", undefined, "style-fill-invalid"],
    ["Palette[0].DMC14", undefined, "style-fill-invalid"],
    ["Palette.DMC14.Other", undefined, "style-fill-invalid"],
    ["Palette.DMC14", 'const Bright: string = "#nothex"', "style-const-invalid-color"],
    ["Palette.DMC14", 'const Bright: string = Dark', "style-const-not-literal"],
    ["Palette.DMC14", 'const Bright: number = 7', "style-const-unresolved"]
  ])("refuses %s with backing %s rather than falling back", (token, backing, code) => {
    const body = backing ? [paletteBody[1]!, "  " + backing, paletteBody[2]!] : paletteBody;
    const source = ["nui 1", "module ThreadPalette() {", ...body, "}",
      ...face("ThreadPalette", token, "#6F2F00")].join("\n");
    const compiled = compileDslDocument(source, { stagedRootScalarReferenceRoles: true });
    expect(compiled.document).toBeNull();
    const diagnostic = compiled.diagnostics.find(item => item.code === code);
    expect(diagnostic).toBeDefined();
    if (code !== "style-fill-invalid") {
      const from = source.indexOf(`fill: ${token}`) + "fill: ".length;
      expect(diagnostic?.physicalSpan?.segments).toEqual([{ from, to: from + token.length }]);
    }
  });

  it("resolves a Group-qualified palette instance rather than a same-name root instance", () => {
    const source = [
      "nui 1", "module ThreadPalette() {", ...paletteBody, "}",
      "module Other() {", 'const Bright: string = "#000000"', "export { DMC14: Bright }", "}",
      "instance Palette = Other()", "group Grouped {", "instance Palette = ThreadPalette()", "}",
      "style Hair {", "width: 0px,", "fill: Grouped::Palette.DMC14,", "}",
      "style Edge {", "color: Grouped::Palette.DMC300,", "}",
      "line Closed[Hair] = polyline(points: [(0,0),(20,0),(20,20)], closed: true)",
      "line Stroke[Edge] = segment(start: (0,0), end: (20,0))"
    ].join("\n");
    assertFixedStyle(compileDslDocument(source, { stagedRootScalarReferenceRoles: true }), "#D0FBB2", "#6F2F00");
  });

  it("retains existing bare const and direct fixed colors", () => {
    const source = ["nui 1", "module ThreadPalette() {", ...paletteBody, "}",
      ...face("ThreadPalette", "DMC14", "#6F2F00")].join("\n");
    assertFixedStyle(compileDslDocument(source, { stagedRootScalarReferenceRoles: true }), "#123456", "#6F2F00");
  });
});
