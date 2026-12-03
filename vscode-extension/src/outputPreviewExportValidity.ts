import type * as vscode from "vscode";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { evaluateElementsReference } from "../../src/geometry/evaluationEngine";
import { ScalarOutputDecodeError } from "../../src/geometry/evaluationPayload";
import { buildEvaluationOptions } from "../../src/geometry/productionEvaluationContext";
import { evaluatePreparedRust, prepareRustEvaluation, type RustEvaluationTransport } from "../../src/geometry/rustEvaluationRunner";
import type { EvaluationResult } from "../../src/types/geometry";
import type { VscodeOutputPreviewSourceValidity } from "../../src/vscode/outputPreviewProtocol";
import { currentCompiledSemanticSnapshotFor, type NuiLanguageAnalysisSession } from "./languageAnalysisSession";
import type { VscodeMultiDocumentDiagnosticSnapshot, VscodeMultiDocumentHost } from "./multiDocumentHost";
import type { NuiRuntimeEvaluationService } from "./runtimeEvaluationService";
import { normalizedSourceFor } from "./sourceOffsetAdapter";

type GraphHost = Pick<VscodeMultiDocumentHost, "diagnosticsStateFor" | "isSavedGraphSnapshotCurrent">;

type Dependencies = {
  documentKey: (document: vscode.TextDocument) => string;
  canonicalDocumentUri: (document: vscode.TextDocument) => string;
  isOpenDocument: (document: vscode.TextDocument) => boolean;
  analysisFor: (document: vscode.TextDocument) => NuiLanguageAnalysisSession;
  graphHost: () => GraphHost | null;
  runtime: Pick<NuiRuntimeEvaluationService, "evaluateCurrent">;
  rustTransport: RustEvaluationTransport;
};

type Capture = {
  version: number;
  source: string;
  authority: object;
  owner: object;
  evaluate: () => Promise<EvaluationResult | undefined>;
  revalidate?: () => Promise<boolean>;
};

type Entry = {
  capture: Capture;
  status: VscodeOutputPreviewSourceValidity;
};

const sameCapture = (a: Capture, b: Capture): boolean =>
  a.version === b.version && a.source === b.source && a.authority === b.authority && a.owner === b.owner;

const hasErrors = (diagnostics: readonly { severity: string }[]): boolean =>
  diagnostics.some(diagnostic => diagnostic.severity === "error");

const validityOf = (evaluation: EvaluationResult | undefined): VscodeOutputPreviewSourceValidity => {
  if (!evaluation || !Array.isArray(evaluation.errors)) return "unavailable";
  return evaluation.errors.length > 0 || (evaluation.geometryValueErrors?.length ?? 0) > 0 ||
    [...(evaluation.computedScalarBindings?.values() ?? [])].some(binding => binding.status === "error")
    ? "error" : "valid";
};

