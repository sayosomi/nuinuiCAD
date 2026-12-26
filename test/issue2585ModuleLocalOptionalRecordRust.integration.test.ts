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
  const evaluate = async (source: string) => {
    const fixture = fixtureFromSource(source, true);
    const options = optionsFor(fixture);
    expect(prepareRustEvaluation(fixture.elements, options).rustEligible).toBe(true);
    const prebuiltBinaryPath = inject("rustStdioParityBinaryPath" as never) as unknown;
    expect(typeof prebuiltBinaryPath).toBe("string");
    rust ??= createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: prebuiltBinaryPath as string });
    const wire = buildRustEvaluationInput(fixture.elements, options);
    return { fixture, options, wire, payloads: [
      evaluateElementsReferencePayload(fixture.elements, options),
      await rust.evaluateInput(wire)
    ] };
  };
  const assertPoints = async (source: string, expected: readonly (readonly [number, number])[], generated: boolean) => {
    const { payloads } = await evaluate(source);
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

  const whole = ["const typed: Pair? = item", pick, mark];

  for (const mode of ["generic", "own-carry"] as const) {
    it(`keeps distinct members when the authored order is reversed in ${mode}`, () =>
      assertPoints(program(loop(mode, whole, [...members].reverse())), [[7, 2], [83, 89], [7, 1]], true));

    it(`does not materialize an alias for an empty loop in ${mode}`, () =>
      assertPoints(program(loop(mode, whole, [])), [], true));

    it(`does not use the fallback when a selected Record field fails in ${mode}`, async () => {
      const { payloads } = await evaluate(program(loop(mode, whole, [pair(1).replace("y: 1", "y: 1 / 0")])));
      for (const payload of payloads) {
        const points = payload.computedGeometry.filter(geometry => geometry.kind === "point");
        expect(points).toEqual([]);
        expect(payload.errors.map(error => error.elementName)).toEqual(["[item=0] Mark"]);
      }
    });

    it(`does not read an unselected fallback field in ${mode}`, () =>
      assertPoints(program(loop(mode, whole, [pair(1)]))
        .replace("Inner(y: 89)", "Inner(y: 1 / 0)"), [[7, 1]], true));
  }

  it("advances own carry without changing the selected whole Record", async () => {
    const { payloads } = await evaluate(program(loop("own-carry", [...whole, "point Witness = coordinate(x: acc, y: 0)"])));
    for (const payload of payloads) {
      const points = new Map(payload.computedGeometry.filter(p => p.kind === "point").map(point => [point.elementId, point]));
      const coordinates = (name: string) => payload.forGroupGeneratedRows?.filter(row => row.elementName.endsWith(` ${name}`))
        .map(row => points.get(row.generatedElementId)).map(point => point && [point.x, point.y]);
      expect(coordinates("Mark")).toEqual([[7, 1], [83, 89], [7, 2]]);
      expect(coordinates("Witness")).toEqual([[0, 0], [1, 0], [2, 0]]);
      expect(payload.errors).toEqual([]);
    }
  });

  it("does not share aliases or previous members across two instances of the same Module", async () => {
    const source = program(loop("generic", whole), ["instance A = Scan(y: 17)", "instance B = Scan(y: 43)"])
      .replace("module Scan()", "module Scan(y: number)")
      .replace("Inner(y: 1)", "Inner(y: y)")
      .replace("Inner(y: 2)", "Inner(y: y + 1)");
    const { payloads, wire } = await evaluate(source);
    const descriptors = wire.elements.flatMap(element=>element.type==="forGroup"&&element.recordIterationFrame?[element.recordIterationFrame]:[]);
    expect(descriptors).toHaveLength(2);
    expect(new Set(descriptors?.map(entry => entry.binderValueId)).size).toBe(2);
    for (const payload of payloads) {
      const rows = payload.forGroupGeneratedRows?.filter(row => row.elementName.endsWith(" Mark")) ?? [];
      const points = payload.computedGeometry.filter(geometry => geometry.kind === "point");
      expect(rows.map(row => points.find(point => point.elementId === row.generatedElementId))
        .map(point => point && [point.x, point.y])).toEqual([[7, 17], [83, 89], [7, 18], [7, 43], [83, 89], [7, 44]]);
      expect(payload.errors).toEqual([]);
    }
  });

  it("rejects a same-shape but different nominal type in the alias", () => {
    const source = program(loop("generic", ["const typed: Twin? = item", pick, mark]))
      .replace("module Scan()", "record Twin(x: number, inner: Inner)\nmodule Scan()");
    expect(() => fixtureFromSource(source, true)).toThrow(/record-nominal-type-mismatch/);
  });

  it("rejects forged ordinal order and a missing member instead of treating either as none", async () => {
    const { fixture, options, wire } = await evaluate(program(loop("generic", whole)));
    const ownerLoop=wire.elements.find(element=>element.type==="forGroup"&&element.recordIterationFrame);
    if(ownerLoop?.type!=="forGroup"||!ownerLoop.recordIterationFrame)throw Error("missing frame");
    const authority=ownerLoop.recordIterationFrame;
    const values = wire.bindingVersions!.collectionValues!;
    const firstValueId = authority.memberValueIds[0];
    const reversedSource = values.map(value =>
      value.valueId === authority.literalValueId && value.kind === "literal"
        ? { ...value, members: [...value.members].reverse() } : value);
    const missingMember = values.filter(value => value.valueId !== firstValueId);
    for (const [collectionValues, failedOrdinals] of [
      [reversedSource, [0, 1, 2]], [missingMember, [0, 1, 2]]
    ] as const) {
      await expect(rust!.evaluateInput({ ...wire, bindingVersions: { ...wire.bindingVersions!, collectionValues } }))
        .rejects.toThrow(collectionValues===missingMember?/scalar-payload-invalid-field-type: .*nominal singleton or none/:/scalar-payload-invalid-control-owner: .*does not match its compiled owner or members/);
      const ts = evaluateElementsReferencePayload(fixture.elements, {
        ...options, scalarProgram: { ...options.scalarProgram!, collectionValues }
      });
      const rows = ts.forGroupGeneratedRows?.filter(row => row.elementName.endsWith(" Mark")) ?? [];
      expect(rows).toHaveLength(3);
      expect(rows.flatMap((row, ordinal) =>
        ts.errors.some(error => error.elementId === row.generatedElementId) ? [ordinal] : []
      )).toEqual(failedOrdinals);
      for (const ordinal of failedOrdinals) {
        expect(ts.computedGeometry.some(point => point.elementId === rows[ordinal]?.generatedElementId)).toBe(false);
      }
    }
  });

  it("rejects swapped present/none descriptor slots without modifying the ordinal scaffold", async () => {
    const { options, wire } = await evaluate(program(loop("generic", whole)));
    const ownerLoop=wire.elements.find(element=>element.type==="forGroup"&&element.recordIterationFrame);
    if(ownerLoop?.type!=="forGroup"||!ownerLoop.recordIterationFrame)throw Error("missing frame");
    const original=ownerLoop.recordIterationFrame;
    const [first,middle,last]=original.memberValueIds;
    const elements=wire.elements.map(element=>element.id===ownerLoop.id?{...ownerLoop,recordIterationFrame:{...original,memberValueIds:[middle!,first!,last!]}}:element);
    await expect(rust!.evaluateInput({...wire,elements})).rejects.toThrow(/scalar-payload-invalid-control-owner: .*does not match its compiled owner or members/);
    const ts=evaluateElementsReferencePayload(elements,options);
    const rows=ts.forGroupGeneratedRows?.filter(row=>row.elementName.endsWith(" Mark"))??[];
    expect(rows).toHaveLength(3);
    expect(rows.map(row=>ts.errors.some(error=>error.elementId===row.generatedElementId))).toEqual([true,true,true]);
    expect(rows.some(row=>ts.computedGeometry.some(point=>point.elementId===row.generatedElementId))).toBe(false);
  });

  it("rejects descriptor members from another instance of the same Module", async () => {
    const source = program(loop("own-carry", whole), ["instance A = Scan(y: 17)", "instance B = Scan(y: 43)"])
      .replace("module Scan()", "module Scan(y: number)")
      .replace("Inner(y: 1)", "Inner(y: y)")
      .replace("Inner(y: 2)", "Inner(y: y + 1)");
    const { options, wire } = await evaluate(source);
    const [a,b]=wire.elements.flatMap(element=>element.type==="forGroup"&&element.recordIterationFrame?[element]:[]);
    const elements=wire.elements.map(element=>element.id===a!.id?{...a!,recordIterationFrame:{...a!.recordIterationFrame!,memberValueIds:b!.recordIterationFrame!.memberValueIds}}:element);
    await expect(rust!.evaluateInput({...wire,elements})).rejects.toThrow(/scalar-payload-invalid-control-owner: .*does not match its compiled owner or members/);
    const ts = evaluateElementsReferencePayload(elements, options);
    const rows = ts.forGroupGeneratedRows?.filter(row => row.elementName.endsWith(" Mark")) ?? [];
    expect(rows).toHaveLength(6);
    expect(rows.map(row => ts.errors.some(error => error.elementId === row.generatedElementId)))
      .toEqual([true, true, true, false, false, false]);
    expect(rows.slice(0, 3).some(row => ts.computedGeometry.some(point => point.elementId === row.generatedElementId))).toBe(false);
  });

  it("rejects a descriptor detached from its source order", async () => {
    const { wire } = await evaluate(program(loop("generic", whole)));
    const ownerLoop=wire.elements.find(element=>element.type==="forGroup"&&element.recordIterationFrame);
    if(ownerLoop?.type!=="forGroup"||!ownerLoop.recordIterationFrame)throw Error("missing frame");
    const authority=ownerLoop.recordIterationFrame;
    const elements=wire.elements.map(element=>element.id===ownerLoop.id?{...ownerLoop,recordIterationFrame:{...authority,sourceOrder:authority.sourceOrder+0.25}}:element);
    await expect(rust!.evaluateInput({...wire,elements})).rejects.toThrow(/scalar-payload-invalid-control-owner: .*does not match its compiled owner or members/);
  });

  it("cannot use the loop alias after its authored owner ends", () => {
    const source = program([...loop("generic", whole), pick.replace("picked", "outside")]);
    expect(() => fixtureFromSource(source, true)).toThrow(/record-reference|coalesce-type-mismatch/);
  });

  it("does not retain a value for the alias after the runtime frame retires", async () => {
    const { wire, payloads } = await evaluate(program([
      ...loop("own-carry", whole),
      "point After = coordinate(x: 10 + 20, y: 40)"
    ]));
    const after = wire.elements.find(element => element.name === "After")!;
    const mark = wire.elements.find(element => element.name === "Mark")!;
    expect(payloads[1]!.computedGeometry).toEqual(expect.arrayContaining([
      expect.objectContaining({ elementId: after.id, x: 30, y: 40 }),
      expect.objectContaining({ kind: "point", x: 7, y: 2 })
    ]));
    const payload = wire.scalarExpressionPayload!;
    const probe = payload.numericBindings.find(binding => binding.elementId === mark.id && binding.parameterKey === "x")!;
    expect(payload.numericBindings.some(binding => binding.elementId === after.id && binding.parameterKey === "x")).toBe(true);
    const numericBindings = payload.numericBindings.map(binding =>
      binding.elementId === after.id && binding.parameterKey === "x"
        ? { ...binding, typedExpression: probe.typedExpression }
        : binding);
    const result = await rust!.evaluateInput({ ...wire, scalarExpressionPayload: { ...payload, numericBindings } });
    expect(result.computedGeometry.some(point => point.elementId === after.id)).toBe(false);
    expect(result.errors.some(error => error.elementName === "After")).toBe(true);
  });

  it.each([[pair(1), [7, 1]], ["none", [83, 89]]] as const)(
    "keeps Module-local coalesce outside iteration for %s",
    (value, expected) => assertPoints(program([`const typed: Pair? = ${value}`, pick, mark]), [expected], false)
  );
});
