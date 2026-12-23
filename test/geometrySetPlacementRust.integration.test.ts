import { resolveOutputPreviewReveal } from "../src/output/outputPreviewReveal";
import { analyzeMultiDocumentModuleSemantics,buildMultiDocumentImportGraph,documentIdFromHost,moduleDeclarationContributor,savedSourceFingerprintFromHost } from "@nuinuicad/nui-language/workspace";
import { expect,inject,it } from "vitest";
import { compileDslDocument,createDslSemanticOccurrenceIndex,createModuleRuntimeContext,queryDslReferenceSpellingEdits,queryDslOutputPreviewRevealSourceTarget,isDslOutputPreviewRevealSourceTargetStructurallyAvailable,projectDslOutputPreviewRevealRuntimeTarget } from "@nuinuicad/nui-language";
import { compileFormalOutputFor,isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { evaluatePreparedRust,prepareRustEvaluation } from "../src/geometry/rustEvaluationRunner";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { RustEvaluationProcess } from "../src/node/rustEvaluationProcess";
import type { EvaluationPayload } from "../src/geometry/evaluationPayload";
import { parsePdf } from "./pdfArtifactInspector";
import { evaluateOutputPlan,rebuildOutputPlanFromResolvedPlacements } from "../src/output/outputCore";
import { projectOutputPlaces } from "../src/output/outputPlaceProjection";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const source=[
  "nui 1","layer Ink","point Origin=coordinate(x:10,y:20)",
  "namespace N {","line A in Ink=segment(start:(11,20),end:(13,20))",
  "line B in Ink=segment(start:(10,22),end:(10,25))",
  "line Excluded in Ink=segment(start:(30,40),end:(40,40))","}",
  "group G=[N::B,N::A]","layout L {","place G(origin:Origin,at:(100,50),scale:2,angle:90)",
  "place G(at:(0,0))","}","svg Drawing(layout:L,layers:[Ink],margin:1)",
  "print Paper(layout:L,layers:[Ink],paper:a4,overlap:0)"
].join("\n");

it("places an ordered Group selection at an independent external origin with real Rust formal output",async()=>{
  const compiled=compileDslDocument(source,{namespaceTransition:true});
  expect(compiled.diagnostics).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("invalid Group placement");
  const {elements,layouts}=compiled.document;
  const reveal=(position:number)=>{
    const result=queryDslOutputPreviewRevealSourceTarget({source:{normalizedSource:source,sourceRevision:compiled.spans.sourceMap.sourceRevision},compiled,position});
    return result.status==="resolved"&&isDslOutputPreviewRevealSourceTargetStructurallyAvailable({compiled,target:result.target});
  };
  expect(reveal(source.indexOf("line A")+5)).toBe(true);
  expect(reveal(source.indexOf("line Excluded")+5)).toBe(false);
  expect(reveal(source.indexOf("point Origin")+6)).toBe(false);

  const group=compiled.sourceLexicalNamespace!.allDeclarations.find(d=>d.kind==="geometrySet"&&d.name==="G")!;
  const origin=elements.find(e=>e.name==="Origin")!;
  expect(layouts[0]!.placements[0]).toMatchObject({geometrySetTarget:{statementId:group.statementId,reference:"G"},origin:{kind:"point",pointId:origin.id}});
  expect(layouts[0]!.placements[0]!.groupId).toBeUndefined();
  expect(elements.some(e=>e.id===group.statementId||e.name==="G")).toBe(false);
  const occurrence=createDslSemanticOccurrenceIndex(compiled).occurrences;
  const use=source.indexOf("place G")+6;
  expect(occurrence.filter(o=>o.from===use&&o.to===use+1)).toMatchObject([{kind:"reference",identity:{kind:"source",statementId:group.statementId}}]);
  const spelling=queryDslReferenceSpellingEdits({normalizedSource:source,sourceRevision:compiled.spans.sourceMap.sourceRevision},compiled,use+1);
  expect(spelling.expand).toEqual({from:use,to:use+1,expectedText:"G",newText:"::G"});
  const expanded=compileDslDocument(source.slice(0,use)+"::G"+source.slice(use+1),{namespaceTransition:true});
  expect(expanded.diagnostics).toEqual([]);

  const binary=inject("rustStdioParityBinaryPath");
  if(typeof binary!=="string")throw Error("missing Rust stdio");
  const rust=new RustEvaluationProcess(binary);
  const dir=mkdtempSync(join(tmpdir(),"placement2967-"));
  try{
    for(const output of [...compiled.document.svgOutputs,...compiled.document.printOutputs]){
      const plan=async(native:boolean)=>evaluateOutputPlan({
        compiledDocument:compiled,output,evaluate:async(elements,options)=>{
          const prepared=prepareRustEvaluation(elements,options);
          expect(prepared.rustEligible).toBe(true);
          return evaluatePreparedRust(prepared,input=>native?rust.request(input) as Promise<EvaluationPayload>:
            Promise.resolve(evaluateElementsReferencePayload(elements,options)));
        }
      });
      const actual=await plan(true),reference=await plan(false);
      expect(actual.rustPayload).toEqual(reference.rustPayload);
      expect(actual.placements.map(p=>p.drawables.map(d=>d.name))).toEqual([["B","A"],["B","A"]]);
      const first=actual.placements[0]!.drawables;
      expect(first[0]).toMatchObject({kind:"line",start:{x:96,y:50},end:{x:90,y:50}});
      expect(first[1]).toMatchObject({kind:"line",start:{x:100,y:52},end:{x:100,y:56}});
      expect(actual.drawables).toHaveLength(4);
      const projections=projectOutputPlaces({compiledDocument:compiled,plan:actual});
      expect(projections.map(p=>p.geometrySetTarget?.statementId)).toEqual([group.statementId,group.statementId]);
      expect(projections[0]?.dragability.draggable).toBe(true);
      expect(projections[0]?.authored.group.targetRange).toEqual({from:source.indexOf("group G")+6,to:source.indexOf("group G")+7});
      const file=join(dir,actual.kind==="svg"?"result.svg":"result.pdf");
      expect(await rust.exportOutput({path:file,payload:actual.rustPayload})).toEqual({exported:true});
      const bytes=readFileSync(file);
      if(actual.kind==="svg"){
        const xml=new DOMParser().parseFromString(bytes.toString("utf8"),"image/svg+xml");
        expect(xml.querySelectorAll("path")).toHaveLength(4);
      } else {
        const pdf=parsePdf(bytes);
        expect(pdf.pages).toHaveLength(1);
        expect(pdf.pages[0]!.box).toEqual([0,0,595.276,841.89]);
        const pathOps=pdf.pages[0]!.ops.filter(op=>["m","l","S"].includes(op.op));
        expect(pathOps.map(op=>op.op)).toEqual(["m","l","S","m","l","S","m","l","S","m","l","S"]);
        const coordinates=pathOps.filter(op=>op.op!=="S").map(op=>(op.args as number[]).map(v=>v*25.4/72));
        const expected=[[96,50],[90,50],[100,52],[100,56],[10,22],[10,25],[11,20],[13,20]];
        coordinates.forEach((point,index)=>point.forEach((v,axis)=>expect(v).toBeCloseTo(expected[index]![axis]!,3)));
      }
    }
  }finally{rust.dispose();rmSync(dir,{recursive:true,force:true});}
});

it.each([
  ["place N(at:(0,0))","source-reference-kind-mismatch"],
  ["place G(origin:N::A,at:(0,0))","place-origin-not-point"],
  ["place G(origin:Missing,at:(0,0))","place-origin-unresolved"],
  ["place G(origin:G,at:(0,0))","place-origin-not-point"]
])("rejects invalid collection/origin %s",(replacement,code)=>{
  const text=source.replace("place G(origin:Origin,at:(100,50),scale:2,angle:90)",replacement);
  const compiled=compileDslDocument(text,{namespaceTransition:true});
  expect(compiled.document).toBeNull();
  expect(compiled.diagnostics.some(d=>d.code?.startsWith(code))).toBe(true);
});

it("places saved modules and repeated namespace members in exact selection order, with a public origin outside the collection",async()=>{
  const library=[
    "nui 1","export module Piece(dx:number) {",
    "point Anchor=coordinate(x:dx,y:6)","point Private=coordinate(x:dx,y:8)",
    "line Edge=segment(start:Anchor,end:(dx+10,6))",
    "export { anchor:Anchor, edge:Edge }","}"
  ].join("\n");
  const root=[
    "nui 1",'import "./parts.nui" as lib',"layer Ink","layer Omit",
    "instance Outside=lib::Piece(dx:50)",
    "namespace N {","instance A=lib::Piece(dx:5)","instance B=lib::Piece(dx:15)",
    "for i in range(min:1,max:2,step:1) {",
    "line X in Ink=segment(start:(i*20,10),end:(i*20+2,10))",
    "line Y in Ink=segment(start:(i*20,12),end:(i*20+2,12))","}",
    "line Hidden in Omit=segment(start:(90,20),end:(100,20))","}",
    "group All=N::*","group Selected=[N::B,N::A]",
    "layout L {","place All(origin:Outside.anchor,at:(30,40))",
    "place Selected(origin:Outside.anchor,at:(100,100),mirror:true,angle:90,scale:2)",
    "place Outside(origin:Outside.anchor,at:(180,40))","}",
    "svg S(layout:L,layers:[Ink,default],margin:1)","print P(layout:L,layers:[Ink,default],paper:a4,overlap:0)"
  ].join("\n");
  const compile=async(text:string)=>{
    const rootId=documentIdFromHost("file:///2967/root.nui"),libId=documentIdFromHost("file:///2967/parts.nui");
    const graph=await buildMultiDocumentImportGraph({namespaceTransition:true,declarationContributors:[moduleDeclarationContributor],
      root:{kind:"root-current",documentId:rootId,normalizedSource:text,sourceRevision:1},
      loader:{async loadSavedDependency(){return{status:"loaded",snapshot:{kind:"dependency-saved",documentId:libId,normalizedSource:library,savedSourceFingerprint:savedSourceFingerprintFromHost("2967-parts")}};}}});
    expect(graph.valid).toBe(true);
    const artifact=graph.nodes.get(rootId)!.artifact;
    return compileDslDocument(text,{namespaceTransition:true,sourceRevision:1,preparsed:artifact.parsed,
      assignedStatementIds:artifact.statementIdByStatementIndex,
      moduleRuntimeContext:createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph))});
  };
  const compiled=await compile(root);
  expect(compiled.diagnostics).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("invalid saved Group placement");
  const target=queryDslOutputPreviewRevealSourceTarget({source:{normalizedSource:root,sourceRevision:1},compiled,position:root.indexOf("instance B")+9});
  expect(target.status).toBe("resolved");
  if(target.status!=="resolved")throw Error("no instance reveal");
  expect(isDslOutputPreviewRevealSourceTargetStructurallyAvailable({compiled,target:target.target})).toBe(true);

  const binary=inject("rustStdioParityBinaryPath");
  if(typeof binary!=="string")throw Error("missing Rust stdio");
  const rust=new RustEvaluationProcess(binary);
  try{
    for(const output of [...compiled.document.svgOutputs,...compiled.document.printOutputs]){
      const plan=await evaluateOutputPlan({compiledDocument:compiled,output,evaluate:async(elements,options)=>{
        const prepared=prepareRustEvaluation(elements,options);
        expect(prepared.rustEligible).toBe(true);
        return evaluatePreparedRust(prepared,input=>rust.request(input) as Promise<EvaluationPayload>);
      }});
      const summary=plan.placements.map(p=>p.drawables.map(d=>d.kind==="line"?[d.name,d.start,d.end]:[d.name,d.kind]));
      expect(summary).toEqual([
        [["Edge",{x:-15,y:40},{x:-5,y:40}],["Edge",{x:-5,y:40},{x:5,y:40}],
          ["X",{x:0,y:44},{x:2,y:44}],["Y",{x:0,y:46},{x:2,y:46}],
          ["X",{x:20,y:44},{x:22,y:44}],["Y",{x:20,y:46},{x:22,y:46}]],
        [["Edge",{x:100,y:170},{x:100,y:150}],["Edge",{x:100,y:190},{x:100,y:170}]],
        [["Edge",{x:180,y:40},{x:190,y:40}]]
      ]);
      const projections=projectOutputPlaces({compiledDocument:compiled,plan});
      expect(projections.map(p=>p.authored.origin?.text)).toEqual(["Outside.anchor","Outside.anchor","Outside.anchor"]);
      expect(projections[0]?.geometrySetTarget).toBeDefined();
      expect(projections[2]?.groupId).toBeDefined();
    }
    for(const invalid of ["Outside.Private","Outside.edge"]){
      const bad=await compile(root.replace("place All(origin:Outside.anchor","place All(origin:"+invalid));
      expect(bad.document).toBeNull();
      expect(bad.diagnostics.some(d=>d.code?.startsWith("place-origin-"))).toBe(true);
    }
    const incompatible=await compile(root.replace("place Outside(origin:Outside.anchor","place Outside(origin:N::A.anchor"));
    expect(incompatible.document).toBeNull();
    expect(incompatible.diagnostics.some(d=>d.code?.startsWith("place-origin-"))).toBe(true);
  }finally{rust.dispose();}
});

