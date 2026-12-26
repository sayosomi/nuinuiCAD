import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CanvasCandidateMenus } from "./CanvasCandidateMenus";
import { webviewCanvasPresentationFor } from "../vscode/webviewCanvasPresentation";
import type { ComponentProps } from "react";
import type { CadElement } from "../types/geometry";
import type { VscodeWebviewPresentation } from "../vscode/webviewPresentation";

const japanesePresentation: VscodeWebviewPresentation = {
  locale: "ja",
  strings: {
    "canvas.candidate.point": "点選択候補"
  },
  diagnosticTemplates: {}
};

describe("Canvas Webview presentation", () => {
  it("localizes candidate accessibility copy while preserving authored candidate names", () => {
    render(
      <CanvasCandidateMenus
        measurementCandidateMenu={null}
        pointPickCandidateMenu={{
          screen: { x: 10, y: 20 },
          candidates: [{
            anchor: { mode: "coordinate", x: 1, y: 2 },
            label: "AuthoredPoint",
            screen: { x: 10, y: 20 }
          }]
        }}
        linePickCandidateMenu={null}
        overlapCandidateSession={null}
        hoverIdentityCandidatePopup={null}
        viewportSize={{ width: 400, height: 300 }}
        onApplyMeasurementCandidate={vi.fn()}
        onApplyPointPickCandidate={vi.fn()}
        onApplyLinePickCandidate={vi.fn()}
        onActivateOverlapCandidate={vi.fn()}
        onFocusCanvas={vi.fn()}
        presentation={webviewCanvasPresentationFor(japanesePresentation)}
      />
    );

    expect(screen.getByRole("menu", { name: "点選択候補" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "AuthoredPoint" })).toBeInTheDocument();
  });
});

