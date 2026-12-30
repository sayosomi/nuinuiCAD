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

type Canvas = {
  open: (document: vscode.TextDocument) => Promise<boolean>;
  show: (document: vscode.TextDocument, graph: ReturnType<typeof snapshot>["graph"],
    traces?: SeamLengthRow["traces"], fit?: boolean) => "closed" | "pending" | "off" | "shown";
};

export function registerSeamLengths(host: SewingHost, canvas: Canvas) {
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
      else panels.set(doc, openPanel(host, canvas, doc, selected, t, () => panels.delete(doc)));
    } catch (error) {
      void vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error));
    }
  });
  return { canvasChanged(doc: vscode.TextDocument) { panels.get(doc)?.canvasChanged(); }, dispose() {
    registered.dispose();
    for (const panel of panels.values()) panel.dispose();
    panels.clear();
  } };
}

function openPanel(host: SewingHost, canvas: Canvas, doc: vscode.TextDocument, assembly: string | undefined, t: Translator, remove: () => void) {
  const panel = vscode.window.createWebviewPanel("nuinuiCAD.seamLengths", t("title"), vscode.ViewColumn.Beside,
    { enableScripts: true, localResourceRoots: [] });
  let generation = 0, disposed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let visible: { state: ReturnType<typeof snapshot>; rows: SeamLengthRow[] } | undefined;
  let dependency: (document: vscode.TextDocument) => boolean = () => false;
  let observed: ReturnType<typeof snapshot>["graph"];
  let last: object;
  let action = 0;
  let active: { name: string; insert?: string; side: "both" | "first" | "second" } | undefined;
  let shown = false;
  function clear() {
    action++;
    if (shown) canvas.show(doc, undefined);
    shown = false;
  }
  async function highlight(fit = false) {
    if (!visible || !active || disposed) return;
    const { state, rows } = visible;
    const ticket = ++action;
    const row = rows.find(r => r.name === active!.name);
    const target = active.insert === undefined ? row : row?.inserts.find(i => i.name === active!.insert);
    const side = active.side;
    const traces = target?.traces?.filter(({ role }) => side === "both" ||
      (side === "first" ? role === "a" || role === "root" : role === "b" || role === "host"));
    let fresh = false;
    if (traces?.length && state.current()) {
      try { fresh = !!await state.fresh(); }
      catch { fresh = false; }
    }
    if (disposed || action !== ticket) return;
    let status = "invalid";
    if (fresh && state.current()) {
      status = canvas.show(doc, state.graph, traces, fit);
      if (status === "shown") shown = true;
      else clear();
    } else clear();
    void panel.webview.postMessage({ type: "highlightStatus", generation, status });
  }
  function requestHighlight(fit = false) {
    void highlight(fit);
  }
  const post = (status: string, rows?: SeamLengthRow[]) => {
    if (disposed) return;
    // Geometry stays on the host. The list sends only row identities
    // for this exact generation, never Canvas coordinates.
    const summary = rows?.map(row => ({
      ...row, traces: undefined, inserts: row.inserts.map(item => ({ ...item, traces: undefined }))
    }));
    last = { generation, file: basename(doc.fileName), assembly, status, rows: summary };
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
    clear();
    // Only the list can confirm that highlighting is still enabled
    // when the next generation is displayed.
    active = undefined;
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
      if (msg.type === "ready") {
        if (last) void panel.webview.postMessage(last);
        active = undefined;
        clear();
        return;
      }
      // Escape revokes the panel's intent even while a replacement
      // generation is on its way to this webview.
      if (msg.type === "clear") { active = undefined; clear(); return; }
      if (!("generation" in msg) || msg.generation !== generation) return;
      if (msg.type === "open") {
        if (!doc.isClosed && await canvas.open(doc)) requestHighlight();
        return;
      }
      if (msg.type === "highlight" && visible && "index" in msg && typeof msg.index === "number" &&
          Number.isSafeInteger(msg.index) && "side" in msg &&
          (msg.side === "both" || msg.side === "first" || msg.side === "second")) {
        const row = visible.rows[msg.index];
        const child = "insert" in msg && typeof msg.insert === "number" && Number.isSafeInteger(msg.insert)
          ? row?.inserts[msg.insert] : undefined;
        if (!row || ("insert" in msg && !child)) return;
        clear();
        active = { name: row.name, insert: child?.name, side: msg.side };
        requestHighlight("fit" in msg && msg.fit === true);
        return;
      }
      if (msg.type !== "go" ||
          !("index" in msg) || typeof msg.index !== "number" || !Number.isSafeInteger(msg.index) ||
          !visible?.state.current()) return;
      const { state, rows } = visible;
      const parent = rows[msg.index];
      const row = "insert" in msg
        ? typeof msg.insert === "number" && Number.isSafeInteger(msg.insert) && parent?.inserts[msg.insert]
        : parent;
      if (!row || !await state.fresh() || disposed || msg.generation !== generation || !state.current()) return;
      const selection = vscodeRangeForNormalized(doc, state.raw, row.span);
      const viewColumn = vscode.window.visibleTextEditors.find(e => e.document === doc)?.viewColumn ?? vscode.ViewColumn.Beside;
      await vscode.window.showTextDocument(doc, { selection, viewColumn, preserveFocus: false });
    })
  ];
  panel.onDidDispose(() => {
    clear();
    disposed = true;
    generation++;
    clearTimeout(timer);
    for (const listener of listeners) listener?.dispose();
    remove();
  });
  panel.webview.html = seamLengthHtml(resolveLocale(vscode.env.language));
  refresh();
  return {
    canvasChanged() { requestHighlight(); },
    select(name?: string) {
      if (name !== assembly) active = undefined;
      assembly = name;
      panel.reveal();
      refresh();
    },
    dispose() { panel.dispose(); }
  };
}
