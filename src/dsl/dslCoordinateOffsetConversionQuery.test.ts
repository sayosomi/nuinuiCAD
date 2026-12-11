import { describe, expect, it } from "vitest";
import { planCoordinateOffsetConversion } from "@nuinuicad/nui-language";
import { compileFreshCanonicalText } from "@nuinuicad/nui-language/document";
import { evaluateElements } from "../geometry/evaluate";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { coordinatePointConversionTargetEligibility } from "../commands/coordinatePointConversion";

const fixture = [
  "nui 1",
  "const height: number = 8",
  "point Base = coordinate(x: 10, y: 20)",
  "point Target = coordinate(",
  "  x: Base.x - 10.109516952144695, // x preserved",
  "  y: Base.y + height / 2,",
  ")",
  "point Use = offset(from: Target, dx: 1, dy: 0)",
  ""
].join("\n");

const at = (raw: string, direction: "to-offset" | "to-coordinate") => {
  const result = compileFreshCanonicalText(raw);
  if (result.status === "fatal") throw Error(JSON.stringify(result.diagnostics));
  const compiled = result.doc;
  const source = { normalizedSource: raw, sourceRevision: compiled.spans.sourceMap.sourceRevision };
  const caret = raw.indexOf("point Target") + "point ".length;
  return planCoordinateOffsetConversion(source, compiled, caret, caret, direction);
};

describe("symbolic coordinate / offset conversion", () => {
  it("characterizes the existing absolute-only path at the exact authored relative point", () => {
    const result = compileFreshCanonicalText(fixture);
    if (result.status === "fatal") throw Error(JSON.stringify(result.diagnostics));
    const target = result.doc.document.elements.find(e => e.name === "Target")!;
    const evaluation = evaluateElements(result.doc.document.elements, buildEvaluationOptions({ compiledDocument: result.doc, evaluationLimitIndex: undefined }));
    expect(evaluation.computedGeometry.get(target.id)).toMatchObject({ x: -0.10951695214469481, y: 24 });
    expect(coordinatePointConversionTargetEligibility({ document: result, evaluation }, target.id).eligible).toBe(false);
    expect(at(fixture.replace("Base.x - 10.109516952144695", "3").replace("Base.y + height / 2", "4"), "to-offset").status)
      .toBe("not-relative-coordinate");
  });

  it("preserves precision, authored comments, and live scalar and point references in both directions", () => {
    const one = at(fixture, "to-offset");
    expect(one.status).toBe("planned");
    if (one.status !== "planned") return;
    const next = one.plan.candidate.spans.sourceMap.source;
    expect(next).toContain("  from: Base,\n  dx: -10.109516952144695, // x preserved\n  dy: height / 2,");
    expect(next).toContain("point Use = offset(from: Target, dx: 1, dy: 0)");
    const two = at(next, "to-coordinate");
    expect(two.status).toBe("planned");
    if (two.status !== "planned") return;
    expect(two.plan.candidate.spans.sourceMap.source).toContain("x: Base.x - 10.109516952144695, // x preserved");
    expect(two.plan.candidate.spans.sourceMap.source).toContain("y: Base.y + height / 2,");
  });

  it("resolves differently spelled axes and preserves a dependent expression's parentheses", () => {
    const raw = fixture.replace("Base.x - 10.109516952144695", "::Base.x - (height + 2)");
    const result = at(raw, "to-offset");
    expect(result.status).toBe("planned");
    if (result.status === "planned") {
      expect(result.plan.candidate.spans.sourceMap.source).toContain("from: ::Base,");
      expect(result.plan.candidate.spans.sourceMap.source).toContain("dx: -(height + 2)");
    }
  });

  it("rejects a construction-input consumer rather than changing its meaning", () => {
    expect(at(fixture + "const Inspect: number = Target.input.x\n", "to-offset").status).toBe("rejected");
  });

  it("does not delegate a mismatched relative expression to the numeric fallback", () => {
    const others = fixture.replace("point Target", "point Other = coordinate(x: 10, y: 20)\npoint Target")
      .replace("Base.y +", "Other.y +");
    expect(at(others, "to-offset").status).toBe("rejected");
  });
});
