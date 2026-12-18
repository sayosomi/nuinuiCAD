import { expect, it, vi } from "vitest";
import { queryDslGeneratedLegacyRangeTarget } from "@nuinuicad/nui-language";
import { generatedLegacyRangeSelectorFor } from "../src/geometry/generatedLegacyRangeInspection";
import { buildRustEvaluationInput } from "../src/geometry/rustEvaluationInput";
import { fixtureFromSource, optionsFor } from "./evaluationParitySupport";

const probes = vi.hoisted(() => ({ owner: vi.fn(), carry: vi.fn() }));
vi.mock("../src/geometry/bindingVersionPayload", async importOriginal => {
  const actual = await importOriginal<typeof import("../src/geometry/bindingVersionPayload")>();
  return {
    ...actual,
    buildRustBindingMutationPayload: (...args: Parameters<typeof actual.buildRustBindingMutationPayload>) => {
      const result = actual.buildRustBindingMutationPayload(...args);
      if (result) {
        vi.spyOn(result.forGroupOwners, "find").mockImplementation(predicate =>
          Array.prototype.find.call(result.forGroupOwners,
            (...items: Parameters<typeof predicate>) => { probes.owner(); return predicate(...items); }));
        const carries = result.immutableForGroups;
        if (carries) vi.spyOn(carries, "find").mockImplementation(predicate =>
          Array.prototype.find.call(carries,
            (...items: Parameters<typeof predicate>) => { probes.carry(); return predicate(...items); }));
      }
      return result;
    }
  };
});

it("#2152 does not scan ordered owners or carries without an admitted generated selector", () => {
  const point = "  point P = coordinate(x: offset + i + 4, y: 0)";
  const fixture = fixtureFromSource([
    "nui 1", "const offset: number = -12",
    "for j in range(min: 0, max: 0, step: 1) carry unrelated: number = 0 {",
    "  next unrelated = unrelated + 1", "}",
    "for i in range(min: 0, max: 1, step: 1) {", "  const localWitness: number = i",
    point, "}"
  ].join("\n"), true);
  const doc = fixture.compiled!.doc;
  const options = optionsFor(fixture);
  const target = queryDslGeneratedLegacyRangeTarget(doc, { line: 7, character: point.indexOf("+") })!;
  const selector = generatedLegacyRangeSelectorFor(doc, target)!;
  expect(selector.executionMode).toBe("ordered");

  for (const requested of [
    options, { ...options, generatedLegacyRangeSelector: selector, evaluationLimitIndex: 1 }
  ]) {
    const ordinary = buildRustEvaluationInput(fixture.elements, requested);
    expect(ordinary.bindingVersions?.forGroupOwners.length).toBeGreaterThan(0);
    expect(ordinary.bindingVersions?.immutableForGroups?.length).toBeGreaterThan(0);
    expect(ordinary).not.toHaveProperty("inspectionSelector");
    expect(probes.owner).not.toHaveBeenCalled();
    expect(probes.carry).not.toHaveBeenCalled();
  }

  expect(buildRustEvaluationInput(fixture.elements, { ...options, generatedLegacyRangeSelector: selector }).inspectionSelector)
    .toEqual({ mode: "generatedLegacyRange", selector });
  expect(probes.owner).toHaveBeenCalled();
  expect(probes.carry).toHaveBeenCalled();
});
