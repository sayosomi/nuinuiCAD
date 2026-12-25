import { expect, it } from "vitest";
import { geometryValueOccurrenceKey } from "@nuinuicad/nui-language";
import { emptyEvaluationResult } from "../geometry/evaluationEngine";
import type { ComputedGeometryValue } from "../geometry/evaluationTypes";
import { currentImmutableRevealGeometry, immutableRevealGeometryBounds } from "./canvasImmutableGeometryReveal";

const occurrence={sourceStatementId:"source-statement",instancePath:["own"]};
const other={...occurrence,instancePath:["other"]};
const key=geometryValueOccurrenceKey(occurrence);
const base=emptyEvaluationResult([]);
const line={kind:"line",start:{x:4,y:-5},end:{x:-8,y:6},length:16.28,
  startAngleDeg:null,endAngleDeg:null,startTangentAngleDeg:null,endTangentAngleDeg:null} as const;
const evaluationFor=(value:ComputedGeometryValue)=>({...base,computedGeometryValues:new Map([[key,{occurrence,value}]])});

it("reads exact current const geometry and uses the common analytic bounds, without drawable identities",()=>{
  const target={occurrence,interfaceType:"line" as const};
  const path=currentImmutableRevealGeometry(evaluationFor(line),target);
  expect(path).toEqual({kind:"path",segments:[{kind:"line",start:line.start,end:line.end}]});
  expect(immutableRevealGeometryBounds(path!)).toEqual({minX:-8,minY:-5,maxX:4,maxY:6});
  const endpoint=currentImmutableRevealGeometry(evaluationFor(line),{...target,pointKey:"end"});
  expect(endpoint).toEqual({kind:"point",point:{x:-8,y:6}});
  expect(immutableRevealGeometryBounds(endpoint!)).toEqual({minX:-8,maxX:-8,minY:6,maxY:6});
  const arc={kind:"arcLine",start:{x:5,y:0},end:{x:-5,y:0},center:{x:0,y:0},radius:5,
    startAngleDeg:0,endAngleDeg:180,sweepAngleDeg:180,length:Math.PI*5,startTangentAngleDeg:90,endTangentAngleDeg:270} as const;
  const bezier={kind:"bezierCurve",segments:[{start:{x:0,y:0},end:{x:10,y:0},control1:{x:0,y:8},control2:{x:10,y:8}}],length:20} as const;
  const poly={kind:"polyline",segments:[{start:{x:0,y:0},end:{x:3,y:4},length:5}],start:{x:0,y:0},end:{x:3,y:4},closed:false,length:5,startTangentAngleDeg:null,endTangentAngleDeg:null} as const;
  const segment={...arc,kind:"arc" as const};
  const compound={start:{x:5,y:0},end:{x:-5,y:0},segments:[segment],closed:false,length:Math.PI*5,startTangentAngleDeg:null,endTangentAngleDeg:null};
  const cases:{value:ComputedGeometryValue;bounds:{minX:number;maxX:number;minY:number;maxY:number};type:"point"|"path"}[]=[
    {value:{kind:"point",x:3,y:4},type:"point",bounds:{minX:3,maxX:3,minY:4,maxY:4}},
    {value:arc,type:"path",bounds:{minX:-5,maxX:5,minY:0,maxY:5}},
    {value:{...bezier,segments:[...bezier.segments]},type:"path",bounds:{minX:0,maxX:10,minY:0,maxY:6}},
    {value:{...poly,segments:[...poly.segments]},type:"path",bounds:{minX:0,maxX:3,minY:0,maxY:4}},
    {value:{...compound,kind:"offsetLine"},type:"path",bounds:{minX:-5,maxX:5,minY:0,maxY:5}},
    {value:{...compound,kind:"joinedPath"},type:"path",bounds:{minX:-5,maxX:5,minY:0,maxY:5}}
  ];
  for(const {value,bounds,type} of cases){
    const shape=currentImmutableRevealGeometry(evaluationFor(value),{occurrence,interfaceType:type});
    expect(shape,value.kind).not.toBeNull();
    expect(immutableRevealGeometryBounds(shape!),value.kind).toEqual(bounds);
  }
});

it("rejects missing values, mismatched occurrences, errors, incompatible types and non-finite geometry",()=>{
  const target={occurrence,interfaceType:"line" as const};
  expect(currentImmutableRevealGeometry(base,target)).toBeNull();
  expect(currentImmutableRevealGeometry({...base,computedGeometryValues:new Map([[key,{occurrence:other,value:line}]])},target)).toBeNull();
  expect(currentImmutableRevealGeometry({...evaluationFor(line),geometryValueErrors:[{occurrence,message:"invalid line"}]},target)).toBeNull();
  expect(currentImmutableRevealGeometry(evaluationFor({...line,end:{x:Infinity,y:4}}),target)).toBeNull();
  expect(currentImmutableRevealGeometry(evaluationFor(line),{...target,interfaceType:"point"})).toBeNull();
  expect(currentImmutableRevealGeometry(evaluationFor(line),{...target,pointKey:"invalid"})).toBeNull();
});
