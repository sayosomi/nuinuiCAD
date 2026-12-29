import * as vscode from "vscode";
import { mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { createNuiDiagnosticSourceProjection } from "@nuinuicad/nui-language";
import { defaultOutputExportPath, isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { buildEvaluationOptions } from "../../src/geometry/productionEvaluationContext";
import {
  evaluatePreparedRust,
  prepareRustEvaluation,
  type RustEvaluationTransport
} from "../../src/geometry/rustEvaluationRunner";
import { prepareSewingPng } from "../../src/node/sewingPng";
import { planSewingJson } from "../../src/output/sewingJson";
import { currentCompiledSemanticSnapshotFor, type NuiLanguageAnalysisSession } from "./languageAnalysisSession";
import { createTranslator, resolveLocale } from "./localization";
import type { VscodeMultiDocumentHost } from "./multiDocumentHost";
import { nativeShowQuickPick } from "./nativeQuickInput";
import { resolveOutputExportSavePath } from "./outputExportSavePath";
import { normalizedSourceFor } from "./sourceOffsetAdapter";

declare const __NUI_RESVG_WASM__: string;

const messages = {
  save: { en: "Save the .nui file and its imports before exporting.", ja: "先に .nui と参照先を保存してください。" },
  stale: {
    en: "The source or its imports changed or are still being analyzed. Retry export.",
    ja: "型紙や参照先が変更されたか、解析中です。解析後にもう一度実行してください。"
  },
  missing: {
    en: "Define an assembly to export sewing JSON.",
    ja: "縫製 JSON を出力するには assembly を定義してください。"
  },
  select: { en: "Select an assembly", ja: "出力する作品を選択してください" },
  export: { en: "Export Sewing JSON", ja: "縫製 JSON をエクスポート" },
  success: { en: "Saved {name}", ja: "{name} を保存しました。" },
  rust: { en: "This drawing cannot be evaluated by Rust.", ja: "Rust で評価できない作図があります。" },
  size: { en: "Sewing JSON exceeds 64 MiB.", ja: "縫製 JSON が 64 MiB を超えました。" },
  file: { en: "Choose a local file.", ja: "ローカルの保存先を選択してください。" }
};

export type SewingHost = {
  activeEditor: () => vscode.TextEditor | undefined;
  analysisFor: (document: vscode.TextDocument) => NuiLanguageAnalysisSession;
  graphHost: () => Pick<VscodeMultiDocumentHost, "diagnosticsStateFor" | "isSavedGraphSnapshotCurrent"
    | "isSewingInspectionCurrent" | "onDiagnosticsChanged" | "onSavedDiagnosticObservationChanged" | "hasPendingSavedPickGraphObservation"> | null;
  rust: RustEvaluationTransport;
};

// Keep all analysis, evaluation and image work behind command invocation.
export function registerSewingExport(host: SewingHost) {
  return vscode.commands.registerCommand("nuinuiCAD.exportSewingJson", async () => {
    try {
      await exportCurrent(host);
    } catch (error) {
      void vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error));
    }
  });
}

