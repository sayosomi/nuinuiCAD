import { describe, expect, it, vi } from "vitest";
import { compileFreshCanonicalText } from "@nuinuicad/nui-language/document";
import { evaluateElements } from "../geometry/evaluate";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import {
  numericRuntimePublicationProofMatches,
  prepareNumericRuntimePublicationProof
} from "./referencePickNumericPublication";

describe("private canonical numeric publication proof", () => {
  it("does not evaluate another native witness on exact equality, and cannot transfer an issued receipt", async () => {
    const built = compileFreshCanonicalText("nui 1\nline A = segment(start:(0,0),end:(5,0))", true);
    if (built.status === "fatal") throw Error("invalid test fixture");
    const compiled = built.doc;
    const actual = evaluateElements(
      compiled.document.elements,
      buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined })
    );
    const id = compiled.document.elements[0]!.id;
    const evaluate = vi.fn(async () => actual);
    const proof = await prepareNumericRuntimePublicationProof(compiled, actual, [id], evaluate, () => true);
    expect(proof?.usedWitness).toBe(false);
    expect(evaluate).not.toHaveBeenCalled();
    expect(numericRuntimePublicationProofMatches(proof ?? undefined, compiled, actual, [id])).toBe(true);
    if (!proof) throw Error("missing exact receipt");
    expect(numericRuntimePublicationProofMatches({ ...proof }, compiled, actual, [id])).toBe(false);
    expect(numericRuntimePublicationProofMatches(proof, { ...compiled }, actual, [id])).toBe(false);
    expect(numericRuntimePublicationProofMatches(proof, compiled, { ...actual }, [id])).toBe(false);
    expect(numericRuntimePublicationProofMatches(proof, compiled, actual, ["other"])).toBe(false);
    expect(await prepareNumericRuntimePublicationProof(compiled, actual, [id], evaluate, () => false)).toBeNull();
    expect(evaluate).not.toHaveBeenCalled();
  });
});
