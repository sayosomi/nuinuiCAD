import { isAbsolute } from "node:path";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { compileDslDocument, queryDslReferencePickTarget } from "@nuinuicad/nui-language";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { createRustStdioParityClient } from "../../test/evaluationParitySupport";
import { evaluateElementsReference } from "../geometry/evaluationEngine";
import { evaluationPayloadToResult } from "../geometry/evaluationPayload";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { startVscodeReferencePickCanvasSession } from "./referencePickCanvasSession";
import { referencePickTargetProofFor } from "./referencePickProtocol";
import { planVscodeReferencePickSourceEdit } from "./referencePickSourceEdit";

const text = [
  "nui 1", "point X = coordinate(x: 99, y: 99)", "namespace G {",
  "  line H = segment(start: (0, 0), end: (20, 0))",
  "  line V = segment(start: (10, -5), end: (10, 5))",
  "  point X = intersection(line1: <?>, line2: <?>)",
  "  point Dep = offset(from: X, dx: 2, dy: 2)",
  "  point Indirect = offset(from: Dep, dx: 1, dy: 1)",
  "  point Tail = coordinate(x: 22, y: 22)", "}",
  "point Outer = offset(from: X, dx: 2, dy: 2)"
].join("\n");
const uri = "file:///unassigned-draft.nui";

describe("#2561 current authored draft geometry", () => {
  let rust: ReturnType<typeof createRustStdioParityClient>;
  beforeAll(() => {
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("Missing verified Rust stdio binary");
    rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  });
  afterAll(() => rust?.dispose());

  it.each([false, true])("proves only retained geometry and fills either operand first (second first: %s)", async secondFirst => {
    let current = text;
    for (const key of secondFirst ? ["line2", "line1"] : ["line1", "line2"]) {
      const source = { normalizedSource: current, sourceRevision: current === text ? 21 : 22 };
      const compiled = compileDslDocument(current, { sourceRevision: source.sourceRevision });
      expect(compiled.document).toBeNull();
      expect(compiled.diagnostics.map(item => [item.code, item.message])).toEqual(compiled.diagnostics.filter(item => item.code === "unassigned-geometry-reference").map(item => [item.code, item.message]));
      expect(compiled.bindingIssueDiagnostics ?? []).toEqual([]);
      const candidate = compiled.unassignedReferenceDraft?.compiled;
      if (!candidate || !isLastGoodDslDocument(candidate)) throw new Error("Missing proven draft");
      const elements = candidate.document.elements;
      const options = buildEvaluationOptions({ compiledDocument: candidate, evaluationLimitIndex: undefined });
      const from = current.indexOf(`${key}: <?>`) + key.length + 2;
      const position = from + 1;
      const target = queryDslReferencePickTarget({ source, position, semantic: { compiled, sourceRevision: source.sourceRevision } });
      expect(target?.range).toEqual({ from, to: from + 3 });
      const proof = target && referencePickTargetProofFor(current, target);
      if (!proof) throw new Error("Missing exact authored field proof");

      const ref = key === "line1" ? "H" : "V";
      for (const evaluation of [evaluateElementsReference(elements, options),
        evaluationPayloadToResult(await rust.evaluate(elements, options))]) {
        expect(evaluation.errors).toEqual([]);
        const built = [...evaluation.computedGeometry.values()];
        expect(built.map(geometry => geometry.name).sort()).toEqual(["H", "Outer", "Tail", "V", "X"]);
        expect(built.find(geometry => geometry.name === "Outer")).toMatchObject({ kind: "point", x: 101, y: 101 });
        const started = startVscodeReferencePickCanvasSession({
          request: { type: "referencePickStartRequest", mode: "target-bound", requestId: 2561, documentUri: uri,
            documentVersion: 1, normalizedSourceOffset: position, targetProof: proof },
          authoritativeDocumentUri: uri, authoritativeDocumentVersion: 1, source, compiled, evaluation,
          evaluationIsCurrent: false, candidateSnapshot: { source, compiled: candidate, evaluation }, requireCandidates: true
        });
        if (started.result.status !== "started") throw new Error("The proven exact draft could not start Pick");
        const references = started.result.candidateReferences;
        expect(references).toContainEqual({ base: ref });
        const plan = planVscodeReferencePickSourceEdit({
          source, compiled, normalizedSourceOffset: position, targetProof: proof,
          allowedCandidateReferences: references, references: [{ base: ref }]
        });
        expect(plan).toMatchObject({ range: { from, to: from + 3 }, replacement: ref });
      }
      current = current.slice(0, from) + ref + current.slice(from + 3);
    }

    const complete = compileDslDocument(current);
    expect(complete.unassignedReferenceDraft).toBeUndefined();
    if (!isLastGoodDslDocument(complete)) throw new Error("Completed Source did not compile");
    const elements = complete.document.elements;
    const options = buildEvaluationOptions({ compiledDocument: complete, evaluationLimitIndex: undefined });
    for (const evaluation of [evaluateElementsReference(elements, options),
      evaluationPayloadToResult(await rust.evaluate(elements, options))]) {
      expect(evaluation.errors).toEqual([]);
      expect([...evaluation.computedGeometry.values()].find(geometry => geometry.name === "Indirect"))
        .toMatchObject({ kind: "point", x: 13, y: 3 });
    }
  });
});
