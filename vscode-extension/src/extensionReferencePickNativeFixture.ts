import { commandHandlerFor, documentFor, editorFor, emitDocumentChange, messageHandlerFor, mocks, openPanelFor, registerReleasingTestCleanup, setup, type TestDocument, type TestEditor, type TestPanel } from "./extensionTestFixture";
import { realpathSync } from "node:fs";
import * as vscode from "vscode";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, inject } from "vitest";
import { isLastGoodDslDocument, type LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { createOpenDocumentAnalysisRegistry } from "./openDocumentAnalysisRegistry";
import type { ExtensionToVscodeMessage } from "../../src/vscode/protocol";
import {needsNativeScheduleReceipt} from "../../src/node/nativeRuntimePublication";
import { RustEvaluationProcess } from "../../src/node/rustEvaluationProcess";
import { createRustStdioParityClient } from "../../test/evaluationParitySupport";
import { type VscodeMultiDocumentHost, type VscodeMultiDocumentDiagnosticsState } from "./multiDocumentHost";
import { createVscodeModuleMultiDocumentHost } from "./moduleMultiDocumentHost";
import { activate } from "./extension";

import { type RegisteredPickStartOptions } from "./registeredPickStartObserver";
import { runAndObserveRegisteredPickStart } from "./registeredPickStartTestAdapter";

// Observe the actual postMessage transport; never poll at a per-test
// one-second deadline around asynchronous native graph publication.
export const runAndWaitForRegisteredPickStart = (
  canvas:TestPanel,run:NonNullable<ReturnType<typeof commandHandlerFor>>,options?:RegisteredPickStartOptions
) => runAndObserveRegisteredPickStart({
  postMessage:canvas.webview.postMessage,showErrorMessage:mocks.showErrorMessage,run,options,
  activeDocument:()=>mocks.activeTextEditor?.document
});

export const complete = [
    "nui 1", 'import "./lib.nui" as lib',
    "line A = segment(start: (0,0), end: (10,0))",
    "line B = segment(start: (10,-10), end: (10,10))",
    "point From = coordinate(x:0, y:0)", "point To = coordinate(x:15,y:0)",
    "transformCopy Copy(", "  startPoint: From,", "  endPoint: To,",
    "  parts: [", "    Top: A,", "    Bottom: B,", "  ],", ")",
    "point AfterCopy = offset(from: Copy.Top#end, dx:0, dy:0)",
    "point Kept = coordinate(x:4,y:44)", "instance Neighbor = lib::Mark()", ""
  ].join("\n");
export const holes = complete.replace("startPoint: From", "startPoint: <?>").replace("endPoint: To", "endPoint: <?>")
    .replace("Top: A", "Top: <?>").replace("Bottom: B", "Bottom: <?>");
export const library = "nui 1\nexport record Config(x: number)\nexport module Mark() {\n point Fixed = coordinate(x: 31,y:41)\n}\n";
export const setupNative = async <R>(raw: string, key: string | number, value: string, action: (input: {
    run: NonNullable<ReturnType<typeof commandHandlerFor>>;
    replies: () => ExtensionToVscodeMessage[];
    runAndWaitForPickStart: (options?:RegisteredPickStartOptions) => Promise<Extract<ExtensionToVscodeMessage, { type: "referencePickStartRequest" }>>;
    proof: { from: number; to: number };
    doc: TestDocument; editor: TestEditor; panel: TestPanel;
    emit: (data: unknown) => Promise<void>;
    patches: {from: number; to: number; text: string}[];
    host: ReturnType<typeof createVscodeModuleMultiDocumentHost>;
    rust: ReturnType<typeof createRustStdioParityClient>;
    acknowledge: () => Promise<unknown>;
    currentDraftAt: (offset: number) => Promise<NonNullable<Awaited<ReturnType<VscodeMultiDocumentHost["unassignedReferencePickSemanticSnapshotFor"]>>>>;
    currentCompleted: (source: string) => Promise<LastGoodDslDocument>;
    savedPath: string;
    pickListenerCount: () => number;
    waitForPickRetirement: (idleListenerCount: number) => Promise<void>;
    /** Send a known terminal result while observing the current Pick's real
     * disposal. Deliberately not used for intermediate or stale events. */
    emitAndWaitForPickRetirement: (idleListenerCount: number, result: unknown) => Promise<void>;
    undo: () => Promise<unknown>;
    redo: () => Promise<unknown>;
  }) => Promise<R>, existingDirectory?: string, rootOnDisk?: string, savedLibrary = library,
  prepareSavedDependencies?: (dir: string) => Promise<void>, options?: { namespaceTransition?: true; nativeTransition?: true; multipleReplacements?: true }) => {
    const dir = existingDirectory ?? realpathSync(await mkdtemp(join(tmpdir(), "nui-2570-s2a-")));
    const root = rootOnDisk ?? join(dir, "root.nui"), lib = join(dir, "lib.nui");
    const registry = createOpenDocumentAnalysisRegistry({ stagedRootScalarReferenceRoles: true, namespaceTransition: options?.namespaceTransition });
    const host = createVscodeModuleMultiDocumentHost(registry, true);
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: inject("rustStdioParityBinaryPath" as never) as unknown as string });
    const nativeProcess=options?.nativeTransition?new RustEvaluationProcess(inject("rustStdioParityBinaryPath" as never) as unknown as string,{localLabelPresentation:true,scheduleReceipt:needsNativeScheduleReceipt}):undefined;
    let panel: TestPanel | undefined;
    const diagnosticsWaiters = new Set<() => void>();
    const cancelDiagnosticsWaiters = () => { for (const stop of diagnosticsWaiters) stop(); };
    const releaseDiagnosticsCleanup=registerReleasingTestCleanup(cancelDiagnosticsWaiters);
    try {
      await writeFile(root, raw);
      await writeFile(lib, savedLibrary);
      await prepareSavedDependencies?.(dir);
      const doc = documentFor(root, `file://${root}`, raw);
      doc.languageId = "nui";
      const editor = editorFor(doc);
      const from = typeof key === "number" ? key : raw.indexOf(`${key}: ${value}`) + key.length + 2;
      const to = from + value.length;
      const anchor = doc.positionAt(from), active = doc.positionAt(to);
      Object.assign(editor.selection, { anchor, active, start: anchor, end: active, isEmpty: false });
      editor.selections = [editor.selection];
      mocks.evaluateRust = rust.evaluateInput;
      mocks.actualNativeRustProcess=nativeProcess;
      setup(false, editor, [doc], undefined, () => { registry.start(); host.start(); },
        (context, focus) => { context.subscriptions.push(registry); activate(context, focus, registry); });
      mocks.showTextDocument.mockResolvedValue(editor);
      const patches: {from: number; to: number; text: string}[] = [];
      const undoStack: string[] = [];
      const redoStack: string[] = [];
      const apply = (text: string, reason?: number) => {
        doc.setSourceText(text);
        doc.version++;
        emitDocumentChange(doc, reason);
      };
      const multipleReplacements = options?.multipleReplacements;
      editor.edit.mockImplementation(async (callback, options) => {
        expect(options).toEqual({undoStopBefore:true, undoStopAfter:true});
        editor.editBuilder.replace.mockClear();
        callback(editor.editBuilder);
        const replacements = editor.editBuilder.replace.mock.calls;
        if (multipleReplacements) expect(replacements.length).toBeGreaterThan(0);
        else expect(replacements).toHaveLength(1);
        const edits = replacements.map(([range,text]) => ({
          from: doc.offsetAt(range.start), to: doc.offsetAt(range.end), text
        })).sort((a,b) => b.from-a.from);
        return commitEdits(edits);
      });
      const commitEdits=(edits: {from:number;to:number;text:string}[])=>{
        const before = doc.getText();
        let next = before;
        let limit = before.length;
        for (const edit of edits) {
          expect(edit.to).toBeLessThanOrEqual(limit);
          next = next.slice(0,edit.from) + edit.text + next.slice(edit.to);
          limit = edit.from;
        }
        patches.push(...edits);
        undoStack.push(before);
        redoStack.length=0;
        apply(next);
        return true;
      };
      mocks.applyEdit.mockImplementation(async (edit: (typeof mocks.workspaceEdits)[number])=>{
        const replacements=edit.replacements;
        expect(replacements.length).toBeGreaterThan(0);
        const edits=replacements.map(({uri,range,replacement})=>{
          expect(uri).toBe(doc.uri);
          if(!(range instanceof vscode.Range))throw Error("Missing native WorkspaceEdit range");
          return {from:doc.offsetAt(range.start),to:doc.offsetAt(range.end),text:replacement};
        }).sort((a,b)=>b.from-a.from);
        return commitEdits(edits);
      });
      // Completed operands still take the ordinary editor command route.
      mocks.executeCommand.mockImplementation(async (name, args) => {
        if (name === "undo" || name === "redo") {
          const fromStack=name==="undo"?undoStack:redoStack;
          const toStack=name==="undo"?redoStack:undoStack;
          const next=fromStack.pop();
          if(next===undefined)throw new Error("No committed editor transaction to "+name);
          toStack.push(doc.getText());
          apply(next,name==="undo"?1:2);
          return true;
        }
        if (name !== "editor.action.insertSnippet") return undefined;
        expect(args.ranges).toHaveLength(1);
        const [range] = args.ranges;
        const edit = {from:doc.offsetAt(range.start),to:doc.offsetAt(range.end),text:args.snippet as string};
        patches.push(edit);
        const before = doc.getText();
        undoStack.push(before);
        redoStack.length=0;
        apply(before.slice(0, edit.from) + edit.text + before.slice(edit.to));
        return true;
      });
      const canvas = panel = openPanelFor(editor);
      canvas.webview.postMessage.mockResolvedValue(true);
      const receive = messageHandlerFor(canvas);
      const listeners = new Set<(message: unknown) => unknown>();
      const retirements = new Map<(message: unknown) => unknown, () => void>();
      canvas.webview.onDidReceiveMessage.mockImplementation(listener => {
        listeners.add(listener);
        return { dispose: () => {
          listeners.delete(listener);
          const retired = retirements.get(listener);
          retirements.delete(listener);
          retired?.();
        } };
      });
      const waitForPickRetirement = (idleListenerCount: number) => {
        expect(listeners.size).toBe(idleListenerCount + 1);
        const listener = [...listeners].at(-1)!;
        const releaseRetirementCleanup=registerReleasingTestCleanup(() => { retirements.delete(listener); });
        return new Promise<void>(resolve => retirements.set(listener,()=>{releaseRetirementCleanup();resolve();}));
      };
      const emit = async (data: unknown) => {
        for (const listener of [...listeners]) await listener(JSON.parse(JSON.stringify(data)));
      };
      const emitAndWaitForPickRetirement = async (idleListenerCount: number, result: unknown) => {
        const retired = waitForPickRetirement(idleListenerCount);
        await emit(result);
        await retired;
      };
      const replies = () => canvas.webview.postMessage.mock.calls.map(([msg]) => msg as ExtensionToVscodeMessage);
      // All current-graph consumers in this fixture share the same terminal
      // publication boundary, including subsequent edits and Undo. A Pick's
      // retired listener proves its edit is finished, not that the next saved
      // graph has been installed. Never retry a semantic query on a timer.
      const native = doc as unknown as vscode.TextDocument;
      const waitForCurrentDiagnostics = () => {
        const sourceVersion = doc.version;
        const sourceUri = doc.uri.toString();
        const rawSource = doc.getText();
        const normalized = rawSource.replace(/\r\n/g, "\n");
        return new Promise<Extract<VscodeMultiDocumentDiagnosticsState, { status: "current" }>>((resolve, reject) => {
          const cleanup = () => { subscription.dispose(); diagnosticsWaiters.delete(stop); };
          const fail = (message: string) => { cleanup(); reject(Error(message)); };
          const stop = () => fail("Registered fixture finished before diagnostics settled");
          const observe = () => {
            if (doc.version !== sourceVersion || doc.uri.toString() !== sourceUri || doc.getText() !== rawSource) {
              fail("Registered fixture Source changed before diagnostics settled");
              return;
            }
            const state = host.diagnosticsStateFor(native);
            if (state.documentVersion !== sourceVersion) return;
            if (state.status === "unavailable") {
              fail("Registered fixture diagnostics are unavailable");
            } else if (state.status === "current") {
              if (state.owner === "multi-document" && (state.snapshot.documentVersion !== sourceVersion ||
                  state.snapshot.graph.rootSource.normalizedSource !== normalized)) {
                fail("Registered fixture graph does not own the captured Source");
              } else {
                cleanup();
                resolve(state);
              }
            }
          };
          diagnosticsWaiters.add(stop);
          // Subscribe before the first read to avoid losing a synchronous
          // terminal event; current-at-entry and subsequent revisions share it.
          const subscription = host.onDiagnosticsChanged(uri => { if (uri === sourceUri) observe(); });
          observe();
        });
      };
      const currentDraftAt = async (offset: number) => {
        const state = await waitForCurrentDiagnostics();
        const snapshot = await host.unassignedReferencePickSemanticSnapshotFor(native, offset);
        if (state.owner !== "multi-document" || !snapshot?.compiled.unassignedReferenceDraft ||
            snapshot.documentVersion !== state.documentVersion || snapshot.documentVersion !== doc.version ||
            snapshot.compiled !== state.snapshot.compiled || snapshot.graphRevision !== state.snapshot.graphRevision ||
            snapshot.sourceText !== doc.getText().replace(/\r\n/g, "\n")) {
          throw Error("Missing exact current saved draft at the requested source slot");
        }
        return snapshot;
      };
      const currentCompleted = async (source: string) => {
        const state = await waitForCurrentDiagnostics();
        const snapshot = await host.languageSemanticSnapshotFor(native);
        if (!snapshot || !isLastGoodDslDocument(snapshot.compiled) ||
            snapshot.documentVersion !== state.documentVersion || snapshot.documentVersion !== doc.version ||
            snapshot.sourceText !== source.replace(/\r\n/g, "\n") ||
            snapshot.sourceText !== doc.getText().replace(/\r\n/g, "\n") ||
            (state.owner === "multi-document" && (snapshot.compiled !== state.snapshot.compiled ||
              snapshot.graphRevision !== state.snapshot.graphRevision))) {
          throw Error("Missing exact current completed Source graph");
        }
        return snapshot.compiled;
      };
      await Promise.all([waitForCurrentDiagnostics(), receive({ type: "webviewReady" })]);
      await receive({ type: "webviewAuthoritativeDocumentReady", documentVersion: doc.version });
      const run = commandHandlerFor("nuinuiCAD.pickReferenceFromCanvas");
      if (!run) throw Error("Reference Pick was not registered");
      const runAndWaitForPickStart=(options?:RegisteredPickStartOptions)=>runAndWaitForRegisteredPickStart(canvas,run,options);
      return await action({ run, replies, runAndWaitForPickStart, proof: { from, to }, doc, editor, panel: canvas, emit, patches, host, rust, savedPath: lib, undo: async () => vscode.commands.executeCommand("undo"),redo: async () => vscode.commands.executeCommand("redo"),
        pickListenerCount: () => listeners.size, waitForPickRetirement, emitAndWaitForPickRetirement, currentDraftAt, currentCompleted,
        acknowledge: async () => receive({ type: "webviewAuthoritativeDocumentReady", documentVersion: doc.version })
      });
    } finally {
      releaseDiagnosticsCleanup();
      cancelDiagnosticsWaiters();
      panel?.dispose(); host.dispose(); registry.dispose(); nativeProcess?.dispose(); mocks.actualNativeRustProcess=undefined; await rust.dispose();
      if (!existingDirectory) await rm(dir, {recursive:true,force:true});
    }
  };


