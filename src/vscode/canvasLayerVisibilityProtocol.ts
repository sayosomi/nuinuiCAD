import type { CanvasLayerDefinitionSelection, CanvasLayerViewOverride } from "../model/canvasLayerPresentation";
import { DEFAULT_SOURCE_LAYER_ID } from "@nuinuicad/nui-language";

import type { VscodeCanvasFrameIdentity } from "./surfaceFeedbackProtocol";

export type CanvasLayerSourceDefault = Pick<CanvasLayerViewOverride, "rowId" | "sourceVisible">;

type CanvasLayerViewFrame = {
  hostDocumentUri: string;
  incarnationId: string;
  frame: VscodeCanvasFrameIdentity;
};

export type VscodeCanvasLayerViewUpdate = CanvasLayerViewFrame & {
  type: "canvasLayerViewUpdate";
  requestId: number;
  changes: readonly { rowId: string; visible: boolean | null }[];
};

export type VscodeCanvasLayerViewRestore = CanvasLayerViewFrame & {
  type: "canvasLayerViewRestore";
  requestId?: number;
  overlays: readonly CanvasLayerViewOverride[];
};

export const sameCanvasLayerViewFrame = (
  a: VscodeCanvasFrameIdentity, b: VscodeCanvasFrameIdentity
): boolean => Boolean(a && b &&
  a.documentVersion === b.documentVersion && a.updateGeneration === b.updateGeneration &&
  a.sourceRevision === b.sourceRevision && a.evaluationRevision === b.evaluationRevision &&
  a.evaluationRequestRevision === b.evaluationRequestRevision &&
  a.graphIdentity?.hostDocumentUri === b.graphIdentity?.hostDocumentUri &&
  a.graphIdentity?.graphRevision === b.graphIdentity?.graphRevision &&
  a.graphIdentity?.sourceRevision === b.graphIdentity?.sourceRevision);

export const canvasLayerViewDefaults = (value: unknown): Map<string, boolean> | null => {
  if (!Array.isArray(value)) return null;
  const defaults = new Map<string, boolean>();
  for (const entry of value as unknown[]) {
    if (!entry || typeof entry !== "object") return null;
    const row = entry as Partial<CanvasLayerSourceDefault>;
    if (typeof row.rowId !== "string" ||
        (row.rowId !== DEFAULT_SOURCE_LAYER_ID && !row.rowId.startsWith("canvas-source-layer:")) ||
        typeof row.sourceVisible !== "boolean" || defaults.has(row.rowId)) return null;
    defaults.set(row.rowId, row.sourceVisible);
  }
  return defaults;
};

export const isCanvasLayerViewOverrides = (value: unknown): value is readonly CanvasLayerViewOverride[] =>
  canvasLayerViewDefaults(value) !== null &&
  (value as CanvasLayerViewOverride[]).every(row => typeof row.visible === "boolean" && row.visible !== row.sourceVisible);

export type VscodeCanvasLocalLayerBindingWitness =
  | { kind: "declaration"; from: number; to: number; terminalOffset: number }
  | { kind: "default"; terminalOffset: number };

export type VscodeCanvasLayerBindingDefinition = {
  type: "canvasLayerBindingDefinition";
  documentUri: string;
  documentVersion: number;
  sourceRevision: number;
  bindingId: string;
  graphRevision?: number;
  normalizedSource?: string;
  localWitness?: VscodeCanvasLocalLayerBindingWitness;
};

export type VscodeCanvasLayerDeclarationDefinition = {
  type: "canvasLayerDeclarationDefinition";
  documentUri: string;
  documentVersion: number;
  sourceRevision: number;
  normalizedSource: string;
  graphRevision?: number;
  selection: CanvasLayerDefinitionSelection;
};
