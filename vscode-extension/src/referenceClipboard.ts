import * as vscode from "vscode";
import type { NumericComputedGeometryProperty } from "../../src/geometry/numericExpressions";
import type { CanonicalGeometrySourceReference } from "../../src/model/moduleSemanticCandidateBoundary";
import { referencePickSourceForReference } from "../../src/vscode/referencePickProtocol";

/** Call only after the originating command proves current structured membership. */
export const writeCanonicalReferenceToClipboard = (
  reference: CanonicalGeometrySourceReference,
  property?: NumericComputedGeometryProperty
): Thenable<void> => vscode.env.clipboard.writeText(
  referencePickSourceForReference(reference) + (property === undefined ? "" : `.${property}`)
);

/** Ordered, body-only references from a single current selection proof. */
export const writeCanonicalReferenceArrayToClipboard = (
  references: readonly CanonicalGeometrySourceReference[]
): Thenable<void> => vscode.env.clipboard.writeText(
  `[${references.map(referencePickSourceForReference).join(", ")}]`
);
