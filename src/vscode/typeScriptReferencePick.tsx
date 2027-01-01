import { createPortal } from "react-dom";
import { CanvasModeStatus } from "../components/CanvasModeStatus";
import { CanvasOverlapCandidateMenu, CanvasPointCandidatePreview } from "../components/CanvasOverlapCandidateMenu";
import { referencePickFrame, referencePickPoint, referencePickStroke } from "../components/referencePickVisuals";
import type { ViewportSize } from "../geometry/viewport";
import { webviewCanvasChromePresentationFor, type VscodeWebviewPresentation } from "./webviewPresentation";
import type { PickChoice, PickMenu, PickShape } from "./typeScriptPickCandidates";

type Props = {
  target: string;
  kind: "point" | "path";
  presentation?: VscodeWebviewPresentation;
  viewport: HTMLElement;
  visibleTopInset: number;
  size: ViewportSize;
  shapes: readonly PickShape[];
  candidates?: ReadonlyMap<string, PickChoice[]>;
  staged?: PickChoice;
  cursor?: PickChoice;
  hover?: string;
  menu?: PickMenu;
  busy: boolean;
  focus: () => void;
  preview: (index: number) => void;
  stage: (choice: PickChoice) => void;
  confirm: () => void;
  cancel: () => void;
};

export function TypeScriptReferencePick({
  target, kind, presentation, viewport, visibleTopInset, size, shapes, candidates, staged, cursor, hover,
  menu, busy, focus, preview, stage, confirm, cancel
}: Props) {
  const { text } = webviewCanvasChromePresentationFor(presentation);
  const point = kind === "point";
  const highlighted = menu?.choices[menu.active];
  const candidate = highlighted ?? cursor ?? (hover ? candidates?.get(hover)?.[0] : undefined);
  const checking = text("canvas.referencePick.verifying", "Checking reference…");
  const instruction = busy ? checking : candidates?.size === 0
    ? text("canvas.referencePick.empty", "No accessible references")
    : cursor && !menu ? text("canvas.referencePick.stage", "Press Space to select the candidate")
    : point ? text("canvas.referencePick.clickPoint", "Select a point on the Canvas")
      : text("canvas.referencePick.clickPath", "Select a line on the Canvas");
  const draw = (shape: PickShape, i: number, previewOnly: boolean) => {
    if (!candidates?.has(shape.id) || (previewOnly && shape.id !== highlighted?.id)) return null;
    const draft = !previewOnly && staged?.id === shape.id;
    const over = previewOnly || (cursor?.id ?? hover) === shape.id;
    const key = (previewOnly ? "preview" : "candidate") + i;
    if ("point" in shape) return previewOnly
      ? <CanvasPointCandidatePreview key={key} candidateId={shape.id} screen={shape.point} />
      : <circle key={key} data-pick-id={shape.id} cx={shape.point.x} cy={shape.point.y}
          {...referencePickPoint(draft, over)} />;
    return <polyline key={key} data-pick-id={shape.id} points={shape.points} fill="none"
      data-reference-pick-menu-preview={previewOnly ? shape.id : undefined}
      {...referencePickStroke(draft, over)} />;
  };
  return <>
    <CanvasModeStatus model={{
      title: "PICK MODE", compactReferencePick: true, instruction,
      targetLabel: text("canvas.referencePick.selectTarget", "Select reference — {target}", { target }),
      currentCandidate: candidate?.expression, currentSelection: staged?.expression,
      candidateLabel: text("canvas.referencePick.candidateLabel", "Candidate"),
      selectionLabel: text("canvas.referencePick.selectionLabel", "Selected reference"),
      finishDisabled: !staged || busy || !!menu || !!cursor,
      finishLabel: text("canvas.referencePick.confirm", "Confirm"),
      finishHint: busy ? checking : text("canvas.referencePick.confirmHint", "Press Enter to confirm"),
      onFinish: confirm,
      actions: [{ label: text("canvas.referencePick.cancel", "Cancel"), onClick: cancel }]
    }} />
    {createPortal(<>
      <svg data-reference-pick-visuals="true" aria-hidden="true"
        viewBox={["0", "0", size.width, size.height].join(" ")}
        style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none" }}>
        {shapes.map((shape, i) => draw(shape, i, false))}
        {highlighted && shapes.map((shape, i) => draw(shape, i, true))}
      </svg>
      <div data-reference-pick-frame="true" aria-hidden="true" style={referencePickFrame} />
      {menu && <div data-reference-pick-ui="true">
        <CanvasOverlapCandidateMenu
          anchor={menu.anchor} activeIndex={menu.active} viewportSize={size} visibleTopInset={visibleTopInset}
          candidates={menu.choices.map(({ id, expression, option, name }) => ({
            id: id + "/" + option, name: expression, detail: name === expression ? "" : name
          }))}
          idPrefix="reference-pick-candidate" className="reference-pick-candidate-menu"
          referencePickAffordance
          ariaLabel={point ? text("canvas.referencePick.menu.pointCandidates", "Reference Pick point candidates")
            : text("canvas.referencePick.menu.geometryCandidates", "Reference Pick geometry candidates")}
          onFocusViewport={focus}
          onOptionPreview={(index, _input, active) => { if (active) preview(index); }}
          onActivate={index => stage(menu.choices[index]!)}
        />
      </div>}
    </>, viewport)}
  </>;
}
