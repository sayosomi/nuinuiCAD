import { expect } from "vitest";
import { compileDslDocument } from "../src/dsl/dslDocument";
import { authoredGeometryReadOnlyAuthority,authoredGeometrySiteOwner,authoredGeometrySemanticCandidates } from "../src/dsl/dslAuthoredGeometrySemanticSites";
import { queryDslCanvasRevealSourceTarget } from "../src/dsl/dslCanvasRevealQuery";
import { queryDslOutputPreviewRevealSourceTarget } from "../src/dsl/dslOutputPreviewRevealQuery";
import { queryDslSourceGeometryReferenceCopy } from "../src/dsl/dslSourceGeometryReferenceCopyQuery";
import { createModuleRuntimeContext } from "../src/dsl/moduleRuntimeContext";
import { buildMultiDocumentImportGraph } from "../src/document/multiDocumentImportGraph";
import { analyzeMultiDocumentModuleSemantics,moduleDeclarationContributor } from "../src/document/multiDocumentModuleSemantics";
import { documentIdFromHost,savedSourceFingerprintFromHost } from "../src/document/multiDocumentPrimitives";
import { sourceOperationGraphContext,sourceOperationReadOnlyGraphContext } from "../src/document/sourceOperationAuthority";

const rootId=documentIdFromHost("file:///root.nui"),libraryId=documentIdFromHost("file:///piece.nui");
const text=["nui 1",'import "./piece.nui" as lib',"point A=coordinate(x:0,y:0)","point B=coordinate(x:30,y:0)",
  "instance One=lib::Piece(Base:A)","instance Two=lib::Piece(Base:B)",
  "point ReadOne=offset(from:One.Edge#start,dx:0,dy:1)","point ReadTwo=offset(from:Two.Edge#end,dx:0,dy:1)",
  "layout Plan {","place One(at:(0,0))","place Two(at:(50,0))","}","svg Pattern(layout:Plan,layers:[default])"].join("\n");
const lib=(dx:number)=>["nui 1","export module Piece(Base:point) {",`point End=offset(from:Base,dx:${dx},dy:0)`,
  "line Blade=segment(start:Base,end:End)","transformCopy Shift(startPoint:Base,endPoint:End,parts:[Edge:Blade])",
  "line Whole=from(source:Shift.Edge)","export { Edge: Whole }","}"].join("\n");
const source={kind:"root-current" as const,documentId:rootId,normalizedSource:text,sourceRevision:7};
const build=async(dx:number,formal=false)=>{
  const saved=lib(dx);
  const graph=await buildMultiDocumentImportGraph({root:source,stagedAuthoredEndpoint:true,
    ...(formal?{rootPurpose:"formal-output" as const}:{}),declarationContributors:[moduleDeclarationContributor],
    rootStatementIdByStatementIndex:new Map(Array.from({length:14},(_,i)=>[i,"root:"+i])),
    loader:{loadSavedDependency:async()=>({status:"loaded",snapshot:{kind:"dependency-saved",documentId:libraryId,normalizedSource:saved,savedSourceFingerprint:savedSourceFingerprintFromHost(saved)}})}});
  const artifact=graph.nodes.get(rootId)!.artifact;
  const compiled=compileDslDocument(text,{preparsed:artifact.parsed,assignedStatementIds:artifact.statementIdByStatementIndex,sourceRevision:7,
    stagedRootScalarReferenceRoles:true,moduleRuntimeContext:createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}))});
  expect(compiled.diagnostics).toEqual([]);
  return {compiled,graph};
};

