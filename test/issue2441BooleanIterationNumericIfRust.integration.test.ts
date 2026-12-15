import { isAbsolute } from "node:path";
import { compileFreshCanonicalText } from "@nuinuicad/nui-language/document";
import { expect, inject, it } from "vitest";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { evaluationPayloadToResult } from "../src/geometry/evaluationPayload";
import { buildRustEvaluationInput } from "../src/geometry/rustEvaluationInput";
import { createRustStdioParityClient, fixtureFromSource, isRustEligibleFixture, optionsFor } from "./evaluationParitySupport";

const independentCarry = ["for j in range(min: 0, max: 0, step: 1) carry unrelated: number = 0 {",
  "  next unrelated = unrelated + 1", "}"];
const cases = [false, true].flatMap(ordered => [
  ...[false, true].flatMap(value => [false, true].map(alias => ({ ordered, values: [value], alias }))),
  { ordered, values: [false, true], alias: false }, { ordered, values: [false, false], alias: false },
  { ordered, values: [] as boolean[], alias: false }
]);
it.each(cases)("#2441 exact Boolean binder values=$values alias=$alias ordered=$ordered", async ({ values, alias, ordered }) => {
  const source = ["nui 1", ...(ordered ? independentCarry : []),
    `const entries: boolean[] = ${JSON.stringify(values)}`, "for item in entries {",
    ...(alias ? ["  const v: boolean = item"] : []),
    `  point P = coordinate(x: if (${alias ? "v" : "item"}) { 7 } else { 3 }, y: 0)`, "}"
  ].join("\r\n");
  const f = fixtureFromSource(source, true);
  const d = f.compiled!.doc;
  const o = optionsFor(f);
  const input = buildRustEvaluationInput(f.elements, o);
  expect(f.compiled?.diagnostics).toEqual([]);
  expect(isRustEligibleFixture(f)).toBe(true);
  expect(Boolean(input.bindingVersions)).toBe(ordered);
  expect(Boolean(input.scalarProgram)).toBe(!ordered);
  expect(input.inspectionSelector).toBeUndefined();
  const owner = f.elements.find(element => element.type === "forGroup" && element.variableName === "item");
  const point = f.elements.find(element => element.name === "P");
  const binder = d.bindingAnalysis?.catalog.bindings.find(binding => binding.kind === "iteration" && binding.name === "item");
  const aliasId = d.bindingAnalysis?.catalog.bindings.find(binding => binding.kind === "typed" && binding.name === "v")?.id;
  if (!owner || !point || !binder || (alias && !aliasId)) throw new Error("missing exact source identities");
  expect(binder).toMatchObject({ id: `binding:iteration:${owner.id}`, declaredType: { kind: "boolean" } });
  expect(owner.iterationElementType).toEqual({ kind: "boolean" });
  expect(input.elements.find(element => element.id === owner.id)).toMatchObject({
    type: "forGroup", iterationElementType: { kind: "boolean" }
  });
  const entriesOwner = d.bindingAnalysis?.catalog.bindings.find(binding => binding.name === "entries");
  expect(entriesOwner?.declaredType).toMatchObject({ kind: "array", elementType: { kind: "boolean" } });
  const collections = input.bindingVersions?.collectionValues ?? input.scalarProgram?.collectionValues;
  expect(collections).toContainEqual(expect.objectContaining({
    kind: "literal", members: values.map(value => expect.objectContaining({
      kind: "literal", value: { kind: "boolean", value }
    }))
  }));
  if (ordered && !alias) expect(input.bindingVersions?.forGroupOwners.some(row => row.ownerStatementId === owner.id)).toBe(false);
  const entry = input.scalarExpressionPayload?.numericBindings.find(binding => binding.elementId === point.id && binding.parameterKey === "x");
  const targetId = alias ? aliasId : binder.id;
  expect(entry).toMatchObject({
    references: [expect.objectContaining({ bindingId: targetId })],
    typedExpression: { kind: "valueIf", type: { kind: "number" }, condition: {
      kind: "reference", bindingId: targetId, type: { kind: "boolean" }
    }, thenBranch: { kind: "numberLiteral", value: 7 }, elseBranch: { kind: "numberLiteral", value: 3 } }
  });
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    for (const payload of [evaluateElementsReferencePayload(f.elements, o), await rust.evaluateInput(input)]) {
      const r = evaluationPayloadToResult(payload);
      expect(r.errors).toEqual([]);
      const rows = r.forGroupGeneratedRows?.filter(row => row.templateElementId === point.id) ?? [];
      expect(rows.map(row => row.occurrencePath.map(step => step.iterationIndex))).toEqual(values.map((_, index) => [index]));
      expect(new Set(rows.map(row => row.generatedElementId)).size).toBe(values.length);
      expect(rows.map(row => r.computedGeometry.get(row.generatedElementId))).toEqual(values.map(value =>
        expect.objectContaining({ kind: "point", x: value ? 7 : 3, y: 0 })));
      expect(rows.every(row => r.effectiveEnabledElementIds?.has(row.generatedElementId))).toBe(true);
    }
  } finally { await rust.dispose(); }
});

