import { describe, expect, it } from "vitest";
import type { OutputPreviewPlaceDragProof } from "./outputPreviewPlaceDrag";
import {
  matchOutputPreviewPlaceHistoryTransition,
  outputPreviewPlaceHistoryEvidenceIsValid,
  type OutputPreviewPlaceHistoryEvidence
} from "./outputPreviewPlaceHistoryProjection";

const rootUri = "file:///workspace/root.nui";
const beforeSource = [
  "nui 1",
  "layout L {",
  "  place G(at: (0, 0))",
  "}",
  "svg A(layout: L, layers: [default], margin: 0)"
].join("\n");
const coordinateStart = beforeSource.indexOf("(0, 0)");
const proof: OutputPreviewPlaceDragProof = {
  placeId: "statement:place:3",
  documentVersion: 4,
  sourceRevision: 40,
  normalizedSourceSnapshot: beforeSource,
  planIdentity: "svg:statement:svg:5:statement:layout:2",
  statementRange: { from: beforeSource.indexOf("place G"), to: beforeSource.indexOf("\n}") },
  x: { range: { from: coordinateStart + 1, to: coordinateStart + 2 }, sourceText: "0", literal: 0 },
  y: { range: { from: coordinateStart + 4, to: coordinateStart + 5 }, sourceText: "0", literal: 0 }
};
const patches = [
  { range: proof.x.range, expectedText: "0", replacement: "12" },
  { range: proof.y.range, expectedText: "0", replacement: "-3" }
] as const;
const afterSource = [...patches].sort((left, right) => right.range.from - left.range.from)
  .reduce((text, patch) => `${text.slice(0, patch.range.from)}${patch.replacement}${text.slice(patch.range.to)}`, beforeSource);

const evidence: OutputPreviewPlaceHistoryEvidence = {
  rootUri,
  beforeSource,
  afterSource,
  beforeDocumentVersion: 4,
  afterDocumentVersion: 5,
  proof,
  patches,
  beforeCoordinates: { x: 0, y: 0 },
  afterCoordinates: { x: 12, y: -3 },
  outputKey: "svg:statement:svg:5",
  outputIdentity: { kind: "svg", outputId: "statement:svg:5", layoutId: "statement:layout:2" },
  beforeGraph: {
    authority: { hostDocumentUri: rootUri, documentVersion: 4, graphRevision: 8, rootSourceRevision: 40 },
    dependencyIdentity: "saved-module-fingerprint"
  },
  afterGraph: {
    authority: { hostDocumentUri: rootUri, documentVersion: 5, graphRevision: 9, rootSourceRevision: 41 },
    dependencyIdentity: "saved-module-fingerprint"
  }
};

const match = (overrides: Partial<Parameters<typeof matchOutputPreviewPlaceHistoryTransition>[0]> = {}) =>
  matchOutputPreviewPlaceHistoryTransition({
    evidence: [evidence],
    rootUri,
    currentSource: afterSource,
    nextSource: beforeSource,
    currentDocumentVersion: 20,
    nextDocumentVersion: 21,
    reason: "undo",
    ...overrides
  });

describe("Output Preview place history projection matcher", () => {
  it("validates exact coordinate patches and matches one adjacent native Undo or Redo", () => {
    expect(outputPreviewPlaceHistoryEvidenceIsValid(evidence)).toBe(true);
    expect(match()).toMatchObject({
      evidence,
      direction: "undo",
      fromCoordinates: { x: 12, y: -3 },
      toCoordinates: { x: 0, y: 0 }
    });
    expect(match({
      currentSource: beforeSource,
      nextSource: afterSource,
      currentDocumentVersion: 21,
      nextDocumentVersion: 22,
      reason: "redo"
    })).toMatchObject({
      evidence,
      direction: "redo",
      fromCoordinates: { x: 0, y: 0 },
      toCoordinates: { x: 12, y: -3 }
    });
  });

  it.each([
    ["different root", { rootUri: "file:///workspace/other.nui" }],
    ["unmatched complete Source", { nextSource: `${beforeSource}\n` }],
    ["wrong native history reason", { reason: "edit" }],
    ["non-adjacent Source revision", { nextDocumentVersion: 22 }]
  ] as const)("fails closed for %s", (_name, overrides) => {
    expect(match(overrides)).toBeNull();
  });

  it("fails closed when coordinate patches are ambiguous, incomplete, or do not reconstruct the saved Source", () => {
    expect(match({ evidence: [evidence, evidence] })).toBeNull();
    expect(outputPreviewPlaceHistoryEvidenceIsValid({
      ...evidence,
      patches: [{ ...patches[0]!, replacement: "1" }, patches[1]!]
    })).toBe(false);
    expect(outputPreviewPlaceHistoryEvidenceIsValid({
      ...evidence,
      patches: [patches[0]!]
    })).toBe(false);
    expect(outputPreviewPlaceHistoryEvidenceIsValid({
      ...evidence,
      afterCoordinates: { x: 13, y: -3 }
    })).toBe(false);
  });
});
