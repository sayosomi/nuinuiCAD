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

export type PairedDragGeometryArchive=ReturnType<typeof createPairedDragGeometryArchive>;
const record=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==="object"&&!Array.isArray(value);
const namedRows=(value:unknown):value is readonly PairedNamedGeometry[]=>Array.isArray(value)&&value.length>0&&value.every(row=>record(row)&&typeof row.path==="string"&&typeof row.kind==="string"&&Array.isArray(row.coordinates)&&Object.keys(row).length===3);
/** Pack only the normalized actual geometry rows in an otherwise unchanged
 * raw JSON envelope. Raw source, timing, event order, counters and diagnostics
 * remain literal, and unrecognized geometry remains literal rather than lost. */
export function packDragEvidence(value:unknown,archive:PairedDragGeometryArchive):unknown{
  if(namedRows(value))return archive.store(value);
  if(Array.isArray(value))return value.map(item=>packDragEvidence(item,archive));
  if(record(value))return Object.fromEntries(Object.entries(value).map(([key,item])=>[key,packDragEvidence(item,archive)]));
  return value;
}
export function restoreDragEvidence(value:unknown,archive:PairedDragGeometryArchive):unknown{
  if(record(value)&&value.schema==="paired-drag-rows-v1")return archive.restore(value as PairedDragRowsReference);
  if(Array.isArray(value))return value.map(item=>restoreDragEvidence(item,archive));
  if(record(value))return Object.fromEntries(Object.entries(value).map(([key,item])=>[key,restoreDragEvidence(item,archive)]));
  return value;
}