it.each([
  { label: "number collection starts at an unrelated value", setup: ["const entries: number[] = [42]", "for item in entries {"],
    x: "item", expected: 42, fails: false },
  { label: "numeric range starts at 5", setup: ["for item in range(min: 5, max: 5, step: 1) {"],
    x: "item", expected: 5, fails: false },
  { label: "numeric range and existing root scalar mixed", setup: [
    "const adjust: number = 12", "for item in range(min: 5, max: 5, step: 1) {"],
    x: "item + adjust", expected: 17, fails: false },
  { label: "Boolean condition and root scalar", setup: [
    "const chosen: number = 11", "const entries: boolean[] = [true]", "for item in entries {"],
    x: "if (item) { chosen } else { 3 }", expected: 11, fails: false },
  { label: "unselected branch must not fail", setup: ["const entries: boolean[] = [false]", "for item in entries {"],
    x: "if (item) { 1 / 0 } else { 3 }", expected: 3, fails: false },
  { label: "selected branch retains genuine failure", setup: ["const entries: boolean[] = [true]", "for item in entries {"],
    x: "if (item) { 1 / 0 } else { 3 }", expected: null, fails: true }
])("#2441 nearby control: $label", async ({ setup, x, expected, fails }) => {
  const f = fixtureFromSource(["nui 1", ...setup, `  point P = coordinate(x: ${x}, y: 0)`, "}"].join("\n"), true);
  const o = optionsFor(f);
  const input = buildRustEvaluationInput(f.elements, o);
  expect(f.compiled?.diagnostics).toEqual([]);
  expect(isRustEligibleFixture(f)).toBe(true);
  expect(input.bindingVersions).toBeUndefined();
  const point = f.elements.find(element => element.name === "P");
  if (!point) throw new Error("missing exact point template");
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    for (const payload of [evaluateElementsReferencePayload(f.elements, o), await rust.evaluateInput(input)]) {
      const result = evaluationPayloadToResult(payload);
      const rows = result.forGroupGeneratedRows?.filter(row => row.templateElementId === point.id);
      expect(rows?.map(row => row.iterationIndex)).toEqual([0]);
      const id = rows![0]!.generatedElementId;
      if (fails) {
        expect(result.errors).toEqual([expect.objectContaining({ elementId: id, message: expect.stringContaining("0での除算") })]);
        expect(result.computedGeometry.has(id)).toBe(false);
      } else {
        expect(result.errors).toEqual([]);
        expect(result.computedGeometry.get(id)).toMatchObject({ kind: "point", x: expected, y: 0 });
      }
    }
  } finally { await rust.dispose(); }
});

it("#2441 keeps a Boolean value-position numeric reference invalid", () => {
  const result = compileFreshCanonicalText(["nui 1", "const entries: boolean[] = [true]",
    "for item in entries {", "  point P = coordinate(x: item, y: 0)", "}"].join("\n"));
  expect(result.diagnostics).toContainEqual(expect.objectContaining({
    severity: "error", code: "numeric-binding-type-mismatch"
  }));
});

it.each([
  "if (item && 4) { 7 } else { 3 }",
  "if (item) { true } else { 3 }",
  "if (item + 1) { 7 } else { 3 }"
])("#2441 retains the original type diagnostic for %s", expression => {
  const result = compileFreshCanonicalText(["nui 1", "const entries: boolean[] = [true]",
    "for item in entries {", `  point P = coordinate(x: ${expression}, y: 0)`, "}"].join("\n"));
  expect(result.diagnostics).toContainEqual(expect.objectContaining({
    severity: "error", code: "scalar-type-mismatch"
  }));
});
