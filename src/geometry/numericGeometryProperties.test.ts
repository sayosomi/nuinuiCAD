import { describe, expect, it } from "vitest";
import type { CadElement } from "../types/geometry";
import {
  NUMERIC_COMPUTED_GEOMETRY_PROPERTIES,
  NUMERIC_COMPUTED_GEOMETRY_PROPERTY_UNITS,
  numericGeometryPropertiesForStaticTarget,
  numericGeometryMeasurementPropertiesForStaticTarget,
  numericGeometryPropertySupportedByStaticTarget,
  numericGeometryPropertyUnitFor,
  numericGeometryStaticTargetForConstruction,
  numericGeometryStaticTargetForElementInDocument,
  numericGeometryStaticTargetForModuleInterface,
  sourceNumericGeometryPropertyForStaticTarget,
  sourceNumericGeometryPropertySelectors
} from "./numericGeometryProperties";

const commonPath = [
  "length",
  "startAngleDeg",
  "endAngleDeg",
  "startPoint.x",
  "startPoint.y",
  "endPoint.x",
  "endPoint.y"
];

describe("numeric geometry property contract", () => {
  it("classifies canonical properties by presentation unit and fails closed", () => {
    expect(NUMERIC_COMPUTED_GEOMETRY_PROPERTIES).toHaveLength(
      Object.keys(NUMERIC_COMPUTED_GEOMETRY_PROPERTY_UNITS).length
    );
    expect(numericGeometryPropertyUnitFor("length")).toBe("mm");
    expect(numericGeometryPropertyUnitFor("radius")).toBe("mm");
    expect(numericGeometryPropertyUnitFor("startHandleLength")).toBe("mm");
    expect(numericGeometryPropertyUnitFor("endHandleLength")).toBe("mm");
    for (const retired of ["startHandleAngleDeg", "endHandleAngleDeg"]) {
      expect(NUMERIC_COMPUTED_GEOMETRY_PROPERTIES).not.toContain(retired);
      expect(NUMERIC_COMPUTED_GEOMETRY_PROPERTY_UNITS).not.toHaveProperty(retired);
      expect(numericGeometryPropertyUnitFor(retired)).toBe("bare");
    }
    expect(numericGeometryPropertyUnitFor("intermediatePoints[4].incomingHandleAngleDeg")).toBe("°");
    expect(numericGeometryPropertyUnitFor("intermediatePoints[4].outgoingHandleAngleDeg")).toBe("°");
    expect(numericGeometryPropertyUnitFor("intermediatePoints[4].incomingHandleLength")).toBe("mm");
    expect(numericGeometryPropertyUnitFor("intermediatePoints[4].outgoingHandleLength")).toBe("mm");
    expect(numericGeometryPropertyUnitFor("widthMm")).toBe("mm");
    expect(numericGeometryPropertyUnitFor("heightMm")).toBe("mm");
    expect(numericGeometryPropertyUnitFor("fontSize")).toBe("mm");
    expect(numericGeometryPropertyUnitFor("startAngleDeg")).toBe("°");
    expect(numericGeometryPropertyUnitFor("sweepAngleDeg")).toBe("°");
    expect(numericGeometryPropertyUnitFor("angleDeg")).toBe("°");
    expect(numericGeometryPropertyUnitFor("naturalWidthPx")).toBe("px");
    expect(numericGeometryPropertyUnitFor("naturalHeightPx")).toBe("px");
    expect(numericGeometryPropertyUnitFor("sourceDpi")).toBe("dpi");
    expect(numericGeometryPropertyUnitFor("targetPixelsPerMm")).toBe("px/mm");
    expect(numericGeometryPropertyUnitFor("scale")).toBe("bare");
    expect(numericGeometryPropertyUnitFor("x")).toBe("bare");
    expect(numericGeometryPropertyUnitFor("startPoint.x")).toBe("bare");
    expect(numericGeometryPropertyUnitFor("intermediatePoints[4].y")).toBe("bare");
    expect(numericGeometryPropertyUnitFor("unknownProperty")).toBe("bare");
    expect(numericGeometryPropertyUnitFor("unknownPoint.x")).toBe("bare");
  });

  it("exposes exact target-aware public surfaces", () => {
    expect(numericGeometryPropertiesForStaticTarget(
      numericGeometryStaticTargetForConstruction("line", "segment")
    )).toEqual(commonPath);
    expect(numericGeometryPropertiesForStaticTarget(
      numericGeometryStaticTargetForConstruction("arc", "arc")
    )).toEqual([
      ...commonPath,
      "radius",
      "sweepAngleDeg",
      "startRadiusAngleDeg",
      "endRadiusAngleDeg",
      "centerPoint.x",
      "centerPoint.y"
    ]);
    expect(numericGeometryPropertiesForStaticTarget(
      numericGeometryStaticTargetForConstruction("curve", "bezier", {
        intermediatePointCount: 2
      })
    )).toEqual([
      ...commonPath,
      "startHandleLength",
      "endHandleLength",
      "intermediatePoints[1].x",
      "intermediatePoints[1].y",
      "intermediatePoints[1].incomingHandleAngleDeg",
      "intermediatePoints[1].incomingHandleLength",
      "intermediatePoints[1].outgoingHandleAngleDeg",
      "intermediatePoints[1].outgoingHandleLength",
      "intermediatePoints[2].x",
      "intermediatePoints[2].y",
      "intermediatePoints[2].incomingHandleAngleDeg",
      "intermediatePoints[2].incomingHandleLength",
      "intermediatePoints[2].outgoingHandleAngleDeg",
      "intermediatePoints[2].outgoingHandleLength"
    ]);
    expect(numericGeometryPropertiesForStaticTarget(
      numericGeometryStaticTargetForConstruction("line", "offset")
    )).toEqual(commonPath);
    expect(numericGeometryPropertiesForStaticTarget(
      numericGeometryStaticTargetForConstruction("line", "polyline")
    )).toEqual(commonPath);
    expect(numericGeometryPropertiesForStaticTarget(
      numericGeometryStaticTargetForModuleInterface("point")
    )).toEqual(["x", "y"]);
    expect(numericGeometryPropertiesForStaticTarget(
      numericGeometryStaticTargetForConstruction("image", "image")
    )).toEqual([
      "originPoint.x",
      "originPoint.y",
      "widthMm",
      "heightMm",
      "scale",
      "angleDeg",
      "naturalWidthPx",
      "naturalHeightPx",
      "sourceDpi",
      "targetPixelsPerMm"
    ]);
    expect(numericGeometryPropertiesForStaticTarget(
      numericGeometryStaticTargetForConstruction("text", "label")
    )).toEqual(["anchorPoint.x", "anchorPoint.y", "fontSize"]);
  });

  it("exposes only the common path surface for line and path materializations", () => {
    for (const category of ["line", "path"] as const) {
      const target = numericGeometryStaticTargetForConstruction(category, "from");
      expect(numericGeometryPropertiesForStaticTarget(target)).toEqual(commonPath);
      for (const property of [
        "radius",
        "sweepAngleDeg",
        "startHandleLength",
        "intermediatePoints[1].x"
      ]) {
        expect(numericGeometryPropertySupportedByStaticTarget(target, property)).toBe(false);
      }
    }
    expect(numericGeometryPropertiesForStaticTarget(
      numericGeometryStaticTargetForConstruction("line", "segment")
    )).toEqual(commonPath);
  });

  it("maps fixed-output constructions and preserves proven split families", () => {
    expect(numericGeometryPropertiesForStaticTarget(
      numericGeometryStaticTargetForConstruction("line", "polar")
    )).toEqual(commonPath);
    expect(numericGeometryPropertiesForStaticTarget(
      numericGeometryStaticTargetForConstruction("line", "commonTangent")
    )).toEqual(commonPath);
    expect(numericGeometryPropertiesForStaticTarget(
      numericGeometryStaticTargetForConstruction("arc", "through")
    )).toEqual(expect.arrayContaining(["radius", "startRadiusAngleDeg"]));
    expect(numericGeometryPropertiesForStaticTarget(
      numericGeometryStaticTargetForConstruction("arc", "corner")
    )).toEqual(expect.arrayContaining(["centerPoint.x", "endRadiusAngleDeg"]));

    const arcTarget = numericGeometryStaticTargetForConstruction("arc", "arc");
    expect(numericGeometryPropertiesForStaticTarget(
      numericGeometryStaticTargetForConstruction("line", "split", { baseTarget: arcTarget })
    )).toEqual(numericGeometryPropertiesForStaticTarget(arcTarget));
    expect(numericGeometryPropertiesForStaticTarget(
      numericGeometryStaticTargetForConstruction("line", "split")
    )).toEqual(commonPath);
    expect(numericGeometryPropertiesForStaticTarget(
      numericGeometryStaticTargetForModuleInterface("path")
    )).toEqual(commonPath);
    expect(numericGeometryPropertySupportedByStaticTarget(
      numericGeometryStaticTargetForModuleInterface("path"),
      "radius"
    )).toBe(false);
  });

  it("proves a direct Bezier's intermediate indices and keeps split output broad without a source", () => {
    const bezier = {
      id: "bezier",
      name: "B",
      type: "bezierCurve",
      activity: "visible",
      startPoint: { mode: "coordinate", x: 0, y: 0 },
      startHandleAngleDeg: 0,
      startHandleLength: 1,
      intermediatePoints: [{
        id: "mid",
        point: { mode: "coordinate", x: 5, y: 5 },
        handleAngleDeg: 0,
        incomingHandleLength: 1,
        outgoingHandleLength: 1
      }],
      endPoint: { mode: "coordinate", x: 10, y: 0 },
      endHandleAngleDeg: 180,
      endHandleLength: 1
    } as CadElement;
    const split = {
      id: "split",
      name: "S",
      type: "splitLine",
      activity: "visible",
      baseLineId: "bezier",
      splitPoint: { mode: "coordinate", x: 5, y: 2 }
    } as CadElement;
    const target = numericGeometryStaticTargetForElementInDocument(bezier, [bezier, split]);
    expect(numericGeometryPropertySupportedByStaticTarget(target, "intermediatePoints[1].x")).toBe(true);
    expect(numericGeometryPropertySupportedByStaticTarget(target, "intermediatePoints[1].incomingHandleLength")).toBe(true);
    expect(numericGeometryPropertySupportedByStaticTarget(target, "intermediatePoints[2].outgoingHandleAngleDeg")).toBe(false);
    expect(numericGeometryPropertySupportedByStaticTarget(
      numericGeometryStaticTargetForElementInDocument(split, [bezier, split]),
      "intermediatePoints[1].x"
    )).toBe(false);
  });

  it("does not expose removed tangent keys as canonical properties", () => {
    expect(numericGeometryPropertySupportedByStaticTarget(
      numericGeometryStaticTargetForConstruction("line", "segment"),
      "startTangentAngleDeg"
    )).toBe(false);
    expect(numericGeometryPropertySupportedByStaticTarget(
      numericGeometryStaticTargetForConstruction("curve", "bezier"),
      "endTangentAngleDeg"
    )).toBe(false);
  });

  it("includes only dynamic intermediate handle measurements in the canonical measurement surface", () => {
    const target = numericGeometryStaticTargetForConstruction("curve", "bezier", {
      intermediatePointCount: 1
    });
    expect(numericGeometryMeasurementPropertiesForStaticTarget(target)).toEqual([
      "length",
      "startAngleDeg",
      "endAngleDeg",
      "startHandleLength",
      "endHandleLength",
      "intermediatePoints[1].incomingHandleAngleDeg",
      "intermediatePoints[1].incomingHandleLength",
      "intermediatePoints[1].outgoingHandleAngleDeg",
      "intermediatePoints[1].outgoingHandleLength"
    ]);
  });
});

