import { describe, expect, it, vi } from "vitest";
import {
  compileDslDocument,
  createModuleRuntimeContext,
  nuiDiagnosticsFor
} from "@nuinuicad/nui-language";
import {
  analyzeMultiDocumentModuleSemantics,
  analyzeMultiDocumentSource,
  buildMultiDocumentImportGraph,
  documentIdFromHost,
  moduleDeclarationContributor,
  savedSourceFingerprintFromHost,
  SavedDocumentArtifactCache,
  type DependencySavedSourceSnapshot,
  type RootCurrentSourceSnapshot
} from "@nuinuicad/nui-language/workspace";

const rootDocumentId = documentIdFromHost("file:///workspace/issue1777/main.nui");
const librarySource = [
  "nui 1",
  "",
  "export module Sample() {",
  "  line Side = segment(",
  "    start: (0, 0),",
  "    end: (10, 10),",
  "  )",
  "  export { Side: Side }",
  "}"
].join("\n");

const mainSource = (
  origin: "A::P" | "Q",
  exportName: "Side" | "Missing" = "Side",
  importPath = "./mini_lib.nui"
) => [
  "nui 1",
  "",
  `import "${importPath}" as lib`,
  "",
  "instance M = lib::Sample()",
  "",
  `line Preview = segment(start: M.${exportName}#start, end: (30, 10))`,
  "",
  "point Q = coordinate(x: 10, y: 0)",
  "",
  "namespace A {",
  "  point P = coordinate(x: 0, y: 0)",
  "}",
  "group AGeometry = A::*",
  "layout Layout {",
  `  place AGeometry(origin: ${origin === "Q" ? "MissingOrigin" : origin}, at: (0, 0))`,
  "}"
].join("\n");

type GraphCompileOptions = {
  dependencyFileName?: string;
  dependencySource?: string;
  dependencyMode?: "loaded" | "missing" | "cycle";
  expectValidGraph?: boolean;
};

const compileGraphRoot = async (source: string, revision: number, options: GraphCompileOptions = {}) => {
  const dependencyFileName = options.dependencyFileName ?? "mini_lib.nui";
  const dependencyDocumentId = documentIdFromHost(`file:///workspace/issue1777/${dependencyFileName}`);
  const dependencySource = options.dependencySource ?? librarySource;
  const dependencyMode = options.dependencyMode ?? "loaded";
  const root: RootCurrentSourceSnapshot = {
    kind: "root-current",
    documentId: rootDocumentId,
    normalizedSource: source,
    sourceRevision: revision
  };
  const library: DependencySavedSourceSnapshot = {
    kind: "dependency-saved",
    documentId: dependencyDocumentId,
    normalizedSource: dependencySource,
    savedSourceFingerprint: savedSourceFingerprintFromHost(`sha256:issue-1777-${dependencyFileName}-${dependencySource}`)
  };
  const rootAsSavedDependency: DependencySavedSourceSnapshot = {
    kind: "dependency-saved",
    documentId: rootDocumentId,
    normalizedSource: source,
    savedSourceFingerprint: savedSourceFingerprintFromHost(`sha256:issue-1777-cycle-root-${revision}`)
  };
  const graph = await buildMultiDocumentImportGraph({
    stagedAuthoredEndpoint: true,
    root,
    cache: new SavedDocumentArtifactCache(),
    declarationContributors: [moduleDeclarationContributor],
    loader: {
      async loadSavedDependency(_importerDocumentId, path) {
        if (dependencyMode === "cycle" && path === "./main.nui") {
          return { status: "loaded" as const, snapshot: rootAsSavedDependency };
        }
        if (path !== `./${dependencyFileName}` || dependencyMode === "missing") {
          return { status: "failed" as const, reason: "missing" as const };
        }
        return { status: "loaded" as const, snapshot: library };
      }
    }
  });
  const analysis = analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles: true });
  const context = createModuleRuntimeContext(graph, analysis);
  const rootNode = graph.nodes.get(rootDocumentId);
  expect(rootNode).toBeDefined();
  if (!rootNode) throw new Error("missing Issue #1777 graph root");
  expect(graph.rootSource).toEqual(root);
  expect(rootNode.artifact.source).toBe(root);
  expect(rootNode.artifact.parsed.sourceRevision).toBe(revision);
  expect(rootNode.artifact.parsed.sourceMap.source).toBe(source);
  expect(rootNode.artifact.statementIdByStatementIndex.size).toBeGreaterThan(0);
  const dependencyNode = graph.nodes.get(dependencyDocumentId);
  if (dependencyNode) expect(dependencyNode.artifact.source).toEqual(library);
  if (options.expectValidGraph !== false) {
    expect(graph.valid, JSON.stringify(graph.diagnostics)).toBe(true);
    expect(analysis.valid, JSON.stringify(analysis.diagnostics)).toBe(true);
    expect(context.valid).toBe(true);
  }

  const compiled = compileDslDocument(source, { stagedRootScalarReferenceRoles: true,
    preparsed: rootNode.artifact.parsed,
    sourceRevision: revision,
    assignedStatementIds: rootNode.artifact.statementIdByStatementIndex,
    moduleRuntimeContext: context
  });
  return { compiled, graph, rootNode, analysis, context, library };
};

