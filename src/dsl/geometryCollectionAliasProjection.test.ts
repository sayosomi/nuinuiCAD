import { expect, it } from "vitest";
import { projectGeometryCollectionAliases } from "../../packages/nui-language/src/dsl/geometryCollectionAliasProjection";
import type { GeometryInputCollectionNode } from "../../packages/nui-language/src/model/cadDocumentTypes";

it("projects only proven geometry aliases in any order, without replacing canonical nodes", () => {
  const canonical: GeometryInputCollectionNode = { kind: "leaf", targets: [] };
  const preserved: GeometryInputCollectionNode = { kind: "none" };
  const nodes = new Map<string, GeometryInputCollectionNode>([["root", canonical], ["existing", preserved]]);
  projectGeometryCollectionAliases(nodes, [
    { valueId: "downstream", kind: "alias", targetValueId: "first" },
    { valueId: "first", kind: "alias", targetValueId: "root" },
    { valueId: "existing", kind: "alias", targetValueId: "root" },
    { valueId: "cycleA", kind: "alias", targetValueId: "cycleB" },
    { valueId: "cycleB", kind: "alias", targetValueId: "cycleA" },
    { valueId: "numeric", kind: "literal", members: [] },
    { valueId: "notGeometry", kind: "alias", targetValueId: "numeric" },
    { valueId: "ambiguous", kind: "alias", targetValueId: "root" },
    { valueId: "ambiguous", kind: "alias", targetValueId: "existing" }
  ]);
  expect(nodes.get("first")).toBe(canonical);
  expect(nodes.get("downstream")).toBe(canonical);
  expect(nodes.get("existing")).toBe(preserved);
  expect([...nodes.keys()].sort()).toEqual(["downstream", "existing", "first", "root"]);
});
