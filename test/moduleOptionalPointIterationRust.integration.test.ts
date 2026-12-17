import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { prepareRustEvaluation } from "../src/geometry/rustEvaluationRunner";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { evaluationPayloadToResult } from "../src/geometry/evaluationPayload";
import { buildRustEvaluationInput } from "../src/geometry/rustEvaluationInput";
import { authoredBundle } from "./issue1486Support";
import {
  createRustStdioParityClient, fixtureFromSource
} from "./evaluationParitySupport";

const scan = "for item in items {\n  point Mark = coordinate(x: 43, y: 0)\n}";
const producer = (type: string) => `module Scan(items: ${type}) {\n  ${scan}\n}`;
const fixture = async (owner: "root" | "local" | "imported", arrays: string[], type = "point?[]") => {
  const definitions = arrays.map((members, index) =>
    `const ${owner === "root" ? "items" : `supplied${index}`}: ${type} = [${members}]`).join("\n");
  const points = "point A = coordinate(x: 7, y: 1)\npoint B = coordinate(x: 13, y: 2)\n";
  const instances = (prefix: string) => arrays.map((_, i) => `instance S${i} = ${prefix}Scan(items: supplied${i})`).join("\n");
  if (owner !== "imported") {
    const body = owner === "root" ? scan : `${producer(type)}\n${instances("")}`;
    const { compiled } = fixtureFromSource(`nui 1\n${points}${definitions}\n${body}`, true);
    if (!compiled) throw new Error("source did not compile");
    return compiled.doc;
  }
  const { compiled, analysis, graph } = await authoredBundle({
    "main.nui": `nui 1\nimport "./lib.nui" as lib\n${points}${definitions}\n${instances("lib::")}`,
    "lib.nui": `nui 1\nexport ${producer(type)}`
  }, "main.nui");
  expect(graph.valid).toBe(true);
  expect(analysis.diagnostics).toEqual([]);
  if (!isLastGoodDslDocument(compiled)) throw new Error(JSON.stringify(compiled.diagnostics));
  return compiled;
};

describe("Module named optional point iteration, real Rust and TS", () => {
  let rust: ReturnType<typeof createRustStdioParityClient>;
  beforeAll(() => { rust = createRustStdioParityClient(process.cwd()); }, 120000);
  afterAll(() => rust?.dispose());
  const verify = async (owner: "root" | "local" | "imported", arrays: string[], type = "point?[]") => {
    const doc = await fixture(owner, arrays, type);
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
});
