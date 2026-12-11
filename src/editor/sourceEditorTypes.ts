import type { LineSplice } from "@nuinuicad/nui-language/document";
import type { ModuleSemanticTarget } from "@nuinuicad/nui-language";

export type ModuleSemanticCursorResolution =
  | { kind: "none" }
  | { kind: "target"; target: ModuleSemanticTarget }
  | { kind: "stale"; message: string };

/** Store-to-editor notification. CM implementation types must not cross this boundary. */
export type SourceUpdate =
  | { revision: number; kind: "editor" }
  | { revision: number; kind: "model-patch"; splices: readonly LineSplice[] }
  | {
      revision: number;
      kind: "text-insertion";
      originalSourceText: string;
      offset: number;
      insertedText: string;
      editorFrom: number;
      editorInsert: string;
    }
  | { revision: number; kind: "reset" };

export type SourceLineEnding = "lf" | "crlf" | "mixed";

export type SourceTextFormat = {
  lineEnding: SourceLineEnding;
  /** Mixed || lone-CR input is normalized only by a future direct editor commit. */
  normalizeToLfOnEditorCommit: boolean;
};