describe("#2320 authored numeric geometry access", () => {
  it("lowers the approved endpoint spelling without changing any internal property key", () => {
    const line = numericGeometryStaticTargetForConstruction("line", "segment");
    const point = numericGeometryStaticTargetForModuleInterface("point");
    expect(sourceNumericGeometryPropertyForStaticTarget(line, ["start", "x"])).toBe("startPoint.x");
    expect(sourceNumericGeometryPropertyForStaticTarget(line, ["end", "y"])).toBe("endPoint.y");
    expect(sourceNumericGeometryPropertyForStaticTarget(line, ["length"])).toBe("length");
    expect(sourceNumericGeometryPropertyForStaticTarget(point, ["x"])).toBe("x");
    expect(sourceNumericGeometryPropertyForStaticTarget(point, ["length"])).toBeNull();
    for (const path of [["startPoint", "x"], ["endPoint", "y"], ["start.x"], ["start"], ["start", "x", "y"]]) {
      expect(sourceNumericGeometryPropertyForStaticTarget(line, path)).toBeNull();
    }
    expect(sourceNumericGeometryPropertySelectors("startPoint.y")).toEqual(["start", "y"]);
    expect(sourceNumericGeometryPropertySelectors("endPoint.x")).toEqual(["end", "x"]);
  });

  it("preserves the concrete catalog and its one-based, bounded Bezier indices", () => {
    const arc = numericGeometryStaticTargetForConstruction("arc", "center");
    const bezier = numericGeometryStaticTargetForConstruction("curve", "bezier", { intermediatePointCount: 2 });
    const abstractPath = numericGeometryStaticTargetForModuleInterface("path");
    expect(sourceNumericGeometryPropertyForStaticTarget(arc, ["centerPoint", "x"])).toBe("centerPoint.x");
    expect(sourceNumericGeometryPropertyForStaticTarget(abstractPath, ["centerPoint", "x"])).toBeNull();
    expect(sourceNumericGeometryPropertyForStaticTarget(bezier, ["intermediatePoints", 1, "x"])).toBe("intermediatePoints[1].x");
    expect(sourceNumericGeometryPropertyForStaticTarget(bezier, ["intermediatePoints", 2, "incomingHandleLength"])).toBe("intermediatePoints[2].incomingHandleLength");
    for (const index of [0, -1, 3, 1.5, "1", NaN]) {
      expect(sourceNumericGeometryPropertyForStaticTarget(bezier, ["intermediatePoints", index, "x"])).toBeNull();
    }
    expect(sourceNumericGeometryPropertySelectors("intermediatePoints[2].y")).toEqual(["intermediatePoints", 2, "y"]);
    expect(sourceNumericGeometryPropertyForStaticTarget(null, ["length"])).toBeNull();
  });
});