const diagnosticsFor = (compiled: Awaited<ReturnType<typeof compileGraphRoot>>["compiled"]) =>
  compiled.diagnostics.map(({ code, severity, line }) => ({ code, severity, line }));

describe("Issue #1777 Module diagnostic finalization", () => {
  it("A1 keeps the exact-current imported export valid", async () => {
    const { compiled } = await compileGraphRoot(mainSource("A::P"), 25);

    expect(compiled.document).not.toBeNull();
    expect(compiled.diagnostics).toEqual([]);
  });

  it("A2 finalizes the independent place error without a traversal false positive", async () => {
    const { compiled } = await compileGraphRoot(mainSource("Q"), 26);

    expect(compiled.document).toBeNull();
    expect(diagnosticsFor(compiled)).toEqual([{
      code: "place-origin-unresolved",
      severity: "error",
      line: 16
    }]);
  });

  it("A3 preserves a genuine undefined imported export", async () => {
    const { compiled } = await compileGraphRoot(mainSource("A::P", "Missing"), 27);

    expect(compiled.document).toBeNull();
    expect(compiled.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "module-undefined-export", severity: "error", line: 7 })
    ]));
  });

  it("A4 finalizes both the undefined export and the independent place error", async () => {
    const { compiled } = await compileGraphRoot(mainSource("Q", "Missing"), 28);

    expect(compiled.document).toBeNull();
    expect(compiled.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "module-undefined-export", severity: "error", line: 7 }),
      expect.objectContaining({ code: "place-origin-unresolved", severity: "error", line: 16 })
    ]));
  });

  it("recovers from A2 to A1 with a new exact-current revision and no stale diagnostics", async () => {
    const invalid = await compileGraphRoot(mainSource("Q"), 29);
    expect(invalid.compiled.document).toBeNull();
    expect(invalid.compiled.diagnostics.map(({ code }) => code)).not.toContain("source-reference-invalid-traversal");

    const recovered = await compileGraphRoot(mainSource("A::P"), 30);
    expect(recovered.graph.rootSource.sourceRevision).toBe(30);
    expect(recovered.compiled.document).not.toBeNull();
    expect(recovered.compiled.diagnostics).toEqual([]);
  });

  it("does not defer a place error without a Module", () => {
    const source = [
      "nui 1",
      "point Q = coordinate(x: 10, y: 0)",
      "namespace A {",
      "  point P = coordinate(x: 0, y: 0)",
      "}",
      "group AGeometry = A::*",
      "layout Layout {",
      "  place AGeometry(origin: MissingOrigin, at: (0, 0))",
      "}"
    ].join("\n");
    const compiled = compileDslDocument(source, { stagedRootScalarReferenceRoles: true, sourceRevision: 1 });

    expect(compiled.document).toBeNull();
    expect(compiled.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "place-origin-unresolved", severity: "error", line: 8 })
    ]));
    expect(compiled.moduleRuntimeContext).toBeUndefined();
  });

  it("keeps non-exported geometry and the independent place error fatal", async () => {
    const privateLibrary = librarySource.replace("  export { Side: Side }\n", "");
    const { compiled } = await compileGraphRoot(mainSource("Q"), 31, { dependencySource: privateLibrary });

    expect(compiled.document).toBeNull();
    expect(compiled.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "module-private-member", severity: "error", line: 7 }),
      expect.objectContaining({ code: "place-origin-unresolved", severity: "error", line: 16 })
    ]));
  });

  it.each([
    { name: "missing dependency", mode: "missing" as const, graphCode: "import-missing" },
    {
      name: "invalid dependency",
      mode: "loaded" as const,
      dependencySource: "nui 2\nexport module Sample() {}",
      graphCode: "import-invalid-source"
    },
    {
      name: "cyclic dependency",
      mode: "cycle" as const,
      dependencySource: [
        "nui 1",
        'import "./main.nui" as root',
        "export module Sample() {",
        "  line Side = segment(start: (0, 0), end: (10, 10))",
        "  export { Side: Side }",
        "}"
      ].join("\n"),
      graphCode: "import-cycle"
    }
  ])("fails closed for a $name", async ({ mode, dependencySource, graphCode }) => {
    const result = await compileGraphRoot(mainSource("Q"), 32, {
      dependencyMode: mode,
      dependencySource,
      expectValidGraph: false
    });

    expect(result.graph.valid).toBe(false);
    expect(result.context.valid).toBe(false);
    expect(result.graph.diagnostics.map(({ code }) => code)).toContain(graphCode);
    expect(result.compiled.document).toBeNull();
    expect(result.compiled.moduleRuntimeContext).toBeUndefined();
    expect(result.compiled.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "place-origin-unresolved", severity: "error", line: 16 })
    ]));
  });

  it("keeps duplicate declarations and malformed syntax in the early fatal path", async () => {
    const duplicateSource = `${mainSource("Q")}\npoint Q = coordinate(x: 20, y: 0)`;
    const duplicate = await compileGraphRoot(duplicateSource, 33, { expectValidGraph: false });
    expect(duplicate.compiled.document).toBeNull();
    expect(duplicate.compiled.moduleRuntimeContext).toBeUndefined();
    expect(duplicate.compiled.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "duplicate-element-name", severity: "error" })
    ]));

    const malformedSource = `${mainSource("Q")}\npoint Broken = coordinate(x: 0, y: 1`;
    const malformed = await compileGraphRoot(malformedSource, 34, { expectValidGraph: false });
    expect(malformed.compiled.document).toBeNull();
    expect(malformed.compiled.moduleRuntimeContext).toBeUndefined();
    expect(malformed.compiled.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "unclosed-call", severity: "error", line: 18 })
    ]));

    const coexistingSource = `${mainSource("Q")}\nconst pi: number = 1`;
    const coexisting = await compileGraphRoot(coexistingSource, 43, { expectValidGraph: false });
    expect(coexisting.compiled.document).toBeNull();
    expect(coexisting.compiled.moduleRuntimeContext).toBeUndefined();
    expect(coexisting.compiled.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "reserved-builtin-constant-name", severity: "error" }),
      expect.objectContaining({ code: "place-origin-unresolved", severity: "error" })
    ]));
  });

  it("rejects stale source and mismatched statement identity contexts", async () => {
    const current = await compileGraphRoot(mainSource("A::P"), 35);
    const staleSource = mainSource("Q");
    const stale = compileDslDocument(staleSource, { stagedRootScalarReferenceRoles: true,
      sourceRevision: 36,
      assignedStatementIds: current.rootNode.artifact.statementIdByStatementIndex,
      moduleRuntimeContext: current.context
    });
    expect(stale.document).toBeNull();
    expect(stale.moduleRuntimeContext).toBeUndefined();
    expect(stale.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "place-origin-unresolved", severity: "error", line: 16 })
    ]));

    const currentInvalid = await compileGraphRoot(staleSource, 37);
    const mismatchedIds = new Map(currentInvalid.rootNode.artifact.statementIdByStatementIndex);
    const placeIndex = currentInvalid.rootNode.artifact.parsed.statements.findIndex((statement) => statement.kind === "place");
    mismatchedIds.set(placeIndex, "stale-place-statement-identity");
    const mismatched = compileDslDocument(staleSource, { stagedRootScalarReferenceRoles: true,
      preparsed: currentInvalid.rootNode.artifact.parsed,
      sourceRevision: 37,
      assignedStatementIds: mismatchedIds,
      moduleRuntimeContext: currentInvalid.context
    });
    expect(mismatched.document).toBeNull();
    expect(mismatched.moduleRuntimeContext).toBeUndefined();
    expect(mismatched.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "place-origin-unresolved", severity: "error", line: 16 })
    ]));
  });

  it("preserves the existing blank-attribute draft carve-out", () => {
    const draftSource = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "line = segment(",
      "  start: A,",
      "  end: ",
      ")"
    ].join("\n");
    const compiled = compileDslDocument(draftSource, { stagedRootScalarReferenceRoles: true, sourceRevision: 38 });

    expect(compiled.document).not.toBeNull();
    expect(compiled.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "missing-attribute-value", severity: "error" })
    ]));
  });

  it("uses the Stage 1 mirrorCopy shape with valid and invalid place origins", async () => {
    const mirrorSource = (origin: "A::P" | "Q") => [
      "nui 1",
      'import "./mini_lib.nui" as lib',
      "instance M = lib::Sample()",
      "line Base = segment(start: M.Side#start, end: M.Side#end)",
      "line Mirrored = mirrorCopy(axis1: (0, 0), axis2: (0, 10), baseLines: [Base])",
      "point Q = coordinate(x: 10, y: 0)",
      "namespace A {",
      "  point P = coordinate(x: 0, y: 0)",
      "}",
      "namespace B {",
      "  point R = coordinate(x: 20, y: 0)",
      "}",
      "group AGeometry = A::*",
      "layout Layout {",
      `  place AGeometry(origin: ${origin === "Q" ? "MissingOrigin" : origin}, at: (0, 0))`,
      "}"
    ].join("\n");

    const valid = await compileGraphRoot(mirrorSource("A::P"), 39);
    expect(valid.compiled.document).not.toBeNull();
    expect(valid.compiled.diagnostics).toEqual([]);

    const invalid = await compileGraphRoot(mirrorSource("Q"), 40);
    expect(invalid.compiled.document).toBeNull();
    expect(diagnosticsFor(invalid.compiled)).toEqual([{
      code: "place-origin-unresolved",
      severity: "error",
      line: 15
    }]);
  });

  it("uses the #1670 short imported export edge fixture with valid and invalid origins", async () => {
    const edgeLibrary = [
      "nui 1",
      "",
      "export module ExportLine() {",
      "  line side = segment(",
      "    start: (0, 0),",
      "    end: (10, 0),",
      "  )",
      "  export { side: side }",
      "}"
    ].join("\n");
    const edgeSource = (origin: "A::P" | "Q") => [
      "nui 1",
      'import "./edge_export_lib.nui" as lib',
      "",
      "point unrelated = coordinate(x: 100, y: 100)",
      "",
      "line bottom = segment(",
      "  start: (5, -10),",
      "  end: (5, 10),",
      ")",
      "",
      "instance concave_notch = lib::ExportLine()",
      "",
      "edge [",
      "  concave_notch.side#end,",
      "  bottom#start",
      "](index: 0)",
      "point Q = coordinate(x: 10, y: 0)",
      "namespace A {",
      "  point P = coordinate(x: 0, y: 0)",
      "}",
      "group AGeometry = A::*",
      "layout Layout {",
      `  place AGeometry(origin: ${origin === "Q" ? "MissingOrigin" : origin}, at: (0, 0))`,
      "}"
    ].join("\n");

    const valid = await compileGraphRoot(edgeSource("A::P"), 41, {
      dependencyFileName: "edge_export_lib.nui",
      dependencySource: edgeLibrary
    });
    expect(valid.compiled.document).not.toBeNull();
    expect(valid.compiled.diagnostics).toEqual([]);

    const invalid = await compileGraphRoot(edgeSource("Q"), 42, {
      dependencyFileName: "edge_export_lib.nui",
      dependencySource: edgeLibrary
    });
    expect(invalid.compiled.document).toBeNull();
    expect(diagnosticsFor(invalid.compiled)).toEqual([{
      code: "place-origin-unresolved",
      severity: "error",
      line: 23
    }]);
  });
});

