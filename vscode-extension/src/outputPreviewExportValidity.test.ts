import type * as vscode from "vscode";
import { describe, expect, it, vi } from "vitest";
import { compileDslDocument, createModuleRuntimeContext } from "@nuinuicad/nui-language";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import {
  analyzeMultiDocumentModuleSemantics,
  buildMultiDocumentImportGraph,
  documentIdFromHost,
  moduleDeclarationContributor,
  savedSourceFingerprintFromHost
} from "@nuinuicad/nui-language/workspace";
import { evaluateElementsReference } from "../../src/geometry/evaluationEngine";
import { evaluationResultToPayload, type EvaluationPayload } from "../../src/geometry/evaluationPayload";
import { buildEvaluationOptions } from "../../src/geometry/productionEvaluationContext";
import { createLanguageAnalysisSession } from "./languageAnalysisSession";
import type { VscodeMultiDocumentDiagnosticsState, VscodeMultiDocumentHost } from "./multiDocumentHost";
import { createOutputPreviewExportValidity } from "./outputPreviewExportValidity";
import type { NuiRuntimeEvaluationRequest } from "./runtimeEvaluationService";

const uri = "file:///workspace/export-root.nui";
const libraryUri = "file:///workspace/library.nui";
const valid = "nui 1\npoint Anchor = coordinate(x: 10, y: 0)";
const broken = `${valid}\nexample {\n  const Bad: number = 1 / 0\n}`;
const warned = `${valid}\nstyle ExportWarning {\n  visible: true,\n}`;

const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>(continuation => { resolve = continuation; });
  return { promise, resolve };
};

const world = (initial: string) => {
  let source = initial;
  let open = true;
  const document = { version: 1, getText: () => source };
  const editor = document as unknown as vscode.TextDocument;
  const session = createLanguageAnalysisSession(initial);
  const evaluateReference = async (request: NuiRuntimeEvaluationRequest) => {
    const state = request.session.runtimeEvaluationSnapshot();
    if (!state) return undefined;
    const { compiled } = state;
    const evaluation = evaluateElementsReference(compiled.document.elements,
      buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined }));
    return {
      compiled, evaluation, source: "reference" as const, rustEligible: false,
      proof: {
        documentKey: uri, documentVersion: request.documentVersion, sourceRevision: state.sourceRevision,
        normalizedSource: state.sourceText, documentRevision: state.documentRevision,
        compiledDocumentRevision: state.compiledDocumentRevision
      }
    };
  };
  const evaluateCurrent = vi.fn(evaluateReference);
  const rustTransport = vi.fn(async (): Promise<EvaluationPayload> => {
    throw new Error("Expected explicit test graph evaluation transport");
  });
  let graphHost: Pick<VscodeMultiDocumentHost, "diagnosticsStateFor" | "isSavedGraphSnapshotCurrent"> | null = null;
  const gate = createOutputPreviewExportValidity({
    documentKey: () => uri,
    canonicalDocumentUri: () => uri,
    isOpenDocument: target => open && target === editor,
    analysisFor: () => session,
    graphHost: () => graphHost,
    runtime: { evaluateCurrent },
    rustTransport
  });
  const check = async () => {
    const notify = deferred();
    const status = gate.statusFor(editor, notify.resolve);
    if (status !== "pending") return status;
    await notify.promise;
    return gate.statusFor(editor);
  };
  return {
    gate, check, editor, evaluateCurrent, evaluateReference, session, rustTransport,
    setGraphHost: (host: NonNullable<typeof graphHost>) => { graphHost = host; },
    replace: (next: string) => { source = next; document.version += 1; },
    close: () => { open = false; gate.forget(editor); }
  };
};

