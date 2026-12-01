import { describe, expect, it } from "vitest";
import {
  isVscodeCanvasFrameDrawn,
  isVscodeSurfaceDiagnosticsPublication,
  isVscodeSurfaceOperationFailure
} from "./surfaceFeedbackProtocol";

describe("surface feedback protocol", () => {
  it("accepts complete surface identity and diagnostic data", () => {
    expect(isVscodeSurfaceDiagnosticsPublication({
      type: "surfaceDiagnosticsPublication",
      incarnationId: "output-preview-1",
      surface: "outputPreview",
      documentVersion: 4,
      presentationId: 8,
      graphAuthority: {
        hostDocumentUri: "file:///pattern.nui",
        documentVersion: 4,
        graphRevision: 12,
        rootSourceRevision: 3
      },
      outputIdentity: { outputKey: "print:A", kind: "print", outputId: "A", layoutId: "L" },
      diagnostics: [{ id: "negative-bounds", severity: "warning", message: "bounds", elementId: "A" }]
    })).toBe(true);
  });

  it("accepts only valid current physical spans on surface diagnostics", () => {
    const publication = {
      type: "surfaceDiagnosticsPublication",
      incarnationId: "output-preview-1",
      surface: "outputPreview",
      documentVersion: 4,
      presentationId: 8,
      diagnostics: [{
        id: "unavailable",
        severity: "error",
        message: "Cannot render output",
        physicalSpan: { sourceRevision: 3, segments: [{ from: 10, to: 18 }] }
      }]
    };

    expect(isVscodeSurfaceDiagnosticsPublication(publication)).toBe(true);
    expect(isVscodeSurfaceDiagnosticsPublication({
      ...publication,
      diagnostics: [{ ...publication.diagnostics[0], physicalSpan: { sourceRevision: -1, segments: [{ from: 10, to: 18 }] } }]
    })).toBe(false);
    expect(isVscodeSurfaceDiagnosticsPublication({
      ...publication,
      diagnostics: [{ ...publication.diagnostics[0], physicalSpan: { sourceRevision: Number.MAX_SAFE_INTEGER + 1, segments: [{ from: 10, to: 18 }] } }]
    })).toBe(false);
    expect(isVscodeSurfaceDiagnosticsPublication({
      ...publication,
      diagnostics: [{ ...publication.diagnostics[0], physicalSpan: { sourceRevision: 3, segments: [] } }]
    })).toBe(false);
    expect(isVscodeSurfaceDiagnosticsPublication({
      ...publication,
      diagnostics: [{ ...publication.diagnostics[0], physicalSpan: { sourceRevision: 3, segments: [{ from: 18, to: 18 }] } }]
    })).toBe(false);
  });

  it("requires document-qualified diagnostic identity or selected-output relationship for source provenance", () => {
    const base = {
      type: "surfaceDiagnosticsPublication",
      incarnationId: "output-preview-1",
      surface: "outputPreview",
      documentVersion: 4,
      presentationId: 8,
      diagnostics: [{
        id: "output-preview-unavailable",
        severity: "error",
        message: "Output Preview failed",
        physicalSpan: { sourceRevision: 3, segments: [{ from: 10, to: 18 }] },
        sourceProvenance: {
          documentUri: "file:///patterns/skirt.nui",
          sourceRevision: 3,
          kind: "diagnostic",
          diagnosticIdentity: "canonical-source-diagnostic"
        }
      }]
    };
    expect(isVscodeSurfaceDiagnosticsPublication(base)).toBe(true);
    expect(isVscodeSurfaceDiagnosticsPublication({
      ...base,
      diagnostics: [{
        ...base.diagnostics[0],
        sourceProvenance: { documentUri: "file:///patterns/skirt.nui", sourceRevision: 3, kind: "diagnostic" }
      }]
    })).toBe(false);
    expect(isVscodeSurfaceDiagnosticsPublication({
      ...base,
      diagnostics: [{
        ...base.diagnostics[0],
        sourceProvenance: { ...base.diagnostics[0].sourceProvenance, sourceRevision: 4 }
      }]
    })).toBe(false);
    expect(isVscodeSurfaceDiagnosticsPublication({
      ...base,
      outputIdentity: { outputKey: "print:Pages", kind: "print", outputId: "Pages", layoutId: "L" },
      diagnostics: [{
        id: "output-preview-unavailable",
        severity: "error",
        message: "Output Preview failed",
        physicalSpan: { sourceRevision: 3, segments: [{ from: 10, to: 18 }] },
        sourceProvenance: {
          documentUri: "file:///patterns/skirt.nui",
          sourceRevision: 3,
          kind: "related-output",
          outputKey: "print:Pages",
          outputId: "Pages",
          layoutId: "L"
        }
      }]
    })).toBe(true);
  });

  it("rejects incomplete, malformed, and wrongly typed publications", () => {
    expect(isVscodeSurfaceDiagnosticsPublication({
      type: "surfaceDiagnosticsPublication",
      surface: "canvas",
      documentVersion: 4,
      presentationId: 1,
      diagnostics: [{ id: "bad", severity: "fatal", message: "failure" }]
    })).toBe(false);
    expect(isVscodeSurfaceDiagnosticsPublication({
      type: "surfaceDiagnosticsPublication",
      surface: "outputPreview",
      documentVersion: 4,
      presentationId: 1,
      graphAuthority: { hostDocumentUri: "file:///pattern.nui", graphRevision: 1 },
      diagnostics: []
    })).toBe(false);
  });

  it("keeps operation failures identifiable across repeated equal messages", () => {
    const first = { type: "surfaceOperationFailure", incarnationId: "canvas-1", eventId: 11, documentVersion: 2, message: "same reason" };
    const second = { ...first, eventId: 12 };
    expect(isVscodeSurfaceOperationFailure(first)).toBe(true);
    expect(isVscodeSurfaceOperationFailure(second)).toBe(true);
    expect(isVscodeSurfaceOperationFailure({ ...first, message: "" })).toBe(false);
  });

  it("accepts only complete frame-draw evidence bound to one Host update generation", () => {
    const drawn = {
      type: "canvasFrameDrawn",
      incarnationId: "canvas-1",
      documentVersion: 9,
      updateGeneration: 4,
      sourceRevision: 12,
      graphIdentity: {
        hostDocumentUri: "file:///pattern.nui",
        graphRevision: 21,
        sourceRevision: 12
      },
      evaluationRevision: 21,
      evaluationRequestRevision: 33
    };

    expect(isVscodeCanvasFrameDrawn(drawn)).toBe(true);
    expect(isVscodeCanvasFrameDrawn({ ...drawn, updateGeneration: -1 })).toBe(false);
    expect(isVscodeCanvasFrameDrawn({ ...drawn, evaluationRequestRevision: Number.NaN })).toBe(false);
    expect(isVscodeCanvasFrameDrawn({ ...drawn, graphIdentity: { ...drawn.graphIdentity, graphRevision: "21" } })).toBe(false);
  });
});
