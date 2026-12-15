import { describe, expect, it } from "vitest";
import { compileDslDocument, compileDslLayerVisibilityCandidate, createModuleRuntimeContext, parseDsl } from "@nuinuicad/nui-language";
import {
  analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, documentIdFromHost,
  moduleDeclarationContributor, savedSourceFingerprintFromHost
} from "@nuinuicad/nui-language/workspace";

describe("#2403 root name settings are not Layer declarations", () => {
  it.each(["\n", "\r\n"])("keeps name scope and existing all distinct (%j)", eol => {
    const rows = ["nui 1", "layer Seam(visible: true)", "layer all(visible: false)",
      "layer default(visible: true)", "line A in Seam = segment(start: (0, 0), end: (2, 0))",
      "module Piece() {", "  layer Seam(visible: false)", "  line B in Seam = segment(start: (0, 1), end: (2, 1))", "}",
      "instance P = Piece()", "layer all Seam(visible: false)", "layer all seam(visible: true)",
      "layer all Future(visible: true)", "layer all all(visible: true)"];
    const source = rows.join(eol);
    const compiled = compileDslDocument(source, { stagedRootScalarReferenceRoles: true });
    expect(compiled.diagnostics).toEqual([]);
    expect(compiled.document?.sourceNamedLayerVisibilitySettings).toMatchObject([
      { name: "Seam", visibility: false }, { name: "seam", visibility: true },
      { name: "Future", visibility: true }, { name: "all", visibility: true }
    ]);
    expect(compiled.sourceLexicalNamespace?.layerDeclarations.map(entry => entry.name)).toEqual(["Seam", "all", "Seam"]);
    expect(compiled.document?.sourceDefaultLayerVisibilityLiteral).toBe(true);
    const parsed = compiled.statements.find(statement => statement.kind === "layerDeclaration" && statement.configuration?.kind === "name")!;
    expect(parsed).toMatchObject({ kind: "layerDeclaration", name: "Seam", configuration: { kind: "name" } });
    const physical = parsed.namePhysicalSpan?.segments[0];
    expect(physical).toBeDefined();
    expect(rows.join("\n").slice(physical!.from, physical!.to)).toBe("Seam");
    expect(parsed.attrs).toMatchObject([{ key: "visible", value: "false" }]);
  });

  it.each([
    ["layer all default(visible: true)", "layer-name-setting-default"],
    ["layer all A.Private(visible: true)", "layer-name-setting-invalid-name"],
    ['layer all "Seam"(visible: true)', "layer-name-setting-invalid-name"],
    ["layer all A[1](visible: true)", "layer-name-setting-invalid-name"],
    ["layer all @Seam(visible: true)", "layer-name-setting-invalid-name"],
    ["layer all Seam+Back(visible: true)", "layer-name-setting-invalid-name"],
    ["layer all Seam", "layer-invalid-visibility-options"],
    ["const Flag: boolean = true\nlayer all Seam(visible: Flag)", "layer-name-setting-literal-only"],
    ["layer all Seam(visible: true)\nlayer all Seam(visible: false)", "layer-name-setting-duplicate"],
    ["group G {\n  layer all Seam(visible: true)\n}", "layer-name-setting-root-only"]
  ])("diagnoses %s and publishes no setting", (tail, code) => {
    const compiled = compileDslDocument("nui 1\n" + tail, { stagedRootScalarReferenceRoles: true });
    expect(compiled.diagnostics.map(diagnostic => diagnostic.code)).toContain(code);
    expect(compiled.document?.sourceNamedLayerVisibilitySettings ?? []).toEqual([]);
  });
});

