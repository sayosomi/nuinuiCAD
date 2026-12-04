import type { OutputPlan } from "../output/outputCore";
import type {
  OutputPreviewPlaceCoordinatePatch,
  OutputPreviewPlaceDragProof
} from "./outputPreviewPlaceDrag";
import type { VscodeOutputPreviewGraphAuthority } from "./multiDocumentGraphTransport";

export const OUTPUT_PREVIEW_PLACE_HISTORY_LIMIT = 8;

export type OutputPreviewPlaceHistoryOutputIdentity = {
  kind: OutputPlan["kind"];
  outputId: string;
  layoutId: string;
};

export type OutputPreviewPlaceHistoryGraphIdentity = {
  authority: VscodeOutputPreviewGraphAuthority | null;
  dependencyIdentity: string | null;
};

export type OutputPreviewPlaceHistoryEvidence = {
  rootUri: string;
  beforeSource: string;
  afterSource: string;
  beforeDocumentVersion: number;
  afterDocumentVersion: number;
  proof: OutputPreviewPlaceDragProof;
  patches: readonly OutputPreviewPlaceCoordinatePatch[];
  beforeCoordinates: { x: number; y: number };
  afterCoordinates: { x: number; y: number };
  outputKey: string;
  outputIdentity: OutputPreviewPlaceHistoryOutputIdentity;
  beforeGraph: OutputPreviewPlaceHistoryGraphIdentity;
  afterGraph: OutputPreviewPlaceHistoryGraphIdentity;
};

export type OutputPreviewPlaceHistoryDirection = "undo" | "redo";

export type MatchedOutputPreviewPlaceHistoryTransition = {
  evidence: OutputPreviewPlaceHistoryEvidence;
  direction: OutputPreviewPlaceHistoryDirection;
  fromCoordinates: { x: number; y: number };
  toCoordinates: { x: number; y: number };
};

const DIRECT_NUMBER_LITERAL = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

const coordinateForPatch = (
  proof: OutputPreviewPlaceDragProof,
  patch: OutputPreviewPlaceCoordinatePatch
): "x" | "y" | null => {
  if (patch.range.from === proof.x.range.from && patch.range.to === proof.x.range.to &&
      patch.expectedText === proof.x.sourceText) return "x";
  if (patch.range.from === proof.y.range.from && patch.range.to === proof.y.range.to &&
      patch.expectedText === proof.y.sourceText) return "y";
  return null;
};

const graphIdentityIsValid = (
  identity: OutputPreviewPlaceHistoryGraphIdentity,
  rootUri: string,
  documentVersion: number
): boolean => identity.authority === null
  ? identity.dependencyIdentity === null
  : identity.authority.hostDocumentUri === rootUri &&
    identity.authority.documentVersion === documentVersion &&
    Number.isSafeInteger(identity.authority.graphRevision) && identity.authority.graphRevision > 0 &&
    Number.isSafeInteger(identity.authority.rootSourceRevision) && identity.authority.rootSourceRevision >= 0 &&
    identity.dependencyIdentity !== null && identity.dependencyIdentity.length > 0;

