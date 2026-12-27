import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { compileDslDocument, createModuleRuntimeContext, parseDslSnapshot, proveStaticSiblingSegmentMovePreconditions } from "@nuinuicad/nui-language";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, documentIdFromHost, moduleDeclarationContributor, savedSourceFingerprintFromHost, SavedDocumentArtifactCache } from "@nuinuicad/nui-language/workspace";
import { proveStaticSegmentMoveRuntime } from "../src/geometry/staticSegmentMoveRuntimeProof";
import { proveStaticSegmentMoveCanvasRank, proveStaticSegmentMoveSelectionAtPoint } from "../src/components/staticSegmentMoveCanvasOrderProof";
import { canvasOverlayGeometries, canvasAuthoredPaintOrder } from "../src/components/canvasDrawOrder";
import { createRustStdioParityClient } from "./evaluationParitySupport";

const cache=new SavedDocumentArtifactCache();
const compile=async(text:string,revision:number,library?:string)=>{
  const source={normalizedSource:text,sourceRevision:revision};
  const parsed=parseDslSnapshot(source,true);
  const seen=new Map<string,number>();
  const assigned=new Map(parsed.statements.map((statement,index)=>{
    const key=JSON.stringify([statement.kind,statement.name]);
    const occurrence=seen.get(key)??0;seen.set(key,occurrence+1);
    return [index,`from-order:${key}:${occurrence}`];
  }));
  const graph=await buildMultiDocumentImportGraph({root:{...source,kind:"root-current",documentId:documentIdFromHost("file:///from-order/root.nui")},
    rootStatementIdByStatementIndex:assigned,cache,stagedAuthoredEndpoint:true,declarationContributors:[moduleDeclarationContributor],loader:{loadSavedDependency:async()=>library?{status:"loaded",snapshot:{kind:"dependency-saved",documentId:documentIdFromHost("file:///from-order/lib.nui"),normalizedSource:library,savedSourceFingerprint:savedSourceFingerprintFromHost(library)}}:{status:"failed",reason:"missing"}}});
  const artifact=graph.nodes.get(graph.rootDocumentId)!.artifact;
  const compiled=compileDslDocument(text,{preparsed:artifact.parsed,assignedStatementIds:artifact.statementIdByStatementIndex,sourceRevision:revision,
    stagedRootScalarReferenceRoles:true,moduleRuntimeContext:createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}))});
  if(!isLastGoodDslDocument(compiled))throw Error(JSON.stringify(compiled.diagnostics));
  expect(compiled.diagnostics).toEqual([]);
  return compiled;
};
const inputFor=(before:Awaited<ReturnType<typeof compile>>)=>{
  const index=(name:string)=>before.statements.findIndex(statement=>statement.name===name);
  const id=(name:string)=>before.statementMap.statementIdByStatementIndex!.get(index(name))!;
  return {statementId:id("Copy"),destinationId:id("Dest"),moduleId:id("M"),movedRuntimeIds:before.moduleMaterialization!.executionStatements.filter(row=>row.origin?.sourceStatementId===id("Copy")).map(row=>row.runtimeElementId)};
};
const document=(body:readonly string[])=>["nui 1","module M(X:number) {",...body,"}","instance One=M(X:1)","instance Two=M(X:30)"].join("\n");