const exportReferenceSource = (form: "single" | "multi", trailing: boolean, member: string, geometry: "segment" | "offset" = "segment") => {
  const constructor = geometry === "segment" ? "line Preview = segment" : "point Preview = offset";
  const args = geometry === "segment"
    ? [`start: M.${member}#start`, "end: (30, 10)"]
    : [`from: M.${member}`, "dx: 1", "dy: 1"];
  const declaration = form === "single"
    ? [`${constructor}(${args.join(", ")}${trailing ? "," : ""})`]
    : [`${constructor}(`, ...args.map((arg, index) => `  ${arg}${index < args.length - 1 || trailing ? "," : ""}`), ")"];
  return ["nui 1", "", 'import "./mini_lib.nui" as lib', "", "instance M = lib::Sample()", "",
    ...declaration, "", "namespace A {", "  point P = coordinate(x: 0, y: 0)", "}"].join("\n");
};

describe("Issue #1791 exact-current graph-backed export diagnostic ranges", () => {
  it.each([
    { form: "single", trailing: false, member: "Missing", geometry: "segment", code: "module-undefined-export" },
    { form: "single", trailing: true, member: "Missing", geometry: "segment", code: "module-undefined-export" },
    { form: "multi", trailing: false, member: "Missing", geometry: "segment", code: "module-undefined-export" },
    { form: "multi", trailing: true, member: "Missing", geometry: "segment", code: "module-undefined-export" },
    { form: "single", trailing: false, member: "Hidden", geometry: "offset", code: "module-private-member" },
    { form: "multi", trailing: true, member: "Hidden", geometry: "offset", code: "module-private-member" },
    { form: "single", trailing: false, member: "Side", geometry: "offset", code: "module-geometry-type-mismatch" },
    { form: "multi", trailing: true, member: "Side", geometry: "offset", code: "module-geometry-type-mismatch" }
  ] as const)("$code $form trailing comma=$trailing", async ({ form, trailing, member, geometry, code }) => {
    const source = exportReferenceSource(form, trailing, member, geometry);
    const dependencySource = member === "Hidden"
      ? librarySource.replace("  line Side", "  line Hidden").replace("  export { Side: Side }\n", "")
      : librarySource;
    const revision = 1791;
    const { compiled, graph } = await compileGraphRoot(source, revision, { dependencySource });
    expect(graph.rootSource).toMatchObject({ documentId: rootDocumentId, sourceRevision: revision });
    expect(compiled.document).toBeNull();
    const raw = compiled.diagnostics.filter(item => item.code === code);
    expect(raw).toHaveLength(1);
    expect(raw[0]).toMatchObject({
      code, severity: "error",
      presentation: { key: `diagnostic.${code}`, parameters: { target: member } }
    });
    // With a literal member delimiter, a missing Module export is not
    // a lexical traversal error and must not also blame the receiver.
    expect(compiled.diagnostics.map(item => item.code)).toEqual([code]);

    // The oracle uses the authored token, not the compiler's line/column data.
    const lines = source.split("\n");
    const line = form === "single" ? 6 : 7;
    const character = lines[line]!.indexOf(`M.${member}`) + 2;
    const from = lines.slice(0, line).join("\n").length + 1 + character;
    expect(source.slice(from, from + member.length)).toBe(member);
    const published = nuiDiagnosticsFor(source, compiled.diagnostics, []).filter(item => item.code === code);
    expect.soft(published).toMatchObject([{
      code, severity: "error", presentation: raw[0]?.presentation,
      range: { start: { line, character }, end: { line, character: character + member.length } }
    }]);
    expect(raw[0]).toMatchObject({
      exactSpanOnly: true,
      physicalSpan: { sourceRevision: revision, segments: [{ from, to: from + member.length }] }
    });
  });

  it("never projects an imported module body's invalid member onto a same-index root statement", async () => {
    const dependencySource = [
      "nui 1",
      "module Inner() {",
      "  line Side = segment(start: (0, 0), end: (10, 10))",
      "  export { Side: Side }",
      "}",
      "export module Sample() {",
      "  instance N = Inner()",
      "  line Outer = segment(",
      "    start: N.Missing#start,",
      "    end: (30, 10),",
      "  )",
      "  export { Outer: Outer }",
      "}"
    ].join("\n");
    const source = [
      "nui 1",
      'import "./mini_lib.nui" as lib',
      "instance M = lib::Sample()",
      "point P = coordinate(x: 0, y: 0)",
      "point Q = coordinate(x: 20, y: 0)",
      "point R = coordinate(x: 20, y: 20)",
      "point Padding = coordinate(x: 20, y: 30)",
      "line Decoy = segment(",
      "  start: (100, 0),",
      "  end: (100, 20),",
      ")"
    ].join("\n");
    const { compiled, rootNode, graph } = await compileGraphRoot(source, 1792, { dependencySource });
    const dependency = [...graph.nodes.values()].find(node => node.artifact.source.kind === "dependency-saved");
    const index = dependency?.artifact.parsed.statements.findIndex(statement => statement.name === "Outer") ?? -1;
    expect(index).toBeGreaterThanOrEqual(0);
    expect(rootNode.artifact.parsed.statements[index]?.name).toBe("Decoy");
    const foreign = compiled.diagnostics.find(item => item.code === "module-undefined-export");
    expect(foreign).toMatchObject({ severity: "error" });
    expect(foreign?.physicalSpan).toBeUndefined();
    expect(foreign?.exactSpanOnly).toBeUndefined();
    expect(foreign?.logicalSpan).toBeUndefined();
  });

  it("projects a root-owned local module body through its authored statement map", async () => {
    const source = [
      "nui 1",
      'import "./mini_lib.nui" as lib',
      "module Local() {",
      "  instance N = lib::Sample()",
      "  line Outer = segment(",
      "    start: N.Missing#start,",
      "    end: (30, 10),",
      "  )",
      "  export { Outer: Outer }",
      "}",
      "instance M = Local()"
    ].join("\n");
    const { compiled } = await compileGraphRoot(source, 1793);
    const from = source.indexOf("Missing");
    expect(compiled.document).toBeNull();
    expect(compiled.diagnostics.find(item => item.code === "module-undefined-export")).toMatchObject({
      severity: "error", exactSpanOnly: true, physicalSpan: { sourceRevision: 1793, segments: [{ from, to: from + 7 }] }
    });
  });


  it("uses the caller's multiline instance parameter span, not the imported callee's span", async () => {
    const source = [
      "nui 1",
      'import "./mini_lib.nui" as lib',
      "module Consumer(input: line) {",
      "}",
      "instance M = lib::Sample()",
      "instance Use = Consumer(",
      "  input: M.Missing,",
      ")"
    ].join("\n");
    const { compiled } = await compileGraphRoot(source, 1794);
    const from = source.indexOf("Missing");
    expect(compiled.document).toBeNull();
    expect(compiled.diagnostics.find(item => item.code === "module-undefined-export")).toMatchObject({
      severity: "error", exactSpanOnly: true, physicalSpan: { sourceRevision: 1794, segments: [{ from, to: from + 7 }] }
    });
  });

});