it("tiles a selected stroke at actual A4 boundaries without adding unselected or other-layer geometry",async()=>{
  const text=[
    "nui 1","layer Ink","layer Other","namespace N {",
    "line Wide in Ink=segment(start:(0,20),end:(210,20))",
    "line WrongLayer in Other=segment(start:(0,500),end:(500,500))","}",
    "line Unselected in Ink=segment(start:(0,700),end:(700,700))",
    "group Print=N::*","layout L {","place Print(at:(0,0))","}",
    "print P(layout:L,layers:[Ink],paper:a4,orientation:portrait,overlap:10)"
  ].join("\n");
  const compiled=compileDslDocument(text,{namespaceTransition:true});
  expect(compiled.diagnostics).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("invalid tile fixture");
  const binary=inject("rustStdioParityBinaryPath");
  if(typeof binary!=="string")throw Error("missing Rust stdio");
  const rust=new RustEvaluationProcess(binary);
  const dir=mkdtempSync(join(tmpdir(),"placement-tiles2967-"));
  try{
    const plan=await evaluateOutputPlan({compiledDocument:compiled,output:compiled.document.printOutputs[0]!,evaluate:async(elements,options)=>{
      const prepared=prepareRustEvaluation(elements,options);
      expect(prepared.rustEligible).toBe(true);
      return evaluatePreparedRust(prepared,input=>rust.request(input) as Promise<EvaluationPayload>);
    }});
    expect(plan.drawables).toMatchObject([{name:"Wide",start:{x:0,y:20},end:{x:210,y:20}}]);
    expect(plan.print).toMatchObject({paperWidthMm:210,paperHeightMm:297,strideXmm:190,strideYmm:277,columns:2,rows:1,
      pages:[{origin:{x:-10,y:-10}},{origin:{x:180,y:-10}}]});
    const file=join(dir,"tiles.pdf");
    expect(await rust.exportOutput({path:file,payload:plan.rustPayload})).toEqual({exported:true});
    const pdf=parsePdf(readFileSync(file));
    expect(pdf.pages.map(p=>p.box)).toEqual([[0,0,595.276,841.89],[0,0,595.276,841.89]]);
    for(const [index,page] of pdf.pages.entries()){
      const expected=index===0?[[10,30],[220,30]]:[[-180,30],[30,30]];
      const lineMatches=page.ops.some((op,i)=>op.op==="m"&&page.ops[i+1]?.op==="l"&&
        [op,page.ops[i+1]!].every((row,n)=>(row.args as number[]).every((v,axis)=>Math.abs(v*25.4/72-expected[n]![axis]!)<0.001)));
      expect(lineMatches).toBe(true);
      expect(page.ops.some((op,i)=>op.op==="re"&&page.ops[i+1]?.op==="W"&&page.ops[i+2]?.op==="n")).toBe(true);
    }
  }finally{rust.dispose();rmSync(dir,{recursive:true,force:true});}
});

