import { expect, it } from "vitest";
import { compileDslDocument, createModuleRuntimeContext } from "../index";
import {
  analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, documentIdFromHost,
  moduleDeclarationContributor, savedSourceFingerprintFromHost,
} from "../workspace-entry";

const library = `nui 1
export fabric Cotton(
  weftDeg:0, weftStiffness:40, warpStiffness:60, shearStiffness:25,
  bend:0.00003, densityKgM2:0.3, roughness:0.8,
)
export module Pocket(size:number) {
  line Base = segment(start:(0,0),end:(size,0))
  arc Rim = arc(center:(size/2,0),radius:size/2,start:0,end:180)
  panel Local(outline:[A: Base, B: Rim])
  export { cut: Local }
}`;

const source = `nui 1
import "./cloth.nui" as cloth
instance small = cloth::Pocket(size:10)
instance large = cloth::Pocket(size:20)
assembly Sample(fabric:cloth::Cotton, front:P) {
  piece P(panel:small.cut)
  piece Q(panel:large.cut)
  sew Base(a:[P.A], b:[Q.A], ease:@stretchShorter)
  sew Rim(a:[P.B], b:[Q.B], ease:@stretchShorter)
  chamber Body(parts:[P,Q], pressurePa:120)
}`;

async function compile(normalizedSource: string, dependency: string) {
  const documentId = documentIdFromHost("main.nui");
  const graph = await buildMultiDocumentImportGraph({
    root: { normalizedSource, documentId, sourceRevision: 1, kind: "root-current" },
    rootPurpose: "formal-output", declarationContributors: [moduleDeclarationContributor],
    loader: {
      async loadSavedDependency(_, path) {
        return { status: "loaded", snapshot: {
          kind: "dependency-saved", documentId: documentIdFromHost(path),
          normalizedSource: dependency, savedSourceFingerprint: savedSourceFingerprintFromHost(dependency),
        } };
      },
    },
  });
  const artifact = graph.nodes.get(documentId)!.artifact;
  return compileDslDocument(normalizedSource, {
    preparsed: artifact.parsed, assignedStatementIds: artifact.statementIdByStatementIndex,
    sourceRevision: 1, moduleRuntimeContext: createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph)),
  });
}

it("#3325 retains the defining document, exact instance and current saved fabric", async () => {
  for (const stiffness of ["40", "57"]) {
    const result = await compile(source, library.replace("Stiffness:40", "Stiffness:" + stiffness));
    expect(result.diagnostics).toEqual([]);
    const [a, b] = result.sewingAssemblies![0].pieces;
    expect(a.panel.instanceId).toBeTruthy();
    expect(a.panel.instanceId).not.toBe(b.panel.instanceId);
    expect(a.panel.statementId).toBe(b.panel.statementId);
    expect(a.panel.declaration.members.map(m => m.value)).toEqual(["Base", "Rim"]);
    expect(a.fabric.documentId).toBe("./cloth.nui");
    expect(a.panel.documentId).toBe(a.fabric.documentId);
    expect(a.fabric.declaration.attrs.find(field => field.key === "weftStiffness")?.value).toBe(stiffness);
  }
});

it.each([
  [source.replace("small.cut", "small.Local"), library],
  [source, library.replace("export fabric", "fabric")],
  [source.replace("cloth::Cotton", "cloth::Pocket"), library],
])("#3325 rejects private and wrong-family targets %#", async (root, dependency) => {
  const compiled = await compile(root, dependency);
  expect(compiled.document).toBeNull();
  expect(compiled.diagnostics.map(d => d.code)).toContain("invalid-sewing-reference");
});

it("#3325 rejects invalid assemblies in saved dependencies even when their fabric is valid", async () => {
  const result = await compile(source, library + "\nassembly Broken(fabric:Cotton, front:Missing) {\n}");
  expect(result.document).toBeNull();
  expect(result.diagnostics.some(d => d.severity === "error")).toBe(true);
});

it("#3325 keeps a dependency's valid assembly private", async () => {
  const result = await compile(source, library + `
instance a = Pocket(size:10)
assembly LocalOnly(fabric:Cotton, front:P) {
  piece P(panel:a.cut)
  piece Q(panel:a.cut)
  sew Edge(a:[P.A, P.B], b:[Q.A, Q.B])
  chamber Body(parts:[P,Q], pressurePa:80)
}`);
  expect(result.diagnostics).toEqual([]);
  expect(result.sewingAssemblies?.map(plan => plan.source.name)).toEqual(["Sample"]);
});
