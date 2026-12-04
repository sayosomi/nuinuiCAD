import { afterEach, describe, expect, it, vi } from "vitest";
import type * as vscode from "vscode";
import { createNuiLanguageSession } from "@nuinuicad/nui-language";
import { evaluateElementsReference } from "../../src/geometry/evaluationEngine";
import { evaluationResultToPayload, type EvaluationPayload } from "../../src/geometry/evaluationPayload";
import { buildEvaluationOptions } from "../../src/geometry/productionEvaluationContext";
import { registerVscodeShowEvaluationResultFeature, VSCODE_SHOW_EVALUATION_RESULT } from "./showEvaluationResultCommandFeature";

const mocks = vi.hoisted(() => {
  const event = <T>() => {
    const listeners = new Set<(value: T) => unknown>();
    return {
      subscribe(listener: (value: T) => unknown) {
        listeners.add(listener);
        return { dispose: () => { listeners.delete(listener); } };
      },
      emit(value: T) { for (const listener of listeners) void listener(value); },
      listeners
    };
  };
  return {
    event,
    documents: [] as vscode.TextDocument[],
    changed: event<{ document: vscode.TextDocument }>(),
    closed: event<vscode.TextDocument>(),
    changedEditor: event<void>(),
    selection: event<void>(),
    register: vi.fn(),
    quickPick: vi.fn(),
    clipboard: vi.fn().mockResolvedValue(undefined)
  };
});

vi.mock("vscode", () => ({
  commands: { registerCommand: mocks.register },
  window: {
    createQuickPick: mocks.quickPick,
    onDidChangeActiveTextEditor: mocks.changedEditor.subscribe,
    onDidChangeTextEditorSelection: mocks.selection.subscribe
  },
  workspace: {
    get textDocuments() { return mocks.documents; },
    onDidChangeTextDocument: mocks.changed.subscribe,
    onDidCloseTextDocument: mocks.closed.subscribe
  },
  env: { clipboard: { writeText: mocks.clipboard } }
}));

const featureDisposables: vscode.Disposable[] = [];
afterEach(() => {
  for (const item of featureDisposables.splice(0)) item.dispose();
  mocks.documents = [];
  vi.clearAllMocks();
});

function setup(text = "nui 1\nconst width: number = 10 + 5\nconst copy: number = width") {
  const host = {};
  const createDocument = (source: string) => ({
    languageId: "nui", fileName: "/tmp/inspection.nui", version: 1,
    uri: { scheme: "file", toString: () => "file:///tmp/inspection.nui" },
    getText: () => source
  });
  const doc = createDocument(text);
  const session = createNuiLanguageSession(text);
  const compiled = session.runtimeEvaluationSnapshot()!.compiled;
  const fixture = { doc, editor: { document: doc, selection: { active: { line: 1, character: 7 } } }, active: true, generation: 1 };
  mocks.documents = [doc as unknown as vscode.TextDocument];
  const payload = () => evaluationResultToPayload(evaluateElementsReference(
    compiled.document.elements,
    buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex })
  ));
  const request = vi.fn<() => Promise<EvaluationPayload>>().mockImplementation(async () => payload());
  const rust = { get: vi.fn(() => ({ request })) };
  const authority = vi.fn((): { host: object; rootGeneration: number; session: typeof session } | null =>
    ({ host, rootGeneration: fixture.generation, session }));
  const pickers: Array<ReturnType<typeof pickerFor>> = [];
  function pickerFor() {
    const hide = mocks.event<void>();
    const accept = mocks.event<void>();
    return {
      hide: vi.fn(() => hide.emit()), dispose: vi.fn(), show: vi.fn(), busy: false,
      items: [] as readonly { label: string; description?: string; detail?: string }[],
      selectedItems: [] as readonly vscode.QuickPickItem[], activeItems: [] as readonly vscode.QuickPickItem[],
      onDidHide: hide.subscribe, onDidAccept: accept.subscribe,
      esc: () => hide.emit(), accept: () => accept.emit()
    };
  }
  mocks.quickPick.mockImplementation(() => {
    const picker = pickerFor();
    pickers.push(picker);
    return picker;
  });
  mocks.register.mockReturnValue({ dispose: vi.fn() });
  const feature = registerVscodeShowEvaluationResultFeature({
    activeSourceEditor: () => fixture.active ? fixture.editor as unknown as vscode.TextEditor : undefined,
    authorityFor: authority,
    rustProcessOwner: rust as never,
    language: () => "en"
  });
  featureDisposables.push(feature);
  expect(mocks.register.mock.lastCall?.[0]).toBe(VSCODE_SHOW_EVALUATION_RESULT);
  const run = mocks.register.mock.lastCall?.[1] as () => Promise<void>;
  return { fixture, feature, request, rust, authority, payload, pickers, run, createDocument };
}

