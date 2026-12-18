import { afterAll, describe, expect, inject, it } from "vitest";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { buildRustEvaluationInput } from "../src/geometry/rustEvaluationInput";
import { prepareRustEvaluation } from "../src/geometry/rustEvaluationRunner";
import { createRustStdioParityClient, fixtureFromSource, optionsFor } from "./evaluationParitySupport";

const pair = (inner: number) => `Pair(x: 7, inner: Inner(y: ${inner}))`;
const members = [pair(1), "none", pair(2)];
const program = (body: readonly string[], instances: readonly string[] = ["instance Preview = Scan()"]) => [
  "nui 1",
  "record Inner(y: number)",
  "record Pair(x: number, inner: Inner)",
  "module Scan() {",
  "  const fallback: Pair = Pair(x: 83, inner: Inner(y: 89))",
  ...body.map(line => `  ${line}`),
  "}",
  ...instances
].join("\n");
const mark = "point Mark = coordinate(x: picked.x, y: picked.inner.y)";
const pick = "const picked: Pair = typed ?? fallback";
const loop = (mode: "generic" | "own-carry", body: readonly string[], items = members) => [
  `const items: Pair?[] = [${items.join(", ")}]`,
  `for item in items${mode === "own-carry" ? " carry acc: number = 0" : ""} {`,
  ...body.map(line => `  ${line}`),
  ...(mode === "own-carry" ? ["  next acc = acc + 1"] : []),
  "}"
];

describe("#2585 Module-local optional Record whole evaluation", () => {
  let rust: ReturnType<typeof createRustStdioParityClient> | undefined;
  afterAll(async () => { await rust?.dispose(); });
  const assertPoints = async (source: string, expected: readonly (readonly [number, number])[], generated: boolean) => {
    const fixture = fixtureFromSource(source, true);
    const options = optionsFor(fixture);
    expect(prepareRustEvaluation(fixture.elements, options).rustEligible).toBe(true);
    const prebuiltBinaryPath = inject("rustStdioParityBinaryPath" as never) as unknown;
    expect(typeof prebuiltBinaryPath).toBe("string");
    rust ??= createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: prebuiltBinaryPath as string });
    const payloads = [
      evaluateElementsReferencePayload(fixture.elements, options),
      await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options))
    ];
    for (const [i, payload] of payloads.entries()) {
      const engine = i === 0 ? "TypeScript" : "persistent Rust";
      const points = payload.computedGeometry.filter(geometry => geometry.kind === "point");
      if (generated) {
        const rows = payload.forGroupGeneratedRows?.filter(row => row.elementName.endsWith(" Mark")) ?? [];
        expect(rows.map(row => row.occurrencePath.map(occurrence => occurrence.iterationIndex)), engine)
          .toEqual(expected.map((_, ordinal) => [ordinal]));
        expect.soft(rows.map(row => points.find(point => point.elementId === row.generatedElementId))
          .map(point => point && [point.x, point.y]), engine).toEqual(expected);
      } else {
        expect(points.map(point => [point.x, point.y]), engine).toEqual(expected);
      }
      expect.soft(payload.errors, engine).toEqual([]);
    }
  };

  for (const mode of ["generic", "own-carry"] as const) {
    it(`retains all three frames in ${mode} even with no Record read`, () =>
      assertPoints(program(loop(mode, ["point Mark = coordinate(x: 11, y: 29)"])), [[11, 29], [11, 29], [11, 29]], true));
    it(`uses the exact whole Record or explicit-none fallback in ${mode}`, () =>
      assertPoints(program(loop(mode, ["const typed: Pair? = item", pick, mark])), [[7, 1], [83, 89], [7, 2]], true));
  }

  it.each([[pair(1), [7, 1]], ["none", [83, 89]]] as const)(
    "keeps Module-local coalesce outside iteration for %s",
    (value, expected) => assertPoints(program([`const typed: Pair? = ${value}`, pick, mark]), [expected], false)
  );
});
