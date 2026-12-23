import { describe, expect, it } from "vitest";
import type { CadElement } from "../types/geometry";
import {
  groupStateByElementId,
  initialGroupFoldForLoadedDocument,
  isGroupElement,
  isContainerElement,
  visibleOutlineElements, runtimeAncestors, runtimeDescendantIds, descendantIdsForGroup
} from "@nuinuicad/nui-language";

const hierarchy = (outerActivity: CadElement["activity"] = "visible"): CadElement[] => [
  { id: "outer", name: "outer", type: "group", activity: outerActivity },
  {
    id: "module",
    name: "module",
    type: "moduleInstance",
    activity: "visible",
    parentGroupId: "outer"
  },
  {
    id: "child",
    name: "child",
    type: "freePoint",
    activity: "visible",
    parentGroupId: "module",
    x: 0,
    y: 0
  }
];

describe("generic container hierarchy", () => {
  it("walks group -> moduleInstance -> child ancestry without changing group-only classification", () => {
    const elements = hierarchy();
    const states = groupStateByElementId(elements);

    expect(isContainerElement(elements[1])).toBe(true);
    expect(isGroupElement(elements[1])).toBe(false);
    expect(states.get("child")).toMatchObject({
      depth: 2,
      ancestorGroupIds: ["outer", "module"]
    });
  });

  it("carries outer fold and activity state across a moduleInstance", () => {
    const elements = hierarchy("hidden");
    const fold = new Map([["outer", { expanded: false }]]);
    const states = groupStateByElementId(elements, fold);

    expect(states.get("child")).toMatchObject({
      hiddenByGroupId: "outer",
      isCollapsedByGroup: true
    });
    expect(visibleOutlineElements(elements, fold).map((element) => element.id)).toEqual(["outer"]);
  });

  it("does not seed moduleInstance in the group-only initial fold map", () => {
    const fold = initialGroupFoldForLoadedDocument(hierarchy());
    expect(fold.has("outer")).toBe(true);
    expect(fold.has("module")).toBe(false);
  });
});

describe("shared runtime containment facts", () => {
  it("separates ordered structural membership from gates and from container kind", () => {
    const elements: CadElement[] = [
      { id: "leaf", name: "P", type: "freePoint", activity: "visible", parentGroupId: "g4", x: 2, y: 3 },
      { id: "g1", name: "G1", type: "group", activity: "hidden" },
      { id: "g2", name: "G2", type: "group", activity: "disabled", parentGroupId: "g1" },
      { id: "module", name: "M", type: "moduleInstance", activity: "visible", parentGroupId: "g2" },
      { id: "g4", name: "G4", type: "group", activity: "visible", parentGroupId: "module" },
      { id: "outside", name: "P", type: "freePoint", activity: "visible", x: 8, y: 9 },
    ];
    const byId = new Map(elements.map(element => [element.id, element]));
    expect(runtimeAncestors(byId, elements[0]!).map(element => element.id)).toEqual(["g4", "module", "g2", "g1"]);
    expect(runtimeDescendantIds(elements, "g1")).toEqual(["leaf", "g2", "module", "g4"]);
    expect(descendantIdsForGroup(elements, "g1")).toEqual(["leaf", "g2", "module", "g4"]);
    expect(groupStateByElementId(elements).get("leaf")).toMatchObject({
      depth: 4, hiddenByGroupId: "g1", disabledByGroupId: "g2"
    });
    expect(runtimeDescendantIds(elements, "leaf")).toEqual([]);
  });
  it("does not mistake a repeated identifier for a new occurrence when a malformed parent edge cycles", () => {
    const elements = [{ id: "a", parentGroupId: "b" }, { id: "b", parentGroupId: "a" }];
    expect(runtimeAncestors(new Map(elements.map(element => [element.id, element])), elements[0]!).map(element => element.id)).toEqual(["b"]);
    expect(runtimeDescendantIds(elements, "a")).toEqual(["b"]);
  });
});
