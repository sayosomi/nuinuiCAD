import { isAbsolute } from "node:path";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { prepareRustEvaluation } from "../src/geometry/rustEvaluationRunner";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { evaluationPayloadToResult } from "../src/geometry/evaluationPayload";
import { buildRustEvaluationInput } from "../src/geometry/rustEvaluationInput";
import { authoredBundle } from "./issue1486Support";
import {
  createRustStdioParityClient, fixtureFromSource
} from "./evaluationParitySupport";

const scan = "for item in items {\n  point Mark = coordinate(x: 43, y: 0)\n}";
const producer = (type: string) => `module Scan(items: ${type}) {\n  ${scan}\n}`;
const fixture = async (owner: "root" | "local" | "imported", arrays: string[], type: string, variant: "default" | "forward-alias") => {
  const definitions = arrays.map((members, index) =>
    `const ${owner === "root" ? "items" : `supplied${index}`}: ${type} = [${members}]`).join("\n");
  const points = "point A = coordinate(x: 7, y: 1)\npoint B = coordinate(x: 13, y: 2)\n";
  const instances = (prefix: string) => arrays.map((_, i) =>
    `instance S${i} = ${prefix}Scan(items: ${variant === "forward-alias" ? "namedAlias" : `supplied${i}`})`).join("\n");
  const caller = (prefix: string) => variant === "forward-alias"
    ? `${instances(prefix)}\nconst namedAlias: ${type} = supplied0\n${definitions}\n${points}`
    : `${points}${definitions}\n${instances(prefix)}`;
  if (owner !== "imported") {
    const body = owner === "root" ? `${points}${definitions}\n${scan}` : `${producer(type)}\n${caller("")}`;
    const { compiled } = fixtureFromSource(`nui 1\n${body}`, true);
    if (!compiled) throw new Error("source did not compile");
    return compiled.doc;
  }
  const { compiled, analysis, graph } = await authoredBundle({
    "main.nui": `nui 1\nimport "./lib.nui" as lib\n${caller("lib::")}`,
    "lib.nui": `nui 1\nexport ${producer(type)}`
  }, "main.nui");
  expect(graph.valid).toBe(true);
  expect(analysis.diagnostics).toEqual([]);
  if (!isLastGoodDslDocument(compiled)) throw new Error(JSON.stringify(compiled.diagnostics));
  return compiled;
};