describe("Show Evaluation Result Source command (#1950)", () => {
  it.each([
    ["const width: number = 10 + 5", "15", "15"],
    ["const width: number = 0", "0", "0"],
    ["const width: boolean = false", "false", "false"],
    ['const width: string = ""', '""', ""],
    ['const width: string = "a\\nb"', '"a\\nb"', "a\nb"]
  ])("uses a canonical evaluation for %s and copies only its value", async (declaration, label, value) => {
    const { run, pickers, request, authority } = setup(`nui 1\n${declaration}`);
    expect(authority).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
    expect(mocks.selection.listeners.size).toBe(0);
    await run();
    expect(request).toHaveBeenCalledTimes(1);
    expect(pickers[0]?.items[0]?.label).toBe(label);
    expect(pickers[0]?.activeItems).toEqual(pickers[0]?.items);
    expect(mocks.clipboard).not.toHaveBeenCalled();
    pickers[0]!.accept();
    pickers[0]!.accept();
    expect(mocks.clipboard.mock.calls).toEqual([[value]]);
    expect(mocks.selection.listeners.size).toBe(0);
  });

  it("does not start runtime for unavailable authority, non-source or unsupported caret", async () => {
    const { run, pickers, authority, fixture, rust } = setup();
    fixture.active = false;
    await run();
    expect(authority).not.toHaveBeenCalled();
    fixture.active = true;
    fixture.editor.selection.active.character = 1;
    await run();
    expect(pickers[0]?.items).toEqual([{ label: "Close", detail: expect.stringContaining("cursor") }]);
    authority.mockReturnValue(null);
    await run();
    expect(pickers[1]?.items).toEqual([{ label: "Close", detail: expect.stringContaining("not ready") }]);
    pickers[1]!.accept();
    expect(rust.get).not.toHaveBeenCalled();
    expect(mocks.clipboard).not.toHaveBeenCalled();
  });

  it("joins equivalent requests without evaluating twice; Escape detaches only the request", async () => {
    const { run, pickers, request, payload } = setup();
    let release!: (value: EvaluationPayload) => void;
    request.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    const first = run();
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(1));
    expect(pickers[0]?.busy).toBe(true);
    expect(pickers[0]?.items).toEqual([]);
    pickers[0]!.esc();
    const second = run();
    release(payload());
    await Promise.all([first, second]);
    expect(request).toHaveBeenCalledTimes(1);
    expect(pickers[0]?.items).toEqual([]);
    expect(pickers[1]?.items[0]?.label).toBe("15");
  });

  it("waits for stale in-flight work before starting the most recent valid authority", async () => {
    const { run, pickers, request, fixture, payload } = setup();
    let release!: (value: EvaluationPayload) => void;
    request.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    const first = run();
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(1));
    fixture.generation += 1;
    const superseded = run();
    fixture.generation += 1;
    const latest = run();
    expect(request).toHaveBeenCalledTimes(1);
    release(payload());
    await Promise.all([first, superseded, latest]);
    expect(request).toHaveBeenCalledTimes(2);
    expect(pickers.map(picker => picker.items.map(item => item.label))).toEqual([[], [], ["15"]]);
  });

  it.each(["caret", "document", "generation", "dispose", "Escape"] as const)(
    "suppresses stale copy after %s", async cause => {
      const { run, pickers, fixture, createDocument, feature } = setup();
      await run();
      const picker = pickers[0]!;
      expect(picker.items[0]?.label).toBe("15");
      if (cause === "caret") {
        fixture.editor.selection.active.character = 8;
        mocks.selection.emit();
      } else if (cause === "document") {
        const replacement = createDocument(fixture.doc.getText());
        mocks.documents = [replacement as unknown as vscode.TextDocument];
        fixture.editor.document = replacement;
      } else if (cause === "generation") fixture.generation++;
      else if (cause === "dispose") feature.dispose();
      else picker.esc();
      picker.accept();
      expect(mocks.clipboard).not.toHaveBeenCalled();
      expect(picker.dispose).toHaveBeenCalledTimes(1);
    }
  );

  it("fails closed when the canonical scalar Rust response cannot be decoded", async () => {
    const { run, pickers, request } = setup();
    request.mockResolvedValueOnce({ computedScalarBindings: [{ bindingId: "bad" }] } as never);
    await run();
    expect(request).toHaveBeenCalledTimes(1);
    expect(pickers[0]?.items[0]?.label).toBe("Close");
    pickers[0]!.accept();
    expect(mocks.clipboard).not.toHaveBeenCalled();
  });
});