export const createOutputPreviewExportValidity = (deps: Dependencies) => {
  const entries = new WeakMap<vscode.TextDocument, Entry>();

  const capture = (document: vscode.TextDocument): Capture | "error" | "unavailable" => {
    if (!deps.isOpenDocument(document)) return "unavailable";
    try {
      const raw = document.getText();
      const source = normalizedSourceFor(raw);
      const version = document.version;
      const session = deps.analysisFor(document);
      if (session.getSource() !== raw) session.replaceSource(raw);
      const sourceRevision = session.getSourceRevision();
      const semantic = currentCompiledSemanticSnapshotFor(session, { normalizedSource: source, sourceRevision });
      if (!semantic) return "unavailable";

      if (!semantic.compiled.statements.some(statement => statement.kind === "import" && !statement.enclosing)) {
        if (hasErrors(semantic.compiled.diagnostics)) return "error";
        const runtimeSnapshot = session.runtimeEvaluationSnapshot();
        if (!runtimeSnapshot || runtimeSnapshot.sourceText !== source || runtimeSnapshot.sourceRevision !== sourceRevision ||
            runtimeSnapshot.compiled.document.evaluationLimitIndex !== undefined) return "unavailable";
        return {
          version, source, authority: runtimeSnapshot.compiled, owner: session,
          evaluate: async () => {
            const result = await deps.runtime.evaluateCurrent({
              documentKey: deps.documentKey(document), documentVersion: version, session,
              source: { normalizedSource: source, sourceRevision }
            });
            return result?.compiled === runtimeSnapshot.compiled &&
              result.proof.documentVersion === version && result.proof.normalizedSource === source &&
              result.proof.sourceRevision === sourceRevision &&
              result.proof.documentRevision === runtimeSnapshot.documentRevision &&
              result.proof.compiledDocumentRevision === runtimeSnapshot.compiledDocumentRevision
              ? result.evaluation : undefined;
          }
        };
      }

      const host = deps.graphHost();
      const state = host?.diagnosticsStateFor(document);
      if (!host || state?.status !== "current" || state.owner !== "multi-document" ||
          state.documentVersion !== version) return "unavailable";
      // The authoring root is the authority, never the formal-output child.
      const snapshot: VscodeMultiDocumentDiagnosticSnapshot = state.snapshot;
      const { graph, compiled } = snapshot;
      if (snapshot.documentVersion !== version || snapshot.rootGeneration !== state.rootGeneration ||
          graph.rootSource.documentId !== graph.rootDocumentId ||
          graph.rootDocumentId !== deps.canonicalDocumentUri(document) ||
          graph.rootSource.normalizedSource !== source) return "unavailable";
      if (hasErrors(snapshot.diagnostics) || (compiled && hasErrors(compiled.diagnostics))) return "error";
      if (!graph.valid || !compiled || !isLastGoodDslDocument(compiled) ||
          compiled.document.evaluationLimitIndex !== undefined ||
          compiled.spans.sourceMap.source !== source ||
          compiled.spans.sourceMap.sourceRevision !== graph.rootSource.sourceRevision ||
          compiled.moduleRuntimeContext?.graph !== graph || !compiled.moduleRuntimeContext.valid) return "unavailable";

      const revalidate = () => host.isSavedGraphSnapshotCurrent(document, snapshot);
      return {
        version, source, authority: snapshot, owner: host, revalidate,
        evaluate: async () => {
          if (!(await revalidate())) return undefined;
          const elements = compiled.document.elements;
          const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined });
          const prepared = prepareRustEvaluation(elements, options);
          if (!prepared.rustEligible) return evaluateElementsReference(elements, options);
          try {
            return await evaluatePreparedRust(prepared, deps.rustTransport);
          } catch (error) {
            if (options.scalarProgram !== undefined || error instanceof ScalarOutputDecodeError) return undefined;
            return evaluateElementsReference(elements, options);
          }
        }
      };
    } catch {
      return "unavailable";
    }
  };

  const currentEntry = (document: vscode.TextDocument, captured: Capture): Entry | undefined => {
    const entry = entries.get(document);
    return entry && sameCapture(entry.capture, captured) ? entry : undefined;
  };

  return {
    statusFor(document: vscode.TextDocument, onChange?: () => void): VscodeOutputPreviewSourceValidity {
      const captured = capture(document);
      if (typeof captured === "string") return captured;
      const current = currentEntry(document, captured);
      if (current) return current.status;
      if (!onChange) return "pending";
      const entry: Entry = { capture: captured, status: "pending" };
      entries.set(document, entry);
      void captured.evaluate().catch(() => undefined).then(async result => {
        if (entries.get(document) !== entry) return;
        let status = validityOf(result);
        // An authored evaluation can outlive the saved bytes it was based on.
        // Check again before publishing a grant, even without a watcher event.
        if (status === "valid" && captured.revalidate &&
            !(await captured.revalidate().catch(() => false))) status = "unavailable";
        if (entries.get(document) !== entry) return;
        const latest = capture(document);
        if (typeof latest === "string" || !sameCapture(latest, captured)) {
          entries.delete(document);
          onChange();
          return;
        }
        entry.status = status;
        onChange();
      });
      return "pending";
    },
    async revalidate(document: vscode.TextDocument): Promise<boolean> {
      const captured = capture(document);
      if (typeof captured === "string" || currentEntry(document, captured)?.status !== "valid") return false;
      if (captured.revalidate && !(await captured.revalidate())) {
        if (currentEntry(document, captured)) entries.delete(document);
        return false;
      }
      const latest = capture(document);
      return typeof latest !== "string" && sameCapture(latest, captured) &&
        currentEntry(document, latest)?.status === "valid";
    },
    forget(document: vscode.TextDocument): void {
      entries.delete(document);
    }
  };
};

export type OutputPreviewExportValidity = ReturnType<typeof createOutputPreviewExportValidity>;
