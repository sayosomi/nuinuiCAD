import type { TextDocument, TextLine, Uri } from "vscode";

type SourcePositionTestDocument = TextDocument & {
  version: number;
  sourceText: string;
};

const unsupported = (): never => {
  throw new Error("This Source position fixture does not implement that VS Code operation.");
};

export const sourcePositionTestDocument = (
  version = 1,
  sourceText = "",
  path = "/pattern.nui"
): SourcePositionTestDocument => {
  const uri: Uri = {
    scheme: "file",
    authority: "",
    path,
    fsPath: path,
    query: "",
    fragment: "",
    with: unsupported,
    toString: () => `file://${path}`,
    toJSON: () => ({ scheme: "file", authority: "", path, query: "", fragment: "" })
  };

  return {
    uri,
    fileName: path,
    isUntitled: false,
    languageId: "nui",
    encoding: "utf8",
    version,
    isDirty: false,
    isClosed: false,
    save: unsupported,
    eol: 1,
    sourceText,
    get lineCount() { return this.sourceText.split(/\r?\n/).length; },
    lineAt(position): TextLine {
      const lineNumber = typeof position === "number" ? position : position.line;
      const text = this.sourceText.split(/\r?\n/)[lineNumber] ?? "";
      const firstNonWhitespace = text.search(/\S/);
      return {
        lineNumber,
        text,
        get range(): never { return unsupported(); },
        get rangeIncludingLineBreak(): never { return unsupported(); },
        firstNonWhitespaceCharacterIndex: firstNonWhitespace < 0 ? text.length : firstNonWhitespace,
        isEmptyOrWhitespace: firstNonWhitespace < 0
      };
    },
    offsetAt: unsupported,
    positionAt: unsupported,
    getText(range) { return range === undefined ? this.sourceText : unsupported(); },
    getWordRangeAtPosition: unsupported,
    validateRange: unsupported,
    validatePosition: unsupported
  };
};
