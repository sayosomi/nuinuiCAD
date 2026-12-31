import { CanvasOwnerPath } from "./CanvasOwnerCaption";
import { CanvasMeasuredPopup } from "./CanvasMeasuredPopup";
import type { CanvasHoverIdentityPopup } from "./DrawingCanvasTypes";
import type { ViewportSize } from "./canvasViewport";
import type { CanvasPresentation } from "./canvasPresentation";

export const CanvasHoverIdentityMenu = ({popup, viewportSize, presentation}: {
  popup: CanvasHoverIdentityPopup;
  viewportSize: ViewportSize;
  presentation?: CanvasPresentation;
}) => (
  <CanvasMeasuredPopup
    className="canvas-hover-identity-candidate-menu"
    pointer={popup.pointer}
    measurementKey={popup.candidates.map(({ elementId, name, kind, ownerPath,ownerCaptions }) =>
      `${elementId}:${name ?? ""}:${kind}:${ownerPath ?? ""}:${JSON.stringify(ownerCaptions)}`).join("|")}
    viewportSize={viewportSize}
    role="listbox"
    ariaLabel={presentation?.text("canvas.candidate.overlapNames", "重なった要素の名前") ?? "重なった要素の名前"}
  >
    {popup.candidates.map((candidate) => (
      <div key={candidate.elementId} role="option">
        <strong>{candidate.name}</strong>
        <small>{candidate.kind}{candidate.ownerCaptions!==undefined?<>{" · "}<CanvasOwnerPath captions={candidate.ownerCaptions}/></>
          :candidate.ownerPath?` · ${candidate.ownerPath}`:null}</small>
      </div>
    ))}
  </CanvasMeasuredPopup>
);
