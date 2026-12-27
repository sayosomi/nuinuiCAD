import type { WebviewPanel } from "vscode";

/**
 * The Canvas is owned by the native custom editor provider. Requests to open
 * it may share a pending native open, but a URI alone never identifies the
 * TextDocument incarnation that a caller is allowed to use.
 */
export type CanvasCustomEditorLifecycleHost<Document, Panel, Session, OpenConfig> = {
  key: (document: Document) => string;
  isLiveDocument: (document: Document) => boolean;
  currentSession: (key: string) => Session | undefined;
  documentForSession: (session: Session) => Document;
  openNative: (document: Document, preserveFocus: boolean) => PromiseLike<unknown>;
  reveal: (session: Session, preserveFocus: boolean) => void;
  initialize: (document: Document, panel: Panel, config?: OpenConfig) => Session | undefined;
  disposePanel: (panel: Panel) => void;
};

type Pending<Document, Session, Config> = {
  document: Document;
  config?: Config;
  result: Promise<Session | undefined>;
};

export const createCanvasCustomEditorLifecycle = <Document, Panel, Session, Config>(
  host: CanvasCustomEditorLifecycleHost<Document, Panel, Session, Config>
) => {
  const pending = new Map<string, Pending<Document, Session, Config>>();
  const current = (document: Document): Session | undefined => {
    if (!host.isLiveDocument(document)) return undefined;
    const session = host.currentSession(host.key(document));
    return session && host.documentForSession(session) === document ? session : undefined;
  };

  const open = async (document: Document, preserveFocus = false, config?: Config): Promise<Session | undefined> => {
    if (!host.isLiveDocument(document)) return undefined;
    const key = host.key(document);
    const existing = host.currentSession(key);
    if (existing) {
      if (host.documentForSession(existing) !== document || config !== undefined) return undefined;
      host.reveal(existing, preserveFocus);
      return current(document);
    }
    const inFlight = pending.get(key);
    if (inFlight) {
      if (inFlight.document !== document || config !== undefined || inFlight.config !== undefined) return undefined;
      const resolved = await inFlight.result;
      if (!resolved || current(document) !== resolved) return undefined;
      if (!preserveFocus) host.reveal(resolved, false);
      return current(document);
    }

    // Publish the exact pending document before invoking openWith; the provider
    // can resolve synchronously in a host or asynchronously in VS Code.
    let settle!: (session: Session | undefined) => void;
    const request: Pending<Document, Session, Config> = {
      document, config,
      result: new Promise<Session | undefined>(resolve => { settle=resolve; })
    };
    pending.set(key, request);
    void (async () => {
      let resolved: Session | undefined;
      try {
        await host.openNative(document, preserveFocus);
        if (pending.get(key) === request) resolved=current(document);
      } catch {
        // Failed/cancelled native open has no authority to edit.
      } finally {
        if (pending.get(key) === request) pending.delete(key);
        settle(resolved);
      }
    })();
    return request.result;
  };

  const resolve = (document: Document, panel: Panel, cancelled: boolean): Session | undefined => {
    const key = host.key(document);
    const request = pending.get(key);
    if (cancelled || !host.isLiveDocument(document) ||
        (request !== undefined && request.document !== document) || host.currentSession(key) !== undefined) {
      host.disposePanel(panel);
      return undefined;
    }
    try {
      const session=host.initialize(document,panel,request?.config);
      if(!session)host.disposePanel(panel);
      return session;
    } catch(error) {
      host.disposePanel(panel);
      throw error;
    }
  };

  const retireDocument = (document: Document) => {
    const key = host.key(document);
    if (pending.get(key)?.document === document) pending.delete(key);
  };

  return { open, resolve, retireDocument };
};

/** Revealing a live native custom editor must not specify Beside: VS Code
 * can create a second editor tab when asked to move the existing panel. */
export const revealExistingCanvas = (panel: Pick<WebviewPanel,"reveal"|"viewColumn">, preserveFocus = false): void =>
  panel.reveal(panel.viewColumn,preserveFocus);