describe("#1777 reopened: exact Module diagnostics alongside independent fatal errors", () => {
  it.each([
    { name: "bad property origin", code: "place-origin-not-point", change: (s: string) => s.replace("origin: A::P", "origin: A::P.x") },
    { name: "unknown origin", code: "place-origin-unresolved", change: (s: string) => s.replace("origin: A::P", "origin: A::Missing") },
    { name: "negative layout scale", code: "invalid-layout-scale", change: (s: string) => s.replace("layout Layout {", "layout Layout(scale: -1) {") },
    { name: "missing drawing Style without output", code: "undefined-drawing-style", change: (s: string) => s.replace("point P = coordinate", "point P [MissingStyle] = coordinate").split("\nlayout Layout")[0]! },
    { name: "negative SVG margin", code: "invalid-svg-margin", change: (s: string) => s + "\nsvg PreviewSvg(layout: Layout, layers: [default], margin: -1)" },
    { name: "negative print overlap", code: "invalid-print-overlap", change: (s: string) => s + "\nprint Pages(layout: Layout, layers: [default], paper: a4, overlap: -1)" },
    { name: "invalid place scale", code: "invalid-place-scale", change: (s: string) => s.replace("at: (0, 0)", "at: (0, 0), scale: -1") },
    { name: "non-point place origin", code: "place-origin-not-point", change: (s: string) => s
      .replace("  point P = coordinate(x: 0, y: 0)", "  line P = segment(start: (0, 0), end: (10, 0))") }
  ])("keeps only the actual error for $name", async ({ code, change }) => {
    const { compiled } = await compileGraphRoot(change(mainSource("A::P")), 81);
    expect(compiled.document).toBeNull();
    expect(compiled.diagnostics.map(d => ({ code: d.code, severity: d.severity }))).toEqual([{ code, severity: "error" }]);
  });

  it("preserves a genuinely missing Module export with a missing drawing Style", async () => {
    const source = mainSource("A::P", "Missing").replace("point P = coordinate", "point P [MissingStyle] = coordinate").split("\nlayout Layout")[0]!;
    const { compiled } = await compileGraphRoot(source, 82);
    expect(compiled.document).toBeNull();
    expect(diagnosticsFor(compiled)).toEqual(expect.arrayContaining([
      { code: "undefined-drawing-style", severity: "error", line: 12 },
      { code: "module-undefined-export", severity: "error", line: 7 }
    ]));
    expect(compiled.diagnostics.filter(d => d.code === "undefined-drawing-style")).toHaveLength(1);
    expect(compiled.diagnostics.filter(d => d.code === "module-undefined-export")).toHaveLength(1);
  });

  it("does not admit a saved dependency with a broken Style selector", async () => {
    const brokenLibrary = librarySource.replace("  line Side", "  line Side[MissingStyle]");
    expect(brokenLibrary).not.toBe(librarySource);
    const { graph, library, compiled } = await compileGraphRoot(mainSource("A::P"), 82, {
      dependencySource: brokenLibrary, expectValidGraph: false
    });
    const dependency = analyzeMultiDocumentSource(library);
    expect(graph.valid).toBe(false);
    expect(graph.edges).toEqual(expect.arrayContaining([expect.objectContaining({ status: "failed", failureReason: "invalid-source", targetDocumentId: library.documentId })]));
    expect(dependency.syntaxValid).toBe(false);
    expect(dependency.sourceLexicalNamespace.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "undefined-drawing-style", severity: "error" })
    ]));
    expect(compiled.document).toBeNull();
  });

  it("keeps independent errors from multiple producer sites and recovers on the next revision", async () => {
    const good = mainSource("A::P");
    const failing = good.replace("point P = coordinate", "point P [MissingStyle] = coordinate")
      .replace("layout Layout {", "layout Layout(scale: -1) {") +
      "\nprint Pages(layout: Layout, layers: [default], paper: a4, overlap: -1)\nsvg PreviewSvg(layout: Layout, layers: [default], margin: -1)";
    const { compiled } = await compileGraphRoot(failing, 83);
    expect(compiled.document).toBeNull();
    expect(diagnosticsFor(compiled)).toEqual([
      { code: "undefined-drawing-style", severity: "error", line: 12 },
      { code: "invalid-layout-scale", severity: "error", line: 15 },
      { code: "invalid-print-overlap", severity: "error", line: 18 },
      { code: "invalid-svg-margin", severity: "error", line: 19 }
    ]);
    const recovered = await compileGraphRoot(good, 84);
    expect(recovered.compiled.document).not.toBeNull();
    expect(recovered.compiled.diagnostics).toEqual([]);
  });

  it.each([
    { name: "private member with Style", member: "Side" as const, independentCode: "undefined-drawing-style",
      sourceChange: (s: string) => s.replace("point P = coordinate", "point P [MissingStyle] = coordinate"),
      dependencySource: librarySource.replace("  export { Side: Side }\n", ""), memberCode: "module-private-member" },
    { name: "missing member and bad scale", member: "Missing" as const, independentCode: "invalid-layout-scale",
      sourceChange: (s: string) => s.replace("layout Layout {", "layout Layout(scale: -1) {"),
      dependencySource: librarySource, memberCode: "module-undefined-export" }
  ])("keeps the true Module error for $name", async ({ member, independentCode, sourceChange, dependencySource, memberCode }) => {
    const { compiled } = await compileGraphRoot(sourceChange(mainSource("A::P", member)), 85, { dependencySource });
    expect(compiled.document).toBeNull();
    const errors = compiled.diagnostics.filter(d => d.severity === "error").map(d => d.code).sort();
    expect(errors, JSON.stringify(compiled.diagnostics)).toEqual([independentCode, memberCode].sort());
  });

  it("does not finalize through an unrelated fatal even with an exact graph and a Style error", async () => {
    const source = mainSource("A::P").replace("point P = coordinate", "point P [MissingStyle] = coordinate") + "\nconst pi: number = 1";
    const { compiled } = await compileGraphRoot(source, 86, { expectValidGraph: false });
    expect(compiled.document).toBeNull();
    expect(compiled.moduleMaterialization).toBeUndefined();
    expect(compiled.diagnostics.filter(d => d.severity === "error").map(d => d.code)).toEqual(expect.arrayContaining([
      "undefined-drawing-style", "reserved-builtin-constant-name"
    ]));
  });

  it("rejects early on the same diagnostic code from an unrelated producer in an otherwise exact valid graph", async () => {
    const source = mainSource("A::P").replace("origin: A::P", "origin: A::P.") +
      "\nline Test = offset(sources: [Preview.], distance: 1, side: @left, closed: false)";
    const { compiled, graph, analysis, context } = await compileGraphRoot(source, 87);
    expect([graph.valid, analysis.valid, context.valid]).toEqual([true, true, true]);
    expect(compiled.document).toBeNull();
    expect(compiled.moduleMaterialization).toBeUndefined();
    expect(compiled.moduleRuntimeContext).toBeUndefined();
    expect(diagnosticsFor(compiled).filter(d => d.severity === "error")).toEqual([
      { code: "invalid-source-reference", severity: "error", line: 18 },
      { code: "invalid-source-reference", severity: "error", line: 16 }
    ]);
  });

  it.each([true, false])("contains materialization failure only when preserving a deferred fatal (Style=%s)", async withStyle => {
    const good = mainSource("A::P");
    const source = withStyle ? good.replace("point P = coordinate", "point P [MissingStyle] = coordinate") : good;
    const revision = 88;
    const { graph, analysis, context, rootNode } = await compileGraphRoot(source, revision);
    expect([graph.valid, analysis.valid, context.valid]).toEqual([true, true, true]);
    const unavailable = vi.spyOn(context, "definitionFor").mockReturnValue(undefined);
    const compileAgain = () => compileDslDocument(source, { stagedRootScalarReferenceRoles: true,
      preparsed: rootNode.artifact.parsed, sourceRevision: revision,
      assignedStatementIds: rootNode.artifact.statementIdByStatementIndex, moduleRuntimeContext: context
    });
    try {
      if (!withStyle) {
        expect(compileAgain).toThrow();
      } else {
        const fallback = compileAgain();
        expect(fallback.document).toBeNull();
        expect(fallback.moduleRuntimeContext).toBeUndefined();
        expect(diagnosticsFor(fallback)).toContainEqual({ code: "undefined-drawing-style", severity: "error", line: 12 });
      }
      expect(unavailable).toHaveBeenCalled();
    } finally {
      unavailable.mockRestore();
    }
  });

});

