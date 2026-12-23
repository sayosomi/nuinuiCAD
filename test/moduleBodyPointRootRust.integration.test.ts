import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, inject, it } from "vitest";
import { compileDslDocument, createModuleRuntimeContext, createDslSemanticOccurrenceIndex, parseDslSourceReference, resolveSourceLexicalPathSegments, readDslReferencePathSegments, resolveAuthoredSourceGeometryDeclaration } from "@nuinuicad/nui-language";
import {
  analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, documentIdFromHost,
  moduleDeclarationContributor, savedSourceFingerprintFromHost, queryRuntimeDeclarationFacts, querySourceDeclarationFacts
} from "@nuinuicad/nui-language/workspace";
import { evaluateElements } from "../src/geometry/evaluate";
import { evaluatePreparedRust, prepareRustEvaluation } from "../src/geometry/rustEvaluationRunner";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { createRustStdioParityClient } from "./evaluationParitySupport";

it("uses the defining Module's ordinary point in two calls from a saved import, including direct export", async () => {
  const library = [
    "nui 1", "point top = coordinate(x: 400, y: 50)",
    "module Small(base: point) {", "point N = offset(from: base, dx: 1, dy: 2)", "export { N }", "}",
    "export module Face(X: number) {", "point top = coordinate(x: X, y: 0)",
    "namespace A {", "namespace notch {", "instance top = Small(base: module::top)",
    "point P = offset(from: top.N, dx: 0, dy: 0)",
    "point Q = offset(from: module::top, dx: 2, dy: 3)",
    'text Label = label(anchor: module::top, text: "Tag", size: 2)', "}", "}",
    "namespace Near {", "point top = coordinate(x: 66, y: 2)",
    "point Own = offset(from: top, dx: 1, dy: 1)", "}",
    "export { Out: A::notch::P, Shift: A::notch::Q, top: module::top, Bare: Near::Own }", "}"
  ].join("\n");
  const source = [
    "nui 1", 'import "./lib.nui" as lib', "point top = coordinate(x: 800, y: 99)",
    "module Caller() {", "point top = coordinate(x: 900, y: 87)",
    "instance First = lib::Face(X: 5)", "instance Second = lib::Face(X: 30)",
    "point F = offset(from: First.Out, dx: 0, dy: 0)", "point S = offset(from: Second.Out, dx: 0, dy: 0)",
    "point FirstPort = offset(from: First.top, dx: 0, dy: 0)",
    "point SecondPort = offset(from: Second.top, dx: 0, dy: 0)",
    "point FirstShift = offset(from: First.Shift, dx: 0, dy: 0)",
    "point SecondShift = offset(from: Second.Shift, dx: 0, dy: 0)",
    "point Bare = offset(from: First.Bare, dx: 0, dy: 0)",
    "}", "instance C = Caller()", "point FileRoot = offset(from: ::top, dx: 0, dy: 0)"
  ].join("\n");
  const workspace = await mkdtemp(join(tmpdir(), "nuinui-module-body-"));
  const savedPath = join(workspace, "lib.nui");
  const root = {
    kind: "root-current" as const,
    documentId: documentIdFromHost(pathToFileURL(join(workspace, "main.nui")).href),
    normalizedSource: source, sourceRevision: 1
  };
  const savedId = documentIdFromHost(pathToFileURL(savedPath).href);
  const graph = await (async () => {
    try {
      await writeFile(savedPath, library);
      return await buildMultiDocumentImportGraph({
        root, declarationContributors: [moduleDeclarationContributor],
        loader: { loadSavedDependency: async (importer, path) => importer === root.documentId && path === "./lib.nui"
          ? { status: "loaded", snapshot: { kind: "dependency-saved", documentId: savedId,
              normalizedSource: await readFile(savedPath, "utf8"),
              savedSourceFingerprint: savedSourceFingerprintFromHost("face:1") } }
          : { status: "failed", reason: "missing" } }
      });
    } finally {
      await rm(workspace, { recursive: true, force: true });
    }
  })();
  expect(graph.valid).toBe(true);
  const artifact = graph.nodes.get(root.documentId)!.artifact;
  const compiled = compileDslDocument(source, {
    sourceRevision: 1, preparsed: artifact.parsed, assignedStatementIds: artifact.statementIdByStatementIndex,
    moduleRuntimeContext: createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph))
  });
  expect(compiled.diagnostics).toEqual([]);
  if (!compiled.document) throw new Error("Expected complete document");
  const { elements, evaluationLimitIndex } = compiled.document;
  const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex });
  const prepared = prepareRustEvaluation(elements, options);
  expect(prepared.rustEligible).toBe(true);
  const prebuiltBinaryPath = inject("rustStdioParityBinaryPath");
  if (typeof prebuiltBinaryPath !== "string") throw new Error("Missing selected Rust evaluator");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath });
  try {
    for (const result of [evaluateElements(elements, options), await evaluatePreparedRust(prepared, rust.evaluateInput)]) {
      expect(result.errors).toEqual([]);
      expect(result.geometryValueErrors ?? []).toEqual([]);
      const geometry = [...result.computedGeometry.values()];
      for (const [name, x, y] of [
        ["F", 6, 2], ["S", 31, 2], ["FirstPort", 5, 0], ["SecondPort", 30, 0],
        ["FirstShift", 7, 3], ["SecondShift", 32, 3], ["FileRoot", 800, 99], ["Bare", 67, 3]
      ] as const) expect(geometry.find(item => item.name === name)).toMatchObject({ kind: "point", x, y });
      expect(geometry.filter(item => item.kind === "text").map(item => ({ x: item.anchor.x, y: item.anchor.y })))
        .toEqual([{ x: 5, y: 0 }, { x: 30, y: 0 }]);
    }
  } finally {
    await rust.dispose();
  }
});

/**
 * #2964 S0: characterize the *current* binding roots before changing grammar.
 * The coordinates and expected source owner are authored independently; the
 * future defining-root rule is documented separately, not asserted as current.
 */
const scopeBaseline = (depth: number, moduleOperand: string = "module::Anchor") => {
  const library = [
    "nui 1",
    "point Anchor = coordinate(x: 400, y: 40)",
    "export module Piece(X: number) {",
    "point Anchor = coordinate(x: X, y: 0)",
    "point Private = coordinate(x: 99, y: 9)",
    "line Edge = segment(start: (X, 0), end: (X + 10, 0))",
    ...Array.from({ length: depth }, (_, i) => [
      `namespace G${i + 1} {`,
      `point Anchor = coordinate(x: X + ${100 * (i + 1)}, y: ${i + 1})`
    ]).flat(),
    "point Nearest = offset(from: Anchor, dx: 1, dy: 0)",
    `point Defining = offset(from: ${moduleOperand}, dx: 2, dy: 0)`,
    ...Array.from({ length: depth }, () => "}"),
    "export { Public: module::Anchor }",
    "}"
  ].join("\n");
  const root = [
    "nui 1", 'import "./piece.nui" as lib',
    "point Anchor = coordinate(x: 800, y: 80)",
    ...Array.from({ length: depth }, (_, i) => [
      `namespace G${i + 1} {`,
      `point Anchor = coordinate(x: ${900 + i}, y: ${i + 1})`
    ]).flat(),
    "point FileAbsolute = offset(from: ::Anchor, dx: 0, dy: 0)",
    ...Array.from({ length: depth }, () => "}"),
    `point Qualified = offset(from: ::${[...Array.from({ length: depth }, (_, i) => "G" + (i + 1)), "Anchor"].join("::")}, dx: 0, dy: 0)`,
    "instance First = lib::Piece(X: 5)",
    "instance Second = lib::Piece(X: 30)",
    "point PublicRead = offset(from: First.Public, dx: 1, dy: 0)",
    "example {", "instance Trial = lib::Piece(X: 55)", "}"
  ].join("\n");
  return { library, root };
};

