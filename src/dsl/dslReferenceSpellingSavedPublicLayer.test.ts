import { expect, it } from "vitest";
import { compileDslDocument, createModuleRuntimeContext, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";
import {
  analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, documentIdFromHost,
  moduleDeclarationContributor, savedSourceFingerprintFromHost
} from "@nuinuicad/nui-language/workspace";

const rootId = documentIdFromHost("file:///spell-layer/root.nui");
const libId = documentIdFromHost("file:///spell-layer/lib.nui");
const otherId = documentIdFromHost("file:///spell-layer/other.nui");
const library = (length: number) => [
  "nui 1", "export module Piece() {", "  layer Seam", "  layer Hidden",
  `  line Stitch in Seam = segment(start:(0,0), end:(${length},0))`,
  "  export { layer Public: layer Seam }", "}"
].join("\n");
const fixture = (path: string, target: "svg" | "print" | "visibility") => [
  "nui 1", 'import "./lib.nui" as lib', 'import "./other.nui" as other',
  "namespace Placed {", "  instance A = lib::Piece()", "  instance B = other::Piece()", "}",
  ...(target==="visibility"?[`layer ${path}.Public(visible:false)`]:[]), "group Placement=Placed::*", "layout Sheet {", "  place Placement(at:(0,0))", "}",
  `svg Preview(layout:Sheet,layers:[${target === "svg" ? path : "Placed::A"}.Public, Placed::B.Public],margin:0)`,
  `print Pages(layout:Sheet,layers:[${target === "print" ? path : "Placed::A"}.Public, Placed::B.Public],paper:a4,orientation:portrait,overlap:10)`
].join("\n");

const compile = async (normalizedSource: string, missing = false) => {
  const source = { normalizedSource, sourceRevision: 1 };
  const graph = await buildMultiDocumentImportGraph({
    root: { ...source, kind: "root-current", documentId: rootId },
    rootStatementIdByStatementIndex: new Map(Array.from({ length: 13 }, (_, index) => [index, `root-layer:${index}`])),
    savedDependencyStatementIdsForDocument: () => new Map(Array.from({ length: 7 }, (_, index) => [index, `saved-layer:${index}`])),
    declarationContributors: [moduleDeclarationContributor],
    loader: {
      async loadSavedDependency(_importer, path) {
        if (path === "./lib.nui" && missing) return { status: "failed", reason: "missing" };
        const other = path === "./other.nui";
        return { status: "loaded", snapshot: { kind: "dependency-saved", documentId: other ? otherId : libId,
          normalizedSource: library(other ? 90 : 7), savedSourceFingerprint: savedSourceFingerprintFromHost(other ? "other-v1" : "lib-v1") } };
      }
    }
  });
  const root = graph.nodes.get(rootId)!.artifact;
  const runtime = createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph));
  const compiled = compileDslDocument(normalizedSource, {
    preparsed: root.parsed, assignedStatementIds: root.statementIdByStatementIndex, sourceRevision: 1, moduleRuntimeContext: runtime
  });
  return { compiled, source, runtime, query: (caret: number) => queryDslReferenceSpellingEdits(source, compiled, caret) };
};

it.each(["svg", "print"] as const)("keeps the exact saved public Layer for %s", async (target) => {
  for (const [path, direction, replacement] of [
    ["Placed::A", "expand", "::Placed::A"], ["::Placed::A", "shorten", "Placed::A"]
  ] as const) {
    const input = fixture(path, target);
    const start = target === "svg" ? "svg Preview" : "print Pages";
    const from = input.indexOf(path, input.indexOf(start));
    const { compiled, source, query, runtime } = await compile(input);
    expect(runtime.valid).toBe(true);
    expect(runtime.qualifiesRuntimePaths).toBe(true);
    const edit = query(from + 2)[direction];
    expect(edit).toEqual({ from, to: from + path.length, expectedText: path, newText: replacement });
    expect(query(from + path.length + 3)).toEqual({});
    const changed = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
    expect(changed).toBe(fixture(replacement, target));
    const after = await compile(changed);
    const projection = (candidate: typeof compiled) => {
      expect(candidate.diagnostics).toEqual([]);
      const output = target === "print" ? candidate.document?.printOutputs[0] : candidate.document?.svgOutputs[0];
      expect(output?.layers.map(layer => layer.publicLayer?.documentId)).toEqual([libId, otherId]);
      expect(output?.layers.map(layer => layer.publicLayer?.layerStatementId)).toEqual(["saved-layer:2", "saved-layer:2"]);
      expect(candidate.document?.sourcePublicLayerVisibilityConfigurations).toBeUndefined();
      return output?.layers.map(layer=>[layer.identity,layer.publicLayer]);
    };
    expect(projection(after.compiled)).toEqual(projection(compiled));
    expect(after.runtime.graph.dependencyFingerprints).toEqual(runtime.graph.dependencyFingerprints);
    expect(queryDslReferenceSpellingEdits(source, { ...compiled, moduleRuntimeContext: after.runtime }, from + 2)).toEqual({});
    expect((await compile(input, true)).query(from + 2)).toEqual({});
  }
});


it("does not offer a spelling edit on retired public Layer visibility",async()=>{
  const text=fixture("Placed::A","visibility");
  const {compiled,query}=await compile(text);
  expect(compiled.diagnostics.map(d=>d.code)).toContain("retired-activity-layerConfiguration-visible");
  expect(query(text.indexOf("Placed::A.Public(visible")+1)).toEqual({});
});
