import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { emptyDocument } from "@nuinuicad/nui-language";
import { compileCanonicalText, regenerateCanonicalFromModel } from "@nuinuicad/nui-language/document";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { evaluationPayloadToResult, type EvaluationPayload } from "../src/geometry/evaluationPayload";
import { buildRustEvaluationInput } from "../src/geometry/rustEvaluationInput";
import {
  createRustStdioParityClient,
  fixtureFromSource,
  isRustEligibleFixture,
  normalizeParityPayload,
  optionsFor
} from "./evaluationParitySupport";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

const scalarFor = (
  fixture: ReturnType<typeof fixtureFromSource>,
  payload: EvaluationPayload,
  name: string
) => {
  const binding = fixture.compiled?.doc.bindingAnalysis?.catalog.bindings.find(
    (candidate) => candidate.kind === "typed" && candidate.name === name
  );
  if (!binding) throw new Error(`typed binding ${name} not found`);
  return evaluationPayloadToResult(payload).computedScalarBindings?.get(binding.id);
};

const normalizePersistentParityPayload = (payload: EvaluationPayload): unknown => {
  const normalized = normalizeParityPayload(payload);
  if (!normalized || typeof normalized !== "object" || Array.isArray(normalized)) return normalized;
  const record = normalized as Record<string, unknown>;
  const computedScalarBindings = record.computedScalarBindings;
  if (!Array.isArray(computedScalarBindings)) return normalized;
  return {
    ...record,
    computedScalarBindings: [...computedScalarBindings].sort((left, right) =>
      String((left as { bindingId?: unknown }).bindingId ?? "")
        .localeCompare(String((right as { bindingId?: unknown }).bindingId ?? ""))
    )
  };
};

const cases: {
  name: string;
  source: string;
  expectedValues: Record<string, number>;
}[] = [
  {
    name: "present optional collection arm is committed before the iteration retires",
    source: [
      "nui 1",
      "const p: number? = 1",
      "for i in range(min: 0, max: 0, step: 1) carry a: number[] = [0] {",
      "  const selected: number[] = match p {",
      "    none => [8]",
      "    some x => [1]",
      "  }",
      "  next a = selected",
      "}",
      "const result: number = a[0]"
    ].join("\n"),
    expectedValues: { result: 1 }
  },
  {
    name: "absent optional commits and keeps the none collection arm indexable",
    source: [
      "nui 1",
      "const p: number? = none",
      "for i in range(min: 0, max: 0, step: 1) carry a: number[] = [0] {",
      "  const selected: number[] = match p {",
      "    none => [31, 32]",
      "    some x => [x]",
      "  }",
      "  next a = selected",
      "}",
      "const first: number = a[0]",
      "const second: number = a[1]",
      "const length: number = a.length"
    ].join("\n"),
    expectedValues: { first: 31, second: 32, length: 2 }
  },
  {
    name: "selected scalar some binder remains available in the committed collection",
    source: [
      "nui 1",
      "const p: number? = 17",
      "for i in range(min: 0, max: 0, step: 1) carry a: number[] = [0] {",
      "  const selected: number[] = match p {",
      "    none => [0]",
      "    some x => [x]",
      "  }",
      "  next a = selected",
      "}",
      "const result: number = a[0]"
    ].join("\n"),
    expectedValues: { result: 17 }
  },
  {
    name: "aliases and renamed declarations preserve the selected binder snapshot",
    source: [
      "nui 1",
      "const p: number? = 23",
      "for i in range(min: 0, max: 0, step: 1) carry escaped: number[] = [0] {",
      "  const chosen: number[] = match p { none => [2] some x => [x] }",
      "  const renamed: number[] = chosen",
      "  next escaped = renamed",
      "}",
      "const result: number = escaped[0]",
      "const length: number = escaped.length"
    ].join("\n"),
    expectedValues: { result: 23, length: 1 }
  },
  {
    name: "unselected optional arm with a failing collection expression remains lazy",
    source: [
      "nui 1",
      "const p: number? = 5",
      "for i in range(min: 0, max: 0, step: 1) carry escaped: number[] = [0] {",
      "  const chosen: number[] = match p {",
      "    none => if (1 / 0 > 0) { [90] } else { [91] }",
      "    some x => [x]",
      "  }",
      "  next escaped = chosen",
      "}",
      "const result: number = escaped[0]"
    ].join("\n"),
    expectedValues: { result: 5 }
  },
  {
    name: "ordinary optional collection match without collection carry remains correct",
    source: [
      "nui 1",
      "const p: number? = none",
      "const selected: number[] = match p { none => [4, 6] some x => [x] }",
      "const first: number = selected[0]",
      "const second: number = selected[1]",
      "const length: number = selected.length"
    ].join("\n"),
    expectedValues: { first: 4, second: 6, length: 2 }
  },
  {
    name: "optional match used through a declaration remains valid in scalar next",
    source: [
      "nui 1",
      "const p: number? = 9",
      "for i in range(min: 0, max: 0, step: 1) carry total: number = 0 {",
      "  const selected: number = match p { none => 0 some x => x }",
      "  next total = selected",
      "}",
      "const result: number = total"
    ].join("\n"),
    expectedValues: { result: 9 }
  },
  {
    name: "SAY-479 exhaustive choice match collection carry remains correct",
    source: [
      "nui 1",
      "const side: choice(left, right) = @right",
      "for i in range(min: 0, max: 0, step: 1) carry escaped: number[] = [0] {",
      "  const chosen: number[] = match side { @left => [4] @right => [7, 8] }",
      "  next escaped = chosen",
      "}",
      "const first: number = escaped[0]",
      "const second: number = escaped[1]",
      "const length: number = escaped.length"
    ].join("\n"),
    expectedValues: { first: 7, second: 8, length: 2 }
  }
];

