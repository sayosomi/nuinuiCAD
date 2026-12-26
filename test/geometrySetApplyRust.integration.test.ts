import { analyzeMultiDocumentModuleSemantics,buildMultiDocumentImportGraph,documentIdFromHost,moduleDeclarationContributor,savedSourceFingerprintFromHost } from "@nuinuicad/nui-language/workspace";
import { expect,inject,it } from "vitest";
import { compileDslDocument,createModuleRuntimeContext } from "@nuinuicad/nui-language";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { evaluateElements } from "../src/geometry/evaluate";
import { evaluatePreparedRust,prepareRustEvaluation } from "../src/geometry/rustEvaluationRunner";
import { RustEvaluationProcess } from "../src/node/rustEvaluationProcess";
import type { EvaluationPayload } from "../src/geometry/evaluationPayload";
import { effectiveDrawingModifierResolutionsFromResult } from "../src/model/drawingModifierInspectionRuntime";
import { projectCanvasLayerPresentation } from "../src/model/canvasLayerPresentation";
import { evaluateOutputPlan } from "../src/output/outputCore";
import { parsePdf } from "./pdfArtifactInspector";
import { mkdtempSync,readFileSync,rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const styles=["layer Draft","layer Finish","style Thick {","width: 5px,","}","style Red {","color: #cc1122,","}","style Blue {","color: #1234ee,","}"];
const pattern=(applies:boolean)=>[
  "nui 1",...styles,"namespace Pattern {",
  ...(applies?["group Both=[A,B]","apply Both(layer:Draft,style:Blue)"]:[]),
  applies?"line A[Thick,Red] in Finish=segment(start:(0,0),end:(10,0))":"line A[Thick,Blue] in Draft=segment(start:(0,0),end:(10,0))",
  applies?"line B[Thick] in default=segment(start:(0,10),end:(10,10))":"line B[Blue,Thick] in default=segment(start:(0,10),end:(10,10))",
  ...(applies?["group OnlyA=[A]","apply OnlyA(style:Blue)","apply OnlyA(layer:Draft)"]:[]),
  "namespace Repeated {","for i in range(min:1,max:2,step:1) {",
  applies?"line X[Thick,Red]=segment(start:(i*20,0),end:(i*20+10,0))":"line X[Thick,Blue] in Draft=segment(start:(i*20,0),end:(i*20+10,0))",
  applies?"line Y[Thick,Red]=segment(start:(i*20,2),end:(i*20+10,2))":"line Y[Thick,Blue] in Draft=segment(start:(i*20,2),end:(i*20+10,2))",
  "}","}",...(applies?["group Repeats=Repeated::*","apply Repeats(layer:Draft,style:Blue)"]:[]),
  "line Independent[Red] in Finish=segment(start:(99,0),end:(109,0))",
  "}","group Placed=Pattern::*","layout L {","place Placed(at:(0,0))","}",
  "svg DraftSvg(layout:L,layers:[Draft],margin:1)","svg DefaultSvg(layout:L,layers:[default],margin:1)"
].join("\n");

const compileStyleDocument=async(source:string, mode:"standalone"|"graph"|"saved")=>{
  if(mode==="standalone")return compileDslDocument(source,{namespaceTransition:true});
  const rootId=documentIdFromHost("file:///tmp/style-identity/root.nui"),libId=documentIdFromHost("file:///tmp/style-identity/lib.nui");
  const text=mode==="saved"?source.replace("nui 1", 'nui 1\nimport "./lib.nui" as lib'):source;
  const graph=await buildMultiDocumentImportGraph({namespaceTransition:true,declarationContributors:[moduleDeclarationContributor],
    root:{kind:"root-current",documentId:rootId,normalizedSource:text,sourceRevision:1},
    loader:{async loadSavedDependency(){return{status:"loaded",snapshot:{kind:"dependency-saved",documentId:libId,normalizedSource:"nui 1\nexport record P(v:number)",savedSourceFingerprint:savedSourceFingerprintFromHost("1")}}}}});
  expect(graph.valid).toBe(true);
  const runtime=createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph));
  expect(runtime.valid).toBe(true);
  const artifact=graph.nodes.get(rootId)!.artifact;
  return compileDslDocument(text,{namespaceTransition:true,sourceRevision:1,preparsed:artifact.parsed,
    assignedStatementIds:artifact.statementIdByStatementIndex,moduleRuntimeContext:runtime});
};

