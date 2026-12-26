import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  textDocuments: [] as TestDocument[],
  applyEdit: vi.fn(),
  showQuickPick: vi.fn(),
  showInformationMessage: vi.fn().mockResolvedValue(undefined)
}));

vi.mock("vscode", () => {
  class Position {
    constructor(public readonly line: number, public readonly character: number) {}
  }
  class Range {
    constructor(public readonly start: Position, public readonly end: Position) {}
  }
  class Diagnostic {
    code?: string | number;
    source?: string;

    constructor(
      public readonly range: Range,
      public message: string,
      public readonly severity: number
    ) {}
  }
  class CodeAction {
    diagnostics?: Diagnostic[];
    isPreferred?: boolean;
    command?: { command: string; title: string; arguments?: unknown[] };

    constructor(public readonly title: string, public readonly kind: string) {}
  }
  class WorkspaceEdit {
    readonly edits: Array<{ uri: unknown; range: Range; newText: string }> = [];

    replace(uri: unknown, range: Range, newText: string): void {
      this.edits.push({ uri, range, newText });
    }
  }
  return {
    env: { language: "en" },
    window: { showQuickPick: mocks.showQuickPick, showInformationMessage: mocks.showInformationMessage },
    workspace: {
      get textDocuments() {
        return mocks.textDocuments;
      },
      applyEdit: mocks.applyEdit
    },
    CodeActionKind: { QuickFix: "quickfix" },
    Position,
    Range,
    Diagnostic,
    CodeAction,
    WorkspaceEdit
  };
// @ts-expect-error Vitest's runtime supports the virtual-module options used here.
}, { virtual: true });

import * as vscode from "vscode";
import { createLanguageAnalysisSession } from "./languageAnalysisSession";
import { diagnosticMessageFor } from "./diagnosticLocalization";
import {
  createNuiTypoQuickFixApplyHandler,
  createNuiTypoQuickFixProvider,
  NUI_TYPO_QUICK_FIX_APPLY_COMMAND,
  nuiTypoQuickFixSelector
} from "./typoQuickFixProvider";

type TestDocument = {
  fileName: string;
  version: number;
  uri: { scheme: string; toString: () => string };
  getText: () => string;
  positionAt: (offset: number) => vscode.Position;
  setSourceText: (source: string) => void;
};

const lineStartsFor = (source: string): number[] => {
  const starts = [0];
  for (const match of source.matchAll(/\r?\n/g)) starts.push((match.index ?? 0) + match[0].length);
  return starts;
};

const documentFor = (
  source: string,
  fileName = "/tmp/typo.nui",
  uri = `file://${fileName}`
): TestDocument => {
  let currentSource = source;
  return {
    fileName,
    version: 1,
    uri: { scheme: uri.startsWith("file:") ? "file" : "untitled", toString: () => uri },
    getText: () => currentSource,
    positionAt: (offset) => {
      const starts = lineStartsFor(currentSource);
      const clampedOffset = Math.min(Math.max(offset, 0), currentSource.length);
      let line = 0;
      while (line + 1 < starts.length && starts[line + 1]! <= clampedOffset) line += 1;
      return new vscode.Position(line, clampedOffset - starts[line]!);
    },
    setSourceText: (nextSource) => { currentSource = nextSource; }
  };
};

const diagnosticFor = (
  document: TestDocument,
  code: string
): vscode.Diagnostic => {
  const session = createLanguageAnalysisSession(document.getText());
  const compiler = session.getDiagnostics().find((diagnostic) => diagnostic.code === code);
  if (!compiler) throw new Error(`missing ${code} diagnostic`);
  const diagnostic = new vscode.Diagnostic(
    new vscode.Range(
      new vscode.Position(compiler.range.start.line, compiler.range.start.character),
      new vscode.Position(compiler.range.end.line, compiler.range.end.character)
    ),
    compiler.message,
    0
  );
  diagnostic.code = compiler.code;
  diagnostic.source = compiler.source;
  return diagnostic;
};