const compileScopeBaseline = async (
  fixture: ReturnType<typeof scopeBaseline>, sourcePurpose: "authoring" | "formal-output", namespaceTransition?: true
) => {
  const workspace = await mkdtemp(join(tmpdir(), "nuinui-definition-root-"));
  const savedPath = join(workspace, "piece.nui");
  const root = {
    kind: "root-current" as const,
    documentId: documentIdFromHost(pathToFileURL(join(workspace, "main.nui")).href),
    normalizedSource: fixture.root, sourceRevision: 7
  };
  const libraryId = documentIdFromHost(pathToFileURL(savedPath).href);
  try {
    await writeFile(savedPath, fixture.library);
    const graph = await buildMultiDocumentImportGraph({
      root, rootPurpose: sourcePurpose, stagedAuthoredEndpoint: true, namespaceTransition,
      declarationContributors: [moduleDeclarationContributor],
      loader: { async loadSavedDependency(importer, path) {
        return importer === root.documentId && path === "./piece.nui"
          ? { status: "loaded", snapshot: { kind: "dependency-saved", documentId: libraryId,
            normalizedSource: await readFile(savedPath, "utf8"),
            savedSourceFingerprint: savedSourceFingerprintFromHost("scope-baseline:1") } }
          : { status: "failed", reason: "missing" };
      } }
    });
    const artifact = graph.nodes.get(root.documentId)!.artifact;
    const runtime = createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph));
    const compiled = compileDslDocument(fixture.root, {
      sourcePurpose, sourceRevision: root.sourceRevision, preparsed: artifact.parsed, namespaceTransition,
      assignedStatementIds: artifact.statementIdByStatementIndex, moduleRuntimeContext: runtime,
      stagedRootScalarReferenceRoles: true
    });
    return { graph, runtime, compiled, rootId: root.documentId, libraryId };
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
};

const lexicalOwnerAt = (
  context: Awaited<ReturnType<typeof compileScopeBaseline>>,
  documentId: ReturnType<typeof documentIdFromHost>,
  source: string, reader: string, operand: string
) => {
  const artifact = context.graph.nodes.get(documentId)!.artifact;
  const index = artifact.parsed.statements.findIndex(statement => statement.name === reader);
  expect(index).toBeGreaterThanOrEqual(0);
  const statement = artifact.parsed.statements[index]!;
  const attr = statement.attrs.find(attribute => attribute.key === "from")!;
  const from = source.indexOf(operand, source.indexOf("point " + reader));
  expect(attr.physicalSpan?.segments).toEqual([{ from, to: from + operand.length }]);
  const parsed = parseDslSourceReference(operand);
  if (parsed.kind !== "valid") throw Error("Expected canonical source reference");
  const resolution = resolveSourceLexicalPathSegments(artifact.sourceLexicalNamespace, index, parsed.reference.path, { moduleBodyGeometry: true });
  const physicalSegments = readDslReferencePathSegments(source, from, from + operand.length);
  expect(physicalSegments.kind).toBe("valid");
  return { artifact, index, resolution, physicalSegments, from };
};

it.each((["authoring", "formal-output"] as const).flatMap(purpose => [0, 1, 2, 3, 4, 5].map(depth => [depth, purpose] as const)))(
  "#2964 S0 exact definition and file-root binding at Group depth %s (%s)",
  async (depth, sourcePurpose) => {
    const fixture = scopeBaseline(depth);
    const context = await compileScopeBaseline(fixture, sourcePurpose);
    const { graph, runtime, compiled, libraryId, rootId } = context;
    expect(graph.valid).toBe(true);
    expect(compiled.diagnostics).toEqual([]);
    if (!compiled.document) throw Error("Expected supported current document");
    const lib = graph.nodes.get(libraryId)!.artifact;
    const definition = runtime.analysisFor(libraryId)?.definitions.find(item => item.name === "Piece");
    if (!definition) throw Error("Missing saved definition");
    // The independent expectation is the source line, not the runtime name.
    // Anchor appears once at file root, once at Module root and once per Group.
    const anchors = [...fixture.library.matchAll(/point Anchor =/g)].map(match => match.index! + "point ".length);
    expect(anchors).toHaveLength(depth + 2);
    for (const [reader, operand, expectedFrom] of [
      ["Nearest", "Anchor", anchors[depth + 1]!],
      ["Defining", "module::Anchor", anchors[1]!]
    ] as const) {
      const proof = lexicalOwnerAt(context, libraryId, fixture.library, reader, operand);
      expect(proof.resolution.lookup.kind).toBe("resolved");
      if (proof.resolution.lookup.kind !== "resolved") throw Error("Missing source owner");
      const declaration = proof.resolution.lookup.declaration;
      expect(proof.resolution.segments).toHaveLength(1);
      expect(declaration.statement.namePhysicalSpan?.segments).toEqual([{ from: expectedFrom, to: expectedFrom + "Anchor".length }]);
      const reference = definition.bodyStatements.find(body => body.statementIndex === proof.index)?.geometryReferences[0]?.reference;
      expect(reference?.target).toMatchObject({
        kind: "sourceGeometry", statementId: declaration.statementId, statementIndex: declaration.statementIndex
      });
      expect(lib.statementIdByStatementIndex.get(declaration.statementIndex)).toBe(declaration.statementId);
    }
    const file = lexicalOwnerAt(context, rootId, fixture.root, "FileAbsolute", "::Anchor");
    expect(file.resolution.lookup.kind).toBe("resolved");
    if (file.resolution.lookup.kind !== "resolved") throw Error("Missing file root");
    expect(file.resolution.lookup.declaration.statement.namePhysicalSpan?.segments).toEqual([{
      from: fixture.root.indexOf("Anchor ="), to: fixture.root.indexOf("Anchor =") + "Anchor".length
    }]);
    const qualifiedOperand = "::" + [...Array.from({ length: depth }, (_, i) => "G" + (i + 1)), "Anchor"].join("::");
    const qualified = lexicalOwnerAt(context, rootId, fixture.root, "Qualified", qualifiedOperand);
    expect(qualified.resolution.lookup.kind).toBe("resolved");
    const expectedNames = [...Array.from({ length: depth }, (_, i) => "G" + (i + 1)), "Anchor"];
    expect(qualified.resolution.segments.map(segment => segment.name)).toEqual(expectedNames);
    if (qualified.physicalSegments.kind !== "valid") throw Error("Missing source path segments");
    let cursor = qualified.from + 2;
    expect(qualified.physicalSegments.segments).toEqual(expectedNames.map(name => {
      const segment = { name, start: cursor, end: cursor + name.length };
      cursor += name.length + 2;
      return segment;
    }));
    for (const [i, segment] of qualified.resolution.segments.entries()) {
      const expected = i === depth ? fixture.root.lastIndexOf("Anchor =") :
        fixture.root.indexOf("group G" + (i + 1) + " {") + "group ".length;
      expect(segment.statement.namePhysicalSpan?.segments).toEqual([{
        from: expected, to: expected + expectedNames[i]!.length
      }]);
    }
    // The Module body lookup never uses the caller document or runtime name.
    const { elements, evaluationLimitIndex } = compiled.document;
    const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex });
    const prepared = prepareRustEvaluation(elements, options);
    expect(prepared.rustEligible).toBe(true);
    const binary = inject("rustStdioParityBinaryPath");
    if (typeof binary !== "string") throw Error("Missing native binary");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    try {
      for (const result of [evaluateElements(elements, options), await evaluatePreparedRust(prepared, rust.evaluateInput)]) {
        expect(result.errors).toEqual([]);
        const xs = sourcePurpose === "authoring" ? [5, 30, 55] : [5, 30];
        const coords = (name: string) => [...result.computedGeometry.values()].flatMap(geometry =>
          geometry.kind === "point" && geometry.name === name ? [[geometry.x, geometry.y]] : []);
        expect(coords("Nearest")).toEqual(xs.map(x => [x + 100 * depth + 1, depth]));
        expect(coords("Defining")).toEqual(xs.map(x => [x + 2, 0]));
        expect(coords("FileAbsolute")).toEqual([[800, 80]]);
        expect(coords("Qualified")).toEqual([[depth === 0 ? 800 : 899 + depth, depth === 0 ? 80 : depth]]);
        expect(coords("PublicRead")).toEqual([[6, 0]]);
      }
      // Check the actual compiler-resolved runtime dependency, not just equal coordinates.
      for (const reader of elements.filter(element => element.name === "Defining" || element.name === "Nearest")) {
        const origin = compiled.moduleMaterialization!.originByRuntimeElementId.get(reader.id)!;
        const edges = compiled.typedDependencyGraph!.directByEndpointId.get(`element:${reader.id}`) ?? [];
        const depthFrom = reader.name === "Defining" ? anchors[1]! : anchors[depth + 1]!;
        const target = elements.find(element => {
          const candidate = compiled.moduleMaterialization!.originByRuntimeElementId.get(element.id);
          return candidate?.sourceDocumentId === libraryId &&
            candidate.instancePath.join("/") === origin.instancePath.join("/") &&
            lib.parsed.statements[candidate.sourceStatementIndex]?.namePhysicalSpan?.segments[0]?.from === depthFrom;
        });
        expect(target).toBeDefined();
        if (sourcePurpose === "authoring") {
          const facts = queryRuntimeDeclarationFacts(compiled, target!.id);
          expect(facts).toMatchObject({ status: "ready", facts: {
            owner: { statement: { documentId: libraryId }, range: { from: depthFrom, to: depthFrom + "Anchor".length } }
          }});
        }
        expect(edges.filter(edge => edge.kind === "geometry")).toEqual([expect.objectContaining({
          to: expect.objectContaining({ kind: "geometry-stage", ownerId: target!.id, stagePath: ["final"] })
        })]);
      }
    } finally { await rust.dispose(); }
  });

