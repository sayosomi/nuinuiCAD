import { describe, expect, it } from "vitest";
import type { CadElement } from "../types/geometry";
import {
  dslValueTypeForParameterDefinition,
  getParameterDefinitions,
  scalarTypeForParameterDefinition
} from "@nuinuicad/nui-language";

describe("parameterDefinitions", () => {
  it("does not expose generic parameters for a runtime-only moduleInstance", () => {
    const moduleInstance: CadElement = {
      id: "module",
      name: "module",
      type: "moduleInstance",
      activity: "visible"
    };

    expect(getParameterDefinitions(moduleInstance)).toEqual([
      { key: "name", label: "名前", kind: "text" },
      { key: "enabled", label: "有効", kind: "boolean" },
      { key: "visible", label: "表示", kind: "boolean" }
    ]);
  });

  it("derives scalar property types from the parameter schema", () => {
    const point: CadElement = {
      id: "point-a",
      name: "点A",
      type: "freePoint",
      activity: "visible",
      x: 10,
      y: 20
    };
    const definitions = getParameterDefinitions(point);
    expect(scalarTypeForParameterDefinition(definitions.find((definition) => definition.key === "x"))).toEqual({ kind: "number" });
    expect(scalarTypeForParameterDefinition({ key: "side", label: "側", kind: "choice", choiceOptions: ["right", "left"] })).toEqual({
      kind: "choice",
      options: ["right", "left"]
    });
  });

  it("projects the text anchor through the canonical optional value type", () => {
    const text: CadElement = {
      id: "text",
      name: "text",
      type: "text",
      activity: "visible",
      text: "label",
      anchor: null,
      fontSize: 3
    };
    const definitions = getParameterDefinitions(text);

    expect(dslValueTypeForParameterDefinition(definitions.find((definition) => definition.key === "anchor"))).toEqual({
      kind: "optional",
      valueType: { kind: "point" }
    });
    expect(dslValueTypeForParameterDefinition(definitions.find((definition) => definition.key === "fontSize"))).toEqual({
      kind: "number"
    });
  });

  it.each<[string, ReturnType<typeof scalarTypeForParameterDefinition>]>([
    ["name", { kind: "string" }],
    ["colorId", null]
  ])("maps %s according to its schema kind", (key, expected) => {
    const group: CadElement = {
      id: "group",
      name: "group",
      type: "group",
      activity: "visible",
    };
    expect(scalarTypeForParameterDefinition(getParameterDefinitions(group).find((definition) => definition.key === key))).toEqual(expected);
  });

  it("defines tangentOffset curveSide as the shared convex/concave choice", () => {
    const element: CadElement = {
      id: "offset",
      name: "接線オフセット",
      type: "lineTangentOffsetPoint",
      activity: "visible",
      baseLineId: "curve",
      basePoint: { mode: "coordinate", x: 0, y: 0 },
      tangentAngleDeg: 0,
      distance: 3
    };
    expect(getParameterDefinitions(element).find((definition) => definition.key === "curveSide")).toMatchObject({
      kind: "choice",
      choiceOptions: ["convex", "concave"]
    });
  });
});

describe("#2176 offset point anchor slots", () => {
  it.each(["offsetPoint", "polarOffsetPoint"] as const)("uses actual anchor mode for %s", (type) => {
    const direction = type === "offsetPoint"
      ? { type, dx: 1, dy: 2 } as const
      : { type, angleDeg: 0, distance: 2 } as const;
    const common = { ...direction, id: "p", name: "P", activity: "visible" as const };
    for (const [element, axes] of [
      [{ ...common, fromPoint: { mode: "coordinate", x: 5, y: 7 } }, ["fromPoint:x", "fromPoint:y"]],
      [{ ...common, fromPoint: { mode: "reference", pointId: "q" } }, []],
      [{ ...common, fromPoint: { mode: "derived", elementId: "line", pointKey: "start" } }, []],
      [{ ...common, fromPointId: "legacy-q" }, []],
    ] as const) {
      const defs = getParameterDefinitions(element);
      expect(defs.find(def => def.key === "fromPoint")).toMatchObject({ kind: "reference", allowCoordinate: false });
      expect(defs.filter(def => def.key.startsWith("fromPoint:")).map(def => def.key)).toEqual(axes);
      expect(defs.filter(def => def.key.startsWith("fromPoint:")).every(def => def.kind === "number")).toBe(true);
    }
  });
});
