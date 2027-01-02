import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {existsSync,mkdirSync,readFileSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import type {PairedNamedGeometry} from "../../src/performance/pairedCanvasGeometryContract";

export type PairedDragRowsReference=Readonly<{schema:"paired-drag-rows-v1";chunks:readonly string[];rowCount:number;rowsSha256:string}>;
const sha=(bytes:string|Buffer)=>createHash("sha256").update(bytes).digest("hex");
const isDigest=(value:string)=>/^[a-f0-9]{64}$/.test(value);
/** Lossless JSON evidence storage. Split only contiguous Motion/background
 * runs, preserving row order even for invalid/interleaved geometry. Never
 * substitute the oracle or assume the unchanged background: every observed
 * distinct byte sequence is retained, hash-checked before reconstruction. */
export function createPairedDragGeometryArchive(directory:string){
  mkdirSync(directory,{recursive:true});
  const file=(digest:string)=>{assert(isDigest(digest));return join(directory,digest+".json")};
  return {
    store(rows:readonly PairedNamedGeometry[]):PairedDragRowsReference{
      const chunks:string[]=[];let run:PairedNamedGeometry[]=[],motion:boolean|undefined;
      const flush=()=>{
        if(!run.length)return;
        const bytes=JSON.stringify(run),digest=sha(bytes),path=file(digest);
        if(existsSync(path))assert.equal(readFileSync(path,"utf8"),bytes,"existing chunk must be exact bytes");
        else writeFileSync(path,bytes,{flag:"wx"});
        chunks.push(digest);run=[];
      };
      for(const row of rows){const next=row.path.startsWith("Motion.");if(motion!==undefined&&next!==motion)flush();motion=next;run.push(row)}
      flush();return {schema:"paired-drag-rows-v1",chunks,rowCount:rows.length,rowsSha256:sha(JSON.stringify(rows))};
    },
    restore(reference:PairedDragRowsReference):PairedNamedGeometry[]{
      assert.equal(reference.schema,"paired-drag-rows-v1");assert(Number.isSafeInteger(reference.rowCount)&&reference.rowCount>=0&&isDigest(reference.rowsSha256));
      const rows:PairedNamedGeometry[]=[];
      for(const digest of reference.chunks){const bytes=readFileSync(file(digest));assert.equal(sha(bytes),digest,"raw geometry chunk identity mismatch");const chunk=JSON.parse(bytes.toString("utf8")) as unknown;assert(Array.isArray(chunk)&&chunk.length>0);rows.push(...chunk as PairedNamedGeometry[])}
      assert.equal(rows.length,reference.rowCount);assert.equal(sha(JSON.stringify(rows)),reference.rowsSha256,"reconstructed ordered raw geometry differs");return rows;
    }
  };
}