it.each(["standalone","graph","saved"] as const)("applies ordered layer/style contributions to Rust/TS, generated rows, Canvas membership and formal SVG (%s)",async mode=>{
  const binary=inject("rustStdioParityBinaryPath");
  if(typeof binary!=="string")throw Error("missing Rust stdio path");
  const rust=new RustEvaluationProcess(binary);
  const dir=mkdtempSync(join(tmpdir(),"apply2966-"));
  const fixed=(hex:string)=>({kind:"fixed",hex});
  const summary=[];
  try{
    for(const applied of [true,false]){
      const compiled=await compileStyleDocument(pattern(applied),mode);
      expect(compiled.diagnostics).toEqual([]);
      if(!isLastGoodDslDocument(compiled))throw Error("invalid attribute fixture");
      const {elements,evaluationLimitIndex}=compiled.document;
      const options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex});
      const prepared=prepareRustEvaluation(elements,options);
      expect(prepared.rustEligible).toBe(true);
      for(const result of [evaluateElements(elements,options),await evaluatePreparedRust(prepared,input=>rust.request(input) as Promise<EvaluationPayload>)]){
        expect(result.errors).toEqual([]);
        const canvas=projectCanvasLayerPresentation({compiledDocument:compiled,moduleMaterialization:compiled.moduleMaterialization,elements,evaluation:result,sourceVisibility:true});
        const rows=[...result.computedGeometry.values()].filter(g=>g.kind==="line");
        const names=rows.map(g=>g.name);
        expect(names).toHaveLength(7);
        for(const geometry of rows){
          const independent=geometry.name==="Independent";
          expect(result.effectiveDrawingModifierStrokes?.get(geometry.elementId)).toMatchObject({color:fixed(independent?"#cc1122":"#1234ee"),widthPx:independent?1:5});
          const layer=canvas.layers.find(row=>row.id===canvas.layerIdByElementId.get(geometry.elementId));
          expect(layer?.name).toBe(independent?"Finish":geometry.name==="B"?"default":"Draft");
        }
      }
      const plans=[];
      for(const output of compiled.document.svgOutputs){
        const plan=await evaluateOutputPlan({compiledDocument:compiled,output,evaluate:async (elements,options)=>{
          const prepared=prepareRustEvaluation(elements,options);
          expect(prepared.rustEligible).toBe(true);
          return evaluatePreparedRust(prepared,input=>rust.request(input) as Promise<EvaluationPayload>);
        }});
        const file=join(dir,output.name+".svg");
        expect(await rust.exportOutput({path:file,payload:plan.rustPayload})).toEqual({exported:true});
        const xml=new DOMParser().parseFromString(readFileSync(file,"utf8"),"image/svg+xml");
        expect(xml.querySelector("parsererror")).toBeNull();
        const paths=[...xml.querySelectorAll('path[stroke][fill="none"]')];
        expect(paths).toHaveLength(output.name==="DraftSvg"?5:1);
        expect(paths.every(path=>path.getAttribute("stroke")?.toLowerCase()==="#1234ee")).toBe(true);
        plans.push(paths.map(path=>[path.getAttribute("d"),path.getAttribute("stroke-width"),path.getAttribute("stroke")]));
      }
      summary.push(plans);
    }
    expect(summary[0]).toEqual(summary[1]);
  }finally{rust.dispose();rmSync(dir,{recursive:true,force:true});}
});