it.each(["authoring", "formal-output"] as const)(
  "#2964 S0 distinguishes the old absolute scope, forbidden outer capture, and multi-segment qualifier (%s)",
  async sourcePurpose => {
    const absolute = scopeBaseline(4, "::Anchor");
    const context = await compileScopeBaseline(absolute, sourcePurpose);
    const lexical = lexicalOwnerAt(context, context.libraryId, absolute.library, "Defining", "::Anchor");
    expect(lexical.resolution.lookup.kind).toBe("resolved");
    if (lexical.resolution.lookup.kind !== "resolved") throw Error("Missing old file scope");
    expect(lexical.resolution.lookup.declaration.statement.namePhysicalSpan?.segments).toEqual([{
      from: absolute.library.indexOf("Anchor ="), to: absolute.library.indexOf("Anchor =") + "Anchor".length
    }]);
    const reference = context.runtime.analysisFor(context.libraryId)?.definitions.find(item => item.name === "Piece")
      ?.bodyStatements.find(body => body.statementIndex === lexical.index)?.geometryReferences[0]?.reference;
    expect(reference).toMatchObject({ resolution: "outerCapture", target: null });
    expect(context.compiled.document).toBeNull();
    const multi = await compileScopeBaseline(scopeBaseline(4, "module::G1::Anchor"), sourcePurpose);
    expect(multi.compiled.document).toBeNull();
    expect(multi.runtime.analysisFor(multi.libraryId)?.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "module-body-root-requires-whole-geometry", severity: "error" })
    ]));
    const wrongType = await compileScopeBaseline(scopeBaseline(4, "module::Edge"), sourcePurpose);
    expect(wrongType.compiled.document).toBeNull();
    expect(wrongType.runtime.analysisFor(wrongType.libraryId)?.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "module-geometry-type-mismatch", severity: "error" })
    ]));
    const privateFixture = scopeBaseline(4);
    const privateUse = await compileScopeBaseline({ ...privateFixture, root: privateFixture.root.replace("First.Public", "First.Private") }, sourcePurpose);
    expect(privateUse.compiled.document).toBeNull();
    expect(privateUse.compiled.diagnostics.some(diagnostic => diagnostic.severity === "error")).toBe(true);
  });

const sameNameInterval = (extractName: string, prefix: string) => ({
  library: [
    "nui 1",
    "namespace Guide {",
    " point Upper = coordinate(x: 402, y: 0)",
    " point Lower = coordinate(x: 408, y: 0)",
    "}",
    "export module Piece(X: number) {",
    " line Outline = segment(start: (X,0), end: (X + 10,0))",
    " group Guide {",
    "  point Upper = coordinate(x: X + 2, y: 0)",
    "  point Lower = coordinate(x: X + 8, y: 0)",
    " }",
    " group Inside {",
    `  extract ${extractName}(source: Outline, parts: [Part: ${prefix}Guide::Upper..${prefix}Guide::Lower])`,
    `  point Start = offset(from: ${extractName}.Part#start, dx: 0, dy: 0)`,
    `  point End = offset(from: ${extractName}.Part#end, dx: 0, dy: 0)`,
    " }",
    "}"
  ].join("\n"),
  root: [
    "nui 1", 'import "./piece.nui" as lib',
    "instance First = lib::Piece(X: 5)", "instance Second = lib::Piece(X: 30)"
  ].join("\n")
});