it("rejects a failed selected dependency but allows an unrelated failed geometry",async()=>{
  const text=[
    "nui 1","line Rail=segment(start:(0,0),end:(10,0))",
    "line Parallel=segment(start:(0,2),end:(10,2))",
    "point Bad=intersection(line1:Rail,line2:Parallel)",
    "line Invalid=segment(start:Bad,end:(20,30))",
    "line Good=segment(start:(30,30),end:(40,30))",
    "group Selected=[Good,Invalid]","layout L {","place Selected(at:(0,0))","}","svg S(layout:L,layers:[default])"
  ].join("\n");
  const binary=inject("rustStdioParityBinaryPath");
  if(typeof binary!=="string")throw Error("missing Rust stdio");
  const rust=new RustEvaluationProcess(binary);
  try{
    const planFor=async(source:string)=>{
      const compiled=compileDslDocument(source,{namespaceTransition:true});
      expect(compiled.diagnostics).toEqual([]);
      if(!isLastGoodDslDocument(compiled))throw Error("invalid runtime failure fixture");
      return evaluateOutputPlan({compiledDocument:compiled,output:compiled.document.svgOutputs[0]!,evaluate:async(elements,options)=>{
        const prepared=prepareRustEvaluation(elements,options);
        expect(prepared.rustEligible).toBe(true);
        return evaluatePreparedRust(prepared,input=>rust.request(input) as Promise<EvaluationPayload>);
      }});
    };
    await expect(planFor(text)).rejects.toThrow(/Output evaluation failed/);
    const independent=await planFor(text.replace("[Good,Invalid]","[Good]"));
    expect(independent.drawables).toMatchObject([{name:"Good",start:{x:30,y:30},end:{x:40,y:30}}]);
  }finally{rust.dispose();}
});

