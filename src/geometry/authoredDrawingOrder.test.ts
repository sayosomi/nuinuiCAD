import { expect, it } from "vitest";
import { authoredDrawingOrderById, compareAuthoredDrawingOrder } from "./authoredDrawingOrder";

it("orders nested authored occurrences in their parent iteration, not in producer order", () => {
  const elements = ["Before", "Outer", "First", "Inner", "Inside", "Last", "After"].map(id => ({ id }));
  const rows = [1, 0].flatMap(outer => {
    const path = [{ templateForGroupId: "Outer", iterationIndex: outer }];
    return [
      { generatedElementId: `Last${outer}`, templateElementId: "Last", occurrencePath: path },
      ...[1, 0].map(inner => ({
        generatedElementId: `Inside${outer}${inner}`, templateElementId: "Inside",
        occurrencePath: [...path, { templateForGroupId: "Inner", iterationIndex: inner }]
      })),
      { generatedElementId: `First${outer}`, templateElementId: "First", occurrencePath: path }
    ];
  });
  const keys = authoredDrawingOrderById(elements, rows);
  const observed = ["After", ...rows.map(row => row.generatedElementId), "Before"]
    .sort((a, b) => compareAuthoredDrawingOrder(keys.get(a)!, keys.get(b)!));
  expect(observed).toEqual([
    "Before", "First0", "Inside00", "Inside01", "Last0", "First1", "Inside10", "Inside11", "Last1", "After"
  ]);
});
