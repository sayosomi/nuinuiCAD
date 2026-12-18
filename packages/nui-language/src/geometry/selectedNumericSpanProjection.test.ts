import { expect, it } from "vitest";
import { createSelectedNumericSpanProjection } from "./selectedNumericSpanProjection";

it("projects exact boundaries both ways over adjacent changed tokens and blocks UTF-16 interiors", () => {
  const mapping = createSelectedNumericSpanProjection("AB + 🧵", "aaaaXYZ + 🧵", [
    { start: 1, end: 2, replacementLength: 3 },
    { start: 0, end: 1, replacementLength: 4 }
  ])!;
  expect(mapping.project({ start: 0, end: 2 })).toEqual({ start: 0, end: 7 });
  expect(mapping.reverseProject({ start: 4, end: 7 })).toEqual({ start: 1, end: 2 });
  expect(mapping.reverseProject({ start: 1, end: 7 })).toBeNull();
  expect(mapping.reverseProject({ start: 7, end: 11 })).toBeNull();
  expect(mapping.project({ start: 2, end: 6 })).toBeNull();
});

it("rejects intersecting edits and changed text outside actual replacements", () => {
  expect(createSelectedNumericSpanProjection("AA + B", "XYZ - B", [
    { start: 0, end: 2, replacementLength: 3 }
  ])).toBeNull();
  expect(createSelectedNumericSpanProjection("AA + B", "XYZ + B", [
    { start: 0, end: 2, replacementLength: 3 },
    { start: 1, end: 2, replacementLength: 1 }
  ])).toBeNull();
});
