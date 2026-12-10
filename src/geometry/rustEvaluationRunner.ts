import type { CadElement, EvaluationResult } from "../types/geometry";
import type { EvaluateElementsOptions } from "./evaluate";
import {
  evaluationPayloadToResult,
  type EvaluationPayload
} from "./evaluationPayload";
import { canUseRustEvaluationForElements, type ProvenMissingSegmentEndpoints } from "./rustEvaluationEligibility";
import {
  buildRustEvaluationInput,
  type EvaluateDocumentInput
} from "./rustEvaluationInput";

export type RustEvaluationTransport = (
  input: EvaluateDocumentInput
) => Promise<EvaluationPayload>;

export type PreparedRustEvaluation = {
  rustEligible: boolean;
  input: EvaluateDocumentInput;
};

export const prepareRustEvaluation = (
  elements: CadElement[],
  options: EvaluateElementsOptions = {},
  provenMissingSegmentEndpoints?: ProvenMissingSegmentEndpoints
): PreparedRustEvaluation => {
  const rustEligible = canUseRustEvaluationForElements(elements, options, provenMissingSegmentEndpoints);
  const input = buildRustEvaluationInput(elements, options, {
    includeBindingVersions: rustEligible
  });
  return { rustEligible, input };
};

export const evaluatePreparedRust = async (
  prepared: PreparedRustEvaluation,
  transport: RustEvaluationTransport,
  selectedModuleInstanceIds?: readonly string[]
): Promise<EvaluationResult> => {
  const payload = await transport(prepared.input);
  return evaluationPayloadToResult(payload, selectedModuleInstanceIds);
};
