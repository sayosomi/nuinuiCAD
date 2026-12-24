import {expect,it} from "vitest";
import {compileDslDocument} from "../dsl/dslDocument";
import {createModuleRuntimeContext} from "../dsl/moduleRuntimeContext";
import {analyzeMultiDocumentModuleSemantics,moduleDeclarationContributor} from "./multiDocumentModuleSemantics";
import {buildMultiDocumentImportGraph} from "./multiDocumentImportGraph";
import {documentIdFromHost,savedSourceFingerprintFromHost} from "./multiDocumentPrimitives";
import {buildMultiDocumentSemanticOccurrenceIndex,planMultiDocumentRename} from "./multiDocumentLanguageQueries";
import {planGraphImportAliasCapture,projectMultiDocumentModuleSemanticDocumentView,proveGraphImportAliasCandidate} from "./multiDocumentModuleLanguage";
const rootId=documentIdFromHost("root"),libId=documentIdFromHost("lib");
const library=["nui 1","export module Maker() {","point P=coordinate(x:2,y:0)","export { P }","}","export record Options(width:number)"].join("\n");
const fixture=async(text:string)=>{
  const source={kind:"root-current" as const,documentId:rootId,normalizedSource:text,sourceRevision:7};
  const graph=await buildMultiDocumentImportGraph({root:source, stagedAuthoredEndpoint:true,declarationContributors:[moduleDeclarationContributor],
    loader:{loadSavedDependency:async()=>({status:"loaded",snapshot:{kind:"dependency-saved",documentId:libId,normalizedSource:library,savedSourceFingerprint:savedSourceFingerprintFromHost(library)}})}});
  const artifact=graph.nodes.get(rootId)!.artifact;
  const compiled=compileDslDocument(text,{preparsed:artifact.parsed,assignedStatementIds:artifact.statementIdByStatementIndex,sourceRevision:7,stagedRootScalarReferenceRoles:true,
    moduleRuntimeContext:createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}))});
  expect(compiled.diagnostics).toEqual([]);
  const index=buildMultiDocumentSemanticOccurrenceIndex({graph,documentViews:[projectMultiDocumentModuleSemanticDocumentView({source,compiled})]});
  return {graph,compiled,index,artifact};
};
it("graph capture proof refuses a missing reader, forged qualifier, stale source, and arbitrary extra edit",async()=>{
  const source=["nui 1","point New=coordinate(x:2,y:3)","example {",'import "./lib.nui" as Old',"point Read=offset(from:New,dx:1,dy:0)","instance Shape=Old::Maker()","}"].join("\n");
  const {compiled,index,artifact}=await fixture(source);
  const statementId=artifact.imports[0]!.identity.localIdentity;
  const plan=planGraphImportAliasCapture(compiled,statementId,"New");
  expect(plan?.edits).toHaveLength(3);
  expect(plan?.qualifiedReaders).toHaveLength(1);
  if(!plan)throw Error("capture proof missing");
  const apply=(edits:typeof plan.edits)=>[...edits].sort((a,b)=>b.from-a.from).reduce((text,row)=>text.slice(0,row.from)+row.newText+text.slice(row.to),source);
  expect(apply(plan.edits)).toBe(source.replace("as Old","as New").replace("Old::Maker","New::Maker").replace("from:New","from: ::New"));
  const prove=(edits:typeof plan.edits)=>proveGraphImportAliasCandidate({compiled,statementId,name:"New",candidateSource:apply(edits),edits});
  expect(prove(plan.edits)).toBe(true);
  expect(prove(plan.edits.filter(edit=>edit.expectedText!=="New"))).toBe(false);
  expect(prove(plan.edits.map(edit=>edit.expectedText==="New"?{...edit,newText:"New"}:edit))).toBe(false);
  expect(proveGraphImportAliasCandidate({compiled,statementId,name:"New",candidateSource:apply(plan.edits)+"\n",edits:plan.edits})).toBe(false);
  const query={index,documentId:rootId,position:source.indexOf("as Old")+4,newName:"New"};
  expect(planMultiDocumentRename({...query,proveDocument:()=>plan}).status).toBe("ok");
  const declaration=index.occurrences.find(item=>item.kind==="declaration"&&source.slice(item.location.range.from,item.location.range.to)==="New")!;
  expect(declaration).toBeDefined();
  expect(planMultiDocumentRename({...query,proveDocument:()=>({...plan,qualifiedReaders:[declaration]})}).status).toBe("rejected");
  expect(planMultiDocumentRename({...query,proveDocument:()=>({...plan,qualifiedReaders:[]})}).status).toBe("rejected");
  const unrelated=index.occurrences.find(item=>item.kind==="reference"&&item.location.source.documentId===rootId&&
    source.slice(item.location.range.from,item.location.range.to)==="Maker")!;
  expect(unrelated).toBeDefined();
  const unrelatedEdit={...unrelated.location.range,expectedText:"Maker",newText:"Different"};
  expect(planMultiDocumentRename({...query,proveDocument:()=>({...plan,
    edits:[...plan.edits,unrelatedEdit],qualifiedReaders:[...plan.qualifiedReaders,unrelated]})}).status).toBe("rejected");
  expect(planMultiDocumentRename({...query,proveDocument:()=>({...plan,
    edits:plan.edits.map(edit=>edit.expectedText==="New"?{...edit,newText:"Different"}:edit)})}).status).toBe("rejected");
  expect(planMultiDocumentRename({...query,proveDocument:()=>({...plan,qualificationReceipt:undefined})}).status).toBe("rejected");
  expect(planMultiDocumentRename({...query,proveDocument:()=>({...plan,qualifiedReaders:[{...plan.qualifiedReaders[0]!,location:{...plan.qualifiedReaders[0]!.location,range:declaration.location.range}}]})}).status).toBe("rejected");
});
it("graph import alias capture with no legal nominal type path stays refused",async()=>{
  const source=["nui 1",'import "./lib.nui" as Old',"namespace Inner {","const New:number=2","const Value:Old::Options=Old::Options(width:5)","point Tip=coordinate(x:Value.width,y:0)","}"].join("\n");
  const {compiled,artifact}=await fixture(source);
  expect(planGraphImportAliasCapture(compiled,artifact.imports[0]!.identity.localIdentity,"New")).toBeNull();
});
