import * as vscode from "vscode";
import type { NumericComputedGeometryProperty } from "../../src/geometry/numericExpressions";
import type { CanonicalGeometrySourceReference } from "../../src/model/moduleSemanticCandidateBoundary";
import { referencePickAuthoredText } from "../../src/vscode/referencePickProtocol";

/** Call only after the originating command proves current structured membership. */
export const writeCanonicalReferenceToClipboard = (
  reference: CanonicalGeometrySourceReference,
  property?: NumericComputedGeometryProperty,
  stagedAuthoredGeometry?: true
): Thenable<void> => vscode.env.clipboard.writeText(
  referencePickAuthoredText(reference, property, stagedAuthoredGeometry)
);

/** Exact Source spelling for the ordered, body-only proof, shared by preview and write. */
export const formatCanonicalReferenceArray = (
  references: readonly CanonicalGeometrySourceReference[],
  stagedAuthoredGeometry?: true
): string => `[${references.map(reference => referencePickAuthoredText(reference, undefined, stagedAuthoredGeometry)).join(", ")}]`;

export const writeCanonicalReferenceArrayToClipboard = (
  references: readonly CanonicalGeometrySourceReference[],
  stagedAuthoredGeometry?: true
): Thenable<void> => vscode.env.clipboard.writeText(formatCanonicalReferenceArray(references, stagedAuthoredGeometry));