describe("#1834 ordinary overlap group paths", () => {
  const pathSelector = ".canvas-overlap-candidate-menu__group-path";
  const group = (id: string, name: string, parentGroupId?: string): CadElement =>
    ({ id, name, parentGroupId, type: "group", activity: "visible" });
  const point = (id: string, parentGroupId?: string, name = "top"): CadElement =>
    ({ id, name, parentGroupId, type: "freePoint", activity: "visible", x: 0, y: 0 });
  const instance = (id: string, name: string, parentGroupId?: string): CadElement =>
    ({ id, name, parentGroupId, type: "moduleInstance", activity: "visible" });

  const menuProps = (
    elements: CadElement[],
    rows: Array<{ id: string; name?: string | null; kind?: "point" | "line" }>
  ): ComponentProps<typeof CanvasCandidateMenus> => ({
    measurementCandidateMenu: null,
    pointPickCandidateMenu: null,
    linePickCandidateMenu: null,
    hoverIdentityCandidatePopup: null,
    overlapElements: elements,
    overlapCandidateSession: {
      anchor: { x: 165, y: 105 },
      candidates: rows.map(({ id, name, kind }) => ({
        elementId: id,
        name: name === undefined ? "top" : name,
        kind: kind ?? "point",
        representativeScreen: { x: 165, y: 105 }
      })),
      activeIndex: 1,
      selectionMode: "replace",
      selectionBefore: { selectedElementId: null, selectedElementIds: [], selectionAnchorElementId: null }
    },
    viewportSize: { width: 180, height: 120 },
    onApplyMeasurementCandidate: vi.fn(),
    onApplyPointPickCandidate: vi.fn(),
    onApplyLinePickCandidate: vi.fn(),
    onActivateOverlapCandidate: vi.fn(),
    onFocusCanvas: vi.fn()
  });

  it("projects root, nested group, and materialized instance ancestry without guessing unknown paths", () => {
    const elements: CadElement[] = [
      group("face", "face"), group("bang", "bang", "face"),
      instance("inst-1", "First", "face"), instance("inst-2", "Second", "face"),
      group("panel-1", "Panel", "inst-1"), group("panel-2", "Panel", "inst-2"),
      group("orphan", "unverified", "missing-parent"),
      group("cycle-a", "cycleA", "cycle-b"), group("cycle-b", "cycleB", "cycle-a"),
      group("anonymous-group", "", "face"),
      point("root"), point("nested", "bang"), point("in-first", "panel-1"),
      point("in-second", "panel-2"), point("unnamed", "bang", ""),
      point("unknown-ancestor", "orphan"), point("cyclic", "cycle-a"),
      point("anonymous-ancestor", "anonymous-group"),
      {
        id: "line", name: "top", parentGroupId: "face", type: "line", activity: "visible",
        startPoint: { mode: "coordinate", x: 0, y: 0 }, endPoint: { mode: "coordinate", x: 1, y: 1 }
      }
    ];
    const props = menuProps(elements, [
      { id: "root" }, { id: "nested" }, { id: "in-first" }, { id: "in-second" },
      { id: "line", kind: "line" }, { id: "unnamed", name: null }, { id: "unknown-ancestor" },
      { id: "cyclic" }, { id: "anonymous-ancestor" }, { id: "missing-element" }
    ]);
    render(<CanvasCandidateMenus {...props} />);

    const list = screen.getByRole("listbox");
    const options = within(list).getAllByRole("option");
    expect(options.map((option) => option.id)).toEqual([
      "root", "nested", "in-first", "in-second", "line", "unnamed", "unknown-ancestor",
      "cyclic", "anonymous-ancestor", "missing-element"
    ].map((id) => `canvas-overlap-candidate-${id}`));
    expect(options.map((option) => option.querySelector(pathSelector)?.textContent)).toEqual([
      "::", "face::bang", "face::First::Panel", "face::Second::Panel", "face", "face::bang",
      undefined, undefined, undefined, undefined
    ]);
    expect(options[4]).toHaveTextContent("line");
    expect(options[5]).toHaveTextContent("(unnamed)");
    expect(list).toHaveAttribute("aria-activedescendant", "canvas-overlap-candidate-nested");
    fireEvent.click(options[3]!);
    expect(props.onActivateOverlapCandidate).toHaveBeenCalledExactlyOnceWith(3,{elementId:"in-second",kind:"point",handle:null});
  });

  it("places only the ordinary overlap list above the drawing layer in its own viewport", () => {
    const leftViewport = document.createElement("div");
    leftViewport.className = "canvas-viewport";
    const drawingLayer = document.createElement("div");
    drawingLayer.className = "canvas-drawing-layer";
    const otherViewport = document.createElement("div");
    otherViewport.className = "canvas-viewport";
    const ribbon = document.createElement("div");
    ribbon.className = "command-ribbon-layer";
    leftViewport.append(drawingLayer, ribbon);
    document.body.append(leftViewport, otherViewport);
    const props = menuProps(
      [group("a", "A"), group("b", "B"), point("top-a", "a"), point("top-b", "b")],
      [{ id: "top-a" }, { id: "top-b" }]
    );
    const pointPickCandidateMenu = {
      screen: { x: 10, y: 20 },
      candidates: [{
        anchor: { mode: "coordinate" as const, x: 1, y: 2 },
        label: "Separate point candidate",
        screen: { x: 10, y: 20 }
      }]
    };
    const { rerender, unmount } = render(
      <CanvasCandidateMenus {...props} pointPickCandidateMenu={pointPickCandidateMenu} overlapPopupViewport={leftViewport} />,
      { container: drawingLayer }
    );
    try {
      const list = within(leftViewport).getByRole("listbox");
      expect(list.parentElement).toBe(leftViewport);
      expect(within(drawingLayer).queryByRole("listbox")).toBeNull();
      expect(within(otherViewport).queryByRole("listbox")).toBeNull();
      expect(within(drawingLayer).getByRole("menuitem", { name: "Separate point candidate" })).toBeInTheDocument();
      expect(ribbon.parentElement).toBe(leftViewport);
      const options = within(list).getAllByRole("option");
      expect(options.map(option => option.querySelector(pathSelector)?.textContent)).toEqual(["A", "B"]);
      expect(list).toHaveAttribute("aria-activedescendant", "canvas-overlap-candidate-top-b");
      fireEvent.pointerDown(options[0]!);
      fireEvent.click(options[0]!);
      expect(props.onFocusCanvas).toHaveBeenCalled();
      expect(props.onActivateOverlapCandidate).toHaveBeenCalledExactlyOnceWith(0,{elementId:"top-a",kind:"point",handle:null});

      rerender(<CanvasCandidateMenus {...props} overlapCandidateSession={null}
        pointPickCandidateMenu={pointPickCandidateMenu} overlapPopupViewport={leftViewport} />);
      expect(within(leftViewport).queryByRole("listbox")).toBeNull();
      expect(within(drawingLayer).getByRole("menuitem", { name: "Separate point candidate" })).toBeInTheDocument();
    } finally {
      unmount();
      leftViewport.remove();
      otherViewport.remove();
    }
  });

  it("#2951 emits the exact handle identity for same-owner overlap rows",()=>{
    const props=menuProps([group("outer","Outer"),point("other","outer")],[{id:"curve",kind:"line"},{id:"curve",kind:"line"},{id:"other"}]);
    const candidates=props.overlapCandidateSession!.candidates;
    const start={id:"curve:start",curveId:"curve",role:"start" as const,anchor:{x:0,y:0},control:{x:5,y:5}};
    const end={id:"curve:end",curveId:"curve",role:"end" as const,anchor:{x:10,y:10},control:{x:5,y:5}};
    props.overlapCandidateSession!.candidates=[
      {...candidates[0]!,kind:"bezierCurve",bezierHandle:start,ownerPath:"Outer"},
      {...candidates[1]!,kind:"bezierCurve",bezierHandle:end,ownerPath:"Outer"},
      candidates[2]!
    ];
    render(<CanvasCandidateMenus {...props}/>);
    const rows=within(screen.getByRole("listbox")).getAllByRole("option");
    expect(rows.map(row=>row.id)).toEqual(["canvas-overlap-candidate-curve:start","canvas-overlap-candidate-curve:end","canvas-overlap-candidate-other"]);
    fireEvent.click(rows[1]!);
    expect(props.onActivateOverlapCandidate).toHaveBeenCalledExactlyOnceWith(1,{
      elementId:"curve",kind:"bezierCurve",handle:{id:"curve:end",curveId:"curve",role:"end",intermediatePointId:null}
    });
  });

  it("remeasures a longer group path while preserving the active row", () => {
    const elements = [group("g", "short"), point("a", "g"), point("b")];
    const props = menuProps(elements, [{ id: "a" }, { id: "b" }]);
    const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const height = (this.querySelector(pathSelector)?.textContent?.length ?? 0) > 50 ? 96 : 50;
      return new DOMRect(0, 0, 150, height);
    });
    try {
      const { rerender } = render(<CanvasCandidateMenus {...props} />);
      const list = screen.getByRole("listbox");
      expect(list).toHaveStyle({ left: "8px", top: "43px" });
      const longName = "long_authored_group_".repeat(6);
      rerender(<CanvasCandidateMenus {...props} overlapElements={[group("g", longName), ...elements.slice(1)]} />);
      expect(list.querySelector(pathSelector)).toHaveTextContent(longName);
      expect(list).toHaveStyle({ left: "8px", top: "8px" });
      expect(list).toHaveAttribute("aria-activedescendant", "canvas-overlap-candidate-b");
    } finally {
      rect.mockRestore();
    }
  });
});