it.each(["authoring", "formal-output"] as const)(
  "#2964 S0 same-name Group and extract interval from #2961 (%s)", async sourcePurpose => {
    // Existing legal spelling when the extract does not shadow the Group.
    const control = sameNameInterval("Cut", "");
    const { compiled, graph, libraryId } = await compileScopeBaseline(control, sourcePurpose);
    expect(compiled.diagnostics).toEqual([]);
    if (!compiled.document) throw Error("Expected legal interval");
    const lib = graph.nodes.get(libraryId)!.artifact;
    const extractIndex = lib.parsed.statements.findIndex(statement => statement.kind === "extract" && statement.name === "Cut");
    const declaration = lib.parsed.statements[extractIndex]!;
    if (declaration.kind !== "extract" || declaration.parts[0]?.kind !== "interval") throw Error("Missing authored interval");
    const interval = declaration.parts[0];
    const groupFrom = control.library.lastIndexOf("namespace Guide {") + "group ".length;
    for (const [name, expectedFrom] of [
      ["Upper", control.library.lastIndexOf("Upper =")],
      ["Lower", control.library.lastIndexOf("Lower =")]
    ] as const) {
      const ref = parseDslSourceReference(`Guide::${name}`);
      if (ref.kind !== "valid") throw Error("Expected canonical qualified reference");
      const result = resolveSourceLexicalPathSegments(lib.sourceLexicalNamespace, extractIndex, ref.reference.path);
      expect(result.lookup.kind).toBe("resolved");
      if (result.lookup.kind !== "resolved") throw Error("Expected outer Group member");
      expect(result.segments.map(segment => segment.name)).toEqual(["Guide", name]);
      expect(result.segments[0]?.statement.namePhysicalSpan?.segments).toEqual([{ from: groupFrom, to: groupFrom + 5 }]);
      const operand = `Guide::${name}`;
      const from = control.library.indexOf(operand, control.library.indexOf("extract Cut"));
      const span = name === "Upper" ? interval.leftPhysicalSpan : interval.rightPhysicalSpan;
      expect(span?.segments).toEqual([{ from, to: from + operand.length }]);
      expect(readDslReferencePathSegments(control.library, from, from + operand.length)).toMatchObject({
        kind: "valid", segments: [
          { name: "Guide", start: from, end: from + 5 }, { name, start: from + 7, end: from + operand.length }
        ]
      });
      expect(result.lookup.declaration.statement.namePhysicalSpan?.segments).toEqual([{
        from: expectedFrom, to: expectedFrom + name.length
      }]);
    }
    const { elements, evaluationLimitIndex } = compiled.document;
    const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex });
    const prepared = prepareRustEvaluation(elements, options);
    expect(prepared.rustEligible).toBe(true);
    const binary = inject("rustStdioParityBinaryPath");
    if (typeof binary !== "string") throw Error("Missing native binary");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    try {
      for (const result of [evaluateElements(elements, options), await evaluatePreparedRust(prepared, rust.evaluateInput)]) {
        expect(result.errors).toEqual([]);
        const position = (name: string) => [...result.computedGeometry.values()].flatMap(geometry =>
          geometry.kind === "point" && geometry.name === name ? [[geometry.x, geometry.y]] : []);
        expect(position("Start")).toEqual([[7, 0], [32, 0]]);
        expect(position("End")).toEqual([[13, 0], [38, 0]]);
      }
    } finally { await rust.dispose(); }
    const shadowed = await compileScopeBaseline(sameNameInterval("Guide", ""), sourcePurpose);
    expect(shadowed.compiled.document).toBeNull();
    expect(shadowed.runtime.analysisFor(shadowed.libraryId)?.diagnostics.some(item => item.severity === "error")).toBe(true);

    const qualified = await compileScopeBaseline(sameNameInterval("Guide", "module::"), sourcePurpose);
    expect(qualified.compiled.document).toBeNull();
    const errors = qualified.runtime.analysisFor(qualified.libraryId)?.diagnostics.filter(item => item.severity === "error") ?? [];
    expect(errors).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "module-body-root-requires-whole-geometry" })
    ]));
    const oldAbsoluteFixture = sameNameInterval("Guide", "::");
    const oldAbsolute = await compileScopeBaseline(oldAbsoluteFixture, sourcePurpose);
    expect(oldAbsolute.compiled.document).toBeNull();
    const absoluteLib = oldAbsolute.graph.nodes.get(oldAbsolute.libraryId)!.artifact;
    const absoluteHead = absoluteLib.parsed.statements.findIndex(statement => statement.kind === "extract" && statement.name === "Guide");
    const absolutePath = parseDslSourceReference("::Guide::Upper");
    if (absolutePath.kind !== "valid") throw Error("Expected old absolute reference");
    const absoluteOwner = resolveSourceLexicalPathSegments(absoluteLib.sourceLexicalNamespace, absoluteHead, absolutePath.reference.path);
    expect(absoluteOwner.lookup.kind).toBe("resolved");
    if (absoluteOwner.lookup.kind !== "resolved") throw Error("Expected old file Group");
    const fileFrom = oldAbsoluteFixture.library.indexOf("Upper =");
    expect(absoluteOwner.lookup.declaration.statement.namePhysicalSpan?.segments).toEqual([{ from: fileFrom, to: fileFrom + 5 }]);
  });

const mirrorShadow = (innerName: string, operand: string = "Mirror.Bottom") => ({
  library: [
    "nui 1",
    "export module Piece(X: number) {",
    " point Bottom = coordinate(x: X + 4, y: 3)",
    " line Highlight = segment(start: Bottom, end: (X + 4, 8))",
    " transformCopy Mirror(startPoint: (X,0), mirrorX: true, parts: [Bottom: Bottom])",
    " group Colored {",
    "  if (true) {",
    `   transformCopy ${innerName}(startPoint: Bottom, endPoint: ${operand}, parts: [Part1: Highlight])`,
    `   point Start = offset(from: ${innerName}.Part1#start, dx: 0, dy: 0)`,
    `   point End = offset(from: ${innerName}.Part1#end, dx: 0, dy: 0)`,
    "  }",
    " }",
    "}"
  ].join("\n"),
  root: [
    "nui 1", 'import "./piece.nui" as lib',
    "instance First = lib::Piece(X: 5)", "instance Second = lib::Piece(X: 30)"
  ].join("\n")
});

it.each(["authoring", "formal-output"] as const)(
  "#2964 S0 additional generated transformCopy member shadowing (%s)", async sourcePurpose => {
    const control = mirrorShadow("Inner");
    const { compiled, graph, libraryId } = await compileScopeBaseline(control, sourcePurpose);
    expect(compiled.diagnostics).toEqual([]);
    if (!compiled.document) throw Error("Expected renamed control");
    const lib = graph.nodes.get(libraryId)!.artifact;
    const innerHead = lib.parsed.statements.findIndex(statement => statement.kind === "extract" && statement.name === "Inner");
    expect(innerHead).toBeGreaterThanOrEqual(0);
    const parsed = parseDslSourceReference("Mirror.Bottom");
    if (parsed.kind !== "valid") throw Error("Expected generated member reference");
    const generated = resolveAuthoredSourceGeometryDeclaration(lib.sourceLexicalNamespace, innerHead, parsed.reference.path, "Bottom");
    expect(generated?.statement.namePhysicalSpan?.segments).toEqual([{
      from: control.library.indexOf("Bottom: Bottom"), to: control.library.indexOf("Bottom: Bottom") + "Bottom".length
    }]);
    const { elements, evaluationLimitIndex } = compiled.document;
    const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex });
    const prepared = prepareRustEvaluation(elements, options);
    expect(prepared.rustEligible).toBe(true);
    const binary = inject("rustStdioParityBinaryPath");
    if (typeof binary !== "string") throw Error("Missing native binary");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    try {
      for (const result of [evaluateElements(elements, options), await evaluatePreparedRust(prepared, rust.evaluateInput)]) {
        expect(result.errors).toEqual([]);
        const position = (name: string) => [...result.computedGeometry.values()].flatMap(geometry =>
          geometry.kind === "point" && geometry.name === name ? [[geometry.x, geometry.y]] : []);
        expect(position("Start")).toEqual([[1, 3], [26, 3]]);
        expect(position("End")).toEqual([[1, 8], [26, 8]]);
      }
    } finally { await rust.dispose(); }
    const shadowed = await compileScopeBaseline(mirrorShadow("Mirror"), sourcePurpose);
    expect(shadowed.compiled.document).toBeNull();
    expect(shadowed.runtime.analysisFor(shadowed.libraryId)?.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "module-undefined-geometry-reference", severity: "error" })
    ]));
    const oldAbsolute = await compileScopeBaseline(mirrorShadow("Mirror", "::Mirror.Bottom"), sourcePurpose);
    expect(oldAbsolute.compiled.document).toBeNull();
    expect(oldAbsolute.runtime.analysisFor(oldAbsolute.libraryId)?.diagnostics.some(item => item.severity === "error")).toBe(true);
  });

