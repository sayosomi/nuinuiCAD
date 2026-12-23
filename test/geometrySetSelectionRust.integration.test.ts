import { expect, inject, it } from "vitest";
import { compileDslDocument, createModuleRuntimeContext, createDslSemanticOccurrenceIndex } from "@nuinuicad/nui-language";
import { analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, documentIdFromHost, moduleDeclarationContributor, savedSourceFingerprintFromHost } from "@nuinuicad/nui-language/workspace";
import { evaluateElements } from "../src/geometry/evaluate";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { evaluatePreparedRust, prepareRustEvaluation } from "../src/geometry/rustEvaluationRunner";
import { createRustStdioParityClient } from "./evaluationParitySupport";

const library=[
  "nui 1","export module Eye(X:number) {",
  "point Private=coordinate(x:X,y:1)","line Outline=segment(start:Private,end:(X+1,1))","export { Outline }","}"
].join("\n");
const rootText=[
  "nui 1",'import "./eye.nui" as lib',"namespace Face {","point Base=coordinate(x:1,y:2)",
  "namespace Detail {","line Upper=segment(start:Base,end:(3,2))","const Guide:line=segment(start:(0,0),end:(3,0))",
  "instance Eye1=lib::Eye(X:10)","instance Eye2=lib::Eye(X:20)",
  "for i in range(min:0,max:1,step:1) {","point Repeated=coordinate(x:i,y:9)","}",
  "if (false) {","point Dormant=coordinate(x:99,y:0)","}",
  "transformCopy Copy(startPoint:(0,0),endPoint:(0,1),parts:[Part:Upper])",
  "}","}","line Upper=segment(start:(100,100),end:(101,100))",
  "group FaceSet = ::Face::*","group Explicit = [::Face::Detail::Upper, ::Face::Base, Face::Detail::Copy.Part]",
  "group Combined = [Explicit, FaceSet, ::Face::Base]"
].join("\n");

it("#2965 source plan survives saved Graph compilation without any runtime Group entity",async()=>{
  const root={kind:"root-current" as const,documentId:documentIdFromHost("file:///tmp/group-set/root.nui"),normalizedSource:rootText,sourceRevision:2};
  const libraryId=documentIdFromHost("file:///tmp/group-set/eye.nui");
  const graph=await buildMultiDocumentImportGraph({root,namespaceTransition:true,declarationContributors:[moduleDeclarationContributor],
    loader:{async loadSavedDependency(){return{status:"loaded",snapshot:{kind:"dependency-saved",documentId:libraryId,normalizedSource:library,savedSourceFingerprint:savedSourceFingerprintFromHost("v1")}}}}});
  expect(graph.valid).toBe(true);
  const artifact=graph.nodes.get(root.documentId)!.artifact;
  const runtime=createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph));
  const compiled=compileDslDocument(rootText,{namespaceTransition:true,sourceRevision:2,preparsed:artifact.parsed,
    assignedStatementIds:artifact.statementIdByStatementIndex,moduleRuntimeContext:runtime});
  expect(compiled.diagnostics).toEqual([]);
  if(!compiled.document)throw Error("missing compiled document");
  const {elements,evaluationLimitIndex}=compiled.document;
  const namespace=compiled.sourceLexicalNamespace!;
  const group=(name:string)=>namespace.allDeclarations.find(d=>d.kind==="geometrySet"&&d.name===name)!;
  const names=(name:string)=>namespace.geometrySetPlans!.get(group(name).statementId)!.members.map(m=>compiled.statements[m.atom.statementIndex]?.name);
  expect(names("FaceSet")).toEqual(["Base","Upper","Eye1","Eye2","Repeated","Dormant","Part"]);
  expect(names("Explicit")).toEqual(["Upper","Base","Part"]);
  expect(names("Combined")).toEqual(["Upper","Base","Part","Eye1","Eye2","Repeated","Dormant"]);
  const ids=new Set(elements.map(e=>e.id));
  for(const name of ["FaceSet","Explicit","Combined"]){
    const decl=group(name);
    expect(ids.has(decl.statementId)).toBe(false);
    expect(elements.some(e=>e.name===name)).toBe(false);
  }
  const occurrences=createDslSemanticOccurrenceIndex(compiled).occurrences;
  const combined=group("Combined");
  const explicit=group("Explicit");
  const explicitRef=rootText.lastIndexOf("Explicit,");
  expect(occurrences.filter(o=>o.from===explicitRef&&o.to===explicitRef+"Explicit".length)).toEqual([
    {kind:"reference",from:explicitRef,to:explicitRef+"Explicit".length,identity:{kind:"source",statementId:explicit.statementId}}
  ]);
  expect(combined.statementId).not.toBe(explicit.statementId);
  const options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex});
  const prepared=prepareRustEvaluation(elements,options);
  expect(prepared.rustEligible).toBe(true);
  const binary=inject("rustStdioParityBinaryPath");
  if(typeof binary!=="string")throw Error("Missing native evaluator");
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  try{
    for(const result of [evaluateElements(elements,options),await evaluatePreparedRust(prepared,rust.evaluateInput)]){
      expect(result.errors).toEqual([]);
      expect(result.computedGeometry.size).toBe(10);
      expect([...result.computedGeometry.values()].map(g=>g.name)).toEqual([
        "Private","Outline","Private","Outline","Base","Upper","Part","[i=0] Repeated","[i=1] Repeated","Upper"
      ]);
    }
  }finally{await rust.dispose();}
});