it.each([1,5])("uses the caller Layer owner and parameter-bound Style of each saved Module instance at depth %i",async depth=>{
  const scopes=["Pattern",...Array.from({length:depth-1},(_,i)=>"N"+i)];
  const prefix=scopes.join("::");
  const library=[
    "nui 1","module Leaf(dx:number) {","layer Inner","style Thick {","width: 5px,","}",
    "line Edge[Thick] in Inner=segment(start:(dx,0),end:(dx+10,0))","}",
    "export module Outer(dx:number,tone:string) {","layer Ink","style Tint {","color: tone,","}",
    "namespace Shape {","instance Nested=Leaf(dx:dx)","}","group Parts=Shape::*",
    "apply Parts(layer:Ink,style:Tint)","export { layer ink: layer Ink }","}"
  ].join("\n");
  const source=[
    "nui 1",'import "./lib.nui" as lib',"layer Finish","style Blue {","color: #1234ee,","}",
    ...scopes.map(name=>"namespace "+name+" {"),'instance A=lib::Outer(dx:0,tone:"#dd1122")','instance B=lib::Outer(dx:20,tone:"#228833")','instance C=lib::Outer(dx:40,tone:"#aa7700")',...scopes.map(()=>"}"),
    `group OnlyA=[${prefix}::A]`,`group OnlyC=[${prefix}::C]`,
    "apply OnlyA(style:Blue)","apply OnlyC(layer:Finish)",
    "group Placed=Pattern::*","layout L {","place Placed(at:(0,0))","}",
    `svg AInk(layout:L,layers:[${prefix}::A.ink],margin:1)`,`svg BInk(layout:L,layers:[${prefix}::B.ink],margin:1)`,
    "svg FinishSvg(layout:L,layers:[Finish],margin:1)"
  ].join("\n");
  const rootId=documentIdFromHost("file:///tmp/apply/root.nui"),libId=documentIdFromHost("file:///tmp/apply/lib.nui");
  const graph=await buildMultiDocumentImportGraph({namespaceTransition:true,declarationContributors:[moduleDeclarationContributor],
    root:{kind:"root-current",documentId:rootId,normalizedSource:source,sourceRevision:1},
    loader:{async loadSavedDependency(){return{status:"loaded",snapshot:{kind:"dependency-saved",documentId:libId,normalizedSource:library,savedSourceFingerprint:savedSourceFingerprintFromHost("1")}}}}});
  expect(graph.valid).toBe(true);
  const runtime=createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph));
  expect(runtime.valid).toBe(true);
  const artifact=graph.nodes.get(rootId)!.artifact;
  const compiled=compileDslDocument(source,{namespaceTransition:true,sourceRevision:1,preparsed:artifact.parsed,
    assignedStatementIds:artifact.statementIdByStatementIndex,moduleRuntimeContext:runtime});
  expect(compiled.diagnostics).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("invalid saved Module fixture");
  const {elements,evaluationLimitIndex}=compiled.document;
  const options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex});
  const prepared=prepareRustEvaluation(elements,options);
  expect(prepared.rustEligible).toBe(true);
  const binary=inject("rustStdioParityBinaryPath");
  if(typeof binary!=="string")throw Error("missing Rust stdio path");
  const rust=new RustEvaluationProcess(binary);
  try{
    for(const result of [evaluateElements(elements,options),await evaluatePreparedRust(prepared,input=>rust.request(input) as Promise<EvaluationPayload>)]){
      expect(result.errors).toEqual([]);
      const canvas=projectCanvasLayerPresentation({compiledDocument:compiled,moduleMaterialization:compiled.moduleMaterialization,elements,evaluation:result,sourceVisibility:true});
      for(const [name,color,layer] of [["A","#1234ee","Ink"],["B","#228833","Ink"],["C","#aa7700","Finish"]] as const){
        const instance=elements.find(e=>e.name===name)!;
        const path=compiled.moduleMaterialization!.originByRuntimeElementId.get(instance.id)!.runtimeInstancePath!;
        const edge=elements.find(e=>e.name==="Edge"&&compiled.moduleMaterialization!.originByRuntimeElementId.get(e.id)?.runtimeInstancePath?.[0]===path[0])!;
        expect(edge.effectiveApplyLayer?.layerName).toBe(layer);
        expect(edge.effectiveApplyLayer?.ownerInstancePath).toEqual(name==="C"?[]:path);
        expect(edge.effectiveApplyLayer?.layerDocumentId).toBe(name==="C"?rootId:libId);
        expect(result.effectiveDrawingModifierStrokes?.get(edge.id)).toMatchObject({widthPx:5,color:{kind:"fixed",hex:color}});
        expect(canvas.layers.find(row=>row.id===canvas.layerIdByElementId.get(edge.id))?.name).toBe(layer);
      }
      const ids=elements.filter(e=>e.name==="Edge").map(e=>canvas.layerIdByElementId.get(e.id));
      expect(new Set(ids).size).toBe(3);
    }
    for(const [i,output] of compiled.document.svgOutputs.entries()){
      const plan=await evaluateOutputPlan({compiledDocument:compiled,output,evaluate:async (elements,options)=>{
        const prepared=prepareRustEvaluation(elements,options);
        expect(prepared.rustEligible).toBe(true);
        return evaluatePreparedRust(prepared,input=>rust.request(input) as Promise<EvaluationPayload>);
      }});
      expect(plan.drawables).toHaveLength(1);
      const id=plan.drawables[0]!.elementId;
      const geometry=elements.find(e=>e.id===id)!;
      const owner=compiled.moduleMaterialization!.originByRuntimeElementId.get(geometry.id)!;
      const instance=elements.find(e=>e.name===["A","B","C"][i])!;
      expect(owner.runtimeInstancePath?.[0]).toBe(compiled.moduleMaterialization!.originByRuntimeElementId.get(instance.id)?.runtimeInstancePath?.[0]);
    }
  }finally{rust.dispose();}
});

