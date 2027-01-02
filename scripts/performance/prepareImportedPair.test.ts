import assert from "node:assert/strict";
import { test } from "vitest";
import { preparePair, verifyImportedPairGeometry } from "./prepareImportedPair";

test("committed 256 Part fixture pairs exact source hashes and independently computed full named geometry",()=>{
  const p=preparePair();
  assert.equal(p.placementCount,256);assert.equal(p.namedGeometryCount,1024);
  assert.notEqual(p.sourceSha256.legacy,p.sourceSha256.typescript);
  assert.notEqual(p.afterEdit.legacy,p.sourceSha256.legacy);assert.notEqual(p.afterEdit.typescript,p.sourceSha256.typescript);
  assert.equal(verifyImportedPairGeometry([...p.geometry].reverse(),p.geometry),p.geometrySha256);
  const changed=p.geometry.filter((shape,i)=>JSON.stringify(shape)!==JSON.stringify(p.changedGeometry[i]));
  assert.equal(changed.length,4);assert(changed.every(s=>s.path.startsWith("Panel000.")));
  assert.equal(verifyImportedPairGeometry(p.changedGeometry,p.changedGeometry),p.afterGeometrySha256);
  assert.throws(()=>verifyImportedPairGeometry(p.geometry,p.changedGeometry),/Wrong geometry/);
  const wrong=p.geometry.map(g=>g.path==="Panel000.Dart"?{...g,coordinates:g.coordinates.map((v,i)=>i===2?v+1:v)}:g);
  assert.throws(()=>verifyImportedPairGeometry(wrong,p.geometry),/Wrong geometry Panel000.Dart/);
  assert.throws(()=>verifyImportedPairGeometry(p.geometry.slice(1),p.geometry),/Wrong named geometry count/);
});

