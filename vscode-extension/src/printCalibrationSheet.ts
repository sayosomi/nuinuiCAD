import { compileFreshCanonicalText } from "@nuinuicad/nui-language/document";
import { evaluateOutputPlan } from "../../src/output/outputCore";
import { evaluatePreparedRust, prepareRustEvaluation, type RustEvaluationTransport } from "../../src/geometry/rustEvaluationRunner";

/** The calibration sheet is a normal standalone print document. The Host
 * supplies its canonical native evaluator, exactly as for Output Preview. */
export const evaluatePrintCalibrationPlan = async (source: string, transport: RustEvaluationTransport) => {
  const compiled = compileFreshCanonicalText(source);
  if (compiled.status !== "valid" || compiled.doc.document.printOutputs.length !== 1) {
    throw new Error("The bundled A4 calibration Source must contain one valid print output.");
  }
  const doc = compiled.doc;
  const plan = await evaluateOutputPlan({
    compiledDocument: doc,
    output: doc.document.printOutputs[0]!,
    evaluate: (elements, options) => {
      const prepared = prepareRustEvaluation(elements, options);
      if (!prepared.rustEligible) throw new Error("The bundled A4 calibration Source cannot be evaluated by Rust.");
      return evaluatePreparedRust(prepared, transport);
    }
  });
  if (plan.rustPayload.kind !== "print") throw new Error("The bundled A4 calibration output is not a print plan.");
  return plan.rustPayload;
};
