import type { ReferencePickBrowseRow } from "./referencePickCandidatePresentation";

export const referencePickPopupForWheel = (event: WheelEvent): HTMLElement | null =>
  event.target instanceof Element
    ? event.target.closest<HTMLElement>(".canvas-overlap-candidate-menu")
    : null;

export const referencePickPopupCanScroll = (popup: HTMLElement, event: WheelEvent): boolean => {
  const eventTarget = event.target instanceof HTMLElement ? event.target : popup;
  for (let current: HTMLElement | null = eventTarget; current; current = current.parentElement) {
    if (
      (current.classList.contains("canvas-overlap-candidate-menu") ||
        current.classList.contains("canvas-overlap-candidate-menu__contents")) &&
      current.scrollHeight > current.clientHeight
    ) return true;
    if (current === popup) break;
  }
  return false;
};

export const activeBrowseRow = (rows: readonly ReferencePickBrowseRow[], activeId?: string) =>
  rows.find(row => row.node.id === activeId) ?? rows[0];

type TreeState = { activeId: string; expanded: ReadonlySet<string> };

type Navigation =
  | { kind: "navigate"; state: TreeState }
  | { kind: "activate"; node: Extract<ReferencePickBrowseRow["node"], { kind: "leaf" }> };

export const navigateReferencePickTree = (
  rows: readonly ReferencePickBrowseRow[],
  state: { activeId?: string; expanded: ReadonlySet<string> },
  key: string | number,
  clickedId?: string
): Navigation | undefined => {
  const row = clickedId ? rows.find(({ node }) => node.id === clickedId) : activeBrowseRow(rows, state.activeId);
  if (!row) return;
  const { node, parentId } = row;
  const navigate = (activeId: string, expanded = state.expanded): Navigation =>
    ({ kind: "navigate", state: { activeId, expanded } });
  const expand = (open: boolean): Navigation => {
    const next = new Set(state.expanded);
    if (open) next.add(node.id);
    else next.delete(node.id);
    return navigate(node.id, next);
  };

  if (typeof key === "number") {
    const index = rows.indexOf(row);
    return navigate(rows[((index + key) % rows.length + rows.length) % rows.length]!.node.id);
  }
  if (key === "Enter" || key === "click") {
    return node.kind === "leaf"
      ? { kind: "activate", node }
      : expand(key === "Enter" || !state.expanded.has(node.id));
  }
  if (key === "ArrowRight" && node.kind === "branch") {
    return state.expanded.has(node.id) ? navigate(node.children[0]!.id) : expand(true);
  }
  if (key === "ArrowLeft") {
    if (node.kind === "branch" && state.expanded.has(node.id)) return expand(false);
    if (parentId) return navigate(parentId);
  }
};