describe("#3230 authored from() order-only proof",()=>{
  let rust:ReturnType<typeof createRustStdioParityClient>;
  beforeAll(()=>{rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});});
  afterAll(()=>rust.dispose());
  it("admits two unchanged Module point occurrences across a co-located independent marker",async()=>{
    const before=await compile(document(["  point Base=coordinate(x:X,y:0)","  point Copy=from(source:Base)","  point Over=coordinate(x:X,y:0)","  namespace Dest {","    point Mark=coordinate(x:X,y:3)","  }","  point Read=offset(from:Copy,dx:0,dy:2)"]),1);
    const after=await compile(document(["  point Base=coordinate(x:X,y:0)","  point Over=coordinate(x:X,y:0)","  namespace Dest {","    point Mark=coordinate(x:X,y:3)","    point Copy=from(source:Base)","  }","  point Read=offset(from:Dest::Copy,dx:0,dy:2)"]),2);
    const input=inputFor(before);expect(input.movedRuntimeIds).toHaveLength(2);
    const proof=proveStaticSiblingSegmentMovePreconditions(before,after,input);expect(proof.kind,proof.kind==="rejected"?proof.reason:undefined).toBe("requires-runtime-proof");
    if(proof.kind!=="requires-runtime-proof")throw Error(JSON.stringify(proof));
    const runtime=await proveStaticSegmentMoveRuntime({before,after},proof,request=>rust.evaluateInput(request),()=>true,"canvas-authoring");
    expect(runtime.kind).toBe("requires-order-proof");if(runtime.kind!=="requires-order-proof")throw Error(JSON.stringify(runtime));
    const rank=proveStaticSegmentMoveCanvasRank({elements:before.document.elements,evaluation:runtime.runtime.before,layers:runtime.layers.before},{elements:after.document.elements,evaluation:runtime.runtime.after,layers:runtime.layers.after},new Set(proof.moved));
    expect(rank).not.toBeNull();
    expect(rank?.reversals.filter(pair=>runtime.runtime.before.computedGeometry.get(pair.inFrontBefore)?.name==="Over")).toHaveLength(2);
    if(!rank)throw Error("missing rank evidence");
    const hitInput=(compiled:typeof before,evaluation:typeof runtime.runtime.before)=>({screen:{x:1,y:0},lines:[],points:canvasOverlayGeometries(compiled.document.elements,evaluation.computedGeometry)
      .flatMap(point=>point.kind==="point"?[{point,screen:{x:point.x,y:point.y}}]:[]),paintRank:canvasAuthoredPaintOrder(compiled.document.elements,evaluation).rankById});
    const hit=proveStaticSegmentMoveSelectionAtPoint(rank,new Set(proof.moved),hitInput(before,runtime.runtime.before),hitInput(after,runtime.runtime.after));
    expect(hit?.some(pair=>runtime.runtime.before.computedGeometry.get(pair.inFrontBefore)?.name==="Over")).toBe(true);
  });
  it.each(["line","path"] as const)("preserves externally backed from(%s) geometry and actual values",async kind=>{
    const library=["nui 1","export module Face() {",kind==="line"?"line Seed=segment(start:(7,9),end:(13,9))":"const Seed:path=polyline(points:[(7,9),(13,9),(13,12)],closed:false)","export { Seed }","}"].join("\n");
    const prefix=["nui 1",'import "./lib.nui" as lib',"module M(X:number) {","  instance FaceRef=lib::Face()","  namespace Outer {"];
    const suffix=["  }","}","instance One=M(X:1)","instance Two=M(X:30)"];
    const copy=`    ${kind} Copy=from(source:FaceRef.Seed)`;
    const before=await compile([...prefix,copy,"    line Over=segment(start:(7,9),end:(13,9))","    namespace Dest {","      point Mark=coordinate(x:X,y:3)","    }",...suffix].join("\n"),1,library);
    const after=await compile([...prefix,"    line Over=segment(start:(7,9),end:(13,9))","    namespace Dest {","      point Mark=coordinate(x:X,y:3)","  "+copy,"    }",...suffix].join("\n"),2,library);
    const input=inputFor(before);expect(input.movedRuntimeIds).toHaveLength(2);
    const proof=proveStaticSiblingSegmentMovePreconditions(before,after,input);expect(proof.kind,proof.kind==="rejected"?proof.reason:undefined).toBe("requires-runtime-proof");
    if(proof.kind!=="requires-runtime-proof")throw Error(JSON.stringify(proof));
    const runtime=await proveStaticSegmentMoveRuntime({before,after},proof,request=>rust.evaluateInput(request),()=>true,"canvas-authoring");
    expect(runtime.kind).toBe("requires-order-proof");
  });
  it("rejects a combined stage shift and drawable order crossing beyond the admitted scope",async()=>{
    const before=await compile(document(["  line Rail=segment(start:(X,0),end:(X+10,0))","  point Copy=from(source:Rail#start)","  move Rail(from:(0,0),to:(5,0))","  namespace Dest {","    point Mark=coordinate(x:X,y:3)","  }","  point Read=offset(from:Copy,dx:0,dy:2)"]),1);
    const after=await compile(document(["  line Rail=segment(start:(X,0),end:(X+10,0))","  move Rail(from:(0,0),to:(5,0))","  namespace Dest {","    point Mark=coordinate(x:X,y:3)","    point Copy=from(source:Rail#start)","  }","  point Read=offset(from:Dest::Copy,dx:0,dy:2)"]),2);
    const proof=proveStaticSiblingSegmentMovePreconditions(before,after,inputFor(before));
    expect(proof.kind).toBe("rejected");
  });
  it.each(["same provider","other same-position provider"] as const)(
    "proves stage shift only for the original exact endpoint: %s",async scenario=>{
      const rail="  line Rail=segment(start:(X,0),end:(X+10,0))";
      const decoy="  line Other=segment(start:(X,0),end:(X+10,0))";
      const move="  move Rail(from:(0,0),to:(5,0))";
      const before=await compile(document([rail,decoy,"  point Copy=from(source:Rail#start)",move,
        "  namespace Dest {","    point Mark=coordinate(x:X,y:3)","  }","  point Read=offset(from:Copy,dx:0,dy:2)"]),1);
      const after=await compile(document([rail,decoy,move,"  namespace Dest {",
        `    point Copy=from(source:${scenario==="same provider"?"Rail":"Other"}#start)`,
        "    point Mark=coordinate(x:X,y:3)","  }","  point Read=offset(from:Dest::Copy,dx:0,dy:2)"]),2);
      const proof=proveStaticSiblingSegmentMovePreconditions(before,after,inputFor(before));
      if(scenario!=="same provider"){expect(proof.kind).toBe("rejected");return;}
      expect(proof.kind).toBe("requires-runtime-proof");
      if(proof.kind!=="requires-runtime-proof")throw Error(JSON.stringify(proof));
      expect(proof.stageReadChanges).toHaveLength(2);
      const runtime=await proveStaticSegmentMoveRuntime({before,after},proof,request=>rust.evaluateInput(request),()=>true,"canvas-authoring");
      expect(runtime.kind).toBe("requires-order-proof");
      if(runtime.kind!=="requires-order-proof")throw Error(JSON.stringify(runtime));
      expect(runtime.stageAffectedIds?.size).toBeGreaterThanOrEqual(4);
      for(const missingName of ["Mark","Read"]){
        const incomplete=await proveStaticSegmentMoveRuntime({before,after},proof,async request=>{
          const payload=await rust.evaluateInput(request);
          return {...payload,computedGeometry:payload.computedGeometry.filter(row=>row.name!==missingName)};
        },()=>true,"canvas-authoring");
        expect(incomplete).toEqual({kind:"rejected",reason:"runtime-result"});
      }
      for(const id of proof.moved){
        const previous=runtime.runtime.before.computedGeometry.get(id),next=runtime.runtime.after.computedGeometry.get(id);
        expect(previous?.kind).toBe("point");expect(next?.kind).toBe("point");
        if(previous?.kind==="point"&&next?.kind==="point")expect(next.x-previous.x).toBe(5);
      }
    });

});
