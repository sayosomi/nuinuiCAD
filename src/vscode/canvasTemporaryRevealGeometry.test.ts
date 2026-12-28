import { expect, it } from "vitest";
import { compileDslDocument } from "@nuinuicad/nui-language";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { evaluateElements } from "../geometry/evaluate";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import type { ComputedImage, EvaluationResult } from "../types/geometry";
import type { CanvasRevealLayerOnlyPiece } from "./canvasRevealLayerOnlyCohort";
import { projectTemporaryLayerReveal, temporaryRevealShapeForPiece } from "./canvasTemporaryRevealGeometry";

it("uses exact current line/arc/point/label shapes, complete mixed bounds and a text negative",()=>{
  const source=[
    "nui 1","point P=coordinate(x:10,y:20)","line L=segment(start:(0,0),end:(20,0))",
    "arc A=arc(center:(30,40),radius:10,start:0,end:90)","line Far=segment(start:(100,10),end:(120,10))",
    'text Label=label(text:"Guide",anchor:(15,20),size:3)',
    'text Anchorless=label(text:"Missing",anchor:none,size:3)'
  ].join("\n");
  const compiled=compileDslDocument(source);
  if(!isLastGoodDslDocument(compiled))throw Error(JSON.stringify(compiled.diagnostics));
  const evaluation=evaluateElements(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
  expect(evaluation.errors).toEqual([]);
  const byName=(name:string)=>compiled.document.elements.find(e=>e.name===name)!.id;
  const piece=(name:string):CanvasRevealLayerOnlyPiece=>({kind:"drawable",id:byName(name),geometry:evaluation.computedGeometry.get(byName(name))!});
  const result=projectTemporaryLayerReveal([
    {id:"Container",visible:[piece("L")],hidden:[piece("P"),piece("A"),piece("Label")]},
    {id:"Mixed",visible:[],hidden:[piece("A"),piece("Anchorless")]},
    {id:"VisibleOnlyContainer",visible:[piece("Far")],hidden:[]}
  ],evaluation);
  expect(result.shapes.map(shape=>shape.kind)).toEqual(["point","path","text"]);
  expect(result.bounds).toEqual({minX:0,minY:0,maxX:120,maxY:50});
  expect(result.completeTargetIds).toEqual(new Set(["Container"]));
  expect(result.incompleteTargetIds).toEqual(new Set(["Mixed"]));
  const unsupported={...evaluation,labelPresentation:{face:null,texts:[],unsupported:["Guide"],error:"No local font"}};
  expect(temporaryRevealShapeForPiece(piece("Label"),unsupported)).toBeNull();
  const p=piece("P");
  const stale={...evaluation,computedGeometry:new Map(evaluation.computedGeometry)};
  stale.computedGeometry.set(p.id,{...evaluation.computedGeometry.get(p.id)!});
  expect(temporaryRevealShapeForPiece(p,stale)).toBeNull();
});

it("projects rotated image extent only with a preloaded exact asset, never inventing one",()=>{
  const image:ComputedImage={
    kind:"image",name:"Image",elementId:"image",sourcePath:"sample.png",
    origin:{kind:"point",elementId:"origin",name:"origin",x:5,y:7},
    scale:1,sourceDpi:96,targetPixelsPerMm:1,naturalWidthPx:12,naturalHeightPx:8,
    widthMm:12,heightMm:8,angleDeg:90,mirrorX:true
  };
  const evaluation:EvaluationResult={computedGeometry:new Map([[image.elementId,image]]),errors:[],warnings:[]};
  const piece={kind:"drawable" as const,id:image.elementId,geometry:image};
  expect(temporaryRevealShapeForPiece(piece,evaluation)).toBeNull();
  const asset=document.createElement("img");
  Object.defineProperties(asset,{naturalWidth:{value:12},naturalHeight:{value:8}});
  const shape=temporaryRevealShapeForPiece(piece,evaluation,"Image",()=>asset);
  expect(shape).toMatchObject({kind:"image",image,asset,displayName:"Image"});
  if(shape?.kind!=="image")throw Error("Expected cached image shape");
  expect(shape.bounds.minX).toBeCloseTo(5);
  expect(shape.bounds.maxX).toBeCloseTo(13);
  expect(shape.bounds.minY).toBeCloseTo(-5);
  expect(shape.bounds.maxY).toBeCloseTo(7);
  const mismatch=document.createElement("img");
  Object.defineProperties(mismatch,{naturalWidth:{value:20},naturalHeight:{value:8}});
  expect(temporaryRevealShapeForPiece(piece,evaluation,undefined,()=>mismatch)).toBeNull();
});
