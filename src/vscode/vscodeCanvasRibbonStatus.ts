import type { CommandRibbonPresentationValueItem } from "../components/CommandRibbonView";
import type { CanvasViewport } from "../state/cadUiStore";
import {
  formatVscodeViewportCoordinate,
  formatVscodeViewportZoom,
  vscodeViewportStatusFields,
  type VscodeViewportWorldPoint
} from "./vscodeViewportStatus";

export type VscodeCanvasWorldPoint = VscodeViewportWorldPoint;

// Approximate width of the Canvas-only single-row status before DOM measurement.
export const VSCODE_CANVAS_STATUS_ESTIMATED_WIDTH = 154;

export const formatVscodeCanvasZoom = formatVscodeViewportZoom;

export const formatVscodeCanvasCoordinate = formatVscodeViewportCoordinate;

export const vscodeCanvasStatusFields = (
  canvasViewport: CanvasViewport,
  pointerWorldPoint: VscodeCanvasWorldPoint | null,
  labels?: { zoom: string; x: string; y: string }
) => vscodeViewportStatusFields(canvasViewport, pointerWorldPoint, {
  zoom: "",
  x: labels?.x ?? "X",
  y: labels?.y ?? "Y"
});

export const vscodeCanvasStatusPresentationFor = (
  id: string,
  canvasViewport: CanvasViewport,
  pointerWorldPoint: VscodeCanvasWorldPoint | null,
  label = "Canvas status",
  description = "Current Canvas zoom and pointer position.",
  labels?: { zoom: string; x: string; y: string }
): CommandRibbonPresentationValueItem => ({
  id,
  type: "value",
  label,
  description,
  estimatedWidth: VSCODE_CANVAS_STATUS_ESTIMATED_WIDTH,
  fields: vscodeCanvasStatusFields(canvasViewport, pointerWorldPoint, labels)
});
