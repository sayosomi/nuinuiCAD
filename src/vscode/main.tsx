import { createRoot } from "react-dom/client";
import {
  vscodeWebviewSurfaceDataAttribute,
  type VscodeWebviewApi
} from "./protocol";
import { prepareVscodeWebviewSurface } from "./webviewSurfaceRouter";
import { setVscodeWebviewApi } from "./vscodeWebviewApiContext";
import { bindVscodeWebviewEditableFocus } from "./webviewEditableFocus";
import "../styles.css";

type VsCodeWindow = Window & {
  acquireVsCodeApi?: () => VscodeWebviewApi;
};

const vscodeWindow = window as VsCodeWindow;
const api = vscodeWindow.acquireVsCodeApi?.();
if (!api) throw new Error("VS Code Webview API is unavailable");
setVscodeWebviewApi(api);
const disposeEditableFocus = bindVscodeWebviewEditableFocus(api);

const surfaceKind = document.documentElement.getAttribute(vscodeWebviewSurfaceDataAttribute);
const { surface, disposeCanvasState } = prepareVscodeWebviewSurface(surfaceKind, api);
const root = createRoot(document.getElementById("root")!);
root.render(surface);
import.meta.hot?.dispose(() => {
  disposeCanvasState?.();
  disposeEditableFocus();
  root.unmount();
});
