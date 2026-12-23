import { describe, expect, it } from "vitest";
import { compileDslDocument } from "@nuinuicad/nui-language";
import {
  insertionAnchorForCommandLineCreation,
  resolveCommandLineInsertionAnchor
} from "./commandLineInsertionAnchor";

describe("command-line insertion anchors", () => {
  it("resolves a conditional group's anchor after its complete then/else structure", () => {
    const compiled = compileDslDocument([
      "nui 1",
      "if (true) {",
      "  point A = coordinate(x: 0, y: 0)",
      "} else {",
      "  for i in range(min: 0, max: 1, step: 1) {",
      "    point B = coordinate(x: 1, y: 1)",
      "  }",
      "}",
      "point C = coordinate(x: 2, y: 2)"
    ].join("\n"));
    const elements = compiled.document!.elements;
    const group = elements.find((element) => element.type === "conditionalGroup")!;

    expect(resolveCommandLineInsertionAnchor(
      insertionAnchorForCommandLineCreation(group.id),
      elements
    )).toEqual({
      insertionIndex: elements.findIndex((element) => element.name === "C")
    });
  });

  it("keeps a child anchor in its structural parent without consulting fold state", () => {
    const compiled = compileDslDocument([
      "nui 1",
      "if (true) {",
      "  for i in range(min: 0, max: 1, step: 1) {",
      "    point A = coordinate(x: 0, y: 0)",
      "  }",
      "}",
      "point B = coordinate(x: 1, y: 1)"
    ].join("\n"));
    const elements = compiled.document!.elements;
    const inner = elements.find((element) => element.type === "forGroup")!;
    const point = elements.find((element) => element.name === "A")!;

    expect(resolveCommandLineInsertionAnchor(
      insertionAnchorForCommandLineCreation(point.id),
      elements
    )).toEqual({
      insertionIndex: elements.findIndex((element) => element.type === "forGroup") + 2,
      parentGroupId: inner.id
    });
    expect(resolveCommandLineInsertionAnchor(
      insertionAnchorForCommandLineCreation(inner.id),
      elements
    )).toEqual({
      insertionIndex: elements.findIndex((element) => element.name === "B"),
      parentGroupId: elements.find((element) => element.type === "conditionalGroup")!.id,
      conditionalBranch: "then"
    });
  });
});
