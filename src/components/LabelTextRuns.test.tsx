import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LabelTextRuns } from "./LabelTextRuns";

describe("LabelTextRuns", () => {
  it("uses explicit grapheme starts, absolute baselines, whitespace, and empty lines", () => {
    const markup = renderToStaticMarkup(
      <LabelTextRuns text={"A  日本\n\nB "} fontSize={4} x={10} y={20} anchor="top-left" />
    );
    expect(markup).toContain('xml:space="preserve"');
    expect(markup).toContain('x="10" y="23.2" textLength="2.48"');
    expect(markup).toContain('x="12.48" y="23.2" textLength="2.48"');
    expect(markup).toContain('x="14.96" y="23.2" textLength="2.48"');
    expect(markup).toContain('x="17.44" y="23.2" textLength="4"');
    expect(markup).toContain('x="21.44" y="23.2" textLength="4"');
    expect(markup).toContain('x="10" y="28"');
    expect(markup).toContain('x="10" y="32.8" textLength="2.48"');
    expect(markup).toContain('x="12.48" y="32.8" textLength="2.48"');
    const document = new DOMParser().parseFromString(markup, "image/svg+xml");
    const runs = [...document.querySelectorAll("tspan")];
    const baselines = [...new Set(runs.map((run) => run.getAttribute("y")))];
    expect(baselines.map((baseline) => runs.filter((run) => run.getAttribute("y") === baseline)
      .map((run) => run.textContent).join(""))).toEqual(["A  日本", "", "B "]);
  });
});