describe("#2310 authored Layer visibility grammar", () => {
  it("accepts a literal, a binding and a plain Layer without swallowing the following declaration", () => {
    const source = [
      "nui 1",
      "const showGuide: boolean = false",
      "layer Guide(visible: showGuide)",
      "layer Seam(visible: false)",
      "layer Outline",
      "line Edge in Outline = segment(start: (0, 0), end: (20, 0))"
    ].join("\r\n");
    const parsed = parseDsl(source);
    expect(parsed.diagnostics).toEqual([]);
    const [guide, seam, outline, following] = parsed.statements.slice(2);
    expect([guide, seam, outline, following].map(statement => statement?.name))
      .toEqual(["Guide", "Seam", "Outline", "Edge"]);
    for (const [statement, value] of [[guide, "showGuide"], [seam, "false"]] as const) {
      expect(statement).toMatchObject({ kind: "layerDeclaration", attrs: [{ key: "visible", value }] });
      const ranges = statement?.payloadPhysicalSpans?.visible?.segments;
      const optionStart = source.replace(/\r\n/g, "\n").indexOf(`visible: ${value}`) + "visible: ".length;
      expect(ranges?.map(({ from, to }) => [from, to])).toEqual([[optionStart, optionStart + value.length]]);
    }
    expect(outline?.attrs).toEqual([]);
  });

  it.each([
    ["layer Guide()", "layer-invalid-visibility-options"],
    ["layer Guide(false)", "layer-invalid-visibility-options"],
    ["layer Guide(visible: )", "layer-visibility-value-missing"],
    ["layer Guide(color: red)", "layer-invalid-visibility-options"],
    ["layer Guide(visible: true, visible: false)", "layer-invalid-visibility-options"],
    ["layer Guide(visible: false) extra", "layer-invalid-visibility-options"]
  ])("does not publish a recovered visible attribute for %s", (header, code) => {
    const parsed = parseDsl(`nui 1\n${header}\nlayer Other`);
    expect(parsed.diagnostics.map(diagnostic => diagnostic.code)).toContain(code);
    expect(parsed.statements[1]?.attrs).toEqual([]);
    expect(parsed.statements[2]?.name).toBe("Other");
  });
});

it("distinguishes a root default setting and a qualified override from declarations", () => {
  const source = [
    "nui 1",
    "layer default(visible: false)",
    "layer A.Guide(visible: true)",
    "layer G::A.Guide(visible: gate)",
    "layer Guide(visible: false)"
  ].join("\n");
  const parsed = parseDsl(source);
  expect(parsed.diagnostics).toEqual([]);
  expect(parsed.statements[1]).toMatchObject({ configuration: { kind: "default" } });
  expect(parsed.statements[2]).toMatchObject({ configuration: { kind: "public", reference: "A.Guide" } });
  expect(parsed.statements[3]).toMatchObject({ configuration: { kind: "public", reference: "G::A.Guide" } });
  const member = parsed.statements[3]?.payloadPhysicalSpans?.layerMember?.segments;
  const start = source.indexOf("G::A.Guide") + "G::A.".length;
  expect(member?.map(({ from, to }) => [from, to])).toEqual([[start, start + "Guide".length]]);
  expect(parsed.statements[4]).not.toHaveProperty("configuration");
});

it.each(["A.Mid.Guide", "A?.Guide", "A[0].Guide"])("refuses the unsupported public target %s", target => {
  const parsed = parseDsl(`nui 1\nlayer ${target}(visible: false)\nlayer Other`);
  expect(parsed.diagnostics.some(diagnostic => diagnostic.severity === "error")).toBe(true);
  expect(parsed.statements[2]?.name).toBe("Other");
});

it("does not introduce a default declaration or retarget the default drawable", () => {
  const source = "nui 1\nlayer default(visible: false)\nlayer Guide\nline Edge = segment(start: (0, 0), end: (20, 0))";
  const compiled = compileDslDocument(source);
  expect(compiled.diagnostics).toEqual([]);
  const namespace = compiled.sourceLexicalNamespace;
  expect(namespace?.layerDeclarations.map(declaration => declaration.name)).toEqual(["Guide"]);
  expect(namespace?.layerMembershipsByStatementIndex.get(3)?.layerName).toBe("default");
});