describe("full authored Source validity for Output Preview export", () => {
  it("rejects an example's scalar-only runtime error and accepts a repaired warning-only Source", async () => {
    const fixture = world(broken);
    expect(fixture.session.diagnostics().filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    expect(await fixture.check()).toBe("error");
    const attempt = await fixture.evaluateCurrent.mock.results[0]!.value;
    expect(attempt?.evaluation.errors).toEqual([]);
    expect(attempt?.evaluation.geometryValueErrors ?? []).toEqual([]);
    expect([...(attempt?.evaluation.computedScalarBindings?.values() ?? [])]).toContainEqual(
      expect.objectContaining({ status: "error" })
    );
    expect(await fixture.gate.revalidate(fixture.editor)).toBe(false);

    fixture.replace(warned);
    expect(await fixture.check()).toBe("valid");
    const diagnostics = fixture.session.diagnostics();
    expect(diagnostics).toContainEqual(expect.objectContaining({ code: "unused-drawing-style", severity: "warning" }));
    expect(diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    expect(await fixture.gate.revalidate(fixture.editor)).toBe(true);
    expect(fixture.evaluateCurrent).toHaveBeenCalledTimes(2);
  });

  it("coalesces a revision and never accepts a late prior result or a closed document", async () => {
    const fixture = world(valid);
    const first = deferred();
    const next = deferred();
    fixture.evaluateCurrent.mockImplementationOnce(async request => {
      const snapshot = await fixture.evaluateReference(request);
      await first.promise;
      return snapshot;
    });
    const onOld = vi.fn();
    expect(fixture.gate.statusFor(fixture.editor, onOld)).toBe("pending");
    expect(fixture.gate.statusFor(fixture.editor, onOld)).toBe("pending");
    expect(fixture.evaluateCurrent).toHaveBeenCalledOnce();
    fixture.replace(broken);
    fixture.evaluateCurrent.mockImplementationOnce(async request => {
      const snapshot = await fixture.evaluateReference(request);
      await next.promise;
      return snapshot;
    });
    const completion = fixture.check();
    first.resolve();
    await fixture.evaluateCurrent.mock.results[0]!.value;
    expect(fixture.gate.statusFor(fixture.editor)).toBe("pending");
    expect(await fixture.gate.revalidate(fixture.editor)).toBe(false);
    next.resolve();
    expect(await completion).toBe("error");
    expect(onOld).not.toHaveBeenCalled();
    fixture.close();
    expect(fixture.gate.statusFor(fixture.editor)).toBe("unavailable");
  });

  it.each([false, true])("uses the saved authoring graph even for an unused import (example error=%s)", async exampleError => {
    const source = (exampleError ? broken : valid).replace("nui 1", 'nui 1\nimport "./library.nui" as lib');
    const fixture = world(source);
    const root = {
      kind: "root-current" as const,
      documentId: documentIdFromHost(uri),
      normalizedSource: source,
      sourceRevision: fixture.session.getSourceRevision()
    };
    const graph = await buildMultiDocumentImportGraph({
      root,
      loader: { loadSavedDependency: async () => ({
        status: "loaded",
        snapshot: {
          kind: "dependency-saved",
          documentId: documentIdFromHost(libraryUri),
          savedSourceFingerprint: savedSourceFingerprintFromHost("sha256:export-library"),
          normalizedSource: "nui 1\nexport module Library() {\n  point P = coordinate(x: 0, y: 0)\n}"
        }
      }) },
      declarationContributors: [moduleDeclarationContributor]
    });
    const node = graph.nodes.get(root.documentId);
    if (!node) throw new Error("Expected the real authored root artifact");
    const moduleRuntimeContext = createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph));
    const compiled = compileDslDocument(source, {
      preparsed: node.artifact.parsed,
      sourceRevision: root.sourceRevision,
      assignedStatementIds: node.artifact.statementIdByStatementIndex,
      moduleRuntimeContext
    });
    expect(graph.valid).toBe(true);
    if (!isLastGoodDslDocument(compiled)) throw new Error(JSON.stringify(compiled.diagnostics));
    const authoringResult = evaluateElementsReference(compiled.document.elements,
      buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined }));
    // Deliberately make the formal projection unusable as an authoring proof.
    const snapshot = { graph, compiled, documentVersion: 1, graphRevision: 2, rootGeneration: 3, diagnostics: [] };
    const state: VscodeMultiDocumentDiagnosticsState = {
      status: "current", owner: "multi-document", documentVersion: 1, rootGeneration: 3,
      snapshot: { ...snapshot, formalOutput: { ...snapshot, compiled: null } }
    };
    const savedIsCurrent = vi.fn(async () => true);
    fixture.setGraphHost({ diagnosticsStateFor: () => state, isSavedGraphSnapshotCurrent: savedIsCurrent });
    fixture.rustTransport.mockImplementation(async () => evaluationResultToPayload(authoringResult));
    expect(await fixture.check()).toBe(exampleError ? "error" : "valid");
    expect(fixture.evaluateCurrent).not.toHaveBeenCalled();
    expect(savedIsCurrent).toHaveBeenCalledTimes(exampleError ? 1 : 2);
    expect(savedIsCurrent).toHaveBeenCalledWith(fixture.editor, state.snapshot);
    if (!exampleError) {
      savedIsCurrent.mockResolvedValueOnce(false);
      expect(await fixture.gate.revalidate(fixture.editor)).toBe(false);
      expect(fixture.gate.statusFor(fixture.editor)).toBe("pending");
    }
  });
});