it.each([0, 1, 2, 3, 4, 5].flatMap(depth => (["authoring", "formal-output"] as const).map(purpose => ({ depth, purpose }))))("namespace transition: saved definitions and file scopes $depth ($purpose)", async ({ depth, purpose }) => {
  const original = scopeBaseline(depth, "::Anchor");
  const fixture = {
    library: original.library.replaceAll("group G", "namespace G").replaceAll("module::Anchor", "::Anchor"),
    root: original.root.replaceAll("group G", "namespace G")
  };
  const context = await compileScopeBaseline(fixture, purpose, true);
  const { compiled, runtime, libraryId, graph, rootId } = context;
  expect(graph.valid, JSON.stringify(graph.diagnostics)).toBe(true);
  expect(runtime.analysisFor(libraryId)?.diagnostics).toEqual([]);
  expect(compiled.diagnostics).toEqual([]);
  if (!compiled.document) throw Error("Expected complete document");
  const lib = graph.nodes.get(libraryId)!.artifact;
  const root = graph.nodes.get(rootId)!.artifact;
  const namespaceRows = [...lib.sourceLexicalNamespace.allDeclarations, ...root.sourceLexicalNamespace.allDeclarations].filter(row => row.kind === "namespace");
  expect(namespaceRows).toHaveLength(2*depth);
  const { elements, evaluationLimitIndex } = compiled.document;
  const ids = new Set(elements.map(element => element.id));
  expect(namespaceRows.every(row => !ids.has(row.statementId))).toBe(true);
  expect(elements.some(element => /^G[0-9]+$/.test(element.name))).toBe(false);
  const anchors = [...fixture.library.matchAll(/point Anchor =/g)].map(match => match.index! + "point ".length);
  const definition = runtime.analysisFor(libraryId)?.definitions.find(item => item.name === "Piece");
  for (const [reader, operand, from] of [
    ["Nearest", "Anchor", anchors[depth+1]!], ["Defining", "::Anchor", anchors[1]!]
  ] as const) {
    const proof = lexicalOwnerAt(context, libraryId, fixture.library, reader, operand);
    if (proof.resolution.lookup.kind !== "resolved") throw Error("Missing declaration");
    const decl = proof.resolution.lookup.declaration;
    expect(decl.statement.namePhysicalSpan?.segments).toEqual([{from,to:from+6}]);
    expect(definition?.bodyStatements.find(body => body.statementIndex === proof.index)?.geometryReferences[0]?.reference.target).toMatchObject({
      kind: "sourceGeometry", statementId: decl.statementId, statementIndex: decl.statementIndex
    });
    if (purpose === "authoring") expect(querySourceDeclarationFacts(compiled,{documentId:libraryId,localIdentity:decl.statementId})).toMatchObject({
      status:"ready",facts:{owner:{range:{from,to:from+6}}}
    });
  }
  const path = "::" + Array.from({length:depth},(_,i)=>"G"+(i+1)+"::").join("") + "Anchor";
  const proof = lexicalOwnerAt(context, rootId, fixture.root, "Qualified", path);
  const targetNames = [...Array.from({length:depth},(_,i)=>"G"+(i+1)), "Anchor"];
  expect(proof.resolution.segments.map(segment=>segment.name)).toEqual(targetNames);
  let offset = proof.from+2;
  if (proof.physicalSegments.kind !== "valid") throw Error("No physical segments");
  expect(proof.physicalSegments.segments).toEqual(targetNames.map(name => {
    const segment = {name,start:offset,end:offset+name.length};offset+=name.length+2;return segment;
  }));
  if (purpose === "authoring") {
    for (const row of root.sourceLexicalNamespace.allDeclarations.filter(row=>row.kind==="namespace")) {
      expect(querySourceDeclarationFacts(compiled,{documentId:rootId,localIdentity:row.statementId})).toMatchObject({status:"ready",facts:{declaration:{kind:"namespace"}}});
    }
  }
  for (const reader of elements.filter(element => element.name === "Defining" || element.name === "Nearest")) {
    const origin = compiled.moduleMaterialization!.originByRuntimeElementId.get(reader.id)!;
    const from = reader.name === "Defining" ? anchors[1] : anchors[depth+1];
    const target = elements.find(element => {
      const candidate = compiled.moduleMaterialization!.originByRuntimeElementId.get(element.id);
      return candidate?.sourceDocumentId === libraryId &&
        candidate.instancePath.join("/") === origin.instancePath.join("/") &&
        lib.parsed.statements[candidate.sourceStatementIndex]?.namePhysicalSpan?.segments[0]?.from === from;
    });
    expect(target).toBeDefined();
    expect(compiled.typedDependencyGraph!.directByEndpointId.get(`element:${reader.id}`)?.filter(edge=>edge.kind==="geometry")).toEqual([
      expect.objectContaining({to:expect.objectContaining({kind:"geometry-stage",ownerId:target!.id,stagePath:["final"]})})
    ]);
  }
  const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex });
  const prepared = prepareRustEvaluation(elements, options);
  expect(prepared.rustEligible).toBe(true);
  const binary = inject("rustStdioParityBinaryPath");
  if (typeof binary !== "string") throw Error("Missing native binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    for (const result of [evaluateElements(elements, options), await evaluatePreparedRust(prepared, rust.evaluateInput)]) {
      expect(result.errors).toEqual([]);
      const coords = (name: string) => [...result.computedGeometry.values()].flatMap(geometry =>
        geometry.kind === "point" && geometry.name === name ? [[geometry.x, geometry.y]] : []);
      const xs = purpose === "authoring" ? [5,30,55] : [5,30];
      expect(coords("Nearest")).toEqual(xs.map(x => [x + 100*depth + 1, depth]));
      expect(coords("Defining")).toEqual(xs.map(x => [x+2,0]));
      expect(coords("FileAbsolute")).toEqual([[800,80]]);
      expect(coords("Qualified")).toEqual([depth === 0 ? [800,80] : [899+depth,depth]]);
      expect(coords("PublicRead")).toEqual([[6,0]]);
    }
  } finally { await rust.dispose(); }
});

