import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { parseDslSnapshot } from "@nuinuicad/nui-language";
import { applyModuleExportProjection, type ModuleExportProjection } from "./canonicalRegressionSource";
import canonical from "./fixtures/canonical-regression-sources.json";
import canonicalProjections from "./fixtures/module-export-regression-projections.json";
import source1464 from "./fixtures/issue-1464/authored-reference-sources.json";
import projections1464 from "./fixtures/issue-1464/module-export-projections.json";
import source1503 from "./fixtures/issue-1503/authored-separator-sources.json";
import projections1503 from "./fixtures/issue-1503/module-export-projections.json";
import source1511 from "./fixtures/issue-1511/authored-reference-sources.json";
import projections1511 from "./fixtures/issue-1511/module-export-projections.json";

import additionalProjections from "./fixtures/module-export-dedicated-replay-projections.json";
import generatedCarrySources from "./fixtures/issue1408/canonical-sources.json";
import recordMatrixSources from "./fixtures/issue-1484/canonical-sources.json";
import endpointSources from "./fixtures/issue1260-d1/canonical-sources.json";
import ordinalSources from "./fixtures/issue1194-d1/canonical-sources.json";
import ordinalResidualSources from "./fixtures/issue1194-d1/residual-authored-sources.json";
import ordinalResidual3Sources from "./fixtures/issue1194-d1/residual3-authored-sources.json";

const individualSeals = (
  registries: readonly Readonly<Record<string, { source: string; saved?: Record<string, string> }>>[]
) => Object.fromEntries(registries.flatMap(registry => Object.values(registry).flatMap(bundle =>
  [bundle.source, ...Object.values(bundle.saved ?? {})].map(source => {
    const sha256 = createHash("sha256").update(source).digest("hex");
    return [sha256, { sha256, source }] as const;
  })
)));

const additionalSources = individualSeals([
  generatedCarrySources, recordMatrixSources, endpointSources,
  ordinalSources, ordinalResidualSources, ordinalResidual3Sources
]);

type SealedSources = Readonly<Record<string, { source: string; sha256: string }>>;
const ledgers: readonly [string, SealedSources, Readonly<Record<string, ModuleExportProjection>>, number, number][] = [
  ["central", canonical, canonicalProjections, 329, 518],
  ["#1464", source1464, projections1464, 7, 8],
  ["#1503", source1503, projections1503, 15, 52],
  ["#1511", source1511, projections1511, 1, 3],
  ["additional exact replay sources", additionalSources, additionalProjections, 241, 419]
];
const legacy = /^[ \t]*export[ \t]+(?:const|point|line|path|curve|arc|text|image)\b/gm;

describe("sealed historical Module export corpus", () => {
  it.each(ledgers)("%s keeps the sealed key and replaces only the inventoried prefixes and tables", (_name, sources, projections, keys, entries) => {
    const expected = Object.keys(sources).filter(key => [...sources[key]!.source.matchAll(legacy)].length > 0);
    expect(expected).toHaveLength(keys);
    expect(Object.keys(projections).sort()).toEqual(expected.sort());
    let removed = 0;
    for (const key of expected) {
      const { sha256, source } = sources[key]!;
      const projection = projections[key]!;
      expect(projection.beforeSha256).toBe(sha256);
      for (const edit of projection.edits) {
        if (edit.before) {
          expect(edit.before).toMatch(/^export[ \t]+$/);
          expect(edit.after).toBe("");
          removed++;
        } else {
          const lines = edit.after.trim().split(/\r?\n/).map(line => line.trim());
          expect(lines.shift()).toBe("export {");
          expect(lines.pop()).toBe("}");
          expect(lines.length).toBeGreaterThan(0);
          for (const line of lines) expect(line).toMatch(/^([_\p{ID_Start}][_\p{ID_Continue}]*): \1,$/u);
        }
      }
      const active = applyModuleExportProjection(source, projection);
      expect([...active.matchAll(legacy)]).toHaveLength(0);
      const parsed = parseDslSnapshot({ normalizedSource: active.replace(/\r\n/g, "\n"), sourceRevision: 1 }, true);
      expect(parsed.statements.flatMap(statement => statement.kind === "moduleExportBlock" ? statement.entries : []))
        .toHaveLength(projection.edits.filter(edit => edit.before.length > 0).length);
    }
    expect(removed).toBe(entries);
  });
});
