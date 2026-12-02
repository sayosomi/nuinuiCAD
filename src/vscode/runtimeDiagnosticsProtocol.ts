import type { DslDiagnostic } from "@nuinuicad/nui-language";
import type { DependencyError, GeometryValueEvaluationError } from "../types/geometry";
import type { VscodeCanvasFeedbackGraphIdentity } from "./surfaceFeedbackProtocol";

/** JSON-safe runtime layer published from the current canonical evaluation. */
export type VscodeRuntimeDiagnosticsPublication = {
  type: "runtimeDiagnosticsPublication";
  documentVersion: number;
} & ({
  diagnostics: readonly DslDiagnostic[];
  graphIdentity?: undefined;
} | {
  graphIdentity: VscodeCanvasFeedbackGraphIdentity;
  evaluationRequestRevision: number;
  rustRequestId: number;
  /** Project these through the exact compiled root retained by the Host. */
  runtimeGeometry: {
    errors: readonly DependencyError[];
    geometryValueErrors: readonly GeometryValueEvaluationError[];
  };
});

export type VscodeRuntimeDiagnosticsToExtensionMessage = VscodeRuntimeDiagnosticsPublication;
