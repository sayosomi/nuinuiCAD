import { afterAll, beforeAll, expect, it } from "vitest";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { evaluationPayloadToResult } from "../src/geometry/evaluationPayload";
import { createRustStdioParityClient, fixtureFromSource, isRustEligibleFixture, optionsFor, runtimeDiagnosticsFor } from "./evaluationParitySupport";

let native: ReturnType<typeof createRustStdioParityClient>;
beforeAll(() => { native = createRustStdioParityClient(process.cwd()); }, 45_000);
afterAll(() => native?.dispose());

async function observe(source: string, name: string) {
  const fixture = fixtureFromSource(source, true);
  expect(fixture.compiled?.diagnostics).toEqual([]);
  expect(isRustEligibleFixture(fixture)).toBe(true);
  const opts = optionsFor(fixture);
  return [evaluateElementsReferencePayload(fixture.elements, opts), await native.evaluate(fixture.elements, opts)].map(payload => {
    const result = evaluationPayloadToResult(payload);
    expect(result.errors).toEqual([]);
    expect(runtimeDiagnosticsFor(fixture, payload)).toEqual([]);
    return fixture.elements.filter(element => element.name === name).flatMap(element => {
      const occurrences = result.forGroupGeneratedRows.filter(row => row.templateElementId === element.id);
      const ids = occurrences.length ? occurrences.map(row => row.generatedElementId) : [element.id];
      return ids.map(id => {
        const geometry = result.computedGeometry.get(id);
        if (geometry?.kind === "point") return geometry.x;
        if (geometry?.kind === "line") return geometry.end.x;
        throw new Error(`Missing evaluated geometry for ${name}: ${id}`);
      });
    });
  });
}

it.each(["I", "::I"])("evaluates #2117's fixed generated compound index with %s", async alias => {
  const source = [
    "nui 1", "const I: number = 0", "for i in range(min:0,max:1,step:1) {", "  namespace G {",
    // The second candidate is 20mm; choosing the wrong occurrence can no
    // longer masquerade as a correct spelling for the selected ordinal 0.
    "    line Mark = segment(start:(0,i),end:(10 + 10 * i,i))",
    `    const Read: number = Mark[${alias} + 0]#length // preserve`,
    "    point Consumer = coordinate(x:Read,y:0)", "  }", "}"
  ].join("\n");
  expect(await observe(source, "Consumer")).toEqual([[10, 10], [10, 10]]);
});

it.each(["cfg", "Band::cfg"])("evaluates #2117's exact locally shadowing Module collection %s", async alias => {
  const source = [
    "nui 1", "const cfg: number[] = [99, 98]", "module Outer() {", "  namespace Band {",
    "    const cfg: number[] = [7, 8]", "    const i: number = 0",
    `    const V: number = ${alias}[i+0] // preserve`, "    point Probe = coordinate(x: V, y: 0)",
    "  }", "}", "instance Draw = Outer()"
  ].join("\n");
  expect(await observe(source, "Probe")).toEqual([[7], [7]]);
});

it.each(["dx", "Band::dx"])("preserves both #2117 recipe outcomes with %s", async alias => {
  const source = [
    "nui 1", "module Piece(gate: boolean) {", "  namespace Band {",
    "    const dx: number = 3", "    line Edge = segment(start:(0,0),end:(12,0))",
    `    move Edge(from:(0,0),to:(if (gate) { ${alias} } else { 40 },0))`, "  }", "}",
    "instance Left = Piece(gate:true)", "instance Right = Piece(gate:false)"
  ].join("\n");
  expect(await observe(source, "Edge")).toEqual([[15, 52], [15, 52]]);
});