describe("SAY-480 root collection optional-match carry snapshots through persistent Rust stdio", () => {
  let rustStdio: ReturnType<typeof createRustStdioParityClient> | undefined;

  beforeAll(() => {
    rustStdio = createRustStdioParityClient(repoRoot);
  }, 120_000);

  afterAll(() => rustStdio?.dispose());

  it.each(cases)("$name", async (testCase) => {
    const fixture = fixtureFromSource(testCase.source);
    const compiled = fixture.compiled?.doc;
    if (!compiled) throw new Error(`${testCase.name}: expected a compiled fixture`);
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error"), testCase.name).toEqual([]);

    const options = optionsFor(fixture);
    expect(isRustEligibleFixture(fixture), testCase.name).toBe(true);

    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
    expect(normalizePersistentParityPayload(rustPayload), testCase.name).toEqual(
      normalizePersistentParityPayload(tsPayload)
    );

    for (const payload of [tsPayload, rustPayload]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors, testCase.name).toEqual([]);
      expect(JSON.stringify(payload), testCase.name).not.toContain("evaluation-binding-unavailable");
      for (const [name, expected] of Object.entries(testCase.expectedValues)) {
        expect(scalarFor(fixture, payload, name), `${testCase.name}: ${name}`).toMatchObject({
          status: "ok",
          value: { kind: "number", value: expected }
        });
      }
    }
  }, 60_000);

  const optionalNumber = { kind: "optional", valueType: { kind: "number" } } as const;
  it.each([
    { items: "[7, none]", expected: null },
    { items: "[none, 7]", expected: 7 },
    { items: "[]", expected: 1 },
    { items: "[none]", expected: null },
    { items: "[0]", expected: 0 }
  ])("#2244 carries the exact member for $items instead of an iteration ordinal", async ({ items, expected }) => {
    const fixture = fixtureFromSource([
      "nui 1",
      `const Items: number?[] = ${items}`,
      "for item in Items carry last: number? = 1 {",
      "  next last = item",
      "}",
      "const observed: number = last ?? -11",
      "point Probe = coordinate(x: observed, y: 0)"
    ].join("\n"));
    expect(fixture.compiled?.doc.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const options = optionsFor(fixture);
    const input = buildRustEvaluationInput(fixture.elements, options);
    const loop = input.elements.find(element => element.type === "forGroup");
    expect(loop).toBeDefined();
    const owner = input.bindingVersions?.forGroupOwners.find(entry => entry.elementId === loop?.id);
    expect(owner?.iterationBindingId).toBeDefined();
    const carry = input.bindingVersions?.immutableForGroups?.find(entry => entry.ownerStatementId === owner?.ownerStatementId)?.carries[0];
    expect(carry?.nextExpression).toMatchObject({ kind: "reference", bindingId: owner?.iterationBindingId, type: optionalNumber });
    expect(loop).toMatchObject({ iterationElementType: optionalNumber, iterationElementValueType: optionalNumber });

    const reference = evaluateElementsReferencePayload(fixture.elements, options);
    const native = await rustStdio!.evaluateInput(input);
    for (const payload of [reference, native]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      expect(scalarFor(fixture, payload, "last")).toMatchObject({
        status: "ok", type: optionalNumber,
        value: expected === null ? { kind: "none" } : { kind: "number", value: expected }
      });
      expect([...result.computedGeometry.values()].find(geometry => geometry.name === "Probe"))
        .toMatchObject({ kind: "point", x: expected ?? -11, y: 0 });
    }
  }, 60_000);

  it("#2244 rejects a type-incompatible optional scalar member before iteration", () => {
    const source = [
      "nui 1",
      "const Items: number?[] = [true]",
      "for item in Items carry last: number? = 1 {",
      "  next last = item",
      "}",
      "const observed: number = last ?? -11",
      "point Probe = coordinate(x: observed, y: 0)"
    ].join("\n");
    const result = compileCanonicalText(regenerateCanonicalFromModel(emptyDocument(), 1), source);
    expect(result.status).toBe("fatal");
    expect(result.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([
      expect.objectContaining({ code: "array-member-type-mismatch", line: 2 })
    ]);
  });

  it.each([false, true])("#2244 distinguishes an unavailable optional member from none (out of range: %s)", async invalid => {
    const fixture = fixtureFromSource([
      "nui 1",
      "const Values: number[] = [7]",
      invalid ? "const member: number? = Values[1]" : "const member: number? = none",
      "const Items: number?[] = [3, member]",
      "for item in Items carry last: number? = 1 {",
      "  next last = item",
      "}",
      "const observed: number = last ?? -11",
      "point Probe = coordinate(x: observed, y: 0)"
    ].join("\n"));
    const doc = fixture.compiled?.doc;
    if (!doc) throw new Error("missing canonical compiler output");
    expect(doc.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const options = optionsFor(fixture);
    const input = buildRustEvaluationInput(fixture.elements, options);
    const loop = input.elements.find(element => element.type === "forGroup");
    expect(loop).toMatchObject({ iterationElementType: optionalNumber });
    const member = doc.bindingAnalysis?.catalog.bindings.find(binding => binding.name === "member");
    if (!member || !loop || loop.type !== "forGroup") throw new Error("missing member or loop identity");
    const collection = input.bindingVersions?.collectionValues?.find(value => value.valueId === loop.iterationSourceValueId);
    expect(collection).toMatchObject({
      kind: "literal",
      members: [
        { kind: "literal", type: optionalNumber, value: { kind: "number", value: 3 } },
        { kind: "binding", type: optionalNumber, bindingId: member.id }
      ]
    });
    for (const payload of [
      evaluateElementsReferencePayload(fixture.elements, options),
      await rustStdio!.evaluateInput(input)
    ]) {
      const evaluated = evaluationPayloadToResult(payload);
      const geometry = [...evaluated.computedGeometry.values()].find(value => value.name === "Probe");
      if (invalid) {
        for (const name of ["member", "last", "observed"]) {
          expect(scalarFor(fixture, payload, name), name).toMatchObject({
            status: "error", issueCode: "evaluation-collection-index-invalid"
          });
        }
        expect(evaluated.errors).toContainEqual(expect.objectContaining({ elementName: "Probe" }));
        expect(geometry).toBeUndefined();
      } else {
        expect(evaluated.errors).toEqual([]);
        expect(scalarFor(fixture, payload, "last")).toMatchObject({
          status: "ok", type: optionalNumber, value: { kind: "none" }
        });
        expect(geometry).toMatchObject({ kind: "point", x: -11, y: 0 });
      }
    }
  }, 60_000);

  it.each([
    { outer: "number", items: "[7, none]", expected: null },
    { outer: "number", items: "[none, 7]", expected: 7 },
    { outer: "number?", items: "[7, none]", expected: null },
    { outer: "number?", items: "[none, 7]", expected: 7 }
  ])("#2244 isolates optional direct and alias carries from a same-name $outer outer binding ($items)", async ({ outer, items, expected }) => {
    const fixture = fixtureFromSource([
      "nui 1",
      `const item: ${outer} = 99`,
      `const Items: number?[] = ${items}`,
      "for item in Items carry direct: number? = 1 carry viaAlias: number? = 1 {",
      "  const alias: number? = item",
      "  next direct = item",
      "  next viaAlias = alias",
      "}",
      "const observed: number = direct ?? -11",
      "const via: number = viaAlias ?? -11",
      "const outside: number = item" + (outer === "number?" ? " ?? -11" : ""),
      "point Probe = coordinate(x: observed, y: via)"
    ].join("\n"));
    const doc = fixture.compiled?.doc;
    if (!doc) throw new Error("missing canonical compiler output");
    expect(doc.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const options = optionsFor(fixture);
    const input = buildRustEvaluationInput(fixture.elements, options);
    const loop = input.elements.find(element => element.type === "forGroup");
    expect(loop).toMatchObject({ iterationElementType: optionalNumber, iterationElementValueType: optionalNumber });
    const owner = input.bindingVersions?.forGroupOwners.find(entry => entry.elementId === loop?.id);
    const binder = owner?.iterationBindingId;
    const bindings = doc.bindingAnalysis?.catalog.bindings ?? [];
    const outerId = bindings.find(binding => binding.kind === "typed" && binding.name === "item")?.id;
    const lexicalBinder = bindings.find(binding => binding.kind === "iteration" && binding.name === "item");
    const aliasId = bindings.find(binding => binding.kind === "typed" && binding.name === "alias")?.id;
    expect(binder).toBeDefined();
    expect(outerId).toBeDefined();
    expect(aliasId).toBeDefined();
    expect(lexicalBinder).toMatchObject({ id: binder, declaredType: optionalNumber });
    expect(binder).not.toBe(outerId);
    expect(input.bindingVersions?.versions.find(version => version.bindingId === aliasId)?.initializer)
      .toMatchObject({ kind: "reference", bindingId: binder, type: optionalNumber });
    const plan = input.bindingVersions?.immutableForGroups?.find(entry => entry.ownerStatementId === owner?.ownerStatementId);
    expect(plan?.carries).toMatchObject([
      { nextExpression: { kind: "reference", bindingId: binder, type: optionalNumber } },
      { nextExpression: { kind: "reference", bindingId: aliasId, type: optionalNumber } }
    ]);

    const value = expected === null ? { kind: "none" } : { kind: "number", value: expected };
    for (const payload of [
      evaluateElementsReferencePayload(fixture.elements, options),
      await rustStdio!.evaluateInput(input)
    ]) {
      const evaluated = evaluationPayloadToResult(payload);
      expect(evaluated.errors).toEqual([]);
      for (const name of ["direct", "viaAlias"]) {
        expect(scalarFor(fixture, payload, name)).toMatchObject({ status: "ok", type: optionalNumber, value });
      }
      expect(scalarFor(fixture, payload, "item")).toMatchObject({ status: "ok", value: { kind: "number", value: 99 } });
      expect(scalarFor(fixture, payload, "outside")).toMatchObject({ status: "ok", value: { kind: "number", value: 99 } });
      expect([...evaluated.computedGeometry.values()].find(geometry => geometry.name === "Probe"))
        .toMatchObject({ kind: "point", x: expected ?? -11, y: expected ?? -11 });
    }
  }, 60_000);

  it("#2244 resolves an iteration-local alias and preserves a distinct outer binding", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "const outer: number? = 99",
      "const Items: number?[] = [none, 7]",
      "for item in Items carry last: number? = 1 {",
      "  const alias: number? = item",
      "  next last = alias",
      "}",
      "const result: number = last ?? -11",
      "const outside: number = outer ?? -11"
    ].join("\n"));
    expect(fixture.compiled?.doc.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const options = optionsFor(fixture);
    const input = buildRustEvaluationInput(fixture.elements, options);
    const binder = input.bindingVersions?.forGroupOwners?.[0]?.iterationBindingId;
    expect(binder).toBeDefined();
    const aliasId = fixture.compiled?.doc.bindingAnalysis?.catalog.bindings.find(binding => binding.name === "alias")?.id;
    expect(aliasId).toBeDefined();
    const version = input.bindingVersions?.versions.find(({ bindingId }) => bindingId === aliasId);
    expect(version?.initializer).toMatchObject({ kind: "reference", bindingId: binder, type: optionalNumber });
    for (const payload of [
      evaluateElementsReferencePayload(fixture.elements, options),
      await rustStdio!.evaluateInput(input)
    ]) {
      expect(evaluationPayloadToResult(payload).errors).toEqual([]);
      expect(scalarFor(fixture, payload, "result")).toMatchObject({ status: "ok", value: { kind: "number", value: 7 } });
      expect(scalarFor(fixture, payload, "outside")).toMatchObject({ status: "ok", value: { kind: "number", value: 99 } });
    }
  }, 60_000);
});
