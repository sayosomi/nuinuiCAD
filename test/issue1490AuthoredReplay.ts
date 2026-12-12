import { canonicalRegressionRanges, canonicalRegressionSource } from "./canonicalRegressionSource";

// #1490's sealed authored sources only need the public Record export's
// instance separator projected. Qualified type, callee and re-export names
// as well as nominal Record fields retain their original punctuation.
const publicRecordSeparators = (canonical: string) =>
  [...canonical.matchAll(/\bprovider(::)(?=out\.[xy]\b)/g)].map(match => match.index + "provider".length);

export const authored1490Source = (archived: string): string => {
  const canonical = canonicalRegressionSource(archived);
  return publicRecordSeparators(canonical).reduceRight((source, from) =>
    source.slice(0, from) + "." + source.slice(from + 2), canonical);
};

export const authored1490Files = (files: Record<string, string>) =>
  Object.fromEntries(Object.entries(files).map(([file, archived]) => [file, authored1490Source(archived)]));

export const authored1490Ranges = <T extends { from: number; to: number }>(
  archived: string, ranges: readonly T[]
): T[] => {
  const separators = publicRecordSeparators(canonicalRegressionSource(archived));
  const authored = authored1490Source(archived);
  const project = (offset: number) => offset - separators.filter(from => from + 2 <= offset).length;
  return canonicalRegressionRanges(archived, ranges).map((range, index) => {
    if (separators.some(from => from < range.to && range.from < from + 2)) {
      throw new Error("A sealed #1490 rename range overlaps the migrated separator");
    }
    const from = project(range.from);
    const to = project(range.to);
    if (authored.slice(from, to) !== archived.slice(ranges[index]!.from, ranges[index]!.to)) {
      throw new Error("A sealed #1490 rename range changed text during punctuation projection");
    }
    return { ...range, from, to };
  });
};
