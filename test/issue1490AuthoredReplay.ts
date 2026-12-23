import { createHash } from "node:crypto";
import { applyModuleExportProjection, canonicalRegressionRanges, canonicalRegressionSource, type ModuleExportProjection } from "./canonicalRegressionSource";
import namespaceProjections from "./fixtures/issue-1490/namespace-projections.json";
import archiveProjections from "./fixtures/issue-1490/module-export-projections.json";

const archiveProjectionByHash: Readonly<Record<string, ModuleExportProjection | undefined>> = archiveProjections;
const projectModuleExports = (source: string): string => {
  const projection = archiveProjectionByHash[createHash("sha256").update(source).digest("hex")];
  return projection ? applyModuleExportProjection(source, projection) : source;
};

// #1490's sealed authored sources only need the public Record export's
// instance separator projected. Qualified type, callee and re-export names
// as well as nominal Record fields retain their original punctuation.
const publicRecordSeparators = (canonical: string) =>
  [...canonical.matchAll(/\bprovider(::)(?=out\.[xy]\b)/g)].map(match => match.index + "provider".length);

const authored1490BeforeNamespace = (archived: string): string => {
  const canonical = projectModuleExports(canonicalRegressionSource(archived));
  return publicRecordSeparators(canonical).reduceRight((source, from) =>
    source.slice(0, from) + "." + source.slice(from + 2), canonical);
};

const namespaceProjection = (source:string): ModuleExportProjection | undefined =>
  (namespaceProjections as Readonly<Record<string,ModuleExportProjection|undefined>>)[createHash("sha256").update(source).digest("hex")];
export const authored1490Source = (archived:string):string => {
  const source=authored1490BeforeNamespace(archived);
  const projection=namespaceProjection(source);
  return projection?applyModuleExportProjection(source,projection):source;
};

export const authored1490Files = (files: Record<string, string>) =>
  Object.fromEntries(Object.entries(files).map(([file, archived]) => [file, authored1490Source(archived)]));

export const authored1490Ranges = <T extends { from: number; to: number }>(
  archived: string, ranges: readonly T[]
): T[] => {
  const canonical = canonicalRegressionSource(archived);
  if (ranges.length && projectModuleExports(canonical) !== canonical) {
    throw new Error("The #1490 dependency projections have no sealed rename edits");
  }
  const separators = publicRecordSeparators(canonical);
  const authored = authored1490Source(archived);
  const project = (offset: number) => offset - separators.filter(from => from + 2 <= offset).length;
  return canonicalRegressionRanges(archived, ranges).map((range, index) => {
    if (separators.some(from => from < range.to && range.from < from + 2)) {
      throw new Error("A sealed #1490 rename range overlaps the migrated separator");
    }
    const fromBefore = project(range.from);
    const toBefore = project(range.to);
    const projection=namespaceProjection(authored1490BeforeNamespace(archived));
    const shift=(offset:number)=>offset+(projection?.edits.filter(edit=>edit.from+edit.before.length<=offset)
      .reduce((sum,edit)=>sum+edit.after.length-edit.before.length,0)??0);
    if(projection?.edits.some(edit=>edit.before.length&&edit.from<toBefore&&fromBefore<edit.from+edit.before.length))
      throw Error("A sealed #1490 rename range intersects a namespace projection");
    const from=shift(fromBefore),to=shift(toBefore);
    if (authored.slice(from, to) !== archived.slice(ranges[index]!.from, ranges[index]!.to)) {
      throw new Error("A sealed #1490 rename range changed text during punctuation projection");
    }
    return { ...range, from, to };
  });
};
