/**
 * Small CM-independent bridge used by document mutations && file lifecycle code.
 * Only the currently mounted source editor may register a session.
 */
export type FlushReason =
  | "blur"
  | "command"
  | "command-line-confirm"
  | "canvas-pointerdown"
  | "model-mutation"
  | "save"
  | "unsaved-guard";

export type SourceEditFlushResult = "clean" | "flushed" | "blocked-composition";

export type FoldedSourceMove = {
  direction: -1 | 1;
  elementId: string;
  sourceRevision: number;
  sourceText: string;
  isCurrent: () => boolean;
};

export type SourceEditSession = {
  hasPendingText: () => boolean;
  isComposing: () => boolean;
  flush: (reason: FlushReason) => SourceEditFlushResult;
  /** Editor-native value commands resolve && commit against the current CM buffer. */
  stepValue?: (direction: 1 | -1) => boolean;
  /** Starts the matching Canvas picker for the current complete parameter-value selection. */
  startPickFromSelection?: () => boolean;
  /** A one-use grant owned by the focused Source editor's key handler. */
  consumeFoldedSourceMove?: (context: object, direction: -1 | 1) => FoldedSourceMove | undefined;
};

let activeSession: SourceEditSession | null = null;

export const registerSourceEditSession = (session: SourceEditSession) => {
  activeSession = session;
  return () => {
    if (activeSession === session) activeSession = null;
  };
};

export const sourceEditSession = {
  hasPendingText: () => activeSession?.hasPendingText() ?? false,
  isComposing: () => activeSession?.isComposing() ?? false,
  flush: (reason: FlushReason): SourceEditFlushResult => activeSession?.flush(reason) ?? "clean",
  stepValue: (direction: 1 | -1) => activeSession?.stepValue?.(direction) ?? false,
  startPickFromSelection: () => activeSession?.startPickFromSelection?.() ?? false,
  consumeFoldedSourceMove: (context: object | undefined, direction: -1 | 1) =>
    context && activeSession?.consumeFoldedSourceMove?.(context, direction)
};
