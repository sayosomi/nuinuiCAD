import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { sourceFingerprint } from "../../packages/pattern-runtime/src/source-fingerprint.ts";
import type { PairedNamedGeometry } from "../../src/performance/pairedCanvasGeometryContract";
import { preparePair } from "./prepareImportedPair";

export type DragPoint=Readonly<{x:number;y:number}>;
export type PairedDragScenario="cartesian"|"locked-start-bezier";
export const PAIRED_DRAG_TARGET={x:-90,y:-240} as const;
export const PAIRED_DRAG_DELTA={x:32,y:-24} as const;
export const PAIRED_DRAG_GEOMETRY_TOLERANCE_MM=0.02; // existing native release geometry oracle tolerance, not a latency threshold
export const PAIRED_DRAG_BACKGROUND_TOLERANCE_MM=1e-7;
const sha=(s:string)=>createHash("sha256").update(s).digest("hex");
const add=(a:DragPoint,b:DragPoint):DragPoint=>({x:a.x+b.x,y:a.y+b.y});
const coords=(...p:DragPoint[])=>p.flatMap(({x,y})=>[x,y]);
const unit=(deg:number)=>({x:Math.cos(deg*Math.PI/180),y:Math.sin(deg*Math.PI/180)});
const scale=(p:DragPoint,s:number)=>({x:p.x*s,y:p.y*s});
const handle=(p:DragPoint,deg:number,len:number)=>add(p,scale(unit(deg),len));
const cubicPoint=(p:readonly DragPoint[],t:number):DragPoint=>{
  const u=1-t,w=[u*u*u,3*u*u*t,3*u*t*t,t*t*t];
  return {x:p.reduce((sum,q,i)=>sum+q.x*w[i]!,0),y:p.reduce((sum,q,i)=>sum+q.y*w[i]!,0)};
};
// Independent Simpson integration of the analytic cubic derivative, followed
// by bisection. No SDK/Rust path evaluator or sampling table is reused.
const cubicLength=(p:readonly DragPoint[],t:number)=>{
  const n=128,h=t/n;
  const speed=(s:number)=>{
    const u=1-s,a=p[0]!,b=p[1]!,c=p[2]!,d=p[3]!;
    return Math.hypot(3*u*u*(b.x-a.x)+6*u*s*(c.x-b.x)+3*s*s*(d.x-c.x),3*u*u*(b.y-a.y)+6*u*s*(c.y-b.y)+3*s*s*(d.y-c.y));
  };
  let sum=speed(0)+speed(t);for(let i=1;i<n;i++)sum+=(i%2?4:2)*speed(i*h);
  return sum*h/3;
};
const station=(p:readonly DragPoint[],ratio:number)=>{
  const target=cubicLength(p,1)*ratio;let lo=0,hi=1;
  for(let i=0;i<40;i++){const t=(lo+hi)/2;if(cubicLength(p,t)<target)lo=t;else hi=t;}
  return cubicPoint(p,(lo+hi)/2);
};
export function pairedDragMotionOracle(scenario:PairedDragScenario,delta:DragPoint):readonly PairedNamedGeometry[]{
  assert(Number.isFinite(delta.x)&&Number.isFinite(delta.y));
  const a=scenario==="cartesian"?add(PAIRED_DRAG_TARGET,delta):PAIRED_DRAG_TARGET;
  const b=add(a,{x:45,y:-20});
  const direction=unit(25),length=scenario==="locked-start-bezier"?Math.max(0,24+delta.x*direction.x+delta.y*direction.y):24;
  const c1=handle(a,25,length),c2=handle(b,200+180,20),curve=[a,c1,c2,b];
  const follower=station(curve,.45),far=add(follower,{x:-45,y:-65});
  return [
    {path:"Motion.A",kind:"point",coordinates:coords(a)},
    {path:"Motion.B",kind:"point",coordinates:coords(b)},
    {path:"Motion.Rail",kind:"segment",coordinates:coords(a,b)},
    {path:"Motion.Curve",kind:"bezier",coordinates:coords(...curve)},
    {path:"Motion.Follower",kind:"point",coordinates:coords(follower)},
    {path:"Motion.Far",kind:"point",coordinates:coords(far)},
    {path:"Motion.Link",kind:"segment",coordinates:coords(follower,far)}
  ].sort((a,b)=>a.path.localeCompare(b.path)) as PairedNamedGeometry[];
}