it.each(["extract", "copy"] as const)("namespace transition: same-name %s points bind from the defining root", async kind => {
  const original = kind === "extract" ? sameNameInterval("Guide", "::") : mirrorShadow("Mirror", "::Mirror.Bottom");
  const fixture = { ...original, library: original.library.replaceAll("group ", "namespace ") };
  const { compiled, runtime, libraryId, graph } = await compileScopeBaseline(fixture, "formal-output", true);
  expect(graph.valid, JSON.stringify(graph.diagnostics)).toBe(true);
  expect(runtime.analysisFor(libraryId)?.diagnostics).toEqual([]);
  expect(compiled.diagnostics).toEqual([]);
  if (!compiled.document) throw Error("Expected complete document");
  const { elements, evaluationLimitIndex } = compiled.document;
  const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex });
  const prepared = prepareRustEvaluation(elements, options);
  expect(prepared.rustEligible).toBe(true);
  const binary = inject("rustStdioParityBinaryPath");
  if (typeof binary !== "string") throw Error("Missing native binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    for (const result of [evaluateElements(elements, options), await evaluatePreparedRust(prepared, rust.evaluateInput)]) {
      expect(result.errors).toEqual([]);
      const position = (name: string) => [...result.computedGeometry.values()].flatMap(geometry =>
        geometry.kind === "point" && geometry.name === name ? [[geometry.x, geometry.y]] : []);
      expect(position("Start")).toEqual(kind === "extract" ? [[7,0],[32,0]] : [[1,3],[26,3]]);
      expect(position("End")).toEqual(kind === "extract" ? [[13,0],[38,0]] : [[1,8],[26,8]]);
    }
  } finally { await rust.dispose(); }
  const shadowed = { ...fixture, library: fixture.library.replaceAll(kind === "extract" ? "::Guide::" : "::Mirror.", kind === "extract" ? "Guide::" : "Mirror.") };
  expect((await compileScopeBaseline(shadowed, "formal-output", true)).compiled.document).toBeNull();
});

it.each(["::PrivateFile", "::Edge", "module::Anchor", "::G1::Missing"])("namespace transition rejects invalid operand %s", async operand => {
  const fixture = scopeBaseline(4, operand);
  fixture.library = fixture.library.replaceAll("group G", "namespace G").replace("export { Public: module::Anchor }", "export { Public: ::Anchor }")
    .replace("point Anchor = coordinate(x: 400, y: 40)", "point PrivateFile = coordinate(x: 400, y: 40)");
  fixture.root = fixture.root.replaceAll("group G", "namespace G");
  const { compiled, runtime, libraryId } = await compileScopeBaseline(fixture, "authoring", true);
  expect(compiled.document).toBeNull();
  expect(runtime.analysisFor(libraryId)?.diagnostics.some(d => d.severity === "error")).toBe(true);
  if (operand === "module::Anchor") expect(runtime.analysisFor(libraryId)?.diagnostics).toEqual(expect.arrayContaining([expect.objectContaining({code:"namespace-module-root-retired"})]));
});

it("namespace transition: nested number declarations, exported point, conditional scope and distinct callers", async () => {
  const fixture = {
    library: [
      "nui 1", "const A: number = 700", "export module Piece(X: number) {",
      "const A: number = X", "namespace Outer {", "const A: number = X + 2",
      "namespace Inner {", "const A: number = X + 4",
      "point Near = coordinate(x: A, y: 1)",
      "point Def = coordinate(x: ::A, y: 2)",
      "point Qual = coordinate(x: ::Outer::A, y: 3)",
      "}", "}", "export { Public: ::Outer::Inner::Def }", "}"
    ].join("\n"),
    root: [
      "nui 1", 'import "./piece.nui" as lib', "const A: number = 800",
      "namespace File {", "const A: number = 900", "namespace Inner {",
      "point FileNear = coordinate(x: A, y: 0)", "point FileAbs = coordinate(x: ::A, y: 0)",
      "}", "}", "if (true) {", "namespace Inside {",
      "instance First = lib::Piece(X: 5)", "instance Second = lib::Piece(X: 30)",
      "point Received = offset(from: First.Public, dx: 1, dy: 0)", "}", "}"
    ].join("\n")
  };
  const { compiled, runtime, libraryId, graph } = await compileScopeBaseline(fixture, "formal-output", true);
  expect(graph.valid, JSON.stringify(graph.diagnostics)).toBe(true);
  expect(runtime.analysisFor(libraryId)?.diagnostics).toEqual([]);
  expect(compiled.diagnostics).toEqual([]);
  if (!compiled.document) throw Error("Expected complete document");
  const { elements, evaluationLimitIndex } = compiled.document;
  expect(elements.filter(element => element.type === "group")).toHaveLength(0); // no namespace drawing containers
  const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex });
  const prepared = prepareRustEvaluation(elements, options);
  expect(prepared.rustEligible).toBe(true);
  const binary = inject("rustStdioParityBinaryPath");
  if (typeof binary !== "string") throw Error("Missing native binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    for (const result of [evaluateElements(elements, options), await evaluatePreparedRust(prepared, rust.evaluateInput)]) {
      expect(result.errors).toEqual([]);
      expect(result.geometryValueErrors ?? []).toEqual([]);
      const position = (name: string) => [...result.computedGeometry.values()].flatMap(geometry =>
        geometry.kind === "point" && geometry.name === name ? [[geometry.x, geometry.y]] : []);
      expect(position("Near")).toEqual([[9,1],[34,1]]);
      expect(position("Def")).toEqual([[5,2],[30,2]]);
      expect(position("Qual")).toEqual([[7,3],[32,3]]);
      expect(position("FileNear")).toEqual([[900,0]]);
      expect(position("FileAbs")).toEqual([[800,0]]);
      expect(position("Received")).toEqual([[6,2]]);
    }
  } finally { await rust.dispose(); }
});

it("namespace transition: namespace-only reorganization preserves drawing count and exact geometry, stale names reject", async () => {
  const library = "nui 1\nexport module Piece() {\npoint P = coordinate(x: 1, y: 2)\nexport { P }\n}";
  const flat = [
    "nui 1", 'import "./piece.nui" as lib', "point Start = coordinate(x: 2, y: 3)",
    "point End = offset(from: Start, dx: 5, dy: 1)", "line Edge = segment(start: Start, end: End)",
    "point Read = offset(from: End, dx: 0, dy: 2)"
  ];
  const nested = (scope: string, reference: string) => [
    ...flat.slice(0,2), "namespace Outer {", "namespace " + scope + " {", ...flat.slice(2,5),
    "}", "}", "point Read = offset(from: " + reference + ", dx: 0, dy: 2)"
  ];
  const sources = [flat, nested("Inner", "::Outer::Inner::End"), nested("Renamed", "::Outer::Renamed::End")];
  const binary = inject("rustStdioParityBinaryPath");
  if (typeof binary !== "string") throw Error("Missing native binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    for (const lines of sources) {
      const { compiled } = await compileScopeBaseline({ library, root:lines.join("\n") }, "formal-output", true);
      expect(compiled.diagnostics).toEqual([]);
      if (!compiled.document) throw Error("missing document");
      const {elements,evaluationLimitIndex} = compiled.document;
      expect(elements).toHaveLength(4);
      const options = buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex});
      const prepared = prepareRustEvaluation(elements, options);
      expect(prepared.rustEligible).toBe(true);
      for (const result of [evaluateElements(elements,options),await evaluatePreparedRust(prepared,rust.evaluateInput)]) {
        expect(result.errors).toEqual([]);
        expect([...result.computedGeometry.values()].filter(g=>g.kind==="point").map(g=>[g.name,g.x,g.y])).toEqual([
          ["Start",2,3],["End",7,4],["Read",7,6]
        ]);
      }
    }
  } finally { await rust.dispose(); }
  for (const reference of ["::Outer::Inner::End", "::Outer::Renamed", "::Outer::End"]) {
    const { compiled } = await compileScopeBaseline({library,root:nested("Renamed",reference).join("\n")}, "formal-output", true);
    if (!compiled.document) {
      expect(compiled.diagnostics.some(d => d.severity === "error"), reference).toBe(true);
      continue;
    }
    // Ordinary root geometry may preserve a partial document, but the
    // evaluator must never silently substitute a same-spelled declaration.
    const {elements,evaluationLimitIndex} = compiled.document;
    const result = evaluateElements(elements, buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex}));
    const reader = elements.find(e=>e.name==="Read")!;
    expect(result.computedGeometry.has(reader.id), reference).toBe(false);
    expect(result.errors.length, reference).toBeGreaterThan(0);
  }
});