it("applies branch/loop-local attributes to their own concrete occurrences and refuses crossing dynamic scopes",async()=>{
  const text=[
    "nui 1",...styles,
    "for i in range(min:1,max:2,step:1) {",
    "line A[Thick,Red]=segment(start:(i*10,0),end:(i*10+2,0))","group Local=[A]","apply Local(layer:Draft,style:Blue)","}",
    "if (false) {","line Dormant[Red]=segment(start:(99,0),end:(100,0))","group DormantSet=[Dormant]","apply DormantSet(layer:Draft,style:Blue)","}",
    "line Outside[Red]=segment(start:(80,0),end:(81,0))","group OutsideSet=[Outside]"
  ].join("\n");
  const compiled=compileDslDocument(text,{namespaceTransition:true});
  expect(compiled.diagnostics).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("invalid fixture");
  const {elements,evaluationLimitIndex}=compiled.document;
  const options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex});
  const prepared=prepareRustEvaluation(elements,options);
  expect(prepared.rustEligible).toBe(true);
  const binary=inject("rustStdioParityBinaryPath");
  if(typeof binary!=="string")throw Error("missing Rust stdio path");
  const rust=new RustEvaluationProcess(binary);
  try{
    for(const result of [evaluateElements(elements,options),await evaluatePreparedRust(prepared,input=>rust.request(input) as Promise<EvaluationPayload>)]){
      expect(result.errors).toEqual([]);
      const actual=[...result.computedGeometry.values()];
      expect(actual.map(g=>g.name)).toEqual(["[i=1] A","[i=2] A","Outside"]);
      for(const geometry of actual){
        expect(result.effectiveDrawingModifierStrokes?.get(geometry.elementId)).toMatchObject({
          widthPx:geometry.name==="Outside"?1:5,
          color:{kind:"fixed",hex:geometry.name==="Outside"?"#cc1122":"#1234ee"}
        });
      }
    }
  }finally{rust.dispose();}
  const invalid=compileDslDocument(text+"\nif (false) {\napply OutsideSet(style:Blue)\n}",{namespaceTransition:true});
  expect(invalid.document).toBeNull();
  expect(invalid.diagnostics.map(d=>d.code)).toContain("geometry-set-apply-cross-control-scope");
});

