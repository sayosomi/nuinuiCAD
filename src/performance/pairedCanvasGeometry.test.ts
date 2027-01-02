import assert from "node:assert/strict";
import { test } from "vitest";
import { preparePair } from "../../scripts/performance/prepareImportedPair";
import { legacyPairedCanvasGeometry, typescriptPairedCanvasGeometry } from "./pairedCanvasGeometry";
import type { CadElement, CanvasModuleMaterialization, ComputedGeometry } from "../types/geometry";
import type { CanvasGeometry } from "@nuinuicad/sdk/development";

test("paired extraction accounts for every authored row and every derived TS endpoint",()=>{
  const expected=preparePair().geometry;
  const ts:CanvasGeometry[]=[],el:CadElement[]=[],computed=new Map<string,ComputedGeometry>();
  const origins=new Map<string,CanvasModuleMaterialization["originByRuntimeElementId"] extends ReadonlyMap<string,infer O>?O:never>();
  const point=(coords:readonly number[],offset=0)=>({x:coords[offset]!,y:coords[offset+1]!});
  const asPoint=(coords:readonly number[],offset=0)=>({kind:"point" as const,elementId:"unused",name:"",...point(coords,offset)});
  const parts=new Set<string>();
  for(const row of expected){
    const [host,name]=row.path.split(".") as [string,string];
    if(!parts.has(host)){
      parts.add(host);el.push({id:host,name:host,type:"moduleInstance"} as CadElement);
      origins.set(host,{kind:"moduleInstance",instancePath:[host]});
    }
    const id=row.path,c=row.coordinates,path=[host,name];
    el.push({id,name,type:row.kind==="point"?"coordinatePoint":row.kind==="segment"?"segmentLine":"bezierCurve"} as CadElement);
    origins.set(id,{kind:"moduleBody",instancePath:[host]});
    if(row.kind==="point"){
      ts.push({path,kind:"point",point:point(c)});
      computed.set(id,{kind:"point",elementId:id,name,...point(c)});
    }else{
      const last=c.length-2;
      ts.push(row.kind==="segment"?{path,kind:"segment",start:point(c),end:point(c,last)}:
        {path,kind:"bezier",segments:[{start:point(c),control1:point(c,2),control2:point(c,4),end:point(c,last)}]});
      ts.push({path:[...path,"start"],kind:"point",point:point(c)},{path:[...path,"end"],kind:"point",point:point(c,last)});
      computed.set(id,(row.kind==="segment"?{kind:"line",elementId:id,name,start:asPoint(c),end:asPoint(c,last)}:
        {kind:"bezierCurve",elementId:id,name,segments:[{start:asPoint(c),control1:point(c,2),control2:point(c,4),end:asPoint(c,last)}]}) as ComputedGeometry);
    }
  }
  const old=legacyPairedCanvasGeometry(el,computed,{originByRuntimeElementId:origins,instanceBaseGeometrySnapshots:[]});
  const newer=typescriptPairedCanvasGeometry(ts);
  assert.deepEqual(old?.rows,expected);assert.deepEqual(newer?.rows,expected);
  assert.equal(old?.transportRows,1024);assert.equal(newer?.transportRows,2048);
  assert.equal(typescriptPairedCanvasGeometry([...ts,{path:["Panel000","Bogus"],kind:"point",point:{x:1,y:1}}]),undefined);
  assert.equal(typescriptPairedCanvasGeometry(ts.map(g=>g.path.join(".")==="Panel000.Dart.start"?{...g,point:{x:99,y:99}} as CanvasGeometry:g)),undefined);
  assert.equal(legacyPairedCanvasGeometry(el,computed,{originByRuntimeElementId:new Map(),instanceBaseGeometrySnapshots:[]}),undefined);
});