it("namespace transition: pure scope does not interrupt iteration and conditional runtime owners", async () => {
  const library = "nui 1\nexport module Piece() {\npoint P = coordinate(x: 1, y: 2)\nexport { P }\n}";
  const root = [
    "nui 1", 'import "./piece.nui" as lib',
    "for i in range(min: 0, max: 2, step: 1) {",
    "namespace N {", "const X: number = i * 10",
    "if (i > 0) {", "namespace Deep {",
    "point Iter = coordinate(x: X, y: i)", "}", "}", "}", "}"
  ].join("\n");
  const {compiled} = await compileScopeBaseline({root,library}, "authoring", true);
  expect(compiled.diagnostics).toEqual([]);
  if (!compiled.document) throw Error("missing document");
  const {elements,evaluationLimitIndex} = compiled.document;
  const loop = elements.find(e=>e.type==="forGroup")!;
  const guard = elements.find(e=>e.type==="conditionalGroup")!;
  const point = elements.find(e=>e.name==="Iter")!;
  expect(guard.parentGroupId).toBe(loop.id);
  expect(point.parentGroupId).toBe(guard.id);
  const binary = inject("rustStdioParityBinaryPath");
  if (typeof binary !== "string") throw Error("Missing native binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  const options = buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex});
  const prepared = prepareRustEvaluation(elements,options);
  expect(prepared.rustEligible).toBe(true);
  try {
    for (const result of [evaluateElements(elements,options), await evaluatePreparedRust(prepared,rust.evaluateInput)]) {
      expect(result.errors).toEqual([]);
      expect([...result.computedGeometry.values()].filter(g=>g.kind==="point").map(g=>[g.x,g.y])).toEqual([[10,1],[20,2]]);
    }
  } finally { await rust.dispose(); }
});

it.each([0, 1, 5])("namespace transition: legacy mirrorCopy Group includes descendants through depth %i", async depth => {
  const library = "nui 1\nexport module Piece() {\npoint P = coordinate(x: 1, y: 2)\nexport { P }\n}";
  const root = [
    "nui 1", 'import "./piece.nui" as lib', "namespace G {",
    ...Array.from({length:depth},(_,i)=>"namespace N"+i+" {"),
    "point P = coordinate(x: 1, y: 2)", "line L = segment(start: P, end: (2, 2))",
    ...Array.from({length:depth},()=>"}"), "}",
    "line C = mirrorCopy(axis1: (0,0), axis2: (0,10), baseLines: [G])"
  ].join("\n");
  const {compiled,runtime,rootId} = await compileScopeBaseline({root,library}, "authoring", true);
  expect(runtime.analysisFor(rootId)?.diagnostics).toEqual([]);
  expect(compiled.diagnostics).toEqual([]);
  if (!compiled.document) throw Error("missing document");
  const {elements,evaluationLimitIndex} = compiled.document;
  const options = buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex});
  const prepared = prepareRustEvaluation(elements,options);
  expect(prepared.rustEligible).toBe(true);
  const binary = inject("rustStdioParityBinaryPath");
  if (typeof binary !== "string") throw Error("Missing native binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    for (const result of [evaluateElements(elements,options), await evaluatePreparedRust(prepared,rust.evaluateInput)]) {
      expect(result.errors).toEqual([]);
      const owner = elements.find(e=>e.name==="C")!;
      const original = elements.find(e=>e.name==="L")!;
      expect(result.computedGeometry.get(original.id)).toMatchObject({kind:"line",start:{x:1,y:2},end:{x:2,y:2}});
      expect(result.mirrorCopyPreviews?.get(owner.id)?.groups).toMatchObject([{
        sourceElementId:original.id, segments:[{start:{x:-1,y:2},end:{x:-2,y:2}}]
      }]);
    }
  } finally { await rust.dispose(); }
});

it.each(["absent", "line", "point"] as const)("namespace transition: transformCopy classifies ::A by Module owner, file declaration %s", async fileKind => {
  const moduleLine = fileKind === "point";
  const library = [
    "nui 1", ...(fileKind === "point" ? ["point A = coordinate(x: 99, y: 2)"] :
      fileKind === "line" ? ["line A = segment(start: (8, 9), end: (10, 11))"] : []),
    "export module Piece() {",
    moduleLine ? "line A = segment(start: (1,1), end: (2,2))" : "point A = coordinate(x: 1, y: 2)",
    "namespace N {", "point A = coordinate(x: 11, y: 12)",
    "transformCopy C(startPoint: (0,0), endPoint: (0,0), parts: [Q: ::A], mirrorX: true)",
    `point R = offset(from: C.Q${moduleLine ? "#end" : ""}, dx: 0, dy: 0)`, "}", "}"
  ].join("\n");
  const root = `nui 1
import "./piece.nui" as lib
instance One = lib::Piece()
instance Two = lib::Piece()`;
  const {compiled,graph,runtime,libraryId} = await compileScopeBaseline({root,library}, "authoring", true);
  expect(graph.valid).toBe(true);
  expect(runtime.analysisFor(libraryId)?.diagnostics).toEqual([]);
  const generated = graph.nodes.get(libraryId)!.artifact.parsed.statements.find(s=>s.name==="Q");
  expect(generated).toMatchObject({kind:"element",type:moduleLine?"materializedPath":"materializedPoint"});
  expect(compiled.diagnostics).toEqual([]);
  if (!compiled.document) throw Error("missing document");
  const {elements,evaluationLimitIndex} = compiled.document;
  const options = buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex});
  const prepared = prepareRustEvaluation(elements,options);
  const binary = inject("rustStdioParityBinaryPath");
  if (typeof binary !== "string") throw Error("Missing native binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  expect(prepared.rustEligible).toBe(true);
  try {
    for(const result of [evaluateElements(elements,options),await evaluatePreparedRust(prepared,rust.evaluateInput)]) {
      expect(result.errors).toEqual([]);
      expect([...result.computedGeometry.values()].filter(g=>g.kind==="point"&&g.name==="R").map(g=>[g.x,g.y])).toEqual(
        moduleLine ? [[-2,2],[-2,2]] : [[-1,2],[-1,2]]
      );
    }
  } finally { await rust.dispose(); }
});

