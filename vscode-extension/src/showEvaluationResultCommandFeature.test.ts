import * as outputInspection from "../../src/output/outputCore";
import * as outputScalarEvaluator from "../../src/scalars/expressionEvaluator";
import { admitsLocalRangeGeneratedInputResult } from "../../src/geometry/generatedOccurrenceInputInspection";
import { RustEvaluationProcess } from "../../src/node/rustEvaluationProcess";
import { isAbsolute } from "node:path";
import { createRustStdioParityClient } from "../../test/evaluationParitySupport";
import { createLanguageAnalysisSession } from "./languageAnalysisSession";
import { afterEach, describe, expect, inject, it, vi } from "vitest";
import type * as vscode from "vscode";
import { compileDslDocument, createModuleRuntimeContext, moduleScalarBindingIdFor, recordValueCollectionIdFor, recordFieldContentsCollectionValueIdFor, queryDslEvaluationResult, queryDslGraphPublicValueEvaluationResult, queryDslLocalImmutablePointEvaluationResult, readDslEvaluationResult } from "@nuinuicad/nui-language";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, documentIdFromHost,
  moduleDeclarationContributor, savedSourceFingerprintFromHost } from "@nuinuicad/nui-language/workspace";
import type { VscodeGraphScalarEvaluationAuthority, VscodeMultiDocumentHost } from "./multiDocumentHost";
import { evaluateElementsReference } from "../../src/geometry/evaluationEngine";
import { evaluationPayloadToResult, evaluationResultToPayload, type EvaluationPayload } from "../../src/geometry/evaluationPayload";
import { buildRustEvaluationInput, type EvaluateDocumentInput } from "../../src/geometry/rustEvaluationInput";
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
    clipboard: vi.fn().mockResolvedValue(undefined),
    serviceDisposals: [] as Array<ReturnType<typeof vi.fn>>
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

vi.mock("./runtimeEvaluationService", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./runtimeEvaluationService")>();
  return {
    ...actual,
    createNuiRuntimeEvaluationService: (...args: Parameters<typeof actual.createNuiRuntimeEvaluationService>) => {
      const service = actual.createNuiRuntimeEvaluationService(...args);
      mocks.serviceDisposals.push(vi.spyOn(service, "dispose"));
      return service;
    }
  };
});

const featureDisposables: vscode.Disposable[] = [];
afterEach(() => {
  for (const item of featureDisposables.splice(0)) item.dispose();
  mocks.documents = [];
  mocks.serviceDisposals.length = 0;
  vi.clearAllMocks();
});

function setup(text = "nui 1\nconst width: number = 10 + 5\nconst copy: number = width", language = "en", authored?: true,
  allowDocumentedDetail = false, allowAuxiliary = false,
  publishedRootsForDependency?: VscodeMultiDocumentHost["publishedScalarInspectionRootsForDependency"]
) {
  const host = {};
  const createDocument = (source: string) => ({
    languageId: "nui", fileName: "/tmp/inspection.nui", version: 1,
    uri: { scheme: "file", toString: () => "file:///tmp/inspection.nui" },
    getText: () => source
  });
  const doc = createDocument(text);
  const session = createLanguageAnalysisSession(text, { stagedRootScalarReferenceRoles: authored });
  let liveSession = session;
  const selection: { active: { line: number; character: number }; anchor?: { line: number; character: number } } =
    { active: { line: 1, character: 7 } };
  const fixture = { doc, editor: { document: doc, selection }, active: true, generation: 1 };
  mocks.documents = [doc as unknown as vscode.TextDocument];
  const payload = (input?: EvaluateDocumentInput) => {
    const compiled = liveSession.runtimeEvaluationSnapshot()!.compiled;
    const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex });
    const wire = input?.inspectionSelector;
    if (wire?.mode === "generatedOccurrenceInputs" || wire?.mode === "localRangeGeneratedInput") throw Error("Unexpected selected Reveal inspection in scalar picker fixture");
    return evaluationResultToPayload(evaluateElementsReference(
      compiled.document.elements, wire?.mode === "localRange" ? { ...options, localLoopInspectionSelector: wire.selector }
        : wire?.mode === "moduleLoopBatch" ? {...options, moduleLoopInspectionBatchSelector:wire.selector}
        : wire && wire.mode !== "generatedLegacyRange" ? { ...options, inspectionSelector: wire } : options
    ));
  };
  const request = vi.fn<(input: EvaluateDocumentInput) => Promise<EvaluationPayload>>()
    .mockImplementation(async input => payload(input));
  const sharedProcess = { request, dispose: vi.fn() };
  const rust = { get: vi.fn(() => sharedProcess) };
  const authority = vi.fn<(document?: vscode.TextDocument) => { host: object; rootGeneration: number; session: typeof session;
    graphAuthority?: VscodeGraphScalarEvaluationAuthority } | null>(() =>
    ({ host, rootGeneration: fixture.generation, session: liveSession }));
  const pickers: Array<ReturnType<typeof pickerFor>> = [];
  function pickerFor() {
    const hide = mocks.event<void>();
    const accept = mocks.event<void>();
    const changeValue = mocks.event<string>();
    let value = "";
    type ObservedItem = { label: string; description?: string; detail?: string; copy?: string; alwaysShow?: boolean };
    let published: readonly ObservedItem[] = [];
    const picker = {
      hide: vi.fn(() => hide.emit()), dispose: vi.fn(), busy: false,
      placeholder: undefined as string | undefined,
      show: vi.fn(() => {
        expect(published).toEqual([]);
        expect(picker.busy).toBe(true);
        expect(picker.placeholder).toMatch(/^(?!= ).+/u);
      }),
      get value() { return value; },
      set value(next: string) { value = next; changeValue.emit(next); },
      get items() { return published; },
      set items(items: readonly ObservedItem[]) {
        for (const item of items) {
          if (item.copy !== undefined) {
            // Copy-bearing rows identify success independently of their description.
            expect(typeof item.copy).toBe("string");
            expect(item.description).toMatch(item.alwaysShow ? /^.+ = (?![= ]).+/u : /^= (?![= ]).+/u);
            if (!allowDocumentedDetail) expect(item.detail).toBeUndefined();
          } else if (allowAuxiliary && item.alwaysShow || publishedRootsForDependency && item.detail) {
            expect(item.description).toBeUndefined();
          } else {
            expect(item.label).toBe(language.startsWith("ja") ? "閉じる" : "Close");
            expect(item.description).toBeUndefined();
            expect(item.detail).toEqual(expect.any(String));
          }
        }
        published = items;
      },
      selectedItems: [] as readonly vscode.QuickPickItem[], activeItems: [] as readonly vscode.QuickPickItem[],
      onDidHide: hide.subscribe, onDidAccept: accept.subscribe, onDidChangeValue: changeValue.subscribe,
      esc: () => hide.emit(), accept: () => accept.emit(),
      select(this: { selectedItems: readonly vscode.QuickPickItem[]; items: readonly vscode.QuickPickItem[] }, index: number) {
        this.selectedItems = this.items.slice(index, index + 1);
      }
    };
    return picker;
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
    publishedRootsForDependency,
    rustProcessOwner: rust as never,
    language: () => language
  });
  featureDisposables.push(feature);
  expect(mocks.register.mock.lastCall?.[0]).toBe(VSCODE_SHOW_EVALUATION_RESULT);
  const run = mocks.register.mock.lastCall?.[1] as () => Promise<void>;
  return {
    fixture, feature, request, rust, authority, payload, pickers, run, createDocument, sharedProcess,
    replaceSession: (newSession: typeof session) => { liveSession = newSession; }
  };
}

it.each(["en", "ja"] as const)("#2155 displays and copies just the selected index or length value from the native command (%s)", async language => {
  const lines = [
    "nui 1", "const items: number[] = [2, 7]", "const result: number = items[0 + 1]",
    "const count: number = items.length", "const invalid: number = items[8]",
    "const empty: number[] = []", "const zero: number = empty.length"
  ];
  const { fixture, run, pickers, request } = setup(lines.join("\n"), language, true);
  const inspected = [
    [2, "items", "7", "items[0 + 1]"], [2, "[", "7", "items[0 + 1]"], [2, "]", "7", "items[0 + 1]"],
    [2, "+", "1", "0 + 1"], [2, "0", "0", "0"],
    [3, "items", "2", "items.length"], [3, "length", "2", "items.length"],
    [6, "empty", "0", "empty.length"], [6, "length", "0", "empty.length"]
  ] as const;
  for (const [line, token, value, expression] of inspected) {
    fixture.editor.selection.active = { line, character: lines[line]!.indexOf(token) };
    await run();
    const picker = pickers.at(-1)!;
    expect(picker.items).toHaveLength(1);
    expect(picker.items[0]).toMatchObject({ label: value, description:
      line === 3 || line === 6 ? `= ${language === "en" ? "Array length" : "配列の長さ"} (${expression})` : `= ${expression}` });
    picker.select(0);
    picker.accept();
    expect(mocks.clipboard).toHaveBeenLastCalledWith(value);
  }
  expect(request).toHaveBeenCalledTimes(inspected.length);
  fixture.editor.selection.active = { line: 2, character: lines[2]!.indexOf("+") };
  await run();
  pickers.at(-1)!.esc();
  expect(mocks.clipboard).toHaveBeenCalledTimes(inspected.length);
  fixture.editor.selection.active = { line: 4, character: lines[4]!.indexOf("items") };
  await run();
  expect(pickers.at(-1)!.items[0]?.label).toBe(language === "en" ? "Close" : "閉じる");
  expect(mocks.clipboard).toHaveBeenCalledTimes(inspected.length);
});

const graphSetup = async (source = 'nui 1\nimport "./parts.nui" as lib\nconst Width: number = 7 + 5',
  documentationFixture?: { language: string; sources: ReadonlyMap<string, string> }) => {
  const harness = setup(source, documentationFixture?.language, undefined, !!documentationFixture);
  harness.fixture.editor.selection.active.line = 2;
  const local = harness.authority();
  if (!local) throw new Error("missing local session");
  harness.authority.mockClear();
  const root = { kind: "root-current" as const, sourceRevision: local.session.getSourceRevision(), normalizedSource: source,
    documentId: documentIdFromHost("file:///tmp/inspection.nui") };
  const graph = await buildMultiDocumentImportGraph({
    root, declarationContributors: [moduleDeclarationContributor],
    loader: { loadSavedDependency: async (importer, relativePath) => {
      const key = new URL(relativePath, String(importer)).href;
      const normalizedSource = documentationFixture
        ? documentationFixture.sources.get(key)
        : "nui 1\nexport module Mark() {\n  point P = coordinate(x: 1, y: 2)\n}";
      if (normalizedSource === undefined) throw new Error(`Unexpected saved documentation fixture: ${key}`);
      return { status: "loaded", snapshot: {
        kind: "dependency-saved", documentId: documentIdFromHost(documentationFixture ? key : "file:///tmp/parts.nui"),
        savedSourceFingerprint: savedSourceFingerprintFromHost(`graph-command-test:${key}`), normalizedSource
      } };
    } }
  });
  const artifact = graph.nodes.get(root.documentId)!.artifact;
  const context = createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph));
  const compiled = compileDslDocument(source, { preparsed: artifact.parsed, sourceRevision: root.sourceRevision,
    assignedStatementIds: artifact.statementIdByStatementIndex, moduleRuntimeContext: context });
  if (!context.valid || !isLastGoodDslDocument(compiled)) throw new Error("invalid graph test fixture");
  const verifySaved = vi.fn<(current: () => boolean) => Promise<boolean>>().mockImplementation(async current => current());
  let current = true;
  const authority: VscodeGraphScalarEvaluationAuthority = {
    snapshot: { documentVersion: 1, rootGeneration: 1, graphRevision: 3, graph, compiled, diagnostics: [] },
    compiled, session: local.session, isCurrent: () => current, verifySaved
  };
  harness.authority.mockReturnValue({ ...local, graphAuthority: authority });
  harness.request.mockImplementation(async input => {
    const options = buildEvaluationOptions({ compiledDocument: compiled,
      evaluationLimitIndex: compiled.document.evaluationLimitIndex });
    const selector = input.inspectionSelector;
    if (selector?.mode === "generatedOccurrenceInputs" || selector?.mode === "localRangeGeneratedInput") throw Error("Unexpected selected Reveal inspection in scalar picker fixture");
    return evaluationResultToPayload(evaluateElementsReference(compiled.document.elements,
      selector && selector.mode !== "localRange" && selector.mode !== "moduleLoopBatch" && selector.mode !== "generatedLegacyRange"
        ? { ...options, inspectionSelector: selector } : options));
  });
  return { ...harness, verifySaved, retire: () => { current = false; } };
};

const graphPointSource = ['nui 1', 'import "./parts.nui" as lib', "point Ratio = coordinate(x: 25, y: 10)",
  "point Other = coordinate(x: -9, y: 12)", "line Edge = segment(start: Ratio, end: Other)",
  "const instance Unused = lib::Mark()"].join("\n");
const graphPointSetup = async () => {
  const h = await graphSetup(graphPointSource);
  h.fixture.editor.selection.active = { line: 2, character: "point Ratio".length };
  return h;
};

const graphPointOperandSetup = async () => {
  const h=await graphSetup(graphPointSource);
  h.fixture.editor.selection.active={line:4,character:"line Edge = segment(start: ".length};
  return h;
};

const graphMaterializedPointSetup = async () => {
  const h = await graphSetup(['nui 1', 'import "./parts.nui" as lib', "const Seed: point = coordinate(x: 25, y: 10)",
    "point Ratio = from(source: Seed)", "point Other = coordinate(x: -9, y: 12)",
    "line Edge = segment(start: Ratio, end: Other)", "const instance Unused = lib::Mark()"].join("\n"));
  h.fixture.editor.selection.active = { line: 3, character: "point Ratio".length };
  return h;
};

const graphLineSetup = async () => {
  const h = await graphSetup(['nui 1', 'import "./parts.nui" as lib', "line Edge = segment(start: (0,0), end: (10,0))",
    "point Ratio = coordinate(x: 25, y: 10)", "point Other = coordinate(x: -9, y: 12)",
    "const instance Unused = lib::Mark()"].join("\n"));
  h.fixture.editor.selection.active = { line: 2, character: "line Edge".length };
  return h;
};
const graphMaterializedLineSetup = async () => {
  const h = await graphSetup(['nui 1', 'import "./parts.nui" as lib', "const Seed: line = segment(start: (0,0), end: (10,0))",
    "line Edge = from(source: Seed)", "point Ratio = coordinate(x: 25, y: 10)", "point Other = coordinate(x: -9, y: 12)",
    "const instance Unused = lib::Mark()"].join("\n"));
  h.fixture.editor.selection.active = { line: 3, character: "line Edge".length };
  return h;
};
const graphMemberSetup = async () => {
  const lines=['nui 1', 'import "./parts.nui" as lib', "line Seed = segment(start: (0,0), end: (10,0))",
    "transformCopy C(startPoint: (0,0), parts: [Edge: Seed])", "point Ratio = coordinate(x: 25, y: 10)",
    "point Other = coordinate(x: -9, y: 12)", "const instance Unused = lib::Mark()"];
  const h=await graphSetup(lines.join("\n"));
  h.fixture.editor.selection.active={line:3,character:lines[3]!.indexOf("Edge:")};
  return h;
};
const graphMemberRows = [{ label:"10 mm", description:"= Path length" },{ label:"(0, 0)",description:"= Start point" },
  { label:"(10, 0)",description:"= End point" },{ label:"false",description:"= Closed" },
  { label:"0",description:"= Start angle" },{ label:"180",description:"= End angle" }];
const graphLineRows = [{ label: "10 mm", description: "= Line length" }, { label: "(0, 0)", description: "= Start point" },
  { label: "(10, 0)", description: "= End point" }, { label: "0", description: "= Start angle" }, { label: "180", description: "= End angle" }];

describe.each([
  { feature: "#2167 scalar", setupGraph: () => graphSetup(), rows: [{ label: "12", description: "= 7 + 5" }] },
  { feature: "#2202 S0 point", setupGraph: graphPointSetup,
    rows: [{ label: "(25, 10)", description: "= Coordinates" }, { label: "25", description: "= x" }, { label: "10", description: "= y" }] },
  { feature: "#2214 S1 direct ordinary point operand", setupGraph: graphPointOperandSetup,
    rows: [{ label: "(25, 10)", description: "= Coordinates" }, { label: "25", description: "= x" }, { label: "10", description: "= y" }] },
  { feature: "#2202 S1 materialized point", setupGraph: graphMaterializedPointSetup,
    rows: [{ label: "(25, 10)", description: "= Coordinates" }, { label: "25", description: "= x" }, { label: "10", description: "= y" }] },
  { feature: "#2202 S2 nonpoint", setupGraph: graphLineSetup, rows: graphLineRows },
  { feature: "#2202 S3a explicit materialized line", setupGraph: graphMaterializedLineSetup, rows: graphLineRows },
  { feature: "#2202 S3b authored member", setupGraph: graphMemberSetup, rows: graphMemberRows }
])("$feature graph-backed picker", ({ setupGraph, rows }) => {
  it("verifies before dispatch, publication and accept, then copies only once", async () => {
    const { run, pickers, request, verifySaved } = await setupGraph();
    expect(verifySaved).not.toHaveBeenCalled();
    await run();
    expect(request).toHaveBeenCalledTimes(1);
    expect(verifySaved).toHaveBeenCalledTimes(2);
    expect(pickers[0]!.items).toMatchObject(rows);
    pickers[0]!.select(0);
    pickers[0]!.accept();
    pickers[0]!.accept();
    await vi.waitFor(() => expect(mocks.clipboard.mock.calls).toEqual([[rows[0]!.label === "10 mm" ? "10" : rows[0]!.label]]));
    expect(verifySaved).toHaveBeenCalledTimes(3);
  });

  it("rejects unverified bytes at every boundary and never substitutes another evaluation", async () => {
    const { run, pickers, request, verifySaved } = await setupGraph();
    verifySaved.mockResolvedValueOnce(false);
    await run();
    expect(request).not.toHaveBeenCalled();
    expect(pickers[0]!.items[0]?.label).toBe("Close");
    verifySaved.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    await run();
    expect(request).toHaveBeenCalledTimes(1);
    expect(pickers[1]!.items[0]?.label).toBe("Close");
    await run();
    expect(request).toHaveBeenCalledTimes(2);
    expect(pickers[2]!.items[0]?.label).toBe(rows[0]!.label);
    verifySaved.mockResolvedValueOnce(false);
    pickers[2]!.select(0);
    pickers[2]!.accept();
    await vi.waitFor(() => expect(pickers[2]!.dispose).toHaveBeenCalled());
    expect(mocks.clipboard).not.toHaveBeenCalled();
    request.mockRejectedValueOnce(new Error("transport closed"));
    await run();
    expect(request).toHaveBeenCalledTimes(3);
    expect(pickers[3]!.items[0]?.label).toBe("Close");
  });

  it("joins the same current graph flight after an old picker is superseded", async () => {
    const { run, pickers, request, verifySaved } = await setupGraph();
    const evaluate = request.getMockImplementation()!;
    let release!: () => void;
    request.mockImplementationOnce(async input => {
      await new Promise<void>(resolve => { release = resolve; });
      return await evaluate(input);
    });
    const old = run();
    await vi.waitFor(() => expect(release).toBeTypeOf("function"));
    const latest = run();
    expect(pickers[0]!.dispose).toHaveBeenCalled();
    expect(request).toHaveBeenCalledTimes(1);
    release();
    await Promise.all([old, latest]);
    expect(request).toHaveBeenCalledTimes(1);
    expect(verifySaved).toHaveBeenCalledTimes(2);
    expect(pickers[1]!.items[0]?.label).toBe(rows[0]!.label);
  });

  it("does not join a same-proof flight after cancellation was observed while closing its handle", async () => {
    const { run, pickers, request, verifySaved } = await setupGraph();
    let releaseRead!: () => void;
    let releaseClose!: () => void;
    let observed = false;
    verifySaved.mockImplementationOnce(async current => {
      await new Promise<void>(resolve => { releaseRead = resolve; });
      observed = !current();
      await new Promise<void>(resolve => { releaseClose = resolve; });
      return false;
    });
    const old = run();
    await vi.waitFor(() => expect(releaseRead).toBeTypeOf("function"));
    pickers[0]!.esc();
    releaseRead();
    await vi.waitFor(() => expect(observed).toBe(true));
    const latest = run();
    expect(verifySaved).toHaveBeenCalledTimes(1);
    expect(request).not.toHaveBeenCalled();
    releaseClose();
    await Promise.all([old, latest]);
    expect(verifySaved).toHaveBeenCalledTimes(3);
    expect(request).toHaveBeenCalledTimes(1);
    expect(pickers[0]!.items).toEqual([]);
    expect(pickers[1]!.items[0]?.label).toBe(rows[0]!.label);
    expect(mocks.clipboard).not.toHaveBeenCalled();
  });

  it("rejects an authority retired during evaluation and does not publish a row", async () => {
    const { run, pickers, request, verifySaved, retire } = await setupGraph();
    const evaluate = request.getMockImplementation()!;
    let release!: () => void;
    request.mockImplementationOnce(async input => {
      await new Promise<void>(resolve => { release = resolve; });
      return await evaluate(input);
    });
    const result = run();
    await vi.waitFor(() => expect(release).toBeTypeOf("function"));
    retire();
    release();
    await result;
    expect(verifySaved).toHaveBeenCalledTimes(1);
    expect(pickers[0]!.dispose).toHaveBeenCalled();
    expect(pickers[0]!.items).toEqual([]);
    expect(mocks.clipboard).not.toHaveBeenCalled();
  });

  it("serializes a superseded accept check before new I/O and cannot copy from the old picker", async () => {
    const { run, pickers, request, verifySaved } = await setupGraph();
    await run();
    let release!: () => void;
    verifySaved.mockImplementationOnce(async current => {
      await new Promise<void>(resolve => { release = resolve; });
      return current();
    });
    pickers[0]!.select(0);
    pickers[0]!.accept();
    await vi.waitFor(() => expect(release).toBeTypeOf("function"));
    const next = run();
    expect(request).toHaveBeenCalledTimes(1);
    expect(verifySaved).toHaveBeenCalledTimes(3);
    release();
    await next;
    expect(request).toHaveBeenCalledTimes(2);
    expect(verifySaved).toHaveBeenCalledTimes(5);
    expect(mocks.clipboard).not.toHaveBeenCalled();
    expect(pickers[1]!.items[0]?.label).toBe(rows[0]!.label);
  });
});

it("#2202 S0 uses the active caret and skips unrelated calculation-only demands", async () => {
  const { run, fixture, request, pickers, authority } = await graphPointSetup();
  const compiled = authority()!.graphAuthority!.compiled;
  expect(compiled.moduleMaterialization?.calculationOnlyInstanceIds?.size).toBe(1);
  const demand = vi.spyOn(await import("../../src/geometry/calculationOnlyQuery"), "calculationOnlyQueryEndpointFor");
  try {
    fixture.editor.selection.anchor = { line: 3, character: "point Other".length };
    await run();
    expect(request).toHaveBeenCalledOnce();
    expect(request.mock.calls[0]?.[0].inspectionSelector).toBeUndefined();
    expect(demand).not.toHaveBeenCalled();
    expect(pickers[0]!.items.map(row => row.label)).toEqual(["(25, 10)", "25", "10"]);
    expect(pickers[0]!.activeItems).toEqual([pickers[0]!.items[0]]);
    [fixture.editor.selection.active, fixture.editor.selection.anchor] =
      [fixture.editor.selection.anchor, fixture.editor.selection.active];
    await run();
    expect(request).toHaveBeenCalledTimes(2);
    expect(demand).not.toHaveBeenCalled();
    expect(pickers[1]!.items.map(row => row.label)).toEqual(["(-9, 12)", "-9", "12"]);
    fixture.editor.selection.active = { line: 2, character: "point Ratio ".length };
    await run();
    expect(request).toHaveBeenCalledTimes(2);
    expect(pickers[2]!.items.map(row => row.label)).toEqual(["Close"]);
    expect(mocks.clipboard).not.toHaveBeenCalled();
  } finally { demand.mockRestore(); }
});

it("#2214 S1 graph operand uses active caret and no calculation-only lookup",async()=>{
  const {run,fixture,request,pickers,authority}=await graphPointOperandSetup();
  const compiled=authority()!.graphAuthority!.compiled;
  expect(compiled.moduleMaterialization?.calculationOnlyInstanceIds?.size).toBe(1);
  const demand=vi.spyOn(await import("../../src/geometry/calculationOnlyQuery"),"calculationOnlyQueryEndpointFor");
  try{
    fixture.editor.selection.anchor={line:4,character:graphPointSource.split("\n")[4]!.indexOf("Other")};
    await run();
    expect(request).toHaveBeenCalledOnce();
    expect(request.mock.calls[0]?.[0].inspectionSelector).toBeUndefined();
    expect(demand).not.toHaveBeenCalled();
    expect(pickers[0]!.items.map(row=>row.label)).toEqual(["(25, 10)","25","10"]);
    [fixture.editor.selection.active,fixture.editor.selection.anchor]=[fixture.editor.selection.anchor,fixture.editor.selection.active];
    await run();
    expect(request).toHaveBeenCalledTimes(2);
    expect(demand).not.toHaveBeenCalled();
    expect(pickers[1]!.items.map(row=>row.label)).toEqual(["(-9, 12)","-9","12"]);
    fixture.editor.selection.active={line:4,character:graphPointSource.split("\n")[4]!.indexOf("segment")};
    await run();expect(request).toHaveBeenCalledTimes(2);
    expect(pickers[2]!.items.map(row=>row.label)).toEqual(["Close"]);
    expect(mocks.clipboard).not.toHaveBeenCalled();
  }finally{demand.mockRestore();}
});

it.each([{ stage: "S0", setupGraph: graphPointSetup }, { stage: "S1", setupGraph: graphMaterializedPointSetup },
  { stage: "S2", setupGraph: graphLineSetup }, { stage: "S3a", setupGraph: graphMaterializedLineSetup },
  { stage: "S3b", setupGraph: graphMemberSetup },{stage:"Operand",setupGraph:graphPointOperandSetup}].map(entry=>({...entry,issue:entry.stage==="Operand"?"#2214":"#2202"})))(
  "$issue $stage accepts hidden valid drawables and refuses missing, foreign, disabled, inactive and wrong-kind publications", async ({ stage, setupGraph }) => {
  const { run, request, pickers, authority } = await setupGraph();
  const compiled = authority()!.graphAuthority!.compiled;
  const id = compiled.document!.elements.find(element => element.name === ((stage === "S2" || stage === "S3a" || stage === "S3b") ? "Edge" : "Ratio"))!.id;
  const other = compiled.document!.elements.find(element => element.name === "Other")!.id;
  const edge = compiled.document!.elements.find(element => element.name === ((stage === "S2" || stage === "S3a" || stage === "S3b") ? "Ratio" : "Edge"))!.id;
  expect(new Set([id, other, edge]).size).toBe(3);
  const evaluate = request.getMockImplementation()!;
  request.mockImplementationOnce(async input => {
    const payload = await evaluate(input);
    return { ...payload, effectiveVisibleElementIds: payload.effectiveVisibleElementIds.filter(value => value !== id) };
  });
  await run();
  expect(pickers[0]!.items.map(row => row.label)).toEqual(stage === "S3b" ? graphMemberRows.map(row=>row.label) : (stage === "S2" || stage === "S3a" || stage === "S3b") ? graphLineRows.map(row => row.label) : ["(25, 10)", "25", "10"]);
  pickers[0]!.esc();
  const faults: Array<(payload: EvaluationPayload) => EvaluationPayload> = [
    p => ({ ...p, computedGeometry: p.computedGeometry.filter(row => row.elementId !== id) }),
    p => ({ ...p, computedGeometry: p.computedGeometry.map(row => row.elementId === id ? { ...row, elementId: other } : row) }),
    p => ({ ...p, computedGeometry: p.computedGeometry.map(row => row.elementId === id ? { ...p.computedGeometry.find(shape => shape.elementId === edge)!, elementId: id } : row) }),
    p => ({ ...p, evaluatedElementIds: p.evaluatedElementIds.filter(value => value !== id) }),
    p => ({ ...p, effectiveEnabledElementIds: p.effectiveEnabledElementIds.filter(value => value !== id) }),
    p => ({ ...p, conditionInactiveElementIds: [...(p.conditionInactiveElementIds ?? []), id] }),
    p => ({ ...p, errors: [...p.errors, { elementId: id, elementName: "Ratio", missingDependencyId: id, message: "failed" }] }),
    p => ({ ...p, computedGeometry: p.computedGeometry.map(row => row.elementId === id ? (row.kind === "point" ? { ...row, x: Infinity } : row.kind === "line" || row.kind === "offsetLine" ? { ...row, length: Infinity } : row) : row) })
  ];
  if(stage==="Operand"){
    faults.push(
      p=>({...p,evaluatedElementIds:p.evaluatedElementIds.filter(value=>value!==edge)}),
      p=>({...p,effectiveEnabledElementIds:p.effectiveEnabledElementIds.filter(value=>value!==edge)}),
      p=>({...p,conditionInactiveElementIds:[...(p.conditionInactiveElementIds??[]),edge]}),
      p=>({...p,errors:[...p.errors,{elementId:edge,elementName:"Edge",missingDependencyId:id,message:"failed"}]})
    );
  }
  for (const corrupt of faults) {
    const before = request.mock.calls.length;
    request.mockImplementationOnce(async input => corrupt(await evaluate(input)));
    await run();
    expect(request).toHaveBeenCalledTimes(before + 1);
    expect(pickers.at(-1)!.items.map(row => row.label)).toEqual(["Close"]);
    pickers.at(-1)!.select(0);
    pickers.at(-1)!.accept();
    expect(mocks.clipboard).not.toHaveBeenCalled();
  }
});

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
    expect(pickers[0]?.items).toMatchObject([{ label, description: "= " + declaration.split(" = ")[1] }]);
    expect(pickers[0]?.activeItems).toEqual(pickers[0]?.items);
    expect(mocks.clipboard).not.toHaveBeenCalled();
    pickers[0]!.select(0);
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
      picker.select(0);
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

it.each(["document edit", "editor switch", "close/reopen", "compiled identity"] as const)(
  "invalidates a pending old picker and runs only the current request after %s", async cause => {
    const { fixture, request, payload, pickers, run, createDocument, sharedProcess, replaceSession } = setup();
    let finish!: (payload: EvaluationPayload) => void;
    request.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const old = run();
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(1));
    const previous = pickers[0]!;
    const previousPayload = payload();
    const source = fixture.doc.getText();
    if (cause === "document edit") {
      fixture.doc.version++;
      fixture.doc.getText = () => `${source}\n// edited`;
      replaceSession(createLanguageAnalysisSession(fixture.doc.getText()));
      mocks.changed.emit({ document: fixture.doc as unknown as vscode.TextDocument });
    } else if (cause === "editor switch") {
      fixture.active = false;
      mocks.changedEditor.emit();
      const another = createDocument(source);
      another.uri = { scheme: "file", toString: () => "file:///tmp/another.nui" };
      fixture.editor.document = another;
      mocks.documents = [another as unknown as vscode.TextDocument];
      fixture.active = true;
      mocks.changedEditor.emit();
    } else if (cause === "close/reopen") {
      mocks.closed.emit(fixture.doc as unknown as vscode.TextDocument);
      const reopened = createDocument(source);
      fixture.editor.document = reopened;
      mocks.documents = [reopened as unknown as vscode.TextDocument];
      replaceSession(createLanguageAnalysisSession(source));
    } else {
      replaceSession(createLanguageAnalysisSession(source));
    }
    const current = run();
    expect(previous.dispose).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledTimes(1);
    previous.accept();
    expect(mocks.clipboard).not.toHaveBeenCalled();
    finish(previousPayload);
    await Promise.all([old, current]);
    expect(request).toHaveBeenCalledTimes(2);
    expect(mocks.serviceDisposals.map(spy => spy.mock.calls.length)).toEqual([1, 1]);
    expect(sharedProcess.dispose).not.toHaveBeenCalled();
    expect(previous.items).toEqual([]);
    expect(pickers[1]?.items[0]?.label).toBe("15");
    pickers[1]!.select(0);
    pickers[1]!.accept();
    expect(mocks.clipboard.mock.calls).toEqual([["15"]]);
    expect(mocks.changed.listeners.size + mocks.closed.listeners.size + mocks.changedEditor.listeners.size).toBe(0);
  }
);

describe("#1939 selected expression results in the actual command", () => {
  const source = "nui 1\nconst a: number = 100\nconst b: number = 125\nconst result: number = abs(a - b)";
  const at = (character: number) => ({ line: 3, character });
  it.each([
    [23, [["25", "= abs(a - b)"]]],
    [29, [["-25", "= a - b"]]],
    [27, [["100", "= a"]]]
  ] as const)("displays only the reached selected node at column %s", async (column, expected) => {
    const { run, fixture, pickers, request } = setup(source);
    fixture.editor.selection.active = at(column);
    await run();
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0]?.[0].inspectionSelector).toBeDefined();
    const picker = pickers[0]!;
    expect(picker.items.map(item => [item.label, item.description])).toEqual(expected);
    expect(picker.activeItems).toEqual([picker.items[0]]);
    picker.accept(); // active is not selected
    expect(mocks.clipboard).not.toHaveBeenCalled();
    picker.selectedItems = [{ ...picker.items[0]! }]; // forged identity
    picker.accept();
    expect(mocks.clipboard).not.toHaveBeenCalled();
    picker.select(0);
    picker.accept();
    picker.accept();
    expect(mocks.clipboard.mock.calls).toEqual([[expected[0][0]]]);
  });

  it("joins the same selector but serializes distinct selectors on the same document proof", async () => {
    const { run, fixture, payload, pickers, request, sharedProcess } = setup(source);
    fixture.editor.selection.active = at(23);
    let release!: (value: EvaluationPayload) => void;
    request.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    const first = run();
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(1));
    const equivalent = run();
    expect(request).toHaveBeenCalledTimes(1);
    fixture.editor.selection.active = at(29);
    const different = run();
    expect(request).toHaveBeenCalledTimes(1);
    release(payload(request.mock.calls[0]![0]));
    await Promise.all([first, equivalent, different]);
    expect(request).toHaveBeenCalledTimes(2);
    expect(request.mock.calls[1]?.[0].inspectionSelector)
      .toMatchObject({targetPath:[{role:"argument",index:0}]});
    expect(pickers.map(picker => picker.items.map(item => item.label))).toEqual([[], [], ["-25"]]);
    expect(sharedProcess.dispose).not.toHaveBeenCalled();
  });

  it("does not rerun or fall back to the basic value when the response omits its inspection proof", async () => {
    const { run, fixture, pickers, request, payload } = setup(source);
    fixture.editor.selection.active = at(23);
    request.mockImplementationOnce(async () => payload());
    await run();
    expect(request).toHaveBeenCalledTimes(1);
    expect(pickers[0]?.items.map(item => item.label)).toEqual(["Close"]);
    pickers[0]!.select(0);
    pickers[0]!.accept();
    expect(mocks.clipboard).not.toHaveBeenCalled();
  });

  it("preserves raw string content without displaying codicons or control characters", async () => {
    const line = 'const result: string = "$(check)\\nraw"';
    const { run, fixture, pickers } = setup("nui 1\n" + line);
    fixture.editor.selection.active = { line: 1, character: line.indexOf('"') };
    await run();
    const picker = pickers[0]!;
    expect(picker.items[0]?.label).toBe('"\\u0024(check)\\nraw"');
    expect(picker.items[0]?.description).toBe('= "\\u0024(check)\\nraw"');
    picker.select(0);
    picker.accept();
    expect(mocks.clipboard.mock.calls).toEqual([["$(check)\nraw"]]);
  });
});

it("#1939 projects multiline source fragments without comments or indentation", async () => {
  const source = [
    "nui 1", "const a: number = 100", "const b: number = 125",
    "const result: number = abs(",
    "    a - // keep this comment out of the picker",
    "    b",
    ")"
  ].join("\r\n");
  const { run, fixture, pickers, request } = setup(source);
  fixture.editor.selection.active = { line: 3, character: 23 };
  await run();
  expect(request).toHaveBeenCalledTimes(1);
  expect(pickers[0]?.items.map(item => [item.label, item.description])).toEqual([
    ["25", "= abs( a - b )"]
  ]);
});

it("#1939 joins two equivalent inspection requests on the exact same proof", async () => {
  const source = "nui 1\nconst result: number = abs(10 - 15)";
  const { run, fixture, payload, pickers, request } = setup(source);
  fixture.editor.selection.active = { line: 1, character: 23 };
  let release!: (value: EvaluationPayload) => void;
  request.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
  const first = run();
  await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(1));
  const second = run();
  release(payload(request.mock.calls[0]![0]));
  await Promise.all([first, second]);
  expect(request).toHaveBeenCalledTimes(1);
  expect(pickers[0]?.items).toEqual([]);
  expect(pickers[1]?.items.map(item => item.label)).toEqual(["5"]);
});

it("#1939 rejects structurally plausible output with a required child omitted", async () => {
  const source = "nui 1\nconst result: number = abs(10 - 15)";
  const { run, fixture, payload, pickers, request } = setup(source);
  fixture.editor.selection.active = { line: 1, character: 23 };
  request.mockImplementationOnce(async input => {
    const result = payload(input);
    if (result.inspectionResult?.status !== "ok") throw new Error("expected real capture");
    return {
      ...result, inspectionResult: { ...result.inspectionResult, nodes: result.inspectionResult.nodes.slice(0, -1) }
    };
  });
  await run();
  expect(request).toHaveBeenCalledTimes(1);
  expect(pickers[0]?.items.map(item => item.label)).toEqual(["Close"]);
  pickers[0]!.select(0);
  pickers[0]!.accept();
  expect(mocks.clipboard).not.toHaveBeenCalled();
});

it.each(["missing", "poisoned", "skipped-control", "filtered"] as const)(
  "#1939 refuses selected rows if the exact ordered publication is %s", async kind => {
    const source = [
      "nui 1", "const a: number = 100", "const b: number = 125",
      "for i in range(min: 0, max: 0, step: 1) carry total: number = 0 {",
      "  next total = total + 1", "}", "const result: number = abs(a - b)"
    ].join("\n");
    const { run, fixture, payload, pickers, request } = setup(source);
    fixture.editor.selection.active = { line: 6, character: 23 };
    let observedRealHistory: string | undefined;
    request.mockImplementationOnce(async input => {
      const good = payload(input);
      if (input.inspectionSelector?.mode !== "ordered" || !("versionId" in input.inspectionSelector) || good.inspectionResult?.status !== "ok") {
        throw new Error("expected actual ordered capture");
      }
      const selector = input.inspectionSelector;
      const history = good.computedScalarBindingVersions!;
      const original = history.find(entry => entry.versionId === selector.versionId);
      observedRealHistory = original?.status;
      if (kind === "missing") return { ...good, computedScalarBindingVersions: undefined };
      if (kind === "filtered") {
        return { ...good, computedScalarBindingVersions: history.filter(entry => entry !== original) };
      }
      return { ...good, computedScalarBindingVersions: history.map(entry => entry === original ? {
        versionId: entry.versionId, statementId: entry.statementId, bindingId: entry.bindingId, status: kind
      } : entry) };
    });
    await run();
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0]?.[0].inspectionSelector?.mode).toBe("ordered");
    expect(observedRealHistory).toBe("executed");
    expect(pickers[0]?.items.map(item => item.label)).toEqual(["Close"]);
    pickers[0]!.select(0);
    pickers[0]!.accept();
    expect(mocks.clipboard).not.toHaveBeenCalled();
  }
);

it.each([800, 5_000])("#1939 separately bounds repeated authored picker text (%s spaces)", async spaces => {
  const open = "(".repeat(70);
  const line = `const result: number = ${open}${" ".repeat(spaces)}1${")".repeat(70)}`;
  const { run, fixture, payload, request, pickers } = setup("nui 1\n" + line);
  fixture.editor.selection.active = { line: 1, character: line.indexOf("(") };
  let validRows: number | undefined;
  request.mockImplementationOnce(async input => {
    const wire = payload(input);
    const result = evaluationPayloadToResult(wire).inspectionResult;
    validRows = result?.status === "ok" ? result.nodes.length : undefined;
    return wire;
  });
  await run();
  expect(request).toHaveBeenCalledTimes(1);
  expect(validRows).toBe(71); // the same shape fits the upstream wire cap at both sizes
  const picker = pickers[0]!;
  if (spaces === 800) {
    expect(picker.items).toHaveLength(1);
    expect(picker.items.every(item => item.label === "1")).toBe(true);
    picker.select(0);
    picker.accept();
    expect(mocks.clipboard.mock.calls).toEqual([["1"]]);
  } else {
    expect(picker.items.map(item => item.label)).toEqual(["Close"]);
    picker.select(0);
    picker.accept();
    expect(mocks.clipboard).not.toHaveBeenCalled();
  }
});

describe("#1940 S2a authored statement-if result", () => {
  it.each([
    ["2 < 3", "<", "true"], ["3 < 2", "<", "false"],
    ["false and (2 < 3)", "and", "false"],
    ["false and (2 < 3)", "<", null], ["1 / 0 < 3", "<", null]
  ] as const)("shows only the reached value of %s at %s", async (source, token, expected) => {
    const authored = `if (${source}) {`;
    const { fixture, run, pickers, request } = setup(`nui 1\n${authored}\n}\n`);
    fixture.editor.selection.active.character = authored.indexOf(token);
    await run();
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0]?.[0].inspectionSelector).toBeUndefined();
    const picker = pickers[0]!;
    if (expected === null) {
      expect(picker.items).toEqual([{ label: "Close", detail: expect.stringMatching(/value|result/i) }]);
      picker.select(0);
      picker.accept();
      expect(mocks.clipboard).not.toHaveBeenCalled();
    } else {
      expect(picker.items.map(item => item.label)).toEqual([expected]);
      picker.select(0);
      picker.accept();
      expect(mocks.clipboard).toHaveBeenCalledExactlyOnceWith(expected);
    }
  });
});

it("#1940 uses the existing condition trace for an ordinary Group and a resolved geometry operand", async () => {
  const line = "  if (yes and (AB#length == 5)) {";
  const source = ["nui 1", "point A = coordinate(x: 0, y: 0)", "point B = coordinate(x: 3, y: 4)",
    "line AB = segment(start: A, end: B)", "const yes: boolean = true", "namespace Pattern {",
    line, "  }", "}"].join("\n");
  const { fixture, run, pickers, request } = setup(source, "en", true);
  fixture.editor.selection.active = { line: 6, character: line.indexOf("==") };
  await run();
  expect(pickers[0]?.items).toMatchObject([{ label: "true", description: "= AB#length == 5" }]);
  fixture.editor.selection.active = { line: 6, character: line.indexOf("length") };
  await run();
  expect(request.mock.calls.length).toBeLessThanOrEqual(2);
  expect(request.mock.calls.every(([input]) => input.inspectionSelector === undefined)).toBe(true);
  expect(pickers[1]?.items.map(item => item.label)).toEqual(["5"]);
});

it("#2468 admits a direct generated condition only with an executed frame receipt", async () => {
  const line = "  if (i < 1) {";
  const { fixture, run, pickers, request } = setup([
    "nui 1", "for i in range(min: 0, max: 1, step: 1) {", line, "  }", "}"
  ].join("\n"), "en", true, true, true);
  fixture.editor.selection.active = { line: 2, character: line.indexOf("<") };
  await run();
  expect(pickers[0]?.items.map(item => [item.label, item.detail])).toEqual([
    ["true", "Iteration 1 (0)"], ["false", "Iteration 2 (1)"]
  ]);
  expect(request.mock.calls[0]?.[0].inspectionSelector).toMatchObject({ mode: "localRange", selector: { selected: { kind: "condition" } } });
});

it("#1940 rejects a current-looking trace whose selected comparison operator is not the source operator", async () => {
  const line = "if (2 < 3) {";
  const { fixture, run, pickers, request, payload } = setup(["nui 1", line, "}"].join("\n"));
  fixture.editor.selection.active.character = line.indexOf("<");
  request.mockImplementationOnce(async input => {
    const p = payload(input);
    const condition = p.conditionEvaluationTraces?.[0]?.trace;
    if (!condition) throw new Error("Missing compiler-backed trace");
    condition.nodes[condition.rootNodeIndex]!.operator = ">";
    return p;
  });
  await run();
  expect(request).toHaveBeenCalledOnce();
  expect(pickers[0]?.items).toEqual([{ label: "Close", detail: expect.stringMatching(/value|result/i) }]);
  expect(mocks.clipboard).not.toHaveBeenCalled();
});

describe("#1940 S2h value-if reached branch", () => {
  it.each([
    ["true", "2 +", ["5"]],
    ["false", "2 +", []],
    ["false", "8 +", ["17"]],
    ["true", "8 +", []]
  ] as const)("selects the actual arm (%s) at %s", async (condition, token, values) => {
    const line = `const result: number = if (${condition}) { 2 + 3 } else { 8 + 9 }`;
    const { fixture, run, pickers, request } = setup(`nui 1\n${line}`);
    fixture.editor.selection.active.character = line.indexOf(token) + token.length - 1;
    await run();
    expect(request).toHaveBeenCalledOnce();
    expect(request.mock.calls[0]?.[0].inspectionSelector).toBeDefined();
    const picker = pickers[0]!;
    if (!values.length) {
      expect(picker.items).toEqual([{ label: "Close", detail: expect.stringMatching(/value|result/i) }]);
      expect(mocks.clipboard).not.toHaveBeenCalled();
    } else {
      expect(picker.items.map(item => item.label)).toEqual(values);
      picker.select(0);
      picker.accept();
      expect(mocks.clipboard).toHaveBeenCalledExactlyOnceWith(values[0]);
    }
  });
});

it.each([
  ["const picked: number? = 7", "match picked { some value => value + 3 none => 0 }", "match", ["10"]],
  ["const picked: number? = none", "match picked { some value => value + 3 none => 0 }", "match", ["0"]],
  ["const picked: number? = 7", "picked ?? (30 + 3)", "??", ["7"]],
  ["const picked: number? = none", "picked ?? (30 + 3)", "??", ["33"]]
] as const)("#1940 Source picker shows canonical rows without optional payloads (%s / %s)", async (input, expression, token, values) => {
  const line = `const result: number = ${expression}`;
  const { fixture, run, pickers, request } = setup(["nui 1", input, line].join("\n"));
  fixture.editor.selection.active = { line: 2, character: line.indexOf(token) };
  await run();
  expect(request).toHaveBeenCalledOnce();
  expect(pickers[0]?.items.map(item => item.label)).toEqual(values);
  pickers[0]!.select(0);
  pickers[0]!.accept();
  expect(mocks.clipboard).toHaveBeenCalledExactlyOnceWith(values[0]);
});

it.each([
  ["if (2 < 3) {", "<", "true"],
  ["if (false and (2 < 3)) {", "<", null]
] as const)("#2141 a terminal condition token preserves reached vs dormant results: %s", async (authored, token, expected) => {
  const { fixture, run, pickers, request } = setup(`nui 1\n${authored}\n}\n`);
  fixture.editor.selection.active.character = authored.indexOf(token) + token.length;
  await run();
  expect(request).toHaveBeenCalledOnce();
  expect(request.mock.calls[0]?.[0].inspectionSelector).toBeUndefined();
  if (expected === null) {
    expect(pickers[0]?.items).toEqual([{ label: "Close", detail: expect.stringMatching(/value|result/i) }]);
    expect(mocks.clipboard).not.toHaveBeenCalled();
  } else {
    expect(pickers[0]?.items.map(item => item.label)).toEqual([expected]);
  }
});

it.each([["factor", "2", "factor"], ["+", "3", "factor + 1"], ["1", "1", "1"]])(
  "#1943 shows only the invoked move value for %s and copies the raw value", async (token, raw, expression) => {
    const clause = "move L (from: (0, 0), to: (3, 0), scale: factor + 1)";
    const source = ["nui 1", "const factor: number = 2", "line L = segment(start: (0, 0), end: (2, 0))", clause].join("\n");
    const { fixture, run, pickers, request } = setup(source, "ja", true);
    fixture.editor.selection.active = { line: 3, character: clause.indexOf(token) };
    await run();
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0]?.[0].inspectionSelector).toMatchObject({ mode: "transformation", construction: "move", parameterKey: "scale" });
    expect(pickers[0]?.items.map(({ label, description }) => ({ label, description })))
      .toEqual([{ label: raw, description: "= " + expression }]);
    pickers[0]!.select(0);
    pickers[0]!.accept();
    expect(mocks.clipboard).toHaveBeenLastCalledWith(raw);
  }
);

it.each([
  { kind: "extend", definitions: ["line L = segment(start: (0, 0), end: (2, 2))"], scalar: 5,
    clause: "extend L#end(to: (n, 5))", token: "(n", path: "point.x", raw: "5" },
  { kind: "mirrorMove", definitions: ["line L = segment(start: (2, 1), end: (4, 1))"], scalar: 1,
    clause: "mirrorMove L(axis1: (n, 0), axis2: (n, 3))", token: "(n", path: "axisPoint2.x", raw: "1" },
  { kind: "edge", definitions: ["line A = segment(start: (0, 0), end: (100, 0))", "line B = segment(start: (50, -50), end: (50, 50))"], scalar: 0,
    clause: "edge [A#end, B#start](index: n)", token: " n", path: "intersectionIndex", raw: "0" }
])("#1943 $kind uses the registered host route and copies a single authored row", async ({ kind, definitions, scalar, clause, token, path, raw }) => {
  const rows = ["nui 1", `const n: number = ${scalar}`, ...definitions, clause];
  const { fixture, run, pickers, request } = setup(rows.join("\n"), "en", true);
  fixture.editor.selection.active = { line: rows.length - 1, character: clause.lastIndexOf(token) + 1 };
  await run();
  expect(request).toHaveBeenCalledOnce();
  expect(request.mock.calls[0]?.[0].inspectionSelector).toMatchObject({ mode: "transformation", construction: kind, parameterPath: path });
  expect(pickers[0]?.items.map(({ label, description }) => ({ label, description })))
    .toEqual([{ label: raw, description: "= n" }]);
  pickers[0]!.select(0);
  pickers[0]!.accept();
  expect(mocks.clipboard).toHaveBeenCalledExactlyOnceWith(raw);
});

it.each([
  ["materialized", ["line L = segment(start: (0, 0), end: (2, 0))", "const saved: line = L",
    "line Copy = from(source: saved)", "move Copy(from: (0, 0), to: (n, 0))"], 5],
  ["generated", ["for i in range(min: 0, max: 1, step: 1) {", "  line L = segment(start: (0, 0), end: (2, 0))",
    "  move L(from: (0, 0), to: (n, 0))", "}"], 4]
] as const)("#1943 does not dispatch or copy a %s transformation selection", async (_kind, fixtureRows, line) => {
  const rows = ["nui 1", "const n: number = 2", ...fixtureRows];
  const { fixture, run, pickers, request } = setup(rows.join("\n"), "en", true);
  fixture.editor.selection.active = { line, character: rows[line]!.lastIndexOf("(n") + 1 };
  await run();
  expect(request).not.toHaveBeenCalled();
  expect(pickers[0]?.items.map(row => row.label)).toEqual(["Close"]);
  pickers[0]!.select(0);
  pickers[0]!.accept();
  expect(mocks.clipboard).not.toHaveBeenCalled();
});

it.each(["reversed echo", "unproved selected span", "caret change"])(
  "#1943 refuses to copy a transformation result after %s", async reason => {
    const clause = "move [A, B](from: (0, 0), to: (dx + 1, 0))";
    const source = ["nui 1", "const dx: number = 3", "line A = segment(start: (0, 0), end: (2, 0))",
      "line B = segment(start: (0, 1), end: (2, 1))", clause].join("\n");
    const { fixture, run, pickers, request, payload } = setup(source, "en", true);
    fixture.editor.selection.active = { line: 4, character: clause.indexOf("dx") };
    request.mockImplementationOnce(async input => {
      const actual = payload(input);
      const result = actual.inspectionResult;
      if (result?.status !== "ok" || result.selector.mode !== "transformation") throw new Error("missing actual selected result");
      if (reason === "caret change") {
        fixture.editor.selection.active = { line: 4, character: clause.indexOf("+") };
        return actual;
      }
      if (reason === "reversed echo") {
        return { ...actual, inspectionResult: { ...result, selector: { ...result.selector, targets: [...result.selector.targets].reverse() } } };
      }
      return { ...actual, inspectionResult: { ...result,
        nodes: [{ ...result.nodes[0]!, span: { start: 1, end: 2 } }] } };
    });
    await run();
    expect(request).toHaveBeenCalledOnce();
    expect(pickers[0]!.items.every(row => row.copy === undefined)).toBe(true);
    if (pickers[0]!.items.length) {
      pickers[0]!.select(0);
      pickers[0]!.accept();
    }
    expect(mocks.clipboard).not.toHaveBeenCalled();
  }
);

it.each([false, true])("#2148 shows authored coordinate expression rows and copies only the selected value (ordered=%s)", async ordered => {
  const point = "point P = coordinate(x: n + 3, y: n * 4)";
  const lines = ["nui 1", "const n: number = 2", ...(ordered
    ? ["for i in range(min: 0, max: 0, step: 1) carry total: number = 0 {", "  next total = total + 1", "}"] : []), point];
  const { fixture, run, pickers, request } = setup(lines.join("\n"));
  fixture.editor.selection.active = { line: lines.length - 1, character: point.indexOf("*") };
  expect(request).not.toHaveBeenCalled();
  await run();
  expect(request).toHaveBeenCalledTimes(1);
  expect(request.mock.calls[0]?.[0].inspectionSelector).toMatchObject({
    ownerKind: "drawableNumeric", mode: ordered ? "ordered" : "ordinary", parameterKey: "y"
  });
  expect(pickers[0]?.items.map(row => row.label)).toEqual(["8"]);
  expect(pickers[0]?.items[0]?.description).toBe("= n * 4");
  pickers[0]!.select(0);
  pickers[0]!.accept();
  expect(mocks.clipboard).toHaveBeenCalledWith("8");
});

it("#2148 refuses an echoed result for a different axis, even if it evaluates equally", async () => {
  const point = "point P = coordinate(x: n + 3, y: n + 3)";
  const { fixture, run, request, payload, pickers } = setup(`nui 1\nconst n: number = 2\n${point}`);
  fixture.editor.selection.active = { line: 2, character: point.indexOf("+") };
  request.mockImplementationOnce(async input => {
    const original = payload(input);
    const result = original.inspectionResult;
    if (result?.status !== "ok" || result.selector.ownerKind !== "drawableNumeric") throw new Error("Missing current coordinate result");
    return { ...original, inspectionResult: { ...result, selector: { ...result.selector, parameterKey: "y" as const } } };
  });
  await run();
  expect(request).toHaveBeenCalledOnce();
  expect(pickers[0]?.items.some(row => row.label === "5")).toBe(false);
  expect(mocks.clipboard).not.toHaveBeenCalled();
});

it("#2148 shows the one true coordinate literal result and copies its value, not authored spelling", async () => {
  const point = "point P = coordinate(x: 1e2, y: -2.5)";
  const { fixture, run, pickers, request } = setup("nui 1\n" + point);
  fixture.editor.selection.active = { line: 1, character: point.indexOf("1e2") };
  await run();
  expect(request).toHaveBeenCalledTimes(1);
  expect(request.mock.calls[0]?.[0].inspectionSelector).toMatchObject({
    ownerKind: "drawableNumericLiteral", parameterKey: "x", targetPath: []
  });
  expect(pickers[0]?.items.map(row => [row.label, row.description])).toEqual([["100", "= 1e2"]]);
  pickers[0]!.select(0);
  pickers[0]!.accept();
  expect(mocks.clipboard).toHaveBeenCalledExactlyOnceWith("100");
});

it("#2148 displays and copies the applied label size rather than label text", async () => {
  const label = 'text L = label(text: "probe", anchor: A, size: n * 3)';
  const { fixture, run, pickers, request } = setup(["nui 1", "const n: number = 2",
    "point A = coordinate(x: 0, y: 0)", label].join("\n"));
  fixture.editor.selection.active = { line: 3, character: label.indexOf("*") };
  await run();
  expect(request).toHaveBeenCalledOnce();
  expect(request.mock.calls[0]?.[0].inspectionSelector).toMatchObject({
    ownerKind: "drawableNumeric", parameterKey: "fontSize", targetPath: []
  });
  expect(pickers[0]?.items.map(row => row.label)).toEqual(["6"]);
  pickers[0]!.select(0);
  pickers[0]!.accept();
  expect(mocks.clipboard).toHaveBeenCalledExactlyOnceWith("6");
});

it.each([false, true])("#2153 displays the actual indexed length through the native Host (ordered=%s)", async ordered => {
  const lines = ["nui 1", "line Short = segment(start: (0, 0), end: (10, 0))",
    "line Long = segment(start: (0, 0), end: (30, 0))",
    "const paths: path[] = [Short, Long]",
    "const measured: number = paths[0 + 1]#length",
    ...(ordered ? ["const count: number = paths.length"] : [])];
  const { fixture, run, pickers, request } = setup(lines.join("\n"), "en", true);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    request.mockImplementation(input => rust.evaluateInput(input));
    fixture.editor.selection.active = { line: 4, character: lines[4]!.lastIndexOf("length") + 2 };
    await run();
    expect(request).toHaveBeenCalledOnce();
    expect(request.mock.calls[0]?.[0].inspectionSelector).toMatchObject({ mode: ordered ? "ordered" : "ordinary" });
    expect(pickers[0]?.items).toEqual([expect.objectContaining({
      label: "30mm", description: "= paths[0 + 1]#length (Line length)", copy: "30",
    })]);
    pickers[0]!.select(0);
    pickers[0]!.accept();
    expect(mocks.clipboard).toHaveBeenCalledExactlyOnceWith("30");
  } finally { await rust.dispose(); }
});

it("#2153 does not publish an ordinary length response with a substituted index role", async () => {
  const lines = ["nui 1", "line A = segment(start: (0, 0), end: (10, 0))",
    "line B = segment(start: (0, 0), end: (30, 0))",
    "const paths: path[] = [A, B]", "const measured: number = paths[0 + 1]#length"];
  const { fixture, run, pickers, request } = setup(lines.join("\n"), "en", true);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    let original: EvaluationPayload["inspectionResult"];
    let sent: EvaluationPayload["inspectionResult"];
    request.mockImplementation(async input => {
      const response = await rust.evaluateInput(input);
      original = response.inspectionResult;
      if (original?.status !== "ok") return response;
      sent = { ...original, nodes: original.nodes.map(node =>
        node.path[0]?.role === "index" ? { ...node, path: [{ role: "right" }, ...node.path.slice(1)] } : node
      ) };
      return { ...response, inspectionResult: sent };
    });
    fixture.editor.selection.active = { line: 4, character: lines[4]!.lastIndexOf("length") + 2 };
    await run();
    expect(request).toHaveBeenCalledOnce();
    expect(original).toMatchObject({ status: "ok", nodes: expect.arrayContaining([
      expect.objectContaining({ path: [{ role: "index" }], value: { kind: "number", value: 1 } }),
    ]) });
    expect(sent).toMatchObject({ status: "ok", nodes: expect.arrayContaining([
      expect.objectContaining({ path: [{ role: "right" }], value: { kind: "number", value: 1 } }),
    ]) });
    expect(pickers[0]?.items).toEqual([expect.objectContaining({ label: "Close" })]);
    expect(mocks.clipboard).not.toHaveBeenCalled();
  } finally { await rust.dispose(); }
});

it.each(["en", "ja"] as const)("#2368 formats only semantic length reads, preserving raw copy (%s)", async language => {
  const lines = ["nui 1", "record R(length: number)", "const r: R = R(length: 2)",
    "const items: number[] = [6, 8]", "const Count: number = items.length",
    "line Two = segment(start: (0, 0), end: (2, 0))",
    "line AB = segment(start: (0, 0), end: (3, 4))",
    "const Direct: number = AB#length", "const Total: number = AB#length + 1",
    "const length: number = 2", 'const Caption: string = "items.length"',
    "const Saved: path = arc(center: (0, 0), radius: 10, start: 0, end: 90, direction: @counterclockwise)",
    "const ArcSize: number = Saved#length",
    "const Optional: R? = r", "const Field: number = Optional?.length ?? 0",
    "const paths: path[] = [Two, AB]", "const PathCount: number = paths.length",
    "const empty: point[] = []", "const EmptyCount: number = empty.length",
    "const Indexed: number = paths[0 + 1]#length"];
  const { fixture, run, pickers, request } = setup(lines.join("\r\n"), language, true);
  const en = language === "en";
  const arc = String(Math.PI * 5);
  const cases = [
    [2, "length:", "2", "2", "= 2"],
    [4, "items", "2", "2", en ? "= Array length (items.length)" : "= 配列の長さ (items.length)"],
    [5, "Two", "2 mm", "2", en ? "= Line length" : "= 直線の長さ"],
    [7, "length", "5 mm", "5", en ? "= Line length (AB#length)" : "= 直線の長さ (AB#length)"],
    [8, "+", "6", "6", "= AB#length + 1"],
    [9, "length", "2", "2", "= 2"],
    [10, "Caption", '"items.length"', "items.length", '= "items.length"'],
    [12, "length", arc + " mm", arc, en ? "= Arc length (Saved#length)" : "= 円弧の長さ (Saved#length)"],
    [14, "??", "2", "2", "= Optional?.length ?? 0"],
    [16, "paths", "2", "2", en ? "= Array length (paths.length)" : "= 配列の長さ (paths.length)"],
    [18, "length", "0", "0", en ? "= Array length (empty.length)" : "= 配列の長さ (empty.length)"],
    [19, "paths", "5mm", "5", en ? "= paths[0 + 1]#length (Line length)" : "= paths[0 + 1]#length (直線の長さ)"],
    [19, "+", "1", "1", "= 0 + 1"]
  ] as const;
  for (const [index, [line, token, label, copy, description]] of cases.entries()) {
    fixture.editor.selection.active = { line, character: lines[line]!.indexOf(token) };
    await run();
    const picker = pickers.at(-1)!;
    expect(picker.items[0], lines[line]).toMatchObject({ label, description });
    if (line !== 5) expect(picker.items).toHaveLength(1);
    picker.select(0);
    picker.accept();
    expect(mocks.clipboard).toHaveBeenCalledTimes(index + 1);
    expect(mocks.clipboard).toHaveBeenLastCalledWith(copy);
  }
  expect(request).toHaveBeenCalledTimes(cases.length);
});

it.each(["en", "ja"] as const)("#2368 uses the generic label without a matching concrete publication (%s)", async language => {
  const line = "const Measure: number = AB#length";
  const { fixture, run, request, payload, pickers } = setup([
    "nui 1", "line AB = segment(start: (0, 0), end: (3, 4))",
    "arc Other = arc(center: (0, 0), radius: 10, start: 0, end: 90, direction: @counterclockwise)", line
  ].join("\n"), language, true);
  request.mockImplementationOnce(async input => {
    const result = payload(input);
    const id = input.elements.find(element => element.name === "AB")?.id;
    if (!id) throw new Error("expected canonical line identity");
    const withoutConcrete = result.computedGeometry.filter(geometry => geometry.elementId !== id);
    expect(withoutConcrete.length).toBe(result.computedGeometry.length - 1);
    expect(withoutConcrete.some((geometry) => geometry.kind === "arcLine")).toBe(true);
    return { ...result, computedGeometry: withoutConcrete };
  });
  fixture.editor.selection.active = { line: 3, character: line.indexOf("length") };
  await run();
  expect(request).toHaveBeenCalledOnce();
  const picker = pickers[0]!;
  expect(picker.items.map(({ label, description }) => [label, description])).toEqual([
    ["5 mm", language === "en" ? "= Geometry length (AB#length)" : "= 図形の長さ (AB#length)"]
  ]);
  picker.select(0);
  picker.accept();
  expect(mocks.clipboard).toHaveBeenCalledExactlyOnceWith("5");
});

it("#2148 shows the static property leaf rather than the receiving drawable or the outer sum", async () => {
  const point = "point C = coordinate(x: offset + AB#length, y: 0)";
  const { fixture, run, pickers, request } = setup(["nui 1", "const offset: number = 2",
    "point A = coordinate(x: 0, y: 0)", "point B = coordinate(x: 3, y: 4)",
    "line AB = segment(start: A, end: B)", point].join("\n"), "en", true);
  fixture.editor.selection.active = { line: 5, character: point.indexOf("length") };
  await run();
  expect(request).toHaveBeenCalledOnce();
  expect(request.mock.calls[0]?.[0].inspectionSelector).toMatchObject({
    ownerKind: "drawableNumeric", parameterKey: "x", targetPath: [{ role: "right" }]
  });
  expect(pickers[0]?.items.map(row => [row.label, row.description])).toEqual([["5 mm", "= Line length (AB#length)"]]);
  pickers[0]!.select(0);
  pickers[0]!.accept();
  expect(mocks.clipboard).toHaveBeenCalledExactlyOnceWith("5");
});

it("#2148 reads the applied flat label literal and copies a single numeric row", async () => {
  const label = 'text L = label(text: "probe", anchor: A, size: 6, angleDeg: -30)';
  const { fixture, run, pickers, request } = setup(["nui 1", "point A = coordinate(x: 0, y: 0)", label].join("\n"));
  fixture.editor.selection.active = { line: 2, character: label.indexOf("-30") };
  await run();
  expect(request).toHaveBeenCalledOnce();
  expect(request.mock.calls[0]?.[0].inspectionSelector).toMatchObject({
    ownerKind: "drawableNumericLiteral", parameterKey: "angleDeg", targetPath: []
  });
  expect(pickers[0]?.items.map(row => [row.label, row.description])).toEqual([["-30", "= -30"]]);
  pickers[0]!.select(0);
  pickers[0]!.accept();
  expect(mocks.clipboard).toHaveBeenCalledExactlyOnceWith("-30");
});

it.each([false, true])("#2186 selects and copies a single exact key or expression result (ordered=%s)", async ordered => {
  const point = "point P = coordinate(x: n + 3, y: 7 - n)";
  const other = "point Q = coordinate(x: 0, y: 1e2)";
  const lines = ["nui 1", "const n: number = 2", ...(ordered
    ? ["for i in range(min: 0, max: 0, step: 1) carry total: number = 0 {", "  next total = total + 1", "}"] : []),
    point, other];
  const { fixture, run, pickers, request } = setup(lines.join("\n"));
  const proof = new Map<string, unknown>();
  const cases = [
    [point, "x:", 0, "5", "n + 3", "x"],
    [point, "x:", 1, "5", "n + 3", "x"],
    [point, "+", 0, "5", "n + 3", "x"],
    [point, "n +", 0, "2", "n", null],
    [point, "3,", 0, "3", "3", null],
    [point, "y:", 0, "5", "7 - n", "y"],
    [point, "-", 0, "5", "7 - n", "y"],
    [other, "x:", 0, "0", "0", "literalX"],
    [other, "x:", 1, "0", "0", "literalX"],
    [other, "0,", 0, "0", "0", "literalX"],
    [other, "y:", 0, "100", "1e2", "literalY"],
    [other, "1e2", 0, "100", "1e2", "literalY"]
  ] as const;
  for (const [source, token, add, value, expression, pair] of cases) {
    const character = source.indexOf(token) + add;
    fixture.editor.selection.active = { line: lines.indexOf(source), character };
    const prior = request.mock.calls.length;
    await run();
    expect(request, JSON.stringify({source, token, add, items:pickers.at(-1)?.items})).toHaveBeenCalledTimes(prior + 1);
    const selector = request.mock.calls[prior]?.[0].inspectionSelector;
    expect(selector?.mode).toBe(ordered ? "ordered" : "ordinary");
    if (pair) {
      if (proof.has(pair)) expect(selector).toEqual(proof.get(pair));
      else proof.set(pair, selector);
    }
    const picker = pickers.at(-1)!;
    expect(picker.items.map(item => [item.label, item.description])).toEqual([[value, "= " + expression]]);
    picker.select(0);
    picker.accept();
    expect(mocks.clipboard).toHaveBeenLastCalledWith(value);
  }
  expect(proof.get("x")).not.toEqual(proof.get("y"));
  expect(mocks.clipboard).toHaveBeenCalledTimes(cases.length);
  for (const character of [other.indexOf(":") + 1, other.indexOf("y:") + 2]) {
    fixture.editor.selection.active = { line: lines.indexOf(other), character };
    await run();
  }
  expect(request).toHaveBeenCalledTimes(cases.length);
  expect(mocks.clipboard).toHaveBeenCalledTimes(cases.length);
});

it("#2186 preserves distinct equal-valued owners and mixed typed/literal slots", async () => {
  const source = [
    "nui 1", "const n: number = 2",
    "point P = coordinate(x: n + 3, y: 5)",
    "point Q = coordinate(x: 7 - n, y: 5)"
  ];
  const { fixture, run, request, pickers } = setup(source.join("\n"));
  const ids: string[] = [];
  for (const [line, operator, expr] of [[2, "+", "n + 3"], [3, "-", "7 - n"]] as const) {
    const first = request.mock.calls.length;
    for (const [token, expression] of [["x:", expr], [operator, expr], ["y:", "5"], ["5)", "5"]]) {
      fixture.editor.selection.active = { line, character: source[line]!.indexOf(token!) };
      await run();
      const picker = pickers.at(-1)!;
      expect(picker.items.map(item => [item.label, item.description])).toEqual([["5", "= " + expression]]);
      picker.select(0);
      picker.accept();
      expect(mocks.clipboard).toHaveBeenLastCalledWith("5");
    }
    const [xKey, xValue, yKey, yValue] = request.mock.calls.slice(first).map(c => c[0].inspectionSelector);
    expect(xKey).toEqual(xValue);
    expect(yKey).toEqual(yValue);
    expect(xKey).toMatchObject({ ownerKind: "drawableNumeric", parameterKey: "x" });
    expect(yKey).toMatchObject({ ownerKind: "drawableNumericLiteral", parameterKey: "y" });
    if (!xKey || !yKey || !("ownerKind" in xKey) || !("ownerKind" in yKey) ||
        xKey.ownerKind !== "drawableNumeric" || yKey.ownerKind !== "drawableNumericLiteral") {
      throw new Error("Missing expected carriers");
    }
    expect(xKey.elementId).toBe(yKey.elementId);
    ids.push(xKey.elementId);
  }
  expect(ids[0]).not.toBe(ids[1]);
  expect(request).toHaveBeenCalledTimes(8);
  expect(mocks.clipboard).toHaveBeenCalledTimes(8);
});

it.each(["wrong owner", "malformed nodes"] as const)("#2186 refuses a key-origin literal result with %s", async corruption => {
  const line = "point P = coordinate(x: 0, y: 0)";
  const { fixture, run, request, payload, pickers } = setup("nui 1\n" + line);
  fixture.editor.selection.active = { line: 1, character: line.indexOf("x:") + 1 };
  request.mockImplementationOnce(async input => {
    const actual = payload(input);
    const value = actual.inspectionResult;
    if (value?.status !== "ok" || value.selector.ownerKind !== "drawableNumericLiteral") throw new Error("Missing key carrier");
    return { ...actual, inspectionResult: corruption === "wrong owner"
      ? { ...value, selector: { ...value.selector, parameterKey: "y" as const } }
      : { ...value, nodes: [] } };
  });
  await run();
  expect(request).toHaveBeenCalledOnce();
  expect(pickers[0]?.items.map(row => row.label)).toEqual(["Close"]);
  pickers[0]!.select(0);
  pickers[0]!.accept();
  expect(mocks.clipboard).not.toHaveBeenCalled();
});

it.each(["en", "ja"] as const)("#2194 relates the scalar value to its authored expression (%s)", async language => {
  const line = "point P = coordinate(x: n + 3, y: 7 - n)";
  const { fixture, run, pickers } = setup("nui 1\nconst n: number = 2\n" + line, language);
  fixture.editor.selection.active = { line: 2, character: line.indexOf("y:") };
  await run();
  const picker = pickers[0]!;
  expect(picker.items.map(row => [row.label, row.description])).toEqual([["5", "= 7 - n"]]);
  picker.select(0);
  picker.accept();
  expect(mocks.clipboard).toHaveBeenCalledExactlyOnceWith("5");
});

it("#2194 prefixes a scalar reference named x, independently of the geometry x field", async () => {
  const line = "point P = coordinate(x: 0, y: x)";
  const { fixture, run, pickers } = setup("nui 1\nconst x: number = 17\n" + line);
  fixture.editor.selection.active = { line: 2, character: line.lastIndexOf("x") };
  await run();
  const picker = pickers[0]!;
  expect(picker.items.map(row => [row.label, row.description])).toEqual([["17", "= x"]]);
  picker.select(0);
  picker.accept();
  expect(mocks.clipboard).toHaveBeenCalledExactlyOnceWith("17");
});

it.each([["en", "Coordinates"], ["ja", "座標"]] as const)(
  "#2187 presents and copies the canonical point declaration position (%s)", async (language, coordinates) => {
    const lines = [
      "nui 1", "point A = coordinate(x: 0, y: 0)", "point B = coordinate(x: 100, y: 40)",
      "point Ratio = between(start: A, end: B, ratio: 0.25)"
    ];
    const { fixture, run, request, pickers } = setup(lines.join("\n"), language);
    fixture.editor.selection.active = { line: 3, character: "point Ratio".length };
    await run();
    expect(request).toHaveBeenCalledOnce();
    expect(request.mock.calls[0]?.[0].inspectionSelector).toBeUndefined();
    const picker = pickers[0]!;
    expect(picker.items.map(item => [item.label, item.description])).toEqual([
      ["(25, 10)", `= ${coordinates}`], ["25", "= x"], ["10", "= y"]
    ]);
    expect(picker.activeItems).toEqual([picker.items[0]]);
    picker.select(0);
    picker.accept();
    expect(mocks.clipboard).toHaveBeenCalledExactlyOnceWith("(25, 10)");
  }
);

it("#2200 reads only the exact authored segment point operand through the registered command", async () => {
  const lines = ["nui 1", "point P = coordinate(x: 4, y: 6)", "point Twin = coordinate(x: 4, y: 6)",
    "line RootUse = segment(start: P, end: (0, 0))", "line TwinUse = segment(start: (0, 0), end: Twin)",
    "namespace G {", "  point P = coordinate(x: 8, y: 9)", "  line InnerUse = segment(start: (0, 0), end: P)", "}"];
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    const { fixture, run, request, pickers } = setup(lines.join("\r\n"), "en", true, true, true);
    request.mockImplementation(input => rust.evaluateInput(input));
    for (const [line, token, x, y] of [[3, "P", "4", "6"], [4, "Twin", "4", "6"], [7, "P", "8", "9"]] as const) {
      const count = request.mock.calls.length;
      const valueFrom = lines[line]!.lastIndexOf(token);
      for (const character of [valueFrom, valueFrom + token.length]) {
        fixture.editor.selection.active = { line, character };
        await run();
        const picker = pickers.at(-1)!;
        expect(picker.items.map(item => [item.label, item.description])).toEqual([
          [`(${x}, ${y})`, "= Coordinates"], [x, "= x"], [y, "= y"]
        ]);
        picker.select(0);
        picker.accept();
        expect(mocks.clipboard).toHaveBeenLastCalledWith(`(${x}, ${y})`);
      }
      expect(request).toHaveBeenCalledTimes(count + 2);
      expect(request.mock.calls.at(-1)?.[0].inspectionSelector).toBeUndefined();
    }
    const count = request.mock.calls.length;
    fixture.editor.selection.active = { line: 3, character: lines[3]!.indexOf("start") + 1 };
    await run();
    expect(request).toHaveBeenCalledTimes(count);
  } finally { await rust.dispose(); }
});

it("#2200 S2 reads a whole qualified Group point reference through the registered command", async () => {
  const lines = ["nui 1", "point P = coordinate(x: 30, y: 40)",
    "namespace G {", "  point P = coordinate(x: 4, y: 6)", "}",
    "line RootUse = segment(start: G::P, end: (0, 0))",
    "namespace Area {", "  namespace G {", "    point P = coordinate(x: 8, y: 9)", "  }",
    "  line InnerUse = segment(start: (0, 0), end: G::P)", "}"];
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    const { fixture, run, request, pickers } = setup(lines.join("\r\n"), "en", true);
    request.mockImplementation(input => rust.evaluateInput(input));
    for (const [line, x, y] of [[5, "4", "6"], [10, "8", "9"]] as const) {
      const count = request.mock.calls.length;
      const from = lines[line]!.indexOf("G::P");
      for (const index of [0, 1, 2, 3, 4]) {
        fixture.editor.selection.active = { line, character: from + index };
        await run();
        const picker = pickers.at(-1)!;
        expect(picker.items.map(item => [item.label, item.description])).toEqual([
          [`(${x}, ${y})`, "= Coordinates"], [x, "= x"], [y, "= y"]
        ]);
        picker.select(0);
        picker.accept();
        expect(mocks.clipboard).toHaveBeenLastCalledWith(`(${x}, ${y})`);
      }
      expect(request).toHaveBeenCalledTimes(count + 5);
      expect(request.mock.calls.slice(count).every(call => call[0].inspectionSelector === undefined)).toBe(true);
    }
  } finally { await rust.dispose(); }
});

it("#2200 S3 reads the exact root const operand through the registered command", async () => {
  const lines = ["nui 1", "point P = coordinate(x: 4, y: 6)", "const Alias: point = P",
    "const Twin: point = coordinate(x: 4, y: 6)",
    "line StartUse = segment(start: Alias, end: (0, 0))",
    "line EndUse = segment(start: (0, 0), end: Twin)"];
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    const { fixture, run, request, pickers } = setup(lines.join("\r\n"), "ja", true);
    request.mockImplementation(input => rust.evaluateInput(input));
    for (const [line, name, field, value] of [[4, "Alias", 0, "(4, 6)"], [5, "Twin", 2, "6"]] as const) {
      const character = lines[line]!.indexOf(name);
      for (const offset of [0, 2, name.length]) {
        fixture.editor.selection.active = { line, character: character + offset };
        await run();
        const picker = pickers.at(-1)!;
        expect(picker.items.map(item => [item.label, item.description])).toEqual([
          ["(4, 6)", "= 座標"], ["4", "= x"], ["6", "= y"]
        ]);
        picker.select(field);
        picker.accept();
        expect(mocks.clipboard).toHaveBeenLastCalledWith(value);
      }
    }
    expect(request).toHaveBeenCalledTimes(6);
    expect(request.mock.calls.every(([input]) => input.inspectionSelector === undefined)).toBe(true);
    fixture.editor.selection.active = { line: 4, character: lines[4]!.indexOf("Alias") - 1 };
    await run();
    expect(request).toHaveBeenCalledTimes(6);
    expect(mocks.clipboard).toHaveBeenCalledTimes(6);
    fixture.editor.selection.active = { line: 4, character: lines[4]!.indexOf("Alias") };
    request.mockRejectedValueOnce(new Error("Rust unavailable"));
    await run();
    expect(pickers.at(-1)?.items.map(row => row.label)).toEqual(["閉じる"]);
    for (const invalidate of [() => pickers.at(-1)!.esc(), () => { fixture.doc.version++; }]) {
      await run();
      const picker = pickers.at(-1)!;
      expect(picker.items).toHaveLength(3);
      picker.select(0);
      invalidate();
      picker.accept();
    }
    expect(request).toHaveBeenCalledTimes(9);
    expect(mocks.clipboard).toHaveBeenCalledTimes(6);
  } finally { await rust.dispose(); }
});

it("#2200 S4 shows the exact authored source-use endpoint before later mutations", async () => {
  const lines = ["nui 1", "line Base = segment(start: (4, 6), end: (5, 7))",
    "line Before = segment(start: Base#start, end: (0, 0))",
    "move Base(from: (0, 0), to: (10, 20))",
    "line After = segment(start: (0, 0), end: Base#end)",
    "reverse Base()"];
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    const { fixture, run, request, pickers } = setup(lines.join("\r\n"), "en", true);
    request.mockImplementation(input => rust.evaluateInput(input));
    for (const [line, token, x, y] of [[2, "Base#start", "4", "6"], [4, "Base#end", "15", "27"]] as const) {
      const begin = lines[line]!.indexOf(token);
      for (const offset of [0, 4, 5, token.length]) {
        fixture.editor.selection.active = { line, character: begin + offset };
        await run();
        const picker = pickers.at(-1)!;
        expect(picker.items.map(item => [item.label, item.description])).toEqual([
          [`(${x}, ${y})`, "= Coordinates"], [x, "= x"], [y, "= y"]
        ]);
        picker.select(0);
        picker.accept();
        expect(mocks.clipboard).toHaveBeenLastCalledWith(`(${x}, ${y})`);
      }
    }
    expect(request).toHaveBeenCalledTimes(8);
    expect(request.mock.calls.every(([input]) => input.inspectionSelector === undefined)).toBe(true);
    fixture.editor.selection.active = { line: 4, character: lines[4]!.indexOf("Base#end") - 1 };
    await run();
    expect(request).toHaveBeenCalledTimes(8);
    expect(mocks.clipboard).toHaveBeenCalledTimes(8);
  } finally { await rust.dispose(); }
});

it("#2200 S5 reads only the exact polar start, arc center and Bezier endpoints", async () => {
  const lines = ["nui 1", "point Origin = coordinate(x: 4, y: 6)", "point Twin = coordinate(x: 4, y: 6)",
    "point Far = coordinate(x: 11, y: 15)", "point Mid = coordinate(x: 7, y: 9)",
    "line L = polar(start: Origin, angle: 45, length: 20)",
    "arc A = arc(center: Twin, radius: 5, start: 0, end: 90)",
    "curve C = bezier(start: Origin, end: Far, intermediates: [knot(point: Mid, angle: 45, incoming: 3, outgoing: 5)])"];
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    const { fixture, run, request, pickers } = setup(lines.join("\r\n"), "en", true);
    request.mockImplementation(input => rust.evaluateInput(input));
    for (const [line, token, x, y] of [[5,"Origin","4","6"], [6,"Twin","4","6"], [7,"Origin","4","6"], [7,"Far","11","15"]] as const) {
      const begin = lines[line]!.indexOf(token);
      for (const offset of [0, 1, token.length]) {
        fixture.editor.selection.active = { line, character: begin + offset };
        await run();
        const picker = pickers.at(-1)!;
        expect(picker.items.map(item => [item.label, item.description])).toEqual([
          [`(${x}, ${y})`, "= Coordinates"], [x, "= x"], [y, "= y"]
        ]);
        picker.select(0);
        picker.accept();
        expect(mocks.clipboard).toHaveBeenLastCalledWith(`(${x}, ${y})`);
      }
    }
    expect(request).toHaveBeenCalledTimes(12);
    expect(request.mock.calls.every(([input]) => input.inspectionSelector === undefined)).toBe(true);
    fixture.editor.selection.active = { line: 7, character: lines[7]!.indexOf("Mid") };
    await run();
    expect(request).toHaveBeenCalledTimes(12);
    expect(mocks.clipboard).toHaveBeenCalledTimes(12);
  } finally { await rust.dispose(); }
});

it.each([["ViaAgain", "4"], ["Polar", "14"]] as const)(
  "#2200 S6 shows the exact const occurrence for %s through the registered command",
  async (name, x) => {
    const lines = ["nui 1", "point P = coordinate(x: 4, y: 6)", "const Alias: point = P",
      "const Via: point = Alias", "const ViaAgain: point = Via",
      "const Polar: point = polar(from: ViaAgain, angle: 0, distance: 10)",
      "line Use = segment(start: ViaAgain, end: Polar)"];
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    try {
      const { fixture, run, request, pickers } = setup(lines.join("\r\n"), "en", true);
      request.mockImplementation(input => rust.evaluateInput(input));
      const column = lines[6]!.indexOf(name);
      for (const relative of [0, 2, name.length]) {
        fixture.editor.selection.active = { line: 6, character: column + relative };
        await run();
        const picker = pickers.at(-1)!;
        expect(picker.items.map(item => [item.label, item.description])).toEqual([
          [`(${x}, 6)`, "= Coordinates"], [x, "= x"], ["6", "= y"]
        ]);
        picker.select(1);
        picker.accept();
        expect(mocks.clipboard).toHaveBeenLastCalledWith(x);
      }
      expect(request).toHaveBeenCalledTimes(3);
      expect(request.mock.calls.every(([input]) => input.inspectionSelector === undefined)).toBe(true);
    } finally { await rust.dispose(); }
  }
);

it.each([
  [3, "from", "Origin", "4", "6"], [4, "from", "Origin", "4", "6"],
  [5, "start", "Origin", "4", "6"], [5, "end", "Far", "10", "20"]
] as const)("#2200 S7 reports the selected input of point construction %s %s", async (line, _key, name, x, y) => {
  const lines = ["nui 1", "point Origin = coordinate(x: 4, y: 6)", "point Far = coordinate(x: 10, y: 20)",
    "point Offset = offset(from: Origin, dx: 10, dy: 5)", "point Polar = polar(from: Origin, angle: 0, distance: 10)",
    "point Half = between(start: Origin, end: Far, ratio: 0.5)"];
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    const { fixture, run, request, pickers } = setup(lines.join("\r\n"), "en", true);
    request.mockImplementation(input => rust.evaluateInput(input));
    fixture.editor.selection.active = { line, character: lines[line]!.indexOf(name) + 1 };
    await run();
    const picker = pickers.at(-1);
    expect(picker?.items.map(item => [item.label, item.description])).toEqual([
      [`(${x}, ${y})`, "= Coordinates"], [x, "= x"], [y, "= y"]
    ]);
    picker!.select(2);
    picker!.accept();
    expect(mocks.clipboard).toHaveBeenLastCalledWith(y);
    expect(request).toHaveBeenCalledOnce();
    expect(request.mock.calls[0]![0].inspectionSelector).toBeUndefined();
  } finally { await rust.dispose(); }
});

it("#2200 S8 resolves deep and explicit-root names in the registered Rust command", async () => {
  const lines = ["nui 1", "namespace Outer {", "  namespace 中 {", "    point 𐐀P = coordinate(x: 4, y: 6)", "  }", "}",
    "line Root = segment(start: Outer::中::𐐀P, end: (0, 0))", "namespace Room {", "  namespace Outer {", "    namespace 中 {",
    "      point 𐐀P = coordinate(x: 8, y: 9)", "    }", "  }",
    "  line Local = segment(start: Outer::中::𐐀P, end: (0, 0))",
    "  line Absolute = segment(start: (0, 0), end: ::Outer::中::𐐀P)", "}"];
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    const { fixture, run, request, pickers } = setup(lines.join("\r\n"), "en", true);
    request.mockImplementation(input => rust.evaluateInput(input));
    for (const [line, name, x, y] of [[6, "Outer::中::𐐀P", "4", "6"], [13, "Outer::中::𐐀P", "8", "9"],
      [14, "::Outer::中::𐐀P", "4", "6"]] as const) {
      const start = lines[line]!.indexOf(name);
      for (const offset of [0, name.indexOf("::") + 1, name.indexOf("𐐀") + 1, name.length]) {
        fixture.editor.selection.active = { line, character: start + offset };
        await run();
        const picker = pickers.at(-1);
        expect(picker?.items.map(item => item.label)).toEqual([`(${x}, ${y})`, x, y]);
        picker!.select(0);
        picker!.accept();
        expect(mocks.clipboard).toHaveBeenLastCalledWith(`(${x}, ${y})`);
      }
    }
    expect(request).toHaveBeenCalledTimes(12);
    expect(request.mock.calls.every(([input]) => input.inspectionSelector === undefined)).toBe(true);
  } finally { await rust.dispose(); }
});

it.each([
  ["L", "100", "(0, 0)", "(100, 0)"], ["V", "20", "(70, -10)", "(70, 10)"]
] as const)("#2200 S9 shows the exact intersection input %s through the registered Rust command",
  async (name, length, start, end) => {
    const use = "point Cross = intersection(line1: L, line2: V)";
    const lines = ["nui 1", "line L = segment(start: (0, 0), end: (100, 0))",
      "line V = segment(start: (70, -10), end: (70, 10))", use];
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    try {
      const { fixture, run, request, pickers } = setup(lines.join("\r\n"), "en", true);
      request.mockImplementation(input => rust.evaluateInput(input));
      for (const offset of [0, 1]) {
        fixture.editor.selection.active = { line: 3, character: use.indexOf(name) + offset };
        await run();
        const picker = pickers.at(-1);
        expect(picker?.items.map(item => item.label).slice(0, 3)).toEqual([`${length} mm`, start, end]);
        picker!.select(0);
        picker!.accept();
        expect(mocks.clipboard).toHaveBeenLastCalledWith(length);
      }
      expect(request).toHaveBeenCalledTimes(2);
      expect(request.mock.calls.every(([input]) => input.inspectionSelector === undefined)).toBe(true);
    } finally { await rust.dispose(); }
  }
);

it("#2200 S10 shows the line, not the constructed point, for bare onLine through the Rust command", async () => {
  const lines = ["nui 1", "line Equal = segment(start: (0, 0), end: (100, 0))",
    "line 𐐀L = segment(start: (0, 0), end: (100, 0))", "point At = onLine(from: 𐐀L, distance: 20)"];
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    const { fixture, run, request, pickers } = setup(lines.join("\r\n"), "en", true);
    request.mockImplementation(input => rust.evaluateInput(input));
    const start = lines[3]!.indexOf("𐐀L");
    for (const offset of [0, 1, "𐐀L".length]) {
      fixture.editor.selection.active = { line: 3, character: start + offset };
      await run();
      const picker = pickers.at(-1);
      expect(picker?.items.map(item => item.label).slice(0, 3)).toEqual(["100 mm", "(0, 0)", "(100, 0)"]);
      picker!.select(0);
      picker!.accept();
      expect(mocks.clipboard).toHaveBeenLastCalledWith("100");
    }
    expect(request).toHaveBeenCalledTimes(3);
    expect(request.mock.calls.every(([input]) => input.inspectionSelector === undefined)).toBe(true);
  } finally { await rust.dispose(); }
});

it.each([
  [12, "G::P", ["(8, 9)", "8", "9"]], [13, "::G::P", ["(4, 6)", "4", "6"]],
  [14, "::R", ["(3, 2)", "3", "2"]], [15, "G::Edge", ["100 mm", "(0, 9)", "(100, 9)"]],
  [16, "::G::Edge", ["100 mm", "(0, 6)", "(100, 6)"]], [16, "::V", ["65 mm", "(70, -10)", "(70, 55)"]]
] as const)("#2200 S11 keeps the entire nested and root-qualified ordinary operand (%s, %s)",
  async (line, name, labels) => {
    const lines = ["nui 1", "namespace G {", "  point P = coordinate(x: 4, y: 6)",
      "  line Edge = segment(start: (0, 6), end: (100, 6))", "}",
      "point R = coordinate(x: 3, y: 2)", "line V = segment(start: (70, -10), end: (70, 55))",
      "namespace Room {", "  namespace G {", "    point P = coordinate(x: 8, y: 9)",
      "    line Edge = segment(start: (0, 9), end: (100, 9))", "  }", "  line Polar = polar(start: G::P, angle: 0, length: 10)",
      "  arc Arc = arc(center: ::G::P, radius: 10, start: 0, end: 90)", "  line Root = segment(start: ::R, end: (0, 0))",
      "  point Local = intersection(line1: G::Edge, line2: ::V)", "  point Absolute = intersection(line1: ::G::Edge, line2: ::V)",
      "}"];
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    try {
      const { fixture, run, request, pickers } = setup(lines.join("\r\n"), "en", true);
      request.mockImplementation(input => rust.evaluateInput(input));
      const column = lines[line]!.indexOf(name);
      expect(column).toBeGreaterThan(0);
      for (const offset of [0, 1, name.length]) {
        fixture.editor.selection.active = { line, character: column + offset };
        await run();
        const picker = pickers.at(-1);
        expect(picker?.items.map(item => item.label).slice(0, 3)).toEqual(labels);
        picker!.select(1);
        picker!.accept();
        expect(mocks.clipboard).toHaveBeenLastCalledWith(labels[1]);
      }
      expect(request).toHaveBeenCalledTimes(3);
      expect(request.mock.calls.every(([input]) => input.inspectionSelector === undefined)).toBe(true);
    } finally { await rust.dispose(); }
  }
);

describe.each([
  ["line L = polar(start: (0, 0), angle: 0, length: 10)", "L", "Line length"],
  ["arc A = arc(center: (0, 0), radius: 10, start: 0, end: 180)", "A", "Arc length"],
  ["curve B = bezier(start: (0, 4), end: (12, 4))", "B", "Curve length"],
  ["line C = polyline(points: [(0, 4), (5, 5), (12, 4)], closed: false)", "C", "Path length"],
  ["line J = join(paths: [L0, L1], closed: false)", "J", "Path length"],
  ["line O = offset(sources: [L0], distance: 2, side: @left)", "O", "Path length"]
] as const)("#2200 S12 existing rows for bare %s", (definition, source, lengthKind) => {
  it.each(["intersection", "onLine"] as const)("through %s in the registered Rust Host", async form => {
    const use = form === "intersection"
      ? `point Use = intersection(line1: ${source}, line2: V)` : `point Use = onLine(from: ${source}, distance: 3)`;
    const lines = ["nui 1", "line L0 = segment(start: (0, 2), end: (6, 2))",
      "line L1 = segment(start: (6, 2), end: (12, 2))", "line V = segment(start: (3, -10), end: (3, 15))", definition, use];
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    try {
      const { fixture, run, request, pickers } = setup(lines.join("\r\n"), "en", true);
      request.mockImplementation(input => rust.evaluateInput(input));
      fixture.editor.selection.active = { line: 4, character: definition.indexOf(` ${source} `) + 1 };
      await run();
      const original = pickers.at(-1)!;
      const rows = original.items.map(item => [item.label, item.description]);
      expect(rows[0]?.[1]).toBe(`= ${lengthKind}`);
      original.select(0);
      original.accept();
      const raw = mocks.clipboard.mock.lastCall?.[0];
      expect(typeof raw).toBe("string");
      fixture.editor.selection.active = { line: 5, character: use.indexOf(form === "intersection" ? "line1: " : "from: ") +
        (form === "intersection" ? "line1: ".length : "from: ".length) };
      await run();
      const operand = pickers.at(-1)!;
      expect(operand.items.map(item => [item.label, item.description])).toEqual(rows);
      operand.select(0);
      operand.accept();
      expect(mocks.clipboard).toHaveBeenLastCalledWith(raw);
      expect(request.mock.calls.every(([input]) => input.inspectionSelector === undefined)).toBe(true);
    } finally { await rust.dispose(); }
  });
});

it.each([[false, 2, "Base#start", "0", "0"], [true, 2, "Base#start", "0", "0"],
  [true, 4, "Base#end", "110", "20"]] as const)(
  "#2200 S13 reads the exact input endpoint of onLine (%s staged, line %s)", async (staged, line, name, x, y) => {
    const source = ["nui 1", "line Base = segment(start: (0, 0), end: (100, 0))",
      "point Before = onLine(from: Base#start, distance: 20)", "move Base(from: (0, 0), to: (10, 20))",
      "point After = onLine(from: Base#end, distance: 20)", "reverse Base()"];
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    try {
      const { fixture, run, request, pickers } = setup((staged ? source : source.slice(0, 3)).join("\r\n"), "en", true);
      request.mockImplementation(input => rust.evaluateInput(input));
      const first = source[line]!.indexOf(name);
      for (const offset of [0, name.indexOf("#"), name.length]) {
        fixture.editor.selection.active = { line, character: first + offset };
        await run();
        const picker = pickers.at(-1);
        expect(picker?.items.map(item => [item.label, item.description])).toEqual([
          [`(${x}, ${y})`, "= Coordinates"], [x, "= x"], [y, "= y"]
        ]);
        picker!.select(0);
        picker!.accept();
        expect(mocks.clipboard).toHaveBeenLastCalledWith(`(${x}, ${y})`);
      }
      expect(request).toHaveBeenCalledTimes(3);
      expect(request.mock.calls.every(([input]) => input.inspectionSelector === undefined)).toBe(true);
    } finally { await rust.dispose(); }
  }
);

describe.each(["line", "path"] as const)("#2200 S14 pure required %s value", type => {
  it.each([
    [6, "Beam#start", [["(0, 3)", "= Coordinates"], ["0", "= x"], ["3", "= y"]], "(0, 3)"],
    [7, "Beam", [["10 mm", "= Line length"], ["(0, 3)", "= Start point"], ["(10, 3)", "= End point"],
      ["0", "= Start angle"], ["180", "= End angle"]], "10"],
    [8, "Beam#end", [["(10, 3)", "= Coordinates"], ["10", "= x"], ["3", "= y"]], "(10, 3)"]
  ] as const)("reads the exact operand through actual registered Rust Host at line %s", async (line, name, labels, copy) => {
    const source = ["nui 1", "line Equal = segment(start: (0, 3), end: (10, 3))", "point Seed = coordinate(x: 0, y: 3)",
      "line V = segment(start: (3, 0), end: (3, 15))", `const Beam: ${type} = segment(start: Seed, end: (10, 3))`,
      `const Twin: ${type} = segment(start: (0, 3), end: (10, 3))`, "line Use = segment(start: Beam#start, end: (13, 5))",
      "point Cross = intersection(line1: Beam, line2: V)", "point At = onLine(from: Beam#end, distance: 2)"];
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    try {
      const { fixture, run, request, pickers } = setup(source.join("\r\n"), "en", true);
      request.mockImplementation(input => rust.evaluateInput(input));
      const first = source[line]!.indexOf(name);
      for (const offset of [0, 2, name.length]) {
        fixture.editor.selection.active = { line, character: first + offset };
        await run();
        const picker = pickers.at(-1)!;
        expect(picker.items.map(item => [item.label, item.description])).toEqual(labels);
        picker.select(0);
        picker.accept();
        expect(mocks.clipboard).toHaveBeenLastCalledWith(copy);
      }
      expect(request).toHaveBeenCalledTimes(3);
      expect(request.mock.calls.every(([input]) => input.inspectionSelector === undefined)).toBe(true);
    } finally { await rust.dispose(); }
  });
});

it("#2200 localizes result rows and forbids fallback, cancelled, or stale copy", async () => {
  const line = "line L = segment(start: (0, 0), end: Operand)";
  const source = ["nui 1", "point Operand = coordinate(x: 4, y: 6)", line].join("\n");
  const { fixture, run, request, pickers } = setup(source, "ja", true);
  fixture.editor.selection.active = { line: 2, character: line.indexOf("Operand") + 3 };
  request.mockRejectedValueOnce(new Error("Rust unavailable"));
  await run();
  expect(request).toHaveBeenCalledOnce();
  expect(request.mock.calls[0]![0].inspectionSelector).toBeUndefined();
  expect(pickers.at(-1)?.items.map(row => row.label)).toEqual(["閉じる"]);
  for (const invalidate of [() => pickers.at(-1)!.esc(), () => { fixture.doc.version++; }]) {
    await run();
    const picker = pickers.at(-1)!;
    expect(picker.items.map(row => [row.label, row.description])).toEqual([
      ["(4, 6)", "= 座標"], ["4", "= x"], ["6", "= y"]
    ]);
    picker.select(0);
    invalidate();
    picker.accept();
  }
  expect(request).toHaveBeenCalledTimes(3);
  expect(mocks.clipboard).not.toHaveBeenCalled();
  await run();
  const current = pickers.at(-1)!;
  current.select(2);
  current.accept();
  expect(mocks.clipboard).toHaveBeenCalledExactlyOnceWith("6");

  const graph = await graphSetup(['nui 1', 'import "./parts.nui" as lib', source.split("\n")[1]!, line].join("\n"));
  graph.fixture.editor.selection.active = { line: 3, character: line.indexOf("Operand") + 3 };
  await graph.run();
  // #2214's newly settled bare graph segment operand route accepts the same
  // selected point. Keep the explicit unsupported construction control.
  expect(graph.pickers.at(-1)?.items.map(row => row.label)).toEqual(["(4, 6)","4","6"]);
  expect(graph.request).toHaveBeenCalledOnce();
  expect(graph.request.mock.calls[0]![0].inspectionSelector).toBeUndefined();
  graph.fixture.editor.selection.active={line:3,character:line.indexOf("segment")};
  await graph.run();
  expect(graph.pickers.at(-1)?.items.map(row=>row.label)).toEqual(["Close"]);
  expect(graph.request).toHaveBeenCalledOnce();
  expect(mocks.clipboard).toHaveBeenCalledTimes(1);
});

it.each([[0, "(0, -2.125)"], [1, "0"], [2, "-2.125"]] as const)(
  "#2187 lets only the explicitly accepted point row write the clipboard (%s)", async (row, expected) => {
    const line = "point Hidden = coordinate(x: 0, y: -2.125)";
    const { fixture, run, request, pickers } = setup("nui 1\n" + line);
    fixture.editor.selection.active = { line: 1, character: line.indexOf("Hidden") };
    await run();
    let picker = pickers[0]!;
    picker.esc();
    picker.accept();
    expect(mocks.clipboard).not.toHaveBeenCalled();
    await run();
    picker = pickers[1]!;
    expect(picker.items).toHaveLength(3);
    picker.select(row);
    picker.accept();
    expect(mocks.clipboard).toHaveBeenCalledExactlyOnceWith(expected);
    expect(request).toHaveBeenCalledTimes(2);
  }
);

it.each([[0, "(-0, 0)"], [1, "-0"], [2, "0"]] as const)(
  "preserves negative and positive zero in the published point rows and raw copy (%s)", async (row, expected) => {
    const line = "point Signed = coordinate(x: -0, y: 0)";
    const { fixture, run, request, pickers } = setup("nui 1\n" + line);
    fixture.editor.selection.active = { line: 1, character: line.indexOf("Signed") };
    await run();
    expect(request).toHaveBeenCalledOnce();
    expect(request.mock.calls[0]?.[0].inspectionSelector).toBeUndefined();
    const picker = pickers[0]!;
    expect(picker.items.map(item => [item.label, item.description])).toEqual([
      ["(-0, 0)", "= Coordinates"], ["-0", "= x"], ["0", "= y"]
    ]);
    picker.select(row);
    picker.accept();
    expect(mocks.clipboard).toHaveBeenCalledExactlyOnceWith(expected);
  }
);

it("#2187 refuses point failure, outside-name and disabled without fallback copy", async () => {
  const a = "point A = coordinate(x: 0, y: 1)";
  const b = "point B = coordinate(x: 3, y: 1/0)";
  const { fixture, run, request, pickers } = setup(["nui 1", a, b].join("\n"));
  fixture.editor.selection.active = { line: 1, character: a.indexOf("=") };
  await run();
  expect(request).not.toHaveBeenCalled();
  fixture.editor.selection.active = { line: 1, character: a.indexOf("A") };
  request.mockRejectedValueOnce(new Error("Rust offline"));
  await run();
  expect(request).toHaveBeenCalledOnce();
  expect(pickers.at(-1)?.items.map(row => row.label)).toEqual(["Close"]);
  fixture.editor.selection.active = { line: 2, character: b.indexOf("B") };
  await run();
  expect(request).toHaveBeenCalledTimes(2);
  const picker = pickers.at(-1)!;
  expect(picker.items.map(row => row.label)).toEqual(["Close"]);
  picker.select(0);
  picker.accept();
  expect(mocks.clipboard).not.toHaveBeenCalled();
});

it("#2187 shares matching point work but isolates a legacy no-selector command with different fallback policy", async () => {
  const point = "point P = coordinate(x: 7, y: 8)";
  const constant = "const Width: number = 12";
  const { fixture, run, request, payload, pickers } = setup(["nui 1", point, constant].join("\n"));
  let release!: (result: EvaluationPayload) => void;
  request.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
  fixture.editor.selection.active = { line: 1, character: point.indexOf("P") };
  const first = run();
  await vi.waitFor(() => expect(request).toHaveBeenCalledOnce());
  const same = run();
  expect(request).toHaveBeenCalledOnce();
  fixture.editor.selection.active = { line: 2, character: constant.indexOf("Width") };
  const legacy = run();
  expect(request).toHaveBeenCalledOnce();
  release(payload(request.mock.calls[0]![0]));
  await Promise.all([first, same, legacy]);
  expect(request).toHaveBeenCalledTimes(2);
  expect(request.mock.calls.map(call => call[0].inspectionSelector)).toEqual([undefined, undefined]);
  expect(pickers.map(p => p.items.map(row => row.label))).toEqual([[], [], ["12"]]);
  expect(mocks.clipboard).not.toHaveBeenCalled();
});

it("#2187 refuses a stale accepted point row after a Host generation change", async () => {
  const { fixture, run, pickers } = setup("nui 1\npoint P = coordinate(x: 7, y: 8)");
  fixture.editor.selection.active = { line: 1, character: "point ".length };
  await run();
  expect(pickers[0]?.items.map(row => row.label)).toEqual(["(7, 8)", "7", "8"]);
  pickers[0]!.select(0);
  fixture.generation++;
  pickers[0]!.accept();
  expect(mocks.clipboard).not.toHaveBeenCalled();
});


it("#2187 uses the active end of a nonempty point selection, not its anchor", async () => {
  const point = "point P = coordinate(x: 4, y: -5)";
  const other = "point Q = coordinate(x: 20, y: 30)";
  const { fixture, run, request, pickers } = setup(["nui 1", point, other].join("\n"));
  fixture.editor.selection.anchor = { line: 2, character: other.indexOf("Q") };
  fixture.editor.selection.active = { line: 1, character: "point P".length };
  await run();
  expect(request).toHaveBeenCalledOnce();
  expect(pickers[0]?.items.map(row => row.label)).toEqual(["(4, -5)", "4", "-5"]);
  // Reverse the selection: the former anchor is now the active end.
  [fixture.editor.selection.active, fixture.editor.selection.anchor] =
    [fixture.editor.selection.anchor, fixture.editor.selection.active];
  await run();
  expect(pickers[1]?.items.map(row => row.label)).toEqual(["(20, 30)", "20", "30"]);
});

it("#2172 copies just the selected value of the nested definition-local const via the registered command", async () => {
  const text = [
    "nui 1", "module M(value: number) {", "  const Local: number = value + 1", "}",
    "module Outer() {", "  instance Inner = M(value: 10)", "}", "instance Only = Outer()"
  ].join("\n");
  const harness = setup(text);
  harness.fixture.editor.selection.active = { line: 2, character: 9 };
  await harness.run();
  const picker = harness.pickers.at(-1)!;
  expect(picker.items).toHaveLength(1);
  expect(picker.items[0]).toMatchObject({ label: "11" });
  expect(harness.request).toHaveBeenCalledTimes(1);
  expect(harness.request.mock.calls[0]?.[0]).not.toHaveProperty("selectedModuleInstanceIds");
  picker.select(0);
  picker.accept();
  await vi.waitFor(() => expect(mocks.clipboard).toHaveBeenCalledExactlyOnceWith("11"));
});

it("#2158 displays one actual coalesce result and copies only the reached primitive", async () => {
  const lines = ["nui 1", "record R(flag: boolean, label: string)",
    'const r: R? = R(flag: false, label: "")', "const missing: R? = none",
    "const flag: boolean = r?.flag ?? true", 'const label: string = r?.label ?? "fallback"',
    'const reached: string = missing?.label ?? "fallback"'];
  const { fixture, run, pickers, request } = setup(lines.join("\r\n"), "en", true);
  for (const [i, token, copied, expression] of [
    [4, "??", "false", "r?.flag ?? true"], [5, "??", "", 'r?.label ?? "fallback"'],
    [6, '"fallback"', "fallback", '"fallback"']
  ] as const) {
    fixture.editor.selection.active = { line: i, character: lines[i]!.indexOf(token) };
    await run();
    const picker = pickers.at(-1)!;
    expect(picker.items.map(item => [item.label, item.description])).toEqual([[i === 4 ? copied : JSON.stringify(copied), "= " + expression]]);
    picker.select(0);
    picker.accept();
    expect(mocks.clipboard).toHaveBeenLastCalledWith(copied);
  }
  expect(request).toHaveBeenCalledTimes(3);
  fixture.editor.selection.active = { line: 4, character: lines[4]!.indexOf("?.") + 2 };
  await run();
  expect(request).toHaveBeenCalledTimes(3);
  fixture.editor.selection.active = { line: 4, character: lines[4]!.indexOf("true") };
  await run();
  expect(request).toHaveBeenCalledTimes(4);
  expect(mocks.clipboard).toHaveBeenCalledTimes(3);
  fixture.editor.selection.active = { line: 5, character: lines[5]!.indexOf("??") };
  await run();
  pickers.at(-1)!.esc();
  expect(mocks.clipboard).toHaveBeenCalledTimes(3);
});

it("#2158 graph coalesce and fallback never dispatch or copy through the registered command", async () => {
  for (const initializer of ["[]", "none"]) {
    const line = "const seen: number = items?.length ?? 17";
    const source = ["nui 1", 'import "./parts.nui" as lib', `const items: number[]? = ${initializer}`, line].join("\n");
    const harness = await graphSetup(source);
    for (const token of ["??", "17"]) {
      harness.fixture.editor.selection.active = { line: 3, character: line.indexOf(token) };
      await harness.run();
      expect(harness.pickers.at(-1)!.items[0]?.label).toBe("Close");
    }
    expect(harness.request).not.toHaveBeenCalled();
    expect(harness.rust.get).not.toHaveBeenCalled();
    expect(mocks.clipboard).not.toHaveBeenCalled();
  }
});

it.each([false, true])("#2156 shows only the selected authored field result and copies only its value (ordered=%s)", async ordered => {
  const declaration = 'const c: Config = Config(label: "", amount: 5 + 7, flag: false)';
  const lines = ["nui 1", "record Config(amount: number, flag: boolean, label: string)",
    ...(ordered ? ["for i in range(min: 0, max: 0, step: 1) carry total: number = 0 {",
      "  next total = total + 1", "}"] : []), declaration];
  const { fixture, run, pickers, request } = setup(lines.join("\r\n"), "en", true);
  const row = lines.indexOf(declaration);
  let attempts = 0;
  for (const [token, value, expression] of [["amount", "12", "5 + 7"], ["+", "12", "5 + 7"], ["5", "5", "5"],
    ["7", "7", "7"], ["flag", "false", "false"], ["label", "", '""']] as const) {
    fixture.editor.selection.active = { line: row, character: declaration.indexOf(token) };
    await run();
    expect(request).toHaveBeenCalledTimes(++attempts);
    const picker = pickers.at(-1)!;
    expect(picker.items.map(item => [item.label, item.description])).toEqual([[value === "" ? '""' : value, "= " + expression]]);
    picker.select(0);
    picker.accept();
    expect(mocks.clipboard).toHaveBeenLastCalledWith(value);
  }
  fixture.editor.selection.active = { line: row, character: declaration.indexOf("amount:") + "amount:".length };
  await run();
  expect(request).toHaveBeenCalledTimes(attempts);
  expect(mocks.clipboard).toHaveBeenCalledTimes(attempts);
  fixture.editor.selection.active = { line: row, character: declaration.indexOf("amount") };
  await run();
  expect(request).toHaveBeenCalledTimes(attempts + 1);
  pickers.at(-1)!.esc();
  expect(mocks.clipboard).toHaveBeenCalledTimes(attempts);

  await run();
  const stale = pickers.at(-1)!;
  stale.select(0);
  fixture.doc.version += 1;
  stale.accept();
  expect(mocks.clipboard).toHaveBeenCalledTimes(attempts);
});

it.each([false,true])("#2169 N registered nested numeric constructor field label and child tokens (carry=%s)", async carry => {
  const declaration="const Target: Pair = Pair(size: Size(value: 40 + 2), other: Size(value: 40 + 2))";
  const lines=["nui 1","record Size(value: number)","record Pair(size: Size, other: Size)",
    ...(carry?["for i in range(min: 0, max: 0, step: 1) carry total: number = 0 {","  next total = total + 1","}"]:[]),declaration];
  const {fixture,run,pickers,request}=setup(lines.join("\r\n"),"en",true);
  const line=lines.length-1;
  let attempts=0;
  for(const [token,expected,expression] of [["value","42","40 + 2"],["+","42","40 + 2"],["40","40","40"],["2","2","2"]] as const){
    fixture.editor.selection.active={line,character:declaration.indexOf(token,declaration.indexOf("Size("))};
    await run();
    expect(request).toHaveBeenCalledTimes(++attempts);
    const picker=pickers.at(-1)!;
    expect(picker.items.map(item=>[item.label,item.description])).toEqual([[expected,"= "+expression]]);
    picker.select(0);picker.accept();expect(mocks.clipboard).toHaveBeenLastCalledWith(expected);
  }
  const first=request.mock.calls[0]?.[0].inspectionSelector;
  fixture.editor.selection.active={line,character:declaration.lastIndexOf("value")};
  await run();expect(request).toHaveBeenCalledTimes(++attempts);
  expect(request.mock.lastCall?.[0].inspectionSelector).not.toEqual(first);
  expect(pickers.at(-1)?.items.map(item=>[item.label,item.description])).toEqual([["42","= 40 + 2"]]);
  pickers.at(-1)!.esc();
  for(const token of ["size","Size(","other","Pair("]){
    fixture.editor.selection.active={line,character:declaration.indexOf(token)};
    await run();expect(request).toHaveBeenCalledTimes(attempts);
    expect(pickers.at(-1)?.items[0]?.label).toBe("Close");
  }
  fixture.editor.selection.active={line,character:declaration.indexOf("value")};
  await run();expect(request).toHaveBeenCalledTimes(attempts+1);
  const stale=pickers.at(-1)!;stale.select(0);fixture.doc.version++;stale.accept();
  expect(mocks.clipboard).toHaveBeenCalledTimes(4);
});

it("#2169 N registered authored reference rejects a coherent foreign owner before dispatch",async()=>{
  const lines=["nui 1","record Size(value:number)","record Pair(size:Size)","namespace B {","const x:number=99",
    "const Other:Pair=Pair(size:Size(value:x+2))","}","namespace A {","const x:number=7",
    "const Target:Pair=Pair(size:Size(value:x+2))","}"];
  const {fixture,run,pickers,request,rust,authority}=setup(lines.join("\n"),"en",true);
  for(const [token,expected] of [["value:","9"],["x+2","7"]] as const){
    fixture.editor.selection.active={line:9,character:lines[9]!.indexOf(token)};
    await run();
    expect(pickers.at(-1)?.items.map(item=>item.label)).toEqual([expected]);
    pickers.at(-1)!.select(0);pickers.at(-1)!.accept();expect(mocks.clipboard).toHaveBeenLastCalledWith(expected);
  }
  expect(request).toHaveBeenCalledTimes(2);
  const session=authority()!.session,snapshot=session.runtimeEvaluationSnapshot()!,doc=snapshot.compiled;
  const query=(line:number)=>queryDslEvaluationResult(doc,{line,character:lines[line]!.indexOf("value:")});
  const target=query(9),other=query(5);
  if(!target||!other)throw Error("Missing genuine selected owners");
  const versions=doc.bindingVersions!,program=doc.scalarProgram!;
  const version=versions.versionsById.get(target.owner.versionId)!;
  const root=version.initializer,foreign=versions.versionsById.get(other.owner.versionId)?.initializer;
  if(root?.kind!=="binary"||root.left.kind!=="reference"||foreign?.kind!=="binary"||foreign.left.kind!=="reference")
    throw Error("Missing actual sibling reference donor");
  const forged={...root,left:{...root.left,bindingId:foreign.left.bindingId}};
  const fakeVersion={...version,initializer:forged};
  const coherent={...doc,bindingVersions:{...versions,
    versionsById:new Map(versions.versionsById).set(version.id,fakeVersion),
    versions:versions.versions.map(row=>row.id===version.id?fakeVersion:row)},
    scalarProgram:{...program,statements:program.statements.map(row=>row.bindingId===target.owner.bindingId?
      {...row,declaration:{...row.declaration,initializer:forged}}:row)}};
  const spy=vi.spyOn(session,"runtimeEvaluationSnapshot").mockReturnValue({...snapshot,compiled:coherent});
  try{
    const acquired=rust.get.mock.calls.length;
    for(const token of ["value:","x+2"]){
      fixture.editor.selection.active={line:9,character:lines[9]!.indexOf(token)};
      await run();
      expect(pickers.at(-1)?.items.map(item=>item.label)).toEqual(["Close"]);
      expect(request).toHaveBeenCalledTimes(2);
      expect(rust.get).toHaveBeenCalledTimes(acquired);
      expect(mocks.clipboard).toHaveBeenCalledTimes(2);
    }
  }finally{spy.mockRestore();}
});

it("#2169 N registered failed nested initializer never copies a value",async()=>{
  const line="const Target: Pair = Pair(size: Size(value: 1 / 0))";
  const {fixture,run,pickers,request}=setup(["nui 1","record Size(value: number)","record Pair(size: Size)",line].join("\n"),"en",true);
  fixture.editor.selection.active={line:3,character:line.indexOf("value:")};
  await run();expect(request).toHaveBeenCalledTimes(1);
  expect(pickers.at(-1)?.items.map(item=>item.label)).toEqual(["Close"]);
  pickers.at(-1)!.esc();expect(mocks.clipboard).not.toHaveBeenCalled();
});

it.each([false, true])("#2156 B1 refuses unsupported field initializers before runtime (ordered=%s)", async ordered => {
  const direct = "const sample: R = R(amount: nums[0])";
  const nested = "const enclosed: R = R(amount: 1 + nums[0])";
  const supported = "const control: R = R(amount: 3 + 7)";
  const lines = ["nui 1", "record R(amount: number)", "const nums: number[] = [3, 7]",
    ...(ordered ? ["for i in range(min: 0, max: 0, step: 1) carry total: number = 0 {",
      "  next total = total + 1", "}"] : []), direct, nested, supported];
  const { fixture, run, pickers, request, rust } = setup(lines.join("\r\n"), "en", true);
  for (const [source, token, adjust] of [[direct, "amount", 0], [direct, "amount", 6], [direct, "nums", 0],
    [nested, "amount", 0], [nested, "+", 0]] as const) {
    fixture.editor.selection.active = { line: lines.indexOf(source), character: source.indexOf(token) + adjust };
    await run();
    expect(request, source + " / " + token).not.toHaveBeenCalled();
    expect(rust.get).not.toHaveBeenCalled();
    expect(mocks.clipboard).not.toHaveBeenCalled();
  }
  fixture.editor.selection.active = { line: lines.indexOf(supported), character: supported.indexOf("amount") };
  await run();
  expect(request).toHaveBeenCalledTimes(1);
  expect(pickers.at(-1)?.items.map(item => [item.label, item.description])).toEqual([["10", "= 3 + 7"]]);
});

it.each([["en", "Coordinates"], ["ja", "座標"]] as const)(
  "#2197 reads an immutable authored point with no drawable and copies its exact rows (%s)", async (language, label) => {
    const line = "const Saved: point = coordinate(x: 3, y: 4)";
    const { fixture, run, request, pickers } = setup("nui 1\r\n" + line, language, true);
    for (const [i, column, copy] of [[0, 6, "(3, 4)"], [1, 8, "3"], [2, 11, "4"]] as const) {
      fixture.editor.selection.active = { line: 1, character: column };
      await run();
      expect(request).toHaveBeenCalledTimes(i + 1);
      expect(request.mock.calls[i]?.[0].inspectionSelector).toBeUndefined();
      const picker = pickers[i]!;
      expect(picker.items.map(item => [item.label, item.description])).toEqual([["(3, 4)", `= ${label}`], ["3", "= x"], ["4", "= y"]]);
      picker.select(i);
      picker.accept();
      expect(mocks.clipboard).toHaveBeenLastCalledWith(copy);
    }
    expect(mocks.clipboard).toHaveBeenCalledTimes(3);
  }
);

it("#2197 local query remains standalone; #2213 explicit graph name acquires one result, non-name tokens acquire none", async () => {
  const line = "const Saved: point = coordinate(x: 3, y: 4)";
  const graph = await graphSetup(['nui 1', 'import "./parts.nui" as lib', line].join("\n"));
  graph.fixture.editor.selection.active = { line: 2, character: 6 };
  const graphCompile = graph.authority()?.graphAuthority?.compiled;
  expect(graphCompile?.moduleRuntimeContext).toBeDefined();
  expect(queryDslLocalImmutablePointEvaluationResult(graphCompile!, graph.fixture.editor.selection.active)).toBeNull();
  await graph.run();
  expect(graph.pickers.at(-1)?.items.map(row => row.label)).toEqual(["(3, 4)","3","4"]);
  expect(graph.request).toHaveBeenCalledTimes(1);
  expect(graph.request.mock.calls[0]?.[0].inspectionSelector).toBeUndefined();
  expect(graph.verifySaved).toHaveBeenCalledTimes(2);
  const nativeCalls=graph.rust.get.mock.calls.length;
  graph.fixture.editor.selection.active={line:2,character:line.indexOf("coordinate")};
  await graph.run();
  expect(graph.pickers.at(-1)?.items.map(row=>row.label)).toEqual(["Close"]);
  expect(graph.request).toHaveBeenCalledTimes(1);
  expect(graph.rust.get).toHaveBeenCalledTimes(nativeCalls);
  expect(graph.verifySaved).toHaveBeenCalledTimes(2);
  const local = setup("nui 1\n" + line, "en", true);
  local.fixture.editor.selection.active = { line: 1, character: line.indexOf("coordinate") };
  await local.run();
  expect(local.pickers.at(-1)?.items.map(row => row.label)).toEqual(["Close"]);
  expect(local.request).not.toHaveBeenCalled();
  expect(mocks.clipboard).not.toHaveBeenCalled();
});

it("#2197 shares current no-selector work and refuses failed, cancelled or stale native results", async () => {
  const source = ["nui 1", "const Saved: point = coordinate(x: 3, y: 4)",
    "const Broken: point = coordinate(x: 1 / 0, y: 4)"].join("\n");
  const { fixture, run, request, payload, pickers } = setup(source, "en", true);
  fixture.editor.selection.active = { line: 1, character: 6 };
  let release!: (result: EvaluationPayload) => void;
  request.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
  const first = run();
  await vi.waitFor(() => expect(request).toHaveBeenCalledOnce());
  const second = run();
  release(payload(request.mock.calls[0]![0]));
  await Promise.all([first, second]);
  expect(request).toHaveBeenCalledOnce();
  const valid = pickers.at(-1)!;
  expect(valid.items).toHaveLength(3);
  valid.select(0);
  fixture.generation++;
  valid.accept();
  expect(mocks.clipboard).not.toHaveBeenCalled();

  fixture.editor.selection.active = { line: 2, character: 6 };
  await run();
  expect(request).toHaveBeenCalledTimes(2);
  expect(pickers.at(-1)?.items.map(row => row.label)).toEqual(["Close"]);

  fixture.editor.selection.active = { line: 1, character: 6 };
  request.mockRejectedValueOnce(new Error("offline"));
  await run();
  expect(request).toHaveBeenCalledTimes(3);
  expect(pickers.at(-1)?.items.map(row => row.label)).toEqual(["Close"]);
  await run();
  const cancelled = pickers.at(-1)!;
  expect(cancelled.items).toHaveLength(3);
  cancelled.select(0);
  cancelled.esc();
  cancelled.accept();
  expect(mocks.clipboard).not.toHaveBeenCalled();
});

it("#2188 shows and copies the canonical ordinary line length through the registered command", async () => {
  const line = "line Edge = segment(start: (0, 0), end: (10, 0))";
  const { fixture, run, request, pickers } = setup("nui 1\n" + line, "en", true);
  fixture.editor.selection.active = { line: 1, character: line.indexOf("Edge") };
  await run();
  expect(request).toHaveBeenCalledOnce();
  expect(request.mock.calls[0]?.[0].inspectionSelector).toBeUndefined();
  const picker = pickers[0]!;
  expect(picker.items.map(item => [item.label, item.description])).toEqual([
    ["10 mm", "= Line length"], ["(0, 0)", "= Start point"], ["(10, 0)", "= End point"],
    ["0", "= Start angle"], ["180", "= End angle"]
  ]);
  picker.select(0);
  picker.accept();
  expect(mocks.clipboard).toHaveBeenCalledExactlyOnceWith("10");
});

it.each([
  { language: "en", graph: false }, { language: "ja", graph: false },
  { language: "en", graph: true }, { language: "ja", graph: true }
] as const)("#2188/#2202 S2 shows every concrete kind and copies only the active raw row ($language, graph=$graph)", async ({ language, graph }) => {
  const source = [
    "nui 1", "namespace G {",
    "  line Edge = segment(start: (0, 0), end: (10, 0))",
    "  arc Round = arc(center: (0, 0), radius: 10, start: 0, end: 90, direction: @counterclockwise)",
    "  curve Curve = bezier(start: (0,0), end: (10,0), startAngle: 0, startLength: 3, endAngle: 0, endLength: 3)",
    "  line Offset = offset(sources: [Edge], distance: 2, side: @right, closed: false)",
    "  line Next = segment(start: (10,0), end: (10,10))",
    "  line Joined = join(paths: [Edge, Next], closed: false)",
    "  line Poly = polyline(points: [(0,0),(0,0),(4,0),(4,3)], closed: false)",
    '  text Caption = label(text: "🧵$(mark)", anchor: (2,3), size: 6, angleDeg: -30)',
    '  image Image = image(source: "positive.png", origin: (2,3), naturalWidthPx: 300, naturalHeightPx: 150, sourceDpi: 300, targetPixelsPerMm: 10, scale: 2, angleDeg: -30, mirrorX: false)',
    "}"
  ];
  const { fixture, run, request, pickers } = graph ? await graphSetup(
    [source[0]!, 'import "./parts.nui" as lib', ...source.slice(1)].join("\n"),
    { language, sources: new Map([["file:///tmp/parts.nui", "nui 1\nexport module Mark() {\n  point P = coordinate(x: 1, y: 2)\n}"]]) }
  ) : setup(source.join("\r\n"), language, true);
  const rowLabels = {
    en: ["Length", "Radius", "Center point", "Start point", "End point", "Start angle", "End angle", "Sweep angle",
      "Start radius angle", "End radius angle", "Closed", "Text", "Anchor", "Font size", "Angle", "Origin", "Width", "Height"],
    ja: ["長さ", "半径", "中心点", "始点", "終点", "始点角度", "終点角度", "回転角", "始点半径角度", "終点半径角度",
      "閉じているか", "文字列", "基準座標", "文字サイズ", "角度", "基準座標", "幅", "高さ"]
  } as const;
  const lengthDescriptions = language === "en"
    ? ["Line length", "Arc length", "Curve length", "Path length", "Path length", "Path length"]
    : ["直線の長さ", "円弧の長さ", "曲線の長さ", "パスの長さ", "パスの長さ", "パスの長さ"];
  const cases = [
    [2, "Edge", [0, 3, 4, 5, 6], ["10", "(0, 0)", "(10, 0)", "0", "180"]],
    [3, "Round", [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
      [String(Math.PI * 5), "10", "(0, 0)", "(10, 0)", `(${Math.cos(Math.PI / 2) * 10}, 10)`, "90", "0", "90", "0", "90"]],
    [4, "Curve", [0, 3, 4, 5, 6], ["10", "(0, 0)", "(10, 0)", "0", "180"]],
    [5, "Offset", [0, 3, 4, 10, 5, 6], ["10", "(0, -2)", "(10, -2)", "false", "0", "180"]],
    [7, "Joined", [0, 3, 4, 10, 5, 6], ["20", "(0, 0)", "(10, 10)", "false", "0", "270"]],
    [8, "Poly", [0, 3, 4, 10, 5, 6], ["7", "(0, 0)", "(4, 3)", "false", "0", "270"]],
    [9, "Caption", [11, 12, 13, 14], ["🧵$(mark)", "(2, 3)", "6", "-30"]],
    [10, "Image", [15, 16, 17, 14], ["(2, 3)", "50.8", "25.4", "-30"]]
  ] as const;
  let invocations = 0;
  for (const [caseIndex, [line, name, descriptions, copies]] of cases.entries()) {
    const start = source[line]!.indexOf(name);
    for (const [index, copy] of copies.entries()) {
      fixture.editor.selection.anchor = { line: 0, character: 0 };
      fixture.editor.selection.active = { line: line + (graph ? 1 : 0), character: start + [0, 1, name.length][index % 3]! };
      await run();
      expect(request).toHaveBeenCalledTimes(++invocations);
      expect(request.mock.calls.at(-1)?.[0]).not.toHaveProperty("inspectionSelector");
      const picker = pickers.at(-1)!;
      expect(picker.items.map(row => row.description)).toEqual(descriptions.map(i => `= ${i === 0 ? lengthDescriptions[caseIndex] : rowLabels[language][i]}`));
      expect(picker.activeItems).toEqual([picker.items[0]]);
      expect(picker.items[index]?.label).toBe(line === 9 && index === 0 ? '"🧵\\u0024(mark)"' : descriptions[index] === 0 ? copy + " mm" : copy);
      picker.select(index);
      picker.accept();
      if (graph) await vi.waitFor(() => expect(mocks.clipboard).toHaveBeenCalledTimes(invocations));
      else expect(mocks.clipboard).toHaveBeenCalledTimes(invocations);
      expect(mocks.clipboard).toHaveBeenLastCalledWith(copy);
    }
  }
});

it("#2188 keeps strict failure and stale/cancelled publications out of the clipboard", async () => {
  const line = "line Edge = segment(start: (0, 0), end: (10, 0))";
  const caption = 'text Caption = label(text: "", anchor: (2, 3), size: 6)';
  const { fixture, run, request, pickers } = setup(["nui 1", line, caption].join("\n"));
  fixture.editor.selection.active = { line: 1, character: line.indexOf("Edge") + "Edge ".length };
  await run();
  expect(request).not.toHaveBeenCalled();

  fixture.editor.selection.active.character = line.indexOf("Edge");
  request.mockRejectedValueOnce(new Error("Rust failed"));
  await run();
  expect(request).toHaveBeenCalledOnce();
  expect(pickers.at(-1)?.items.map(row => row.label)).toEqual(["Close"]);

  await run();
  const stale = pickers.at(-1)!;
  expect(stale.items).toHaveLength(5);
  stale.select(0);
  fixture.doc.version++;
  stale.accept();
  expect(mocks.clipboard).not.toHaveBeenCalled();

  fixture.editor.selection.active = { line: 2, character: caption.indexOf("Caption") };
  await run();
  const empty = pickers.at(-1)!;
  expect(empty.items[0]?.label).toBe('""');
  empty.select(0);
  empty.esc();
  empty.accept();
  expect(mocks.clipboard).not.toHaveBeenCalled();

  await run();
  pickers.at(-1)!.select(0);
  pickers.at(-1)!.accept();
  expect(mocks.clipboard).toHaveBeenCalledExactlyOnceWith("");
});

it.each([["en", "Coordinates"], ["ja", "座標"]] as const)(
  "#2199 uses the active materialized point name and copies only its selected value (%s)", async (language, label) => {
    const lines = ["nui 1", "const P: point = coordinate(x: 3, y: 4)", "const Q: point = coordinate(x: 8, y: 9)",
      "point Observed = from(source: P)", "point Twin = from(source: P)", "point Other = from(source: Q)"];
    const { fixture, run, request, pickers } = setup(lines.join("\r\n"), language, true);
    fixture.editor.selection.anchor = { line: 5, character: 6 };
    expect(request).not.toHaveBeenCalled();
    for (const [i, delta, copied] of [[0, 0, "(3, 4)"], [1, 2, "3"], [2, "Observed".length, "4"]] as const) {
      fixture.editor.selection.active = { line: 3, character: 6 + delta };
      await run();
      expect(request).toHaveBeenCalledTimes(i + 1);
      expect(request.mock.calls[i]?.[0]).not.toHaveProperty("inspectionSelector");
      const picker = pickers.at(-1)!;
      expect(picker.items.map(row => [row.label, row.description])).toEqual([["(3, 4)", `= ${label}`], ["3", "= x"], ["4", "= y"]]);
      picker.select(i);
      picker.accept();
      expect(mocks.clipboard).toHaveBeenLastCalledWith(copied);
    }
    for (const [line, value] of [[4, "(3, 4)"], [5, "(8, 9)"]] as const) {
      fixture.editor.selection.active = { line, character: 6 };
      await run();
      expect(pickers.at(-1)!.items.map(row => row.label)).toEqual([value, ...value.slice(1, -1).split(", ")]);
    }
    expect(request).toHaveBeenCalledTimes(5);
    expect(mocks.clipboard).toHaveBeenCalledTimes(3);
  }
);

it("#2199 refuses unsupported, imported, failed and stale point results without copying", async () => {
  const lines = ["nui 1", "const Zero: number = 0", "const P: point = coordinate(x: 3, y: 4)",
    "const Bad: point = coordinate(x: 3 / Zero, y: 4)", "point Observed = from(source: P)",
    "point Failed = from(source: Bad)", "const Edge: line = segment(start: (0, 0), end: (3, 4))",
    "line Supported = from(source: Edge)"];
  const local = setup(lines.join("\n"), "en", true);
  const { fixture, run, pickers, request, rust, replaceSession, authority } = local;
  for (const caret of [{ line: 4, character: 0 },
    { line: 4, character: lines[4]!.indexOf(" =") + 1 }, { line: 7, character: lines[7]!.lastIndexOf("Edge") }]) {
    fixture.editor.selection.active = caret;
    await run();
    expect(pickers.at(-1)?.items.map(row => row.label)).toEqual(["Close"]);
  }
  expect(request).not.toHaveBeenCalled();
  expect(rust.get).not.toHaveBeenCalled();
  fixture.editor.selection.active = { line: 5, character: 6 };
  await run();
  expect(request).toHaveBeenCalledOnce();
  expect(pickers.at(-1)?.items[0]).toMatchObject({ label: "Close", detail: expect.any(String) });

  fixture.editor.selection.active = { line: 4, character: 6 };
  request.mockRejectedValueOnce(new Error("Rust unavailable"));
  await run();
  expect(request).toHaveBeenCalledTimes(2);
  expect(pickers.at(-1)?.items.map(row => row.label)).toEqual(["Close"]);

  for (const invalidate of [
    () => pickers.at(-1)!.esc(),
    () => { fixture.editor.selection.active.character++; },
    () => { fixture.generation++; },
    () => { fixture.doc.version++; }
  ]) {
    fixture.editor.selection.active = { line: 4, character: 6 };
    await run();
    const picker = pickers.at(-1)!;
    expect(picker.items).toHaveLength(3);
    picker.select(0);
    invalidate();
    picker.accept();
  }
  expect(mocks.clipboard).not.toHaveBeenCalled();

  fixture.editor.selection.active = { line: 4, character: 6 };
  await run();
  const snapshotPicker = pickers.at(-1)!;
  expect(snapshotPicker.items.map(row => row.label)).toEqual(["(3, 4)", "3", "4"]);
  const live = authority()!.session.runtimeEvaluationSnapshot()!.compiled;
  const version = fixture.doc.version, generation = fixture.generation, selection = { ...fixture.editor.selection.active };
  const replacement = createLanguageAnalysisSession(fixture.doc.getText(), { stagedRootScalarReferenceRoles: true });
  expect(replacement.runtimeEvaluationSnapshot()!.compiled).not.toBe(live);
  replaceSession(replacement);
  expect([fixture.doc.version, fixture.generation, fixture.editor.selection.active]).toEqual([version, generation, selection]);
  snapshotPicker.select(0);
  snapshotPicker.accept();
  expect(mocks.clipboard).not.toHaveBeenCalled();

  const graph = await graphSetup(['nui 1', 'import "./parts.nui" as lib', lines[2]!, lines[4]!].join("\n"));
  graph.fixture.editor.selection.active = { line: 3, character: 6 };
  await graph.run();
  // #2202 S1 admits the graph destination name using the same point rows.
  expect(graph.pickers.at(-1)?.items.map(row => row.label)).toEqual(["(3, 4)", "3", "4"]);
  expect(graph.request).toHaveBeenCalledOnce();
  expect(graph.request.mock.calls[0]?.[0].inspectionSelector).toBeUndefined();
  expect(mocks.clipboard).not.toHaveBeenCalled();
});

it.each(["en", "ja"] as const)("#2199 shows materialized line/path result rows and copies raw values (%s)", async language => {
  const prefix = ["nui 1", "namespace G {",
    "  line Edge = segment(start: (0,0), end: (10,0))",
    "  const Round: path = arc(center: (0,0), radius: 10, start: 0, end: 90, direction: @counterclockwise)",
    "  curve Curve = bezier(start: (0,0), end: (10,0), startAngle: 0, startLength: 3, endAngle: 0, endLength: 3)",
    "  line Offset = offset(sources: [Edge], distance: 2, side: @right, closed: false)",
    "  line Next = segment(start: (10,0), end: (10,10))",
    "  line Joined = join(paths: [Edge, Next], closed: false)",
    "  const Poly: path = polyline(points: [(0,0),(0,0),(4,0),(4,3)], closed: false)"];
  const cases = [
    ["line", "Straight", "Edge", [0, 3, 4, 5, 6], ["10", "(0, 0)", "(10, 0)", "0", "180"]],
    ["path", "Wide", "Edge", [0, 3, 4, 5, 6], ["10", "(0, 0)", "(10, 0)", "0", "180"]],
    ["path", "Arc", "Round", [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
      [String(Math.PI * 5), "10", "(0, 0)", "(10, 0)", `(${Math.cos(Math.PI / 2) * 10}, 10)`, "90", "0", "90", "0", "90"]],
    ["path", "Bezier", "Curve", [0, 3, 4, 5, 6], ["10", "(0, 0)", "(10, 0)", "0", "180"]],
    ["path", "Inset", "Offset", [0, 3, 4, 10, 5, 6], ["10", "(0, -2)", "(10, -2)", "false", "0", "180"]],
    ["path", "Joint", "Joined", [0, 3, 4, 10, 5, 6], ["20", "(0, 0)", "(10, 10)", "false", "0", "270"]],
    ["path", "Polygon", "Poly", [0, 3, 4, 10, 5, 6], ["7", "(0, 0)", "(4, 3)", "false", "0", "270"]]
  ] as const;
  const lines = [...prefix, ...cases.map(([category, name, operand]) => `  ${category} ${name} = from(source: ${operand})`), "}"];
  const { fixture, run, request, pickers, rust } = setup(lines.join("\r\n"), language, true);
  const lengthDescriptions = language === "en"
    ? ["Line length", "Line length", "Arc length", "Curve length", "Path length", "Path length", "Path length"]
    : ["直線の長さ", "直線の長さ", "円弧の長さ", "曲線の長さ", "パスの長さ", "パスの長さ", "パスの長さ"];
  const descriptions = language === "en"
    ? ["Length", "Radius", "Center point", "Start point", "End point", "Start angle", "End angle", "Sweep angle",
      "Start radius angle", "End radius angle", "Closed"]
    : ["長さ", "半径", "中心点", "始点", "終点", "始点角度", "終点角度", "回転角", "始点半径角度", "終点半径角度", "閉じているか"];
  expect(request).not.toHaveBeenCalled();
  expect(rust.get).not.toHaveBeenCalled();
  let count = 0;
  const destinations = new Set<string>();
  for (const [offset, [, name, operand, fields, values]] of cases.entries()) {
    const line = prefix.length + offset;
    const opening = lines[line]!.indexOf(name);
    for (const [row, value] of values.entries()) {
      fixture.editor.selection.active = { line, character: opening + [0, 1, name.length][row % 3]! };
      await run();
      expect(request).toHaveBeenCalledTimes(++count);
      const input = request.mock.calls.at(-1)![0];
      expect(input).not.toHaveProperty("inspectionSelector");
      const id = input.elements.find(element => element.name === name)?.id;
      expect(id).toBeTruthy();
      expect(id).not.toBe(input.elements.find(element => element.name === operand)?.id);
      destinations.add(id!);
      const picker = pickers.at(-1)!;
      expect(picker.activeItems).toEqual([picker.items[0]]);
      expect(picker.items.map(item => item.description)).toEqual(fields.map(field => `= ${field === 0 ? lengthDescriptions[offset] : descriptions[field]}`));
      expect(picker.items[row]?.label).toBe(fields[row] === 0 ? value + " mm" : value);
      picker.select(row);
      picker.accept();
      expect(mocks.clipboard).toHaveBeenCalledTimes(count);
      expect(mocks.clipboard).toHaveBeenLastCalledWith(value);
    }
    fixture.editor.selection.active = { line, character: lines[line]!.indexOf("=") };
    await run();
    expect(request).toHaveBeenCalledTimes(count);
    expect(pickers.at(-1)?.items.map(item => item.label)).toEqual([language === "en" ? "Close" : "閉じる"]);
  }
  expect(destinations.size).toBe(cases.length);
});

it.each(["line", "path"] as const)("#2199 %s admission preserves invalid, failed and stale no-copy behavior", async category => {
  const lines = ["nui 1", "const Zero: number = 0",
    "const Good: line = segment(start: (0,0), end: (10,0))",
    "const Bad: line = segment(start: (0,0), end: (10 / Zero,0))",
    `${category} Valid = from(source: Good)`, `${category} Failed = from(source: Bad)`];
  const { fixture, run, request, rust, pickers } = setup(lines.join("\n"), "en", true);
  const active = { line: 4, character: lines[4]!.indexOf("Valid") };
  for (const caret of [{ line: 4, character: 0 }, { line: 4, character: lines[4]!.lastIndexOf("Good") }]) {
    fixture.editor.selection.active = caret;
    await run();
    expect(pickers.at(-1)?.items.map(row => row.label)).toEqual(["Close"]);
  }
  expect(rust.get).not.toHaveBeenCalled();
  expect(request).not.toHaveBeenCalled();
  fixture.editor.selection.active = { line: 5, character: lines[5]!.indexOf("Failed") };
  await run();
  expect(request).toHaveBeenCalledOnce();
  expect(pickers.at(-1)?.items).toEqual([expect.objectContaining({ label: "Close", detail: expect.any(String) })]);
  fixture.editor.selection.active = { ...active };
  request.mockRejectedValueOnce(new Error("eligible Rust failed"));
  await run();
  expect(request).toHaveBeenCalledTimes(2);
  expect(pickers.at(-1)?.items.map(row => row.label)).toEqual(["Close"]);
  let invocations = 2;
  for (const invalidate of [
    () => pickers.at(-1)!.esc(),
    () => { fixture.editor.selection.active.character++; },
    () => { fixture.generation++; },
    () => { fixture.doc.version++; }
  ]) {
    fixture.editor.selection.active = { ...active };
    await run();
    expect(request).toHaveBeenCalledTimes(++invocations);
    expect(request.mock.calls.at(-1)?.[0]).not.toHaveProperty("inspectionSelector");
    const picker = pickers.at(-1)!;
    expect(picker.items.map(row => row.label)).toEqual(["10 mm", "(0, 0)", "(10, 0)", "0", "180"]);
    picker.select(1);
    invalidate();
    picker.accept();
  }
  expect(mocks.clipboard).not.toHaveBeenCalled();

  const graph = await graphSetup(["nui 1", 'import "./parts.nui" as lib', lines[2]!, lines[4]!].join("\n"));
  graph.fixture.editor.selection.active = { line: 3, character: active.character };
  await graph.run();
  // #2202 S3a admits the explicitly authored graph from destination only.
  expect(graph.pickers.at(-1)?.items.map(row => row.label)).toEqual(["10 mm", "(0, 0)", "(10, 0)", "0", "180"]);
  expect(graph.request).toHaveBeenCalledOnce();
  expect(graph.request.mock.calls[0]?.[0].inspectionSelector).toBeUndefined();
});

it.each(["line", "path"] as const)("#2199 %s command selects the final destination rather than its source or sibling", async category => {
  const lines = [
    "nui 1", "line Source = segment(start: (0,0), end: (10,0))",
    `${category} Destination = from(source: Source)`,
    `${category} Sibling = from(source: Source)`,
    "move Destination(from: (0,0), to: (20,0))", "move Sibling(from: (0,0), to: (60,0))"
  ];
  const { fixture, run, request, pickers, replaceSession, authority } = setup(lines.join("\n"), "en", true);
  fixture.editor.selection.active = { line: 2, character: lines[2]!.indexOf("Destination") };
  await run();
  expect(request).toHaveBeenCalledOnce();
  const input = request.mock.calls[0]![0];
  expect(input).not.toHaveProperty("inspectionSelector");
  const [destination, source, sibling] = ["Destination", "Source", "Sibling"].map(name =>
    input.elements.find(element => element.name === name)!.id
  );
  expect(new Set([destination, source, sibling]).size).toBe(3);
  const picker = pickers.at(-1)!;
  expect(picker.items.map(row => row.label)).toEqual(["10 mm", "(20, 0)", "(30, 0)", "0", "180"]);
  picker.select(1);
  picker.accept();
  expect(mocks.clipboard).toHaveBeenCalledExactlyOnceWith("(20, 0)");
  mocks.clipboard.mockClear();

  await run();
  const snapshotPicker = pickers.at(-1)!;
  expect(snapshotPicker.items.map(row => row.label)).toEqual(["10 mm", "(20, 0)", "(30, 0)", "0", "180"]);
  const captured = authority()!.session.runtimeEvaluationSnapshot()!.compiled;
  const version = fixture.doc.version, generation = fixture.generation, selection = { ...fixture.editor.selection.active };
  const replacement = createLanguageAnalysisSession(fixture.doc.getText(), { stagedRootScalarReferenceRoles: true });
  expect(replacement.runtimeEvaluationSnapshot()!.compiled).not.toBe(captured);
  replaceSession(replacement);
  expect([fixture.doc.version, fixture.generation, fixture.editor.selection.active]).toEqual([version, generation, selection]);
  snapshotPicker.select(1);
  snapshotPicker.accept();
  expect(mocks.clipboard).not.toHaveBeenCalled();
});


const seamDocumentationLines = [
  "nui 1", "module Piece() {",
  "  /// @ja", "  /// 内部宣言の説明。",
  "  const Width: number = 11",
  "  export {",
  "    /// @ja", "    /// 縫い代の幅（mm）。", "    /// 二行目は表示しない。",
  "    /// @en", "    /// Seam allowance width (mm).", "    SeamAllowance: Width,",
  "  }", "}", "instance Pattern = Piece()",
  "const Probe: number = Pattern.SeamAllowance"
];
it.each([["ja", "縫い代の幅（mm）。"], ["en", "Seam allowance width (mm)."], ["ja-JP", "Seam allowance width (mm)."]])(
  "#2381 publishes the exact first authored line for locale %s and copies only the value", async (language, detail) => {
    const lines = seamDocumentationLines;
    const harness = setup(lines.join("\n"), language, undefined, true);
    harness.fixture.editor.selection.active = { line: lines.length - 1, character: lines.at(-1)!.indexOf("SeamAllowance") };
    await harness.run();
    const picker = harness.pickers.at(-1)!;
    expect(picker.items).toEqual([{ label: "11", description: "= Pattern.SeamAllowance", detail, copy: "11" }]);
    picker.select(0);
    picker.accept();
    await vi.waitFor(() => expect(mocks.clipboard).toHaveBeenCalledExactlyOnceWith("11"));
    expect(harness.request).toHaveBeenCalledTimes(1);
    harness.fixture.editor.selection.active = { line: lines.length - 1, character: lines.at(-1)!.indexOf("Probe") };
    await harness.run();
    expect(harness.pickers.at(-1)!.items).toEqual([{ label: "11", description: "= Pattern.SeamAllowance", copy: "11" }]);
  }
);

it("#2160 presents one real Graph line value and verifies before dispatch, publication and copy", async () => {
  const source = [
    "nui 1", 'import "./parts.nui" as lib', "instance Pattern = lib::Piece()",
    "line Axis = segment(start: (0, 0), end: (9, 12))",
    "instance Hidden = lib::Alias(input: Axis)",
    "instance Disabled = lib::Alias(input: Axis, fail: true)",
    "const Probe: number = Pattern.B#length",
    "const HiddenProbe: number = Hidden.B#length",
    "const DisabledProbe: number = Disabled.B#length"
  ].join("\n");
  const library = ["nui 1", "export module Piece() {",
    "  line B = segment(start: (0, 0), end: (3, 4))", "  export { B: B }", "}",
    "export module Alias(input: line, fail: boolean = false) {", "  if (fail) {", "    point ErrorPoint = coordinate(x:1/0,y:0)", "  }", "  const Forward: line = input", "  export { B: Forward }", "}"
  ].join("\n");
  const harness = await graphSetup(source, { language: "en", sources: new Map([["file:///tmp/parts.nui", library]]) });
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !binary) throw new Error("Missing immutable Rust stdio provision");
  const rust = new RustEvaluationProcess(binary);
  harness.rust.get.mockReturnValue(rust as unknown as typeof harness.sharedProcess);
  const request=vi.spyOn(rust,"request");
  const receiptRequest=vi.spyOn(rust,"requestWithWireReceipt");
  try {
    expect(request).not.toHaveBeenCalled();
    expect(receiptRequest).not.toHaveBeenCalled();
    const callerIds = [];
    for (const [line, expected] of [[6, "5"], [7, "15"], [8, null]] as const) {
      const caret = { line, character: source.split("\n")[line]!.indexOf("length") + 1 };
      harness.fixture.editor.selection.active = caret;
      await harness.run();
      const compiled = harness.authority()?.graphAuthority?.compiled;
      if(line===6){
        const target=queryDslEvaluationResult(compiled!,caret);
        expect(target?.graphLineRead?.selection.kind).toBe("property");
        const wire=request.mock.calls.at(-1)?.[0] as EvaluateDocumentInput;
        expect(wire?.inspectionSelector).toEqual(target?.selector);
        expect(wire?.moduleMaterialization?.selectedGraphLineProof).toMatchObject({
          instanceIds:target?.selectedModuleInstanceIds,elementId:target?.graphLineRead?.elementId
        });
        callerIds.push(target?.selectedModuleInstanceIds?.[0]);
      }else{
        const target=queryDslGraphPublicValueEvaluationResult(compiled!,caret);
        expect(target?.kind).toBe("scalar");
        if(target?.kind!=="scalar")throw Error("missing ordinary public value proof");
        const wire=receiptRequest.mock.calls.at(-1)?.[0] as EvaluateDocumentInput;
        expect(wire.inspectionSelector).toBeUndefined();
        expect(wire.moduleMaterialization?.selectedGraphLineProof).toBeUndefined();
        callerIds.push(target.instanceId);
      }
      const picker = harness.pickers.at(-1)!;
      expect(picker.items.map(row => row.label)).toEqual([expected === null ? "Close" : expected + " mm"]);
      if (expected !== null) {
        picker.select(0);
        picker.accept();
        await vi.waitFor(() => expect(mocks.clipboard).toHaveBeenLastCalledWith(expected));
      }
    }
    expect(new Set(callerIds).size).toBe(3);
    expect(request).toHaveBeenCalledTimes(1);
    expect(receiptRequest).toHaveBeenCalledTimes(2);
    expect(mocks.clipboard.mock.calls).toEqual([["5"], ["15"]]);
    // An unchanged selection still fails closed when the saved dependency
    // changes after the real Rust dispatch. No row and no duplicate dispatch.
    harness.verifySaved.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    harness.fixture.editor.selection.active = { line: 6, character: source.split("\n")[6]!.indexOf("length") };
    await harness.run();
    expect(request).toHaveBeenCalledTimes(2);
    expect(receiptRequest).toHaveBeenCalledTimes(2);
    expect(harness.pickers.at(-1)?.items.map(row => row.label)).toEqual(["Close"]);
    expect(mocks.clipboard.mock.calls).toEqual([["5"], ["15"]]);
  } finally {
    rust.dispose();
  }
});

it.each([
  { calls: ["instance Only = Local(size: 5)"], callerCount: 1, expected: "5" },
  { calls: ["instance Only = Wrapper()"], callerCount: 2, expected: "13" },
  { calls: ["instance Only = Local(size: 5)"], callerCount: 1, expected: "5" },
  { calls: ["if (false) {", "instance Only = Local(size: 5)", "}"], callerCount: 0, expected: null },
  { calls: ["instance Only = Local(size: 0)"], callerCount: 1, expected: null },
  { calls: ["instance First = Local(size: 5)", "instance Second = Local(size: 13)"], callerCount: 0, expected: null },
  { calls: ["instance First = Local(size: 5)", "if (false) {", "instance Second = Local(size: 13)", "}"],
    callerCount: 0, expected: null },
  { calls: [], callerCount: 0, expected: null }
])("#2160 local definition selects only one proven Graph execution ($calls)", async ({ calls, callerCount, expected }) => {
  const declaration = "  const Measured: number = L#length";
  const source = [
    "nui 1", 'import "./parts.nui" as lib', "module Local(size: number) {",
    "  point Terminal = coordinate(x: size, y: 0 / size)",
    "  line L = segment(start: (0, 0), end: Terminal)", declaration, "}",
    "module Wrapper() {", "  instance Child = Local(size: 13)", "}", ...calls
  ].join("\n");
  const library = "nui 1\nexport module Placeholder() {\n  point P = coordinate(x: 0, y: 0)\n}";
  const harness = await graphSetup(source, { language: "en", sources: new Map([["file:///tmp/parts.nui", library]]) });
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !binary) throw new Error("Missing immutable Rust stdio provision");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  harness.request.mockImplementation(input => rust.evaluateInput(input));
  try {
    const caret = { line: 5, character: declaration.indexOf("length") + 1 };
    harness.fixture.editor.selection.active = caret;
    const compiled = harness.authority()?.graphAuthority?.compiled;
    const target = queryDslEvaluationResult(compiled!, caret);
    expect(target?.graphLineRead?.selectedModuleInstanceIds.length ?? 0, calls.join(" / ")).toBe(callerCount);
    if (target?.graphLineRead && target.selector && compiled) {
      const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex });
      const evaluated = evaluateElementsReference(compiled.document.elements, {
        ...options, inspectionSelector: target.selector, graphLineInspection: target.graphLineRead
      });
      expect(readDslEvaluationResult(target, evaluated)).toEqual(expected === null ? null : { kind: "number", value: Number(expected) });
    }
    await harness.run();
    expect(harness.request).toHaveBeenCalledTimes(callerCount ? 1 : 0);
    const wire = harness.request.mock.calls.at(-1)?.[0];
    expect(wire?.moduleMaterialization?.selectedGraphLineProof?.instanceIds.length ?? 0).toBe(callerCount);
    const picker = harness.pickers.at(-1)!;
    expect(picker.items.map(row => row.label)).toEqual([expected === null ? "Close" : expected + " mm"]);
    if (expected !== null) {
      picker.select(0);
      picker.accept();
      await vi.waitFor(() => expect(mocks.clipboard.mock.calls).toEqual([[expected]]));
    } else expect(mocks.clipboard).not.toHaveBeenCalled();
  } finally {
    await rust.dispose();
  }
});

it("#2160 graph-owned mapped point selects the actual member and its index through Rust", async () => {
  const lines = [
    "nui 1", 'import "./parts.nui" as lib', "instance Imported = lib::Piece()",
    "const points: point[] = [(1, 2), (3, 4)]",
    "const mapped: point[] = for item in points { coordinate(x: item#x + 10, y: item#y) }",
    "const Second: number = mapped[1]#x",
    "const First: number = mapped[0]#x"
  ];
  const source = lines.join("\n");
  const harness = await graphSetup(source, { language: "en", sources: new Map([["file:///tmp/parts.nui",
    "nui 1\nexport module Piece() {\n  point P = coordinate(x: 0, y: 0)\n}"]]) });
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !binary) throw new Error("Missing immutable Rust stdio provision");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  harness.request.mockImplementation(input => rust.evaluateInput(input));
  try {
    let copies = 0;
    for (const [line, hint, inside, member, expected] of [
      [5, "mapped", 1, 1, "13"], [5, "[", 0, 1, "13"], [5, "]", 0, 1, "13"],
      [5, "[", 1, 1, "1"],
      [5, "#x", 1, 1, "13"], [6, "#x", 1, 0, "11"]
    ] as const) {
      const caret = { line, character: lines[line]!.indexOf(hint) + inside };
      harness.fixture.editor.selection.active = caret;
      const compiled = harness.authority()?.graphAuthority?.compiled;
      const target = queryDslEvaluationResult(compiled!, caret);
      expect(target?.graphMappedRead?.occurrence).toMatchObject({ mappedMemberIndex: member, instancePath: [] });
      const options = buildEvaluationOptions({ compiledDocument: compiled!, evaluationLimitIndex: compiled!.document.evaluationLimitIndex });
      const evaluated = evaluateElementsReference(compiled!.document.elements, { ...options, inspectionSelector: target?.selector });
      expect(readDslEvaluationResult(target!, evaluated)).toEqual({ kind: "number", value: member === 1 ? 13 : 11 });
      await harness.run();
      const picker = harness.pickers.at(-1)!;
      expect(picker.items.map(row => row.label)).toEqual([expected]);
      picker.select(0);
      picker.accept();
      copies++;
      await vi.waitFor(() => {
        expect(mocks.clipboard).toHaveBeenCalledTimes(copies);
        expect(mocks.clipboard).toHaveBeenLastCalledWith(expected);
      });
    }
    expect(harness.request).toHaveBeenCalledTimes(6);
    harness.request.mockImplementationOnce(async input => {
      const payload = await rust.evaluateInput(input);
      return {
        ...payload,
        computedGeometryValues: payload.computedGeometryValues?.filter(entry => entry.occurrence.mappedMemberIndex !== 1)
      };
    });
    harness.fixture.editor.selection.active = { line: 5, character: lines[5]!.indexOf("#x") + 1 };
    await harness.run();
    expect(harness.request).toHaveBeenCalledTimes(7);
    expect(harness.pickers.at(-1)?.items.map(row => row.label)).toEqual(["Close"]);
    expect(mocks.clipboard).toHaveBeenCalledTimes(6);
  } finally {
    await rust.dispose();
  }
});

it("#2160 graph import selects the exact caller's mapped member and refuses a sibling occurrence", async () => {
  const lines = [
    "nui 1", 'import "./parts.nui" as lib', "instance A = lib::MapPoints(n: 10)",
    "instance B = lib::MapPoints(n: 20)",
    "instance Off = lib::MapPoints(n: 50 / 0)",
    "const A1: number = A.mapped[1]#x",
    "const A0: number = A.mapped[0]#x",
    "const B1: number = B.mapped[1]#x",
    "const B0: number = B.mapped[0]#x",
    "const Off0: number = Off.mapped[0]#x"
  ];
  const library = [
    "nui 1", "export module MapPoints(n: number) {",
    "  const points: point[] = [(1, 2), (3, 4)]",
    "  const mapped: point[] = for item in points { coordinate(x: item#x + n, y: item#y) }",
    "  export { mapped }", "}"
  ].join("\n");
  const harness = await graphSetup(lines.join("\n"), { language: "en", sources: new Map([["file:///tmp/parts.nui", library]]) });
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !binary) throw new Error("Missing immutable Rust stdio provision");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  harness.request.mockImplementation(input => rust.evaluateInput(input));
  try {
    const callers = new Set<string>();
    let copied = 0;
    for (const [line, token, delta, member, expected] of [
      [5, "A.mapped", 0, 1, "13"], [5, "mapped", 1, 1, "13"], [6, "[", 0, 0, "11"],
      [7, "]", 0, 1, "23"], [8, "#x", 1, 0, "21"]
    ] as const) {
      const caret = { line, character: lines[line]!.indexOf(token) + delta };
      harness.fixture.editor.selection.active = caret;
      const compiled = harness.authority()?.graphAuthority?.compiled;
      const target = queryDslEvaluationResult(compiled!, caret);
      expect(target?.graphMappedRead?.occurrence, `Source ${line}:${caret.character}`)
        .toMatchObject({ mappedMemberIndex: member, instancePath: expect.any(Array) });
      const id = target?.selectedModuleInstanceIds?.[0];
      expect(id).toBeTruthy();
      callers.add(id!);
      const options = buildEvaluationOptions({ compiledDocument: compiled!, evaluationLimitIndex: compiled!.document.evaluationLimitIndex });
      const evaluated = evaluateElementsReference(compiled!.document.elements, { ...options, inspectionSelector: target?.selector });
      expect(readDslEvaluationResult(target!, evaluated)).toEqual({ kind: "number", value: Number(expected) });
      await harness.run();
      const picker = harness.pickers.at(-1)!;
      expect(picker.items.map(row => row.label)).toEqual([expected]);
      picker.select(0);
      picker.accept();
      copied++;
      await vi.waitFor(() => {
        expect(mocks.clipboard).toHaveBeenCalledTimes(copied);
        expect(mocks.clipboard).toHaveBeenLastCalledWith(expected);
      });
    }
    expect(callers.size).toBe(2);
    expect(harness.request).toHaveBeenCalledTimes(5);
    for (const [line, character] of [[5, lines[5]!.indexOf(".")], [9, lines[9]!.indexOf("#x") + 1]]) {
      harness.fixture.editor.selection.active = { line, character };
      await harness.run();
      expect(harness.pickers.at(-1)?.items.map(row => row.label)).toEqual(["Close"]);
    }
    expect(harness.request).toHaveBeenCalledTimes(6);
    harness.request.mockImplementationOnce(async input => {
      const payload = await rust.evaluateInput(input);
      const selected = payload.computedGeometryValues?.find(entry => entry.occurrence.mappedMemberIndex === 1 &&
        entry.value.kind === "point" && entry.value.x === 13);
      const other = payload.computedGeometryValues?.find(entry => entry.occurrence.mappedMemberIndex === 1 &&
        entry.value.kind === "point" && entry.value.x === 23);
      expect(selected && other).toBeTruthy();
      return {
        ...payload,
        computedGeometryValues: payload.computedGeometryValues?.map(entry => entry === selected ? other! : entry)
      };
    });
    harness.fixture.editor.selection.active = { line: 5, character: lines[5]!.indexOf("#x") + 1 };
    await harness.run();
    expect(harness.request).toHaveBeenCalledTimes(7);
    expect(harness.pickers.at(-1)?.items.map(row => row.label)).toEqual(["Close"]);
    expect(mocks.clipboard).toHaveBeenCalledTimes(5);
  } finally {
    await rust.dispose();
  }
});

it("#2160 keeps caller-qualified Module generated geometry exports distinct through real Rust", async () => {
  const provider = [
    "nui 1", "export module Pattern(n: number) {",
    "  for i in range(min: 2, max: 4, step: 2) {",
    "    line H = segment(start: (0, i * 10), end: (n + 10 * i, i * 10))", "  }",
    "  const Early: line = H[0]", "  const Late: line = H[0 + 1]",
    "  export { First: Early, Second: Late }", "}"
  ].join("\n");
  const lines = [
    "nui 1", 'import "./parts.nui" as lib', "instance A = lib::Pattern(n: 10)", "instance B = lib::Pattern(n: 20)",
    "const A0: number = A.First#length", "const A1: number = A.Second#length",
    "const B0: number = B.First#length", "const B1: number = B.Second#length",
    "instance Off = lib::Pattern(n: 30 / 0)",
    "const Unavailable: number = Off.Second#length",
    "instance Failed = lib::Pattern(n: 1 / 0)",
    "const Broken: number = Failed.Second#length"
  ];
  const harness = await graphSetup(lines.join("\n"), { language: "en",
    sources: new Map([["file:///tmp/parts.nui", provider]]) });
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !binary) throw new Error("Missing immutable Rust stdio provision");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  let actual: EvaluationPayload | undefined;
  harness.request.mockImplementation(async input => (actual = await rust.evaluateInput(input)));
  try {
    for (const [caseIndex, expected] of [30, 50, 40, 60].entries()) {
      const line = caseIndex + 4;
      const character = caseIndex % 2 === 0 ? lines[line]!.indexOf(".") + 2 : lines[line]!.indexOf("#length") + 2;
      const caret = { line, character };
      harness.fixture.editor.selection.active = caret;
      const compiled = harness.authority()?.graphAuthority?.compiled;
      const target = queryDslEvaluationResult(compiled!, caret);
      expect(target?.graphLineRead?.selection.kind).toBe("generatedProperty");
      expect(target?.selector?.targetPath).toEqual([]);
      const options = buildEvaluationOptions({ compiledDocument: compiled!, evaluationLimitIndex: compiled!.document.evaluationLimitIndex });
      const reference = evaluateElementsReference(compiled!.document.elements, {
        ...options, inspectionSelector: target?.selector, graphLineInspection: target?.graphLineRead
      });
      expect(readDslEvaluationResult(target!, reference)).toEqual({ kind: "number", value: expected });
      await harness.run();
      expect(harness.request).toHaveBeenCalledTimes(caseIndex + 1);
      expect(actual?.inspectionResult).toEqual(reference.inspectionResult);
      const picker = harness.pickers.at(-1)!;
      expect(picker.items[0]?.label).toMatch(new RegExp(`^${expected}( ?mm)?$`));
      picker.select(0);
      picker.accept();
      await vi.waitFor(() => expect(mocks.clipboard).toHaveBeenLastCalledWith(String(expected)));
    }
    const selected = harness.request.mock.calls[1]![0];
    const sibling = harness.request.mock.calls[3]![0];
    const primaryProof = selected.moduleMaterialization?.selectedGraphLineProof;
    const siblingProof = sibling.moduleMaterialization?.selectedGraphLineProof;
    if (!primaryProof || !siblingProof) throw new Error("Missing actual selected Graph proofs");
    const normalMaterialization = { ...selected.moduleMaterialization! };
    delete normalMaterialization.selectedGraphLineProof;
    const { inspectionResult: captured, ...selectedGeometry } = await rust.evaluateInput(selected);
    expect(captured?.status).toBe("ok");
    expect(await rust.evaluateInput({ ...selected, inspectionSelector: undefined,
      moduleMaterialization: normalMaterialization })).toEqual(selectedGeometry);
    const wrongSibling = await rust.evaluateInput({ ...selected, moduleMaterialization: {
      ...selected.moduleMaterialization!,
      selectedGraphLineProof: { ...siblingProof, bindingId: primaryProof.bindingId,
        sourceOrder: primaryProof.sourceOrder, instanceIds: primaryProof.instanceIds }
    } });
    expect(wrongSibling.inspectionResult).toMatchObject({ status: "unavailable" });

    const selectProperty = (line: number) => {
      harness.fixture.editor.selection.active = { line, character: lines[line]!.indexOf("#length") + 2 };
    };
    harness.request.mockImplementationOnce(async input => {
      const payload = await rust.evaluateInput(input);
      const proof = input.moduleMaterialization?.selectedGraphLineProof;
      expect(payload.inspectionResult?.status).toBe("ok");
      return { ...payload, forGroupGeneratedRows: payload.forGroupGeneratedRows?.map(row =>
        row.templateElementId === proof?.elementId && row.iterationIndex === 1
          ? { ...row, occurrencePath: [{ templateForGroupId: row.forGroupId, iterationIndex: 0 }] }
          : row) };
    });
    selectProperty(5);
    await harness.run();
    expect(harness.request).toHaveBeenCalledTimes(5);
    expect(harness.pickers.at(-1)?.items.map(row => row.label)).toEqual(["Close"]);
    selectProperty(9);
    await harness.run();
    expect(harness.pickers.at(-1)?.items.map(row => row.label)).toEqual(["Close"]);
    const beforeFailure = harness.request.mock.calls.length;
    selectProperty(11);
    await harness.run();
    expect(harness.request).toHaveBeenCalledTimes(beforeFailure + 1);
    expect(actual?.errors.length).toBeGreaterThan(0);
    expect(harness.pickers.at(-1)?.items.map(row => row.label)).toEqual(["Close"]);
    expect(mocks.clipboard).toHaveBeenCalledTimes(4);
    const previousAttempts = harness.request.mock.calls.length;
    harness.retire();
    selectProperty(5);
    await harness.run();
    expect(harness.request).toHaveBeenCalledTimes(previousAttempts);
    expect(mocks.clipboard).toHaveBeenCalledTimes(4);
  } finally {
    await rust.dispose();
  }
});

it("#2160 graph generated line requires its actually observed ordinal and exact published path", async () => {
  const lines = [
    "nui 1", 'import "./parts.nui" as lib', "instance Imported = lib::Piece()",
    "for i in range(min: 2, max: 4, step: 2) {",
    "  line H = segment(start: (0, 10 * i), end: (10 + 10 * i, 10 * i))", "}",
    "const Selected: number = H[0 + 1]#length",
    "const First: number = H[0]#length"
  ];
  const harness = await graphSetup(lines.join("\n"), { language: "en", sources: new Map([["file:///tmp/parts.nui",
    "nui 1\nexport module Piece() {\n  point P = coordinate(x: 0, y: 0)\n}"]]) });
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !binary) throw new Error("Missing immutable Rust stdio provision");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  let actual: EvaluationPayload | undefined;
  harness.request.mockImplementation(async input => (actual = await rust.evaluateInput(input)));
  try {
    let copies = 0;
    for (const [line, token, delta, expected] of [[6, "H", 0, "50"], [6, "[", 0, "50"],
      [6, "#length", 1, "50"], [7, "#length", 1, "30"]] as const) {
      const caret = { line, character: lines[line]!.indexOf(token) + delta };
      harness.fixture.editor.selection.active = caret;
      const compiled = harness.authority()?.graphAuthority?.compiled;
      const target = queryDslEvaluationResult(compiled!, caret);
      expect(target?.graphGeneratedRead?.templateId, `Source ${line}:${caret.character}`).toBeTruthy();
      const options = buildEvaluationOptions({ compiledDocument: compiled!, evaluationLimitIndex: compiled!.document.evaluationLimitIndex });
      const reference = evaluateElementsReference(compiled!.document.elements, { ...options, inspectionSelector: target?.selector });
      expect(readDslEvaluationResult(target!, reference)).toEqual({ kind: "number", value: Number(expected) });
      await harness.run();
      const picker = harness.pickers.at(-1)!;
      expect(picker.items[0]?.label).toMatch(new RegExp(`^${expected}( ?mm)?$`));
      picker.select(0);
      picker.accept();
      copies++;
      await vi.waitFor(() => {
        expect(mocks.clipboard).toHaveBeenCalledTimes(copies);
        expect(mocks.clipboard).toHaveBeenLastCalledWith(expected);
      });
    }
    harness.fixture.editor.selection.active = { line: 6, character: lines[6]!.indexOf("+") };
    await harness.run();
    const indexCaret = harness.fixture.editor.selection.active;
    const compiled = harness.authority()?.graphAuthority?.compiled;
    const indexTarget = queryDslEvaluationResult(compiled!, indexCaret);
    expect(indexTarget?.selector?.targetPath).toEqual([{ role: "index" }]);
    expect(indexTarget?.expression).toBe("0 + 1");
    expect(harness.request).toHaveBeenCalledTimes(5);
    const indexOptions = buildEvaluationOptions({ compiledDocument: compiled!, evaluationLimitIndex: compiled!.document.evaluationLimitIndex });
    const indexReference = evaluateElementsReference(compiled!.document.elements, { ...indexOptions, inspectionSelector: indexTarget!.selector });
    expect(actual?.inspectionResult).toEqual(indexReference.inspectionResult);
    expect(readDslEvaluationResult(indexTarget!, indexReference)).toEqual({ kind: "number", value: 1 });
    const indexPicker = harness.pickers.at(-1)!;
    expect(indexPicker.items.map(row => row.label)).toEqual(["1"]);
    indexPicker.select(0);
    indexPicker.accept();
    await vi.waitFor(() => expect(mocks.clipboard).toHaveBeenLastCalledWith("1"));
    harness.request.mockImplementationOnce(async input => {
      const payload = await rust.evaluateInput(input);
      return {
        ...payload,
        forGroupGeneratedRows: payload.forGroupGeneratedRows?.map(row => row.iterationIndex === 1
          ? { ...row, occurrencePath: [{ templateForGroupId: row.forGroupId, iterationIndex: 0 }] }
          : row)
      };
    });
    harness.fixture.editor.selection.active = indexCaret;
    await harness.run();
    expect(harness.request).toHaveBeenCalledTimes(6);
    expect(harness.pickers.at(-1)?.items.map(row => row.label)).toEqual(["Close"]);
    expect(mocks.clipboard).toHaveBeenCalledTimes(5);
  } finally {
    await rust.dispose();
  }
});

it.each([
  { seed: "Curve25", after: "Curve40", ticks: "[1]", next: "after", expected: "40" },
  { seed: "Curve40", after: "Curve25", ticks: "[1]", next: "after", expected: "25" },
  { seed: "Curve25", after: "Curve40", ticks: "[]", next: "after", expected: null },
  { seed: "Curve25", after: "Curve40", ticks: "[1]", next: "Off", expected: null }
])("#2160 nested Graph carry shows only an actually retired next ($seed → $next, $ticks)",
  async ({ seed, after, ticks, next, expected }) => {
    const declaration = "  const Measured: number = Edge#startAngleDeg";
    const lines = [
      "nui 1", 'import "./parts.nui" as lib',
      "curve Curve25 = bezier(start: (0, 0), end: (20, 5), startAngle: 25, startLength: 12, endAngle: 145, endLength: 8)",
      "curve Curve40 = bezier(start: (0, 0), end: (20, 5), startAngle: 40, startLength: 12, endAngle: 145, endLength: 8)",
      "module Inner(seed: path, after: path) {",
      ...(next==="Off"?["  curve Off = bezier(start: (0, 0), end: (20, 5), startAngle: 55, startLength: 12, endAngle: 145, endLength: 1/0)"]:["  curve Off = bezier(start: (0, 0), end: (20, 5), startAngle: 55, startLength: 12, endAngle: 145, endLength: 8)"]),
      `  const ticks: number[] = ${ticks}`,
      "  for i in ticks carry Edge: path = seed {", `    next Edge = ${next}`, "  }",
      declaration, "}",
      "module Wrapper(seed: path, after: path) {", "  instance Child = Inner(seed: seed, after: after)", "}",
      `instance Selected = Wrapper(seed: ${seed}, after: ${after})`
    ];
    const harness = await graphSetup(lines.join("\n"), { language: "en", sources: new Map([["file:///tmp/parts.nui",
      "nui 1\nexport module Piece() {\n  point P = coordinate(x: 0, y: 0)\n}"]]) });
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !binary) throw new Error("Missing immutable Rust stdio provision");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    let actual: EvaluationPayload | undefined;
    harness.request.mockImplementation(async input => {
      actual = await rust.evaluateInput(input);
      return actual;
    });
    try {
      const caret = { line: 10, character: declaration.indexOf("startAngleDeg") + 1 };
      harness.fixture.editor.selection.active = caret;
      const compiled = harness.authority()?.graphAuthority?.compiled;
      const target = queryDslEvaluationResult(compiled!, caret);
      expect(target?.graphLineRead?.selection.kind).toBe("carryProperty");
      expect(target?.selectedModuleInstanceIds).toHaveLength(2);
      const options = buildEvaluationOptions({ compiledDocument: compiled!, evaluationLimitIndex: compiled!.document.evaluationLimitIndex });
      const reference = evaluateElementsReference(compiled!.document.elements, {
        ...options, inspectionSelector: target?.selector, graphLineInspection: target?.graphLineRead
      });
      expect(readDslEvaluationResult(target!, reference)).toEqual(expected ? { kind: "number", value: Number(expected) } : null);
      if (ticks === "[]") {
        // This control has a legal ordinary seed value; it is not evidence of
        // any next commit, and must never become the selected value.
        expect(reference.computedScalarBindings?.get(target!.owner.bindingId)).toMatchObject({ status: "ok", value: { kind: "number", value: 25 } });
      }
      await harness.run();
      expect(harness.request).toHaveBeenCalledTimes(1);
      expect(actual?.inspectionResult).toEqual(reference.inspectionResult);
      if (next === "Off") expect(actual?.errors.some(error => error.message.includes("carry next geometry"))).toBe(true);
      const picker = harness.pickers.at(-1)!;
      expect(picker.items.map(row => row.label)).toEqual([expected ?? "Close"]);
      if (expected) {
        picker.select(0);
        picker.accept();
        await vi.waitFor(() => expect(mocks.clipboard.mock.calls).toEqual([[expected]]));
        const proof = target?.graphLineRead?.selection;
        if (proof?.kind !== "carryProperty") throw new Error("Missing compiled carry proof");
        const seeded = compiled!.bindingVersions?.immutableForGroups?.get(proof.ownerStatementId)
          ?.geometryCarries?.[0]?.initializerTarget.statementId;
        expect(seeded).toBeTruthy();
        const wire = harness.request.mock.calls[0]![0];
        const projected = wire.moduleMaterialization?.selectedGraphLineProof;
        if (!projected || projected.selection.kind !== "carryProperty") throw new Error("Missing selected carry projection");
        const { inspectionResult, ...normal } = actual!;
        expect(inspectionResult?.status).toBe("ok");
        const wrongRetirement = await rust.evaluateInput({
          ...wire, moduleMaterialization: { ...wire.moduleMaterialization!, selectedGraphLineProof: {
            ...projected, selection: { ...projected.selection, nextElementId: seeded! }
          } }
        });
        const { inspectionResult: refused, ...wrongNormal } = wrongRetirement;
        expect(refused).toMatchObject({ status: "unavailable" });
        expect(wrongNormal).toEqual(normal);
      } else expect(mocks.clipboard).not.toHaveBeenCalled();
    } finally {
      await rust.dispose();
    }
  }
);

it.each([false, true])("#2381 reads the defining saved Slot through import/re-export (forwarded=%s)", async forwarded => {
  const root = ["nui 1", 'import "./parts.nui" as lib', "instance Pattern = lib::Piece()",
    "const Probe: number = Pattern.SeamAllowance"].join("\n");
  const library = seamDocumentationLines.slice(0, -2).join("\n").replace("module Piece()", "export module Piece()");
  const parts = "file:///tmp/parts.nui", original = "file:///tmp/original.nui";
  const sources = forwarded ? new Map([[parts, 'nui 1\nimport "./original.nui" as src\nexport src::Piece'], [original, library]])
    : new Map([[parts, library]]);
  const harness = await graphSetup(root, { language: "ja", sources });
  const spelling = "Pattern.SeamAllowance";
  const line = 3;
  const start = root.split("\n")[line]!.indexOf(spelling);
  for (const character of [start, start + 4, start + spelling.length]) {
    harness.fixture.editor.selection.active = { line, character };
    await harness.run();
    const picker = harness.pickers.at(-1)!;
    expect(picker.items).toEqual([{ label: "11", description: "= Pattern.SeamAllowance", detail: "縫い代の幅（mm）。", copy: "11" }]);
    picker.esc();
  }
  harness.fixture.editor.selection.active = { line, character: start - 1 };
  await harness.run();
  expect(harness.pickers.at(-1)!.items).toEqual([{ label: "閉じる", detail: expect.any(String) }]);
  expect(harness.request).toHaveBeenCalledTimes(3);
  harness.fixture.editor.selection.active = { line, character: start };
  await harness.run();
  const published = harness.pickers.at(-1)!;
  expect(published.items[0]?.detail).toBe("縫い代の幅（mm）。");
  harness.retire();
  published.select(0);
  published.accept();
  expect(harness.request).toHaveBeenCalledTimes(4);
  expect(mocks.clipboard).not.toHaveBeenCalled();
});

it.each([
  [[], "ja", undefined],
  [["/// @ja", "///   ", "/// 後ろだけ。"], "ja", undefined],
  [["/// @fr", "/// Largeur."], "ja", "Largeur."],
  [["/// @ja", "/// $(warning) 幅。"], "ja", "\\u0024(warning) 幅。"]
] as const)("#2381 handles absent, blank, fallback and escaped public documentation: %s", async (docs, language, detail) => {
  const lines = [...seamDocumentationLines.slice(0, 6), ...docs.map(line => "    " + line), ...seamDocumentationLines.slice(11)];
  const harness = setup(lines.join("\n"), language, undefined, true);
  harness.fixture.editor.selection.active = { line: lines.length - 1, character: lines.at(-1)!.indexOf("SeamAllowance") };
  await harness.run();
  expect(harness.pickers.at(-1)!.items).toEqual([{ label: "11", description: "= Pattern.SeamAllowance", copy: "11",
    ...(detail ? { detail } : {}) }]);
});

it("#2381 keeps same-spelling public slots of different Modules distinct across instances and primitive kinds", async () => {
  const lines = ["nui 1",
    "module Check() {", "  const Status: boolean = false", "  export {",
    "    /// @en", "    /// Check state.", "    Value: Status,", "  }", "}",
    "module Note() {", '  const Text: string = "cut"', "  export {",
    "    /// @en", "    /// Label content.", "    Value: Text,", "  }", "}",
    "instance First = Check()", "instance Second = Note()", "instance Third = Check()",
    "const Before: boolean = First.Value", "const Middle: string = Second.Value", "const After: boolean = Third.Value"];
  const { fixture, run, pickers, request } = setup(lines.join("\n"), "en", undefined, true);
  for (const [line, label, description, detail, copy] of [
    [20, "false", "= First.Value", "Check state.", "false"],
    [21, '"cut"', "= Second.Value", "Label content.", "cut"],
    [22, "false", "= Third.Value", "Check state.", "false"]
  ] as const) {
    fixture.editor.selection.active = { line, character: lines[line]!.indexOf("Value") };
    await run();
    expect(pickers.at(-1)!.items).toEqual([{ label, description, detail, copy }]);
  }
  expect(request).toHaveBeenCalledTimes(3);
  const picker = pickers.at(-1)!;
  fixture.doc.version++;
  mocks.changed.emit({ document: fixture.doc as unknown as vscode.TextDocument });
  picker.select(0);
  picker.accept();
  expect(mocks.clipboard).not.toHaveBeenCalled();
});

const documentedFlightFixture = () => [...seamDocumentationLines.slice(0, -2),
  "module Other() {", "  const Backing: number = 29", "  export {",
  "    /// @ja", "    /// 別の公開値。", "    SeamAllowance: Backing,", "  }", "}",
  "instance Pattern = Piece()", "instance Alternate = Other()",
  "const Early: number = Pattern.SeamAllowance", "const Late: number = Alternate.SeamAllowance"
];

it.each(["edit", "escape", "superseded"] as const)(
  "#2381 prevents a pending documented result from leaking after %s and restarts with its own slot", async cause => {
    const lines = documentedFlightFixture();
    const harness = setup(lines.join("\n"), "ja", undefined, true);
    const evaluate = harness.request.getMockImplementation()!;
    let release!: () => void;
    harness.request.mockImplementationOnce(async input => {
      const original = await evaluate(input);
      await new Promise<void>(resolve => { release = resolve; });
      return original;
    });
    harness.fixture.editor.selection.active = { line: lines.length - 2, character: lines.at(-2)!.indexOf("SeamAllowance") };
    const pending = harness.run();
    await vi.waitFor(() => expect(release).toBeTypeOf("function"));
    const oldPicker = harness.pickers[0]!;
    expect(oldPicker.busy).toBe(true);
    expect(oldPicker.items).toEqual([]);

    if (cause === "escape") oldPicker.esc();
    if (cause === "edit") {
      const changed = lines.join("\n").replace("別の公開値。", "編集後の公開値。");
      harness.fixture.doc.getText = () => changed;
      harness.fixture.doc.version++;
      harness.replaceSession(createLanguageAnalysisSession(changed));
      mocks.changed.emit({ document: harness.fixture.doc as unknown as vscode.TextDocument });
    }
    const restart = () => {
      harness.fixture.editor.selection.active = { line: lines.length - 1, character: lines.at(-1)!.indexOf("SeamAllowance") };
      return harness.run();
    };
    const assertOldCannotPublishOrCopy = () => {
      expect(oldPicker.items).toEqual([]);
      expect(oldPicker.dispose).toHaveBeenCalledOnce();
      oldPicker.accept();
      expect(mocks.clipboard).not.toHaveBeenCalled();
    };
    if (cause === "superseded") {
      const restarted = restart();
      expect(harness.request).toHaveBeenCalledTimes(1);
      release();
      await Promise.all([pending, restarted]);
      assertOldCannotPublishOrCopy();
    } else {
      // Prove cancellation before any second command can close the first picker.
      expect(harness.pickers).toHaveLength(1);
      assertOldCannotPublishOrCopy();
      release();
      await pending;
      expect(harness.pickers).toHaveLength(1);
      expect(harness.request).toHaveBeenCalledTimes(1);
      assertOldCannotPublishOrCopy();
      await restart();
    }
    const latest = harness.pickers[1]!;
    expect(latest.items).toEqual([{ label: "29", description: "= Alternate.SeamAllowance",
      detail: cause === "edit" ? "編集後の公開値。" : "別の公開値。", copy: "29" }]);
    expect(harness.request).toHaveBeenCalledTimes(2);
    latest.select(0);
    latest.accept();
    await vi.waitFor(() => expect(mocks.clipboard).toHaveBeenCalledExactlyOnceWith("29"));
  }
);

it("#2381 never publishes documented success after a pending saved dependency loses verification", async () => {
  const root = ["nui 1", 'import "./parts.nui" as lib', "instance Pattern = lib::Piece()",
    "const Probe: number = Pattern.SeamAllowance"].join("\n");
  const library = seamDocumentationLines.slice(0, -2).join("\n").replace("module Piece()", "export module Piece()");
  const harness = await graphSetup(root, { language: "ja", sources: new Map([["file:///tmp/parts.nui", library]]) });
  harness.fixture.editor.selection.active = { line: 3, character: root.split("\n")[3]!.indexOf("SeamAllowance") };
  const evaluate = harness.request.getMockImplementation()!;
  let release!: () => void;
  harness.request.mockImplementationOnce(async input => {
    await new Promise<void>(resolve => { release = resolve; });
    return await evaluate(input);
  });
  const pending = harness.run();
  await vi.waitFor(() => expect(release).toBeTypeOf("function"));
  expect(harness.pickers[0]!.items).toEqual([]);
  harness.verifySaved.mockResolvedValueOnce(false);
  release();
  await pending;
  const picker = harness.pickers[0]!;
  expect(picker.items).toEqual([{ label: "閉じる", detail: "現在の計算結果を取得できませんでした。" }]);
  picker.select(0);
  picker.accept();
  expect(mocks.clipboard).not.toHaveBeenCalled();
  expect(harness.verifySaved).toHaveBeenCalledTimes(2);
  expect(harness.request).toHaveBeenCalledTimes(1);
});

it.each([
  ["en", "from"], ["en", "source"], ["en", "P"],
  ["ja", "from"], ["ja", "source"], ["ja", "P"]
] as const)("#2367 materialized %s %s uses the existing picker without a selector", async (language, token) => {
  const rows = [
    "nui 1",
    "const Zero: number = 0",
    "const P: point = coordinate(x: 3, y: 4)",
    "const Q: point = coordinate(x: 8, y: 9)",
    "const Bad: point = coordinate(x: 3 / Zero, y: 4)",
    "point Observed = from(source: P)",
    "point Other = from(source: Q)",
    "point Failed = from(source: Bad)"
  ];
  const { fixture, request, run, pickers } = setup(rows.join("\r\n"), language, true);
  const tuples = language === "ja" ? "= 座標" : "= Coordinates";
  expect(request).not.toHaveBeenCalled();
  let count = 0;
  for (const [line, lexeme, x, y] of [[5, token, 3, 4], [6, "Q", 8, 9]] as const) {
    const raw = ["(" + x + ", " + y + ")", String(x), String(y)];
    for (const [row, delta] of [0, Math.min(1, lexeme.length), lexeme.length].entries()) {
      fixture.editor.selection.active = { line, character: rows[line]!.indexOf(lexeme) + delta };
      await run();
      expect(request).toHaveBeenCalledTimes(++count);
      expect(request.mock.calls.at(-1)?.[0].inspectionSelector).toBeUndefined();
      const picker = pickers.at(-1)!;
      expect(picker.items.map(item => [item.label, item.description])).toEqual([
        [raw[0], tuples], [raw[1], "= x"], [raw[2], "= y"]
      ]);
      picker.select(row);
      picker.accept();
      expect(mocks.clipboard).toHaveBeenCalledTimes(count);
      expect(mocks.clipboard).toHaveBeenLastCalledWith(raw[row]);
    }
  }
  fixture.editor.selection.active = { line: 7, character: rows[7]!.indexOf("source") };
  await run();
  expect(request).toHaveBeenCalledTimes(count + 1);
  expect(pickers.at(-1)?.items).toHaveLength(1);
  expect(mocks.clipboard).toHaveBeenCalledTimes(count);

  fixture.editor.selection.active = { line: 5, character: rows[5]!.indexOf(token) };
  await run();
  const stale = pickers.at(-1)!;
  expect(stale.items).toHaveLength(3);
  stale.select(0);
  fixture.generation++;
  stale.accept();
  expect(mocks.clipboard).toHaveBeenCalledTimes(count);
});

it.each(["en", "ja"] as const)("#2367 S2 reads construction and source geometry at its authored stage, %s", async language => {
  const lines = [
    "nui 1", "line Edge = segment(start: (0, 0), end: (10, 0))",
    "move Edge(from: (0, 0), to: (4, 5))", "line Read = from(source: Edge)",
    "path ReadAsPath = from(source: Edge)", "move Read(from: (0, 0), to: (20, 30))",
    "move Edge(from: (0, 0), to: (100, 200))",
    "const P: path = polyline(points: [(0, 0), (4, 0), (4, 3)], closed: false)",
    "path Route = from(source: P)", "move Route(from: (0, 0), to: (40, 50))",
    "arc SeedArc = arc(center: (0, 0), radius: 10, start: 0, end: 90, direction: @counterclockwise)",
    "path ArcPath = from(source: SeedArc)", "if (false) {", "  line Disabled = from(source: Edge)", "}",
    "namespace Other {", "  line Outside = from(source: Edge)", "}"
  ];
  const { fixture, request, run, pickers, rust } = setup(lines.join("\r\n"), language, true);
  const ja = language === "ja";
  const lineFields = ja ? ["直線の長さ", "始点", "終点", "始点角度", "終点角度"]
    : ["Line length", "Start point", "End point", "Start angle", "End angle"];
  const pathFields = ja ? ["パスの長さ", "始点", "終点", "閉じているか", "始点角度", "終点角度"]
    : ["Path length", "Start point", "End point", "Closed", "Start angle", "End angle"];
  const capturedLine = ["10", "(4, 5)", "(14, 5)", "0", "180"];
  const capturedPath = ["7", "(0, 0)", "(4, 3)", "false", "0", "270"];
  expect(rust.get).not.toHaveBeenCalled();
  expect(request).not.toHaveBeenCalled();
  let count = 0;
  let copies = 0;
  const selectAt = (line: number, token: string, delta = 0) => {
    fixture.editor.selection.active = { line, character: lines[line]!.lastIndexOf(token) + delta };
  };
  for (const [line, name, operand, labels, captured, final] of [
    [3, "Read", "Edge", lineFields, capturedLine, ["10", "(24, 35)", "(34, 35)", "0", "180"]],
    [4, "ReadAsPath", "Edge", lineFields, capturedLine, capturedLine],
    [8, "Route", "P", pathFields, capturedPath, ["7", "(40, 50)", "(44, 53)", "false", "0", "270"]]
  ] as const) {
    for (const [token, values] of [[name, final], ["from", captured], ["source", captured], [operand, captured]] as const) {
      for (const [row, value] of values.entries()) {
        selectAt(line, token, [0, 1, token.length][row % 3]!);
        await run();
        expect(request).toHaveBeenCalledTimes(++count);
        expect(request.mock.calls.at(-1)?.[0].inspectionSelector).toBeUndefined();
        const picker = pickers.at(-1)!;
        expect(picker.activeItems).toEqual([picker.items[0]]);
        expect(picker.items.map(item => [item.label, item.description])).toEqual(values.map((entry, index) =>
          [index === 0 ? entry + " mm" : entry, "= " + labels[index]]));
        picker.select(row);
        picker.accept();
        expect(mocks.clipboard).toHaveBeenCalledTimes(++copies);
        expect(mocks.clipboard).toHaveBeenLastCalledWith(value);
      }
    }
  }
  for (const [line, token] of [[13, "source"]] as const) {
    selectAt(line, token);
    await run();
    expect(request).toHaveBeenCalledTimes(count);
    const picker = pickers.at(-1)!;
    expect(picker.items).toEqual([{ label: ja ? "閉じる" : "Close", detail: expect.any(String) }]);
    picker.select(0);
    picker.accept();
    expect(mocks.clipboard).toHaveBeenCalledTimes(copies);
  }
  selectAt(16, "source");
  await run();
  expect(request).toHaveBeenCalledTimes(count);
  expect(pickers.at(-1)?.items).toHaveLength(1);
  selectAt(8, "P");
  request.mockRejectedValueOnce(new Error("Rust offline for selected geometry"));
  await run();
  expect(request).toHaveBeenCalledTimes(++count);
  expect(pickers.at(-1)?.items).toEqual([{ label: ja ? "閉じる" : "Close", detail: expect.any(String) }]);
  expect(mocks.clipboard).toHaveBeenCalledTimes(copies);
  await run();
  expect(request).toHaveBeenCalledTimes(count + 1);
  const stale = pickers.at(-1)!;
  expect(stale.items).toHaveLength(6);
  stale.select(0);
  fixture.generation++;
  stale.accept();
  expect(mocks.clipboard).toHaveBeenCalledTimes(copies);
});

it.each(["en", "ja"] as const)("#2367 S3 displays each supported same-Group direct source through the registered command (%s)", async language => {
  const cases = [
    ["Edge", "Line length", "直線の長さ", ["10", "(4, 5)", "(14, 5)", "0", "180"]],
    ["Round", "Arc length", "円弧の長さ", [String(Math.PI * 5), "10", "(0, 0)", "(10, 0)",
      `(${Math.cos(Math.PI / 2) * 10}, 10)`, "90", "0", "90", "0", "90"]],
    ["Curve", "Curve length", "曲線の長さ", ["10", "(0, 0)", "(10, 0)", "0", "180"]],
    ["Offset", "Path length", "パスの長さ", ["10", "(0, -2)", "(10, -2)", "false", "0", "180"]],
    ["Joined", "Path length", "パスの長さ", ["20", "(0, 0)", "(10, 10)", "false", "0", "270"]],
    ["Poly", "Path length", "パスの長さ", ["7", "(0, 0)", "(4, 3)", "false", "0", "270"]]
  ] as const;
  const prefix = ["nui 1", "line Outer = segment(start: (20,0), end: (30,0))", "namespace G {",
    "  line Edge = segment(start: (0,0), end: (10,0))",
    "  const Round: path = arc(center: (0,0), radius: 10, start: 0, end: 90, direction: @counterclockwise)",
    "  curve Curve = bezier(start: (0,0), end: (10,0), startAngle: 0, startLength: 3, endAngle: 0, endLength: 3)",
    "  line Offset = offset(sources: [Edge], distance: 2, side: @right, closed: false)",
    "  line Next = segment(start: (10,0), end: (10,10))",
    "  line Joined = join(paths: [Edge, Next], closed: false)",
    "  const Poly: path = polyline(points: [(0,0),(4,0),(4,3)], closed: false)",
    "  move Edge(from: (0,0), to: (4,5))"];
  const suffix = prefix.length + cases.length;
  const lines = [...prefix, ...cases.map(([source]) => `  path Read${source} = from(source: ${source})`),
    "  move ReadEdge(from: (0,0), to: (20,30))", "  path Cross = from(source: Outer)", "}"];
  const { fixture, run, request, pickers } = setup(lines.join("\r\n"), language, true);
  const ja = language === "ja";
  const fields = ja ? ["半径", "中心点", "始点", "終点", "始点角度", "終点角度", "回転角", "始点半径角度", "終点半径角度", "閉じているか"]
    : ["Radius", "Center point", "Start point", "End point", "Start angle", "End angle", "Sweep angle", "Start radius angle", "End radius angle", "Closed"];
  let count = 0;
  for (const [i, [source, enLength, jaLength, values]] of cases.entries()) {
    const line = prefix.length + i;
    const descriptions = source === "Round" ? fields.slice(0, 9) : values.length === 5
      ? fields.slice(2, 6) : [fields[2], fields[3], fields[9], fields[4], fields[5]];
    for (const token of ["from", "source", source]) {
      for (const [row, value] of values.entries()) {
        fixture.editor.selection.active = { line, character: lines[line]!.lastIndexOf(token) + [0, 1, token.length][row % 3]! };
        await run();
        expect(request).toHaveBeenCalledTimes(++count);
        expect(request.mock.calls.at(-1)?.[0].inspectionSelector).toBeUndefined();
        const picker = pickers.at(-1)!;
        expect(picker.items.map(item => [item.label, item.description])).toEqual(values.map((text, index) =>
          [index === 0 ? text + " mm" : text, "= " + (index === 0 ? (ja ? jaLength : enLength) : descriptions[index - 1])]));
        picker.select(row);
        picker.accept();
        expect(mocks.clipboard).toHaveBeenCalledTimes(count);
        expect(mocks.clipboard).toHaveBeenLastCalledWith(value);
      }
    }
  }
  fixture.editor.selection.active = {line: suffix + 1, character: lines[suffix + 1]!.indexOf("source")};
  await run();
  expect(request).toHaveBeenCalledTimes(count);
  expect(pickers.at(-1)?.items.map(item => item.label)).toEqual([ja ? "閉じる" : "Close"]);
  expect(mocks.clipboard).toHaveBeenCalledTimes(count);
});

it.each([
  [false, "DrawArc"], [true, "DrawArc"],
  [false, "DrawPoly"], [true, "DrawPoly"],
  [false, "BaseOnly"], [true, "BaseOnly"]
] as const)("#2367 native direct drawable and base-stage coverage: grouped=%s input=%s", async (grouped, name) => {
  const declarations = [
    "arc DrawArc = arc(center: (20,30), radius: 10, start: 0, end: 90, direction: @counterclockwise)",
    "line DrawPoly = polyline(points: [(10,10),(14,10),(14,13)], closed: false)",
    "line BaseOnly = segment(start: (6,2), end: (12,2))",
    `path Read = from(source: ${name})`,
    "move BaseOnly(from: (0,0), to: (50,60))"
  ];
  const lines = ["nui 1", ...(grouped ? ["namespace G {", ...declarations.map(row => "  " + row), "}"] : declarations)];
  const { fixture, run, request, pickers } = setup(lines.join("\r\n"), "en", true);
  const line = lines.findIndex(row => row.includes("path Read ="));
  const values = {
    DrawArc: [`${Math.PI * 5} mm`, "10", "(20, 30)", "(30, 30)", "(20, 40)", "90", "0", "90", "0", "90"],
    DrawPoly: ["7 mm", "(10, 10)", "(14, 13)", "false", "0", "270"],
    BaseOnly: ["6 mm", "(6, 2)", "(12, 2)", "0", "180"]
  };
  const actual = [];
  for (const token of ["from", "source", name]) {
    fixture.editor.selection.active = { line, character: lines[line]!.lastIndexOf(token) };
    await run();
    actual.push(pickers.at(-1)?.items.map(item => item.label));
  }
  expect(actual).toEqual([values[name], values[name], values[name]]);
  expect(request).toHaveBeenCalledTimes(3);
  expect(request.mock.calls.every(([input]) => input.inspectionSelector === undefined)).toBe(true);
  expect(mocks.clipboard).not.toHaveBeenCalled();
});

it.each(["en", "ja"] as const)("#2367 S4 publishes every direct construction through the native result command (%s)", async language => {
  const cases = [
    ["coordinate", "point A = coordinate(x: 3, y: 4)", ["(3, 4)", "3", "4"], "point"],
    ["segment", "line L = segment(start: (0,0), end: (10,0))", ["10", "(0, 0)", "(10, 0)", "0", "180"], "line"],
    ["polar", "line P = polar(start: (0,0), angle: 0, length: 10)", ["10", "(0, 0)", "(10, 0)", "0", "180"], "line"],
    ["arc", "arc R = arc(center: (0,0), radius: 10, start: 0, end: 90, direction: @counterclockwise)",
      [String(Math.PI * 5), "10", "(0, 0)", "(10, 0)", `(${Math.cos(Math.PI / 2) * 10}, 10)`, "90", "0", "90", "0", "90"], "arc"],
    ["bezier", "curve B = bezier(start: (0,0), end: (10,0), startAngle: 0, startLength: 3, endAngle: 0, endLength: 3)",
      ["10", "(0, 0)", "(10, 0)", "0", "180"], "curve"],
    ["polyline", "line Q = polyline(points: [(0,0),(0,0),(4,0),(4,3)], closed: false)",
      ["7", "(0, 0)", "(4, 3)", "false", "0", "270"], "path"],
    ["offset", "line O = offset(sources: [L], distance: 2, side: @right, closed: false)",
      ["10", "(0, -2)", "(10, -2)", "false", "0", "180"], "path"],
    ["join", "line J = join(paths: [L, N], closed: false)", ["20", "(0, 0)", "(10, 10)", "false", "0", "270"], "path"]
  ] as const;
  const lines = ["nui 1", "namespace G {", "  line N = segment(start: (10,0), end: (10,10))",
    ...cases.map(([, text]) => "  " + text), "  move L(from: (0,0), to: (20,30))", "}"];
  const { fixture, run, request, pickers } = setup(lines.join("\r\n"), language, true);
  const ja = language === "ja";
  const endpoints = ja ? ["始点", "終点", "始点角度", "終点角度"] : ["Start point", "End point", "Start angle", "End angle"];
  const length = ja ? { line: "直線の長さ", arc: "円弧の長さ", curve: "曲線の長さ", path: "パスの長さ" }
    : { line: "Line length", arc: "Arc length", curve: "Curve length", path: "Path length" };
  const arc = ja ? ["半径", "中心点", ...endpoints, "回転角", "始点半径角度", "終点半径角度"]
    : ["Radius", "Center point", ...endpoints, "Sweep angle", "Start radius angle", "End radius angle"];
  expect(request).not.toHaveBeenCalled();
  let count = 0;
  for (const [i, [callee, , raw, kind]] of cases.entries()) {
    const line = i + 3;
    const format = kind === "point" ? [ja ? "座標" : "Coordinates", "x", "y"]
      : [length[kind], ...(kind === "arc" ? arc : kind === "path"
        ? [endpoints[0], endpoints[1], ja ? "閉じているか" : "Closed", endpoints[2], endpoints[3]] : endpoints)];
    for (const [selected, value] of raw.entries()) {
      const offset = [0, 1, callee.length][selected % 3]!;
      fixture.editor.selection.active = { line, character: lines[line]!.indexOf(callee + "(") + offset };
      await run();
      expect(request).toHaveBeenCalledTimes(++count);
      expect(request.mock.calls.at(-1)?.[0].inspectionSelector).toBeUndefined();
      const picker = pickers.at(-1)!;
      expect(picker.items.map(item => [item.label, item.description])).toEqual(raw.map((row, index) =>
        [kind !== "point" && index === 0 ? row + " mm" : row, "= " + format[index]]));
      picker.select(selected);
      picker.accept();
      expect(mocks.clipboard).toHaveBeenCalledTimes(count);
      expect(mocks.clipboard).toHaveBeenLastCalledWith(value);
    }
  }
  const selectSegment = () => {
    fixture.editor.selection.active = { line: 4, character: lines[4]!.indexOf("segment(") };
  };
  fixture.editor.selection.active = { line: 4, character: lines[4]!.indexOf("start:") };
  await run();
  expect(request).toHaveBeenCalledTimes(count);
  expect(pickers.at(-1)!.items.map(item => item.label)).toEqual([ja ? "閉じる" : "Close"]);
  selectSegment();
  request.mockRejectedValueOnce(new Error("unavailable production evaluation"));
  await run();
  expect(request).toHaveBeenCalledTimes(count + 1);
  expect(pickers.at(-1)!.items.map(item => item.label)).toEqual([ja ? "閉じる" : "Close"]);
  await run();
  expect(request).toHaveBeenCalledTimes(count + 2);
  const cancelled = pickers.at(-1)!;
  cancelled.select(1);
  cancelled.esc();
  cancelled.accept();
  expect(mocks.clipboard).toHaveBeenCalledTimes(count);
  await run();
  expect(request).toHaveBeenCalledTimes(count + 3);
  const stale = pickers.at(-1)!;
  stale.select(1);
  fixture.generation++;
  stale.accept();
  expect(mocks.clipboard).toHaveBeenCalledTimes(count);
});

it.each([["en", false], ["ja", false], ["en", true], ["ja", true]] as const)(
  "#2367 S5 copies the exact point rows through real Rust (%s, Group=%s)", async (language, grouped) => {
    const cases = [
      ["offset", "point Off = offset(from: A, dx: 2, dy: 3)", ["(2, 3)", "2", "3"]],
      ["polar", "point Pol = polar(from: A, angle: 0, distance: 5)", ["(5, 0)", "5", "0"]],
      ["between", "point BetR = between(start: A, end: B, ratio: 0.25)", ["(2.5, 0)", "2.5", "0"]],
      ["between", "point BetD = between(start: A, end: B, distance: 7)", ["(7, 0)", "7", "0"]],
      ["onLine", "point LnR = onLine(from: H#start, ratio: 0.4)", ["(4, 0)", "4", "0"]],
      ["onLine", "point LnD = onLine(from: H#end, distance: 3)", ["(7, 0)", "7", "0"]],
      ["intersection", "point Meet = intersection(line1: H, line2: V)", ["(4, 0)", "4", "0"]]
    ] as const;
    const body = ["point A = coordinate(x: 0, y: 0)", "point B = coordinate(x: 10, y: 0)",
      "line H = segment(start: A, end: B)", "line V = segment(start: (4,-5), end: (4,5))",
      ...cases.map(row => row[1]), "point Bad = intersection(line1: H, line2: H)"];
    const lines = ["nui 1", ...(grouped ? ["namespace 前 {", ...body.map(row => "  " + row), "}"] : body), "// offset("];
    const { fixture, run, request, pickers } = setup(lines.join("\r\n"), language, true);
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    request.mockImplementation(input => rust.evaluateInput(input));
    const captions = [language === "ja" ? "座標" : "Coordinates", "x", "y"];
    const close = language === "ja" ? "閉じる" : "Close";
    const select = (line: number, text: string, delta = 0) => {
      fixture.editor.selection.active = { line, character: lines[line]!.indexOf(text) + delta };
    };
    try {
      expect(request).not.toHaveBeenCalled();
      let copies = 0;
      let requests = 0;
      for (const [callee, declaration, rows] of cases) {
        const line = lines.findIndex(row => row.trim() === declaration);
        for (const [index, value] of rows.entries()) {
          select(line, callee + "(", [0, 1, callee.length][index]!);
          await run();
          expect(request).toHaveBeenCalledTimes(++requests);
          expect(request.mock.calls.at(-1)?.[0].inspectionSelector).toBeUndefined();
          const picker = pickers.at(-1)!;
          expect(picker.items.map(item => [item.label, item.description])).toEqual(
            rows.map((text, i) => [text, "= " + captions[i]]));
          picker.select(index);
          picker.accept();
          expect(mocks.clipboard).toHaveBeenCalledTimes(++copies);
          expect(mocks.clipboard).toHaveBeenLastCalledWith(value);
        }
      }
      select(lines.length - 1, "offset(");
      await run();
      expect(request).toHaveBeenCalledTimes(requests);
      expect(pickers.at(-1)?.items.map(item => item.label)).toEqual([close]);
      select(lines.findIndex(row => row.includes("point Bad")), "intersection(");
      await run();
      expect(request).toHaveBeenCalledTimes(++requests);
      expect(pickers.at(-1)?.items.map(item => item.label)).toEqual([close]);
      select(lines.findIndex(row => row.includes("point Off")), "offset(");
      request.mockRejectedValueOnce(new Error("native evaluation unavailable"));
      await run();
      expect(request).toHaveBeenCalledTimes(++requests);
      expect(pickers.at(-1)?.items.map(item => item.label)).toEqual([close]);
      await run();
      expect(request).toHaveBeenCalledTimes(++requests);
      const canceled = pickers.at(-1)!;
      canceled.select(0);
      canceled.esc();
      canceled.accept();
      await run();
      expect(request).toHaveBeenCalledTimes(++requests);
      const stale = pickers.at(-1)!;
      stale.select(1);
      fixture.generation++;
      stale.accept();
      expect(mocks.clipboard).toHaveBeenCalledTimes(copies);
    } finally { await rust.dispose(); }
  });

it("#2154 shows one record-field row and copies only its value on the registered Source command", async () => {
  const lines = ["nui 1", "record Config(amount: number, flag: boolean, label: string, fallback: number = 99)",
    'const cfg: Config = Config(amount: 12, flag: false, label: "")', "const direct: number = cfg.amount",
    "const compound: number = cfg.amount + 1", "const flag: boolean = cfg.flag", "const text: string = cfg.label",
    "const fallbackRead: number = cfg.fallback"];
  const { fixture, run, request, pickers } = setup(lines.join("\r\n"), "en", true);
  for (const [line, token, expression, value] of [
    [3, "amount", "cfg.amount", "12"], [4, "amount", "cfg.amount", "12"],
    [4, "+", "cfg.amount + 1", "13"], [4, "1", "1", "1"],
    [5, "flag", "cfg.flag", "false"], [6, "label", "cfg.label", ""], [7, "fallback", "cfg.fallback", "99"]
  ] as const) {
    fixture.editor.selection.active = { line, character: lines[line]!.lastIndexOf(token) };
    await run();
    const picker = pickers.at(-1)!;
    expect(picker.items).toEqual([{ label: value === "" ? '""' : value, description: "= " + expression, copy: value }]);
    picker.select(0);
    picker.accept();
    expect(mocks.clipboard).toHaveBeenLastCalledWith(value);
  }
  for (const [line, token] of [[3, "cfg"], [7, "cfg"]] as const) {
    fixture.editor.selection.active = { line, character: lines[line]!.indexOf(token) };
    await run();
  }
  expect(request).toHaveBeenCalledTimes(7);
  fixture.editor.selection.active = { line: 3, character: lines[3]!.indexOf("amount") };
  await run();
  pickers.at(-1)!.esc();
  expect(mocks.clipboard).toHaveBeenCalledTimes(7);
  await run();
  const stale = pickers.at(-1)!;
  stale.select(0);
  fixture.doc.version += 1;
  stale.accept();
  expect(mocks.clipboard).toHaveBeenCalledTimes(7);
});

it("#2170 P1 displays and copies only the canonical definition-site slot through the registered native Source command", async () => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("Missing immutable Rust stdio binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  const lines = ["nui 1", "record Config(amount: number = 5 + 7) {",
    "  const doubled: number = self.amount * 2", "}", "const Actual: Config = Config()", "const Alias: Config = Actual"];
  try {
    const { fixture, run, request, pickers } = setup(lines.join("\r\n"), "en", true, true, true);
    request.mockImplementation(input => rust.evaluateInput(input));
    for (const [line, token, expression, value] of [
      [1, "+", "5 + 7", "12"], [1, "5", "5", "5"], [1, "7", "7", "7"],
      [2, "*", "self.amount * 2", "24"], [2, "amount", "self.amount", "12"], [2, "2", "2", "2"]
    ] as const) {
      fixture.editor.selection.active = {line,character:lines[line]!.lastIndexOf(token)};
      await run();
      const picker=pickers.at(-1)!;
      expect(picker.items.map(item=>[item.label,item.description])).toEqual([[value,"= "+expression]]);
      picker.select(0);
      picker.accept();
      expect(mocks.clipboard).toHaveBeenLastCalledWith(value);
    }
    expect(request).toHaveBeenCalledTimes(6);
    expect(mocks.clipboard).toHaveBeenCalledTimes(6);
    fixture.editor.selection.active={line:1,character:lines[1]!.indexOf("Config")};
    await run();
    expect(request).toHaveBeenCalledTimes(6);
    const ambiguous=setup([...lines,"const Equal: Config = Config()"].join("\n"),"en",true,true,true);
    ambiguous.request.mockImplementation(input=>rust.evaluateInput(input));
    ambiguous.fixture.editor.selection.active={line:1,character:lines[1]!.indexOf("+")};
    await ambiguous.run();
    expect(ambiguous.request).not.toHaveBeenCalled();
    expect(ambiguous.pickers.at(-1)?.items.map(item=>item.label)).toEqual(["Close"]);
  } finally { await rust.dispose(); }
});

it("#2152 shows and copies only the invoked legacy reduction through the registered real Rust command", async () => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("Missing immutable Rust stdio binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  const lines = [
    "nui 1", "// 縫い代🧵",
    "point P = coordinate(x: 2 + 3 + 4, y: 4 + 3 + 2)",
    "line L = segment(start: (2 + 3 + 4, 0), end: (4 + 3 + 2, 10))",
    "line Q = polyline(points: [(2 + 3 + 4, 9), (4 + 3 + 2, 9), (12, 10 + 6)])",
    "point Terms = coordinate(x: 8 + 6 * 4 / 2, y: 0)",
    "curve C = bezier(start: (0, 0), end: (20, 5), startAngle: 25, startLength: 12, endAngle: 145, endLength: 8, " +
      "intermediates: [knot(point: (2 + 3 + 4, 1 + 1), angle: 10 + 17 + 3, incoming: 2 + 2, outgoing: 1 + 4), " +
      "knot(point: (1 + 6 + 2, 1 + 1), angle: 10 + 17 + 3, incoming: 2 + 2, outgoing: 1 + 4)])",
    "point Signs = coordinate(x: -(2 + 3), y: + (2 + 3))"
  ];
  try {
    const { fixture, run, request, pickers } = setup(lines.join("\r\n"), "en", true, true, true);
    request.mockImplementation(input => rust.evaluateInput(input));
    for (const [line, operand, slot, excerpt, value] of [
      [2, "2 + 3 + 4", "x", "2 + 3", "5"],
      [2, "4 + 3 + 2", "y", "4 + 3", "7"],
      [3, "4 + 3 + 2", "endPoint:x", "4 + 3", "7"],
      [4, "4 + 3 + 2", "points:1:x", "4 + 3", "7"],
      [5, "*", "x", "6 * 4", "24"], [5, "/", "x", "6 * 4 / 2", "12"],
      [6, "1 + 6 + 2", /:point:x$/, "1 + 6", "7"],
      [6, "10 + 17 + 3", /:handleAngleDeg$/, "10 + 17", "27"],
      [7, "-(2 + 3)", "x", "-(2 + 3)", "-5"], [7, "+ (2 + 3)", "y", "+ (2 + 3)", "5"]
    ] as const) {
      fixture.editor.selection.active = { line, character: lines[line]!.indexOf(operand) + (operand === "*" || operand === "/" || operand.startsWith("-") ? 0 : operand.indexOf("+")) };
      await run();
      expect(request.mock.lastCall?.[0].inspectionSelector).toMatchObject({
        ownerKind: "drawableLegacyNumeric", parameterKey: typeof slot === "string" ? slot : expect.stringMatching(slot)
      });
      const picker = pickers.at(-1)!;
      expect(picker.items).toEqual([{ label: value, description: "= " + excerpt, copy: value }]);
      picker.select(0);
      picker.accept();
      expect(mocks.clipboard).toHaveBeenLastCalledWith(value);
    }
    expect(request).toHaveBeenCalledTimes(10);
    expect(mocks.clipboard).toHaveBeenCalledTimes(10);
    await run();
    const stale = pickers.at(-1)!;
    stale.select(0);
    fixture.doc.version += 1;
    stale.accept();
    expect(request).toHaveBeenCalledTimes(11);
    expect(mocks.clipboard).toHaveBeenCalledTimes(10);
  } finally {
    await rust.dispose();
  }
});

it("#2152 reuses one real Rust attempt for each provable singleton and copies the retired row", async () => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("Missing immutable Rust stdio binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  const lines = [
    "nui 1", "// 縫い代🧵",
    "point A = coordinate(x: 0, y: 0)", "point B = coordinate(x: 0, y: 3)",
    "const offset: number = -12", "for i in range(min: 0, max: 1, step: 2) {",
    "  point P = coordinate(x: distance(A, B) + offset + i, y: i - offset)",
    "  point Q = coordinate(x: distance(A, B) + offset + i, y: i - offset)",
    "}"
  ];
  try {
    const { fixture, run, request, pickers } = setup(lines.join("\r\n"), "en", true, true, true);
    request.mockImplementation(input => rust.evaluateInput(input));
    const owners = new Set<string>();
    for (const [line, token, expression, expected] of [
      [6, "+ offset", "distance(A, B) + offset", "-9"],
      [7, "+ i", "distance(A, B) + offset + i", "-9"]
    ] as const) {
      fixture.editor.selection.active = { line, character: lines[line]!.indexOf(token) };
      await run();
      const requestSelector = request.mock.lastCall?.[0].inspectionSelector;
      if (requestSelector?.mode !== "generatedLegacyRange") throw new Error("expected exactly the generated request");
      owners.add(requestSelector.selector.templateElementId);
      const picker = pickers.at(-1)!;
      expect(picker.items).toEqual([{ label: expected, description: "= " + expression, copy: expected }]);
      picker.select(0);
      picker.accept();
      expect(mocks.clipboard).toHaveBeenLastCalledWith(expected);
    }
    expect(owners.size).toBe(2);
    expect(request).toHaveBeenCalledTimes(2);
    expect(mocks.clipboard).toHaveBeenCalledTimes(2);

    fixture.editor.selection.active = { line: 7, character: lines[7]!.indexOf("+ i") };
    request.mockImplementationOnce(async input => {
      const actual = await rust.evaluateInput(input);
      const result = actual.generatedLegacyRangeInspectionResult;
      if (!result) throw new Error("missing real generated Rust result");
      return { ...actual, generatedLegacyRangeInspectionResult: {
        ...result, selector: { ...result.selector, templateElementId: [...owners][0]! }
      } };
    });
    await run();
    expect(pickers.at(-1)!.items).toEqual([{ label: "Close", detail: expect.stringMatching(/no current evaluated value/i) }]);
    expect(request).toHaveBeenCalledTimes(3);
    expect(mocks.clipboard).toHaveBeenCalledTimes(2);

    for (const bounds of ["min: 0, max: 1, step: 1", "min: 1, max: 0, step: 2", "min: 0, max: offset + 12, step: 1"]) {
      const ambiguousLines = lines.map(line => line.replace("min: 0, max: 1, step: 2", bounds));
      const ambiguous = setup(ambiguousLines.join("\r\n"), "en", true, true, true);
      ambiguous.fixture.editor.selection.active = { line: 6, character: lines[6]!.indexOf("+ offset") };
      await ambiguous.run();
      expect(ambiguous.request).not.toHaveBeenCalled();
      const refusal = ambiguous.pickers.at(-1)!;
      expect(refusal.items).toEqual([{ label: "Close", detail: expect.any(String) }]);
      refusal.accept();
      expect(mocks.clipboard).toHaveBeenCalledTimes(2);
    }

    request.mockImplementationOnce(async input => {
      const actual = await rust.evaluateInput(input);
      const result = actual.generatedLegacyRangeInspectionResult;
      if (!result) throw new Error("missing real generated Rust result");
      return { ...actual, generatedLegacyRangeInspectionResult: { ...result, status: "truncated" as const } };
    });
    await run();
    expect(pickers.at(-1)!.items).toEqual([{ label: "Close", detail: expect.stringMatching(/no current evaluated value/i) }]);
    expect(mocks.clipboard).toHaveBeenCalledTimes(2);

    const failed = setup(lines.map(line => line.replace("y: i - offset", "y: 1 / 0")).join("\r\n"), "en", true, true, true);
    failed.request.mockImplementation(input => rust.evaluateInput(input));
    failed.fixture.editor.selection.active = { line: 6, character: lines[6]!.indexOf("+ offset") };
    await failed.run();
    expect(failed.request).toHaveBeenCalledOnce();
    expect(failed.pickers.at(-1)!.items).toEqual([{ label: "Close", detail: expect.stringMatching(/no current evaluated value/i) }]);
    expect(mocks.clipboard).toHaveBeenCalledTimes(2);
  } finally {
    await rust.dispose();
  }
});

it("#2152 displays one real ordered generated operator only for a scheduler-owned range", async () => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("Missing immutable Rust stdio binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  const point = "  point P = coordinate(x: offset + i + 4, y: 0)";
  const others = ["nui 1", "const offset: number = -12",
    "for j in range(min: 0, max: 0, step: 1) carry unrelated: number = 0 {",
    "  next unrelated = unrelated + 1", "}", "for i in range(min: 0, max: 1, step: 2) {"];
  try {
    const { fixture, run, request, pickers } = setup([...others, "  const localWitness: number = i", point, "}"].join("\n"),
      "en", true, true, true);
    request.mockImplementation(input => rust.evaluateInput(input));
    fixture.editor.selection.active = { line: 7, character: point.indexOf("+") };
    await run();
    expect(request).toHaveBeenCalledOnce();
    expect(request.mock.lastCall?.[0].inspectionSelector).toMatchObject({
      mode: "generatedLegacyRange", selector: { executionMode: "ordered" }
    });
    const picker = pickers.at(-1)!;
    expect(picker.items).toEqual([
      { label: "-12", description: "= offset + i", copy: "-12" }
    ]);
    picker.select(0);
    picker.accept();
    expect(mocks.clipboard).toHaveBeenCalledExactlyOnceWith("-12");

    for (const [name, column, expected] of [
      ["offset", point.indexOf("offset"), "-12"],
      ["i", point.indexOf("+ i") + 2, "0"]
    ] as const) {
      request.mockClear();
      fixture.editor.selection.active = { line: 7, character: column };
      await run();
      expect(request).toHaveBeenCalledOnce();
      const sent = request.mock.lastCall?.[0].inspectionSelector;
      expect(sent).toMatchObject({ mode: "generatedLegacyRange", selector: {
        executionMode: "ordered", referenceBindingId: expect.any(String), referenceSpan: expect.any(Object)
      } });
      if (sent?.mode !== "generatedLegacyRange") throw Error("expected one generated request");
      expect(sent.selector).not.toHaveProperty("operatorSpan");
      const rawPicker = pickers.at(-1)!;
      expect(rawPicker.items).toEqual([{ label: expected, description: "= " + name, copy: expected }]);
      rawPicker.select(0);
      rawPicker.accept();
      expect(mocks.clipboard).toHaveBeenLastCalledWith(expected);
    }

    request.mockClear();
    request.mockRejectedValueOnce(new Error("native request failed"));
    fixture.editor.selection.active = { line: 7, character: point.indexOf("offset") };
    await run();
    expect(request).toHaveBeenCalledOnce();
    expect(pickers.at(-1)!.items).toEqual([{ label: "Close", detail: expect.stringMatching(/no current evaluated value/i) }]);

    const unsupported = setup([...others, point, "}"].join("\n"), "en", true, true, true);
    unsupported.fixture.editor.selection.active = { line: 6, character: point.indexOf("+") };
    await unsupported.run();
    expect(unsupported.request).not.toHaveBeenCalled();
    expect(unsupported.pickers.at(-1)!.items).toEqual([{ label: "Close", detail: expect.any(String) }]);
  } finally {
    await rust.dispose();
  }
});

it("#2168 shows the reached record read through the registered command and real Rust, not its producer expression", async () => {
  const lines = ["nui 1", "record Size(value: number)", "record Pair(size: Size)",
    'record Config(amount: number = 12, label: string = "") {', "  const doubled: number = self.amount * 2", "}",
    "const nested: Pair = Pair(size: Size(value: 40 + 2))", "const forwarded: Pair = nested",
    "const source: Config = Config()", "const alias: Config = source",
    "const dimensional: number = forwarded.size.value",
    "const doubled: number = alias.doubled", "const empty: string = alias.label",
    "const zero: Config = Config(amount: 0)", "const zeroAlias: Config = zero",
    "const zeroRead: number = zeroAlias.amount"];
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("Missing immutable Rust stdio binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    const { fixture, run, request, pickers } = setup(lines.join("\r\n"), "en", true, true, true);
    request.mockImplementation(input => rust.evaluateInput(input));
    for (const [line, token, expression, value] of [
      [10, "value", "forwarded.size.value", "42"], [11, "doubled", "alias.doubled", "24"],
      [12, "label", "alias.label", ""], [15, "amount", "zeroAlias.amount", "0"]
    ] as const) {
      fixture.editor.selection.active = { line, character: lines[line]!.lastIndexOf(token) };
      await run();
      const picker = pickers.at(-1)!;
      expect(picker.items).toEqual([{ label: value === "" ? '""' : value, description: "= " + expression, copy: value }]);
      picker.select(0);
      picker.accept();
      expect(mocks.clipboard).toHaveBeenLastCalledWith(value);
    }
    expect(request).toHaveBeenCalledTimes(4);
    fixture.editor.selection.active = { line: 10, character: lines[10]!.indexOf(".size.") + 2 };
    await run();
    expect(request).toHaveBeenCalledTimes(4);
    fixture.editor.selection.active = { line: 10, character: lines[10]!.lastIndexOf("value") };
    await run();
    const stale = pickers.at(-1)!;
    stale.select(0);
    fixture.doc.version += 1;
    stale.accept();
    expect(mocks.clipboard).toHaveBeenCalledTimes(4);
  } finally {
    await rust.dispose();
  }
});

describe("#2159 real registered generated and escaped-carry Source commands", () => {
  const generated = ["nui 1", "point Anchor = coordinate(x: 0, y: 0)",
    "const seeds: point[] = [(1, 2), (3, 4)]",
    "const mapped: point[] = for item in seeds { coordinate(x: item#x + 10, y: item#y) }",
    "for i in range(min: 0, max: 1, step: 1) {", "  line H = segment(start: (0, 0), end: (10 + 20 * i, 0))",
    "  point G = coordinate(x: i * 20, y: 0)", "}", "const forceOrder: number = seeds.length"];
  const carry = ["nui 1", "line Axis = segment(start: (30, 30), end: (40, 30))",
    "curve Curve25 = bezier(start: (0, 0), end: (20, 5), startAngle: 25, startLength: 12, endAngle: 145, endLength: 8)",
    "curve Curve40 = bezier(start: (0, 0), end: (20, 5), startAngle: 40, startLength: 12, endAngle: 145, endLength: 8)",
    "const ticks: number[] = [1]", "for i in ticks carry Edge: path = Curve25 {", "  next Edge = Curve40", "}"];
  it.each([
    ["property", generated, "H[0 * mapped[1]#x + 1]#length", "length", "H[0 * mapped[1]#x + 1]#length (Geometry length)", "30mm", "30"],
    ["property index", generated, "H[0 * mapped[1]#x + 1]#length", "+ 1", "0 * mapped[1]#x + 1", "1", "1"],
    ["builtin", generated, "distance(G[0 + 1], Anchor) + mapped[1]#x", "distance", "distance(G[0 + 1], Anchor)", "20", "20"],
    ["builtin index", generated, "distance(G[0 + 1], Anchor) + mapped[1]#x", "+ 1", "0 + 1", "1", "1"],
    ["nested builtin index", generated, "distance(G[0 * distance(Anchor, Anchor) + 1], Anchor)", "distance", "distance(G[0 * distance(Anchor, Anchor) + 1], Anchor)", "20", "20"],
    ["nested mapped index", generated, "distance(G[0 * mapped[1]#x + 1], Anchor)", "distance", "distance(G[0 * mapped[1]#x + 1], Anchor)", "20", "20"],
    ["carry", carry, "lineAngle(Edge#start, Axis#start)", "lineAngle", "lineAngle(Edge#start, Axis#start)", "40", "40"],
    ["carry property", carry, "Edge#startAngleDeg", "startAngleDeg", "Edge#startAngleDeg", "40", "40"],
  ] as const)("keeps exact value, explanation and copy on the native %s route", async (_lane, lines, expression, token, shown, label, value) => {
    const declaration = `const selected: number = ${expression}`;
    const { fixture, run, request, pickers } = setup([...lines, declaration].join("\n"), "en", true, true, true);
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    try {
      request.mockImplementation(input => rust.evaluateInput(input));
      fixture.editor.selection.active = { line: lines.length, character: declaration.indexOf(token) };
      await run();
      expect(pickers[0]?.items).toEqual([{ label, description: "= " + shown, copy: value }]);
      expect(request).toHaveBeenCalledOnce();
      pickers[0]!.select(0);
      pickers[0]!.accept();
      expect(mocks.clipboard).toHaveBeenCalledExactlyOnceWith(value);
      await run();
      const stale = pickers.at(-1)!;
      stale.select(0);
      fixture.doc.version += 1;
      stale.accept();
      expect(mocks.clipboard).toHaveBeenCalledTimes(1);
    } finally { await rust.dispose(); }
  });

  it("does not evaluate or copy a genuinely nonnumeric ordinal", async () => {
    const declaration = "const invalid: number = distance(G[false], Anchor)";
    const { fixture, run, request, pickers } = setup([...generated, declaration].join("\n"), "en", true);
    fixture.editor.selection.active = { line: generated.length, character: declaration.indexOf("distance") };
    await run();
    expect(request).not.toHaveBeenCalled();
    expect(pickers[0]?.items).toEqual([expect.objectContaining({ label: "Close" })]);
    pickers[0]?.select(0);
    pickers[0]?.accept();
    expect(mocks.clipboard).not.toHaveBeenCalled();
  });
});

describe.each(["root", "D1 local Module", "D4 generated Module"])("#2468 actual Source picker lifecycle for %s ranges", lane => {
  const module = lane !== "root";
  const generated = lane === "D4 generated Module";
  const loop = ["for i in range(min: 0, max: " + (generated ? 14 : 44) + ", step: 1) {",
    "  const v: number = i * 0 + 12", "  point P = coordinate(x: v, y: 0)", "}"];
  const source = ["nui 1", ...(module ? ["module Mark() {", ...loop.map(line => `  ${line}`),
    "}", ...(generated ? [
      "for j in range(min: 0, max: 2, step: 1) {", "  instance One = Mark()", "}"
    ] : ["instance One = Mark()"])] : loop)].join("\n");
  const occurrenceDetail = (index: number) => {
    if (!generated) return "Iteration " + (index + 1) + " (" + index + ")";
    const outer = Math.floor(index / 15);
    const inner = index % 15;
    return "Iteration " + (outer + 1) + " / " + (inner + 1) + " (" + outer + " / " + inner + ")";
  };
  const constCaret = module ? { line: 3, character: 10 } : { line: 2, character: 8 };

  it("opens 20 duplicate occurrences, appends pages without re-evaluating, and copies only the raw selected value", async () => {
    const { fixture, request, run, pickers } = setup(source, "en", true, true, true);
    fixture.editor.selection.active = constCaret;
    await run();
    const picker = pickers[0]!;
    expect(picker.items).toHaveLength(21);
    expect(picker.items[0]).toMatchObject({ label: "12", description: "= i * 0 + 12", detail: occurrenceDetail(0) });
    expect(picker.items[19]).toMatchObject({ label: "12", detail: occurrenceDetail(19) });
    expect(picker.items[20]).toEqual({ label: "More…", alwaysShow: true });
    picker.select(20);
    picker.accept();
    expect(pickers).toHaveLength(1);
    expect(picker.items).toHaveLength(41);
    expect(picker.activeItems[0]).toMatchObject({ label: "12", detail: occurrenceDetail(20) });
    expect(mocks.clipboard).not.toHaveBeenCalled();
    picker.select(40);
    picker.accept();
    expect(picker.items).toHaveLength(45);
    expect(picker.activeItems[0]).toMatchObject({ label: "12", detail: occurrenceDetail(40) });
    expect(request).toHaveBeenCalledOnce();
    picker.select(44);
    picker.accept();
    expect(mocks.clipboard).toHaveBeenCalledExactlyOnceWith("12");
    expect(picker.dispose).toHaveBeenCalledOnce();
  });

  it.each((["stale", "escape", "new invocation", "forged echo", "forged terminal"] as const)
    .filter(scenario => module || scenario !== "forged terminal"))(
    "never copies a dismissed or invalid occurrence (%s)", async scenario => {
    const { fixture, request, run, pickers, payload } = setup(source, "en", true, true, true);
    fixture.editor.selection.active = module ? constCaret : { line: 1, character: 4 };
    if (scenario === "forged echo" || scenario === "forged terminal") request.mockImplementation(async input => {
      const output = payload(input);
      if (!output.localLoopInspectionResult) throw new Error("missing inspection result");
      return { ...output, localLoopInspectionResult: {
        ...output.localLoopInspectionResult,
        ...(scenario === "forged terminal" ? {
          rows: output.localLoopInspectionResult.rows.map(row => ({ ...row, route: "generic", terminal: "retired" }))
        } : { selector: { ...output.localLoopInspectionResult.selector,
          ...(generated ? { ancestor: { ownerId: "other-outer" } } :
            module ? { moduleInstanceId: "other-instance" } : { requiresExecutionOrdering: true }) } })
      } };
    });
    await run();
    const first = pickers[0]!;
    if (scenario === "stale") {
      fixture.generation++;
      first.select(20);
    } else if (scenario === "escape") first.esc();
    else if (scenario === "new invocation") await run();
    else expect(first.items[0]?.label).toBe("Close");
    first.select(scenario === "stale" ? 20 : 0);
    first.accept();
    expect(mocks.clipboard).not.toHaveBeenCalled();
    expect(request).toHaveBeenCalledTimes(scenario === "new invocation" ? 2 : 1);
    expect(first.dispose).toHaveBeenCalledOnce();
  });
});

it.each([
  ["optional", "const entries: number?[] = [1, none, 2]", "(item ?? 0) + 10"],
  ["choice", "const entries: choice(left, right)[] = [@left, @right]", "if (item == @left) { 11 } else { 12 }"],
] as const)("#2468 does not inspect or copy the nonprimitive %s header binder", async (_lane, declaration, read) => {
  const lines = ["nui 1", declaration, "for item in entries {",
    `  const selected: number = ${read}`, "  point Result = coordinate(x: selected, y: 0)", "}"];
  const { fixture, run, pickers, request } = setup(lines.join("\n"), "en", true);
  fixture.editor.selection.active = { line: 2, character: lines[2]!.indexOf("item") + 1 };
  await run();
  expect(request).not.toHaveBeenCalled();
  expect(pickers[0]?.items).toEqual([expect.objectContaining({ label: "Close" })]);
  pickers[0]!.select(0);
  pickers[0]!.accept();
  expect(mocks.clipboard).not.toHaveBeenCalled();
});

it.each([
  ["optional", "const entries: number?[] = [1, none, 2]", "(item ?? 0) + 10",
    ["11", "10", "12"], ["1", "none", "2"]],
  ["choice", "const entries: choice(left, right)[] = [@left, @right]", "if (item == @left) { 11 } else { 12 }",
    ["11", "12"], ["@left", "@right"]],
] as const)("#2468 presents the actual typed %s members on the registered command", async (_lane, collection, expression, values, members) => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    const declaration = `  const selected: number = ${expression}`;
    const { fixture, run, request, pickers } = setup([
      "nui 1", collection, "for item in entries {", declaration, "  point Result = coordinate(x: selected, y: 0)", "}"
    ].join("\n"), "en", true, true, true);
    request.mockImplementation(input => rust.evaluateInput(input));
    fixture.editor.selection.active = { line: 3, character: declaration.indexOf("selected") };
    await run();
    const picker = pickers[0]!;
    expect(picker.items).toMatchObject(values.map((label, index) => ({
      label, description: `= ${expression}`, detail: `Iteration ${index + 1} (${members[index]})`
    })));
    expect(mocks.clipboard).not.toHaveBeenCalled();
    picker.select(1);
    picker.accept();
    expect(mocks.clipboard).toHaveBeenCalledExactlyOnceWith(values[1]);
    expect(request).toHaveBeenCalledOnce();
  } finally { await rust.dispose(); }
});

it.each([
  ["nested optional collection", ["nui 1", "const entries: number?[] = [2, none, 3]", "for i in range(min: 0, max: 1, step: 1) {",
    "  for k in entries {", "    const selected: number = i * 10 + (k ?? 0) + 12",
    "    point P = coordinate(x: selected, y: 0)", "  }", "}"]],
  ["unapproved nested boolean collection", ["nui 1", "const entries: boolean[] = [false, true]",
    "for i in range(min: 0, max: 1, step: 1) {", "  for k in entries {",
    "    const selected: number = if (k) { 1 } else { 0 }",
    "    point P = coordinate(x: selected, y: i)", "  }", "}"]],
  ["combined nested collection and Group/if", ["nui 1", "const entries: number[] = [2, 3]",
    "for i in range(min: 0, max: 1, step: 1) {", "  for k in entries {", "    namespace W {", "      if (k > 2) {",
    "        const selected: number = i + k + 12", "        point P = coordinate(x: selected, y: 0)",
    "      }", "    }", "  }", "}"]],
  ["multiple Group wrappers", ["nui 1", "for i in range(min: 0, max: 1, step: 1) {",
    "  namespace Outer {", "    namespace Inner {", "      if (i > 0) {",
    "        const selected: number = i + 12", "        point P = coordinate(x: selected, y: 0)", "      }", "    }", "  }", "}"]],
  ["multiple generated root parents", ["nui 1", "module Mark() {", "  for i in range(min: 0, max: 1, step: 1) {",
    "    const selected: number = i + 12", "    point P = coordinate(x: selected, y: 0)", "  }", "}",
     "instance One = Mark()", "for j in range(min: 0, max: 1, step: 1) {", "  instance Two = Mark()", "}",
    "for k in range(min: 0, max: 1, step: 1) {", "  instance Three = Mark()", "}"]],
] as const)("#2468 resolves pure namespace wrappers and refuses unproven %s frames", async (_lane, lines) => {
  const { fixture, run, pickers, request } = setup(lines.join("\n"), "en", true,_lane==="multiple Group wrappers",_lane==="multiple Group wrappers");
  const line = lines.findIndex(text => text.includes("const selected"));
  fixture.editor.selection.active = { line, character: lines[line]!.indexOf("selected") + 2 };
  await run();
  if(_lane==="multiple Group wrappers"){
    expect(request).toHaveBeenCalledOnce();
    expect(pickers[0]?.items).toMatchObject([{label:"13",description:"= i + 12",detail:"Iteration 2 (1)"},{label:"Some iterations did not reach this expression.",alwaysShow:true}]);
    expect(mocks.clipboard).not.toHaveBeenCalled();
    return;
  }
  expect(request).not.toHaveBeenCalled();
  expect(pickers[0]?.items).toEqual([expect.objectContaining({ label: "Close" })]);
  pickers[0]!.select(0);
  pickers[0]!.accept();
  expect(mocks.clipboard).not.toHaveBeenCalled();
});

it.each([
  ["direct collection condition", ["const entries: number[] = [2, 3]", "for k in entries {"], ["}"]],
  ["nested numeric range condition", ["for i in range(min: 0, max: 1, step: 1) {",
    "  for k in range(min: 2, max: 3, step: 1) {"], ["  }", "}"]],
] as const)("#2468 C3c does not widen admission to a %s", async (_lane, prefix, suffix) => {
  const condition = "    if (k > 2 && k < 4) {";
  const { fixture, run, request, pickers } = setup(
    ["nui 1", ...prefix, condition, "      point P = coordinate(x: k, y: 0)", "    }", ...suffix].join("\n"), "en", true,
  );
  fixture.editor.selection.active = { line: prefix.length + 1, character: condition.indexOf("&&") };
  await run();
  expect(request).not.toHaveBeenCalled();
  expect(pickers[0]?.items).toEqual([expect.objectContaining({ label: "Close" })]);
  pickers[0]?.select(0);
  pickers[0]?.accept();
  expect(mocks.clipboard).not.toHaveBeenCalled();
});

it.each(["&&", "<"] as const)("#2468 C3c presents the actual nested condition on the registered command (%s)", async token => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    const condition = "    if (k > 2 && k < 4) {";
    const { fixture, run, request, pickers } = setup([
      "nui 1", "const entries: number[] = [2, 3]", "for i in range(min: 0, max: 1, step: 1) {",
      "  for k in entries {", condition, "      point P = coordinate(x: k, y: i)", "    }", "  }", "}",
    ].join("\n"), "en", true, true, true);
    request.mockImplementation(input => rust.evaluateInput(input));
    fixture.editor.selection.active = { line: 4, character: condition.indexOf(token) };
    await run();
    const picker = pickers[0]!;
    if (token === "&&") {
      expect(picker.items).toMatchObject([
        { label: "false", detail: "Iteration 1 / 1 (0 / 2)", description: "= k > 2 && k < 4" },
        { label: "true", detail: "Iteration 1 / 2 (0 / 3)" },
        { label: "false", detail: "Iteration 2 / 1 (1 / 2)" },
        { label: "true", detail: "Iteration 2 / 2 (1 / 3)" },
      ]);
    } else {
      expect(picker.items).toMatchObject([
        { label: "true", detail: "Iteration 1 / 2 (0 / 3)", description: "= k < 4" },
        { label: "true", detail: "Iteration 2 / 2 (1 / 3)" },
        { label: "Some iterations did not reach this expression.", alwaysShow: true },
      ]);
      picker.select(2);
      picker.accept();
      expect(mocks.clipboard).not.toHaveBeenCalled();
    }
    expect(request).toHaveBeenCalledOnce();
    picker.select(0);
    picker.accept();
    expect(mocks.clipboard).toHaveBeenCalledExactlyOnceWith(token === "&&" ? "false" : "true");
  } finally { await rust.dispose(); }
});

it("#2468 C3a does not admit the unreviewed nested collection header binder", async () => {
  const { fixture, run, request, pickers } = setup([
    "nui 1", "const entries: number[] = [2, 3]", "for i in range(min: 0, max: 1, step: 1) {",
    "  for k in entries {", "    point P = coordinate(x: k, y: i)", "  }", "}",
  ].join("\n"), "en", true);
  fixture.editor.selection.active = { line: 3, character: 6 };
  await run();
  expect(request).not.toHaveBeenCalled();
  expect(pickers[0]?.items).toEqual([expect.objectContaining({ label: "Close" })]);
  pickers[0]?.select(0);
  pickers[0]?.accept();
  expect(mocks.clipboard).not.toHaveBeenCalled();
});

it("#2468 C3a displays numeric members and distinct nested ordinals on the native command", async () => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    const declaration = "    const selected: number = i * 10 + k + 12";
    const { fixture, run, request, pickers } = setup([
      "nui 1", "const entries: number[] = [2, 3]", "for i in range(min: 0, max: 1, step: 1) {",
      "  for k in entries {", declaration, "    point P = coordinate(x: selected, y: 0)", "  }", "}",
    ].join("\n"), "en", true, true, true);
    request.mockImplementation(input => rust.evaluateInput(input));
    fixture.editor.selection.active = { line: 4, character: declaration.indexOf("selected") };
    await run();
    const picker = pickers[0]!;
    expect(picker.items).toMatchObject([
      { label: "14", detail: "Iteration 1 / 1 (0 / 2)", description: "= i * 10 + k + 12" },
      { label: "15", detail: "Iteration 1 / 2 (0 / 3)" },
      { label: "24", detail: "Iteration 2 / 1 (1 / 2)" },
      { label: "25", detail: "Iteration 2 / 2 (1 / 3)" },
    ]);
    expect(request).toHaveBeenCalledOnce();
    picker.select(2);
    picker.accept();
    expect(mocks.clipboard).toHaveBeenCalledExactlyOnceWith("24");
  } finally { await rust.dispose(); }
});

it.each(["name", "expression"] as const)("#2468 C3b shows the reached Group/if %s on the registered command", async target => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    const declaration = "      const selected: number = i + 12";
    const { fixture, run, request, pickers } = setup([
      "nui 1", "for i in range(min: 0, max: 1, step: 1) {", "  namespace W {",
      "    if (i > 0) {", declaration, "      point P = coordinate(x: selected, y: 0)", "    }", "  }", "}",
    ].join("\n"), "en", true, true, true);
    request.mockImplementation(input => rust.evaluateInput(input));
    fixture.editor.selection.active = { line: 4, character: declaration.indexOf(target === "name" ? "selected" : "+") };
    await run();
    const picker = pickers[0]!;
    expect(picker.items).toMatchObject([
      { label: "13", description: "= i + 12", detail: "Iteration 2 (1)" },
      { label: "Some iterations did not reach this expression.", alwaysShow: true },
    ]);
    picker.select(1);
    picker.accept();
    expect(mocks.clipboard).not.toHaveBeenCalled();
    expect(request).toHaveBeenCalledOnce();
    picker.select(0);
    picker.accept();
    expect(mocks.clipboard).toHaveBeenCalledExactlyOnceWith("13");
  } finally { await rust.dispose(); }
});

it("#2468 evaluates a native registered picker request exactly once through real Rust stdio", async () => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    const { fixture, run, request, pickers } = setup([
      "nui 1", "for i in range(min: 0, max: 40, step: 1) {",
      "  const v: number = i * 0 + 12", "  point P = coordinate(x: v, y: 0)", "}"
    ].join("\n"), "en", true, true, true);
    request.mockImplementation(input => rust.evaluateInput(input));
    fixture.editor.selection.active = { line: 2, character: 8 };
    await run();
    const picker = pickers[0]!;
    expect(picker.items).toHaveLength(21);
    expect(picker.items[0]?.label).toBe("12");
    for (const index of [20, 40]) {
      picker.select(index);
      picker.accept();
      expect(mocks.clipboard).not.toHaveBeenCalled();
    }
    expect(picker.items).toHaveLength(41);
    expect(picker.items[40]?.detail).toBe("Iteration 41 (40)");
    expect(request).toHaveBeenCalledOnce();
    expect(request.mock.calls[0]?.[0].inspectionSelector?.mode).toBe("localRange");
    picker.select(40);
    picker.accept();
    expect(mocks.clipboard).toHaveBeenCalledExactlyOnceWith("12");
  } finally { await rust.dispose(); }
});

it.each([false, true])("#2468 presents genuine mixed Rust failure without hiding the successes (Module=%s)", async module => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    const declaration = `${module ? "    " : "  "}const v: number = 12 / (i - 1)`;
    const { fixture, run, request, pickers } = setup([
      "nui 1", ...(module ? ["module Mark() {"] : []),
      `${module ? "  " : ""}for i in range(min: 0, max: 2, step: 1) {`, declaration,
      `${module ? "    " : "  "}point P = coordinate(x: v, y: 0)`,
      ...(module ? ["  }", "}", "instance One = Mark()"] : ["}"])
    ].join("\n"), "en", true, true, true);
    request.mockImplementation(input => rust.evaluateInput(input));
    fixture.editor.selection.active = { line: module ? 3 : 2, character: declaration.indexOf("/") };
    await run();
    const picker = pickers[0]!;
    expect(picker.items).toMatchObject([
      { label: "-12", detail: "Iteration 1 (0)" }, { label: "12", detail: "Iteration 3 (2)" },
      { label: "Evaluation failed in some iterations.", alwaysShow: true }
    ]);
    picker.select(2);
    picker.accept();
    expect(mocks.clipboard).not.toHaveBeenCalled();
    expect(request).toHaveBeenCalledOnce();
    picker.select(1);
    picker.accept();
    expect(mocks.clipboard).toHaveBeenCalledExactlyOnceWith("12");
  } finally { await rust.dispose(); }
});

it.each([
  { token: "selected", expression: "i + 12", labels: ["12", "13"] },
  { token: "12", expression: "12", labels: ["12", "12"] }
])("#2468 D1 shows the single local Module's actual Rust frames for $token", async ({ token, expression, labels }) => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    const declaration = "    const selected: number = i + 12";
    const { fixture, run, request, pickers } = setup([
      "nui 1", "module Mark() {", "  for i in range(min: 0, max: 1, step: 1) {", declaration,
      "    point P = coordinate(x: selected, y: 0)", "  }", "}", "instance One = Mark()"
    ].join("\n"), "en", true, true, true);
    request.mockImplementation(input => rust.evaluateInput(input));
    fixture.editor.selection.active = { line: 3, character: declaration.indexOf(token) };
    await run();
    const picker = pickers[0]!;
    expect(picker.items).toMatchObject(labels.map((label, i) =>
      ({ label, description: `= ${expression}`, detail: `Iteration ${i + 1} (${i})` })));
    expect(request).toHaveBeenCalledOnce();
    expect(request.mock.calls[0]?.[0].inspectionSelector).toMatchObject({
      mode: "localRange", selector: { moduleInstanceId: expect.any(String) }
    });
    picker.select(1);
    picker.accept();
    expect(mocks.clipboard).toHaveBeenCalledExactlyOnceWith(labels[1]);
  } finally { await rust.dispose(); }
});

it.each([
  { token: "selected", labels: ["12", "13", "22", "23"], expression: "i + tag * 10 + 12" },
  { token: "tag", labels: ["0", "0", "1", "1"], expression: "tag" },
])("#2468 D4 shows $token across the generated call-site in one native picker", async ({ token, labels, expression }) => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    const declaration = "    const selected: number = i + tag * 10 + 12";
    const { fixture, run, request, pickers } = setup([
      "nui 1", "module Mark(tag: number) {", "  for i in range(min: 0, max: 1, step: 1) {", declaration,
      "    point P = coordinate(x: selected, y: tag)", "  }", "}",
      "for j in range(min: 0, max: 1, step: 1) {", "  instance Is = Mark(tag: j)", "}"
    ].join("\n"), "en", true, true, true);
    request.mockImplementation(input => rust.evaluateInput(input));
    fixture.editor.selection.active = { line: 3, character: declaration.indexOf(token) };
    await run();
    const picker = pickers[0]!;
    expect(picker.items).toMatchObject(labels.map((label, index) => ({
      label, description: "= " + expression,
      detail: `Iteration ${Math.floor(index / 2) + 1} / ${index % 2 + 1} (${Math.floor(index / 2)} / ${index % 2})`
    })));
    expect(request).toHaveBeenCalledOnce();
    expect(request.mock.calls[0]?.[0].inspectionSelector).toMatchObject({
      mode: "localRange", selector: { moduleInstanceId: expect.any(String), ancestor: { ownerId: expect.any(String) } }
    });
    expect(mocks.clipboard).not.toHaveBeenCalled();
    picker.select(2);
    picker.accept();
    expect(mocks.clipboard).toHaveBeenCalledExactlyOnceWith(labels[2]);
  } finally { await rust.dispose(); }
});

it("#2468 C1 distinguishes equal Record results without displaying Record members", async () => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    const declaration = "  const selected: number = item.x + 10";
    const { fixture, run, request, pickers } = setup([
      "nui 1", "record Pair(x: number, label: string)",
      'const entries: Pair[] = [Pair(x: 1, label: "one"), Pair(x: 1, label: "two")]',
      "for item in entries {", declaration, "  point Result = coordinate(x: selected, y: 0)", "}"
    ].join("\n"), "en", true, true, true);
    request.mockImplementation(input => rust.evaluateInput(input));
    fixture.editor.selection.active = { line: 4, character: declaration.indexOf("selected") };
    await run();
    const picker = pickers[0]!;
    expect(picker.items).toMatchObject([1, 2].map(ordinal =>
      ({ label: "11", description: "= item.x + 10", detail: `Iteration ${ordinal}` })));
    expect(request).toHaveBeenCalledOnce();
    expect(mocks.clipboard).not.toHaveBeenCalled();
    picker.select(1);
    picker.accept();
    expect(mocks.clipboard).toHaveBeenCalledExactlyOnceWith("11");
  } finally { await rust.dispose(); }
});

it.each([
  { token: "selected", expression: "item#length + 10", labels: ["11", "12"] },
  { token: "length", expression: "item#length", labels: ["1", "2"] }
])("#2468 C2 displays the concrete Path property ($token) in one native request", async ({ token, expression, labels }) => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    const declaration = "  const selected: number = item#length + 10";
    const { fixture, run, request, pickers } = setup([
      "nui 1", "line A = segment(start: (0, 0), end: (1, 0))",
      "line B = segment(start: (0, 0), end: (2, 0))",
      "path First = from(source: A)", "path Second = from(source: B)",
      "const entries: path[] = [First, Second]", "for item in entries {", declaration,
      "  point Result = coordinate(x: selected, y: 0)", "}"
    ].join("\n"), "en", true, true, true);
    request.mockImplementation(input => rust.evaluateInput(input));
    fixture.editor.selection.active = { line: 7, character: declaration.indexOf(token) + 1 };
    await run();
    expect(request).toHaveBeenCalledOnce();
    expect(pickers).toHaveLength(1);
    const picker = pickers[0]!;
    expect(picker.items).toMatchObject(labels.map((label, index) =>
      ({ label, description: "= " + expression, detail: "Iteration " + (index + 1) })));
    expect(mocks.clipboard).not.toHaveBeenCalled();
    picker.select(1);
    picker.accept();
    expect(mocks.clipboard).toHaveBeenCalledExactlyOnceWith(labels[1]);
  } finally { await rust.dispose(); }
});

it.each([
  { token: "selected", expression: "item#length + 10", labels: ["11", "12"] },
  { token: "length", expression: "item#length", labels: ["1", "2"] }
])("#2468 C2 displays the selected Line member result ($token) without geometry data", async ({ token, expression, labels }) => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    const declaration = "  const selected: number = item#length + 10";
    const { fixture, run, request, pickers } = setup([
      "nui 1", "line A = segment(start: (0, 0), end: (1, 0))",
      "line B = segment(start: (0, 0), end: (2, 0))", "const entries: line[] = [A, B]",
      "for item in entries {", declaration, "  point Result = coordinate(x: selected, y: 0)", "}"
    ].join("\n"), "en", true, true, true);
    request.mockImplementation(input => rust.evaluateInput(input));
    fixture.editor.selection.active = { line: 5, character: declaration.indexOf(token) };
    await run();
    const picker = pickers[0]!;
    expect(picker.items).toMatchObject(labels.map((label, i) =>
      ({ label, description: `= ${expression}`, detail: `Iteration ${i + 1}` })));
    expect(request).toHaveBeenCalledOnce();
    expect(mocks.clipboard).not.toHaveBeenCalled();
    picker.select(1);
    picker.accept();
    expect(mocks.clipboard).toHaveBeenCalledExactlyOnceWith(labels[1]);
  } finally { await rust.dispose(); }
});

it("#2468 D2 presents separate actual Module instances, More, and raw copy in one native registered request", async () => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
  const rust = createRustStdioParityClient(process.cwd(), {prebuiltBinaryPath:binary});
  const input = [
    "nui 1", "module Sample(tag: number) {", "  for i in range(min: 0, max: 10, step: 1) {",
    "    const selected: number = i + tag * 10 + 12", "    point P = coordinate(x: selected, y: tag)",
    "  }", "}", "instance First = Sample(tag: 0)", "instance Second = Sample(tag: 1)"
  ].join("\n");
  const ctx = setup(input, "en", true, true, true);
  ctx.request.mockImplementation(wire=>rust.evaluateInput(wire));
  ctx.fixture.editor.selection.active = {line:3,character:12};
  try {
    await ctx.run();
    const picker = ctx.pickers[0]!;
    expect(ctx.request).toHaveBeenCalledTimes(1);
    expect(ctx.request.mock.calls[0]![0].inspectionSelector).toMatchObject({mode:"moduleLoopBatch"});
    expect(picker.items[10]).toMatchObject({label:"22",copy:"22",detail:"First · Iteration 11 (10)"});
    expect(picker.items[11]).toMatchObject({label:"22",copy:"22",detail:"Second · Iteration 1 (0)"});
    expect(picker.items[20]).toMatchObject({label:"More…"});
    picker.select(20); picker.accept();
    expect(mocks.clipboard).not.toHaveBeenCalled();
    expect(ctx.request).toHaveBeenCalledTimes(1);
    expect(picker.items).toHaveLength(22);
    expect(picker.items[21]).toMatchObject({label:"32",copy:"32",detail:"Second · Iteration 11 (10)"});
    picker.select(21); picker.accept();
    await vi.waitFor(()=>expect(mocks.clipboard).toHaveBeenCalledExactlyOnceWith("32"));
    expect(ctx.request).toHaveBeenCalledTimes(1);
  } finally { rust.dispose(); }
});

it("#2468 D2 never mixes a different Module definition into the selected single instance", async () => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
  const rust = createRustStdioParityClient(process.cwd(), {prebuiltBinaryPath:binary});
  const ctx = setup([
    "nui 1", "module Sample(tag: number) {", "  for i in range(min: 0, max: 1, step: 1) {",
    "    const selected: number = i + tag * 10 + 12", "    point P = coordinate(x: selected, y: tag)",
    "  }", "}", "module Other(tag: number) {", "  for i in range(min: 0, max: 1, step: 1) {",
    "    const selected: number = i + tag * 10 + 12", "    point P = coordinate(x: selected, y: tag)",
    "  }", "}", "instance First = Sample(tag: 0)", "instance Irrelevant = Other(tag: 9)"
  ].join("\n"),"en",true,true);
  ctx.request.mockImplementation(wire=>rust.evaluateInput(wire));
  ctx.fixture.editor.selection.active = {line:3,character:12};
  try {
    await ctx.run();
    expect(ctx.request).toHaveBeenCalledTimes(1);
    expect(ctx.request.mock.calls[0]![0].inspectionSelector).toMatchObject({ mode: "moduleLoopBatch" });
    const picker = ctx.pickers[0]!;
    const ordinary = picker.items;
    expect(ordinary).toMatchObject([
      {label:"12",description:"= i + tag * 10 + 12",detail:"First · Iteration 1 (0)"},
      {label:"13",description:"= i + tag * 10 + 12",detail:"First · Iteration 2 (1)"}
    ]);
    picker.value = "First";
    expect(picker.items).toBe(ordinary);
    picker.value = "12";
    expect(picker.items).toBe(ordinary);
    expect(ctx.request).toHaveBeenCalledOnce();
    expect(mocks.clipboard).not.toHaveBeenCalled();
  } finally { rust.dispose(); }
});

it("#2468 D3 explicitly chooses one published caller root for a saved external Source", async () => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
  const rust = createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  const library = [
    "nui 1","export module Mark(tag: number) {","  for i in range(min: 0, max: 1, step: 1) {",
    "    const selected: number = i + tag * 10 + 12","    point P = coordinate(x: selected, y: tag)","  }",
    "  line Seed=segment(start:(0,0),end:(10,0))", "  transformCopy Copies(startPoint:(0,0), parts:[Part: Seed])", "}"
  ].join("\n");
  const dependency = documentIdFromHost("file:///tmp/parts.nui");
  type Candidate = NonNullable<ReturnType<VscodeMultiDocumentHost["publishedScalarInspectionRootsForDependency"]>>[number];
  let candidates: Candidate[] = [];
  const ctx = setup(library,"en",true,true,true,()=>candidates);
  const makeRoot = async (file: string, tags: number[]) => {
    const source = ['nui 1','import "./parts.nui" as lib',
      ...tags.map(tag=>`instance Item${tag} = lib::Mark(tag: ${tag})`)].join("\n");
    const path = `/tmp/${file}.nui`;
    const uri = `file://${path}`;
    const document = {...ctx.createDocument(source),fileName:path,uri:{scheme:"file",toString:()=>uri}} as unknown as vscode.TextDocument;
    const session = createLanguageAnalysisSession(source,{stagedRootScalarReferenceRoles:true});
    const root = {kind:"root-current" as const,documentId:documentIdFromHost(uri),
      sourceRevision:session.getSourceRevision(),normalizedSource:source};
    const graph = await buildMultiDocumentImportGraph({root,declarationContributors:[moduleDeclarationContributor],
      loader:{loadSavedDependency:async()=>({status:"loaded",snapshot:{kind:"dependency-saved",documentId:dependency,
        savedSourceFingerprint:savedSourceFingerprintFromHost("same-test-saved-library"),normalizedSource:library}})}});
    const rootArtifact = graph.nodes.get(root.documentId)!.artifact;
    const context = createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph));
    const compiled = compileDslDocument(source,{preparsed:rootArtifact.parsed,sourceRevision:root.sourceRevision,
      assignedStatementIds:rootArtifact.statementIdByStatementIndex,moduleRuntimeContext:context,stagedRootScalarReferenceRoles:true});
    if (!context.valid || !isLastGoodDslDocument(compiled)) throw new Error("invalid external Module fixture");
    const snapshot = {documentVersion:1,rootGeneration:1,graphRevision:1,graph,compiled,diagnostics:[]};
    const verifySaved = vi.fn(async (current:()=>boolean)=>current());
    const graphAuthority: VscodeGraphScalarEvaluationAuthority = {snapshot,compiled,session,isCurrent:()=>true,verifySaved};
    const candidate: Candidate = {document,documentId:root.documentId,snapshot,compiled,
      artifact:graph.nodes.get(dependency)!.artifact,isCurrent:()=>true};
    return {candidate,graphAuthority,verifySaved};
  };
  try {
    const roots = [await makeRoot("a",[0,1]),await makeRoot("b",[2])];
    candidates = roots.map(root=>root.candidate);
    mocks.documents = [ctx.fixture.doc as unknown as vscode.TextDocument,...candidates.map(candidate=>candidate.document)];
    ctx.authority.mockImplementation(document=>{
      const selected = roots.find(root=>root.candidate.document===document);
      return selected ? {host:{},rootGeneration:1,session:selected.graphAuthority.session,graphAuthority:selected.graphAuthority} : null;
    });
    ctx.request.mockImplementation(wire=>rust.evaluateInput(wire));
    ctx.fixture.editor.selection.active = {line:3,character:12};

    const cancelled = ctx.run();
    expect(ctx.pickers[0]!.items.map(item=>item.label)).toEqual(["a.nui","b.nui"]);
    expect(ctx.authority).not.toHaveBeenCalled();
    expect(ctx.request).not.toHaveBeenCalled();
    ctx.pickers[0]!.esc();
    await cancelled;
    expect(ctx.request).not.toHaveBeenCalled();
    expect(roots.every(root=>root.verifySaved.mock.calls.length===0)).toBe(true);

    const chooseA = ctx.run();
    ctx.pickers[1]!.select(0); ctx.pickers[1]!.accept();
    await chooseA;
    expect(ctx.pickers[1]!.items.map(item=>item.label)).toEqual(["12","13","22","23"]);
    expect(ctx.request).toHaveBeenCalledTimes(1);
    expect(roots[0]!.verifySaved).toHaveBeenCalledTimes(2);
    expect(roots[1]!.verifySaved).not.toHaveBeenCalled();
    expect(ctx.authority.mock.calls.map(([document])=>document)).toEqual([roots[0]!.candidate.document]);
    const selectedPicker = ctx.pickers[1]!;
    selectedPicker.value = "Item1";
    expect(selectedPicker.items.map(item => item.description)).toEqual([
      "22 = i + tag * 10 + 12", "23 = i + tag * 10 + 12"
    ]);
    selectedPicker.value = "";
    expect(selectedPicker.items.map(item => item.label)).toEqual(["12", "13", "22", "23"]);
    expect(ctx.request).toHaveBeenCalledTimes(1);
    expect(roots[0]!.verifySaved).toHaveBeenCalledTimes(2);
    expect(roots[1]!.verifySaved).not.toHaveBeenCalled();
    expect(mocks.clipboard).not.toHaveBeenCalled();
    selectedPicker.esc();

    candidates = [roots[1]!.candidate];
    const chooseB = ctx.run();
    expect(ctx.pickers[2]!.items.map(item=>item.label)).toEqual(["b.nui"]);
    expect(ctx.request).toHaveBeenCalledTimes(1);
    ctx.pickers[2]!.select(0); ctx.pickers[2]!.accept();
    await chooseB;
    expect(ctx.pickers[2]!.items.map(item=>item.label)).toEqual(["32","33"]);
    expect(ctx.request).toHaveBeenCalledTimes(2);
    expect(mocks.clipboard).not.toHaveBeenCalled();
    expect(roots[0]!.verifySaved).toHaveBeenCalledTimes(2);
    expect(roots[1]!.verifySaved).toHaveBeenCalledTimes(2);
    ctx.pickers[2]!.esc();

    ctx.fixture.editor.selection.active = {line:2,character:6};
    const bindInB = ctx.run();
    expect(ctx.pickers[3]!.items.map(item=>item.label)).toEqual(["b.nui"]);
    expect(ctx.request).toHaveBeenCalledTimes(2);
    ctx.pickers[3]!.select(0); ctx.pickers[3]!.accept();
    await bindInB;
    expect(ctx.pickers[3]!.items.map(item=>[item.label,item.description])).toEqual([["0","= i"],["1","= i"]]);
    expect(ctx.request).toHaveBeenCalledTimes(3);
    expect(roots[0]!.verifySaved).toHaveBeenCalledTimes(2);
    ctx.pickers[3]!.esc();
    // #2202 S3b is an active-root-only command, never a caller-root
    // chooser for a saved Module member declaration.
    const memberLine=library.split("\n").findIndex(line=>line.includes("Part: Seed"));
    expect(candidates[0]!.artifact.parsed.statements.some(statement=>statement.kind==="element"&&statement.extractPart&&statement.name==="Part")).toBe(true);
    const before=ctx.request.mock.calls.length;
    ctx.fixture.editor.selection.active={line:memberLine,character:library.split("\n")[memberLine]!.indexOf("Part:")};
    await ctx.run();
    expect(ctx.pickers[4]!.items.map(item=>item.label)).toEqual(["Close"]);
    expect(ctx.request).toHaveBeenCalledTimes(before);
    expect(mocks.clipboard).not.toHaveBeenCalled();
  } finally { rust.dispose(); }
});

it("#2468 D2 distinguishes two nested instances with the same local name in the real picker", async () => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
  const rust = createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  const ctx = setup([
    "nui 1","module Sample(tag: number) {","  for i in range(min: 0, max: 1, step: 1) {",
    "    const selected: number = i + tag * 10 + 12","    point P = coordinate(x: selected,y:tag)","  }","}",
    "module Wrapper(tag: number) {","  instance Inside = Sample(tag: tag)","}",
    "instance First = Wrapper(tag: 0)","instance Second = Wrapper(tag: 1)"
  ].join("\n"),"en",true,true);
  ctx.request.mockImplementation(wire=>rust.evaluateInput(wire));
  ctx.fixture.editor.selection.active = {line:3,character:12};
  try {
    await ctx.run();
    expect(ctx.request).toHaveBeenCalledTimes(1);
    expect(ctx.pickers[0]!.items).toMatchObject([
      {label:"12",detail:"First / Inside · Iteration 1 (0)"},
      {label:"13",detail:"First / Inside · Iteration 2 (1)"},
      {label:"22",detail:"Second / Inside · Iteration 1 (0)"},
      {label:"23",detail:"Second / Inside · Iteration 2 (1)"}
    ]);
    const picker = ctx.pickers[0]!;
    const ordinary = picker.items;
    picker.value = "First";
    expect(picker.items).toBe(ordinary); // Ancestor names do not override native value search.
    picker.value = "First / Inside";
    expect(picker.items).toBe(ordinary);
    picker.value = "Inside";
    expect(picker.items.map(item => [item.label, item.detail])).toEqual(
      ordinary.map(item => ["Inside", item.detail]));
    expect(ctx.request).toHaveBeenCalledOnce();
  } finally { rust.dispose(); }
});

it.each(["current", "stale"])("#2468 registered Source groups sibling sites in actual order without re-evaluation (%s)", async state => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  const input = [
    "nui 1", "module Sample(tag: number) {", "  for i in range(min: 0, max: 4, step: 1) {",
    "    const selected: number = i + tag * 10 + 12", "    point P = coordinate(x: selected, y: tag)", "  }", "}",
    "instance A = Sample(tag: 0)", "for j in range(min: 1, max: 2, step: 1) {",
    "  instance B = Sample(tag: j)", "  instance C = Sample(tag: j + 10)", "}"
  ].join("\n");
  const ctx = setup(input, "en", true, true, true);
  ctx.request.mockImplementation(wire => rust.evaluateInput(wire));
  ctx.fixture.editor.selection.active = { line: 3, character: 12 };
  try {
    await ctx.run();
    const picker = ctx.pickers[0]!;
    expect(ctx.request).toHaveBeenCalledOnce();
    expect(ctx.request.mock.calls[0]![0].inspectionSelector).toMatchObject({mode:"moduleLoopBatch"});
    expect(picker.items.slice(0, 20).map(item => item.label)).toEqual([
      "12","13","14","15","16", "22","23","24","25","26", "122","123","124","125","126", "32","33","34","35","36"
    ]);
    expect(picker.items[10]).toMatchObject({ label:"122", detail:"C · Iteration 1 / 1 (1 / 0)" });
    expect(picker.items[15]).toMatchObject({ label:"32", detail:"B · Iteration 2 / 1 (2 / 0)" });
    expect(picker.items[20]).toMatchObject({label:"More…"});
    picker.select(20); picker.accept();
    expect(ctx.request).toHaveBeenCalledOnce();
    expect(mocks.clipboard).not.toHaveBeenCalled();
    expect(picker.items).toHaveLength(25);
    expect(picker.items[20]).toMatchObject({label:"132", copy:"132", detail:"C · Iteration 2 / 1 (2 / 0)"});
    if (state === "stale") ctx.fixture.generation++;
    picker.select(20); picker.accept();
    if (state === "stale") expect(mocks.clipboard).not.toHaveBeenCalled();
    else await vi.waitFor(() => expect(mocks.clipboard).toHaveBeenCalledExactlyOnceWith("132"));
    expect(ctx.request).toHaveBeenCalledOnce();
  } finally { rust.dispose(); }
});

describe("#2553 selected ordered const name joins the actual generated input", () => {
  const lines = (read: string, consumerRange = "min: 0, max: 1, step: 1", extra = "") => [
    "nui 1", "point Anchor = coordinate(x: 0, y: 0)",
    "for i in range(min: 0, max: 1, step: 1) {", "  point G = coordinate(x: 20*i, y: 0)", "}",
    "for tick in range(min: 0, max: 1, step: 1) carry clock: number = 0 {", "  next clock = clock+1", "}",
    "for j in range("+consumerRange+") {", "  const selected: number = "+read,
    "  point Checked = coordinate(x: selected, y: j)", ...(extra ? [extra] : []), "}"
  ];
  it.each([
    ["distance(G[j], Anchor)", "min: 0, max: 1, step: 1", ["0","20"]],
    ["distance(G[j], Anchor)", "min: 1, max: 1, step: 1", ["20"]],
    ["distance(G[j], Anchor)", "min: 0, max: 2, step: 1", []],
    ["distance(G[j+2], Anchor)", "min: 0, max: 1, step: 1", []],
    ["distance(Anchor, G[j])", "min: 0, max: 1, step: 1", []],
  ] as const)("uses only a completely successful canonical request for %s / %s", async(read,range,values)=>{
    const text=lines(read,range).join("\n");
    const ctx=setup(text,"en",true,true,true);
    const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
    if(typeof binary!=="string"||!isAbsolute(binary))throw Error("missing immutable native evaluator");
    const rust=new RustEvaluationProcess(binary);
    ctx.rust.get.mockReturnValue(rust as unknown as typeof ctx.sharedProcess);
    const receipt=vi.spyOn(rust,"requestWithWireReceipt");
    try {
      ctx.fixture.editor.selection.active={line:9,character:10};
      await ctx.run();
      const picker=ctx.pickers[0]!;
      const copies=picker.items.flatMap(row=>row.copy===undefined?[]:[row.copy]);
      expect(copies).toEqual(values);
      expect(receipt).toHaveBeenCalledTimes(read==="distance(G[j], Anchor)"?1:0);
      if(values.length){
        expect((receipt.mock.calls[0]![0] as EvaluateDocumentInput).inspectionSelector).toMatchObject({
          mode:"localRangeGeneratedInput",selector:{localRange:{selected:{kind:"const-name"}},generatedInput:{addresses:[{parameterKey:'["geometryArg","0"]'}]}}
        });
        picker.select(values.length-1);picker.accept();
        await vi.waitFor(()=>expect(mocks.clipboard).toHaveBeenCalledExactlyOnceWith(values.at(-1)));
      }else expect(mocks.clipboard).not.toHaveBeenCalled();
    }finally{rust.dispose();}
  });
  it("compares full normal native output and terminal TS parity; rejects mismatched actual receipts",async()=>{
    const ctx=setup(lines("distance(G[j], Anchor)").join("\n"),"en",true,true,true);
    const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
    if(typeof binary!=="string"||!isAbsolute(binary))throw Error("missing immutable native evaluator");
    const rust=new RustEvaluationProcess(binary);
    ctx.rust.get.mockReturnValue(rust as unknown as typeof ctx.sharedProcess);
    const received=vi.spyOn(rust,"requestWithWireReceipt");
    try{
      ctx.fixture.editor.selection.active={line:9,character:10};
      await ctx.run();
      expect(received).toHaveBeenCalledOnce();
      const input=received.mock.calls[0]![0] as EvaluateDocumentInput;
      const selector=input.inspectionSelector;
      if(selector?.mode!=="localRangeGeneratedInput")throw Error("missing closed combined selector");
      const genuine=(await received.mock.results[0]!.value).payload as EvaluationPayload;
      const {localLoopInspectionResult,generatedOccurrenceInputInspectionResult,...normal}=genuine;
      const ordinaryInput={...input};
      delete ordinaryInput.inspectionSelector;
      expect(normal).toEqual(await rust.request(ordinaryInput));
      expect(localLoopInspectionResult).toEqual(ctx.payload({...ordinaryInput,inspectionSelector:{mode:"localRange",selector:selector.selector.localRange}}).localLoopInspectionResult);
      const observed=evaluationPayloadToResult(genuine);
      const producer=observed.generatedOccurrenceInputInspectionResult?.rows[0];
      if(producer?.status!=="resolved")throw Error("missing actual producer");
      const producerId=producer.targetOccurrencePath[0]!.templateForGroupId;
      expect(admitsLocalRangeGeneratedInputResult(observed,selector.selector,producerId)).toBe(true);
      expect(admitsLocalRangeGeneratedInputResult(observed,selector.selector,selector.selector.localRange.ownerElementId)).toBe(false);
      const other=observed.generatedOccurrenceInputInspectionResult!.rows[1]!;
      if(other.status!=="resolved")throw Error("missing actual other ordinal");
      const bad=structuredClone(observed);
      const rows=bad.generatedOccurrenceInputInspectionResult!.rows as Array<typeof producer>;
      rows[0]={...rows[0]!,generatedElementId:other.generatedElementId,targetOccurrencePath:other.targetOccurrencePath};
      expect(admitsLocalRangeGeneratedInputResult(bad,selector.selector,producerId)).toBe(false);
      const missing=structuredClone(observed);
      missing.localLoopInspectionResult=undefined;
      expect(admitsLocalRangeGeneratedInputResult(missing,selector.selector,producerId)).toBe(false);
      const failed=structuredClone(observed);
      failed.localLoopInspectionResult={...failed.localLoopInspectionResult!,failed:true};
      expect(admitsLocalRangeGeneratedInputResult(failed,selector.selector,producerId)).toBe(false);
      const wrong=structuredClone(input);
      if(wrong.inspectionSelector?.mode!=="localRangeGeneratedInput")throw Error("missing pair");
      wrong.inspectionSelector={...wrong.inspectionSelector,selector:{...wrong.inspectionSelector.selector,
        generatedInput:{addresses:wrong.inspectionSelector.selector.generatedInput.addresses.map(a=>({...a,parameterKey:'["geometryArg","1"]'}))}}};
      const rejected=await rust.request(wrong) as EvaluationPayload;
      expect(rejected.localLoopInspectionResult).toBeUndefined();
      expect(rejected.generatedOccurrenceInputInspectionResult).toBeUndefined();
      expect(rejected).toEqual(normal);
      const differentOwner=input.bindingVersions?.forGroupOwners.find(owner=>owner.elementId!==selector.selector.localRange.ownerElementId);
      if(!differentOwner)throw Error("missing independent actual ordered owner");
      const foreign={...input,inspectionSelector:{...selector,selector:{...selector.selector,
        localRange:{...selector.selector.localRange,ownerElementId:differentOwner.elementId,ownerStatementId:differentOwner.ownerStatementId,
          scopeId:differentOwner.scopeId,iterationBindingId:differentOwner.iterationBindingId}}}};
      const foreignResult=await rust.request(foreign) as EvaluationPayload;
      expect(foreignResult).toEqual(normal);
      expect(generatedOccurrenceInputInspectionResult).toBeDefined();
    }finally{rust.dispose();}
  });
  it.each(["forged","foreign-invocation","cancelled"] as const)("rejects %s actual native receipt before publication",async fault=>{
    const ctx=setup(lines("distance(G[j], Anchor)").join("\n"),"en",true,true,true);
    const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
    if(typeof binary!=="string"||!isAbsolute(binary))throw Error("missing immutable native evaluator");
    const rust=new RustEvaluationProcess(binary);
    ctx.rust.get.mockReturnValue(rust as unknown as typeof ctx.sharedProcess);
    const actual=rust.requestWithWireReceipt.bind(rust);
    const receipt=vi.spyOn(rust,"requestWithWireReceipt").mockImplementation(async(input,invocation)=>{
      const response=await actual(input,fault==="foreign-invocation"?{}:invocation);
      if(fault==="forged"){
        const payload=response.payload as EvaluationPayload;
        const terminal=payload.localLoopInspectionResult!;
        payload.localLoopInspectionResult={...terminal,failed:true};
      }
      if(fault==="cancelled")ctx.fixture.generation++;
      return response;
    });
    try{
      ctx.fixture.editor.selection.active={line:9,character:10};
      await ctx.run();
      expect(receipt).toHaveBeenCalledOnce();
      expect(ctx.pickers.every(picker=>picker.items.every(row=>row.copy===undefined))).toBe(true);
      expect(mocks.clipboard).not.toHaveBeenCalled();
    }finally{rust.dispose();}
  });
  it.each(["producer","later-consumer"] as const)("does not expose a partially successful generated distance when %s fails",async failed=>{
    const source=lines("distance(G[j], Anchor)").join("\n");
    const text=failed==="producer"?source.replace("20*i","20/(1-i)"):source.replace("y: j)","y: 1/(1-j))");
    expect(text).not.toEqual(source);
    const ctx=setup(text,"en",true,true,true);
    const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
    if(typeof binary!=="string"||!isAbsolute(binary))throw Error("missing immutable native evaluator");
    const rust=new RustEvaluationProcess(binary);
    ctx.rust.get.mockReturnValue(rust as unknown as typeof ctx.sharedProcess);
    const receipt=vi.spyOn(rust,"requestWithWireReceipt");
    try{
      ctx.fixture.editor.selection.active={line:9,character:10};
      await ctx.run();
      expect(receipt).toHaveBeenCalledOnce();
      const actual=(await receipt.mock.results[0]!.value).payload as EvaluationPayload;
      expect(actual.errors.length).toBeGreaterThan(0);
      expect(ctx.pickers.at(-1)?.items.every(row=>row.copy===undefined)).toBe(true);
      expect(mocks.clipboard).not.toHaveBeenCalled();
    }finally{rust.dispose();}
  });
  it("does not admit the j-token, and stale selection cannot copy a completed value",async()=>{
    const text=lines("distance(G[j], Anchor)").join("\n");
    const ctx=setup(text,"en",true,true,true);
    const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
    if(typeof binary!=="string"||!isAbsolute(binary))throw Error("missing immutable native evaluator");
    const rust=new RustEvaluationProcess(binary);
    ctx.rust.get.mockReturnValue(rust as unknown as typeof ctx.sharedProcess);
    const receipt=vi.spyOn(rust,"requestWithWireReceipt");
    try{
      ctx.fixture.editor.selection.active={line:9,character:lines("distance(G[j], Anchor)")[9]!.indexOf("[j]")+1};
      await ctx.run();
      expect(receipt).not.toHaveBeenCalled();
      expect(ctx.pickers.at(-1)!.items.every(row=>row.copy===undefined)).toBe(true);
      ctx.fixture.editor.selection.active={line:9,character:10};
      await ctx.run();
      expect(receipt).toHaveBeenCalledOnce();
      const picker=ctx.pickers.at(-1)!;
      expect(picker.items.map(row=>row.copy)).toEqual(["0","20"]);
      ctx.fixture.generation++;
      picker.select(1);picker.accept();
      expect(mocks.clipboard).not.toHaveBeenCalled();
    }finally{rust.dispose();}
  });
});

describe("#2159 S3a direct ordered declaration names for generated or finalized geometry", () => {
  const suffix = (read: string) => [
    "for j in range(min: 0, max: 1, step: 1) {", `  const selected: number = ${read}`,
    "  point Checked = coordinate(x: selected, y: j)", "}"
  ];
  const generated = ["nui 1", "for i in range(min: 2, max: 4, step: 2) {",
    "  line H = segment(start: (0, i * 10), end: (10 + 10 * i, i * 10))", "}"];
  const generatedPoints = ["nui 1", "point Anchor = coordinate(x: 0, y: 0)",
    "for i in range(min: 2, max: 4, step: 2) {", "  point G = coordinate(x: i * 10, y: 0)", "}"];
  const carried = (ticks: string) => ["nui 1", "line Axis = segment(start: (30, 30), end: (40, 30))",
    "curve Seed = bezier(start: (0, 0), end: (20, 5), startAngle: 25, startLength: 12, endAngle: 145, endLength: 8)",
    "curve Next = bezier(start: (0, 0), end: (20, 5), startAngle: 40, startLength: 12, endAngle: 145, endLength: 8)",
    `const ticks: number[] = ${ticks}`, "for i in ticks carry Edge: path = Seed {", "  next Edge = Next", "}"
  ];
  it.each([
    { prelude: generated, read: "H[j]#length", values: ["30", "50"] },
    { prelude: generated, read: "H[0 + 1]#length", values: ["50", "50"] },
    { prelude: carried("[1]"), read: "Edge#startAngleDeg", values: ["40", "40"] },
    { prelude: carried("[]"), read: "Edge#startAngleDeg", values: ["25", "25"] },
    { prelude: generatedPoints, read: "distance(G[1], Anchor)", values: ["40", "40"] },
    { prelude: carried("[1]"), read: "lineAngle(Edge#start, Axis#start)", values: ["40", "40"] },
  ])("shows the reached declaration for $read", async ({ prelude, read, values }) => {
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    try {
      const { fixture, run, request, pickers, payload } = setup([...prelude, ...suffix(read)].join("\n"), "en", true, true, true);
      request.mockImplementation(async input => {
        const actual = await rust.evaluateInput(input);
        expect(actual.localLoopInspectionResult).toEqual(payload(input).localLoopInspectionResult);
        return actual;
      });
      fixture.editor.selection.active = { line: prelude.length + 1, character: 10 };
      await run();
      const picker = pickers[0]!;
      expect(picker.items).toMatchObject(values.map((label, index) => ({
        label, description: `= ${read}`, detail: `Iteration ${index + 1} (${index})`
      })));
      expect(request).toHaveBeenCalledOnce();
      expect(request.mock.calls[0]?.[0].inspectionSelector).toMatchObject({ mode: "localRange",
        selector: { selected: { kind: "const-name" }, requiresExecutionOrdering: true } });
      picker.select(1);
      picker.accept();
      expect(mocks.clipboard).toHaveBeenCalledExactlyOnceWith(values[1]);
    } finally { await rust.dispose(); }
  });

  it.each([
    { read: "H[j]#length", token: "j", description: "j", path: ["index"], values: ["0", "1"] },
    { read: "H[0 + 1]#length", token: "+", description: "0 + 1", path: ["index"], values: ["1", "1"] },
    { read: "H[0 + 1]#length", token: "0", description: "0", path: ["index", "left"], values: ["0", "0"] },
    { read: "H[0 + 1]#length", token: "1", description: "1", path: ["index", "right"], values: ["1", "1"] },
  ])("shows the exact generated-property index $token for $read", async ({ read, token, description, path, values }) => {
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    try {
      const body = suffix(read);
      const { fixture, run, request, pickers, payload } = setup([...generated, ...body].join("\n"), "en", true, true, true);
      request.mockImplementation(async input => {
        const native = await rust.evaluateInput(input);
        expect(native.localLoopInspectionResult).toEqual(payload(input).localLoopInspectionResult);
        return native;
      });
      fixture.editor.selection.active = { line: generated.length + 1,
        character: body[1]!.indexOf(token, body[1]!.indexOf("H[")) };
      await run();
      expect(request).toHaveBeenCalledOnce();
      expect(request.mock.calls[0]?.[0].inspectionSelector).toMatchObject({
        mode: "localRange", selector: { selected: { kind: "const-expression",
          targetPath: path.map(role => ({ role })) },
          requiresExecutionOrdering: true }
      });
      expect(pickers).toHaveLength(1);
      const picker = pickers[0]!;
      expect(picker.items).toMatchObject(values.map((label, index) => ({
        label, description: "= " + description, detail: "Iteration " + (index + 1) + " (" + index + ")"
      })));
      expect(mocks.clipboard).not.toHaveBeenCalled();
      picker.select(1);
      picker.accept();
      expect(mocks.clipboard).toHaveBeenCalledExactlyOnceWith(values[1]);
    } finally { await rust.dispose(); }
  });

  it("#2159 shows the generated property value when the caret is on length, not on the receiver or delimiters", async () => {
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    try {
      const read = "H[0 + 1]#length";
      const body = suffix(read);
      const { fixture, run, request, pickers, payload } = setup([...generated, ...body].join("\n"), "en", true, true, true);
      request.mockImplementation(async input => {
        const native = await rust.evaluateInput(input);
        expect(native.localLoopInspectionResult).toEqual(payload(input).localLoopInspectionResult);
        return native;
      });
      for (const punctuationOrReceiver of ["H", "[", "]", "#"]) {
        fixture.editor.selection.active = { line: generated.length + 1,
          character: body[1]!.indexOf(punctuationOrReceiver, body[1]!.indexOf("H[")) };
        await run();
        expect(request).not.toHaveBeenCalled();
      }
      const length = body[1]!.indexOf("length");
      for (const character of [length, length + 2, length + "length".length]) {
        fixture.editor.selection.active = { line: generated.length + 1, character };
        await run();
        expect(request.mock.calls.at(-1)?.[0].inspectionSelector).toMatchObject({
          mode: "localRange", selector: { selected: { kind: "const-expression", targetPath: [] } }
        });
        expect(pickers.at(-1)?.items).toMatchObject([0, 1].map(index => ({
          label: "50", description: "= " + read, detail: "Iteration " + (index + 1) + " (" + index + ")"
        })));
      }
      expect(request).toHaveBeenCalledTimes(3);
      const picker = pickers.at(-1)!;
      picker.select(1);
      picker.accept();
      expect(mocks.clipboard).toHaveBeenCalledExactlyOnceWith("50");
    } finally { await rust.dispose(); }
  });

  it.each(["cold", "warm"] as const)(
    "#2159 shows a certified mapped property inside a generated index (%s)", async state => {
      const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
      if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
      const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
      try {
        const prelude = ["nui 1", "for i in range(min: 0, max: 1, step: 1) {",
          "  line H = segment(start: (0, i * 10), end: (10 + 20 * i, i * 10))", "}",
          "const seeds: point[] = [(1, 2), (3, 4)]",
          "const mapped: point[] = for item in seeds { coordinate(x: item#x + 10, y: item#y) }",
          ...(state === "warm" ? ["point Primed = coordinate(x: mapped[1]#x, y: -1)"] : [])];
        const body = suffix("H[0 * mapped[1]#x + 1]#length");
        const source = [...prelude, ...body].join("\n");
        for (const [token, expression, expected] of [
          ["+ 1", "0 * mapped[1]#x + 1", 1],
          ["#x", "mapped[1]#x", 13]
        ] as const) {
          const { fixture, run, request, pickers, payload } = setup(source, "en", true, true, true);
          let observed: { reference: EvaluationPayload; native: EvaluationPayload } | undefined;
          let rustError: unknown;
          request.mockImplementation(async input => {
            try {
              const native = await rust.evaluateInput(input);
              observed = { native, reference: payload(input) };
              return native;
            } catch (error) {
              rustError = error;
              throw error;
            }
          });
          fixture.editor.selection.active = {
            line: prelude.length + 1, character: body[1]!.indexOf(token) + (token === "#x" ? 1 : 0)
          };
          await run();
          expect(request).toHaveBeenCalledOnce();
          if (rustError) throw rustError;
          if (!observed) throw new Error("no paired evaluation receipt");
          expect(observed.native.localLoopInspectionResult).toEqual(observed.reference.localLoopInspectionResult);
          expect(observed.native.localLoopInspectionResult?.rows.map(row => row.value))
            .toEqual(Array.from({ length: 2 }, () => ({ kind: "number", value: expected })));
          if (expected === 1) {
            const input = { ...request.mock.calls[0]![0] };
            delete input.inspectionSelector;
            const afterNative = { ...observed.native };
            const afterReference = { ...observed.reference };
            delete afterNative.localLoopInspectionResult;
            delete afterReference.localLoopInspectionResult;
            expect(afterNative).toEqual(await rust.evaluateInput(input));
            expect(afterReference).toEqual(payload(input));
          }
          expect(pickers.at(-1)?.items).toMatchObject([0, 1].map(ordinal => ({
            label: expected.toString(), description: "= " + expression, detail: "Iteration " + (ordinal + 1) + " (" + ordinal + ")"
          })));
        }
      } finally { await rust.dispose(); }
    }
  );

  it("#2159 refuses to publish an observed index if the generated lookup fails", async () => {
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    try {
      const prelude = ["nui 1", "for i in range(min: 0, max: 0, step: 1) {",
        "  line H = segment(start: (0, i * 10), end: (10 + 20 * i, i * 10))", "}",
        "const seeds: point[] = [(1, 2), (3, 4)]",
        "const mapped: point[] = for item in seeds { coordinate(x: item#x + 10, y: item#y) }"];
      const body = suffix("H[0 * mapped[1]#x + 1]#length");
      const { fixture, run, request, pickers, payload } = setup(
        [...prelude, ...body].join("\n"), "en", true, true, true);
      let reference: ReturnType<typeof payload>["localLoopInspectionResult"];
      let native: typeof reference;
      request.mockImplementation(async input => {
        const output = await rust.evaluateInput(input);
        native = output.localLoopInspectionResult;
        reference = payload(input).localLoopInspectionResult;
        return output;
      });
      fixture.editor.selection.active = { line: prelude.length + 1, character: body[1]!.indexOf("+ 1") };
      await run();
      expect(request).toHaveBeenCalledOnce();
      expect(native).toEqual(reference);
      expect(native?.rows ?? []).toHaveLength(0);
      expect(pickers.at(-1)?.items).toEqual([expect.objectContaining({ label: "Close" })]);
      expect(mocks.clipboard).not.toHaveBeenCalled();
    } finally { await rust.dispose(); }
  });

  it("does not offer local borrowed indexes that contain two mapped property reads", async () => {
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    try {
      const prelude = ["nui 1", "for i in range(min: 0, max: 1, step: 1) {",
        "  line H = segment(start: (0, i * 10), end: (10 + 20 * i, i * 10))", "}",
        "const seeds: point[] = [(1, 2), (3, 4)]",
        "const mapped: point[] = for item in seeds { coordinate(x: item#x + 10, y: item#y) }"];
      const read = "H[0 * (mapped[1]#x + mapped[0]#x) + 1]#length";
      const body = suffix(read);
      const { fixture, run, request, pickers, payload } = setup(
        [...prelude, ...body].join("\n"), "en", true, true, true);
      const line = prelude.length + 1;
      const declaration = body[1]!;
      for (const token of ["0", "*", "mapped", "+", "1]#length"]) {
        fixture.editor.selection.active = { line, character: declaration.indexOf(token, declaration.indexOf("H[")) };
        await run();
        expect(pickers.at(-1)?.items).toEqual([expect.objectContaining({ label: "Close" })]);
        expect(request).not.toHaveBeenCalled();
      }
      expect(mocks.clipboard).not.toHaveBeenCalled();
      request.mockImplementation(async input => {
        const native = await rust.evaluateInput(input);
        expect(native.localLoopInspectionResult).toEqual(payload(input).localLoopInspectionResult);
        return native;
      });
      fixture.editor.selection.active = { line, character: declaration.indexOf("selected") + 1 };
      await run();
      expect(request).toHaveBeenCalledOnce();
      expect(pickers.at(-1)?.items).toMatchObject([0, 1].map(index => ({
        label: "30", description: "= " + read, detail: "Iteration " + (index + 1) + " (" + index + ")"
      })));
    } finally { await rust.dispose(); }
  });

  it("distinguishes a reached borrowed index after the node budget is exhausted", async () => {
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    try {
      const index = [...Array<string>(20).fill("0"), "1"].join(" + ");
      const source = [...generated, ...suffix("H[" + index + "]#length")];
      source[generated.length] = "for j in range(min: 0, max: 999, step: 1) {";
      const { fixture, run, request, pickers, payload } = setup(source.join("\n"), "en", true, true, true);
      let ts: ReturnType<typeof payload>["localLoopInspectionResult"];
      let native: typeof ts;
      request.mockImplementation(async input => {
        const output = await rust.evaluateInput(input);
        native = output.localLoopInspectionResult;
        ts = payload(input).localLoopInspectionResult;
        return output;
      });
      fixture.editor.selection.active = { line: generated.length + 1,
        character: source[generated.length + 1]!.lastIndexOf("+") };
      await run();
      expect(request).toHaveBeenCalledOnce();
      // 21 literals + 20 additions + property root + authored template and
      // owning loop proof + row identity, all under the one receipt cap.
      const nodesPerRow = 45;
      const retained = Math.floor(20_000 / nodesPerRow);
      for (const receipt of [ts, native]) {
        expect(receipt).toMatchObject({ status: "truncated", failed: false, unreached: false });
        expect(receipt?.rows).toHaveLength(retained);
        expect(receipt?.rows.at(-1)).toMatchObject({
          ordinal: retained - 1, nodes: nodesPerRow, value: { kind: "number", value: 1 }
        });
        expect(receipt!.nodeCount).toBeGreaterThanOrEqual(retained * nodesPerRow);
        expect(receipt!.nodeCount).toBeLessThanOrEqual(20_000);
      }
      expect(native?.rows).toEqual(ts?.rows);
      const picker = pickers[0]!;
      expect(picker.items[20]).toMatchObject({ label: "More…" });
      picker.select(20);
      picker.accept();
      expect(request).toHaveBeenCalledOnce();
      expect(mocks.clipboard).not.toHaveBeenCalled();
    } finally { await rust.dispose(); }
  });

  it("shows the original borrowed literal in a direct distance invocation", async () => {
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    try {
      const body = suffix("distance(G[1], Anchor)");
      const { fixture, run, request, pickers, payload } = setup([...generatedPoints, ...body].join("\n"),
        "en", true, true, true);
      request.mockImplementation(async input => {
        const native = await rust.evaluateInput(input);
        expect(native.localLoopInspectionResult).toEqual(payload(input).localLoopInspectionResult);
        return native;
      });
      fixture.editor.selection.active = { line: generatedPoints.length + 1, character: body[1]!.indexOf("1") };
      await run();
      expect(request).toHaveBeenCalledOnce();
      expect(request.mock.calls[0]?.[0].inspectionSelector).toMatchObject({
        mode: "localRange", selector: { selected: { kind: "const-expression",
          targetPath: [{ role: "geometryArgumentIndex", index: 0 }] } }
      });
      expect(pickers).toHaveLength(1);
      const picker = pickers[0]!;
      expect(picker.items).toMatchObject([0, 1].map(index => ({
        label: "1", description: "= 1", detail: "Iteration " + (index + 1) + " (" + index + ")"
      })));
      picker.select(1);
      picker.accept();
      expect(mocks.clipboard).toHaveBeenCalledExactlyOnceWith("1");
    } finally { await rust.dispose(); }
  });

  it("#2553 admits only the declaration name with a direct dynamic generated point, without an unrelated carry", async () => {
    const read="distance(G[j], Anchor)";
    const ctx=setup([...generatedPoints, ...suffix(read)].join("\n"),"en",true,true,true);
    const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
    if(typeof binary!=="string"||!isAbsolute(binary))throw Error("missing immutable native evaluator");
    const rust=new RustEvaluationProcess(binary);
    ctx.rust.get.mockReturnValue(rust as unknown as typeof ctx.sharedProcess);
    const receipt=vi.spyOn(rust,"requestWithWireReceipt");
    try{
      ctx.fixture.editor.selection.active={line:generatedPoints.length+1,character:10};
      await ctx.run();
      expect(receipt).toHaveBeenCalledOnce();
      expect(ctx.pickers[0]?.items.map(row=>row.copy)).toEqual(["20","40"]);
      const input=receipt.mock.calls[0]![0] as EvaluateDocumentInput;
      expect(input.inspectionSelector).toMatchObject({mode:"localRangeGeneratedInput",selector:{localRange:{requiresExecutionOrdering:true}}});
      ctx.fixture.editor.selection.active={line:generatedPoints.length+1,character:suffix(read)[1]!.indexOf("[j]")+1};
      await ctx.run();
      expect(receipt).toHaveBeenCalledOnce();
      expect(ctx.pickers.at(-1)?.items.every(row=>row.copy===undefined)).toBe(true);
      expect(mocks.clipboard).not.toHaveBeenCalled();
    }finally{rust.dispose();}
  });

  it("does not offer a geometry-only receiver as a scalar child of a finalized carry", async () => {
    const prelude = carried("[1]");
    for (const [read, token] of [
      ["Edge#startAngleDeg", "Edge"], ["lineAngle(Edge#start, Axis#start)", "Edge"]
    ] as const) {
      const body = suffix(read);
      const { fixture, run, request, pickers } = setup([...prelude, ...body].join("\n"), "en", true, true, true);
      fixture.editor.selection.active = { line: prelude.length + 1, character: body[1]!.indexOf(token) + 1 };
      await run();
      expect(request).not.toHaveBeenCalled();
      expect(pickers[0]?.items).toEqual([expect.objectContaining({ label: "Close" })]);
    }
    expect(mocks.clipboard).not.toHaveBeenCalled();
  });

  it("does not fall back to the carry seed when next fails in the real producer", async () => {
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    try {
      const prelude = carried("[1]").map(line => line.replace("startAngle: 40", "startAngle: 1 / 0"));
      const { fixture, run, request, pickers, payload } = setup(
        [...prelude, ...suffix("Edge#startAngleDeg")].join("\n"), "en", true, true, true);
      let native: ReturnType<typeof payload>["localLoopInspectionResult"];
      let reference: typeof native;
      request.mockImplementation(async input => {
        const output = await rust.evaluateInput(input);
        native = output.localLoopInspectionResult;
        reference = payload(input).localLoopInspectionResult;
        return output;
      });
      fixture.editor.selection.active = { line: prelude.length + 1, character: 10 };
      await run();
      expect(request).toHaveBeenCalledOnce();
      expect(native).toEqual(reference);
      expect(native?.rows ?? []).toEqual([]);
      const picker = pickers[0]!;
      expect(picker.items).toMatchObject([{ label: "Close" }]);
      picker.select(0);
      picker.accept();
      expect(mocks.clipboard).not.toHaveBeenCalled();
    } finally { await rust.dispose(); }
  });

  it("does not offer the new lane in a Group-wrapped declaration", async () => {
    const lines = [...generated, "for j in range(min: 0, max: 1, step: 1) {", "  namespace Body {",
      "    const selected: number = H[j]#length", "    point Checked = coordinate(x: selected, y: j)", "  }", "}"];
    const { fixture, run, request, pickers } = setup(lines.join("\n"), "en", true, true, true);
    fixture.editor.selection.active = { line: generated.length + 2, character: 12 };
    await run();
    expect(request).not.toHaveBeenCalled();
    expect(pickers[0]?.items).toEqual([expect.objectContaining({ label: "Close" })]);
  });
});

it.each(["current", "stale input", "stale page"])(
  "#2522 searches all retained rows by exact leaf name in one registered Source picker (%s)", async state => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  const expression = 'if (i == 1) { "B literal" } else { tag }';
  const ctx = setup([
    "nui 1", "module Sample(tag: string) {", "  for i in range(min: 0, max: 21, step: 1) {",
    `    const selected: string = ${expression}`,
    "    text Label = label(anchor: (0, 0), text: selected)",
    "  }", "}",
    'instance A = Sample(tag: "B")', 'instance B = Sample(tag: "100")',
    'instance BB = Sample(tag: "B")', 'instance 後ろ = Sample(tag: "和")'
  ].join("\n"), "en", true, true, true);
  ctx.request.mockImplementation(input => rust.evaluateInput(input));
  ctx.fixture.editor.selection.active = { line: 3, character: 12 };
  try {
    await ctx.run();
    const picker = ctx.pickers[0]!;
    const ordinaryFirstPage = picker.items;
    expect(ctx.request.mock.calls[0]?.[0].inspectionSelector).toMatchObject({ mode: "moduleLoopBatch" });
    expect(ordinaryFirstPage.slice(0, 20).every(item => item.detail?.startsWith("A · "))).toBe(true);
    expect(ordinaryFirstPage[0]).toMatchObject({ label: '"B"', description: `= ${expression}` });
    expect(ordinaryFirstPage[20]?.label).toBe("More…");
    picker.value = "b";
    expect(picker.items).toBe(ordinaryFirstPage);
    picker.value = "100";
    expect(picker.items).toBe(ordinaryFirstPage);

    if (state === "stale input") {
      ctx.fixture.generation++;
      picker.value = " B ";
      expect(picker.dispose).toHaveBeenCalledOnce();
      expect(picker.items).toBe(ordinaryFirstPage);
      expect(ctx.request).toHaveBeenCalledOnce();
      expect(mocks.clipboard).not.toHaveBeenCalled();
      return;
    }
    picker.value = " B ";
    expect(picker.items.slice(0, 20).map(item => item.detail)).toEqual(Array.from({ length: 20 },
      (_, index) => `B · Iteration ${index + 1} (${index})`));
    expect(picker.items.slice(0, 20).every(item => item.label === "B" && item.alwaysShow)).toBe(true);
    expect(picker.items[0]).toMatchObject({ description: `"100" = ${expression}`, copy: "100" });
    expect(picker.items[1]).toMatchObject({ description: `"B literal" = ${expression}`, copy: "B literal" });
    const oldB = picker.items[1]!;
    expect(picker.items[20]?.label).toBe("More…");
    if (state === "stale page") ctx.fixture.generation++;
    picker.select(20);
    picker.accept();
    if (state === "stale page") {
      expect(picker.dispose).toHaveBeenCalledOnce();
      expect(picker.items).toHaveLength(21);
      expect(ctx.request).toHaveBeenCalledOnce();
      expect(mocks.clipboard).not.toHaveBeenCalled();
      return;
    }
    expect(ctx.pickers).toHaveLength(1);
    expect(picker.value).toBe(" B ");
    expect(picker.items).toHaveLength(22);
    expect(picker.activeItems).toEqual([picker.items[20]]);
    expect(picker.items[21]?.detail).toBe("B · Iteration 22 (21)");

    picker.value = "BB";
    expect(picker.items).toHaveLength(21);
    expect(picker.items[0]).toMatchObject({ label: "BB", detail: "BB · Iteration 1 (0)" });
    picker.selectedItems = [oldB];
    picker.accept();
    expect(mocks.clipboard).not.toHaveBeenCalled();
    picker.value = "後ろ";
    expect(picker.items[0]).toMatchObject({ label: "後ろ", copy: "和", detail: "後ろ · Iteration 1 (0)" });
    picker.value = "";
    expect(picker.items).toEqual(ordinaryFirstPage);
    expect(ctx.request).toHaveBeenCalledOnce();

    picker.value = "B";
    picker.select(1);
    picker.accept();
    expect(mocks.clipboard).toHaveBeenCalledExactlyOnceWith("B literal");
    expect(ctx.request).toHaveBeenCalledOnce();
  } finally { await rust.dispose(); }
});
it.each([false,true])("#2160 registered Source proves only the last committed direct generated next, lateFailure=%s", async lateFailure => {
  const measure = "  const Measure: number = Edge#startAngleDeg";
  const lines = [
    "nui 1", 'import "./provider.nui" as defs',
    "curve Seed = bezier(start: (0, 0), end: (20, 5), startAngle: 25, startLength: 12, endAngle: 145, endLength: 8)",
    "module Inner(seed: path, w: number) {",
    "  for i in range(min: 1, max: 2, step: 1) carry Edge: path = seed {",
    `    line H = segment(start: (0, 0), end: (${lateFailure ? "w / (2 - i)" : "w * i"}, 5))`,
    "    next Edge = H", "  }", measure, "}",
    "module Wrapper(seed: path, w: number) {", "  instance Child = Inner(seed: seed, w: w)", "}",
    "instance Caller0 = Wrapper(seed: Seed, w: 20)"
  ];
  const harness = await graphSetup(lines.join("\n"), { language: "en", sources: new Map([["file:///tmp/provider.nui",
    "nui 1\nexport module Spare() {\n point P = coordinate(x: 0, y: 0)\n}"]]) });
  const compiled = harness.authority()?.graphAuthority?.compiled;
  if (!compiled?.document || !compiled.bindingVersions?.immutableForGroups || !compiled.moduleMaterialization) {
    throw new Error("missing root provenance");
  }
  const graph = compiled.moduleRuntimeContext?.graph;
  const artifact = graph?.nodes.get(graph.rootDocumentId)?.artifact;
  const stmt = artifact?.statementIdByStatementIndex.get(8);
  const child = compiled.moduleMaterialization.executionStatements.find(({statement})=>statement.kind==="moduleInstance"&&statement.name==="Child");
  if(!child?.origin||!stmt)throw new Error("missing caller-qualified source identity");
  const measureId=moduleScalarBindingIdFor(child.instancePath,child.origin.moduleDefinitionStatementId,stmt);
  const target = { line: 8, character: measure.indexOf("startAngleDeg")+1 };
  harness.fixture.editor.selection.active=target;
  const found=queryDslEvaluationResult(compiled,target);
  const options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex});
  const plans=[...compiled.bindingVersions.immutableForGroups.values()].flatMap(p=>p.geometryCarries??[]);
  expect(plans).toHaveLength(1);
  expect(plans[0]?.nextTarget).toMatchObject({kind:"forGroupOccurrence",index:null,geometryType:"path"});
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown as string;
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  try{
    const ordinaryTS=evaluationResultToPayload(evaluateElementsReference(compiled.document.elements,options));
    const ordinaryRust=await rust.evaluateInput(buildRustEvaluationInput(compiled.document.elements,options));
    const expectAngle=Math.atan2(5,40)*180/Math.PI;
    for(const payload of [ordinaryTS,ordinaryRust]){
      const rows=payload.forGroupGeneratedRows!;
      expect(rows.map(r=>[r.iterationIndex,r.occurrencePath?.map(p=>p.iterationIndex)] )).toEqual([[0,[0]],[1,[1]]]);
      const terminal=payload.computedScalarBindings?.find(row=>row.bindingId===measureId)?.evaluation;
      if(lateFailure)expect(terminal).toMatchObject({status:"error",issueCode:"evaluation-geometry-property-unavailable"});
      else{if(terminal?.status!=="ok"||terminal.value.kind!=="number")throw new Error("missing terminal");expect(terminal.value.value).toBeCloseTo(expectAngle,10);}
    }
    expect(ordinaryTS.forGroupGeneratedRows).toEqual(ordinaryRust.forGroupGeneratedRows);
    expect(found?.graphLineRead?.selection).toMatchObject({
      kind: "carryProperty", generatedNextTemplateId: plans[0]!.nextTarget.kind === "forGroupOccurrence"
        ? plans[0]!.nextTarget.templateElementId : undefined
    });
    if (!lateFailure) {
      // The real compiler proof still points at an early element; a large
      // potential scan must be refused before any template walk.
      const document = compiled.document;
      expect(queryDslEvaluationResult({
        ...compiled,
        document: {
          ...document,
          elements: [
            ...document.elements,
            ...Array.from({ length: 20_001 }, (_, index) => ({
              ...document.elements[0]!, id: `unrelated-budget-decoy-${index}`
            }))
          ]
        }
      }, target)).toBeNull();
    }
    const selected = evaluateElementsReference(compiled.document.elements, {
      ...options, inspectionSelector: found!.selector, graphLineInspection: found!.graphLineRead
    });
    const selectedValue = readDslEvaluationResult(found!, selected);
    if (lateFailure) expect(selectedValue).toBeNull();
    else {
      expect(selectedValue?.kind).toBe("number");
      if (selectedValue?.kind === "number") expect(selectedValue.value).toBeCloseTo(expectAngle, 10);
    }
    let selectedRust: EvaluationPayload | undefined;
    harness.request.mockImplementation(async input => {
      selectedRust = await rust.evaluateInput(input);
      return selectedRust;
    });
    await harness.run();
    expect(harness.request).toHaveBeenCalledTimes(1);
    if (!selectedRust) throw new Error("missing selected Rust payload");
    const ordinaryPart = (payload: EvaluationPayload): EvaluationPayload => {
      const copy = { ...payload };
      delete copy.inspectionResult;
      return copy;
    };
    expect(ordinaryPart(evaluationResultToPayload(selected))).toStrictEqual(ordinaryTS);
    expect(ordinaryPart(selectedRust)).toStrictEqual(ordinaryRust);
    const picker = harness.pickers.at(-1)!;
    if (lateFailure) {
      expect(selectedRust?.inspectionResult).toEqual(selected.inspectionResult);
      expect(picker.items.map(i => i.label)).toEqual(["Close"]);
      picker.select(0);
      picker.accept();
      expect(mocks.clipboard).not.toHaveBeenCalled();
    } else {
      const tsInspection = selected.inspectionResult;
      const rustInspection = selectedRust?.inspectionResult;
      expect(rustInspection?.status).toBe("ok");
      if (tsInspection?.status !== "ok" || rustInspection?.status !== "ok") {
        throw new Error("missing successful selected inspection");
      }
      expect(rustInspection.selector).toEqual(tsInspection.selector);
      expect(tsInspection.nodes).toHaveLength(1);
      expect(rustInspection.nodes).toHaveLength(1);
      const tsNode = tsInspection.nodes[0]!;
      const rustNode = rustInspection.nodes[0]!;
      expect(rustNode.path).toEqual(tsNode.path);
      expect(rustNode.span).toEqual(tsNode.span);
      for (const result of [rustInspection.ownerRoot, rustNode.value]) {
        expect(result.kind).toBe("number");
        if (result.kind !== "number") throw new Error("missing selected angle");
        expect(result.value).toBeCloseTo(expectAngle, 10);
      }
      expect(picker.items).toHaveLength(1);
      const label = picker.items[0]!.label;
      expect(Number(label)).toBeCloseTo(expectAngle, 9);
      picker.select(0);
      picker.accept();
      await vi.waitFor(() => expect(mocks.clipboard).toHaveBeenCalledExactlyOnceWith(label));
      const wire = harness.request.mock.calls[0]![0];
      const proof = wire.moduleMaterialization?.selectedGraphLineProof;
      if (proof?.selection.kind !== "carryProperty") throw new Error("missing selected carry witness");
      const wrong = await rust.evaluateInput({
        ...wire, moduleMaterialization: { ...wire.moduleMaterialization!, selectedGraphLineProof: {
          ...proof, selection: { ...proof.selection, generatedNextTemplateId: proof.elementId }
        } }
      });
      const refused = wrong.inspectionResult;
      expect(refused?.status).toBe("unavailable");
      expect(wrong).toEqual({ ...selectedRust!, inspectionResult: refused });
    }
  }finally{await rust.dispose();}
});

it.each([
  { x: "distance(A, B) + offset + i", lowering: "legacy", variable: "offset", expected: "-12" },
  { x: "offset + i", lowering: "legacy", variable: "offset", expected: "-12" },
  { x: "distance(A, B) + offset", lowering: "typed", variable: "offset", expected: "-12", ordered: true },
  { x: "offset", lowering: "typed", variable: "offset", expected: "-12" },
  { x: "distance(A, B) + offset", lowering: "typed", variable: "offset", expected: "-12" },
  { x: "other", lowering: "typed", variable: "other", expected: "-17" },
  { x: "offset", lowering: "typed", variable: "offset", expected: "-12", caretEdge: "terminal" },
  { x: "offset", lowering: "typed", variable: "offset", expected: "-12", caretEdge: "start" },
  { x: "i + offset", lowering: "legacy", variable: "offset", expected: "-12", caretEdge: "terminal" },
  { x: "offset + i", lowering: "legacy", variable: "offset", expected: "-12", caretEdge: "terminal" }
])("#2590 registered repeated-range reference $x ($lowering, ordered=$ordered, caret=$caretEdge)",
async ({ x, lowering, variable, expected, ordered, caretEdge }) => {
  const rust = createRustStdioParityClient(process.cwd(), {
    prebuiltBinaryPath: inject("rustStdioParityBinaryPath" as never) as unknown as string
  });
  const lines = [
    "nui 1", "// 縫い代🧵", "point A = coordinate(x: 0, y: 0)", "point B = coordinate(x: 0, y: 3)",
    "const offset: number = -12", "const other: number = -17",
    "for i in range(min: 0, max: 1, step: 1) {", `  point Q = coordinate(x: ${x}, y: i)`, "}",
    ...(ordered ? ["for j in range(min: 0, max: 0, step: 1) carry tally: number = 0 {", "  next tally = tally + 1", "}"] : [])
  ];
  const text = lines.join("\r\n");
  const session = createLanguageAnalysisSession(text, { stagedRootScalarReferenceRoles: true });
  const compiled = session.runtimeEvaluationSnapshot()?.compiled;
  if (!compiled) throw Error("missing exact compiled source");
  expect(Boolean(compiled.bindingVersions?.requiresExecutionOrdering)).toBe(Boolean(ordered));
  const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined });
  const wire = buildRustEvaluationInput(compiled.document.elements, options);
  const template = compiled.document.elements.find(element => element.name === "Q")!;
  const numeric = wire.scalarExpressionPayload?.numericBindings.find(entry => entry.parameterKey === "x" && entry.elementId === template.id);
  expect(numeric).toBeDefined();
  expect(numeric!.typedExpression ? "typed" : "legacy").toBe(lowering);
  try {
    const reference = evaluateElementsReference(compiled.document.elements, options);
    const { fixture, run, request, pickers, replaceSession } = setup(text, "en", true, true, true);
    replaceSession(session);
    request.mockImplementation(async input => {
      expect(input).toEqual(wire);
      const result = await rust.evaluateInput(input);
      expect(result.errors).toEqual([]);
      const rows = result.forGroupGeneratedRows?.filter(row => row.templateElementId === template.id) ?? [];
      expect(rows).toHaveLength(2);
      for (const row of rows) {
        expect(result.computedGeometry.find(shape => shape.elementId === row.generatedElementId))
          .toEqual(reference.computedGeometry.get(row.generatedElementId));
      }
      return result;
    });
    const character = lines[7]!.indexOf(variable) + (caretEdge === "terminal" ? variable.length : caretEdge === "start" ? 0 : 2);
    fixture.editor.selection.active = { line: 7, character };
    await run();
    expect(request).toHaveBeenCalledTimes(1);
    const picker = pickers.at(-1)!;
    expect(picker.items).toEqual([{ label: expected, description: `= ${variable}`, copy: expected }]);
    picker.select(0);
    picker.accept();
    await vi.waitFor(() => expect(mocks.clipboard).toHaveBeenCalledExactlyOnceWith(expected));
  } finally {
    await rust.dispose();
  }
});

it.each(["operator", "attached operator", "outside", "iteration", "shadowed", "lazy reference", "later error", "missing point", "missing binding", "stale selection"] as const)(
  "#2590 registered command fails closed for %s", async mode => {
    const denied = ["operator", "attached operator", "outside", "iteration", "shadowed", "lazy reference"].includes(mode);
    const x = mode === "lazy reference" ? "if (false) { offset } else { 5 }" :
      mode === "attached operator" ? "offset+i" : "distance(A, B) + offset + i";
    const y = mode === "later error" ? "1 / (1 - i)" : "i";
    const lines = [
      "nui 1", "point A = coordinate(x: 0, y: 0)", "point B = coordinate(x: 0, y: 3)", "const offset: number = -12",
      "for i in range(min: 0, max: 1, step: 1) {",
      ...(mode === "shadowed" ? ["  const offset: number = -7"] : []),
      `  point Q = coordinate(x: ${x}, y: ${y})`, "}"
    ];
    const line = lines.length - 2;
    const point = lines[line]!;
    const character = mode === "operator" ? point.indexOf("+ offset") : mode === "iteration" ? point.lastIndexOf("+ i") + 2 :
      mode === "attached operator" ? point.indexOf("+") : mode === "outside" ? point.indexOf("offset") - 1 : point.indexOf("offset") + 2;
    const { fixture, run, request, pickers } = setup(lines.join("\r\n"), "en", true, true, true);
    fixture.editor.selection.active = { line, character };
    const rust = denied ? undefined : createRustStdioParityClient(process.cwd(), {
      prebuiltBinaryPath: inject("rustStdioParityBinaryPath" as never) as unknown as string
    });
    try {
      const captured: EvaluationPayload[] = [];
      if (rust) request.mockImplementation(async input => {
        const result = await rust.evaluateInput(input);
        captured.push(result);
        if (mode === "stale selection") fixture.editor.selection.active = { line, character: 2 };
        const generated = result.forGroupGeneratedRows?.find(row => row.iterationIndex === 0);
        if (mode === "missing point") return {
          ...result, computedGeometry: result.computedGeometry.filter(geometry => geometry.elementId !== generated?.generatedElementId)
        };
        if (mode === "missing binding") return { ...result, computedScalarBindings: [] };
        return result;
      });
      await run();
      expect(request).toHaveBeenCalledTimes(denied ? 0 : 1);
      if (mode === "later error") {
        const first = captured[0]?.forGroupGeneratedRows?.find(row => row.iterationIndex === 0);
        expect(captured[0]?.computedGeometry.find(geometry => geometry.elementId === first?.generatedElementId)?.kind).toBe("point");
        expect(captured[0]?.errors.length).toBeGreaterThan(0);
      }
      const picker = pickers.at(-1)!;
      if (mode === "stale selection") expect(picker.hide).toHaveBeenCalled();
      else expect(picker.items).toEqual([{ label: "Close", detail: expect.any(String) }]);
      picker.select(0);
      picker.accept();
      expect(mocks.clipboard).not.toHaveBeenCalled();
    } finally {
      await rust?.dispose();
    }
  }
);
const graphExampleInspectionFixture2824 = (mode: "one" | "zero" | "two" | "coeff" | "coeff-left" | "compact" | "namespace" | "indirect" | "root") => [
  "nui 1", 'import "./parts.nui" as lib', "module Pattern() {",
  "  instance Imported = lib::Mark()",
  "  point O = coordinate(x: 0, y: 0)",
  "  point Y = coordinate(x: 0, y: 10)",
  "  point XNeg = coordinate(x: -10, y: 0)",
  "  const Straight: number = angle(O, Y)",
  "  const Right: number = angle(O, XNeg)",
  "  line Rail = segment(start: O, end: (10, 0))",
  "  point Offset = tangentOffset(line: Rail, base: O, angle: 90, distance: 5)",
  "  const Frozen: point = tangentOffset(line: Rail, base: O, angle: 90, distance: 5)",
  `  curve C = bezier(start: O, end: Y, startAngle: ${mode === "coeff" ? "Straight * 2 - Right"
    : mode === "coeff-left" ? "2 * Straight - Right" : mode === "compact" ? "Straight-Right" : "Straight - Right"}, startLength: ${mode === "compact" ? "-2" : "2"}, endAngle: 180, endLength: 2)`,
  "  point Consume = from(source: Frozen)",
  "  move Rail(from: (0, 0), to: (20, 30))",
  "  move C(from: (0, 0), to: (0, 0), angleDeg: 90)",
  "}",
  ...(mode === "indirect" ? ["module Wrapper() {", "  instance Nested = Pattern()", "}", "example {", "  instance Demo = Wrapper()", "}"]
    : mode === "root" ? ["instance Demo = Pattern()"] : mode === "zero" ? [] : [
    "example {", "  instance Demo = Pattern()", ...(mode === "two" ? ["  instance Other = Pattern()"] : []), "}"
  ])
];

const graphExampleCarets2824 = [[7,"Straight"],[7,"angle"],[8,"Right"],[8,"angle"],
  [12,"startAngle"],[12,"-"],[12,"Straight"],[12,"Right"],[10,"tangentOffset"],[11,"tangentOffset"]] as const;
const select2824 = (lines: string[], [line, token]: readonly [number, string]) =>
  ({line, character: lines[line]!.indexOf(token) + (token.length === 1 ? 0 : 1)});

it.each(["one", "zero", "two", "coeff", "coeff-left", "compact", "namespace", "indirect", "root"] as const)("#2824 registered current graph inspection %s", async mode => {
  const lines = graphExampleInspectionFixture2824(mode);
  if (mode === "namespace") {
    const end = lines.indexOf("}");
    lines.splice(4, end - 4, "  namespace N {", ...lines.slice(4, end).map(line => "  " + line), "  }");
  }
  const h = await graphSetup(lines.join("\n"));
  const compiled = h.authority()?.graphAuthority?.compiled;
  if (!compiled?.document) throw new Error("No graph compiled");
  expect(compiled.diagnostics).toEqual([]);
  const rust = new RustEvaluationProcess(inject("rustStdioParityBinaryPath" as never) as unknown as string);
  h.rust.get.mockReturnValue(rust as unknown as typeof h.sharedProcess);
  try {
    const options = buildEvaluationOptions({compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex});
    const wire = buildRustEvaluationInput(compiled.document.elements, options);
    const ordinary = await rust.request(wire) as EvaluationPayload;
    expect(ordinary.errors).toEqual([]);
    const admitted = mode !== "zero" && mode !== "two" && mode !== "root" && mode !== "indirect";
    const nativeRequest = rust.requestWithWireReceipt.bind(rust);
    const request = vi.spyOn(rust, "requestWithWireReceipt").mockImplementation((input, invocation) => {
      if (admitted) expect(input).toEqual(wire);
      return nativeRequest(input, invocation);
    });
    expect(request).not.toHaveBeenCalled();
    const difference = mode.startsWith("coeff") ? "0" : "-90";
    const expected = ["90","90","180","180",difference,difference,"90","180"];
    for (const [index, cell] of graphExampleCarets2824.entries()) {
      const before = request.mock.calls.length;
      h.fixture.editor.selection.active = select2824(lines, [cell[0] + (mode === "namespace" ? 1 : 0), cell[1]]);
      await h.run();
      const picker = h.pickers.at(-1)!;
      const rows = picker.items.flatMap(row => row.copy === undefined ? [] : [row.copy]);
      if (admitted) {
        expect(request.mock.calls.length - before).toBe(1);
        if (index < 8) expect(rows).toEqual([expected[index]]);
        else {
          expect(rows).toHaveLength(3);
          expect(Number(rows[1])).toBeCloseTo(0, 10);
          expect(rows[2]).toBe("5");
        }
        const previousCopies = mocks.clipboard.mock.calls.length;
        picker.select(0);
        picker.accept();
        await vi.waitFor(() => expect(mocks.clipboard.mock.calls.length).toBe(previousCopies + 1));
        expect(mocks.clipboard.mock.calls.at(-1)).toEqual([rows[0]]);
      } else {
        expect(rows).toEqual([]);
        if (mode !== "root") expect(request.mock.calls.length - before).toBe(0);
        picker.esc();
      }
    }
    expect(h.fixture.editor.document.getText()).toBe(lines.join("\n"));
  } finally { rust.dispose(); }
});

it.each(["missing-history","wrong-history","missing-base","wrong-angle","wrapped-angle","wrong-stage","missing-point","wrong-point","wrong-const-point",
  "wrong-const-owner","missing-instance","evaluation-error","detached-wire","wrong-invocation","retired-process","stale-before","stale-result","stale-source","stale-copy","cancel"] as const)(
  "#2824 registered receipt refusal %s", async fault => {
    const lines = graphExampleInspectionFixture2824("one");
    const h = await graphSetup(lines.join("\n"));
    const rust = new RustEvaluationProcess(inject("rustStdioParityBinaryPath" as never) as unknown as string);
    h.rust.get.mockReturnValue(rust as unknown as typeof h.sharedProcess);
    try {
      const nativeRequest = rust.requestWithWireReceipt.bind(rust);
      const corrupt = (payload: EvaluationPayload): EvaluationPayload => {
        switch (fault) {
          case "missing-history": return {...payload, computedScalarBindingVersions: []};
          case "wrong-history": return {...payload, computedScalarBindingVersions:
            payload.computedScalarBindingVersions?.map(row => ({...row, statementId:"other"}))};
          case "missing-base": return {...payload, preMutationGeometry:
            payload.preMutationGeometry?.filter(row => row.name !== "C")};
          case "wrong-angle": return {...payload, preMutationGeometry: payload.preMutationGeometry?.map(row =>
            row.kind === "bezierCurve" && row.name === "C" ? {...row,startHandleAngleDeg:0} : row)};
          case "missing-point": return {...payload, preMutationGeometry:
            payload.preMutationGeometry?.filter(row => row.name !== "Offset")};
          case "wrong-const-owner": return {...payload, computedGeometryValues: payload.computedGeometryValues?.map(row =>
            ({...row,occurrence:{...row.occurrence,instancePath:["different-instance"]}}))};
          case "missing-instance": return {...payload, instanceBaseGeometry: []};
          case "evaluation-error": return {...payload, errors: [{elementId:"other",elementName:"Other",missingDependencyId:"missing",message:"failure"}]};
          case "stale-source": h.retire(); return payload;
          case "wrapped-angle": return {...payload, preMutationGeometry: payload.preMutationGeometry?.map(row =>
            row.kind === "bezierCurve" && row.name === "C" ? {...row,startHandleAngleDeg:row.startHandleAngleDeg+360} : row)};
          case "wrong-stage": return {...payload, preMutationGeometry: payload.preMutationGeometry?.map(row =>
            row.name === "C" ? payload.computedGeometry.find(final => final.elementId === row.elementId)! : row)};
          case "wrong-point": return {...payload, preMutationGeometry: payload.preMutationGeometry?.map(row =>
            row.kind === "point" && row.name === "Offset" ? {...row,x:123,y:456} : row)};
          case "wrong-const-point": return {...payload, computedGeometryValues: payload.computedGeometryValues?.map(row =>
            row.value.kind === "point" ? {...row,value:{kind:"point",x:123,y:456}} : row)};
          default: return payload;
        }
      };
      vi.spyOn(rust, "requestWithWireReceipt").mockImplementation(async (input, invocation) => {
        const wire = await nativeRequest(input, fault === "wrong-invocation" ? {} : invocation);
        if (fault === "detached-wire") return {...wire};
        if (fault === "retired-process") rust.dispose();
        // Modify the actual decoded response object, leaving request identity
        // unchanged. The retained raw native wire must detect the discrepancy.
        Object.assign(wire.payload as EvaluationPayload, corrupt(wire.payload as EvaluationPayload));
        return wire;
      });
      const cell = ["missing-base","wrong-angle","wrapped-angle","wrong-stage"].includes(fault) ? graphExampleCarets2824[4]
        : ["missing-point","wrong-point"].includes(fault) ? graphExampleCarets2824[8] : ["wrong-const-owner","wrong-const-point"].includes(fault) ? graphExampleCarets2824[9]
        : graphExampleCarets2824[0];
      h.fixture.editor.selection.active = select2824(lines, cell);
      if (fault === "stale-before") h.verifySaved.mockResolvedValueOnce(false);
      if (fault === "stale-result") h.verifySaved.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
      const previousCopies = mocks.clipboard.mock.calls.length;
      await h.run();
      const picker = h.pickers.at(-1)!;
      if (fault === "stale-copy" || fault === "cancel") {
        expect(picker.items[0]?.copy).toBe("90");
        if (fault === "stale-copy") {
          h.verifySaved.mockResolvedValueOnce(false);
          picker.select(0);
          picker.accept();
          await vi.waitFor(() => expect(h.verifySaved).toHaveBeenCalledTimes(3));
        } else picker.esc();
      } else {
        expect(picker.items.flatMap(row => row.copy === undefined ? [] : [row.copy])).toEqual([]);
        picker.esc();
      }
      expect(mocks.clipboard.mock.calls.length).toBe(previousCopies);
      expect(h.fixture.editor.document.getText()).toBe(lines.join("\n"));
    } finally { rust.dispose(); }
  }
);

describe("#3292 ordinary operand inspection under independent root materialization", () => {
  it.each([
    ["no condition", []],
    ["literal", ["if(true){", "  point Branch = coordinate(x: 1, y: 2)", "}"]],
    ["property", ["if(A#x>1){", "  point Branch = coordinate(x: 1, y: 2)", "}"]],
    ["measurement", ["if(distance(A,B)>1){", "  point Branch = coordinate(x: 1, y: 2)", "}"]],
    ["false measurement", ["if(distance(A,B)<1){", "  point Branch = coordinate(x: 1, y: 2)", "}"]],
    ["short circuit", ["if(false && distance(A,B)>1){", "  point Branch = coordinate(x: 1, y: 2)", "}"]],
    ["immutable geometry", ["const Spare: point = coordinate(x: 8, y: 9)"]],
    ["unrelated runtime error", ["const Spare: point = coordinate(x: 8, y: 9)", "point Bad = coordinate(x: 1/0, y: 1)"]]
  ] as const)("%s retains exact point, line and endpoint rows/copies with one ordinary native evaluation", async (mode, suffix) => {
    const lines = ["nui 1", "point A = coordinate(x: 4, y: 6)", "point B = coordinate(x: 4, y: 16)",
      "namespace N {", "  point C = coordinate(x: 8, y: 9)", "}",
      "line L = segment(start: A, end: B)", "line V = segment(start: (0, 11), end: (10, 11))",
      "line Q = segment(start: N::C, end: ::B)", "point Offset = offset(from: A, dx: 1, dy: 2)",
      "point Polar = polar(from: A, angle: 0, distance: 10)", "point Half = between(start: A, end: B, ratio: 0.5)",
      "point Cross = intersection(line1: L, line2: V)", "point At = onLine(from: L, distance: 2)",
      "point AtEnd = onLine(from: L#end, distance: 2)", "line Derived = segment(start: L#start, end: (8, 6))", ...suffix];
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    try {
      const source = lines.join("\r\n");
      const { fixture, run, request, payload, pickers } = setup(source, "en", true);
      request.mockImplementation(async input => {
        expect(input.inspectionSelector).toBeUndefined();
        const native = await rust.evaluateInput(input);
        const reference = payload(input);
        // Ordinary evaluation remains unchanged; hold the compiler input fixed
        // and compare the publications of both evaluators, not picker text alone.
        const geometry = (result: EvaluationPayload) => result.computedGeometry
          .filter(row => row.kind === "point" || row.kind === "line")
          .map(row => row.kind === "point" ? [row.elementId, row.kind, row.x, row.y] : [row.elementId, row.kind, row.start, row.end])
          .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
        expect(geometry(native)).toEqual(geometry(reference));
        if (mode === "unrelated runtime error") expect(native.errors.map(error => error.elementName)).toContain("Bad");
        else expect(native.errors).toEqual([]);
        return native;
      });
      const cells = [
        [6, "A", ["(4, 6)", "4", "6"]], [8, "N::C", ["(8, 9)", "8", "9"]],
        [8, "::B", ["(4, 16)", "4", "16"]], [9, "A", ["(4, 6)", "4", "6"]],
        [10, "A", ["(4, 6)", "4", "6"]], [11, "A", ["(4, 6)", "4", "6"]],
        [12, "L", ["10 mm", "(4, 6)", "(4, 16)"]],
        [13, "L", ["10 mm", "(4, 6)", "(4, 16)"]],
        [14, "L#end", ["(4, 16)", "4", "16"]], [15, "L#start", ["(4, 6)", "4", "6"]]
      ] as const;
      for (const [line, token, labels] of cells) {
        const previous = request.mock.calls.length;
        fixture.editor.selection.active = { line, character: lines[line]!.lastIndexOf(token) + 1 };
        await run();
        const picker = pickers.at(-1)!;
        expect(picker.items.slice(0, 3).map(item => item.label)).toEqual(labels);
        const point = !labels[0].endsWith(" mm");
        if (point) expect(picker.items.map(item => item.description)).toEqual(["= Coordinates", "= x", "= y"]);
        picker.select(point ? 2 : 0);
        picker.accept();
        expect(mocks.clipboard).toHaveBeenLastCalledWith(point ? labels[2] : "10");
        expect(request).toHaveBeenCalledTimes(previous + 1);
      }
      expect(fixture.editor.document.getText()).toBe(source);
    } finally { await rust.dispose(); }
  });
});

it.each([false, true].flatMap(ordered => ["TS", "Rust"].map(engine => ({ordered, engine}))))("#2150 displays one actual property value with the registered Source command ($ordered/$engine)", async ({ordered, engine}) => {
  const provided = engine === "Rust" ? inject("rustStdioParityBinaryPath" as never) as unknown : null;
  if (engine === "Rust" && (typeof provided !== "string" || !isAbsolute(provided))) throw new Error("missing immutable native");
  const rust = typeof provided === "string" ? createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: provided }) : null;
  try {
    const offset = "line P=offset(sources:[AB],distance:5,side:@right,closed:on,suppressTrimWarnings:AB#length > 0)";
    const image = 'image I=image(source:if(on){""}else{"ignored.png"},origin:(0,0),naturalWidthPx:30,naturalHeightPx:15,sourceDpi:300,scale:1)';
    const failed = "line Bad=offset(sources:[AB,CD],distance:5,side:@right,closed:false)";
    const lines = ["nui 1", "const on: boolean = true",
      ...(ordered ? ["for i in range(min:0,max:0,step:1) carry total:number=0 {", "next total=total+1", "}"] : []),
      "namespace N {", "line AB=segment(start:(0,0),end:(10,0))", "line CD=segment(start:(30,30),end:(40,30))",
      offset, image, failed, "}"];
    const { fixture, run, pickers, request } = setup(lines.join("\n"));
    if (rust) request.mockImplementation(input => rust.evaluateInput(input));
    for (const [line, token, value, expression, key] of [
      [offset, "closed:", "true", "on", "closed"],
      [offset, "suppressTrimWarnings:", "true", "AB#length > 0", "suppressTrimWarnings"],
      [offset, "#length", "10", "AB#length", "suppressTrimWarnings"],
      [image, "source:", '""', 'if(on){""}else{"ignored.png"}', "sourcePath"]
    ]) {
      fixture.editor.selection.active = { line: lines.indexOf(line!), character: line!.indexOf(token!) + 1 };
      const prior = request.mock.calls.length;
      await run();
      expect(request).toHaveBeenCalledTimes(prior + 1);
      expect(request.mock.calls[prior]?.[0].inspectionSelector).toMatchObject({ ownerKind: "drawableProperty", parameterKey: key, mode: ordered ? "ordered" : "ordinary" });
      const picker = pickers.at(-1)!;
      expect(picker.items.map(item => [item.label, item.description])).toEqual([[token === "#length" ? "10 mm" : value, token === "#length" ? "= Line length (AB#length)" : "= " + expression]]);
      picker.select(0);
      picker.accept();
      expect(mocks.clipboard).toHaveBeenLastCalledWith(value === '""' ? "" : value);
    }
    for (const [line, token] of [[image, "ignored.png"], [failed, "closed:"]]) {
      fixture.editor.selection.active = { line: lines.indexOf(line!), character: line!.indexOf(token!) + 1 };
      const prior = request.mock.calls.length;
      await run();
      expect(request).toHaveBeenCalledTimes(prior + 1);
      expect(pickers.at(-1)!.items).toHaveLength(1);
      expect(pickers.at(-1)!.items[0]).toMatchObject({ label: "Close" });
    }
    expect(mocks.clipboard).toHaveBeenCalledTimes(4);
  } finally { await rust?.dispose(); }
});

it("#2150 accepts explicit literal properties without a scalar program or a second fallback request", async () => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable native");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  const line = "line P=offset(sources:[AB],distance:5,side:@right,closed:false,suppressTrimWarnings:true)";
  const image = 'image I=image(source:"",origin:(0,0),naturalWidthPx:30,naturalHeightPx:15,sourceDpi:300,scale:1)';
  const lines = ["nui 1", "line AB=segment(start:(0,0),end:(10,0))", line, image,
    "line Default=offset(sources:[AB],distance:5,side:@right)"];
  try {
    const { fixture, run, pickers, request } = setup(lines.join("\n"));
    request.mockImplementation(input => rust.evaluateInput(input));
    for (const [index, token, label, copy] of [
      [2,"closed:","false","false"], [2,"suppressTrimWarnings:","true","true"], [3,"source:",'""',""]
    ] as const) {
      fixture.editor.selection.active = { line:index, character:lines[index]!.indexOf(token)+1 };
      await run();
      expect(request.mock.lastCall?.[0].inspectionSelector).toMatchObject({ownerKind:"drawableProperty",sourceKind:"literal"});
      const picker=pickers.at(-1)!;
      expect(picker.items[0]).toMatchObject({label,copy});
      picker.select(0);picker.accept();
      expect(mocks.clipboard).toHaveBeenLastCalledWith(copy);
    }
    expect(request).toHaveBeenCalledTimes(3);
    fixture.editor.selection.active = {line:4,character:lines[4]!.length+2};
    await run();
    expect(request).toHaveBeenCalledTimes(3);
    request.mockRejectedValueOnce(new Error("native unavailable"));
    fixture.editor.selection.active={line:3,character:lines[3]!.indexOf("source:")+1};
    await run();
    expect(request).toHaveBeenCalledTimes(4);
    expect(pickers.at(-1)!.items[0]).toMatchObject({label:"Close"});
    expect(mocks.clipboard).toHaveBeenCalledTimes(3);
  } finally { await rust.dispose(); }
});

it("#2150 observes the ordinary Root property even beside an actual Module instance", async () => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable native");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  const line = "line P=offset(sources:[AB],distance:5,side:@right,closed:on)";
  const lines = ["nui 1","const on:boolean=true","line AB=segment(start:(0,0),end:(10,0))",line,
    "module M(on:boolean=true) {","line CD=segment(start:(0,0),end:(10,0))",
    "line I=offset(sources:[CD],distance:5,side:@right,closed:on)","export { I:I }","}","instance Use=M()"];
  try {
    const { fixture, run, pickers, request } = setup(lines.join("\n"), "en", true);
    request.mockImplementation(input=>rust.evaluateInput(input));
    fixture.editor.selection.active={line:3,character:line.indexOf("closed:")+1};
    await run();
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.lastCall?.[0].moduleMaterialization?.instances).toHaveLength(1);
    expect(request.mock.lastCall?.[0].inspectionSelector).toMatchObject({ownerKind:"drawableProperty",sourceKind:"binding"});
    expect(pickers.at(-1)!.items).toEqual([{label:"true",description:"= on",copy:"true"}]);
    pickers.at(-1)!.select(0);
    pickers.at(-1)!.accept();
    expect(mocks.clipboard).toHaveBeenCalledExactlyOnceWith("true");
  } finally { await rust.dispose(); }
});

describe("#1948 registered Source output numeric inspection",()=>{
  const lines=["nui 1","const factor:number=2","namespace G {","line AB=segment(start:(0,0),end:(10,0))","}",
    "group GSet=G::*","layout L(scale:factor + 1) {","place GSet(at: (","factor + 1,","factor + 1",
    "),scale:factor * 2,angle:factor - 92)","}","svg S(layout:L,layers:[default],margin:factor + 1)",
    "print P(layout:L,layers:[default],paper:a4,overlap:factor + 1)"];
  it.each([[6,"+","scale","3"],[8,"+","at:x","3"],[9,"+","at:y","3"],[10,"*","scale","4"],
    [10,"-","angle","-90"],[12,"+","margin","3"],[13,"+","overlap","3"],[10,"92","angle","92"]] as const)(
    "shows exact output argument at line %s without opening output",async(line,token,key,value)=>{
      const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
      if(typeof binary!=="string"||!isAbsolute(binary))throw new Error("missing immutable Rust binary");
      const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
      const producer=vi.spyOn(outputInspection,"evaluateOutputNumericInspection");
      const expression=vi.spyOn(outputScalarEvaluator,"evaluateTypedExpression");
      const plan=vi.spyOn(outputInspection,"buildOutputPlan");
      const evaluatePlan=vi.spyOn(outputInspection,"evaluateOutputPlan");
      try{
        const {fixture,run,request,pickers}=setup(lines.join("\n"),"en",true,true,true);
        request.mockImplementation(input=>rust.evaluateInput(input));
        fixture.editor.selection.active={line,character:lines[line]!.indexOf(token)};
        await run();
        expect(request).toHaveBeenCalledOnce();
        expect(request.mock.calls[0]?.[0]).not.toHaveProperty("inspectionSelector");
        expect(producer).toHaveBeenCalledOnce();
        expect(producer.mock.calls[0]?.[1].selector.parameterKey).toBe(key);
        expect(expression).toHaveBeenCalledOnce();
        expect(plan).not.toHaveBeenCalled();
        expect(evaluatePlan).not.toHaveBeenCalled();
        expect(pickers[0]!.items).toHaveLength(1);
        expect(pickers[0]!.items[0]).toMatchObject({label:value});
        expect(mocks.clipboard).not.toHaveBeenCalled();
        pickers[0]!.select(0);pickers[0]!.accept();
        expect(mocks.clipboard).toHaveBeenCalledExactlyOnceWith(value);
      }finally{producer.mockRestore();expression.mockRestore();plan.mockRestore();evaluatePlan.mockRestore();await rust.dispose();}
    });
  it.each(["failure","stale","caret","editor","cancel","echo","stale copy","stale numeric","numeric throw"] as const)("withholds copy on %s",async fault=>{
    const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
    if(typeof binary!=="string"||!isAbsolute(binary))throw new Error("missing immutable Rust binary");
    const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
    const real=outputInspection.evaluateOutputNumericInspection;
    const producer=vi.spyOn(outputInspection,"evaluateOutputNumericInspection");
    try{
      const {fixture,run,request,pickers}=setup(lines.join("\n"),"en",true,true,true);
      if(fault==="failure")request.mockRejectedValueOnce(new Error("transport failed"));
      else request.mockImplementation(async input=>{
        const native=await rust.evaluateInput(input);
        if(fault==="stale")fixture.doc.version++;
        if(fault==="caret")fixture.editor.selection.active={line:1,character:6};
        if(fault==="editor")fixture.active=false;
        if(fault==="cancel")pickers[0]!.hide();
        return native;
      });
      if(fault==="echo")producer.mockImplementation((...args)=>{
        const result=real(...args);
        if(result?.status!=="ok")throw new Error("missing result");
        return {...result,selector:{...result.selector,parameterKey:"scale"}};
      });
      if(fault==="stale numeric")producer.mockImplementation((...args)=>{
        const result=real(...args);fixture.doc.version++;return result;
      });
      if(fault==="numeric throw")producer.mockImplementation(()=>{throw new Error("selected numeric evaluation failed");});
      fixture.editor.selection.active={line:10,character:lines[10]!.indexOf("-")};
      await run();
      expect(request).toHaveBeenCalledOnce();
      if(fault==="failure"||fault==="stale"||fault==="caret"||fault==="editor"||fault==="cancel")expect(producer).not.toHaveBeenCalled();
      else expect(producer).toHaveBeenCalledOnce();
      if(fault==="stale copy"){
        expect(pickers[0]!.items[0]).toMatchObject({label:"-90"});
        fixture.doc.version++;
      }
      if(pickers[0]!.items.length){pickers[0]!.select(0);pickers[0]!.accept();}
      expect(mocks.clipboard).not.toHaveBeenCalled();
    }finally{producer.mockRestore();await rust.dispose();}
  });
  it.each(["drawable","immutable"] as const)("does not publish output inspection from actual failed %s geometry",async failure=>{
    const lines=failure==="immutable"?["nui 1","line Base=segment(start:(0,0),end:(10,0))",
      "const lines:line[]=[Base]","const mapped:path[]=for item in lines { item }",
      "const Same:point=intersection(line1:mapped[0],line2:mapped[0])","layout L(scale:1 + 2) {","}"]:
      ["nui 1","line Base=segment(start:(0,0),end:(10,0))","line Parallel=segment(start:(0,2),end:(10,2))",
      "point Fail=intersection(line1:Base,line2:Parallel)","layout L(scale:1 + 2) {","}"];
    const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
    if(typeof binary!=="string"||!isAbsolute(binary))throw new Error("missing immutable Rust binary");
    const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
    const resolver=vi.spyOn(outputScalarEvaluator,"evaluateTypedExpression");
    try{
      const {fixture,run,request,pickers}=setup(lines.join("\n"),"en",true,true,true);
      let actual:EvaluationPayload|undefined;
      request.mockImplementation(async input=>actual=await rust.evaluateInput(input));
      const line=lines.length-2;
      fixture.editor.selection.active={line,character:lines[line]!.indexOf("+")};
      await run();
      expect(request).toHaveBeenCalledOnce();
      if(failure==="immutable"){
        expect(actual?.errors).toEqual([]);expect(actual?.geometryValueErrors).toHaveLength(1);
      }else expect(actual?.errors).toHaveLength(1);
      expect(resolver).not.toHaveBeenCalled();
      expect(pickers[0]!.items).toEqual([expect.objectContaining({label:"Close"})]);
      expect(mocks.clipboard).not.toHaveBeenCalled();
    }finally{resolver.mockRestore();await rust.dispose();}
  });
  it("does no numeric/document evaluation when registering or changing ordinary Source/caret without invocation",()=>{
    const resolve=vi.spyOn(outputScalarEvaluator,"evaluateTypedExpression");
    const producer=vi.spyOn(outputInspection,"evaluateOutputNumericInspection");
    const build=vi.spyOn(outputInspection,"buildOutputPlan");
    try{
      const {fixture,request,pickers}=setup(lines.join("\n"),"en",true,true,true);
      fixture.editor.selection.active={line:10,character:lines[10]!.indexOf("-")};
      mocks.selection.emit();
      fixture.doc.version++;
      mocks.changed.emit({document:fixture.doc as unknown as vscode.TextDocument});
      mocks.changedEditor.emit();
      expect(request).not.toHaveBeenCalled();
      expect(resolve).not.toHaveBeenCalled();expect(producer).not.toHaveBeenCalled();
      expect(build).not.toHaveBeenCalled();expect(pickers).toEqual([]);
    }finally{resolve.mockRestore();producer.mockRestore();build.mockRestore();}
  });
  it("does not evaluate standalone numbers or an invalid current Source",async()=>{
    const bare=["nui 1","namespace G {","line AB=segment(start:(0,0),end:(10,0))","}","group GSet=G::*",
      "layout L(scale:3){","place GSet(at:(0,0),angle:-90)","}","svg S(layout:L,layers:[default],margin:3)"];
    const first=setup(bare.join("\n"),"en",true,true,true);
    for(const [line,token] of [[5,"3"],[6,"-"],[8,"3"],[5,"scale"]] as const){
      first.fixture.editor.selection.active={line,character:bare[line]!.indexOf(token)};
      await first.run();expect(first.request).not.toHaveBeenCalled();
    }
    const invalid=setup([...lines,"point broken = nonsense()"].join("\n"),"en",true,true,true);
    invalid.fixture.editor.selection.active={line:10,character:lines[10]!.indexOf("-")};
    await invalid.run();
    expect(invalid.request).not.toHaveBeenCalled();
    expect(mocks.clipboard).not.toHaveBeenCalled();
  });
});

describe.each(["TS","Rust"] as const)("#1947 %s registered Source carry phase",engine=>{
  it.each([false,true])("displays exact full phase and copies only value (next poisoned=%s)",async poisoned=>{
    const binary=engine==="Rust"?inject("rustStdioParityBinaryPath" as never) as unknown:null;
    if(engine==="Rust"&&(typeof binary!=="string"||!isAbsolute(binary)))throw Error("missing immutable native");
    const rust=typeof binary==="string"?createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary}):null;
    const lines=["nui 1","for i in range(min:0,max:0,step:1) carry total:number=10+2 {","const local:number=total*2",
      "point Mark=coordinate(x:total,y:local)",`next total=${poisoned?"total/0":"total+5"}`,"}","const result:number=total"];
    try{
      const {fixture,run,pickers,request}=setup(lines.join("\n"),"en",true);
      if(rust)request.mockImplementation(input=>rust.evaluateInput(input));
      for(const [line,token,value,expression,kind]of [
        [1,"+","12","10+2","seed"],[2,"*","24","total*2","local"],
        [4,poisoned?"/":"+",poisoned?null:"17",poisoned?"total/0":"total+5","next"]
      ] as const){
        fixture.editor.selection.active={line,character:lines[line]!.indexOf(token)};
        const prior=request.mock.calls.length;
        await run();
        expect(request).toHaveBeenCalledTimes(prior+1);
        expect(request.mock.calls[prior]?.[0].inspectionSelector).toMatchObject({mode:"localRange",selector:{carryPhase:{kind}}});
        const picker=pickers.at(-1)!;
        if(value===null)expect(picker.items).toMatchObject([{label:"Close"}]);
        else{
          expect(picker.items).toEqual([{label:value,description:"= "+expression,copy:value}]);
          picker.select(0);picker.accept();
          expect(mocks.clipboard).toHaveBeenLastCalledWith(value);
        }
      }
      const before=request.mock.calls.length;
      fixture.editor.selection.active={line:4,character:lines[4]!.indexOf("total")};
      await run();
      expect(request).toHaveBeenCalledTimes(before);
      expect(mocks.clipboard).toHaveBeenCalledTimes(poisoned?2:3);
      fixture.editor.selection.active={line:1,character:lines[1]!.indexOf("+")};
      await run();
      const stale=pickers.at(-1)!;stale.select(0);fixture.doc.version+=1;stale.accept();
      expect(mocks.clipboard).toHaveBeenCalledTimes(poisoned?2:3);
    }finally{await rust?.dispose();}
  });
});

describe.each(["TS","Rust"] as const)("#2151 %s registered raw text operator",engine=>{
  it("copies only the exact selected reduction, rejects typed/literal positions and stale result",async()=>{
    const binary=engine==="Rust"?inject("rustStdioParityBinaryPath" as never) as unknown:null;
    if(engine==="Rust"&&(typeof binary!=="string"||!isAbsolute(binary)))throw Error("missing immutable native");
    const rust=typeof binary==="string"?createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary}):null;
    const line='text T=label(text: "first ${2+3} typed ${AB#length+3} trim ${ 2+3 } other ${2+3} product ${2+3*4}",anchor:none,size:3)';
    const lines=["nui 1","line AB=segment(start:(0,0),end:(50,0))",line];
    try{
      const {fixture,run,pickers,request}=setup(lines.join("\n"),"en",true);
      if(rust)request.mockImplementation(input=>rust.evaluateInput(input));
      const ops=[...line.matchAll(/[+*]/g)].map(m=>m.index!);
      for(const [at,ordinal,value,expression] of [[ops[0],1,"5","2+3"],[ops[2],5,"5","2+3"],[ops[3],7,"5","2+3"],[ops[5],9,"12","3*4"]] as const){
        fixture.editor.selection.active={line:2,character:at!};const before=request.mock.calls.length;
        await run();expect(request).toHaveBeenCalledTimes(before+1);
        expect(request.mock.calls[before]?.[0].inspectionSelector).toMatchObject({ownerKind:"textRawNumeric",ordinal});
        const picker=pickers.at(-1)!;expect(picker.items).toEqual([{label:value,description:"= "+expression,copy:value}]);
        picker.select(0);picker.accept();expect(mocks.clipboard).toHaveBeenLastCalledWith(value);
      }
      const before=request.mock.calls.length;
      for(const at of [ops[1]!,line.indexOf("first"),line.indexOf("text:")]){
        fixture.editor.selection.active={line:2,character:at};await run();expect(request).toHaveBeenCalledTimes(before);
      }
      fixture.editor.selection.active={line:2,character:ops[5]!};await run();const stale=pickers.at(-1)!;
      stale.select(0);fixture.doc.version++;stale.accept();expect(mocks.clipboard).toHaveBeenCalledTimes(4);
    }finally{await rust?.dispose();}
  });
  it("does one request and never copies a reduction from a label which later fails",async()=>{
    const binary=engine==="Rust"?inject("rustStdioParityBinaryPath" as never) as unknown:null;
    if(engine==="Rust"&&(typeof binary!=="string"||!isAbsolute(binary)))throw Error("missing immutable native");
    const rust=typeof binary==="string"?createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary}):null;
    const line='text T=label(text: "first ${2+3} later ${1/0}",anchor:none,size:3)';
    try{const {fixture,run,pickers,request}=setup(["nui 1",line].join("\n"),"en",true);
      if(rust)request.mockImplementation(input=>rust.evaluateInput(input));
      fixture.editor.selection.active={line:1,character:line.indexOf("+")};await run();
      expect(request).toHaveBeenCalledOnce();expect(pickers.at(-1)!.items).toMatchObject([{label:"Close"}]);expect(mocks.clipboard).not.toHaveBeenCalled();
    }finally{await rust?.dispose();}
  });
});

it.each(["TS", "Rust"] as const)("#2158 E2/E4b %s registered Source command selects only actual authored record read/index", async engine => {
  const lines=["nui 1","record Pair(value:number)","const pairs:Pair[]=[Pair(value:42),Pair(value:23)]",
    "const chosen:Pair=pairs[1]","const observed:number=chosen.value","const folded:number=pairs[0].value",
    "const maybe:Pair?=chosen","const selected:Pair=maybe ?? Pair(value:1/0)","const synthetic:number=selected.value",
    "record Packet(xs:number[])","const packet:Packet=Packet(xs:[7,19])","const retained:number=packet.xs[0+1]",
    "const count:number=packet.xs.length","const invalid:number=packet.xs[2]","const alias:Packet=packet","const aliasResult:number=alias.xs[1]"];
  const binary=engine==="Rust"?inject("rustStdioParityBinaryPath" as never) as unknown:undefined;
  if(engine==="Rust"&&(typeof binary!=="string"||!isAbsolute(binary)))throw Error("missing immutable Rust stdio binary");
  const rust=typeof binary==="string"?createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary}):null;
  try {
    const {fixture,run,pickers,request}=setup(lines.join("\r\n"),"en",true,true, true);
    if(rust)request.mockImplementation(input=>rust.evaluateInput(input));
    for(const [line,token,expr,copied] of [[4,"value","chosen.value","23"],[5,"value","pairs[0].value","42"],
      [8,"value","selected.value","23"],[11,"xs","packet.xs[0+1]","19"],[11,"+","0+1","1"],
      [12,"length","Array length (packet.xs.length)","2"],[15,"xs","alias.xs[1]","19"]] as const){
      fixture.editor.selection.active={line,character:lines[line]!.indexOf(token)};
      await run(); const picker=pickers.at(-1)!;
      expect(picker.items).toEqual([{label:copied,description:"= "+expr,copy:copied}]);
      picker.select(0);picker.accept();expect(mocks.clipboard).toHaveBeenLastCalledWith(copied);
    }
    expect(request).toHaveBeenCalledTimes(7);
    fixture.editor.selection.active={line:5,character:lines[5]!.indexOf("[0]")+1};await run();
    expect(request).toHaveBeenCalledTimes(7);expect(mocks.clipboard).toHaveBeenCalledTimes(7);
    fixture.editor.selection.active={line:13,character:lines[13]!.indexOf("xs")};await run();
    expect(request).toHaveBeenCalledTimes(8);expect(pickers.at(-1)!.items[0]?.label).toBe("Close");
    fixture.editor.selection.active={line:8,character:lines[8]!.indexOf("value")};await run();
    const stale=pickers.at(-1)!;stale.select(0);fixture.doc.version++;stale.accept();expect(mocks.clipboard).toHaveBeenCalledTimes(7);
  } finally {await rust?.dispose();}
});

it.each(["TS","Rust"] as const)("#2158 E2/E4b %s registered paired alias rejects a coherent foreign owner before dispatch",async engine=>{
  const lines=["nui 1","record Packet(xs:number[])","const p:Packet=Packet(xs:[11,37])",
    "const foreign:Packet=Packet(xs:[41,97,109])","const alias:Packet=p","const second:Packet=alias","const i:number=1",
    "const directIndex:number=alias.xs[i]","const chainedLength:number=second.xs.length"];
  const binary=engine==="Rust"?inject("rustStdioParityBinaryPath" as never) as unknown:undefined;
  if(engine==="Rust"&&(typeof binary!=="string"||!isAbsolute(binary)))throw Error("missing immutable Rust stdio binary");
  const native=typeof binary==="string"?createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary}):null;
  try{
    const {fixture,run,pickers,request,rust,authority}=setup(lines.join("\n"),"en",true,true,true);
    if(native)request.mockImplementation(input=>native.evaluateInput(input));
    for(const [line,token,expected] of [[7,"xs","37"],[8,"length","2"]] as const){
      fixture.editor.selection.active={line,character:lines[line]!.indexOf(token)};
      await run();expect(pickers.at(-1)?.items.map(item=>item.label)).toEqual([expected]);
      pickers.at(-1)!.select(0);pickers.at(-1)!.accept();expect(mocks.clipboard).toHaveBeenLastCalledWith(expected);
    }
    expect(request).toHaveBeenCalledTimes(2);
    const session=authority()!.session,snapshot=session.runtimeEvaluationSnapshot()!,doc=snapshot.compiled;
    const id=(line:number)=>recordValueCollectionIdFor([],doc.statementMap!.statementIdByStatementIndex!.get(line)!);
    const field=doc.sourceLexicalNamespace!.recordSemanticAnalysis!.definitionsByStatementIndex.get(1)!.fields[0]!.identity;
    const contents=(line:number)=>recordFieldContentsCollectionValueIdFor(id(line),[field]);
    const values=doc.scalarProgram!.collectionValues!,owner=values.find(row=>row.valueId===id(4)),member=values.find(row=>row.valueId===contents(4));
    if(owner?.kind!=="alias"||member?.kind!=="alias")throw Error("missing actual paired aliases");
    const changed=values.map(row=>row===owner?{...owner,targetValueId:id(3)}:row===member?{...member,targetValueId:contents(3)}:row);
    const fieldOnly=values.map(row=>row.valueId===contents(2)?{valueId:contents(2),kind:"alias" as const,targetValueId:contents(3)}:row);
    const spy=vi.spyOn(session,"runtimeEvaluationSnapshot");
    try{
      const acquired=rust.get.mock.calls.length;
      for(const collectionValues of [changed,fieldOnly]){
        spy.mockReturnValue({...snapshot,compiled:{...doc,scalarProgram:{...doc.scalarProgram!,collectionValues}}});
        for(const [line,token] of [[7,"xs"],[8,"length"]] as const){
          fixture.editor.selection.active={line,character:lines[line]!.indexOf(token)};
          await run();expect(pickers.at(-1)?.items.map(item=>item.label)).toEqual(["Close"]);
          expect(request).toHaveBeenCalledTimes(2);expect(rust.get).toHaveBeenCalledTimes(acquired);
          expect(mocks.clipboard).toHaveBeenCalledTimes(2);
        }
      }
    }finally{spy.mockRestore();}
  }finally{await native?.dispose();}
});

it("#2158 E2/E4b registered selected-record and branch field contents do not dispatch or copy",async()=>{
  for(const producer of ["arr[0]","if(true){p}else{Packet(xs:[97])}"]){
    const lines=["nui 1","record Packet(xs:number[])","const arr:Packet[]=[Packet(xs:[11,37]),Packet(xs:[97])]",
      "const p:Packet=Packet(xs:[11,37])","const selected:Packet="+producer,"const alias:Packet=selected","const i:number=1",
      "const observed:number=selected.xs.length","const indexed:number=alias.xs[i]","const wrapped:number=selected.xs.length + 3"];
    const h=setup(lines.join("\n"),"en",true);
    const acquired=h.rust.get.mock.calls.length;
    for(const [line,token] of [[7,"length"],[8,"xs"],[8,"["],[8,"]"],[8,"i]"],[9,"length"],[9,"+"]] as const){
      h.fixture.editor.selection.active={line,character:lines[line]!.lastIndexOf(token)};
      await h.run();
      expect(h.pickers.at(-1)?.items.map(item=>item.label)).toEqual(["Close"]);
      expect(h.request).not.toHaveBeenCalled();
      expect(h.rust.get).toHaveBeenCalledTimes(acquired);
      expect(mocks.clipboard).not.toHaveBeenCalled();
    }
  }
});

it("#2158 E2/E4b graph Source excludes the new standalone record projection", async () => {
  const lines=["nui 1",'import "./parts.nui" as lib',"record Packet(xs:number[])","const packet:Packet=Packet(xs:[7,19])","const observed:number=packet.xs[1]"];
  const harness=await graphSetup(lines.join("\n"));
  harness.fixture.editor.selection.active={line:4,character:lines[4]!.indexOf("xs")};
  await harness.run();expect(harness.request).not.toHaveBeenCalled();expect(mocks.clipboard).not.toHaveBeenCalled();
});

describe("#3343 registered Source generated output numeric inspection",()=>{
  const lines=["nui 1","const k:number=0","for i in range(min:0,max:1,step:1) {",
    "point A=coordinate(x:2+5*i,y:i)","}","namespace G {","line AB=segment(start:(0,0),end:(10,0))","}",
    "group GSet=G::*","layout L(scale:A[k+1]#x + 1) {","place GSet(at:(0,0))","}","svg S(layout:L,layers:[default],margin:1)"];
  it.each([["+",true,"8"],["x",false,"7"]] as const)("copies the actual selected root/property %s, never the internal index",async(token,root,value)=>{
    const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
    if(typeof binary!=="string"||!isAbsolute(binary))throw new Error("missing immutable Rust binary");
    const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
    const producer=vi.spyOn(outputInspection,"evaluateOutputNumericInspection"),expression=vi.spyOn(outputScalarEvaluator,"evaluateTypedExpression");
    const plan=vi.spyOn(outputInspection,"buildOutputPlan"),evaluatePlan=vi.spyOn(outputInspection,"evaluateOutputPlan");
    try{
      const {fixture,run,request,pickers}=setup(lines.join("\n"),"en",true,true,true);
      request.mockImplementation(input=>rust.evaluateInput(input));
      fixture.editor.selection.active={line:9,character:root?lines[9]!.lastIndexOf(token):lines[9]!.indexOf(token,lines[9]!.indexOf("#"))};
      await run();
      expect(request).toHaveBeenCalledOnce();
      expect(request.mock.calls[0]?.[0]).not.toHaveProperty("inspectionSelector");
      expect(producer).toHaveBeenCalledOnce();expect(expression).toHaveBeenCalledTimes(2);
      expect(plan).not.toHaveBeenCalled();expect(evaluatePlan).not.toHaveBeenCalled();
      expect(pickers[0]!.items).toHaveLength(1);expect(pickers[0]!.items[0]).toMatchObject({label:value});
      pickers[0]!.select(0);pickers[0]!.accept();
      expect(mocks.clipboard).toHaveBeenCalledExactlyOnceWith(value);
    }finally{producer.mockRestore();expression.mockRestore();plan.mockRestore();evaluatePlan.mockRestore();await rust.dispose();}
  });
  it("does not dispatch for internal index or bracket",async()=>{
    const {fixture,run,request}=setup(lines.join("\n"),"en",true,true,true);
    for(const token of ["[","]","k","+"]){
      fixture.editor.selection.active={line:9,character:lines[9]!.indexOf(token,lines[9]!.indexOf("scale"))};
      await run();expect(request).not.toHaveBeenCalled();
    }
    expect(mocks.clipboard).not.toHaveBeenCalled();
  });
  it.each(["stale","cancel"] as const)("does not publish after generated request %s",async fault=>{
    const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
    if(typeof binary!=="string"||!isAbsolute(binary))throw new Error("missing immutable Rust binary");
    const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
    const producer=vi.spyOn(outputInspection,"evaluateOutputNumericInspection");
    try{
      const {fixture,run,request,pickers}=setup(lines.join("\n"),"en",true,true,true);
      request.mockImplementation(async input=>{
        const result=await rust.evaluateInput(input);
        if(fault==="stale")fixture.doc.version++;
        else pickers[0]!.hide();
        return result;
      });
      fixture.editor.selection.active={line:9,character:lines[9]!.lastIndexOf("+")};
      await run();expect(request).toHaveBeenCalledOnce();expect(producer).not.toHaveBeenCalled();
      expect(mocks.clipboard).not.toHaveBeenCalled();
    }finally{producer.mockRestore();await rust.dispose();}
  });
  it.each([["+", "8"],["x","7"]] as const)("shows the ordered .loop-derived index binder %s",async(token,value)=>{
    const ordered=[...lines];ordered.splice(1,1,"for t in range(min:0,max:1,step:1){","point Mark=coordinate(x:99,y:t)","}","const k:number=Mark[1].loop.t");
    const line=ordered.findIndex(text=>text.startsWith("layout L"));ordered[line]=ordered[line]!.replace("k+1","k");
    const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
    if(typeof binary!=="string"||!isAbsolute(binary))throw new Error("missing immutable Rust binary");
    const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
    try{
      const {fixture,run,request,pickers}=setup(ordered.join("\n"),"en",true,true,true);
      request.mockImplementation(input=>rust.evaluateInput(input));
      fixture.editor.selection.active={line,character:ordered[line]!.indexOf(token,ordered[line]!.indexOf("#"))};
      await run();expect(request).toHaveBeenCalledOnce();expect(request.mock.calls[0]?.[0]).not.toHaveProperty("inspectionSelector");
      expect(pickers[0]!.items).toHaveLength(1);expect(pickers[0]!.items[0]).toMatchObject({label:value});
      pickers[0]!.select(0);pickers[0]!.accept();expect(mocks.clipboard).toHaveBeenCalledExactlyOnceWith(value);
    }finally{await rust.dispose();}
  });
});

describe("#3343 registered Source simple generated construction families",()=>{
  const cases=[
    ["offset point","point A=offset(from:(0,0),dx:2+5*i,dy:i)",[],"x","7"],
    ["polar point","point A=polar(from:(0,0),angle:0,distance:2+5*i)",[],"y","0"],
    ["segment","line A=segment(start:(0,i),end:(2+5*i,i))",[],"endAngleDeg","180"],
    ["polar line","line A=polar(start:(0,i),angle:0,length:2+5*i)",[],"length","7"],
    ["arc","arc A=arc(center:(0,i),radius:2+5*i,start:90,end:0,direction:@clockwise)",[],"sweepAngleDeg","-90"],
    ["through arc","arc A=through(point1:(0,i),point2:(5,5+i),point3:(10,i),start:0,end:90)",[],"radius","5"],
    ["corner arc","arc A=corner(end1:X#end,end2:Y#start,radius:2+i,index:0)",
      ["line X=segment(start:(0,0),end:(20,0))","line Y=segment(start:(20,0),end:(20,20))"],"startRadiusAngleDeg","270"],
    ["bezier","curve A=bezier(start:(0,i),end:(20,i),startAngle:0,startLength:2+5*i,endAngle:180,endLength:3)",[],"startHandleLength","7"],
    ["bezier knot","curve A=bezier(start:(0,i),end:(20,i),startAngle:0,startLength:2,endAngle:180,endLength:3,intermediates:[knot(point:(10,4+i),angle:0,incoming:2+i,outgoing:3+i)])",[],"endHandleLength","3"],
    ["polyline","line A=polyline(points:[(0,i),(2+5*i,i),(2+5*i,i+3)],closed:false)",[],"endAngleDeg","270"],
    ["join","line A=join(paths:[X,Y],closed:false)",["line X=segment(start:(0,0),end:(10,0))","line Y=segment(start:(10,0),end:(10,3))"],"length","13"],
    ["offset","line A=offset(sources:[X],distance:2+i,side:@left,closed:false)",["line X=segment(start:(0,0),end:(10,0))"],"length","10"],
    ["label","text A=label(text:\"hello\",anchor:(0,i),size:2+5*i)",[],"fontSize","7"]
  ] as const;
  it.each(cases)("copies exactly one actual simple %s property without planning output",async(_family,body,prefix,property,value)=>{
    const lines=["nui 1",...prefix,"for i in range(min:0,max:1,step:1){",body,"}","namespace G {",
      "line AB=segment(start:(0,0),end:(10,0))","}","group GSet=G::*",`layout L(scale:A[1]#${property} + 500){`,
      "place GSet(at:(0,0))","}","svg S(layout:L,layers:[default],margin:1)"];
    const line=lines.findIndex(text=>text.startsWith("layout L")),binary=inject("rustStdioParityBinaryPath" as never) as unknown;
    if(typeof binary!=="string"||!isAbsolute(binary))throw Error("missing immutable Rust stdio binary");
    const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
    const producer=vi.spyOn(outputInspection,"evaluateOutputNumericInspection"),expression=vi.spyOn(outputScalarEvaluator,"evaluateTypedExpression");
    const plan=vi.spyOn(outputInspection,"buildOutputPlan"),evaluatePlan=vi.spyOn(outputInspection,"evaluateOutputPlan");
    try{
      const {fixture,run,request,pickers}=setup(lines.join("\n"),"en",true,true,true);
      request.mockImplementation(input=>rust.evaluateInput(input));
      fixture.editor.selection.active={line,character:lines[line]!.indexOf(property,lines[line]!.indexOf("#"))};
      await run();
      expect(request).toHaveBeenCalledOnce();expect(request.mock.calls[0]?.[0]).not.toHaveProperty("inspectionSelector");
      expect(producer).toHaveBeenCalledOnce();expect(expression).toHaveBeenCalledTimes(2);
      expect(plan).not.toHaveBeenCalled();expect(evaluatePlan).not.toHaveBeenCalled();
      expect(pickers[0]!.items).toHaveLength(1);expect(pickers[0]!.items[0]).toMatchObject({label:value});
      pickers[0]!.select(0);pickers[0]!.accept();expect(mocks.clipboard).toHaveBeenCalledExactlyOnceWith(value);
    }finally{producer.mockRestore();expression.mockRestore();plan.mockRestore();evaluatePlan.mockRestore();await rust.dispose();}
  });
  it.each(["+","sweepAngleDeg"] as const)("keeps the raw signed generated angle for the %s selection",async token=>{
    const lines=["nui 1","for i in range(min:0,max:1,step:1){",
      "arc A=arc(center:(0,i),radius:7,start:90,end:0,direction:@clockwise)","}","namespace G {",
      "line AB=segment(start:(0,0),end:(10,0))","}","group GSet=G::*","layout L {",
      "place GSet(at:(0,0),angle:A[1]#sweepAngleDeg + 0)","}","svg S(layout:L,layers:[default],margin:1)"];
    const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
    if(typeof binary!=="string"||!isAbsolute(binary))throw Error("missing immutable Rust stdio binary");
    const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
    try{
      const {fixture,run,request,pickers}=setup(lines.join("\n"),"en",true,true,true);
      request.mockImplementation(input=>rust.evaluateInput(input));
      fixture.editor.selection.active={line:9,character:lines[9]!.indexOf(token)};
      await run();expect(request).toHaveBeenCalledOnce();
      expect(pickers[0]!.items).toHaveLength(1);expect(pickers[0]!.items[0]).toMatchObject({label:"-90"});
      pickers[0]!.select(0);pickers[0]!.accept();expect(mocks.clipboard).toHaveBeenCalledExactlyOnceWith("-90");
    }finally{await rust.dispose();}
  });
});

describe("#3343 registered Source compound endpoint",()=>{
  const lines=["nui 1","const k:number=0","for i in range(min:0,max:1,step:1){",
    "line A=segment(start:(2+5*i,i),end:(2+5*i,i+3))","}","namespace G {","line AB=segment(start:(0,0),end:(10,0))","}",
    "group GSet=G::*","layout L(scale:A[k+1]#end#x + 500){","place GSet(at:(0,0))","}","svg S(layout:L,layers:[default],margin:1)"];
  it.each([["+","507"],["x","7"]] as const)("copies the exact %s endpoint result once",async(token,value)=>{
    const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
    if(typeof binary!=="string"||!isAbsolute(binary))throw Error("missing immutable Rust stdio binary");
    const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
    const producer=vi.spyOn(outputInspection,"evaluateOutputNumericInspection"),expression=vi.spyOn(outputScalarEvaluator,"evaluateTypedExpression");
    const plan=vi.spyOn(outputInspection,"buildOutputPlan"),evaluatePlan=vi.spyOn(outputInspection,"evaluateOutputPlan");
    try{
      const {fixture,run,request,pickers}=setup(lines.join("\n"),"en",true,true,true);
      request.mockImplementation(input=>rust.evaluateInput(input));
      fixture.editor.selection.active={line:9,character:lines[9]!.indexOf(token,lines[9]!.lastIndexOf("#"))};
      await run();expect(request).toHaveBeenCalledOnce();expect(request.mock.calls[0]?.[0]).not.toHaveProperty("inspectionSelector");
      expect(producer).toHaveBeenCalledOnce();expect(expression).toHaveBeenCalledTimes(2);
      expect(plan).not.toHaveBeenCalled();expect(evaluatePlan).not.toHaveBeenCalled();
      expect(pickers[0]!.items).toHaveLength(1);expect(pickers[0]!.items[0]).toMatchObject({label:value});
      pickers[0]!.select(0);pickers[0]!.accept();expect(mocks.clipboard).toHaveBeenCalledExactlyOnceWith(value);
    }finally{producer.mockRestore();expression.mockRestore();plan.mockRestore();evaluatePlan.mockRestore();await rust.dispose();}
  });
  it("does not dispatch for endpoint name, geometry markers, receiver, or internal index",async()=>{
    const {fixture,run,request}=setup(lines.join("\n"),"en",true,true,true);
    const text=lines[9]!;
    for(const character of [text.indexOf("A["),text.indexOf("["),text.indexOf("k"),text.indexOf("+"),text.indexOf("]"),text.indexOf("#"),text.indexOf("end"),text.lastIndexOf("#")]){
      fixture.editor.selection.active={line:9,character};await run();expect(request).not.toHaveBeenCalled();
    }
    expect(mocks.clipboard).not.toHaveBeenCalled();
  });
  it.each(["stale","cancel"] as const)("does not publish a %s compound endpoint",async fault=>{
    const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
    if(typeof binary!=="string"||!isAbsolute(binary))throw Error("missing immutable Rust stdio binary");
    const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
    const producer=vi.spyOn(outputInspection,"evaluateOutputNumericInspection");
    try{
      const {fixture,run,request,pickers}=setup(lines.join("\n"),"en",true,true,true);
      request.mockImplementation(async input=>{const result=await rust.evaluateInput(input);if(fault==="stale")fixture.doc.version++;else pickers[0]!.hide();return result;});
      fixture.editor.selection.active={line:9,character:lines[9]!.lastIndexOf("#")+1};
      await run();expect(request).toHaveBeenCalledOnce();expect(producer).not.toHaveBeenCalled();expect(mocks.clipboard).not.toHaveBeenCalled();
    }finally{producer.mockRestore();await rust.dispose();}
  });
});

describe("#3343 registered Source static materialized path",()=>{
  const lines=["nui 1","const Flag:boolean=false","const Under:path=if(Flag){segment(start:(1,2),end:(7,10))}else{arc(center:(1,2),radius:7,start:0,end:90)}",
    "const X:path=Under","for i in range(min:0,max:1,step:1){","path A=from(source:X)","}","namespace G {","line AB=segment(start:(0,0),end:(10,0))","}",
    "group GSet=G::*","layout L(scale:A[1]#end#y + 500){","place GSet(at:(0,0))","}","svg S(layout:L,layers:[default],margin:1)"];
  const line=11;
  it.each([["+","509",false],["y","9",false],["length","10",true]] as const)("copies exactly one reached materialized %s value through the existing native producer",async(token,value,drawable)=>{
    const source=[...lines];
    if(drawable){source[2]="line Under=segment(start:(1,2),end:(7,10))";source[line]="layout L(scale:A[1]#length + 500){";}
    const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
    if(typeof binary!=="string"||!isAbsolute(binary))throw Error("missing immutable Rust stdio binary");
    const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
    const producer=vi.spyOn(outputInspection,"evaluateOutputNumericInspection"),expression=vi.spyOn(outputScalarEvaluator,"evaluateTypedExpression");
    const plan=vi.spyOn(outputInspection,"buildOutputPlan"),evaluatePlan=vi.spyOn(outputInspection,"evaluateOutputPlan");
    try{
      const {fixture,run,request,pickers}=setup(source.join("\n"),"en",true,true,true);
      request.mockImplementation(input=>rust.evaluateInput(input));
      fixture.editor.selection.active={line,character:source[line]!.indexOf(token,source[line]!.lastIndexOf("#"))};
      await run();expect(request).toHaveBeenCalledOnce();expect(request.mock.calls[0]?.[0]).not.toHaveProperty("inspectionSelector");
      expect(producer).toHaveBeenCalledOnce();expect(expression).toHaveBeenCalledTimes(2);
      expect(plan).not.toHaveBeenCalled();expect(evaluatePlan).not.toHaveBeenCalled();
      expect(pickers[0]!.items).toHaveLength(1);expect(pickers[0]!.items[0]).toMatchObject({label:value});
      pickers[0]!.select(0);pickers[0]!.accept();expect(mocks.clipboard).toHaveBeenCalledExactlyOnceWith(value);
    }finally{producer.mockRestore();expression.mockRestore();plan.mockRestore();evaluatePlan.mockRestore();await rust.dispose();}
  });
  it("does not dispatch for partial endpoint, markers, receiver or index",async()=>{
    const {fixture,run,request}=setup(lines.join("\n"),"en",true,true,true);const text=lines[line]!;
    for(const character of [text.indexOf("A["),text.indexOf("["),text.indexOf("[")+1,text.indexOf("]"),text.indexOf("#"),text.indexOf("end"),text.lastIndexOf("#")]){
      fixture.editor.selection.active={line,character};await run();expect(request).not.toHaveBeenCalled();
    }
    expect(mocks.clipboard).not.toHaveBeenCalled();
  });
  it.each(["stale","cancel"] as const)("withholds the materialized source result after %s",async fault=>{
    const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
    if(typeof binary!=="string"||!isAbsolute(binary))throw Error("missing immutable Rust stdio binary");
    const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
    const producer=vi.spyOn(outputInspection,"evaluateOutputNumericInspection");
    try{
      const {fixture,run,request,pickers}=setup(lines.join("\n"),"en",true,true,true);
      request.mockImplementation(async input=>{const result=await rust.evaluateInput(input);if(fault==="stale")fixture.doc.version++;else pickers[0]!.hide();return result;});
      fixture.editor.selection.active={line,character:lines[line]!.lastIndexOf("#")+1};
      await run();expect(request).toHaveBeenCalledOnce();expect(producer).not.toHaveBeenCalled();expect(mocks.clipboard).not.toHaveBeenCalled();
    }finally{producer.mockRestore();await rust.dispose();}
  });
});

describe.each(["TS","Rust"] as const)("#1947 %s registered Source seed invocation",engine=>{
  it.each([
    {prefix:[],source:"range(min:4,max:8,step:2)",seed:"8+5",next:"total+7",expected:"13"},
    {prefix:["const Items:number[]=[7,23,71]"],source:"Items",seed:"8+5",next:"total/0",expected:"13"},
    {prefix:["const Items:number[]=[]"],source:"Items",seed:"8+5",next:"total+7",expected:"13"},
    {prefix:["const Items:number[]=[]"],source:"Items",seed:"8/0",next:"total+7",expected:null}
  ])("copies only actual seed: $source / $seed",async cell=>{
    const binary=engine==="Rust"?inject("rustStdioParityBinaryPath" as never) as unknown:null;
    if(engine==="Rust"&&(typeof binary!=="string"||!isAbsolute(binary)))throw Error("missing immutable native");
    const rust=typeof binary==="string"?createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary}):null;
    const header=1+cell.prefix.length,lines=["nui 1",...cell.prefix,`for i in ${cell.source} carry total:number=${cell.seed} {`,
      "const Local:number=total*3",`next total=${cell.next}`,"point Mark=coordinate(x:total,y:Local)","}","point Out=coordinate(x:total,y:0)"];
    try{
      const {fixture,run,pickers,request}=setup(lines.join("\n"),"en",true);
      if(rust)request.mockImplementation(input=>rust.evaluateInput(input));
      fixture.editor.selection.active={line:header,character:lines[header]!.lastIndexOf(cell.seed.includes("/")?"/":"+")};
      await run();
      expect(request).toHaveBeenCalledTimes(1);
      expect(request.mock.calls[0]?.[0].inspectionSelector).toMatchObject({mode:"localRange",selector:{carryPhase:{kind:"seed"}}});
      const picker=pickers.at(-1)!;
      if(cell.expected===null)expect(picker.items).toMatchObject([{label:"Close"}]);
      else{
        expect(picker.items).toEqual([{label:cell.expected,description:"= "+cell.seed,copy:cell.expected}]);
        picker.select(0);picker.accept();
        expect(mocks.clipboard).toHaveBeenLastCalledWith(cell.expected);
        await run();
        const stale=pickers.at(-1)!;stale.select(0);fixture.doc.version+=1;stale.accept();
      }
      expect(mocks.clipboard).toHaveBeenCalledTimes(cell.expected===null?0:1);
    }finally{await rust?.dispose();}
  });
});

it("#2158 E2c registered Record literal member donor rejected before dispatch",async()=>{
  const lines=["nui 1","record Row(x:number)","record Bag(rows:Row[])","const p:Bag=Bag(rows:[Row(x:37)])",
    "const foreign:Bag=Bag(rows:[Row(x:97)])","const observed:number=p.rows[0].x"];
  const {fixture,run,pickers,request,rust,authority}=setup(lines.join("\n"),"en",true);
  fixture.editor.selection.active={line:5,character:lines[5]!.lastIndexOf("x")};
  await run();
  expect(pickers.at(-1)?.items.map(item=>item.label)).toEqual(["37"]);
  pickers.at(-1)!.select(0);pickers.at(-1)!.accept();
  expect(mocks.clipboard).toHaveBeenLastCalledWith("37");
  expect(request).toHaveBeenCalledTimes(1);
  const session=authority()!.session,snapshot=session.runtimeEvaluationSnapshot()!,doc=snapshot.compiled;
  const field=doc.sourceLexicalNamespace!.recordSemanticAnalysis!.definitionsByStatementIndex.get(2)!.fields[0]!.identity;
  const contents=(index:number)=>recordFieldContentsCollectionValueIdFor(recordValueCollectionIdFor([],doc.statementMap!.statementIdByStatementIndex!.get(index)!),[field]);
  const values=doc.scalarProgram!.collectionValues!,p=values.find(row=>row.valueId===contents(3)),foreign=values.find(row=>row.valueId===contents(4));
  if(p?.kind!=="literal"||foreign?.kind!=="literal")throw Error("missing actual Record literal descriptors");
  const spy=vi.spyOn(session,"runtimeEvaluationSnapshot");
  try{
    const acquired=rust.get.mock.calls.length;
    const changed=values.map(row=>row===p?{...p,members:foreign.members}:row);
    spy.mockReturnValue({...snapshot,compiled:{...doc,scalarProgram:{...doc.scalarProgram!,collectionValues:changed}}});
    await run();
    expect(pickers.at(-1)?.items.map(item=>item.label)).toEqual(["Close"]);
    expect(request).toHaveBeenCalledTimes(1);expect(rust.get).toHaveBeenCalledTimes(acquired);
    expect(mocks.clipboard).toHaveBeenCalledTimes(1);
  }finally{spy.mockRestore();}
});

describe("#3343 registered Source direct static materialized point/strict line",()=>{
  const sourceFor=(kind:"point"|"line")=>{
    const ctor=kind==="point"?"coordinate(x:7,y:-3)":"segment(start:(1,2),end:(7,10))";
    const ref=kind==="point"?"A[1]#x":"A[1]#end#y";
    return ["nui 1",`const Under:${kind}=${ctor}`,`const X:${kind}=Under`,"for i in range(min:0,max:1,step:1){",`${kind} A=from(source:X)`,"}",
      "namespace G {","line AB=segment(start:(0,0),end:(10,0))","}","group GSet=G::*",`layout L(scale:${ref} + 500){`,"place GSet(at:(0,0))","}","svg S(layout:L,layers:[default],margin:1)"];
  };
  const line=10;
  it.each([["point","x","7"],["point","+","507"],["line","y","10"],["line","+","510"]] as const)("copies exact %s %s raw value through single native producer",async(kind,token,value)=>{
    const source=sourceFor(kind),binary=inject("rustStdioParityBinaryPath" as never) as unknown;
    if(typeof binary!=="string"||!isAbsolute(binary))throw Error("missing immutable Rust stdio binary");
    const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
    const producer=vi.spyOn(outputInspection,"evaluateOutputNumericInspection"),expression=vi.spyOn(outputScalarEvaluator,"evaluateTypedExpression");
    const plan=vi.spyOn(outputInspection,"buildOutputPlan"),evaluatePlan=vi.spyOn(outputInspection,"evaluateOutputPlan");
    try{
      const {fixture,run,request,pickers}=setup(source.join("\n"),"en",true,true,true);
      request.mockImplementation(input=>rust.evaluateInput(input));
      fixture.editor.selection.active={line,character:source[line]!.indexOf(token,source[line]!.lastIndexOf("#"))};
      await run();expect(request).toHaveBeenCalledOnce();expect(request.mock.calls[0]?.[0]).not.toHaveProperty("inspectionSelector");
      expect(producer).toHaveBeenCalledOnce();expect(expression).toHaveBeenCalledTimes(2);
      expect(plan).not.toHaveBeenCalled();expect(evaluatePlan).not.toHaveBeenCalled();
      expect(pickers[0]!.items).toHaveLength(1);expect(pickers[0]!.items[0]).toMatchObject({label:value});
      pickers[0]!.select(0);pickers[0]!.accept();expect(mocks.clipboard).toHaveBeenCalledExactlyOnceWith(value);
    }finally{producer.mockRestore();expression.mockRestore();plan.mockRestore();evaluatePlan.mockRestore();await rust.dispose();}
  });
  it.each(["point","line"] as const)("does not dispatch from %s hidden index or partial property",async(kind)=>{
    const source=sourceFor(kind),{fixture,run,request}=setup(source.join("\n"),"en",true,true,true),text=source[line]!;
    for(const character of [text.indexOf("A["),text.indexOf("["),text.indexOf("[")+1,text.indexOf("]"),text.indexOf("#"),...(kind==="line"?[text.indexOf("end"),text.lastIndexOf("#")]:[])]){
      fixture.editor.selection.active={line,character};await run();expect(request).not.toHaveBeenCalled();
    }
    expect(mocks.clipboard).not.toHaveBeenCalled();
  });
  it.each([["point","stale"],["line","cancel"]] as const)("withholds direct %s source result after %s",async(kind,fault)=>{
    const source=sourceFor(kind),binary=inject("rustStdioParityBinaryPath" as never) as unknown;
    if(typeof binary!=="string"||!isAbsolute(binary))throw Error("missing immutable Rust stdio binary");
    const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary}),producer=vi.spyOn(outputInspection,"evaluateOutputNumericInspection");
    try{
      const {fixture,run,request,pickers}=setup(source.join("\n"),"en",true,true,true);
      request.mockImplementation(async input=>{const result=await rust.evaluateInput(input);if(fault==="stale")fixture.doc.version++;else pickers[0]!.hide();return result;});
      fixture.editor.selection.active={line,character:source[line]!.lastIndexOf("#")+1};
      await run();expect(request).toHaveBeenCalledOnce();expect(producer).not.toHaveBeenCalled();expect(mocks.clipboard).not.toHaveBeenCalled();
    }finally{producer.mockRestore();await rust.dispose();}
  });
});

describe("#2552 ordered namespace const-name joins the actual generated line property", () => {
  const source = (read="H[j]#length", range="min:0,max:1,step:1", producer="10+20*i", later="j",
    wrapper: "namespace" | "nested" | "conditional" = "namespace", neighbor=false) => [
    "nui 1", "for tick in range(min:0,max:0,step:1) carry clock:number=0 {", "next clock=clock+1", "}",
    "for i in range(min:0,max:1,step:1){", `line H=segment(start:(0,i*10),end:(${producer},i*10))`, "}",
    ...(neighbor?["for k in range(min:0,max:1,step:1){","line K=segment(start:(100,k*10),end:(110+20*k,k*10))","}"]:[]),
    `for j in range(${range}){`, "namespace W {",
    ...(wrapper==="nested"?["namespace Nested {"]:wrapper==="conditional"?["if(j<0){"]:[]),
    `const selected:number=${read}`, `point Reader=coordinate(x:selected,y:${later})`,
    ...(wrapper==="namespace"?[]:["}"]), "}",
    ...(neighbor?["namespace Neighbor {","const selected:number=K[j]#length","point Reader=coordinate(x:selected,y:j)","}"]:[]), "}"
  ];
  const nativeFor=()=>{
    const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
    if(typeof binary!=="string"||!isAbsolute(binary))throw Error("missing immutable native evaluator");
    return new RustEvaluationProcess(binary);
  };
  const nameCaret=(lines:readonly string[], occurrence=0)=>{
    const matches=lines.flatMap((text,line)=>text.includes("const selected")?[line]:[]);
    const line=matches[occurrence]!;
    return {line,character:lines[line]!.indexOf("selected")};
  };
  it.each([
    ["H[j]#length","min:0,max:1,step:1","10+20*i","j","namespace",["10","30"],1],
    ["H[j]#length","min:1,max:1,step:1","10+20*i","j","namespace",["30"],1],
    ["H[j]#length","min:0,max:2,step:1","10+20*i","j","namespace",[],1],
    ["H[j+2]#length","min:0,max:1,step:1","10+20*i","j","namespace",[],0],
    ["H[j+0]#length","min:0,max:1,step:1","10+20*i","j","namespace",[],0],
    ["H[0]#length","min:0,max:1,step:1","10+20*i","j","namespace",[],0],
    ["H[j]#length+0","min:0,max:1,step:1","10+20*i","j","namespace",[],0],
    ["H[j]#length","min:0,max:1,step:1","(10+20*i)/(1-i)","j","namespace",[],1],
    ["H[j]#length","min:0,max:1,step:1","10+20*i","1/(1-j)","namespace",[],1],
    ["H[j]#length","min:0,max:1,step:1","10+20*i","j","nested",[],0],
    ["H[j]#length","min:0,max:1,step:1","10+20*i","j","conditional",[],0]
  ] as const)("admits only the exact namespace/property name and successful terminal (%s / %s / %s / %s / %s)",async(read,range,producer,later,wrapper,values,requests)=>{
    const lines=source(read,range,producer,later,wrapper),ctx=setup(lines.join("\n"),"en",true,true,true);
    const rust=nativeFor();ctx.rust.get.mockReturnValue(rust as unknown as typeof ctx.sharedProcess);
    const receipt=vi.spyOn(rust,"requestWithWireReceipt");
    try{
      ctx.fixture.editor.selection.active=nameCaret(lines);
      await ctx.run();
      const picker=ctx.pickers.at(-1);
      expect(picker?.items.flatMap(row=>row.copy===undefined?[]:[row.copy])??[]).toEqual(values);
      expect(receipt).toHaveBeenCalledTimes(requests);
      if(requests)expect((receipt.mock.calls[0]![0] as EvaluateDocumentInput).inspectionSelector).toMatchObject({
        mode:"localRangeGeneratedInput",selector:{localRange:{selected:{kind:"const-name",lexical:{kind:"namespace"}}},generatedInput:{addresses:[{parameterKey:'["property"]',targetMemberIndex:0}]}}
      });
      if(values.length){
        if(!picker)throw Error("missing result picker");
        expect(picker.items).toMatchObject(values.map((label,index)=>({
          label,description:`= ${read}`,copy:label,
          ...(values.length>1?{detail:`Iteration ${index+1} (${index})`}:{})
        })));
        if(values.length===1)expect(picker.items[0]?.detail).toBeUndefined();
        picker.select(values.length-1);picker.accept();
        await vi.waitFor(()=>expect(mocks.clipboard).toHaveBeenCalledExactlyOnceWith(values.at(-1)));
      }else expect(mocks.clipboard).not.toHaveBeenCalled();
    }finally{rust.dispose();}
  });
  it("preserves the ordinary payload and terminal parity; rejects genuine equal-valued sibling and altered selection receipts",async()=>{
    const lines=source(undefined,undefined,undefined,undefined,undefined,true),ctx=setup(lines.join("\n"),"en",true,true,true);
    const rust=nativeFor();ctx.rust.get.mockReturnValue(rust as unknown as typeof ctx.sharedProcess);
    const receipt=vi.spyOn(rust,"requestWithWireReceipt");
    try{
      ctx.fixture.editor.selection.active=nameCaret(lines);await ctx.run();
      ctx.fixture.editor.selection.active=nameCaret(lines,1);await ctx.run();
      expect(receipt).toHaveBeenCalledTimes(2);
      const first=receipt.mock.calls[0]![0] as EvaluateDocumentInput, second=receipt.mock.calls[1]![0] as EvaluateDocumentInput;
      const selector=first.inspectionSelector, neighbor=second.inspectionSelector;
      if(selector?.mode!=="localRangeGeneratedInput"||neighbor?.mode!=="localRangeGeneratedInput")throw Error("missing closed pair");
      const firstPayload=(await receipt.mock.results[0]!.value).payload as EvaluationPayload;
      const secondPayload=(await receipt.mock.results[1]!.value).payload as EvaluationPayload;
      const {localLoopInspectionResult,generatedOccurrenceInputInspectionResult,...normal}=firstPayload;
      const ordinaryInput={...first};delete ordinaryInput.inspectionSelector;
      expect(normal).toEqual(await rust.request(ordinaryInput));
      expect(localLoopInspectionResult).toEqual(ctx.payload({...ordinaryInput,inspectionSelector:{mode:"localRange",selector:selector.selector.localRange}}).localLoopInspectionResult);
      const observed=evaluationPayloadToResult(firstPayload), foreign=evaluationPayloadToResult(secondPayload);
      const a=observed.generatedOccurrenceInputInspectionResult?.rows[0], b=foreign.generatedOccurrenceInputInspectionResult?.rows[0];
      if(a?.status!=="resolved"||b?.status!=="resolved")throw Error("missing actual selected line rows");
      expect(a.generatedElementId).not.toBe(b.generatedElementId);
      expect(observed.computedGeometry.get(a.generatedElementId)).toMatchObject({kind:"line",length:10});
      expect(foreign.computedGeometry.get(b.generatedElementId)).toMatchObject({kind:"line",length:10});
      const producerId=a.targetOccurrencePath[0]!.templateForGroupId;
      expect(admitsLocalRangeGeneratedInputResult(observed,selector.selector,producerId)).toBe(true);
      const wrong=structuredClone(observed);
      const wrongRows=wrong.generatedOccurrenceInputInspectionResult!.rows as Array<typeof a>;
      wrongRows[0]={...wrongRows[0]!,generatedElementId:b.generatedElementId,targetOccurrencePath:b.targetOccurrencePath};
      expect(admitsLocalRangeGeneratedInputResult(wrong,selector.selector,producerId)).toBe(false);
      const anotherOrdinal=observed.generatedOccurrenceInputInspectionResult?.rows[1];
      if(anotherOrdinal?.status!=="resolved")throw Error("missing second actual line");
      const ordinalMismatch=structuredClone(observed);
      const ordinalRows=ordinalMismatch.generatedOccurrenceInputInspectionResult!.rows as Array<typeof a>;
      ordinalRows[0]={...ordinalRows[0]!,generatedElementId:anotherOrdinal.generatedElementId,targetOccurrencePath:anotherOrdinal.targetOccurrencePath};
      expect(admitsLocalRangeGeneratedInputResult(ordinalMismatch,selector.selector,producerId)).toBe(false);
      const missing=structuredClone(observed);missing.localLoopInspectionResult=undefined;
      expect(admitsLocalRangeGeneratedInputResult(missing,selector.selector,producerId)).toBe(false);
      expect(generatedOccurrenceInputInspectionResult).toBeDefined();
      const actualNeighbor=neighbor.selector.generatedInput.addresses[0]!;
      const badTarget={...first,inspectionSelector:{...selector,selector:{...selector.selector,generatedInput:{addresses:selector.selector.generatedInput.addresses.map(address=>({...address,targetTemplateId:actualNeighbor.targetTemplateId}))}}}};
      const badSlot={...first,inspectionSelector:{...selector,selector:{...selector.selector,generatedInput:{addresses:selector.selector.generatedInput.addresses.map(address=>({...address,parameterKey:'["geometryArg","0"]'}))}}}};
      const local=selector.selector.localRange, otherLocal=neighbor.selector.localRange;
      if(local.selected.kind!=="const-name"||otherLocal.selected.kind!=="const-name"||!local.selected.lexical||!otherLocal.selected.lexical)throw Error("missing actual namespace descriptors");
      const foreignLexical=otherLocal.selected.lexical;
      const badLexical={...first,inspectionSelector:{...selector,selector:{...selector.selector,localRange:{...local,selected:{...local.selected,lexical:foreignLexical}}}}};
      const badVersion={...first,inspectionSelector:{...selector,selector:{...selector.selector,localRange:{...local,selected:{...local.selected,statementId:otherLocal.selected.statementId}}}}};
      const wrongBinder={...first,inspectionSelector:{...selector,selector:{...selector.selector,localRange:{...local,iterationBindingId:"wrong-iteration-binding"}}}};
      const badControl={...first,inspectionSelector:{...selector,selector:{...selector.selector,generatedInput:{addresses:selector.selector.generatedInput.addresses.map(address=>{
        if(!address.scalarVersion?.localControl)throw Error("missing actual local control");
        return {...address,scalarVersion:{...address.scalarVersion,localControl:{...address.scalarVersion.localControl,scopeId:foreignLexical.scopeId}}};
      })}}}};
      for(const input of [badTarget,badSlot,badLexical,badVersion,wrongBinder,badControl]){
        const rejected=await rust.request(input as EvaluateDocumentInput) as EvaluationPayload;
        expect(rejected.localLoopInspectionResult).toBeUndefined();expect(rejected.generatedOccurrenceInputInspectionResult).toBeUndefined();expect(rejected).toEqual(normal);
      }
    }finally{rust.dispose();}
  });
  it("does not dispatch a namespace child index or property token",async()=>{
    const lines=source(),ctx=setup(lines.join("\n"),"en",true,true,true);
    const {line}=nameCaret(lines),text=lines[line]!;
    for(const character of [text.indexOf("[")+1,text.indexOf("#length")+1]){
      ctx.fixture.editor.selection.active={line,character};await ctx.run();
      expect(ctx.request).not.toHaveBeenCalled();
    }
    expect(mocks.clipboard).not.toHaveBeenCalled();
  });
  it.each(["foreign","stale","cancel"] as const)("withholds namespace pair Copy after %s",async(fault)=>{
    const lines=source(),ctx=setup(lines.join("\n"),"en",true,true,true),rust=nativeFor();
    ctx.rust.get.mockReturnValue(rust as unknown as typeof ctx.sharedProcess);
    const actual=rust.requestWithWireReceipt.bind(rust);
    const receipt=vi.spyOn(rust,"requestWithWireReceipt").mockImplementation(async(input,invocation)=>{
      const result=await actual(input,fault==="foreign"?{}:invocation);
      if(fault==="stale")ctx.fixture.doc.version++;
      if(fault==="cancel")ctx.fixture.generation++;
      return result;
    });
    try{
      ctx.fixture.editor.selection.active=nameCaret(lines);await ctx.run();expect(receipt).toHaveBeenCalledOnce();
      expect(ctx.pickers.every(picker=>picker.items.every(row=>row.copy===undefined))).toBe(true);
      expect(mocks.clipboard).not.toHaveBeenCalled();
    }finally{rust.dispose();}
  });
});

it.each(["en","ja"] as const)("#2203 S1 direct local public coordinate point value via registered real Rust (%s)",async language=>{
  const lines=["nui 1","module M(x: number){","  point Marker=coordinate(x:x,y:4)","  export {Marker}","}",
    "instance First=M(x:3)","instance Second=M(x:7)","instance Failed=M(x:1/0)","const instance Hidden=M(x:9)",
    "point ReadA=from(source:First.Marker)","point ReadB=from(source:Second.Marker)","point FailedRead=from(source:Failed.Marker)","point HiddenRead=from(source:Hidden.Marker)"];
  const ctx=setup(lines.join("\r\n"),language,true),{fixture,run,request,pickers}=ctx;
  const provided=inject("rustStdioParityBinaryPath" as never) as unknown;
  if(typeof provided!=="string"||!isAbsolute(provided))throw Error("missing immutable Rust binary");
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:provided});
  const demand=vi.spyOn(await import("../../src/geometry/calculationOnlyQuery"),"calculationOnlyQueryEndpointFor");
  request.mockImplementation(input=>rust.evaluateInput(input));
  const ja=language==="ja",close=ja?"閉じる":"Close";
  const select=(line:number,token:string,delta=0)=>{fixture.editor.selection.active={line,character:lines[line]!.indexOf(token)+delta};};
  try {
    // Other roles, including the public receiver and its dot, are not the selected public point.
    for(const [line,token,delta] of [[9,"First",0],[9,"First",5],[9,"from",0],[9,"source",0],[12,"Marker",0]] as const){
      select(line,token,delta);await run();expect(pickers.at(-1)!.items.map(row=>row.label)).toEqual([close]);
    }
    expect(request).not.toHaveBeenCalled();expect(ctx.rust.get).not.toHaveBeenCalled();
    for(const [line,x] of [[9,3],[10,7]] as const){
      const values=[`(${x}, 4)`,String(x),"4"];
      for (const [row,value] of values.entries()){
        select(line,"Marker",[0,1,"Marker".length][row]!);
        const before=request.mock.calls.length,copies=mocks.clipboard.mock.calls.length;
        await run();const picker=pickers.at(-1)!;
        expect(picker.items.map(item=>[item.label,item.description])).toEqual([[values[0],ja?"= 座標":"= Coordinates"],[values[1],"= x"],[values[2],"= y"]]);
        expect(request).toHaveBeenCalledTimes(before+1);
        expect(request.mock.calls.at(-1)![0].inspectionSelector).toBeUndefined();
        expect(request.mock.calls.at(-1)![0]).not.toHaveProperty("calculationOnlyQueryEndpointId");
        expect(mocks.clipboard).toHaveBeenCalledTimes(copies);
        picker.select(row);picker.accept();expect(mocks.clipboard).toHaveBeenCalledTimes(copies+1);expect(mocks.clipboard).toHaveBeenLastCalledWith(value);
      }
    }
    const copies=mocks.clipboard.mock.calls.length,count=request.mock.calls.length;
    select(11,"Marker");await run();expect(pickers.at(-1)!.items.map(row=>row.label)).toEqual([close]);
    expect(request).toHaveBeenCalledTimes(count+1);expect(mocks.clipboard).toHaveBeenCalledTimes(copies);
    select(9,"Marker");request.mockRejectedValueOnce(Error("Rust unavailable"));await run();
    expect(pickers.at(-1)!.items.map(row=>row.label)).toEqual([close]);expect(request).toHaveBeenCalledTimes(count+2);
    for(const invalidate of [()=>pickers.at(-1)!.esc(),()=>{fixture.editor.selection.active.character++},()=>{fixture.generation++},()=>{fixture.doc.version++}]){
      select(9,"Marker");await run();const picker=pickers.at(-1)!;expect(picker.items).toHaveLength(3);
      picker.select(0);invalidate();picker.accept();expect(mocks.clipboard).toHaveBeenCalledTimes(copies);
    }
    expect(request).toHaveBeenCalledTimes(count+6);
    expect(fixture.doc.getText()).toBe(lines.join("\r\n"));
    expect(demand).not.toHaveBeenCalled();
  }finally{demand.mockRestore();await rust.dispose();}
},30_000);

it("#2203 S1 graph-backed member source never falls through to local evaluation",async()=>{
  const lines=["nui 1",'import "./parts.nui" as lib',"module M(){","  point Marker=coordinate(x:3,y:4)","  export {Marker}","}",
    "instance First=M()","point Read=from(source:First.Marker)","instance Saved=lib::Mark()"];
  const ctx=await graphSetup(lines.join("\n"));
  ctx.fixture.editor.selection.active={line:7,character:lines[7]!.indexOf("Marker")};
  await ctx.run();
  expect(ctx.pickers.at(-1)!.items.map(row=>row.label)).toEqual(["Close"]);
  expect(ctx.request).not.toHaveBeenCalled();expect(mocks.clipboard).not.toHaveBeenCalled();
});
