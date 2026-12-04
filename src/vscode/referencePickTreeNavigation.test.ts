import { expect, it } from "vitest";
import { referencePickBrowseTree, visibleReferencePickBrowseRows } from "./referencePickCandidatePresentation";
import { navigateReferencePickTree } from "./referencePickTreeNavigation";

it("opens the branch without activating a leaf, wraps visible rows, and activates only the chosen leaf", () => {
  const tree = referencePickBrowseTree([
    { candidateElementId: "line1", option: {
      kind: "geometry", reference: { base: "Straight" }, label: "Straight"
    } }
  ]);
  const root = tree[0]!;
  const leaf = root.children[0]!;
  const collapsed = { activeId: root.id, expanded: new Set<string>() };
  const expanded = { activeId: root.id, expanded: new Set([root.id]) };
  const collapsedRows = visibleReferencePickBrowseRows(tree, collapsed.expanded);
  const expandedRows = visibleReferencePickBrowseRows(tree, expanded.expanded);

  expect(navigateReferencePickTree(collapsedRows, collapsed, "Enter")).toEqual({ kind: "navigate", state: expanded });
  expect(navigateReferencePickTree(collapsedRows, collapsed, "click", leaf.id)).toBeUndefined();
  expect(navigateReferencePickTree(expandedRows, expanded, -1)).toEqual({
    kind: "navigate", state: { ...expanded, activeId: leaf.id }
  });
  expect(navigateReferencePickTree(expandedRows, expanded, "ArrowRight")).toEqual({
    kind: "navigate", state: { ...expanded, activeId: leaf.id }
  });
  expect(navigateReferencePickTree(expandedRows, { ...expanded, activeId: leaf.id }, "ArrowLeft")).toEqual({
    kind: "navigate", state: expanded
  });
  expect(navigateReferencePickTree(expandedRows, expanded, "click", leaf.id)).toEqual({ kind: "activate", node: leaf });
  expect(navigateReferencePickTree(expandedRows, expanded, "ArrowLeft")).toEqual({ kind: "navigate", state: collapsed });
});
