import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { compileDslDocument, createModuleRuntimeContext } from "@nuinuicad/nui-language";
import { analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, documentIdFromHost, moduleDeclarationContributor, savedSourceFingerprintFromHost } from "@nuinuicad/nui-language/workspace";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { createRustStdioParityClient, fixtureFromSource, optionsFor } from "./evaluationParitySupport";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const body = (expression: string) => [
  "point Start=coordinate(x:0,y:0)",
  "point End=coordinate(x:2,y:0)",
  "const Optional:number?=2",
  "for i in range(min:0,max:4,step:1){",
  " point Mark=coordinate(x:i,y:i+10)",
  " point Alt=coordinate(x:i,y:20-i)",
  "}",
  `point Result=coordinate(x:100,y:${expression})`
];
const wrap = (scope: string, lines: string[]) => ["nui 1", ...(scope==="Root"?lines:[
  scope==="Example"?"example {":"module M(){", ...lines, "}", ...(scope==="Module"?["instance One=M()"]:[])
])].join("\n");

describe("#3145 geometry measurements in authored geometry ordinals", () => {
  let rust: ReturnType<typeof createRustStdioParityClient>;
  beforeAll(() => {
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !binary) throw new Error("missing immutable Rust stdio");
    rust = createRustStdioParityClient(repoRoot, {prebuiltBinaryPath: binary});
  }, 120000);
  afterAll(() => rust?.dispose());

  for (const scope of ["Root","Example","Module"]) for (const [expression, expected] of [
    ["Mark[distance(Start, Start)+2]#y", 12],
    ["Mark[distance(Start, End)]#y", 12],
    ["Mark[distance(Start, Start)+Mark[2]#x]#y", 12],
    ["Mark[distance(Start, Start)+Mark[2]#input#x]#y", 12],
    ["Mark[distance(Start, End)]#input#y", 12],
    ["Alt[distance(End, Start)]#y", 18],
    ["Mark[distance(Start,End)+distance(Start,End)]#y", 14],
    ["Mark[if (true) {distance(Start,End)} else {9}]#y", 12],
    ["Mark[match Optional {none=>0 some N=>distance(Start,End)+N-2}]#y", 12],
    ["Mark[match Optional {none=>0 some N=>distance(Mark[N],Alt[N])-4}]#y", 12],
    ["Mark[2]#y", 12],
  ] as const) {
    it(`${scope}: ${expression}`, async () => {
      const f=fixtureFromSource(wrap(scope, body(expression)),true,true), options=optionsFor(f);
      expect(f.compiled!.doc.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
      for (const output of [evaluateElementsReferencePayload(f.elements,options), await rust.evaluate(f.elements,options)]) {
        expect(output.errors).toEqual([]);
        expect(output.computedGeometry.flatMap(row=>row.kind==="point"&&row.x===100?[row.y]:[])).toEqual([expected]);
      }
    }, 60000);
  }
  for (const scope of ["Root", "Example", "Module"]) {
    for (const index of ["distance(Start,End)-3", "distance(Start,End)+0.5", "distance(Start,End)+9"]) {
      it(`${scope}: rejects invalid calculated ordinal ${index}`, async () => {
        const f = fixtureFromSource(wrap(scope, body(`Mark[${index}]#y`)), true, true);
        const options = optionsFor(f);
        for (const output of [evaluateElementsReferencePayload(f.elements,options), await rust.evaluate(f.elements,options)]) {
          expect(output.errors.length).toBeGreaterThan(0);
          expect(output.computedGeometry.filter(row=>row.kind==="point"&&row.x===100)).toEqual([]);
        }
      }, 60000);
    }
    it(`${scope}: wrong scalar and geometry argument types reject`, () => {
      for (const index of ["true", "distance(Start,Optional)", "distance(Start,Missing)"]) {
        expect(()=>fixtureFromSource(wrap(scope,body(`Mark[${index}]#y`)),true,true)).toThrow(/failed to compile/);
      }
    });
  }
  it("saved Module uses its own measurement with separate instances", async () => {
    const definition = ["nui 1", "export module M(N:number){",
      ...body("Mark[distance(Start,End)]#input#y").map(row=>row.replace("x:2,y:0","x:N,y:0")),
      "}"].join("\n");
    const source = ["nui 1",'import "./provider.nui" as lib',"instance One=lib::M(N:1)","instance Two=lib::M(N:3)"].join("\n");
    const root = {kind:"root-current" as const,sourceRevision:1,normalizedSource:source,documentId:documentIdFromHost("file:///3145/root.nui")};
    const graph = await buildMultiDocumentImportGraph({root,stagedAuthoredEndpoint:true,declarationContributors:[moduleDeclarationContributor],
      loader:{loadSavedDependency:async(_importer,request)=>request==="./provider.nui"?{status:"loaded",snapshot:{kind:"dependency-saved",documentId:documentIdFromHost("file:///3145/provider.nui"),savedSourceFingerprint:savedSourceFingerprintFromHost("3145-provider"),normalizedSource:definition}}:{status:"failed",reason:"missing"}}});
    const artifact=graph.nodes.get(root.documentId)!.artifact;
    const context=createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}));
    expect(context.valid).toBe(true);
    const compiled=compileDslDocument(source,{preparsed:artifact.parsed,assignedStatementIds:artifact.statementIdByStatementIndex,sourceRevision:root.sourceRevision,moduleRuntimeContext:context,namespaceTransition:true,stagedRootScalarReferenceRoles:true});
    expect(compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
    const elements=compiled.document!.elements, options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document!.evaluationLimitIndex});
    for (const output of [evaluateElementsReferencePayload(elements,options),await rust.evaluate(elements,options)]) {
      expect(output.errors).toEqual([]);
      expect(output.computedGeometry.flatMap(row=>row.kind==="point"&&row.x===100?[row.y]:[])).toEqual([11,13]);
    }
  },60000);
});