it.each([[false,false],[true,false],[false,true],[true,true]] as const)(
  "#3063 retains independent root and saved diagnostic causes (root=%s dependency=%s)",async(rootBad,dependencyBad)=>{
    const dependencySource=["nui 1","// 日本語😀","export module Sample() {",
      "  const Amount:number = " + (dependencyBad ? "true" : "5"),
      "  export {Amount:Amount}","}"].join("\n");
    const source=["nui 1",'import "./mini_lib.nui" as lib',"// 日本語😀",
      "instance M=lib::Sample()","point Q=coordinate(x:0,y:0)",
      "namespace Part {"," point P=coordinate(x:1,y:0)","}","group PartSet=Part::*","layout Layout {",
      " place PartSet(origin: "+(rootBad?"MissingOrigin":"Part::P")+", at:(0,0))","}"].join("\n");
    const {compiled,analysis,library}=await compileGraphRoot(source,91,{dependencySource,expectValidGraph:!dependencyBad});
    const rootErrors=compiled.diagnostics.filter(row=>row.code==="place-origin-unresolved");
    expect(rootErrors).toHaveLength(rootBad?1:0);
    if(rootBad){
      const pos=source.indexOf("MissingOrigin");
      expect(rootErrors[0]?.physicalSpan).toMatchObject({sourceRevision:91,segments:[{from:pos,to:pos+13}]});
    }
    const saved=analysis.diagnostics.filter(row=>row.location.source.documentId===library.documentId);
    expect(saved).toHaveLength(dependencyBad?1:0);
    const savedCompiled=compiled.diagnostics.filter(row=>row.location?.source.documentId===library.documentId);
    expect(savedCompiled).toHaveLength(dependencyBad?1:0);
    if(dependencyBad){
      const pos=dependencySource.indexOf("true");
      expect(saved[0]?.location.range).toEqual({from:pos,to:pos+4});
      expect(saved[0]?.authoredDiagnostic).toMatchObject({severity:"error", expectedType:{kind:"number"},actualType:{kind:"boolean"}});
      expect(savedCompiled[0]?.location).toEqual(saved[0]?.location);
      expect(savedCompiled[0]).toMatchObject({severity:"error", expectedType:{kind:"number"},actualType:{kind:"boolean"}});
      expect(savedCompiled[0]?.physicalSpan).toBeUndefined();
    }
    expect(compiled.document===null).toBe(rootBad||dependencyBad);
  });

