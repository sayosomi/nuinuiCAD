import type { CadElement } from "../types/geometry";
import type { EvaluateElementsOptions } from "./evaluate";
import {
  evaluationPayloadToResult,
  type EvaluationWirePayload, type EvaluationResultWithLoopInspection
} from "./evaluationPayload";
import { canUseRustEvaluationForElements, type ProvenMissingSegmentEndpoints } from "./rustEvaluationEligibility";
import {
  buildRustEvaluationInput,
  type EvaluateDocumentInput
} from "./rustEvaluationInput";

export type RustEvaluationTransport = (
  input: EvaluateDocumentInput
) => Promise<EvaluationWirePayload>;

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
): Promise<EvaluationResultWithLoopInspection> => {
  const payload = await transport(prepared.input);
  return evaluationPayloadToResult(payload, selectedModuleInstanceIds);
};