it("preserves the internal namespace interpretation through the actual formal Example projection",()=>{
  const authored=compileDslDocument(source+"\nexample {\n point Far=coordinate(x:170,y:90)\n}",{namespaceTransition:true});
  expect(authored.diagnostics).toEqual([]);
  const formal=compileFormalOutputFor(authored);
  expect(formal.diagnostics).toEqual([]);
  if(!isLastGoodDslDocument(formal))throw Error("formal Group placement unavailable");
  expect(formal.sourceLexicalNamespace?.namespaceTransition).toBe(true);
  expect(formal.document.elements.some(row=>row.name==="Far")).toBe(false);
  expect(formal.document.layouts[0]?.placements[0]?.geometrySetTarget?.reference).toBe("G");
});

it("resolves an independent generated point origin without adding its owner to a selected Group",async()=>{
  const text=[
    "nui 1","point Base=coordinate(x:10,y:20)",
    "namespace N {","transformCopy Copy(startPoint:(0,0),endPoint:(5,0),parts:[Mark:Base])","}",
    "line Edge=segment(start:(20,20),end:(25,20))","group G=[Edge]",
    "layout L {","place G(origin: N::Copy.Mark,at:(100,50))","}","svg S(layout:L,layers:[default])"
  ].join("\n");
  const compiled=compileDslDocument(text,{namespaceTransition:true});
  expect(compiled.diagnostics).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("invalid generated origin");
  const binary=inject("rustStdioParityBinaryPath");
  if(typeof binary!=="string")throw Error("missing Rust stdio");
  const rust=new RustEvaluationProcess(binary);
  try{
    const plan=await evaluateOutputPlan({compiledDocument:compiled,output:compiled.document.svgOutputs[0]!,evaluate:async(elements,options)=>{
      const prepared=prepareRustEvaluation(elements,options);
      expect(prepared.rustEligible).toBe(true);
      return evaluatePreparedRust(prepared,input=>rust.request(input) as Promise<EvaluationPayload>);
    }});
    expect(plan.drawables).toMatchObject([{name:"Edge",start:{x:105,y:50},end:{x:110,y:50}}]);
    const receiver=text.lastIndexOf("N::Copy");
    const spelling=queryDslReferenceSpellingEdits({normalizedSource:text,sourceRevision:compiled.spans.sourceMap.sourceRevision},compiled,receiver+1);
    expect(spelling.expand).toEqual({from:receiver,to:receiver+7,expectedText:"N::Copy",newText:"::N::Copy"});
    const member=text.lastIndexOf("Mark");
    expect(createDslSemanticOccurrenceIndex(compiled).occurrences.some(row=>row.kind==="reference"&&row.from===member&&row.to===member+4)).toBe(true);
  }finally{rust.dispose();}
});