it("honors extract/transformCopy part direct attributes in the same ordered projection",async()=>{
  const text=[
    "nui 1",...styles,"line Seed=segment(start:(0,0),end:(10,0))",
    "group CutSet=[Cut.Part]","apply CutSet(style:Blue)",
    "extract Cut[Thick,Red] in Finish(source:Seed,parts:[Part[Red] in default:start..end])",
    "apply CutSet(layer:Draft)",
    "transformCopy Copy[Thick,Red](startPoint:(0,0),endPoint:(0,10),parts:[Part[Blue] in Finish:Seed])",
    "group CopySet=[Copy.Part]","apply CopySet(style:Red)"
  ].join("\n");
  const compiled=compileDslDocument(text,{namespaceTransition:true});
  expect(compiled.diagnostics).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("invalid fixture");
  const {elements,evaluationLimitIndex}=compiled.document;
  const parts=elements.filter(e=>e.name==="Part");
  expect(parts).toHaveLength(2);
  const options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex});
  const prepared=prepareRustEvaluation(elements,options);
  expect(prepared.rustEligible).toBe(true);
  const binary=inject("rustStdioParityBinaryPath");
  if(typeof binary!=="string")throw Error("missing Rust stdio");
  const rust=new RustEvaluationProcess(binary);
  try{
    for(const result of [evaluateElements(elements,options),await evaluatePreparedRust(prepared,input=>rust.request(input) as Promise<EvaluationPayload>)]){
      expect(result.errors).toEqual([]);
      for(const [i,part] of parts.entries()){
        expect(result.effectiveDrawingModifierStrokes?.get(part.id)).toMatchObject({widthPx:5,color:{kind:"fixed",hex:"#cc1122"}});
        const canvas=projectCanvasLayerPresentation({compiledDocument:compiled,elements,evaluation:result,sourceVisibility:true});
        const row=canvas.layers.find(layer=>layer.id===canvas.layerIdByElementId.get(part.id));
        expect(row?.name).toBe(i===0?"Draft":"Finish");
      }
    }
  }finally{rust.dispose();}
});

it("treats a mirrorCopy preview like the same direct Style assignment without altering its source geometry",async()=>{
  const binary=inject("rustStdioParityBinaryPath");
  if(typeof binary!=="string")throw Error("missing Rust stdio");
  const rust=new RustEvaluationProcess(binary);
  const samples=[];
  try{
    for(const applied of [true,false]){
      const text=["nui 1",...styles.slice(2),
        "line Seed[Thick,Red]=segment(start:(10,0),end:(15,0))",
        applied?"line Mirror=mirrorCopy(axis1:(0,0),axis2:(0,10),baseLines:[Seed])":"line Mirror[Blue]=mirrorCopy(axis1:(0,0),axis2:(0,10),baseLines:[Seed])",
        ...(applied?["group Mirrors=[Mirror]","apply Mirrors(style:Blue)"]:[])
      ].join("\n");
      const compiled=compileDslDocument(text,{namespaceTransition:true});
      // Only the existing unused-style warning is admissible if a style is
      // unused by this particular comparison input.
      expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
      if(!isLastGoodDslDocument(compiled))throw Error("invalid fixture");
      const {elements,evaluationLimitIndex}=compiled.document;
      const mirror=elements.find(e=>e.name==="Mirror")!,seed=elements.find(e=>e.name==="Seed")!;
      const options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex});
      const prepared=prepareRustEvaluation(elements,options);
      expect(prepared.rustEligible).toBe(true);
      for(const result of [evaluateElements(elements,options),await evaluatePreparedRust(prepared,input=>rust.request(input) as Promise<EvaluationPayload>)]){
        expect(result.errors).toEqual([]);
        expect(result.effectiveDrawingModifierStrokes?.get(seed.id)).toMatchObject({widthPx:5,color:{kind:"fixed",hex:"#cc1122"}});
        expect(result.effectiveDrawingModifierStrokes?.get(mirror.id)?.color).toEqual({kind:"fixed",hex:"#1234ee"});
        const groups=result.mirrorCopyPreviews?.get(mirror.id)?.groups;
        expect(groups).toHaveLength(1);
        expect(groups?.[0]?.segments[0]?.start.x).toBe(-10);
        samples.push(groups?.map(({sourceElementId,...group})=>({...group,source:sourceElementId===seed.id})));
      }
    }
    for(const sample of samples)expect(sample).toEqual(samples[0]);
  }finally{rust.dispose();}
});

