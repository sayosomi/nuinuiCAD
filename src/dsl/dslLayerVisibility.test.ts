import { expect,it } from "vitest";
import { compileDslDocument,createModuleRuntimeContext,parseDslSnapshot } from "@nuinuicad/nui-language";
import { analyzeMultiDocumentModuleSemantics,buildMultiDocumentImportGraph,documentIdFromHost,moduleDeclarationContributor,savedSourceFingerprintFromHost } from "@nuinuicad/nui-language/workspace";

it.each(["\n","\r\n"])("retains exact Layer identities and no source visibility setting (%j)",eol=>{
  const source=["nui 1","layer Ink","layer all","namespace G {","layer Ink","line A in Ink=segment(start:(0,0),end:(2,0))","}",
    "module Piece() {","layer Ink","line B in Ink=segment(start:(0,1),end:(2,1))","export { layer Public: layer Ink }","}",
    "instance P=Piece()","instance Q=Piece()"].join(eol);
  const doc=compileDslDocument(source);
  expect(doc.diagnostics).toEqual([]);
  expect(doc.sourceLexicalNamespace?.layerDeclarations.map(d=>d.name)).toEqual(["Ink","all","Ink","Ink"]);
  expect(new Set(doc.sourceLexicalNamespace!.layerDeclarations.map(d=>d.statementId)).size).toBe(4);
  expect(doc.document?.sourceLayerVisibilityValues?.size??0).toBe(0);
  expect(doc.document?.sourcePublicLayerVisibilityConfigurations).toBeUndefined();
  expect(doc.document?.sourceNamedLayerVisibilitySettings).toBeUndefined();
  expect(doc.document?.sourceDefaultLayerVisibilityLiteral).toBeUndefined();
});

it.each([
 "layer Ink(visible:false)","layer Ink(visible:Flag)","layer default(visible:true)",
 "layer all Ink(visible:false)","layer all all(visible:true)","layer all default(visible:true)",
 "layer all A.Private(visible:true)",'layer all "Ink"(visible:true)',"layer all A[1](visible:true)",
 "layer all @Ink(visible:true)","layer all Ink+Other(visible:true)","layer all Ink","layer Ink()",
 "layer Ink(false)","layer Ink(visible:)","layer Ink(color:red)","layer Ink(visible:true,visible:false)",
 "layer Ink(visible:false) extra","layer P.Public(visible:false)","layer P.Hidden(visible:false)",
 "layer Missing.Public(visible:true)","layer P?.Public(visible:false)","layer P[0].Public(visible:false)"
])("rejects removed or malformed Layer configuration without a usable source document: %s",line=>{
  const source=["nui 1","const Flag:boolean=true","module M() {","layer Hidden","layer Ink",
    "export { layer Public: layer Ink }","}","instance P=M()",line].join("\n");
  const doc=compileDslDocument(source);
  expect(doc.diagnostics.some(d=>d.severity==="error")).toBe(true);
  expect(doc.document).toBeNull();
});

it.each(["layer Ink(visible: false)","layer default(visible: true)","layer all Ink(visible: false)"])("diagnoses the exact authored retired key: %s",line=>{
 const normalizedSource="nui 1\n"+line;
 const parsed=parseDslSnapshot({normalizedSource,sourceRevision:4});
 const diagnostic=parsed.diagnostics.find(d=>d.code?.startsWith("retired-activity-"));
 const from=normalizedSource.indexOf("visible");
 expect(diagnostic).toMatchObject({severity:"error",line:2,sourceRevision:4,physicalSpan:{segments:[{from,to:from+7}]}});
});

it("keeps a saved Module with a retired Layer setting invalid without exposing its public Layer",async()=>{
 const root=documentIdFromHost("file:///layer/root.nui"),lib=documentIdFromHost("file:///layer/lib.nui");
 const source='nui 1\nimport "./lib.nui" as lib\ninstance P=lib::M()';
 const graph=await buildMultiDocumentImportGraph({root:{kind:"root-current",documentId:root,sourceRevision:1,normalizedSource:source},
  declarationContributors:[moduleDeclarationContributor],loader:{async loadSavedDependency(){return{status:"loaded",snapshot:{
  kind:"dependency-saved",documentId:lib,savedSourceFingerprint:savedSourceFingerprintFromHost("1"),
  normalizedSource:"nui 1\nexport module M() {\nlayer Ink(visible:false)\nexport { layer Public: layer Ink }\n}" }}}}});
 expect(graph.valid).toBe(false);
 expect(graph.edges).toMatchObject([{failureReason:"invalid-source"}]);
 expect(graph.nodes.get(lib)?.artifact.parsed.diagnostics.map(d=>d.code)).toContain("retired-activity-layerDeclaration-visible");
 const artifact=graph.nodes.get(root)!.artifact;
 const compiled=compileDslDocument(source,{preparsed:artifact.parsed,assignedStatementIds:artifact.statementIdByStatementIndex,
  moduleRuntimeContext:createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph))});
 expect(compiled.document).toBeNull();
});
