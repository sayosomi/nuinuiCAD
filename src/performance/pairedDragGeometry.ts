import type { CanvasGeometry } from "@nuinuicad/sdk/development";
import type { CadElement, CanvasModuleMaterialization } from "../types/geometry";
import type { PairedCanvasGeometry, PairedNamedGeometry } from "./pairedCanvasGeometryContract";

type Kind=PairedNamedGeometry["kind"];
type Position=Readonly<{x:number;y:number}>;
type CurveSegment=Readonly<{start:Position;end:Position;control1:Position;control2:Position}>;
const xy=(p:Position)=>[p.x,p.y];
const motionKinds:Readonly<Record<string,Kind>>={A:"point",B:"point",Rail:"segment",Curve:"bezier",Follower:"point",Far:"point",Link:"segment"};
const panelKinds:Readonly<Record<string,Kind>>={Start:"point",End:"point",Seam:"segment",Dart:"bezier"};
const rootName=(name:string)=>/^Panel\d{3}$/.test(name)||name==="Motion";
const kindFor=(host:string,name:string)=>host==="Motion"?motionKinds[name]:/^Panel\d{3}$/.test(host)?panelKinds[name]:undefined;
const sorted=(rows:PairedNamedGeometry[])=>rows.sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
const rosterComplete=(rows:PairedNamedGeometry[])=>rows.length===1031&&new Set(rows.map(row=>row.path)).size===1031&&rows.every(row=>row.coordinates.every(Number.isFinite));

export type LegacyDragPaintPrimitives=Readonly<{
  points:readonly (Position&{elementId:string})[];
  lines:readonly {elementId:string;start:Position;end:Position}[];
  curves:readonly {elementId:string;segments:readonly CurveSegment[]}[];
  visibleElementIds:ReadonlySet<string>;
  otherVisiblePrimitives:number;
}>;

function legacyDragPaths(elements:readonly CadElement[],materialization:CanvasModuleMaterialization){
  if(elements.length!==1288)return;
  const roots=new Map<string,string>(),paths=new Map<string,{path:string;kind:Kind}>();
  const originKey=(origin:{runtimeInstancePath?:readonly string[];instancePath:readonly string[]})=>JSON.stringify(origin.runtimeInstancePath??origin.instancePath);
  for(const element of elements){
    if(element.type!=="moduleInstance")continue;
    const origin=materialization.originByRuntimeElementId.get(element.id);
    if(!origin||origin.kind!=="moduleInstance"||origin.instancePath.length!==1||!rootName(element.name)||roots.has(originKey(origin)))return;
    roots.set(originKey(origin),element.name);
  }
  if(roots.size!==257||new Set(roots.values()).size!==257)return;
  for(const element of elements){
    if(element.type==="moduleInstance")continue;
    const origin=materialization.originByRuntimeElementId.get(element.id);
    if(!origin||origin.kind!=="moduleBody"||origin.instancePath.length!==1)return;
    const host=roots.get(originKey(origin)),kind=host&&kindFor(host,element.name);
    if(!host||!kind||paths.has(element.id))return;
    paths.set(element.id,{path:host+"."+element.name,kind});
  }
  return paths;
}
export function legacyPairedDragPathForRuntimeElement(elements:readonly CadElement[],materialization:CanvasModuleMaterialization,id:string):string|undefined{
  return legacyDragPaths(elements,materialization)?.get(id)?.path;
}
export type LegacyPairedDragPaintObservation=Readonly<{primitives:LegacyDragPaintPrimitives;surface:{cssWidthPx:number;cssHeightPx:number;backingWidthPx:number;backingHeightPx:number;devicePixelRatio:number};viewport:{panX:number;panY:number;zoom:number};kind:"projected"|"preview"|"formal"|"unavailable";action?:{elementId:string;dx:number;dy:number}}>;
export type LegacyPairedDragInputObservation=Readonly<{pointerId:number;elementId:string;dx:number;dy:number}>;
// Only the fixed paired drag fixture. Resolve actual materialized owners and
// normalize the exact painter primitives, never the older model result.
export function legacyPairedDragPaintGeometry(elements:readonly CadElement[],materialization:CanvasModuleMaterialization,paint:LegacyDragPaintPrimitives):PairedCanvasGeometry|undefined{
  if(paint.otherVisiblePrimitives!==0)return;
  const paths=legacyDragPaths(elements,materialization);if(!paths)return;
  const rows:PairedNamedGeometry[]=[];const seen=new Set<string>();
  const push=(id:string,kind:Kind,coordinates:readonly number[])=>{
    if(!paint.visibleElementIds.has(id))return true; // hidden authored rows fail roster below
    const p=paths.get(id);if(!p||p.kind!==kind||seen.has(id))return false;
    seen.add(id);rows.push({...p,coordinates});return true;
  };
  for(const p of paint.points)if(!push(p.elementId,"point",xy(p)))return;
  for(const line of paint.lines)if(!push(line.elementId,"segment",[...xy(line.start),...xy(line.end)]))return;
  for(const curve of paint.curves){if(curve.segments.length!==1)return;const s=curve.segments[0]!;if(!push(curve.elementId,"bezier",[...xy(s.start),...xy(s.control1),...xy(s.control2),...xy(s.end)]))return;}
  if(!rosterComplete(rows))return;
  return {rows:sorted(rows),transportRows:rows.length,derivedRows:0};
}

export function typescriptPairedDragPaintGeometry(geometry:readonly CanvasGeometry[]):PairedCanvasGeometry|undefined{
  const rows:PairedNamedGeometry[]=[],derived:Extract<CanvasGeometry,{kind:"point"}>[]=[],seen=new Set<string>();
  for(const g of geometry){
    const [host,name,...rest]=g.path,kind=host&&name&&kindFor(host,name),path=g.path.join(".");
    if(!kind||seen.has(path))return;seen.add(path);
    if(rest.length){if(rest.length!==1||(rest[0]!=="start"&&rest[0]!=="end")||kind==="point"||g.kind!=="point")return;derived.push(g);continue;}
    if(kind==="point"&&g.kind==="point")rows.push({path,kind,coordinates:xy(g.point)});
    else if(kind==="segment"&&g.kind==="segment")rows.push({path,kind,coordinates:[...xy(g.start),...xy(g.end)]});
    else if(kind==="bezier"&&g.kind==="bezier"&&g.segments.length===1){const s=g.segments[0]!;rows.push({path,kind,coordinates:[...xy(s.start),...xy(s.control1),...xy(s.control2),...xy(s.end)]});}
    else return;
  }
  if(!rosterComplete(rows)||derived.length!==1030)return;
  const byPath=new Map(rows.map(r=>[r.path,r]));
  for(const g of derived){const parent=byPath.get(g.path.slice(0,2).join(".")),expected=g.path[2]==="start"?parent?.coordinates.slice(0,2):parent?.coordinates.slice(-2);
    if(!expected||xy(g.point).some((n,i)=>!Number.isFinite(n)||Math.abs(n-expected[i]!)>1e-7))return;}
  return {rows:sorted(rows),transportRows:geometry.length,derivedRows:derived.length};
}