it.each(["root", "module", "instance", "callee", "rootScalar", "moduleScalar", "export"] as const)("namespace transition: all lexical declaration/receiver segments have exact occurrence identity (%s)", async kind => {
  const library = `nui 1
export module Piece() {
point P = coordinate(x: 1, y: 2)
export { P }
}`;
  const nested = ["namespace Outer {", "namespace Inner {", "point P = coordinate(x: 1, y: 2)", "}", "}"];
  const lines = kind==="root" ? [...nested, "point R = offset(from: ::Outer::Inner::P, dx: 0, dy: 0)"]
    : kind==="module" ? ["module M() {",...nested,"point R = offset(from: ::Outer::Inner::P, dx: 0, dy: 0)","}","instance I = M()"]
    : kind==="instance" ? [
      "module M() {","point P = coordinate(x: 1, y: 2)","export { P }","}",
      "namespace Outer {","namespace Inner {","instance I = M()","}","}",
      "point R = offset(from: ::Outer::Inner::I.P, dx: 0, dy: 0)"
    ] : kind==="callee" ? ["namespace Outer {","namespace Inner {","module M() {","point P = coordinate(x: 1, y: 2)","export { P }","}","}","}",
      "instance I = ::Outer::Inner::M()", "point R = offset(from: I.P, dx: 0, dy: 0)"] :
      kind==="rootScalar" || kind==="moduleScalar" ? [
        ...(kind==="moduleScalar"?["module M() {"]:[]),
        "namespace Outer {","namespace Inner {","const A: number = 3","}","}",
        "point R = coordinate(x: ::Outer::Inner::A, y: 0)",
        ...(kind==="moduleScalar"?["}", "instance I = M()"]:[])
      ] : ["module M() {",...nested,"export { Public: ::Outer::Inner::P }","}","instance I = M()"];
  const root = ["nui 1", ...lines].join("\n");
  const {compiled,graph,rootId} = await compileScopeBaseline({root,library}, "authoring", true);
  expect(compiled.diagnostics).toEqual([]);
  if (!compiled.document) throw Error("missing document");
  const occurrences = createDslSemanticOccurrenceIndex(compiled).occurrences;
  const namespace = graph.nodes.get(rootId)!.artifact.sourceLexicalNamespace;
  for (const name of ["Outer","Inner"]) {
    const declaration = namespace.allDeclarations.find(d=>d.name===name)!;
    const declarationFrom = root.indexOf("namespace "+name) + "namespace ".length;
    const referenceFrom = root.lastIndexOf(name+"::");
    const identity = {kind:"source",statementId:declaration.statementId};
    expect(occurrences.filter(o=>o.from===declarationFrom&&o.to===declarationFrom+name.length)).toEqual([
      {kind:"declaration",from:declarationFrom,to:declarationFrom+name.length,identity}
    ]);
    expect(occurrences.filter(o=>o.from===referenceFrom&&o.to===referenceFrom+name.length)).toEqual([
      {kind:"reference",from:referenceFrom,to:referenceFrom+name.length,identity}
    ]);
  }
});

it.each([{scope:"namespace",phase:true},{scope:"group",phase:true},{scope:"group",phase:undefined}] as const)("namespace transition: record-only lexical scopes have concrete binding control ($scope, phase=$phase)", async ({scope,phase}) => {
  const library=[
    "nui 1","record Box(x: number)","export module Piece(X: number) {",
    scope+" Outer {", scope+" Inner {", "const B: Box = Box(x: X)", "}", "}",
    `point Q = coordinate(x: ${phase?"::":""}Outer::Inner::B.x, y: 0)`, "export { Q }","}"
  ].join("\n");
  const root='nui 1\nimport "./piece.nui" as lib\ninstance One = lib::Piece(X:5)\ninstance Two = lib::Piece(X:30)\npoint Use = offset(from: One.Q, dx: 1,dy:2)';
  const {compiled,runtime,libraryId} = await compileScopeBaseline({root,library}, "authoring", phase);
  expect(runtime.analysisFor(libraryId)?.diagnostics).toEqual([]);
  expect(compiled.diagnostics).toEqual([]);
  if (!compiled.document) throw Error("missing document");
  const {elements,evaluationLimitIndex} = compiled.document;
  const options = buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex});
  const prepared = prepareRustEvaluation(elements,options);
  expect(prepared.rustEligible).toBe(true);
  const binary = inject("rustStdioParityBinaryPath");
  if (typeof binary !== "string") throw Error("Missing native binary");
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  try {
    for (const result of [evaluateElements(elements,options),await evaluatePreparedRust(prepared,rust.evaluateInput)]) {
      expect(result.errors).toEqual([]);
      const point=(name:string)=>[...result.computedGeometry.values()].filter(g=>g.kind==="point"&&g.name===name).map(g=>[g.x,g.y]);
      expect(point("Q")).toEqual([[5,0],[30,0]]);
      expect(point("Use")).toEqual([[6,2]]);
    }
  } finally {await rust.dispose();}
});

it("namespace transition: source-only record scopes inherit the concrete conditional owner", async () => {
  const library=[
    "nui 1","record Box(x: number)","export module Piece(X: number) {",
    "if (X > 0) {","namespace Outer {", "namespace Inner {", "const B: Box = Box(x: X)", "}", "}",
    "point Q = coordinate(x: Outer::Inner::B.x, y: 0)","}","}"
  ].join("\n");
  const root='nui 1\nimport "./piece.nui" as lib\ninstance One = lib::Piece(X:5)\ninstance Off = lib::Piece(X:0)\ninstance Two = lib::Piece(X:30)';
  const {compiled,runtime,libraryId} = await compileScopeBaseline({root,library}, "authoring", true);
  expect(runtime.analysisFor(libraryId)?.diagnostics).toEqual([]);
  expect(compiled.diagnostics).toEqual([]);
  if (!compiled.document) throw Error("missing document");
  const {elements,evaluationLimitIndex}=compiled.document;
  const options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex});
  const prepared=prepareRustEvaluation(elements,options);
  expect(prepared.rustEligible).toBe(true);
  const binary=inject("rustStdioParityBinaryPath");
  if(typeof binary!=="string") throw Error("Missing native binary");
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  try {
    for(const result of [evaluateElements(elements,options),await evaluatePreparedRust(prepared,rust.evaluateInput)]) {
      expect(result.errors).toEqual([]);
      expect([...result.computedGeometry.values()].filter(g=>g.kind==="point"&&g.name==="Q").map(g=>[g.x,g.y])).toEqual([[5,0],[30,0]]);
    }
  } finally {await rust.dispose();}
});

it("namespace transition: record-only scopes under an iteration retain its per-occurrence scalar values", async () => {
  const library=[
    "nui 1","record Box(x: number)","export module Piece(X: number) {",
    "for i in range(min: 0, max: 1, step: 1) {","namespace N {", "const B: Box = Box(x: X + i)", "}",
    "point Q = coordinate(x: N::B.x, y: i)","}","}"
  ].join("\n");
  const root='nui 1\nimport "./piece.nui" as lib\ninstance One = lib::Piece(X:5)\ninstance Two = lib::Piece(X:30)';
  const {compiled,runtime,libraryId}=await compileScopeBaseline({root,library}, "authoring",true);
  expect(runtime.analysisFor(libraryId)?.diagnostics).toEqual([]);
  expect(compiled.diagnostics).toEqual([]);
  if(!compiled.document) throw Error("missing document");
  const {elements,evaluationLimitIndex}=compiled.document;
  const options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex});
  const prepared=prepareRustEvaluation(elements,options);
  expect(prepared.rustEligible).toBe(true);
  const binary=inject("rustStdioParityBinaryPath");
  if(typeof binary!=="string") throw Error("Missing native binary");
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  try {
    for(const result of [evaluateElements(elements,options),await evaluatePreparedRust(prepared,rust.evaluateInput)]) {
      expect(result.errors).toEqual([]);
      expect([...result.computedGeometry.values()].filter(g=>g.kind==="point").map(g=>[g.name,g.x,g.y])).toEqual([["[i=0] Q",5,0],["[i=1] Q",6,1],["[i=0] Q",30,0],["[i=1] Q",31,1]]);
    }
  } finally {await rust.dispose();}
});
