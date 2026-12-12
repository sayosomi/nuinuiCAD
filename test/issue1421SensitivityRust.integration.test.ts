import { afterAll, beforeAll, expect, inject, it } from "vitest";
import { emptyDocument } from "@nuinuicad/nui-language";
import { compileCanonicalText, regenerateCanonicalFromModel } from "@nuinuicad/nui-language/document";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { prepareRustEvaluation } from "../src/geometry/rustEvaluationRunner";
import { createRustStdioParityClient, optionsFor } from "./evaluationParitySupport";
import regressions from "./fixtures/issue1419/regressions.json";
import { canonicalRegressionSource } from "./canonicalRegressionSource";

const initial = regenerateCanonicalFromModel(emptyDocument(), 1);
let client: ReturnType<typeof createRustStdioParityClient>;
beforeAll(() => {
  const prebuiltBinaryPath = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof prebuiltBinaryPath !== "string" || !prebuiltBinaryPath) {
    throw new Error("Vitest did not provide a prebuilt Rust evaluation binary path");
  }
  client = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath });
}, 130_000);
afterAll(() => { client?.dispose(); });

it("F04 holdout removes only Module-loop frame-owned lazy scheduling; ownership oracle and literal control", async () => {
  const regression = regressions.find(r => r.id === "F04-unexecuted-Module-frame-value")!;
  for (const [kind, source] of [["control", regression.control], ["holdout", regression.source]]) {
    const canonical = canonicalRegressionSource(source);
    const authored = canonical.replace("from(source: Live::Mark)", "from(source: Live.Mark)");
    expect(authored).not.toBe(canonical);
    const compiled = compileCanonicalText(initial, authored, { stagedRootScalarReferenceRoles: true });
    expect(compiled.status).toBe("valid"); expect(compiled.diagnostics).toEqual([]);
    const fixture = { compiled, elements: compiled.doc.document.elements }, options = optionsFor(fixture);
    const prepared = prepareRustEvaluation(fixture.elements, options);
    expect(prepared.rustEligible).toBe(true);
    const owned = (prepared.input.geometryValueProgram ?? []).filter(p => {
      const instance = prepared.input.moduleMaterialization?.instances.find(i => JSON.stringify(i.instancePath) === JSON.stringify(p.occurrence.instancePath));
      let parent = fixture.elements.find(e => e.id === instance?.instanceId)?.parentGroupId;
      while (parent) {
        const owner = fixture.elements.find(e => e.id === parent);
        if (owner?.type === "forGroup") return true;
        parent = owner?.parentGroupId;
      }
      return false;
    });
    const checkOwnership = (program: typeof prepared.input.geometryValueProgram) => {
      for (const original of owned) expect(program?.find(p => JSON.stringify(p.occurrence) === JSON.stringify(original.occurrence))?.lazy, "Module value at lexical loop call site must retain frame-owned lazy scheduling").toBe(true);
    };
    checkOwnership(prepared.input.geometryValueProgram);
    expect(owned.length).toBe(kind === "holdout" ? 1 : 0);
    const negative = structuredClone(prepared.input);
    // Stage 3 F04's first loss was the missing lazy flag on the Module's
    // immutable value at a lexical loop call site. Mutate test data only.
    for (const entry of negative.geometryValueProgram ?? []) if (owned.some(p => JSON.stringify(p.occurrence) === JSON.stringify(entry.occurrence))) entry.lazy = false;
    if (kind === "holdout") expect(() => checkOwnership(negative.geometryValueProgram)).toThrow("Module value at lexical loop call site");
    else checkOwnership(negative.geometryValueProgram);
    const reference = evaluateElementsReferencePayload(fixture.elements, options);
    const actual = await client.evaluateInput(prepared.input);
    const negativeReference = evaluateElementsReferencePayload(fixture.elements, { ...options, geometryValueProgram: negative.geometryValueProgram });
    const negativeActual = await client.evaluateInput(negative);
    for (const payload of [reference, actual]) {
      expect(payload.computedGeometry).toEqual([]); expect(payload.errors).toEqual([]); expect(payload.geometryValueErrors ?? []).toEqual([]);
    }
    for (const payload of [negativeReference, negativeActual]) {
      expect(payload.computedGeometry).toEqual([]);
      if (kind === "control") expect(payload.geometryValueErrors ?? []).toEqual([]);
    }
    // The live owner assertion detects the holdout fault independently.
    // Remaining runtime gates can still mask it in the final output.
  }
}, 30_000);

it.each([
  "nui 1\nconst Values: number[] = [7]\npoint Observed = coordinate(x: Values[0] + Missing, y: 0)\n",
  "nui 1\nconst Values: boolean[] = [true]\npoint Observed = coordinate(x: Values[0], y: 0)\n",
  "nui 1\nconst Values: number[] = [7]\npoint Observed = coordinate(x: Values[true], y: 0)\n"
])("retains rejection of invalid numeric collection construction: %s", source => {
  const compiled = compileCanonicalText(initial, source);
  expect(compiled.status).toBe("fatal");
  expect(compiled.diagnostics.some(d => d.severity === "error")).toBe(true);
});
