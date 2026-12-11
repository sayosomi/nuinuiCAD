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

/** Ordered, body-only references from a single current selection proof. */
export const writeCanonicalReferenceArrayToClipboard = (
  references: readonly CanonicalGeometrySourceReference[],
  stagedAuthoredGeometry?: true
): Thenable<void> => vscode.env.clipboard.writeText(
  `[${references.map(reference => referencePickAuthoredText(reference, undefined, stagedAuthoredGeometry)).join(", ")}]`
);