it("uses the applied effective paint as the source of a dependent Style before building the dependency graph",async()=>{
  const source=[
    "nui 1","style Red {","color: #cc1122,","}","style Green {","color: #228833,","}",
    "style Relay {","color: A#style#color,","}",
    "line A[Red]=segment(start:(0,0),end:(10,0))","line B=segment(start:(0,2),end:(10,2))",
    "group GA=[A]","group GB=[B]","apply GA(style:Green)","apply GB(style:Relay)"
  ].join("\n");
  const compiled=compileDslDocument(source,{namespaceTransition:true});
  expect(compiled.diagnostics).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("invalid dependent attribute fixture");
  const {elements,evaluationLimitIndex}=compiled.document;
  const options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex});
  const prepared=prepareRustEvaluation(elements,options);
  expect(prepared.rustEligible).toBe(true);
  const binary=inject("rustStdioParityBinaryPath");
  if(typeof binary!=="string")throw Error("missing Rust stdio");
  const rust=new RustEvaluationProcess(binary);
  try{
    for(const result of [evaluateElements(elements,options),await evaluatePreparedRust(prepared,input=>rust.request(input) as Promise<EvaluationPayload>)]){
      expect(result.errors).toEqual([]);
      for(const element of elements)expect(result.effectiveDrawingModifierStrokes?.get(element.id)?.color).toEqual({kind:"fixed",hex:"#228833"});
    }
  }finally{rust.dispose();}
});

it("materializes parameter-bound preview-owner fill separately for every evaluated Module instance",async()=>{
  const binary=inject("rustStdioParityBinaryPath");
  if(typeof binary!=="string")throw Error("missing Rust stdio");
  const rust=new RustEvaluationProcess(binary);
  try{
    for(const applied of [true,false]){
      const source=[
        "nui 1","module Ear(paint:string?) {","style Tint {","width:0px,","fill:paint,","}",
        "point Axis1=coordinate(x:0,y:0)","point Axis2=coordinate(x:0,y:20)",
        "line A=segment(start:(10,0),end:(20,0))","line B=segment(start:(20,0),end:(15,10))",
        "line C=segment(start:(15,10),end:(10,0))","if(paint != none) {","namespace Colored {",
        applied?"line Outline=join(paths:[A,B,C],closed:true)":"line Outline[Tint]=join(paths:[A,B,C],closed:true)",
        applied?"line Mirror=mirrorCopy(axis1:Axis1,axis2:Axis2,baseLines:[Outline])":"line Mirror[Tint]=mirrorCopy(axis1:Axis1,axis2:Axis2,baseLines:[Outline])",
        "}",...(applied?["group Both=Colored::*","apply Both(style:Tint)"]:[]),"}","}",
        'instance Left=Ear(paint:"#d0fbb2")','instance Right=Ear(paint:"#aa1122")',"instance Empty=Ear(paint:none)"
      ].join("\n");
      const compiled=compileDslDocument(source,{namespaceTransition:true});
      expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
      if(!isLastGoodDslDocument(compiled))throw Error("invalid preview paint fixture");
      const {elements,evaluationLimitIndex}=compiled.document;
      const options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex});
      const prepared=prepareRustEvaluation(elements,options);
      expect(prepared.rustEligible).toBe(true);
      for(const result of [evaluateElements(elements,options),await evaluatePreparedRust(prepared,input=>rust.request(input) as Promise<EvaluationPayload>)]){
        expect(result.errors).toEqual([]);
        const previews=[...result.mirrorCopyPreviews!.entries()];
        expect(previews).toHaveLength(2);
        expect(previews.map(([,preview])=>preview.groups[0]?.fill?.color)).toEqual([
          {kind:"fixed",hex:"#d0fbb2"},{kind:"fixed",hex:"#aa1122"}
        ]);
        for(const [id,preview] of previews){
          expect(preview.groups).toHaveLength(1);
          expect(preview.groups[0]?.segments[0]?.start.x).toBe(-10);
          const paint=preview.groups[0]!.fill?.color;
          expect(effectiveDrawingModifierResolutionsFromResult(result).get(id)?.fill.value).toEqual(paint);
          expect(effectiveDrawingModifierResolutionsFromResult(result).get(preview.groups[0]!.sourceElementId!)?.fill.value).toEqual(paint);
        }
      }
    }
  }finally{rust.dispose();}
});