export const documentMeasurementFixture=(owner:"file"|"example",builtin:string,depth:number,saved:boolean,withModule:boolean)=>{
    const body=[...Array.from({length:depth},(_,i)=>`namespace G${i} {`),
      "point A=coordinate(x:0,y:0)","point B=coordinate(x:12,y:0)","point C=coordinate(x:12,y:5)",
      "line AB=segment(start:A,end:B)","line BC=segment(start:B,end:C)","line Rail=join(paths:[AB,BC],closed:false)",
      `const Measure:number=${builtin==="pathDistance"?"pathDistance(path:<?>,point1:<?>,point2:<?>)":builtin==="tangentAngle"?"tangentAngle(path:<?>,point:<?>)":builtin+"(<?>,<?>)"}`,
      "const Twice:number=Measure*2","point Reader=coordinate(x:Twice,y:1)","point Outside=coordinate(x:99,y:99)",
      ...Array.from({length:depth},()=>"}")];
    return ["nui 1",...(saved?['import "./lib.nui" as lib']:[]),...(withModule?["module Local() {", "point Outside=coordinate(x:44,y:44)","}"]:[]),
      ...(owner==="example"?["example {"]:[]),...body,...(withModule?["instance LocalInstance=Local()"]:[]),
      ...(saved?["instance Saved=lib::Mark()"]:[]),...(owner==="example"?["}"]:[])].join("\n");
  };