it("#3063 retains same-message independent origins and fully qualifies each saved receipt",async()=>{
  const dependencySource=["nui 1","// 日本語😀","export module Sample() {",
    " const One:number=true"," const Two:number=true"," export {One:One}","}"].join("\n");
  const source=["nui 1",'import "./mini_lib.nui" as lib',"instance M=lib::Sample()","namespace A {",
    " point P=coordinate(x:1,y:0)","}","group Piece=A::*","layout Layout {",
    " place Piece(origin: MissingOrigin, at:(0,0))"," place Piece(origin: MissingOrigin, at:(1,0))","}"].join("\n");
  const {compiled,analysis,library}=await compileGraphRoot(source,93,{dependencySource,expectValidGraph:false});
  const expected=[...source.matchAll(/MissingOrigin/g)].map(match=>({from:match.index!,to:match.index!+13}));
  expect(compiled.diagnostics.filter(row=>row.code==="place-origin-unresolved").map(row=>row.physicalSpan?.segments[0])).toEqual(expected);
  const related=[...dependencySource.matchAll(/true/g)].map(match=>({from:match.index!,to:match.index!+4}));
  const saved=analysis.diagnostics.filter(row=>row.location.source.documentId===library.documentId);
  expect(saved.map(row=>row.location.range)).toEqual(related);
  expect(compiled.diagnostics.filter(row=>row.location?.source.documentId===library.documentId).map(row=>row.location?.range)).toEqual(related);
});

