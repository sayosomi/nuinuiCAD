import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { parseDslSnapshot } from "@nuinuicad/nui-language";
import { applyModuleExportProjection, projectGeneratedVisibilityReplaySource, type ModuleExportProjection } from "./canonicalRegressionSource";
import canonical from "./fixtures/canonical-regression-sources.json";
import canonicalProjections from "./fixtures/module-export-regression-projections.json";
import scopedStyleSources from "./fixtures/scoped-style-regression-sources.json";
import retiredVisibilityProjections from "./fixtures/generated-visibility-regression-projections.json";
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
import adjacent1410 from "./fixtures/issue1410/adjacent.json";
import adjacent1412 from "./fixtures/issue1412/adjacent.json";
import { cases as cases1464 } from "./fixtures/issue-1464/cases";
import reductions1468 from "./fixtures/issue-1468/r2-r3.json";
import matrix1488 from "./fixtures/issue-1488/matrix.json";
import { reductions as reductions1428 } from "./fixtures/issue-stage7/reductions";
import { campaign as campaign1428 } from "./fixtures/issue-stage7/model";

const individualSeals = (
  registries: readonly Readonly<Record<string, { source: string; saved?: Record<string, string> }>>[]
) => Object.fromEntries(registries.flatMap(registry => Object.values(registry).flatMap(bundle =>
  [bundle.source, ...Object.values(bundle.saved ?? {})].map(source => {
    const sha256 = createHash("sha256").update(source).digest("hex");
    return [sha256, { sha256, source }] as const;
  })
)));

const candidateArchivedInputs = [
  ...adjacent1410.map(row => row.source),
  ...adjacent1412.map(row => row.source),
  cases1464.find(row => row.id === "I05")!.source,
  ...reductions1468.map(row => row.source),
  ...matrix1488.flatMap(row => [...Object.values(row.saved), row.dirty]),
  ...[...reductions1428, ...campaign1428()].map(row => row.source)
];
// Central projections already own their exact source; only the remaining
// independently inventoried inputs are part of the dedicated replay registry.
const supplementalSources = candidateArchivedInputs.flatMap(source => {
  const sha256 = createHash("sha256").update(source).digest("hex");
  if (sha256 in canonicalProjections) return [];
  return [{ source: (canonical as SealedSources)[sha256]?.source ?? source }];
});

const additionalSources = individualSeals([
  generatedCarrySources, recordMatrixSources, endpointSources,
  ordinalSources, ordinalResidualSources, ordinalResidual3Sources,
  Object.fromEntries(supplementalSources.map((item, index) => [index, item]))
]);

type SealedSources = Readonly<Record<string, { source: string; sha256: string }>>;
const ledgers: readonly [string, SealedSources, Readonly<Record<string, ModuleExportProjection>>, number, number][] = [
  ["central", canonical, canonicalProjections, 329, 518],
  ["#1464", source1464, projections1464, 7, 8],
  ["#1503", source1503, projections1503, 15, 52],
  ["#1511", source1511, projections1511, 1, 3],
  ["additional exact replay sources", additionalSources, additionalProjections, 299, 488]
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


it("#2370 removes only the old for display argument from sealed active replay inputs", () => {
  const previous: Readonly<Record<string, ModuleExportProjection | undefined>> = canonicalProjections;
  const inputs = [
    ...Object.entries(canonical).map(([key, {source}]) => {
      const plan = previous[key];
      return plan ? applyModuleExportProjection(source, plan) : source;
    }),
    ...Object.values(scopedStyleSources).map(({ source }) => source),
  ];
  const eligible = new Map(inputs.filter(source => source.includes("showGenerated")).map(source => [
    createHash("sha256").update(source).digest("hex"), source
  ] as const));
  expect(eligible.size).toBe(56);
  expect(Object.keys(retiredVisibilityProjections).sort()).toEqual([...eligible.keys()].sort());
  let edits = 0;
  for (const [hash, plan] of Object.entries(retiredVisibilityProjections)) {
    const before = eligible.get(hash)!;
    for (const edit of plan.edits) {
      expect(edit.before).toMatch(/^,[ \t]*showGenerated:[ \t]*true$/u);
      expect(edit.after).toBe("");
      edits++;
    }
    const active = projectGeneratedVisibilityReplaySource(before);
    expect(active).toBe(applyModuleExportProjection(before, plan));
    expect(active).not.toContain("showGenerated");
    expect(projectGeneratedVisibilityReplaySource(before + " ")).toBe(before + " ");
  }
  expect(edits).toBe(58);
});
