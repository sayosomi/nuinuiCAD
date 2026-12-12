import * as vscode from "vscode";
import { createLanguageAnalysisSession, type NuiLanguageAnalysisSession } from "./languageAnalysisSession";

type Snapshot = { uri: string; version: number; rawSource: string };
type Entry = {
  snapshot: Snapshot;
  state:
    | { kind: "syncing"; previous?: NuiLanguageAnalysisSession }
    | { kind: "current"; session: NuiLanguageAnalysisSession }
    | { kind: "failed"; error: unknown };
};

export type OpenDocumentAnalysisRegistry = ReturnType<typeof createOpenDocumentAnalysisRegistry>;

/** Own the local compiler and runtime diagnostic sidecar for one open lifetime.
 * Graph consumers still own their independent saved/dirty graph artifacts. */
export const createOpenDocumentAnalysisRegistry = (options?: Parameters<typeof createLanguageAnalysisSession>[1]) => {
  const entries = new Map<vscode.TextDocument, Entry>();
  const closed = new WeakSet<vscode.TextDocument>();
  let disposed = false;
  const isOpen = (document: vscode.TextDocument) =>
    !disposed && !closed.has(document) && vscode.workspace.textDocuments.includes(document);

  const clearEntry = (entry: Entry | undefined) => {
    const state = entry?.state;
    if (state?.kind === "current") state.session.clearRuntimeDiagnostics();
    else if (state?.kind === "syncing") state.previous?.clearRuntimeDiagnostics();
  };

  const subscriptions: vscode.Disposable[] = [];
  const start = () => {
    if (disposed || subscriptions.length > 0) return;
    subscriptions.push(
      vscode.workspace.onDidOpenTextDocument(document => {
        if (vscode.workspace.textDocuments.includes(document)) closed.delete(document);
      }),
      vscode.workspace.onDidCloseTextDocument(document => {
        closed.add(document);
        clearEntry(entries.get(document));
        entries.delete(document);
      })
    );
  };

  const matchesSnapshot = (document: vscode.TextDocument, snapshot: Snapshot) =>
    isOpen(document) && document.uri.toString() === snapshot.uri && document.version === snapshot.version;

  const peekWithSource = (document: vscode.TextDocument) => {
    const entry = entries.get(document);
    if (entry?.state.kind !== "current" || !matchesSnapshot(document, entry.snapshot)) return undefined;
    try {
      const rawSource = document.getText();
      return rawSource === entry.snapshot.rawSource && matchesSnapshot(document, entry.snapshot)
        ? { rawSource, session: entry.state.session }
        : undefined;
    } catch {
      return undefined;
    }
  };

  const getOrSync = (document: vscode.TextDocument): NuiLanguageAnalysisSession => {
    const uri = document.uri.toString();
    const version = document.version;
    if (!isOpen(document)) throw new Error("Local analysis requires the current opened document.");
    const previous = entries.get(document);
    if (previous?.snapshot.uri === uri && previous.snapshot.version === version && previous.state.kind === "failed") {
      throw previous.state.error;
    }
    if (previous?.state.kind === "syncing") throw new Error("Local document analysis is already running.");
    const rawSource = document.getText();
    const snapshot = { uri, version, rawSource };
    if (!matchesSnapshot(document, snapshot)) throw new Error("The opened document changed before local analysis.");
    if (previous?.snapshot.uri === uri && previous.snapshot.rawSource === rawSource) {
      if (previous.state.kind === "failed") {
        previous.snapshot = snapshot;
        throw previous.state.error;
      }
      if (previous.state.kind === "current") {
        previous.snapshot = snapshot;
        return previous.state.session;
      }
    }
    const session = previous?.snapshot.uri === uri && previous.state.kind === "current"
      ? previous.state.session
      : undefined;
    const entry: Entry = { snapshot, state: { kind: "syncing", previous: session } };
    entries.set(document, entry);
    let next: NuiLanguageAnalysisSession;
    try {
      if (session) {
        session.replaceSource(rawSource);
        next = session;
      } else {
        next = createLanguageAnalysisSession(rawSource, options);
      }
    } catch (error) {
      if (entries.get(document) === entry) {
        if (matchesSnapshot(document, snapshot)) entry.state = { kind: "failed", error };
        else entries.delete(document);
        session?.clearRuntimeDiagnostics();
      }
      throw error;
    }
    if (entries.get(document) !== entry || !matchesSnapshot(document, snapshot)) {
      if (entries.get(document) === entry) entries.delete(document);
      next.clearRuntimeDiagnostics();
      throw new Error("The opened document changed during local analysis.");
    }
    entry.state = { kind: "current", session: next };
    return next;
  };

  return {
    start,
    isOpen,
    getOrSync,
    peek: (document: vscode.TextDocument) => peekWithSource(document)?.session,
    peekWithSource,
    // For a synchronous caller that has already captured raw TextDocument
    // text. Match the same open object, version and registered snapshot.
    peekWithCapturedSource(document: vscode.TextDocument, rawSource: string) {
      const entry = entries.get(document);
      return entry?.state.kind === "current" && entry.snapshot.rawSource === rawSource &&
        matchesSnapshot(document, entry.snapshot) ? entry.state.session : undefined;
    },
    clearRuntimeDiagnostics(document: vscode.TextDocument) {
      if (isOpen(document)) clearEntry(entries.get(document));
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const subscription of subscriptions.splice(0)) subscription.dispose();
      for (const entry of entries.values()) clearEntry(entry);
      entries.clear();
    }
  };
};
