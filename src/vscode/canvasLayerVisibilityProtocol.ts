import type { CanvasLayerDefinitionSelection } from "../model/canvasLayerPresentation";
import type { DslLayerVisibilityOperation, DslLocalPublicLayerResetWitness } from "@nuinuicad/nui-language";

export type VscodeCanvasLayerVisibilityEdit = {
  type: "canvasLayerVisibilityEdit";
  documentUri: string;
  documentVersion: number;
  sourceRevision: number;
  normalizedSource?: string;
  graphRevision?: number;
  operation: DslLayerVisibilityOperation;
  localPublicResetWitness?: DslLocalPublicLayerResetWitness;
};

export type VscodeCanvasLayerVisibilityEditResult = {
  type: "canvasLayerVisibilityEditResult";
  documentVersion: number;
  status: "applied" | "rejected";
};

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
