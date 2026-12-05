import type { NormalizedSourceRange } from "@nuinuicad/nui-language";
import type { GeneratedCanvasSelection } from "../model/generatedCanvasSelection";

export type CanvasGeneratedSelectionGraph = {
  rootDocumentId: string;
  graphRevision: number;
  sourceRevision: number;
};

/** Native command capability only. This is not an authored selection or MCP observation. */
export type CanvasGeneratedSelectionDraft = Pick<
  GeneratedCanvasSelection, "generatedElementId" | "templateElementId" | "elementType" | "ordinal" | "occurrencePath"
> & {
  hostDocumentUri: string;
  incarnationId: string;
  documentVersion: number;
  documentEpoch: number;
  normalizedSource: string;
  sourceRevision: number;
  evaluationRequestRevision: number;
  canDefine: boolean;
  templateStatementIndex?: number;
  graph?: CanvasGeneratedSelectionGraph & { evaluationRequestId: number };
  localGraph?: CanvasGeneratedSelectionGraph & { identityOnly: boolean };
};

export type CanvasGeneratedSelectionProof = CanvasGeneratedSelectionDraft & { generation: number };

export type CanvasGeneratedSelectionPublication = {
  type: "canvasGeneratedSelection";
  incarnationId: string;
  generation: number;
  proof: CanvasGeneratedSelectionProof | null;
};

export type CanvasGeneratedDefinitionConfirmation = {
  type: "canvasGeneratedDefinitionConfirmation";
  requestId: number;
  generation: number;
  current: boolean;
};

export type CanvasGeneratedDefinitionConfirm = {
  type: "canvasGeneratedDefinitionConfirm";
  requestId: number;
  generation: number;
  runtimeElementId: string;
  localRange: NormalizedSourceRange | null;
};

const revision = (value: number): boolean => Number.isSafeInteger(value) && value >= 0;
const identifier = (value: string): boolean => typeof value === "string" && value.length > 0;

export const validCanvasGeneratedSelectionProof = (proof: CanvasGeneratedSelectionProof): boolean => {
  const graph = proof.graph ?? proof.localGraph;
  return revision(proof.generation) && revision(proof.documentVersion) && revision(proof.documentEpoch) &&
    revision(proof.sourceRevision) && revision(proof.evaluationRequestRevision) && revision(proof.ordinal) &&
    identifier(proof.hostDocumentUri) && identifier(proof.incarnationId) &&
    identifier(proof.generatedElementId) && identifier(proof.templateElementId) && identifier(proof.elementType) &&
    proof.generatedElementId !== proof.templateElementId && typeof proof.normalizedSource === "string" &&
    typeof proof.canDefine === "boolean" &&
    Array.isArray(proof.occurrencePath) && proof.occurrencePath.length > 0 &&
    proof.occurrencePath.every(step => step && identifier(step.templateForGroupId) && revision(step.iterationIndex)) &&
    !(proof.graph && proof.localGraph) &&
    (!graph || (graph.rootDocumentId === proof.hostDocumentUri && revision(graph.graphRevision) && revision(graph.sourceRevision))) &&
    (!proof.graph || revision(proof.graph.evaluationRequestId)) &&
    (!proof.localGraph || typeof proof.localGraph.identityOnly === "boolean") &&
    (!proof.canDefine || !proof.localGraph?.identityOnly || (proof.templateStatementIndex !== undefined && revision(proof.templateStatementIndex)));
};
