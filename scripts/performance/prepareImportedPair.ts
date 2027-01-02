import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { sourceFingerprint } from "../../packages/pattern-runtime/src/source-fingerprint.ts";

const sourceDir = resolve(dirname(fileURLToPath(import.meta.url)), "../../performance/fixtures/canvas-open-v1");
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
type Pt = readonly [number, number];
import type { PairedNamedGeometry as NamedGeometry } from "../../src/performance/pairedCanvasGeometryContract";
type Placement = Readonly<{ name: string; x: number; y: number }>;
const fixedLibrary = `nui 1

export module Panel(x: number, y: number) {
  point Start = coordinate(x: x, y: y)
  point End = offset(from: Start, dx: 12, dy: -18)
  line Seam = segment(start: Start, end: End)
  curve Dart = bezier(start: Start, end: End, startAngle: 18, startLength: 8, endAngle: 198, endLength: 8)
}
`;
const tsLibrary = `import { canvas, definePart, point, offset, segment, bezier } from '@nuinuicad/sdk'
export const Panel = definePart(({ x, y }: { x: number, y: number }) => {
  const Start = point(x, y)
  const End = offset(Start, 12, -18)
  const Seam = segment(Start, End)
  const Dart = bezier(Start, End, { startAngle: 18, startLength: 8, endAngle: 198, endLength: 8 })
  return { Start, End, Seam, Dart }
})
export const preview = canvas({ draw: () => Panel({ x: 0, y: 0 }) })
`;
const oldHeader='nui 1\nimport "./panel-library.nui" as pattern\n\n';
const instance = /^instance (Panel\d{3}) = pattern::Panel\(x: (-?\d+), y: (-?\d+)\)$/;
function oldRoot(placements: readonly Placement[]) {
  return oldHeader + placements.map(({name,x,y})=>`instance ${name} = pattern::Panel(x: ${x}, y: ${y})`).join("\n")+"\n";
}
function tsRoot(placements: readonly Placement[]) {
  return `import { canvas, definePart } from '@nuinuicad/sdk'
import { Panel } from './panel-library.ts'
const Drawing = definePart(() => ({
${placements.map(({name,x,y})=>`  ${name}: Panel({ x: ${x}, y: ${y} })`).join(",\n")}
}))
export const view = canvas({ draw: () => Drawing({}) })
`;
}
const handle = (p: Pt, angle: number) => [p[0]+8*Math.cos(angle*Math.PI/180),p[1]+8*Math.sin(angle*Math.PI/180)] as const;
const namedOracle = (placements: readonly Placement[]): NamedGeometry[] => placements.flatMap(({name,x,y}) => {
  const start: Pt=[x,y],end: Pt=[x+12,y-18];
  // End tangent angle points along the curve into the endpoint; the
  // incoming handle is 180 degrees opposite (existing nui/SDK convention).
  const control1=handle(start,18),control2=handle(end,198+180);
  return [
    {path:name+".Start",kind:"point" as const,coordinates:start},
    {path:name+".End",kind:"point" as const,coordinates:end},
    {path:name+".Seam",kind:"segment" as const,coordinates:[...start,...end]},
    {path:name+".Dart",kind:"bezier" as const,coordinates:[...start,...control1,...control2,...end]}
  ];
}).sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);

// Capture adapters must account for all runtime rows (including known derived
// endpoints); this checks their normalized authored-named geometry roster.
export function verifyImportedPairGeometry(actual: readonly NamedGeometry[], expected: readonly NamedGeometry[]): string {
  const sorted = [...actual].sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
  assert.equal(sorted.length, expected.length, "Wrong named geometry count");
  for(let i=0;i<expected.length;i++){
    const want=expected[i]!,got=sorted[i]!;
    assert.equal(got.path,want.path);assert.equal(got.kind,want.kind);assert.equal(got.coordinates.length,want.coordinates.length);
    got.coordinates.forEach((value,j)=>assert(Number.isFinite(value)&&Math.abs(value-want.coordinates[j]!)<1e-7,
      `Wrong geometry ${want.path} coordinate ${j}`));
  }
  return hash(JSON.stringify(expected)); // only after all independent checks
}
export function preparePair() {
  const manifest=JSON.parse(readFileSync(join(sourceDir,"manifest.json"),"utf8"));
  const entry=manifest.fixtures.find((f:{id:string})=>f.id==="imported");
  assert(entry&&entry.files.length===2);
  const legacyFiles=[["imported-root.nui",readFileSync(join(sourceDir,"imported-root.nui"),"utf8")],
    ["panel-library.nui",readFileSync(join(sourceDir,"panel-library.nui"),"utf8")]] as const;
  for(const [path,source] of legacyFiles)assert.equal(hash(source),entry.files.find((f:{path:string})=>f.path===path)?.sha256);
  assert.equal(legacyFiles[1][1],fixedLibrary,"Fixture operation semantics changed; re-audit pair");
  assert(legacyFiles[0][1].startsWith(oldHeader));
  const rows=legacyFiles[0][1].slice(oldHeader.length).trimEnd().split("\n");
  const placements=rows.map(row=>{
    const m=instance.exec(row);assert(m,"Unknown legacy fixture syntax");return {name:m[1]!,x:Number(m[2]),y:Number(m[3])};
  });
  assert.equal(placements.length,256);assert.equal(new Set(placements.map(p=>p.name)).size,256);
  assert.equal(oldRoot(placements),legacyFiles[0][1]);
  const typescriptFiles=[["imported-root.ts",tsRoot(placements)],["panel-library.ts",tsLibrary]] as const;
  const sourceSha256={legacy:sourceFingerprint(new Map(legacyFiles)),typescript:sourceFingerprint(new Map(typescriptFiles))};
  const geometry=namedOracle(placements);
  const variant=placements.map((p,i)=>i===0?{...p,x:p.x+1}:p);
  const changedGeometry=namedOracle(variant);
  const afterEdit={legacy:sourceFingerprint(new Map([["imported-root.nui",oldRoot(variant)],legacyFiles[1]])),
    typescript:sourceFingerprint(new Map([["imported-root.ts",tsRoot(variant)],typescriptFiles[1]]))};
  const geometrySha256=hash(JSON.stringify(geometry)),afterGeometrySha256=hash(JSON.stringify(changedGeometry));
  const equivalenceSha256=hash(JSON.stringify({sourceSha256,geometrySha256,afterEdit,afterGeometrySha256}));
  return { legacyFiles,typescriptFiles,geometry,changedGeometry,sourceSha256,afterEdit,geometrySha256,afterGeometrySha256,equivalenceSha256,
    legacyTrackerFixtureHash:entry.hash as string,placementCount:placements.length, namedGeometryCount:geometry.length };
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const output=process.argv[2];assert(output&&process.argv.length===3,"usage: tsx prepareImportedPair.ts <new-output-directory>");
  mkdirSync(output); const pair=preparePair();
  for(const [side,files] of [["legacy",pair.legacyFiles],["typescript",pair.typescriptFiles]] as const){
    mkdirSync(join(output,side));for(const [name,source] of files)writeFileSync(join(output,side,name),source,{flag:"wx"});
  }
  writeFileSync(join(output,"oracle.json"),JSON.stringify(pair,null,2)+"\n",{flag:"wx"});
}
