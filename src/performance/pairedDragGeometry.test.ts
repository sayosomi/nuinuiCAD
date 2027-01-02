import assert from "node:assert/strict";
import { test } from "vitest";
import { preparePairedDragFixture, PAIRED_DRAG_DELTA } from "../../scripts/performance/preparePairedDragFixture";
import { legacyPairedDragPaintGeometry, typescriptPairedDragPaintGeometry, type LegacyDragPaintPrimitives } from "./pairedDragGeometry";
import type { CadElement, CanvasModuleMaterialization } from "../types/geometry";
import type { CanvasGeometry } from "@nuinuicad/sdk/development";

test("actual-painter row normalization is exact by materialized owner and accounts for every derived endpoint",()=>{
  const expected=preparePairedDragFixture().geometryAt("cartesian",PAIRED_DRAG_DELTA),ts:CanvasGeometry[]=[],elements:CadElement[]=[];
  const origins=new Map<string,CanvasModuleMaterialization["originByRuntimeElementId"] extends ReadonlyMap<string,infer O>?O:never>();
  const points:LegacyDragPaintPrimitives["points"][number][]=[],lines:LegacyDragPaintPrimitives["lines"][number][]=[],curves:LegacyDragPaintPrimitives["curves"][number][]=[],visible=new Set<string>();
  const hosts=new Set<string>(),point=(c:readonly number[],offset=0)=>({x:c[offset]!,y:c[offset+1]!});
  for(const row of expected){
    const [host,name]=row.path.split(".") as [string,string];
    if(!hosts.has(host)){hosts.add(host);elements.push({id:host,name:host,type:"moduleInstance"} as CadElement);origins.set(host,{kind:"moduleInstance",instancePath:[host]});}
    const id=row.path,c=row.coordinates,path=[host,name];
    elements.push({id,name,type:row.kind==="point"?"coordinatePoint":row.kind==="segment"?"segmentLine":"bezierCurve"} as CadElement);
    origins.set(id,{kind:"moduleBody",instancePath:[host]});visible.add(id);
    if(row.kind==="point"){points.push({elementId:id,...point(c)});ts.push({path,kind:"point",point:point(c)});}
    else{
      const start=point(c),end=point(c,c.length-2);
      if(row.kind==="segment"){lines.push({elementId:id,start,end});ts.push({path,kind:"segment",start,end});}
      else{const segments=[{start,end,control1:point(c,2),control2:point(c,4)}];curves.push({elementId:id,segments});ts.push({path,kind:"bezier",segments});}
      ts.push({path:[...path,"start"],kind:"point",point:start},{path:[...path,"end"],kind:"point",point:end});
    }
  }
  const materialization={originByRuntimeElementId:origins,instanceBaseGeometrySnapshots:[]};
  const paint={points,lines,curves,visibleElementIds:visible,otherVisiblePrimitives:0};
  const legacy=legacyPairedDragPaintGeometry(elements,materialization,paint),newer=typescriptPairedDragPaintGeometry(ts);
  assert.deepEqual(legacy?.rows,expected);assert.deepEqual(newer?.rows,expected);assert.equal(newer?.derivedRows,1030);assert.equal(newer?.transportRows,2061);
  // A projected point really painted at a different position is retained, not
  // silently overwritten with the canonical pre-drag model result.
  const projected=points.map(p=>p.elementId==="Motion.A"?{...p,x:p.x+5}:p);
  const changed=legacyPairedDragPaintGeometry(elements,materialization,{...paint,points:projected});
  assert.equal(changed?.rows.find(r=>r.path==="Motion.A")?.coordinates[0],expected.find(r=>r.path==="Motion.A")!.coordinates[0]!+5);
  assert.equal(legacyPairedDragPaintGeometry(elements,materialization,{...paint,points:points.slice(1)}),undefined);
  assert.equal(legacyPairedDragPaintGeometry(elements,materialization,{...paint,otherVisiblePrimitives:1}),undefined);
  assert.equal(legacyPairedDragPaintGeometry(elements,materialization,{...paint,visibleElementIds:new Set([...visible].filter(id=>id!=="Motion.Far"))}),undefined);
  const wrongOrigins=new Map(origins);wrongOrigins.set("Motion.A",{kind:"moduleBody",instancePath:["Panel000"]});
  assert.equal(legacyPairedDragPaintGeometry(elements,{...materialization,originByRuntimeElementId:wrongOrigins},paint),undefined);
  assert.equal(typescriptPairedDragPaintGeometry(ts.map(g=>g.path.join(".")==="Motion.Curve.start"?{...g,point:{x:1,y:2}} as CanvasGeometry:g)),undefined);
  assert.equal(typescriptPairedDragPaintGeometry(ts.filter(g=>g.path.join(".")!=="Motion.Far")),undefined);
});