it("keeps layer captions distinct for same-named Module receivers under arbitrary namespace depth",async()=>{
  const rootId=documentIdFromHost("file:///tmp/captions/root.nui"),libId=documentIdFromHost("file:///tmp/captions/lib.nui");
  const library=["nui 1","export module Tile(x:number) {","namespace Inner {","layer Ink",
    "line Edge in Ink=segment(start:(x,0),end:(x+5,0))","}","}"].join("\n");
  const source=["nui 1",'import "./lib.nui" as lib',
    ...["One","Two"].flatMap((name,i)=>["namespace "+name+" {","namespace N1 {","namespace N2 {","namespace N3 {","namespace N4 {",
      "instance I=lib::Tile(x:"+i*20+")","}","}","}","}","}"])
  ].join("\n");
  const graph=await buildMultiDocumentImportGraph({namespaceTransition:true,declarationContributors:[moduleDeclarationContributor],
    root:{kind:"root-current",documentId:rootId,normalizedSource:source,sourceRevision:1},
    loader:{async loadSavedDependency(){return{status:"loaded",snapshot:{kind:"dependency-saved",documentId:libId,normalizedSource:library,savedSourceFingerprint:savedSourceFingerprintFromHost("1")}}}}});
  expect(graph.valid).toBe(true);
  const runtime=createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph));
  const artifact=graph.nodes.get(rootId)!.artifact;
  const compiled=compileDslDocument(source,{namespaceTransition:true,sourceRevision:1,preparsed:artifact.parsed,
    assignedStatementIds:artifact.statementIdByStatementIndex,moduleRuntimeContext:runtime});
  expect(compiled.diagnostics).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("invalid namespace layer fixture");
  const {elements,evaluationLimitIndex}=compiled.document;
  const options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex});
  const prepared=prepareRustEvaluation(elements,options);
  expect(prepared.rustEligible).toBe(true);
  const binary=inject("rustStdioParityBinaryPath");
  if(typeof binary!=="string")throw Error("missing Rust stdio");
  const rust=new RustEvaluationProcess(binary);
  try{
    const evaluation=await evaluatePreparedRust(prepared,input=>rust.request(input) as Promise<EvaluationPayload>);
    expect(evaluation.errors).toEqual([]);
    const canvas=projectCanvasLayerPresentation({compiledDocument:compiled,moduleMaterialization:compiled.moduleMaterialization,elements,evaluation,sourceVisibility:true});
    const edges=elements.filter(e=>e.name==="Edge");
    expect(edges).toHaveLength(2);
    const rows=edges.map(edge=>canvas.layers.find(row=>row.id===canvas.layerIdByElementId.get(edge.id))!);
    expect(rows.map(row=>row.label)).toEqual(["One::N1::N2::N3::N4::I / Module Tile / Namespace Inner / Ink",
      "Two::N1::N2::N3::N4::I / Module Tile / Namespace Inner / Ink"]);
    expect(new Set(rows.map(row=>row.id)).size).toBe(2);
    const overrides=new Map([[rows[0]!.id,{rowId:rows[0]!.id,sourceVisible:true,visible:false}]]);
    const updated=projectCanvasLayerPresentation({compiledDocument:compiled,moduleMaterialization:compiled.moduleMaterialization,elements,evaluation,sourceVisibility:true,viewOverrides:overrides});
    expect(updated.hiddenLayerIds).toEqual(new Set([rows[0]!.id]));
  }finally{rust.dispose();}
});

