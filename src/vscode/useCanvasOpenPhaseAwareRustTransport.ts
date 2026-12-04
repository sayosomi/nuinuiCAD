import { useMemo } from "react";
import type { EvaluateDocumentInput } from "../geometry/rustEvaluationInput";
import type { RustEvaluationTransport } from "../geometry/rustEvaluationRunner";
import type { CanvasOpenPanelConfig } from "../performance/canvasOpenCapture";

export const useCanvasOpenPhaseAwareRustTransport = (
  selectedTransport: RustEvaluationTransport,
  captureConfigRef: { readonly current: CanvasOpenPanelConfig | null },
  observeRequest: (input: EvaluateDocumentInput) => void
): RustEvaluationTransport => useMemo(() => (input) => {
  if (captureConfigRef.current) {
    try {
      observeRequest(input);
    } catch {
      // Optional phase attribution must not affect production evaluation requests.
    }
  }
  return selectedTransport(input);
}, [captureConfigRef, observeRequest, selectedTransport]);
