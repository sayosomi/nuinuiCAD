import * as vscode from "vscode";
import { basename } from "node:path";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { buildEvaluationOptions } from "../../src/geometry/productionEvaluationContext";
import { evaluatePreparedRust, prepareRustEvaluation } from "../../src/geometry/rustEvaluationRunner";
import { inspectSeamLengths, type SeamLengthRow } from "../../src/output/sewingMeasurements";
import { currentCompiledSemanticSnapshotFor } from "./languageAnalysisSession";
import { createTranslator, resolveLocale, type Translator } from "./localization";
import { canonicalVscodeDocumentId } from "./multiDocumentHost";
import { nativeShowQuickPick } from "./nativeQuickInput";
import { normalizedSourceFor, vscodeRangeForNormalized } from "./sourceOffsetAdapter";
import type { SewingHost } from "./sewingExport";
import { seamLengthHtml } from "./sewingLengthView";

const messages = {
  title: { en: "Seam Lengths", ja: "縫い合わせ長" },
  pick: { en: "Select an assembly", ja: "作品を選択してください" },
  missing: { en: "No assembly in this source.", ja: "この文書に作品（assembly）がありません。" },
  removed: { en: "Assembly not found. Select an assembly again.", ja: "作品が見つかりません。作品を選び直してください。" },
  pending: { en: "Updating…", ja: "更新待ち…" },
  invalid: { en: "Current drawing unavailable.", ja: "現在の作図を解析できません。" },
  imports: { en: "Waiting for saved imports.", ja: "参照先の保存・再評価を待っています。" },
  rust: { en: "This drawing cannot be evaluated by Rust.", ja: "Rust で評価できない作図があります。" }
};

function snapshot(host: SewingHost, document: vscode.TextDocument) {
  const raw = document.getText(), version = document.version;
  const source = normalizedSourceFor(raw);
  const session = host.analysisFor(document);
  const revision = session.getSourceRevision();
  const local = currentCompiledSemanticSnapshotFor(session, { normalizedSource: source, sourceRevision: revision })?.compiled;
  const graphHost = host.graphHost();
  const state = graphHost?.diagnosticsStateFor(document);
  const published = state?.status === "current" && state.owner === "multi-document" ? state.snapshot : undefined;
  // A local sewing draft may also have an editor-only graph publication.
  // It has no saved dependency and cannot supply an export proof.
  const imported = !!published?.graph.dependencyFingerprints.size || !!local?.statements.some(s => s.kind === "import" && !s.enclosing);
  const graph = imported ? published : undefined;
  const compiled = graph ? graph.compiled : local;
  const dependency = (other: vscode.TextDocument) => other !== document && other.uri.scheme === "file" &&
    !!graph?.graph.nodes.has(canonicalVscodeDocumentId(other.uri));
  function current() {
    if (document.isClosed || document.version !== version || session.getSourceRevision() !== revision ||
        document.getText() !== raw || graphHost !== host.graphHost()) return false;
    if (!imported) return true;
    const latest = graphHost?.diagnosticsStateFor(document);
    return !!graph && latest?.status === "current" && latest.owner === "multi-document" && latest.snapshot === graph &&
      !graphHost?.hasPendingSavedPickGraphObservation(graph) &&
      !vscode.workspace.textDocuments.some(other => other.isDirty && dependency(other));
  }
  const invalid = graph?.diagnostics.find(d => d.severity === "error") ?? compiled?.diagnostics.find(d => d.severity === "error");
  const drawing = compiled?.unassignedReferenceDraft?.sewingOnly ? compiled.unassignedReferenceDraft.compiled : compiled;
  const plans = compiled?.sewingAssemblies ?? compiled?.sewingInspection ?? [];
  const waiting = imported && !graph && (state?.status === "building" || state?.status === "invalidated");
  const fresh = () => graph ? graphHost?.isSewingInspectionCurrent(document, graph) : current();
  return { plans, drawing, current, dependency, raw, source, waiting, imported, graph, fresh, invalid: invalid?.message };
}

export function registerSeamLengths(host: SewingHost): vscode.Disposable {
  const panels = new Map<vscode.TextDocument, ReturnType<typeof openPanel>>();
  const registered = vscode.commands.registerCommand("nuinuiCAD.showSeamLengths", async () => {
    const doc = host.activeEditor()?.document;
    if (!doc || doc.uri.scheme !== "file" || doc.languageId !== "nui" || !doc.fileName.endsWith(".nui")) return;
    const t = createTranslator(messages, resolveLocale(vscode.env.language));
    try {
      const version = doc.version;
      const state = snapshot(host, doc);
      const names = state.plans.map(p => p.source.name);
      if (!names.length && !state.waiting) {
        void vscode.window.showInformationMessage(state.invalid ?? t("missing"));
        return;
      }
      const selected = names.length > 1 ? await nativeShowQuickPick(names, { placeHolder: t("pick") }) : names[0];
      if (doc.isClosed || doc.version !== version || (!selected && names.length)) return;
      const existing = panels.get(doc);
      if (existing) existing.select(selected);
      else panels.set(doc, openPanel(host, doc, selected, t, () => panels.delete(doc)));
    } catch (error) {
      void vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error));
    }
  });
  return { dispose() {
    registered.dispose();
    for (const panel of panels.values()) panel.dispose();
    panels.clear();
  } };
}