const providerFor = (document: TestDocument, language = "en") => {
  const session = createLanguageAnalysisSession(document.getText());
  const provider = createNuiTypoQuickFixProvider(() => session, () => language);
  const apply = createNuiTypoQuickFixApplyHandler(() => session, () => language);
  return { session, provider, apply };
};

const actionsFor = (
  document: TestDocument,
  code: string,
  language = "en",
  diagnostics: vscode.Diagnostic[] = [diagnosticFor(document, code)]
) => {
  const { provider, ...rest } = providerFor(document, language);
  const actions = provider.provideCodeActions(
    document as unknown as vscode.TextDocument,
    diagnostics[0]!.range,
    { diagnostics } as unknown as vscode.CodeActionContext,
    undefined as never
  ) as vscode.CodeAction[];
  return { actions, ...rest };
};

const payloadFor = (action: vscode.CodeAction): Record<string, unknown> => {
  if (!action.command || action.command.command !== NUI_TYPO_QUICK_FIX_APPLY_COMMAND) {
    throw new Error("expected internal typo Quick Fix command");
  }
  return action.command.arguments?.[0] as Record<string, unknown>;
};

afterEach(() => {
  mocks.textDocuments.length = 0;
  mocks.applyEdit.mockReset();
  mocks.applyEdit.mockResolvedValue(true);
  mocks.showQuickPick.mockReset().mockImplementation(async (items: unknown[]) => items[0]);
  mocks.showInformationMessage.mockClear();
});