it.each([
  ["layer default(visible: true)\nlayer default(visible: false)", "layer-visibility-duplicate"],
  ["group Sketch {\n  layer default(visible: false)\n}", "layer-default-visibility-invalid-scope"]
])("rejects invalid default declaration placement or multiplicity: %s", (body, code) => {
  const compiled = compileDslDocument(`nui 1\n${body}`);
  expect(compiled.diagnostics).toContainEqual(expect.objectContaining({ code, severity: "error" }));
  expect(compiled.document).toBeNull();
});

describe("public Layer settings reuse the output selector authority", () => {
  const prefix = [
    "nui 1",
    "module Piece() {",
    "  layer Seam",
    "  layer Hidden",
    "  line Edge in Seam = segment(start: (0, 0), end: (20, 0))",
    "  export { layer Public: layer Seam, Ord: Edge }",
    "}",
    "group G {",
    "  instance A = Piece()",
    "  instance B = Piece()",
    "}",
    "layer Public"
  ];
  const compile = (...settings: string[]) => compileDslDocument([...prefix, ...settings].join("\n"), {
    stagedRootScalarReferenceRoles: true
  });

  it("accepts forward targets for two distinct instances without introducing a Layer declaration", () => {
    const result = compileDslDocument([
      ...prefix.slice(0, 7), "layer G::A.Public(visible: false)",
      ...prefix.slice(7), "layer G::B.Public(visible: true)"
    ].join("\n"), { stagedRootScalarReferenceRoles: true });
    expect(result.diagnostics).toEqual([]);
    expect(result.sourceLexicalNamespace?.layerDeclarations.map(layer => layer.name)).toEqual(["Seam", "Hidden", "Public"]);
  });

  it.each(["G::A.Hidden", "G::A.Ord", "G::Missing.Public"])("rejects %s without fallback", target => {
    const result = compile(`layer ${target}(visible: false)`);
    expect(result.diagnostics).toContainEqual(expect.objectContaining({ code: "layer-visibility-public-target-unresolved" }));
    expect(result.document).toBeNull();
  });

  it("rejects contradictory visibility for the same public instance/Layer pair", () => {
    const result = compile("layer G::A.Public(visible: false)", "layer G::A.Public(visible: true)");
    expect(result.diagnostics).toContainEqual(expect.objectContaining({ code: "layer-visibility-duplicate" }));
    expect(result.document).toBeNull();
  });
});

describe("Layer visibility operands retain compiler authority", () => {
  it("retains distinct literal, typed boolean binding, and Module-parameter proofs", () => {
    const source = [
      "nui 1",
      "const rootGate: boolean = false",
      "const aliasGate: boolean = rootGate",
      "layer Guide(visible: aliasGate)",
      "layer default(visible: false)",
      "module Piece(gate: boolean) {",
      "  layer Mark(visible: gate)",
      "  line Edge in Mark = segment(start: (0, 0), end: (20, 0))",
      "  export { layer Public: layer Mark }",
      "}",
      "instance A = Piece(gate: true)"
    ].join("\n");
    const parsed = parseDsl(source);
    const ids = new Map(parsed.statements.map((_, index) => [index, `visibility:${index}`]));
    const result = compileDslDocument(source, { preparsed: parsed, assignedStatementIds: ids });
    expect(result.diagnostics).toEqual([]);
    expect(result.document?.sourceLayerVisibilityValues?.get(3)).toEqual({ kind: "binding", bindingId: "binding:visibility:2" });
    expect(result.document?.sourceLayerVisibilityValues?.get(4)).toEqual({ kind: "literal", value: false });
    expect(result.document?.sourceLayerVisibilityValues?.get(6)).toMatchObject({
      kind: "moduleParameter", slot: { definitionStatementId: "visibility:5", parameterIndex: 0 }
    });
  });

  it("keeps a missing value from creating a usable default setting", () => {
    const doc = compileDslDocument("nui 1\nlayer default(visible: )\nlayer Guide");
    expect(doc.diagnostics).toContainEqual(expect.objectContaining({ code: "layer-visibility-value-missing" }));
    expect(doc.document).toBeNull();
  });

  it.each(["count", '"false"', "missing", "count > 0"])("rejects non-boolean reference or non-reference %s", value => {
    const compiled = compileDslDocument(`nui 1\nconst count: number = 1\nlayer Guide(visible: ${value})`);
    expect(compiled.diagnostics).toContainEqual(expect.objectContaining({ code: "layer-visibility-value-not-boolean" }));
    expect(compiled.document).toBeNull();
  });
});