async function exportCurrent(host: SewingHost) {
  const t = createTranslator(messages, resolveLocale(vscode.env.language));
  const doc = host.activeEditor()?.document;
  if (
    !doc ||
    doc.uri.scheme !== "file" ||
    doc.languageId !== "nui" ||
    !doc.fileName.endsWith(".nui") ||
    doc.isDirty ||
    doc.isUntitled
  )
    throw Error(t("save"));
  const version = doc.version,
    source = normalizedSourceFor(doc.getText());
  const session = host.analysisFor(doc);
  const semantic = currentCompiledSemanticSnapshotFor(session, {
    normalizedSource: source,
    sourceRevision: session.getSourceRevision()
  });
  const graphHost = host.graphHost();
  const state = graphHost?.diagnosticsStateFor(doc);
  const graph = state?.status === "current" && state.owner === "multi-document" ? state.snapshot : undefined;
  const hasImports = semantic?.compiled.statements.some((s) => s.kind === "import" && !s.enclosing);
  if (!graph && (!semantic || hasImports)) throw Error(t("stale"));
  const compiled = graph ? graph.compiled : semantic?.compiled;
  const invalid =
    graph?.diagnostics.find((d) => d.severity === "error") ??
    compiled?.diagnostics.find((d) => d.severity === "error");
  if (invalid) {
    // Graph offsets belong to the document that supplied the diagnostic.
    // Never interpret positions in an imported file against the active editor.
    if (invalid.location && graph) {
      const { source, range } = invalid.location;
      const text = graph.graph.nodes.get(source.documentId)?.artifact.source.normalizedSource;
      const start = text !== undefined && createNuiDiagnosticSourceProjection(text).fromOffsets(range)?.start;
      if (start) {
        const file = basename(vscode.Uri.parse(String(source.documentId)).fsPath);
        throw Error(`${file}:${start.line + 1}:${start.character + 1} ${invalid.message}`);
      }
    } else if ("line" in invalid) {
      throw Error(`${basename(doc.fileName)}:${invalid.line}:${invalid.column} ${invalid.message}`);
    }
    throw Error(invalid.message);
  }
  if (
    !compiled ||
    !isLastGoodDslDocument(compiled) ||
    compiled.document.evaluationLimitIndex !== undefined ||
    compiled.spans.sourceMap.source !== source ||
    compiled.statements.some((s) => s.kind === "example")
  )
    throw Error(t("stale"));

  const unchanged = () =>
    !doc.isDirty &&
    !doc.isClosed &&
    doc.version === version &&
    host.activeEditor()?.document === doc &&
    normalizedSourceFor(doc.getText()) === source;
  function requireCurrent() {
    if (!unchanged()) throw Error(t("stale"));
    if (!graph) return;
    const latest = host.graphHost()?.diagnosticsStateFor(doc!);
    if (
      graphHost !== host.graphHost() ||
      latest?.status !== "current" ||
      latest.owner !== "multi-document" ||
      latest.snapshot !== graph
    )
      throw Error(t("stale"));
  }
  async function check() {
    requireCurrent();
    const bytes = await readFile(doc!.fileName);
    if (
      normalizedSourceFor(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) !== source ||
      (graph && !(await graphHost?.isSavedGraphSnapshotCurrent(doc!, graph)))
    )
      throw Error(t("stale"));
    requireCurrent();
  }

  const plans = compiled.sewingAssemblies ?? [];
  if (!plans.length) throw Error(t("missing"));
  await check();
  const name =
    plans.length === 1
      ? plans[0].source.name
      : await nativeShowQuickPick(
          plans.map((p) => p.source.name),
          { placeHolder: t("select") }
        );
  if (!name) return;
  const plan = plans.find((p) => p.source.name === name);
  if (!plan) throw Error(t("stale"));
  await check();
  const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined });
  const prepared = prepareRustEvaluation(compiled.document.elements, options);
  if (!prepared.rustEligible) throw Error(t("rust"));
  const evaluated = await evaluatePreparedRust(prepared, host.rust);
  const png = plan.textures.length
    ? await prepareSewingPng(async () => Buffer.from(__NUI_RESVG_WASM__, "base64"))
    : undefined;
  const data = JSON.stringify(planSewingJson(compiled, evaluated, name, png), null, 2) + "\n";
  if (Buffer.byteLength(data) > 64 * 1024 * 1024) throw Error(t("size"));
  await check();
  const extension = "sewing.json";
  const path = defaultOutputExportPath({ outputName: name, documentPath: doc.fileName, extension });
  requireCurrent();
  const selected = await vscode.window.showSaveDialog({
    defaultUri: vscode.Uri.file(path),
    filters: { "nuinuiCAD Sewing JSON": ["json"] },
    saveLabel: t("export")
  });
  if (!selected) return;
  if (selected.scheme !== "file") throw Error(t("file"));
  await check();
  const target = await resolveOutputExportSavePath({
    selected,
    extension,
    displayLanguage: vscode.env.language,
    window: vscode.window
  });
  if (!target) return;
  // Stage next to the destination. Never truncate an existing file on a
  // failed write or if the authoring graph changes while the picker is open.
  const staging = await mkdtemp(join(dirname(target), ".nui-sewing-"));
  try {
    const temp = join(staging, "result");
    await writeFile(temp, data, { flag: "wx" });
    await check();
    requireCurrent();
    await rename(temp, target);
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
  void vscode.window.showInformationMessage(t("success", { name: basename(target) }));
}