it("places mirrorCopy occurrences and active loop members without placing their source readers",async()=>{
  const text=[
    "nui 1","namespace N {","line Base=segment(start:(10,1),end:(15,1))",
    "line Mirror=mirrorCopy(axis1:(0,0),axis2:(0,10),baseLines:[Base])",
    "namespace Iter {","for i in range(min:1,max:2,step:1) {",
    "line Repeat=segment(start:(i*10,10),end:(i*10+2,10))","}","}",
    "namespace Branch {","if(false) {","line Inactive=segment(start:(50,50),end:(60,50))","}","}","}",
    "group Repeated=N::Iter::*","group Conditional=N::Branch::*",
    "group Selection=[N::Mirror,Repeated,Conditional]",
    "layout L {","place Selection(at:(50,20))","}","svg S(layout:L,layers:[default])"
  ].join("\n");
  const compiled=compileDslDocument(text,{namespaceTransition:true});
  expect(compiled.diagnostics).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("invalid mirror Group placement");
  const binary=inject("rustStdioParityBinaryPath");
  if(typeof binary!=="string")throw Error("missing Rust stdio");
  const rust=new RustEvaluationProcess(binary);
  try{
    const plan=await evaluateOutputPlan({compiledDocument:compiled,output:compiled.document.svgOutputs[0]!,evaluate:async(elements,options)=>{
      const prepared=prepareRustEvaluation(elements,options);
      expect(prepared.rustEligible).toBe(true);
      return evaluatePreparedRust(prepared,input=>rust.request(input) as Promise<EvaluationPayload>);
    }});
    expect(plan.drawables).toMatchObject([
      {name:"Mirror",kind:"joinedPath",segments:[{kind:"line",start:{x:40,y:21},end:{x:35,y:21}}]},
      {name:"Repeat",start:{x:60,y:30},end:{x:62,y:30}},
      {name:"Repeat",start:{x:70,y:30},end:{x:72,y:30}}
    ]);
  }finally{rust.dispose();}
});

