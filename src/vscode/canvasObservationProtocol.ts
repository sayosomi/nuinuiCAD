export type VscodeCanvasObservationSelectionSubject =
  | { kind: "elements" }
  | { kind: "binding"; bindingId: string };

export type VscodeCanvasObservationElementSource = {
  runtimeElementId: string;
  sourceStatementIndex: number;
  elementType: string;
} | {
  runtimeElementId: string;
  /** Runtime identity kind for a materialized Module element. */
  runtimeKind: "moduleInstance" | "moduleBody";
  /** The complete runtime identity path, expressed in current source indexes. */
  sourceStatementPath: readonly number[];
};

export type VscodeCanvasObservationIssueSummary = {
  elementId: string;
  elementName: string;
  message: string;
};

/** Internal Host command authority; no generated runtime IDs cross this boundary. */
export type VscodeCanvasNativeSelection = {
  generation: number;
  count: number;
  containsGenerated: boolean;
  containsReadOnlyOrdinary?: true;
  readOnlyPublicSnapshot?: true;
};

/** Compact JSON-safe facts published only from the ordinary canonical Canvas state. */
export type VscodeCanvasObservationSnapshot = {
  documentVersion: number;
  selectedElementIds: readonly string[];
  nativeSelection?: VscodeCanvasNativeSelection;
  /** Selected ordinary coordinate points that can be converted in the current evaluation. */
  coordinatePointConversionTargetIds?: readonly string[];
  canvasCanSelectInstance: boolean;
  canvasCanSelectBelongingRange?:boolean;
  canvasHasRangeSelection?:boolean;
  /** Source ownership used by agent-facing adapters to project runtime IDs into stable snapshot IDs. */
  selectedElementSources?: readonly VscodeCanvasObservationElementSource[];
  selectionSubject: VscodeCanvasObservationSelectionSubject;
  compiledDocumentRevision: number;
  previewActive: boolean;
  evaluationRevision: number;
  evaluationRequestRevision: number;
  evaluationStatus: "idle" | "evaluating" | "ready" | "failed";
  evaluationSource: "reference" | "rust" | "fallback";
  rustEligible: boolean;
  isStale: boolean;
  isCurrent: boolean;
  errorCount: number;
  warningCount: number;
  errorSummaries: readonly VscodeCanvasObservationIssueSummary[];
  warningSummaries: readonly VscodeCanvasObservationIssueSummary[];
};

export type VscodeCanvasObservationPayload =
  | { snapshot: VscodeCanvasObservationSnapshot }
  | { snapshot: null; documentVersion: number };

export type VscodeCanvasObservationPublication = {
  type: "canvasObservationPublication";
} & VscodeCanvasObservationPayload;

export type VscodeCanvasObservationToExtensionMessage = VscodeCanvasObservationPublication;
