import assert from "node:assert/strict";
import {mkdtempSync,readdirSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {test} from "vitest";
import {createPairedDragGeometryArchive,packDragEvidence,restoreDragEvidence} from "./pairedDragGeometryArchive";
import {preparePairedDragFixture,PAIRED_DRAG_DELTA} from "./preparePairedDragFixture";
test("archive deduplicates actual byte-identical background and reconstructs every original ordered row",()=>{
  const directory=mkdtempSync(join(tmpdir(),"paired-drag-archive-test-"));try{
    const archive=createPairedDragGeometryArchive(directory),fixture=preparePairedDragFixture(),initial=fixture.initial,after=fixture.geometryAt("cartesian",PAIRED_DRAG_DELTA);
    const a=archive.store(initial),b=archive.store(after);assert.equal(a.chunks.length,2);assert.equal(b.chunks.length,2);
    assert.equal(a.chunks[1],b.chunks[1]);assert.notEqual(a.chunks[0],b.chunks[0]);assert.equal(readdirSync(directory).length,3);
    assert.deepEqual(archive.restore(a),initial);assert.deepEqual(archive.restore(b),after);
    const altered=after.map(row=>row.path==="Panel000.Start"?{...row,coordinates:[99,99]}:row),c=archive.store(altered);
    assert.notEqual(c.chunks[1],b.chunks[1]);assert.deepEqual(archive.restore(c),altered);
    const reordered=[after.at(-1)!,...after.slice(0,-1)],d=archive.store(reordered);assert.deepEqual(archive.restore(d),reordered);assert.notEqual(d.rowsSha256,b.rowsSha256);
  }finally{rmSync(directory,{recursive:true,force:true})}
});
test("refuses tampered/missing chunks, digest substitution and reordered chunk list",()=>{
  const directory=mkdtempSync(join(tmpdir(),"paired-drag-archive-test-"));try{
    const archive=createPairedDragGeometryArchive(directory),a=archive.store(preparePairedDragFixture().initial);
    assert.throws(()=>archive.restore({...a,chunks:[...a.chunks].reverse()}));assert.throws(()=>archive.restore({...a,chunks:["../not-a-digest"]}));assert.throws(()=>archive.restore({...a,chunks:["0".repeat(64)]}));
    writeFileSync(join(directory,a.chunks[0]+".json"),"[]");assert.throws(()=>archive.restore(a));assert.throws(()=>archive.store(preparePairedDragFixture().initial));
  }finally{rmSync(directory,{recursive:true,force:true})}
});

test("full nested raw evidence roundtrips exactly while geometry references share observed background bytes",()=>{
  const directory=mkdtempSync(join(tmpdir(),"paired-drag-archive-test-"));try{
    const archive=createPairedDragGeometryArchive(directory),fixture=preparePairedDragFixture(),raw={browser:{paints:[{geometry:{rows:fixture.initial,transportRows:2061}},{geometry:{rows:fixture.geometryAt("cartesian",PAIRED_DRAG_DELTA),transportRows:2061}}]},source:{text:"unchanged",version:1},unrecognized:[{path:["Motion","A"],kind:"point",point:{x:1,y:2}}]};
    const packed=packDragEvidence(raw,archive);assert.equal(readdirSync(directory).length,3);assert.deepEqual(restoreDragEvidence(JSON.parse(JSON.stringify(packed)),archive),raw);
  }finally{rmSync(directory,{recursive:true,force:true})}
});