describe("Module named optional point iteration, real Rust and TS", () => {
  let rust: ReturnType<typeof createRustStdioParityClient>;
  beforeAll(() => {
    const prebuiltBinaryPath = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof prebuiltBinaryPath !== "string" || !isAbsolute(prebuiltBinaryPath)) {
      throw new Error("missing immutable Rust stdio artifact for Module optional point iteration");
    }
    rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath });
  });
  afterAll(() => rust?.dispose());
  const verify = async (owner: "root" | "local" | "imported", arrays: string[], type = "point?[]", variant: "default" | "forward-alias" = "default") => {
    const doc = await fixture(owner, arrays, type, variant);
    expect(doc.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    const { elements, evaluationLimitIndex } = doc.document;
    const options = buildEvaluationOptions({ compiledDocument: doc, evaluationLimitIndex });
    expect(prepareRustEvaluation(elements, options).rustEligible).toBe(true);
    const input = buildRustEvaluationInput(elements, options);
    const loops = elements.filter(e => e.type === "forGroup");
    const ids = loops.map(e => e.iterationSourceValueId);
    const sources = options.optionalGeometryIterationSources;
    const expectedCount = arrays.flatMap(m => m ? m.split(", ") : []).length;
    expect(ids).toHaveLength(arrays.length);
    expect(new Set(ids).size).toBe(ids.length);
    if (type === "point[]") {
      expect(sources?.size ?? 0).toBe(0);
    } else {
      expect(sources?.size).toBe(arrays.length);
      for (const [i, members] of arrays.entries()) {
        const valueId = ids[i]!;
        const expected = (members ? members.split(", ") : []).map(name => name === "none" ? { kind: "none" } : {
          kind: "some",
          target: { kind: "drawable", elementId: elements.find(e => e.name === name)!.id, geometryType: "point" }
        });
        expect(sources?.get(valueId)).toEqual({geometryType: "point", members: expected});
        expect(input.geometryCollectionNodes?.find(node => node.collectionValueId === valueId)).toMatchObject({
          optionalIterationSource: { geometryType: "point", members: expected }
        });
      }
    }
    for (const payload of [evaluateElementsReferencePayload(elements, options), await rust.evaluateInput(input)]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      const rows = result.forGroupGeneratedRows;
      expect(rows).toHaveLength(expectedCount);
      expect(new Set(rows.map(row => row.generatedElementId)).size).toBe(expectedCount);
      for (const [i, loop] of loops.entries()) {
        const expectedOccurrences = (arrays[i] ? arrays[i]!.split(", ") : []).map((_, iterationIndex) => [
          { templateForGroupId: loop.id, iterationIndex }
        ]);
        expect(rows.filter(row => row.forGroupId === loop.id).map(row => row.occurrencePath)).toEqual(expectedOccurrences);
      }
      for (const row of rows) expect(result.computedGeometry.get(row.generatedElementId)).toMatchObject({ kind: "point", x: 43, y: 0 });
    }
  };
  it.each(["root", "local", "imported"] as const)("preserves ordered presence and empty values for %s", async (owner) => {
    for (const members of ["A, none", "none, A", "none", "A", ""]) await verify(owner, [members]);
    await verify(owner, ["A"], "point[]");
  });
  it("keeps separate imported-instance owners and opposite member order", async () => {
    await verify("imported", ["A, none", "none, B"]);
  });
  it.each(["local", "imported"] as const)("follows a named alias and forward point/source in %s", async (owner) => {
    await verify(owner, ["A, none"], "point?[]", "forward-alias");
  });
  it("preserves an unavailable member, but stops an unavailable named source rather than treating it as empty", async () => {
    const evaluate = async (intro: string) => {
      const { compiled } = fixtureFromSource(`nui 1
point A = coordinate(x: 7, y: 1)
${intro}
${producer("point?[]")}
instance S = Scan(items: supplied)`, true);
      if (!compiled) throw new Error("source did not compile");
      const doc = compiled.doc;
      expect(doc.diagnostics.filter(d => d.severity === "error")).toEqual([]);
      const { elements, evaluationLimitIndex } = doc.document;
      const options = buildEvaluationOptions({ compiledDocument: doc, evaluationLimitIndex });
      expect(prepareRustEvaluation(elements, options).rustEligible).toBe(true);
      const loop = elements.find(e => e.type === "forGroup");
      expect(loop?.iterationSourceValueId).toBeTruthy();
      const valueId = loop!.iterationSourceValueId!;
      const wire = buildRustEvaluationInput(elements, options);
      return {
        valueId,
        plan: options.optionalGeometryIterationSources?.get(valueId),
        wirePlan: wire.geometryCollectionNodes?.find(node => node.collectionValueId === valueId),
        results: [evaluateElementsReferencePayload(elements, options), await rust.evaluateInput(wire)].map(payload => evaluationPayloadToResult(payload))
      };
    };
    const member = await evaluate("const unresolved: point? = none\nconst supplied: point?[] = [unresolved, none]");
    expect(member.plan).toEqual({ geometryType: "point", members: [{ kind: "unavailable" }, { kind: "none" }] });
    expect(member.wirePlan).toMatchObject({ optionalIterationSource: member.plan });
    for (const result of member.results) {
      expect(result.errors).toEqual([]);
      expect(result.forGroupGeneratedRows.map(row => row.iterationIndex)).toEqual([0, 1]);
    }

    const source = await evaluate("const originals: point?[] = [A, none]\nconst supplied: point?[] = if (true) { originals } else { [] }");
    expect(source.plan).toBeUndefined();
    expect(source.wirePlan).toBeUndefined();
    for (const result of source.results) {
      expect(result.forGroupGeneratedRows).toEqual([]);
      expect(result.errors).toEqual([expect.objectContaining({
        missingDependencyId: source.valueId, missingDependencyName: "items"
      })]);
    }
  });
});