it("does not silently omit a selected failed repetition, while empty/inactive or unrelated repetitions remain valid",async()=>{
  const sourceFor=(control:"failed"|"nested"|"empty"|"inactive"|"valid"|"failedCondition"|"nestedPartial"|"nestedEmpty"|"orderedNested"|"orderedEmpty",selected:boolean,layer:"Ink"|"Other",legacy=false)=>{
    const loop=[control==="empty"?"for i in Empty {":"for i in range(min:1,max:"+(control==="valid"?"2":control==="nestedPartial"?"if(j==1){2}else{Bad#x}":"Bad#x")+",step:1) {",
      "line BadLoop in "+layer+"=segment(start:"+(control==="empty"?"Bad":"(i,10)")+",end:(i+1,10))","}"];
    const body=control==="orderedNested"||control==="orderedEmpty"?
      [(control==="orderedEmpty"?"for j in Empty":"for j in range(min:1,max:2,step:1)")+" carry marker:number=0 {",...loop,"next marker=marker+1","}"]:
      control==="nested"||control==="nestedPartial"||control==="nestedEmpty"?[control==="nestedEmpty"?"for j in Empty {":"for j in range(min:1,max:2,step:1) {",...loop,"}"]:control==="inactive"?["if(false) {",...loop,"}"]:
      control==="failedCondition"?["if(Bad#x>0) {","line BadLoop in "+layer+"=segment(start:(1,10),end:(2,10))","}"]:loop;
    return ["nui 1","layer Ink","layer Other","const Empty:number[]=[]","line Rail=segment(start:(0,0),end:(10,0))",
      "line Parallel=segment(start:(0,2),end:(10,2))","point Bad=intersection(line1:Rail,line2:Parallel)",
      ...(legacy?["group Placed {","line Good in Ink=segment(start:(30,30),end:(40,30))",...body,"}"]:
        ["namespace N {",...body,"}","line Good in Ink=segment(start:(30,30),end:(40,30))",
        "group G=N::*","group Placed="+(selected?"[Good,G]":"[Good]")]),
      "layout L {","place Placed(at:(0,0))","}","svg S(layout:L,layers:[Ink])"].join("\n");
  };
  const binary=inject("rustStdioParityBinaryPath");
  if(typeof binary!=="string")throw Error("missing Rust stdio");
  const rust=new RustEvaluationProcess(binary);
  try{
    const planFor=async(text:string,legacy=false,native=true)=>{
      const compiled=compileDslDocument(text,legacy?{}:{namespaceTransition:true});
      expect(compiled.diagnostics).toEqual([]);
      if(!isLastGoodDslDocument(compiled))throw Error("invalid loop fixture");
      return evaluateOutputPlan({compiledDocument:compiled,output:compiled.document.svgOutputs[0]!,evaluate:async(elements,options)=>{
        const prepared=prepareRustEvaluation(elements,options);
        expect(prepared.rustEligible).toBe(true);
        const evaluated=await evaluatePreparedRust(prepared,input=>native?rust.request(input) as Promise<EvaluationPayload>:
          Promise.resolve(evaluateElementsReferencePayload(elements,options)));
        const loops=elements.filter(element=>element.type==="forGroup");
        if(text.includes("carry marker")) expect(prepared.input.bindingVersions?.forGroupOwners.map(owner=>owner.elementId)).toContain(loops[0]!.id);
        if(loops.length===2&&text.includes("for j in range")){
          expect(evaluated.errors.some(error=>error.generatedTemplateElementId===loops[1]!.id&&error.elementId!==loops[1]!.id)).toBe(true);
        }
        return evaluated;
      }});
    };
    await expect(planFor(sourceFor("failed",true,"Ink"))).rejects.toThrow(/Output evaluation failed/);
    await expect(planFor(sourceFor("nested",true,"Ink"))).rejects.toThrow(/Output evaluation failed/);
    await expect(planFor(sourceFor("nestedPartial",true,"Ink"))).rejects.toThrow(/Output evaluation failed/);
    await expect(planFor(sourceFor("orderedNested",true,"Ink"))).rejects.toThrow(/Output evaluation failed/);
    await expect(planFor(sourceFor("failedCondition",true,"Ink"))).rejects.toThrow(/Output evaluation failed/);
    expect(compileDslDocument(sourceFor("failed",true,"Ink",true)).diagnostics)
      .toContainEqual(expect.objectContaining({code:"namespace-group-block-retired",severity:"error"}));
    for(const [control,selected,layer] of [["failed",false,"Ink"],["failed",true,"Other"],["nested",false,"Ink"],["nested",true,"Other"],["nestedPartial",false,"Ink"],["empty",true,"Ink"],["nestedEmpty",true,"Ink"],["orderedNested",false,"Ink"],["orderedEmpty",true,"Ink"],["inactive",true,"Ink"]] as const){
      const plan=await planFor(sourceFor(control,selected,layer));
      expect(plan.drawables.map(d=>d.name)).toEqual(["Good"]);
    }
    const plan=await planFor(sourceFor("valid",true,"Ink"));
    expect(plan.drawables.map(d=>d.name)).toEqual(["Good","BadLoop","BadLoop"]);
    // Same exact producer-owned provenance on the TypeScript reference path.
    await expect(planFor(sourceFor("nested",true,"Ink"),false,false)).rejects.toThrow(/Output evaluation failed/);
    await expect(planFor(sourceFor("nestedPartial",true,"Ink"),false,false)).rejects.toThrow(/Output evaluation failed/);
    await expect(planFor(sourceFor("orderedNested",true,"Ink"),false,false)).rejects.toThrow(/Output evaluation failed/);
    for(const control of ["nested","nestedPartial","nestedEmpty","orderedNested","orderedEmpty"] as const){
      const reference=await planFor(sourceFor(control,control==="nestedEmpty"||control==="orderedEmpty","Ink"),false,false);
      expect(reference.drawables.map(d=>d.name)).toEqual(["Good"]);
    }
  }finally{rust.dispose();}
});

