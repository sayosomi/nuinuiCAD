import { isAbsolute } from "node:path";
import { expect, inject, it } from "vitest";
import { compileDslDocument, createModuleRuntimeContext, parseDslSnapshot } from "@nuinuicad/nui-language";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, documentIdFromHost, moduleDeclarationContributor, savedSourceFingerprintFromHost } from "@nuinuicad/nui-language/workspace";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { evaluationPayloadToResult } from "../src/geometry/evaluationPayload";
import { canvasPresentationEligibleElementIds, currentCanvasFitDrawingBounds, effectiveCanvasVisibleElementIds } from "../src/geometry/canvasDrawingBounds";
import { buildOutputPlan } from "../src/output/outputCore";
import { projectCanvasLayerPresentation } from "../src/model/canvasLayerPresentation";
import { createRustStdioParityClient, fixtureFromSource, isRustEligibleFixture, optionsFor } from "./evaluationParitySupport";

// #2969 measured the pre-cutover activity-gate behavior at protected Base.
// Public nui 1 now rejects that syntax, rather than running a second dialect.
// Retain the semantic contrasts (activity vs visibility, order, lazy failure,
// caller isolation and output) on the replacement public controls.
const exactRust = () => {
  const provided = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof provided !== "string" || !isAbsolute(provided)) throw new Error("Missing evaluation_stdio");
  return createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: provided });
};
const sourceOf=(...lines:string[])=>["nui 1",...lines].join("\n");
const expectRetired=(source:string,key:"visible"|"enabled")=>{
  const parsed=parseDslSnapshot({normalizedSource:source,sourceRevision:7},true);
  const diagnostic=parsed.diagnostics.find(d=>d.code?.startsWith("retired-activity-")&&d.code.endsWith("-"+key));
  expect(diagnostic).toBeDefined();
  expect(diagnostic?.physicalSpan?.segments.map(s=>source.slice(s.from,s.to))).toEqual([key]);
  expect(compileDslDocument(source).diagnostics.some(d=>d.severity==="error")).toBe(true);
};
const both=async (source:string,check:(result:ReturnType<typeof evaluationPayloadToResult>,fixture:ReturnType<typeof fixtureFromSource>)=>void)=>{
  const fixture=fixtureFromSource(source,true);
  expect(fixture.compiled!.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  expect(isRustEligibleFixture(fixture)).toBe(true);
  const rust=exactRust();
  try{
    for(const payload of [evaluateElementsReferencePayload(fixture.elements,optionsFor(fixture)),await rust.evaluate(fixture.elements,optionsFor(fixture))])
      check(evaluationPayloadToResult(payload),fixture);
  }finally{await rust.dispose();}
};

const values=["true","false","on","off","1 == 1","on == false","on and not off","off and not on"];
it.each(values.flatMap(value=>(["visible","enabled"] as const).map(key=>({value,key}))))(
  "rejects retired drawable $key=$value rather than silently reinterpreting it",({key,value})=>{
    expectRetired(sourceOf("const on: boolean = true","const off: boolean = false",
      `line Mark = segment(start:(0,0),end:(10,0), ${key}: ${value})`),key);
  }
);
it.each((["visible","enabled"] as const).flatMap(key=>[
  {key,owner:"module",body:`module M() {\npoint Mark=coordinate(x:1,y:2)\n}\ninstance I(${key}:false)=M()`},
  {key,owner:"extract",body:`line Base=segment(start:(0,0),end:(10,0))\nextract E(source:Base,parts:[Mark:start..end],${key}:false)`},
  {key,owner:"copy",body:`line Base=segment(start:(0,0),end:(10,0))\ntransformCopy T(startPoint:(0,0),parts:[Mark:Base],${key}:false)`},
  {key,owner:"move",body:`line Base=segment(start:(0,0),end:(10,0))\nmove Base(from:(0,0),to:(2,3),${key}:false)`},
  {key,owner:"generated",body:`for i in range(min:0,max:1,step:1) {\npoint Mark=coordinate(x:i,y:2,${key}:false)\n}`}
]).filter(row=>!(row.owner==="move"&&row.key==="visible")))("rejects $owner $key at its authored key",({body,key})=>expectRetired(sourceOf(body),key));
it("rejects Style and Layer visible, including default and by-name settings",()=>{
  for(const body of ["style Hidden {\nvisible:false,\n}","layer Ink(visible:false)","layer default(visible:true)","layer all Ink(visible:false)"])
    expectRetired(sourceOf(body),"visible");
});

it.each([true,false])("Canvas layer filter %s never changes computed geometry or formal output",async hide=>{
  await both(sourceOf("layer guide","namespace G {","line Mark in guide=segment(start:(0,-40),end:(20,-40))",
    "line Use in guide=segment(start:Mark#start,end:(5,5))","}","group Piece=G::*",
    "layout L {","place Piece(at:(0,0))","}","svg S(layout:L,layers:[guide],margin:0)",
    "print P(layout:L,layers:[guide],paper:a4,overlap:0)"),(result,fixture)=>{
    const compiled=fixture.compiled!.doc,elements=fixture.elements;
    expect(result.errors).toEqual([]);
    const guide=projectCanvasLayerPresentation({compiledDocument:compiled,elements,evaluation:result}).layers.find(l=>l.name==="guide")!;
    const presentation=projectCanvasLayerPresentation({compiledDocument:compiled,elements,evaluation:result,
      hiddenLayerIds:new Set(hide?[guide.id]:[])});
    const args={elements,evaluation:result,canvasLayerPresentation:presentation,showCanvasPoints:true};
    expect(canvasPresentationEligibleElementIds(args).size).toBe(hide?0:2);
    for(const e of elements.filter(e=>["Mark","Use"].includes(e.name??""))){
      expect(result.computedGeometry.get(e.id)).toMatchObject({kind:"line",start:{x:0,y:-40}});
      expect(result.effectiveVisibleElementIds?.has(e.id)).toBe(true);
      expect(effectiveCanvasVisibleElementIds(args).has(e.id)).toBe(!hide);
    }
    for(const output of [...compiled.document.svgOutputs,...compiled.document.printOutputs])
      expect(buildOutputPlan({compiledDocument:compiled,output,evaluation:result}).drawables.map(d=>d.name)).toEqual(["Mark","Use"]);
  });
});

it.each([["true",true],["false",false],["on",true],["off",false],["on == true",true],
  ["off and not on",false],["on and not off",true]] as const)(
  "ordinary ordered branch %s governs evaluation instead of retired enabled",async (condition,active)=>{
    await both(sourceOf("for i in range(min:0,max:0,step:1) carry total:number=0 {","next total=total+1","}",
      "const on:boolean=true","const off:boolean=false",`if (${condition}) {`,
      "point Mark=coordinate(x:5,y:7)","}","point Tail=coordinate(x:10,y:11)"),(result,fixture)=>{
      expect(result.errors).toEqual([]);
      const mark=fixture.elements.find(e=>e.name==="Mark")!,tail=fixture.elements.find(e=>e.name==="Tail")!;
      expect(result.computedGeometry.has(mark.id)).toBe(active);
      if(active)expect(result.computedGeometry.get(mark.id)).toMatchObject({kind:"point",x:5,y:7});
      else expect(result.conditionInactiveElementIds?.has(mark.id)).toBe(true);
      expect(result.computedGeometry.get(tail.id)).toMatchObject({kind:"point",x:10,y:11});
      const total=fixture.compiled!.doc.bindingAnalysis!.catalog.bindings.find(b=>b.name==="total")!;
      expect(result.computedScalarBindings?.get(total.id)).toMatchObject({status:"ok",value:{kind:"number",value:1}});
    });
  }
);

it.each([[false,true],[true,false]] as const)("ordered carry drives each reached conditional (%s → %s)",async (initial,next)=>{
  await both(sourceOf(`for i in range(min:0,max:1,step:1) carry on:boolean=${initial} {`,
    "if (on) {","point Mark=coordinate(x:i,y:7)","}",`next on=${next}`,"}"),(result)=>{
    expect(result.errors).toEqual([]);
    const points=[...result.computedGeometry.values()].filter(g=>g.kind==="point"&&g.name?.endsWith("Mark"));
    expect(points.map(g=>[g.x,g.y])).toEqual([[initial?0:1,7]]);
  });
});

it("ordinary same-name Module parameters remain independent",async ()=>{
  await both(sourceOf("module M(enabled:boolean,visible:boolean) {","if (enabled) {","point Selected=coordinate(x:1,y:2)","}",
    "if (visible) {","point Other=coordinate(x:3,y:4)","}","}",
    "instance A=M(enabled:true,visible:false)","instance B=M(enabled:false,visible:true)"),(result)=>{
    expect(result.errors).toEqual([]);
    const points=[...result.computedGeometry.values()].filter(g=>g.kind==="point");
    expect(points.map(g=>[g.name,g.x,g.y])).toEqual([["Selected",1,2],["Other",3,4]]);
  });
});
it.each([true,false])("ordinary branch guards potentially invalid geometry (active=%s)",async active=>{
  await both(sourceOf("point Survivor=coordinate(x:2,y:3)",`if (${active}) {`,"text Bad=label(anchor:(0,0),text:\"bad\",size:0)","}"),(result,fixture)=>{
    const survivor=fixture.elements.find(e=>e.name==="Survivor")!,bad=fixture.elements.find(e=>e.name==="Bad")!;
    expect(result.computedGeometry.has(survivor.id)).toBe(true);
    expect(result.computedGeometry.has(bad.id)).toBe(false);
    expect(result.errors.some(e=>e.elementId===bad.id)).toBe(active);
  });
});
it("generated rows remain independent from their namespace and hidden layer",async ()=>{
  await both(sourceOf("layer guide","namespace Outer {","for i in range(min:0,max:1,step:1) {","line Mark in guide=segment(start:(0,i),end:(20,i))","}","}"),(result,fixture)=>{
    const elements=fixture.elements,compiledDocument=fixture.compiled!.doc;
    expect(result.errors).toEqual([]);
    const rows=result.forGroupGeneratedRows!;
    expect(rows).toHaveLength(2);
    const layer=projectCanvasLayerPresentation({compiledDocument,elements,evaluation:result});
    const visible={elements,evaluation:result,showCanvasPoints:true,canvasLayerPresentation:layer};
    expect(currentCanvasFitDrawingBounds(visible)).toEqual({minX:0,minY:0,maxX:20,maxY:1});
    const hidden=projectCanvasLayerPresentation({compiledDocument,elements,evaluation:result,hiddenLayerIds:new Set([layer.layers.find(l=>l.name==="guide")!.id])});
    expect(currentCanvasFitDrawingBounds({...visible,canvasLayerPresentation:hidden})).toBeNull();
    expect(rows.every(r=>result.computedGeometry.has(r.generatedElementId))).toBe(true);
  });
});


it.each([false,true])("caller Layer and ordinary conditional remain independent for saved=%s",async saved=>{
  const definition=["module M(enabled:boolean,visible:boolean,y:number) {",
    "if (enabled) {","line Mark=segment(start:(0,y),end:(10,y))","}",
    "if (visible) {","line Extra=segment(start:(0,y+1),end:(10,y+1))","}","}"].join("\n");
  const source=sourceOf(saved?'import "./m.nui" as lib':definition,"layer hidden",
    `instance One=${saved?"lib::":""}M(enabled:true,visible:false,y:10)`,
    `instance Two=${saved?"lib::":""}M(enabled:false,visible:true,y:20)`,
    "group Concealed=[Two]","apply Concealed(layer:hidden)");
  const root={kind:"root-current" as const,documentId:documentIdFromHost("activity-root"),normalizedSource:source,sourceRevision:1};
  const graph=await buildMultiDocumentImportGraph({root,declarationContributors:[moduleDeclarationContributor],
    loader:{loadSavedDependency:async()=>({status:"loaded",snapshot:{kind:"dependency-saved",
      documentId:documentIdFromHost("activity-lib"),normalizedSource:sourceOf("export "+definition),
      savedSourceFingerprint:savedSourceFingerprintFromHost("activity-cutover")}})}});
  expect(graph.valid).toBe(true);
  const artifact=graph.nodes.get(root.documentId)!.artifact;
  const compiled=compileDslDocument(source,{preparsed:artifact.parsed,sourceRevision:1,
    assignedStatementIds:artifact.statementIdByStatementIndex,moduleRuntimeContext:createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph))});
  expect(compiled.diagnostics).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("Missing executable Source");
  const elements=compiled.document.elements,options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined});
  const rust=exactRust();
  try{
    for(const wire of [evaluateElementsReferencePayload(elements,options),await rust.evaluate(elements,options)]){
      const evaluation=evaluationPayloadToResult(wire);
      expect(evaluation.errors).toEqual([]);
      const lines=[...evaluation.computedGeometry.values()].filter(g=>g.kind==="line");
      expect(lines.map(g=>[g.name,g.start.y])).toEqual([["Mark",10],["Extra",21]]);
      const layer=projectCanvasLayerPresentation({compiledDocument:compiled,elements,evaluation});
      const hidden=projectCanvasLayerPresentation({compiledDocument:compiled,elements,evaluation,hiddenLayerIds:new Set([layer.layers.find(l=>l.name==="hidden")!.id])});
      expect(lines.filter(g=>effectiveCanvasVisibleElementIds({elements,evaluation,canvasLayerPresentation:hidden}).has(g.elementId)).map(g=>g.name)).toEqual(["Mark"]);
    }
  }finally{await rust.dispose();}
});