it.each(["graph","saved"] as const)("uses exact root and same-named namespace styles without a Module instance (%s)",async mode=>{
  const prefix=["N","D1","D2","D3","D4"];
  const source=["nui 1","style Ink {","width: 2px,","}","line Root=segment(start:(0,0),end:(10,0))","group RootSet=[Root]","apply RootSet(style: Ink)",
    ...prefix.map(n=>"namespace "+n+" {"),"style Ink {","width: 7px,","}","line Nested=segment(start:(0,4),end:(10,4))",
    "group NestedSet=[Nested]","apply NestedSet(style: Ink)",...prefix.map(()=>"}"),
    "group All=[RootSet,N::D1::D2::D3::D4::NestedSet]","layout L {","place All(at:(0,0))","}",
    "svg Preview(layout:L,layers:[default],margin:1)","print Paper(layout:L,layers:[default],paper:a4,overlap:0)"].join("\n");
  const compiled=await compileStyleDocument(source,mode);
  expect(compiled.diagnostics).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("missing style document");
  const binary=inject("rustStdioParityBinaryPath");
  if(typeof binary!=="string")throw Error("missing native binary");
  const rust=new RustEvaluationProcess(binary);
  const dir=mkdtempSync(join(tmpdir(),"style3182-"));
  try{
    const elements=compiled.document.elements;
    const options=buildEvaluationOptions({compiledDocument:compiled});
    const native=async()=>evaluatePreparedRust(prepareRustEvaluation(elements,options),input=>rust.request(input) as Promise<EvaluationPayload>);
    for(const result of [evaluateElements(elements,options),await native()]){
      expect(result.errors).toEqual([]);
      const strokes=[...result.computedGeometry.values()].filter(g=>g.kind==="line").map(g=>[g.name,result.effectiveDrawingModifierStrokes?.get(g.elementId)?.widthPx]);
      expect(strokes).toEqual([["Root",2],["Nested",7]]);
    }
    for(const output of [...compiled.document.svgOutputs,...compiled.document.printOutputs]){
      const plan=await evaluateOutputPlan({compiledDocument:compiled,output,evaluate:async(elems,opts)=>
        evaluatePreparedRust(prepareRustEvaluation(elems,opts),input=>rust.request(input) as Promise<EvaluationPayload>)});
      const file=join(dir,plan.kind==="svg"?"style.svg":"style.pdf");
      expect(await rust.exportOutput({path:file,payload:plan.rustPayload})).toEqual({exported:true});
      if(plan.kind==="svg"){
        const xml=new DOMParser().parseFromString(readFileSync(file,"utf8"),"image/svg+xml");
        const widths=[...xml.querySelectorAll("path[stroke]")].map(p=>Number(p.getAttribute("stroke-width")));
        expect(widths).toHaveLength(2);
        expect(widths[0]).toBeCloseTo(2*25.4/96,3);
        expect(widths[1]).toBeCloseTo(7*25.4/96,3);
      }else{
        const pdf=parsePdf(readFileSync(file));
        const widths=pdf.pages.flatMap(p=>p.ops.filter(op=>op.op==="w").map(op=>op.args[0]));
        for(const px of [2,7])expect(widths.some(width=>typeof width==="number"&&Math.abs(width-px*72/96)<0.001)).toBe(true);
      }
    }
  }finally{rust.dispose();rmSync(dir,{recursive:true,force:true});}
});

it.each(["graph","saved"] as const)("Example apply uses the root's Style declaration (%s)",async mode=>{
  const source=["nui 1","style Guide {","width: 2px,","}","example {","line A=segment(start:(0,0),end:(2,0))","group Set=[A]","apply Set(style: Guide)","}"].join("\n");
  const compiled=await compileStyleDocument(source,mode);
  expect(compiled.diagnostics).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("missing Example");
  const binary=inject("rustStdioParityBinaryPath");if(typeof binary!=="string")throw Error("missing native");
  const rust=new RustEvaluationProcess(binary);
  try{
    const elements=compiled.document.elements;
    const options=buildEvaluationOptions({compiledDocument:compiled});
    for(const result of [evaluateElements(elements,options),await evaluatePreparedRust(prepareRustEvaluation(elements,options),input=>rust.request(input) as Promise<EvaluationPayload>)]){
      expect(result.errors).toEqual([]);
      const a=[...result.computedGeometry.values()].find(g=>g.kind==="line"&&g.name==="A");
      expect(a).toBeDefined();expect(result.effectiveDrawingModifierStrokes?.get(a!.elementId)?.widthPx).toBe(2);
    }
  }finally{rust.dispose();}
});
