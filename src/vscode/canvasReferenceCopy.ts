import type { ComputedGeometry } from "../types/geometry";
import type { NumericComputedGeometryProperty } from "../geometry/numericExpressions";
import type { CanonicalGeometrySourceReference } from "../model/moduleSemanticCandidateBoundary";
import {
  referencePickCandidateOptionKey,
  type ReferencePickCandidateOption,
  type ReferencePickSelectedCandidate
} from "../model/referencePickCandidates";
import {
  isCanonicalReferencePickReference,
  isValidNumericReferencePickCandidate,
  referencePickReferenceKey,
  referencePickAuthoredText
} from "./referencePickProtocol";

export type CanvasReferenceCopyLeaf = {
  key: string;
  optionKey: string;
  presentation: ReferencePickCandidateOption;
  reference: CanonicalGeometrySourceReference;
  /** Already canonical Source, not the UI label or the property's evaluated value. */
  sourceText: string;
} & (
  | { kind: "geometry" | "point" }
  | { kind: "numericProperty"; property: NumericComputedGeometryProperty }
);

/** Convert one proven drawable's existing Pick options to actual copyable leaves. */
export const canvasReferenceCopyLeavesForCandidate = (
  candidate: ReferencePickSelectedCandidate | null,
  stagedAuthoredGeometry?: true
): readonly CanvasReferenceCopyLeaf[] => {
  if (!candidate || candidate.elementId !== candidate.identity.runtimeElementId ||
      candidate.authority?.status === "unidentifiable" ||
      candidate.authority?.status === "incompatible") return [];

  const leaves = new Map<string, CanvasReferenceCopyLeaf>();
  for (const option of candidate.options) {
    const { reference } = option;
    const generatedIndex = candidate.identity.generated?.ordinal;
    if (option.authority?.status === "incompatible" ||
        (generatedIndex !== undefined && (!Number.isSafeInteger(generatedIndex) || generatedIndex < 0)) ||
        reference.occurrenceIndex !== generatedIndex) continue;
    const referenceKey = referencePickReferenceKey(reference);
    const optionKey = referencePickCandidateOptionKey(option);
    if (option.kind === "numericProperty") {
      if (!isValidNumericReferencePickCandidate(option)) continue;
      for (const property of option.properties) {
        const key = JSON.stringify([referenceKey, property]);
        if (!leaves.has(key)) leaves.set(key, {
          key, optionKey, kind: option.kind, reference, property,
          presentation: { ...option, properties: [property] },
          sourceText: referencePickAuthoredText(reference, property, stagedAuthoredGeometry)
        });
      }
    } else {
      if (!isCanonicalReferencePickReference(reference)) continue;
      const key = JSON.stringify([referenceKey, null]);
      if (!leaves.has(key)) leaves.set(key, {
        key, optionKey, kind: option.kind, reference, presentation: option,
        sourceText: referencePickAuthoredText(reference, undefined, stagedAuthoredGeometry)
      });
    }
  }
  return [...leaves.values()];
};

/** Body copy currently uses the existing drawable reference candidate families. */
export const canvasReferenceCopyBodyGeometrySupported = (geometry: ComputedGeometry): boolean =>
  geometry.kind === "point" || geometry.kind === "line" || geometry.kind === "arcLine" ||
  geometry.kind === "bezierCurve" || geometry.kind === "offsetLine" ||
  geometry.kind === "joinedPath" || geometry.kind === "polyline";