export function preparePairedDragFixture(){
  const pair=preparePair(),oldBody=`module MotionBody() {
  point A = coordinate(x: ${PAIRED_DRAG_TARGET.x}, y: ${PAIRED_DRAG_TARGET.y})
  point B = offset(from: A, dx: 45, dy: -20)
  line Rail = segment(start: A, end: B)
  curve Curve = bezier(start: A, end: B, startAngle: 25+0, startLength: 24, endAngle: 200, endLength: 20)
  point Follower = onLine(from: Curve#start, ratio: 0.45)
  point Far = offset(from: Follower, dx: -45, dy: -65)
  line Link = segment(start: Follower, end: Far)
}
instance Motion = MotionBody()
`;
  const tsBody=`const MotionBody = definePart(() => {
  const A = point(${PAIRED_DRAG_TARGET.x}, ${PAIRED_DRAG_TARGET.y})
  const B = offset(A, 45, -20)
  const Rail = segment(A, B)
  const Curve = bezier(A, B, { startAngle: 25+0, startLength: 24, endAngle: 200, endLength: 20 })
  const Follower = onLine(Curve, { ratio: 0.45, from: 'start' })
  const Far = offset(Follower, -45, -65)
  const Link = segment(Follower, Far)
  return { A, B, Rail, Curve, Follower, Far, Link }
})
`;
  const oldRoot=pair.legacyFiles[0][1]+"\n"+oldBody;
  const priorTs=pair.typescriptFiles[0][1];
  assert(priorTs.includes('import { canvas, definePart }')&&priorTs.includes('const Drawing = definePart(() => ({')&&priorTs.includes('\n}))\nexport const view'));
  const tsRoot=priorTs.replace('import { canvas, definePart }','import { canvas, definePart, point, offset, segment, bezier, onLine }')
    .replace('const Drawing = definePart(() => ({',tsBody+'const Drawing = definePart(() => ({')
    .replace('\n}))\nexport const view',',\n  Motion: MotionBody({})\n}))\nexport const view');
  const legacyFiles=[[pair.legacyFiles[0][0],oldRoot],pair.legacyFiles[1]] as const,typescriptFiles=[[pair.typescriptFiles[0][0],tsRoot],pair.typescriptFiles[1]] as const;
  const background=pair.geometry;
  const geometryAt=(scenario:PairedDragScenario,delta:DragPoint)=>[...background,...pairedDragMotionOracle(scenario,delta)].sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
  const initial=geometryAt("cartesian",{x:0,y:0});
  assert.equal(initial.length,1031);assert.equal(new Set(initial.map(r=>r.path)).size,1031);
  const sourceSha256={legacy:sourceFingerprint(new Map(legacyFiles)),typescript:sourceFingerprint(new Map(typescriptFiles))};
  const equivalenceSha256=sha(JSON.stringify({sourceSha256,initial,delta:PAIRED_DRAG_DELTA,oracleVersion:"analytic-cubic-station-v1",tolerances:[PAIRED_DRAG_GEOMETRY_TOLERANCE_MM,PAIRED_DRAG_BACKGROUND_TOLERANCE_MM]}));
  return {legacyFiles,typescriptFiles,background,initial,geometryAt,sourceSha256,equivalenceSha256};
}

// A formal release must alter only the authored literals at the exact unique
// point or fixed-angle handle call. No formatter normalization or unrelated
// source change is accepted. The native renderer supplies actual edited values.
export function expectedPairedDragSource(side:"legacy"|"typescript",before:string,scenario:PairedDragScenario,values:DragPoint|number):string{
  const label=scenario==="cartesian"?(side==="legacy"?`point A = coordinate(x: ${PAIRED_DRAG_TARGET.x}, y: ${PAIRED_DRAG_TARGET.y})`:`const A = point(${PAIRED_DRAG_TARGET.x}, ${PAIRED_DRAG_TARGET.y})`):
    "startAngle: 25+0, startLength: 24";
  assert.equal(before.split(label).length,2,"unique authored drag source site");
  const replacement=scenario==="cartesian"?(()=>{assert(typeof values!=="number"&&Number.isFinite(values.x)&&Number.isFinite(values.y));return side==="legacy"?`point A = coordinate(x: ${values.x}, y: ${values.y})`:`const A = point(${values.x}, ${values.y})`;})():
    (()=>{assert(typeof values==="number"&&Number.isFinite(values)&&values>=0);return `startAngle: 25+0, startLength: ${values}`;})();
  return before.replace(label,replacement);
}

export function verifyPairedDragReleaseSource(side:"legacy"|"typescript",scenario:PairedDragScenario,delta:DragPoint,before:string,after:string):string|undefined{
  const fixture=preparePairedDragFixture(),files=side==="legacy"?fixture.legacyFiles:fixture.typescriptFiles;
  if(before!==files[0][1])return;
  const token=scenario==="cartesian"?(side==="legacy"?`point A = coordinate(x: ${PAIRED_DRAG_TARGET.x}, y: ${PAIRED_DRAG_TARGET.y})`:`const A = point(${PAIRED_DRAG_TARGET.x}, ${PAIRED_DRAG_TARGET.y})`):"startAngle: 25+0, startLength: 24";
  const offset=before.indexOf(token);if(offset<0||offset!==before.lastIndexOf(token))return;
  const prefix=before.slice(0,offset),suffix=before.slice(offset+token.length);
  if(!after.startsWith(prefix)||!after.endsWith(suffix)||after.length<prefix.length+suffix.length)return;
  const substituted=after.slice(prefix.length,after.length-suffix.length),num="(-?(?:[0-9]+(?:\\.[0-9]*)?|\\.[0-9]+)(?:[eE][+-]?[0-9]+)?)";
  if(scenario==="cartesian"){
    const expression=new RegExp(side==="legacy"?`^point A = coordinate\\(x: ${num}, y: ${num}\\)$`:`^const A = point\\(${num}, ${num}\\)$`),match=expression.exec(substituted);
    if(!match)return;
    const actual={x:Number(match[1]),y:Number(match[2])},want=add(PAIRED_DRAG_TARGET,delta);
    if(!Number.isFinite(actual.x)||!Number.isFinite(actual.y)||Math.hypot(actual.x-want.x,actual.y-want.y)>PAIRED_DRAG_GEOMETRY_TOLERANCE_MM)return;
  }else{
    const match=new RegExp(`^startAngle: 25\\+0, startLength: ${num}$`).exec(substituted);if(!match)return;
    const actual=Number(match[1]),direction=unit(25),want=Math.max(0,24+delta.x*direction.x+delta.y*direction.y);
    if(!Number.isFinite(actual)||actual<0||Math.abs(actual-want)>PAIRED_DRAG_GEOMETRY_TOLERANCE_MM)return;
  }
  return sourceFingerprint(new Map([[files[0][0],after],files[1]]));
}