it("resolves a caller setting to an imported public Layer on the exact saved dependency", async () => {
  const rootId = documentIdFromHost("2310-root");
  const libraryId = documentIdFromHost("2310-library");
  const library = [
    "nui 1", "export module Piece() {", "  layer Seam(visible: true)", "  layer Private",
    "  line Edge in Seam = segment(start: (0, 0), end: (20, 0))",
    "  export { layer Public: layer Seam }", "}", "layer all DependencyOnly(visible: false)", "layer all Seam(visible: false)"
  ].join("\n");
  const rootText = [
    "nui 1", 'import "./piece.nui" as lib', "instance A = lib::Piece()", "instance B = lib::Piece()",
    "layer Public", "layer A.Public(visible: false)", "layer B.Public(visible: true)"
  ].join("\n");
  const run = async (source: string) => {
    const graph = await buildMultiDocumentImportGraph({
      root: { kind: "root-current", documentId: rootId, normalizedSource: source, sourceRevision: 2310 },
      loader: {
        async loadSavedDependency(importer, path) {
          return importer === rootId && path === "./piece.nui" ? { status: "loaded", snapshot: {
            kind: "dependency-saved", documentId: libraryId, normalizedSource: library,
            savedSourceFingerprint: savedSourceFingerprintFromHost("sha256:2310-library")
          } } : { status: "failed", reason: "missing" };
        }
      },
      declarationContributors: [moduleDeclarationContributor]
    });
    expect(graph.valid).toBe(true);
    const root = graph.nodes.get(rootId)!.artifact;
    return compileDslDocument(source, {
      preparsed: root.parsed, assignedStatementIds: root.statementIdByStatementIndex, sourceRevision: 2310,
      moduleRuntimeContext: createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph))
    });
  };
  const result = await run(rootText);
  expect(result.diagnostics).toEqual([]);
  expect(result.document?.sourceLayerVisibilityValues?.get(5)).toEqual({ kind: "literal", value: false });
  expect(result.document?.sourceLayerVisibilityValues?.get(6)).toEqual({ kind: "literal", value: true });
  expect(result.moduleRuntimeContext?.documentFor(libraryId)?.source.normalizedSource).toBe(library);
  const namedOperation = { targets: [{ kind: "name", name: "Seam" } as const], visible: true };
  const namedResult = await compileDslLayerVisibilityCandidate(rootText + "\nlayer all Seam(visible: true)\n",
    result, { priorSourceText: rootText, operation: namedOperation });
  expect(namedResult?.moduleRuntimeContext?.graph.dependencyFingerprints).toEqual(
    result.moduleRuntimeContext?.graph.dependencyFingerprints);
  expect(namedResult?.diagnostics).toEqual([]);
  expect(namedResult?.document?.sourceNamedLayerVisibilitySettings).toMatchObject([{ name: "Seam", visibility: true }]);
  expect(namedResult?.document?.sourceLayerMembershipsByElementId).toEqual(result.document?.sourceLayerMembershipsByElementId);
  expect(namedResult?.document?.sourcePublicLayerVisibilitySlots).toEqual(result.document?.sourcePublicLayerVisibilitySlots);
  expect(namedResult?.document?.sourcePublicLayerVisibilityConfigurations).toEqual(result.document?.sourcePublicLayerVisibilityConfigurations);
  const refusal = await run(rootText.replace("layer A.Public(", "layer A.Private("));
  expect(refusal.diagnostics).toContainEqual(expect.objectContaining({ code: "layer-visibility-public-target-unresolved", line: 6 }));
  expect(refusal.document).toBeNull();
});