it("#3063 retains the saved diagnostic and its related declaration in the final compiler graph receipt",async()=>{
  const dependencySource=["nui 1","module Helper(required:number) {","}","export module Sample() {","  instance Use=Helper()","}"].join("\n");
  const root=["nui 1",'import "./mini_lib.nui" as lib',"instance M=lib::Sample()"].join("\n");
  const {compiled,library}=await compileGraphRoot(root,95,{dependencySource,expectValidGraph:false});
  expect(compiled.document).toBeNull();
  const primary=dependencySource.lastIndexOf("Helper"),related=dependencySource.indexOf("required");
  const qualified=compiled.diagnostics.filter(row=>row.location?.source.documentId===library.documentId);
  expect(qualified).toHaveLength(1);
  expect(qualified[0]?.location?.range).toEqual({from:primary,to:primary+6});
  expect(qualified[0]?.physicalSpan).toBeUndefined();
  const graph=compiled.moduleRuntimeContext?.analysis;
  const receipts=graph?.diagnostics.filter(row=>row.location.source.documentId===library.documentId)??[];
  expect(receipts).toHaveLength(1);
  expect(receipts[0]?.location).toEqual(qualified[0]?.location);
  expect(receipts[0]?.authoredDiagnostic).toMatchObject({code:"module-missing-argument",severity:"error",
    relatedInformation:[{physicalSpan:{segments:[{from:related,to:related+8}]}}]});
  expect(receipts[0]?.authoredDiagnostic?.relatedInformation?.[0]?.presentation?.key).toMatch(/^diagnostic\.related\./);
});
