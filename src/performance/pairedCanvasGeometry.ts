import type { CanvasGeometry } from "@nuinuicad/sdk/development";
import type { CadElement, CanvasModuleMaterialization, ComputedGeometry } from "../types/geometry";

import type { PairedNamedGeometry,PairedCanvasGeometry } from "./pairedCanvasGeometryContract";
export type { PairedNamedGeometry,PairedCanvasGeometry } from "./pairedCanvasGeometryContract";
type Position = Readonly<{ x: number; y: number }>;
const xy = (p: Position) => [p.x,p.y];
const leaf = (name: string) => ["Start","End","Seam","Dart"].includes(name);
const part = (name: string) => /^Panel\d{3}$/.test(name);
const sorted = (rows: PairedNamedGeometry[]) => rows.sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
const same = (a: readonly number[],b: readonly number[]) => a.length===b.length&&a.every((n,i)=>Number.isFinite(n)&&Math.abs(n-b[i]!)<1e-7);
function verifiedRoster(rows: PairedNamedGeometry[]) {
  if(rows.length!==1024||new Set(rows.map(row=>row.path)).size!==rows.length||
    rows.some(row=>!row.coordinates.every(Number.isFinite)))return undefined;
  return sorted(rows);
}

// Only for the fixed S1 imported synthetic fixture. Map actual runtime
// ownership via materialized identities, not equal coordinates or name guesses.
export function legacyPairedCanvasGeometry(
  elements: readonly CadElement[], computed: ReadonlyMap<string,ComputedGeometry>,
  materialization: CanvasModuleMaterialization
): PairedCanvasGeometry | undefined {
  const roots=new Map<string,string>(),byId=new Map(elements.map(e=>[e.id,e] as const));
  for(const e of elements){
    const origin=materialization.originByRuntimeElementId.get(e.id);
    if(e.type!=="moduleInstance")continue;
    if(!origin||origin.kind!=="moduleInstance"||origin.instancePath.length!==1||!part(e.name))return;
    const key=JSON.stringify(origin.runtimeInstancePath??origin.instancePath);
    if(roots.has(key))return;
    roots.set(key,e.name);
  }
  if(roots.size!==256||new Set(roots.values()).size!==256||elements.length!==1280)return;
  const rows:PairedNamedGeometry[]=[];
  for(const [id,g] of computed){
    const origin=materialization.originByRuntimeElementId.get(id),element=byId.get(id);
    if(!origin||origin.kind!=="moduleBody"||origin.instancePath.length!==1||!element||element.name!==g.name||!leaf(element.name))return;
    const host=roots.get(JSON.stringify(origin.runtimeInstancePath??origin.instancePath));
    if(!host)return;
    const path=host+"."+element.name;
    if(g.kind==="point"&&(element.name==="Start"||element.name==="End"))rows.push({path,kind:"point",coordinates:xy(g)});
    else if(g.kind==="line"&&element.name==="Seam")rows.push({path,kind:"segment",coordinates:[...xy(g.start),...xy(g.end)]});
    else if(g.kind==="bezierCurve"&&element.name==="Dart"&&g.segments.length===1){
      const c=g.segments[0]!;
      rows.push({path,kind:"bezier",coordinates:[...xy(c.start),...xy(c.control1),...xy(c.control2),...xy(c.end)]});
    }else return;
  }
  const authored=verifiedRoster(rows);
  return authored?{rows:authored,transportRows:computed.size,derivedRows:0}:undefined;
}

// TS publishes endpoint projections as additional rows; account for every
// transport row and independently check their coordinates against the actual
// named parent. A name-only filter would silently ignore unwanted geometry.
export function typescriptPairedCanvasGeometry(geometry: readonly CanvasGeometry[]): PairedCanvasGeometry|undefined {
  const rows:PairedNamedGeometry[]=[],derived:Extract<CanvasGeometry,{kind:"point"}>[]=[];
  const keys=new Set<string>();
  for(const g of geometry){
    const [host,name,...rest]=g.path;
    const full=g.path.join(".");
    if(!host||!name||!part(host)||!leaf(name)||keys.has(full))return;
    keys.add(full);
    if(rest.length){
      if(rest.length!==1||(rest[0]!=="start"&&rest[0]!=="end")||(name!=="Seam"&&name!=="Dart")||g.kind!=="point")return;
      derived.push(g);continue;
    }
    if(g.kind==="point"&&(name==="Start"||name==="End"))rows.push({path:full,kind:"point",coordinates:xy(g.point)});
    else if(g.kind==="segment"&&name==="Seam")rows.push({path:full,kind:"segment",coordinates:[...xy(g.start),...xy(g.end)]});
    else if(g.kind==="bezier"&&name==="Dart"&&g.segments.length===1){
      const c=g.segments[0]!;
      rows.push({path:full,kind:"bezier",coordinates:[...xy(c.start),...xy(c.control1),...xy(c.control2),...xy(c.end)]});
    }else return;
  }
  const authored=verifiedRoster(rows);
  if(!authored||derived.length!==1024)return;
  const byPath=new Map(authored.map(r=>[r.path,r]));
  for(const g of derived){
    const parent=byPath.get(g.path.slice(0,2).join("."));
    if(!parent||!same(xy(g.point),g.path[2]==="start"?parent.coordinates.slice(0,2):parent.coordinates.slice(-2)))return;
  }
  return {rows:authored,transportRows:geometry.length,derivedRows:derived.length};
}
