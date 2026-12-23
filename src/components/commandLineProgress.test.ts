import { describe, expect, it } from "vitest";
import { compileDslDocument } from "@nuinuicad/nui-language";
import { referenceAnchor } from "../model/pointAnchors";
import { canvasIdentityOwnerPathsFor } from "../model/referencePickPresentationPath";
import { pointAnchorName } from "./commandLineProgress";

describe("pointAnchorName", () => {
  it("#2212 labels live named, qualified, derived and missing anchors independently of the wizard", () => {
    const source = [
      "nui 1",
      "point Root = coordinate(x: 0, y: 0)",
      "namespace Outer {",
      "  point Nested = coordinate(x: 1, y: 2)",
      "  line Edge = segment(start: Nested, end: (3, 4))",
      "}"
    ].join("\n");
    const compiled=compileDslDocument(source);
    const elements=compiled.document!.elements,diagnostics=compiled.diagnostics;
    const owners=canvasIdentityOwnerPathsFor(compiled);
    expect(diagnostics).toEqual([]);
    const root = elements.find(element => element.name === "Root")!;
    const nested = elements.find(element => element.name === "Nested")!;
    const edge = elements.find(element => element.name === "Edge")!;
    expect(pointAnchorName(referenceAnchor(root.id), elements)).toBe("Root");
    expect(pointAnchorName(referenceAnchor(nested.id), elements, owners)).toBe("Outer::Nested");
    expect(pointAnchorName({ mode: "derived", elementId: edge.id, pointKey: "end" }, elements, owners)).toBe("Outer::Edge.終点");
    expect(pointAnchorName(referenceAnchor("missing-point"), elements)).toBe("missing-point");
  });

  it("#2212 formats source-owned geometry values and numeric coordinate expressions", () => {
    expect(pointAnchorName({
      mode: "geometryValue", occurrence: { sourceStatementId: "source-point", instancePath: [] }
    }, [])).toBe("geometry value");
    expect(pointAnchorName({
      mode: "coordinate", x: { kind: "expression", expression: "rise / 2" }, y: -5
    }, [])).toBe("(rise / 2, -5)");
  });
});
