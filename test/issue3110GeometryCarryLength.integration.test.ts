import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { fixtureFromSource, optionsFor, createRustStdioParityClient } from "./evaluationParitySupport";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { compileDslDocument, createModuleRuntimeContext } from "@nuinuicad/nui-language";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, documentIdFromHost, moduleDeclarationContributor, savedSourceFingerprintFromHost } from "@nuinuicad/nui-language/workspace";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
const withScope = (scope: "Root" | "Example" | "Module", lines: readonly string[]) => [
  "nui 1", ...(scope === "Root" ? lines : [scope === "Example" ? "example {" : "module Scan(){", ...lines, "}", ...(scope === "Module" ? ["instance One=Scan()"] : [])])
].join("\n");
const lengthProgram = (member: string, direct = true, emptyLoop = false) => [
  "const initial:point[]=[(1,2)]", ...(emptyLoop ? ["const ticks:number[]=[]"] : []),
  `for i in ${emptyLoop ? "ticks" : "range(min:0,max:1,step:1)"} carry items:point[]=initial {`,
  `const local:point[]=${member}`, "next items=local", "}",
  ...(direct ? [] : ["const len:number=items.length"]),
  `point Marker=coordinate(x:${direct ? "items.length" : "len"},y:0)`
];
describe("#3110 geometry collection carry length from canonical snapshot", () => {
  let rust: ReturnType<typeof createRustStdioParityClient>;
  beforeAll(() => {
    const bin = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof bin !== "string") throw Error("missing Rust stdio fixture");
    rust = createRustStdioParityClient(process.cwd(), {prebuiltBinaryPath:bin});
  },120000);
  afterAll(() => rust?.dispose());
  for (const scope of ["Root","Example","Module"] as const) {
    for (const [label, member, expected, emptyLoop] of [
      ["literal","[(4,2),(5,3)]",2,false],
      ["computed","[(4+i,2),(5+i,3)]",2,false],
      ["conditional","if(i==0){[(4,2)]}else{[(5,2),(8,3)]}",2,false],
      ["empty","[]",0,false],
      ["no iterations","[(4,2),(5,3)]",1,true],
      ["unused invalid member","[(4,2),(1/0,3)]",2,false]
    ] as const) for (const direct of [true,false]) it(`${scope}: ${label} (${direct ? "direct" : "scalar"})`,async()=>{
      const fixture = fixtureFromSource(withScope(scope,lengthProgram(member,direct,emptyLoop)),true,true), opts = optionsFor(fixture);
      for(const payload of [evaluateElementsReferencePayload(fixture.elements,opts),await rust.evaluate(fixture.elements,opts)]){
        expect(payload.errors).toEqual([]);
        expect(payload.computedGeometry.flatMap(g=>g.kind==="point"&&g.name?.includes("Marker")?[[g.x,g.y]]:[])).toEqual([[expected,0]]);
        expect(payload.geometryValueErrors??[]).toEqual([]);
      }
    });
    it(`${scope}: selected invalid member fails, length and valid member do not demand it`,async()=>{
      const base = [...lengthProgram("[(4,2),(1/0,3)]"),"line Valid=segment(start:items[0],end:(0,0))"];
      const fixture = fixtureFromSource(withScope(scope,base),true,true),opts=optionsFor(fixture);
      for(const payload of [evaluateElementsReferencePayload(fixture.elements,opts),await rust.evaluate(fixture.elements,opts)]){
        expect(payload.errors).toEqual([]);
        expect(payload.computedGeometry.find(g=>g.kind==="point"&&g.name?.includes("Marker"))).toMatchObject({x:2,y:0});
        expect(payload.computedGeometry.find(g=>g.kind==="line"&&g.name?.includes("Valid"))).toMatchObject({start:{x:4,y:2}});
      }
      const invalid = fixtureFromSource(withScope(scope,[...base,"line Invalid=segment(start:items[1],end:(0,0))"]),true,true),invalidOptions=optionsFor(invalid);
      for(const payload of [evaluateElementsReferencePayload(invalid.elements,invalidOptions),await rust.evaluate(invalid.elements,invalidOptions)]){
        expect(payload.computedGeometry.find(g=>g.kind==="line"&&g.name?.includes("Invalid"))).toBeUndefined();
        expect(payload.errors.some(error=>error.elementName?.includes("Invalid"))).toBe(true);
      }
    });
  }
  it("saved Module instances use distinct final collection lengths",async()=>{
    const library=["nui 1","export module Scan(flag:boolean){",...lengthProgram("if(flag){[(4,2)]}else{[(5,2),(8,3)]}"),"}"].join("\n");
    const rootText=["nui 1",'import "./provider.nui" as lib',"instance A=lib::Scan(flag:true)","instance B=lib::Scan(flag:false)"].join("\n");
    const root={kind:"root-current" as const,sourceRevision:1,normalizedSource:rootText,documentId:documentIdFromHost("file:///3110/root.nui")};
    const graph=await buildMultiDocumentImportGraph({root,stagedAuthoredEndpoint:true,declarationContributors:[moduleDeclarationContributor],
      loader:{loadSavedDependency:async(_importer,request)=>request==="./provider.nui"?{status:"loaded",snapshot:{kind:"dependency-saved",documentId:documentIdFromHost("file:///3110/provider.nui"),
        savedSourceFingerprint:savedSourceFingerprintFromHost("3110-provider"),normalizedSource:library}}:{status:"failed",reason:"missing"}}});
    const artifact=graph.nodes.get(root.documentId)!.artifact,context=createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}));
    expect(context.valid).toBe(true);
    const compiled=compileDslDocument(rootText,{preparsed:artifact.parsed,assignedStatementIds:artifact.statementIdByStatementIndex,sourceRevision:1,moduleRuntimeContext:context,namespaceTransition:true,stagedRootScalarReferenceRoles:true});
    expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
    if(!isLastGoodDslDocument(compiled))throw Error("expected valid source");
    const elements=compiled.document.elements,opts=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex});
    for(const payload of [evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)]){
      expect(payload.errors).toEqual([]);
      expect(payload.computedGeometry.flatMap(g=>g.kind==="point"&&g.name?.includes("Marker")?[[g.x,g.y]]:[])).toEqual([[1,0],[2,0]]);
    }
  });
});