describe("VS Code typo Quick Fix provider", () => {
  it("uses a file-backed selector and localized unique action without depending on diagnostic message", () => {
    const source = [
      "nui 1",
      "const width: number = 10",
      "const result: number = widht"
    ].join("\n");
    const document = documentFor(source);
    mocks.textDocuments.push(document);
    const diagnostic = diagnosticFor(document, "undefined-binding");
    diagnostic.message = "localized or otherwise changed message";

    const en = actionsFor(document, "undefined-binding", "en", [diagnostic]).actions;
    const ja = actionsFor(document, "undefined-binding", "ja", [diagnostic]).actions;

    expect(nuiTypoQuickFixSelector).toEqual({ language: "nui", scheme: "file" });
    expect(en.map((action) => action.title)).toEqual(["Search for typo corrections..."]);
    expect(ja.map((action) => action.title)).toEqual(["誤記の修正候補を検索..."]);
    expect(en[0]?.isPreferred).toBe(false);
    expect(en[0]?.diagnostics).toEqual([diagnostic]);
  });

  it("shows every eligible candidate in query order only after the single search action", async () => {
    const source = [
      "nui 1",
      "const alpha: number = 1",
      "const alphi: number = 2",
      "const result: number = alhpa"
    ].join("\n");
    const document = documentFor(source);
    mocks.textDocuments.push(document);

    const { actions, apply } = actionsFor(document, "undefined-binding");
    expect(actions.map(action => action.title)).toEqual(["Search for typo corrections..."]);
    expect(actions[0]?.isPreferred).toBe(false);
    expect(mocks.showQuickPick).not.toHaveBeenCalled();
    mocks.showQuickPick.mockImplementationOnce(async items => items[1]);
    await apply(payloadFor(actions[0]!));
    expect(mocks.showQuickPick.mock.calls[0]?.[0]).toEqual([{ label: "alpha" }, { label: "alphi" }]);
    expect(mocks.applyEdit.mock.calls[0]?.[0].edits[0].newText).toBe("alphi");
  });

  it("routes only by source, stable code, and exact range", () => {
    const document = documentFor("nui 1\npont P = coordinate(x: 0, y: 0)\n");
    mocks.textDocuments.push(document);

    const wrongSource = diagnosticFor(document, "unknown-dsl-keyword");
    wrongSource.source = "other";
    expect(actionsFor(document, "unknown-dsl-keyword", "en", [wrongSource]).actions).toEqual([]);

    const wrongCode = diagnosticFor(document, "unknown-dsl-keyword");
    wrongCode.code = "unknown-type";
    expect(actionsFor(document, "unknown-dsl-keyword", "en", [wrongCode]).actions).toEqual([]);

    const wrongRange = diagnosticFor(document, "unknown-dsl-keyword");
    wrongRange.range = new vscode.Range(new vscode.Position(1, 1), new vscode.Position(1, 5));
    expect(actionsFor(document, "unknown-dsl-keyword", "en", [wrongRange]).actions).toEqual([]);
  });

  it("leaves diagnostics localized without searching or adding a suffix", () => {
    const uniqueSource = [
      "nui 1",
      "const width: number = 10",
      "const result: number = widht"
    ].join("\n");
    const unique = createLanguageAnalysisSession(uniqueSource);
    const en = unique.getDiagnostics()
      .find((diagnostic) => diagnostic.code === "undefined-binding");
    const ja = unique.getDiagnostics()
      .find((diagnostic) => diagnostic.code === "undefined-binding");
    expect(en && diagnosticMessageFor(en, "en")).not.toContain("Did you mean");
    expect(ja && diagnosticMessageFor(ja, "ja")).not.toContain("のことですか");

    const multipleSource = [
      "nui 1",
      "const alpha: number = 1",
      "const alphi: number = 2",
      "const result: number = alhpa"
    ].join("\n");
    const multiple = createLanguageAnalysisSession(multipleSource);
    const base = multiple.getDiagnostics().find((diagnostic) => diagnostic.code === "undefined-binding");
    const projected = multiple.getDiagnostics()
      .find((diagnostic) => diagnostic.code === "undefined-binding");
    expect(projected?.message).toBe(base?.message);
    expect(projected?.suffixPresentation).toBeUndefined();
  });

  it("edits only the exact typo token, inside a bare reference in a CRLF document", async () => {
    const normalized = [
      "nui 1",
      "const seamAllowance: number = 10",
      "const result: number = seamAlowance"
    ].join("\n");
    const source = normalized.replace(/\n/g, "\r\n");
    const document = documentFor(source, "/tmp/crlf.nui");
    mocks.textDocuments.push(document);
    const { actions, apply } = actionsFor(document, "undefined-binding");

    await apply(payloadFor(actions[0]!));

    expect(mocks.applyEdit).toHaveBeenCalledTimes(1);
    const edit = mocks.applyEdit.mock.calls[0]?.[0] as { edits: Array<{ range: vscode.Range; newText: string }> };
    expect(edit.edits).toHaveLength(1);
    expect(edit.edits[0]?.newText).toBe("seamAllowance");
    expect(edit.edits[0]?.range.start).toEqual({
      line: 2,
      character: "const result: number = ".length
    });
    expect(edit.edits[0]?.range.end).toEqual({
      line: 2,
      character: "const result: number = seamAlowance".length
    });
  });

  it("fails closed for document/version/session/compile identity, raw source and forged picker selection", async () => {
    const source = "nui 1\npont P = coordinate(x: 0, y: 0)\n";

    const versionDocument = documentFor(source, "/tmp/version.nui");
    mocks.textDocuments.push(versionDocument);
    const versionCase = actionsFor(versionDocument, "unknown-dsl-keyword");
    versionDocument.version = 2;
    await versionCase.apply(payloadFor(versionCase.actions[0]!));

    const rawDocument = documentFor(source, "/tmp/raw.nui");
    mocks.textDocuments.push(rawDocument);
    const rawCase = actionsFor(rawDocument, "unknown-dsl-keyword");
    rawDocument.setSourceText(source.replace("pont", "pomt"));
    await rawCase.apply(payloadFor(rawCase.actions[0]!));

    const revisionDocument = documentFor(source, "/tmp/revision.nui");
    mocks.textDocuments.push(revisionDocument);
    const revisionCase = actionsFor(revisionDocument, "unknown-dsl-keyword");
    const revisionPayload = payloadFor(revisionCase.actions[0]!);
    revisionPayload.sourceRevision = (revisionPayload.sourceRevision as number) + 1;
    await revisionCase.apply(revisionPayload);

    const diagnosticDocument = documentFor(source, "/tmp/diagnostic.nui");
    mocks.textDocuments.push(diagnosticDocument);
    const diagnosticCase = actionsFor(diagnosticDocument, "unknown-dsl-keyword");
    vi.spyOn(diagnosticCase.session, "quickFixes").mockReturnValue([]);
    await diagnosticCase.apply(payloadFor(diagnosticCase.actions[0]!));

    const tamperedDocument = documentFor(source, "/tmp/tampered.nui");
    mocks.textDocuments.push(tamperedDocument);
    const tamperedCase = actionsFor(tamperedDocument, "unknown-dsl-keyword");
    for (const field of ["documentIdentity", "sessionIdentity", "compilationIdentity"]) {
      const tampered = structuredClone(payloadFor(tamperedCase.actions[0]!));
      tampered[field] = -1;
      await tamperedCase.apply(tampered);
    }
    mocks.showQuickPick.mockImplementationOnce(async () => ({ label: "point" }));
    await tamperedCase.apply(payloadFor(tamperedCase.actions[0]!));
    expect(mocks.applyEdit).not.toHaveBeenCalled();
  });

  it("ignores unsupported documents", () => {
    const document = documentFor("nui 1\npont P = coordinate(x: 0, y: 0)\n", "/tmp/typo.txt");
    mocks.textDocuments.push(document);
    expect(actionsFor(document, "unknown-dsl-keyword").actions).toEqual([]);
  });
});

