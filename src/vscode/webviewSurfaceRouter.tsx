import { createElement, type ReactElement } from "react";
import { decodeCanvasDisplayDefaults } from "../state/canvasDisplayDefaults";
import { bindCanvasPanelUiState } from "./canvasPanelUiState";
import { VSCodeApp } from "./VSCodeApp";
import { OutputPreviewApp } from "./OutputPreviewApp";
import {
  parseVscodeWebviewSurfaceKind,
  type VscodeWebviewApi
} from "./protocol";

export const routeVscodeWebviewSurface = (
  rawSurfaceKind: unknown,
  api: VscodeWebviewApi
): ReactElement => {
  const surfaceKind = parseVscodeWebviewSurfaceKind(rawSurfaceKind);
  if (surfaceKind === "canvas") return createElement(VSCodeApp, { api });
  if (surfaceKind === "outputPreview") return createElement(OutputPreviewApp, { api });
  throw new Error("The VS Code Webview surface kind is missing or invalid.");
};

/** Establish panel-local state synchronously before React mounts its surface. */
export const prepareVscodeWebviewSurface = (
  rawSurfaceKind: unknown, api: VscodeWebviewApi, rawCanvasDisplayDefaults?: unknown
) => {
  const surface = routeVscodeWebviewSurface(rawSurfaceKind, api);
  const disposeCanvasState = rawSurfaceKind === "canvas"
    ? bindCanvasPanelUiState(api, decodeCanvasDisplayDefaults(rawCanvasDisplayDefaults))
    : undefined;
  return { surface, disposeCanvasState };
};
