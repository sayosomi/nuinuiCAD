import { compileFreshCanonicalText } from "@nuinuicad/nui-language/document";
import { describe, expect, it } from "vitest";
import { compileDslDocument, createModuleRuntimeContext, queryDslCompletion, queryDslDefinition, queryDslFormatting, queryDslReferences, queryDslReferenceSpellingEdits, planDslRenameEditsResult } from "@nuinuicad/nui-language";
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
const decoyId = documentIdFromHost("file:///style-public-palette/decoy.nui");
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

const compileSavedPalette = async (
  saved: string, fingerprint: string,
  buildSource?: (defaultSource: string) => string,
  rootStatementIdByStatementIndex?: ReadonlyMap<number, string>
) => {
  const defaultSource = ["nui 1", 'import "./palette.nui" as paletteLib',
    ...face("paletteLib::ThreadPalette", "Palette.DMC14", "Palette.DMC300")].join("\n");
  const source = buildSource?.(defaultSource) ?? defaultSource;
  const documentId = documentIdFromHost("file:///style-public-palette/color.nui");
  const paletteId = documentIdFromHost("file:///style-public-palette/palette.nui");
  const loader: MultiDocumentSavedSourceLoader = {
    async loadSavedDependency(importer, path) {
      return importer === documentId && ["./palette.nui", "./decoy.nui"].includes(path) ? { status: "loaded", snapshot: {
        kind: "dependency-saved", documentId: path === "./palette.nui" ? paletteId : decoyId, normalizedSource: saved,
        savedSourceFingerprint: savedSourceFingerprintFromHost(path === "./palette.nui" ? fingerprint : "decoy-v1")
      } } : { status: "failed", reason: "missing" };
    }
  };
  const graph = await buildMultiDocumentImportGraph({
    root: { kind: "root-current", documentId, normalizedSource: source, sourceRevision: 1 },
    stagedAuthoredEndpoint: true, loader, rootStatementIdByStatementIndex,
    savedDependencyStatementIdsForDocument: () => new Map([
      [1, "palette-module"], [2, "palette-light"], [3, "palette-dark"], [4, "palette-export"]
    ]),
    declarationContributors: [moduleDeclarationContributor]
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
    const caller = await compileSavedPalette(palette, "palette-v1", source => source
      .replace('import "./palette.nui" as paletteLib', 'import "./palette.nui" as paletteLib\nimport "./decoy.nui" as decoyLib')
      .replace("instance Palette = paletteLib::ThreadPalette()",
        "instance Palette = paletteLib::ThreadPalette()\n  instance Decoy = decoyLib::ThreadPalette()")
      .replace("  style Edge {", "  style Other {\n    fill: Decoy.DMC14,\n  }\n  style Edge {")
      .replace("  line Stroke", "  line Control[Other] = segment(start: (0,2), end: (20,2))\n  line Stroke"));
    expect(caller.diagnostics).toEqual([]);
    const context = caller.moduleRuntimeContext;
    if (!context) throw new Error("Expected canonical saved graph");
    const source = context.graph.rootSource;
    const paletteId = documentIdFromHost("file:///style-public-palette/palette.nui");
    const saved = context.graph.nodes.get(paletteId)!.artifact;
    const decoy = context.graph.nodes.get(decoyId)!.artifact;
    expect(decoy.source.normalizedSource).toBe(saved.source.normalizedSource);
    expect([...decoy.statementIdByStatementIndex]).toEqual([...saved.statementIdByStatementIndex]);
    expect(context.qualifiesRuntimePaths).toBe(true);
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
    const decoyUse = source.normalizedSource.indexOf("Decoy.DMC14") + "Decoy.".length;
    expect(queryMultiDocumentDefinition({ index, documentId: source.documentId, position: decoyUse + 1 })).toMatchObject({
      reference: { range: range(decoyUse) }, target: { source: { documentId: decoyId }, range: range(slot) }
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
    const proofWith = (compiled: typeof defining) => createMultiDocumentModuleRenameDocumentProof({
      graph: context.graph, analysis: context.analysis, graphs: [definingGraph],
      compiledByDocument: new Map([[source.documentId, caller], [paletteId, compiled]])
    });
    const renameAt = (currentIndex: typeof index, proveDocument: ReturnType<typeof proofWith>) => planMultiDocumentRename({
      index: currentIndex, documentId: source.documentId, position: from + 1, newName: "LightGreen", reverseImporters, proveDocument
    });
    expect(renameAt(stale, proofWith(defining))).toMatchObject({ status: "rejected" });
    const dirty = compileDslDocument(palette.replace("#D0FBB2", "#AABBCC"), {
      sourceRevision: 9, assignedStatementIds: saved.statementIdByStatementIndex, stagedRootScalarReferenceRoles: true
    });
    expect(dirty.diagnostics).toEqual([]);
    expect(renameAt(index, proofWith(dirty))).toMatchObject({ status: "rejected", reason: "unsafe-edit-proof" });
    const newSaved = await compileSavedPalette(palette.replace("#D0FBB2", "#BBAACC"), "palette-v2",
      () => source.normalizedSource);
    const newContext = newSaved.moduleRuntimeContext;
    if (!newContext) throw new Error("Expected the updated saved authority");
    expect(newContext.graph.nodes.get(paletteId)?.artifact.source).toMatchObject({ savedSourceFingerprint: "palette-v2" });
    const newIndex = buildMultiDocumentSemanticOccurrenceIndex({
      graph: newContext.graph, documentViews: [projectMultiDocumentModuleSemanticDocumentView({ source, compiled: newSaved })]
    });
    expect(renameAt(newIndex, proofWith(defining))).toMatchObject({ status: "rejected" });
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

  it.each(["", "DMC"])("offers only exact saved colors for member %j and replaces only that member", async member => {
    const mixed = palette.replace("  export {", [
      '  const Private: string = "#ff8070"',
      "  const Indirect: string = Bright",
      "  const NumberValue: number = 4",
      '  const Broken: string = "#unusable"',
      "  export { Indirect: Indirect, Numeric: NumberValue, Broken: Broken, "
    ].join("\n")).replace("Broken: Broken,  DMC14", "Broken: Broken, DMC14");
    const mixedSource = (source: string) => source
      .replace("module FaceColor() {", [
        "module Decoy() {", '  const Hue: string = "#149887"',
        "  export { Different: Hue }", "}", "module FaceColor() {", "  instance Other = Decoy()"
      ].join("\n"))
      .replace("fill: Palette.DMC14,", `fill: Palette.${member}, // keep this comment`);
    const compiled = await compileSavedPalette(mixed, "mixed-v1", mixedSource);
    expect(compiled.document).toBeNull();
    expect(compiled.diagnostics).toEqual([expect.objectContaining({
      severity: "error", code: "style-const-unresolved", exactSpanOnly: true
    })]);
    const source = compiled.spans.sourceMap.source;
    const sourceRevision = compiled.spans.sourceMap.sourceRevision;
    const from = source.indexOf(`Palette.${member},`) + "Palette.".length;
    const position = from + member.length;
    const query = {
      source: { normalizedSource: source, sourceRevision }, semantic: { compiled, sourceRevision }, position
    };
    const result = queryDslCompletion(query);
    expect(result?.replacementRange).toEqual({ from, to: position });
    expect(result?.candidates.map(item => item.label)).toEqual(["DMC14", "DMC300"]);
    expect(queryDslCompletion({ ...query, source: { ...query.source, sourceRevision: sourceRevision + 1 } })?.candidates).toEqual([]);
    const runtime = compiled.moduleRuntimeContext;
    const analysis = compiled.moduleSemanticAnalysis;
    if (!runtime || !analysis) throw new Error("Expected exact saved graph and Module analysis");
    const callee = analysis.instances.find(item => item.name === "Palette")?.callee;
    const unrelatedDefinition = analysis.definitions.find(item => item.name === "Decoy");
    if (!callee || !unrelatedDefinition) throw new Error("Expected the two independent palette owners");
    // Simulate reused local IDs without a qualified graph: a saved callee
    // must never pick up a different local palette, even with a map hit.
    const unproved = { ...compiled, moduleSemanticAnalysis: { ...analysis, definitionsByStatementId: new Map([
      ...analysis.definitionsByStatementId, [callee.definitionStatementId, unrelatedDefinition]
    ]) } };
    delete unproved.moduleRuntimeContext;
    expect(queryDslCompletion({ ...query, semantic: { compiled: unproved, sourceRevision } })?.candidates).toEqual([]);
    const choice = result?.candidates.find(item => item.label === "DMC14");
    if (!result || !choice) throw new Error("Expected the saved public slot");
    const edited = source.slice(0, result.replacementRange.from) + (choice.sourceText ?? choice.label) +
      source.slice(result.replacementRange.to);
    expect(edited).toBe(source.replace(`fill: Palette.${member},`, "fill: Palette.DMC14,"));
    assertFixedStyle(await compileSavedPalette(mixed, "mixed-v1", () => edited), "#D0FBB2", "#6F2F00");

    for (const [token, expected] of [["DMC14", ["DMC14"]], ["0px", []]] as const) {
      const control = edited.replace("fill: Palette.DMC14,", "fill: DMC14,");
      const ctrl = await compileSavedPalette(mixed, "mixed-v1", () => control);
      const offset = control.indexOf(token === "DMC14" ? "fill: DMC14" : "width: 0px") +
        (token === "DMC14" ? "fill: ".length : "width: ".length);
      const result = queryDslCompletion({
        source: { normalizedSource: control, sourceRevision }, semantic: { compiled: ctrl, sourceRevision }, position: offset + token.length
      });
      expect((result?.candidates ?? []).map(item => item.label).filter(label => /^DMC/.test(label))).toEqual(expected);
    }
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
    expect(rename, JSON.stringify(rename)).toMatchObject({ status: "ok" });
    if (rename.status !== "ok") throw new Error(JSON.stringify(rename));
    expect(rename.plan.edits).toEqual([slot, publicUse].map(from => ({
      ...range(from, 5), expectedText: "DMC14", newText: "LightGreen"
    })));
    expect(rename.plan.edits.some(edit => edit.from === backing || edit.from === receiver)).toBe(false);
    const exportRhs = source.indexOf("DMC14: Bright") + "DMC14: ".length;
    const otherReceiver = source.indexOf("Palette.DMC300");
    expect(queryDslDefinition({ ...context, position: exportRhs + 1 })).toMatchObject({
      referenceRange: range(exportRhs, 6), declarationRange: range(backing, 6)
    });
    for (const [position, offsets, expectedText, newText] of [
      [exportRhs + 1, [backing, exportRhs], "Bright", "LimeValue"],
      [receiver + 1, [receiverDeclaration, receiver, otherReceiver], "Palette", "Threads"]
    ] as const) {
      const rename = planDslRenameEditsResult(context, position, newText);
      expect(rename, newText + ": " + JSON.stringify(rename)).toMatchObject({ status: "ok" });
      if (rename.status !== "ok") throw new Error(JSON.stringify(rename));
      expect(rename.plan.edits).toEqual(offsets.map(from => ({ ...range(from, expectedText.length), expectedText, newText })));
    }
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
      "instance Palette = Other()", "namespace Grouped {", "instance Palette = ThreadPalette()", "}",
      "style Hair {", "width: 0px,", "fill: Grouped::Palette.DMC14,", "}",
      "style Edge {", "color: Grouped::Palette.DMC300,", "}",
      "line Closed[Hair] = polyline(points: [(0,0),(20,0),(20,20)], closed: true)",
      "line Stroke[Edge] = segment(start: (0,0), end: (20,0))"
    ].join("\n");
    const compiled = compileFreshCanonicalText(source, true).currentCompiled;
    assertFixedStyle(compiled, "#D0FBB2", "#6F2F00");
    const sourceRevision = compiled.spans.sourceMap.sourceRevision;
    const context = { source: { normalizedSource: source, sourceRevision }, semantic: { compiled, sourceRevision } };
    const declaration = source.indexOf("Grouped {");
    const use = source.indexOf("Grouped::Palette.DMC14");
    const second = source.indexOf("Grouped::Palette.DMC300");
    const range = (from: number) => ({ from, to: from + "Grouped".length });
    expect(queryDslDefinition({ ...context, position: use + 2 })).toMatchObject({
      referenceRange: range(use), declarationRange: range(declaration)
    });
    expect(queryDslReferences({ ...context, position: declaration + 2 })?.referenceRanges).toEqual([range(use), range(second)]);
    const renamed = planDslRenameEditsResult(context, use + 2, "Threads");
    expect(renamed.status).toBe("ok");
    if (renamed.status !== "ok") throw new Error(JSON.stringify(renamed));
    expect(renamed.plan.edits).toEqual([declaration, use, second].map(from => ({
      ...range(from), expectedText: "Grouped", newText: "Threads"
    })));
  });

  it("retains existing bare const and direct fixed colors", () => {
    const source = ["nui 1", "module ThreadPalette() {", ...paletteBody, "}",
      ...face("ThreadPalette", "DMC14", "#6F2F00")].join("\n");
    assertFixedStyle(compileDslDocument(source, { stagedRootScalarReferenceRoles: true }), "#123456", "#6F2F00");
  });
});

it("#2416 resolves exact public background identities in a saved palette", async () => {
  const source = (defaultSource: string) => defaultSource
    .replace("fill: Palette.DMC14,", "background: Palette.DMC14,")
    .replace("line Closed[Hair] = polyline(points: [(0,0),(20,0),(20,20)], closed: true)",
      'text Closed[Hair] = label(text: "A", anchor: (0, 0), size: 4)');
  const original = await compileSavedPalette(palette, "palette-v1", source);
  const updated = await compileSavedPalette(palette.replace("#D0FBB2","#FE9821"), "palette-v2", source);
  for (const [compiled, hex] of [[original,"#d0fbb2"],[updated,"#fe9821"]] as const) {
    expect(compiled.diagnostics).toEqual([]);
    const paint = compiled.document?.modifiers?.find(style => style.name === "Hair");
    expect(paint?.background).toEqual({kind:"fixed",hex});
    expect(paint?.fill).toBeUndefined();
    expect(paint?.scalarSources?.background?.name).toBe("DMC14");
  }
  const bad = await compileSavedPalette(palette, "palette-v1", value =>
    source(value).replace("background: Palette.DMC14", "background: Palette.Private"));
  expect(bad.diagnostics.filter(row => row.severity === "error").map(row => row.code)).toContain("style-const-unresolved");
  const text = source(original.spans.sourceMap.source.replace("background: Palette.DMC14", "fill: Palette.DMC14"));
  const edits = queryDslFormatting({ normalizedSource:text,options:{insertSpaces:true,tabSize:2} });
  const formatted = [...edits].sort((a,b)=>b.range.from-a.range.from).reduce((current,edit)=>
    current.slice(0,edit.range.from)+edit.newText+current.slice(edit.range.to),text);
  expect(formatted).toContain("background: Palette.DMC14,");
});

const savedRootPaletteSource = (receiver: string) => [
  "nui 1", 'import "./palette.nui" as library',
  "namespace Colors {", "  instance Palette = library::ThreadPalette()", "  style Hair {",
  `    fill: ${receiver}.DMC14,`, "  }",
  "  line Closed[Hair] = polyline(points: [(0,0),(20,0),(20,20)], closed: true)", "}"
].join("\n");

it.each([
  ["Palette", "expand", "::Colors::Palette"], ["::Colors::Palette", "shorten", "Palette"]
] as const)("preserves a saved palette's authored public slot when rewriting %s", async (receiver, direction, replacement) => {
  const source = savedRootPaletteSource(receiver);
  const caller = await compileSavedPalette(palette, "palette-v1", () => source);
  expect(caller.diagnostics).toEqual([]);
  const from = source.lastIndexOf(receiver);
  const edit = queryDslReferenceSpellingEdits({ normalizedSource: source, sourceRevision: 1 }, caller, from + 2)[direction];
  expect(edit).toEqual({ from, to: from + receiver.length, expectedText: receiver, newText: replacement });
  expect(queryDslReferenceSpellingEdits({ normalizedSource: source, sourceRevision: 2 }, caller, from + 2)).toEqual({});
  const changed = source.slice(0, edit!.from) + edit!.newText + source.slice(edit!.to);
  expect(changed).toBe(savedRootPaletteSource(replacement));
  const runtime = caller.moduleRuntimeContext;
  const rootIds = runtime?.documentFor(runtime.rootDocumentId)?.statementIdByStatementIndex;
  expect(rootIds).toBeDefined();
  const after = await compileSavedPalette(palette, "palette-v1", () => changed, rootIds);
  expect(after.diagnostics).toEqual([]);
  expect(after.document?.modifiers).toEqual(caller.document?.modifiers);
  expect(after.document?.modifiers?.[0]).toMatchObject({
    fill: { kind: "fixed", hex: "#d0fbb2" },
    scalarSources: { fill: { identity: expect.stringContaining("palette.nui"), name: "DMC14" } }
  });
});
