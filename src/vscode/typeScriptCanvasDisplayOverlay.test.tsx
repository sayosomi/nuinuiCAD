import { render } from "@testing-library/react";
import { describe,it,expect } from "vitest";
import { TypeScriptCanvasDisplayOverlay } from "./typeScriptCanvasDisplayOverlay";
import { DEFAULT_CANVAS_DISPLAY } from "../state/canvasDisplayDefaults";
import { LEGACY_CANVAS_THEME } from "../components/canvasTheme";

const size={width:100,height:100};
const paths=[{id:"line",name:"line",points:[{x:0,y:0},{x:70,y:0}]}];
const points=[{id:"base",name:"base",screen:{x:0,y:0}},{id:"tip",name:"tip",screen:{x:70,y:0}}];
describe("TypeScript Canvas display overlays",()=>{
  it("uses the existing identity offset and orders the primary label last",()=>{
    const view=render(<TypeScriptCanvasDisplayOverlay size={size} theme={LEGACY_CANVAS_THEME}
      display={{...DEFAULT_CANVAS_DISPLAY,showCanvasGeometryNames:true,showCanvasPoints:false}} paths={paths} points={points} selected="base"/>);
    const labels=[...view.container.querySelectorAll("[data-element-identity]")];
    expect(labels.map(label=>label.textContent)).toEqual(["line","tip","base"]);
    expect(labels[0]).toHaveAttribute("x","43");
    expect(labels[2]).toHaveClass("overlay-element-identity-primary-selected");
  });
  it("hides persistent names independently and uses actual ordered path arrows",()=>{
    const view=render(<TypeScriptCanvasDisplayOverlay size={size} theme={LEGACY_CANVAS_THEME}
      display={{...DEFAULT_CANVAS_DISPLAY,showCanvasPointNames:false,showCanvasGeometryNames:false,showCanvasDirectionArrows:true}}
      paths={paths} points={points} selected={null}/>);
    expect(view.container.querySelectorAll("[data-element-identity]")).toHaveLength(0);
    expect(view.container.querySelector("[data-canvas-direction-arrow='line']")).toBeInTheDocument();
    expect(view.container.querySelector("[data-canvas-direction-arrow='line']")).toHaveAttribute("fill",LEGACY_CANVAS_THEME.accent);
    const forward=view.container.querySelector("[data-canvas-direction-arrow='line']")!.getAttribute("points");
    view.rerender(<TypeScriptCanvasDisplayOverlay size={size} theme={LEGACY_CANVAS_THEME}
      display={{...DEFAULT_CANVAS_DISPLAY,showCanvasDirectionArrows:true}}
      paths={[{...paths[0]!,points:[...paths[0]!.points].reverse()}]} points={points} selected={null}/>);
    expect(view.container.querySelector("[data-canvas-direction-arrow='line']")).not.toHaveAttribute("points",forward);
  });
});
