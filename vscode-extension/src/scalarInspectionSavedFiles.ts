import { createHash } from "node:crypto";
import { constants as fileFlags, type BigIntStats } from "node:fs";
import { open, realpath, stat } from "node:fs/promises";
import { TextDecoder } from "node:util";
import { savedSourceFingerprintFromHost } from "@nuinuicad/nui-language/workspace";
import { normalizedSourceFor } from "./sourceOffsetAdapter";

export const fingerprintFor = (bytes: Uint8Array): ReturnType<typeof savedSourceFingerprintFromHost> =>
  savedSourceFingerprintFromHost(`sha256:${createHash("sha256").update(bytes).digest("hex")}`);
export const maxScalarInspectionFileBytes = 1024 * 1024;
const maxScalarInspectionTotalBytes = 8 * maxScalarInspectionFileBytes;
const maxScalarInspectionFileReads = 16;
const utf8Decoder = new TextDecoder("utf-8", { fatal: true });
const sameRegularFile = (a: BigIntStats, b: BigIntStats): boolean =>
  a.isFile() && b.isFile() && a.dev === b.dev && a.ino === b.ino &&
  a.size === b.size && a.mtimeNs === b.mtimeNs && a.ctimeNs === b.ctimeNs;

const readBoundedInspectionFile = async (
  filePath: string, budget: number, isCurrent: () => boolean, openFile: typeof open
): Promise<Buffer | null> => {
  if (!isCurrent() || budget < 1 || !Number.isInteger(fileFlags.O_NONBLOCK) ||
      fileFlags.O_NONBLOCK <= 0 || !Number.isInteger(fileFlags.O_NOFOLLOW) ||
      fileFlags.O_NOFOLLOW <= 0) return null;
  const canonicalBefore = await realpath(filePath);
  if (!isCurrent()) return null;
  const before = await stat(canonicalBefore, { bigint: true });
  if (!isCurrent() || !before.isFile() || before.size >= BigInt(budget)) return null;
  const handle = await openFile(canonicalBefore, fileFlags.O_RDONLY | fileFlags.O_NONBLOCK | fileFlags.O_NOFOLLOW);
  try {
    if (!isCurrent()) return null;
    const opened = await handle.stat({ bigint: true });
    if (!isCurrent() || !sameRegularFile(before, opened)) return null;
    const buffer = Buffer.allocUnsafe(budget);
    let length = 0;
    for (let count = 0; count < maxScalarInspectionFileReads && length < budget; count++) {
      if (!isCurrent()) return null;
      const { bytesRead } = await handle.read(buffer, length, budget - length, length);
      if (!isCurrent()) return null;
      if (bytesRead !== 0) {
        length += bytesRead;
        continue;
      }
      if (BigInt(length) !== opened.size ||
          !sameRegularFile(opened, await handle.stat({ bigint: true })) || !isCurrent()) return null;
      const canonicalAfter = await realpath(filePath);
      if (!isCurrent() || canonicalBefore !== canonicalAfter ||
          !sameRegularFile(opened, await stat(canonicalAfter, { bigint: true })) || !isCurrent()) return null;
      return buffer.subarray(0, length);
    }
    return null; // The read budget must leave room to prove EOF.
  } finally {
    await handle.close();
  }
};


export type ScalarInspectionSavedFile = Readonly<{
  filePath:string;
  fingerprint:ReturnType<typeof fingerprintFor>;
  normalizedSource:string;
}>;

/** Verify only the already-authorized saved dependencies. The active-graph
 * owner provides an exact current predicate and validates every dependency
 * before yielding it. This shared bounded file loop never builds a graph. */
export async function verifyScalarInspectionSavedFiles(
  files:Iterable<ScalarInspectionSavedFile|undefined>,
  current:()=>boolean,
  openFile:typeof open=open
):Promise<boolean>{
  if(!current())return false;
  let remaining=maxScalarInspectionTotalBytes;
  try{
    for(const saved of files){
      if(!current()||!saved)return false;
      const budget=Math.min(maxScalarInspectionFileBytes,remaining);
      const bytes=await readBoundedInspectionFile(saved.filePath,budget,current,openFile);
      if(!current()||!bytes||fingerprintFor(bytes)!==saved.fingerprint||
        normalizedSourceFor(utf8Decoder.decode(bytes))!==saved.normalizedSource)return false;
      remaining-=bytes.length+1; // Charge space for the EOF sentinel, even on an empty file.
    }
    return current();
  }catch{return false}
}
