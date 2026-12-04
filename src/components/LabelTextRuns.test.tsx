import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LabelTextRuns } from "./LabelTextRuns";

describe("LabelTextRuns", () => {
  it.each([
    ["top-left", [23.2, 28, 32.8]], ["first-baseline", [20, 24.8, 29.6]]
  ] as const)("draws intact text lines from %s with preserved whitespace and no forced glyph widths", (anchor, baselines) => {
    const markup = renderToStaticMarkup(
      <LabelTextRuns text={"A  日本\r\n\rB "} fontSize={4} x={10} y={20} anchor={anchor} />
    );
    expect(markup).toContain('xml:space="preserve"');
    const document = new DOMParser().parseFromString(markup, "image/svg+xml");
    const runs = [...document.querySelectorAll("tspan")];
    expect(runs.map(run => run.textContent)).toEqual(["A  日本", "", "B "]);
    expect(runs.map(run => Number(run.getAttribute("x")))).toEqual([10, 10, 10]);
    expect(runs.map(run => Number(run.getAttribute("y")))).toEqual(baselines);
    expect(document.querySelector("[textLength], [lengthAdjust]")).toBeNull();
  });
});
