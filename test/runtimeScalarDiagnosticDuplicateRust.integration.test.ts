// @vitest-environment node
import { afterAll, beforeAll, expect, inject, it } from "vitest";
import { compileDslDocument, parseDslSnapshot } from "@nuinuicad/nui-language";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { evaluatePreparedRust, prepareRustEvaluation } from "../src/geometry/rustEvaluationRunner";
import { runtimeScalarDiagnostics } from "../src/scalars/runtimeScalarDiagnostics";
import { createRustStdioParityClient } from "./evaluationParitySupport";

let rust: ReturnType<typeof createRustStdioParityClient>;
beforeAll(() => {
  const path = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof path !== "string" || !path) throw new Error("expected injected Rust stdio binary");
  rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: path });
}, 30_000);
afterAll(() => rust?.dispose());

it("preserves the one exact compiler diagnostic across the B1 geometry-only change", async () => {
  const before = "nui 1\nconst broken: number = missing\npoint A = coordinate(x: 3, y: 4)\nline Edge = segment(start: (0, 0), end: A)";
  const constant = before.replace("point A =", "const A: point =");
  for (const [index, normalizedSource] of [before, constant, before].entries()) {
    const sourceRevision = index + 1;
    const preparsed = parseDslSnapshot({ normalizedSource, sourceRevision });
    const compiled = compileDslDocument(normalizedSource, {
      preparsed, assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `dedup:${i}`]))
    });
    if (!compiled.document || !compiled.statementMap || !compiled.bindingAnalysis || compiled.majorVersion !== 1) {
      throw new Error("missing exact compiled artifact");
    }
    const document = { ...compiled, document: compiled.document, statementMap: compiled.statementMap, majorVersion: compiled.majorVersion };
    const prepared = prepareRustEvaluation(document.document.elements, buildEvaluationOptions({
      compiledDocument: document, evaluationLimitIndex: document.document.evaluationLimitIndex
    }));
    expect(prepared.rustEligible).toBe(true);
    const evaluation = await evaluatePreparedRust(prepared, rust.evaluateInput);
    expect(evaluation.errors).toEqual([]);
    expect(evaluation.computedGeometry.get("dedup:3")).toMatchObject({
      length: 5, start: { x: 0, y: 0 }, end: { x: 3, y: 4 }
    });
    expect([...evaluation.computedScalarBindings ?? []]).toEqual(index === 1
      ? [["binding:dedup:1", expect.objectContaining({ status: "error", issueCode: "poisoned-binding" })]]
      : []);
    const runtime = runtimeScalarDiagnostics({
      computedScalarBindings: evaluation.computedScalarBindings,
      bindingAnalysis: compiled.bindingAnalysis,
      bindingIssueDiagnostics: compiled.bindingIssueDiagnostics,
      statements: compiled.statements, spans: compiled.spans,
      elementIdByStatementIndex: document.statementMap.elementIdByStatementIndex,
      propertySourcesByOccurrenceKey: compiled.propertyBindings ?? new Map(),
      occurrenceKeysByBindingId: compiled.occurrenceKeysByBindingId ?? new Map(),
      numericConsumerReferencesByBindingId: compiled.numericConsumerReferencesByBindingId,
      elements: document.document.elements,
      freshness: { isSourceDirty: false, isEvaluationStale: false }
    });
    expect(runtime).toEqual([]);
    expect(compiled.bindingIssueDiagnostics).toMatchObject([{
      bindingId: "binding:dedup:1", code: "undefined-binding", severity: "error",
      physicalSpan: { segments: [{ from: 29, to: 36 }], sourceRevision }
    }]);
    expect(compiled.bindingIssueDiagnostics).toHaveLength(1);
  }
});