function openPanel(host: SewingHost, doc: vscode.TextDocument, assembly: string | undefined, t: Translator, remove: () => void) {
  const panel = vscode.window.createWebviewPanel("nuinuiCAD.seamLengths", t("title"), vscode.ViewColumn.Beside,
    { enableScripts: true, localResourceRoots: [] });
  let generation = 0, disposed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let visible: { state: ReturnType<typeof snapshot>; rows: SeamLengthRow[] } | undefined;
  let dependency: (document: vscode.TextDocument) => boolean = () => false;
  let observed: ReturnType<typeof snapshot>["graph"];
  let last: object;
  const post = (status: string, rows?: SeamLengthRow[]) => {
    if (disposed) return;
    last = { generation, file: basename(doc.fileName), assembly, status, rows };
    void panel.webview.postMessage(last);
  };
  async function update(ticket: number) {
    if (disposed || generation !== ticket) return;
    const state = snapshot(host, doc);
    dependency = state.dependency;
    observed = state.graph;
    if (state.waiting) return;
    const drawing = state.drawing;
    if (!drawing || drawing.spans.sourceMap.source !== state.source || !isLastGoodDslDocument(drawing) ||
        drawing.document.evaluationLimitIndex !== undefined || drawing.statements.some(s => s.kind === "example")) {
      post(state.invalid ?? t("invalid"));
      return;
    }
    if (!state.current()) {
      post(state.invalid ?? t(state.imported ? "imports" : "invalid"));
      return;
    }
    if (!assembly && state.plans.length > 1) {
      const name = await nativeShowQuickPick(state.plans.map(p => p.source.name), { placeHolder: t("pick") });
      if (disposed || ticket !== generation || !state.current()) return;
      if (!name) { panel.dispose(); return; }
      assembly = name;
    }
    assembly ??= state.plans[0]?.source.name;
    const plan = state.plans.find(p => p.source.name === assembly);
    if (!plan) { post(state.invalid ?? t(state.plans.length ? "removed" : "missing")); return; }
    const options = buildEvaluationOptions({ compiledDocument: drawing, evaluationLimitIndex: undefined });
    const prepared = prepareRustEvaluation(drawing.document.elements, options);
    if (!prepared.rustEligible) { post(t("rust")); return; }
    const result = await evaluatePreparedRust(prepared, host.rust);
    if (disposed || generation !== ticket || !state.current()) return;
    const fresh = await state.fresh();
    if (disposed || generation !== ticket) return;
    if (!fresh || !state.current()) { post(t("imports")); return; }
    const rows = inspectSeamLengths(drawing, result, plan);
    visible = { state, rows };
    post(state.invalid ?? "", rows);
  }
  function refresh() {
    if (disposed) return;
    const ticket = ++generation;
    visible = undefined;
    post(t("pending"));
    clearTimeout(timer);
    timer = setTimeout(() => void update(ticket).catch(error => {
      if (ticket === generation) post(error instanceof Error ? error.message : String(error));
    }), 75);
  }
  const listeners = [
    vscode.workspace.onDidChangeTextDocument(e => {
      if (e.document === doc || dependency(e.document)) refresh();
    }),
    vscode.workspace.onDidCloseTextDocument(other => {
      if (other === doc) panel.dispose();
      else if (dependency(other)) refresh();
    }),
    host.graphHost()?.onDiagnosticsChanged(uri => { if (uri === doc.uri.toString()) refresh(); }),
    host.graphHost()?.onSavedDiagnosticObservationChanged(({ documentId, previousDocumentId }) => {
      if (observed && (observed.graph.dependencyFingerprints.has(documentId) ||
          observed.graph.dependencyFingerprints.has(previousDocumentId))) refresh();
    }),
    panel.webview.onDidReceiveMessage(async (msg: unknown) => {
      if (disposed || !msg || typeof msg !== "object" || !("type" in msg)) return;
      if (msg.type === "ready") { if (last) void panel.webview.postMessage(last); return; }
      if (msg.type !== "go" || !("generation" in msg) || msg.generation !== generation ||
          !("index" in msg) || typeof msg.index !== "number" || !Number.isSafeInteger(msg.index) ||
          !visible?.state.current()) return;
      const { state, rows } = visible;
      const row = rows[msg.index];
      if (!row || !await state.fresh() || disposed || msg.generation !== generation || !state.current()) return;
      const selection = vscodeRangeForNormalized(doc, state.raw, row.span);
      const viewColumn = vscode.window.visibleTextEditors.find(e => e.document === doc)?.viewColumn ?? vscode.ViewColumn.Beside;
      await vscode.window.showTextDocument(doc, { selection, viewColumn, preserveFocus: false });
    })
  ];
  panel.onDidDispose(() => {
    disposed = true;
    generation++;
    clearTimeout(timer);
    for (const listener of listeners) listener?.dispose();
    remove();
  });
  panel.webview.html = seamLengthHtml(resolveLocale(vscode.env.language));
  refresh();
  return {
    select(name?: string) { assembly = name; panel.reveal(); refresh(); },
    dispose() { panel.dispose(); }
  };
}
