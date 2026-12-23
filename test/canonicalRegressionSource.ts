import { createHash } from "node:crypto";
import { expect } from "vitest";
import sealedSources from "./fixtures/canonical-regression-sources.json";
import dedicatedExportProjections from "./fixtures/module-export-dedicated-replay-projections.json";
import activeModuleExportProjections from "./fixtures/module-export-regression-projections.json";
import sealedScopedStyleSources from "./fixtures/scoped-style-regression-sources.json";
import generatedVisibilityProjections from "./fixtures/generated-visibility-regression-projections.json";
import namespaceCutoverProjections from "./fixtures/namespace-cutover-replay-projections.json";

const fingerprint = (source: string) => createHash("sha256").update(source).digest("hex");
const sources: Readonly<Record<string, { source: string; sha256: string } | undefined>> = sealedSources;

type SourceEdit = Readonly<{ from: number; before: string; after: string }>;
export type ModuleExportProjection = Readonly<{
  beforeSha256: string;
  activeSha256: string;
  edits: readonly SourceEdit[];
}>;
const projections: Readonly<Record<string, ModuleExportProjection | undefined>> = activeModuleExportProjections;

/** Only the separately sealed active input changes. Archive keys, bytes and oracles stay fixed. */
export const applyModuleExportProjection = (source: string, projection: ModuleExportProjection): string => {
  expect(fingerprint(source)).toBe(projection.beforeSha256);
  let cursor = 0;
  const parts: string[] = [];
  for (const { from, before, after } of projection.edits) {
    expect(Number.isInteger(from) && from >= cursor && from + before.length <= source.length).toBe(true);
    expect(source.slice(from, from + before.length)).toBe(before);
    parts.push(source.slice(cursor, from), after);
    cursor = from + before.length;
  }
  parts.push(source.slice(cursor));
  const active = parts.join("");
  expect(fingerprint(active)).toBe(projection.activeSha256);
  return active;
};

const generatedVisibility: Readonly<Record<string, ModuleExportProjection | undefined>> = generatedVisibilityProjections;

const replayGeneratedVisibility = (source: string) => {
  const projection = generatedVisibility[fingerprint(source)];
  return { projection, active: projection ? applyModuleExportProjection(source, projection) : source };
};

/** Apply the #2370 test-only ledger to exact known replay text, not user Source. */
export const projectGeneratedVisibilityReplaySource = (source: string): string =>
  replayGeneratedVisibility(source).active;

const namespaceCutover:Readonly<Record<string,ModuleExportProjection|undefined>>=namespaceCutoverProjections;
const replayNamespaceCutover=(source:string)=>{
  const projection=namespaceCutover[fingerprint(source)];
  return {projection,active:projection?applyModuleExportProjection(source,projection):source};
};
export const projectNamespaceCutoverReplaySource=(source:string)=>replayNamespaceCutover(source).active;

const dedicatedProjections: Readonly<Record<string, ModuleExportProjection | undefined>> = dedicatedExportProjections;

/** Apply after verifying the caller's independently sealed source or bundle. */
export const projectDedicatedModuleExportSource = (source: string): string => {
  const projection = dedicatedProjections[fingerprint(source)];
  return projectNamespaceCutoverReplaySource(projectGeneratedVisibilityReplaySource(
    projection ? applyModuleExportProjection(source, projection) : source
  ));
};

export const projectDedicatedModuleExportBundle = <T extends { source: string; saved?: Record<string, string> }>(
  fixture: T
): T => ({
  ...fixture,
  source: projectDedicatedModuleExportSource(fixture.source),
  ...(fixture.saved ? { saved: Object.fromEntries(Object.entries(fixture.saved).map(([path, source]) =>
    [path, projectDedicatedModuleExportSource(source)])) } : {})
});

const replay = (archived: string) => {
  const key = fingerprint(archived);
  const canonical = sources[key];
  const source = canonical?.source ?? archived;
  if (canonical) expect(fingerprint(source)).toBe(canonical.sha256);
  const projection = projections[key];
  const afterExport = projection ? applyModuleExportProjection(source, projection) : source;
  const visibility = replayGeneratedVisibility(afterExport);
  const cutover=dedicatedProjections[fingerprint(visibility.active)]?{projection:undefined,active:visibility.active}:replayNamespaceCutover(visibility.active);
  return {source,projection,visibilityProjection:visibility.projection,namespaceProjection:cutover.projection,active:cutover.active};
};

/** Returns the separately sealed current spelling of an archived regression. */
export const canonicalRegressionSource = (archived: string): string => replay(archived).active;

/** Preserve archived output fixtures and their oracles when only a Style
 * declaration and its selectors need distinct names in the current namespace. */
export const scopedStyleRegressionSource = (archived: string): string => {
  const canonical = (sealedScopedStyleSources as typeof sources)[fingerprint(archived)];
  if (!canonical) return canonicalRegressionSource(archived);
  expect(fingerprint(canonical.source)).toBe(canonical.sha256);
  return projectNamespaceCutoverReplaySource(projectGeneratedVisibilityReplaySource(canonical.source));
};

export const canonicalRegressionFiles = (archived: Record<string, string>) => Object.fromEntries(
  Object.entries(archived).map(([file, source]) => [file, canonicalRegressionSource(source)])
);

/** Projects a fixed UTF-16 oracle without accepting a changed selected substring. */
export const canonicalRegressionRanges = <T extends { from: number; to: number }>(
  archived: string,
  ranges: readonly T[]
): T[] => {
  const { source, projection, visibilityProjection, namespaceProjection, active } = replay(archived);
  const removed: number[] = [];
  let currentOffset = 0;
  for (let archivedOffset = 0; archivedOffset < archived.length; archivedOffset++) {
    if (archived[archivedOffset] === source[currentOffset]) {
      currentOffset++;
    } else {
      expect(archived[archivedOffset]).toBe("@");
      removed.push(archivedOffset);
    }
  }
  expect(currentOffset).toBe(source.length);
  const through = (offset: number, edits: readonly SourceEdit[], includeInsertion: boolean) => {
    let result = offset;
    for (const { from, before, after } of edits) {
      if (offset < from || (!includeInsertion && offset === from)) break;
      expect(offset >= from + before.length).toBe(true);
      result += after.length - before.length;
    }
    return result;
  };
  const project = (offset: number, includeInsertion: boolean) => {
    const canonical = offset - removed.filter(marker => marker < offset).length;
    const exported = through(canonical, projection?.edits ?? [], includeInsertion);
    return through(through(exported,visibilityProjection?.edits??[],includeInsertion),namespaceProjection?.edits??[],includeInsertion);
  };
  return ranges.map(range => {
    const from = project(range.from, true);
    const to = range.from === range.to ? from : project(range.to, false);
    const projected = { ...range, from, to };
    expect(active.slice(from, to)).toBe(archived.slice(range.from, range.to));
    return projected;
  });
};
