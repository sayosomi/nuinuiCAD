import type { ElementId } from "../types/geometry";
import {
  referencePickCandidateOptionKey,
  type ReferencePickCandidate,
  type ReferencePickCandidateOption,
  type ReferencePickGeometryOption
} from "../model/referencePickCandidates";
import { sourceNumericGeometryPropertySelectors, type NumericComputedGeometryProperty } from "../geometry/numericExpressions";
import { referencePickReferenceKey, referencePickAuthoredText } from "./referencePickProtocol";

export type ReferencePickCandidateMenuHit = {
  candidateElementId: ElementId;
  option: ReferencePickCandidateOption;
  explanation?: ReferencePickCandidateExplanation;
};

export type ReferencePickCandidateExplanation =
  | "individualOccurrence"
  | "allOccurrences"
  | "sourceGeometry";

export type PresentedReferencePickGeometryOption = {
  candidateElementId: ElementId;
  option: ReferencePickGeometryOption;
  explanation: ReferencePickCandidateExplanation;
};

export type ReferencePickCandidatePresentation = {
  primary: readonly PresentedReferencePickGeometryOption[];
  details: readonly PresentedReferencePickGeometryOption[];
};

const presented = (
  candidateElementId: ElementId,
  option: ReferencePickGeometryOption,
  explanation: ReferencePickCandidateExplanation
): PresentedReferencePickGeometryOption => ({
  candidateElementId,
  option,
  explanation
});

/**
 * Classify only compiler/evaluator-authorized geometry options for the real
 * drawable hits supplied by the overlay. Candidate identity groups dedupe
 * locally; equal canonical references on different real hits remain distinct.
 */
export const referencePickCandidatePresentationForHits = (
  hitCandidates: readonly ReferencePickCandidate[]
): ReferencePickCandidatePresentation => {
  const optionsByElementId = new Map<ElementId, ReferencePickGeometryOption[]>();
  const seenByElementId = new Map<ElementId, Set<string>>();

  for (const candidate of hitCandidates) {
    const options = optionsByElementId.get(candidate.elementId) ?? [];
    const seen = seenByElementId.get(candidate.elementId) ?? new Set<string>();
    for (const option of candidate.options) {
      if (option.kind !== "geometry") continue;
      const key = referencePickCandidateOptionKey(option);
      if (seen.has(key)) continue;
      seen.add(key);
      options.push(option);
    }
    optionsByElementId.set(candidate.elementId, options);
    seenByElementId.set(candidate.elementId, seen);
  }

  const primary: PresentedReferencePickGeometryOption[] = [];
  const details: PresentedReferencePickGeometryOption[] = [];

  for (const [candidateElementId, options] of optionsByElementId) {
    const occurrenceIndexes = new Set(options.flatMap(({ reference }) =>
      reference.occurrenceIndex === undefined ? [] : [reference.occurrenceIndex]
    ));
    if (occurrenceIndexes.size === 0) {
      primary.push(...options.map((option) => presented(candidateElementId, option, "sourceGeometry")));
      continue;
    }

    const occurrenceOptions = options.filter((option) => option.reference.occurrenceIndex !== undefined);
    const bulkOptions = options.filter((option) => option.reference.occurrenceIndex === undefined);
    primary.push(...occurrenceOptions.map((option) => presented(candidateElementId, option, "individualOccurrence")));
    details.push(...bulkOptions.map((option) => presented(candidateElementId, option, "allOccurrences")));
  }

  return { primary, details };
};


type BrowseCandidateLeaf = {
  id: string;
  label: string;
  kind: "leaf";
  hit: ReferencePickCandidateMenuHit;
  property?: NumericComputedGeometryProperty;
};

type BrowseCandidateBranch = {
  id: string;
  label: string;
  kind: "branch";
  children: BrowseCandidateNode[];
  explanation?: ReferencePickCandidateExplanation;
  drawableLabel?: string;
};

type BrowseCandidateNode = BrowseCandidateBranch | BrowseCandidateLeaf;

