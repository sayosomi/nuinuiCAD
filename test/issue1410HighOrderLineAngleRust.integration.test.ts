import { canonicalRegressionSource, projectDedicatedModuleExportSource } from "./canonicalRegressionSource";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { emptyDocument } from "@nuinuicad/nui-language";
import { compileCanonicalText, regenerateCanonicalFromModel } from "@nuinuicad/nui-language/document";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { evaluationPayloadToResult } from "../src/geometry/evaluationPayload";
import { prepareRustEvaluation } from "../src/geometry/rustEvaluationRunner";
import { cells, legalVariants, invalidVariants } from "./fixtures/issue1410/cases";
import adjacent from "./fixtures/issue1410/adjacent.json";
import { createRustStdioParityClient, optionsFor } from "./evaluationParitySupport";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const recordsIn = (value: unknown): Record<string, unknown>[] => {
  if (Array.isArray(value)) return value.flatMap(recordsIn);
  if (!value || typeof value !== "object") return [];
  const record = value as Record<string, unknown>;
  return [record, ...Object.values(record).flatMap(recordsIn)];
};

// Keep the original fixture catalog intact for historical case-ID references.
// The permanent regression runs matched controls instead of multiplying independent factors.
const retainedCarrySnapshots = [
  // A: line, arc, and cubic; each row pairs occurrence 0 with occurrence 1.
  // For each shape/endpoint: base, selected, final, then selected in the other loop placement.
  "A001", "A013", "A005", "A017", "A009", "A021", "A006", "A018",
  "A004", "A016", "A008", "A020", "A012", "A024", "A007", "A019",
  "A026", "A038", "A030", "A042", "A034", "A046", "A029", "A041",
  "A027", "A039", "A031", "A043", "A035", "A047", "A032", "A044",
  "A049", "A061", "A053", "A065", "A057", "A069", "A054", "A066",
  "A052", "A064", "A056", "A068", "A060", "A072", "A055", "A067"
];
const retainedForwarding = [
  // B: the same geometry/endpoint/loop in each row: direct, alias, Module, Module carry.
  "B017", "B018", "B019", "B020",
  "B029", "B030", "B031", "B032",
  "B053", "B054", "B055", "B056",
  "B057", "B058", "B059", "B060",
  "B081", "B082", "B083", "B084",
  "B093", "B094", "B095", "B096"
];
// C: one case per carrier × index route per operation, distributed across
// all shapes and both endpoints, plus an exact opposite-loop-placement control.
// Split start on the asymmetric cubic retains the far-segment analytic derivative.
const retainedReverse = ["C001", "C119", "C219", "C022", "C140", "C240", "C007", "C125", "C225", "C131"];
const retainedOffset = ["C037", "C155", "C255", "C058", "C176", "C276", "C043", "C161", "C261", "C167"];
const retainedSplit = ["C073", "C191", "C291", "C094", "C212", "C312", "C079", "C197", "C297", "C203"];
const retainedInvariance = [
  // D: baseline, translation, reorder, and rename for identical factors in each row.
  "D017", "D018", "D019", "D020",
  "D053", "D054", "D055", "D056",
  "D057", "D058", "D059", "D060",
  "D081", "D082", "D083", "D084",
  "D093", "D094", "D095", "D096"
];
const retainedInstances = [
  // F: One/Two matched pairs for each shape, endpoint and occurrence; incoming snapshots remain checked.
  "F001", "F002", "F005", "F006", "F011", "F012", "F015", "F016",
  "F025", "F026", "F029", "F030", "F019", "F020", "F023", "F024",
  "F033", "F034", "F037", "F038", "F043", "F044", "F047", "F048"
];
const retainedIds = [
  ...retainedCarrySnapshots,
  ...retainedForwarding,
  ...retainedReverse,
  // Execute the matched legal control whenever we execute an ambiguous bare Source
  // or (for split) the independent Source-indexed-but-bare Cut negative.
  ...retainedOffset.flatMap(id => [id, `L-${id}`]),
  ...retainedSplit.flatMap(id => [id, `L-${id}`, `U-${id}`]),
  ...retainedInvariance,
  ...retainedInstances,
  // Preserve every diagnostic boundary and its historical passing control,
  // plus the reversed-arc seeds, exact X01–X10 regressions and their controls.
  ...cells.filter(cell => cell.suite === "E").map(cell => cell.id),
  ...adjacent.map(cell => cell.id)
];

const catalog = new Map<string, (typeof cells)[number] | (typeof adjacent)[number]>();
for (const cell of [...cells, ...legalVariants, ...invalidVariants, ...adjacent]) {
  if (catalog.has(cell.id)) throw new Error(`Issue #1410 fixture ID is ambiguous: ${cell.id}`);
  catalog.set(cell.id, cell);
}
const seen = new Set<string>();
const retainedCases = retainedIds.map(id => {
  if (seen.has(id)) throw new Error(`Issue #1410 fixture selected twice: ${id}`);
  seen.add(id);
  const cell = catalog.get(id);
  if (!cell) throw new Error(`Issue #1410 fixture not found: ${id}`);
  return cell;
});