it("requires only reached controls of selected inactive occurrences, retaining executed condition failures",async()=>{
  const binary=inject("rustStdioParityBinaryPath");
  if(typeof binary!=="string")throw Error("missing Rust stdio");
  const rust=new RustEvaluationProcess(binary);
  const source=(control:string,loop:"ordered"|"nested"|"none",onElse:boolean)=>[
    "nui 1","layer Ink","line Rail=segment(start:(0,0),end:(10,0))",
    "line Parallel=segment(start:(0,2),end:(10,2))","point Bad=intersection(line1:Rail,line2:Parallel)",
    "namespace N {",
    ...(loop==="ordered"?["for j in range(min:1,max:2,step:1) carry marker:number=0 {"]:
      loop==="nested"?["for j in range(min:1,max:2,step:1) {","for k in range(min:1,max:2,step:1) {"]:[]),
    "if("+control+") {",...(onElse?["} else {"]:[]),"if(Bad#x>0) {",
    "line Broken in Ink=segment(start:(0,10),end:(1,10))","}","}",
    ...(loop==="ordered"?["next marker=marker+1","}"]:loop==="nested"?["}","}"]:[]),
    "}","line Good in Ink=segment(start:(30,30),end:(40,30))","group Part=N::*","group Selected=[Good,Part]",
    "layout L {","place Selected(at:(0,0))","}","svg S(layout:L,layers:[Ink])"
  ].join("\n");
  try{
    for(const native of [true,false]){
      for(const loop of ["ordered","nested","none"] as const){
        for(const onElse of [false,true]){
          for(const active of [false,true]){
            const text=source(String(onElse!==active),loop,onElse);
            const compiled=compileDslDocument(text,{namespaceTransition:true});
            expect(compiled.diagnostics).toEqual([]);
            if(!isLastGoodDslDocument(compiled))throw Error("invalid conditional fixture");
            const promise=evaluateOutputPlan({compiledDocument:compiled,output:compiled.document.svgOutputs[0]!,evaluate:async(elements,options)=>{
              const prepared=prepareRustEvaluation(elements,options);
              expect(prepared.rustEligible).toBe(true);
              const result=await evaluatePreparedRust(prepared,input=>native?rust.request(input) as Promise<EvaluationPayload>:
                Promise.resolve(evaluateElementsReferencePayload(elements,options)));
              expect(result.errors.some(error=>error.elementName==="Bad")).toBe(true);
              const outcomes=[...result.conditionEvaluationTraces!.values()].map(trace=>trace.finalEvaluation.status);
              expect(outcomes.includes("error")).toBe(active);
              return result;
            }});
            if(active) await expect(promise).rejects.toThrow(/Output evaluation failed/);
            else expect((await promise).drawables.map(d=>d.name)).toEqual(["Good"]);
          }
        }
      }
      // Two concrete iterations, one reached failure and one pruned branch.
      // No suppression can be based on the template's first trace alone.
      for(const condition of ["j==1","j==2"]){
        const compiled=compileDslDocument(source(condition,"ordered",false),{namespaceTransition:true});
        expect(compiled.diagnostics).toEqual([]);
        if(!isLastGoodDslDocument(compiled))throw Error("invalid mixed occurrence fixture");
        await expect(evaluateOutputPlan({compiledDocument:compiled,output:compiled.document.svgOutputs[0]!,evaluate:async(elements,options)=>{
          const prepared=prepareRustEvaluation(elements,options);
          expect(prepared.rustEligible).toBe(true);
          return evaluatePreparedRust(prepared,input=>native?rust.request(input) as Promise<EvaluationPayload>:
            Promise.resolve(evaluateElementsReferencePayload(elements,options)));
        }})).rejects.toThrow(/Output evaluation failed/);
      }
      // No authoritative reached-node receipt: retain the conservative roots.
      const compiled=compileDslDocument(source("false","ordered",false),{namespaceTransition:true});
      expect(compiled.diagnostics).toEqual([]);
      if(!isLastGoodDslDocument(compiled))throw Error("invalid missing trace fixture");
      await expect(evaluateOutputPlan({compiledDocument:compiled,output:compiled.document.svgOutputs[0]!,evaluate:async(elements,options)=>{
        const prepared=prepareRustEvaluation(elements,options);
        const result=await evaluatePreparedRust(prepared,input=>native?rust.request(input) as Promise<EvaluationPayload>:
          Promise.resolve(evaluateElementsReferencePayload(elements,options)));
        return {...result,conditionEvaluationTraces:new Map()};
      }})).rejects.toThrow(/Output evaluation failed/);
    }
  }finally{rust.dispose();}
});