export const referencePickBrowseTree = (
  hits: readonly ReferencePickCandidateMenuHit[],
  stagedAuthoredMembers?: true
): BrowseCandidateBranch[] => {
  const roots = new Map<string, BrowseCandidateBranch & { candidateElementId: ElementId }>();
  const branches = new Map<string, BrowseCandidateBranch>();
  const occurrencesByDrawable = new Set(hits.filter(({ option }) => option.reference.occurrenceIndex !== undefined)
    .map(({ candidateElementId, option }) => JSON.stringify([candidateElementId, option.reference.base])));

  for (const hit of hits) {
    const { candidateElementId, option } = hit;
    const { base, occurrenceIndex, authoredMember } = option.reference;
    const rootReference = { base, occurrenceIndex, authoredMember };
    const rootId = JSON.stringify([candidateElementId, referencePickReferenceKey(rootReference)]);
    let root = roots.get(rootId);
    if (!root) {
      root = {
        id: rootId,
        kind: "branch",
        candidateElementId,
        label: referencePickAuthoredText(rootReference, undefined, stagedAuthoredMembers),
        explanation: occurrenceIndex !== undefined ? "individualOccurrence"
          : occurrencesByDrawable.has(JSON.stringify([candidateElementId, base])) ? "allOccurrences" : "sourceGeometry",
        children: []
      };
      roots.set(rootId, root);
    }
    const optionKey = referencePickCandidateOptionKey(option);
    if (option.kind !== "numericProperty") {
      root.children.push({
        id: JSON.stringify([rootId, optionKey]),
        kind: "leaf",
        label: referencePickAuthoredText(option.reference, undefined, stagedAuthoredMembers),
        hit
      });
      continue;
    }
    for (const property of option.properties) {
      const path = property.split(".");
      const leafName = path.pop()!;
      const authoredPath: string[] = [];
      if (stagedAuthoredMembers) {
        for (const selector of sourceNumericGeometryPropertySelectors(property)) {
          if (typeof selector === "number") authoredPath[authoredPath.length - 1] += `[${selector}]`;
          else authoredPath.push(`#${selector}`);
        }
      }
      let parent: BrowseCandidateBranch = root;
      for (const [index, segment] of path.entries()) {
        const id = JSON.stringify([parent.id, segment]);
        let branch = branches.get(id);
        if (!branch) {
          branch = { id, kind: "branch", label: authoredPath[index] ?? segment, children: [] };
          parent.children.push(branch);
          branches.set(id, branch);
        }
        parent = branch;
      }
      parent.children.push({
        id: JSON.stringify([rootId, optionKey, property]),
        kind: "leaf",
        label: authoredPath.at(-1) ?? (path.length ? `.${leafName}` : leafName),
        hit,
        property
      });
    }
  }

  const labelCounts = new Map<string, number>();
  for (const { label } of roots.values()) {
    labelCounts.set(label, (labelCounts.get(label) ?? 0) + 1);
  }
  for (const root of roots.values()) {
    if ((labelCounts.get(root.label) ?? 0) > 1) root.drawableLabel = root.candidateElementId;
  }
  return [...roots.values()];
};

export type ReferencePickBrowseRow = {
  node: BrowseCandidateNode;
  level: number;
  position: number;
  siblingCount: number;
  parentId?: string;
  heading?: { id: string; label: string };
};

export const visibleReferencePickBrowseRows = (
  roots: readonly BrowseCandidateNode[],
  expanded: ReadonlySet<string>
): ReferencePickBrowseRow[] => {
  const rows: ReferencePickBrowseRow[] = [];
  const append = (nodes: readonly BrowseCandidateNode[], level: number, parentId?: string) => {
    nodes.forEach((node, index) => {
      rows.push({ node, level, position: index + 1, siblingCount: nodes.length, parentId });
      if (node.kind === "branch" && expanded.has(node.id)) append(node.children, level + 1, node.id);
    });
  };
  append(roots, 1);
  return rows;
};

/** Copy keeps the canonical root as a heading, not as a selectable tree row. */
export const visibleReferenceCopyRows = (
  roots: readonly BrowseCandidateBranch[],
  expanded: ReadonlySet<string>,
  bodyLabel: string
): ReferencePickBrowseRow[] => roots.flatMap(root => {
  const children = root.children.map(node => {
    if (node.kind !== "leaf" || node.property !== undefined) return node;
    return { ...node, label: node.hit.option.reference.pointKey ?? bodyLabel };
  });
  return visibleReferencePickBrowseRows(children, expanded).map(row => ({
    ...row,
    heading: { id: root.id, label: root.label }
  }));
});