describe("Issue #1410 closed high-order lineAngle contract", () => {
  let rust: ReturnType<typeof createRustStdioParityClient>;
  beforeAll(() => {
    const prebuiltBinaryPath = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof prebuiltBinaryPath !== "string" || !prebuiltBinaryPath) {
      throw new Error("Vitest did not provide a prebuilt Rust evaluation binary path");
    }
    rust = createRustStdioParityClient(root, { prebuiltBinaryPath });
  }, 120_000);
  afterAll(() => rust?.dispose());

  for (const cell of retainedCases) it(`${cell.id} ${JSON.stringify(cell.factors)}`, async () => {
    const compiled = compileCanonicalText(regenerateCanonicalFromModel(emptyDocument(), 1, true),
      projectDedicatedModuleExportSource(canonicalRegressionSource(cell.source)));
    const diagnostics = compiled.diagnostics.filter(d => d.severity === "error");
    if (cell.expected === "diagnostic" && diagnostics.length) {
      expect(diagnostics.every(d => d.physicalSpan?.segments.length), JSON.stringify(diagnostics)).toBe(true);
      expect(diagnostics.some(d => d.code?.includes("geometry")), JSON.stringify(diagnostics)).toBe(true);
      return;
    }
    expect(diagnostics, cell.id).toEqual([]);
    const fixture = { compiled, elements: compiled.doc.document.elements, evaluationLimitIndex: compiled.doc.document.evaluationLimitIndex };
    const options = optionsFor(fixture);
    const prepared = prepareRustEvaluation(fixture.elements, options);
    expect(prepared.rustEligible, cell.id).toBe(true);
    const doc = fixture.compiled!.doc;
    const resultBinding = doc.bindingAnalysis!.catalog.bindings.find(b => b.kind === "typed" && b.name === "result")!;
    const resultStatement = doc.scalarProgram!.statements.find(s => s.bindingId === resultBinding.id)!;
    const call = resultStatement.declaration.initializer;
    if (call?.kind !== "call" || call.name !== "lineAngle") throw new Error(`${cell.id}: missing canonical call`);
    const [selected, axis] = call.args;
    if (selected?.kind !== "geometryEndpoint" || axis?.kind !== "geometryEndpoint") throw new Error("missing endpoints");
    expect(selected.target, cell.id).toBeTruthy();
    expect(axis.target, cell.id).toBeTruthy();
    const wire = JSON.parse(JSON.stringify(prepared.input));
    expect(recordsIn(wire)).toContainEqual(selected);
    expect(recordsIn(wire)).toContainEqual(axis);
    if (cell.expected !== "diagnostic" && cell.suite !== "adjacent" && cell.suite !== "contrast") {
      expect(selected.endpointKey).toBe(cell.factors.endpoint);
      const occurrences = recordsIn(wire).filter(r => r.kind === "forGroupOccurrence" && typeof r.templateElementId === "string");
      expect(occurrences.length, cell.id).toBeGreaterThan(0);
      // Exact compiler template IDs survive the wire; the source name alone
      // cannot identify a selected Module instance or generated occurrence.
      for (const occurrence of occurrences) expect(fixture.elements.some(e => e.id === occurrence.templateElementId)).toBe(true);
      expect(recordsIn(wire).filter(r => r.kind === "geometryCarry").length).toBeGreaterThan(0);
      if (cell.suite === "C") {
        expect(selected.target?.kind).toBe("geometryCollectionIndex");
        expect(recordsIn(wire).some(r => r.kind === "leaf" && Array.isArray(r.targets) && r.targets.length === 3)).toBe(true);
      }
      if (cell.suite === "F") {
        const instance = fixture.elements.find(e => e.type === "moduleInstance" && e.name === cell.factors.instance)!;
        expect(selected.target?.kind).toBe("geometryCarry");
        if (selected.target?.kind === "geometryCarry") {
          const instancePath = prepared.input.moduleMaterialization!.instances.find(i => i.instanceId === instance.id)!.instancePath;
          expect(instancePath.every(part => selected.target?.kind === "geometryCarry" && selected.target.bindingId.includes(part))).toBe(true);
        }
      }
    }
    // Real production Node -> persistent evaluation_stdio. No mocks/fallback.
    const results = [evaluationPayloadToResult(evaluateElementsReferencePayload(fixture.elements, options)),
      evaluationPayloadToResult(await rust.evaluateInput(prepared.input))];
    for (const result of results) {
      const scalar = result.computedScalarBindings?.get(resultBinding.id);
      if (cell.expected === "diagnostic") {
        expect(scalar, cell.id).toMatchObject({ status: "error" });
        expect(result.errors.length, cell.id).toBeGreaterThan(0);
        if ("contractInvalid" in cell && cell.contractInvalid) {
          expect(result.errors.some(error => error.message.includes("evaluation-collection-index-unavailable")), cell.id).toBe(true);
        }
        continue;
      }
      expect(result.errors, cell.id).toEqual([]);
      if (scalar?.status !== "ok" || scalar.value.kind !== "number") throw new Error(`${cell.id}: ${JSON.stringify(scalar)}`);
      expect(scalar.value.value, `${cell.id}: ${cell.oracle}`).toBeCloseTo(cell.expected as number, 6);
      expect(scalar.value.value).toBeGreaterThanOrEqual(-1e-10);
      expect(scalar.value.value).toBeLessThanOrEqual(90);
      if ("previousExpected" in cell && typeof cell.previousExpected === "number") {
        const incoming = doc.bindingAnalysis!.catalog.bindings.find(b => b.kind === "typed" && b.name === "incoming")!;
        const previous = result.computedScalarBindings?.get(incoming.id);
        if (previous?.status !== "ok" || previous.value.kind !== "number") throw new Error(`${cell.id}: missing snapshot`);
        expect(previous.value.value, cell.id).toBeCloseTo(cell.previousExpected, 6);
      }
    }
  }, 30_000);
});