it("reveals exactly the generated members of a Group through actual Rust Output Plan provenance",async()=>{
  const source=[
    "nui 1","namespace G {","for i in range(min:0,max:1,step:1) {","line A=segment(start:(0,i),end:(10,i))","}","}",
    "namespace Other {","for i in range(min:0,max:1,step:1) {","line A=segment(start:(20,i),end:(30,i))","}","}",
    "group Parts=G::*","group OtherParts=Other::*","group All=[Parts,OtherParts]","layout L {","place All(at:(0,0))","place Parts(at:(0,10))","}",
    "svg S(layout:L,layers:[default],margin:0)"
  ].join("\n");
  const compiled=compileDslDocument(source,{namespaceTransition:true});
  expect(compiled.diagnostics).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("invalid Group placement");
  const sourceTarget=queryDslOutputPreviewRevealSourceTarget({source:{normalizedSource:source,sourceRevision:compiled.spans.sourceMap.sourceRevision},compiled,position:source.indexOf("group Parts")+7});
  if(sourceTarget.status!=="resolved"||sourceTarget.target.kind!=="geometrySet")throw Error("no Group source target");
  const projected=projectDslOutputPreviewRevealRuntimeTarget({target:sourceTarget.target,compiled,elements:compiled.document.elements});
  if(projected.status!=="resolved")throw Error("no Group projection");
  const binary=inject("rustStdioParityBinaryPath");if(typeof binary!=="string")throw Error("missing Rust stdio");
  const rust=new RustEvaluationProcess(binary);
  try{
    const plan=await evaluateOutputPlan({compiledDocument:compiled,output:compiled.document.svgOutputs[0]!,evaluate:async(elements,options)=>{
      const prepared=prepareRustEvaluation(elements,options);
      expect(prepared.rustEligible).toBe(true);
      return evaluatePreparedRust(prepared,input=>rust.request(input) as Promise<EvaluationPayload>);
    }});
    expect(plan.placements.map(p=>p.drawables.length)).toEqual([4,2]);
    const expected=[...plan.placements[0]!.drawables.slice(0,2),...plan.placements[1]!.drawables];
    const received=JSON.parse(JSON.stringify(plan)) as typeof plan;
    for(const current of [plan,received,rebuildOutputPlanFromResolvedPlacements(received,received.placements)]){
      const reveal=resolveOutputPreviewReveal({target:projected.target,elements:compiled.document.elements,plans:[current],selectedOutputKey:null});
      expect(reveal).toMatchObject({status:"resolved",highlightedDrawables:expected});
      expect(current.rustPayload).toEqual(plan.rustPayload);
      expect(current.rustPayload).not.toHaveProperty("generatedTemplateEntries");
    }
  }finally{rust.dispose();}
});
