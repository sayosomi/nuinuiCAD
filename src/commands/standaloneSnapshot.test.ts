import { describe, expect, it } from "vitest";
import { generateStandaloneSnapshot, type SnapshotShape } from "./standaloneSnapshot";

const point = (id: string, name: string, ownerPath: string[], x = 0): SnapshotShape => ({
  id, name, ownerPath, geometry: { kind: "point", elementId: id, name, x, y: 0 }
});

describe("standalone snapshot name allocation", () => {
  it("reserves authored singleton names before allocating duplicate and anonymous names", () => {
    const shapes = [
      point("0", "A", ["Left"], 1), point("1", "A", ["Right"], 2),
      point("2", "Left_A", [], 3), point("3", "point", [], 4),
      point("4", "", [], 5), point("5", "A", [], 6),
      point("6", "A", [], 7), point("7", "日本語", ["X"], 8),
      point("8", "A", ["Left", "Sleeve"], 9), point("9", "B", ["Left"], 10)
    ];
    const snapshot = generateStandaloneSnapshot(shapes);
    expect(snapshot.status).toBe("generated");
    expect(generateStandaloneSnapshot(shapes.slice().reverse())).toEqual(snapshot);
    if (snapshot.status !== "generated") throw new Error("generation failed");
    expect(snapshot.sourceText.match(/^point [^ ]+/gm)).toEqual([
      "point Left_A_2", "point Right_A", "point Left_A", "point point", "point point_2",
      "point A", "point A_2", "point 日本語", "point Left_Sleeve_A", "point B"
    ]);
  });

  it("keeps role-legal keywords that are drawable names and safely suffixes contextual clauses",()=>{
    const shapes=[point("0","in",[]),point("1","in_2",[]),point("2","as",[]),point("3","in",["Side"])];
    const generated=generateStandaloneSnapshot(shapes);
    if(generated.status!=="generated")throw Error("snapshot rejected");
    expect(generated.sourceText.match(/^point [^ ]+/gm)).toEqual(["point in_3","point in_2","point as","point Side_in"]);
    expect(generateStandaloneSnapshot([...shapes].reverse())).toEqual(generated);
  });
  it("rejects empty, repeated identities and nonfinite values atomically", () => {
    const valid = point("A", "A", []);
    expect(generateStandaloneSnapshot([])).toMatchObject({ status: "rejected" });
    expect(generateStandaloneSnapshot([valid, valid])).toMatchObject({ status: "rejected" });
    expect(generateStandaloneSnapshot([valid, point("B", "B", [], Infinity)])).toEqual({ status: "rejected", targetId: "B" });
  });
});