it.each(["edited", "closed/reopened", "different session", "new search", "different compilation", "changed candidate identity"] as const)(
  "rejects an old picker result after %s", async (change) => {
    const source = "nui 1\nconst width: number = 10\nconst result: number = widht";
    const doc = documentFor(source);
    let session = createLanguageAnalysisSession(source);
    mocks.textDocuments.push(doc);
    const provider = createNuiTypoQuickFixProvider(() => session);
    const apply = createNuiTypoQuickFixApplyHandler(() => session);
    const diagnostic = diagnosticFor(doc, "undefined-binding");
    const result = provider.provideCodeActions(doc as unknown as vscode.TextDocument,
      diagnostic.range, { diagnostics: [diagnostic], triggerKind: 1, only: undefined },
      { isCancellationRequested: false } as vscode.CancellationToken) as vscode.CodeAction[];
    const payload = payloadFor(result[0]!);
    let finish!: () => void;
    mocks.showQuickPick.mockImplementationOnce((items: unknown[]) => new Promise(resolve => {
      finish = () => resolve(items[0]);
    }));
    const pending = apply(payload);
    expect(mocks.showQuickPick).toHaveBeenCalledTimes(1);
    if (change === "edited") doc.setSourceText(source.replace("10", "11"));
    else if (change === "closed/reopened") mocks.textDocuments[0] = documentFor(source);
    else if (change === "different session") session = createLanguageAnalysisSession(source);
    else if(change==="different compilation"){
      vi.spyOn(session,"quickFixCompilationIdentity").mockReturnValue({} as ReturnType<typeof session.quickFixCompilationIdentity>);
    }else if(change==="changed candidate identity"){
      const currentPlans=session.quickFixes.bind(session);
      vi.spyOn(session,"quickFixes").mockImplementation(input=>currentPlans(input).map(plan=>
        plan.kind==="typo-suggestion"?{...plan,candidate:{...plan.candidate,identity:"different-owner"}}:plan));
    }else {
      mocks.showQuickPick.mockResolvedValueOnce(undefined);
      await apply(payload);
      expect(mocks.showQuickPick).toHaveBeenCalledTimes(2);
    }
    finish();
    await pending;
    expect(mocks.applyEdit).not.toHaveBeenCalled();
  }
);

it("reports no candidates only after explicit search and never opens a picker", async () => {
  const doc = documentFor("nui 1\nconst result: number = zxqvph");
  mocks.textDocuments.push(doc);
  const { actions, apply } = actionsFor(doc, "undefined-binding");
  expect(actions).toHaveLength(1);
  expect(mocks.showInformationMessage).not.toHaveBeenCalled();
  await apply(payloadFor(actions[0]!));
  expect(mocks.showInformationMessage).toHaveBeenCalledWith("No typo corrections found.");
  expect(mocks.showQuickPick).not.toHaveBeenCalled();
  expect(mocks.applyEdit).not.toHaveBeenCalled();
});