export const outputPreviewPlaceHistoryEvidenceIsValid = (
  evidence: OutputPreviewPlaceHistoryEvidence
): boolean => {
  const { proof } = evidence;
  if (
    evidence.rootUri.length === 0 || evidence.beforeSource.includes("\r\n") || evidence.afterSource.includes("\r\n") ||
    evidence.beforeDocumentVersion !== proof.documentVersion ||
    evidence.afterDocumentVersion !== evidence.beforeDocumentVersion + 1 ||
    !Number.isSafeInteger(evidence.beforeDocumentVersion) || evidence.beforeDocumentVersion < 0 ||
    proof.normalizedSourceSnapshot !== evidence.beforeSource || proof.placeId.length === 0 ||
    !Number.isFinite(proof.x.literal) || !Number.isFinite(proof.y.literal) ||
    evidence.beforeCoordinates.x !== proof.x.literal || evidence.beforeCoordinates.y !== proof.y.literal ||
    evidence.outputIdentity.outputId.length === 0 || evidence.outputIdentity.layoutId.length === 0 ||
    evidence.outputKey !== `${evidence.outputIdentity.kind}:${evidence.outputIdentity.outputId}` ||
    proof.planIdentity !== `${evidence.outputIdentity.kind}:${evidence.outputIdentity.outputId}:${evidence.outputIdentity.layoutId}` ||
    evidence.patches.length < 1 || evidence.patches.length > 2 ||
    !graphIdentityIsValid(evidence.beforeGraph, evidence.rootUri, evidence.beforeDocumentVersion) ||
    !graphIdentityIsValid(evidence.afterGraph, evidence.rootUri, evidence.afterDocumentVersion) ||
    (evidence.beforeGraph.authority === null) !== (evidence.afterGraph.authority === null) ||
    evidence.beforeGraph.dependencyIdentity !== evidence.afterGraph.dependencyIdentity
  ) return false;

  const seenCoordinates = new Set<string>();
  const ordered = [...evidence.patches].sort((left, right) => left.range.from - right.range.from);
  for (let index = 0; index < ordered.length; index += 1) {
    const patch = ordered[index]!;
    const coordinate = coordinateForPatch(proof, patch);
    const previous = ordered[index - 1];
    if (
      !coordinate || seenCoordinates.has(coordinate) ||
      !Number.isInteger(patch.range.from) || !Number.isInteger(patch.range.to) ||
      patch.range.from < 0 || patch.range.to <= patch.range.from || patch.range.to > evidence.beforeSource.length ||
      (previous !== undefined && previous.range.to > patch.range.from) ||
      evidence.beforeSource.slice(patch.range.from, patch.range.to) !== patch.expectedText ||
      !DIRECT_NUMBER_LITERAL.test(patch.replacement.trim()) || !Number.isFinite(Number(patch.replacement))
    ) return false;
    seenCoordinates.add(coordinate);
  }
  if (ordered.length !== evidence.patches.length) return false;

  let patchedSource = evidence.beforeSource;
  for (const patch of [...ordered].reverse()) {
    patchedSource = `${patchedSource.slice(0, patch.range.from)}${patch.replacement}${patchedSource.slice(patch.range.to)}`;
  }
  if (patchedSource !== evidence.afterSource) return false;

  const afterX = evidence.patches.find((patch) => coordinateForPatch(proof, patch) === "x");
  const afterY = evidence.patches.find((patch) => coordinateForPatch(proof, patch) === "y");
  return evidence.afterCoordinates.x === (afterX ? Number(afterX.replacement) : proof.x.literal) &&
    evidence.afterCoordinates.y === (afterY ? Number(afterY.replacement) : proof.y.literal);
};

/** Matches one adjacent native history step to a fully confirmed coordinate edit. */
export const matchOutputPreviewPlaceHistoryTransition = ({
  evidence,
  rootUri,
  currentSource,
  nextSource,
  currentDocumentVersion,
  nextDocumentVersion,
  reason
}: {
  evidence: readonly OutputPreviewPlaceHistoryEvidence[];
  rootUri: string;
  currentSource: string;
  nextSource: string;
  currentDocumentVersion: number;
  nextDocumentVersion: number;
  reason: string;
}): MatchedOutputPreviewPlaceHistoryTransition | null => {
  if (
    (reason !== "undo" && reason !== "redo") ||
    !Number.isSafeInteger(currentDocumentVersion) || !Number.isSafeInteger(nextDocumentVersion) ||
    nextDocumentVersion !== currentDocumentVersion + 1
  ) return null;

  const matches: MatchedOutputPreviewPlaceHistoryTransition[] = [];
  for (const transition of evidence) {
    if (!outputPreviewPlaceHistoryEvidenceIsValid(transition) || transition.rootUri !== rootUri) continue;
    if (reason === "undo" && transition.afterSource === currentSource && transition.beforeSource === nextSource) {
      matches.push({
        evidence: transition,
        direction: "undo" as const,
        fromCoordinates: transition.afterCoordinates,
        toCoordinates: transition.beforeCoordinates
      });
      continue;
    }
    if (reason === "redo" && transition.beforeSource === currentSource && transition.afterSource === nextSource) {
      matches.push({
        evidence: transition,
        direction: "redo" as const,
        fromCoordinates: transition.beforeCoordinates,
        toCoordinates: transition.afterCoordinates
      });
    }
  }
  return matches.length === 1 ? matches[0]! : null;
};