export const proveSavedEndpointSourceAuthority=async()=>{
  const {compiled}=await build(20);
  const authority=authoredGeometryReadOnlyAuthority(source,compiled);
  expect(authority?.root).toMatchObject({documentId:rootId});
  if(!authority)throw Error("Expected current graph authority");
  const analysis=compiled.moduleSemanticAnalysis!;
  for(const [token,ownerIndex,receiverIndex,pointKey] of [["One.Edge#start",6,4,"start"],["Two.Edge#end",7,5,"end"]] as const){
    const from=text.indexOf(token),range={from,to:from+token.length};
    const site=authoredGeometrySemanticCandidates(source,compiled,analysis,true).find(candidate=>candidate.range.from===from&&candidate.range.to===range.to);
    expect(site).toMatchObject({kind:"geometry-reference",sourceStatementIndex:ownerIndex,reference:{
      source:token,target:{kind:"deferredModuleExport",instanceStatementIndex:receiverIndex,pointKey,
        instanceIdentity:{documentId:rootId},exportedIdentity:{documentId:libraryId}}}});
    expect(authoredGeometrySiteOwner(authority,ownerIndex,range)).toEqual({
      statementIndex:ownerIndex,statementId:compiled.statementMap!.statementIdByStatementIndex!.get(ownerIndex),
      sourceRevision:7,range,expectedText:token,sourceDocumentId:rootId,
      sourceIdentity:{kind:"root-current",documentId:rootId,sourceRevision:7}
    });
    expect(authoredGeometrySiteOwner(authority,receiverIndex,range)).toBeNull();
    expect(queryDslCanvasRevealSourceTarget({source,compiled,position:from+1})).toMatchObject({status:"resolved",target:{kind:"semantic",semantic:{reference:{source:token}}}});
    expect(queryDslOutputPreviewRevealSourceTarget({source,compiled,position:from+1})).toMatchObject({status:"resolved",target:{kind:"semantic",semantic:{reference:{source:token}}}});
    expect(queryDslSourceGeometryReferenceCopy(source,compiled,from+1)).toContainEqual({text:"::"+token,kind:"full"});
  }
};
export const proveStaleSavedSourceAuthority=async()=>{
  const original=await build(20),different=await build(35);
  const mixed={...original.compiled,moduleSemanticAnalysis:different.compiled.moduleSemanticAnalysis};
  const at=text.indexOf("One.Edge#start")+1;
  expect(queryDslCanvasRevealSourceTarget({source,compiled:mixed,position:at})).toEqual({status:"failed",reason:"source-mismatch"});
  expect(queryDslOutputPreviewRevealSourceTarget({source,compiled:mixed,position:at})).toEqual({status:"failed",reason:"source-mismatch"});
  expect(queryDslSourceGeometryReferenceCopy(source,mixed,at)).toEqual([]);
  const incomplete={...mixed,moduleRuntimeContext:{...original.compiled.moduleRuntimeContext!,valid:false}};
  expect(queryDslCanvasRevealSourceTarget({source,compiled:incomplete,position:at})).toEqual({status:"failed",reason:"source-mismatch"});
  expect(queryDslOutputPreviewRevealSourceTarget({source,compiled:incomplete,position:at})).toEqual({status:"failed",reason:"source-mismatch"});
  expect(queryDslSourceGeometryReferenceCopy(source,incomplete,at)).toEqual([]);
  const exactIncomplete={...original.compiled,moduleRuntimeContext:{...original.compiled.moduleRuntimeContext!,valid:false}};
  expect(authoredGeometryReadOnlyAuthority(source,exactIncomplete)?.root?.documentId).toBe(rootId);
  expect(sourceOperationReadOnlyGraphContext(exactIncomplete).status).not.toBe("ready");
  const map=original.compiled.statementMap!;
  const wrongOwner={...original.compiled,statementMap:{...map,
    statementIdByStatementIndex:new Map(map.statementIdByStatementIndex).set(6,"forged-owner"),
    statementIndexByStatementId:new Map([...map.statementIndexByStatementId!].filter(([,index])=>index!==6)).set("forged-owner",6)}};
  expect(queryDslCanvasRevealSourceTarget({source,compiled:wrongOwner,position:at})).toEqual({status:"failed",reason:"source-mismatch"});
  expect(queryDslOutputPreviewRevealSourceTarget({source,compiled:wrongOwner,position:at})).toEqual({status:"failed",reason:"source-mismatch"});
  expect(queryDslSourceGeometryReferenceCopy(source,wrongOwner,at)).toEqual([]);
  const range={from:at-1,to:at-1+"One.Edge#start".length};
  const authority=authoredGeometryReadOnlyAuthority(source,original.compiled)!;
  expect(authoredGeometrySiteOwner(authority,6,range)).not.toBeNull();
  expect(authoredGeometrySiteOwner(authority,6,{from:range.from-100,to:range.to})).toBeNull();
  expect(authoredGeometryReadOnlyAuthority({...source,sourceRevision:6},original.compiled)).toBeNull();
};
export const proveFormalReadOnlyGeometryAuthority=async()=>{
  const {compiled}=await build(20,true);
  expect(sourceOperationGraphContext(compiled).status).not.toBe("ready");
  expect(sourceOperationReadOnlyGraphContext(compiled).status).toBe("ready");
  const position=text.indexOf("One.Edge#start")+1;
  expect(queryDslOutputPreviewRevealSourceTarget({source,compiled,position})).toMatchObject({status:"resolved",target:{kind:"semantic",semantic:{reference:{source:"One.Edge#start"}}}});
};
