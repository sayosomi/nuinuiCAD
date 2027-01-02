import { withRegisteredHostProof } from "../../test/registeredHostProof";
import { RustEvaluationProcess } from "../../src/node/rustEvaluationProcess";
import { runAndWaitForRegisteredPickStart } from "./extensionReferencePickNativeFixture";
import {
  commandHandlerFor,
  copyTestReferenceRoles,
  documentFor,
  editorFor,
  emitActiveEditorChange,
  emitDocumentOpen,
  emitDocumentChange,
  emitDocumentClose,
  emitPanelViewState,
  emitTabsChange,
  findCopyReferenceLeaf,
  latestContextValueFor,
  messageHandlerFor,
  canvasTabInputFor,
  mocks,
  isNuiRefactorRegistration,
  openPanelFor,
  openOutputPreviewPanelFor,
  setup,
  setupAuthoredNativeGraph,
  trackMock,
  type TestDocument,
  type TestEditor,
  type TestPanel,
  waitForRegisteredSourceDiagnostics,
  registerReleasingTestCleanup,
  retireFixtureContext
} from "./extensionTestFixture";
import { type VscodeReferencePickConfirmedResult } from "../../src/vscode/referencePickProtocol";
import { evaluateElementsReference } from "../../src/geometry/evaluationEngine";
import { buildEvaluationOptions } from "../../src/geometry/productionEvaluationContext";
import { evaluatePreparedRust, prepareRustEvaluation } from "../../src/geometry/rustEvaluationRunner";
import { worldToScreen } from "../../src/components/canvasViewport";
import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { createElement, useState } from "react";
import { realpathSync } from "node:fs";
import { runInNewContext } from "node:vm";
import * as vscode from "vscode";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, inject, it, onTestFailed, onTestFinished, vi } from "vitest";
import { compileFreshCanonicalText, isLastGoodDslDocument, type LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { compileDslDocument, parseDslSnapshot, queryDslFormatting, type CompiledDslDocument } from "@nuinuicad/nui-language";
import { createOpenDocumentAnalysisRegistry } from "./openDocumentAnalysisRegistry";
import { useVSCodeReferencePickSession } from "../../src/vscode/useVSCodeReferencePickSession";
import { requestsGeneratedOccurrenceInspection } from "../../src/vscode/protocol";
import type { ExtensionToVscodeMessage, VscodeToExtensionMessage, VscodeWebviewApi } from "../../src/vscode/protocol";
import { startVscodeReferencePickCanvasSession, selectVscodeReferencePickCanvasDraft, referencePickHoverForCanvasOption, moveVscodeReferencePickCanvasDraft, removeVscodeReferencePickCanvasDraft, confirmVscodeReferencePickCanvasSession, cancelVscodeReferencePickCanvasSession } from "../../src/vscode/referencePickCanvasSession";
import { evaluationPayloadToResult, evaluationResultToPayload } from "../../src/geometry/evaluationPayload";
import { setVscodeWebviewApi, vscodeWebviewApi } from "../../src/vscode/vscodeWebviewApiContext";
import { createRustStdioParityClient } from "../../test/evaluationParitySupport";
import type { EvaluationPayload } from "../../src/geometry/evaluationPayload";
import { initialCadDocumentState, useCadDocumentStore } from "../../src/state/cadDocumentStore";
import { initialCadUiState, useCadUiStore } from "../../src/state/cadUiStore";
import { canonicalVscodeDocumentId, observeVscodeMultiDocumentGraphPhases, type VscodeMultiDocumentGraphPhaseEvent } from "./multiDocumentHost";
import { createVscodeModuleMultiDocumentHost } from "./moduleMultiDocumentHost";
import { activate } from "./extension";
import { activate as activateProductionEntry } from "./extensionEntry";

describe("#2570 S2b1 registered extend authoring contract", () => {
  const body = (operation: string) => [
    "nui 1", "line A = segment(start:(0,0),end:(10,0))",
    "line B = segment(start:(0,10),end:(10,10))", operation,
    "point Later = coordinate(x:28,y:0)", "point After = offset(from:A#end,dx:0,dy:0)",
    "point AfterB = offset(from:B#end,dx:0,dy:0)", "point Kept = coordinate(x:90,y:14)", ""
  ].join("\n");
  const setupNative = async <R>(raw: string, key: string, value: string, action: (input: {
    run: NonNullable<ReturnType<typeof commandHandlerFor>>;
    replies: () => ExtensionToVscodeMessage[];
    runAndWaitForPickStart:()=>Promise<Extract<ExtensionToVscodeMessage,{type:"referencePickStartRequest"}>>;
    proof: { from: number; to: number };
    doc: TestDocument; editor: TestEditor;
    emit: (data: unknown) => Promise<void>;
    patches: {from: number; to: number; text: string}[];
    host: ReturnType<typeof createVscodeModuleMultiDocumentHost>;
    rust: ReturnType<typeof createRustStdioParityClient>;
    acknowledge: () => Promise<unknown>;
    undo: () => Promise<unknown>;
    root: string;
  }) => Promise<R>, savedPath?: string) => {
    const dir = realpathSync(await mkdtemp(join(tmpdir(), "nui-2570-s2b1-")));
    const root = savedPath ?? join(dir, "root.nui");
    const registry = createOpenDocumentAnalysisRegistry({ stagedRootScalarReferenceRoles: true });
    const host = createVscodeModuleMultiDocumentHost(registry, true);
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: inject("rustStdioParityBinaryPath" as never) as unknown as string });
    let panel: TestPanel | undefined;
    let context: ReturnType<typeof setup> | undefined;
    let cleanupPromise: Promise<void> | undefined;
    const cleanup = () => cleanupPromise ??= (async () => {
      const errors: unknown[] = [];
      const actions = [() => panel?.dispose(), () => host.dispose(),
        () => context && retireFixtureContext(context), () => registry.dispose(),
        () => rust.dispose(), () => rm(dir, {recursive:true,force:true})];
      for (const action of actions) {
        try { await action(); } catch (error) { errors.push(error); }
      }
      if (errors.length) throw new AggregateError(errors, "S2b1 registered Host cleanup failed");
    })();
    const releaseCleanup = registerReleasingTestCleanup(cleanup);
    let outcome: { ok: true; value: R } | { ok: false; error: unknown };
    try {
      if (!savedPath) await writeFile(root, raw);
      const doc = documentFor(root, `file://${root}`, await readFile(root, "utf8"));
      doc.languageId = "nui";
      const editor = editorFor(doc);
      const cell = key === "header" ? "extend " : "to: ";
      const from = raw.indexOf(cell + value) + cell.length;
      const to = from + value.length;
      const anchor = doc.positionAt(from), active = doc.positionAt(to);
      Object.assign(editor.selection, { anchor, active, start: anchor, end: active, isEmpty: false });
      editor.selections = [editor.selection];
      mocks.evaluateRust = rust.evaluateInput;
      context = setup(false, editor, [doc], undefined, () => { registry.start(); host.start(); },
        (context, focus) => { context.subscriptions.push(registry); activate(context, focus, registry); });
      mocks.showTextDocument.mockResolvedValue(editor);
      const patches: {from: number; to: number; text: string}[] = [];
      const undoStack: string[] = [];
      const apply = (text: string, reason?: number) => {
        doc.setSourceText(text);
        doc.version++;
        emitDocumentChange(doc, reason);
      };
      editor.edit.mockImplementation(async (callback, options) => {
        expect(options).toEqual({ undoStopBefore: true, undoStopAfter: true });
        editor.editBuilder.replace.mockClear();
        callback(editor.editBuilder);
        expect(editor.editBuilder.replace).toHaveBeenCalledTimes(1);
        const [range, text] = editor.editBuilder.replace.mock.calls[0]!;
        const edit = { from: doc.offsetAt(range.start), to: doc.offsetAt(range.end), text };
        const before = doc.getText();
        undoStack.push(before);
        patches.push(edit);
        apply(before.slice(0, edit.from) + edit.text + before.slice(edit.to));
        return true;
      });
      mocks.executeCommand.mockImplementation(async name => {
        if (name !== "undo") return undefined;
        const previous = undoStack.pop();
        if (previous === undefined) throw new Error("No committed editor transaction to undo");
        apply(previous, 1);
        return true;
      });
      const canvas = panel = openPanelFor(editor);
      canvas.webview.postMessage.mockResolvedValue(true);
      const receive = messageHandlerFor(canvas);
      const listeners = new Set<(message: unknown) => unknown>();
      canvas.webview.onDidReceiveMessage.mockImplementation(listener => {
        listeners.add(listener);
        return { dispose: () => listeners.delete(listener) };
      });
      const emit = async (data: unknown) => {
        for (const listener of [...listeners]) await listener(JSON.parse(JSON.stringify(data)));
      };
      const replies = () => canvas.webview.postMessage.mock.calls.map(([msg]) => msg as ExtensionToVscodeMessage);
      await Promise.all([waitForRegisteredSourceDiagnostics(host, doc), receive({ type: "webviewReady" })]);
      await receive({ type: "webviewAuthoritativeDocumentReady", documentVersion: doc.version });
      const run = commandHandlerFor("nuinuiCAD.pickReferenceFromCanvas");
      if (!run) throw Error("Reference Pick was not registered");
      outcome = { ok: true, value: await action({ run, replies,runAndWaitForPickStart:()=>runAndWaitForRegisteredPickStart(canvas,run), proof: { from, to }, doc, editor, emit, patches, host, rust, root,
        undo: async () => vscode.commands.executeCommand("undo"),
        acknowledge: async () => receive({ type: "webviewAuthoritativeDocumentReady", documentVersion: doc.version })
      }) };
    } catch (error) {
      outcome = { ok: false, error };
    }
    try { await cleanup(); }
    catch (cleanupError) {
      // Preserve the original failure (including its cause) first. A later
      // disposer must not replace the evidence for the initiating failure.
      if (!outcome.ok) throw new AggregateError([outcome.error, cleanupError],
        "Registered Host action and cleanup failed", { cause: cleanupError });
      throw cleanupError;
    } finally { releaseCleanup(); }
    if (!outcome.ok) throw outcome.error;
    return outcome.value;
  };


  it("control: complete registered Host real Rust consumes forward to and final changed endpoint", async () => {
    const source = body("extend A#end(to: Later)");
    await setupNative(source,"to","Later",async ({doc,host,rust})=>{
      const compiled = (await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument))?.compiled;
      if (!compiled || !isLastGoodDslDocument(compiled)) throw new Error("Complete input did not reach current registered Host");
      const runtime=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,
        buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
      expect(runtime.errors).toEqual([]);
      expect(runtime.computedGeometry.get(compiled.document.elements.find(e=>e.name==="After")!.id)).toMatchObject({x:28,y:0});
    });
  });
  it.each([
    {key:"header", operation:"extend <?>(to: <?>)", desired:{base:"A",pointKey:"end"}, role:"endpoint"},
    {key:"to", operation:"extend <?>(to: <?>)", desired:{base:"Later"}, role:"geometry"},
    {key:"to", operation:"extend A#end(to: <?>)", desired:{base:"Later"}, role:"geometry"}
  ])("registered owns exact $key cells of $operation", async ({key,operation,desired,role})=>{
    const source=body(operation);
    await setupNative(source,key,"<?>",async({runAndWaitForPickStart,doc,host,proof,replies,patches})=>{
      const semantic=await host.unassignedReferencePickSemanticSnapshotFor(doc as unknown as vscode.TextDocument,proof.to);
      // Future S2b1 must publish typed target-bound authority, not browse.
      const start=await runAndWaitForPickStart().then(next=> {
        const req = replies().findLast(x=>x.type==="referencePickStartRequest");
        expect(req).toBe(next);
        if (!next || next.type!=="referencePickStartRequest" || next.mode!=="target-bound" ||
          next.targetProof?.range.from!==proof.from || !semantic)
          throw new Error("MISSING EXACT REGISTERED STAGE PICK: "+JSON.stringify({key,proof,hasCurrentDraft:!!semantic,request:req, events:replies().map(x=>x.type), errors:mocks.showErrorMessage.mock.calls, warnings:mocks.showWarningMessage.mock.calls}));
        return next;
      });
      expect(start.targetProof).toMatchObject({ range: proof, oldText: "<?>", role, multiplicity: "single" });
      expect(start.graphSnapshot?.result.candidateReferences).toContainEqual(desired);
      expect(patches).toEqual([]);
      expect(doc.getText()).toBe(source);
    });
  });
  it.each([
    { order: ["header", "to"] as const },
    { order: ["to", "header"] as const }
  ])("fills one selected slot in either order, with honest Canvas and Undo: $order", async ({ order }) => {
    const initial = body("extend <?>(to: <?>)");
    await setupNative(initial, order[0], "<?>", async ({ runAndWaitForPickStart, doc, editor, emit, patches, host, rust, acknowledge, undo }) => {
      let text = initial;
      let previousRequestId: number | undefined;
      let beforeFinal = initial;
      for (const [turn, key] of order.entries()) {
        const start = key === "header" ? "extend " : "to: ";
        const from = doc.getText().indexOf(start + "<?>") + start.length;
        const to = from + 3;
        const anchor = doc.positionAt(from), active = doc.positionAt(to);
        Object.assign(editor.selection, { anchor, active, start: anchor, end: active, isEmpty: false });
        const current = await vi.waitFor(async () => {
          const semantic = await host.unassignedReferencePickSemanticSnapshotFor(doc as unknown as vscode.TextDocument, to);
          if (!semantic?.compiled.unassignedReferenceDraft?.compiled.document) throw new Error("No current stage-independent Canvas");
          return semantic.compiled.unassignedReferenceDraft.compiled.document;
        });
        const names = current.elements.map(element => element.name);
        expect(names).toContain("Later");
        expect(names).toContain("Kept");
        expect(names).not.toContain("After");
        expect(names).not.toContain("A");
        if (text.includes("extend A#end")) {
          expect(names).toContain("AfterB");
          expect(names).toContain("B");
        } else {
          expect(names).not.toContain("AfterB");
          expect(names).not.toContain("B");
        }
        await acknowledge();
        const request = await runAndWaitForPickStart().then(message=>{
          if (!message?.graphSnapshot || message.requestId === previousRequestId) throw new Error("No exact current native Pick");
          return message;
        });
        previousRequestId = request.requestId;
        expect(request.targetProof).toMatchObject({ range: { from, to }, role: key === "header" ? "endpoint" : "geometry" });
        const started = request.graphSnapshot!.result;
        if (key === "header") {
          expect(started.candidateReferences).toEqual(expect.arrayContaining([{ base: "A", pointKey: "end" }, { base: "B", pointKey: "end" }]));
          expect(started.candidateReferences.every(reference => reference.pointKey === "start" || reference.pointKey === "end")).toBe(true);
          const privateNames = request.graphSnapshot?.stageHeaderFrame?.evaluation.computedGeometry.map(item => item.name);
          expect(privateNames).toEqual(expect.arrayContaining(["A", "B"]));
          expect(privateNames).not.toContain("After");
          expect(privateNames).not.toContain("AfterB");
          expect(request.graphSnapshot?.stageHeaderFrame?.candidate.sourceText).toBe(text);
        } else {
          expect(request.graphSnapshot?.stageHeaderFrame).toBeUndefined();
          expect(started.candidateReferences).toContainEqual({ base: "Later" });
          expect(started.candidateReferences).not.toContainEqual({ base: "After" });
        }
        const reference = key === "header" ? { base: "A", pointKey: "end" } : { base: "Later" };
        const replacement = key === "header" ? "A#end" : "Later";
        await emit(started);
        if (turn === 1) beforeFinal = text;
        await emit({ ...started, status: "confirmed", resultKind: "geometry", references: [reference] });
        await vi.waitFor(() => expect(patches[turn]).toEqual({ from, to, text: replacement }));
        text = text.slice(0, from) + replacement + text.slice(to);
        expect(doc.getText()).toBe(text);
      }
      expect(text).toBe(body("extend A#end(to: Later)"));
      const final = await vi.waitFor(async () => {
        const candidate = (await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument))?.compiled;
        if (!candidate || !isLastGoodDslDocument(candidate)) throw new Error("Exact completed extend not current");
        return candidate;
      });
      const evaluation = evaluationPayloadToResult(await rust.evaluate(final.document.elements,
        buildEvaluationOptions({ compiledDocument: final, evaluationLimitIndex: undefined })));
      const geometryOf = (name: string) => evaluation.computedGeometry.get(final.document.elements.find(element => element.name === name)!.id);
      expect(evaluation.errors).toEqual([]);
      expect(geometryOf("After")).toMatchObject({ kind: "point", x: 28, y: 0 });
      expect(geometryOf("AfterB")).toMatchObject({ kind: "point", x: 10, y: 10 });
      await undo();
      const restoredOffset = beforeFinal.indexOf("<?>") + 3;
      await vi.waitFor(async () => expect(
        await host.unassignedReferencePickSemanticSnapshotFor(doc as unknown as vscode.TextDocument, restoredOffset)
      ).not.toBeNull());
      expect(doc.getText()).toBe(beforeFinal);
      expect(patches).toHaveLength(2);
      expect(editor.edit).toHaveBeenCalledTimes(2);
      expect(mocks.executeCommand).not.toHaveBeenCalledWith("editor.action.insertSnippet", expect.anything());
    });
  });

  it("refuses a current final point whose canonical Rust effect would fail", async () => {
    const invalid = body("extend A#end(to: <?>)").replace("x:28,y:0", "x:28,y:4");
    await setupNative(invalid, "to", "<?>", async ({ runAndWaitForPickStart, doc, emit, patches, rust }) => {
      const request = await runAndWaitForPickStart().then(message=>{
        if (!message?.graphSnapshot) throw new Error("No current candidate for off-line point");
        return message;
      });
      const started = request.graphSnapshot!.result;
      expect(started.candidateReferences).toContainEqual({ base: "Later" });
      await emit(started);
      let actualRustRefusal = false;
      mocks.evaluateRust = async input => {
        const result = await rust.evaluateInput(input);
        actualRustRefusal ||= result.errors.length > 0;
        return result;
      };
      await emit({ ...started, status: "confirmed", resultKind: "geometry", references: [{ base: "Later" }] });
      await vi.waitFor(() => expect(patches.length + mocks.showErrorMessage.mock.calls.length).toBeGreaterThan(0));
      expect(actualRustRefusal).toBe(true);
      expect(patches).toEqual([]);
      expect(doc.getText()).toBe(invalid);
    });
  });

  it.each(["cancel", "stale source", "different URI"])("does not apply a private header receipt after %s", async (boundary) => {
    const source = body("extend <?>(to: Later)");
    await setupNative(source, "header", "<?>", async ({ runAndWaitForPickStart, doc, emit, patches }) => {
      const started = await runAndWaitForPickStart().then(message=>{
        if (!message?.graphSnapshot?.stageHeaderFrame) throw new Error("No genuine private header receipt");
        return message.graphSnapshot.result;
      });
      await emit(started);
      let current = source;
      if (boundary === "stale source") {
        current = source.replace("x:90", "x:91");
        doc.setSourceText(current);
        doc.version++;
        emitDocumentChange(doc, 1);
      }
      if (boundary === "cancel") await emit({ ...started, status: "canceled" });
      await emit({
        ...started, status: "confirmed", resultKind: "geometry", references: [{ base: "A", pointKey: "end" }],
        ...(boundary === "different URI" ? { documentUri: "file:///other-stage.nui" } : {})
      });
      expect(patches).toEqual([]);
      expect(doc.getText()).toBe(current);
    });
  });

  it("mounts the real private header Pick frame only for the matching graph", async () => {
    const text = body("extend <?>(to: Later)");
    await setupNative(text, "header", "<?>", async ({ runAndWaitForPickStart, doc, host, proof, patches }) => {
      const semantic = await host.unassignedReferencePickSemanticSnapshotFor(doc as unknown as vscode.TextDocument, proof.to);
      if (!semantic) throw new Error("Missing current Source program");
      const request = await runAndWaitForPickStart().then(message=>{
        if (!message?.graphSnapshot?.stageHeaderFrame) throw new Error("No private stage from registered command");
        return message;
      });
      const snapshot = request.graphSnapshot!;
      const api = {postMessage: trackMock(vi.fn())};
      let graphRevision = snapshot.graphRevision;
      const mounted = renderHook(() => useVSCodeReferencePickSession({
        api,
        currentContextFor: () => ({ source: snapshot.source, compiled: semantic.compiled,
          evaluation: evaluationPayloadToResult(snapshot.stageHeaderFrame!.evaluation), evaluationIsCurrent: false,
          graph: { rootDocumentId: snapshot.rootDocumentId, sourceRevision: snapshot.source.sourceRevision,
            graphRevision, ready: true } }),
        currentReferencePickAuthorityFor: () => ({ documentVersion: doc.version, hostDocumentUri: request.documentUri, normalizedSource: text })
      }));
      const start = () => act(() => { window.dispatchEvent(new MessageEvent("message", {data:request})); });
      try {
        start();
        expect(mounted.result.current.session?.request.requestId).toBe(request.requestId);
        const frame = mounted.result.current.candidateSnapshot;
        expect(frame?.terminalRuntime).toMatchObject({ rootOnly: true, evaluationOnly: true, unassignedReferenceDraft: true });
        const names = frame?.compiled.document?.elements.map(element => element.name);
        expect(names).toEqual(expect.arrayContaining(["A","B","Later","Kept"]));
        expect(names).not.toContain("After");
        expect(names).not.toContain("AfterB");
        act(() => mounted.result.current.cancel());
        expect(mounted.result.current.candidateSnapshot).toBeNull();
        graphRevision++;
        start();
        expect(mounted.result.current.candidateSnapshot).toBeNull();
        expect(patches).toEqual([]);
      } finally { mounted.unmount(); }
    });
  });

  it.each([
    { forward: false, beforeX: 17, afterX: 18 },
    { forward: true, beforeX: 29, afterX: 28 }
  ])("keeps only actual pre-effect readers through the typed dependency graph: $forward", async ({ forward, beforeX, afterX }) => {
    const before = forward ? "point Before = offset(from:After,dx:1,dy:0)" : "point Before = offset(from:A#end,dx:7,dy:0)";
    const after = forward ? "point After = offset(from:A#end,dx:0,dy:0)" : "point After = offset(from:Before,dx:1,dy:0)";
    const source = body(`${before}\nextend A#end(to: <?>)`)
      .replace("start:(0,0),end:(10,0)", "start:(-60,0),end:(10,0)")
      .replace("point After = offset(from:A#end,dx:0,dy:0)", after)
      .replace("point AfterB = offset(from:B#end,dx:0,dy:0)", "point DirectAfter = offset(from:A#end,dx:0,dy:0)");
    await setupNative(source, "to", "<?>", async ({runAndWaitForPickStart, host, doc, rust, proof, emit, patches}) => {
      const [{canvasPresentationEligibleElementIds, currentCanvasFitDrawingBounds}, {referencePickCandidates}] = await Promise.all([
        import("../../src/geometry/canvasDrawingBounds"), import("../../src/model/referencePickCandidates")
      ]);
      const semantic = await host.unassignedReferencePickSemanticSnapshotFor(doc as unknown as vscode.TextDocument, proof.to);
      const candidate = semantic?.compiled.unassignedReferenceDraft?.compiled;
      if (!candidate || !isLastGoodDslDocument(candidate)) throw new Error("Draft with independent current readers not compiled");
      const evaluation = evaluationPayloadToResult(await rust.evaluate(candidate.document.elements,
        buildEvaluationOptions({compiledDocument:candidate,evaluationLimitIndex:undefined})));
      expect(evaluation.errors).toEqual([]);
      const eligibility = { elements: candidate.document.elements, evaluation, showCanvasPoints: true };
      const visible = canvasPresentationEligibleElementIds(eligibility);
      const visibleNames = candidate.document.elements.filter(element => visible.has(element.id)).map(element => element.name);
      expect(visibleNames).not.toContain("A");
      expect(visibleNames).not.toContain("DirectAfter");
      expect(currentCanvasFitDrawingBounds(eligibility)?.minX).toBe(0);
      expect(referencePickCandidates({compiled:candidate,evaluation,target:null}).map(item=>item.elementId))
        .not.toContain(candidate.document.elements.find(element=>element.name==="A")?.id);
      if (forward) {
        expect(visibleNames).not.toContain("Before");
        expect(visibleNames).not.toContain("After");
      } else {
        const find = (name: string) => evaluation.computedGeometry.get(candidate.document.elements.find(element=>element.name===name)!.id);
        expect(visibleNames).toEqual(expect.arrayContaining(["Before","After"]));
        expect(find("A")).toMatchObject({kind:"line",start:{x:-60,y:0},end:{x:10,y:0}});
        expect(find("Before")).toMatchObject({kind:"point",x:17,y:0});
        expect(find("After")).toMatchObject({kind:"point",x:18,y:0});
      }
      const started = await runAndWaitForPickStart().then(request=>{
        if (!request?.graphSnapshot) throw new Error("Missing exact registered point authority");
        return request.graphSnapshot.result;
      });
      expect(started.candidateReferences).not.toContainEqual({ base:"A" });
      expect(started.candidateReferences.some(reference=>reference.base==="Before")).toBe(!forward);
      const destination = forward ? "Later" : "Before";
      await emit(started);
      await emit({...started,status:"confirmed",resultKind:"geometry",references:[{base:destination}]});
      await vi.waitFor(() => expect(patches).toEqual([{...proof,text:destination}]));
      const complete = await vi.waitFor(async()=>{
        const result = (await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument))?.compiled;
        if (!result || !isLastGoodDslDocument(result)) throw new Error("No completed Source frame");
        return result;
      });
      const final = evaluationPayloadToResult(await rust.evaluate(complete.document.elements,
        buildEvaluationOptions({ compiledDocument:complete, evaluationLimitIndex:undefined })));
      const x = (name:string)=>final.computedGeometry.get(complete.document.elements.find(element=>element.name===name)!.id);
      expect(final.errors).toEqual([]);
      expect(x("Before")).toMatchObject({kind:"point",x:beforeX,y:0});
      expect(x("After")).toMatchObject({kind:"point",x:afterX,y:0});
      expect(x("DirectAfter")).toMatchObject({kind:"point",x:forward?28:17,y:0});
    });
  });

  it("retires the registered Host after an action rejection without clearing a live peer", async () => {
    const peer = vi.fn();
    // Install the mock registration implementation before opening the failing
    // fixture; a second activation must not steal this exact subscription.
    const peerContext = setup(false, null, [], undefined, undefined, (context) => {
      context.subscriptions.push(vscode.workspace.onDidChangeTextDocument(peer));
    });
    const peerListeners = [...mocks.documentChangeListeners];
    expect(peerListeners).toHaveLength(1);
    const failure = new Error("controlled registered action rejection");
    let doc: TestDocument | undefined;
    const retired = vi.fn();
    try {
      await expect(setupNative(body("extend <?>(to: <?>)"), "header", "<?>", async input => {
        doc = input.doc;
        mocks.contexts.at(-1)!.subscriptions.push(vscode.workspace.onDidChangeTextDocument(retired));
        expect(mocks.documentChangeListeners.length).toBeGreaterThan(peerListeners.length);
        throw failure;
      })).rejects.toBe(failure);
      expect(mocks.documentChangeListeners).toEqual(peerListeners);
      expect(doc).toBeDefined();
      emitDocumentChange(doc!);
      expect(peer).toHaveBeenCalledTimes(1);
      expect(retired).not.toHaveBeenCalled();
      expect(mocks.contexts).toEqual([peerContext]);
    } finally { retireFixtureContext(peerContext); }
    expect(mocks.documentChangeListeners).toHaveLength(0);
  });

  it("preserves the initiating Host rejection when a later disposer also fails", async () => {
    const cause = new Error("original operation cause");
    const primary = new Error("controlled registered action failure", { cause });
    const secondary = new Error("controlled later disposal failure");
    const laterCleanup = vi.fn();
    let rejected: unknown;
    try {
      await setupNative(body("extend <?>(to: <?>)"), "header", "<?>", async () => {
        mocks.contexts.at(-1)!.subscriptions.push({ dispose() { throw secondary; } }, { dispose: laterCleanup });
        throw primary;
      });
    } catch (error) { rejected = error; }
    expect(laterCleanup).toHaveBeenCalledTimes(1);
    expect(mocks.documentChangeListeners).toHaveLength(0);
    expect(mocks.contexts).toHaveLength(0);
    expect(rejected).toBeInstanceOf(AggregateError);
    const contains = (value: unknown, target: Error): boolean => value === target ||
      (value instanceof Error && (contains(value.cause, target) ||
        (value instanceof AggregateError && value.errors.some(error => contains(error, target)))));
    expect(contains(rejected, secondary)).toBe(true);
    expect(contains(rejected, primary)).toBe(true);
    expect(contains(rejected, cause)).toBe(true);
    expect((rejected as AggregateError).errors[0]).toBe(primary);
  });

  it("retired file watcher cannot deliver previously captured notifications to either subscription", () => {
    const doc = documentFor("/tmp/watcher.nui", "file:///tmp/watcher.nui", "nui 1");
    const first = vscode.workspace.createFileSystemWatcher("**/*.nui");
    const second = vscode.workspace.createFileSystemWatcher("**/*.nui");
    const seen = vi.fn();
    const active = vi.fn();
    const retiredSubscription = first.onDidChange(seen);
    first.onDidChange(seen);
    second.onDidChange(active);
    const delivery = mocks.savedFileWatchers[0]!.change!;
    const current = mocks.savedFileWatchers[1]!.change!;
    retiredSubscription.dispose();
    delivery(doc.uri);
    expect(seen).toHaveBeenCalledTimes(1);
    first.dispose(); first.dispose();
    delivery(doc.uri);
    current(doc.uri);
    expect(seen).toHaveBeenCalledTimes(1);
    expect(active).toHaveBeenCalledTimes(1);
    expect(mocks.savedFileWatchers).toHaveLength(1);
    second.dispose();
    expect(mocks.savedFileWatchers).toHaveLength(0);
  });

  it("releases subscriptions from an activation that throws", () => {
    const failure = new Error("controlled activation rejection");
    const listener = vi.fn();
    expect(() => setup(false, null, [], undefined, undefined, (context) => {
      context.subscriptions.push(vscode.workspace.onDidChangeTextDocument(listener));
      expect(mocks.documentChangeListeners).toHaveLength(1);
      throw failure;
    })).toThrow(failure);
    expect(mocks.documentChangeListeners).toHaveLength(0);
    expect(mocks.contexts).toHaveLength(0);
  });

  it("reopens formatted saved Source in a fresh editor and completes its remaining marker", async () => {
    const dir = await mkdtemp(join(tmpdir(),"e2570-reopen-"));
    const saved = join(realpathSync(dir),"saved.nui");
    try {
      const source = body("extend <?>(to: <?>)");
      await writeFile(saved,source);
      let editedDocument: TestDocument | undefined;
      let reopened = "";
      let firstListeners: typeof mocks.documentChangeListeners = [];
      let firstWatchers: typeof mocks.savedFileWatchers = [];
      const retiredProbe = vi.fn();
      await setupNative(source,"header","<?>",async({runAndWaitForPickStart,doc,emit,patches})=>{
        editedDocument=doc;
        mocks.contexts.at(-1)!.subscriptions.push(vscode.workspace.onDidChangeTextDocument(retiredProbe));
        firstListeners = [...mocks.documentChangeListeners];
        firstWatchers = [...mocks.savedFileWatchers];
        expect(firstListeners.length).toBeGreaterThan(1);
        expect(firstWatchers.length).toBeGreaterThan(0);
        const started = await runAndWaitForPickStart().then(message=>{
          if(!message?.graphSnapshot) throw new Error("Missing first saved editor Pick");
          return message.graphSnapshot.result;
        });
        await emit(started);
        await emit({...started,status:"confirmed",resultKind:"geometry",references:[{base:"A",pointKey:"end"}]});
        await vi.waitFor(()=>expect(patches).toHaveLength(1));
        const normalizedSource=doc.getText();
        reopened=[...queryDslFormatting({normalizedSource,options:{insertSpaces:true,tabSize:2}})].reverse()
          .reduce((text,edit)=>text.slice(0,edit.range.from)+edit.newText+text.slice(edit.range.to),normalizedSource);
        expect(reopened).not.toBe(normalizedSource);
        expect(reopened.match(/<\?>/g)).toHaveLength(1);
        await writeFile(saved,reopened);
      },saved);
      expect(retiredProbe).toHaveBeenCalledTimes(1);
      retiredProbe.mockClear();
      const retained = mocks.documentChangeListeners.filter(listener => firstListeners.includes(listener));
      expect(mocks.savedFileWatchers.filter(watcher => firstWatchers.includes(watcher))).toEqual([]);
      const liveProbe = vi.fn();
      await setupNative(reopened,"to","<?>",async({runAndWaitForPickStart,doc,emit,proof,patches,host,rust})=>{
        mocks.contexts.at(-1)!.subscriptions.push(vscode.workspace.onDidChangeTextDocument(liveProbe));
        expect(doc).not.toBe(editedDocument);
        expect(doc.uri.toString()).toBe(editedDocument!.uri.toString());
        expect(doc.getText()).toBe(reopened);
        const started=await runAndWaitForPickStart().then(message=>{
          if(!message?.graphSnapshot) throw new Error("Fresh reopened editor has no exact Pick");
          return message.graphSnapshot.result;
        });
        expect(started.candidateReferences).toContainEqual({base:"Later"});
        await emit(started);
        await emit({...started,status:"confirmed",resultKind:"geometry",references:[{base:"Later"}]});
        await vi.waitFor(()=>expect(patches).toEqual([{...proof,text:"Later"}]));
        const current = await waitForRegisteredSourceDiagnostics(host, doc);
        const semantic = await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument);
        const complete = semantic?.compiled;
        if (!semantic || semantic.documentVersion !== current.documentVersion || semantic.documentVersion !== doc.version ||
            semantic.sourceText !== doc.getText().replace(/\r\n/g, "\n") || !semantic.isCurrentGraph() ||
            !complete || !isLastGoodDslDocument(complete) ||
            (current.owner === "multi-document" && complete !== current.snapshot.compiled)) {
          throw new Error("No exact completed reopened Source frame");
        }
        const evaluation=evaluationPayloadToResult(await rust.evaluate(complete.document.elements,
          buildEvaluationOptions({compiledDocument:complete,evaluationLimitIndex:undefined})));
        expect(evaluation.errors).toEqual([]);
        expect(evaluation.computedGeometry.get(complete.document.elements.find(element=>element.name==="After")!.id))
          .toMatchObject({kind:"point",x:28,y:0});
        expect(liveProbe).toHaveBeenCalledTimes(1);
      },saved);
      expect({retained:retained.length,retiredCalls:retiredProbe.mock.calls.length})
        .toEqual({retained:0,retiredCalls:0});
    } finally { await rm(dir,{recursive:true,force:true}); }
  });

});


it("#2607 registered Module endpoint Pick omits the extract that depends on its own curve", async () => {
  const folder = realpathSync(await mkdtemp(join(tmpdir(), "nui-2607-")));
  const root = join(folder, "root.nui");
  const library = join(folder, "library.nui");
  const operand = "Closed::Seed.Part#start";
  const source = [
    "nui 1", 'import "./library.nui" as lib', "instance External = lib::Public()",
    "module Draft() {", "namespace Piece {",
    "line Safe = segment(start: (0, 0), end: (20, 0))",
    "namespace Closed {", "transformCopy Seed(startPoint: (0,2), parts: [Part: Safe])", "}",
    "curve Outline = bezier(", "  start: " + operand + ",", "  end: (20, 10),", "  startAngle: 10, startLength: 2, endAngle: 0, endLength: 2", ")",
    "extract Cut(source: Outline, parts: [Top: start..end])",
    "line Further=offset(sources:[Cut.Top],distance:2,side:@right)",
    "namespace Sibling {", "extract Cut(source: Safe, parts: [Top: start..end])", "}",
    "}", "}", "example {", "instance Demo = Draft()", "instance Second = Draft()", "}"
  ].join("\n");
  const registry = createOpenDocumentAnalysisRegistry({ stagedRootScalarReferenceRoles: true });
  const host = createVscodeModuleMultiDocumentHost(registry, true);
  const rust = createRustStdioParityClient(process.cwd(), {
    prebuiltBinaryPath: inject("rustStdioParityBinaryPath" as never) as unknown as string
  });
  let panel: TestPanel | undefined;
  try {
    await writeFile(root, source);
    await writeFile(library, "nui 1\nexport module Public() {\n  point X = coordinate(x: 20, y: 20)\n}\n");
    const doc = documentFor(root, `file://${root}`, source);
    doc.languageId = "nui";
    const editor = editorFor(doc);
    const at = doc.positionAt(source.indexOf(operand) + 2);
    editor.selection = { anchor: at, active: at, start: at, end: at };
    editor.selections = [editor.selection];
    mocks.evaluateRust = rust.evaluateInput;
    setup(false, editor, [doc], undefined, () => { registry.start(); host.start(); },
      (context, focus) => { context.subscriptions.push(registry); activate(context, focus, registry); });
    const canvas = panel = openPanelFor(editor);
    canvas.webview.postMessage.mockResolvedValue(true);
    const receive = messageHandlerFor(canvas);
    await receive({ type: "webviewReady" });
    const native = doc as unknown as vscode.TextDocument;
    await vi.waitFor(() => expect(host.diagnosticsStateFor(native)).toMatchObject({ status: "current", owner: "multi-document" }));
    await receive({ type: "webviewAuthoritativeDocumentReady", documentVersion: doc.version });
    const request = await runAndWaitForRegisteredPickStart(canvas,commandHandlerFor("nuinuiCAD.pickReferenceFromCanvas")!).then(publication=>{
      const messages = canvas.webview.postMessage.mock.calls.map(([message]) => message as ExtensionToVscodeMessage);
      const start = messages.findLast(message => message.type === "referencePickStartRequest"); expect(start).toBe(publication);
      if (!start || start.mode !== "target-bound") throw new Error("Missing registered point Pick");
      return start;
    });
    expect(request.graphSnapshot, "registered Host must publish the actual saved Graph Pick snapshot").toBeDefined();
    const started = request.graphSnapshot!.result;
    if (started.status !== "started") throw new Error("Point Pick failed: " + started.status);
    expect(started.candidateReferences).toContainEqual(expect.objectContaining({
      authoredMember: { receiver: expect.stringMatching(/Sibling::Cut$/), name: "Top" }, pointKey: "start"
    }));
    expect(started.candidateReferences.some(ref => /(?:^|::)(Outline|Further)$/.test(ref.base)||ref.authoredMember?.name === "Top" &&
      !ref.authoredMember.receiver.includes("Sibling"))).toBe(false);
    expect(editor.edit).not.toHaveBeenCalled();
    expect(doc.getText()).toBe(source);
  } finally {
    panel?.dispose();
    host.dispose();
    registry.dispose();
    await rust.dispose();
    await rm(folder, { recursive: true, force: true });
  }
});

describe("#2570 S2b2 registered mutation contract", () => {
  const body = (operation: string) => [
    "nui 1", "line A = segment(start:(0,0),end:(10,0))",
    "line B = segment(start:(10,-10),end:(10,10))", operation,
    "point Later = coordinate(x:28,y:0)", "point LaterB = coordinate(x:0,y:10)",
    "point After = offset(from:A#end,dx:0,dy:0)",
    "point AfterB = offset(from:B#end,dx:0,dy:0)", "point Kept = coordinate(x:90,y:14)", ""
  ].join("\n");
  const setupNative = async <R>(raw: string, key: string, value: string, action: (input: {
    run: NonNullable<ReturnType<typeof commandHandlerFor>>;
    replies: () => ExtensionToVscodeMessage[];
    runAndWaitForPickStart:()=>Promise<Extract<ExtensionToVscodeMessage,{type:"referencePickStartRequest"}>>;
    proof: { from: number; to: number };
    doc: TestDocument; editor: TestEditor;
    emit: (data: unknown) => Promise<void>;
    patches: {from: number; to: number; text: string}[];
    host: ReturnType<typeof createVscodeModuleMultiDocumentHost>;
    rust: ReturnType<typeof createRustStdioParityClient>;
    acknowledge: () => Promise<unknown>;
    undo: () => Promise<unknown>;
    redo: () => Promise<unknown>;
    pickListenerCount:()=>number;
    waitForPickRetirement:(idle:number)=>Promise<void>;
  }) => Promise<R>, savedPath?: string,options?:{nativeTransition?:true;caretOffset?:number}) => {
    const dir = realpathSync(await mkdtemp(join(tmpdir(), "nui-2570-s2b2-")));
    const root = savedPath ?? join(dir, "root.nui");
    const registry = createOpenDocumentAnalysisRegistry({ stagedRootScalarReferenceRoles: true });
    const host = createVscodeModuleMultiDocumentHost(registry, true);
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: inject("rustStdioParityBinaryPath" as never) as unknown as string });
    const nativeProcess=options?.nativeTransition?new RustEvaluationProcess(inject("rustStdioParityBinaryPath" as never) as unknown as string,{localLabelPresentation:true}):undefined;
    let panel: TestPanel | undefined;
    try {
      if (!savedPath) await writeFile(root, raw);
      const doc = documentFor(root, `file://${root}`, await readFile(root, "utf8"));
      doc.languageId = "nui";
      const editor = editorFor(doc);
      const operation=raw.split("\n").find(line=>/^(?:move|mirrorMove|edge)\s/.test(line))!;
      const operationFrom=raw.indexOf(operation);
      const pureLabel=key.startsWith("pure-key:")?key.slice(9):key.startsWith("pure:")?key.slice(5):null;
      const from=pureLabel!==null?raw.lastIndexOf(pureLabel+": "+value)+pureLabel.length+2:key==="occupied-line2"?raw.indexOf("line2: "+value)+"line2: ".length:key==="concrete-edge"?raw.indexOf(value):operationFrom+(key==="header-first"?operation.indexOf(value):key==="header-last"?operation.slice(0,operation.indexOf("(")).lastIndexOf(value):operation.indexOf(key+": "+value)+key.length+2);
      const to = from + value.length;
      const labelCaret=key.startsWith("pure-key:")?from-(pureLabel?.length??0)-2+1:null;
      const pointCaret=options?.caretOffset??labelCaret;
      const anchor = doc.positionAt(pointCaret??from), active = doc.positionAt(pointCaret??to);
      Object.assign(editor.selection, { anchor, active, start: anchor, end: active, isEmpty: pointCaret!==null });
      editor.selections = [editor.selection];
      mocks.evaluateRust = rust.evaluateInput;
      mocks.actualNativeRustProcess=nativeProcess;
      setup(false, editor, [doc], undefined, () => { registry.start(); host.start(); },
        (context, focus) => { context.subscriptions.push(registry); activate(context, focus, registry); });
      mocks.showTextDocument.mockResolvedValue(editor);
      const patches: {from: number; to: number; text: string}[] = [];
      const undoStack:string[] = [];
      const redoStack:string[] = [];
      editor.edit.mockImplementation(async (callback, options) => {
        expect(options).toEqual({ undoStopBefore: true, undoStopAfter: true });
        editor.editBuilder.replace.mockClear();
        callback(editor.editBuilder);
        expect(editor.editBuilder.replace).toHaveBeenCalledTimes(1);
        const [range, text] = editor.editBuilder.replace.mock.calls[0]!;
        const edit = { from: doc.offsetAt(range.start), to: doc.offsetAt(range.end), text };
        undoStack.push(doc.getText());
        redoStack.length = 0;
        patches.push(edit);
        doc.setSourceText(doc.getText().slice(0, edit.from) + edit.text + doc.getText().slice(edit.to));
        doc.version++;
        emitDocumentChange(doc);
        return true;
      });
      mocks.executeCommand.mockImplementation(async name=>{
        if(name!=="undo" && name!=="redo")return undefined;
        const fromStack=name==="undo"?undoStack:redoStack, toStack=name==="undo"?redoStack:undoStack;
        const source=fromStack.pop();
        if(source===undefined)throw new Error("Missing actual committed transaction");
        toStack.push(doc.getText());
        doc.setSourceText(source);
        doc.version++;
        emitDocumentChange(doc,1);
        return true;
      });
      const canvas = panel = openPanelFor(editor);
      canvas.webview.postMessage.mockResolvedValue(true);
      const receive = messageHandlerFor(canvas);
      const listeners = new Set<(message: unknown) => unknown>();
      const retirements=new Map<(message:unknown)=>unknown,()=>void>();
      canvas.webview.onDidReceiveMessage.mockImplementation(listener => {
        listeners.add(listener);
        return { dispose: () => {
          listeners.delete(listener);
          const retired=retirements.get(listener);retirements.delete(listener);retired?.();
        } };
      });
      const waitForPickRetirement=(idle:number)=>{
        expect(listeners.size).toBe(idle+1);
        const listener=[...listeners].at(-1)!;
        onTestFinished(()=>{retirements.delete(listener);});
        return new Promise<void>(resolve=>retirements.set(listener,resolve));
      };
      const emit = async (data: unknown) => {
        for (const listener of [...listeners]) await listener(JSON.parse(JSON.stringify(data)));
      };
      const replies = () => canvas.webview.postMessage.mock.calls.map(([msg]) => msg as ExtensionToVscodeMessage);
      await Promise.all([waitForRegisteredSourceDiagnostics(host,doc),receive({type:"webviewReady"})]);
      await receive({ type: "webviewAuthoritativeDocumentReady", documentVersion: doc.version });
      const run = commandHandlerFor("nuinuiCAD.pickReferenceFromCanvas");
      if (!run) throw Error("Reference Pick was not registered");
      return await action({ run, replies,runAndWaitForPickStart:()=>runAndWaitForRegisteredPickStart(canvas,run), proof: { from, to }, doc, editor, emit, patches, host, rust,
        undo: async()=>vscode.commands.executeCommand("undo"),
        redo: async()=>vscode.commands.executeCommand("redo"),
        pickListenerCount:()=>listeners.size,waitForPickRetirement,
        acknowledge: async () => receive({ type: "webviewAuthoritativeDocumentReady", documentVersion: doc.version })
      });
    } finally {
      panel?.dispose(); host.dispose(); registry.dispose(); nativeProcess?.dispose();mocks.actualNativeRustProcess=undefined;await rust.dispose();
      await rm(dir, {recursive:true,force:true});
    }
  };



  it.each([false,true])("#2901 candidate exact Module Shift (overlap=%s)", async overlap=>{
    const raw=["nui 1","module M() {","namespace Work {","point Zero = coordinate(x: -15,y: 0)","point Shift = coordinate(x: 15,y: 4)",
      "point Other = coordinate(x: 30,y: 12)",...(overlap?["point Twin = coordinate(x: 15,y: 4)"]:[]),
      "line Guide = segment(start:(40,30),end:(50,30))","line A = segment(start:(0,0),end:(10,0))","move A(from: Zero, to: <?>)","}","namespace Sibling {","point Shift = coordinate(x: 100,y: 4)","line A=segment(start:(0,20),end:(10,20))","}","}","example {","instance Demo = M()","}"].join("\n");
    await setupNative(raw,"concrete-edge","<?>",async({runAndWaitForPickStart,host,doc,proof,patches,rust,emit})=>{
      const req=await runAndWaitForPickStart().then(m=>{if(!m?.graphSnapshot || m.mode!=="target-bound")throw Error("missing registered stage");return m;});
      const g=req.graphSnapshot!;
      const sem=await host.unassignedReferencePickSemanticSnapshotFor(doc as unknown as vscode.TextDocument,proof.to);
      if(!sem?.compiled.unassignedReferenceDraft)throw Error("missing current draft");
      const projected=sem.compiled.unassignedReferenceDraft.compiled;
      if (!isLastGoodDslDocument(projected)) throw Error("No evaluated draft");
      const evaluation=evaluationPayloadToResult(await rust.evaluate(projected.document!.elements,buildEvaluationOptions({compiledDocument:projected,evaluationLimitIndex:undefined})));
      expect(evaluation.errors).toEqual([]);
      const {VSCodeReferencePickModeStatus}=await import("../../src/vscode/VSCodeReferencePickModeStatus");
      const {VSCodeReferencePickOverlay}=await import("../../src/vscode/VSCodeReferencePickOverlay");
      const {LEGACY_CANVAS_THEME}=await import("../../src/components/canvasTheme");
      const {worldToScreen}=await import("../../src/components/canvasViewport");
      const {referencePickReferenceKey}=await import("../../src/vscode/referencePickProtocol");
      const ctx={source:g.source,compiled:sem.compiled,evaluation,evaluationIsCurrent:false,graph:{rootDocumentId:g.rootDocumentId,sourceRevision:g.source.sourceRevision,graphRevision:g.graphRevision,ready:true}};
      let version=doc.version;
      const contextFor=()=>ctx;
      const authorityFor=()=>({documentVersion:version,hostDocumentUri:req.documentUri,normalizedSource:raw});
      const api={postMessage:trackMock(vi.fn())};
      const viewport=document.createElement("div"); viewport.tabIndex=0;document.body.append(viewport);
      const viewportSize={width:640,height:480},canvasViewport={panX:0,panY:0,zoom:4};
      const stateRef:{current:ReturnType<typeof useVSCodeReferencePickSession>|null}={current:null};
      const App=()=>{
        const state=useVSCodeReferencePickSession({api,currentContextFor:contextFor,currentReferencePickAuthorityFor:authorityFor});
        const [candidatePreview,setCandidatePreview]=useState<import("../../src/vscode/referencePickCanvasSession").ReferencePickCandidatePreview|null>(null);
        stateRef.current=state;
        if(!state.session)return null;
        return createElement("div",{},createElement(VSCodeReferencePickModeStatus,{session:state.session,context:ctx,candidatePreview,documentVersion:version,onFinish:state.confirm,onCancel:state.cancel}),
          createElement(VSCodeReferencePickOverlay,{canvasFocusRef:{current:viewport},viewportSize,canvasViewport,canvasTheme:LEGACY_CANVAS_THEME,elements:projected.document!.elements,evaluation,session:state.session,onCandidatePreview:setCandidatePreview,onHover:state.setHover,onSelect:state.select,onConfirm:state.confirm,onCancel:state.cancel}));
      };
      const mounted=render(createElement(App),{container:viewport});
      try {
        act(()=>window.dispatchEvent(new MessageEvent("message",{data:req})));
        const session=stateRef.current!.session!;
        expect(session?.request.requestId).toBe(req.requestId);
        const exact=(base:string)=>session.candidates.flatMap(c=>c.options.flatMap(o=>o.kind==="point"?[{c,o}]:[])).find(({o})=>o.reference.base===base);
        const sh=exact("Shift")!,other=exact("Other")!;
        expect(sh.o.point).toMatchObject({x:15,y:4});
        expect(sh.o.label).toBe("Shift");
        expect(session.candidates.flatMap(c=>c.options).filter(o=>o.kind==="point" && o.reference.base==="Shift")).toHaveLength(1);
        const point=(o:{point:{x:number;y:number}})=>{const x=worldToScreen(o.point,viewportSize,canvasViewport);return{clientX:x.x,clientY:x.y};};
        fireEvent.pointerMove(viewport, point(sh.o));
        const hover=stateRef.current!.session!.draft.hover!;
        expect(hover).not.toBeNull();
        const hovered=stateRef.current!.session!.candidates.find(c=>c.elementId===hover.candidateElementId)?.options.filter(o=>referencePickReferenceKey(o.reference)===referencePickReferenceKey(hover.reference));
        expect(hovered).toHaveLength(1);
        expect(["Shift",...(overlap?["Twin"]:[])]).toContain(hovered![0]!.label);
        expect(screen.queryByLabelText("選択した参照")).toBeNull();
        if(overlap) expect(screen.queryByLabelText("現在の候補")).toBeNull();
        else expect(screen.getByLabelText("現在の候補")).toHaveTextContent("候補: Shift");
        expect(stateRef.current!.session!.draft.draftReferences).toEqual([]);
        expect(api.postMessage.mock.calls.filter(([m])=>m.status==="confirmed")).toEqual([]);
        fireEvent.pointerDown(viewport,{...point(sh.o),button:0});
        if(overlap){
          expect(stateRef.current!.session!.draft.draftReferences).toEqual([]);
          const row=screen.getAllByText("Shift",{exact:true}).find(element=>element.closest("[data-reference-pick-ui]") && !element.closest("[role=status]"));
          if(!row)throw Error("actual choice menu missing "+viewport.textContent);
          fireEvent.pointerEnter(row.closest("button") ?? row);
          expect(screen.getByLabelText("現在の候補")).toHaveTextContent("Shift");
          fireEvent.click(row);
        }
        expect(stateRef.current!.session!.draft.draftReferences).toEqual([{base:"Shift"}]);
        expect(screen.getByLabelText("選択した参照")).toHaveTextContent("Shift");
        fireEvent.pointerMove(viewport,point(other.o));
        expect(stateRef.current!.session!.draft.hover!.reference.base).toBe("Other");
        expect(screen.getByLabelText("現在の候補")).toHaveTextContent("候補: Other");
        expect(screen.getByLabelText("選択した参照")).toHaveTextContent("Shift");
        fireEvent.pointerLeave(viewport);
        expect(stateRef.current!.session!.draft.hover).toBeNull();
        expect(screen.queryByLabelText("現在の候補")).toBeNull();
        expect(screen.getByLabelText("選択した参照")).toHaveTextContent("Shift");
        expect(patches).toEqual([]);
        if(!overlap){
          fireEvent.keyDown(viewport,{key:"Enter"});
          expect(stateRef.current!.session).toBeNull();
          const result=api.postMessage.mock.calls.map(([m])=>m).find(m=>m.status==="confirmed");
          expect(result?.references).toEqual([{base:"Shift"}]);
          await emit(g.result);
          await emit(result);
          await vi.waitFor(()=>expect(patches).toEqual([{...proof,text:"Shift"}]));
        } else {
          fireEvent.pointerMove(viewport,point(other.o));
          expect(screen.getByLabelText("現在の候補")).toHaveTextContent("Other");
          version++;
          mounted.rerender(createElement(App));
          expect(screen.queryByLabelText("現在の候補")).toBeNull();
          // A stale confirm must retire the session without a source edit.
          act(()=>stateRef.current!.confirm());
          expect(stateRef.current!.session).toBeNull();
          expect(screen.queryByLabelText("選択した参照")).toBeNull();
          expect(patches).toEqual([]);
        }
      }finally{mounted.unmount();viewport.remove();}
    });
  },20000);
  it("#2901 candidate line Cross with current A seed and hover C",async()=>{
    const raw=["nui 1","line A = segment(start:(0,0),end:(10,0))","line B = segment(start:(5,-5),end:(5,25))","line C = segment(start:(0,20),end:(10,20))","point Cross = intersection(line1: A, line2: B)"].join("\n");
    await setupNative(raw,"concrete-edge","A,",async({runAndWaitForPickStart,host,doc,patches,rust,editor})=>{
      const from=raw.lastIndexOf("A,");const to=from+1; const anchor=doc.positionAt(from),active=doc.positionAt(to);
      Object.assign(editor.selection,{anchor,active,start:anchor,end:active,isEmpty:false});editor.selections=[editor.selection];
      const req=await runAndWaitForPickStart().then(m=>{if(!m||m.mode!=="target-bound")throw Error("missing registered line");return m;});
      expect(req.graphSnapshot?.localCompletedFrame).toBeDefined(); // Host proof with independent local Canvas identities.
      expect(req.targetProof).toMatchObject({range:{from,to},oldText:"A",multiplicity:"single"});
      const sem=await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument);
      const compiled=sem!.compiled;
      if (!isLastGoodDslDocument(compiled)) throw Error("No compiled line fixture");
      const source={normalizedSource:raw,sourceRevision:compiled.spans.sourceMap.sourceRevision};
      const evaluation=evaluationPayloadToResult(await rust.evaluate(compiled.document!.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
      expect(evaluation.errors).toEqual([]);
      const {VSCodeReferencePickModeStatus}=await import("../../src/vscode/VSCodeReferencePickModeStatus");
      const {VSCodeReferencePickOverlay}=await import("../../src/vscode/VSCodeReferencePickOverlay");
      const {LEGACY_CANVAS_THEME}=await import("../../src/components/canvasTheme");
      const {worldToScreen}=await import("../../src/components/canvasViewport");
      const graph=req.graphSnapshot!;
      const ctx={source,compiled,evaluation,evaluationIsCurrent:true,graph:{rootDocumentId:graph.rootDocumentId,sourceRevision:graph.source.sourceRevision,graphRevision:graph.graphRevision,ready:true,localFrame:true as const}};
      const api={postMessage:trackMock(vi.fn())};
      const viewport=document.createElement("div"); viewport.tabIndex=0;document.body.append(viewport);
      const viewportSize={width:640,height:480},canvasViewport={panX:0,panY:0,zoom:10};
      let state!:ReturnType<typeof useVSCodeReferencePickSession>;
      const App=()=>{state=useVSCodeReferencePickSession({api,currentContextFor:()=>ctx,currentReferencePickAuthorityFor:()=>({documentVersion:doc.version,hostDocumentUri:req.documentUri,normalizedSource:raw})});
        const [candidatePreview,setCandidatePreview]=useState<import("../../src/vscode/referencePickCanvasSession").ReferencePickCandidatePreview|null>(null);
        if(!state.session)return null;
        return createElement("div",{},createElement(VSCodeReferencePickModeStatus,{session:state.session,context:ctx,candidatePreview,documentVersion:doc.version,onFinish:state.confirm}),
          createElement(VSCodeReferencePickOverlay,{canvasFocusRef:{current:viewport},viewportSize,canvasViewport,canvasTheme:LEGACY_CANVAS_THEME,elements:compiled.document!.elements,evaluation,session:state.session,onCandidatePreview:setCandidatePreview,onHover:state.setHover,onSelect:state.select,onConfirm:state.confirm,onCancel:state.cancel}));};
      const mounted=render(createElement(App),{container:viewport});
      try{
        act(()=>window.dispatchEvent(new MessageEvent("message",{data:req})));
        expect(state.session!.draft.draftReferences).toEqual([{base:"A"}]);
        expect(screen.getByRole("status")).toHaveTextContent("Cross / line1");
        expect(screen.getByLabelText("選択した参照")).toHaveTextContent("A");
        const p=worldToScreen({x:2,y:20},viewportSize,canvasViewport);
        fireEvent.pointerMove(viewport,{clientX:p.x,clientY:p.y});
        expect(state.session!.draft.hover!.reference.base).toBe("C");
        expect(screen.getByLabelText("現在の候補")).toHaveTextContent("候補: C");
        expect(screen.getByLabelText("選択した参照")).toHaveTextContent("A");
        fireEvent.pointerDown(viewport,{clientX:p.x,clientY:p.y,button:0});
        expect(screen.getByLabelText("選択した参照")).toHaveTextContent("C");
        expect(state.session!.draft.draftReferences).toEqual([{base:"C"}]);
        expect(patches).toEqual([]);
        fireEvent.keyDown(viewport,{key:"Escape"});
        expect(state.session).toBeNull();
        expect(patches).toEqual([]);
      }finally{mounted.unmount();viewport.remove();}
    });
  },20000);

  const completedRootStageRows = [
    {operation:"move A(from: Zero, to: Shift)",key:"from",old:"Zero",replacement:"Alt",x:14,y:0},
    {operation:"move A(from: Zero, to: Shift)",key:"to",old:"Shift",replacement:"Alt",x:13,y:0},
    {operation:"mirrorMove A(axis1: Axis0, axis2: Axis1)",key:"axis1",old:"Axis0",replacement:"Horizontal1",x:12,y:30},
    {operation:"mirrorMove A(axis1: Axis0, axis2: Axis1)",key:"axis2",old:"Axis1",replacement:"Horizontal0",x:12,y:-40},
    {operation:"extend A#end(to: Extended)",key:"to",old:"Extended",replacement:"Far",x:25,y:0}
  ] as const;
  it.each(completedRootStageRows.flatMap((row,i)=>[ "positive", ...(i===0?["cancel","wrong-kind","wrong-owner","stale","forged-stage","forged-final","missing-reader","missing-status","forged-reader","noop"]:[]) ].map(mode=>({row,mode}))))(
    "#2916 completed root stage $row.key $row.operation $mode",async({row,mode})=>{
    const raw=["nui 1","point Zero = coordinate(x:0,y:0)","point Shift = coordinate(x:3,y:0)",
      "point PreShift = coordinate(x:2,y:0)","point Alt = coordinate(x:1,y:0)",
      "point Axis0 = coordinate(x:0,y:-20)","point Axis1 = coordinate(x:0,y:15)",
      "point Horizontal0 = coordinate(x:10,y:-20)","point Horizontal1 = coordinate(x:10,y:15)",
      "point Extended = coordinate(x:20,y:0)","point Far = coordinate(x:25,y:0)",
      "line A = segment(start:(0,0),end:(10,0))","move A(from: Zero, to: PreShift)",
      "point Prior = from(source:A#end)",row.operation,"point During = from(source:A#end)",
      "reverse A()","point After = from(source:A#start)","point Keep = coordinate(x:99,y:8)","point Later = coordinate(x:100,y:15)"].join("\n");
    const from=raw.lastIndexOf(row.operation)+row.operation.indexOf(row.key+": "+row.old)+row.key.length+2,to=from+row.old.length;
    await setupNative(raw,"concrete-edge",row.old,async({host,doc,editor,runAndWaitForPickStart,patches,emit,rust,undo,pickListenerCount,waitForPickRetirement})=>{
      const cursor=doc.positionAt(from+1);Object.assign(editor.selection,{anchor:cursor,active:cursor,start:cursor,end:cursor,isEmpty:true});editor.selections=[editor.selection];
      const native=doc as unknown as vscode.TextDocument;
      const semantic=await host.languageSemanticSnapshotFor(native);
      if(!semantic||!isLastGoodDslDocument(semantic.compiled))throw Error("missing exact completed graph");
      const compiled=semantic.compiled;
      const lang=await import("@nuinuicad/nui-language");
      for(const position of [from,from+1,to]){
        expect(lang.queryDslReferencePickTarget({source:{normalizedSource:raw,sourceRevision:semantic.sourceRevision},position,semantic}))
          .toMatchObject({range:{from,to},role:"geometry",expectedGeometryInterface:"point",multiplicity:"single"});
      }
      const idle=pickListenerCount();
      const request=await runAndWaitForPickStart().then(m=>{
        if(!m?.graphSnapshot||m.mode!=="target-bound")throw Error("missing actual completed-stage request");return m;});
      const frame=request.graphSnapshot!;
      expect(frame.localCompletedFrame).toBeDefined();
      expect(request.targetProof).toMatchObject({range:{from,to},oldText:row.old,expectedGeometryInterface:"point"});
      expect(frame.result.candidateReferences).toContainEqual({base:row.replacement});
      expect(frame.result.candidateReferences).not.toContainEqual({base:"A"});
      expect(frame.result.candidateReferences).not.toContainEqual({base:"Later"});
      if(row.key==="axis1"||row.key==="axis2")expect(frame.result.candidateReferences).not.toContainEqual({base:row.key==="axis1"?"Axis1":"Axis0"});
      const retired=waitForPickRetirement(idle);
      await emit(frame.result);
      if(mode==="cancel"){
        await emit({...frame.result,status:"canceled"});await retired;
        await emit({...frame.result,status:"confirmed",resultKind:"geometry",references:[{base:row.replacement}]});
        expect(patches).toEqual([]);return;
      }
      if(mode==="stale"){
        doc.setSourceText(raw+"\n// later edit");doc.version++;emitDocumentChange(doc,1);
        await emit({...frame.result,status:"confirmed",resultKind:"geometry",references:[{base:row.replacement}]});
        await retired;expect(patches).toEqual([]);return;
      }
      const replacement=mode==="noop"?row.old:mode==="wrong-kind"?"A":mode==="wrong-owner"?"Later":row.replacement;
      let confirmation:VscodeReferencePickConfirmedResult|undefined;
      if(mode==="positive"){
        // A local Canvas has independently assigned IDs and its own source
        // revision; the verified graph identity, not compiler ID equality,
        // authorizes the Host frame and its mapping to local visibility.
        const source={normalizedSource:raw,sourceRevision:frame.source.sourceRevision+100};
        const parsed=parseDslSnapshot(source,true);
        const local=compileDslDocument(raw,{preparsed:parsed,assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,"webview-local-"+i])),stagedRootScalarReferenceRoles:true});
        if(!isLastGoodDslDocument(local))throw Error("No local completed stage");
        expect(local.document.elements.map(e=>e.id)).not.toEqual(compiled.document.elements.map(e=>e.id));
        const ev=evaluationPayloadToResult(await rust.evaluate(local.document.elements,buildEvaluationOptions({compiledDocument:local,evaluationLimitIndex:undefined})));
        const ctx={source,compiled:local,evaluation:ev,evaluationIsCurrent:true,
          graph:{rootDocumentId:frame.rootDocumentId,sourceRevision:frame.source.sourceRevision,graphRevision:frame.graphRevision,ready:true,localFrame:true as const}};
        const {referencePickGraphFreshness}=await import("../../src/vscode/referencePickGraphSnapshot");
        expect(referencePickGraphFreshness(request,raw,ctx.graph)).toBe("ready");
        expect(referencePickGraphFreshness({...request,graphSnapshot:{...frame,localCompletedFrame:undefined}},raw,ctx.graph)).toBe("stale");
        expect(referencePickGraphFreshness(request,raw,{...ctx.graph,localFrame:undefined})).toBe("stale");
        const api={postMessage:trackMock(vi.fn())};
        const mounted=renderHook(()=>useVSCodeReferencePickSession({api,currentContextFor:()=>ctx,
          currentReferencePickAuthorityFor:()=>({documentVersion:doc.version,hostDocumentUri:request.documentUri,normalizedSource:raw})}));
        try{
          act(()=>window.dispatchEvent(new MessageEvent("message",{data:request})));
          const session=mounted.result.current.session;
          expect(session?.draft.draftReferences).toEqual([{base:row.old}]);
          const candidate=session!.candidates.find(c=>c.options.some(o=>o.reference.base===replacement))!;
          const option=candidate.options.find(o=>o.reference.base===replacement)!;
          const {referencePickHoverForCanvasOption}=await import("../../src/vscode/referencePickCanvasSession");
          const hover=referencePickHoverForCanvasOption(candidate,option);
          act(()=>mounted.result.current.setHover(hover));act(()=>mounted.result.current.select(hover));
          expect(mounted.result.current.session?.draft.draftReferences).toEqual([{base:replacement}]);
          act(()=>mounted.result.current.confirm());
          confirmation=api.postMessage.mock.calls.map(([message])=>message).find(message=>message.status==="confirmed");
          expect(confirmation).toMatchObject({resultKind:"geometry",references:[{base:replacement}]});
        }finally{mounted.unmount();}
      }
      const original=mocks.evaluateRust;
      let forged=false;
      if(mode.startsWith("forged")||mode.startsWith("missing"))mocks.evaluateRust=async input=>{
        const real=await rust.evaluateInput(input);
        const recipes=input.transformationRecipes;
        if(recipes&&!Array.isArray(recipes)&&"recipes" in recipes&&
           recipes.recipes.some(recipe=>{
             const operation=recipe.operation;
             if(operation.kind!=="move"||operation.startPoint.mode!=="reference")return false;
             const pointId=operation.startPoint.pointId;
             return input.elements.find(e=>e.id===pointId)?.name==="Alt";
           })){
          forged=true;
          if(mode==="forged-stage")return {...real,transformationStageGeometry:real.transformationStageGeometry?.map(row=>
            row.geometry.name==="A"&&row.geometry.kind==="line"?{...row,geometry:{...row.geometry,length:row.geometry.length+1}}:row)};
          if(mode==="forged-final")return {...real,computedGeometry:real.computedGeometry.map(g=>
            g.name==="A"&&g.kind==="line"?{...g,length:g.length+1}:g)};
          if(mode==="missing-reader"||mode==="missing-status"){
            const id=input.elements.find(e=>e.name==="During")!.id;
            return {...real,computedGeometry:real.computedGeometry.filter(g=>g.name!=="During"),
              preMutationGeometry:real.preMutationGeometry?.filter(g=>g.name!=="During"),
              ...(mode==="missing-status"?{evaluatedElementIds:real.evaluatedElementIds?.filter(item=>item!==id),
                effectiveEnabledElementIds:real.effectiveEnabledElementIds?.filter(item=>item!==id)}:{})};
          }
          return {...real,computedGeometry:real.computedGeometry.map(g=>g.name==="During"&&g.kind==="point"?{...g,x:g.x+1}:g),
            preMutationGeometry:real.preMutationGeometry?.map(g=>g.name==="During"&&g.kind==="point"?{...g,x:g.x+1}:g)};
        }return real;
      };
      try{
        const validate=trackMock(vi.spyOn(host,"verifyCompletedStagePointReferencePickCompletion"));
        await emit(confirmation??{...frame.result,status:"confirmed",resultKind:"geometry",references:[{base:replacement}]});
        await retired;
        if(mode!=="positive"){
          expect(patches).toEqual([]);
          expect(doc.getText()).toBe(raw);
          if(mode.startsWith("forged")||mode.startsWith("missing")){
            expect(forged).toBe(true);expect(await validate.mock.results.at(-1)?.value).toBe(false);
          }return;
        }
        expect(await validate.mock.results.at(-1)?.value).toBe(true);
        expect(patches).toEqual([{from,to,text:replacement}]);
        expect(doc.getText()).toBe(raw.slice(0,from)+replacement+raw.slice(to));
        await waitForRegisteredSourceDiagnostics(host,doc);
        const edited=await host.languageSemanticSnapshotFor(native);
        if(!edited||!isLastGoodDslDocument(edited.compiled))throw Error("missing exact edited graph");
        const ev=evaluationPayloadToResult(await rust.evaluate(edited.compiled.document.elements,buildEvaluationOptions({compiledDocument:edited.compiled,evaluationLimitIndex:undefined})));
        expect(ev.errors).toEqual([]);
        const point=(name:string)=>[...ev.computedGeometry.values()].find(g=>g.name===name);
        expect(point("Prior")).toMatchObject({x:12,y:0});
        expect(point("During")).toMatchObject({x:row.x,y:row.y});
        expect(point("After")).toMatchObject({x:row.x,y:row.y});
        expect(point("Keep")).toMatchObject({x:99,y:8});
        await undo();expect(doc.getText()).toBe(raw);
      }finally{mocks.evaluateRust=original;}
    });
  },20000);

  const occupiedModuleStageRows=[
    {op:"move",fixed:"from",hole:"to",old:"Zero",other:"Shift",replacement:"Alt",start:4,end:14},
    {op:"move",fixed:"to",hole:"from",old:"Shift",other:"Zero",replacement:"Alt",start:3,end:13},
    {op:"mirrorMove",fixed:"axis1",hole:"axis2",old:"Axis0",other:"Axis1",replacement:"Axis2",start: -2,end:-12},
    {op:"mirrorMove",fixed:"axis2",hole:"axis1",old:"Axis1",other:"Axis0",replacement:"Axis2",start:-2,end:-12}
  ] as const;
  it.each(occupiedModuleStageRows.flatMap(row=>["occupied","hole","complete","header",...(row.op==="mirrorMove"&&row.fixed==="axis1"?["cancel","stale-import","stale-source","wrong-kind","wrong-owner","noop","ambiguous","forged"]:[])].map(mode=>({row,mode}))))("#2902 occupied Module stage $row.op $row.fixed $mode",async({row,mode})=>{
    const dir=realpathSync(await mkdtemp(join(tmpdir(),"nui-2902-")));
    const root=join(dir,"root.nui"),library=join(dir,"library.nui");
    const savedLibrary="nui 1\nexport module Public() {\npoint ExternalDatum = coordinate(x:20,y:20)\nexport { mark: ExternalDatum }\n}\n";
    const a=row.op==="move"?["from","to"]:["axis1","axis2"];
    const operation=row.op+" A("+a.map(key=>key+": "+(key===row.fixed?row.old:mode==="complete"||mode==="header"?row.other:"<?>")).join(", ")+")";
    const raw=["nui 1",'import "./library.nui" as lib',"export module Ear() {","namespace outer {","namespace shape {",
      "point Zero = coordinate(x:0,y:0)","point Shift = coordinate(x:3,y:0)","point PreShift = coordinate(x:2,y:0)","point Alt = coordinate(x:1,y:0)",
      "point Axis0 = coordinate(x:0,y:-20)","point Axis1 = coordinate(x:0,y:15)","point Axis2 = coordinate(x:0,y:-10)",
      "line A = segment(start:(0,0),end:(10,0))","move A(from: Zero, to: PreShift)","point Prior = offset(from:A#end,dx:0,dy:0)",
      operation,"point During = offset(from:A#end,dx:0,dy:0)","reverse A()","point After = offset(from:A#start,dx:0,dy:0)","}","namespace sibling {",
      "line A = segment(start:(0,20),end:(10,20))","reverse A()","point Kept = offset(from:A#end,dx:0,dy:0)","point "+row.replacement+" = coordinate(x:99,y:99)","}","}","}","example {","instance Demo = Ear()",...(mode==="ambiguous"?["instance Another = Ear()"]:[]),"instance Witness = lib::Public()","point ExternalWitness = offset(from: Witness.mark,dx:0,dy:0)","}"].join("\n");
    const token=mode==="hole"?"<?>":mode==="header"?"A":row.old;
    const from=raw.lastIndexOf(operation)+(mode==="header"?operation.indexOf(" A(")+1:operation.indexOf((mode==="hole"?row.hole:row.fixed)+": "+token)+(mode==="hole"?row.hole:row.fixed).length+2);
    const to=from+token.length;
    const caret=mode==="occupied"&&row.fixed==="from"?from:mode==="occupied"&&row.fixed==="to"?to:from+Math.floor(token.length/2);
    let savedPending: string | undefined;
    try{
      await writeFile(root,raw); await writeFile(library,savedLibrary);
      await setupNative(raw,"concrete-edge",token,async({run, runAndWaitForPickStart,replies,host,doc,editor,patches,rust,emit,undo,redo,acknowledge,pickListenerCount,waitForPickRetirement})=>{
        const anchor=doc.positionAt(caret); Object.assign(editor.selection,{anchor,active:anchor,start:anchor,end:anchor,isEmpty:true});editor.selections=[editor.selection];
        const native=doc as unknown as vscode.TextDocument;
        const isDraft=mode!=="complete"&&mode!=="header";
        const markerPos=raw.indexOf("<?>")+1;
        const sem=isDraft?await host.unassignedReferencePickSemanticSnapshotFor(native,markerPos):await host.languageSemanticSnapshotFor(native);
        if(mode==="ambiguous"){
          expect(sem).toBeNull();
          await run();
          expect(replies().findLast(m=>m.type==="referencePickStartRequest")?.mode).not.toBe("target-bound");
          expect(patches).toEqual([]);
          return;
        }
        if(!sem)throw Error("missing authoritative compiler");
        const compiled=sem.compiled;
        const source={normalizedSource:raw,sourceRevision:compiled.spans.sourceMap.sourceRevision};
        const lang=await import("@nuinuicad/nui-language");
        const resolution=lang.queryDslReferencePickTargetResolution({source,position:caret,semantic:{compiled,sourceRevision:source.sourceRevision}});
        const auth=isDraft?await host.unassignedReferencePickSemanticSnapshotFor(native,caret):sem;
        const stage=compiled.unassignedReferenceDraft?.moduleStagePoint;
        const markers=[...compiled.graphUnassignedReferenceTargets?.values()??[]].flat();
        const exe=compiled.unassignedReferenceDraft?.compiled??compiled;
        if(!isLastGoodDslDocument(exe))throw Error("missing retained executable");
        const ev=evaluationPayloadToResult(await rust.evaluate(exe.document.elements,buildEvaluationOptions({compiledDocument:exe,evaluationLimitIndex:undefined})));
        expect(ev.errors).toEqual([]);
        const coords=(name:string)=>[...ev.computedGeometry.values()].find(g=>g.name===name);
        expect(coords("Prior")).toMatchObject({x:12,y:0});expect(coords("Kept")).toMatchObject({x:0,y:20});expect(coords("ExternalWitness")).toMatchObject({x:20,y:20});
        const expectFormalWithheld = () => {
          const current = host.diagnosticsStateFor(native);
          if (current.status !== "current" || current.owner !== "multi-document") throw Error("missing formal output state");
          expect(current.snapshot.formalOutput).toBeDefined();
          expect(current.snapshot.formalOutput?.compiled?.unassignedReferenceDraft).toBeUndefined();
          expect(current.snapshot.formalOutput?.compiled?.document?.elements.some(item => item.name === "A") ?? false).toBe(false);
        };
        if(isDraft){
          expect(stage?.operation.kind).toBe(row.op);
          expect(markers).toHaveLength(1);
          expect(markers[0]?.label).toBe(row.hole);
          expect(coords("After")).toBeUndefined();
          expectFormalWithheld();
        }
        if(mode==="occupied") {
          expect(resolution).toMatchObject({kind:"target",target:{range:{from,to},expectedGeometryInterface:"point",multiplicity:"single"}});
          expect(auth).not.toBeNull();
          for(const position of [from,from+Math.floor(token.length/2),to]){
            expect(lang.queryDslReferencePickTarget({source,position,semantic:{compiled,sourceRevision:source.sourceRevision}}))
              .toMatchObject({range:{from,to},role:"geometry",expectedGeometryInterface:"point",multiplicity:"single"});
          }
        }
        const idle=pickListenerCount();
        const request=await runAndWaitForPickStart().then(m=>{if(!m||m.mode!=="target-bound")throw Error("no bound request");return m;});
        if(mode==="header"){expect(request.targetProof?.syntax).toBe("transformationTarget");expect(patches).toEqual([]);return;}
        if(mode==="complete"){
          expect(request.targetProof).toMatchObject({range:{from,to},oldText:row.old,expectedGeometryInterface:"point",multiplicity:"single"});
          expect(request.targetProof?.syntax).not.toBe("transformationTarget");
          const frame=request.graphSnapshot!;
          expect(frame.result.candidateReferences).toContainEqual({base:row.replacement});
          expect(frame.result.candidateReferences).not.toContainEqual({base:"ExternalWitness"});
          const retired=waitForPickRetirement(idle);await emit(frame.result);
          const verifier=trackMock(vi.spyOn(host,"verifyCompletedStagePointReferencePickCompletion"));
          await emit({...frame.result,status:"confirmed",resultKind:"geometry",references:[{base:row.replacement}]});
          await retired;
          expect(await verifier.mock.results.at(-1)?.value).toBe(true);
          expect(patches).toEqual([{from,to,text:row.replacement}]);
          expect(doc.getText()).toBe(raw.slice(0,from)+row.replacement+raw.slice(to));
          await waitForRegisteredSourceDiagnostics(host,doc);
          const edited=await host.languageSemanticSnapshotFor(native);
          if(!edited||!isLastGoodDslDocument(edited.compiled))throw Error("missing completed Module graph after edit");
          const nextEv=evaluationPayloadToResult(await rust.evaluate(edited.compiled.document.elements,buildEvaluationOptions({compiledDocument:edited.compiled,evaluationLimitIndex:undefined})));
          expect(nextEv.errors).toEqual([]);
          const point=(name:string)=>[...nextEv.computedGeometry.values()].find(g=>g.name===name);
          expect(point("Prior")).toMatchObject({x:12,y:0});
          expect(point("During")).toMatchObject({x:row.end,y:0});expect(point("After")).toMatchObject({x:row.end,y:0});
          expect(point("Kept")).toEqual(coords("Kept"));expect(point("ExternalWitness")).toEqual(coords("ExternalWitness"));
          expectFormalWithheld();
          await undo();expect(doc.getText()).toBe(raw);return;
        }
        expect(request.targetProof).toMatchObject({range:{from,to},oldText:token,multiplicity:"single",expectedGeometryInterface:"point"});
        expect(request.targetProof?.syntax).not.toBe("transformationTarget");
        const frame=request.graphSnapshot!;
        expect(frame).toBeDefined();
        expect(frame.result.candidateReferences).toContainEqual({base:mode==="occupied"?row.replacement:row.other});
        expect(frame.result.candidateReferences).not.toContainEqual({base:"ExternalWitness"});
        if(mode==="hole"){
          expect(frame.result.candidateReferences).toContainEqual({base:row.other});
          await emit(frame.result);await emit({...frame.result,status:"canceled"});expect(patches).toEqual([]);return;
        }
        const replacement=mode==="noop"?row.old:row.replacement;
        if(mode==="cancel"){
          await emit(frame.result);await emit({...frame.result,status:"canceled"});await emit({...frame.result,status:"confirmed",resultKind:"geometry",references:[{base:replacement}]});expect(patches).toEqual([]);return;
        }
        if(mode==="stale-import"||mode==="stale-source"||mode==="wrong-kind"||mode==="wrong-owner"){
          await emit(frame.result);
          let expected=raw;
          if(mode==="stale-import")await writeFile(library,savedLibrary+"\n// changed");
          if(mode==="stale-source"){expected=raw+"\n// changed source";doc.setSourceText(expected);doc.version++;emitDocumentChange(doc,1);}
          if(mode==="wrong-kind"||mode==="wrong-owner")expect(frame.result.candidateReferences).not.toContainEqual({base:mode==="wrong-kind"?"A":"ExternalWitness"});
          await emit({...frame.result,status:"confirmed",resultKind:"geometry",references:[{base:mode.startsWith("stale")?replacement:mode==="wrong-kind"?"A":"ExternalWitness"}]});
          expect(patches).toEqual([]);expect(doc.getText()).toBe(expected);return;
        }
        const validate=trackMock(vi.spyOn(host,"verifyUnassignedReferencePickCompletion"));
        const ctx={source:frame.source,compiled,evaluation:ev,evaluationIsCurrent:false,graph:{rootDocumentId:frame.rootDocumentId,sourceRevision:frame.source.sourceRevision,graphRevision:frame.graphRevision,ready:true}};
        const api={postMessage:trackMock(vi.fn())};
        const mounted=renderHook(()=>useVSCodeReferencePickSession({api,currentContextFor:()=>ctx,currentReferencePickAuthorityFor:()=>({documentVersion:doc.version,hostDocumentUri:request.documentUri,normalizedSource:raw})}));
        let result: VscodeReferencePickConfirmedResult | undefined;
        try {
          act(()=>window.dispatchEvent(new MessageEvent("message",{data:request})));
          const session=mounted.result.current.session;
          expect(session?.request.requestId).toBe(request.requestId);
          expect(session?.draft.draftReferences).toEqual([{base:row.old}]);
          const candidate=session!.candidates.find(c=>c.options.some(o=>o.reference.base===replacement))!;
          const option=candidate.options.find(o=>o.reference.base===replacement)!;
          const {referencePickHoverForCanvasOption}=await import("../../src/vscode/referencePickCanvasSession");
          const hover=referencePickHoverForCanvasOption(candidate,option);
          act(()=>mounted.result.current.setHover(hover));
          act(()=>mounted.result.current.select(hover));
          expect(mounted.result.current.session?.draft.draftReferences).toEqual([{base:replacement}]);
          act(()=>mounted.result.current.confirm());
          result=api.postMessage.mock.calls.map(([m])=>m).find(m=>m.status==="confirmed");
          if(result?.resultKind!=="geometry")throw Error("missing geometry confirmation");
          expect(result.references).toEqual([{base:replacement}]);expect(mounted.result.current.session).toBeNull();
        }finally{mounted.unmount();}
        await emit(frame.result);
        if(mode==="forged"){
          const orig=mocks.evaluateRust;
          let evaluated=0;
          let forged=false;
          mocks.evaluateRust=async input=>{
            const real=await rust.evaluateInput(input);
            if(input.elements.some(item=>item.name==="Prior")&&!input.elements.some(item=>item.name==="During") && ++evaluated===2){
              const prior=real.computedGeometry.find(item=>item.name==="Prior");
              expect(prior).toMatchObject({kind:"point",x:12,y:0});
              forged=true;
              return {...real,computedGeometry:real.computedGeometry.map(item=>
                item.name==="Prior"&&item.kind==="point"?{...item,x:item.x+1}:item)};
            }
            return real;
          };
          try{
            await emit(result);
            await vi.waitFor(()=>expect(validate.mock.calls.length).toBeGreaterThan(0));
            expect(await validate.mock.results.at(-1)?.value).toBe(false);
            expect(forged).toBe(true);
            expect(patches).toEqual([]);
            expect(doc.getText()).toBe(raw);
          }finally{mocks.evaluateRust=orig;}
          return;
        }
        await emit(result);
        await vi.waitFor(()=>expect(validate.mock.calls.length).toBeGreaterThan(0));
        expect(await validate.mock.results.at(-1)?.value).toBe(true);
        if(mode==="noop"){
          expect(patches).toEqual([]);
          expect(doc.getText()).toBe(raw);
          expect(mocks.executeCommand).not.toHaveBeenCalledWith("editor.action.insertSnippet",expect.anything());
          return;
        }
        await vi.waitFor(()=>expect(patches).toEqual([{from,to,text:replacement}]));
        expect(doc.getText()).toBe(raw.slice(0,from)+replacement+raw.slice(to));expect(doc.getText()).toContain(row.hole+": <?>");
        await acknowledge();
        const edited=await vi.waitFor(async()=>{const value=await host.unassignedReferencePickSemanticSnapshotFor(native,doc.getText().indexOf("<?>")+1);if(!value||value.documentVersion!==doc.version)throw Error("need exact edited authority");return value;});
        expect(edited.compiled.unassignedReferenceDraft?.moduleStagePoint?.pointOwnerIds).toEqual(stage!.pointOwnerIds);
        expectFormalWithheld();
        const newExe=edited.compiled.unassignedReferenceDraft!.compiled;
        if(!isLastGoodDslDocument(newExe))throw Error("missing edited executable");
        const newEv=evaluationPayloadToResult(await rust.evaluate(newExe.document.elements,buildEvaluationOptions({compiledDocument:newExe,evaluationLimitIndex:undefined})));
        expect(newEv.computedGeometry).toEqual(ev.computedGeometry);
        expect(newEv.errors).toEqual([]);
        const pendingText=doc.getText(), holeFrom=pendingText.indexOf("<?>");
        if(row.op==="mirrorMove"&&row.fixed==="axis1")savedPending=pendingText;
        const beginHole=async(previous=request.requestId)=>{
          const cursor=doc.positionAt(holeFrom+1);Object.assign(editor.selection,{anchor:cursor,active:cursor,start:cursor,end:cursor,isEmpty:true});editor.selections=[editor.selection];
          return runAndWaitForPickStart().then(q=>{if(!q?.graphSnapshot||q.requestId===previous||q.targetProof?.oldText!=="<?>")throw Error("no remaining hole");return q.graphSnapshot.result;});
        };
        let last=await beginHole();
        if(row.op==="mirrorMove"){
          let rejected=false;
          const orig=mocks.evaluateRust;
          mocks.evaluateRust=async input=>{const r=await rust.evaluateInput(input);if(input.elements.some(e=>e.name==="During")){expect(r.errors.length).toBeGreaterThan(0);rejected=true;}return r;};
          try{
            await emit(last);await emit({...last,status:"confirmed",resultKind:"geometry",references:[{base:replacement}]});
            await vi.waitFor(()=>expect(rejected).toBe(true));expect(patches).toEqual([{from,to,text:replacement}]);expect(doc.getText()).toBe(pendingText);
          }finally{mocks.evaluateRust=orig;}
          last=await beginHole(last.requestId);
        }
        await emit(last);
        await emit({...last,status:"confirmed",resultKind:"geometry",references:[{base:row.other}]});
        await vi.waitFor(()=>expect(patches).toEqual([{from,to,text:replacement},{from:holeFrom,to:holeFrom+3,text:row.other}]));
        const complete=await vi.waitFor(async()=>{const v=await host.languageSemanticSnapshotFor(native);if(!v||v.documentVersion!==doc.version||!isLastGoodDslDocument(v.compiled))throw Error("missing completed");return v.compiled;});
        const final=evaluationPayloadToResult(await rust.evaluate(complete.document.elements,buildEvaluationOptions({compiledDocument:complete,evaluationLimitIndex:undefined})));
        expect(final.errors).toEqual([]);
        const fg=(name:string)=>[...final.computedGeometry.values()].find(g=>g.name===name);
        expect(fg("During")).toMatchObject({x:row.end,y:0});expect(fg("After")).toMatchObject({x:row.end,y:0});
        expect(fg("Prior")).toMatchObject({x:12,y:0});expect(fg("Kept")).toMatchObject({x:0,y:20});expect(fg("ExternalWitness")).toMatchObject({x:20,y:20});
        const completedText=doc.getText();
        await undo();expect(doc.getText()).toBe(pendingText);
        await undo();expect(doc.getText()).toBe(raw);
        await redo();expect(doc.getText()).toBe(pendingText);
        await redo();expect(doc.getText()).toBe(completedText);
        expect(patches).toHaveLength(2);
      },root);
      if(savedPending){
        const saved= savedPending;
        await writeFile(root,saved);
        await setupNative(saved,"concrete-edge","<?>",async ({runAndWaitForPickStart,doc,host,proof,emit,patches})=>{
          expect(doc.getText()).toBe(saved);
          const native=doc as unknown as vscode.TextDocument;
          const current=await host.unassignedReferencePickSemanticSnapshotFor(native,proof.to);
          expect(current?.compiled.unassignedReferenceDraft?.moduleStagePoint?.operation.kind).toBe(row.op);
          const request=await runAndWaitForPickStart().then(item=>{
            if(!item?.graphSnapshot||item.targetProof?.oldText!=="<?>")throw Error("missing reopened hole");
            return item.graphSnapshot.result;
          });
          await emit(request);
          await emit({...request,status:"confirmed",resultKind:"geometry",references:[{base:row.other}]});
          await vi.waitFor(()=>expect(patches).toEqual([{...proof,text:row.other}]));
          expect(doc.getText()).toBe(saved.replace("<?>",row.other));
        },root);
      }
    }finally{await rm(dir,{recursive:true,force:true});}
  },20000);

  it.each([["::Rail", 0, false], ["Rail", 8, false], ["::Rail", 0, true]] as const)(
    "#2733 registered extension checks actual saved graph for %s (stale=%s,%s)", async (base, y, stale) => {
      const dir = realpathSync(await mkdtemp(join(tmpdir(), "nui-2733-")));
      const root = join(dir, "root.nui"), library = join(dir, "library.nui");
      const raw = "nui 1\nimport \"./library.nui\" as lib\nmodule M() {\n  line Rail = segment(start: (0,0), end: (10,0))\n  line Cross = segment(start: (5,-3), end: (5,12))\n  line Alt = segment(start: (0,3), end: (10,3))\n  point NotAPath = coordinate(x: 6, y: 1)\n  namespace Work {\n    line Rail = segment(start: (0,8), end: (10,8))\n    point Meet = intersection(line1: Cross, line2: Alt)\n    line Dependent = segment(start: Meet, end: (8,9))\n  }\n  export { Meet: Work::Meet }\n}\nexample {\n  instance Demo = M()\n  instance Guide = lib::Guide()\n}\n";
      const saved = "nui 1\nexport module Guide() {\n  line Mark = segment(start: (1,20), end: (2,20))\n  export { Mark }\n}\n";
      try {
        await writeFile(root, raw);
        await writeFile(library, saved);
        await setupNative(raw, "occupied-line2", "Alt", async ({runAndWaitForPickStart, patches, proof, doc, host, rust, emit, undo}) => {
          const nativeDoc = doc as unknown as vscode.TextDocument;
          const verify = trackMock(vi.spyOn(host, "verifySavedPickGraph"));
          const started = await runAndWaitForPickStart().then(message=>{
            if (!message?.graphSnapshot) throw Error("Expected exact occupied Pick");
            expect(message.targetProof).toMatchObject({range: proof, oldText: "Alt"});
            return message.graphSnapshot.result;
          });
          expect(started.candidateReferences).toEqual(expect.arrayContaining([{base:"::Rail"},{base:"Rail"}]));
          expect(started.candidateReferences).not.toContainEqual({base:"Dependent"});
          await emit(started);
          const count = verify.mock.calls.length;
          if (stale) await writeFile(library, saved + "\n// changed after receipt\n");
          await emit({...started, status:"confirmed", resultKind:"geometry", references:[{base}]});
          await vi.waitFor(() => expect(verify.mock.calls.length).toBeGreaterThan(count));
          if (stale) {
            expect(await verify.mock.results.at(-1)?.value).toBeNull();
            expect(patches).toEqual([]);
            expect(doc.getText()).toBe(raw);
            return;
          }
          const expected = raw.slice(0,proof.from) + base + raw.slice(proof.to);
          await vi.waitFor(() => expect(patches).toEqual([{...proof,text:base}]));
          const compiled = await vi.waitFor(async () => {
            const current = (await host.languageSemanticSnapshotFor(nativeDoc))?.compiled;
            if (!current || !isLastGoodDslDocument(current) || current.spans.sourceMap.source !== expected) throw Error("Await edited source");
            return current;
          });
          const evaluation = await rust.evaluate(compiled.document.elements, buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
          expect(evaluation.errors).toEqual([]);
          expect(evaluation.computedGeometry.find(row=>row.name==="Meet")).toMatchObject({kind:"point", x:5, y});
          await undo();
          expect(doc.getText()).toBe(raw);
        }, root);
      } finally { await rm(dir,{recursive:true,force:true}); }
    }, 20000);

  it.each([
    {decl:"const Old:point=coordinate(x:2,y:0)",alt:"point Alt=coordinate(x:7,y:0)",reader:"point Out=offset(from: ::Old,dx:1,dy:0)",x:8,y:0},
    {decl:"const Old:path=segment(start:(0,2),end:(10,2))",alt:"line Alt=segment(start:(0,7),end:(10,7))",reader:"point Out=intersection(line1: ::Old,line2: Cross)",x:5,y:7}
  ])("#2997 S2 root $decl uses the same old-value receipt",async row=>{
    const raw=["nui 1",row.decl,row.alt,"line Cross=segment(start:(5,0),end:(5,10))",row.reader].join("\n");
    await setupNative(raw,"concrete-edge","::Old",async({runAndWaitForPickStart,proof,doc,host,rust,patches,emit,undo,redo})=>{
      const graph=await runAndWaitForPickStart().then(req=>{
        if(!req?.graphSnapshot)throw Error("Missing direct root Pick");
        return req.graphSnapshot;
      });
      expect(graph.session.draft.draftReferences).toEqual([]);
      expect(graph.result.candidateReferences).toContainEqual({base:"Alt"});
      expect(graph.result.candidateReferences).not.toContainEqual({base:"Old"});
      await emit(graph.result);
      await emit({...graph.result,status:"confirmed",resultKind:"geometry",references:[{base:"Alt"}]});
      const expected=raw.slice(0,proof.from)+"Alt"+raw.slice(proof.to);
      await vi.waitFor(()=>expect(patches).toEqual([{...proof,text:"Alt"}]));
      const compiled=await vi.waitFor(async()=>{
        const result=(await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument))?.compiled;
        if(!result||!isLastGoodDslDocument(result)||result.spans.sourceMap.source!==expected)throw Error("Await edited root");
        return result;
      });
      const evaluation=await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
      expect(evaluation.errors).toEqual([]);
      expect(evaluation.computedGeometry.find(item=>item.name==="Out")).toMatchObject({kind:"point",x:row.x,y:row.y});
      await undo();expect(doc.getText()).toBe(raw);await redo();expect(doc.getText()).toBe(expected);
    });
  },20000);

  // Independently authored runtime-valid examples, not generated expectations
  // from the production role registry. Coincident alternate geometry gives
  // a strict same-shape oracle while the actual Source reference changes.
  // A shared test fixture wrapper puts every role through the actual same
  // file, Example and five-level namespace/Module paths (two native instances).
  const scopedPureFixture=(body:string[],scope:string)=>{
    const named=["namespace N1 {","namespace N2 {","namespace N3 {","namespace N4 {","namespace N5 {",...body,"}","}","}","}","}"];
    return ["nui 1",...(scope==="root"?body:scope==="example"?["example {",...named,"}"]:
      ["module M() {",...named,"}","example {","instance One=M()","instance Two=M()","}"])].join("\n");
  };
  const pureSingleRows=[
    ["point.offset.from","point","offset(from: P,dx:2,dy:3)","P","PA"],
    ["point.polar.from","point","polar(from: P,angle:0,distance:3)","P","PA"],
    ["point.between.start","point","between(start: P,end: Q,ratio:0.25)","P","PA"],
    ["point.between.end","point","between(start: P,end: Q,ratio:0.25)","Q","QA"],
    ["point.onLine.from","point","onLine(from: Edge#start,ratio:0.25)","Edge#start","EdgeA#start"],
    ["point.intersection.line1","point","intersection(line1: Edge,line2: Cross)","Edge","EdgeA"],
    ["point.intersection.line2","point","intersection(line1: Edge,line2: Cross)","Cross","CrossA"],
    ["point.tangentOffset.line","point","tangentOffset(line: Edge,base: P,angle:45,distance:3)","Edge","EdgeA"],
    ["point.tangentOffset.base","point","tangentOffset(line: Edge,base: P,angle:45,distance:3)","P","PA"],
    ["point.bezierExtremePoint.source","point","bezierExtremePoint(source: Curve,segmentIndex:0,direction:90)","Curve","CurveA"],
    ["point.bezierBulgePoint.source","point","bezierBulgePoint(source: Curve,segmentIndex:0)","Curve","CurveA"],
    ["line.segment.start","line","segment(start: P,end: Q)","P","PA"],
    ["line.segment.end","line","segment(start: P,end: Q)","Q","QA"],
    ["line.polar.start","line","polar(start: P,angle:0,length:5)","P","PA"],
    ["line.commonTangent.first","line","commonTangent(first: Circle,second: OtherCircle,kind:@external,side:@left)","Circle","CircleA"],
    ["line.commonTangent.second","line","commonTangent(first: Circle,second: OtherCircle,kind:@external,side:@left)","OtherCircle","OtherCircleA"],
    ["curve.bezier.start","path","bezier(start: P,end: Q,startAngle:45,startLength:8,endAngle:-45,endLength:8)","P","PA"],
    ["curve.bezier.end","path","bezier(start: P,end: Q,startAngle:45,startLength:8,endAngle:-45,endLength:8)","Q","QA"],
    ["arc.arc.center","path","arc(center: P,radius:5,start:0,end:180)","P","PA"],
    ["arc.through.point1","path","through(point1: P,point2: Q,point3: R,start:0,end:90)","P","PA"],
    ["arc.through.point2","path","through(point1: P,point2: Q,point3: R,start:0,end:90)","Q","QA"],
    ["arc.through.point3","path","through(point1: P,point2: Q,point3: R,start:0,end:90)","R","RA"]
  ] as const;
  it("registers all 22 single pure runtime role witnesses without treating aggregate/knot as covered",async()=>{
    const lang=await import("@nuinuicad/nui-language");
    expect(pureSingleRows.map(row=>row[0]).sort()).toEqual(lang.geometryPureConstructionReferenceInventory()
      .filter(row=>row.role?.multiplicity==="single"&&row.structure!=="intermediates").map(row=>row.id).sort());
  });
  it.each(pureSingleRows.flatMap(row=>["root","example","module"].flatMap(scope=>["occupied","marker","blank"].map(mode=>({row,mode,scope})))))("#2997 S3/S6 matrix $row.0 $mode $scope",async({row,mode,scope})=>{
    const [id,type,expression,old,alt]=row,key=id.split(".").at(-1)!;
    const nativeMode=scope==="root"||process.env.NUINUICAD_PICK_NATIVE_ALL_SCOPES==="1"||
      ["point.offset.from","point.intersection.line1","line.segment.start","curve.bezier.end","arc.through.point1"].includes(id);
    const base=["nui 1","point P=coordinate(x:0,y:0)","point PA=coordinate(x:0,y:0)",
      "point Q=coordinate(x:20,y:0)","point QA=coordinate(x:20,y:0)","point R=coordinate(x:10,y:10)","point RA=coordinate(x:10,y:10)",
      "line Edge=segment(start:P,end:Q)","line EdgeA=segment(start:PA,end:QA)",
      "line Cross=segment(start:(5,-5),end:(5,5))","line CrossA=segment(start:(5,-5),end:(5,5))",
      "curve Curve=bezier(start:P,end:Q,startAngle:45,startLength:8,endAngle:-45,endLength:8)",
      "curve CurveA=bezier(start:PA,end:QA,startAngle:45,startLength:8,endAngle:-45,endLength:8)",
      "arc Circle=arc(center:P,radius:3,start:0,end:360)","arc CircleA=arc(center:PA,radius:3,start:0,end:360)",
      "arc OtherCircle=arc(center:Q,radius:3,start:0,end:360)","arc OtherCircleA=arc(center:QA,radius:3,start:0,end:360)"];
    const input=mode==="occupied"?old:mode==="marker"?"<?>":"";
    const complete="const Result:"+type+"="+expression.replace(key+": "+old,key+": "+input);
    const expectedExpression=expression.replace(key+": "+old,key+": "+alt);
    expect(complete).toContain(key+": "+input);
    expect(expectedExpression).not.toBe(expression);
    const body=[...base.slice(1),"const Expected:"+type+"="+expression,complete,type+" Out=from(source:Result)"];
    const raw=scopedPureFixture(body,scope);
    await setupNative(raw,"pure:"+key,input,async({runAndWaitForPickStart,proof,doc,host,rust,patches,emit,undo,redo,pickListenerCount,waitForPickRetirement})=>{
      const native=doc as unknown as vscode.TextDocument;
      const before=mode==="occupied"?await host.languageSemanticSnapshotFor(native):await host.unassignedReferencePickSemanticSnapshotFor(native,proof.from);
      expect(before).toBeTruthy();
      const idle=pickListenerCount(),request=await runAndWaitForPickStart();
      expect(request.targetProof?.range).toEqual(proof);
      if(!request.graphSnapshot)throw Error("No exact runtime graph Pick for "+id+" "+mode);
      const graph=request.graphSnapshot;
      const point=alt.endsWith("#start");
      const reference=point?{base:alt.slice(0,-6),pointKey:"start" as const}:{base:alt};
      expect(graph.result.candidateReferences).toContainEqual(reference);
      if(mode!=="occupied")expect(graph.session.draft.draftReferences).toEqual([]);
      const wire=nativeMode?vi.spyOn(mocks.actualNativeRustProcess!,"requestWithWireReceipt"):undefined;
      const retired=waitForPickRetirement(idle);
      await emit(graph.result);
      await emit({...graph.result,status:"confirmed",resultKind:"geometry",references:[reference]});await retired;
      if(wire){expect(wire).toHaveBeenCalledTimes(0);wire.mockRestore();}
      const expected=raw.slice(0,proof.from)+alt+raw.slice(proof.to);
      expect(expected).toContain("const Result:"+type+"="+expectedExpression);
      await vi.waitFor(()=>expect(patches).toEqual([{...proof,text:alt}]));
      const candidate=await vi.waitFor(async()=>{
        const result=(await host.languageSemanticSnapshotFor(native))?.compiled;
        if(!result||!isLastGoodDslDocument(result)||result.spans.sourceMap.source!==expected)throw Error("Await completed pure runtime");
        return result;
      });
      const evaluation=await rust.evaluate(candidate.document.elements,buildEvaluationOptions({compiledDocument:candidate,evaluationLimitIndex:undefined}));
      expect(evaluation.errors).toEqual([]);
      expect(evaluation.geometryValueErrors??[]).toEqual([]);
      expect(evaluation.computedGeometry.filter(value=>value.name==="Out")).toHaveLength(scope==="module"?2:1);
      const idFor=(name:string)=>{
        const index=candidate.statements.findIndex(statement=>statement.kind==="typedDeclaration"&&statement.name===name);
        return candidate.statementMap.statementIdByStatementIndex?.get(index);
      };
      const resultRows=evaluation.computedGeometryValues?.filter(entry=>entry.occurrence.sourceStatementId===idFor("Result"))??[];
      const expectedRows=evaluation.computedGeometryValues?.filter(entry=>entry.occurrence.sourceStatementId===idFor("Expected"))??[];
      expect(resultRows).toHaveLength(scope==="module"?2:1);expect(expectedRows).toHaveLength(resultRows.length);
      for(const resultRow of resultRows){
        const expectedRow=expectedRows.find(row=>JSON.stringify(row.occurrence.instancePath)===JSON.stringify(resultRow.occurrence.instancePath));
        expect(expectedRow?.value).toBeDefined();expect(resultRow.value).toEqual(expectedRow?.value);
      }
      // Independent Source symbol oracle, not merely coincident coordinates.
      const semantic=candidate.moduleSemanticAnalysis??candidate.sourceSemanticAnalysis;
      const referenceSites=scope==="module"?semantic?.definitions.flatMap(d=>d.bodyStatements).find(row=>row.statementId===idFor("Result"))?.geometryReferences:
        semantic?.rootGeometryReferencesByStatementId.get(idFor("Result")!);
      const resolved=referenceSites?.filter(site=>site.parameterKey===(scope==="module"?"construction:"+key:key)&&site.reference.source===alt);
      expect(resolved).toHaveLength(1);
      expect(resolved?.[0]?.reference.target?.kind).toBe("sourceGeometry");
      await undo();expect(doc.getText()).toBe(raw);await redo();expect(doc.getText()).toBe(expected);
    },undefined,nativeMode?{nativeTransition:true}:undefined);
  },60000);

  it.each(["root","example","module"].flatMap(scope=>[false,true].flatMap(saved=>["line1","line2"].flatMap(key=>["key","value"].map(site=>({scope,saved,key,site}))))))(
    "#2997 S6 #2732 static intersection $scope saved=$saved $key $site",async({scope,saved,key,site})=>{
      const folder=realpathSync(await mkdtemp(join(tmpdir(),"nui-2997-s6-")));
      const root=join(folder,"root.nui"),library=join(folder,"lib.nui");
      const body=["line H=segment(start:(0,dy),end:(10,dy))","line V=segment(start:(5,dy-5),end:(5,dy+5))",
        "line HA=segment(start:(0,dy+2),end:(10,dy+2))","line VA=segment(start:(7,dy-5),end:(7,dy+5))",
        "namespace Deep {","namespace Inner {","const Result:point=intersection(line1: H,line2: V,index:0,extensions:true)",
        "point Out=from(source:Result)","}","}"];
      const raw=["nui 1",...(saved?['import "./lib.nui" as lib',"instance Imported=lib::Anchor()"]:[]),
        ...(scope==="module"?["module M(dy:number) {",...body,"}","example {","instance One=M(dy:0)","instance Two=M(dy:20)","}"]:
          [...(scope==="example"?["example {"]:[]),"const dy:number=0",...body,...(scope==="example"?["}"]:[])])].join("\n");
      const old=key==="line1"?"H":"V",alt=key==="line1"?"HA":"VA";
      try{
        await writeFile(root,raw);if(saved)await writeFile(library,"nui 1\nexport module Anchor() {\npoint Marker=coordinate(x:123,y:456)\n}");
        await setupNative(raw,(site==="key"?"pure-key:":"pure:")+key,old,async({runAndWaitForPickStart,proof,doc,editor,host,rust,patches,emit,undo,redo})=>{
          const actualCaret=doc.offsetAt(editor.selection.active);
          if(site==="key"){
            expect(actualCaret).toBe(raw.lastIndexOf(key+": "+old)+1);
            expect(actualCaret).toBeLessThan(proof.from);
          }else expect(actualCaret).toBe(proof.to);
          const native=doc as unknown as vscode.TextDocument;
          const oracle=async(text:string,expectedX:number,expectedY:number)=>{
            const compiled=await vi.waitFor(async()=>{
              const result=(await host.languageSemanticSnapshotFor(native))?.compiled;
              if(!result||!isLastGoodDslDocument(result)||result.spans.sourceMap.source!==text)throw Error("Await exact static intersection");
              return result;
            });
            const evaluation=await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
            expect(evaluation.errors).toEqual([]);expect(evaluation.geometryValueErrors??[]).toEqual([]);
            const points=evaluation.computedGeometry.filter(row=>row.name==="Out");
            expect(points.map(p=>p.kind==="point"?[p.x,p.y]:null)).toEqual(scope==="module"?[[expectedX,expectedY],[expectedX,expectedY+20]]:[[expectedX,expectedY]]);
          };
          await oracle(raw,5,0);
          const request=await runAndWaitForPickStart().then(found=>{
            if(!found?.graphSnapshot)throw Error("Missing exact #2732 Pick");return found;
          });
          expect(request.mode).toBe("target-bound");expect(request.targetProof?.range).toEqual(proof);
          const graph=request.graphSnapshot!;
          expect(graph.session.draft.draftReferences).toEqual([{base:old}]);
          expect(graph.result.candidateReferences).toContainEqual({base:alt});
          await emit(graph.result);await emit({...graph.result,status:"confirmed",resultKind:"geometry",references:[{base:alt}]});
          const expected=raw.slice(0,proof.from)+alt+raw.slice(proof.to);
          await vi.waitFor(()=>expect(patches).toEqual([{...proof,text:alt}]));
          await oracle(expected,key==="line1"?5:7,key==="line1"?2:0);
          await undo();await oracle(raw,5,0);await redo();await oracle(expected,key==="line1"?5:7,key==="line1"?2:0);
        },root);
      }finally{await rm(folder,{recursive:true,force:true});}
    },20000);

  it.each(["root","example","module"].flatMap(scope=>["<?>",""].map(hole=>({scope,hole}))))("#2997 S3 pure draft $scope $hole",async({scope,hole})=>{
    const body=["namespace Box {","line A=segment(start:(0,0),end:(10,0))","line B=segment(start:(5,-5),end:(5,5))","line Alt=segment(start:(7,-5),end:(7,5))",
      "const P:point=intersection(line1: A,line2: "+hole+")","point Out=from(source:P)","}"];
    const raw=["nui 1",...(scope==="module"?["module M() {",...body,"}","example {","instance One=M()","instance Two=M()","}"]:
      scope==="example"?["example {",...body,"}"]:body)].join("\n");
    await setupNative(raw,"occupied-line2",hole,async({runAndWaitForPickStart,proof,doc,host,rust,patches,emit,undo,redo})=>{
      const native=doc as unknown as vscode.TextDocument;
      const draft=await host.unassignedReferencePickSemanticSnapshotFor(native,proof.from);
      expect(draft?.compiled.unassignedReferenceDraft?.excludedStatementIds.size).toBe(2);
      const graph=await runAndWaitForPickStart().then(req=>{
        if(!req?.graphSnapshot)throw Error("Missing pure draft Pick");
        expect(req.targetProof?.range).toEqual(proof);
        return req.graphSnapshot;
      });
      expect(graph.session.draft.draftReferences).toEqual([]);
      expect(graph.result.candidateReferences).toContainEqual({base:"Alt"});
      expect(graph.result.candidateReferences).not.toContainEqual({base:"Out"});
      await emit(graph.result);
      await emit({...graph.result,status:"confirmed",resultKind:"geometry",references:[{base:"Alt"}]});
      const expected=raw.slice(0,proof.from)+"Alt"+raw.slice(proof.to);
      await vi.waitFor(()=>expect(patches).toEqual([{...proof,text:"Alt"}]));
      const compiled=await vi.waitFor(async()=>{
        const result=(await host.languageSemanticSnapshotFor(native))?.compiled;
        if(!result||!isLastGoodDslDocument(result)||result.spans.sourceMap.source!==expected)throw Error("Await edited pure draft");
        return result;
      });
      const evaluation=await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
      expect(evaluation.errors).toEqual([]);
      const points=evaluation.computedGeometry.filter(row=>row.name==="Out");
      expect(points).toHaveLength(scope==="module"?2:1);
      expect(points.every(row=>row.kind==="point"&&row.x===7&&row.y===0)).toBe(true);
      await undo();expect(doc.getText()).toBe(raw);await redo();expect(doc.getText()).toBe(expected);
    });
  },20000);

  it.each(["root","module"] as const)("#2997 S3 pure owner reads a drawless old value (%s)",async scope=>{
    const body=["namespace Box {","const Old:point=coordinate(x:2,y:5)","point Other=coordinate(x:7,y:5)",
      "const Result:point=offset(from: Old,dx:1,dy:2)","point Out=from(source:Result)","}"];
    const raw=["nui 1",...(scope==="module"?["module M() {",...body,"}","example {","instance One=M()","instance Two=M()","}"]:body)].join("\n");
    await setupNative(raw,"pure:from","Old",async({runAndWaitForPickStart,proof,doc,host,rust,patches,emit,undo,redo})=>{
      const graph=await runAndWaitForPickStart().then(req=>{
        if(!req?.graphSnapshot)throw Error("Missing exact immutable-input + pure-owner receipt");
        return req.graphSnapshot;
      });
      expect(graph.session.draft.draftReferences).toEqual([]);
      expect(graph.result.candidateReferences).toContainEqual({base:"Other"});
      expect(graph.result.candidateReferences).not.toContainEqual({base:"Old"});
      await emit(graph.result);
      await emit({...graph.result,status:"confirmed",resultKind:"geometry",references:[{base:"Other"}]});
      const expected=raw.slice(0,proof.from)+"Other"+raw.slice(proof.to);
      await vi.waitFor(()=>expect(patches).toEqual([{...proof,text:"Other"}]));
      const compiled=await vi.waitFor(async()=>{
        const result=(await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument))?.compiled;
        if(!result||!isLastGoodDslDocument(result)||result.spans.sourceMap.source!==expected)throw Error("Await exact pure change");
        return result;
      });
      const evalResult=await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
      expect(evalResult.errors).toEqual([]);
      const points=evalResult.computedGeometry.filter(row=>row.name==="Out");
      expect(points).toHaveLength(scope==="module"?2:1);
      expect(points.every(row=>row.kind==="point"&&row.x===8&&row.y===7)).toBe(true);
      await undo();expect(doc.getText()).toBe(raw);await redo();expect(doc.getText()).toBe(expected);
    });
  },20000);

  it.each(["root","module"] as const)("#2997 S3 choose a drawless occupied sibling while the pure owner is incomplete (%s)",async scope=>{
    const body=["const Old:point=coordinate(x:2,y:5)","point Other=coordinate(x:7,y:5)",
      "const Result:point=between(start: Old,end: <?>,ratio:0.5)","point Out=from(source:Result)"];
    const raw=["nui 1",...(scope==="module"?["module M() {",...body,"}","example {","instance One=M()","instance Two=M()","}"]:body)].join("\n");
    await setupNative(raw,"pure:start","Old",async({runAndWaitForPickStart,proof,doc,host,patches,emit,undo,redo})=>{
      const native=doc as unknown as vscode.TextDocument;
      const before=await host.unassignedReferencePickSemanticSnapshotFor(native,proof.from);
      expect(before?.compiled.unassignedReferenceDraft?.excludedStatementIds.size).toBe(2);
      const graph=await runAndWaitForPickStart().then(req=>{
        if(!req?.graphSnapshot)throw Error("Missing exact retained drawless value");
        return req.graphSnapshot;
      });
      expect(graph.session.draft.draftReferences).toEqual([]);
      expect(graph.result.candidateReferences).toContainEqual({base:"Other"});
      await emit(graph.result);
      await emit({...graph.result,status:"confirmed",resultKind:"geometry",references:[{base:"Other"}]});
      const expected=raw.slice(0,proof.from)+"Other"+raw.slice(proof.to);
      await vi.waitFor(()=>expect(patches).toEqual([{...proof,text:"Other"}]));
      const remaining=await vi.waitFor(async()=>{
        const next=await host.unassignedReferencePickSemanticSnapshotFor(native,expected.indexOf("<?>"));
        if(!next||next.sourceText!==expected)throw Error("Await remaining marker");
        return next;
      });
      expect(remaining.compiled.unassignedReferenceDraft?.excludedStatementIds).toEqual(before?.compiled.unassignedReferenceDraft?.excludedStatementIds);
      await undo();expect(doc.getText()).toBe(raw);await redo();expect(doc.getText()).toBe(expected);
    });
  },20000);

  it("#2997 S3 completes one of two independent pure owners and releases only its own readers",async()=>{
    const raw=["nui 1","point A=coordinate(x:0,y:0)","point B=coordinate(x:10,y:0)",
      "const First:point=between(start: <?>,end: B,ratio:0.5)","point FirstOut=from(source:First)",
      "const Second:point=between(start: A,end: ,ratio:0.5)","point SecondOut=from(source:Second)"].join("\n");
    await setupNative(raw,"pure:start","<?>",async({runAndWaitForPickStart,proof,doc,host,patches,emit,undo,redo,rust})=>{
      const native=doc as unknown as vscode.TextDocument;
      const before=await host.unassignedReferencePickSemanticSnapshotFor(native,proof.from);
      expect(before?.compiled.unassignedReferenceDraft?.excludedStatementIds.size).toBe(4);
      const graph=await runAndWaitForPickStart().then(req=>{
        if(!req?.graphSnapshot)throw Error("Missing first independent pure draft");
        return req.graphSnapshot;
      });
      await emit(graph.result);
      await emit({...graph.result,status:"confirmed",resultKind:"geometry",references:[{base:"A"}]});
      const expected=raw.slice(0,proof.from)+"A"+raw.slice(proof.to);
      await vi.waitFor(()=>expect(patches).toEqual([{...proof,text:"A"}]));
      const remaining=await vi.waitFor(async()=>{
        const next=await host.unassignedReferencePickSemanticSnapshotFor(native,expected.lastIndexOf("end: ")+"end: ".length);
        if(!next||next.sourceText!==expected)throw Error("Await other independent draft");
        return next;
      });
      expect(remaining.compiled.unassignedReferenceDraft?.excludedStatementIds.size).toBe(2);
      const execution=remaining.compiled.unassignedReferenceDraft?.compiled;
      if(!execution||!isLastGoodDslDocument(execution))throw Error("Missing retained execution");
      const evaluation=await rust.evaluate(execution.document.elements,buildEvaluationOptions({compiledDocument:execution,evaluationLimitIndex:undefined}));
      expect(evaluation.errors).toEqual([]);
      expect(evaluation.computedGeometry.find(row=>row.name==="FirstOut")).toMatchObject({kind:"point",x:5,y:0});
      expect(evaluation.computedGeometry.some(row=>row.name==="SecondOut")).toBe(false);
      await undo();expect(doc.getText()).toBe(raw);await redo();expect(doc.getText()).toBe(expected);
    });
  },20000);

  it.each(["start","end"] as const)("#2997 S3 completing one of two pure holes keeps the exact unpublished closure (%s)",async key=>{
    const raw=["nui 1","point A=coordinate(x:0,y:0)","point B=coordinate(x:5,y:0)",
      "const Result:point=between(start: <?>,end: <?>,ratio:0.5)","point Out=from(source:Result)"].join("\n");
    await setupNative(raw,"pure:"+key,"<?>",async({runAndWaitForPickStart,proof,doc,host,patches,emit,undo,redo})=>{
      const native=doc as unknown as vscode.TextDocument;
      const before=await host.unassignedReferencePickSemanticSnapshotFor(native,proof.from);
      expect(before?.compiled.unassignedReferenceDraft?.excludedStatementIds.size).toBe(2);
      const graph=await runAndWaitForPickStart().then(req=>{
        if(!req?.graphSnapshot)throw Error("Missing exact multi-hole pure draft");
        return req.graphSnapshot;
      });
      const fill=key==="start"?"A":"B";
      await emit(graph.result);
      await emit({...graph.result,status:"confirmed",resultKind:"geometry",references:[{base:fill}]});
      const expected=raw.slice(0,proof.from)+fill+raw.slice(proof.to);
      await vi.waitFor(()=>expect(patches).toEqual([{...proof,text:fill}]));
      const remaining=await vi.waitFor(async()=>{
        const next=await host.unassignedReferencePickSemanticSnapshotFor(native,expected.indexOf("<?>"));
        if(!next||next.sourceText!==expected)throw Error("Await remaining marker");
        return next;
      });
      expect(remaining.compiled.unassignedReferenceDraft?.excludedStatementIds).toEqual(before?.compiled.unassignedReferenceDraft?.excludedStatementIds);
      await undo();expect(doc.getText()).toBe(raw);await redo();expect(doc.getText()).toBe(expected);
    });
  },20000);

  it.each(["commit","cancel","noop","stale","one-instance-invalid"] as const)("#2997 S3 saved graph pure value all-occurrence verification (%s)",async mode=>{
    const folder=realpathSync(await mkdtemp(join(tmpdir(),"nui-2997-s3-saved-")));
    const root=join(folder,"root.nui"),library=join(folder,"lib.nui");
    const saved="nui 1\nexport module Guide() {\npoint X=coordinate(x:90,y:90)\n}\n";
    const raw=["nui 1",'import "./lib.nui" as lib',"instance Other=lib::Guide()","module M(dy:number) {",
      "namespace Box {","line A=segment(start:(0,dy),end:(10,dy))","line B=segment(start:(5,dy-5),end:(5,dy+5))",
      mode==="one-instance-invalid"?"line Alt=segment(start:(7,-5),end:(7,5))":"line Alt=segment(start:(7,dy-5),end:(7,dy+5))",
      "const Result:point=intersection(line1: A,line2: B,extensions:false)","point Out=from(source:Result)","}","}",
      "example {","instance One=M(dy:0)","instance Two=M(dy:20)","}"].join("\n");
    try{
      await writeFile(root,raw);await writeFile(library,saved);
      await setupNative(raw,"occupied-line2","B",async({runAndWaitForPickStart,proof,doc,host,rust,patches,emit,undo,redo,pickListenerCount,waitForPickRetirement})=>{
        const idle=pickListenerCount();
        const graph=await runAndWaitForPickStart().then(req=>{
          if(!req?.graphSnapshot)throw Error("Missing exact saved pure owner receipt");
          return req.graphSnapshot;
        });
        expect(graph.session.draft.draftReferences).toEqual([{base:"B"}]);
        expect(graph.result.candidateReferences).toContainEqual({base:"Alt"});
        await emit(graph.result);
        const retirement=waitForPickRetirement(idle);
        if(mode==="stale")await writeFile(library,saved+"// changed\n");
        if(mode==="cancel")await emit({...graph.result,status:"canceled"});
        else await emit({...graph.result,status:"confirmed",resultKind:"geometry",references:[{base:mode==="noop"?"B":"Alt"}]});
        await retirement;
        if(mode!=="commit"){expect(patches).toEqual([]);expect(doc.getText()).toBe(raw);return;}
        const expected=raw.slice(0,proof.from)+"Alt"+raw.slice(proof.to);
        expect(patches).toEqual([{...proof,text:"Alt"}]);
        const compiled=await vi.waitFor(async()=>{
          const result=(await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument))?.compiled;
          if(!result||!isLastGoodDslDocument(result)||result.spans.sourceMap.source!==expected)throw Error("Await committed graph");
          return result;
        });
        const evaluated=await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
        expect(evaluated.errors).toEqual([]);
        expect(evaluated.computedGeometry.filter(row=>row.name==="Out")).toEqual(expect.arrayContaining([
          expect.objectContaining({x:7,y:0}),expect.objectContaining({x:7,y:20})]));
        await undo();expect(doc.getText()).toBe(raw);await redo();expect(doc.getText()).toBe(expected);
      },root);
    }finally{await rm(folder,{recursive:true,force:true});}
  },20000);

  const structuredPureRows=[
    {id:"line.polyline.points",type:"path",key:"points",expression:"polyline(points: [P, Q, R],closed:false)",old:"[P, Q, R]",alternate:["PA","QA","RA"]},
    {id:"line.join.paths",type:"path",key:"paths",expression:"join(paths: [Edge, Cross],closed:false)",old:"[Edge, Cross]",alternate:["EdgeA","CrossA"]},
    {id:"line.offset.sources",type:"path",key:"sources",expression:"offset(sources: [Edge, Cross],distance:2,side:@left,closed:false)",old:"[Edge, Cross]",alternate:["EdgeA","CrossA"]}
  ] as const;
  it("#2997 S4 runtime role census covers the four structured pure roles independently",async()=>{
    const lang=await import("@nuinuicad/nui-language");
    expect(lang.geometryPureConstructionReferenceInventory().filter(row=>row.role?.multiplicity==="multiple"||row.structure==="intermediates")
      .map(row=>row.id).sort()).toEqual([...structuredPureRows.map(row=>row.id),"curve.bezier.intermediates"].sort());
  });
  it.each(structuredPureRows.flatMap(row=>["root","example","module"].flatMap(scope=>["occupied","whole-marker","whole-blank","member-marker"].map(mode=>({row,mode,scope})))))(
    "#2997 S4/S6 $row.id $mode $scope",async({row,mode,scope})=>{
      const nativeMode=scope==="root"||process.env.NUINUICAD_PICK_NATIVE_ALL_SCOPES==="1"||row.id.includes("join");
      const base=["nui 1","point P=coordinate(x:0,y:0)","point PA=coordinate(x:0,y:0)",
        "point Q=coordinate(x:20,y:0)","point QA=coordinate(x:20,y:0)","point R=coordinate(x:20,y:10)","point RA=coordinate(x:20,y:10)",
        "line Edge=segment(start:P,end:Q)","line EdgeA=segment(start:PA,end:QA)","line Cross=segment(start:Q,end:R)","line CrossA=segment(start:QA,end:RA)"];
      const first=row.old.slice(1,row.old.indexOf(",")),member=mode==="member-marker";
      const expression=member?row.expression.replace(row.old,row.old.replace(first,"<?>")):
        row.expression.replace(row.old,mode==="occupied"?row.old:mode==="whole-marker"?"<?>":"");
      const input=member?"<?>":mode==="occupied"?row.old:mode==="whole-marker"?"<?>":"";
      const alternatives=member?[row.alternate[0]]:row.alternate;
      const raw=scopedPureFixture([...base.slice(1),"const Expected:path="+row.expression,"const Result:path="+expression,"path Out=from(source:Result)"],scope);
      await setupNative(raw,member?"concrete-edge":"pure:"+row.key,input,async({runAndWaitForPickStart,proof,doc,host,rust,patches,emit,undo,redo,pickListenerCount,waitForPickRetirement})=>{
        const native=doc as unknown as vscode.TextDocument;
        const before=mode==="occupied"?await host.languageSemanticSnapshotFor(native):await host.unassignedReferencePickSemanticSnapshotFor(native,proof.from);
        expect(before).toBeTruthy();
        const idle=pickListenerCount(),request=await runAndWaitForPickStart();
        expect(request.targetProof?.range).toEqual(proof);
        expect(request.targetProof?.multiplicity).toBe(member?"single":"multiple");
        if(!request.graphSnapshot)throw Error("No exact structured pure Pick");
        const graph=request.graphSnapshot;
        const refs=alternatives.map(base=>({base}));
        for(const ref of refs)expect(graph.result.candidateReferences).toContainEqual(ref);
        const wire=nativeMode?vi.spyOn(mocks.actualNativeRustProcess!,"requestWithWireReceipt"):undefined;
        const retired=waitForPickRetirement(idle);
        await emit(graph.result);await emit({...graph.result,status:"confirmed",resultKind:"geometry",references:refs});await retired;
        if(wire){expect(wire).toHaveBeenCalledTimes(0);wire.mockRestore();}
        const replacement=member?alternatives[0]:"["+alternatives.join(", ")+"]";
        const expected=raw.slice(0,proof.from)+replacement+raw.slice(proof.to);
        await vi.waitFor(()=>expect(patches).toEqual([{...proof,text:replacement}]));
        const candidate=await vi.waitFor(async()=>{
          const result=(await host.languageSemanticSnapshotFor(native))?.compiled;
          if(!result||!isLastGoodDslDocument(result)||result.spans.sourceMap.source!==expected)throw Error("Await completed structured owner");
          return result;
        });
        const value=await rust.evaluate(candidate.document.elements,buildEvaluationOptions({compiledDocument:candidate,evaluationLimitIndex:undefined}));
        expect(value.errors).toEqual([]);expect(value.geometryValueErrors??[]).toEqual([]);
        const id=(name:string)=>candidate.statementMap.statementIdByStatementIndex?.get(candidate.statements.findIndex(s=>s.kind==="typedDeclaration"&&s.name===name));
        const actual=value.computedGeometryValues?.filter(row=>row.occurrence.sourceStatementId===id("Result"))??[];
        const oracle=value.computedGeometryValues?.filter(row=>row.occurrence.sourceStatementId===id("Expected"))??[];
        expect(actual).toHaveLength(scope==="module"?2:1);expect(oracle).toHaveLength(actual.length);
        for(const result of actual)expect(result.value).toEqual(oracle.find(row=>JSON.stringify(row.occurrence.instancePath)===JSON.stringify(result.occurrence.instancePath))?.value);
        await undo();expect(doc.getText()).toBe(raw);await redo();expect(doc.getText()).toBe(expected);
      },undefined,nativeMode?{nativeTransition:true}:undefined);
    },60000);

  it.each(["commit","forged-retained"] as const)("#2997 S4 mixed drawable and immutable members retain their exact list entries (%s)",async mode=>{
    const old="[P, Old, R]";
    const raw=["nui 1","point P=coordinate(x:0,y:0)","point PA=coordinate(x:1,y:0)","point R=coordinate(x:20,y:10)",
      "const Old:point=coordinate(x:10,y:0)","const Fake:point=coordinate(x:15,y:2)",
      "const Result:path=polyline(points: "+old+",closed:false)","path Out=from(source:Result)"].join("\n");
    await setupNative(raw,"pure:points",old,async({runAndWaitForPickStart,proof,doc,host,rust,patches,emit,undo,redo})=>{
      const graph=await runAndWaitForPickStart().then(req=>{
        if(!req?.graphSnapshot)throw Error("Missing exact mixed-list receipt");
        return req.graphSnapshot;
      });
      expect(graph.session.draft.draftReferences).toEqual([{base:"P"},{base:"Old"},{base:"R"}]);
      expect(graph.result.retainedImmutableReferences).toEqual([{base:"Old"}]);
      expect(graph.result.candidateReferences).not.toContainEqual({base:"Old"});
      if(mode==="forged-retained"){
        await emit({...graph.result,retainedImmutableReferences:[{base:"Fake"}]});
        await emit({...graph.result,status:"confirmed",resultKind:"geometry",references:[{base:"PA"},{base:"Fake"},{base:"R"}]});
        expect(patches).toEqual([]);expect(doc.getText()).toBe(raw);return;
      }
      await emit(graph.result);
      await emit({...graph.result,status:"confirmed",resultKind:"geometry",references:[{base:"PA"},{base:"Old"},{base:"R"}]});
      const replacement="[PA, Old, R]",expected=raw.slice(0,proof.from)+replacement+raw.slice(proof.to);
      await vi.waitFor(()=>expect(patches).toEqual([{...proof,text:replacement}]));
      const candidate=await vi.waitFor(async()=>{
        const result=(await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument))?.compiled;
        if(!result||!isLastGoodDslDocument(result)||result.spans.sourceMap.source!==expected)throw Error("Await exact mixed-list edit");return result;
      });
      const evaluation=await rust.evaluate(candidate.document.elements,buildEvaluationOptions({compiledDocument:candidate,evaluationLimitIndex:undefined}));
      expect(evaluation.errors).toEqual([]);expect(evaluation.geometryValueErrors??[]).toEqual([]);
      await undo();expect(doc.getText()).toBe(raw);await redo();expect(doc.getText()).toBe(expected);
    });
  },20000);

  it.each([
    {scope:"example",formula:"polyline(points: <?>,closed:false)",key:"points",input:"<?>",refs:["P","Q","R"]},
    {scope:"module",formula:"join(paths: [Edge, <?>],closed:false)",key:"member",input:"<?>",refs:["Cross"]},
    {scope:"module",formula:"bezier(start: P,end: Q,startAngle:45,startLength:4,endAngle:-45,endLength:4,intermediates:[knot(point: ,angle:0,incoming:3,outgoing:3)])",key:"point",input:"",refs:["R"]}
  ])("#2997 S4 structured draft $scope $key publishes all occurrences",async row=>{
    const body=["namespace Box {","point P=coordinate(x:0,y:0)","point Q=coordinate(x:20,y:0)","point R=coordinate(x:10,y:10)",
      "line Edge=segment(start:P,end:Q)","line Cross=segment(start:Q,end:R)",
      "const Result:path="+row.formula,"path Out=from(source:Result)","}"];
    const raw=["nui 1",...(row.scope==="module"?["module M() {",...body,"}","example {","instance One=M()","instance Two=M()","}"]:["example {",...body,"}"])].join("\n");
    await setupNative(raw,row.key==="member"?"concrete-edge":"pure:"+row.key,row.input,async({runAndWaitForPickStart,proof,doc,host,rust,patches,emit,undo,redo})=>{
      const graph=await runAndWaitForPickStart().then(req=>{
        if(!req?.graphSnapshot)throw Error("Missing structured draft in "+row.scope);
        expect(req.targetProof?.range).toEqual(proof);return req.graphSnapshot;
      });
      const refs=row.refs.map(base=>({base}));
      for(const ref of refs)expect(graph.result.candidateReferences).toContainEqual(ref);
      await emit(graph.result);await emit({...graph.result,status:"confirmed",resultKind:"geometry",references:refs});
      const replacement=row.refs.length===1?row.refs[0]:"["+row.refs.join(", ")+"]",expected=raw.slice(0,proof.from)+replacement+raw.slice(proof.to);
      await vi.waitFor(()=>expect(patches).toEqual([{...proof,text:replacement}]));
      const candidate=await vi.waitFor(async()=>{
        const result=(await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument))?.compiled;
        if(!result||!isLastGoodDslDocument(result)||result.spans.sourceMap.source!==expected)throw Error("Await structured release");return result;
      });
      const evaluated=await rust.evaluate(candidate.document.elements,buildEvaluationOptions({compiledDocument:candidate,evaluationLimitIndex:undefined}));
      expect(evaluated.errors).toEqual([]);expect(evaluated.geometryValueErrors??[]).toEqual([]);
      expect(evaluated.computedGeometry.filter(row=>row.name==="Out")).toHaveLength(row.scope==="module"?2:1);
      await undo();expect(doc.getText()).toBe(raw);await redo();expect(doc.getText()).toBe(expected);
    });
  },20000);

  it.each(["mixed-list","drawless-knot"] as const)("#2997 S4 $0 on both saved Module occurrences",async mode=>{
    const folder=realpathSync(await mkdtemp(join(tmpdir(),"nui-2997-s4-mod-")));
    const root=join(folder,"root.nui"),library=join(folder,"lib.nui");
    const head=["nui 1",'import "./lib.nui" as lib',"instance Other=lib::Guide()","module Draft() {","namespace Box {",
      "point P=coordinate(x:0,y:0)","point PA=coordinate(x:1,y:0)","point Q=coordinate(x:20,y:0)","point R=coordinate(x:10,y:10)","point RA=coordinate(x:11,y:10)",
      "const Old:point=coordinate(x:10,y:10)"];
    const formula=mode==="mixed-list"?"polyline(points: [P, Old, Q],closed:false)":
      "bezier(start: P,end: Q,startAngle:45,startLength:4,endAngle:-45,endLength:4,intermediates:[knot(point: Old,angle:0,incoming:3,outgoing:3)])";
    const raw=[...head,"const Result:path="+formula,"path Out=from(source:Result)","}","}","example {","instance One=Draft()","instance Two=Draft()","}"].join("\n");
    const input=mode==="mixed-list"?"[P, Old, Q]":"Old";
    try{
      await writeFile(root,raw);await writeFile(library,"nui 1\nexport module Guide() {\npoint X=coordinate(x:90,y:90)\n}\n");
      await setupNative(raw,mode==="mixed-list"?"pure:points":"pure:point",input,async({runAndWaitForPickStart,proof,doc,host,rust,patches,emit,undo,redo})=>{
        const graph=await runAndWaitForPickStart().then(req=>{
          if(!req?.graphSnapshot)throw Error("Missing saved structured immutable receipt");
          return req.graphSnapshot;
        });
        if(mode==="mixed-list"){
          expect(graph.result.retainedImmutableReferences).toEqual([{base:"Old"}]);
          expect(graph.session.draft.draftReferences).toEqual([{base:"P"},{base:"Old"},{base:"Q"}]);
        }else{
          expect(graph.session.draft.draftReferences).toEqual([]);
          expect(graph.result.retainedImmutableReferences).toBeUndefined();
        }
        const references=mode==="mixed-list"?[{base:"PA"},{base:"Old"},{base:"Q"}]:[{base:"RA"}];
        await emit(graph.result);await emit({...graph.result,status:"confirmed",resultKind:"geometry",references});
        const replacement=mode==="mixed-list"?"[PA, Old, Q]":"RA",expected=raw.slice(0,proof.from)+replacement+raw.slice(proof.to);
        await vi.waitFor(()=>expect(patches).toEqual([{...proof,text:replacement}]));
        const candidate=await vi.waitFor(async()=>{
          const result=(await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument))?.compiled;
          if(!result||!isLastGoodDslDocument(result)||result.spans.sourceMap.source!==expected)throw Error("Await committed structured graph");return result;
        });
        const result=await rust.evaluate(candidate.document.elements,buildEvaluationOptions({compiledDocument:candidate,evaluationLimitIndex:undefined}));
        expect(result.errors).toEqual([]);expect(result.geometryValueErrors??[]).toEqual([]);
        expect(result.computedGeometry.filter(row=>row.name==="Out")).toHaveLength(2);
        await undo();expect(doc.getText()).toBe(raw);await redo();expect(doc.getText()).toBe(expected);
      },root);
    }finally{await rm(folder,{recursive:true,force:true});}
  },20000);

  it.each(["root","module"] as const)("#2997 S4 named point collection can be replaced as a whole (%s)",async scope=>{
    const body=["point P=coordinate(x:0,y:0)","point Q=coordinate(x:20,y:0)","point R=coordinate(x:20,y:10)",
      "const Old:point[]=[P,Q,R]","const Result:path=polyline(points: Old,closed:false)","path Out=from(source:Result)"];
    const raw=["nui 1",...(scope==="module"?["module M() {","namespace Box {",...body,"}","}","example {","instance One=M()","instance Two=M()","}"]:body)].join("\n");
    await setupNative(raw,"pure:points","Old",async({runAndWaitForPickStart,proof,doc,host,rust,patches,emit,undo,redo})=>{
      const graph=await runAndWaitForPickStart().then(req=>{
        if(!req?.graphSnapshot)throw Error("Missing exact collection proof");
        return req.graphSnapshot;
      });
      expect(graph.session.draft.draftReferences).toEqual([]);
      const refs=[{base:"P"},{base:"Q"},{base:"R"}];
      for(const ref of refs)expect(graph.result.candidateReferences).toContainEqual(ref);
      await emit(graph.result);await emit({...graph.result,status:"confirmed",resultKind:"geometry",references:refs});
      const replacement="[P, Q, R]",expected=raw.slice(0,proof.from)+replacement+raw.slice(proof.to);
      await vi.waitFor(()=>expect(patches).toEqual([{...proof,text:replacement}]));
      const candidate=await vi.waitFor(async()=>{
        const result=(await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument))?.compiled;
        if(!result||!isLastGoodDslDocument(result)||result.spans.sourceMap.source!==expected)throw Error("Await completed named collection");
        return result;
      });
      const result=await rust.evaluate(candidate.document.elements,buildEvaluationOptions({compiledDocument:candidate,evaluationLimitIndex:undefined}));
      expect(result.errors).toEqual([]);expect(result.geometryValueErrors??[]).toEqual([]);
      expect(result.computedGeometry.filter(row=>row.name==="Out")).toHaveLength(scope==="module"?2:1);
      await undo();expect(doc.getText()).toBe(raw);await redo();expect(doc.getText()).toBe(expected);
    });
  },20000);

  it.each([
    {key:"points",formula:"polyline(points: [P, <?>, <?>],closed:false)",fill:"Q"},
    {key:"intermediates",formula:"bezier(start: P,end: Q,startAngle:45,startLength:4,endAngle:-45,endLength:4,intermediates:[knot(point: <?>,angle:0,incoming:3,outgoing:3),knot(point: <?>,angle:0,incoming:3,outgoing:3)])",fill:"R"}
  ])("#2997 S4 two structured holes $key keep other members and their ordinals",async row=>{
    const raw=["nui 1","point P=coordinate(x:0,y:0)","point Q=coordinate(x:20,y:0)","point R=coordinate(x:10,y:8)",
      "const Result:path="+row.formula,"path Out=from(source:Result)"].join("\n");
    await setupNative(raw,"concrete-edge","<?>",async({runAndWaitForPickStart,proof,doc,host,patches,emit,undo,redo})=>{
      const native=doc as unknown as vscode.TextDocument;
      const before=await host.unassignedReferencePickSemanticSnapshotFor(native,proof.from);
      expect(before?.compiled.unassignedReferenceDraft?.excludedStatementIds.size).toBe(2);
      const graph=await runAndWaitForPickStart().then(req=>{
        if(!req?.graphSnapshot)throw Error("Missing exact structured member");
        expect(req.targetProof?.range).toEqual(proof);return req.graphSnapshot;
      });
      await emit(graph.result);await emit({...graph.result,status:"confirmed",resultKind:"geometry",references:[{base:row.fill}]});
      const expected=raw.slice(0,proof.from)+row.fill+raw.slice(proof.to);
      await vi.waitFor(()=>expect(patches).toEqual([{...proof,text:row.fill}]));
      const remaining=await vi.waitFor(async()=>{
        const result=await host.unassignedReferencePickSemanticSnapshotFor(native,expected.indexOf("<?>"));
        if(!result||result.sourceText!==expected)throw Error("Missing exact other marker");return result;
      });
      expect(remaining.compiled.unassignedReferenceDraft?.excludedStatementIds).toEqual(before?.compiled.unassignedReferenceDraft?.excludedStatementIds);
      expect([...remaining.compiled.graphUnassignedReferenceTargets?.values()??[]].flat().map(slot=>slot.structuredSlot?.index)).toEqual([row.key==="points"?2:1]);
      await undo();expect(doc.getText()).toBe(raw);await redo();expect(doc.getText()).toBe(expected);
    });
  },20000);

  it.each([
    {key:"points",formula:"polyline(points: [P, ::Old, <?>],closed:false)",ordinal:2},
    {key:"intermediates",formula:"bezier(start: P,end: Q,startAngle:45,startLength:4,endAngle:-45,endLength:4,intermediates:[knot(point: ::Old,angle:0,incoming:3,outgoing:3),knot(point: <?>,angle:0,incoming:3,outgoing:3)])",ordinal:1}
  ])("#2997 S4 occupied immutable structured sibling $key uses exact ordinal",async row=>{
    const raw=["nui 1","point P=coordinate(x:0,y:0)","point Q=coordinate(x:20,y:0)","point R=coordinate(x:10,y:8)",
      "const Old:point=coordinate(x:5,y:5)","const Result:path="+row.formula,"path Out=from(source:Result)"].join("\n");
    await setupNative(raw,"concrete-edge","::Old",async({runAndWaitForPickStart,proof,doc,host,patches,emit,undo,redo})=>{
      const native=doc as unknown as vscode.TextDocument;
      const before=await host.unassignedReferencePickSemanticSnapshotFor(native,proof.from);
      expect(before?.compiled.unassignedReferenceDraft?.excludedStatementIds.size).toBe(2);
      const graph=await runAndWaitForPickStart().then(req=>{
        if(!req?.graphSnapshot)throw Error("Missing exact occupied structured member");
        expect(req.targetProof?.range).toEqual(proof);return req.graphSnapshot;
      });
      expect(graph.session.draft.draftReferences).toEqual([]);
      expect(graph.result.candidateReferences).toContainEqual({base:"R"});
      await emit(graph.result);await emit({...graph.result,status:"confirmed",resultKind:"geometry",references:[{base:"R"}]});
      const expected=raw.slice(0,proof.from)+"R"+raw.slice(proof.to);
      await vi.waitFor(()=>expect(patches).toEqual([{...proof,text:"R"}]));
      const remaining=await vi.waitFor(async()=>{
        const result=await host.unassignedReferencePickSemanticSnapshotFor(native,expected.indexOf("<?>"));
        if(!result||result.sourceText!==expected)throw Error("Missing exact other marker");return result;
      });
      expect(remaining.compiled.unassignedReferenceDraft?.excludedStatementIds).toEqual(before?.compiled.unassignedReferenceDraft?.excludedStatementIds);
      expect([...remaining.compiled.graphUnassignedReferenceTargets?.values()??[]].flat().map(slot=>slot.structuredSlot?.index)).toEqual([row.ordinal]);
      await undo();expect(doc.getText()).toBe(raw);await redo();expect(doc.getText()).toBe(expected);
    });
  },20000);

  it("#2997 S4 multiline whole pure list keeps comments and member order",async()=>{
    const old="[\n  Edge, // first traced edge\n  Cross, // second traced edge\n]";
    const raw=["nui 1","point P=coordinate(x:0,y:0)","point Q=coordinate(x:20,y:0)","point R=coordinate(x:20,y:10)",
      "line Edge=segment(start:P,end:Q)","line EdgeA=segment(start:P,end:Q)","line Cross=segment(start:Q,end:R)","line CrossA=segment(start:Q,end:R)",
      "const Result:path=join(paths: "+old+",closed:false)","path Out=from(source:Result)"].join("\n");
    await setupNative(raw,"pure:paths",old,async({runAndWaitForPickStart,proof,doc,host,patches,emit,undo,redo,rust})=>{
      const graph=await runAndWaitForPickStart().then(req=>{
        if(!req?.graphSnapshot)throw Error("Missing exact multiline pure list");
        expect(req.targetProof?.range).toEqual(proof);return req.graphSnapshot;
      });
      expect(graph.session.draft.draftReferences).toEqual([{base:"Edge"},{base:"Cross"}]);
      await emit(graph.result);await emit({...graph.result,status:"confirmed",resultKind:"geometry",references:[{base:"EdgeA"},{base:"CrossA"}]});
      const replacement=old.replace("Edge,","EdgeA,").replace("Cross,","CrossA,"),expected=raw.slice(0,proof.from)+replacement+raw.slice(proof.to);
      await vi.waitFor(()=>expect(patches).toEqual([{...proof,text:replacement}]));
      const result=await vi.waitFor(async()=>{
        const compiled=(await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument))?.compiled;
        if(!compiled||!isLastGoodDslDocument(compiled)||compiled.spans.sourceMap.source!==expected)throw Error("Await multiline edit");
        return compiled;
      });
      const evaluation=await rust.evaluate(result.document.elements,buildEvaluationOptions({compiledDocument:result,evaluationLimitIndex:undefined}));
      expect(evaluation.errors).toEqual([]);expect(evaluation.computedGeometryValues?.length).toBeGreaterThan(0);
      await undo();expect(doc.getText()).toBe(raw);await redo();expect(doc.getText()).toBe(expected);
    });
  },20000);

  it.each([
    {scope:"root",old:"[P, Q, P]",remove:2,replacement:"[P, Q]",oracle:"[P, Q]"},
    {scope:"root",old:"[P, Q, ::P]",remove:0,replacement:"[Q, ::P]",oracle:"[Q, P]"},
    {scope:"root",old:"[P, Q, ::P]",remove:2,replacement:"[P, Q]",oracle:"[P, Q]"},
    {scope:"example",old:"[P, Q, P]",remove:0,replacement:"[Q, P]",oracle:"[Q, P]"},
    {scope:"module",old:"[P, Q, P]",remove:2,replacement:"[P, Q]",oracle:"[P, Q]"},
  ])("#3005 registered duplicate whole-list row $scope $old remove $remove",async({scope,old,remove,replacement,oracle})=>{
    const raw=scopedPureFixture(["point P=coordinate(x:0,y:0)","point Q=coordinate(x:10,y:5)",
      "const Expected:path=polyline(points: "+oracle+",closed:false)",
      "const Result:path=polyline(points: "+old+",closed:false)","path Out=from(source:Result)"],scope);
    await setupNative(raw,"pure:points",old,async({runAndWaitForPickStart,proof,doc,host,rust,patches,emit,undo,redo})=>{
      const original=(await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument))?.compiled;
      if(!original||!isLastGoodDslDocument(original))throw Error("Expected valid duplicate-list program");
      const native=await rust.evaluate(original.document.elements,buildEvaluationOptions({compiledDocument:original,evaluationLimitIndex:undefined}));
      expect(native.errors).toEqual([]);expect(native.geometryValueErrors??[]).toEqual([]);
      const req=await runAndWaitForPickStart(),graph=req.graphSnapshot;
      if(!graph)throw Error("No registered duplicate occurrence Pick");
      expect(req.targetProof?.range).toEqual(proof);
      const session={...graph.session,request:req};
      expect(session.orderedOccurrences?.min).toBe(2);
      const rows=session.draft.occurrenceDraft.rows;
      expect(rows.map(row=>row.sourceOrdinal)).toEqual([0,1,2]);
      expect(new Set(rows.map(row=>row.rowKey)).size).toBe(3);
      expect(rows[0]?.reference).toEqual(rows[2]?.reference);
      const candidate=session.candidates.find(entry=>entry.options.some(option=>JSON.stringify(option.reference)===JSON.stringify(rows[0]?.reference)))!;
      const option=candidate.options.find(option=>JSON.stringify(option.reference)===JSON.stringify(rows[0]?.reference))!;
      const clicked=selectVscodeReferencePickCanvasDraft(session,referencePickHoverForCanvasOption(candidate,option));
      expect(clicked.draft.occurrenceDraft.rows).toEqual(rows);
      const reordered=moveVscodeReferencePickCanvasDraft(clicked,rows[2]!.rowKey,0);
      expect(reordered.draft.occurrenceDraft.rows.map(row=>row.sourceOrdinal)).toEqual([2,0,1]);
      const selected=removeVscodeReferencePickCanvasDraft(clicked,rows[remove]!.rowKey);
      const confirmation=confirmVscodeReferencePickCanvasSession(selected).result;
      if(!confirmation||confirmation.resultKind!=="geometry")throw Error("Missing exact occurrence confirmation");
      expect(confirmation.occurrences?.map(row=>row.sourceOrdinal)).toEqual([0,1,2].filter(ordinal=>ordinal!==remove));
      await emit(graph.result);await emit(confirmation);
      const expected=raw.slice(0,proof.from)+replacement+raw.slice(proof.to);
      await vi.waitFor(()=>expect(patches).toEqual([{...proof,text:replacement}]));
      expect(doc.getText()).toBe(expected);
      const compiled=await vi.waitFor(async()=>{
        const result=(await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument))?.compiled;
        if(!result||!isLastGoodDslDocument(result)||result.spans.sourceMap.source!==expected)throw Error("Await completed occurrence edit");return result;
      });
      const options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined});
      const rustResult=await rust.evaluate(compiled.document.elements,options);
      const tsResult=evaluationResultToPayload(evaluateElementsReference(compiled.document.elements,options));
      const id=(name:string)=>compiled.statementMap.statementIdByStatementIndex?.get(compiled.statements.findIndex(s=>s.kind==="typedDeclaration"&&s.name===name));
      for(const value of [rustResult,tsResult]){
        expect(value.errors).toEqual([]);expect(value.geometryValueErrors??[]).toEqual([]);
        const actual=value.computedGeometryValues?.filter(row=>row.occurrence.sourceStatementId===id("Result"))??[];
        const expectedRows=value.computedGeometryValues?.filter(row=>row.occurrence.sourceStatementId===id("Expected"))??[];
        expect(actual).toHaveLength(scope==="module"?2:1);expect(expectedRows).toHaveLength(actual.length);
        for(const result of actual)expect(result.value).toEqual(expectedRows.find(row=>JSON.stringify(row.occurrence.instancePath)===JSON.stringify(result.occurrence.instancePath))?.value);
      }
      await undo();expect(doc.getText()).toBe(raw);await redo();expect(doc.getText()).toBe(expected);
    },undefined,{nativeTransition:true});
  },60000);

  it.each(["cancel","unchanged","legacy","forged","new-duplicate","wrong-ordinal","too-few","too-few-closed","too-few-dynamic","too-few-grouped","explicit-edit","reorder"] as const)(
    "#3005 registered drawing duplicate row %s",async(mode)=>{
      const old="[P, Q, ::P, R]",closed=mode==="too-few-closed"||mode==="too-few-dynamic"||mode==="too-few-grouped";
      const raw=["nui 1","point P=coordinate(x:0,y:0)","point Q=coordinate(x:10,y:5)","point R=coordinate(x:20,y:10)",
        ...(mode==="too-few-dynamic"?["const C:boolean=true"]:[]),"line Result=polyline(points: "+old+",closed:"+(mode==="too-few-dynamic"?"C":mode==="too-few-grouped"?"(true)":closed)+")"].join("\n");
      await setupNative(raw,"pure:points",old,async({runAndWaitForPickStart,proof,doc,patches,emit,undo,redo,pickListenerCount,waitForPickRetirement})=>{
        const idle=pickListenerCount(),req=await runAndWaitForPickStart(),graph=req.graphSnapshot;
        if(!graph)throw Error("Missing drawing duplicate Pick");
        const session={...graph.session,request:req},rows=session.draft.occurrenceDraft.rows;
        expect(session.orderedOccurrences?.min).toBe(closed?3:2);expect(rows.map(row=>row.sourceOrdinal)).toEqual([0,1,2,3]);
        const moved=moveVscodeReferencePickCanvasDraft(moveVscodeReferencePickCanvasDraft(session,rows[2]!.rowKey,0),rows[0]!.rowKey,2);
        const confirmation=confirmVscodeReferencePickCanvasSession(mode==="reorder"?moved:session).result;
        if(!confirmation||confirmation.resultKind!=="geometry"||!confirmation.occurrences)throw Error("Missing ordered confirmation");
        const retired=waitForPickRetirement(idle);
        await emit(graph.result);
        if(mode==="cancel")await emit(cancelVscodeReferencePickCanvasSession(moved).result);
        else if(mode==="legacy"){await emit({...confirmation,occurrences:undefined});}
        else if(mode==="forged")await emit({...confirmation,occurrences:[confirmation.occurrences[0],confirmation.occurrences[1],confirmation.occurrences[0],confirmation.occurrences[3]]});
        else if(mode==="new-duplicate")await emit({...confirmation,occurrences:confirmation.occurrences.map((row,index)=>index===2?{...row,sourceOrdinal:null}:row)});
        else if(mode==="wrong-ordinal")await emit({...confirmation,occurrences:confirmation.occurrences.map((row,index)=>index===0?{...row,sourceOrdinal:1}:row)});
        else if(mode==="explicit-edit"){
          const count=mocks.showInformationMessage.mock.calls.length;
          mocks.showInformationMessage.mockResolvedValue("Replace selection");
          await emit({...graph.result,status:"explicit-edit",reference:rows[0]!.reference});
          expect(mocks.showInformationMessage.mock.calls).toHaveLength(count);
        }
        else if(mode==="too-few"||mode==="too-few-closed"||mode==="too-few-dynamic"||mode==="too-few-grouped"){
          const keep=closed?2:1;
          expect(session.orderedOccurrences?.min).toBe(closed?3:2);
          let invalid=session;for(const row of rows.slice(keep))invalid=removeVscodeReferencePickCanvasDraft(invalid,row.rowKey);
          expect(confirmVscodeReferencePickCanvasSession(invalid).result).toBeNull();
          await emit({...confirmation,references:confirmation.references.slice(0,keep),occurrences:confirmation.occurrences.slice(0,keep)});
        }
        else await emit(confirmation);
        await retired;
        if(mode==="reorder"){
          const replacement="[::P, Q, P, R]",expected=raw.slice(0,proof.from)+replacement+raw.slice(proof.to);
          expect(patches).toEqual([{...proof,text:replacement}]);expect(doc.getText()).toBe(expected);
          await undo();expect(doc.getText()).toBe(raw);await redo();expect(doc.getText()).toBe(expected);
        }else{expect(patches).toEqual([]);expect(doc.getText()).toBe(raw);}
      },undefined,{nativeTransition:true});
    },60000);

  it.each(["paths","sources"] as const)("#3005 registered whole path list $key",async key=>{
    const old="[Edge, Cross, Return, ::Edge]",replacement="[Edge, Cross, Return]";
    const formula=key==="paths"?`join(paths: ${old},closed:false)`:`offset(sources: ${old},distance:1,side:@left,closed:false)`;
    const raw=["nui 1","point P=coordinate(x:0,y:0)","point Q=coordinate(x:20,y:0)","point R=coordinate(x:10,y:20)",
      "line Edge=segment(start:P,end:Q)","line Cross=segment(start:Q,end:R)","line Return=segment(start:R,end:P)",
      "const Expected:path="+formula.replace(old,replacement),"const Result:path="+formula,"path Out=from(source:Result)"].join("\n");
    await setupNative(raw,"pure:"+key,old,async({runAndWaitForPickStart,proof,doc,host,rust,patches,emit,undo,redo})=>{
      const original=(await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument))?.compiled;
      if(!original||!isLastGoodDslDocument(original))throw Error("Expected valid duplicate path program");
      const initial=await rust.evaluate(original.document.elements,buildEvaluationOptions({compiledDocument:original,evaluationLimitIndex:undefined}));
      expect(initial.errors).toEqual([]);expect(initial.geometryValueErrors??[]).toEqual([]);
      const req=await runAndWaitForPickStart(),graph=req.graphSnapshot;
      if(!graph)throw Error("Missing whole path list");
      const session={...graph.session,request:req},rows=session.draft.occurrenceDraft.rows;
      expect(session.orderedOccurrences?.min).toBe(1);expect(rows.map(row=>row.sourceOrdinal)).toEqual([0,1,2,3]);
      expect(rows[0]?.reference).toEqual(rows[3]?.reference);
      const result=confirmVscodeReferencePickCanvasSession(removeVscodeReferencePickCanvasDraft(session,rows[3]!.rowKey)).result;
      if(!result)throw Error("Missing path-list confirmation");
      await emit(graph.result);await emit(result);
      await vi.waitFor(()=>expect(patches).toEqual([{...proof,text:replacement}]));
      const expected=raw.slice(0,proof.from)+replacement+raw.slice(proof.to);
      const compiled=await vi.waitFor(async()=>{
        const current=(await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument))?.compiled;
        if(!current||!isLastGoodDslDocument(current)||current.spans.sourceMap.source!==expected)throw Error("Await exact edited path list");return current;
      });
      const options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined});
      const id=(name:string)=>compiled.statementMap.statementIdByStatementIndex?.get(compiled.statements.findIndex(s=>s.kind==="typedDeclaration"&&s.name===name));
      const values=[await rust.evaluate(compiled.document.elements,options),evaluationResultToPayload(evaluateElementsReference(compiled.document.elements,options))];
      for(const value of values){
        expect(value.errors).toEqual([]);expect(value.geometryValueErrors??[]).toEqual([]);
        const actual=value.computedGeometryValues?.find(row=>row.occurrence.sourceStatementId===id("Result"));
        const oracle=value.computedGeometryValues?.find(row=>row.occurrence.sourceStatementId===id("Expected"));
        expect(actual).toBeTruthy();expect(oracle).toBeTruthy();expect(actual?.value).toEqual(oracle?.value);
      }
      await undo();expect(doc.getText()).toBe(raw);await redo();expect(doc.getText()).toBe(expected);
    },undefined,{nativeTransition:true});
  },60000);

  it.each(["commit","stale"] as const)("#3005 registered saved-Module duplicate row %s",async mode=>{
    const folder=realpathSync(await mkdtemp(join(tmpdir(),"nui-3005-saved-")));
    const root=join(folder,"root.nui"),lib=join(folder,"lib.nui");
    const saved="nui 1\nexport module Guide(dy:number) {\npoint Tip=coordinate(x:0,y:dy)\nexport {Tip}\n}\n";
    const old="[Guide.Tip, Q, Guide.Tip]",replacement="[Q, Guide.Tip]";
    const raw=["nui 1",'import "./lib.nui" as lib',"instance Guide=lib::Guide(dy:0)","point Q=coordinate(x:10,y:5)",
      "const Result:path=polyline(points: "+old+",closed:false)","path Out=from(source:Result)"].join("\n");
    try{
      await writeFile(root,raw);await writeFile(lib,saved);
      await setupNative(raw,"pure:points",old,async({runAndWaitForPickStart,proof,doc,patches,emit,undo,redo,pickListenerCount,waitForPickRetirement})=>{
        const idle=pickListenerCount(),req=await runAndWaitForPickStart(),graph=req.graphSnapshot;
        if(!graph)throw Error("Missing saved Module duplicate list");
        const session={...graph.session,request:req},rows=session.draft.occurrenceDraft.rows;
        expect(session.orderedOccurrences?.min).toBe(2);expect(rows.map(row=>row.sourceOrdinal)).toEqual([0,1,2]);expect(rows[0]?.reference).toEqual(rows[2]?.reference);
        const result=confirmVscodeReferencePickCanvasSession(removeVscodeReferencePickCanvasDraft(session,rows[0]!.rowKey)).result;
        if(!result)throw Error("Missing saved list confirmation");
        const retired=waitForPickRetirement(idle);
        await emit(graph.result);
        if(mode==="stale")await writeFile(lib,saved.replace("x:0","x:2"));
        await emit(result);await retired;
        if(mode==="stale"){expect(patches).toEqual([]);expect(doc.getText()).toBe(raw);return;}
        const expected=raw.slice(0,proof.from)+replacement+raw.slice(proof.to);
        expect(patches).toEqual([{...proof,text:replacement}]);expect(doc.getText()).toBe(expected);
        await undo();expect(doc.getText()).toBe(raw);await redo();expect(doc.getText()).toBe(expected);
      },root,{nativeTransition:true});
    }finally{await rm(folder,{recursive:true,force:true});}
  },60000);

  it.each([
    {old:"[Old, Q, Old]",replacement:"[Q, Old]"},
    {old:"[Old, Q, ::Old]",replacement:"[Q, ::Old]"}
  ])("#3005 registered retained const duplicate $old",async({old,replacement})=>{
    const raw=["nui 1","const Old:point=coordinate(x:0,y:0)","point Q=coordinate(x:10,y:5)",
      "const Result:path=polyline(points: "+old+",closed:false)","path Out=from(source:Result)"].join("\n");
    await setupNative(raw,"pure:points",old,async({runAndWaitForPickStart,proof,doc,patches,emit,undo,redo})=>{
      const req=await runAndWaitForPickStart(),graph=req.graphSnapshot;
      if(!graph)throw Error("Missing retained duplicate list");
      const session={...graph.session,request:req},rows=session.draft.occurrenceDraft.rows;
      expect(session.orderedOccurrences?.min).toBe(2);expect(rows.map(row=>row.sourceOrdinal)).toEqual([0,1,2]);expect(rows[0]?.reference).toEqual(rows[2]?.reference);
      expect(session.candidates.flatMap(candidate=>candidate.options.map(option=>option.reference))).not.toContainEqual(rows[0]?.reference);
      const result=confirmVscodeReferencePickCanvasSession(removeVscodeReferencePickCanvasDraft(session,rows[0]!.rowKey)).result;
      if(!result)throw Error("Missing retained row confirmation");
      await emit(graph.result);await emit(result);
      await vi.waitFor(()=>expect(patches).toEqual([{...proof,text:replacement}]));
      const expected=raw.slice(0,proof.from)+replacement+raw.slice(proof.to);
      expect(doc.getText()).toBe(expected);await undo();expect(doc.getText()).toBe(raw);await redo();expect(doc.getText()).toBe(expected);
    },undefined,{nativeTransition:true});
  },60000);

  it.each(["出発","折り返し","帰着","first slash","line end","block before"])("#3136 registered pure polyline comment caret %s opens the same ordered array",async marker=>{
    const old="[\n    P, "+(marker==="block before"?"/* before */ ":"")+"// 出発\n    Q, // 折り返し\n    ::P, // 帰着\n  ]";
    const replacement="[\n    ::P, // 帰着\n    Q, // 折り返し\n    P, // 出発\n  ]";
    const raw=["nui 1","point P = coordinate(x: 0, y: 0)","point Q = coordinate(x: 10, y: 5)","const Result: path = polyline(","  points: "+old+",","  closed: false",")","path Out = from(source: Result)"].join("\n");
    const offset=marker==="first slash"?raw.indexOf("// 出発"):marker==="line end"?raw.indexOf("\n",raw.indexOf("帰着")):marker==="block before"?raw.indexOf("出発"):raw.indexOf(marker);
    await setupNative(raw,"pure:points",old,async({runAndWaitForPickStart,proof,doc,patches,emit,undo,redo,pickListenerCount,waitForPickRetirement})=>{
      const idle=pickListenerCount(),req=await runAndWaitForPickStart();expect(req.mode).toBe("target-bound");expect(req.targetProof?.range).toEqual(proof);const graph=req.graphSnapshot;if(!graph)throw Error("Missing #3136 exact array Pick");
      const session={...graph.session,request:req},rows=session.draft.occurrenceDraft.rows;
      expect(session.orderedOccurrences?.min).toBe(2);expect(rows.map(row=>row.sourceOrdinal)).toEqual([0,1,2]);expect(new Set(rows.map(row=>row.rowKey)).size).toBe(3);expect(rows[0]?.reference).toEqual(rows[2]?.reference);
      if(marker!=="出発"){const retired=waitForPickRetirement(idle);await emit(graph.result);await emit({...graph.result,status:"canceled"});await retired;expect(patches).toEqual([]);expect(doc.getText()).toBe(raw);return;}
      const moved=moveVscodeReferencePickCanvasDraft(moveVscodeReferencePickCanvasDraft(session,rows[2]!.rowKey,0),rows[0]!.rowKey,2),result=confirmVscodeReferencePickCanvasSession(moved).result;
      if(!result)throw Error("Missing occurrence confirmation");await emit(graph.result);await emit(result);
      await vi.waitFor(()=>expect(patches).toEqual([{...proof,text:replacement}]));const expected=raw.slice(0,proof.from)+replacement+raw.slice(proof.to);expect(doc.getText()).toBe(expected);await undo();expect(doc.getText()).toBe(raw);await redo();expect(doc.getText()).toBe(expected);
    },undefined,{nativeTransition:true,caretOffset:offset});
  },60000);

  it.each(["drawable","paths","sources","stale"] as const)("#3136 registered ordered construction comment scope %s",async mode=>{
    const points=mode==="drawable"||mode==="stale",key=points?"points":mode;
    const old=points?"[\n P, // one\n Q, // two\n ::P, // three\n]":"[\n Edge, // one\n Cross, // two\n Return, // three\n ::Edge, // repeat\n]";
    const call=points?`polyline(points: ${old},closed:false)`:mode==="paths"?`join(paths: ${old},closed:false)`:`offset(sources: ${old},distance:1,side:@left,closed:false)`;
    const raw=["nui 1","point P=coordinate(x:0,y:0)","point Q=coordinate(x:20,y:0)","point R=coordinate(x:10,y:20)","line Edge=segment(start:P,end:Q)","line Cross=segment(start:Q,end:R)","line Return=segment(start:R,end:P)",`${mode==="drawable"?"line Result":"const Result:path"}=${call}`,"path Out=from(source:Result)"].join("\n");
    await setupNative(raw,"pure:"+key,old,async({runAndWaitForPickStart,proof,doc,patches,emit,pickListenerCount,waitForPickRetirement})=>{
      const idle=pickListenerCount(),req=await runAndWaitForPickStart();expect(req.mode).toBe("target-bound");expect(req.targetProof?.range).toEqual(proof);const graph=req.graphSnapshot;if(!graph)throw Error("Missing exact #3136 ordered construction Pick");
      const session={...graph.session,request:req},rows=session.draft.occurrenceDraft.rows;expect(session.orderedOccurrences?.min).toBe(points?2:1);expect(rows.map(row=>row.sourceOrdinal)).toEqual(points?[0,1,2]:[0,1,2,3]);expect(rows[0]?.reference).toEqual(rows.at(-1)?.reference);
      const retired=waitForPickRetirement(idle);await emit(graph.result);
      if(mode==="stale"){const result=confirmVscodeReferencePickCanvasSession(removeVscodeReferencePickCanvasDraft(session,rows[2]!.rowKey)).result;if(!result)throw Error("Missing stale proof");doc.setSourceText(raw+"\n// source changed");doc.version++;emitDocumentChange(doc);await emit(result);await retired;expect(doc.getText()).toBe(raw+"\n// source changed");}
      else{await emit({...graph.result,status:"canceled"});await retired;expect(doc.getText()).toBe(raw);}
      expect(patches).toEqual([]);
    },undefined,{nativeTransition:true,caretOffset:raw.indexOf("// two")+3});
  },60000);

  it("#3136 registered array-adjacent outside comment never creates an ordered edit",async()=>{
    const old="[\n P, // one\n Q, // two\n]";const raw=["nui 1","point P=coordinate(x:0,y:0)","point Q=coordinate(x:10,y:5)","const Result:path=polyline(points: "+old+", // outside", "closed:false)","path Out=from(source:Result)"].join("\n");
    await setupNative(raw,"pure:points",old,async({run,replies,patches,doc})=>{
      await run();expect(replies().filter(reply=>reply.type==="referencePickStartRequest"&&reply.mode==="target-bound")).toEqual([]);expect(patches).toEqual([]);expect(doc.getText()).toBe(raw);
    },undefined,{nativeTransition:true,caretOffset:raw.indexOf("outside")+2});
  },60000);

  it("#3005 registered multiline comments follow exact moved occurrence",async()=>{
    const old="[\n  P, // first P\n  Q, // middle Q\n  ::P, // last P\n  R, // final R\n]";
    const replacement="[\n  ::P, // last P\n  Q, // middle Q\n  P, // first P\n  R, // final R\n]";
    const raw=["nui 1","point P=coordinate(x:0,y:0)","point Q=coordinate(x:10,y:5)","point R=coordinate(x:20,y:10)",
      "const Result:path=polyline(points: "+old+",closed:false)","path Out=from(source:Result)"].join("\n");
    await setupNative(raw,"pure:points",old,async({runAndWaitForPickStart,proof,doc,patches,emit,undo,redo})=>{
      const req=await runAndWaitForPickStart(),graph=req.graphSnapshot;
      if(!graph)throw Error("Missing multiline duplicate list");
      const session={...graph.session,request:req},rows=session.draft.occurrenceDraft.rows;
      const moved=moveVscodeReferencePickCanvasDraft(moveVscodeReferencePickCanvasDraft(session,rows[2]!.rowKey,0),rows[0]!.rowKey,2);
      const result=confirmVscodeReferencePickCanvasSession(moved).result;
      if(!result)throw Error("Missing multiline confirmation");
      await emit(graph.result);await emit(result);
      await vi.waitFor(()=>expect(patches).toEqual([{...proof,text:replacement}]));
      const expected=raw.slice(0,proof.from)+replacement+raw.slice(proof.to);
      expect(doc.getText()).toBe(expected);await undo();expect(doc.getText()).toBe(raw);await redo();expect(doc.getText()).toBe(expected);
    },undefined,{nativeTransition:true});
  },60000);

  it.each(["root","example","module"].flatMap(scope=>["occupied","marker","blank"].map(mode=>({scope,mode}))))("#2997 S4/S6 pure Bézier knot $scope $mode",async({scope,mode})=>{
    const base=["nui 1","point P=coordinate(x:0,y:0)","point Q=coordinate(x:20,y:0)","point R=coordinate(x:10,y:10)","point RA=coordinate(x:10,y:10)"];
    const formula="bezier(start: P,end: Q,startAngle:45,startLength:4,endAngle:-45,endLength:4,intermediates:[knot(point: R,angle:0,incoming:3,outgoing:3)])";
    const input=mode==="occupied"?"R":mode==="marker"?"<?>":"";
    const raw=scopedPureFixture([...base.slice(1),"const Expected:path="+formula,"const Result:path="+formula.replace("point: R","point: "+input),"path Out=from(source:Result)"],scope);
    await setupNative(raw,"pure:point",input,async({runAndWaitForPickStart,proof,doc,host,rust,patches,emit,undo,redo,pickListenerCount,waitForPickRetirement})=>{
      const idle=pickListenerCount(),req=await runAndWaitForPickStart();
      if(!req.graphSnapshot)throw Error("No exact pure knot Pick");
      expect(req.targetProof?.range).toEqual(proof);const graph=req.graphSnapshot;
      expect(graph.result.candidateReferences).toContainEqual({base:"RA"});
      const wire=vi.spyOn(mocks.actualNativeRustProcess!,"requestWithWireReceipt"),retired=waitForPickRetirement(idle);
      try{await emit(graph.result);await emit({...graph.result,status:"confirmed",resultKind:"geometry",references:[{base:"RA"}]});await retired;
        expect(wire).toHaveBeenCalledTimes(0);
      }finally{wire.mockRestore();}
      const expected=raw.slice(0,proof.from)+"RA"+raw.slice(proof.to);
      await vi.waitFor(()=>expect(patches).toEqual([{...proof,text:"RA"}]));
      const candidate=await vi.waitFor(async()=>{
        const result=(await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument))?.compiled;
        if(!result||!isLastGoodDslDocument(result)||result.spans.sourceMap.source!==expected)throw Error("Await completed knot");return result;
      });
      const value=await rust.evaluate(candidate.document.elements,buildEvaluationOptions({compiledDocument:candidate,evaluationLimitIndex:undefined}));
      expect(value.errors).toEqual([]);expect(value.geometryValueErrors??[]).toEqual([]);
      const id=(name:string)=>candidate.statementMap.statementIdByStatementIndex?.get(candidate.statements.findIndex(s=>s.kind==="typedDeclaration"&&s.name===name));
      const actual=value.computedGeometryValues?.filter(row=>row.occurrence.sourceStatementId===id("Result"))??[];
      const oracle=value.computedGeometryValues?.filter(row=>row.occurrence.sourceStatementId===id("Expected"))??[];
      expect(actual).toHaveLength(scope==="module"?2:1);expect(oracle).toHaveLength(actual.length);
      for(const result of actual)expect(result.value).toEqual(oracle.find(row=>JSON.stringify(row.occurrence.instancePath)===JSON.stringify(result.occurrence.instancePath))?.value);
      await undo();expect(doc.getText()).toBe(raw);await redo();expect(doc.getText()).toBe(expected);
    },undefined,{nativeTransition:true});
  },60000);

  it("#2997 S3 occupied pure intersection commits exact immutable owner and its readers",async()=>{
    const raw=["nui 1","module M(dy:number) {","namespace Box {","line A=segment(start:(0,dy),end:(10,dy))",
      "line B=segment(start:(5,dy-5),end:(5,dy+5))","line Alt=segment(start:(7,dy-5),end:(7,dy+5))",
      "const P:point=intersection(line1: A,line2: B)","point Out=from(source:P)","line Dependent=segment(start:Out,end:(9,dy+1))",
      "}","}","example {","instance One=M(dy:0)","instance Two=M(dy:20)","}"].join("\n");
    await setupNative(raw,"occupied-line2","B",async({runAndWaitForPickStart,proof,doc,host,rust,patches,emit,undo,redo})=>{
      const graph=await runAndWaitForPickStart().then(req=>{
        if(!req?.graphSnapshot)throw Error("Missing pure occupied Pick");
        return req.graphSnapshot;
      });
      expect(graph.session.draft.draftReferences).toEqual([{base:"B"}]);
      expect(graph.result.candidateReferences).toContainEqual({base:"Alt"});
      expect(graph.result.candidateReferences).not.toContainEqual({base:"Dependent"});
      await emit(graph.result);
      await emit({...graph.result,status:"confirmed",resultKind:"geometry",references:[{base:"Alt"}]});
      const expected=raw.slice(0,proof.from)+"Alt"+raw.slice(proof.to);
      await vi.waitFor(()=>expect(patches).toEqual([{...proof,text:"Alt"}]));
      const compiled=await vi.waitFor(async()=>{
        const result=(await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument))?.compiled;
        if(!result||!isLastGoodDslDocument(result)||result.spans.sourceMap.source!==expected)throw Error("Await edited pure owner");
        return result;
      });
      const evaluation=await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
      expect(evaluation.errors).toEqual([]);
      expect(evaluation.computedGeometry.filter(row=>row.name==="Out")).toEqual(expect.arrayContaining([
        expect.objectContaining({kind:"point",x:7,y:0}),expect.objectContaining({kind:"point",x:7,y:20})]));
      await undo();expect(doc.getText()).toBe(raw);await redo();expect(doc.getText()).toBe(expected);
    });
  },20000);

  it.each(["direct","namespace"].flatMap(scope=>["line1","line2"].map(key=>({scope,key}))))(
    "#2997 S6 #2909 drawless saved path $scope $key all occurrences",async({scope,key})=>{
      const dir=realpathSync(await mkdtemp(join(tmpdir(),"nui-2997-s6-old-value-")));
      const root=join(dir,"root.nui"),library=join(dir,"lib.nui");
      const first=key==="line1";
      const body=["line H=segment(start:(0,dy),end:(10,dy))","line V=segment(start:(5,dy-5),end:(5,dy+5))",
        "line HA=segment(start:(0,dy+2),end:(10,dy+2))","line VA=segment(start:(7,dy-5),end:(7,dy+5))",
        `const Old:path=segment(start:${first?"(0,dy)":"(5,dy-5)"},end:${first?"(10,dy)":"(5,dy+5)"})`,
        `point Result=intersection(line1: ${first?"Old":"H"},line2: ${first?"V":"Old"})`];
      const raw=["nui 1",'import "./lib.nui" as lib',"module M(dy:number) {","instance External=lib::Guide()",
        ...(scope==="namespace"?["namespace One {","namespace Two {",...body,"}","}"]:body),"}",
        "example {","instance Top=M(dy:0)","instance Bottom=M(dy:20)","}"].join("\n");
      try{
        await writeFile(root,raw);await writeFile(library,"nui 1\nexport module Guide() {\npoint Marker=coordinate(x:100,y:100)\n}");
        await setupNative(raw,"pure:"+key,"Old",async({doc,host,rust,runAndWaitForPickStart,proof,patches,emit,undo,redo})=>{
          const native=doc as unknown as vscode.TextDocument;
          const oracle=async(text:string,x:number,y:number)=>{
            const compiled=await vi.waitFor(async()=>{
              const result=(await host.languageSemanticSnapshotFor(native))?.compiled;
              if(!result||!isLastGoodDslDocument(result)||result.spans.sourceMap.source!==text)throw Error("Await exact drawless path graph");return result;
            });
            const id=compiled.statementMap.statementIdByStatementIndex?.get(compiled.statements.findIndex(row=>row.kind==="typedDeclaration"&&row.name==="Old"));
            if(!id)throw Error("Missing authored immutable owner");
            const frame=await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
            expect(frame.errors).toEqual([]);expect(frame.geometryValueErrors??[]).toEqual([]);
            expect(frame.computedGeometry.filter(row=>row.name==="Old")).toEqual([]);
            const values=frame.computedGeometryValues?.filter(row=>row.occurrence.sourceStatementId===id)??[];
            expect(values).toHaveLength(2);expect(new Set(values.map(row=>JSON.stringify(row.occurrence.instancePath))).size).toBe(2);
            expect(values.every(row=>row.occurrence.instancePath.length===1)).toBe(true);
            for(const [index,dy] of [0,20].entries()){
              expect(values[index]?.value).toMatchObject({kind:"line",start:first?{x:0,y:dy}:{x:5,y:dy-5},end:first?{x:10,y:dy}:{x:5,y:dy+5}});
            }
            expect(frame.computedGeometry.filter(row=>row.name==="Result").map(row=>row.kind==="point"?[row.x,row.y]:null)).toEqual([[x,y],[x,y+20]]);
          };
          await oracle(raw,5,0);
          const graph=await runAndWaitForPickStart().then(req=>{
            if(!req?.graphSnapshot)throw Error("Missing proved drawless old path");return req.graphSnapshot;
          });
          expect(graph.session.draft.draftReferences).toEqual([]);
          expect(graph.result.candidateReferences.some(row=>row.base==="Old")).toBe(false);
          const alt=first?"HA":"VA";expect(graph.result.candidateReferences).toContainEqual({base:alt});
          await emit(graph.result);await emit({...graph.result,status:"confirmed",resultKind:"geometry",references:[{base:alt}]});
          const expected=raw.slice(0,proof.from)+alt+raw.slice(proof.to);
          await vi.waitFor(()=>expect(patches).toEqual([{...proof,text:alt}]));
          await oracle(expected,first?5:7,first?2:0);await undo();await oracle(raw,5,0);await redo();await oracle(expected,first?5:7,first?2:0);
        },root);
      }finally{await rm(dir,{recursive:true,force:true});}
    },20000);

  it.each(["commit","cancel","stale"] as const)("#2997 S2 drawless path is the proven old input, not a drawable selection (%s)",async mode=>{
    const folder=realpathSync(await mkdtemp(join(tmpdir(),"nui-2997-s2-")));
    const root=join(folder,"root.nui"),library=join(folder,"lib.nui");
    const raw=["nui 1",'import "./lib.nui" as lib',"instance Other=lib::Guide()",
      "module Draft(dy:number) {","namespace Box {","line A=segment(start:(0,dy),end:(10,dy))",
      "line B=segment(start:(5,dy-5),end:(5,dy+5))","line Alt=segment(start:(7,dy-5),end:(7,dy+5))",
      "const Bvalue:path=segment(start:(5,dy-5),end:(5,dy+5))","point P=intersection(line1: A,line2: Bvalue)",
      "line Dependent=segment(start:P,end:(9,dy+1))","}","}","example {","instance Demo=Draft(dy:0)","instance Second=Draft(dy:20)","}"].join("\n");
    const saved="nui 1\nexport module Guide() {\npoint X=coordinate(x:90,y:90)\n}\n";
    try{
      await writeFile(root,raw);await writeFile(library,saved);
      await setupNative(raw,"occupied-line2","Bvalue",async({runAndWaitForPickStart,proof,doc,host,rust,patches,emit,undo,redo})=>{
        const native=doc as unknown as vscode.TextDocument;
        const evaluateCurrent=async(expected:string,x:number)=>{
          const compiled=await vi.waitFor(async()=>{
            const result=(await host.languageSemanticSnapshotFor(native))?.compiled;
            if(!result||!isLastGoodDslDocument(result)||result.spans.sourceMap.source!==expected)throw Error("Await exact graph");
            return result;
          });
          const evaluation=await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
          expect(evaluation.errors).toEqual([]);
          expect(evaluation.computedGeometry.filter(row=>row.name==="P")).toEqual(expect.arrayContaining([
            expect.objectContaining({kind:"point",x,y:0}),expect.objectContaining({kind:"point",x,y:20})
          ]));
          expect(evaluation.computedGeometry.filter(row=>row.name==="P")).toHaveLength(2);
          return compiled;
        };
        const original=await evaluateCurrent(raw,5);
        const request=await runAndWaitForPickStart().then(found=>{
          if(!found?.graphSnapshot)throw Error("No actual graph Pick for immutable old operand");
          return found;
        });
        expect(request.targetProof).toMatchObject({range:proof,oldText:"Bvalue"});
        const graph=request.graphSnapshot!;
        const started=graph.result;
        expect(started.status).toBe("started");
        expect(graph.session.draft.draftReferences).toEqual([]);
        expect(started.candidateReferences).toContainEqual({base:"Alt"});
        expect(started.candidateReferences).not.toContainEqual({base:"Bvalue"});
        expect(started.candidateReferences).not.toContainEqual({base:"Dependent"});
        await emit(started);
        if(mode==="cancel"){
          await emit({...started,status:"canceled"});expect(patches).toEqual([]);expect(doc.getText()).toBe(raw);return;
        }
        if(mode==="stale")await writeFile(library,saved+"// changed\n");
        await emit({...started,status:"confirmed",resultKind:"geometry",references:[{base:"Alt"}]});
        if(mode==="stale"){
          await vi.waitFor(()=>expect(mocks.showErrorMessage).toHaveBeenCalled());
          expect(patches).toEqual([]);expect(doc.getText()).toBe(raw);return;
        }
        const expected=raw.slice(0,proof.from)+"Alt"+raw.slice(proof.to);
        await vi.waitFor(()=>expect(patches).toEqual([{...proof,text:"Alt"}]));
        const next=await evaluateCurrent(expected,7);
        expect(next.geometryValueProgram?.map(row=>row.occurrence)).toEqual(original.geometryValueProgram?.map(row=>row.occurrence));
        await undo();await evaluateCurrent(raw,5);await redo();await evaluateCurrent(expected,7);
      },root);
    }finally{await rm(folder,{recursive:true,force:true});}
  },20000);

  it.each([
    {depth:1,staged:false,mode:"commit"},
    {depth:1,staged:true,mode:"commit"},
    {depth:2,staged:true,mode:"commit"},
    {depth:5,staged:true,mode:"commit"},
    {depth:5,staged:false,mode:"commit"},
    {depth:5,staged:true,mode:"nested"},
    {depth:5,staged:true,mode:"nested-marker"},
    {depth:1,staged:true,mode:"cancel"},
    {depth:1,staged:true,mode:"noop"},
    {depth:1,staged:true,mode:"stale"},
    {depth:1,staged:true,mode:"missing-stage"},
    {depth:1,staged:true,mode:"forged-stage"},
    {depth:1,staged:true,mode:"actual-stage-mismatch"},
    {depth:5,staged:true,mode:"namespace-forwarding"},
    {depth:5,staged:true,mode:"cross-file"},
    {depth:5,staged:true,mode:"line-forwarding"}
  ])("#2997 S5 published path depth=$depth staged=$staged $mode",async({depth,staged,mode})=>{
    const folder=realpathSync(await mkdtemp(join(tmpdir(),"nui-2997-s5-")));
    const root=join(folder,"root.nui"),library=join(folder,"lib.nui");
    const nested=mode.startsWith("nested"),crossFile=mode==="cross-file";
    const old=mode==="nested-marker"?"<?>":"Cut.Top";
    const raw=["nui 1",'import "./lib.nui" as lib',"module Consume(input:path) {","point Out=onLine(from:input#start,ratio:0.2)","}",
      ...(nested?["module Wrapped() {"]:["example {"]),
      "instance Cut=lib::Shape()","line Local=segment(start:(0,50),end:(10,50))",
      "instance Demo=Consume(input: "+old+")","}",...(nested?["example {","instance One=Wrapped()","instance Two=Wrapped()","}"]:[])].join("\n");
    const innerName=(i:number)=>i===depth-1?"Shape":"Level"+i;
    const leaf=[depth===1?"export module Shape() {":(crossFile?"export ":"")+"module Level0() {",
      "line A=segment(start:(0,0),end:(10,0))",...(mode==="line-forwarding"?[]:["extract Split(source:A,parts:[Top:start..end])"]),
      ...(staged?[`move ${mode==="line-forwarding"?"A":"Split.Top"}(from:(0,0),to:(0,20))`]:[]),`export { Top: ${mode==="line-forwarding"?"A":"Split.Top"} }`,...(mode==="actual-stage-mismatch"?["move Split.Top(from:(0,0),to:(0,30))"]:[]),"}"];
    const saved=["nui 1",...(crossFile?['import "./leaf.nui" as leaf']:leaf),
      ...Array.from({length:depth-1},(_,ind)=>{const i=ind+1;return [(i===depth-1?"export ":"")+"module "+innerName(i)+"() {",...(mode==="namespace-forwarding"?["namespace A {","namespace B {","namespace C {","instance Child="+innerName(i-1)+"()","}","}","}","export { Top: A::B::C::Child.Top }"]:["instance Child="+(crossFile&&i===1?"leaf::":"")+innerName(i-1)+"()","export { Top: Child.Top }"])," }"];}).flat()].join("\n");
    try{
      await writeFile(root,raw);await writeFile(library,saved);
      if(crossFile)await writeFile(join(folder,"leaf.nui"),["nui 1",...leaf].join("\n"));
      await setupNative(raw,"concrete-edge",old,async({run,runAndWaitForPickStart,replies,proof,doc,host,rust,patches,emit,undo,redo,pickListenerCount,waitForPickRetirement})=>{
        const native=doc as unknown as vscode.TextDocument;
        const evaluateCurrent=async(expected:string,y:number)=>{
          const compiled=await vi.waitFor(async()=>{
            const result=(await host.languageSemanticSnapshotFor(native))?.compiled;
            if(!result||!isLastGoodDslDocument(result)||result.spans.sourceMap.source!==expected)throw Error("Await exact published path graph "+JSON.stringify(result?.diagnostics));
            return result;
          });
          const evaluation=await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
          expect(evaluation.errors).toEqual([]);
          expect(evaluation.computedGeometry.find(row=>row.name==="Out")).toMatchObject({kind:"point",x:2,y});
          return evaluation;
        };
        if(mode!=="nested-marker"){
          const before=await evaluateCurrent(raw,staged?20:0);
          if(mode==="actual-stage-mismatch")expect(before.computedGeometry.find(row=>row.name==="Top")).toMatchObject({kind:"joinedPath",start:{x:0,y:50}});
        }
        const idle=pickListenerCount();
        if(mode==="missing-stage"||mode==="forged-stage")mocks.evaluateRust=async input=>{
          const frame=await rust.evaluateInput(input);
          return {...frame,transformationStageGeometry:mode==="missing-stage"?[]:frame.transformationStageGeometry?.map(row=>
            row.geometry.name==="Top"&&row.geometry.kind==="joinedPath"?{...row,geometry:{...row.geometry,length:row.geometry.length+1}}:row)};
        };
        if(mode==="missing-stage"||mode==="forged-stage"||mode==="actual-stage-mismatch"){
          await run();
          await vi.waitFor(()=>expect(mocks.showErrorMessage).toHaveBeenCalled());
          expect(replies().some(item=>item.type==="referencePickStartRequest")).toBe(false);expect(patches).toEqual([]);return;
        }
        const graph=await runAndWaitForPickStart().then(request=>{
          if(!request?.graphSnapshot)throw Error("Missing exact published path Pick");
          return request.graphSnapshot;
        });
        expect(graph.session.draft.draftReferences).toEqual(mode==="nested-marker"?[]:[{base:"Cut::Top",authoredMember:{receiver:"Cut",name:"Top"}}]);
        const local=graph.result.candidateReferences.find(ref=>ref.base==="Local");
        if(!local)throw Error("Missing local path");
        const replacement=mode==="nested-marker"?graph.result.candidateReferences.find(ref=>ref.base==="Cut::Top"):local;
        if(!replacement)throw Error("Missing forwarded published path candidate");
        await emit(graph.result);const retirement=waitForPickRetirement(idle);
        if(mode==="stale")await writeFile(library,saved+"\n// changed");
        if(mode==="cancel")await emit({...graph.result,status:"canceled"});
        else await emit({...graph.result,status:"confirmed",resultKind:"geometry",references:[mode==="noop"?graph.session.draft.draftReferences[0]:replacement]});
        await retirement;
        if(mode!=="commit"&&mode!=="namespace-forwarding"&&mode!=="line-forwarding"&&!crossFile&&!nested){expect(patches).toEqual([]);expect(doc.getText()).toBe(raw);return;}
        const replacementText=mode==="nested-marker"?"Cut.Top":"Local";
        const expected=raw.slice(0,proof.from)+replacementText+raw.slice(proof.to);
        expect(patches).toEqual([{...proof,text:replacementText}]);
        const y=mode==="nested-marker"?20:50;
        await evaluateCurrent(expected,y);await undo();if(mode!=="nested-marker")await evaluateCurrent(raw,staged?20:0);else expect(doc.getText()).toBe(raw);await redo();await evaluateCurrent(expected,y);
      },root);
    }finally{await rm(folder,{recursive:true,force:true});}
  },20000);

  it.each(["root","module"].flatMap(scope=>["<?>",""].map(hole=>({scope,hole}))))(
    "#2997 S5 static pure public point draft $scope hole=$hole",async({scope,hole})=>{
      const provider=["module Leaf() {","point P=coordinate(x:5,y:3)","export { P }","}",
        "module Middle() {","instance L=Leaf()","export { P: L.P }","}",
        "module Outer() {","instance M=Middle()","export { P: M.P }","}"];
      const body=["instance A=Outer()","point Seed=coordinate(x:1,y:1)","const Result:point=offset(from: "+hole+",dx:1,dy:2)","point Out=from(source:Result)"];
      const raw=["nui 1",...provider,...(scope==="root"?body:["module Wrapped() {",...body,"}","example {","instance One=Wrapped()","instance Two=Wrapped()","}"])].join("\n");
      await setupNative(raw,"pure:from",hole,async({runAndWaitForPickStart,proof,doc,host,rust,patches,emit,undo,redo})=>{
        const graph=await runAndWaitForPickStart().then(req=>{
          if(!req?.graphSnapshot)throw Error("Missing bound pure point projection");return req.graphSnapshot;
        });
        const selected=graph.result.candidateReferences.find(row=>row.authoredMember?.receiver==="A"&&row.authoredMember.name==="P");
        if(!selected)throw Error("Missing exact public point in pure draft");
        await emit(graph.result);await emit({...graph.result,status:"confirmed",resultKind:"geometry",references:[selected]});
        const expected=raw.slice(0,proof.from)+"A.P"+raw.slice(proof.to);
        await vi.waitFor(()=>expect(patches).toEqual([{...proof,text:"A.P"}]));
        const compiled=await vi.waitFor(async()=>{
          const result=(await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument))?.compiled;
          if(!result||!isLastGoodDslDocument(result)||result.spans.sourceMap.source!==expected)throw Error("Await exact point draft completion");return result;
        });
        const frame=await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
        expect(frame.errors).toEqual([]);
        expect(frame.computedGeometry.filter(row=>row.name==="Out").map(row=>row.kind==="point"?[row.x,row.y]:null)).toEqual(scope==="root"?[[6,5]]:[[6,5],[6,5]]);
        await undo();expect(doc.getText()).toBe(raw);await redo();expect(doc.getText()).toBe(expected);
      });
    },20000);

  it.each([
    ["move A(from: Zero, to: <?>)", "Shift", 5, 15, "to"],
    ["move A(from: <?>, to: Shift)", "Zero", 5, 15, "from"],
    ["mirrorMove A(axis1: Axis0, axis2: <?>)", "Axis1", -2, -12, "axis2"],
    ["mirrorMove A(axis1: <?>, axis2: Axis1)", "Axis0", -2, -12, "axis1"]
  ] as const)("#2634 picks and commits one exact current Module point in %s", async (operation, fill, startX, endX, label) => {
    const dir = realpathSync(await mkdtemp(join(tmpdir(), "nui-2634-")));
    const root = join(dir, "root.nui");
    const raw = [
      "nui 1", 'import "./library.nui" as lib', "export module Ear() {", "namespace outer {", "namespace shape {",
      "point Zero = coordinate(x: 0, y: 0)", "point Shift = coordinate(x: 3, y: 0)",
      "point PreShift = coordinate(x: 2, y: 0)",
      "point Axis0 = coordinate(x: 0, y: -20)", "point Axis1 = coordinate(x: 0, y: 20)",
      "line A = segment(start: (0, 0), end: (10, 0))",
      "move A(from: Zero, to: PreShift)", "point Prior = offset(from: A#end, dx: 0, dy: 0)",
      operation, "point During = offset(from: A#end, dx: 0, dy: 0)",
      "reverse A()", "point After = offset(from: A#start, dx: 0, dy: 0)",
      "}", "namespace sibling {", "line A = segment(start: (0, 20), end: (10, 20))",
      "reverse A()", "point Kept = offset(from: A#end, dx: 0, dy: 0)",
      "}", "}", "}", "example {", "instance Demo = Ear()", "instance Witness = lib::Public()", "point ExternalWitness = offset(from: Witness.mark, dx: 0, dy: 0)", "}"
    ].join("\n");
    const library = join(dir, "library.nui");
    const savedLibrary = "nui 1\nexport module Public() {\n point ExternalDatum = coordinate(x: 20, y: 20)\n export { mark: ExternalDatum }\n}\n";
    try {
      await writeFile(library, savedLibrary);
      const full = raw.replace("<?>", fill);
      await writeFile(root, raw);
      await setupNative(raw, "concrete-edge", "<?>", async ({runAndWaitForPickStart, patches, doc, host, proof, emit, rust, acknowledge, undo,pickListenerCount,waitForPickRetirement}) => {
        const nativeDoc = doc as unknown as vscode.TextDocument;
        const currentDraft = () => host.unassignedReferencePickSemanticSnapshotFor(nativeDoc, proof.to);
        const draft = await currentDraft();
        const staged = draft?.compiled.unassignedReferenceDraft;
        expect(staged?.moduleStagePoint).toBeDefined();
        const projected = staged?.compiled;
        if (!projected || !isLastGoodDslDocument(projected)) throw Error("Expected current saved-graph draft");
        const origins = projected.moduleMaterialization!.originByRuntimeElementId;
        const targetOwner = staged!.moduleStagePoint!.targetOwnerStatementId;
        const lines = projected.document.elements.filter(item=>item.name==="A");
        expect(lines).toHaveLength(2);
        expect(lines.find(item=>origins.get(item.id)?.sourceStatementId===targetOwner)?.visible).toBe(false);
        expect(lines.find(item=>origins.get(item.id)?.sourceStatementId!==targetOwner)?.visible).toBe(true);
        expect(projected.document.elements.some(item=>item.name==="During" || item.name==="After")).toBe(false);
        const partialResult = evaluationPayloadToResult(await rust.evaluate(projected.document.elements,
          buildEvaluationOptions({compiledDocument:projected,evaluationLimitIndex:undefined})));
        expect(partialResult.errors).toEqual([]);
        const coords = (name: string) => partialResult.computedGeometry.get(projected.document.elements.find(item=>item.name===name)!.id);
        expect(coords("Prior")).toMatchObject({x:12,y:0});
        expect(coords("Kept")).toMatchObject({x:0,y:20});
        expect(coords("ExternalWitness")).toMatchObject({x:20,y:20});
        const current = host.diagnosticsStateFor(nativeDoc);
        if (current.status !== "current" || current.owner !== "multi-document") throw Error("Expected actual saved-graph authority");
        expect(current.snapshot.formalOutput).toBeDefined();
        expect(current.snapshot.formalOutput?.compiled?.unassignedReferenceDraft).toBeUndefined();
        expect(current.snapshot.formalOutput?.compiled?.document?.elements.some(item=>item.name==="A") ?? false).toBe(false);
        expect(draft?.compiled.graphUnassignedReferenceTargets?.values().next().value?.[0]?.label).toBe(label);

        let idleListenerCount:number;
        const begin = async (previous?: number) => {
          idleListenerCount=pickListenerCount();
          return runAndWaitForPickStart().then(publication=>{
            const latest = (publication.mode==="target-bound"?publication:undefined);
            if (latest?.type !== "referencePickStartRequest" || !latest.graphSnapshot || latest.requestId === previous) throw Error("No exact target-bound request");
            expect(latest.targetProof).toMatchObject({ range:proof, oldText:"<?>", expectedGeometryInterface:"point" });
            return latest.graphSnapshot.result;
          });
        };
        const canceled = await begin();
        expect(canceled.candidateReferences).toContainEqual({base:fill});
        expect(canceled.candidateReferences.some(ref=>/^(?:During|After|External)/.test(ref.base))).toBe(false);
        await emit(canceled);
        const cancelRetired=waitForPickRetirement(idleListenerCount!);
        await emit({...canceled,status:"canceled"});await cancelRetired;
        await emit({...canceled,status:"confirmed",resultKind:"geometry",references:[{base:fill}]});
        expect(patches).toEqual([]);
        const rejected = await begin(canceled.requestId);
        await emit(rejected);
        const beforeRejected = mocks.showErrorMessage.mock.calls.length;
        const bad = label === "axis1" ? "Axis1" : label === "axis2" ? "Axis0" : "ExternalWitness";
        let rejectedAxisInRust = false;
        if (label.startsWith("axis")) {
          expect(rejected.candidateReferences).toContainEqual({base:bad});
          mocks.evaluateRust = async input => {
            const result = await rust.evaluateInput(input);
            if (input.elements.some(item=>item.name==="During")) {
              expect(result.errors.length).toBeGreaterThan(0);
              rejectedAxisInRust = true;
            }
            return result;
          };
        } else expect(rejected.candidateReferences).not.toContainEqual({base:bad});
        const rejectRetired=waitForPickRetirement(idleListenerCount!);
        await emit({...rejected,status:"confirmed",resultKind:"geometry",references:[{base:bad}]});await rejectRetired;
        if (label.startsWith("axis")) {
          await vi.waitFor(()=>expect(rejectedAxisInRust).toBe(true));
          await vi.waitFor(()=>expect(mocks.showErrorMessage.mock.calls.length).toBeGreaterThan(beforeRejected));
        }
        mocks.evaluateRust = rust.evaluateInput;
        expect(patches).toEqual([]);
        expect(doc.getText()).toBe(raw);
        let previous = rejected.requestId;
        if (label === "to") {
          const omitted = await begin(previous);
          previous = omitted.requestId;
          await emit(omitted);
          let omittedFromCompletedRust = false;
          mocks.evaluateRust = async input => {
            const result = await rust.evaluateInput(input);
            const affected = input.elements.find(item=>item.name==="During");
            if (!affected) return result;
            expect(result.computedGeometry.find(item=>item.elementId===affected.id)).toMatchObject({kind:"point",x:endX,y:0});
            expect(result.errors).toEqual([]);
            omittedFromCompletedRust = true;
            return {...result, computedGeometry:result.computedGeometry.filter(item=>item.elementId!==affected.id)};
          };
          const beforeOmitted = mocks.showErrorMessage.mock.calls.length;
          const omitRetired=waitForPickRetirement(idleListenerCount!);
          await emit({...omitted,status:"confirmed",resultKind:"geometry",references:[{base:fill}]});await omitRetired;
          await vi.waitFor(()=>expect(omittedFromCompletedRust).toBe(true));
          await vi.waitFor(()=>expect(mocks.showErrorMessage.mock.calls.length).toBeGreaterThan(beforeOmitted));
          expect(patches).toEqual([]);
          expect(doc.getText()).toBe(raw);
          mocks.evaluateRust = rust.evaluateInput;
        }
        const accepted = await begin(previous);
        await emit(accepted);
        const acceptRetired=waitForPickRetirement(idleListenerCount!);
        // For the failing from-field case, hold an actual completed native
        // result at the confirmation boundary. A pending evaluator is not a
        // failed edit: same-request retirement after release must yield one.
        let release=()=>{};
        let entered:Promise<void>|undefined;
        if(label==="from"){
          let arrived!:()=>void;
          entered=new Promise<void>(resolve=>{arrived=resolve;});
          const gate=new Promise<void>(resolve=>{release=resolve;});
          onTestFinished(release);
          mocks.evaluateRust=async input=>{
            const result=await rust.evaluateInput(input);
            if(input.elements.some(item=>item.name==="During")){
              expect(result.errors).toEqual([]);arrived();await gate;
            }
            return result;
          };
        }
        try{
          const confirming=emit({...accepted,status:"confirmed",resultKind:"geometry",references:[{base:fill}]});
          if(entered){await entered;expect(pickListenerCount()).toBe(idleListenerCount!+1);expect(patches).toEqual([]);release();}
          await confirming;await acceptRetired;
        }finally{release();mocks.evaluateRust=rust.evaluateInput;}
        expect(patches).toEqual([{...proof,text:fill}]);
        expect(doc.getText()).toBe(full);
        const committedState=await waitForRegisteredSourceDiagnostics(host,doc,full);
        expect(committedState.owner).toBe("multi-document");
        const semantic = await host.languageSemanticSnapshotFor(nativeDoc);
        const compiled = semantic?.compiled;
        expect(semantic).toMatchObject({ documentVersion: doc.version, sourceText: full });
        if (!compiled || !isLastGoodDslDocument(compiled) || compiled.spans.sourceMap.source !== full) {
          throw Error("Expected restored full stage");
        }
        const actual = evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,
          buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined })));
        expect(actual.errors).toEqual([]);
        const point = (name: string) => actual.computedGeometry.get(compiled.document.elements.find(el=>el.name===name)!.id);
        expect(point("Prior")).toMatchObject({x:12,y:0});
        expect(point("During")).toMatchObject({x:endX,y:0});
        expect(point("After")).toMatchObject({x:endX,y:0});
        expect(point("Kept")).toMatchObject({x:0,y:20});
        expect(point("ExternalWitness")).toMatchObject({x:20,y:20});
        const recipes = compiled.runtimeTransformationRecipes!;
        expect(recipes.map(recipe=>recipe.construction)).toEqual(["move", operation.split(" ")[0], "reverse", "reverse"]);
        const [prior, selected, after, independent] = recipes;
        expect(selected?.targets[0]?.ownerId).toBe(prior?.targets[0]?.ownerId);
        expect(after?.targets[0]?.ownerId).toBe(prior?.targets[0]?.ownerId);
        expect(independent?.targets[0]?.ownerId).not.toBe(prior?.targets[0]?.ownerId);
        const plans = compiled.typedDependencyGraph!.transformationPlans;
        const planFor = (r: typeof recipes[number]) => plans.find(item=>item.recipeId===r.id);
        expect(planFor(selected!)?.predecessorRecipeIndices.map(i=>recipes[i]?.id)).toEqual([prior?.id]);
        expect(planFor(after!)?.predecessorRecipeIndices.map(i=>recipes[i]?.id)).toEqual([prior?.id, selected?.id]);
        expect(planFor(independent!)?.predecessorRecipeIndices).toEqual([]);
        const trans = actual.transformationStageGeometry!;
        const stageGeometry = (r: typeof recipes[number]) => trans.get(r.targets[0]!.ownerId + "\u0000*\u0000" + r.stageName);
        expect(stageGeometry(prior!)).toMatchObject({kind:"line",start:{x:2,y:0},end:{x:12,y:0}});
        expect(stageGeometry(selected!)).toMatchObject({kind:"line",start:{x:startX,y:0},end:{x:endX,y:0}});
        expect(stageGeometry(after!)).toMatchObject({kind:"line",start:{x:endX,y:0},end:{x:startX,y:0}});
        expect(stageGeometry(independent!)).toMatchObject({kind:"line",start:{x:10,y:20},end:{x:0,y:20}});
        const graph = compiled.typedDependencyGraph!;
        for (const [use, recipe] of [["Prior",prior],["During",selected],["After",after],["Kept",independent]] as const) {
          expect(graph.edges.some(edge=>!edge.reason && edge.from.kind==="element" && edge.from.name===use &&
            edge.to.kind==="geometry-stage" && edge.to.ownerId===recipe!.targets[0]!.ownerId &&
            edge.to.stagePath[0]===recipe!.stageName),use).toBe(true);
        }
        await undo();
        await acknowledge();
        expect(doc.getText()).toBe(raw);
        await waitForRegisteredSourceDiagnostics(host,doc,raw);
        expect(await currentDraft()).not.toBeNull();
        const stale = await begin(accepted.requestId);
        await emit(stale);
        // The asynchronous start check can retire Pick during the dependency write.
        const staleRetired=waitForPickRetirement(idleListenerCount!);
        await writeFile(library,"nui 1\nexport module Public() {}\n");
        await emit({...stale,status:"confirmed",resultKind:"geometry",references:[{base:fill}]});await staleRetired;
        expect(doc.getText()).toBe(raw);
        expect(patches).toHaveLength(1);
      }, root);
      if (label === "to") {
        await writeFile(library,savedLibrary);
        // The edited Host was disposed above. This Host loads untouched on-disk
        // authored bytes, not a previous editor buffer or last-good snapshot.
        expect(await readFile(root,"utf8")).toBe(raw);
        await setupNative(raw,"concrete-edge","<?>", async({doc,host,proof})=>{
          const fresh = await host.unassignedReferencePickSemanticSnapshotFor(doc as unknown as vscode.TextDocument,proof.to);
          expect(fresh?.compiled.unassignedReferenceDraft?.moduleStagePoint?.operation.kind).toBe("move");
        },root);
        const ambiguous = raw.replace("instance Demo = Ear()", "instance Demo = Ear()\ninstance Other = Ear()");
        await writeFile(root,ambiguous);
        await setupNative(ambiguous,"concrete-edge","<?>", async({doc,host,proof,patches})=>{
          expect(await host.unassignedReferencePickSemanticSnapshotFor(doc as unknown as vscode.TextDocument,proof.to)).toBeNull();
          expect(patches).toEqual([]);
        },root);
        const targetHole = raw.replace(operation, "move <?>(from: Zero, to: Shift)");
        await writeFile(root,targetHole);
        await setupNative(targetHole,"concrete-edge","<?>", async({doc,host,proof})=>{
          expect(await host.unassignedReferencePickSemanticSnapshotFor(doc as unknown as vscode.TextDocument,proof.to)).toBeNull();
        },root);
      }
    } finally {
      await rm(dir, { force: true, recursive: true });
    }
  });

  it("#2626 picks only a known Module Extend destination and preserves exact prior/independent stages", async () => {
    const folder = realpathSync(await mkdtemp(join(tmpdir(), "nui-2626-")));
    const root = join(folder, "root.nui");
    const library = join(folder, "library.nui");
    const source = [
      "nui 1", 'import "./library.nui" as lib', "export module Ear() {", "namespace shape {",
      "point Zero = coordinate(x: 0, y: 0)", "point Shift = coordinate(x: 2, y: 0)",
      "point Dest = coordinate(x: 28, y: 0)", "point Wrong = coordinate(x: 28, y: 7)",
      "line A = segment(start: (0, 0), end: (10, 0))", "line C = segment(start: (0, 20), end: (10, 20))",
      "move A(from: Zero, to: Shift)", "point Prior = offset(from: A#end, dx: 0, dy: 0)",
      "extend A#end(\n  to: <?>, // preserve the destination slot\n)",
      "point During = offset(from: A#end, dx: 0, dy: 0)",
      "reverse A()", "point After = offset(from: A#start, dx: 0, dy: 0)",
      "reverse C()", "point Kept = offset(from: C#end, dx: 0, dy: 0)",
      "}", "}", "example {", "instance Demo = Ear()", "instance Witness = lib::Public()", "}"
    ].join("\n");
    try {
      await writeFile(library, "nui 1\nexport module Public() {\n point Dest = coordinate(x: 20, y: 20)\n}\n");
      await writeFile(root, source);
      await setupNative(source, "concrete-edge", "<?>", async ({ runAndWaitForPickStart, proof, doc, host, emit, patches, rust, acknowledge, undo }) => {
        const nativeDoc = doc as unknown as vscode.TextDocument;
        const read = async () => host.unassignedReferencePickSemanticSnapshotFor(nativeDoc, proof.to);
        const initial = await read();
        if (!initial) throw new Error("No exact current authored Module Extend draft");
        const diagnostics = host.diagnosticsStateFor(nativeDoc);
        expect(diagnostics).toMatchObject({ status: "current", owner: "multi-document" });
        if (diagnostics.status !== "current" || diagnostics.owner !== "multi-document") throw new Error("No saved graph");
        const formal = diagnostics.snapshot.formalOutput;
        expect(formal).toBeDefined();
        expect(formal?.compiled?.unassignedReferenceDraft).toBeUndefined();
        expect(formal?.compiled?.document?.elements.some(item => item.name === "A") ?? false).toBe(false);
        expect(initial?.compiled.unassignedReferenceDraft?.moduleStagePoint).toBeDefined();
        const evaluate = async (compiled: LastGoodDslDocument) => evaluationPayloadToResult(await rust.evaluate(
          compiled.document.elements, buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined })
        ));
        const assertPoints = (
          compiled: LastGoodDslDocument, evaluated: ReturnType<typeof evaluationPayloadToResult>,
          expected: Record<string, [number, number]>
        ) => {
          expect(evaluated.errors).toEqual([]);
          for (const [name, [x, y]] of Object.entries(expected)) {
            const point = compiled.document.elements.find(element => element.name === name &&
              (name !== "Dest" || !compiled.moduleMaterialization?.originByRuntimeElementId.get(element.id)?.sourceDocumentId?.endsWith("/library.nui")));
            expect(point, name).toBeDefined();
            expect(evaluated.computedGeometry.get(point!.id)).toMatchObject({ kind: "point", x, y });
          }
        };
        const projected = initial!.compiled.unassignedReferenceDraft!.compiled;
        if (!isLastGoodDslDocument(projected)) throw new Error("Missing exact projected execution");
        assertPoints(projected, await evaluate(projected), { Prior: [12, 0], Kept: [0, 20], Dest: [28, 0] });
        expect(projected.document.elements.some(el => el.name === "After" || el.name === "During")).toBe(false);
        expect(projected.document.elements.find(el => el.name === "A")?.visible).toBe(false);
        const priorRecipes = projected.runtimeTransformationRecipes!.map(item => item.sourceStatementId);
        const start = async (previous?: number) => {
          return runAndWaitForPickStart().then(message=>{
            if (!message?.graphSnapshot || message.requestId === previous) throw new Error("Missing current authored Module Extend pick");
            expect(message.targetProof).toMatchObject({ range: proof, oldText: "<?>", role: "geometry",
              expectedGeometryInterface: "point", multiplicity: "single" });
            return message.graphSnapshot.result;
          });
        };
        const canceled = await start();
        expect(canceled.candidateReferences).toContainEqual({ base: "Dest" });
        expect(canceled.candidateReferences).toContainEqual({ base: "Wrong" });
        expect(canceled.candidateReferences.some(ref => /Witness|During|After/.test(ref.base))).toBe(false);
        await emit(canceled);
        await emit({ ...canceled, status: "canceled" });
        await emit({ ...canceled, status: "confirmed", resultKind: "geometry", references: [{ base: "Dest" }] });
        expect(patches).toEqual([]);
        const invalid = await start(canceled.requestId);
        await emit(invalid);
        await emit({ ...invalid, status: "confirmed", resultKind: "geometry", references: [{ base: "Wrong" }] });
        expect(doc.getText()).toBe(source);
        expect(patches).toEqual([]);
        const confirmed = await start(invalid.requestId);
        await emit(confirmed);
        await emit({ ...confirmed, status: "confirmed", resultKind: "geometry", references: [{ base: "Dest" }] });
        await vi.waitFor(() => expect(patches).toEqual([{ ...proof, text: "Dest" }]));
        const next = source.slice(0, proof.from) + "Dest" + source.slice(proof.to);
        expect(doc.getText()).toBe(next);
        const completed = await vi.waitFor(async () => {
          const value = (await host.languageSemanticSnapshotFor(nativeDoc))?.compiled;
          if (!value || !isLastGoodDslDocument(value) || value.spans.sourceMap.source !== next) {
            throw new Error("Expected exact completed Module Extend");
          }
          return value;
        });
        const result = await evaluate(completed);
        assertPoints(completed, result, { Prior: [12, 0], During: [28, 0], After: [28, 0], Kept: [0, 20] });
        expect(completed.runtimeTransformationRecipes?.filter(item => priorRecipes.includes(item.sourceStatementId))
          .map(item => item.sourceStatementId)).toEqual(priorRecipes);
        await undo();
        await acknowledge();
        expect(doc.getText()).toBe(source);
        await vi.waitFor(async () => expect(await read()).not.toBeNull());
        const stale = await start(confirmed.requestId);
        await emit(stale);
        await writeFile(library, "nui 1\nexport module Public() {\n point Dest = coordinate(x: 121, y: 242)\n}\n");
        await emit({ ...stale, status: "confirmed", resultKind: "geometry", references: [{ base: "Dest" }] });
        expect(patches).toHaveLength(1);
        expect(doc.getText()).toBe(source);
      }, root);
      const ambiguous = source.replace("instance Demo = Ear()", "instance Demo = Ear()\ninstance Other = Ear()");
      await writeFile(root, ambiguous);
      await setupNative(ambiguous, "concrete-edge", "<?>", async ({ run, doc, host, proof, replies, patches }) => {
        expect(await host.unassignedReferencePickSemanticSnapshotFor(doc as unknown as vscode.TextDocument, proof.to)).toBeNull();
        await run();
        expect(replies().some(message => message.type === "referencePickStartRequest" && message.mode === "target-bound")).toBe(false);
        expect(doc.getText()).toBe(ambiguous);
        expect(patches).toEqual([]);
      }, root);
    } finally {
      await rm(folder, { force: true, recursive: true });
    }
  });

  it("#2626 reopens the saved unambiguous slot and preserves exact homonymous owners", async () => {
    const folder = realpathSync(await mkdtemp(join(tmpdir(), "nui-2626-reopen-")));
    const root = join(folder, "root.nui");
    const library = join(folder, "library.nui");
    const source = [
      "nui 1", 'import "./library.nui" as lib', "export module Ear() {",
      "  namespace first {", "    namespace shape {",
      "      line A = segment(start: (0, 0), end: (10, 0))",
      "      point Dest = coordinate(x: 28, y: 0)",
      "      extend A#end(to: <?>)", "    }", "  }",
      "  namespace other {", "    namespace shape {",
      "      line A = segment(start: (100, 0), end: (110, 0))",
      "      reverse A()",
      "    }", "  }", "}",
      "example {", "  instance Demo = Ear()", "  instance Witness = lib::Ear()", "}"
    ].join("\n");
    const dependency = [
      "nui 1", "export module Ear() {", "  namespace shape {",
      "    line A = segment(start: (200, 0), end: (210, 0))",
      "    point Dest = coordinate(x: 228, y: 0)",
      "    reverse A()", "  }", "}"
    ].join("\n");
    let oldHost: ReturnType<typeof createVscodeModuleMultiDocumentHost> | undefined;
    let oldDocument: TestDocument | undefined;
    try {
      await writeFile(library, dependency);
      await writeFile(root, source);
      await setupNative(source, "concrete-edge", "<?>", async ({ doc, host, proof }) => {
        oldHost = host;
        oldDocument = doc;
        expect(await host.unassignedReferencePickSemanticSnapshotFor(doc as unknown as vscode.TextDocument, proof.to)).not.toBeNull();
      }, root);
      const savedSource = await readFile(root, "utf8");
      expect(savedSource).toBe(source);
      await setupNative(savedSource, "concrete-edge", "<?>", async ({ runAndWaitForPickStart, proof, doc, host, emit, patches, rust }) => {
        expect(host).not.toBe(oldHost);
        expect(doc).not.toBe(oldDocument);
        expect(doc.uri.toString()).toBe(oldDocument!.uri.toString());
        const native = doc as unknown as vscode.TextDocument;
        const authoring = await host.unassignedReferencePickSemanticSnapshotFor(native, proof.to);
        const draft = authoring?.compiled.unassignedReferenceDraft;
        if (!draft?.moduleStagePoint || !isLastGoodDslDocument(draft.compiled)) throw new Error("Missing reopened saved draft");
        const targetOwner = draft.moduleStagePoint.targetOwnerStatementId;
        const lines = async (compiled: LastGoodDslDocument) => {
          const result = evaluationPayloadToResult(await rust.evaluate(
            compiled.document.elements, buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined })
          ));
          expect(result.errors).toEqual([]);
          return compiled.document.elements.filter(element => element.name === "A").map(element => {
            const origin = compiled.moduleMaterialization?.originByRuntimeElementId.get(element.id);
            const geometry = result.computedGeometry.get(element.id);
            if (geometry?.kind !== "line" || origin?.kind !== "moduleBody" || !origin.sourceDocumentId) {
              throw new Error("Missing exact homonymous runtime owner");
            }
            return {
              owner: origin.sourceStatementId, instance: origin.instancePath,
              document: origin.sourceDocumentId, visible: element.visible,
              start: geometry.start, end: geometry.end
            };
          });
        };
        const before = await lines(draft.compiled);
        expect(before).toHaveLength(3);
        const exact = before.find(row => row.owner === targetOwner && row.document === native.uri.toString());
        const sibling = before.find(row => row.owner !== targetOwner && row.document === native.uri.toString());
        const imported = before.find(row => row.document.endsWith("/library.nui"));
        expect(exact).toMatchObject({ visible: false });
        expect(sibling).toMatchObject({ start: { x: 110, y: 0 }, end: { x: 100, y: 0 } });
        expect(imported).toMatchObject({ start: { x: 210, y: 0 }, end: { x: 200, y: 0 } });
        expect(sibling?.instance).toEqual(exact?.instance);
        expect(imported?.instance).not.toEqual(exact?.instance);

        const started = await runAndWaitForPickStart().then(request=>{
          if (!request?.graphSnapshot) throw new Error("No bound Pick in reopened saved document");
          expect(request.targetProof).toMatchObject({ range: proof, oldText: "<?>" });
          return request.graphSnapshot.result;
        });
        expect(started.candidateReferences).toEqual([{ base: "Dest" }]);
        await emit(started);
        await emit({ ...started, status: "confirmed", resultKind: "geometry", references: [{ base: "Dest" }] });
        await vi.waitFor(() => expect(patches).toEqual([{ ...proof, text: "Dest" }]));
        const next = savedSource.slice(0, proof.from) + "Dest" + savedSource.slice(proof.to);
        expect(doc.getText()).toBe(next);
        const completed = await vi.waitFor(async () => {
          const value = (await host.languageSemanticSnapshotFor(native))?.compiled;
          if (!value || !isLastGoodDslDocument(value) || value.spans.sourceMap.source !== next) throw new Error("No current completed reopen");
          return value;
        });
        const after = await lines(completed);
        expect(after).toHaveLength(3);
        expect(after).toContainEqual(expect.objectContaining({ owner: exact!.owner, document: exact!.document,
          end: expect.objectContaining({ x: 28, y: 0 }) }));
        expect(after.find(row => row.owner === sibling!.owner && row.document === sibling!.document)).toEqual(sibling);
        expect(after.find(row => row.owner === imported!.owner && row.document === imported!.document)).toEqual(imported);
        expect(await readFile(library, "utf8")).toBe(dependency);
      }, root);
    } finally {
      await rm(folder, { force: true, recursive: true });
    }
  });

  it.each([
   ["move [A, B](from: LaterB, to: Later)","to","Later","AfterB",38,0],
   ["mirrorMove B(axis1: LaterB, axis2: Later)","axis2","Later","AfterB",7.737556561085974,3.6651583710407243],
  ] as const)("control: registered Host and real Rust complete %s", async (operation,key,old,name,x,y) => {
    const source=body(operation);
    await setupNative(source,key,old,async ({doc,host,rust})=>{
      const compiled=(await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument))?.compiled;
      if (!compiled || !isLastGoodDslDocument(compiled)) throw Error("No complete registered Host snapshot");
      const result=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,
        buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
      expect(result.errors).toEqual([]);
      const shape=result.computedGeometry.get(compiled.document.elements.find(e=>e.name===name)!.id);
      if(shape?.kind!=="point") throw Error("Actual terminal dependent missing");
      expect(shape.x).toBeCloseTo(x); expect(shape.y).toBeCloseTo(y);
    });
  });
  it.each([
    {key:"header-first", operation:"move <?>(from: <?>, to: <?>)", role:"geometry", type:"path"},
    {key:"from", operation:"move <?>(from: <?>, to: <?>)", role:"geometry", type:"point"},
    {key:"to", operation:"move A(from: LaterB, to: <?>)", role:"geometry", type:"point"},
    {key:"header-first", operation:"mirrorMove <?>(axis1: <?>, axis2: <?>)", role:"geometry", type:"path"},
    {key:"axis2", operation:"mirrorMove A(axis1: LaterB, axis2: <?>)", role:"geometry", type:"point"},
  ])("$key in $operation has independent typed stage authority",async ({key,operation,role,type})=>{
    const source=body(operation);
    await setupNative(source,key,"<?>",async({runAndWaitForPickStart,doc,host,proof,patches})=>{
      const semantic=await host.unassignedReferencePickSemanticSnapshotFor(doc as unknown as vscode.TextDocument,proof.to);
      const start=await runAndWaitForPickStart().then(next=>{
        if(!next || next.type!=="referencePickStartRequest" || next.mode!=="target-bound" ||
          next.targetProof?.range.from!==proof.from || !semantic)
          throw new Error("MISSING EXACT REGISTERED STAGE PICK: "+JSON.stringify({key,proof,hasCurrentDraft:!!semantic,request:next,errors:mocks.showWarningMessage.mock.calls}));
        return next;
      });
      expect(start.targetProof).toMatchObject({range:proof,oldText:"<?>",role,expectedGeometryInterface:type,multiplicity:"single"});
      expect(patches).toEqual([]); expect(doc.getText()).toBe(source);
    });
  });
  it.each([
    { operation: "move", raw: "move [A, <?>](from: <?>, to: Later)", key: "from",
      order: ["header-last", "from"], x: 66, y: -20 },
    { operation: "move", raw: "move [A, <?>](from: <?>, to: Later)", key: "from",
      order: ["from", "header-last"], x: 66, y: -20 },
    { operation: "mirrorMove", raw: "mirrorMove [A, <?>](axis1: <?>, axis2: Later)", key: "axis1",
      order: ["header-last", "axis1"], x: 10, y: 0 },
    { operation: "mirrorMove", raw: "mirrorMove [A, <?>](axis1: <?>, axis2: Later)", key: "axis1",
      order: ["axis1", "header-last"], x: 10, y: 0 }
  ] as const)("preserves duplicate $operation owners and exact list ordinal in either order: $order", async ({
    operation, raw, order, key, x, y
  }) => {
    const initial = body(raw);
    await setupNative(initial,order[0],"<?>",async({runAndWaitForPickStart,doc,host,rust,editor,emit,patches,acknowledge})=>{
      let expected = initial;
      let requestId: number | undefined;
      for (const [turn, cell] of order.entries()) {
        const before = doc.getText();
        const prefix = cell === "header-last" ? "[A, " : key + ": ";
        const from = before.indexOf(prefix + "<?>") + prefix.length;
        const to = from + 3;
        expect(before.slice(from,to)).toBe("<?>");
        const anchor=doc.positionAt(from),active=doc.positionAt(to);
        Object.assign(editor.selection,{anchor,active,start:anchor,end:active,isEmpty:false});
        await acknowledge();
        const semantic=await vi.waitFor(async()=>{
          const snapshot=await host.unassignedReferencePickSemanticSnapshotFor(doc as unknown as vscode.TextDocument,to);
          if(!snapshot) throw new Error("No current scope for correct stage cell");
          return snapshot;
        });
        const names=semantic.compiled.unassignedReferenceDraft?.compiled.document?.elements.map(element=>element.name);
        expect(names).toEqual(expect.arrayContaining(["Later","LaterB","Kept"]));
        expect(names).not.toContain("After");
        if (before.includes("[A, A]")) expect(names).toEqual(expect.arrayContaining(["B","AfterB"]));
        else {expect(names).not.toContain("B");expect(names).not.toContain("AfterB");}
        const request = await runAndWaitForPickStart().then(message=>{
          if(!message?.graphSnapshot || message.requestId===requestId) throw new Error("Exact actionable registered stage frame missing");
          return message;
        });
        requestId=request.requestId;
        const header=cell==="header-last";
        expect(request.targetProof).toMatchObject({ oldText:"<?>",range:{from,to},multiplicity:"single",
          expectedGeometryInterface:header?"path":"point" });
        expect(Boolean(request.graphSnapshot!.stageHeaderFrame)).toBe(header);
        const wanted=header?"A":"LaterB";
        const started=request.graphSnapshot!.result;
        expect(started.candidateReferences).toContainEqual({base:wanted});
        await emit(started);
        await emit({...started,status:"confirmed",resultKind:"geometry",references:[{base:wanted}]});
        await vi.waitFor(()=>expect(patches[turn]).toEqual({from,to,text:wanted}));
        expected=expected.slice(0,from)+wanted+expected.slice(to);
        expect(doc.getText()).toBe(expected);
      }
      expect(expected).toContain(`${operation} [A, A]`);
      const complete=await vi.waitFor(async()=>{
        const candidate=(await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument))?.compiled;
        if(!candidate||!isLastGoodDslDocument(candidate)) throw new Error("No current checked completed stage");
        return candidate;
      });
      const recipe=(complete.runtimeTransformationRecipes??complete.transformationRecipes)?.[0];
      expect(recipe?.targets.map(target=>target.source)).toEqual(["A","A"]);
      const evaluation=evaluationPayloadToResult(await rust.evaluate(complete.document.elements,
        buildEvaluationOptions({compiledDocument:complete,evaluationLimitIndex:undefined})));
      expect(evaluation.errors).toEqual([]);
      const point=evaluation.computedGeometry.get(complete.document.elements.find(element=>element.name==="After")!.id);
      if(point?.kind!=="point") throw new Error("No changed dependent in actual Rust");
      expect(point.x).toBeCloseTo(x);expect(point.y).toBeCloseTo(y);
      expect(evaluation.computedGeometry.get(complete.document.elements.find(element=>element.name==="AfterB")!.id))
        .toMatchObject({kind:"point",x:10,y:10});
      expect(patches).toHaveLength(2);
    });
  });

  it("preserves comments, CRLF, and the exact item when only the second target is picked", async ()=>{
    const raw=body("move [A, <?>, A](from: LaterB, to: Later) // keep both A occurrences").replace(/\n/g,"\r\n");
    await setupNative(raw,"header-last","<?>",async({runAndWaitForPickStart,doc,emit,proof,patches})=>{
      const request=await runAndWaitForPickStart().then(message=>{
        if(!message?.graphSnapshot) throw new Error("Missing exact CRLF transformation cell");
        return message;
      });
      const normalizedFrom=raw.slice(0,proof.from).replace(/\r\n/g,"\n").length;
      expect(request.targetProof).toMatchObject({ oldText:"<?>",range:{from:normalizedFrom,to:normalizedFrom+3},multiplicity:"single" });
      const started=request.graphSnapshot!.result;
      expect(started.candidateReferences).toContainEqual({base:"B"});
      await emit(started);
      await emit({...started,status:"confirmed",resultKind:"geometry",references:[{base:"B"}]});
      await vi.waitFor(()=>expect(patches).toEqual([{...proof,text:"B"}]));
      expect(doc.getText()).toBe(raw.replace("<?>","B"));
    });
  });

  it("does not commit a reflected result from an invalid real axis",async()=>{
    const raw=body("mirrorMove A(axis1: LaterB, axis2: <?>)").replace("x:0,y:10","x:28,y:0");
    await setupNative(raw,"axis2","<?>",async({runAndWaitForPickStart,doc,emit,patches,rust})=>{
      const started=await runAndWaitForPickStart().then(message=>{
        if(!message?.graphSnapshot) throw new Error("Missing exact named axis point slot");
        return message.graphSnapshot.result;
      });
      expect(started.candidateReferences).toContainEqual({base:"Later"});
      await emit(started);
      let rustError=false;
      mocks.evaluateRust=async input=>{
        const result=await rust.evaluateInput(input);
        rustError ||= result.errors.length>0;
        return result;
      };
      await emit({...started,status:"confirmed",resultKind:"geometry",references:[{base:"Later"}]});
      await vi.waitFor(()=>expect(patches.length+mocks.showErrorMessage.mock.calls.length).toBeGreaterThan(0));
      expect(rustError).toBe(true);
      expect(patches).toEqual([]);
      expect(doc.getText()).toBe(raw);
    });
  });

  it.each([
    { operation:"move", raw:"move <?>(from: LaterB, to: Later)", order:["A"], x:38,y:-10, bX:10,bY:10 },
    { operation:"mirrorMove", raw:"mirrorMove <?>(axis1: LaterB, axis2: Later)", order:["A"],
      x:14.072398190045249,y:11.402714932126695,bX:10,bY:10 },
    { operation:"move", raw:"move [B, A, <?>](from: LaterB, to: Later)", order:["B","A","A"],x:66,y:-20,bX:38,bY:0 },
    { operation:"mirrorMove", raw:"mirrorMove [B, A, <?>](axis1: LaterB, axis2: Later)", order:["B","A","A"],
      x:10,y:0,bX:7.737556561085974,bY:3.6651583710407243 }
  ] as const)("confirms $operation single value or nonpalindromic ordinal list $order",async({operation,raw,order,x,y,bX,bY})=>{
    const source=body(raw);
    await setupNative(source,"header-last","<?>",async({runAndWaitForPickStart,doc,proof,emit,patches,host,rust})=>{
      const request=await runAndWaitForPickStart().then(candidate=>{
        if(!candidate?.graphSnapshot?.stageHeaderFrame)throw new Error("No authoritative private marker frame");
        return candidate;
      });
      expect(request.targetProof).toMatchObject({range:proof,oldText:"<?>",syntax:"transformationTarget",multiplicity:"single"});
      const started=request.graphSnapshot!.result;
      expect(started.candidateReferences).toContainEqual({base:"A"});
      await emit(started);
      await emit({...started,status:"confirmed",resultKind:"geometry",references:[{base:"A"}]});
      await vi.waitFor(()=>expect(patches).toEqual([{...proof,text:"A"}]));
      expect(doc.getText()).toBe(source.slice(0,proof.from)+"A"+source.slice(proof.to));
      const complete=await vi.waitFor(async()=>{
        const result=(await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument))?.compiled;
        if(!result||!isLastGoodDslDocument(result))throw new Error("Canonical whole-target edit did not compile");
        return result;
      });
      const a=complete.document.elements.find(element=>element.name==="A")!;
      const b=complete.document.elements.find(element=>element.name==="B")!;
      expect(a.id).not.toBe(b.id);
      const ownerIds={A:a.id,B:b.id};
      const recipes=complete.runtimeTransformationRecipes??complete.transformationRecipes??[];
      expect(recipes).toHaveLength(1);
      expect(recipes[0]?.construction).toBe(operation);
      expect(recipes[0]?.targets.map((target,ordinal)=>[ordinal,target.ownerId]))
        .toEqual(order.map((name,ordinal)=>[ordinal,ownerIds[name]]));
      const evaluation=evaluationPayloadToResult(await rust.evaluate(complete.document.elements,
        buildEvaluationOptions({compiledDocument:complete,evaluationLimitIndex:undefined})));
      expect(evaluation.errors).toEqual([]);
      for(const [name,wantX,wantY] of [["After",x,y],["AfterB",bX,bY]] as const){
        const element=complete.document.elements.find(item=>item.name===name)!;
        const result=evaluation.computedGeometry.get(element.id);
        if(result?.kind!=="point")throw new Error("Missing production Rust dependent");
        expect(result.x).toBeCloseTo(wantX);expect(result.y).toBeCloseTo(wantY);
      }
    });
  });

  it.each([["root", 0], ["root",1], ["module",0], ["module", 1]] as const)("#2609 starts and commits concrete multiline %s Edge endpoint %i", async (mode, ordinal) => {
    const old = ordinal === 0 ? "Outer::Seam::A#end" : "Seam::B#start";
    const replacement = ordinal === 0 ? "C" : "D";
    const endpoint = ordinal === 0 ? "end" : "start";
    const sibling = ordinal === 0 ? "B" : "A";
    const lineEnds = [["A", "end", 10, 0], ["B", "start", 8, -2], ["C", "end", 10, 2], ["D", "start", 6, -2]] as const;
    const probes = (stage: "Pre" | "Post") => lineEnds.map(([name, end]) =>
      `point ${stage}${name} = offset(from: ${name}#${end}, dx: 0, dy: 0)`);
    const source = [
      "nui 1", ...(mode === "module" ? ["module Draft() {"] : []),
      "namespace Outer {", "namespace Seam {",
      "line A = segment(start: (0,0),end: (10,0))",
      "line B = segment(start: (8,-2),end: (8,6))",
      "line C = segment(start: (0,2),end: (10,2))",
      "line D = segment(start: (6,-2),end: (6,6))",
      ...probes("Pre"),
      "edge [", "  Outer::Seam::A#end, // preserve", "  Seam::B#start", "](index: 0)",
      ...probes("Post"),
      "}", "}", ...(mode === "module" ? ["}", "example {", "instance Demo = Draft()", "}"] : [])
    ].join("\n");
    await setupNative(source, "concrete-edge", old, async ({ runAndWaitForPickStart, proof, doc, host, emit, patches, rust, pickListenerCount, waitForPickRetirement }) => {
      const start = async (previousRequest?: number) => {
        const request = await runAndWaitForPickStart().then(next=>{
          if (!next || next.mode !== "target-bound" || next.requestId === previousRequest || next.graphSnapshot?.result.status !== "started") throw new Error("Expected a current endpoint Pick frame: " +
            JSON.stringify({ mode: next?.mode, targetProof: next?.targetProof, warnings: mocks.showWarningMessage.mock.calls }));
          return next;
        });
        expect(request.targetProof).toMatchObject({ range: proof, oldText: old, role: "endpoint", multiplicity: "single" });
        const before = (await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument))?.compiled;
        if (!before || !isLastGoodDslDocument(before)) throw new Error("Expected the current concrete Edge snapshot");
        const beforeEvaluation = evaluationPayloadToResult(await rust.evaluate(before.document.elements,
          buildEvaluationOptions({ compiledDocument: before, evaluationLimitIndex: undefined })));
        const started = startVscodeReferencePickCanvasSession({
          request, authoritativeDocumentUri: doc.uri.toString(), authoritativeDocumentVersion: doc.version,
          source: { normalizedSource: before.spans.sourceMap.source, sourceRevision: before.spans.sourceMap.sourceRevision },
          compiled: before, evaluation: beforeEvaluation, evaluationIsCurrent: true
        }).result;
        if (started.status !== "started") throw new Error("Concrete Edge Canvas session: " + started.status);
        checkEvaluatedEndpoints(before, beforeEvaluation, false);
        const actual=request.graphSnapshot!.result;
        expect(actual.status).toBe("started");
        expect(actual.candidateReferences).toEqual(started.candidateReferences);
        return actual;
      };
      const checkEvaluatedEndpoints = (
        compiled: NonNullable<Awaited<ReturnType<typeof host.languageSemanticSnapshotFor>>>["compiled"],
        evaluation: ReturnType<typeof evaluationPayloadToResult>,
        edited: boolean
      ) => {
        if (!compiled || !isLastGoodDslDocument(compiled)) throw new Error("Missing current compiled Edge");
        expect(evaluation.errors).toEqual([]);
        // Pre probes consume authored endpoints. Post probes consume the stage
        // after this Edge; both selected owners meet at its intersection.
        const targets = edited ? (ordinal === 0 ? ["C", "B"] : ["A", "D"]) : ["A", "B"];
        const intersection = edited ? (ordinal === 0 ? [8, 2] : [6, 0]) : [8, 0];
        for (const [name, , x, y] of lineEnds) {
          for (const stage of ["Pre", "Post"] as const) {
            const element = compiled.document.elements.find(item => item.name === stage + name);
            if (!element) throw new Error(`Missing ${stage}${name} probe`);
            const [expectedX, expectedY] = stage === "Post" && targets.includes(name) ? intersection : [x, y];
            expect(evaluation.computedGeometry.get(element.id), stage + name)
              .toMatchObject({ kind: "point", x: expectedX, y: expectedY });
          }
        }
      };
      const idle=pickListenerCount();
      const canceled = await start();
      await emit(canceled);
      const canceledRetired=waitForPickRetirement(idle);await emit({ ...canceled, status: "canceled" });await canceledRetired;
      const canceledCandidate = canceled.candidateReferences.find(ref =>
        ref.base.split("::").at(-1) === replacement && ref.pointKey === endpoint);
      expect(canceledCandidate).toBeDefined();
      await emit({ ...canceled, status: "confirmed", resultKind: "geometry", references: [canceledCandidate!] });
      expect(patches).toEqual([]);
      expect(doc.getText()).toBe(source);
      const started = await start(canceled.requestId);
      expect(started.candidateReferences.some(ref => ref.base.split("::").at(-1) === sibling)).toBe(false);
      const selected = started.candidateReferences.find(ref => ref.base.split("::").at(-1) === replacement && ref.pointKey === endpoint);
      expect(selected).toBeDefined();
      await emit(started);
      const retired=waitForPickRetirement(idle);await emit({ ...started, status: "confirmed", resultKind: "geometry", references: [selected] });
      await retired;expect(patches).toEqual([{ ...proof, text: selected!.base + "#" + endpoint }]);
      expect(doc.getText()).toBe(source.replace(old, selected!.base + "#" + endpoint));
      const compiled = await vi.waitFor(async () => {
        const value = (await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument))?.compiled;
        if (!value || !isLastGoodDslDocument(value) || value.spans.sourceMap.source !== doc.getText()) {
          throw new Error("Expected the edited exact Edge snapshot");
        }
        return value;
      });
      const evaluation = evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,
        buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined })));
      checkEvaluatedEndpoints(compiled, evaluation, true);
    });
  });

  it.each([
    { key: "header-last", operation: "edge [A#end, <?>](index: 0)" },
    { key: "header-first", operation: "edge [<?>, <?>](index: 0)" },
    { key: "header-last", operation: "edge [<?>, <?>](index: 0)" }
  ])("Edge exact $key cell in $operation is independently owned", async ({key,operation})=>{
    await setupNative(body(operation),key,"<?>",async({runAndWaitForPickStart,proof,doc,host})=>{
      const semantic=await host.unassignedReferencePickSemanticSnapshotFor(doc as unknown as vscode.TextDocument,proof.to);
      const started=await runAndWaitForPickStart().then(message=>{
        if(!semantic||!message?.graphSnapshot?.stageHeaderFrame) throw new Error("Missing exact Edge stage authority");
        return message;
      });
      expect(started.targetProof).toMatchObject({range:proof,oldText:"<?>",multiplicity:"single",role:"endpoint"});
    });
  });

  it.each([[0,1],[1,0]] as const)("Edge slot order %j preserves canonical distinct owners", async (first, second)=>{
    const source=body("edge [<?>, <?>](index: 0) // retain this <?> comment")
      .replace("edge [", "line C = segment(start:(10,0),end:(25,25))\nedge [");
    await setupNative(source,first===0?"header-first":"header-last","<?>",async({runAndWaitForPickStart,doc,host,editor,emit,patches,rust,acknowledge,undo})=>{
      let previousRequest:number|undefined;
      let preFinal=source;
      for(const [turn,ordinal] of [first,second].entries()){
        const line=doc.getText().split("\n").find(item=>item.startsWith("edge "))!;
        const statementFrom=doc.getText().indexOf(line);
        const cells=line.slice(line.indexOf("[")+1,line.indexOf("]")).split(",");
        const cell= cells[ordinal]!;
        expect(cell.trim()).toBe("<?>");
        const from=statementFrom+line.indexOf("[")+1+(ordinal===0?0:cells[0]!.length+1)+cell.indexOf("<?>");
        const to=from+3;
        const anchor=doc.positionAt(from),active=doc.positionAt(to);
        Object.assign(editor.selection,{anchor,active,start:anchor,end:active,isEmpty:false});
        await acknowledge();
        const message=await runAndWaitForPickStart().then(request=>{
          if(!request?.graphSnapshot?.stageHeaderFrame||request.requestId===previousRequest)throw new Error("No exact ordinal packet");
          return request;
        });
        previousRequest=message.requestId;
        expect(message.targetProof).toMatchObject({range:{from,to},role:"endpoint",oldText:"<?>",multiplicity:"single"});
        const started=message.graphSnapshot!.result;
        const selected={base:ordinal===0?"A":"B",pointKey:"end"};
        expect(started.candidateReferences).toContainEqual(selected);
        expect(started.candidateReferences).toContainEqual({base:"C",pointKey:"start"});
        expect(started.candidateReferences.every(item=>item.pointKey==="start"||item.pointKey==="end")).toBe(true);
        if(turn===0) {
          expect(started.candidateReferences).toContainEqual({base:"A",pointKey:"end"});
          const overlap=message.graphSnapshot!.session.candidates.flatMap(owner=>owner.options.flatMap(option=>
            option.kind==="point"&&option.point.x===10&&option.point.y===0?[option.reference]:[]));
          expect(overlap).toEqual(expect.arrayContaining([{base:"A",pointKey:"end"},{base:"C",pointKey:"start"}]));
        } else {
          const sibling=first===0?"A":"B";
          expect(started.candidateReferences.every(item=>item.base!==sibling)).toBe(true);
          preFinal=doc.getText();
        }
        const formal=compileDslDocument(doc.getText(),{sourcePurpose:"formal-output",stagedRootScalarReferenceRoles:true});
        expect(formal.document).toBeNull();
        await emit(started);
        await emit({...started,status:"confirmed",resultKind:"geometry",references:[selected]});
        await vi.waitFor(()=>expect(patches[turn]).toEqual({from,to,text:selected.base+"#end"}));
        expect(doc.getText()).toContain("// retain this <?> comment");
      }
      expect(doc.getText()).toContain("edge [A#end, B#end](index: 0)");
      const final=await vi.waitFor(async()=>{
        const value=(await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument))?.compiled;
        if(!value||!isLastGoodDslDocument(value))throw new Error("Completed Edge did not regain formal authority");
        return value;
      });
      const evaluated=evaluationPayloadToResult(await rust.evaluate(final.document.elements,
        buildEvaluationOptions({compiledDocument:final,evaluationLimitIndex:undefined})));
      expect(evaluated.errors).toEqual([]);
      for(const name of ["After","AfterB"]){
        expect(evaluated.computedGeometry.get(final.document.elements.find(element=>element.name===name)!.id))
          .toMatchObject({kind:"point",x:10,y:0});
      }
      const formal=compileDslDocument(doc.getText(),{sourcePurpose:"formal-output",stagedRootScalarReferenceRoles:true});
      expect(formal.document).not.toBeNull();
      await undo();
      expect(doc.getText()).toBe(preFinal);
      await vi.waitFor(async()=>expect(await host.unassignedReferencePickSemanticSnapshotFor(
        doc as unknown as vscode.TextDocument,preFinal.indexOf("<?>")+3)).not.toBeNull());
      expect(patches).toHaveLength(2);
    });
  });

  it("rejects canceled and previous-ordinal Edge authority, then resumes from saved Source",async()=>{
    const testDir=realpathSync(await mkdtemp(join(tmpdir(),"e70-save-")));
    const file=join(testDir,"edge.nui");
    try {
      const raw=body("edge [<?>, <?>](index: 0)");
      await writeFile(file,raw);
      let firstRequest: NonNullable<Extract<ExtensionToVscodeMessage,{type:"referencePickStartRequest"}>["graphSnapshot"]>["result"]|undefined;
      let beforeReopen="";
      let original:TestDocument|undefined;
      await setupNative(raw,"header-first","<?>",async({runAndWaitForPickStart,doc,emit,patches})=>{
        original=doc;
        const pick=async(previous?:number)=>{
          return runAndWaitForPickStart().then(message=>{
            if(!message?.graphSnapshot?.stageHeaderFrame||message.requestId===previous)throw new Error("Missing current Edge header");
            return message.graphSnapshot.result;
          });
        };
        const cancel=await pick();
        await emit(cancel);
        await emit({...cancel,status:"canceled"});
        await emit({...cancel,status:"confirmed",resultKind:"geometry",references:[{base:"A",pointKey:"end"}]});
        expect(patches).toEqual([]);
        firstRequest=await pick(cancel.requestId);
        await emit(firstRequest);
        await emit({...firstRequest,status:"confirmed",resultKind:"geometry",references:[{base:"A",pointKey:"end"}]});
        await vi.waitFor(()=>expect(patches).toHaveLength(1));
        beforeReopen=doc.getText();
        await writeFile(file,beforeReopen);
      },file);
      await setupNative(beforeReopen,"header-last","<?>",async({runAndWaitForPickStart,doc,emit,patches,proof})=>{
        expect(doc).not.toBe(original);
        expect(doc.uri.toString()).toBe(original!.uri.toString());
        const started=await runAndWaitForPickStart().then(message=>{
          if(!message?.graphSnapshot?.stageHeaderFrame)throw new Error("Missing fresh saved Edge header");
          return message.graphSnapshot.result;
        });
        // A previous host can reissue a small request ID; the exact ordinal
        // and changed Source are still distinct from its old proof.
        expect(started.targetProof?.range).toEqual(proof);
        expect(started.targetProof?.range).not.toEqual(firstRequest?.targetProof?.range);
        await emit(started);
        await emit({...firstRequest!,status:"confirmed",resultKind:"geometry",references:[{base:"A",pointKey:"start"}]});
        expect(patches).toEqual([]);
        // Open fresh after the rejected receipt, prove disabled sibling and commit B only.
        const latest=await runAndWaitForPickStart().then(message=>{
          if(!message?.graphSnapshot?.stageHeaderFrame||message.requestId===started.requestId)throw new Error("Cannot restart saved Edge Pick");
          return message.graphSnapshot.result;
        });
        expect(latest.candidateReferences.every(item=>item.base!=="A")).toBe(true);
        await emit(latest);
        await emit({...latest,status:"confirmed",resultKind:"geometry",references:[{base:"B",pointKey:"end"}]});
        await vi.waitFor(()=>expect(patches).toEqual([{...proof,text:"B#end"}]));
        expect(doc.getText()).toContain("edge [A#end, B#end](index: 0)");
      },file);
    }finally {await rm(testDir,{recursive:true,force:true});}
  });

});

  it.each([
    { variant: "complete", withImport: true },
    { variant: "anchor", withImport: true },
    { variant: "anchor", withImport: false }
  ] as const)("#2570 Text anchor $variant registered Pick with saved import $withImport", async ({variant,withImport}) => {
    const folder = realpathSync(await mkdtemp(join(tmpdir(), "nui-text-2570-")));
    const rootPath = join(folder, "root.nui"), libPath = join(folder, "lib.nui");
    const src = [
      "nui 1", ...(withImport?['import "./lib.nui" as lib']:[]), "point A = coordinate(x:0,y:0)", "point B = coordinate(x:40,y:0)",
      `text T = label(text: "literal <?>", anchor: ${variant === "anchor" ? "<?>" : "A"}, size: 3)`,
      "point Independent = coordinate(x:5,y:31)", ...(withImport?["instance Unrelated = lib::Keep()"]:[]), ""
    ].join("\n");
    const reg = createOpenDocumentAnalysisRegistry({ stagedRootScalarReferenceRoles: true });
    const host = createVscodeModuleMultiDocumentHost(reg, true);
    const rust = createRustStdioParityClient(process.cwd(), {prebuiltBinaryPath: inject("rustStdioParityBinaryPath" as never) as unknown as string});
    let panel: TestPanel | undefined;
    try {
      await writeFile(rootPath, src);
      await writeFile(libPath, "nui 1\nexport module Keep() {\n point Saved = coordinate(x:89,y:91)\n}\n");
      const doc = documentFor(rootPath, `file://${rootPath}`, src); doc.languageId = "nui";
      const editor = editorFor(doc);
      const from = src.indexOf("anchor: ") + "anchor: ".length;
      const value = variant === "anchor" ? "<?>" : "A";
      const a = doc.positionAt(from), b = doc.positionAt(from + value.length);
      Object.assign(editor.selection, {anchor:a, active:b, start:a, end:b, isEmpty:false});
      editor.selections=[editor.selection];
      mocks.evaluateRust = rust.evaluateInput;
      setup(false, editor, [doc], undefined, () => {reg.start(); host.start();},
        (context, focus) => {context.subscriptions.push(reg); activate(context, focus, reg);});
      mocks.showTextDocument.mockResolvedValue(editor);
      const patches:{from:number;to:number;text:string}[]=[];
      editor.edit.mockImplementation(async (callback, options) => {
        expect(options).toEqual({undoStopBefore:true, undoStopAfter:true});
        editor.editBuilder.replace.mockClear();
        callback(editor.editBuilder);
        expect(editor.editBuilder.replace).toHaveBeenCalledTimes(1);
        const [range,text] = editor.editBuilder.replace.mock.calls[0]!;
        const edit = {from:doc.offsetAt(range.start),to:doc.offsetAt(range.end),text};
        patches.push(edit);
        doc.setSourceText(doc.getText().slice(0,edit.from)+edit.text+doc.getText().slice(edit.to));
        doc.version++;
        emitDocumentChange(doc);
        return true;
      });
      const canvas = panel = openPanelFor(editor);
      canvas.webview.postMessage.mockResolvedValue(true);
      const handle = messageHandlerFor(canvas);
      const listeners=new Set<(message:unknown)=>unknown>();
      canvas.webview.onDidReceiveMessage.mockImplementation(listener=>{
        listeners.add(listener);return {dispose:()=>listeners.delete(listener)};
      });
      const emit=async(data:unknown)=>{for(const listener of [...listeners])await listener(JSON.parse(JSON.stringify(data)));};
      await handle({type:"webviewReady"});
      await vi.waitFor(() => expect(host.diagnosticsStateFor(doc as unknown as vscode.TextDocument).status).toBe("current"));
      await handle({type:"webviewAuthoritativeDocumentReady",documentVersion:doc.version});
      const semantic = variant === "complete"
        ? await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument)
        : await host.unassignedReferencePickSemanticSnapshotFor(doc as unknown as vscode.TextDocument, from + value.length);
      const request=await runAndWaitForRegisteredPickStart(canvas,commandHandlerFor("nuinuiCAD.pickReferenceFromCanvas")!).then(started=>{
        if (!started?.graphSnapshot) throw new Error("Missing exact registered current Text anchor request");
        expect(started.targetProof).toMatchObject({expectedGeometryInterface:"point",oldText:value,range:{from,to:from+value.length}});
        return started;
      });
      const asserted=variant==="complete"?semantic?.compiled:semantic?.compiled.unassignedReferenceDraft?.compiled;
      if(!asserted||!isLastGoodDslDocument(asserted))throw new Error("Missing current independent Text draft");
      expect(asserted.document.elements.map(element=>element.name)).toContain("Independent");
      const evaluate=async (compiled:typeof asserted)=>{
        const result=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,
          buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
        expect(result.errors).toEqual([]);
        return result;
      };
      const result=await evaluate(asserted);
      const label=()=>[...result.computedGeometry.values()].find(item=>item.name==="T");
      if(variant==="complete"){
        expect(label()).toMatchObject({kind:"text",text:"literal <?>",anchor:{x:0,y:0}});
      }else{
        expect(label()).toBeUndefined();
        expect(compileDslDocument(src,{sourcePurpose:"formal-output"}).document).toBeNull();
        const started=request.graphSnapshot!.result;
        expect(started.candidateReferences).toContainEqual({base:"B"});
        expect(started.candidateReferences).not.toContainEqual({base:"T"});
        await emit(started);
        await emit({...started,status:"confirmed",resultKind:"geometry",references:[{base:"B"}]});
        await vi.waitFor(()=>expect(patches).toEqual([{from,to:from+3,text:"B"}]));
        expect(doc.getText()).toBe(src.slice(0,from)+"B"+src.slice(from+3));
        const finished=await vi.waitFor(async()=>{
          const compiled=(await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument))?.compiled;
          if(!compiled||!isLastGoodDslDocument(compiled))throw new Error("Repaired Text not current");
          return compiled;
        });
        expect([...(await evaluate(finished)).computedGeometry.values()].find(item=>item.name==="T"))
          .toMatchObject({kind:"text",text:"literal <?>",anchor:{x:40,y:0}});
      }
    } finally {
      panel?.dispose(); host.dispose(); reg.dispose(); await rust.dispose(); await rm(folder,{recursive:true,force:true});
    }
  });

  it.each(["forward","reverse","cancel","wrong-kind","bad-sibling","stale"] as const)("#2570 registered Text length receiver %s", async (variant) => {
    const folder = realpathSync(await mkdtemp(join(tmpdir(), "nui-text-2570-")));
    const rootPath = join(folder, "root.nui");
    const src = [
      "nui 1", "point A = coordinate(x:0,y:0)", "point B = coordinate(x:40,y:0)",
      "line L = segment(start:A,end:B)",
      variant === "bad-sibling"
        ? 'text T = label(text: "literal <?> / ${<?>#length} / ${A#length}", anchor: A, size: 3)'
        : 'text T = label(text: "literal <?> / ${<?>#length} / ${<?>#length}", anchor: A, size: 3)',
      "point Independent = coordinate(x:5,y:31)", ""
    ].join("\n");
    const reg = createOpenDocumentAnalysisRegistry({ stagedRootScalarReferenceRoles: true });
    const host = createVscodeModuleMultiDocumentHost(reg, true);
    const rust = createRustStdioParityClient(process.cwd(), {prebuiltBinaryPath: inject("rustStdioParityBinaryPath" as never) as unknown as string});
    let panel: TestPanel | undefined;
    try {
      await writeFile(rootPath, src);
      const doc = documentFor(rootPath, `file://${rootPath}`, src); doc.languageId = "nui";
      const editor = editorFor(doc);
      mocks.evaluateRust = rust.evaluateInput;
      setup(false, editor, [doc], undefined, () => {reg.start(); host.start();},
        (context, focus) => {context.subscriptions.push(reg); activate(context, focus, reg);});
      mocks.showTextDocument.mockResolvedValue(editor);
      const patches:{from:number;to:number;text:string}[]=[];
      editor.edit.mockImplementation(async(callback, options)=>{
        expect(options).toEqual({undoStopBefore:true,undoStopAfter:true});
        editor.editBuilder.replace.mockClear();
        callback(editor.editBuilder);
        expect(editor.editBuilder.replace).toHaveBeenCalledTimes(1);
        const [range, text]=editor.editBuilder.replace.mock.calls[0]!;
        const change={from:doc.offsetAt(range.start),to:doc.offsetAt(range.end),text};
        patches.push(change);
        doc.setSourceText(doc.getText().slice(0,change.from)+text+doc.getText().slice(change.to));
        doc.version++;
        emitDocumentChange(doc);
        return true;
      });
      const canvas = panel = openPanelFor(editor);
      canvas.webview.postMessage.mockResolvedValue(true);
      const handle = messageHandlerFor(canvas);
      const listeners=new Set<(message:unknown)=>unknown>();
      canvas.webview.onDidReceiveMessage.mockImplementation(listener=>{
        listeners.add(listener);return {dispose:()=>listeners.delete(listener)};
      });
      const emit=async(data:unknown)=>{for(const listener of [...listeners])await listener(JSON.parse(JSON.stringify(data)));};
      const messages = () => canvas.webview.postMessage.mock.calls.map(([value]) => value as ExtensionToVscodeMessage);
      await handle({type:"webviewReady"});
      await vi.waitFor(() => expect(host.diagnosticsStateFor(doc as unknown as vscode.TextDocument).status).toBe("current"));
      await handle({type:"webviewAuthoritativeDocumentReady",documentVersion:doc.version});
      for (let turn=0; turn<2; turn++) {
        const before=doc.getText();
        const opening=turn===0 && variant==="reverse" ? before.lastIndexOf("${<?>#length}") : before.indexOf("${<?>#length}");
        const from=opening+2, to=from+3;
        const anchor=doc.positionAt(from),active=doc.positionAt(to);
        Object.assign(editor.selection,{anchor,active,start:anchor,end:active,isEmpty:false});
        editor.selections=[editor.selection];
        await vi.waitFor(()=>expect(host.diagnosticsStateFor(doc as unknown as vscode.TextDocument).status).toBe("current"));
        await handle({type:"webviewAuthoritativeDocumentReady",documentVersion:doc.version});
        expect(compileDslDocument(before,{sourcePurpose:"formal-output"}).document).toBeNull();
        if (variant==="bad-sibling") {
          expect(await host.unassignedReferencePickSemanticSnapshotFor(doc as unknown as vscode.TextDocument,to)).toBeNull();
          expect(doc.getText()).toBe(src);
          return;
        }
        const old=messages().findLast(m=>m.type==="referencePickStartRequest")?.requestId;
        const request=await runAndWaitForRegisteredPickStart(canvas,commandHandlerFor("nuinuiCAD.pickReferenceFromCanvas")!).then(m=>{
          if(!m?.graphSnapshot || m.requestId===old)throw Error("Missing exact Length receiver Pick");
          return m;
        });
        expect(request.targetProof).toMatchObject({expectedGeometryInterface:"path",oldText:"<?>",range:{from,to}});
        const started=request.graphSnapshot!.result;
        expect(started.candidateReferences).toContainEqual({base:"L"});
        expect(started.candidateReferences).not.toContainEqual({base:"A"});
        await emit(started);
        if (variant==="stale") {
          doc.setSourceText(src+"// newer source revision\n");
          doc.version++;
          emitDocumentChange(doc);
          await emit({...started,status:"confirmed",resultKind:"geometry",references:[{base:"L"}]});
          expect(patches).toEqual([]);
          expect(doc.getText()).toBe(src+"// newer source revision\n");
          return;
        }
        if (variant==="cancel" || variant==="wrong-kind") {
          await emit(variant==="cancel" ? {...started,status:"canceled"} :
            {...started,status:"confirmed",resultKind:"geometry",references:[{base:"A"}]});
          expect(patches).toEqual([]);
          expect(doc.getText()).toBe(src);
          return;
        }
        await emit({...started,status:"confirmed",resultKind:"geometry",references:[{base:"L"}]});
        await vi.waitFor(()=>expect(patches[turn]).toEqual({from,to,text:"L"}));
        expect(doc.getText()).toBe(before.slice(0,from)+"L"+before.slice(to));
      }
      const done=await vi.waitFor(async()=>{
        const c=(await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument))?.compiled;
        if(!c||!isLastGoodDslDocument(c))throw Error("No complete label");
        return c;
      });
      const result=evaluationPayloadToResult(await rust.evaluate(done.document.elements,
        buildEvaluationOptions({compiledDocument:done,evaluationLimitIndex:undefined})));
      expect(result.errors).toEqual([]);
      expect([...result.computedGeometry.values()].find(g=>g.name==="T"))
        .toMatchObject({kind:"text",text:"literal <?> / 40 / 40"});
    } finally {
      panel?.dispose(); host.dispose(); reg.dispose(); await rust.dispose(); await rm(folder,{recursive:true,force:true});
    }
  });

  it.each(["anchor-first","length-first","bad-anchor","bad-length"] as const)("#2570 registered anonymous Text anchor and length receiver %s", async (variant) => {
    const folder = realpathSync(await mkdtemp(join(tmpdir(), "nui-text-2570-")));
    const rootPath = join(folder, "root.nui");
    const src = [
      "nui 1", "point A = coordinate(x:0,y:0)", "point B = coordinate(x:40,y:0)",
      "line L = segment(start:A,end:B)",
      'text = label(text: "${<?>#length}\\n改行", anchor: <?>, size: 5)',
      "point Independent = coordinate(x:5,y:31)", ""
    ].join("\n");
    const reg = createOpenDocumentAnalysisRegistry({ stagedRootScalarReferenceRoles: true });
    const host = createVscodeModuleMultiDocumentHost(reg, true);
    const rust = createRustStdioParityClient(process.cwd(), {prebuiltBinaryPath: inject("rustStdioParityBinaryPath" as never) as unknown as string});
    let panel: TestPanel | undefined;
    try {
      await writeFile(rootPath, src);
      const doc = documentFor(rootPath, `file://${rootPath}`, src); doc.languageId = "nui";
      const editor = editorFor(doc);
      let confirming=false, evaluatedBeforeEdit=false;
      mocks.evaluateRust = async input => {
        const payload=await rust.evaluateInput(input);
        if (confirming) {
          evaluatedBeforeEdit ||= [...evaluationPayloadToResult(payload).computedGeometry.values()]
            .some(g=>g.kind==="text" && g.text==="40\n改行");
        }
        return payload;
      };
      setup(false, editor, [doc], undefined, () => {reg.start(); host.start();},
        (context, focus) => {context.subscriptions.push(reg); activate(context, focus, reg);});
      mocks.showTextDocument.mockResolvedValue(editor);
      const patches:{from:number;to:number;text:string}[]=[];
      editor.edit.mockImplementation(async(callback, options)=>{
        expect(options).toEqual({undoStopBefore:true,undoStopAfter:true});
        editor.editBuilder.replace.mockClear();
        callback(editor.editBuilder);
        expect(editor.editBuilder.replace).toHaveBeenCalledTimes(1);
        const [range, text]=editor.editBuilder.replace.mock.calls[0]!;
        const change={from:doc.offsetAt(range.start),to:doc.offsetAt(range.end),text};
        patches.push(change);
        doc.setSourceText(doc.getText().slice(0,change.from)+text+doc.getText().slice(change.to));
        doc.version++;
        emitDocumentChange(doc);
        return true;
      });
      const canvas = panel = openPanelFor(editor);
      canvas.webview.postMessage.mockResolvedValue(true);
      const handle = messageHandlerFor(canvas);
      const listeners=new Set<(message:unknown)=>unknown>();
      canvas.webview.onDidReceiveMessage.mockImplementation(listener=>{
        listeners.add(listener);return {dispose:()=>listeners.delete(listener)};
      });
      const emit=async(data:unknown)=>{for(const listener of [...listeners])await listener(JSON.parse(JSON.stringify(data)));};
      const messages = () => canvas.webview.postMessage.mock.calls.map(([value]) => value as ExtensionToVscodeMessage);
      await handle({type:"webviewReady"});
      await vi.waitFor(() => expect(host.diagnosticsStateFor(doc as unknown as vscode.TextDocument).status).toBe("current"));
      await handle({type:"webviewAuthoritativeDocumentReady",documentVersion:doc.version});
      for (let turn=0; turn<2; turn++) {
        const before=doc.getText();
        const selectAnchor=variant==="anchor-first" || variant==="bad-anchor" ? turn===0 : turn===1;
        const from=selectAnchor ? before.indexOf("anchor: <?>")+"anchor: ".length : before.indexOf("${<?>#length}")+2;
        const to=from+3, candidate=selectAnchor?"A":"L", wrongKind=selectAnchor?"L":"A";
        const anchor=doc.positionAt(from),active=doc.positionAt(to);
        Object.assign(editor.selection,{anchor,active,start:anchor,end:active,isEmpty:false});
        editor.selections=[editor.selection];
        await vi.waitFor(()=>expect(host.diagnosticsStateFor(doc as unknown as vscode.TextDocument).status).toBe("current"));
        await handle({type:"webviewAuthoritativeDocumentReady",documentVersion:doc.version});
        expect(compileDslDocument(before,{sourcePurpose:"formal-output"}).document).toBeNull();
        const draft=(await host.unassignedReferencePickSemanticSnapshotFor(doc as unknown as vscode.TextDocument,to))?.compiled.unassignedReferenceDraft?.compiled;
        if (!draft || !isLastGoodDslDocument(draft)) throw Error("Missing anonymous Text draft");
        const visible=evaluationPayloadToResult(await rust.evaluate(draft.document.elements,
          buildEvaluationOptions({compiledDocument:draft,evaluationLimitIndex:undefined})));
        expect(visible.errors).toEqual([]);
        expect([...visible.computedGeometry.values()].some(g=>g.kind==="text")).toBe(false);
        expect([...visible.computedGeometry.values()]).toContainEqual(expect.objectContaining({name:"Independent",x:5,y:31}));
        const old=messages().findLast(m=>m.type==="referencePickStartRequest")?.requestId;
        const request=await runAndWaitForRegisteredPickStart(canvas,commandHandlerFor("nuinuiCAD.pickReferenceFromCanvas")!).then(m=>{
          if(!m?.graphSnapshot || m.requestId===old)throw Error("Missing exact Length receiver Pick");
          return m;
        });
        expect(request.targetProof).toMatchObject({expectedGeometryInterface:selectAnchor?"point":"path",oldText:"<?>",range:{from,to}});
        const started=request.graphSnapshot!.result;
        expect(started.candidateReferences).toContainEqual({base:candidate});
        expect(started.candidateReferences).not.toContainEqual({base:wrongKind});
        await emit(started);
        if (variant.startsWith("bad-")) {
          await emit({...started,status:"confirmed",resultKind:"geometry",references:[{base:wrongKind}]});
          expect(patches).toEqual([]);
          expect(doc.getText()).toBe(src);
          return;
        }
        confirming=true;
        await emit({...started,status:"confirmed",resultKind:"geometry",references:[{base:candidate}]});
        await vi.waitFor(()=>expect(patches[turn]).toEqual({from,to,text:candidate}));
        confirming=false;
        expect(evaluatedBeforeEdit).toBe(turn===1);
        expect(doc.getText()).toBe(before.slice(0,from)+candidate+before.slice(to));
      }
      const done=await vi.waitFor(async()=>{
        const c=(await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument))?.compiled;
        if(!c||!isLastGoodDslDocument(c))throw Error("No complete label");
        return c;
      });
      const result=evaluationPayloadToResult(await rust.evaluate(done.document.elements,
        buildEvaluationOptions({compiledDocument:done,evaluationLimitIndex:undefined})));
      expect(result.errors).toEqual([]);
      expect([...result.computedGeometry.values()].find(g=>g.kind==="text"))
        .toMatchObject({kind:"text",text:"40\n改行",anchor:{x:0,y:0}});
    } finally {
      panel?.dispose(); host.dispose(); reg.dispose(); await rust.dispose(); await rm(folder,{recursive:true,force:true});
    }
  });

  it.each(["angle-first","text-first","plain","cross","wrong-kind"] as const)("#2570 registered Angle and Text receiver %s", async (variant) => {
    const folder = realpathSync(await mkdtemp(join(tmpdir(), "nui-text-2570-")));
    const rootPath = join(folder, "root.nui");
    const src = [
      "nui 1", "point A = coordinate(x:0,y:0)", "point B = coordinate(x:40,y:0)",
      "line L = segment(start:A,end:B)",
      "const V: number = angle(<?>, B)", "point Offset = coordinate(x:V+2,y:6)",
      'text Plain = label(text: "literal <?>", anchor:B, size:3)',
      ...(variant === "plain" ? [] : [
        variant === "cross" ? 'text T = label(text: "${<?>#length}", anchor: Offset, size:3)'
          : 'text T = label(text: "${<?>#length}", anchor: A, size:3)'
      ]),
      "point Independent = coordinate(x:5,y:31)", ""
    ].join("\n");
    const reg = createOpenDocumentAnalysisRegistry({ stagedRootScalarReferenceRoles: true });
    const host = createVscodeModuleMultiDocumentHost(reg, true);
    const rust = createRustStdioParityClient(process.cwd(), {prebuiltBinaryPath: inject("rustStdioParityBinaryPath" as never) as unknown as string});
    let panel: TestPanel | undefined;
    try {
      await writeFile(rootPath, src);
      const doc = documentFor(rootPath, `file://${rootPath}`, src); doc.languageId = "nui";
      const editor = editorFor(doc);
      const evaluatedDuringConfirmation: {angle: boolean; text: boolean}[] = [];
      let confirming = false;
      mocks.evaluateRust = async (input) => {
        const payload = await rust.evaluateInput(input);
        if (confirming) {
          const names = new Set([...evaluationPayloadToResult(payload).computedGeometry.values()].map(element => element.name));
          evaluatedDuringConfirmation.push({angle:names.has("Offset"), text:names.has("T")});
        }
        return payload;
      };
      setup(false, editor, [doc], undefined, () => {reg.start(); host.start();},
        (context, focus) => {context.subscriptions.push(reg); activate(context, focus, reg);});
      mocks.showTextDocument.mockResolvedValue(editor);
      const patches:{from:number;to:number;text:string}[]=[];
      editor.edit.mockImplementation(async(callback, options)=>{
        expect(options).toEqual({undoStopBefore:true,undoStopAfter:true});
        editor.editBuilder.replace.mockClear();
        callback(editor.editBuilder);
        expect(editor.editBuilder.replace).toHaveBeenCalledTimes(1);
        const [range, text]=editor.editBuilder.replace.mock.calls[0]!;
        const change={from:doc.offsetAt(range.start),to:doc.offsetAt(range.end),text};
        patches.push(change);
        doc.setSourceText(doc.getText().slice(0,change.from)+text+doc.getText().slice(change.to));
        doc.version++;
        emitDocumentChange(doc);
        return true;
      });
      const canvas = panel = openPanelFor(editor);
      canvas.webview.postMessage.mockResolvedValue(true);
      const handle = messageHandlerFor(canvas);
      const listeners=new Set<(message:unknown)=>unknown>();
      canvas.webview.onDidReceiveMessage.mockImplementation(listener=>{
        listeners.add(listener);return {dispose:()=>listeners.delete(listener)};
      });
      const emit=async(data:unknown)=>{for(const listener of [...listeners])await listener(JSON.parse(JSON.stringify(data)));};
      const messages = () => canvas.webview.postMessage.mock.calls.map(([value]) => value as ExtensionToVscodeMessage);
      await handle({type:"webviewReady"});
      await vi.waitFor(() => expect(host.diagnosticsStateFor(doc as unknown as vscode.TextDocument).status).toBe("current"));
      await handle({type:"webviewAuthoritativeDocumentReady",documentVersion:doc.version});
      const steps = variant === "plain" ? ["angle"] : variant === "text-first" ? ["text","angle"] : ["angle","text"];
      const assertRuntime = async (c: CompiledDslDocument, angle: boolean, text: boolean) => {
        if (!isLastGoodDslDocument(c)) throw Error("Missing mixed runtime");
        const out=evaluationPayloadToResult(await rust.evaluate(c.document.elements,
          buildEvaluationOptions({compiledDocument:c,evaluationLimitIndex:undefined})));
        expect(out.errors).toEqual([]);
        const elements = new Map([...out.computedGeometry.values()].map(g=>[g.name,g]));
        expect(elements.get("Plain")).toMatchObject({kind:"text",text:"literal <?>"});
        expect(elements.get("Independent")).toMatchObject({kind:"point",x:5,y:31});
        expect(elements.get("L")).toMatchObject({kind:"line",start:{x:0,y:0},end:{x:40,y:0}});
        if (angle) expect(elements.get("Offset")).toMatchObject({kind:"point",x:2,y:6});
        else expect(elements.has("Offset")).toBe(false);
        if (text) expect(elements.get("T")).toMatchObject({kind:"text",text:"40"});
        else expect(elements.has("T")).toBe(false);
      };
      let angleDone = false, textDone = false;
      for (const [turn, step] of steps.entries()) {
        const before=doc.getText(), isAngle=step==="angle";
        const from=isAngle?before.indexOf("angle(<?>")+6:before.indexOf("${<?>#length}")+2, to=from+3;
        const anchor=doc.positionAt(from),active=doc.positionAt(to);
        Object.assign(editor.selection,{anchor,active,start:anchor,end:active,isEmpty:false});
        editor.selections=[editor.selection];
        await vi.waitFor(()=>expect(host.diagnosticsStateFor(doc as unknown as vscode.TextDocument).status).toBe("current"));
        await handle({type:"webviewAuthoritativeDocumentReady",documentVersion:doc.version});

        if (variant==="cross") {
          expect(await host.unassignedReferencePickSemanticSnapshotFor(doc as unknown as vscode.TextDocument,to)).toBeNull();
          expect(await host.unassignedReferencePickSemanticSnapshotFor(doc as unknown as vscode.TextDocument,before.indexOf("${<?>#length}")+3)).toBeNull();
          await commandHandlerFor("nuinuiCAD.pickReferenceFromCanvas")!();
          expect(messages().some(m=>m.type==="referencePickStartRequest")).toBe(false);
          expect(patches).toEqual([]);
          expect(doc.getText()).toBe(src);
          return;
        }
        const semantic = await host.unassignedReferencePickSemanticSnapshotFor(doc as unknown as vscode.TextDocument,to);
        const projected = semantic?.compiled.unassignedReferenceDraft?.compiled;
        if (!projected) throw Error("Missing independently projected Angle/Text owners");
        expect(compileDslDocument(before, {sourcePurpose:"formal-output", assignedStatementIds:semantic!.compiled.statementMap?.statementIdByStatementIndex}).document).toBeNull();
        await assertRuntime(projected,angleDone,textDone);
        const old=messages().findLast(m=>m.type==="referencePickStartRequest")?.requestId;
        const request=await runAndWaitForRegisteredPickStart(canvas,commandHandlerFor("nuinuiCAD.pickReferenceFromCanvas")!).then(m=>{
          if(!m?.graphSnapshot || m.requestId===old)throw Error("Missing exact mixed Pick");
          return m;
        });
        const candidate=isAngle?"A":"L", wrongKind=isAngle?"L":"A";
        expect(request.targetProof).toMatchObject({expectedGeometryInterface:isAngle?"point":"path",oldText:"<?>",range:{from,to}});
        const started=request.graphSnapshot!.result;
        expect(started.candidateReferences).toContainEqual({base:candidate});
        expect(started.candidateReferences).not.toContainEqual({base:wrongKind});
        await emit(started);
        if (variant==="wrong-kind") {
          await emit({...started,status:"confirmed",resultKind:"geometry",references:[{base:wrongKind}]});
          expect(patches).toEqual([]);
          expect(doc.getText()).toBe(src);
          return;
        }
        evaluatedDuringConfirmation.length=0;
        confirming=true;
        await emit({...started,status:"confirmed",resultKind:"geometry",references:[{base:candidate}]});
        await vi.waitFor(()=>expect(patches[turn]).toEqual({from,to,text:candidate}));
        confirming=false;
        if (isAngle) angleDone=true; else textDone=true;
        expect(evaluatedDuringConfirmation).toContainEqual({angle:angleDone,text:textDone});
        expect(doc.getText()).toBe(before.slice(0,from)+candidate+before.slice(to));
      }
      const done=await vi.waitFor(async()=>{
        const c=(await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument))?.compiled;
        if(!c||!isLastGoodDslDocument(c))throw Error("No complete label");
        return c;
      });
      await assertRuntime(done,true,variant!=="plain");
      expect(compileDslDocument(doc.getText(), {sourcePurpose:"formal-output",
        assignedStatementIds:done.statementMap.statementIdByStatementIndex}).document).not.toBeNull();
    } finally {
      panel?.dispose(); host.dispose(); reg.dispose(); await rust.dispose(); await rm(folder,{recursive:true,force:true});
    }
  });

  it.each(["complete", "boundary", "source", "linked-boundaries", "off-path", "source-first", "boundary-first"] as const)("#2570 Extract obligation %s registered Pick", async variant => {
    const folder = realpathSync(await mkdtemp(join(tmpdir(), "nui-extract-2570-")));
    const rootPath = join(folder, "root.nui"), libPath = join(folder, "lib.nui");
    const mixed=variant==="source-first"||variant==="boundary-first";
    const sourceHole=mixed||variant==="source";
    const boundaryHole=mixed||variant==="boundary"||variant==="linked-boundaries"||variant==="off-path";
    const src = [
      "nui 1", 'import "./lib.nui" as lib', "point A = coordinate(x:0,y:0)", "point B = coordinate(x:40,y:0)",
      "line L = segment(start:A,end:B)", "point Cut = coordinate(x:20,y:0)", "point Off = coordinate(x:20,y:10)",
      `extract E(source: ${sourceHole ? "<?>" : "L"}, parts:[Top: start..${boundaryHole ? "<?>" : "Cut"}, Bottom: ${variant === "linked-boundaries" ? "<?>" : "Cut"}..end])`,
      "point Upper = offset(from:E.Top#end,dx:1,dy:2)", "point Lower = offset(from:E.Bottom#start,dx:2,dy:3)",
      "point Independent = coordinate(x:5,y:31)", "instance Unrelated = lib::Keep()", ""
    ].join("\n");
    const reg = createOpenDocumentAnalysisRegistry({ stagedRootScalarReferenceRoles: true });
    const host = createVscodeModuleMultiDocumentHost(reg, true);
    const rust = createRustStdioParityClient(process.cwd(), {prebuiltBinaryPath: inject("rustStdioParityBinaryPath" as never) as unknown as string});
    let panel: TestPanel | undefined;
    try {
      await writeFile(rootPath, src);
      await writeFile(libPath, "nui 1\nexport module Keep() {\n point Saved = coordinate(x:89,y:91)\n}\n");
      const doc = documentFor(rootPath, `file://${rootPath}`, src); doc.languageId = "nui";
      const editor = editorFor(doc);
      const from = variant === "complete" ? src.indexOf("..Cut") + 2 : variant === "boundary-first"
        ? src.lastIndexOf("<?>") : src.indexOf("<?>");
      const a = doc.positionAt(from), b = doc.positionAt(from + 3);
      Object.assign(editor.selection, {anchor:a, active:b, start:a, end:b, isEmpty:false});
      if (variant === "linked-boundaries") {
        const last = src.lastIndexOf("<?>");
        const c = doc.positionAt(last), d = doc.positionAt(last+3);
        editor.selections = [editor.selection, {anchor:c,active:d,start:c,end:d,isEmpty:false} as TestEditor["selection"]];
      }
      mocks.evaluateRust = rust.evaluateInput;
      setup(false, editor, [doc], undefined, () => {reg.start(); host.start();},
        (context, focus) => {context.subscriptions.push(reg); activate(context, focus, reg);});
      mocks.showTextDocument.mockResolvedValue(editor);
      const edits: {from:number;to:number;replacement:string}[]=[];
      editor.edit.mockImplementation(async(callback,options)=>{
        expect(options).toEqual({undoStopBefore:true,undoStopAfter:true});
        editor.editBuilder.replace.mockClear();
        callback(editor.editBuilder);
        expect(editor.editBuilder.replace).toHaveBeenCalledTimes(1);
        const [range,replacement]=editor.editBuilder.replace.mock.calls[0]!;
        const from=doc.offsetAt(range.start),to=doc.offsetAt(range.end);
        edits.push({from,to,replacement});
        doc.setSourceText(doc.getText().slice(0,from)+replacement+doc.getText().slice(to));doc.version++;emitDocumentChange(doc);
        return true;
      });
      const canvas = panel = openPanelFor(editor);
      canvas.webview.postMessage.mockResolvedValue(true);
      const handle = messageHandlerFor(canvas);
      const listeners = new Set<(value:unknown)=>unknown>();
      canvas.webview.onDidReceiveMessage.mockImplementation(listener=>{listeners.add(listener);return {dispose:()=>listeners.delete(listener)};});
      const emit=async(value:unknown)=>{for(const listener of [...listeners]) await listener(JSON.parse(JSON.stringify(value)));};
      await handle({type:"webviewReady"});
      await vi.waitFor(() => expect(host.diagnosticsStateFor(doc as unknown as vscode.TextDocument).status).toBe("current"));
      await handle({type:"webviewAuthoritativeDocumentReady",documentVersion:doc.version});
      const semantic = variant === "complete"
        ? await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument)
        : await host.unassignedReferencePickSemanticSnapshotFor(doc as unknown as vscode.TextDocument, from + 3);
      const compiled = semantic?.compiled;
      const expected = variant === "complete" ? compiled : compiled?.unassignedReferenceDraft?.compiled;
      const pick = async (from: number, value: string, kind: "path" | "point", prior?: number) => {
        return runAndWaitForRegisteredPickStart(canvas,commandHandlerFor("nuinuiCAD.pickReferenceFromCanvas")!).then(candidate=>{
          if (!candidate?.graphSnapshot || candidate.requestId===prior) throw new Error("No exact current Extract authority");
          expect(candidate.targetProof).toMatchObject({expectedGeometryInterface:kind,oldText:value,range:{from,to:from+value.length}});
          return candidate;
        });
      };
      if(!expected||!isLastGoodDslDocument(expected))throw new Error("Missing current Extract draft");
      const snapshotNames=expected.document.elements.map(element=>element.name);
      expect(snapshotNames).toEqual(expect.arrayContaining(["Independent","Saved"]));
      expect(snapshotNames.includes("Top")).toBe(variant==="complete");
      expect(snapshotNames.includes("Upper")).toBe(variant==="complete");
      const bottomPresent=variant==="complete"||variant==="boundary"||variant==="off-path";
      expect(snapshotNames.includes("Bottom")).toBe(bottomPresent);
      expect(snapshotNames.includes("Lower")).toBe(bottomPresent);
      const evaluate=async (candidate:typeof expected)=>{
        const evaluation=evaluationPayloadToResult(await rust.evaluate(candidate.document.elements,
          buildEvaluationOptions({compiledDocument:candidate,evaluationLimitIndex:undefined})));
        expect(evaluation.errors).toEqual([]);
        return evaluation;
      };
      await evaluate(expected);
      const bottom=expected.statements.findIndex(item=>item.kind==="element"&&item.extractPart&&item.name==="Bottom");
      const bottomStatement=expected.statements[bottom];
      if(bottomPresent)expect(bottomStatement?.kind==="element"&&bottomStatement.extractPart?.partIndex).toBe(1);
      const retainedBottomId=expected.statementMap.elementIdByStatementIndex.get(bottom);
      if(variant==="complete"){
        await pick(from,"Cut","point");
        return;
      }
      const formal=compileDslDocument(src,{sourcePurpose:"formal-output",stagedRootScalarReferenceRoles:true});
      expect(formal.document).toBeNull();
      if(bottomPresent){
        const {resolveSourceLexicalPath}=await import("@nuinuicad/nui-language");
        const scope=expected.sourceLexicalNamespace!;
        const index=expected.statements.findIndex(item=>item.name==="Independent");
        expect(resolveSourceLexicalPath(scope,index,{absolute:false,segments:["E","Top"]}).kind).not.toBe("resolved");
        expect(resolveSourceLexicalPath(scope,index,{absolute:false,segments:["E","Bottom"]}).kind).toBe("resolved");
      }
      const firstPath=variant==="source"||variant==="source-first";
      const first = await pick(from,"<?>",firstPath?"path":"point");
      const wanted=firstPath?"L":variant==="off-path"?"Off":"Cut";
      const started=first.graphSnapshot!.result;
      expect(started.candidateReferences).toContainEqual({base:wanted});
      expect(started.candidateReferences.some(item=>item.base==="E.Top")).toBe(false);
      await emit(started);
      if(variant==="off-path"){
        let actualRustRefusal=false;
        mocks.evaluateRust=async input=>{
          const result=await rust.evaluateInput(input);
          actualRustRefusal ||= result.errors.length>0;
          return result;
        };
        await emit({...started,status:"confirmed",resultKind:"geometry",references:[{base:wanted}]});
        await vi.waitFor(()=>expect(mocks.showErrorMessage.mock.calls.length+edits.length).toBeGreaterThan(0));
        expect(actualRustRefusal).toBe(true);
        expect(edits).toEqual([]);
        expect(doc.getText()).toBe(src);
        return;
      }
      await emit({...started,status:"confirmed",resultKind:"geometry",references:[{base:wanted}]});
      await vi.waitFor(()=>expect(edits).toEqual([{from,to:from+3,replacement:wanted}]));
      expect(doc.getText()).toBe(src.slice(0,from)+wanted+src.slice(from+3));
      if(variant==="linked-boundaries"){
        expect(doc.getText()).toContain("Bottom: <?>..end");
        const remaining=doc.getText().indexOf("<?>");
        const next=await vi.waitFor(async()=>{
          const candidate=await host.unassignedReferencePickSemanticSnapshotFor(doc as unknown as vscode.TextDocument,remaining);
          const draft=candidate?.compiled.unassignedReferenceDraft?.compiled;
          if(!draft||!isLastGoodDslDocument(draft))throw new Error("Remaining linked cell no longer has current authoring Canvas");
          return draft;
        });
        expect(next.document.elements.map(item=>item.name)).toContain("Top");
        expect(next.document.elements.map(item=>item.name)).not.toContain("Bottom");
        await evaluate(next);
        return;
      }
      if(mixed){
        const text=doc.getText();
        const secondFrom=text.indexOf("<?>");
        const anchor=doc.positionAt(secondFrom),active=doc.positionAt(secondFrom+3);
        Object.assign(editor.selection,{anchor,active,start:anchor,end:active,isEmpty:false});
        editor.selections=[editor.selection];
        await handle({type:"webviewAuthoritativeDocumentReady",documentVersion:doc.version});
        const next=await pick(secondFrom,"<?>",firstPath?"point":"path",first.requestId);
        const secondWanted=firstPath?"Cut":"L";
        const secondResult=next.graphSnapshot!.result;
        expect(secondResult.candidateReferences).toContainEqual({base:secondWanted});
        await emit(secondResult);
        await emit({...secondResult,status:"confirmed",resultKind:"geometry",references:[{base:secondWanted}]});
        await vi.waitFor(()=>expect(edits[1]).toEqual({from:secondFrom,to:secondFrom+3,replacement:secondWanted}));
        expect(doc.getText()).toBe(text.slice(0,secondFrom)+secondWanted+text.slice(secondFrom+3));
      }
      const complete=await vi.waitFor(async()=>{
        const candidate=(await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument))?.compiled;
        if(!candidate||!isLastGoodDslDocument(candidate))throw new Error("Exact completed Extract is not current");
        return candidate;
      });
      const final=await evaluate(complete);
      for(const [name,x,y] of [["Upper",21,2],["Lower",22,3]] as const){
        const id=complete.document.elements.find(element=>element.name===name)!.id;
        expect(final.computedGeometry.get(id)).toMatchObject({kind:"point",x,y});
      }
      if(retainedBottomId)expect(complete.document.elements.find(element=>element.name==="Bottom")?.id).toBe(retainedBottomId);
    } finally {
      panel?.dispose(); host.dispose(); reg.dispose(); await rust.dispose(); await rm(folder,{recursive:true,force:true});
    }
  });

describe("#2570 same-Group registered stage authority", () => {
  const body = (operation: string, inExample = false) => [
    "nui 1", ...(inExample ? ["example {"] : []), "namespace Outer {", "  namespace Inner {",
    "    line A = segment(start:(0,0),end:(10,0))",
    "    point Prior = offset(from:A#end,dx:0,dy:0)", "    "+operation,
    "    point To = coordinate(x:28,y:0)", "    point OwnAfter = offset(from:A#end,dx:0,dy:0)",
    "  }", "  point ParentPoint = coordinate(x:52,y:0)", "  namespace Sibling {", "    line A = segment(start:(0,10),end:(10,10))",
    "    point SiblingAfter = offset(from:A#end,dx:0,dy:0)", "  }", "}",
    "point OutsideAfter = offset(from:Outer::Inner::A#end,dx:0,dy:0)",
    ...(inExample ? ["}"] : []), "point RootPoint = coordinate(x:75,y:0)", ""
  ].join("\n");
  const setupNative = async <R>(raw: string, key: string, value: string, action: (input: {
    run: NonNullable<ReturnType<typeof commandHandlerFor>>;
    replies: () => ExtensionToVscodeMessage[];
    runAndWaitForPickStart:()=>Promise<Extract<ExtensionToVscodeMessage,{type:"referencePickStartRequest"}>>;
    proof: { from: number; to: number };
    doc: TestDocument; editor: TestEditor;
    emit: (data: unknown) => Promise<void>;
    patches: {from: number; to: number; text: string}[];
    host: ReturnType<typeof createVscodeModuleMultiDocumentHost>;
    rust: ReturnType<typeof createRustStdioParityClient>;
    acknowledge: () => Promise<unknown>;
  }) => Promise<R>) => {
    const dir = realpathSync(await mkdtemp(join(tmpdir(), "nui-2570-group-")));
    const root = join(dir, "root.nui");
    const registry = createOpenDocumentAnalysisRegistry({ stagedRootScalarReferenceRoles: true });
    const host = createVscodeModuleMultiDocumentHost(registry, true);
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: inject("rustStdioParityBinaryPath" as never) as unknown as string });
    let panel: TestPanel | undefined;
    try {
      await writeFile(root, raw);
      const doc = documentFor(root, `file://${root}`, raw);
      doc.languageId = "nui";
      const editor = editorFor(doc);
      const cell = key === "marker" ? "" : key === "header" ? "extend " : "to: ";
      const cellStart = raw.indexOf(cell + value);
      if (cellStart < 0) throw new Error("Missing fixture marker or selected reference");
      const from = cellStart + cell.length;
      const to = from + value.length;
      const anchor = doc.positionAt(from), active = doc.positionAt(to);
      Object.assign(editor.selection, { anchor, active, start: anchor, end: active, isEmpty: false });
      editor.selections = [editor.selection];
      mocks.evaluateRust = rust.evaluateInput;
      setup(false, editor, [doc], undefined, () => { registry.start(); host.start(); },
        (context, focus) => { context.subscriptions.push(registry); activate(context, focus, registry); });
      mocks.showTextDocument.mockResolvedValue(editor);
      const patches: {from: number; to: number; text: string}[] = [];
      editor.edit.mockImplementation(async(callback,options)=>{
        expect(options).toEqual({undoStopBefore:true,undoStopAfter:true});
        editor.editBuilder.replace.mockClear();
        callback(editor.editBuilder);
        expect(editor.editBuilder.replace).toHaveBeenCalledTimes(1);
        const [range,text]=editor.editBuilder.replace.mock.calls[0]!;
        const edit={from:doc.offsetAt(range.start),to:doc.offsetAt(range.end),text};
        patches.push(edit);
        doc.setSourceText(doc.getText().slice(0,edit.from)+edit.text+doc.getText().slice(edit.to));
        doc.version++;
        emitDocumentChange(doc);
        return true;
      });
      const canvas = panel = openPanelFor(editor);
      canvas.webview.postMessage.mockResolvedValue(true);
      const receive = messageHandlerFor(canvas);
      const listeners = new Set<(message: unknown) => unknown>();
      canvas.webview.onDidReceiveMessage.mockImplementation(listener => {
        listeners.add(listener);
        return { dispose: () => listeners.delete(listener) };
      });
      const emit = async (data: unknown) => {
        for (const listener of [...listeners]) await listener(JSON.parse(JSON.stringify(data)));
      };
      const replies = () => canvas.webview.postMessage.mock.calls.map(([msg]) => msg as ExtensionToVscodeMessage);
      await receive({ type: "webviewReady" });
      await vi.waitFor(() => {
        const s = host.diagnosticsStateFor(doc as unknown as vscode.TextDocument);
        expect(s.status).toBe("current");
      });
      await receive({ type: "webviewAuthoritativeDocumentReady", documentVersion: doc.version });
      const run = commandHandlerFor("nuinuiCAD.pickReferenceFromCanvas");
      if (!run) throw Error("Reference Pick was not registered");
      return await action({ run, replies,runAndWaitForPickStart:()=>runAndWaitForRegisteredPickStart(canvas,run), proof: { from, to }, doc, editor, emit, patches, host, rust,
        acknowledge: async () => receive({ type: "webviewAuthoritativeDocumentReady", documentVersion: doc.version })
      });
    } finally {
      panel?.dispose(); host.dispose(); registry.dispose(); await rust.dispose();
      await rm(dir, {recursive:true,force:true});
    }
  };



  const evalNow = async (compiled: import("@nuinuicad/nui-language/document").LastGoodDslDocument,rust:ReturnType<typeof createRustStdioParityClient>) => {
    const result=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,
      buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
    expect(result.errors).toEqual([]);
    const point=(name:string)=> {
      const e=compiled.document.elements.find(e=>e.name===name);
      if (!e) throw Error("Expected runtime element "+name);
      return result.computedGeometry.get(e.id);
    };
    return {result,point};
  };
  it("complete stage: nested scope uses the direct owner, not same-name sibling",async()=>{
    const source=body("extend A#end(to: To)");
    await setupNative(source,"to","To",async({doc,host,rust,patches})=>{
      const compiled=(await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument))?.compiled;
      if(!compiled||!isLastGoodDslDocument(compiled)) throw Error("Missing exact current complete Group");
      const {point}=await evalNow(compiled,rust);
      expect(point("Prior")).toMatchObject({x:10,y:0});
      expect(point("To")).toMatchObject({x:28,y:0});
      expect(point("OwnAfter")).toMatchObject({x:28,y:0});
      expect(point("OutsideAfter")).toMatchObject({x:28,y:0});
      expect(point("SiblingAfter")).toMatchObject({x:10,y:10});
      expect(patches).toEqual([]); expect(doc.getText()).toBe(source);
    });
  });
  it("explicit sibling owner has no provisional authority", async()=>{
    const source=body("extend Outer::Sibling::A#end(to: <?>)");
    await setupNative(source,"to","<?>",async({doc,host,proof,patches})=>{
      expect(await host.unassignedReferencePickSemanticSnapshotFor(doc as unknown as vscode.TextDocument,proof.to)).toBeNull();
      expect(patches).toEqual([]); expect(doc.getText()).toBe(source);
    });
  });
  it.each([
    ["header","extend <?>(to: To)","endpoint",{base:"A",pointKey:"end"}],
    ["to","extend A#end(to: <?>)","geometry",{base:"To"}]
  ] as const)("$0 owns only the exact current Group marker",async(key,op,role,valid)=>{
    const source=body(op);
    await setupNative(source,key,"<?>",async({runAndWaitForPickStart,doc,host,rust,proof,emit,patches})=>{
      const frame=await runAndWaitForPickStart();
      const current=await host.unassignedReferencePickSemanticSnapshotFor(doc as unknown as vscode.TextDocument,proof.to);
      if(!current?.compiled.unassignedReferenceDraft || !isLastGoodDslDocument(current.compiled.unassignedReferenceDraft.compiled))
        throw Error("MISSING SAME-GROUP TYPED STAGE DRAFT");
      const nominal=current.compiled.unassignedReferenceDraft.compiled;
      const {point,result}=await evalNow(nominal,rust);
      expect(point("Prior")).toMatchObject({x:10,y:0});
      expect(point("SiblingAfter")).toMatchObject({x:10,y:10});
      expect(nominal.document.elements.some(e=>e.name==="OwnAfter"||e.name==="OutsideAfter")).toBe(false);
      const stored=nominal.document.elements.filter(e=>e.name==="A");
      const inner=stored.find(e=>e.visible===false);
      expect(inner).toBeDefined();
      expect(result.effectiveVisibleElementIds?.has(inner!.id)).toBe(false);
      if(!frame.graphSnapshot) throw Error("MISSING REGISTERED SAME-GROUP PICK");
      expect(frame.targetProof).toMatchObject({oldText:"<?>",range:proof,role,multiplicity:"single"});
      const started=frame.graphSnapshot!.result;
      expect(started.candidateReferences).toContainEqual(valid);
      expect(started.candidateReferences.some(r=>r.base.includes("Sibling")||r.base==="SiblingAfter")).toBe(false);
      if(key==="header") expect(frame.graphSnapshot!.session.candidates.every(c=>c.geometry?.kind!=="line"||c.geometry.start.y===0)).toBe(true);
      await emit(started);
      await emit({...started,status:"canceled"});
      expect(patches).toEqual([]); expect(doc.getText()).toBe(source);
    });
  });
  it.each([[false,"header","to"],[false,"to","header"],[true,"header","to"],[true,"to","header"]] as const)(
    "completes same-immediate Group (Example=%s) in either order: %s / %s",async(inExample,first,second)=>{
    const source=body("extend <?>(to: <?>)", inExample);
    await setupNative(source,first,"<?>",async({runAndWaitForPickStart,doc,host,rust,emit,patches,editor,acknowledge})=>{
      let priorRequest:number|undefined;
      let firstGroup:string|undefined;
      let firstExample:string|undefined;
      for(const [turn,key] of [first,second].entries()){
        const before=doc.getText();
        const prefix=key==="header"?"extend ":"to: ";
        const from=before.indexOf(prefix+"<?>")+prefix.length;
        const to=from+3;
        expect(before.slice(from,to)).toBe("<?>");
        const anchor=doc.positionAt(from),active=doc.positionAt(to);
        Object.assign(editor.selection,{anchor,active,start:anchor,end:active,isEmpty:false});
        editor.selections=[editor.selection];
        await acknowledge();
        const current=await vi.waitFor(async()=>{
          const snapshot=await host.unassignedReferencePickSemanticSnapshotFor(doc as unknown as vscode.TextDocument,to);
          if(!snapshot?.compiled.unassignedReferenceDraft?.rootStagePhase)throw new Error("Missing exact same-Group stage proof");
          return snapshot.compiled;
        });
        const draft=current.unassignedReferenceDraft!;
        const group=draft.rootStagePhase!.directGroupStatementId;
        expect(group).toBeTruthy();
        if(firstGroup)expect(group).toBe(firstGroup);else firstGroup=group;
        const example=draft.rootStagePhase!.exampleStatementId;
        if(inExample){
          expect(example).toBeTruthy();
          if(firstExample)expect(example).toBe(firstExample);else firstExample=example;
        }else expect(example).toBeUndefined();
        const outputBefore=compileDslDocument(before,{sourcePurpose:"formal-output",stagedRootScalarReferenceRoles:true}).document;
        if(inExample)expect(outputBefore?.elements.map(e=>e.name)).toEqual(["RootPoint"]);
        else expect(outputBefore).toBeNull();
        const request=await runAndWaitForPickStart().then(message=>{
          if(!message?.graphSnapshot||message.requestId===priorRequest)throw new Error("Missing registered exact marker");
          return message;
        });
        priorRequest=request.requestId;
        const started=request.graphSnapshot!.result;
        const reference=key==="header"?{base:"A",pointKey:"end"}:{base:"To"};
        expect(started.candidateReferences).toContainEqual(reference);
        expect(started.candidateReferences.some(item=>/Sibling|ParentPoint|RootPoint/.test(item.base))).toBe(false);
        if(key==="to") expect(started.candidateReferences).toEqual(expect.arrayContaining([{base:"Prior"},{base:"To"}]));
        await emit(started);
        await emit({...started,status:"confirmed",resultKind:"geometry",references:[reference]});
        await vi.waitFor(()=>expect(patches[turn]).toEqual({from,to,text:key==="header"?"A#end":"To"}));
      }
      const final=await vi.waitFor(async()=>{
        const result=(await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument))?.compiled;
        if(!result||!isLastGoodDslDocument(result))throw new Error("No completed exact Group geometry");
        return result;
      });
      const {point}=await evalNow(final,rust);
      expect(point("Prior")).toMatchObject({x:10,y:0});
      expect(point("OwnAfter")).toMatchObject({x:28,y:0});
      expect(point("OutsideAfter")).toMatchObject({x:28,y:0});
      expect(point("SiblingAfter")).toMatchObject({x:10,y:10});
      expect(patches).toHaveLength(2);
      if(inExample){
        const output=compileDslDocument(doc.getText(),{sourcePurpose:"formal-output",stagedRootScalarReferenceRoles:true});
        expect(output.document?.elements.map(e=>e.name)).toEqual(["RootPoint"]);
      }
    });
  });

  it("does not publish a Group stage frame with a second Example", async() => {
    const source = body("extend <?>(to: To)", true) + "example {\n  point Other = coordinate(x:10,y:14)\n}\n";
    await setupNative(source, "header", "<?>", async({doc, host, proof, patches}) => {
      expect(source.slice(proof.from,proof.to)).toBe("<?>");
      expect(await host.unassignedReferencePickSemanticSnapshotFor(doc as unknown as vscode.TextDocument,proof.to)).toBeNull();
      expect(patches).toEqual([]);
    });
  });

  it.each([
    "move <?>(from: Prior, to: To)",
    "move A(from: <?>, angleDeg: 90)",
    "mirrorMove <?>(axis1: Prior, axis2: To)",
    "edge [<?>, A#start](index: 0)"
  ])("does not widen grouped marker support to %s", async(raw) => {
    const source = body(raw);
    await setupNative(source, "marker", "<?>", async({doc, host, proof, patches}) => {
      expect(source.slice(proof.from, proof.to)).toBe("<?>");
      expect(await host.unassignedReferencePickSemanticSnapshotFor(doc as unknown as vscode.TextDocument, proof.to)).toBeNull();
      expect(doc.getText()).toBe(source);
      expect(patches).toEqual([]);
    });
  });

  it.each(["ParentPoint","RootPoint"])("does not pin an unfinished Group stage with an outer destination: %s",async(name)=>{
    const source=body(`extend <?>(to: ${name})`);
    await setupNative(source,"header","<?>",async({doc,host,proof,patches})=>{
      expect(await host.unassignedReferencePickSemanticSnapshotFor(doc as unknown as vscode.TextDocument,proof.to)).toBeNull();
      expect(patches).toEqual([]);
    });
  });

});

it.each([
  { expression: "angle(<?>,<?>)", coordinate: null, slots: ["0", "1"], replacements: ["A", "B"], expected: 1 },
  { expression: "angle(<?>,<?>)", coordinate: null, slots: ["1", "0"], replacements: ["B", "A"], expected: 1 },
  { expression: "pathDistance(point2:<?>, path:<?>, point1:<?>)", coordinate: null,
    slots: ["path", "point1", "point2"], replacements: ["L", "A", "B"], expected: 41 },
  { expression: "pathDistance(point2:<?>, path:<?>, point1:<?>)", coordinate: null,
    slots: ["point2", "path", "point1"], replacements: ["B", "L", "A"], expected: 41 },
  { expression: "pathDistance(point2:<?>, path:<?>, point1:<?>)", coordinate: null,
    slots: ["point1", "point2", "path"], replacements: ["A", "B", "L"], expected: 41 },
  { expression: "pathDistance(point2:<?>, path:L, point1:A)", coordinate: null,
    slots: ["point2"], replacements: ["Off"], expected: null },
  { expression: "pathDistance(point2:A, path:<?>, point1:A)", coordinate: null,
    slots: ["path"], replacements: ["ZeroLength"], expected: null },
  { expression: "angle(<?>,<?>)", coordinate: "x", slots: ["1", "0"], replacements: ["B", "A"], expected: 0 },
  { expression: "pathDistance(point2:<?>, path:<?>, point1:<?>)", coordinate: "y",
    slots: ["path", "point1", "point2"], replacements: ["L", "A", "B"], expected: 40 },
  { expression: "pathDistance(point2:<?>, path:L, point1:A)", coordinate: "x",
    slots: ["point2"], replacements: ["Off"], expected: null },
  { expression: "angle(<?>,<?>)+15", coordinate: "x", slots: ["1", "0"], replacements: ["B", "A"], expected: 15 },
  { expression: "distance(<?>,<?>)+3", coordinate: "y", slots: ["0", "1"], replacements: ["A", "B"], expected: 43 },
  { expression: "pathDistance(point2:<?>, path:<?>, point1:<?>)+3", coordinate: "y",
    slots: ["path", "point2", "point1"], replacements: ["L", "B", "A"], expected: 43 }
])("#2570 direct scalar marker registered Pick: $expression $slots $replacements", async ({expression,coordinate,slots,replacements,expected}) => {
  const source = [
    "nui 1", "const V: number = 99", "point A = coordinate(x:0,y:0)", "point B = coordinate(x:40,y:0)",
    "line L = segment(start:A,end:B)", "line ZeroLength = segment(start:A,end:A)", "point Off = coordinate(x:10,y:10)",
    "namespace G {", ...(coordinate ? [
      ` point Out = coordinate(x:${coordinate === "x" ? expression : "7"},y:${coordinate === "y" ? expression : "3"})`
    ] : [` const V: number = ${expression}`, " const Pass: number = V + 1", " point Out = coordinate(x:Pass,y:3)"]), " point Tail = offset(from:Out,dx:1,dy:1)",
    " point Keep = coordinate(x:25,y:80)", "}", "const Independent: number = V + 2",
    "point Other = coordinate(x:Independent,y:1)", ""
  ].filter(line => !line.startsWith("line ZeroLength") || replacements.includes("ZeroLength")).join("\n");
  const folder = await mkdtemp(join(realpathSync(tmpdir()), "nui-angle-2570-"));
  const path = join(folder, "root.nui");
  const doc = documentFor(path, `file://${path}`, source);
  const editor = editorFor(doc);
  const at = doc.positionAt(source.indexOf("<?>") + 1);
  editor.selection = { start: at, end: at, anchor: at, active: at, isEmpty: true } as TestEditor["selection"];
  editor.selections = [editor.selection];
  await writeFile(path, source);
  const registry = createOpenDocumentAnalysisRegistry({ stagedRootScalarReferenceRoles: true });
  const host = createVscodeModuleMultiDocumentHost(registry, true);
  const rust = createRustStdioParityClient(process.cwd(), {
    prebuiltBinaryPath: inject("rustStdioParityBinaryPath" as never) as unknown as string
  });
  const context = setup(false, editor, [doc], undefined, () => { registry.start(); host.start(); },
    (ctx, focus) => { ctx.subscriptions.push(registry); activate(ctx, focus, registry); });
  mocks.evaluateRust = rust.evaluateInput;
  mocks.showTextDocument.mockResolvedValue(editor);
  const edits: {from: number; to: number; replacement: string}[] = [];
  editor.edit.mockImplementation(async (callback, options) => {
    expect(options).toEqual({undoStopBefore: true, undoStopAfter: true});
    editor.editBuilder.replace.mockClear();
    callback(editor.editBuilder);
    expect(editor.editBuilder.replace).toHaveBeenCalledTimes(1);
    const [range, replacement] = editor.editBuilder.replace.mock.calls[0]!;
    const from = doc.offsetAt(range.start), to = doc.offsetAt(range.end);
    edits.push({from,to,replacement});
    doc.setSourceText(doc.getText().slice(0,from)+replacement+doc.getText().slice(to));
    doc.version++;
    emitDocumentChange(doc);
    return true;
  });
  const canvas = openPanelFor(editor);
  canvas.webview.postMessage.mockResolvedValue(true);
  const handle = messageHandlerFor(canvas);
  const listeners = new Set<(message: unknown) => unknown>();
  canvas.webview.onDidReceiveMessage.mockImplementation(listener => {
    listeners.add(listener); return {dispose: () => listeners.delete(listener)};
  });
  const emit = async (message: unknown) => {
    for (const listener of listeners) await listener(JSON.parse(JSON.stringify(message)));
  };
  try {
    await handle({type: "webviewReady"});
    const semantic = await vi.waitFor(async () => {
      const current = await host.unassignedReferencePickSemanticSnapshotFor(doc as unknown as vscode.TextDocument, source.indexOf("<?>") + 1);
      if (!current?.compiled.unassignedReferenceDraft) throw new Error(JSON.stringify(host.diagnosticsStateFor(doc as unknown as vscode.TextDocument), (key, value) => key === "snapshot" ? undefined : value));
      return current;
    });
    const draft = semantic?.compiled.unassignedReferenceDraft?.compiled;
    expect(draft?.document?.elements.some(element => element.name === "Keep")).toBe(true);
    expect(draft?.document?.elements.some(element => element.name === "Other")).toBe(true);
    expect(draft?.document?.elements.some(element => element.name === "Tail" || element.name === "Out")).toBe(false);
    let prior: number | undefined;
    for (const [step, slot] of slots.entries()) {
      await handle({type:"webviewAuthoritativeDocumentReady", documentVersion:doc.version});
      const sourceNow = doc.getText();
      const from = slot === "0" || slot === "1" ? (edits.length ? sourceNow.indexOf("<?>")
        : slot === "0" ? sourceNow.indexOf("<?>") : sourceNow.lastIndexOf("<?>"))
        : sourceNow.indexOf(`${slot}:<?>`) + slot.length + 1;
      const anchor = doc.positionAt(from), active = doc.positionAt(from + 3);
      Object.assign(editor.selection, {anchor, active, start:anchor, end:active, isEmpty:false});
      editor.selections = [editor.selection];
      const request = await runAndWaitForRegisteredPickStart(canvas,commandHandlerFor("nuinuiCAD.pickReferenceFromCanvas")!).then(publication=>{
        const message = canvas.webview.postMessage.mock.calls.map(([m])=>m as ExtensionToVscodeMessage)
          .findLast(m => m.type === "referencePickStartRequest"); expect(message).toBe(publication);
        if (!message?.graphSnapshot || message.requestId === prior) throw new Error("Missing exact current Angle Pick");
        return message;
      });
      prior = request.requestId;
      expect(request.targetProof).toMatchObject({expectedGeometryInterface:slot === "path" ? "path" : "point",oldText:"<?>",range:{from,to:from+3}});
      const result = request.graphSnapshot!.result;
      const replacement = replacements[step]!;
      const prefiltered=expected===null;
      if(prefiltered){
        expect(result.candidateReferences).not.toContainEqual({base:replacement});
        expect(result.candidateReferences).toContainEqual(slot==="path"?{base:"L"}:{base:"B"});
        // Independently prove the forged reference is genuinely invalid in
        // Rust, without adding it to the Canvas catalog or writing Source.
        const scratch=compileDslDocument(sourceNow.slice(0,from)+replacement+sourceNow.slice(from+3),{
          assignedStatementIds:semantic.compiled.statementMap?.statementIdByStatementIndex,stagedRootScalarReferenceRoles:true});
        if(!isLastGoodDslDocument(scratch))throw Error("Expected evaluatable invalid scalar witness");
        const invalid=await rust.evaluate(scratch.document.elements,buildEvaluationOptions({compiledDocument:scratch,evaluationLimitIndex:undefined}));
        if(coordinate)expect(invalid.errors.map(error=>`${error.elementName}:${error.message}`)).toContainEqual(expect.stringMatching(/^Out:.*pathDistance.*point2.*path/));
        else expect(invalid.computedScalarBindings?.filter(binding=>binding.evaluation.status==="error")
          .map(binding=>binding.evaluation.status==="error"?binding.evaluation.issueCode:"")).toContain(replacement==="Off"?
            "evaluation-path-distance-off-source-point2":"evaluation-path-distance-invalid-source");
      }else expect(result.candidateReferences).toContainEqual({base:replacement});
      await emit(result);
      const beforeErrorCount = mocks.showErrorMessage.mock.calls.length;
      const invalidIssues: string[] = [];
      if (expected === null) {
        mocks.evaluateRust = async input => {
          const result = await rust.evaluateInput(input);
          for (const error of result.errors) invalidIssues.push(`${error.elementName}:${error.message}`);
          for (const binding of result.computedScalarBindings ?? []) {
            if (binding.evaluation.status === "error") invalidIssues.push(binding.evaluation.issueCode);
          }
          return result;
        };
      }
      await emit({...result,status:"confirmed",resultKind:"geometry",references:[{base:replacement}]});
      if (expected === null) {
        await vi.waitFor(() => expect(mocks.showErrorMessage.mock.calls.length).toBeGreaterThan(beforeErrorCount));
        expect(invalidIssues).toEqual([]); // rejected before an invalid candidate can execute
        expect(doc.getText()).toBe(sourceNow);
        expect(edits).toEqual([]);
        return;
      }
      await vi.waitFor(() => expect(doc.getText()).toBe(sourceNow.slice(0,from)+replacement+sourceNow.slice(from+3)));
      expect(edits.at(-1)).toEqual({from,to:from+3,replacement});
      const after = doc.getText();
      const editCount = edits.length;
      await emit({...result,status:"confirmed",resultKind:"geometry",references:[{base:replacement}]});
      expect(doc.getText()).toBe(after);
      expect(edits).toHaveLength(editCount);
    }
    const complete = await vi.waitFor(async () => {
      const current = (await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument))?.compiled;
      if(!current || !isLastGoodDslDocument(current)) throw new Error("Missing complete Angle geometry");
      return current;
    });
    const actual = evaluationPayloadToResult(await rust.evaluate(complete.document.elements,
      buildEvaluationOptions({compiledDocument:complete,evaluationLimitIndex:undefined})));
    expect(actual.errors).toEqual([]);
    expect([...actual.computedGeometry.values()].filter(e=>e.name==="Other"||e.name==="Keep"||e.name==="Out"))
      .toEqual(expect.arrayContaining([expect.objectContaining({name:"Other",x:101,y:1}),
        expect.objectContaining({name:"Keep",x:25,y:80}),expect.objectContaining({name:"Out",x:coordinate === "y" ? 7 : expected,y:coordinate === "y" ? expected : 3})]));
  } finally {
    canvas.dispose();
    await rust.dispose();
    for (const entry of context.subscriptions) entry.dispose();
    await rm(folder, { recursive: true, force: true });
  }
});

it.each(["root", "same-file Module Example", "#2596 root reveal", "#2598 external occurrences", "#2597 Fit",
  "#2611 nested Module reveal", "#2611 ambiguous Module reveal",
  "#2615 root const", "#2615 Module Example const", "#2615 saved external const",
  "#3041 root point", "#3041 Module Example path", "#3041 saved external path", "#3041 saved external alias path",
  "#3076 conditional Module", "#3076 generated Module", "#3076 ambiguous generated Module"] as const)("#2558 real Canvas mirror click reaches registered F12 in %s", withRegisteredHostProof(async kind => {
  // Bound the traced native frames so failure unwinds the fixture
  // before the runner's outer 15-second safety deadline.
  const nativeFrameDeadline = performance.now() + 8_000;
  const controlConst = kind.startsWith("#3076");
  const generatedConst = kind==="#3076 generated Module" || kind==="#3076 ambiguous generated Module";
  const ambiguousGeneratedConst = kind==="#3076 ambiguous generated Module";
  const revealConst = kind.startsWith("#2615") || kind.startsWith("#3041") || controlConst;
  const externalAlias=kind==="#3041 saved external alias path";
  const externalConst = kind === "#2615 saved external const" || kind === "#3041 saved external path" || externalAlias;
  const exampleConst = kind === "#2615 Module Example const" || kind === "#3041 Module Example path";
  const revealType=kind==="#3041 root point"||controlConst?"point":kind==="#3041 Module Example path"||kind==="#3041 saved external path"||externalAlias?"path":"line";
  const constDeclaration=(y:string)=>revealType==="point"?"const Local: point = coordinate(x: 8, y: "+y+")":
    revealType==="path"?"const Local: path = arc(center: (8, "+y+"), radius: 6, start: 0, end: 180)":
    "const Local: line = segment(start: (2, "+y+"), end: (14, "+y+"))";
  const probe=(receiver:string)=>revealType==="point"?"point Probe = offset(from: "+receiver+", dx: 1, dy: 1)":
    "point Probe = intersection(line1: "+receiver+", line2: Ordinary, index: 0, extensions: false)";
  const expectedCentre={x:8,y:revealType==="path"?9:6};
  const revealArg=controlConst?"source: ":revealType==="point"?"from: ":"line1: ";
  const moduleReverseReveal = kind === "#2611 nested Module reveal";
  const ambiguousModuleReveal = kind === "#2611 ambiguous Module reveal";
  const reverseReveal = kind === "#2596 root reveal" || moduleReverseReveal || ambiguousModuleReveal;
  const fitMirror = kind === "#2597 Fit";
  const externalOccurrences = kind === "#2598 external occurrences";
  const moduleExample = kind === "same-file Module Example" || externalOccurrences || moduleReverseReveal || ambiguousModuleReveal;
  const folder = realpathSync(await mkdtemp(join(tmpdir(), "nui-2558-host-canvas-")));
  const root = join(folder, "root.nui");
  const lib = join(folder, "lib.nui");
  let source = (revealConst ? [
    "nui 1", "// Reveal has no target here", ...(controlConst ? [
      'import "./lib.nui" as lib', "instance Aux = lib::Neighbor(dy:15)",
      "module M() {", constDeclaration("6"), "export {Out:Local}", "}",
      "line Ordinary = segment(start: (8, 0), end: (8, 22))",
      generatedConst ? `for i in range(min:1,max:${ambiguousGeneratedConst?2:1},step:1) {` : "if (true) {",
      "instance I=M()", "point Probe=from(source: I.Out)", "}"
    ] : externalConst ? ['import "./lib.nui" as lib', "instance A = lib::Draft(y: 6)", "instance B = lib::Draft(y: 15)"] :
      exampleConst ? ['import "./lib.nui" as lib', "module LocalFace() {",
        "namespace FaceParts {", constDeclaration("6"),
        "line Ordinary = segment(start: (8, 0), end: (8, 22))",
        probe("Local"),
        ...(revealType!=="point"?["point EndpointProbe=from(source:Local#end)"]:[]),
        "}", "}", "example {", "instance Face = LocalFace()", "instance Import = lib::Neighbor(dy: 15)", "}"] : [
      "namespace G {", constDeclaration("6"), "}"
    ]),
    ...(!exampleConst && !controlConst ? ["line Ordinary = segment(start: (8, 0), end: (8, 22))",
      probe(externalConst ? "A.Out" : "G::Local"),
      ...(revealType!=="point"?[`point EndpointProbe=from(source:${externalConst?"A.Out":"G::Local"}#end)`]:[]),
      ...((kind==="#3041 saved external path"||externalAlias)?[probe("B.Out").replace("point Probe","point ProbeB")]:[])] : [])
  ] : fitMirror ? [
    "nui 1",
    "line Right = segment(start: (20, 10), end: (40, 10))",
    "line Upper = segment(start: (30, 55), end: (75, 55))",
    "line Preview = mirrorCopy(axis1: (0, 0), axis2: (30, 30), baseLines: [Right, Upper])"
  ] : moduleReverseReveal || ambiguousModuleReveal ? [
    "nui 1", 'import "./lib.nui" as lib', "module Face() {",
    "  layer Stitch", "  layer Hide",
    "  point AxisStart = coordinate(x: 0, y: 0)",
    "  point AxisEnd = coordinate(x: 0, y: 30)",
    "  namespace Piece {", "    namespace Seam {",
    "      line Right in Stitch = segment(start: (20, 10), end: (40, 10))",
    "      line Upper in Stitch = segment(start: (20, 45), end: (40, 45))",
    "      line Preview in Stitch = mirrorCopy(axis1: AxisStart, axis2: AxisEnd, baseLines: [Right, Upper])",
    "      line HiddenMirror in Hide = mirrorCopy(axis1: AxisStart, axis2: AxisEnd, baseLines: [Right])",
    "    }",
    "    namespace Other {",
    "      line Near = segment(start: (10, 80), end: (20, 80))",
    "      line Preview = mirrorCopy(axis1: AxisStart, axis2: AxisEnd, baseLines: [Near])",
    "    }",
    "  }", "}", "example {", "  instance Own = Face()",
    ...(ambiguousModuleReveal ? ["  instance Second = Face()"] : []),
    "  instance External = lib::Neighbor(dy: 10)", "}"
  ] : !moduleExample ? [
    "nui 1",
    "line Right = segment(start: (20, 10), end: (40, 10))",
    "line OverlapSource = segment(start: (20, 45), end: (40, 45))",
    "line Existing = segment(start: (-20, 45), end: (-40, 45))",
    "line OverlapMirror = mirrorCopy(axis1: (0, 0), axis2: (0, 30), baseLines: [OverlapSource])",
    reverseReveal
      ? "line Preview = mirrorCopy(axis1: (0, 0), axis2: (0, 30), baseLines: [Right, OverlapSource])"
      : "line Preview = mirrorCopy(axis1: (0, 0), axis2: (0, 30), baseLines: [Right])",
    ...(reverseReveal ? [
      "layer Hide",
      "layer Inlet",
      "layer Alternate",
      "namespace Coupled {",
      "  layer CoupledGuide",
      "  line CoupledEdge in CoupledGuide = segment(start: (5, 110), end: (20, 110))",
      "}",
      "namespace PointOnly {",
      "  layer PinGuide",
      "  point Pin in PinGuide = coordinate(x: 10, y: 20)",
      "}",
      "line HiddenSource in Inlet = segment(start: (30, 80), end: (55, 80))",
      "line AlternateSource in Alternate = segment(start: (40, 95), end: (55, 95))",
      "line HiddenMirror in Hide = mirrorCopy(axis1: (0, 0), axis2: (0, 30), baseLines: [Right])",
      "line FromHiddenSource = mirrorCopy(axis1: (0, 0), axis2: (0, 30), baseLines: [HiddenSource])",
      "if (false) {", "line Inactive in Hide = segment(start: (5, 33), end: (10, 33))", "}",
      "line Unshown in Hide = segment(start: (5, 36), end: (10, 36))",
      "arc HiddenArc in Hide = arc(center: (50, 60), radius: 10, start: 0, end: 90)",
      'text HiddenLabel in Hide = label(text: "Temporary guide", anchor: (50, 60), size: 3)',
      "line BothHidden in Hide = mirrorCopy(axis1: (0, 0), axis2: (0, 30), baseLines: [HiddenSource])",
      "line Alternative in Hide = mirrorCopy(axis1: (0, 0), axis2: (0, 30), baseLines: [HiddenSource, AlternateSource])",
      "namespace HiddenGroup {",
      "  layer Inlet",
      "  line Inner in Inlet = segment(start: (10, 120), end: (35, 120))",
      "}",
    ] : [])
  ] : [
    "nui 1", 'import "./lib.nui" as lib', "module Face() {",
    "  point AxisStart = coordinate(x: 0, y: 0)",
    "  point AxisEnd = coordinate(x: 0, y: 30)",
    "  line Right = segment(start: (20, 10), end: (40, 10))",
    "  line Preview = mirrorCopy(axis1: AxisStart, axis2: AxisEnd, baseLines: [Right])",
    "}", "example {", "  instance Own = Face()",
    ...(externalOccurrences ? [
      "  instance A = lib::Neighbor(dy: 10)", "  instance B = lib::Neighbor(dy: 65)",
      "  instance C = lib::Wrapper()",
      "  line Choice1 = segment(start: (-70, 140), end: (-90, 140))",
      "  line Choice2 = segment(start: (-70, 140), end: (-90, 140))"
    ] : ["  instance External = lib::Neighbor(dy: 10)"]), "}"
  ]).join("\n");
  const libSource = externalConst ? [
    "nui 1", externalAlias?"module Inner(y: number) {":"export module Draft(y: number) {", "namespace G {",
    ...(externalAlias?["arc Backing=arc(center:(8,y),radius: 6,start:0,end:180)","const Local:path=Backing"]:[constDeclaration("y")]),
    "}", "export { Out: G::Local }", "}",
    ...(externalAlias?["export module Draft(y:number){"," instance Child=Inner(y:y)"," export { Out: Child.Out }","}"]:[])
  ].join("\n") : ["nui 1", "export module Neighbor(dy: number) {",
    "  point AxisStart = coordinate(x: 0, y: 0)",
    "  point AxisEnd = coordinate(x: 0, y: 30)",
    "  line Other = segment(start: (70, dy), end: (90, dy))",
    "  line ExternalPreview = mirrorCopy(axis1: AxisStart, axis2: AxisEnd, baseLines: [Other])",
    "}",
    ...(externalOccurrences ? ["export module Wrapper() {", "  instance Nested = Neighbor(dy: 115)", "}"] : []),
    ""].join("\n");
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown as string;
  const native = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  // The ordinary production Host asks the native evaluator for its local
  // label receipt. Use the same envelope for the added hidden label control.
  const labelNative=kind==="#2596 root reveal"?new RustEvaluationProcess(binary,{localLabelPresentation:true}):undefined;
  const fontsDescriptor=Object.getOwnPropertyDescriptor(document,"fonts");
  let hasNativeLabelFace=false;
  const registry = createOpenDocumentAnalysisRegistry({ stagedRootScalarReferenceRoles: true });
  const graph = createVscodeModuleMultiDocumentHost(registry, true);
  const previousApi = vscodeWebviewApi();
  const width = trackMock(vi.spyOn(HTMLElement.prototype, "clientWidth", "get")).mockReturnValue(500);
  const height = trackMock(vi.spyOn(HTMLElement.prototype, "clientHeight", "get")).mockReturnValue(400);
  const bounds = trackMock(vi.spyOn(HTMLElement.prototype, "getBoundingClientRect")).mockReturnValue({
    x: 0, y: 0, width: 500, height: 400, top: 0, right: 500, bottom: 400, left: 0, toJSON: () => ({})
  } as DOMRect);
  const context = new Proxy({}, {
    get: (_target, key) => key === "measureText" ? (value: string) => ({ width: value.length * 6 }) : () => undefined,
    set: () => true
  }) as CanvasRenderingContext2D;
  const getContext = trackMock(vi.spyOn(HTMLCanvasElement.prototype, "getContext")).mockReturnValue(context);
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubEnv("VITE_EVALUATION_ENGINE", "rust");
  let mounted: ReturnType<typeof render> | undefined;
  let panel: TestPanel | undefined;
  const pending = new Set<Promise<void>>();
  const errors: unknown[] = [];
  let frameWaitFailed = false;
  let bridgeClosed = false;
  try {
    if(labelNative){
      const publication=await labelNative.request({elements:[]}) as EvaluationPayload;
      hasNativeLabelFace=Boolean(publication.labelPresentation?.face);
      if(hasNativeLabelFace){
        // JSDOM has no local face loading. The geometry receipt still comes
        // from the real production native envelope, not a fabricated font.
        class LoadedFontFace {
          status="unloaded";
          constructor(public family:string,public source:string){}
          async load(){this.status="loaded";return this;}
        }
        vi.stubGlobal("FontFace",LoadedFontFace);
        Object.defineProperty(document,"fonts",{configurable:true,value:{add(){return this;}}});
      }else{
        if(process.env.NUINUICAD_REQUIRE_LOCAL_LABEL_FONT==="1")throw Error("Expected installed local label font");
        source=source.split("\n").filter(line=>!line.startsWith("text HiddenLabel ")).join("\n");
      }
    }
    await writeFile(root, source);
    if (kind !== "root") await writeFile(lib, libSource);
    const doc = documentFor(root, `file://${root}`, source);
    const editor = editorFor(doc);
    doc.languageId = "nui";
    mocks.evaluateRust = trackMock(vi.fn(labelNative?input=>labelNative.request(input) as Promise<EvaluationPayload>:native.evaluateInput));
    copyTestReferenceRoles.staged = true;
    setup(false, editor, [doc], undefined, () => { registry.start(); graph.start(); }, (ctx, focus) => {
      ctx.subscriptions.push(registry);
      activate(ctx, focus, registry);
    });
    panel = openPanelFor(editor);
    const handle = messageHandlerFor(panel);
    const toView: ExtensionToVscodeMessage[] = [];
    const toHost: VscodeToExtensionMessage[] = [];
    let resolveInitialFrame: ((payload: EvaluationPayload) => void) | undefined;
    let rejectInitialFrame: ((error: Error) => void) | undefined;
    const initialFrame = (moduleExample || externalConst || exampleConst || controlConst) ? new Promise<EvaluationPayload>((resolve, reject) => {
      resolveInitialFrame = resolve;
      rejectInitialFrame = reject;
    }) : undefined;
    // The formerly flaky ordinary variant proves the wait is actually armed
    // before its genuine first native response is delivered.
    let heldVersion: number | undefined = ambiguousModuleReveal ? 1 : undefined;
    let heldResponse: Extract<ExtensionToVscodeMessage, { type: "rustEvaluationResponse" }> | undefined;
    let onHeldResponse: ((response: NonNullable<typeof heldResponse>) => void) | undefined;
    const takeHeldResponse = () => {
      const response = heldResponse;
      heldResponse = undefined;
      heldVersion = undefined;
      return response;
    };
    const canvasFrameTrace = (version: number, history = toHost, outbound = toView) => {
      const publication = outbound.filter(message => message.type === "multiDocumentGraphPublication")
        .findLast(message => message.documentVersion === version);
      const graph = publication?.status === "current" && publication.graph.valid && publication.canvasRuntime ? {
        hostDocumentUri: publication.canvasRuntime.rootDocumentId,
        graphRevision: publication.canvasRuntime.graphRevision,
        sourceRevision: publication.canvasRuntime.rootSourceRevision
      } : undefined;
      const matchesGraph = (value: typeof graph) => graph !== undefined && value?.hostDocumentUri === graph.hostDocumentUri &&
        value?.graphRevision === graph.graphRevision && value?.sourceRevision === graph.sourceRevision;
      const requests = history.filter(message => message.type === "rustEvaluationRequest")
        .flatMap(message => message.canvasGraphIdentity?.documentVersion === version ? [{
          id: message.id, graph: message.canvasGraphIdentity
        }] : []);
      const currentRequests = requests.filter(request => matchesGraph(request.graph));
      const accepted = history.filter(message => message.type === "runtimeDiagnosticsPublication")
        .filter(message => "rustRequestId" in message).findLast(message => message.documentVersion === version &&
          matchesGraph(message.graphIdentity) && currentRequests.some(request => request.id === message.rustRequestId));
      const frame = history.findLast(message => message.type === "canvasFrameDrawn");
      const ready = history.filter(message => message.type === "webviewReady")
        .findLast(message => "incarnationId" in message);
      const progress = outbound.filter(message => message.type === "canvasUpdateProgress")
        .findLast(message => message.documentVersion === version);
      const terminals = history.filter(message => message.type === "surfaceDiagnosticsPublication")
        .filter(message => message.documentVersion === version && message.surface === "canvas" &&
          message.canvasUpdate?.outcome === "terminal");
      const isCurrentTerminal = (message: typeof terminals[number]) => ready !== undefined && progress !== undefined &&
        message.incarnationId === ready.incarnationId && message.canvasUpdate?.generation === progress.generation &&
        (message.graphIdentity === undefined || matchesGraph(message.graphIdentity));
      const terminal = terminals.findLast(isCurrentTerminal);
      const unmatchedTerminals = terminals.filter(message => !isCurrentTerminal(message));
      const matched = !!(frame && ready && progress && accepted && matchesGraph(frame.graphIdentity) &&
        frame.documentVersion === version && frame.incarnationId === ready.incarnationId &&
        frame.sourceRevision === graph?.sourceRevision && frame.evaluationRevision === graph?.graphRevision &&
        frame.updateGeneration === progress.generation && frame.evaluationRequestRevision === accepted.evaluationRequestRevision &&
        (!terminal || history.indexOf(frame) > history.indexOf(terminal)));
      const replies = outbound.filter(message => message.type === "rustEvaluationResponse" || message.type === "rustEvaluationError")
        .filter(message => currentRequests.some(request => request.id === message.id))
        .map(message => ({
          id: message.id, type: message.type, held: message === heldResponse,
          error: message.type === "rustEvaluationError" ? message.error : undefined
        }));
      const reply = accepted ? replies.find(message => message.id === accepted.rustRequestId) : replies.at(-1);
      const stage = terminal && !matched ? "Canvas reported terminal instead of drawing"
        : !graph ? "missing current graph"
          : !currentRequests.length ? "no Rust request"
            : !reply ? "no Rust response"
              : reply.held ? "Rust response held"
                : reply.type === "rustEvaluationError" ? "Rust response failed"
                  : !accepted ? "response sent; no matching accepted runtime"
                    : !matched ? "runtime accepted; no matching Canvas draw" : "drawn";
      return { graph, requests, accepted, frame, progress, terminal, unmatchedTerminals, matched, replies, stage };
    };
    const layerControlsReady = () => mounted?.container.querySelector<HTMLInputElement>(
      '[data-canvas-viewport="true"] input[aria-label="Show layer default"]'
    )?.disabled === false;
    const initialLayerControlsRequired = moduleExample || exampleConst;
    const completeInitialFrame = () => {
      if (!resolveInitialFrame) return;
      const trace = canvasFrameTrace(1);
      const reply = toView.filter(item => item.type === "rustEvaluationResponse" || item.type === "rustEvaluationError")
        .findLast(item => item.id === trace.accepted?.rustRequestId);
      if (trace.matched && reply?.type === "rustEvaluationResponse" && (!initialLayerControlsRequired || layerControlsReady())) {
        resolveInitialFrame(reply.payload as EvaluationPayload);
        resolveInitialFrame = undefined;
      }
    };
    const initialFrameError = () => {
      const trace = canvasFrameTrace(1);
      const layerReady = layerControlsReady();
      const stage = trace.matched && initialLayerControlsRequired && !layerReady ? "drawn; Layer controls not ready" : trace.stage;
      return { ...trace, stage, layerReady, bridgeErrors: errors.map(String) };
    };
    if (initialFrame) onTestFailed(() => {
      console.error(`${kind}: first Canvas frame trace`, JSON.stringify(initialFrameError()));
    });
    let holdDefinitionProbe = false;
    let holdOverlapFocusLoss = false;
    const deliverToView = (message: ExtensionToVscodeMessage) => {
      const data = JSON.parse(JSON.stringify(message));
      queueMicrotask(() => {
        if (!bridgeClosed) act(() => { window.dispatchEvent(new MessageEvent("message", { data })); });
      });
    };
    panel.webview.postMessage.mockImplementation((message: ExtensionToVscodeMessage) => {
      toView.push(message);
      if ((holdDefinitionProbe && message.type === "canvasSourceDefinitionShortcutProbe") ||
          (holdOverlapFocusLoss && message.type === "canvasOverlapFocusLost")) return Promise.resolve(true);
      if (heldVersion !== undefined && message.type === "rustEvaluationResponse" &&
          toHost.some(request => request.type === "rustEvaluationRequest" && request.id === message.id &&
            request.canvasGraphIdentity?.documentVersion === heldVersion)) {
        heldResponse = message;
        onHeldResponse?.(message);
        return Promise.resolve(true);
      }
      deliverToView(message);
      return Promise.resolve(true);
    });
    const api: VscodeWebviewApi = { postMessage: message => {
      if (bridgeClosed) return;
      toHost.push(message);
      if (message.type === "canvasFrameDrawn" || message.type === "runtimeDiagnosticsPublication") {
        completeInitialFrame();
      }
      const request = handle(JSON.parse(JSON.stringify(message))).catch(error => { errors.push(error); });
      pending.add(request);
      void request.then(() => pending.delete(request));
    } };
    setVscodeWebviewApi(api);
    useCadDocumentStore.setState(initialCadDocumentState());
    useCadUiStore.setState(initialCadUiState());
    const { VSCodeApp } = await vi.importActual<typeof import("../../src/vscode/VSCodeApp")>(
      "../../src/vscode/VSCodeApp.tsx?issue2558-real-canvas"
    );
    mounted = render(createElement(VSCodeApp, { api }));
    const viewport = mounted.container.querySelector<HTMLElement>("[data-canvas-viewport='true']")!;
    expect(viewport).toBeTruthy();
    Object.assign(viewport, { setPointerCapture: trackMock(vi.fn()), hasPointerCapture: () => false, releasePointerCapture: trackMock(vi.fn()) });
    const expectCurrentFrame = () => {
      const publication = toView.findLast(message => message.type === "multiDocumentGraphPublication");
      expect(publication).toMatchObject({ status: "current", documentVersion: doc.version, graph: { valid: true } });
      const frame = toHost.findLast(message => message.type === "canvasFrameDrawn");
      expect(frame).toMatchObject({
        documentVersion: doc.version,
        graphIdentity: { graphRevision: publication?.type === "multiDocumentGraphPublication" ? publication.graph?.revision : undefined }
      });
      expect(viewport.querySelector<HTMLInputElement>('input[aria-label="Show layer default"]')?.disabled).toBe(false);
    };
    const awaitInitialFrame = async (frame: Promise<EvaluationPayload>) => {
      // The current draw and its Layer view receipt can settle independently.
      // Observe the actual ready control inside the same existing deadline.
      const layerReadyObserver = initialLayerControlsRequired ? new MutationObserver(completeInitialFrame) : undefined;
      layerReadyObserver?.observe(viewport, { subtree: true, childList: true, attributes: true, attributeFilter: ["disabled"] });
      completeInitialFrame();
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        timer = setTimeout(() => {
          const trace = initialFrameError();
          rejectInitialFrame?.(new Error(`${kind}: ${trace.stage}; ${JSON.stringify(trace)}`));
        }, Math.max(0, nativeFrameDeadline - performance.now()));
        return await frame;
      } catch (error) {
        frameWaitFailed = true;
        throw error;
      } finally {
        clearTimeout(timer);
        layerReadyObserver?.disconnect();
        resolveInitialFrame = undefined;
        rejectInitialFrame = undefined;
      }
    };
    if (revealConst) {
      const payload = initialFrame ? await awaitInitialFrame(initialFrame) : await vi.waitFor(() => {
        expectCurrentFrame();
        const message = toView.findLast(item => item.type === "rustEvaluationResponse");
        if (message?.type !== "rustEvaluationResponse") throw Error("No native evaluation");
        return message.payload as EvaluationPayload;
      });
      if (initialFrame) expectCurrentFrame();
      const valueAt=(y:number)=>payload.computedGeometryValues?.find(entry=>revealType==="point"?entry.value.kind==="point"&&entry.value.y===y:
        revealType==="path"?entry.value.kind==="arcLine"&&entry.value.center.y===y:entry.value.kind==="line"&&entry.value.start.y===y);
      const line=valueAt(6);
      expect(line?.value).toMatchObject(revealType==="point"?{kind:"point",x:8,y:6}:revealType==="path"?{kind:"arcLine",center:{x:8,y:6},radius:6,sweepAngleDeg:180}:
        {kind:"line",start:{x:2,y:6},end:{x:14,y:6}});
      expect(payload.computedGeometry.some(row=>row.name==="Local"||row.name.endsWith(" Local"))).toBe(false);
      if(externalConst)expect(valueAt(15)?.occurrence.instancePath[0]).not.toBe(line?.occurrence.instancePath[0]);
      const revealAt = async (offset: number) => {
        editor.selection.active = doc.positionAt(offset);
        const from = toView.length;
        await act(async () => {
          await commandHandlerFor("nuinuiCAD.revealInCanvas")!();
          await Promise.all([...pending]);
        });
        return vi.waitFor(() => {
          const message = toView.slice(from).find(item => item.type === "canvasNavigationRequest");
          if (message?.type !== "canvasNavigationRequest") throw Error("No registered Reveal request");
          expect(toHost).toContainEqual(expect.objectContaining({
            type: "canvasNavigationResult", requestId: message.requestId, status: "resolved"
          }));
          return message;
        });
      };
      const offset = source.indexOf(revealArg) + revealArg.length + (externalConst || controlConst ? "A.".length : exampleConst ? 0 : "G::".length);
      const selectBefore = useCadUiStore.getState().selectedElementIds;
      const request = await revealAt(offset);
      if (externalConst || exampleConst) expect("runtimeProjection" in request ? request.runtimeProjection : undefined).toMatchObject({ immutableGeometry: {occurrence:line?.occurrence,interfaceType:revealType} });
      await vi.waitFor(() => expect(toView).toContainEqual({ type: "focusCanvas", requestId: request.requestId }));
      expect(useCadUiStore.getState().selectedElementIds).toEqual(selectBefore);
      const overlay = () => mounted?.container.querySelector("[data-immutable-geometry-reveal]");
      const revealName = () => mounted?.container.querySelector("[data-immutable-geometry-reveal-name]");
      const expectedName = controlConst ? ambiguousGeneratedConst ? undefined : generatedConst ? "I[0]::Local" : "I::Local" :
        externalConst ? `A::${externalAlias ? "Child::" : ""}G::Local` :
        exampleConst ? "Face::FaceParts::Local" : "G::Local";
      await vi.waitFor(() => expect(overlay()).not.toBeNull());
      const evaluationsBeforeNames = toHost.filter(item => item.type === "rustEvaluationRequest").length;
      for (const [showCanvasPointNames, showCanvasGeometryNames] of [[false,false],[true,false],[true,true],[false,true],[true,true]]) {
        await act(async () => { useCadUiStore.setState({ showCanvasPointNames, showCanvasGeometryNames }); });
        expect(overlay()).not.toBeNull();
        if (revealType === "point" ? showCanvasPointNames : showCanvasGeometryNames) {
          expect(revealName()?.textContent).toBe(expectedName);
        } else expect(revealName()).toBeNull();
      }
      expect(toHost.filter(item => item.type === "rustEvaluationRequest")).toHaveLength(evaluationsBeforeNames);
      const centre = worldToScreen(expectedCentre, { width: 500, height: 400 }, useCadUiStore.getState().canvasViewport);
      expect(centre.x).toBeCloseTo(250, 5);
      expect(centre.y).toBeCloseTo(200, 5);
      await act(async () => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); });
      expect(overlay()).toBeNull();
      expect(revealName()).toBeNull();
      const fromLabel = await revealAt(source.indexOf(revealArg) + 1);
      if (externalConst || exampleConst) {
        expect("runtimeProjection" in fromLabel ? fromLabel.runtimeProjection : undefined).toMatchObject({ immutableGeometry: {occurrence:line?.occurrence,interfaceType:revealType} });
      }
      await vi.waitFor(() => expect(overlay()).not.toBeNull());
      expect(overlay()?.getAttribute("data-immutable-geometry-reveal")).toBe(revealType==="point"?"point":"path");
      expect((overlay() as HTMLElement).style.pointerEvents).toBe("none");
      expect(revealName()?.textContent).toBe(expectedName);
      if(!externalConst){
        const declaration=await revealAt(source.indexOf("const Local")+"const ".length+1);
        if(exampleConst)expect("runtimeProjection" in declaration?declaration.runtimeProjection:undefined).toMatchObject({
          immutableGeometry:{occurrence:line?.occurrence,interfaceType:revealType}});
        await vi.waitFor(()=>expect(overlay()).not.toBeNull());
        expect(revealName()?.textContent).toBe(expectedName);
      }
      if (revealType !== "point") {
        await revealAt(source.indexOf("#end")-1);
        expect(overlay()?.getAttribute("data-immutable-geometry-reveal")).toBe("point");
        expect(revealName()?.textContent).toBe(expectedName + ".end");
        // Accessors use point-name visibility, regardless of their parent path.
        await act(async () => { useCadUiStore.setState({showCanvasPointNames:false,showCanvasGeometryNames:true}); });
        expect(overlay()).not.toBeNull();
        expect(revealName()).toBeNull();
        await act(async () => { useCadUiStore.setState({showCanvasPointNames:true,showCanvasGeometryNames:false}); });
        expect(revealName()?.textContent).toBe(expectedName + ".end");
        await act(async () => { useCadUiStore.setState({showCanvasGeometryNames:true}); });
      }
      const failedRevealFrom = toView.length;
      const errorsBefore = mocks.showErrorMessage.mock.calls.length;
      const viewportBeforeRefusal = useCadUiStore.getState().canvasViewport;
      await act(async () => {
        editor.selection.active = doc.positionAt(source.indexOf("no target here"));
        commandHandlerFor("nuinuiCAD.revealInCanvas")!();
        await Promise.all([...pending]);
      });
      await vi.waitFor(() => expect(mocks.showErrorMessage.mock.calls.length).toBeGreaterThan(errorsBefore));
      expect(toView.slice(failedRevealFrom).some(message => message.type === "canvasNavigationRequest")).toBe(false);
      expect(overlay()).toBeNull();
      const beforeOldResult = toHost.length;
      await act(async () => {
        window.dispatchEvent(new MessageEvent("message", { data: fromLabel }));
      });
      expect(toHost.slice(beforeOldResult)).toContainEqual(expect.objectContaining({
        type: "canvasNavigationResult", requestId: fromLabel.requestId, status: "failed", reason: "source-mismatch"
      }));
      expect(mocks.showErrorMessage.mock.calls.length).toBe(errorsBefore + 1);
      expect(overlay()).toBeNull();
      expect(useCadUiStore.getState().canvasViewport).toEqual(viewportBeforeRefusal);
      expect(useCadUiStore.getState().selectedElementIds).toEqual(selectBefore);
      await revealAt(offset);
      await vi.waitFor(() => expect(overlay()).not.toBeNull());
      const staleRequest = { ...request, requestId: request.requestId + 9000, documentVersion: request.documentVersion - 1 };
      await act(async () => {
        window.dispatchEvent(new MessageEvent("message", { data: staleRequest }));
      });
      expect(toHost).toContainEqual(expect.objectContaining({
        type: "canvasNavigationResult", requestId: staleRequest.requestId, status: "failed", reason: "source-mismatch"
      }));
      expect(overlay()).toBeNull();
      await revealAt(offset);
      await vi.waitFor(() => expect(overlay()).not.toBeNull());
      await revealAt(source.indexOf("line Ordinary") + "line ".length);
      expect(overlay()).toBeNull();
      expect(revealName()).toBeNull();
      expect(editor.edit).not.toHaveBeenCalled();
      expect(doc.getText()).toBe(source);
      expect(errors).toEqual([]);
      if(kind.startsWith("#3041")||controlConst){
        await revealAt(offset);
        await vi.waitFor(()=>expect(overlay()).not.toBeNull());
        if(externalConst){
          const second=await revealAt(source.indexOf("B.Out")+2);
          expect("runtimeProjection" in second?second.runtimeProjection:undefined).toMatchObject({
            immutableGeometry:{occurrence:valueAt(15)?.occurrence,interfaceType:revealType}});
          expect(revealName()?.textContent).toBe(expectedName!.replace(/^A::/,"B::"));
          const center=worldToScreen({x:8,y:18},{width:500,height:400},useCadUiStore.getState().canvasViewport);
          expect(center.x).toBeCloseTo(250,5);expect(center.y).toBeCloseTo(200,5);
          const watcher=mocks.savedFileWatchers[0]?.change;if(!watcher)throw Error("Missing saved dependency watcher");
          const prior=toView.findLast(message=>message.type==="multiDocumentGraphPublication");
          await writeFile(lib,libSource.replace("radius: 6","radius: 5"));
          await act(async()=>{watcher(vscode.Uri.file(lib));await Promise.all([...pending]);});
          await vi.waitFor(()=>{expect(overlay()).toBeNull();const latest=toView.findLast(message=>message.type==="multiDocumentGraphPublication");
            expect(latest).not.toBe(prior);});
        }else{
          await act(async()=>{doc.setSourceText(source+"\n// edited after Reveal");doc.version++;emitDocumentChange(doc,1);await Promise.all([...pending]);});
          await vi.waitFor(()=>expect(overlay()).toBeNull());
        }
        expect(revealName()).toBeNull();
        expect(editor.edit).not.toHaveBeenCalled();
      }
      return;
    }
    // Graph-backed ordinary mirror/F12 uses the existing exact frame gate.
    // Root-only native requests intentionally have no graph runtime receipt.
    if (initialFrame) {
      const awaitingFrame = awaitInitialFrame(initialFrame);
      if (ambiguousModuleReveal) {
        const awaitingHeldResponse = new Promise<NonNullable<typeof heldResponse>>(resolve => {
          if (heldResponse) resolve(heldResponse);
          else onHeldResponse = resolve;
        });
        // The existing absolute deadline also bounds the held-response
        // barrier. A frame cannot satisfy it while the actual reply is held.
        try {
          const first = await Promise.race([
            awaitingHeldResponse.then(response => ({ kind: "held" as const, response })),
            awaitingFrame.then(() => ({ kind: "premature frame" as const }))
          ]);
          expect(first.kind).toBe("held");
          if (first.kind !== "held") throw Error("Canvas drew before native response delivery");
          const trace = canvasFrameTrace(1);
          expect(trace.stage, JSON.stringify(trace)).toBe("Rust response held");
          expect(trace.matched).toBe(false);
          expect(resolveInitialFrame).toBeDefined();
          expect(takeHeldResponse()).toBe(first.response);
          deliverToView(first.response);
        } catch (error) {
          rejectInitialFrame?.(error instanceof Error ? error : new Error(String(error)));
          await awaitingFrame.catch(() => undefined);
          throw error;
        } finally {
          onHeldResponse = undefined;
        }
      }
      await awaitingFrame;
      expectCurrentFrame();
      if (ambiguousModuleReveal) {
        const trace = canvasFrameTrace(1);
        expect(trace.stage, JSON.stringify(trace)).toBe("drawn");
        expect(canvasFrameTrace(1, toHost.filter(message => message.type !== "canvasFrameDrawn")).matched).toBe(false);
        const staleFrame = { ...trace.frame!, documentVersion: 0 };
        expect(canvasFrameTrace(1, [...toHost, staleFrame]).matched).toBe(false);
      }
    }
    const toggleLayer = async (name: string, checked: boolean) => {
      const control = () => viewport.querySelector<HTMLInputElement>(`input[aria-label="Show all layers named ${name}"], input[aria-label="Show layer ${name}"]`);
      await vi.waitFor(() => {
        expect(control()).not.toBeNull();
        expect(control()?.disabled).toBe(false);
        expect(control()?.checked).toBe(!checked);
      });
      await act(async () => { fireEvent.click(control()!); await Promise.all([...pending]); });
      await vi.waitFor(() => expect(control()?.checked).toBe(checked));
    };
    if (reverseReveal || ambiguousModuleReveal) {
      if (!initialFrame) await vi.waitFor(expectCurrentFrame);
      for (const name of moduleReverseReveal || ambiguousModuleReveal
        ? ["Hide"] : ["Hide", "Inlet", "Alternate", "CoupledGuide", "PinGuide"]) await toggleLayer(name, false);
    }
    const owner = await vi.waitFor(() => {
      expectCurrentFrame();
      for (const message of [...toView].reverse()) {
        if (message.type !== "rustEvaluationResponse") continue;
        const payload = message.payload as EvaluationPayload;
        const hit = payload.mirrorCopyPreviews?.find(preview =>
          preview.preview.groups.some(group => {
            const point = group.segments[0]?.start;
            return point && (fitMirror
              ? Math.abs(point.x - 10) < 1e-8 && Math.abs(point.y - 20) < 1e-8
              : point.x === -20 && point.y === 10);
          }));
        if (hit && moduleExample) expect(payload.mirrorCopyPreviews).toContainEqual(expect.objectContaining({
          preview: expect.objectContaining({ groups: expect.arrayContaining([expect.objectContaining({
            segments: expect.arrayContaining([expect.objectContaining({ start: expect.objectContaining({ x: -70 }) })])
          })]) })
        }));
        if (hit && useCadUiStore.getState().canvasSelectionEligibleElementIds?.has(hit.elementId)) {
          expect(payload.computedGeometry.some(geometry => geometry.elementId === hit.elementId)).toBe(false);
          return hit.elementId;
        }
      }
      throw Error(JSON.stringify({
        toHost: toHost.map(m => m.type), errors: errors.map(String),
        diagnostics: mocks.diagnosticCollections[0]?.entries.get(doc.uri.toString()),
        graph: toView.filter(m => m.type === "multiDocumentGraphPublication").map(m => m.status === "current"
          ? { valid: m.graph.valid, diagnostics: m.graph.diagnostics, runtime: m.canvasRuntime && { identityOnly: m.canvasRuntime.identityOnly,
            rust: m.canvasRuntime.preparedRustEvaluation?.rustEligible } } : m.status)
      }));
    }, { timeout: 3000 });
    if (fitMirror) {
      const selectBefore = useCadUiStore.getState().selectedElementIds;
      await act(async () => {
        panel!.active = true;
        mocks.activeTabInput = canvasTabInputFor();
        emitPanelViewState(panel!);
        viewport.focus();
        await commandHandlerFor("nuinuiCAD.fitDrawing")!();
        await Promise.all([...pending]);
      });
      await vi.waitFor(() => {
        const fitted = useCadUiStore.getState().canvasViewport;
        // The diagonal reflection gives Right the unique minX (10) and
        // Upper the unique maxY (75). Neither source stroke supplies these.
        expect(fitted.panX).toBeCloseTo(-42.5 * fitted.zoom);
        expect(fitted.panY).toBeCloseTo(42.5 * fitted.zoom);
        expect(fitted.zoom).toBeCloseTo((400 - 64) / 65);
      });
      expect(useCadUiStore.getState().selectedElementIds).toEqual(selectBefore);
      expect(editor.edit).not.toHaveBeenCalled();
      expect(doc.getText()).toBe(source);
      expect(errors).toEqual([]);
      return;
    }
    if (reverseReveal) {
      const revealAt = async (offset: number) => {
        editor.selection.active = doc.positionAt(offset);
        const from = toView.length;
        await act(async () => {
          await commandHandlerFor("nuinuiCAD.revealInCanvas")!();
          await Promise.all([...pending]);
        });
        const request = await vi.waitFor(() => {
          const recorded = toView.slice(from).find(message => message.type === "canvasNavigationRequest");
          if (recorded?.type !== "canvasNavigationRequest") throw Error("No registered Reveal request at " + offset + " " + doc.getText().slice(offset, offset + 30) + " " + JSON.stringify(mocks.showErrorMessage.mock.calls.at(-1)));
          return recorded;
        });
        return vi.waitFor(() => {
          const result = toHost.find(message => message.type === "canvasNavigationResult" &&
            message.requestId === request.requestId && message.status !== "focused");
          if (result?.type !== "canvasNavigationResult") throw Error("No real Canvas Reveal result");
          return result;
        });
      };
      if (ambiguousModuleReveal) {
        const before = useCadUiStore.getState().selectedElementIds;
        const viewportBefore=useCadUiStore.getState().canvasViewport;
        expect(await revealAt(source.indexOf("line Preview") + "line ".length))
          .toMatchObject({ status: "failed", reason: "no-revealable-runtime-target" });
        expect(useCadUiStore.getState().selectedElementIds).toEqual(before);
        expect(useCadUiStore.getState().canvasViewport).toEqual(viewportBefore);
        expect(editor.edit).not.toHaveBeenCalled();
        return;
      }
      expect(await revealAt(source.indexOf("line Preview") + "line ".length)).toMatchObject({ status: "resolved" });
      const earlierRequest = toView.findLast(message => message.type === "canvasNavigationRequest");
      if (earlierRequest?.type !== "canvasNavigationRequest") throw Error("Missing original mirror reveal request");
      expect(useCadUiStore.getState().selectedElementIds).toEqual([owner]);
      // Both disjoint reflected y levels (10 and 45), not the original
      // strokes at positive x, determine the fitted viewport centre.
      const camera = useCadUiStore.getState().canvasViewport;
      const centre = worldToScreen({ x: -30, y: 27.5 }, { width: 500, height: 400 }, camera);
      expect(centre.x).toBeCloseTo(250, 5);
      expect(centre.y).toBeCloseTo(200, 5);
      const ordinary = await revealAt(source.indexOf("line Right") + "line ".length);
      expect(ordinary).toMatchObject({ status: "resolved" });
      expect(useCadUiStore.getState().selectedElementIds).toHaveLength(1);
      expect(useCadUiStore.getState().selectedElementIds).not.toContain(owner);
      const baseSelection = useCadUiStore.getState().selectedElementIds;
      expect(await revealAt(source.lastIndexOf("[Right]") + 2)).toMatchObject({ status: "resolved" });
      expect(useCadUiStore.getState().selectedElementIds).toEqual(baseSelection);
      const baseHistory=useCadDocumentStore.getState().selectionPast;
      const baseLayers=useCadUiStore.getState().canvasLayerViewOverrides;
      const revealNamed = (name: string, kind = "line") => revealAt(source.indexOf(`${kind} ${name}`) + kind.length + 1);
      const temporary=async(name:string,count=1,kind?:string)=>{
        expect(await revealNamed(name,kind)).toMatchObject({status:"resolved",degradations:[]});
        expect(viewport.querySelector('[data-immutable-geometry-reveal="cohort"]')?.getAttribute("data-layer-only-reveal-count")).toBe(String(count));
        expect(useCadUiStore.getState().selectedElementIds).toEqual(baseSelection);
        expect(useCadDocumentStore.getState().selectionPast).toBe(baseHistory);
        expect(useCadUiStore.getState().canvasLayerViewOverrides).toBe(baseLayers);
      };
      const unavailable=async(name:string,kind?:string)=>{
        const before=useCadUiStore.getState().canvasViewport;
        const result=await revealNamed(name,kind);
        expect(result).toMatchObject({status:"failed",reason:"no-revealable-runtime-target"});
        expect(result.status==="failed"&&result.hiddenLayers).toBeUndefined();
        expect(viewport.querySelector('[data-immutable-geometry-reveal="cohort"]')).toBeNull();
        expect(useCadUiStore.getState().canvasViewport).toEqual(before);
      };
      if (moduleReverseReveal) {
        await temporary("HiddenMirror");
      } else {
        await temporary("HiddenMirror");
        await temporary("HiddenSource");
        await temporary("FromHiddenSource");
        await temporary("BothHidden");
        await temporary("Alternative",2);
        await temporary("Inner");
        const display = {
          showCanvasPoints: useCadUiStore.getState().showCanvasPoints,
          showCanvasDraggableTargets: useCadUiStore.getState().showCanvasDraggableTargets
        };
        await act(async () => {
          useCadUiStore.setState({ showCanvasPoints: false, showCanvasDraggableTargets: false });
        });
        await unavailable("Pin", "point");
        await act(async () => { useCadUiStore.setState({ showCanvasPoints: true }); });
        await temporary("Pin",1,"point");
        await act(async () => { useCadUiStore.setState(display); });
        await temporary("CoupledEdge");
        await unavailable("Inactive");
        await temporary("Unshown");
        await temporary("HiddenArc",1,"arc");
        if(hasNativeLabelFace){
          await temporary("HiddenLabel",1,"text");
          await vi.waitFor(()=>expect([...viewport.querySelectorAll("svg tspan")].map(node=>node.textContent)).toContain("Temporary guide"));
        }
      }
      expect(useCadUiStore.getState().selectedElementIds).toEqual(baseSelection);
      expect(doc.getText()).toBe(source);
      if (!moduleReverseReveal) {
        const disclosure = viewport.querySelector<HTMLButtonElement>('button[aria-label="Individual layers for CoupledGuide"]');
        expect(disclosure).not.toBeNull();
        await act(async () => { fireEvent.click(disclosure!); });
        const control = viewport.querySelector<HTMLInputElement>('input[aria-label="Show layer Namespace Coupled / CoupledGuide"]');
        expect(control).not.toBeNull();
        expect(control?.disabled).toBe(false);
        expect(control?.checked).toBe(false);
        const version = doc.version;
        const edits = mocks.applyEdit.mock.calls.length;
        await act(async () => { fireEvent.click(control!); await Promise.all([...pending]); });
        await vi.waitFor(() => expect(control?.checked).toBe(true));
        expect(await revealNamed("CoupledEdge")).toMatchObject({ status: "resolved" });
        expect(doc.getText()).toBe(source);
        expect(doc.version).toBe(version);
        expect(editor.edit).not.toHaveBeenCalled();
        expect(mocks.applyEdit).toHaveBeenCalledTimes(edits);
      }
      const edited = source.replace(moduleReverseReveal ? "baseLines: [Right, Upper]" : "baseLines: [Right, OverlapSource]", "baseLines: [Right]");
      await act(async () => {
        doc.setSourceText(edited);
        doc.version += 1;
        emitDocumentChange(doc);
        await Promise.all([...pending]);
      });
      await vi.waitFor(expectCurrentFrame);
      const atVersionTwo = useCadUiStore.getState();
      const emitted = toHost.length;
      await act(async () => {
        await (panel!.webview.postMessage as (message: unknown) => Promise<boolean>)(earlierRequest);
        await Promise.all([...pending]);
      });
      await vi.waitFor(() => expect(toHost.slice(emitted)).toContainEqual(expect.objectContaining({
        type: "canvasNavigationResult", requestId: earlierRequest.requestId, status: "failed", reason: "source-mismatch"
      })));
      expect(useCadUiStore.getState().selectedElementIds).toEqual(atVersionTwo.selectedElementIds);
      expect(useCadUiStore.getState().canvasViewport).toEqual(atVersionTwo.canvasViewport);
      expect(await revealAt(edited.indexOf("line HiddenMirror") + "line ".length)).toMatchObject({ status: "resolved" });
      expect(viewport.querySelector('[data-immutable-geometry-reveal="cohort"]')).not.toBeNull();
      await toggleLayer("Hide", true);
      expect(await revealAt(edited.indexOf("line HiddenMirror") + "line ".length)).toMatchObject({ status: "resolved" });
      expect(doc.getText()).toBe(edited);
      expect(editor.edit).not.toHaveBeenCalled();
      if (!moduleReverseReveal) {
        const layerLanguage = await import("@nuinuicad/nui-language");
        const layerDoc = compileFreshCanonicalText(edited, true);
        if (layerDoc.status === "fatal") throw Error("Coupled layer fixture must compile");
        const index = layerDoc.doc.statements.findIndex(statement =>
          statement.kind === "layerDeclaration" && statement.name === "CoupledGuide");
        const id = layerDoc.doc.statementMap?.statementIdByStatementIndex?.get(index);
        if (!id) throw Error("Missing coupled layer identity");
        const plan = layerLanguage.planDslLayerVisibilityOperation({
          sourceText: edited, sourceRevision: layerDoc.doc.spans.sourceMap.sourceRevision, compiled: layerDoc.doc,
          operation: { targets: [{ kind: "declaration", statementId: id }], visible: true }
        });
        expect(plan).toBeNull();
        expect(doc.getText()).toBe(edited);
      }
      if(moduleReverseReveal){
        // #2611: invoking the registered SOURCE command on the saved external
        // declaration must never navigate this root's materialized occurrence.
        const rootSelection=[...useCadUiStore.getState().selectedElementIds];
        const rootCamera=useCadUiStore.getState().canvasViewport;
        const rootRequests=toView.filter(message=>message.type==="canvasNavigationRequest").length;
        const panelsBefore=mocks.panels.length;
        const errorCount=mocks.showErrorMessage.mock.calls.length;
        const dependency=documentFor(lib,`file://${lib}`,libSource);
        dependency.languageId="nui";
        const dependencyEditor=editorFor(dependency);
        dependencyEditor.selection.active=dependency.positionAt(libSource.indexOf("line ExternalPreview")+"line ".length);
        await act(async()=>{
          mocks.textDocuments=[doc,dependency];
          mocks.activeTextEditor=dependencyEditor;
          mocks.visibleTextEditors=[editor,dependencyEditor];
          mocks.activeTabInput=new mocks.TabInputText(dependency.uri);
          emitDocumentOpen(dependency);
          emitActiveEditorChange(dependencyEditor);
          await commandHandlerFor("nuinuiCAD.revealInCanvas")!();
          await Promise.all([...pending]);
        });
        await vi.waitFor(()=>expect(mocks.showErrorMessage.mock.calls.slice(errorCount)).toEqual([
          ["There is no Canvas Reveal target at the current caret position."]
        ]));
        expect(mocks.panels).toHaveLength(panelsBefore);
        expect(toView.filter(message=>message.type==="canvasNavigationRequest")).toHaveLength(rootRequests);
        expect(useCadUiStore.getState().selectedElementIds).toEqual(rootSelection);
        expect(useCadUiStore.getState().canvasViewport).toEqual(rootCamera);
        expect(doc.getText()).toBe(edited);
        expect(dependency.getText()).toBe(libSource);
        expect(dependencyEditor.edit).not.toHaveBeenCalled();
      }
      expect(errors).toEqual([]);
      return;
    }
    const click = async (x: number, y = 10, acknowledgeHostFocus = true) => {
      const p = worldToScreen({ x, y }, { width: 500, height: 400 }, useCadUiStore.getState().canvasViewport);
      await act(async () => {
        if (acknowledgeHostFocus) {
          panel!.active = true;
          mocks.activeTabInput = canvasTabInputFor();
          emitPanelViewState(panel!);
        }
        viewport.focus();
        fireEvent.pointerDown(viewport, { clientX: p.x, clientY: p.y, pointerId: 2558, button: 0, buttons: 1 });
        fireEvent.pointerUp(viewport, { clientX: p.x, clientY: p.y, pointerId: 2558, button: 0, buttons: 0 });
        await Promise.all([...pending]);
      });
    };
    mocks.showTextDocument.mockResolvedValue(editor);
    const f12 = async () => {
      await act(async () => {
        await commandHandlerFor("nuinuiCAD.goToSourceDefinition")!();
        await Promise.all([...pending]);
      });
    };
    const expectReveal = async (name: string) => {
      editor.revealRange.mockClear();
      await f12();
      const declaration = doc.getText().indexOf(`line ${name} =`);
      expect(declaration).toBeGreaterThanOrEqual(0);
      const at = declaration + "line ".length;
      await vi.waitFor(() => expect(editor.revealRange).toHaveBeenCalledWith(
        expect.objectContaining({ start: doc.positionAt(at), end: doc.positionAt(at + name.length) }),
        expect.anything()
      ));
    };
    if (externalOccurrences) {
      const expectExternal = async (name: "A" | "B", y: number) => {
        const payload = toView.findLast(message => message.type === "rustEvaluationResponse")?.payload as EvaluationPayload;
        const rendered = payload.mirrorCopyPreviews?.filter(({ preview }) => preview.groups.some(group =>
          group.segments[0]?.start.x === -70 && group.segments[0]?.start.y === y));
        expect(rendered).toHaveLength(1);
        const externalOwner = rendered![0]!.elementId;
        expect(payload.computedGeometry.some(geometry => geometry.elementId === externalOwner)).toBe(false);
        await click(-80, y);
        expect(useCadUiStore.getState().selectedElementIds).toEqual([externalOwner]);
        await vi.waitFor(() => expect(toHost.findLast(message => message.type === "canvasObservationPublication"))
          .toMatchObject({ snapshot: { selectedElementIds: [externalOwner], nativeSelection: { containsReadOnlyOrdinary: true } } }));
        editor.revealRange.mockClear();
        await f12();
        const callee = "Neighbor";
        const prefix = `instance ${name} = lib::`;
        const offset = doc.getText().indexOf(prefix);
        expect(offset).toBeGreaterThanOrEqual(0);
        const start = offset + prefix.length;
        await vi.waitFor(() => expect(editor.revealRange).toHaveBeenCalledWith(
          expect.objectContaining({ start: doc.positionAt(start), end: doc.positionAt(start + callee.length) }),
          expect.anything()
        ));
        return externalOwner;
      };
      const a = await expectExternal("A", 10);
      expect(await expectExternal("B", 65)).not.toBe(a);
      const externalSelection = useCadUiStore.getState().selectedElementId;
      const focusSpy = trackMock(vi.spyOn(document, "hasFocus")).mockReturnValue(true);
      const hostTab = (active: boolean) => {
        panel!.active = active;
        mocks.activeTabInput = active ? canvasTabInputFor() : new mocks.TabInputText(doc.uri);
        emitPanelViewState(panel!);
      };
      const requests = () => toView.filter(message => message.type === "canvasSourceDefinitionRequest");
      const probe = () => {
        fireEvent.keyDown(viewport, { key: "F12", code: "F12" });
        return commandHandlerFor("nuinuiCAD.goToSourceDefinitionFromCanvasShortcut")!();
      };
      try {
        // The ordinary empty-selection binding may show a refusal but it
        // has no navigation request. Its physical key must not be consumed
        // by the following fallback (both in the same renderer focus epoch).
        const nativeBindings = JSON.parse(await readFile("vscode-extension/package.json", "utf8"))
          .contributes.keybindings as Array<{ command: string; args?: object }>;
        const emptyNativeId = "nuinuiCAD.explainEmptyCanvasDefinitionShortcut";
        const emptyBinding = nativeBindings.find(row => row.command === emptyNativeId);
        expect(emptyBinding?.args).toEqual({ canvasDefinitionShortcut: true });
        await click(140, -50);
        expect(useCadUiStore.getState().selectedElementIds).toEqual([]);
        const beforeEmpty = requests().length;
        await act(async () => {
          fireEvent.keyDown(viewport, { key: "F12", code: "F12" });
          await commandHandlerFor(emptyNativeId)!(emptyBinding?.args);
          await Promise.all([...pending]);
        });
        await vi.waitFor(() => expect(toView).toContainEqual(expect.objectContaining({
          type: "canvasOperationRefusalCheck", reason: "no-definition-selection"
        })));
        expect(requests()).toHaveLength(beforeEmpty);
        // VS Code does not dispatch any Canvas F12 when a webview input
        // has focus. That unhandled key cannot take a place in the FIFO.
        const selector = viewport.querySelector<HTMLInputElement>('input[aria-label="Show layer default"]')!;
        const blur = trackMock(vi.fn());
        window.addEventListener("blur", blur);
        try {
          await act(async () => {
            selector.focus();
            expect(document.activeElement).toBe(selector);
            fireEvent.keyDown(selector, { key: "F12", code: "F12" });
            await Promise.all([...pending]);
          });
          expect(blur).not.toHaveBeenCalled();
        } finally { window.removeEventListener("blur", blur); }
        // After jumping to B, the Workbench routes a Canvas F12 before the
        // active-tab acknowledgement has arrived on the Extension Host.
        await act(async () => { hostTab(false); await Promise.all([...pending]); });
        await click(-80, 10, false);
        expect(useCadUiStore.getState().selectedElementIds).toEqual([a]);
        const before = requests().length;
        editor.revealRange.mockClear();
        await act(async () => { await probe(); await Promise.all([...pending]); });
        await vi.waitFor(() => expect(toHost).toContainEqual(expect.objectContaining({
          type: "canvasSourceDefinitionShortcutProof", selection: expect.objectContaining({ runtimeElementId: a })
        })));
        expect(requests()).toHaveLength(before);
        expect(editor.revealRange).not.toHaveBeenCalled();
        await act(async () => { hostTab(true); await Promise.all([...pending]); });
        const start = source.indexOf("instance A = lib::") + "instance A = lib::".length;
        await vi.waitFor(() => expect(editor.revealRange).toHaveBeenCalledWith(
          expect.objectContaining({ start: doc.positionAt(start), end: doc.positionAt(start + "Neighbor".length) }),
          expect.anything()
        ));
        expect(requests()).toHaveLength(before + 1);
        expect(requests().at(-1)).toMatchObject({ selectedRuntimeElementId: a });

        // A later click before acknowledgment invalidates the earlier key.
        await act(async () => { hostTab(false); await Promise.all([...pending]); });
        await click(-80, 65, false);
        const proofCount = toHost.filter(message => message.type === "canvasSourceDefinitionShortcutProof").length;
        await act(async () => { await probe(); await Promise.all([...pending]); });
        await vi.waitFor(() => expect(toHost.filter(message => message.type === "canvasSourceDefinitionShortcutProof"))
          .toHaveLength(proofCount + 1));
        expect(toHost.findLast(message => message.type === "canvasSourceDefinitionShortcutProof")).toMatchObject({
          selection: { runtimeElementId: externalSelection }
        });
        await click(-80, 10, false);
        editor.revealRange.mockClear();
        await act(async () => { hostTab(true); await Promise.all([...pending]); });
        expect(requests()).toHaveLength(before + 1);
        expect(editor.revealRange).not.toHaveBeenCalled();
        // Also hold the Host→Webview probe itself until AFTER another
        // trusted selection change, not just after the proof was captured.
        await act(async () => { hostTab(false); await Promise.all([...pending]); });
        await click(-80, 10, false);
        holdDefinitionProbe = true;
        await act(async () => { await probe(); await Promise.all([...pending]); });
        const delayedProbe = toView.findLast(message => message.type === "canvasSourceDefinitionShortcutProbe");
        if (!delayedProbe || delayedProbe.type !== "canvasSourceDefinitionShortcutProbe") throw new Error("missing probe");
        await click(-80, 65, false);
        expect(useCadUiStore.getState().selectedElementIds).toEqual([externalSelection]);
        holdDefinitionProbe = false;
        await act(async () => {
          window.dispatchEvent(new MessageEvent("message", { data: JSON.parse(JSON.stringify(delayedProbe)) }));
          await Promise.all([...pending]);
        });
        await vi.waitFor(() => expect(toHost.findLast(message => message.type === "canvasSourceDefinitionShortcutProof"))
          .toMatchObject({ probeId: delayedProbe.probeId, selection: null }));
        editor.revealRange.mockClear();
        await act(async () => { hostTab(true); await Promise.all([...pending]); });
        expect(requests()).toHaveLength(before + 1);
        expect(editor.revealRange).not.toHaveBeenCalled();

        // Main-thread key events can both precede Extension Host dispatch.
        // The first native callback must retire A, not consume B's key.
        await act(async () => { hostTab(false); await Promise.all([...pending]); });
        await click(-80, 10, false);
        fireEvent.keyDown(viewport, { key: "F12", code: "F12" });
        await click(-80, 65, false);
        fireEvent.keyDown(viewport, { key: "F12", code: "F12" });
        const dispatch = commandHandlerFor("nuinuiCAD.goToSourceDefinitionFromCanvasShortcut")!;
        const count = () => toHost.filter(message => message.type === "canvasSourceDefinitionShortcutProof").length;
        const first = count();
        await act(async () => { await dispatch(); await Promise.all([...pending]); });
        await vi.waitFor(() => expect(count()).toBe(first + 1));
        expect(toHost.findLast(message => message.type === "canvasSourceDefinitionShortcutProof"))
          .toMatchObject({ selection: null });
        expect(requests()).toHaveLength(before + 1);
        await act(async () => { await dispatch(); await Promise.all([...pending]); });
        await vi.waitFor(() => expect(count()).toBe(first + 2));
        expect(toHost.findLast(message => message.type === "canvasSourceDefinitionShortcutProof"))
          .toMatchObject({ selection: { runtimeElementId: externalSelection } });
        await act(async () => { hostTab(true); await Promise.all([...pending]); });
        const b = source.indexOf("instance B = lib::") + "instance B = lib::".length;
        await vi.waitFor(() => expect(editor.revealRange).toHaveBeenCalledWith(
          expect.objectContaining({ start: doc.positionAt(b), end: doc.positionAt(b + "Neighbor".length) }),
          expect.anything()
        ));
        expect(requests()).toHaveLength(before + 2);
        expect(requests().at(-1)).toMatchObject({ selectedRuntimeElementId: externalSelection });
        await expectExternal("B", 65);

        // Let the original, valid proof arrive, then change Source before
        // the Workbench's active-tab acknowledgement can consume it.
        await act(async () => { hostTab(false); await Promise.all([...pending]); });
        await click(-80, 10, false);
        const beforeSourceChange = count();
        await act(async () => { await probe(); await Promise.all([...pending]); });
        await vi.waitFor(() => expect(count()).toBe(beforeSourceChange + 1));
        expect(toHost.findLast(message => message.type === "canvasSourceDefinitionShortcutProof"))
          .toMatchObject({ selection: { runtimeElementId: a, documentVersion: doc.version } });
        editor.revealRange.mockClear();
        const beforeAck = requests().length;
        await act(async () => {
          doc.setSourceText(source + "// new Source version\n");
          doc.version += 1;
          emitDocumentChange(doc);
          await Promise.all([...pending]);
        });
        await vi.waitFor(expectCurrentFrame);
        await act(async () => { hostTab(true); await Promise.all([...pending]); });
        expect(requests()).toHaveLength(beforeAck);
        expect(editor.revealRange).not.toHaveBeenCalled();

        // A real provisional overlap menu must cancel a previously valid
        // shortcut without converting the provisional choice into a jump.
        await act(async () => { hostTab(false); await Promise.all([...pending]); });
        await click(-80, 65, false);
        const beforeOverlap = count();
        await act(async () => { await probe(); await Promise.all([...pending]); });
        await vi.waitFor(() => expect(count()).toBe(beforeOverlap + 1));
        expect(toHost.findLast(message => message.type === "canvasSourceDefinitionShortcutProof"))
          .toMatchObject({ selection: { runtimeElementId: externalSelection } });
        holdOverlapFocusLoss = true;
        await click(-80, 140, false);
        await vi.waitFor(() => expect(toHost.findLast(message => message.type === "canvasOverlapFocusWatch"))
          .toMatchObject({ active: true }));
        await act(async () => { hostTab(true); await Promise.all([...pending]); });
        expect(requests()).toHaveLength(beforeAck);
        expect(editor.revealRange).not.toHaveBeenCalled();
        const focusLoss = toView.findLast(message => message.type === "canvasOverlapFocusLost");
        expect(focusLoss).toBeDefined();
        holdOverlapFocusLoss = false;
        await act(async () => {
          window.dispatchEvent(new MessageEvent("message", { data: JSON.parse(JSON.stringify(focusLoss)) }));
          await Promise.all([...pending]);
        });
        await vi.waitFor(() => expect(toHost.findLast(message => message.type === "canvasOverlapFocusWatch"))
          .toMatchObject({ active: false }));
      } finally { focusSpy.mockRestore(); }
      const writes = mocks.writeReferenceClipboard.mock.calls.length;
      fireEvent.contextMenu(viewport);
      expect(JSON.parse(viewport.dataset.vscodeContext ?? "{}")["nuinuiCAD.canvasCanCopyReference"]).not.toBe(true);
      await act(async () => {
        await commandHandlerFor("nuinuiCAD.copyCanvasReference")!();
        await commandHandlerFor("nuinuiCAD.duplicateAsSnapshot")!();
        fireEvent.keyDown(viewport, { key: "Delete" });
        await Promise.all([...pending]);
      });
      expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(writes);
      const nested = (toView.findLast(message => message.type === "rustEvaluationResponse")?.payload as EvaluationPayload)
        .mirrorCopyPreviews?.find(({ preview }) =>
          preview.groups.some(group => group.segments[0]?.start.x === -70 && group.segments[0]?.start.y === 115));
      expect(nested).toBeDefined();
      await click(-80, 115);
      expect(useCadUiStore.getState().selectedElementIds).toEqual([]);
      editor.revealRange.mockClear();
      await f12();
      expect(editor.revealRange).not.toHaveBeenCalled();
      const edited = source.replace("A = lib::Neighbor(dy: 10)", "A = lib::Neighbor(dy: 65)")
        .replace("B = lib::Neighbor(dy: 65)", "B = lib::Neighbor(dy: 10)");
      const setSource = async (text: string) => {
        await act(async () => {
          doc.setSourceText(text);
          doc.version += 1;
          emitDocumentChange(doc);
          await Promise.all([...pending]);
        });
      };
      // Subscribe before the edit: the graph can be published before the
      // native response, which shares the fixture's existing frame deadline.
      const setSourceAndHoldResponse = async (version: number, text: string) => {
        heldVersion = version;
        const reply = new Promise<NonNullable<typeof heldResponse>>(resolve => { onHeldResponse = resolve; });
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          await setSource(text);
          return await Promise.race([reply, new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error(
              `Canvas v${version} did not receive the held Rust response: ${JSON.stringify(canvasFrameTrace(version))}`
            )), Math.max(0, nativeFrameDeadline - performance.now()));
          })]);
        } catch (error) {
          frameWaitFailed = true;
          throw error;
        } finally {
          clearTimeout(timer);
          onHeldResponse = undefined;
        }
      };
      const swapVersion = doc.version + 1;
      const swapResponse = await setSourceAndHoldResponse(swapVersion, edited);
      const pendingSwap = canvasFrameTrace(swapVersion);
      expect(pendingSwap.frame?.documentVersion).toBe(swapVersion - 1);
      expect(pendingSwap.accepted).toBeUndefined();
      expect(pendingSwap.replies).toContainEqual(expect.objectContaining({ id: swapResponse.id, held: true }));
      expect(takeHeldResponse()).toBe(swapResponse);
      await act(async () => { deliverToView(swapResponse); });
      await vi.waitFor(() => {
        const trace = canvasFrameTrace(swapVersion);
        expect(trace.stage, JSON.stringify(trace)).toBe("drawn");
        expect(trace.accepted?.rustRequestId).toBe(swapResponse.id);
        expectCurrentFrame();
      });
      await expectExternal("B", 10);
      await expectExternal("A", 65);
      const priorFrame = toHost.findLast(message => message.type === "canvasFrameDrawn");
      if (!priorFrame) throw Error("Missing preceding visible frame");
      const hiddenVersion = doc.version + 1;
      onTestFailed(() => {
        console.error("Hidden external Canvas frame traces", JSON.stringify({
          previous: canvasFrameTrace(hiddenVersion - 1),
          hidden: canvasFrameTrace(hiddenVersion),
          restored: canvasFrameTrace(hiddenVersion + 1),
          bridgeErrors: errors.map(String)
        }));
      });
      const check = (condition: unknown, stage: string, trace: ReturnType<typeof canvasFrameTrace>) => {
        if (!condition) throw Error(`Canvas v${doc.version}: ${stage}\n${JSON.stringify({ ...trace, bridgeErrors: errors.map(String) })}`);
      };
      const exactDraw = () => {
        const trace = canvasFrameTrace(doc.version);
        const { graph, accepted, frame } = trace;
        check(trace.stage === "drawn", trace.stage, trace);
        check(frame?.incarnationId === priorFrame.incarnationId, "Canvas drew in a different incarnation", trace);
        expect(accepted, JSON.stringify(trace)).toMatchObject({
          graphIdentity: graph, runtimeGeometry: { errors: [], geometryValueErrors: [] }
        });
        expectCurrentFrame();
      };
      const noOldHit = async () => {
        const before = requests().length;
        await click(-80, 65);
        expect(useCadUiStore.getState().selectedElementIds).toEqual([]);
        editor.revealRange.mockClear();
        await f12();
        expect(requests()).toHaveLength(before);
        expect(editor.revealRange).not.toHaveBeenCalled();
      };
      await toggleLayer("default", false);
      const response = await setSourceAndHoldResponse(
        hiddenVersion, edited.replace("example {", "// Hold new evaluation while default is hidden\nexample {")
      );
      const pendingHide = canvasFrameTrace(hiddenVersion);
      const reply = pendingHide.replies.find(item => item.id === response.id && item.held);
      check(reply && pendingHide.graph && !pendingHide.accepted, "missing matching held Rust response", pendingHide);
      expect(pendingHide.requests.find(request => request.id === reply?.id)?.graph, JSON.stringify(pendingHide))
        .toEqual({ ...pendingHide.graph, documentVersion: hiddenVersion });
      expect(pendingHide.frame, JSON.stringify(pendingHide)).toEqual(priorFrame);
      await noOldHit();
      expect(takeHeldResponse()).toBe(response);
      await act(async () => { deliverToView(response); });
      await vi.waitFor(() => {
        exactDraw();
        const trace = canvasFrameTrace(hiddenVersion);
        check(trace.accepted?.rustRequestId === response.id, "Canvas drew a different response than the held request", trace);
      });
      // Exercise the diagnostic against the registered history without feeding
      // synthetic feedback into the Host or altering the real hide/restore run.
      const hidden = canvasFrameTrace(hiddenVersion);
      if (!hidden.progress || !hidden.graph || !hidden.accepted || !hidden.frame) throw Error("Missing exact hidden trace");
      const feedback = {
        type: "surfaceDiagnosticsPublication", incarnationId: hidden.frame.incarnationId,
        surface: "canvas", documentVersion: hiddenVersion, presentationId: 1,
        graphIdentity: hidden.graph, diagnostics: []
      } as const;
      const currentTerminal = {
        ...feedback, canvasUpdate: { generation: hidden.progress.generation, outcome: "terminal" }
      } as const;
      const staleTerminals = [
        { ...currentTerminal, canvasUpdate: { ...currentTerminal.canvasUpdate, generation: hidden.progress.generation - 1 } },
        { ...currentTerminal, incarnationId: `${feedback.incarnationId}-retired` },
        { ...currentTerminal, graphIdentity: { ...hidden.graph, graphRevision: hidden.graph.graphRevision - 1 } }
      ];
      const beforeDraw = toHost.filter(message => message.type !== "canvasFrameDrawn" ||
        message.documentVersion !== hiddenVersion || message.updateGeneration !== hidden.progress?.generation);
      expect(canvasFrameTrace(hiddenVersion, [...beforeDraw, ...staleTerminals])).toMatchObject({
        stage: "runtime accepted; no matching Canvas draw", terminal: undefined,
        unmatchedTerminals: expect.arrayContaining(staleTerminals), matched: false
      });
      // Keep the real request/progress, but omit its response and acceptance.
      // A matching terminal takes precedence over a missing Rust response.
      const beforeAcceptance = beforeDraw.filter(message => message !== hidden.accepted);
      const beforeResponse = toView.filter(message =>
        (message.type !== "rustEvaluationResponse" && message.type !== "rustEvaluationError") ||
        !hidden.requests.some(request => request.id === message.id));
      expect(canvasFrameTrace(hiddenVersion, beforeAcceptance, beforeResponse).stage).toBe("no Rust response");
      expect(canvasFrameTrace(hiddenVersion, [...beforeAcceptance, currentTerminal], beforeResponse)).toMatchObject({
        stage: "Canvas reported terminal instead of drawing", terminal: currentTerminal, matched: false
      });
      expect(viewport.querySelector<HTMLInputElement>('input[aria-label="Show layer default"]')?.checked).toBe(false);
      expect(useCadUiStore.getState().canvasSelectionEligibleElementIds?.size).toBe(0);
      await noOldHit();
      await setSource(edited);
      await vi.waitFor(exactDraw);
      await toggleLayer("default", true);
      await click(30);
      await expectReveal("Right");
      await click(-30);
      await expectReveal("Preview");
      // Pass the renderer's actual element menu context to the same
      // registered command used by Workbench. The pointer route must not
      // retire a keyboard receipt and must land at each caller.
      for (const [name, y] of [["A", 65], ["B", 10]] as const) {
        await click(-80, y);
        const p = worldToScreen({ x: -80, y }, { width: 500, height: 400 }, useCadUiStore.getState().canvasViewport);
        fireEvent.contextMenu(viewport, { button: 2, clientX: p.x, clientY: p.y });
        const menu = JSON.parse(viewport.dataset.vscodeContext!);
        expect(menu.webviewSection).toBe("element");
        expect(menu["nuinuiCAD.canvasOrdinaryDefinitionGeneration"]).toBeTypeOf("number");
        const retirements = () => toView.filter(message => message.type === "canvasSourceDefinitionShortcutRetire").length;
        const beforeMenu = requests().length;
        const beforeRetire = retirements();
        editor.revealRange.mockClear();
        await act(async () => {
          await commandHandlerFor("nuinuiCAD.goToSourceDefinition")!(menu);
          await Promise.all([...pending]);
        });
        const prefix = `instance ${name} = lib::`;
        const start = doc.getText().indexOf(prefix) + prefix.length;
        await vi.waitFor(() => expect(editor.revealRange).toHaveBeenCalledWith(
          expect.objectContaining({ start: doc.positionAt(start), end: doc.positionAt(start + "Neighbor".length) }),
          expect.anything()
        ));
        expect(requests()).toHaveLength(beforeMenu + 1);
        expect(retirements()).toBe(beforeRetire);
      }
      const external = await expectExternal("B", 10);
      // A disk edit without a root edit can leave a still-visible selection
      // while invalidating its saved dependency authority.
      const version = doc.version;
      await writeFile(lib, libSource.replace("(70, dy)", "(71, dy)"));
      expect(useCadUiStore.getState().selectedElementIds).toEqual([external]);
      editor.revealRange.mockClear();
      await f12();
      expect(doc.version).toBe(version);
      expect(editor.revealRange).not.toHaveBeenCalled();
      expect(editor.edit).not.toHaveBeenCalled();
      expect(doc.getText()).toBe(edited);
      expect(errors).toEqual([]);
      return;
    }
    await click(-30);
    await vi.waitFor(() => expect(toHost.findLast(message => message.type === "canvasObservationPublication"))
      .toMatchObject({ snapshot: { selectedElementIds: [owner], nativeSelection: { containsReadOnlyOrdinary: true } } }));
    const mirrorSelection = await vi.waitFor(() => {
      const halo = mounted!.container.querySelector<SVGElement>(`[data-mirror-copy-selection="${owner}"]`);
      expect(halo?.classList.contains("overlay-selected-line")).toBe(true);
      return halo!;
    });
    expect(mirrorSelection.style.pointerEvents).toBe("none");
    expect(mirrorSelection).not.toHaveAttribute("data-line-pick-candidate");
    await vi.waitFor(() => expect(latestContextValueFor("nuinuiCAD.canvasSelectionReadOnly")).toBe(true));
    await act(async () => {
      await commandHandlerFor("nuinuiCAD.toggleCanvasDraggableTargets")!();
      await Promise.all([...pending]);
    });
    await vi.waitFor(() => expect(useCadUiStore.getState().showCanvasDraggableTargets).toBe(true));
    expect(mounted.container.querySelector(`[data-draggable-point="${owner}"], [data-draggable-handle^="${owner}"]`)).toBeNull();
    const originalViewport = { ...useCadUiStore.getState().canvasViewport };
    const originalCommits = toHost.filter(message => message.type === "canvasCommit").length;
    const p = worldToScreen({ x: -30, y: 10 }, { width: 500, height: 400 }, originalViewport);
    await act(async () => {
      fireEvent.pointerDown(viewport, { clientX: p.x, clientY: p.y, pointerId: 2559, button: 0, buttons: 1 });
      fireEvent.pointerMove(viewport, { clientX: p.x + 24, clientY: p.y + 16, pointerId: 2559, buttons: 1 });
      expect(mounted!.container.querySelector("[data-point-drag-axis-lock-feedback]")).toBeNull();
      fireEvent.pointerUp(viewport, { clientX: p.x + 24, clientY: p.y + 16, pointerId: 2559, button: 0, buttons: 0 });
      await Promise.all([...pending]);
    });
    expect(toHost.filter(message => message.type === "canvasCommit")).toHaveLength(originalCommits);
    expect(useCadUiStore.getState().selectedElementIds).toEqual([owner]);
    expect(useCadUiStore.getState().canvasViewport).toEqual(originalViewport);
    expect(doc.getText()).toBe(source);
    fireEvent.contextMenu(viewport);
    const canvasContext = JSON.parse(viewport.dataset.vscodeContext ?? "{}");
    expect(canvasContext["nuinuiCAD.canvasCanCopyReference"]).not.toBe(true);
    expect(canvasContext["nuinuiCAD.canvasSelectionReadOnly"]).toBe(true);
    expect(canvasContext["nuinuiCAD.canvasHasCoordinatePointConversionTarget"]).not.toBe(true);
    expect(latestContextValueFor("nuinuiCAD.canvasHasCoordinatePointConversionTarget")).toBe(false);
    const quickPicks = mocks.showQuickPick.mock.calls.length;
    const writes = mocks.writeReferenceClipboard.mock.calls.length;
    const beforeEdit = editor.edit.mock.calls.length;
    await act(async () => {
      await commandHandlerFor("nuinuiCAD.copyCanvasReference")!();
      await commandHandlerFor("nuinuiCAD.duplicateAsSnapshot")!();
      await commandHandlerFor("nuinuiCAD.convertPointToXYOffset")!();
      await commandHandlerFor("nuinuiCAD.convertPointToAngleDistanceOffset")!();
      fireEvent.keyDown(viewport, { key: "Delete" });
      await Promise.all([...pending]);
    });
    expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(writes);
    expect(mocks.showQuickPick).toHaveBeenCalledTimes(quickPicks);
    expect(toView.some(message => message.type === "coordinatePointConversionStart")).toBe(false);
    expect(editor.edit).toHaveBeenCalledTimes(beforeEdit);
    await expectReveal("Preview");
    expect(toView).toContainEqual(expect.objectContaining({ type: "canvasSourceDefinitionRequest", selectedRuntimeElementId: owner }));
    expect(doc.getText()).toBe(source);
    if (kind === "root") {
      for (const name of ["OverlapMirror", "Existing"]) {
        await click(-30, 45);
        const rows = await mounted.findAllByRole("option");
        expect(rows.map(row => row.querySelector("strong")?.textContent)).toEqual(["OverlapMirror", "Existing"]);
        const row = rows.find(row => row.querySelector("strong")?.textContent === name)!;

        await act(async () => {
          fireEvent.click(row);
          await Promise.all([...pending]);
        });
        await expectReveal(name);
      }
      await click(30);
      await expectReveal("Right");

      // Start with no prior selection, so retiring this provisional overlap
      // cannot legitimately restore a previously confirmed definition target.
      await click(140, -50);
      expect(useCadUiStore.getState().selectedElementIds).toEqual([]);
      await click(-30, 45);
      const staleRows = await mounted.findAllByRole("option");
      const activeWatch = toHost.findLast(message => message.type === "canvasOverlapFocusWatch");
      expect(activeWatch).toMatchObject({ active: true, documentVersion: doc.version });
      const requestCount = toView.filter(message => message.type === "canvasSourceDefinitionRequest").length;
      editor.revealRange.mockClear();

      const edited = source.split("\n").filter(line => !/^line (Existing|OverlapMirror) =/u.test(line)).join("\n");
      await act(async () => {
        doc.setSourceText(edited);
        doc.isDirty = true;
        doc.version += 1;
        emitDocumentChange(doc);
        await Promise.all([...pending]);
      });
      await vi.waitFor(() => {
        expect(toHost).toContainEqual(expect.objectContaining({
          type: "webviewAuthoritativeDocumentReady", documentVersion: doc.version
        }));
        expect(mounted!.queryByRole("option")).toBeNull();
        expect(useCadUiStore.getState().selectedElementIds).toEqual([]);
      });
      expect(staleRows.every(row => !row.isConnected)).toBe(true);
      expect(toView.some(message => message.type === "canvasOverlapFocusLost")).toBe(false);
      await f12();
      expect(editor.revealRange).not.toHaveBeenCalled();
      expect(toView.filter(message => message.type === "canvasSourceDefinitionRequest")).toHaveLength(requestCount);
      expect(doc.getText()).toBe(edited);
      const rightId = await vi.waitFor(() => {
        // Source-ready and cleared selection precede the fresh evaluated draw.
        // A retained old frame still rejects clicks until the current result.
        expectCurrentFrame();
        const eligible = useCadUiStore.getState().canvasSelectionEligibleElementIds;
        for (const message of toView.toReversed()) {
          if (message.type !== "rustEvaluationResponse") continue;
          const right = (message.payload as EvaluationPayload).computedGeometry.find(geometry =>
            geometry.kind === "line" && geometry.name === "Right" && eligible?.has(geometry.elementId));
          if (right) return right.elementId;
        }
        throw new Error("Current Right line is not selectable");
      });

      await click(30);
      await vi.waitFor(() => expect(toHost.findLast(message => message.type === "canvasObservationPublication"))
        .toMatchObject({ snapshot: { selectedElementIds: [rightId] } }));
      await expectReveal("Right");
    }
    expect(errors).toEqual([]);
  } finally {
    copyTestReferenceRoles.staged = false;
    // On a failed startup, stop accepting messages and terminate the native
    // transport before waiting on bridge handlers that may be awaiting it.
    if (frameWaitFailed) bridgeClosed = true;
    mounted?.unmount();
    if (frameWaitFailed){labelNative?.dispose();await native.dispose();}
    await Promise.allSettled([...pending]);
    panel?.dispose();
    graph.dispose();
    registry.dispose();
    if (!frameWaitFailed){labelNative?.dispose();await native.dispose();}
    setVscodeWebviewApi(previousApi);
    width.mockRestore(); height.mockRestore(); bounds.mockRestore(); getContext.mockRestore();
    vi.unstubAllGlobals();
    if(labelNative){if(fontsDescriptor)Object.defineProperty(document,"fonts",fontsDescriptor);else Reflect.deleteProperty(document,"fonts");}
    vi.unstubAllEnvs();
    await rm(folder, { recursive: true, force: true });
  }
}), 15_000);

it.each([
  { fixture: "unplaced/bare anchor", occurrences: 0, tail: "", refactor: true, name: "seam::box::left_top", result: "left_top" },
  { fixture: "unplaced/vector anchor", occurrences: 0, tail: " - (-5, 5)", refactor: false, name: "seam::box::left_top", result: "left_top" },
  { fixture: "one instance/bare anchor", occurrences: 1, tail: "", refactor: true, name: "seam::box::left_top", result: "left_top" },
  { fixture: "one instance/vector anchor", occurrences: 1, tail: " - (-5, 5)", refactor: false, name: "seam::box::left_top", result: "left_top" },
  { fixture: "two instances/bare anchor", occurrences: 2, tail: "", refactor: false, name: "seam::box::left_top", result: "left_top" },
  { fixture: "two instances/vector anchor", occurrences: 2, tail: " - (-5, 5)", refactor: true, name: "seam::box::left_top", result: "left_top" },
  { fixture: "different local point shadows shortest suffix", occurrences: 2, tail: "", refactor: false, name: "seam::box::left_top", result: "box::left_top", outsideBox: true },
  { fixture: "already shortest", occurrences: 1, tail: " - (-5, 5)", refactor: false, name: "left_top", result: null },
  { fixture: "shorter suffixes bind other points", occurrences: 1, tail: "", refactor: false, name: "seam::box::left_top", result: null, outsideSeam: true },
  { fixture: "unapproved vector form", occurrences: 1, tail: " + (-5, 5)", refactor: false, name: "seam::box::left_top", result: null },
  { fixture: "stale Source", occurrences: 1, tail: "", refactor: true, name: "seam::box::left_top", result: "left_top", stale: "source" },
  { fixture: "stale saved dependency", occurrences: 1, tail: "", refactor: false, name: "seam::box::left_top", result: "left_top", stale: "dependency" },
  { fixture: "file-root control", occurrences: 0, tail: " - (-5, 5)", refactor: false, name: "seam::box::left_top", result: "left_top", root: true }
])("#2709 registered Shorten Reference: $fixture", async ({
  occurrences, tail, refactor, name, result, outsideBox, outsideSeam, stale, root
}) => {
  const folder = await mkdtemp(join(realpathSync(tmpdir()), "nui-2709-"));
  const path = join(folder, "root.nui");
  const library = join(folder, "library.nui");
  const dependency = "nui 1\nexport module Public() {\n  point X = coordinate(x: 20, y: 20)\n}\n";
  const label = (reference: string) => `text Test = label(anchor: ${reference}${tail}, text: "Tag", size: 2) // exact remainder`;
  const sourceFor = (reference: string) => [
    "nui 1", 'import "./library.nui" as lib', "instance External = lib::Public()",
    ...(root ? [] : ["module Draft(X: number) {"]),
    "namespace Face {", "namespace seam {",
    "point left_top = coordinate(x: -51, y: 9)",
    "namespace box {", `point left_top = coordinate(x: ${root ? "4" : "X"}, y: 9)`,
    ...(!outsideBox && !outsideSeam ? [label(reference)] : []), "}",
    ...(outsideBox ? [label(reference)] : []), "}",
    ...(outsideSeam ? ["point left_top = coordinate(x: -71, y: 34)",
      "namespace box {", "point left_top = coordinate(x: -81, y: 43)", "}", label(reference)] : []),
    "namespace Sibling {", "point left_top = coordinate(x: -81, y: 27)", "}", "}",
    ...(root ? [] : ["}", ...Array.from({ length: occurrences }, (_, i) => `instance Draft${i} = Draft(X: ${4 + 10 * i})`)])
  ].join("\n");
  const source = sourceFor(name);
  let context: ReturnType<typeof setup> | undefined;
  try {
    await writeFile(path, source);
    await writeFile(library, dependency);
    const doc = documentFor(path, `file://${path}`, source);
    doc.languageId = "nui";
    const raw = doc.getText;
    doc.getText = (range?: vscode.Range) => range
      ? raw().slice(doc.offsetAt(range.start), doc.offsetAt(range.end)) : raw();
    const from = source.indexOf("anchor: ") + "anchor: ".length;
    const at = doc.positionAt(from + 1);
    const editor = editorFor(doc);
    editor.selection = { anchor: at, active: at, start: at, end: at };
    editor.selections = [editor.selection];
    context = setup(false, editor, [doc], undefined, undefined, activateProductionEntry);
    const host = (await import("./multiDocumentHost")).activeVscodeMultiDocumentHost()!;
    const native = doc as unknown as vscode.TextDocument;
    const current = () => host.diagnosticsStateFor(native);
    const capture = async () => {
      await vi.waitFor(() => expect(current()).toMatchObject({
        status: "current", owner: "multi-document", documentVersion: doc.version,
        snapshot: { compiled: { document: expect.any(Object) }, graph: { valid: true } }
      }));
      const state = current();
      const compiled = state.status === "current" && state.owner === "multi-document" ? state.snapshot.compiled : null;
      if (!compiled || !isLastGoodDslDocument(compiled)) throw new Error("Expected current graph-backed compiler product");
      return compiled;
    };
    const original = await capture();
    const provider = mocks.codeActionRegistrations
      .find(isNuiRefactorRegistration)!.provider as vscode.CodeActionProvider;
    const offers = (provider.provideCodeActions(native, undefined as never,
      { diagnostics: [], triggerKind: vscode.CodeActionTriggerKind.Invoke, only: undefined },
      { isCancellationRequested: false } as vscode.CancellationToken) as vscode.CodeAction[])
      .filter(action => action.command?.command === "nuinuiCAD.shortenReference");
    expect(offers).toHaveLength(result ? 1 : 0);
    const before = current();
    if (stale === "source") {
      doc.setSourceText(source + "\n// new Source");
      doc.version += 1;
      emitDocumentChange(doc);
    } else if (stale === "dependency") {
      await writeFile(library, dependency.replace("20, y:", "30, y:"));
      expect(current()).toEqual(before); // no watcher has replaced the stale publication
    }
    await commandHandlerFor("nuinuiCAD.shortenReference")!(...(refactor ? offers[0]!.command!.arguments ?? [] : []));
    if (!result || stale) {
      expect(editor.edit).not.toHaveBeenCalled();
      expect(doc.getText()).toBe(stale === "source" ? source + "\n// new Source" : source);
      if (stale) expect(mocks.showInformationMessage).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/^Cannot verify the reference/));
      return;
    }
    expect(editor.edit).toHaveBeenCalledExactlyOnceWith(expect.any(Function), { undoStopBefore: true, undoStopAfter: true });
    expect(editor.editBuilder.replace).toHaveBeenCalledExactlyOnceWith(
      { start: doc.positionAt(from), end: doc.positionAt(from + name.length) }, result
    );
    const [range, replacement] = editor.editBuilder.replace.mock.calls[0]!;
    const candidate = source.slice(0, doc.offsetAt(range.start)) + replacement + source.slice(doc.offsetAt(range.end));
    expect(candidate).toBe(sourceFor(result));
    expect(await readFile(library, "utf8")).toBe(dependency);

    const rust = createRustStdioParityClient(process.cwd(), {
      prebuiltBinaryPath: inject("rustStdioParityBinaryPath" as never) as unknown as string
    });
    try {
      const project = async (compiled: typeof original) => {
        const { elements, evaluationLimitIndex } = compiled.document;
        const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex });
        const prepared = prepareRustEvaluation(elements, options);
        expect(prepared.rustEligible).toBe(true);
        const labels = elements.filter(element => element.type === "text" && element.name?.split("::").at(-1) === "Test");
        const anchors = (evaluation: ReturnType<typeof evaluateElementsReference>) => labels.map((element, i) => {
          const row = evaluation.computedGeometry.get(element.id);
          expect(row).toMatchObject({ kind: "text", text: "Tag", anchor: {
            x: 4 + i * 10 + (tail ? 5 : 0), y: tail ? 4 : 9
          } });
          return [element.id, row];
        });
        expect(labels).toHaveLength(root ? 1 : occurrences);
        const reference = evaluateElementsReference(elements, options);
        const native = await evaluatePreparedRust(prepared, rust.evaluateInput);
        expect(reference.errors).toEqual([]);
        expect(native.errors).toEqual([]);
        return { reference: anchors(reference), native: anchors(native) };
      };
      const beforeEdit = await project(original);
      // Deliver one extension edit, then one native Undo in the registered
      // Host test double. Exact bytes and current evaluated label IDs/anchors
      // must agree across both publications.
      for (const [text, reason] of [[candidate, undefined], [source, 1]] as const) {
        doc.setSourceText(text);
        doc.version += 1;
        doc.isDirty = true;
        emitDocumentChange(doc, reason);
        expect(doc.getText()).toBe(text);
        expect(await project(await capture())).toEqual(beforeEdit);
      }
    } finally {
      rust.dispose();
    }
  } finally {
    for (const subscription of context?.subscriptions ?? []) subscription.dispose();
    await rm(folder, { recursive: true, force: true });
  }
});

it.each([
  { fixture: "start-0", count: 0, role: "start", operand: "Seam::Box::Anchor", replacement: "Anchor" },
  { fixture: "start-1", count: 1, role: "start", operand: "Seam::Box::Anchor", replacement: "Anchor" },
  { fixture: "start-2", count: 2, role: "start", operand: "Seam::Box::Anchor", replacement: "Anchor" },
  { fixture: "end-0", count: 0, role: "end", operand: "Seam::Box::Anchor", replacement: "Anchor" },
  { fixture: "end-1", count: 1, role: "end", operand: "Seam::Box::Anchor", replacement: "Anchor" },
  { fixture: "end-2", count: 2, role: "end", operand: "Seam::Box::Anchor", replacement: "Anchor" },
  { fixture: "both endpoint spellings can shorten", count: 2, role: "end", operand: "Seam::Box::Anchor", replacement: "Anchor", qualifiedOpposite: true },
  { fixture: "safe intermediate suffix", count: 2, role: "start", operand: "Seam::Box::Anchor", replacement: "Box::Anchor", outsideBox: true },
  { fixture: "competing shorter declarations", count: 1, role: "start", operand: "Seam::Box::Anchor", replacement: null, outsideSeam: true },
  { fixture: "already shortest", count: 1, role: "end", operand: "Anchor", replacement: null },
  { fixture: "stale Source", count: 1, role: "start", operand: "Seam::Box::Anchor", replacement: "Anchor", stale: "source" },
  { fixture: "stale dependency", count: 1, role: "end", operand: "Seam::Box::Anchor", replacement: "Anchor", stale: "dependency" },
  { fixture: "dynamic scope", count: 1, role: "start", operand: "Seam::Box::Anchor", replacement: null, excluded: "dynamic" },
  { fixture: "derived endpoint", count: 1, role: "end", operand: "Seam::Box::Inner#start", replacement: null, excluded: "derived" },
  { fixture: "inline offset", count: 1, role: "start", operand: "Seam::Box::Anchor - (-5, 5)", replacement: null },
  { fixture: "Module body root", count: 1, role: "start", operand: "Face::Seam::Box::Anchor", replacement: null, excluded: "body-root" },
  { fixture: "file-root control", count: 0, role: "end", operand: "Seam::Box::Anchor", replacement: "Anchor", root: true }
] as const)("#2709 registered Shorten Reference for a segment endpoint: $fixture", async row => {
  const { count, role, operand, replacement } = row;
  const root = "root" in row;
  const excluded = "excluded" in row ? row.excluded : undefined;
  const folder = await mkdtemp(join(realpathSync(tmpdir()), "nui-2709-endpoint-"));
  const path = join(folder, "root.nui");
  const library = join(folder, "library.nui");
  const dependency = "nui 1\nexport module External() {\n  point X = coordinate(x: 20, y: 20)\n}\n";
  const segment = (value: string) => {
    const opposite = excluded === "body-root" || "qualifiedOpposite" in row ? "Face::B" : "B";
    return `line Target = segment(start: ${role === "start" ? value : opposite}, end:  ${role === "end" ? value : opposite}) // exact remainder`;
  };
  const sourceFor = (spelling: string) => [
    "nui 1", 'import "./library.nui" as lib', "instance Saved = lib::External()",
    ...(root ? [] : ["module Draft(X: number) {"]),
    ...(excluded === "dynamic" ? ["for i in range(min:0,max:1,step:1) {"] : []),
    "namespace Face {", "point B = coordinate(x: 31, y: 12)", "namespace Seam {",
    "point Anchor = coordinate(x: -51, y: 9)",
    "namespace Box {", `point Anchor = coordinate(x: ${root ? "4" : "X"}, y: 9)`,
    ...(excluded === "derived" ? ["line Inner = segment(start: B, end: (12, 13))"] : []),
    ...(!("outsideBox" in row) && !("outsideSeam" in row) && excluded !== "body-root" ? [segment(spelling)] : []),
    "}", ...("outsideBox" in row ? [segment(spelling)] : []), "}",
    ...("outsideSeam" in row ? [
      "point Anchor = coordinate(x: -71, y: 34)", "namespace Box {",
      "point Anchor = coordinate(x: -81, y: 43)", "}", segment(spelling)
    ] : []),
    "namespace Sibling {", "point Anchor = coordinate(x: -91, y: 27)", "}", "}",
    ...(excluded === "dynamic" ? ["}"] : []), ...(excluded === "body-root" ? [segment(spelling)] : []),
    ...(root ? [] : ["}", ...Array.from({ length: count }, (_, i) => `instance Draft${i} = Draft(X: ${4 + 10 * i})`)])
  ].join("\n");
  const source = sourceFor(operand);
  let context: ReturnType<typeof setup> | undefined;
  try {
    await writeFile(path, source);
    await writeFile(library, dependency);
    const doc = documentFor(path, `file://${path}`, source);
    doc.languageId = "nui";
    const raw = doc.getText;
    doc.getText = (range?: vscode.Range) => range
      ? raw().slice(doc.offsetAt(range.start), doc.offsetAt(range.end)) : raw();
    const from = source.indexOf(operand, source.indexOf("line Target"));
    const at = doc.positionAt(from + 1);
    const editor = editorFor(doc);
    editor.selection = { anchor: at, active: at, start: at, end: at };
    editor.selections = [editor.selection];
    context = setup(false, editor, [doc], undefined, undefined, activateProductionEntry);
    const host = (await import("./multiDocumentHost")).activeVscodeMultiDocumentHost()!;
    const native = doc as unknown as vscode.TextDocument;
    const current = () => host.diagnosticsStateFor(native);
    const capture = async () => {
      await vi.waitFor(() => expect(current()).toMatchObject({
        status: "current", owner: "multi-document", documentVersion: doc.version,
        snapshot: { compiled: { document: expect.any(Object) }, graph: { valid: true } }
      }));
      const state = current();
      const compiled = state.status === "current" && state.owner === "multi-document" ? state.snapshot.compiled : null;
      if (!compiled || !isLastGoodDslDocument(compiled)) throw new Error("Expected current graph-backed compiler product");
      return compiled;
    };
    const original = await capture();
    const provider = mocks.codeActionRegistrations
      .find(isNuiRefactorRegistration)!.provider as vscode.CodeActionProvider;
    const actions = provider.provideCodeActions(native, undefined as never,
      { diagnostics: [], triggerKind: vscode.CodeActionTriggerKind.Invoke, only: undefined },
      { isCancellationRequested: false } as vscode.CancellationToken) as vscode.CodeAction[];
    const offers = actions.filter(action => action.command?.command === "nuinuiCAD.shortenReference");
    if (!root) expect(actions.some(action => action.command?.command === "nuinuiCAD.expandReference")).toBe(false);
    expect(offers).toHaveLength(replacement ? 1 : 0);
    const before = current();
    const stale = "stale" in row ? row.stale : undefined;
    if (stale === "source") {
      doc.setSourceText(source + "\n// new Source");
      doc.version += 1;
      emitDocumentChange(doc);
    } else if (stale === "dependency") {
      await writeFile(library, dependency.replace("20, y:", "30, y:"));
      expect(current()).toEqual(before);
    }
    await commandHandlerFor("nuinuiCAD.shortenReference")!(
      ...(role === "start" ? offers[0]?.command?.arguments ?? [] : [])
    );
    if (!replacement || stale) {
      expect(editor.edit).not.toHaveBeenCalled();
      expect(doc.getText()).toBe(stale === "source" ? source + "\n// new Source" : source);
      if (stale) expect(mocks.showInformationMessage).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/^Cannot verify the reference/));
      return;
    }
    expect(editor.edit).toHaveBeenCalledExactlyOnceWith(expect.any(Function), { undoStopBefore: true, undoStopAfter: true });
    expect(editor.editBuilder.replace).toHaveBeenCalledExactlyOnceWith(
      { start: doc.positionAt(from), end: doc.positionAt(from + operand.length) }, replacement
    );
    const [range, newText] = editor.editBuilder.replace.mock.calls[0]!;
    const candidate = source.slice(0, doc.offsetAt(range.start)) + newText + source.slice(doc.offsetAt(range.end));
    expect(candidate).toBe(sourceFor(replacement));
    expect(await readFile(library, "utf8")).toBe(dependency);
    const authorPoint = (compiled: LastGoodDslDocument, spelling: string) => {
      if (root) return null;
      const owner = [...(compiled.moduleSemanticAnalysis?.definitionsByStatementId.values() ?? [])].find(definition => definition.name === "Draft");
      const slot = owner?.bodyStatements.flatMap(entry => entry.geometryReferences).find(site =>
        site.parameterKey === `${role}Point` && site.reference.source === spelling && !site.runtimeOnly);
      expect(slot?.reference).toMatchObject({
        role: "pointReference", expectedGeometryKind: "point", resolution: "resolved",
        target: { kind: "sourceGeometry", geometryKind: "point", stagePath: ["final"], identity: { documentId: expect.any(String) } }
      });
      return slot?.reference.target;
    };
    const rust = createRustStdioParityClient(process.cwd(), {
      prebuiltBinaryPath: inject("rustStdioParityBinaryPath" as never) as unknown as string
    });
    try {
      const observe = async (compiled: LastGoodDslDocument, spelling: string) => {
        const { elements, evaluationLimitIndex } = compiled.document;
        const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex });
        const prepared = prepareRustEvaluation(elements, options);
        expect(prepared.rustEligible).toBe(true);
        const lines = elements.filter(element => element.type === "line" && element.name?.split("::").at(-1) === "Target");
        expect(lines).toHaveLength(root ? 1 : count);
        const opposite = role === "start" ? "end" : "start";
        const endpoints = (evaluation: ReturnType<typeof evaluateElementsReference>) => {
          expect(evaluation.errors).toEqual([]);
          return lines.map((element, i) => {
            const value = evaluation.computedGeometry.get(element.id);
            expect(value).toMatchObject({
              kind: "line", [role]: { x: 4 + 10 * i, y: 9 }, [opposite]: { x: 31, y: 12 }
            });
            return [element.id, value];
          });
        };
        return { author: authorPoint(compiled, spelling), reference: endpoints(evaluateElementsReference(elements, options)),
          native: endpoints(await evaluatePreparedRust(prepared, rust.evaluateInput)) };
      };
      const originalEvidence = await observe(original, operand);
      // Deliver the edit and one native Undo publication through the Host
      // test double, without replacing the fixture's saved dependency.
      for (const [text, spelling, reason] of [[candidate, replacement, undefined], [source, operand, 1]] as const) {
        doc.setSourceText(text);
        doc.version += 1;
        doc.isDirty = true;
        emitDocumentChange(doc, reason);
        expect(doc.getText()).toBe(text);
        expect(await observe(await capture(), spelling)).toEqual(originalEvidence);
      }
    } finally {
      rust.dispose();
    }
  } finally {
    for (const subscription of context?.subscriptions ?? []) subscription.dispose();
    await rm(folder, { recursive: true, force: true });
  }
});

it("#2608 Shorten Reference changes only the receiver of a generated Module part", async () => {
  const folder = await mkdtemp(join(realpathSync(tmpdir()), "nui-2608-"));
  const path = join(folder, "root.nui");
  const library = join(folder, "library.nui");
  const prefix = "Outer::Closed::Copy";
  const tail = ".Part#start";
  const source = [
    "nui 1", 'import "./library.nui" as lib', "instance External = lib::Public()",
    "module Draft() {", "namespace Outer {",
    "point A = coordinate(x: 0, y: 0)", "point B = coordinate(x: 10, y: 0)",
    "line Base = segment(start: A, end: B)", "namespace Closed {",
    "transformCopy Copy(startPoint: A, endPoint: B, parts: [Part: Base])", "}",
    "curve Probe = bezier(start: " + prefix + tail + ", end: A, startAngle: 0, startLength: 2, endAngle: 0, endLength: 2)",
    "}", "export { Probe: Outer::Probe }", "}", "instance Cut = Draft()"
  ].join("\n");
  let context: ReturnType<typeof setup> | undefined;
  try {
    await writeFile(path, source);
    await writeFile(library, "nui 1\nexport module Public() {\n  point X = coordinate(x: 20, y: 20)\n}\n");
    const doc = documentFor(path, `file://${path}`, source);
    doc.languageId = "nui";
    const raw = doc.getText;
    doc.getText = (range?: vscode.Range) => range
      ? raw().slice(doc.offsetAt(range.start), doc.offsetAt(range.end)) : raw();
    const from = source.indexOf(prefix + tail);
    const at = doc.positionAt(from + prefix.length + 2);
    const editor = editorFor(doc);
    editor.selection = { anchor: at, active: at, start: at, end: at };
    editor.selections = [editor.selection];
    context = setup(false, editor, [doc], undefined, undefined, activateProductionEntry);
    const host = (await import("./multiDocumentHost")).activeVscodeMultiDocumentHost()!;
    const native = doc as unknown as vscode.TextDocument;
    await vi.waitFor(() => expect(host.diagnosticsStateFor(native)).toMatchObject({
      status: "current", owner: "multi-document", documentVersion: doc.version
    }));
    await commandHandlerFor("nuinuiCAD.shortenReference")!();
    expect(editor.edit).toHaveBeenCalledExactlyOnceWith(expect.any(Function), { undoStopBefore: true, undoStopAfter: true });
    expect(editor.editBuilder.replace).toHaveBeenCalledExactlyOnceWith(
      { start: doc.positionAt(from), end: doc.positionAt(from + prefix.length) }, "Closed::Copy"
    );
  } finally {
    try {
      for (const subscription of context?.subscriptions ?? []) subscription.dispose();
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  }
});

it.each([
  { name: "root/palette", scope: "root", dx: "3", dy: "4", angle: "53.13010235415598", distance: "5", approximate: true },
  { name: "Group/refactor", scope: "group", dx: "-3", dy: "4", angle: "126.86989764584402", distance: "5", approximate: true },
  { name: "Module Example and same-file public point", scope: "same", dx: "3", dy: "-4", angle: "-53.13010235415598", distance: "5", approximate: true },
  { name: "two simultaneous Module occurrences with different bases", scope: "same-twice", dx: "3", dy: "-4", angle: "-53.13010235415598", distance: "5", approximate: true },
  { name: "ordered local knots across two Module occurrences", scope: "same-twice", knots: true, dx: "-3", dy: "-4", angle: "-126.86989764584402", distance: "5", approximate: true },
  { name: "saved public base with local knots, exact", scope: "saved", knots: true, dx: "3", dy: "0", angle: "0", distance: "3" },
  { name: "saved public base with local knots, dismissal", scope: "saved", knots: true, dx: "-3", dy: "-4", approximate: true, reject: "cancel" },
  { name: "saved imported public point and zero", scope: "saved", dx: "0", dy: "0", angle: "0", distance: "0" },
  { name: "exact palette", scope: "root", dx: "3", dy: "0", angle: "0", distance: "3" },
  { name: "approximation cancelled", scope: "group", dx: "3", dy: "4", approximate: true, reject: "cancel" },
  { name: "saved dependency changed during confirmation", scope: "saved", dx: "3", dy: "4", approximate: true, reject: "during-saved" },
  { name: "document changed during confirmation", scope: "root", dx: "3", dy: "4", approximate: true, reject: "during-source" },
  { name: "tab departure and return during confirmation", scope: "root", dx: "3", dy: "4", approximate: true, reject: "during-tab" },
  { name: "caret changed during confirmation", scope: "group", dx: "3", dy: "4", approximate: true, reject: "during-caret" },
  { name: "current large base exceeds geometry tolerance", scope: "root", dx: "1", dy: "1", reject: "large" },
  { name: "current condition would change", scope: "root", dx: "0", dy: "1", reject: "condition" },
  { name: "symbolic deltas", scope: "same", dx: "D", dy: "4", reject: "symbolic" },
  { name: "overflowing distance", scope: "root", dx: "17" + "0".repeat(307), dy: "17" + "0".repeat(307), reject: "overflow" },
  { name: "nonfinite selected point with exact displacement", scope: "root", dx: "1" + "0".repeat(308), dy: "0", reject: "nonfinite" },
  { name: "nonfinite dependent with approximate displacement", scope: "root", dx: "1", dy: "1", reject: "nonfinite-dependent" },
  { name: "only one of two Module placements overflows", scope: "same-twice", dx: "1" + "0".repeat(308), dy: "0", reject: "nonfinite-placed" },
  { name: "stale Refactor caret ticket", scope: "same", dx: "3", dy: "4", reject: "stale" },
  { name: "changed saved dependency", scope: "saved", dx: "3", dy: "4", reject: "saved" }
])("#2640 registered Source direct conversion: $name", async ({ scope, dx, dy, angle, distance, approximate, reject, knots }) => {
  const folder = realpathSync(await mkdtemp(join(tmpdir(), "nui-polar-")));
  const path = join(folder, "root.nui");
  const library = ["nui 1", "export module Anchors() {", "point Anchor = coordinate(x: 2, y: 7)", "export { Anchor: Anchor }", "}"];
  const big = "1" + "0".repeat(308);
  const twoInstances = scope === "same-twice";
  const nested = scope.startsWith("same") || scope === "saved";
  const base = "point B = " + (nested ? twoInstances ? "offset(from: I.Anchor, dx: X, dy: 0)" : "from(source: I.Anchor)" : reject === "large" ? "coordinate(x: 9007199254740992, y: 7)" :
        reject === "condition" ? "coordinate(x: 0, y: 0)" :
        reject?.startsWith("nonfinite") ? `coordinate(x: ${big}, y: 0)` : "coordinate(x: 2, y: 7)");
  const point = ["point P = offset(", "  from: B, // keep the same base",
    "  dx: " + dx + ", // first delta", "  dy: " + dy + ",", ")"];
  const downstream = reject === "nonfinite-dependent" ? [`point Bad = offset(from: P, dx: ${big}, dy: 0)`] : reject?.startsWith("nonfinite") ? [] : [
    "point End = coordinate(x: 12, y: 15)", "line L = segment(start: P, end: End)",
    ...(knots ? [
      "point A = coordinate(x: -9, y: -2)",
      "point Q = coordinate(x: 5, y: 17)",
      "curve C = bezier(start: A, end: End, startAngle: 25, startLength: 12, endAngle: 145, endLength: 8,",
      "  intermediates: [knot(point: P, angle: 25, incoming: 3, outgoing: 4),",
      "    knot(point: Q, angle: 42, incoming: 6, outgoing: 7)])",
      "curve Unrelated = bezier(start: A, end: End, startAngle: 0, startLength: 2, endAngle: 90, endLength: 3,",
      "  intermediates: [knot(point: Q, angle: 90, incoming: 1, outgoing: 2)])"
    ] : ["curve C = bezier(start: P, end: End, startAngle: 25, startLength: 12, endAngle: 145, endLength: 8)"]),
    ...(reject === "condition" ? ["if (P#x > 0) {", "  point Witness=coordinate(x: 512, y: 47)", "}"] : [])
  ];
  const body = [...(nested ? [`instance I = ${scope === "saved" ? "lib::" : ""}Anchors()`] : []), base, ...point, ...downstream];
  const source = [
    "nui 1",
    ...(scope.startsWith("same") ? library.slice(1) : scope === "saved" ? ['import "./anchor.nui" as lib'] : []),
    ...(nested ? [reject === "symbolic" ? "export module Target(D: number) {" : twoInstances ? "export module Target(X: number) {" : "export module Target() {"] : []),
    ...(scope !== "root" ? ["namespace G {", ...body.map(line => "  " + line), "}"] : body),
    ...(nested ? ["}", "example {", ...(twoInstances ? ["instance First = Target(X: 0)", `instance Second = Target(X: ${reject === "nonfinite-placed" ? big : "30"})`] :
      [reject === "symbolic" ? "instance Example = Target(D: 3)" : "instance Example = Target()"]), "}"] : [])
  ].join("\n");
  const doc = documentFor(path, `file://${path}`, source);
  doc.languageId = "nui";
  const raw = doc.getText;
  doc.getText = (range?: vscode.Range) => range
    ? raw().slice(doc.offsetAt(range.start), doc.offsetAt(range.end)) : raw();
  const editor = editorFor(doc);
  const caret = doc.positionAt(source.indexOf("point P =") + 6);
  editor.selection = { start: caret, end: caret, anchor: caret, active: caret };
  editor.selections = [editor.selection];
  let context: ReturnType<typeof setup> | undefined;
  const rust = createRustStdioParityClient(process.cwd(), {
    prebuiltBinaryPath: inject("rustStdioParityBinaryPath" as never) as unknown as string
  });
  try {
    await writeFile(path, source);
    if (scope === "saved") await writeFile(join(folder, "anchor.nui"), library.join("\n"));
    mocks.evaluateRust = input => rust.evaluateInput(input);
    context = setupAuthoredNativeGraph(editor, doc);
    const host = (await import("./multiDocumentHost")).activeVscodeMultiDocumentHost()!;
    const native = doc as unknown as vscode.TextDocument;
    await vi.waitFor(() => expect(host.diagnosticsStateFor(native)).toMatchObject({ status: "current", documentVersion: 1 }));
    const snapshot = await host.languageSemanticSnapshotFor(native);
    expect(snapshot?.compiled.diagnostics).toEqual([]);
    const provider = mocks.codeActionRegistrations.find(isNuiRefactorRegistration)!.provider as vscode.CodeActionProvider;
    const actions = await provider.provideCodeActions(native, undefined as never, {
      diagnostics: [], triggerKind: vscode.CodeActionTriggerKind.Invoke, only: vscode.CodeActionKind.RefactorRewrite
    }, { isCancellationRequested: false } as vscode.CancellationToken);
    const commands = actions?.flatMap(item => "command" in item && typeof item.command === "object" ? [item.command.command] : []);
    const command = "nuinuiCAD.convertPointToAngleDistanceOffset";
    if (reject === "symbolic" || reject === "overflow") expect(commands).not.toContain(command);
    else expect(commands).toContain(command);
    const action = actions?.find(item => "command" in item && typeof item.command === "object" &&
      item.command.command === "nuinuiCAD.convertPointToAngleDistanceOffset") as vscode.CodeAction;
    if (reject === "stale") {
      const next = doc.positionAt(source.indexOf("point End") + 6);
      editor.selection = { start: next, end: next, anchor: next, active: next };
      editor.selections = [editor.selection];
    }
    if (reject === "saved") await writeFile(join(folder, "anchor.nui"), library.join("\n").replace("x: 2", "x: 9"));
    mocks.showWarningMessage.mockImplementation(async (_message, _options, choice: string) => {
      expect(editor.edit).not.toHaveBeenCalled();
      if (reject === "cancel") return undefined;
      if (reject === "during-saved") await writeFile(join(folder, "anchor.nui"), library.join("\n").replace("x: 2", "x: 9"));
      if (reject === "during-source") { doc.setSourceText(source + "\n// a real user edit"); doc.version++; emitDocumentChange(doc); }
      if (reject === "during-tab") {
        const original = mocks.activeTabInput;
        mocks.activeTabInput = canvasTabInputFor();
        emitTabsChange();
        mocks.activeTabInput = original;
        emitTabsChange();
      }
      if (reject === "during-caret") {
        const next = doc.positionAt(source.indexOf("point End") + 6);
        editor.selection = { start: next, end: next, anchor: next, active: next };
        editor.selections = [editor.selection];
      }
      return choice;
    });
    const invoke = commandHandlerFor(command)!;
    await invoke(...(scope === "root" || !action ? [] : action.command!.arguments ?? []));
    expect(mocks.showQuickPick).not.toHaveBeenCalled();
    if (approximate) {
      expect(mocks.showWarningMessage).toHaveBeenCalledExactlyOnceWith(
        expect.stringContaining("not identical"),
        { modal: true, detail: expect.stringMatching(/Displacement \(dx, dy\): .*→.*[\s\S]*same base point[\s\S]*conditional results/) },
        "Convert Approximately"
      );
      const detail = (mocks.showWarningMessage.mock.calls[0]?.[1] as { detail: string }).detail;
      const shownPairs = [...detail.matchAll(/\((-?\d[^)]*), (-?\d[^)]*)\)/g)].map(m => m[0]);
      expect(shownPairs[0]).toBe(`(${dx}, ${dy})`);
      expect(shownPairs.slice(1).some(pair => pair !== shownPairs[0])).toBe(true);
    } else expect(mocks.showWarningMessage).not.toHaveBeenCalled();
    if (reject) {
      expect(editor.edit).not.toHaveBeenCalled();
      if (reject !== "cancel") expect(mocks.showInformationMessage).toHaveBeenCalledWith(expect.stringContaining(
        reject === "symbolic" || reject === "overflow" ? "finite numeric literals" :
          reject === "large" || reject === "condition" || reject.startsWith("nonfinite") ? "Cannot verify the same base point and geometry" : "Source or dependencies"
      ));
    } else {
      expect(mocks.showInformationMessage.mock.calls).toEqual([]);
      expect(editor.edit).toHaveBeenCalledExactlyOnceWith(expect.any(Function), { undoStopBefore: true, undoStopAfter: true });
      expect(editor.editBuilder.replace).toHaveBeenCalledOnce();
      const rewritten = editor.editBuilder.replace.mock.calls.reduceRight((text, [range, replacement]) =>
        text.slice(0, doc.offsetAt(range.start)) + replacement + text.slice(doc.offsetAt(range.end)), source);
      expect(rewritten).toBe(source.replace("P = offset", "P = polar")
        .replace("dx: " + dx, "angle: " + angle).replace("dy: " + dy, "distance: " + distance));
      if (knots) {
        const slots = (current: typeof snapshot) => current?.compiled.document?.elements.flatMap(element =>
          element.type === "bezierCurve" ? [{ id: element.id, name: element.name,
            ids: element.intermediatePoints.map(knot => knot.id) }] : []);
        const originalSlots = slots(snapshot);
        expect(originalSlots?.filter(curve => curve.name === "C").map(curve => curve.ids.length)).toEqual(twoInstances ? [2, 2] : [2]);
        expect(originalSlots?.filter(curve => curve.name === "Unrelated").map(curve => curve.ids.length)).toEqual(twoInstances ? [1, 1] : [1]);
        for (const [text, reason] of [[rewritten, undefined], [source, 1]] as const) {
          doc.setSourceText(text);
          doc.version++;
          emitDocumentChange(doc, reason); // Source publication and one native Undo event.
          await vi.waitFor(() => expect(host.diagnosticsStateFor(native)).toMatchObject({
            status: "current", documentVersion: doc.version
          }));
          const published = await host.languageSemanticSnapshotFor(native);
          expect(published?.compiled.diagnostics).toEqual([]);
          expect(slots(published)).toEqual(originalSlots);
        }
        expect(doc.getText()).toBe(source);
      }
    }

  } finally {
    try { for (const subscription of context?.subscriptions ?? []) subscription.dispose(); }
    finally { rust.dispose(); await rm(folder, { recursive: true, force: true }); }
  }
});

it.each(["round trip", "stale dependency", "stale mismatch", "duplicate", "imported", "imported stale", "imported duplicate", "reexport alongside direct"] as const)("#2642 native XY conversion preserves exact authored Bézier knots (%s)", async variant => {
  const folder = await mkdtemp(join(realpathSync(tmpdir()), "nui-2642-"));
  const path = join(folder, "root.nui"), libraryPath = join(folder, "library.nui"), twinPath = join(folder, "twin.nui");
  const isRelay = variant === "reexport alongside direct";
  const includeTwin = variant === "imported" || isRelay;
  const b = "knot(point: P, angle: 32, incoming: 3, outgoing: 4)";
  const c = "knot(point: Q, angle: 42, incoming: 6, outgoing: 7)";
  const line = [
    "    curve Curve = bezier(",
    "      start: A, end: D, startAngle: 0, startLength: 5, endAngle: 20, endLength: 5,",
    `      intermediates: [${b}, ${variant === "duplicate" || variant === "stale mismatch" ? b : c}],`,
    "    )"
  ].join("\n");
  const source = [
    "nui 1", 'import "./library.nui" as lib',
    ...(includeTwin ? ['import "./twin.nui" as twin'] : []),
    "module Pattern(X: number) {",
    "  instance Marker = lib::Marker(X: X)",
    ...(includeTwin ? ["  instance Other = twin::Marker(X: X + 100)"] : []),
    "  layer Guide", "  namespace Outer {",
    "    point A = coordinate(x: 0, y: 3)",
    "    point B = from(source: Marker.Anchor)",
    "    point P in Guide = offset(from: B, dx: 4, dy: 3)",
    "    point Q = coordinate(x: 21, y: 37)",
    "    point D = coordinate(x: 40, y: 41)",
    line,
    "    transformCopy Shift(startPoint: A, endPoint: D, parts: [Copy: Curve])",
    "  }", "}", "example {", "  instance First = Pattern(X: 6)", "  instance Second = Pattern(X: 9)", "}", ""
  ].join("\n");
  const library = ["nui 1", "export module Marker(X: number) {",
    "  point Anchor = coordinate(x: X, y: 9)",
    ...(variant.startsWith("imported") || isRelay ? ["  point V = coordinate(x: 12, y: 13)",
      "  point W = coordinate(x: 18, y: 20)",
      "  curve Extra = bezier(start: Anchor, end: W, startAngle: 0, startLength: 5, endAngle: 20, endLength: 5, " +
        "intermediates: [knot(point: V, angle: 15, incoming: 3, outgoing: 4)" +
        (variant === "imported duplicate" ? ", knot(point: V, angle: 15, incoming: 3, outgoing: 4)" : "") + "])"] : []),
    "  export { Anchor: Anchor }", "}", ""].join("\n");
  const document = documentFor(path, `file://${path}`, source);
  document.languageId = "nui";
  const raw = document.getText;
  document.getText = (range?: vscode.Range) => range ? raw().slice(document.offsetAt(range.start), document.offsetAt(range.end)) : raw();
  const native = document as unknown as vscode.TextDocument;
  const editor = editorFor(document);
  const caret = source.indexOf("P in Guide = offset");
  const at = document.positionAt(caret);
  editor.selection = { anchor: at, active: at, start: at, end: at };
  editor.selections = [editor.selection];
  const rust = createRustStdioParityClient(process.cwd(), {
    prebuiltBinaryPath: inject("rustStdioParityBinaryPath" as never) as unknown as string
  });
  let context: ReturnType<typeof setup> | undefined;
  try {
    await writeFile(path, source);
    await writeFile(libraryPath, library);
    if (includeTwin) await writeFile(twinPath, isRelay
      ? 'nui 1\nimport "./library.nui" as original\nexport original::Marker\n'
      : library);
    mocks.evaluateRust = input => rust.evaluateInput(input);
    context = setupAuthoredNativeGraph(editor, document);
    const host = (await import("./multiDocumentHost")).activeVscodeMultiDocumentHost()!;
    await vi.waitFor(() => expect(host.diagnosticsStateFor(native)).toMatchObject({
      status:"current", owner:"multi-document", documentVersion:1
    }));
    const semantic = (await host.languageSemanticSnapshotFor(native))!;
    expect(semantic?.compiled.diagnostics).toEqual([]);
    const language = await import("@nuinuicad/nui-language");
    const {proveCoordinateOffsetConversion} = await import("../../src/geometry/coordinateOffsetConversionProof");
    const prior = semantic.compiled;
    const proposal = language.planCoordinateOffsetConversion({normalizedSource:source,sourceRevision:semantic.sourceRevision},prior,caret,caret,"to-coordinate");
    expect(proposal.status).toBe("planned");
    if (proposal.status !== "planned") return;
    const plan = proposal.plan;
    const next = plan.candidate.spans.sourceMap.source;
    const before = (d: typeof prior) => d.document?.elements.flatMap(el => el.type === "bezierCurve"
      ? [{ id: el.id, name: el.name, ids: el.intermediatePoints.map(x => x.id) }] : []);
    const local = (d: typeof prior) => before(d)?.filter(el => el.name === "Curve");
    expect(local(prior)).toHaveLength(2);
    const preservesKnots = variant === "round trip" || variant === "stale dependency" || variant === "imported" || variant === "imported stale";
    if (preservesKnots) expect(local(plan.candidate)).toEqual(local(prior));
    else expect(before(plan.candidate)).not.toEqual(before(prior));
    expect(plan.before.moduleRuntimeContext?.graph.dependencyFingerprints)
      .toEqual(plan.candidate.moduleRuntimeContext?.graph.dependencyFingerprints);
    const proof = (transport: Parameters<typeof proveCoordinateOffsetConversion>[1] = input => rust.evaluateInput(input)) =>
      proveCoordinateOffsetConversion(plan, transport, () => true);
    expect(await proof()).toBe(preservesKnots ? "proven" : "runtime-mismatch");
    if (variant === "round trip" || variant === "imported") {
      const evaluate = (compiled: typeof plan.before) => evaluateElementsReference(
        compiled.document.elements, buildEvaluationOptions({
          compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex
        })
      );
      const oldTs = evaluate(plan.before), newTs = evaluate(plan.candidate);
      expect(oldTs.errors).toEqual([]);
      expect(newTs.errors).toEqual([]);
      expect(newTs.computedGeometry).toEqual(oldTs.computedGeometry);
      expect([...newTs.computedGeometry.values()].filter(geometry => geometry.name === "Copy")).toHaveLength(2);
      // The exact comparison still refuses a geometry mutation even when all
      // unaffected canonical knot IDs are carried successfully.
      let evaluations = 0;
      expect(await proof(async input => {
        const value = await rust.evaluateInput(input);
        if (++evaluations === 2) {
          const point = value.computedGeometry.find(g => g.kind === "point" && g.name === "A");
          if (point?.kind !== "point" || !Object.is(point.x, 0)) throw new Error("Missing positive zero control");
          point.x = -0;
        }
        return value;
      })).toBe("runtime-mismatch");
      expect(evaluations).toBe(2);
      expect(before(plan.candidate)).toEqual(before(prior));
    }
    if (variant === "imported") {
      expect(local(plan.candidate)).toEqual(local(prior));
      const oldExtra = before(prior)!.filter(curve => curve.name === "Extra");
      expect(oldExtra).toHaveLength(4);
      expect(new Set(oldExtra.flatMap(curve => curve.ids)).size).toBe(4);
      const images = oldExtra.map(curve => prior.moduleMaterialization!.originByRuntimeElementId.get(curve.id)!);
      expect(new Set(images.map(image => image.sourceDocumentId)).size).toBe(2);
      expect(new Set(images.map(image => JSON.stringify(image.runtimeInstancePath))).size).toBe(4);
      expect(before(plan.candidate)?.filter(curve => curve.name === "Extra")).toEqual(oldExtra);
    }
    if (isRelay) {
      const oldExtra = before(prior)!.filter(curve => curve.name === "Extra");
      const newExtra = before(plan.candidate)!.filter(curve => curve.name === "Extra");
      expect(oldExtra).toHaveLength(4);
      // Source order is Marker (direct) then Other (re-export), per Pattern instance.
      for (const index of [0, 2]) expect(newExtra[index]).toEqual(oldExtra[index]);
      for (const index of [1, 3]) {
        expect(newExtra[index]!.id).toBe(oldExtra[index]!.id);
        expect(newExtra[index]!.ids).not.toEqual(oldExtra[index]!.ids);
      }
    }
    if (variant === "stale dependency" || variant === "stale mismatch" || variant === "imported stale") {
      let calls = 0;
      mocks.evaluateRust = async input => {
        const result = await rust.evaluateInput(input);
        if (++calls === 1) await writeFile(libraryPath, library.replace("y: 9", "y: 20"));
        return result;
      };
    }
    const inverse = "nuinuiCAD.convertPointToCoordinate";
    const provider = mocks.codeActionRegistrations.find(isNuiRefactorRegistration)!
      .provider as vscode.CodeActionProvider;
    const actions = provider.provideCodeActions(native, undefined as never,
      {diagnostics:[],triggerKind:vscode.CodeActionTriggerKind.Invoke,only:"refactor" as unknown as vscode.CodeActionKind},
      {isCancellationRequested:false} as vscode.CancellationToken) as vscode.CodeAction[];
    const action = actions.find(action => action.command?.command === inverse)?.command;
    expect(action).toBeDefined();
    await commandHandlerFor(inverse)!(...action!.arguments!);
    if (variant !== "round trip" && variant !== "imported") {
      expect(editor.edit).not.toHaveBeenCalled();
      expect(mocks.showInformationMessage.mock.calls.flat().join(" ")).toContain(
        variant === "stale dependency" || variant === "stale mismatch" || variant === "imported stale"
          ? "Cannot verify the current Source or dependencies" : "Cannot verify matching geometry in the before and after evaluations");
      expect(document.getText()).toBe(source);
      return;
    }
    expect(mocks.showInformationMessage).not.toHaveBeenCalled();
    expect(editor.edit).toHaveBeenCalledExactlyOnceWith(expect.any(Function), { undoStopBefore: true, undoStopAfter: true });
    const replacements = (editor.editBuilder.replace.mock.calls as [vscode.Range, string][]).map(([range, replacement]) =>
      ({ from: document.offsetAt(range.start), to: document.offsetAt(range.end), replacement }));
    const apply = [...replacements].sort((left, right) => right.from - left.from)
      .reduce((text, edit) => text.slice(0, edit.from) + edit.replacement + text.slice(edit.to), source);
    expect(apply).toBe(next);
    expect(apply).toMatch(/point P in Guide = coordinate\(\s*x: B#x \+ 4, y: B#y \+ 3\)/);
    expect(apply).toContain(line);
    const publish = async (text: string, reason?: number) => {
      document.setSourceText(text);
      document.version++;
      emitDocumentChange(document, reason);
      // Join the pending graph publication for this version (including Undo/Redo).
      const snapshot = await host.languageSemanticSnapshotFor(native);
      expect(host.diagnosticsStateFor(native)).toMatchObject({
        status: "current", owner: "multi-document", documentVersion: document.version
      });
      expect(snapshot).toMatchObject({ documentVersion: document.version, sourceText: text });
      const published = snapshot!.compiled;
      expect(before(published)).toEqual(before(prior));
      expect(published.diagnostics).toEqual([]);
      return published;
    };
    await publish(apply);
    await publish(source, 1); // One native Undo event.
    expect(document.getText()).toBe(source);
    await publish(apply, 2); // Native Redo.
    expect(document.getText()).toBe(next);
    expect(editor.edit).toHaveBeenCalledTimes(1);
  } finally {
    context?.subscriptions.forEach(s=>s.dispose());
    await rust.dispose();
    await rm(folder,{recursive:true,force:true});
  }
}, 18000);


describe("#2643 registered Source Value Step rejects retired drawable and instance gates", () => {
  const savedLibrary = [
    "nui 1", "export record Config(x:number, flag:boolean)",
    "export module Parts() {", " point Local = coordinate(x:12,y:6)", " export { Out: Local }", "}"
  ].join("\n");
  const cases = [
    { scope: "Module", construction: "from", key: "visible", literal: "false" },
    { scope: "Module", construction: "offset", key: "visible", literal: "true", backward: true, selection: "token" },
    { scope: "Module", construction: "from", key: "enabled", literal: "false", backward: true, selection: "token" },
    { scope: "Module", construction: "offset", key: "enabled", literal: "true" },
    { scope: "Group", construction: "from", key: "visible", literal: "false", selection: "token" },
    { scope: "Group", construction: "offset", key: "enabled", literal: "true", backward: true },
    { scope: "Instance", construction: "from", key: "visible", literal: "false" },
    { scope: "Instance", construction: "offset", key: "enabled", literal: "true", backward: true, selection: "token" },
    { scope: "Module", construction: "offset", key: "enabled", literal: "false", selection: "partial", noEdit: true },
    { scope: "Module", construction: "offset", key: "enabled", literal: "false", selection: "comment", noEdit: true },
    { scope: "Module", construction: "offset", key: "visible", literal: "Cfg.flag", noEdit: true },
    { scope: "Module", construction: "offset", key: "enabled", literal: "not(false)", noEdit: true },
    { scope: "Module", construction: "offset", key: "enabled", literal: '"false"', noEdit: true },
    { scope: "Module", construction: "offset", key: "visibl", literal: "false", noEdit: true },
    { scope: "Module", construction: "offset", key: "enabled", literal: "false", stale: "saved", noEdit: true },
    { scope: "Module", construction: "offset", key: "enabled", literal: "true", stale: "selection", noEdit: true },
    { scope: "Local", construction: "offset", key: "enabled", literal: "false" },
    { scope: "Local", construction: "offset", key: "visible", literal: "1 == 1", selection: "first-number", nativeNumber: true, noEdit: true },
    { scope: "Module", construction: "offset", key: "visible", literal: "1 == 1", selection: "first-number", nativeNumber: true, noEdit: true, backward: true },
  ] as const;
  type BooleanStepCase = {
    scope: "Module" | "Group" | "Instance" | "Local";
    construction: "from" | "offset"; key: string; literal: string;
    selection?: "token" | "partial" | "comment" | "first-number";
    backward?: boolean; noEdit?: true; stale?: "saved" | "selection"; nativeNumber?: true;
  };

  it.each<BooleanStepCase>(cases)("$scope $construction $key=$literal ($selection, $stale)", async ({
    scope, construction, key, literal, selection, backward, stale
  }) => {
    const local = scope === "Local", fileGroup = scope === "Group", instance = scope === "Instance";
    const option = `${key}: ${literal}`;
    const constructionInput = construction === "from" ? "source: In.Out" : "from: A, dx: 1, dy: 2";
    const body = [
      "namespace Outer {", "  namespace Inner {",
      ...local ? [] : ["    instance In = lib::Parts()"],
      "    point A = coordinate(x: " + (local ? "23" : fileGroup ? "Settings.x" : "Cfg.x") + ", y: 7)",
      `    point Target = ${construction}(${constructionInput}${instance ? "" : ", " + option}) // false`,
      "  }", "}"
    ];
    const source = ["nui 1", ...local ? [] : [
      'import "./lib.nui" as lib', "const Settings: lib::Config = lib::Config(x:23,flag:false)"
    ], ...fileGroup ? body : [
      local ? "module Panel() {" : "export module Panel(Cfg:lib::Config) {", ...body, "}",
      "module Other() {", "  point Target = coordinate(x:99,y:99)", "}",
      "example {", `  instance Demo${instance ? "(" + option + ")" : ""} = Panel(${local ? "" : "Cfg:Settings"})`,
      "  instance OtherDemo = Other()", "}"
    ]].join("\n");
    const comment = source.indexOf("// false");
    const from = source.indexOf(option, instance ? source.indexOf("instance Demo") : 0) + key.length + 2;
    expect(source.slice(from, from + literal.length)).toBe(literal);
    const startOffset = selection === "comment" ? comment + 4 : selection ? from : from + 1;
    const endOffset = selection === "token" ? from + literal.length : selection === "partial" ? from + 2 : startOffset;
    const directory = realpathSync(await mkdtemp(join(tmpdir(), "nui-2643-")));
    const root = join(directory, "root.nui"), library = join(directory, "lib.nui");
    const registry = createOpenDocumentAnalysisRegistry({ stagedRootScalarReferenceRoles: true });
    const host = createVscodeModuleMultiDocumentHost(registry, true);
    try {
      await writeFile(root, source);
      if (!local) await writeFile(library, savedLibrary);
      const doc = documentFor(root, `file://${root}`, source);
      doc.languageId = "nui";
      const native = doc as unknown as vscode.TextDocument;
      const editor = editorFor(doc);
      const anchor = doc.positionAt(startOffset), active = doc.positionAt(endOffset);
      Object.assign(editor.selection, { start: anchor, end: active, anchor, active, isEmpty: startOffset === endOffset });
      editor.selections = [editor.selection];
      const edits: Array<{ from: number; to: number; text: string }> = [];
      editor.edit.mockImplementation(async (apply, options) => {
        expect(options).toEqual({ undoStopBefore: true, undoStopAfter: true });
        apply({ replace: (range: vscode.Range, text: string) => {
          const edit = { from: doc.offsetAt(range.start), to: doc.offsetAt(range.end), text };
          edits.push(edit);
          const before = doc.getText();
          doc.setSourceText(before.slice(0, edit.from) + edit.text + before.slice(edit.to));
        } });
        doc.version++;
        emitDocumentChange(doc);
        return true;
      });
      setup(false, editor, [doc], undefined, () => { registry.start(); host.start(); },
        (context, focus) => { context.subscriptions.push(registry); activate(context, focus, registry); });
      await vi.waitFor(() => expect(host.diagnosticsStateFor(native).status).toBe("current"));

      const parsed = parseDslSnapshot({normalizedSource:source,sourceRevision:doc.version},true);
      if(key==="enabled"||key==="visible")
        expect(parsed.diagnostics.some(d=>d.code?.startsWith("retired-activity-")&&d.code.endsWith("-"+key))).toBe(true);

      if (stale) {
        const currentSaved = host.isSavedGraphSnapshotCurrent.bind(host);
        trackMock(vi.spyOn(host, "isSavedGraphSnapshotCurrent")).mockImplementationOnce(async (...args) => {
          if (stale === "saved") await writeFile(library, savedLibrary.replace("x:12", "x:13"));
          else {
            const moved = doc.positionAt(0);
            editor.selection = { ...editor.selection, start: moved, end: moved, anchor: moved, active: moved };
            editor.selections = [editor.selection];
          }
          return currentSaved(...args);
        });
      }
      const command = commandHandlerFor(backward
        ? "nuinuiCAD.stepSourceValueBackward.keybinding" : "nuinuiCAD.stepSourceValueForward");
      if (!command) throw Error("Missing registered Source Value Step");
      await command();
      const nativeSteps = mocks.executeCommand.mock.calls.filter(([command]) => String(command).startsWith("editor.action.inPlaceReplace"));
      expect(nativeSteps).toEqual([]);
      // A source activity attribute is no longer a valid semantic edit
      // target. Even stale or partially selected text must remain untouched.

      expect(edits).toEqual([]);
      expect(doc.getText()).toBe(source);
      expect(await readFile(root, "utf8")).toBe(source);
    } finally {
      host.dispose();
      registry.dispose();
      await rm(directory, { recursive: true, force: true });
    }
  });
});

it.each(["saved external", "same file only"] as const)(
  "#2614 Reveal resolves named arguments and both export sides with %s Module geometry",
  async fixture => {
  const external = fixture === "saved external";
  const folder = realpathSync(await mkdtemp(join(tmpdir(), "nui-2614-host-")));
  const root = join(folder, "root.nui");
  const library = [
    "nui 1",
    "export module Lines(dy: number) {",
    "  namespace Outline {",
    "    line Horizontal = segment(start: (0, dy), end: (60, dy))",
    "  }",
    "  export { Top: Outline::Horizontal }",
    "}"
  ].join("\n");
  const source = [
    "nui 1",
    ...(external ? ['import "./lib.nui" as lib'] : []),
    "namespace Root {",
    "  line RootHorizontal = segment(start: (0, 0), end: (60, 0))",
    "  line RootVertical = segment(start: (30, -10), end: (30, 30))",
    "  point RootCross = intersection(line1: RootHorizontal, line2: RootVertical)",
    "}",
    "module Panel() {",
    ...(external ? ["  instance Remote = lib::Lines(dy: 10)", "  instance RemoteOther = lib::Lines(dy: 15)"] : []),
    "  namespace Outline {",
    "    line Horizontal = segment(start: (0, 20), end: (60, 20))",
    "    line Vertical = segment(start: (40, -1), end: (40, 30))",
    `    point Cross = intersection(line1: ${external ? "Remote.Top" : "Horizontal"}, line2: Vertical)`,
    "  }",
    "  transformCopy Copy(startPoint: (0, 0), endPoint: (0, 7), parts: [edge: Outline::Horizontal])",
    "  const Width: number = 60",
    external
      ? "  export { Top: Outline::Horizontal, ThroughRemote: Remote.Top, Generated: Copy.edge, Size: Width }"
      : "  export { Top: Outline::Horizontal, Generated: Copy.edge, Size: Width }",
    "}",
    "example {",
    "  instance A = Panel()",
    "}",
  ].join("\n");
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown as string;
  const native = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  const registry = createOpenDocumentAnalysisRegistry({ stagedRootScalarReferenceRoles: true });
  const graph = createVscodeModuleMultiDocumentHost(registry, true);
  const previousApi = vscodeWebviewApi();
  vi.stubEnv("VITE_EVALUATION_ENGINE", "rust");
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  const context = new Proxy({}, {
    get: (_target, key) => key === "measureText" ? (value: string) => ({ width: value.length * 6 }) : () => undefined,
    set: () => true
  }) as CanvasRenderingContext2D;
  const getContext = trackMock(vi.spyOn(HTMLCanvasElement.prototype, "getContext")).mockReturnValue(context);
  const width = trackMock(vi.spyOn(HTMLElement.prototype, "clientWidth", "get")).mockReturnValue(500);
  const height = trackMock(vi.spyOn(HTMLElement.prototype, "clientHeight", "get")).mockReturnValue(400);
  const bounds = trackMock(vi.spyOn(HTMLElement.prototype, "getBoundingClientRect")).mockReturnValue({
    x: 0, y: 0, width: 500, height: 400, top: 0, right: 500, bottom: 400, left: 0, toJSON: () => ({})
  } as DOMRect);
  let mounted: ReturnType<typeof render> | undefined;
  let panel: TestPanel | undefined;
  const errors: unknown[] = [];
  const pending = new Set<Promise<void>>();
  try {
    await writeFile(root, source);
    await writeFile(join(folder, "lib.nui"), library);
    const doc = documentFor(root, `file://${root}`, source);
    const editor = editorFor(doc);
    doc.languageId = "nui";
    mocks.evaluateRust = trackMock(vi.fn(native.evaluateInput));
    copyTestReferenceRoles.staged = true;
    setup(false, editor, [doc], undefined, () => { registry.start(); graph.start(); }, (ctx, focus) => {
      ctx.subscriptions.push(registry);
      activate(ctx, focus, registry);
    });
    panel = openPanelFor(editor);
    const handle = messageHandlerFor(panel);
    const toView: ExtensionToVscodeMessage[] = [];
    const toHost: VscodeToExtensionMessage[] = [];
    panel.webview.postMessage.mockImplementation((message: ExtensionToVscodeMessage) => {
      toView.push(message);
      const data = JSON.parse(JSON.stringify(message));
      queueMicrotask(() => act(() => window.dispatchEvent(new MessageEvent("message", { data }))));
      return Promise.resolve(true);
    });
    const api: VscodeWebviewApi = { postMessage: message => {
      toHost.push(message);
      const request = handle(JSON.parse(JSON.stringify(message))).catch(error => { errors.push(error); });
      pending.add(request);
      void request.then(() => pending.delete(request));
    } };
    setVscodeWebviewApi(api);
    useCadDocumentStore.setState(initialCadDocumentState());
    useCadUiStore.setState(initialCadUiState());
    const { VSCodeApp } = await vi.importActual<typeof import("../../src/vscode/VSCodeApp")>(
      "../../src/vscode/VSCodeApp.tsx?issue2614-real-canvas"
    );
    mounted = render(createElement(VSCodeApp, { api }));
    const expectCurrentFrame = () => {
      const publication = toView.findLast(message => message.type === "multiDocumentGraphPublication");
      expect(publication).toMatchObject({
        status: "current", documentVersion: doc.version, graph: { valid: true },
        ...(external ? { canvasRuntime: { preparedRustEvaluation: { rustEligible: true } } } : {})
      });
      expect(toHost.findLast(message => message.type === "canvasFrameDrawn")).toMatchObject({
        documentVersion: doc.version,
        ...(external ? { graphIdentity: { graphRevision: publication?.type === "multiDocumentGraphPublication" ? publication.graph?.revision : undefined } } : {})
      });
    };
    await vi.waitFor(expectCurrentFrame, { timeout: 4000 });
    const revealAt = async (fragment: string, inside: number, text = source) => {
      editor.selection.active = doc.positionAt(text.indexOf(fragment) + inside);
      const start = toView.length;
      await act(async () => {
        commandHandlerFor("nuinuiCAD.revealInCanvas")!();
        await Promise.all([...pending]);
      });
      const request = await vi.waitFor(() => {
        const recorded = toView.slice(start).find(message => message.type === "canvasNavigationRequest");
        if (recorded?.type !== "canvasNavigationRequest") throw Error(`No registered Reveal request for ${fragment}@${inside}: ${JSON.stringify(mocks.showErrorMessage.mock.calls)}; ${JSON.stringify(errors.map(String))}`);
        return recorded;
      });
      const result = await vi.waitFor(() => {
        const recorded = toHost.find(message => message.type === "canvasNavigationResult" &&
          message.requestId === request.requestId && message.status !== "focused");
        if (recorded?.type !== "canvasNavigationResult") throw Error("No Canvas Reveal result");
        return recorded;
      });
      return { request, result, selected: useCadUiStore.getState().selectedElementIds };
    };
    const runtimeRows = toView.findLast(message => message.type === "rustEvaluationResponse");
    if (runtimeRows?.type !== "rustEvaluationResponse") throw Error("Native evaluation missing");
    const evaluation = evaluationPayloadToResult(runtimeRows.payload as EvaluationPayload);
    for (const [fragment, right, expectedStartY] of [
      ["line1: RootHorizontal", 8, 0],
      [external ? "line1: Remote.Top" : "line1: Horizontal", 8, external ? 10 : 20],
      ["line2: Vertical", 8, -1],
      ["Top: Outline::Horizontal", 7, 20],
      ...(external ? [["ThroughRemote: Remote.Top", 17, 10] as const] : []),
    ] as const) {
      const left = await revealAt(fragment, 1);
      const value = await revealAt(fragment, right);
      expect(left.result).toMatchObject({ status: "resolved", degradations: [] });
      expect(value.result).toMatchObject({ status: "resolved", degradations: [] });
      expect(left.selected).toHaveLength(1);
      expect(left.selected).toEqual(value.selected);
      expect(evaluation.computedGeometry.get(left.selected[0]!)).toMatchObject({ kind: "line", start: { y: expectedStartY } });
    }
    const generatedAlias = await revealAt("Generated: Copy.edge", 2);
    const generatedOperand = await revealAt("Generated: Copy.edge", 17);
    expect(generatedAlias.result).toMatchObject({ status: "resolved", degradations: [] });
    expect(generatedOperand.result).toMatchObject({ status: "resolved", degradations: [] });
    expect(generatedAlias.selected).toHaveLength(1);
    expect(generatedAlias.selected).toEqual(generatedOperand.selected);
    expect(evaluation.computedGeometry.get(generatedAlias.selected[0]!)).toMatchObject({
      start: { x: 0, y: 27 }, end: { x: 60, y: 27 }
    });
    const old = await revealAt("Top: Outline::Horizontal", 0);
    expect(generatedAlias.selected).not.toEqual(old.selected);
    const nonGeometryStart = toView.length;
    const errorStart = mocks.showErrorMessage.mock.calls.length;
    await act(async () => {
      editor.selection.active = doc.positionAt(source.indexOf("Size: Width") + 1);
      commandHandlerFor("nuinuiCAD.revealInCanvas")!();
      await Promise.all([...pending]);
    });
    await vi.waitFor(() => expect(mocks.showErrorMessage.mock.calls.length).toBeGreaterThan(errorStart));
    expect(toView.slice(nonGeometryStart).some(message => message.type === "canvasNavigationRequest")).toBe(false);
    expect(useCadUiStore.getState().selectedElementIds).toEqual(old.selected);
    const changed = source.replace("instance A = Panel()", "instance A = Panel()\n  instance B = Panel()");
    await act(async () => {
      doc.setSourceText(changed);
      doc.version += 1;
      emitDocumentChange(doc);
      await Promise.all([...pending]);
    });
    await vi.waitFor(expectCurrentFrame, { timeout: 4000 });
    const before = useCadUiStore.getState().selectedElementIds;
    const ambiguous = await revealAt("Top: Outline::Horizontal", 1, changed);
    expect(ambiguous.result).toMatchObject({ status: "failed", reason: "no-revealable-runtime-target" });
    expect(ambiguous.selected).toEqual(before);
    const ambiguousArgument = await revealAt(external ? "line1: Remote.Top" : "line1: Horizontal", 1, changed);
    expect(ambiguousArgument.result).toMatchObject({ status: "failed", reason: "no-revealable-runtime-target" });
    expect(ambiguousArgument.selected).toEqual(before);
    const count = toHost.length;
    await act(async () => {
      await (panel!.webview.postMessage as (message: unknown) => Promise<boolean>)(old.request);
    });
    await vi.waitFor(() => expect(toHost.slice(count)).toContainEqual(expect.objectContaining({
      type: "canvasNavigationResult", requestId: old.request.requestId, status: "failed", reason: "source-mismatch"
    })));
    expect(editor.edit).not.toHaveBeenCalled();
    expect(errors).toEqual([]);
  } finally {
    await act(async () => { mounted?.unmount(); await Promise.all([...pending]); });
    panel?.dispose();
    setVscodeWebviewApi(previousApi);
    getContext.mockRestore();
    width.mockRestore();
    height.mockRestore();
    bounds.mockRestore();
    await native.dispose();
    graph.dispose();
    registry.dispose();
    await rm(folder, { recursive: true, force: true });
  }
});

it.each(["none", "identity-only", "materialized"] as const)("#2647 opens native Copy Reference for the selected Example coordinate (saved import: %s)", async savedMode => {
  const saved = savedMode !== "none";
  const folder = await mkdtemp(join(realpathSync(tmpdir()), "nui-2647-copy-example-"));
  const bin = inject("rustStdioParityBinaryPath" as never) as unknown as string;
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: bin });
  const registry = createOpenDocumentAnalysisRegistry({ stagedRootScalarReferenceRoles: true });
  const graphHost = createVscodeModuleMultiDocumentHost(registry, true);
  const previousApi = vscodeWebviewApi();
  const pending = new Set<Promise<void>>();
  const delivering = new Set<Promise<void>>();
  const drainBridge = async () => {
    for (let pass = 0; pass < 10; pass += 1) {
      const work = [...pending, ...delivering];
      if (work.length === 0) return;
      await Promise.all(work);
    }
    throw Error("Copy test bridge did not drain");
  };
  const errors: unknown[] = [];
  const toHost: VscodeToExtensionMessage[] = [];
  const toView: ExtensionToVscodeMessage[] = [];
  let holdConfirmation = false;
  let heldConfirmation: Extract<ExtensionToVscodeMessage, { type: "canvasReferenceCopyConfirm" }> | undefined;
  const { VSCodeApp } = await vi.importActual<typeof import("../../src/vscode/VSCodeApp")>(
    "../../src/vscode/VSCodeApp.tsx?issue2647-copy-example"
  );
  const drawingContext = new Proxy({ measureText: (value: string) => ({ width: value.length * 6 }) }, {
    get: (target, key) => Reflect.get(target, key) ?? (() => undefined), set: () => true
  }) as unknown as CanvasRenderingContext2D;
  const context = trackMock(vi.spyOn(HTMLCanvasElement.prototype, "getContext")).mockReturnValue(drawingContext);
  const width = trackMock(vi.spyOn(HTMLElement.prototype, "clientWidth", "get")).mockReturnValue(500);
  const height = trackMock(vi.spyOn(HTMLElement.prototype, "clientHeight", "get")).mockReturnValue(400);
  const bounds = trackMock(vi.spyOn(HTMLElement.prototype, "getBoundingClientRect")).mockReturnValue({
    x: 0, y: 0, width: 500, height: 400, top: 0, left: 0, right: 500, bottom: 400, toJSON: () => ({})
  } as DOMRect);
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubEnv("VITE_EVALUATION_ENGINE", "rust");
  let mounted: ReturnType<typeof render> | undefined;
  let panel: TestPanel | undefined;
  try {
    const source = [
      "nui 1", ...(saved ? ['import "./lib.nui" as lib'] : []),
      ...(savedMode === "materialized" ? ["instance Saved = lib::Marker()"] : []),
      "module Helper() {", "  point Hidden = coordinate(x: 20, y: 20)", "}",
      "point ear_base = coordinate(x: -40, y: -30)", "example {",
      "  point ear_base = coordinate(x: 29, y: 47)", "}", ""
    ].join("\n");
    const path = join(folder, "example.nui");
    await writeFile(path, source);
    const lib = join(folder, "lib.nui");
    if (saved) await writeFile(lib, "nui 1\nexport module Marker() {\n  point Kept = coordinate(x: 81, y: 12)\n}\n");
    const doc = documentFor(path, `file://${path}`, source);
    doc.languageId = "nui";
    const editor = editorFor(doc);
    mocks.evaluateRust = rust.evaluateInput;
    setup(false, editor, [doc], undefined, () => { registry.start(); graphHost.start(); },
      (host, focus) => { host.subscriptions.push(registry); activate(host, focus, registry); });
    mocks.showTextDocument.mockResolvedValue(editor);
    mocks.writeReferenceClipboard.mockClear();
    panel = openPanelFor(editor);
    const inbound = messageHandlerFor(panel);
    const deliver = (message: ExtensionToVscodeMessage) => {
      const data = JSON.parse(JSON.stringify(message));
      const dispatch = Promise.resolve().then(() => { window.dispatchEvent(new MessageEvent("message", { data })); });
      delivering.add(dispatch);
      void dispatch.then(() => delivering.delete(dispatch));
    };
    panel.webview.postMessage.mockImplementation((message: ExtensionToVscodeMessage) => {
      toView.push(message);
      if (holdConfirmation && message.type === "canvasReferenceCopyConfirm") heldConfirmation = message;
      else deliver(message);
      return Promise.resolve(true);
    });
    // An identity-only graph may finish its local Rust render after the
    // nominal poll deadline. Latch real frame and observation publications
    // before mounting; never proceed from evaluation-ready alone.
    type Frame = Extract<VscodeToExtensionMessage, { type: "canvasFrameDrawn" }>;
    type Observation = Extract<VscodeToExtensionMessage, { type: "canvasObservationPublication" }>;
    let frame: Frame | undefined;
    let observed: NonNullable<Observation["snapshot"]> | undefined;
    let markReady!: () => void;
    const currentCanvasReady = new Promise<void>(resolve => { markReady = resolve; });
    const api: VscodeWebviewApi = { postMessage: message => {
      toHost.push(message);
      const delivery = Promise.resolve().then(() => inbound(JSON.parse(JSON.stringify(message))))
        .catch(error => { errors.push(error); });
      pending.add(delivery);
      void delivery.then(() => {
        pending.delete(delivery);
        if (message.type === "canvasFrameDrawn" && message.documentVersion === doc.version) frame = message;
        if (message.type === "canvasObservationPublication" &&
            (message.snapshot === null ? message.documentVersion : message.snapshot.documentVersion) === doc.version) {
          observed = message.snapshot ?? undefined;
        }
        if (frame && observed?.isCurrent && observed.evaluationStatus === "ready" &&
            !observed.isStale && frame.evaluationRequestRevision === observed.evaluationRequestRevision) markReady();
      });
    } };
    useCadDocumentStore.setState(initialCadDocumentState());
    useCadUiStore.setState({ ...initialCadUiState(), showCanvasPoints: true });
    setVscodeWebviewApi(api);
    await act(async () => {
      mounted = render(createElement(VSCodeApp, { api }));
      await drainBridge();
    });
    let frameTimeout: ReturnType<typeof setTimeout> | undefined;
    try {
      const failWithoutCurrentFrame = new Promise<never>((_resolve, reject) => {
        frameTimeout = setTimeout(() => reject(new Error(
          `Missing current drawn Canvas: ${JSON.stringify({ frame, observed, errors })}`
        )), 8_000);
      });
      await Promise.race([currentCanvasReady, failWithoutCurrentFrame]);
    } finally {
      clearTimeout(frameTimeout);
    }
    await act(drainBridge);
    const viewport = mounted!.container.querySelector<HTMLElement>(".canvas-viewport");
    if (!viewport) throw Error("no Canvas viewport");
    Object.assign(viewport, { setPointerCapture: trackMock(vi.fn()), releasePointerCapture: trackMock(vi.fn()), hasPointerCapture: () => false });
    const at = (x: number, y: number) =>
      worldToScreen({ x, y }, { width: 500, height: 400 }, useCadUiStore.getState().canvasViewport);
    const select = async (x: number, y: number) => {
      const point = at(x, y);
      await act(async () => {
        fireEvent.pointerDown(viewport, { clientX: point.x, clientY: point.y, pointerId: 1, button: 0, buttons: 1 });
        fireEvent.pointerUp(viewport, { clientX: point.x, clientY: point.y, pointerId: 1, button: 0, buttons: 0 });
      });
    };
    await select(29, 47);
    const exactPoint = at(29, 47);
    const exposeMenuContext = () => act(async () => {
      fireEvent.contextMenu(viewport, { clientX: exactPoint.x, clientY: exactPoint.y, button: 2 });
      await drainBridge();
    });
    const currentMenuContext = () => JSON.parse(viewport.getAttribute("data-vscode-context") ?? "{}");
    await vi.waitFor(() => {
      const proof = toView.findLast(message => message.type === "canvasReferenceCopyProofResult");
      expect(proof?.leaves.map(leaf => leaf.sourceText)).toEqual(["ear_base", "ear_base#x", "ear_base#y"]);
      expect(latestContextValueFor("nuinuiCAD.canvasCanCopyReference")).toBe(true);
    }, { timeout: 5_000 });
    // Host eligibility alone precedes the Webview consuming the proof reply.
    // Drain both tracked sides of the test bridge before invoking a command.
    await act(drainBridge);
    const identity = toHost.findLast(message => message.type === "canvasReferenceCopyProof")?.identity;
    if (!identity) throw Error("no published copy proof");
    if (savedMode === "identity-only") {
      expect(identity.localGraph).toBeDefined();
      expect(identity.graph).toBeUndefined();
    } else if (savedMode === "materialized") {
      expect(identity.graph).toBeDefined();
    }
    const command = commandHandlerFor("nuinuiCAD.copyCanvasReference")!;
    await act(async () => { await command(); await drainBridge(); });
    const canceled = await screen.findByRole("tree", { name: "Copy Reference" }).catch(error => {
      throw new Error(JSON.stringify({ contexts: currentMenuContext(), errors,
        visible: panel?.visible, active: panel?.active, info: mocks.showInformationMessage.mock.calls,
        replies: toView.filter(m => m.type.startsWith("canvasReferenceCopy")),
        requests: toHost.filter(m => m.type.startsWith("canvasReferenceCopy")).map(m => m.type)
      }), { cause: error });
    });
    await act(async () => { fireEvent.keyDown(canceled, { key: "Escape" }); });
    expect(mocks.writeReferenceClipboard).not.toHaveBeenCalled();
    await exposeMenuContext();
    const menu = currentMenuContext();
    expect(menu).toMatchObject({ webviewSection: "element", "nuinuiCAD.canvasCanCopyReference": true });
    await act(async () => { await command(menu); await drainBridge(); });
    const popup = await screen.findByRole("tree", { name: "Copy Reference" });
    const body = await findCopyReferenceLeaf(popup, "ear_base", "Body");
    await act(async () => { fireEvent.click(body); });
    await vi.waitFor(() => expect(mocks.writeReferenceClipboard).toHaveBeenCalledExactlyOnceWith("ear_base"));
    // Native shortcut and palette share the registered command; evaluate the
    // shipped keybinding so this second invocation covers the keyboard entry.
    const manifest = JSON.parse(await readFile("vscode-extension/package.json", "utf8")).contributes as {
      keybindings: { command: string; mac?: string; when: string }[];
      menus: { commandPalette: { command: string; when: string }[] };
    };
    const id = "nuinuiCAD.copyCanvasReference";
    const mac = manifest.keybindings.find(key => key.command === id && key.mac === "cmd+c");
    expect(mac).toBeDefined();
    const contexts = {
      activeCustomEditorId: "nuinuiCAD.canvas", activeWebviewPanelId: undefined, terminalFocus: false, inputFocus: false,
      nuinuiCAD: { canvasCanCopyReference: latestContextValueFor("nuinuiCAD.canvasCanCopyReference"), webviewEditableFocus: false }
    };
    expect(runInNewContext(mac!.when, contexts, { timeout: 100 })).toBe(true);
    expect(manifest.menus.commandPalette.some(item => item.command === id &&
      runInNewContext(item.when, contexts, { timeout: 100 }) === true)).toBe(true);
    await act(async () => { await commandHandlerFor(mac!.command)!(); await drainBridge(); });
    const keyboardMenu = await screen.findByRole("tree", { name: "Copy Reference" });
    const keyboardBody = await findCopyReferenceLeaf(keyboardMenu, "ear_base", "Body");
    await act(async () => { keyboardBody.focus(); fireEvent.keyDown(keyboardBody, { key: "Enter" }); });
    await vi.waitFor(() => expect(mocks.writeReferenceClipboard.mock.calls).toEqual([["ear_base"], ["ear_base"]]));
    holdConfirmation = true;
    await act(async () => { await command(); await drainBridge(); });
    const staleMenu = await screen.findByRole("tree", { name: "Copy Reference" });
    const staleBody = await findCopyReferenceLeaf(staleMenu, "ear_base", "Body");
    await act(async () => { fireEvent.click(staleBody); });
    await vi.waitFor(() => expect(heldConfirmation).toBeDefined());
    if (saved) await writeFile(lib, "nui 1\nexport module Marker() {\n  point Kept = coordinate(x: 82, y: 12)\n}\n");
    else {
      await act(async () => useCadUiStore.getState().setSelectedElementId(null));
      await vi.waitFor(() => {
        const proof = toHost.findLast(message => message.type === "canvasReferenceCopyProof");
        expect(proof).toMatchObject({ type: "canvasReferenceCopyProof", identity: null });
      });
    }
    await act(async () => {
      deliver(heldConfirmation!);
      await drainBridge();
    });
    await vi.waitFor(() => expect(screen.queryByRole("tree", { name: "Copy Reference" })).toBeNull());
    expect(mocks.writeReferenceClipboard.mock.calls).toEqual([["ear_base"], ["ear_base"]]);
    expect(doc.getText()).toBe(source);
    expect(editor.edit).not.toHaveBeenCalled();
    expect(errors).toEqual([]);
  } finally {
    mounted?.unmount();
    await Promise.allSettled(pending);
    panel?.dispose();
    setVscodeWebviewApi(previousApi);
    graphHost.dispose();
    registry.dispose();
    context.mockRestore();
    width.mockRestore();
    height.mockRestore();
    bounds.mockRestore();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    rust.dispose();
    await rm(folder, { recursive: true, force: true });
  }
}, 20_000);

it.each(["pick", "cancel", "stale"] as const)("#2682 registered Source reference copy uses the exact private authored site (%s)", withRegisteredHostProof(async mode => {
  const folder = await mkdtemp(join(realpathSync(tmpdir()), "nui-2682-"));
  const path = join(folder, "pattern.nui");
  const source = [
    "nui 1", "point Anchor = coordinate(x:90,y:0)",
    "module Cut(P: point) {", "line Edge = segment(start:(0,0),end:(10,0))", "path Track = from(source:Edge)",
    "namespace One {", "namespace Two {", "namespace Three {",
    "line Edge = segment(start:(0,4),end:(10,4))", "path Track = from(source:Edge)",
    "path ReadEdge = from(source: ::Edge)", "path ReadTrack = from(source: ::Track)",
    "point Anchor = coordinate(x:3,y:4)", "point Use = offset(from: Anchor,dx:2,dy:0)",
    "point Parameter = offset(from: P,dx:2,dy:0)", "}", "}", "}", "}",
    "example {", "point First = coordinate(x:1,y:2)", "point Second = coordinate(x:8,y:7)",
    "instance A = Cut(P: First)", "instance B = Cut(P: Second)",
    "namespace Face {", "point Anchor = coordinate(x:12,y:4)", "line L = segment(start:First,end:Second)",
    "line M = segment(start:Second,end:Anchor)",
    "line Solo = mirrorCopy(axis1:First,axis2:Second,baseLines: [L])",
    "line Multi = mirrorCopy(axis1:First,axis2:Second,baseLines: [L, M])", "}", "}"
  ].join("\n");
  let context: ReturnType<typeof setup> | undefined;
  try {
    await writeFile(path, source);
    const doc = documentFor(path, `file://${path}`, source);
    doc.languageId = "nui";
    const editor = editorFor(doc);
    const select = (token: string) => {
      const at = doc.positionAt(source.indexOf(token));
      editor.selection = { anchor: at, active: at, start: at, end: at };
      editor.selections = [editor.selection];
    };
    select("from: Anchor");
    context = setup(false, editor, [doc], undefined, undefined, activateProductionEntry);
    const host = (await import("./multiDocumentHost")).activeVscodeMultiDocumentHost()!;
    await vi.waitFor(() => expect(host.diagnosticsStateFor(doc as unknown as vscode.TextDocument))
      .toMatchObject({ status: "current", documentVersion: doc.version }));
    mocks.writeReferenceClipboard.mockClear();
    mocks.showQuickPick.mockImplementation(async (items: readonly { text?: string }[]) => {
      if (mode === "stale") select("from: P");
      return mode === "cancel" ? undefined : items.find(item => item.text === "One::Two::Three::Anchor");
    });
    const copy = commandHandlerFor("nuinuiCAD.copySourceGeometryReference")!;
    await copy();
    expect(mocks.showQuickPick).toHaveBeenCalledTimes(1);
    if (mode === "pick") {
      expect(mocks.writeReferenceClipboard).toHaveBeenCalledExactlyOnceWith("One::Two::Three::Anchor");
      select("from: P");
      mocks.showQuickPick.mockImplementation(async (items: readonly { text?: string }[]) => items.find(item => item.text === "P"));
      await copy();
      for (const [needle, text] of [
        ["Anchor = coordinate(x:3", "One::Two::Three::Anchor"], ["Anchor = coordinate(x:12", "Face::Anchor"],
        ["baseLines: [L])", "Face::L"], ["M])", "Face::M"]
      ]) {
        select(needle);
        mocks.showQuickPick.mockImplementation(async (items: readonly { text?: string }[]) => items.find(item => item.text === text));
        await copy();
        expect(mocks.writeReferenceClipboard).toHaveBeenLastCalledWith(text);
      }
      for (const target of ["Edge", "Track"]) {
        const text = `::${target}`;
        for (const needle of [`source: ${text}`, text]) {
          select(needle);
          mocks.showQuickPick.mockImplementation(async (items: readonly { text?: string }[]) => {
            expect(items.flatMap(item => item.text === undefined ? [] : [item.text])).toEqual([text]);
            return items.find(item => item.text === text);
          });
          await copy();
          expect(mocks.writeReferenceClipboard).toHaveBeenLastCalledWith(text);
        }
      }
      expect(mocks.writeReferenceClipboard.mock.calls).toEqual([
        ["One::Two::Three::Anchor"], ["P"], ["One::Two::Three::Anchor"], ["Face::Anchor"], ["Face::L"], ["Face::M"],
        ["::Edge"], ["::Edge"], ["::Track"], ["::Track"]
      ]);
      const lists = mocks.showQuickPick.mock.calls.length;
      select("baseLines: [L, M])");
      await copy();
      expect(mocks.showQuickPick.mock.calls).toHaveLength(lists);
      expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(10);
    } else {
      expect(mocks.writeReferenceClipboard).not.toHaveBeenCalled();
    }
    expect(editor.edit).not.toHaveBeenCalled();
    expect(mocks.createWebviewPanel).not.toHaveBeenCalled();expect(mocks.createCustomEditorPanel).not.toHaveBeenCalled();
  } finally {
    for (const subscription of context?.subscriptions ?? []) subscription.dispose();
    await rm(folder, { recursive: true, force: true });
  }
}));

it.each([false, true])("#2682 registered saved generated endpoint and whole choice (stale=%s)", withRegisteredHostProof(async stale => {
  const folder = await mkdtemp(join(realpathSync(tmpdir()), "nui-2682-saved-"));
  const path = join(folder, "pattern.nui");
  const library = join(folder, "library.nui");
  const provider = [
    "nui 1", "export module Producer(Origin: point) {",
    "line Base = segment(start:(0,0),end:(20,0))",
    "transformCopy Copy(startPoint: Origin, parts:[Edge: Base])",
    "export { Edge: Copy.Edge }", "}"
  ].join("\n");
  const source = [
    "nui 1", 'import "./library.nui" as lib', "namespace G {",
    "point AOrigin = coordinate(x:0,y:0)", "point BOrigin = coordinate(x:40,y:0)",
    "instance A = lib::Producer(Origin:AOrigin)", "instance B = lib::Producer(Origin:BOrigin)", "point Use = offset(from: A.Edge#end,dx:2,dy:0)", "}"
  ].join("\n");
  let context: ReturnType<typeof setup> | undefined;
  try {
    await writeFile(path, source);
    await writeFile(library, provider);
    const doc = documentFor(path, `file://${path}`, source);
    doc.languageId = "nui";
    const editor = editorFor(doc);
    const at = doc.positionAt(source.indexOf("from: A.Edge"));
    editor.selection = { anchor: at, active: at, start: at, end: at };
    editor.selections = [editor.selection];
    context = setup(false, editor, [doc], undefined, undefined, activateProductionEntry);
    const host = (await import("./multiDocumentHost")).activeVscodeMultiDocumentHost()!;
    await vi.waitFor(() => expect(host.diagnosticsStateFor(doc as unknown as vscode.TextDocument))
      .toMatchObject({ status: "current", owner: "multi-document", documentVersion: doc.version }));
    mocks.writeReferenceClipboard.mockClear();
    mocks.showQuickPick.mockImplementation(async (items: readonly { text?: string }[]) => {
      expect(items.flatMap(x => x.text ? [x.text] : [])).toEqual([
        "::G::A.Edge#end", "G::A.Edge#end", "A.Edge#end", "::G::A.Edge"
      ]);
      if (stale) await writeFile(library, provider.replace("20,0", "22,0"));
      return items.find(item => item.text === "::G::A.Edge");
    });
    await commandHandlerFor("nuinuiCAD.copySourceGeometryReference")!();
    expect(mocks.showQuickPick).toHaveBeenCalledTimes(1);
    expect(mocks.writeReferenceClipboard.mock.calls).toEqual(stale ? [] : [["::G::A.Edge"]]);
    expect(editor.edit).not.toHaveBeenCalled();
    expect(mocks.createWebviewPanel).not.toHaveBeenCalled();expect(mocks.createCustomEditorPanel).not.toHaveBeenCalled();
  } finally {
    for (const subscription of context?.subscriptions ?? []) subscription.dispose();
    await rm(folder, { recursive: true, force: true });
  }
}));

it.each(["pick", "cancel", "version", "selection", "dependency"])(
  "#3075 registered Source input with saved supplier (%s)", withRegisteredHostProof(async mode => {
  const folder = await mkdtemp(join(realpathSync(tmpdir()), "nui-3075-saved-"));
  const path = join(folder, "pattern.nui");
  const library = join(folder, "library.nui");
  const provider = [
    "nui 1", "export module Producer(Origin: point) {",
    "line Base = segment(start:(0,0),end:(20,0))",
    "transformCopy Copy(startPoint: Origin, parts:[Edge: Base])",
    "export { Edge: Copy.Edge }", "}"
  ].join("\n");
  const source = [
    "nui 1", 'import "./library.nui" as lib', "namespace G {",
    "point AOrigin = coordinate(x:0,y:0)", "point BOrigin = coordinate(x:40,y:0)",
    "instance A = lib::Producer(Origin:AOrigin)", "instance B = lib::Producer(Origin:BOrigin)", "point Use = offset(from: A.Edge#end,dx:2,dy:0)",
    "point Read = offset(from: Use#input#from,dx:1,dy:0)", "}"
  ].join("\n");
  let context: ReturnType<typeof setup> | undefined;
  try {
    await writeFile(path, source);
    await writeFile(library, provider);
    const doc = documentFor(path, `file://${path}`, source);
    doc.languageId = "nui";
    const editor = editorFor(doc);
    const at = doc.positionAt(source.indexOf("Use#input#from") + 6);
    editor.selection = { anchor: at, active: at, start: at, end: at };
    editor.selections = [editor.selection];
    context = setup(false, editor, [doc], undefined, undefined, activateProductionEntry);
    const host = (await import("./multiDocumentHost")).activeVscodeMultiDocumentHost()!;
    await vi.waitFor(() => expect(host.diagnosticsStateFor(doc as unknown as vscode.TextDocument))
      .toMatchObject({ status: "current", owner: "multi-document", documentVersion: doc.version }));
    const version = doc.version;
    const commands = mocks.executeCommand.mock.calls.length;
    mocks.writeReferenceClipboard.mockClear();
    mocks.showQuickPick.mockImplementation(async (items: readonly { text?: string }[]) => {
      expect(items.flatMap(x => x.text ? [x.text] : [])).toEqual([
        "::G::Use#input#from", "G::Use#input#from", "Use#input#from"
      ]);
      if (mode === "dependency") await writeFile(library, provider.replace("20,0", "22,0"));
      if (mode === "version") doc.version++;
      if (mode === "selection") {
        const start = doc.positionAt(0);
        editor.selection = { anchor: start, active: start, start, end: start };
        editor.selections = [editor.selection];
      }
      return mode === "cancel" ? undefined : items.find(item => item.text === "::G::Use#input#from");
    });
    await commandHandlerFor("nuinuiCAD.copySourceGeometryReference")!();
    expect(mocks.showQuickPick).toHaveBeenCalledTimes(1);
    expect(mocks.writeReferenceClipboard.mock.calls).toEqual(mode === "pick" ? [["::G::Use#input#from"]] : []);
    expect(doc.version).toBe(version + Number(mode === "version"));
    expect(doc.getText()).toBe(source);
    expect(await readFile(path, "utf8")).toBe(source);
    expect(editor.edit).not.toHaveBeenCalled();
    expect(mocks.createWebviewPanel).not.toHaveBeenCalled();expect(mocks.createCustomEditorPanel).not.toHaveBeenCalled();
    const invoked = mocks.executeCommand.mock.calls.slice(commands).map(([name]) => name);
    expect(invoked).not.toContain("undo");
    expect(invoked).not.toContain("redo");
    if (mode === "pick") {
      // Independently simulate a paste after checking the read-only operation.
      const pasted = source.replace("Use#input#from", mocks.writeReferenceClipboard.mock.calls[0][0]);
      doc.setSourceText(pasted);
      doc.version++;
      emitDocumentChange(doc, 1);
      await waitForRegisteredSourceDiagnostics(host, doc, pasted);
      const snapshot = await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument);
      const compiled = snapshot!.compiled;
      expect(compiled.diagnostics).toEqual([]);
      const analysis = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis!;
      const ids = compiled.statementMap!.statementIdByStatementIndex!;
      const read = analysis.rootGeometryReferencesByStatementId.get(ids.get(8)!);
      expect(read?.find(site => site.reference.source === "::G::Use#input#from")?.reference.target)
        .toMatchObject({ kind: "constructionInput", ownerStatementId: ids.get(7), argument: "from",
          parameterKey: "fromPoint", interfaceType: "point", sourceTarget: {
            kind: "deferredModuleExport", instanceStatementId: ids.get(5), exportName: "Edge", pointKey: "end"
          } });
    }
  } finally {
    for (const subscription of context?.subscriptions ?? []) subscription.dispose();
    await rm(folder, { recursive: true, force: true });
  }
}));

it.each(["index-pick","field-pick","endpoint-pick","whole-pick","index-cancel","field-cancel","index-version","field-selection","index-dependency","field-dependency"])(
  "#3071 registered typed receiver with saved suppliers (%s)", withRegisteredHostProof(async mode => {
  const folder = await mkdtemp(join(realpathSync(tmpdir()), "nui-3071-saved-"));
  const path = join(folder, "pattern.nui");
  const library = join(folder, "library.nui");
  const provider = ["nui 1","export module Producer(Origin:point) {",
    "line Edge=segment(start:Origin,end:(20,0))","export { Edge }","}"].join("\n");
  const source = ["nui 1",'import "./library.nui" as lib',"record R(l:line)","namespace G {",
    "point AOrigin=coordinate(x:0,y:0)","point BOrigin=coordinate(x:40,y:0)",
    "instance A=lib::Producer(Origin:AOrigin)","instance B=lib::Producer(Origin:BOrigin)",
    "line LA=from(source:A.Edge)","line LB=from(source:B.Edge)",
    "const Lines:line[]=[LA,LB]","const Rec:R=R(l:LA)",
    "path Read=from(source: Lines[1])","path FieldRead=from(source: Rec.l)",
    "point EndRead=offset(from: Lines[0]#end,dx:1,dy:0)","}"].join("\n");
  let context: ReturnType<typeof setup> | undefined;
  try {
    await writeFile(path,source);
    await writeFile(library,provider);
    const doc=documentFor(path,`file://${path}`,source);
    doc.languageId="nui";
    const editor=editorFor(doc);
    const field=mode.startsWith("field"), endpoint=mode.startsWith("endpoint")||mode.startsWith("whole");
    const token=field?"Rec.l":endpoint?"Lines[0]#end":"Lines[1]";
    const full="::G::"+token;
    const whole="::G::Lines[0]";
    const chosen=mode.startsWith("whole")?whole:full;
    const at=doc.positionAt(source.indexOf(token)+Math.floor(token.length/2));
    editor.selection={anchor:at,active:at,start:at,end:at};
    editor.selections=[editor.selection];
    context=setup(false,editor,[doc],undefined,undefined,activateProductionEntry);
    const host=(await import("./multiDocumentHost")).activeVscodeMultiDocumentHost()!;
    await vi.waitFor(() => expect(host.diagnosticsStateFor(doc as unknown as vscode.TextDocument))
      .toMatchObject({ status: "current", owner: "multi-document", documentVersion: doc.version }));
    const initialState=await waitForRegisteredSourceDiagnostics(host,doc,source);
    expect(initialState.owner==="multi-document" ? initialState.snapshot.diagnostics : initialState).toEqual([]);
    const initialSnapshot=await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument);
    const initialCompiled=initialSnapshot!.compiled;
    expect(initialCompiled.diagnostics).toEqual([]);
    const ids=initialCompiled.statementMap!.statementIdByStatementIndex!;
    const initialId=ids.get(field?11:10);
    const version=doc.version;
    const commands=mocks.executeCommand.mock.calls.length;
    mocks.writeReferenceClipboard.mockClear();
    mocks.showQuickPick.mockImplementation(async(items:readonly {text?:string}[])=>{
      expect(items.flatMap(x=>x.text?[x.text]:[])).toEqual([full,"G::"+token,token,...(endpoint?[whole]:[])]);
      if(mode.endsWith("dependency")) await writeFile(library,provider.replace("20,0","22,0"));
      if(mode.endsWith("version")) doc.version++;
      if(mode.endsWith("selection")) {
        const start=doc.positionAt(0);
        editor.selection={anchor:start,active:start,start,end:start};
        editor.selections=[editor.selection];
      }
      return mode.endsWith("cancel")?undefined:items.find(item=>item.text===chosen);
    });
    await commandHandlerFor("nuinuiCAD.copySourceGeometryReference")!();
    expect(mocks.showQuickPick).toHaveBeenCalledTimes(1);
    expect(mocks.writeReferenceClipboard.mock.calls).toEqual(mode.endsWith("pick")?[[chosen]]:[]);
    expect(doc.version).toBe(version+Number(mode.endsWith("version")));
    expect(doc.getText()).toBe(source);
    expect(await readFile(path,"utf8")).toBe(source);
    expect(editor.edit).not.toHaveBeenCalled();
    expect(mocks.createWebviewPanel).not.toHaveBeenCalled();expect(mocks.createCustomEditorPanel).not.toHaveBeenCalled();
    const invoked=mocks.executeCommand.mock.calls.slice(commands).map(([name])=>name);
    expect(invoked).not.toContain("undo");
    expect(invoked).not.toContain("redo");
    if(mode.endsWith("pick")){
      // Independently reinsert the copied spelling in its valid source
      // context, not as part of the clipboard operation. A whole-line choice
      // belongs to a line/path consumer, not the original point consumer.
      const pasted=source.replace(mode.startsWith("whole")?"Lines[1]":token,mocks.writeReferenceClipboard.mock.calls[0][0]);
      doc.setSourceText(pasted);doc.version++;emitDocumentChange(doc,1);
      await waitForRegisteredSourceDiagnostics(host,doc,pasted);
      const next=(await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument))!.compiled;
      expect(next.diagnostics).toEqual([]);
      const analysis=next.moduleSemanticAnalysis??next.sourceSemanticAnalysis!;
      const nextIds=next.statementMap!.statementIdByStatementIndex!;
      expect(nextIds.get(field?11:10)).toBe(initialId);
      const target=analysis.rootGeometryReferencesByStatementId.get(nextIds.get(field?13:endpoint&&!mode.startsWith("whole")?14:12)!)
        ?.find(site=>site.reference.source===chosen)?.reference.target;
      if(field)expect(target).toMatchObject({kind:"recordFieldValue",record:{kind:"recordValue",statementId:initialId},
        field:{fieldIndex:0},fieldName:"l",valueType:{kind:"line"}});
      else expect(target).toMatchObject({kind:"collectionIndex",collectionValueId:initialId,elementInterfaceType:"line",
        index:{ast:{kind:"numberLiteral",value:endpoint?0:1}},...(endpoint&&!mode.startsWith("whole")?{pointKey:"end"}:{})});
    }
  } finally {
    for(const subscription of context?.subscriptions??[])subscription.dispose();
    await rm(folder,{recursive:true,force:true});
  }
}));

it.each(["lower-pick","upper-pick","copy-pick","dot-pick","again-pick","head-excluded","lower-cancel","dot-selection","copy-version","upper-dependency","dot-dependency"])(
  "#3072 registered generated part declaration name (%s)", withRegisteredHostProof(async mode => {
  const folder=await mkdtemp(join(realpathSync(tmpdir()),"nui-3072-saved-"));
  const path=join(folder,"pattern.nui"),library=join(folder,"library.nui");
  const provider=["nui 1","export module Producer(Origin:point) {","line Edge=segment(start:Origin,end:(50,0))","export { Edge }","}"].join("\n");
  const source=["nui 1",'import "./library.nui" as lib',"namespace G {",
    "point A=coordinate(x:0,y:0)","point B=coordinate(x:50,y:0)","point Mid=coordinate(x:25,y:0)",
    "instance Source=lib::Producer(Origin:A)","line L=from(source:Source.Edge)",
    "extract Work(source:L,parts:[Lower:start..Mid,Upper:Mid..end])",
    "transformCopy Other(startPoint:A,endPoint:B,parts:[Copy:L,Again:L,Dot:A])",
    "extract OnePart(source:L,parts:[Only:start..end])",
    "move Work.Lower(from:A,to:Mid)","move Other.Copy(from:A,to:Mid)","}"].join("\n");
  let context:ReturnType<typeof setup>|undefined;
  try {
    await writeFile(path,source);await writeFile(library,provider);
    const doc=documentFor(path,`file://${path}`,source);doc.languageId="nui";
    const editor=editorFor(doc);
    const key=mode.split("-")[0]!;
    const headOnly=key==="head", partName=key[0]!.toUpperCase()+key.slice(1);
    const headName=key==="lower"||key==="upper"?"Work":headOnly?"OnePart":"Other";
    const point=key==="dot", member=headName+"."+partName, full="::G::"+member;
    const token=headOnly?"OnePart(source":partName+":";
    const at=doc.positionAt(source.indexOf(token)+Math.floor((headOnly?"OnePart":partName).length/2));
    editor.selection={anchor:at,active:at,start:at,end:at};editor.selections=[editor.selection];
    context=setup(false,editor,[doc],undefined,undefined,activateProductionEntry);
    const host=(await import("./multiDocumentHost")).activeVscodeMultiDocumentHost()!;
    const initial=await waitForRegisteredSourceDiagnostics(host,doc,source);
    expect(initial.owner==="multi-document"?initial.snapshot.diagnostics:initial).toEqual([]);
    const compiled=(await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument))!.compiled;
    expect(compiled.diagnostics).toEqual([]);
    const headIndex=compiled.statements.findIndex(row=>row.kind==="extract"&&row.name===headName);
    const memberIndex=compiled.statements.findIndex(row=>row.kind==="element"&&row.extractPart?.declarationIndex===headIndex&&row.name===partName);
    const memberId=compiled.statementMap!.statementIdByStatementIndex!.get(memberIndex);
    if(!headOnly)expect(memberId).toBeDefined();
    const version=doc.version, commands=mocks.executeCommand.mock.calls.length;
    mocks.writeReferenceClipboard.mockClear();mocks.showQuickPick.mockClear();
    mocks.showQuickPick.mockImplementation(async(items:readonly {text?:string}[])=>{
      expect(items.flatMap(x=>x.text?[x.text]:[])).toEqual([full,"G::"+member,member]);
      if(mode.endsWith("dependency"))await writeFile(library,provider.replace("50,0","52,0"));
      if(mode.endsWith("version"))doc.version++;
      if(mode.endsWith("selection")){
        const beginning=doc.positionAt(0);
        editor.selection={anchor:beginning,active:beginning,start:beginning,end:beginning};
        editor.selections=[editor.selection];
      }
      return mode.endsWith("cancel")?undefined:items.find(item=>item.text===full);
    });
    await commandHandlerFor("nuinuiCAD.copySourceGeometryReference")!();
    expect(mocks.showQuickPick).toHaveBeenCalledTimes(headOnly?0:1);
    expect(mocks.writeReferenceClipboard.mock.calls).toEqual(mode.endsWith("pick")?[[full]]:[]);
    expect(doc.version).toBe(version+Number(mode.endsWith("version")));
    expect(doc.getText()).toBe(source);expect(await readFile(path,"utf8")).toBe(source);
    expect(editor.edit).not.toHaveBeenCalled();expect(mocks.createWebviewPanel).not.toHaveBeenCalled();expect(mocks.createCustomEditorPanel).not.toHaveBeenCalled();
    const invoked=mocks.executeCommand.mock.calls.slice(commands).map(([name])=>name);
    expect(invoked).not.toContain("undo");expect(invoked).not.toContain("redo");
    if(mode.endsWith("pick")){
      const copied=mocks.writeReferenceClipboard.mock.calls[0][0];
      const consumer=point?"point Read=offset(from: "+copied+",dx:1,dy:0)":"path Read=from(source: "+copied+")";
      // Simulate a later paste in the same authored namespace after verifying
      // that the actual Copy command itself made no edits.
      const pasted=source.slice(0,-1)+consumer+"\n}";
      doc.setSourceText(pasted);doc.version++;emitDocumentChange(doc,1);
      await waitForRegisteredSourceDiagnostics(host,doc,pasted);
      const next=(await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument))!.compiled;
      expect(next.diagnostics).toEqual([]);
      const index=next.statements.findIndex(row=>row.kind==="element"&&row.name==="Read");
      const ids=next.statementMap!.statementIdByStatementIndex!;
      expect(ids.get(memberIndex)).toBe(memberId);
      const analysis=next.moduleSemanticAnalysis??next.sourceSemanticAnalysis!;
      const target=analysis.rootGeometryReferencesByStatementId.get(ids.get(index)!)
        ?.find(site=>site.reference.source===copied)?.reference.target;
      expect(target).toMatchObject({kind:"sourceGeometry",statementId:memberId,statementIndex:memberIndex,geometryKind:point?"point":"line"});
      if(key==="lower"||key==="copy")expect(target).toMatchObject({stagePath:[expect.stringMatching(/^\$prefix:/)]});
    }
  }finally{
    for(const subscription of context?.subscriptions??[])subscription.dispose();
    await rm(folder,{recursive:true,force:true});
  }
}));

it.each(["rhs-pick","shorthand-pick","view-pick","view-endpoint-pick","view-whole-pick","public-pick","alias-excluded","rhs-cancel","shorthand-version","view-selection","rhs-dependency","view-dependency"])(
  "#3073 registered export and nominal view reference (%s)", withRegisteredHostProof(async mode => {
  const folder=await mkdtemp(join(realpathSync(tmpdir()),"nui-3073-saved-"));
  const path=join(folder,"pattern.nui"),library=join(folder,"library.nui");
  const provider=["nui 1","export module Provider() {","namespace G {","line Edge=segment(start:(0,0),end:(50,0))","}",
    "point Tip=coordinate(x:3,y:4)","export { PublicEdge: G::Edge, Tip }","}"].join("\n");
  const source=["nui 1",'import "./library.nui" as lib',"module M() {","namespace G {","instance Seed=lib::Provider()",
    "line Edge=from(source:Seed.PublicEdge)","}","point Tip=coordinate(x:7,y:8)","line Edge=segment(start:(100,100),end:(110,100))",
    "export { Alias: G::Edge, Tip, const Pure:point=coordinate(x:2,y:3) }","}",
    "module C(src: instance lib::Provider) {","namespace Inner {","point Tip=coordinate(x:8,y:8)",
    "point Read=offset(from:src.Tip,dx:1,dy:0)","point End=offset(from:src.PublicEdge#end,dx:1,dy:0)","}","}",
    "instance One=M()","instance A=lib::Provider()","instance B=lib::Provider()","instance UseA=C(src:A)","instance UseB=C(src:B)",
    "path ExternalRead=from(source:One.Alias)"].join("\n");
  let context:ReturnType<typeof setup>|undefined;
  try {
    await writeFile(path,source);await writeFile(library,provider);
    const doc=documentFor(path,`file://${path}`,source);doc.languageId="nui";
    const editor=editorFor(doc);
    const rhs=mode.startsWith("rhs"), shorthand=mode.startsWith("shorthand"), pub=mode.startsWith("public"),
      excluded=mode.startsWith("alias"), endpoint=mode.startsWith("view-endpoint")||mode.startsWith("view-whole"),
      whole=mode.startsWith("view-whole"), viewMember=!(rhs||shorthand||pub||excluded);
    const token=rhs?"G::Edge":shorthand?"Tip":pub?"One.Alias":excluded?"Alias":endpoint?"src.PublicEdge#end":"src.Tip";
    const offset=shorthand?source.indexOf("G::Edge, Tip,")+"G::Edge, ".length:source.indexOf(token);
    const expected=rhs?["::G::Edge","G::Edge"]:shorthand?["::Tip","Tip"]:pub?["::One.Alias","One.Alias"]:
      endpoint?["src.PublicEdge#end","src.PublicEdge"]:["src.Tip"];
    const chosen=whole?expected[1]!:expected[0]!;
    const at=doc.positionAt(offset+Math.floor(token.length/2));
    editor.selection={anchor:at,active:at,start:at,end:at};editor.selections=[editor.selection];
    context=setup(false,editor,[doc],undefined,undefined,activateProductionEntry);
    const host=(await import("./multiDocumentHost")).activeVscodeMultiDocumentHost()!;
    const before=await waitForRegisteredSourceDiagnostics(host,doc,source);
    expect(before.owner==="multi-document"?before.snapshot.diagnostics:before).toEqual([]);
    const original=(await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument))!.compiled;
    expect(original.diagnostics).toEqual([]);
    const originalAnalysis=original.moduleSemanticAnalysis??original.sourceSemanticAnalysis!;
    const exportTarget=originalAnalysis.definitions.find(row=>row.name==="M")?.exports.find(row=>row.name===(rhs?"Alias":"Tip"));
    const originalView=originalAnalysis.definitions.find(row=>row.name==="C")?.bodyStatements.flatMap(body=>body.geometryReferences)
      .find(site=>site.reference.source===token)?.reference.target;
    const version=doc.version, commands=mocks.executeCommand.mock.calls.length;
    mocks.writeReferenceClipboard.mockClear();mocks.showQuickPick.mockClear();
    mocks.showQuickPick.mockImplementation(async(items:readonly {text?:string}[])=>{
      expect(items.flatMap(x=>x.text?[x.text]:[])).toEqual(expected);
      if(mode.endsWith("dependency"))await writeFile(library,provider.replace("50,0","52,0"));
      if(mode.endsWith("version"))doc.version++;
      if(mode.endsWith("selection")){
        const beginning=doc.positionAt(0);
        editor.selection={anchor:beginning,active:beginning,start:beginning,end:beginning};editor.selections=[editor.selection];
      }
      return mode.endsWith("cancel")?undefined:items.find(item=>item.text===chosen);
    });
    await commandHandlerFor("nuinuiCAD.copySourceGeometryReference")!();
    expect(mocks.showQuickPick).toHaveBeenCalledTimes(excluded?0:1);
    expect(mocks.writeReferenceClipboard.mock.calls).toEqual(mode.endsWith("pick")?[[chosen]]:[]);
    expect(doc.version).toBe(version+Number(mode.endsWith("version")));expect(doc.getText()).toBe(source);
    expect(await readFile(path,"utf8")).toBe(source);expect(editor.edit).not.toHaveBeenCalled();expect(mocks.createWebviewPanel).not.toHaveBeenCalled();expect(mocks.createCustomEditorPanel).not.toHaveBeenCalled();
    const invoked=mocks.executeCommand.mock.calls.slice(commands).map(([name])=>name);
    expect(invoked).not.toContain("undo");expect(invoked).not.toContain("redo");
    if(mode.endsWith("pick")){
      const copied=mocks.writeReferenceClipboard.mock.calls[0][0];
      const consumer=rhs||pub||whole?"path Copied=from(source: "+copied+")":"point Copied=offset(from: "+copied+",dx:1,dy:0)";
      const patched=rhs||shorthand?source.replace("export { Alias:",consumer+"\nexport { Alias:"):
        pub?source+"\n"+consumer:source.replace("point End=offset(from:src.PublicEdge#end,dx:1,dy:0)","point End=offset(from:src.PublicEdge#end,dx:1,dy:0)\n"+consumer);
      // Simulate independent later paste in the same defining/use context;
      // the prior actual clipboard operation did not change Source.
      doc.setSourceText(patched);doc.version++;emitDocumentChange(doc,1);
      const current=await waitForRegisteredSourceDiagnostics(host,doc,patched);
      expect(current.owner==="multi-document"?current.snapshot.diagnostics:current).toEqual([]);
      const next=(await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument))!.compiled;
      expect(next.diagnostics).toEqual([]);
      const index=next.statements.findIndex(row=>row.kind==="element"&&row.name==="Copied");
      const ids=next.statementMap!.statementIdByStatementIndex!, analysis=next.moduleSemanticAnalysis??next.sourceSemanticAnalysis!;
      const refs=pub?analysis.rootGeometryReferencesByStatementId.get(ids.get(index)!):
        analysis.definitions.find(row=>row.name===(viewMember?"C":"M"))?.bodyStatements.find(row=>row.statementIndex===index)?.geometryReferences;
      const target=refs?.find(site=>site.reference.source===copied)?.reference.target;
      if(rhs||shorthand)expect(target).toMatchObject({kind:"sourceGeometry",statementId:exportTarget?.exportedStatementId});
      else if(pub)expect(target).toMatchObject({kind:"deferredModuleExport",instanceName:"One",exportName:"Alias"});
      else {
        expect(originalView?.kind).toBe("instanceViewMember");
        if(originalView?.kind!=="instanceViewMember")throw Error("Missing nominal source slot");
        expect(target).toMatchObject({kind:"instanceViewMember",definitionStatementId:originalView.definitionStatementId,
          parameterIndex:originalView.parameterIndex,producerDefinitionStatementId:originalView.producerDefinitionStatementId,
          producerDocumentId:originalView.producerDocumentId,exportName:originalView.exportName,
          sourceSlot:{blockStatementId:originalView.sourceSlot.blockStatementId,entryIndex:originalView.sourceSlot.entryIndex,
            targetStatementId:originalView.sourceSlot.targetStatementId}});
        expect(target&&"pointKey" in target?target.pointKey:undefined).toBe(endpoint&&!whole?"end":undefined);
      }
    }
  }finally{
    for(const subscription of context?.subscriptions??[])subscription.dispose();
    await rm(folder,{recursive:true,force:true});
  }
}));

it.each(["target-first-pick","target-second-pick","target-endpoint-pick","target-whole-pick","public-pick",
  "generated-zero-pick","generated-one-pick","generated-whole-pick","generated-target-pick","generated-target-end-pick","part-pick",
  "target-cancel","generated-version","target-selection","generated-dependency","public-dependency","outside-excluded","aggregate-excluded"])(
  "#3074 registered transformation and static generated reference (%s)",withRegisteredHostProof(async mode=>{
  const folder=await mkdtemp(join(realpathSync(tmpdir()),"nui-3074-saved-"));
  const path=join(folder,"pattern.nui"),library=join(folder,"library.nui");
  const dependency=["nui 1","export module Provider() {","line Rail=segment(start:(0,0),end:(50,0))","export { Rail }","}"].join("\n");
  const source=["nui 1",'import "./library.nui" as lib',"instance I=lib::Provider()","point A=coordinate(x:0,y:0)",
    "point B=coordinate(x:50,y:0)","line L=segment(start:A,end:(10,10))","line K=segment(start:A,end:(20,20))",
    "move [L, K](from:A,to:B)","extend L#end(to:(75,25))","reverse I.Rail()",
    "for i in range(min:0,max:1,step:1) {","line Mark=segment(start:A,end:(10,10))","reverse Mark[0]()",
    "extend Mark[1]#end(to:(20,20))","transformCopy Work(startPoint:A,parts:[First:L,Part:L])","}","point PartReader=offset(from: Part[1]#end,dx:1,dy:0)","point Reader=offset(from: Mark[1]#end,dx:1,dy:0)",
    "path PathReader=from(source: Mark[0])",...(mode==="outside-excluded"?["point Invalid=offset(from: Mark[9]#end,dx:1,dy:0)"]:[])].join("\n");
  let context:ReturnType<typeof setup>|undefined;
  try{
    await writeFile(path,source);await writeFile(library,dependency);
    const doc=documentFor(path,`file://${path}`,source);doc.languageId="nui";
    const editor=editorFor(doc);
    const publicTarget=mode.startsWith("public"),part=mode.startsWith("part-"),generated=mode.startsWith("generated")||mode.startsWith("outside")||part;
    const templateName=part?"Part":"Mark";
    const generatedMutation=mode.startsWith("generated-target");
    const second=mode.startsWith("target-second"),whole=mode.includes("whole");
    const endpoint=mode.startsWith("target-endpoint")||mode.startsWith("target-whole")||
      generated&&!mode.startsWith("generated-zero")&&(!generatedMutation||mode.startsWith("generated-target-end"));
    const ordinal=mode.startsWith("generated-zero")||mode==="generated-target-pick"?0:mode==="outside-excluded"?9:1;
    const token=publicTarget?"I.Rail":generated?(templateName+"["+ordinal+"]"+(endpoint?"#end":"")):second?"K":endpoint?"L#end":"L";
    const marker=publicTarget?"reverse I.Rail":part?"from: Part[1]#end":generated?(generatedMutation?(endpoint?"extend Mark":"reverse Mark"):
      ordinal===0?"source: Mark[0]":ordinal===9?"from: Mark[9]#end":"from: Mark[1]#end"):
      endpoint?"extend L#end":"move [L, K]";
    const position=source.indexOf(marker)+marker.indexOf(token==="K"?"K":token.startsWith("Mark")?"Mark":token);
    const excluded=mode.endsWith("excluded"),caret=doc.positionAt(mode==="aggregate-excluded"?source.indexOf("[L, K]"):position+Math.floor(token.length/2));
    editor.selection={anchor:caret,active:caret,start:caret,end:caret};editor.selections=[editor.selection];
    const base=publicTarget?"I.Rail":generated?templateName+"["+ordinal+"]":second?"K":"L";
    const expected=["::"+token,token,...endpoint?["::"+base]:[]],chosen=whole?expected.at(-1)!:expected[0]!;
    context=setup(false,editor,[doc],undefined,undefined,activateProductionEntry);
    const host=(await import("./multiDocumentHost")).activeVscodeMultiDocumentHost()!;
    const before=await waitForRegisteredSourceDiagnostics(host,doc,source);
    expect(before.owner==="multi-document"?before.snapshot.diagnostics:before).toEqual([]);
    const native=doc as unknown as vscode.TextDocument,original=(await host.languageSemanticSnapshotFor(native))!.compiled;
    const originalProvider=original.statements.findIndex(row=>row.name===(generated?templateName:second?"K":"L"));
    const providerId=original.statementMap!.statementIdByStatementIndex!.get(originalProvider);
    const version=doc.version,commands=mocks.executeCommand.mock.calls.length;
    mocks.writeReferenceClipboard.mockClear();mocks.showQuickPick.mockClear();
    mocks.showQuickPick.mockImplementation(async(items:readonly {text?:string}[])=>{
      expect(items.flatMap(item=>item.text?[item.text]:[])).toEqual(expected);
      if(mode.endsWith("dependency"))await writeFile(library,dependency.replace("50,0","52,0"));
      if(mode.endsWith("version"))doc.version++;
      if(mode.endsWith("selection")){
        const at=doc.positionAt(0);editor.selection={anchor:at,active:at,start:at,end:at};editor.selections=[editor.selection];
      }
      return mode.endsWith("cancel")?undefined:items.find(item=>item.text===chosen);
    });
    await commandHandlerFor("nuinuiCAD.copySourceGeometryReference")!();
    expect(mocks.showQuickPick).toHaveBeenCalledTimes(excluded?0:1);
    expect(mocks.writeReferenceClipboard.mock.calls).toEqual(mode.endsWith("pick")?[[chosen]]:[]);
    expect(doc.version).toBe(version+Number(mode.endsWith("version")));expect(doc.getText()).toBe(source);
    expect(await readFile(path,"utf8")).toBe(source);expect(editor.edit).not.toHaveBeenCalled();expect(mocks.createWebviewPanel).not.toHaveBeenCalled();expect(mocks.createCustomEditorPanel).not.toHaveBeenCalled();
    expect(mocks.executeCommand.mock.calls.slice(commands).map(([name])=>name)).not.toContain("undo");
    expect(mocks.executeCommand.mock.calls.slice(commands).map(([name])=>name)).not.toContain("redo");
    if(mode.endsWith("pick")){
      const pasted=source+"\n"+(endpoint&&!whole?"point Copied=offset(from: "+chosen+",dx:1,dy:0)":"path Copied=from(source: "+chosen+")");
      doc.setSourceText(pasted);doc.version++;emitDocumentChange(doc,1);
      const updated=await waitForRegisteredSourceDiagnostics(host,doc,pasted);
      expect(updated.owner==="multi-document"?updated.snapshot.diagnostics:updated).toEqual([]);
      const next=(await host.languageSemanticSnapshotFor(native))!.compiled;
      const id=next.statementMap!.statementIdByStatementIndex!.get(next.statements.findIndex(row=>row.name==="Copied"))!;
      const analysis=next.moduleSemanticAnalysis??next.sourceSemanticAnalysis!;
      const target=analysis.rootGeometryReferencesByStatementId.get(id)?.find(site=>site.reference.source===chosen)?.reference.target;
      if(publicTarget)expect(target).toMatchObject({kind:"deferredModuleExport",instanceName:"I",exportName:"Rail"});
      else expect(target).toMatchObject(generated?{kind:"forGroupOccurrence",statementId:providerId,index:{ast:{kind:"numberLiteral",value:ordinal}}}:
        {kind:"sourceGeometry",statementId:providerId});
      if(endpoint&&!whole)expect(target).toMatchObject({pointKey:"end"});
      expect(await readFile(path,"utf8")).toBe(source);
    }
  }finally{
    for(const subscription of context?.subscriptions??[])subscription.dispose();
    await rm(folder,{recursive:true,force:true});
  }
}));

it("#3074 registered nested literal ordinal resolves to the same actual Rust row",withRegisteredHostProof(async()=>{
  const folder=await mkdtemp(join(realpathSync(tmpdir()),"nui-3074-nested-"));
  const path=join(folder,"root.nui"),library=join(folder,"lib.nui");
  const source=["nui 1",'import "./lib.nui" as lib',"instance Supplier=lib::M()",
    "namespace Outer {","namespace Deep {","const Count:number=2","const Bound:number=Count","const Flag:boolean=true",
    "for outer in range(min:0,max:1,step:1) {","if (Flag) {","for inner in range(min:0,max:Bound,step:1) {",
    "line Mark=segment(start:(outer*100+inner*10,0),end:(outer*100+inner*10+5,0))","reverse Mark[5]()",
    "}","}","}","point Reader=offset(from: Mark[5]#end,dx:1,dy:0)","}","}"].join("\n");
  const dependency="nui 1\nexport module M() {\npoint A=coordinate(x:5,y:7)\n}";
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
  let context:ReturnType<typeof setup>|undefined;
  try{
    await writeFile(path,source);await writeFile(library,dependency);
    const doc=documentFor(path,`file://${path}`,source);doc.languageId="nui";
    const editor=editorFor(doc),native=doc as unknown as vscode.TextDocument;
    const caret=doc.positionAt(source.indexOf("Mark[5]")+2);
    editor.selection={anchor:caret,active:caret,start:caret,end:caret};editor.selections=[editor.selection];
    context=setup(false,editor,[doc],undefined,undefined,activateProductionEntry);
    const host=(await import("./multiDocumentHost")).activeVscodeMultiDocumentHost()!;
    const capture=async(text:string)=>{
      const state=await waitForRegisteredSourceDiagnostics(host,doc,text);
      expect(state.owner==="multi-document"?state.snapshot.diagnostics:state).toEqual([]);
      const compiled=(await host.languageSemanticSnapshotFor(native))!.compiled;
      if(!isLastGoodDslDocument(compiled))throw Error("Missing nested graph");
      return compiled;
    };
    const original=await capture(source);
    const {runtimeOccurrenceIdsFor}=await import("../../src/model/runtimeOccurrence");
    const observe=async(compiled:LastGoodDslDocument,readName:string)=>{
      const elements=compiled.document.elements,byId=new Map(elements.map(element=>[element.id,element]));
      const mark=elements.find(row=>row.name==="Mark")!;
      const prepared=prepareRustEvaluation(elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex}));
      expect(prepared.rustEligible).toBe(true);
      const result=await evaluatePreparedRust(prepared,rust.evaluateInput);
      expect(result.errors).toEqual([]);
      const rows=result.forGroupGeneratedRows!.filter(row=>row.templateElementId===mark.id);
      expect(rows).toHaveLength(6);
      for(const row of rows)expect(runtimeOccurrenceIdsFor(mark,byId,row)).not.toBeNull();
      expect(rows[5]!.occurrencePath.map(step=>step.iterationIndex)).toEqual([1,2]);
      const selected=result.computedGeometry.get(rows[5]!.generatedElementId);
      expect(selected).toMatchObject({start:{x:125,y:0},end:{x:120,y:0}});
      expect(result.computedGeometry.get(elements.find(row=>row.name===readName)!.id)).toMatchObject({x:121,y:0});
      return rows[5]!.generatedElementId;
    };
    const originalId=await observe(original,"Reader");
    const chosen="::Outer::Deep::Mark[5]";
    mocks.writeReferenceClipboard.mockClear();
    mocks.showQuickPick.mockImplementation(async(items:readonly {text?:string}[])=>{
      expect(items.flatMap(item=>item.text?[item.text]:[])).toEqual([chosen,"Outer::Deep::Mark[5]","Deep::Mark[5]","Mark[5]"]);
      return items.find(row=>row.text===chosen);
    });
    await commandHandlerFor("nuinuiCAD.copySourceGeometryReference")!();
    expect(mocks.writeReferenceClipboard.mock.calls).toEqual([[chosen]]);
    expect(doc.getText()).toBe(source);expect(editor.edit).not.toHaveBeenCalled();expect(mocks.createWebviewPanel).not.toHaveBeenCalled();expect(mocks.createCustomEditorPanel).not.toHaveBeenCalled();
    const patched=source.replace("point Reader=offset(from: Mark[5]#end,dx:1,dy:0)","point Reader=offset(from: Mark[5]#end,dx:1,dy:0)\npoint Copied=offset(from: "+chosen+"#end,dx:1,dy:0)");
    doc.setSourceText(patched);doc.version++;emitDocumentChange(doc,1);
    expect(await observe(await capture(patched),"Copied")).toBe(originalId);
    expect(await readFile(path,"utf8")).toBe(source);
  }finally{
    for(const subscription of context?.subscriptions??[])subscription.dispose();
    await rust.dispose();await rm(folder,{recursive:true,force:true});
  }
}));

it.each(["separate","same-zero","same-future","nested-prefix","nested-future","conditional-target","loop-target"] as const)(
  "#3074 registered completed-prefix and control target (%s)",withRegisteredHostProof(async mode=>{
  const folder=await mkdtemp(join(realpathSync(tmpdir()),"nui-3074-prefix-"));
  const path=join(folder,"root.nui"),library=join(folder,"lib.nui");
  const transform=mode.endsWith("target"),future=mode.endsWith("future"),nested=mode.startsWith("nested");
  const ordinal=mode==="same-zero"?0:mode==="nested-future"?3:1;
  const token=transform?"L":`Mark[${ordinal}]#end`;
  const read=`point Read=offset(from:${token},dx:1,dy:0)`;
  const loop="for i in range(min:0,max:1,step:1) {";
  const inner="for j in range(min:0,max:1,step:1) {";
  const mark="line Mark=segment(start:A,end:B)";
  const body=transform?[mode==="conditional-target"?"if (true) {":loop,"move L(from:A,to:B)","}"]:
    mode==="separate"?[loop,mark,"}",inner,read,"}"]:nested?[loop,inner,mark,"}",read,"}"]:[loop,mark,read,"}"];
  const source=["nui 1",'import "./lib.nui" as lib',"instance Supplier=lib::M()",
    "point A=coordinate(x:0,y:0)","point B=coordinate(x:10,y:0)","line L=segment(start:A,end:B)",...body].join("\n");
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
  let context:ReturnType<typeof setup>|undefined;
  try{
    await writeFile(path,source);await writeFile(library,"nui 1\nexport module M() {\npoint A=coordinate(x:5,y:7)\n}");
    const doc=documentFor(path,`file://${path}`,source);doc.languageId="nui";
    const editor=editorFor(doc),native=doc as unknown as vscode.TextDocument;
    const position=transform?source.indexOf("move L")+5:source.indexOf(token)+1;
    const caret=doc.positionAt(position);editor.selection={anchor:caret,active:caret,start:caret,end:caret};editor.selections=[editor.selection];
    context=setup(false,editor,[doc],undefined,undefined,activateProductionEntry);
    const host=(await import("./multiDocumentHost")).activeVscodeMultiDocumentHost()!;
    const state=await waitForRegisteredSourceDiagnostics(host,doc,source);
    expect(state.owner==="multi-document"?state.snapshot.diagnostics:state).toEqual([]);
    const compiled=(await host.languageSemanticSnapshotFor(native))!.compiled;
    if(!isLastGoodDslDocument(compiled))throw Error("Missing graph");
    const evalInput=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
    expect(evalInput.rustEligible).toBe(true);
    const result=await evaluatePreparedRust(evalInput,rust.evaluateInput);
    expect(result.errors.length>0).toBe(future);
    if(!transform){
      const template=compiled.document.elements.find(row=>row.name==="Read")!;
      const rows=result.forGroupGeneratedRows!.filter(row=>row.templateElementId===template.id);
      expect(rows).toHaveLength(2);
      if(future)expect(result.computedGeometry.has(rows[0]!.generatedElementId)).toBe(false);
      else for(const row of rows)expect(result.computedGeometry.get(row.generatedElementId)).toMatchObject({x:11,y:0});
    }
    const expected=transform?["::L","L"]:[`::${token}`,token,`::Mark[${ordinal}]`];
    mocks.writeReferenceClipboard.mockClear();mocks.showQuickPick.mockClear();
    mocks.showQuickPick.mockImplementation(async(items:readonly {text?:string}[])=>{
      expect(items.flatMap(item=>item.text?[item.text]:[])).toEqual(expected);
      return items.find(item=>item.text===expected[0]);
    });
    await commandHandlerFor("nuinuiCAD.copySourceGeometryReference")!();
    expect(mocks.showQuickPick).toHaveBeenCalledTimes(future?0:1);
    expect(mocks.writeReferenceClipboard.mock.calls).toEqual(future?[]:[[expected[0]]]);
    expect(doc.getText()).toBe(source);expect(await readFile(path,"utf8")).toBe(source);
    expect(editor.edit).not.toHaveBeenCalled();expect(mocks.createWebviewPanel).not.toHaveBeenCalled();expect(mocks.createCustomEditorPanel).not.toHaveBeenCalled();
  }finally{
    for(const subscription of context?.subscriptions??[])subscription.dispose();
    await rust.dispose();await rm(folder,{recursive:true,force:true});
  }
}));

it.each(["if","for","collection","carry","collection-carry","unknown-provider","inactive","shared-future"] as const)(
  "#3074 registered completed provider and caller-only dynamic control (%s)",withRegisteredHostProof(async mode=>{
  const folder=await mkdtemp(join(realpathSync(tmpdir()),"nui-3074-dynamic-caller-"));
  const path=join(folder,"root.nui"),library=join(folder,"lib.nui");
  const provider=mode==="unknown-provider"?"for i in range(min:0,max:B#x,step:10) {":"for i in range(min:0,max:1,step:1) {";
  const mark="line Mark=segment(start:A,end:(i*10,10))",token="Mark[1]#end",read=`point Read=offset(from:${token},dx:1,dy:0)`;
  const caller=mode==="for"?"for j in range(min:0,max:B#x,step:10) {":mode==="collection"?"for j in Ns {":
    mode==="carry"?"for j in range(min:0,max:1,step:1) carry Prev:point=A {":mode==="collection-carry"?"for j in Ns carry Prev:point=A {":mode==="inactive"?"if (false) {":"if (A#x == 0) {";
  const body=mode==="shared-future"?[provider,mark,caller,read,"}","}"]:[provider,mark,"}",...(mode==="collection"||mode==="collection-carry"?["const Ns:number[]=[0,1]"]:[]),caller,read,...(mode==="carry"||mode==="collection-carry"?["next Prev=Read"]:[]),"}"];
  const source=["nui 1",'import "./lib.nui" as lib',"instance Supplier=lib::M()",
    "point A=coordinate(x:0,y:0)","point B=coordinate(x:10,y:0)",...body].join("\n");
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
  let context:ReturnType<typeof setup>|undefined;
  try{
    await writeFile(path,source);await writeFile(library,"nui 1\nexport module M() {\npoint A=coordinate(x:5,y:7)\n}");
    const doc=documentFor(path,`file://${path}`,source);doc.languageId="nui";
    const editor=editorFor(doc),native=doc as unknown as vscode.TextDocument;
    const caret=doc.positionAt(source.indexOf(token)+1);editor.selection={anchor:caret,active:caret,start:caret,end:caret};editor.selections=[editor.selection];
    context=setup(false,editor,[doc],undefined,undefined,activateProductionEntry);
    const host=(await import("./multiDocumentHost")).activeVscodeMultiDocumentHost()!;
    const capture=async(text:string)=>{
      const state=await waitForRegisteredSourceDiagnostics(host,doc,text);
      expect(state.owner==="multi-document"?state.snapshot.diagnostics:state).toEqual([]);
      const compiled=(await host.languageSemanticSnapshotFor(native))!.compiled;
      if(!isLastGoodDslDocument(compiled))throw Error("Missing graph");
      const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
      expect(prepared.rustEligible).toBe(true);
      return {compiled,result:await evaluatePreparedRust(prepared,rust.evaluateInput)};
    };
    const original=await capture(source),future=mode==="shared-future",allowed=mode==="if"||mode==="for"||mode==="collection"||mode==="carry"||mode==="collection-carry";
    expect(original.result.errors.length>0).toBe(future);
    const points=(frame:typeof original,name:string)=>{
      const template=frame.compiled.document.elements.find(row=>row.name===name)!;
      expect(template).toBeDefined();
      const rows=frame.result.forGroupGeneratedRows?.filter(row=>row.templateElementId===template.id)??[];
      return (rows.length?rows.map(row=>frame.result.computedGeometry.get(row.generatedElementId)):[frame.result.computedGeometry.get(template.id)])
        .map(row=>row?.kind==="point"?{x:row.x,y:row.y}:null);
    };
    if(mode==="inactive")expect(points(original,"Read")).toEqual([null]);
    else if(future)expect(points(original,"Read")[0]).toBeNull();
    else expect(points(original,"Read")).toEqual(mode==="for"||mode==="collection"||mode==="carry"||mode==="collection-carry"?[{x:11,y:10},{x:11,y:10}]:[{x:mode==="unknown-provider"?101:11,y:10}]);
    const choices=[`::${token}`,token,"::Mark[1]"];
    mocks.writeReferenceClipboard.mockClear();mocks.showQuickPick.mockClear();
    mocks.showQuickPick.mockImplementation(async(items:readonly {text?:string}[])=>{
      expect(items.flatMap(item=>item.text?[item.text]:[])).toEqual(choices);
      return items.find(item=>item.text===choices[0]);
    });
    await commandHandlerFor("nuinuiCAD.copySourceGeometryReference")!();
    expect(mocks.showQuickPick).toHaveBeenCalledTimes(allowed?1:0);
    expect(mocks.writeReferenceClipboard.mock.calls).toEqual(allowed?[[choices[0]]]:[]);
    expect(doc.getText()).toBe(source);expect(await readFile(path,"utf8")).toBe(source);
    expect(editor.edit).not.toHaveBeenCalled();expect(mocks.createWebviewPanel).not.toHaveBeenCalled();expect(mocks.createCustomEditorPanel).not.toHaveBeenCalled();
    if(allowed){
      const copied=mocks.writeReferenceClipboard.mock.calls[0]![0];
      const patched=source.replace(read,read+"\npoint Copied=offset(from: "+copied+",dx:1,dy:0)");
      doc.setSourceText(patched);doc.version++;emitDocumentChange(doc,1);
      const next=await capture(patched);expect(next.result.errors).toEqual([]);
      const providerIndex=next.compiled.statements.findIndex(row=>row.name==="Mark");
      const copiedIndex=next.compiled.statements.findIndex(row=>row.name==="Copied");
      const copiedId=next.compiled.statementMap!.statementIdByStatementIndex!.get(copiedIndex)!;
      const analysis=next.compiled.moduleSemanticAnalysis??next.compiled.sourceSemanticAnalysis!;
      expect(analysis.rootGeometryReferencesByStatementId.get(copiedId)?.find(site=>site.reference.source===copied)?.reference.target)
        .toMatchObject({kind:"forGroupOccurrence",statementIndex:providerIndex,statementId:next.compiled.statementMap!.statementIdByStatementIndex!.get(providerIndex),index:{ast:{kind:"numberLiteral",value:1}},pointKey:"end"});
      expect(points(next,"Copied")).toEqual(points(original,"Read"));
      expect(await readFile(path,"utf8")).toBe(source);
    }
  }finally{
    for(const subscription of context?.subscriptions??[])subscription.dispose();
    await rust.dispose();await rm(folder,{recursive:true,force:true});
  }
}));

it.each(["if-geometry","if-ordinal","dynamic-loop","collection","carry","collection-carry","unknown-provider","inactive"] as const)(
  "#3074 registered indexed mutation under independent caller control (%s)",withRegisteredHostProof(async mode=>{
  const folder=await mkdtemp(join(realpathSync(tmpdir()),"nui-3074-dynamic-selector-"));
  const path=join(folder,"root.nui"),library=join(folder,"lib.nui");
  const provider=mode==="unknown-provider"?"for i in range(min:0,max:B#x,step:10) {":"for i in range(min:0,max:1,step:1) {";
  const caller=mode==="if-ordinal"?"if (i == 1) {":mode==="dynamic-loop"?"for j in range(min:0,max:B#x,step:10) {":
    mode==="collection"?"for j in Ns {":mode==="carry"?"for j in range(min:0,max:1,step:1) carry Prev:point=A {":
    mode==="collection-carry"?"for j in Ns carry Prev:point=A {":mode==="inactive"?"if (false) {":"if (A#x == 0) {";
  const token="Mark[1]",selector=`reverse ${token}()`,read=`point Read=offset(from:${token}#end,dx:1,dy:0)`;
  const source=["nui 1",'import "./lib.nui" as lib',"instance Supplier=lib::M()",
    "point A=coordinate(x:0,y:0)","point B=coordinate(x:10,y:0)",...(mode==="collection"||mode==="collection-carry"?["const Ns:number[]=[0,1]"]:[]),
    provider,"line Mark=segment(start:A,end:(i*10,10))",caller,selector,...(mode==="carry"||mode==="collection-carry"?["next Prev=A"]:[]),"}","}",read].join("\n");
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
  let context:ReturnType<typeof setup>|undefined;
  try{
    await writeFile(path,source);await writeFile(library,"nui 1\nexport module M() {\npoint A=coordinate(x:5,y:7)\n}");
    const doc=documentFor(path,`file://${path}`,source);doc.languageId="nui";
    const editor=editorFor(doc),native=doc as unknown as vscode.TextDocument;
    const caret=doc.positionAt(source.indexOf(selector)+9);editor.selection={anchor:caret,active:caret,start:caret,end:caret};editor.selections=[editor.selection];
    context=setup(false,editor,[doc],undefined,undefined,activateProductionEntry);
    const host=(await import("./multiDocumentHost")).activeVscodeMultiDocumentHost()!;
    const capture=async(text:string)=>{
      const state=await waitForRegisteredSourceDiagnostics(host,doc,text);
      expect(state.owner==="multi-document"?state.snapshot.diagnostics:state).toEqual([]);
      const compiled=(await host.languageSemanticSnapshotFor(native))!.compiled;
      if(!isLastGoodDslDocument(compiled))throw Error("Missing graph");
      const index=compiled.statements.findIndex(row=>row.kind==="transformation"),providerIndex=compiled.statements.findIndex(row=>row.name==="Mark");
      const recipe=compiled.sourceTransformationSpelling?.recipesByStatementIndex.get(index);
      expect(recipe?.targets).toEqual([expect.objectContaining({ownerId:compiled.statementMap!.statementIdByStatementIndex!.get(providerIndex),occurrenceIndex:"1",stagePath:[]})]);
      const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
      expect(prepared.rustEligible).toBe(true);
      const result=await evaluatePreparedRust(prepared,rust.evaluateInput);expect(result.errors).toEqual([]);
      const point=(name:string)=>result.computedGeometry.get(compiled.document.elements.find(row=>row.name===name)!.id);
      return {compiled,result,point,providerIndex};
    };
    const original=await capture(source),allowed=mode!=="unknown-provider"&&mode!=="inactive";
    expect(original.point("Read")).toMatchObject(mode==="inactive"?{x:11,y:10}:{x:1,y:0});
    const choices=[`::${token}`,token];
    mocks.writeReferenceClipboard.mockClear();mocks.showQuickPick.mockClear();
    mocks.showQuickPick.mockImplementation(async(items:readonly {text?:string}[])=>{
      expect(items.flatMap(item=>item.text?[item.text]:[])).toEqual(choices);
      return items.find(item=>item.text===choices[0]);
    });
    await commandHandlerFor("nuinuiCAD.copySourceGeometryReference")!();
    expect(mocks.showQuickPick).toHaveBeenCalledTimes(allowed?1:0);
    expect(mocks.writeReferenceClipboard.mock.calls).toEqual(allowed?[[choices[0]]]:[]);
    expect(doc.getText()).toBe(source);expect(await readFile(path,"utf8")).toBe(source);
    expect(editor.edit).not.toHaveBeenCalled();expect(mocks.createWebviewPanel).not.toHaveBeenCalled();expect(mocks.createCustomEditorPanel).not.toHaveBeenCalled();
    if(allowed){
      const copied=mocks.writeReferenceClipboard.mock.calls[0]![0];
      const patched=source+"\npoint Copied=offset(from: "+copied+"#end,dx:1,dy:0)";
      doc.setSourceText(patched);doc.version++;emitDocumentChange(doc,1);
      const next=await capture(patched);
      expect(next.point("Copied")).toMatchObject({x:1,y:0});
      const copiedIndex=next.compiled.statements.findIndex(row=>row.name==="Copied"),copiedId=next.compiled.statementMap!.statementIdByStatementIndex!.get(copiedIndex)!;
      const analysis=next.compiled.moduleSemanticAnalysis??next.compiled.sourceSemanticAnalysis!;
      expect(analysis.rootGeometryReferencesByStatementId.get(copiedId)?.find(site=>site.reference.source===copied+"#end")?.reference.target)
        .toMatchObject({kind:"forGroupOccurrence",statementIndex:next.providerIndex,statementId:next.compiled.statementMap!.statementIdByStatementIndex!.get(next.providerIndex),index:{ast:{kind:"numberLiteral",value:1}},pointKey:"end"});
      expect(await readFile(path,"utf8")).toBe(source);
    }
  }finally{
    for(const subscription of context?.subscriptions??[])subscription.dispose();
    await rust.dispose();await rm(folder,{recursive:true,force:true});
  }
}));

it("#2682 R1 registered labels, geometry-array members and symbolic parameter endpoint", async () => {
  const folder = await mkdtemp(join(realpathSync(tmpdir()), "nui-2682-r1-"));
  const path = join(folder, "source.nui");
  const source = [
    "nui 1", "point A = coordinate(x:0,y:0)", "point B = coordinate(x:20,y:0)",
    "line L = segment(start:A,end:B)", "line N = segment(start:(0,5),end:(30,5))",
    "const Measure: number = pathDistance(path:L,point1:A,point2:B)",
    "const Nested: number = 2 + pathDistance(path: L,point1: A,point2: B)",
    "const Inside: number = abs(pathDistance(path:  L,point1:  A,point2:  B))",
    "const Origin: point = onLine(from:L#end,distance:5)",
    "line Outline = polyline(points:[A, B],closed:false)",
    "line Mixed = polyline(points:[A, (20,0)],closed:false)",
    "module PointList(Points: point[]) {", "point Dummy = coordinate(x:1,y:2)", "}",
    "module M(Edge: line, Edges: line[]) {", "namespace G1 {", "namespace G2 {", "namespace G3 {",
    "line L = segment(start:(5,10),end:(10,10))",
    "point C = onLine(from:Edge#end,distance:5)", "}", "}", "}", "}",
    "example {", "instance Single = M(Edge:L,Edges: [L])", "instance Multiple = M(Edge:N,Edges: [L, N])",
    "instance Mixed = PointList(Points: [A,  (20,0)])", "}"
  ].join("\n");
  let context: ReturnType<typeof setup> | undefined;
  try {
    await writeFile(path, source);
    const doc = documentFor(path, `file://${path}`, source);
    doc.languageId = "nui";
    const editor = editorFor(doc);
    const select = (token: string, delta: number) => {
      const offset = source.indexOf(token);
      expect(offset).toBeGreaterThanOrEqual(0);
      const at = doc.positionAt(offset + delta);
      editor.selection = { anchor: at, active: at, start: at, end: at };
      editor.selections = [editor.selection];
    };
    context = setup(false, editor, [doc], undefined, undefined, activateProductionEntry);
    const host = (await import("./multiDocumentHost")).activeVscodeMultiDocumentHost()!;
    await vi.waitFor(() => expect(host.diagnosticsStateFor(doc as unknown as vscode.TextDocument))
      .toMatchObject({ status: "current", documentVersion: doc.version }));
    const copy = commandHandlerFor("nuinuiCAD.copySourceGeometryReference")!;
    for (const [token, delta, text] of [
      ["path:L", 0, "::L"], ["path:L", 5, "::L"], ["point1:A", 0, "::A"], ["point2:B", 0, "::B"],
      ["path: L", 0, "::L"], ["path: L", 6, "::L"], ["point1: A", 0, "::A"],
      ["path:  L", 0, "::L"], ["point1:  A", 0, "::A"],
      ["[A, (20,0)]", 1, "::A"], ["[A,  (20,0)]", 1, "::A"],
      ["from:L#end", 0, "::L#end"], ["from:L#end", 5, "::L#end"],
      ["[A, B]", 1, "::A"], ["[A, B]", 4, "::B"],
      ["Edges: [L]", 0, "::L"], ["Edges: [L]", 8, "::L"],
      ["[L, N]", 1, "::L"], ["[L, N]", 4, "::N"],
      ["from:Edge#end", 0, "Edge#end"], ["from:Edge#end", 5, "Edge#end"]
    ] as const) {
      mocks.showQuickPick.mockClear();
      mocks.writeReferenceClipboard.mockClear();
      select(token, delta);
      mocks.showQuickPick.mockImplementation(async (items: readonly { text?: string }[]) => items.find(item => item.text === text));
      await copy();
      expect.soft(mocks.showQuickPick, `${token}:${delta}`).toHaveBeenCalledExactlyOnceWith(
        expect.any(Array), expect.objectContaining({ ignoreFocusOut: true })
      );
      expect.soft(mocks.writeReferenceClipboard, `${token}:${delta}`).toHaveBeenCalledExactlyOnceWith(text);
      if (text === "Edge#end") {
        const items = mocks.showQuickPick.mock.calls[0]?.[0] as readonly { text?: string }[] | undefined;
        expect.soft(items?.flatMap(item => item.text ? [item.text] : [])).toEqual(["Edge#end", "Edge"]);
      }
    }
    for (const [token, delta] of [["points:[A, B]", 0], ["Edges: [L, N]", 0], ["distance:5", 0], ["points:[A, (20,0)]", 0],
      ["[A, (20,0)]", 5], ["Points: [A,  (20,0)]", 0], ["[A,  (20,0)]", 6]] as const) {
      mocks.showQuickPick.mockClear();
      mocks.writeReferenceClipboard.mockClear();
      select(token, delta);
      await copy();
      expect(mocks.showQuickPick).not.toHaveBeenCalled();
      expect(mocks.writeReferenceClipboard).not.toHaveBeenCalled();
    }
    expect(editor.edit).not.toHaveBeenCalled();
    expect(mocks.createWebviewPanel).not.toHaveBeenCalled();expect(mocks.createCustomEditorPanel).not.toHaveBeenCalled();
  } finally {
    for (const subscription of context?.subscriptions ?? []) subscription.dispose();
    await rm(folder, { recursive: true, force: true });
  }
});

describe("#2728 registered F2 for a saved Module Group", () => {
  const savedSource = [
    "nui 1",
    "export module Guide() {",
    "  point Fixed = coordinate(x: 80, y: 60)",
    "  export { Anchor: Fixed }",
    "}", ""
  ].join("\n");
  const otherOwner = [
    "module OtherOwner() {",
    "  namespace draft {", "    point Own = coordinate(x: 4, y: 7)", "  }",
    "  point UsesOwn = offset(from: draft::Own, dx: 1, dy: 2)", "}", ""
  ].join("\n");
  const synthetic = (mode: string) => [
    "nui 1", 'import "./guide.nui" as lib',
    "module Panel() {",
    "  layer placed", "  layer draft",
    "  instance guide in draft = lib::Guide()",
    ...(mode.startsWith("Group collision") ? ["  namespace Taken {", "    point Other = coordinate(x: 2, y: 3)", "  }"] : []),
    ...(mode === "Group collision ambiguous" ? ["  namespace Taken {", "  }"] : []),
    ...(mode === "geometry collision" ? ["  point Taken = coordinate(x: 2, y: 3)"] : []),
    "  namespace draft {",
    "    point A = coordinate(x: 0, y: 0)",
    "    point B = coordinate(x: 30, y: 0)",
    "    point K = coordinate(x: 15, y: 7)",
    "    point Q = coordinate(x: 30, y: 12)",
    "    line Axis = segment(start: A, end: B)",
    "    line Side = segment(start: B, end: Q)",
    "    curve Outline = bezier(start: A, end: B, startAngle: 20, startLength: 5, endAngle: -20, endLength: 5,",
    "      intermediates: [knot(point: K, angle: 0, incoming: 4, outgoing: 4)])",
    "  }",
    "  group DraftShapes = draft::*",
    "  apply DraftShapes(layer: placed)",
    "  // Keep the literal spelling draft::Axis",
    '  text Legend = label(text: "draft::Axis", anchor: (3, 4), size: 2)',
    "  const Heading: number = draft::Axis#startAngleDeg",
    "  transformCopy Shift(",
    "    startPoint: draft::A, endPoint: (3, 4), angleDeg: Heading,",
    "    parts: [ShiftedAxis: draft::Axis, ShiftedSide: draft::Side, ShiftedOutline: draft::Outline,",
    "      ShiftedB: draft::B, ShiftedK: draft::K, ShiftedQ: draft::Q],",
    "  )",
    ...(mode === "bare Group reference" ? ["  line Mirror = mirrorCopy(axis1: draft::A, axis2: draft::B, baseLines: [draft::Axis,draft::Side,draft::Outline])"] : []),
    ...(mode === "lexical capture" ? [
      "  namespace Neighborhood {", "    namespace Taken {",
      "      line Axis = segment(start: (10, 10), end: (20, 10))", "    }",
      "    line Read = from(source: draft::Axis)", "  }"
    ] : []),
    "}",
    "example {", "  instance view = Panel()", "}",
    ""
  ].join("\n");

  it.each([
    { name: "placed", mode: "select Layer spelling" },
    { name: "draft_repro", mode: "select unused spelling" },
    { name: "draft_repro", mode: "other owner" },
    { name: "Taken", mode: "Group collision" },
    { name: "Taken", mode: "Group collision dismiss" },
    { name: "Taken", mode: "Group collision stale Source" },
    { name: "Taken", mode: "Group collision stale dependency" },
    { name: "Taken", mode: "Group collision closed" },
    { name: "Taken", mode: "Group collision replaced" },
    { name: "Taken", mode: "Group collision superseded" },
    { name: "Taken", mode: "Group collision newer input" },
    { name: "Taken", mode: "Group collision ambiguous" },
    { name: "Taken", mode: "geometry collision" },
    { name: "Taken", mode: "lexical capture" },
    { name: "draft_repro", mode: "bare Group reference" },
    { name: "draft_repro", mode: "stale Source" },
    { name: "draft_repro", mode: "stale dependency" }
  ])("$mode", async ({ name, mode }) => {
    const folder = await mkdtemp(join(realpathSync(tmpdir()), "nui-2728-"));
    const path = join(folder, "panel.nui");
    const dependency = join(folder, "guide.nui");
    const panel = synthetic(mode);
    const source = panel + (mode === "other owner" ? otherOwner : "");
    let context: ReturnType<typeof setup> | undefined;
    let restoreRead: (() => void) | undefined;
    try {
      await writeFile(path, source);
      await writeFile(dependency, savedSource);
      const doc = documentFor(path, `file://${path}`, source);
      doc.languageId = "nui";
      const getSource = doc.getText;
      doc.getText = (range?: vscode.Range) => range
        ? getSource().slice(doc.offsetAt(range.start), doc.offsetAt(range.end)) : getSource();
      const native = doc as unknown as vscode.TextDocument;
      const editor = editorFor(doc);
      context = setup(false, editor, [doc], undefined, undefined, activateProductionEntry);
      mocks.displayLanguage = "ja";
      const host = (await import("./multiDocumentHost")).activeVscodeMultiDocumentHost()!;
      const ready=async(expected:string)=>{
        const version=doc.version;
        const state=await waitForRegisteredSourceDiagnostics(host,doc,expected);
        if(state.owner!=="multi-document")throw Error("Expected exact saved graph authority");
        expect(state.snapshot.graph.valid).toBe(true);
        expect(state.snapshot.graph.dependencyFingerprints.size).toBe(1);
        expect(state.snapshot.diagnostics).toEqual([]);
        const compiled=(await host.languageSemanticSnapshotFor(native))?.compiled;
        if(!compiled||!isLastGoodDslDocument(compiled)||compiled.spans.sourceMap.source!==expected||doc.version!==version)
          throw Error("Expected current executable Source");
        return compiled;
      };
      const provider = mocks.renameRegistrations[0]!.provider as vscode.RenameProvider;
      const declaration = source.indexOf("namespace draft") + "namespace ".length;
      const numericPrefix = source.indexOf("draft::Axis#startAngleDeg");
      const caretFrom = mode === "other owner" ? numericPrefix : declaration;
      const delta = name === "placed" ? 0 : mode === "other owner" ? 5 : 1;
      const position = doc.positionAt(caretFrom + delta) as unknown as vscode.Position;
      const token = undefined as never;
      if (mode === "Group collision ambiguous") {
        await vi.waitFor(() => expect(host.diagnosticsStateFor(native)).toMatchObject({
          status: "current", owner: "multi-document", snapshot: {
            diagnostics: expect.arrayContaining([expect.objectContaining({ code: "source-namespace-collision" })])
          }
        }));
        await expect(Promise.resolve().then(() => provider.provideRenameEdits(native, position, name, token))).rejects.toThrow();
        expect(mocks.showErrorMessage).not.toHaveBeenCalled();
        expect(editor.revealRange).not.toHaveBeenCalled();
        expect(mocks.applyEdit).not.toHaveBeenCalled();
        expect(doc.getText()).toBe(source);
        return;
      }
      const original = await ready(source);
      await expect(Promise.resolve(provider.prepareRename!(native, position, token))).resolves.toMatchObject({
        placeholder: "draft", range: { start: doc.positionAt(caretFrom), end: doc.positionAt(caretFrom + "draft".length) }
      });

      const publish = (text: string, reason?: number, changes?: readonly unknown[]) => {
        doc.setSourceText(text);
        doc.version++;
        doc.isDirty = true;
        emitDocumentChange(doc, reason, changes);
      };

      if (mode.startsWith("Group collision")) {
        let choose!: (action: string | undefined) => void;
        mocks.showErrorMessage.mockImplementationOnce(() => new Promise<string | undefined>(resolve => { choose = resolve; }));
        await expect(Promise.resolve(provider.provideRenameEdits(native, position, name, token))).rejects.toThrow("すでに存在します");
        const action = "衝突した宣言へ移動";
        await vi.waitFor(() => expect(mocks.showErrorMessage).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("すでに存在します"), action));
        expect(editor.revealRange).not.toHaveBeenCalled();
        expect(mocks.showTextDocument).not.toHaveBeenCalled();
        expect(mocks.applyEdit).not.toHaveBeenCalled();
        expect(doc.getText()).toBe(source);
        if (mode.endsWith("stale Source")) publish(source + "// new Source\n");
        let recheckedDependency: Promise<void> | undefined;
        if (mode.endsWith("stale dependency")) {
          await writeFile(dependency, savedSource + "// new dependency\n");
          const read = vscode.workspace.fs.readFile.bind(vscode.workspace.fs);
          recheckedDependency = new Promise<void>(resolve => {
            const spy = trackMock(vi.spyOn(vscode.workspace.fs, "readFile")).mockImplementation(async uri => {
              const bytes = await read(uri);
              if (uri.fsPath === dependency) resolve();
              return bytes;
            });
            restoreRead = () => spy.mockRestore();
          });
        }
        if (mode.endsWith("closed") || mode.endsWith("replaced")) {
          mocks.textDocuments = [];
          mocks.visibleTextEditors = [];
          emitDocumentClose(doc);
          if (mode.endsWith("replaced")) {
            const reopened = documentFor(path, native.uri.toString(), source);
            reopened.languageId = "nui";
            mocks.textDocuments = [reopened];
            mocks.visibleTextEditors = [editorFor(reopened)];
          }
        }
        if (mode.endsWith("superseded")) {
          await expect(Promise.resolve(provider.provideRenameEdits(native, position, "placed", token))).resolves.toBeInstanceOf(vscode.WorkspaceEdit);
        }
        if (mode.endsWith("newer input")) {
          await expect(Promise.resolve(provider.prepareRename!(native, position, token))).resolves.toMatchObject({ placeholder: "draft" });
        }
        choose(mode.endsWith("dismiss") ? undefined : action);
        if (mode === "Group collision") {
          const start = source.indexOf("namespace Taken") + "namespace ".length;
          const from = doc.positionAt(start) as unknown as vscode.Position;
          const to = doc.positionAt(start + name.length) as unknown as vscode.Position;
          await vi.waitFor(() => expect(editor.revealRange).toHaveBeenCalledExactlyOnceWith(
            new vscode.Range(from, to), vscode.TextEditorRevealType.InCenterIfOutsideViewport
          ));
          expect(editor.selection).toEqual(new vscode.Selection(from, to));
        } else {
          if (recheckedDependency) await recheckedDependency;
          await new Promise<void>(resolve => setImmediate(resolve));
          expect(editor.revealRange).not.toHaveBeenCalled();
          for (const visible of mocks.visibleTextEditors) expect(visible.revealRange).not.toHaveBeenCalled();
        }
        expect(mocks.showTextDocument).not.toHaveBeenCalled();
        expect(mocks.applyEdit).not.toHaveBeenCalled();
        expect(doc.getText()).toBe(mode.endsWith("stale Source") ? source + "// new Source\n" : source);
        return;
      }
      if (mode === "geometry collision") {
        await expect(Promise.resolve(provider.provideRenameEdits(native, position, name, token)))
          .rejects.toThrow("すでに存在します");
        expect(mocks.showErrorMessage).not.toHaveBeenCalled();
        expect(doc.getText()).toBe(source);
        expect(mocks.applyEdit).not.toHaveBeenCalled();
        return;
      }
      if (mode.startsWith("stale ")) {
        const read = vscode.workspace.fs.readFile.bind(vscode.workspace.fs);
        const newer = source + "\n// Changed during Rename\n";
        let interrupted = false;
        const spy = trackMock(vi.spyOn(vscode.workspace.fs, "readFile")).mockImplementation(async uri => {
          if (!interrupted && uri.fsPath === dependency) {
            interrupted = true;
            if (mode === "stale dependency") await writeFile(dependency, savedSource + "\n// Saved change\n");
            else publish(newer);
          }
          return read(uri);
        });
        restoreRead = () => spy.mockRestore();
        await expect(Promise.resolve(provider.provideRenameEdits(native, position, name, token))).rejects.toThrow();
        expect(interrupted).toBe(true);
        expect(doc.getText()).toBe(mode === "stale Source" ? newer : source);
        expect(mocks.applyEdit).not.toHaveBeenCalled();
        return;
      }

      const edit = await provider.provideRenameEdits(native, position, name, token) as unknown as {
        replacements: Array<{ uri: vscode.Uri; range: vscode.Range; replacement: string }>;
      };
      expect(edit).toBeInstanceOf(vscode.WorkspaceEdit);
      expect(mocks.showErrorMessage).not.toHaveBeenCalled();
      const ranges = edit.replacements.map(item => {
        expect(item.uri.toString()).toBe(native.uri.toString());
        return { from: doc.offsetAt(item.range.start), to: doc.offsetAt(item.range.end), text: item.replacement, range: item.range };
      }).sort((a, b) => a.from - b.from);
      // Enumerate the authored shapes independently of the semantic index.
      const prefixes = ["Heading: number = ", "startPoint: ", "ShiftedAxis: ", "ShiftedSide: ",
        "ShiftedOutline: ", "ShiftedB: ", "ShiftedK: ", "ShiftedQ: "];
      const expectedOffsets = [declaration, panel.indexOf("draft::*"), ...prefixes.map(prefix => panel.indexOf(prefix + "draft::") + prefix.length)];
      if(mode==="bare Group reference"){
        const mirror=panel.indexOf("line Mirror =");
        for(const match of panel.slice(mirror).matchAll(/draft::/g))expectedOffsets.push(mirror+match.index);
      }
      const capturedReader=mode==="lexical capture"?panel.indexOf("source: draft::Axis")+"source: ".length:-1;
      if(capturedReader>=0)expectedOffsets.push(capturedReader);
      const replacementFor=(from:number)=>from===capturedReader?"::"+name:name;
      expect(ranges.map(({ from, to, text }) => [from, to, text]))
        .toEqual(expectedOffsets.map(from => [from, from + "draft".length, replacementFor(from)]));

      const client = createRustStdioParityClient(process.cwd(), {
        prebuiltBinaryPath: inject("rustStdioParityBinaryPath" as never) as unknown as string
      });
      try {
        const observe = async (compiled: LastGoodDslDocument) => {
          const prepared = prepareRustEvaluation(compiled.document.elements, buildEvaluationOptions({
            compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex
          }));
          expect(prepared.rustEligible).toBe(true);
          const result = await evaluatePreparedRust(prepared, client.evaluateInput);
          expect(result.errors).toEqual([]);
          const geometry = [...result.computedGeometry.entries()].sort(([a], [b]) => a.localeCompare(b));
          const shifted = geometry.find(([, shape]) => shape.name === "ShiftedAxis")?.[1];
          expect(shifted).toMatchObject({ kind: "offsetLine", start: { x: 3, y: 4 }, end: { x: 33, y: 4 } });
          if(mode==="lexical capture")expect(geometry.find(([,shape])=>shape.name==="Read")?.[1]).toMatchObject({
            start:{x:0,y:0},end:{x:30,y:0}
          });
          return {
            geometry,
            layerVisibility: [...compiled.document.sourceLayerVisibilityValues ?? []],
            layerSettings: compiled.document.sourceNamedLayerVisibilitySettings
          };
        };
        const before = await observe(original);
        // Bézier knot input bookkeeping is transient across revisions.
        // Geometry IDs, values and Layer configuration still compare exactly.
        const normalize = (value: unknown) => JSON.parse(JSON.stringify(value, (key, data) =>
          key === "slotId" || key === "intermediateSlotIds" ? undefined : data));
        const undo: string[] = [];
        mocks.applyEdit.mockImplementationOnce(async workspaceEdit => {
          expect(workspaceEdit).toBe(edit);
          undo.push(doc.getText());
          const next = ranges.reduceRight((value, range) =>
            value.slice(0, range.from) + range.text + value.slice(range.to), doc.getText());
          publish(next, undefined, ranges.map(range => ({
            range: range.range, rangeOffset: range.from, rangeLength: range.to - range.from, text: range.text
          })));
          return true;
        });
        await expect(vscode.workspace.applyEdit(edit as unknown as vscode.WorkspaceEdit)).resolves.toBe(true);
        const next = expectedOffsets.reduceRight((text, offset) =>
          text.slice(0, offset) + replacementFor(offset) + text.slice(offset + "draft".length), source);
        expect(doc.getText()).toBe(next);
        expect(mocks.applyEdit).toHaveBeenCalledTimes(1);
        expect(undo).toHaveLength(1);
        if (mode === "other owner") expect(next.endsWith(otherOwner)).toBe(true);
        expect(normalize(await observe(await ready(next)))).toEqual(normalize(before));

        mocks.executeCommand.mockImplementationOnce(async command => {
          expect(command).toBe("undo");
          const previous = undo.pop();
          if (previous === undefined) throw Error("Expected one rename transaction");
          publish(previous, 1);
        });
        await vscode.commands.executeCommand("undo");
        expect(undo).toHaveLength(0);
        expect(doc.getText()).toBe(source);
        // Compare all IDs on Undo. Restoring the same saved-graph Source
        // also restores the bookkeeping IDs excluded from the rename compare.
        const restored = await observe(await ready(source));
        expect(restored).toEqual(before);
        if (name === "placed") {
          expect(JSON.stringify(restored)).toMatch(/"slotId":"[^"]+"/);
        }
        expect(await readFile(path, "utf8")).toBe(source);
        expect(await readFile(dependency, "utf8")).toBe(savedSource);
      } finally {
        await client.dispose();
      }
    } finally {
      restoreRead?.();
      for (const subscription of context?.subscriptions ?? []) subscription.dispose();
      await rm(folder, { recursive: true, force: true });
    }
  });
});

describe("#2730 registered Source Value Step for authored offset sides", () => {
  const lib = "nui 1\nexport module Fixture() {\n line Rail = segment(start: (0,0),end:(20,0))\n export { Out: Rail }\n}\n";
  type StepCase = {
    saved: boolean;
    scope: "module" | "group" | "nestedGroup" | "depthThree" | "file" | "example";
    direction: -1 | 1;
    mode: string;
    startSide?: "@left" | "@right";
  };
  const cases: StepCase[] = [
    ...[false, true].flatMap(saved => (["module", "group", "nestedGroup"] as const).flatMap(scope =>
      ([-1, 1] as const).flatMap(direction => (["@left", "@right"] as const).map(startSide =>
        ({ saved, scope, direction, mode: "choice", startSide }))))),
    ...(["group", "nestedGroup"] as const).flatMap(scope =>
      ["partial", "comment", "nonliteral", "stale saved", "stale selection", "stale Source"].map(mode =>
        ({ saved: true, scope, direction: 1, mode }) as const)),
    { saved: false, scope: "depthThree", direction: 1, mode: "choice" },
    { saved: true, scope: "nestedGroup", direction: 1, mode: "dynamic scope" },
    { saved: true, scope: "nestedGroup", direction: 1, mode: "other choice" },
    ...(["file", "example"] as const).map(scope =>
      ({ saved: false, scope, direction: 1, mode: "choice" }) as const),
    ...(["group", "nestedGroup"] as const).flatMap(scope =>
      ["boolean", "numeric"].map(mode => ({ saved: true, scope, direction: 1, mode }) as const)),
  ];
  it.each(cases)("$scope $saved $direction $mode $startSide", async ({ saved, scope, direction, mode, startSide }) => {
    const inModule = scope !== "file" && scope !== "example";
    const groupDepth = scope === "depthThree" ? 3 : scope === "nestedGroup" ? 2 : scope === "group" ? 1 : 0;
    const old = startSide ?? (direction === 1 ? "@right" : "@left");
    const value = mode === "nonliteral" ? "Side" : old;
    const expression = `line Target = offset(sources: [${saved ? "In.Out" : "Base"}], distance: 3(step:1), side: ${value}) // @right`;
    const other = ["module Other() {", "line O = segment(start:(99,0),end:(119,0))", "line Target = offset(sources:[O],distance:4,side:@right)", "}"];
    const rows = [
      "nui 1", ...(saved ? ['import "./lib.nui" as lib'] : []),
      ...(inModule ? ["module Panel() {"] : scope === "example" ? ["example {"] : []),
      ...(mode === "nonliteral" ? ["const Side: choice(right, left) = @right"] : []),
      ...(saved ? ["instance In = lib::Fixture()"] : ["line Base = segment(start:(0,0),end:(20,0))"]),
      ...(mode === "dynamic scope" ? ["if (true) {"] : []),
      ...Array.from({ length: groupDepth }, (_, index) => `namespace G${index} {`),
      expression,
      ...(mode === "boolean" ? ["line ClosedShape = polyline(points:[(0,0),(1,0),(1,1)],closed: true)"] : []),
      ...(mode === "other choice" ? ["arc Guide = arc(center:(0,0),radius:3,start:0,end:90,direction:@clockwise)"] : []),
      ...Array.from({ length: groupDepth }, () => "}"),
      ...(mode === "dynamic scope" ? ["}"] : []),
      ...(inModule ? ["}", ...other, "example {", "instance PanelDemo = Panel()", "instance OtherDemo = Other()", "}"] : scope === "example" ? ["}"] : []),
      ""
    ];
    const source = rows.join("\n");
    const field = mode === "boolean" ? "closed: true" : mode === "numeric" ? "distance: 3" :
      mode === "other choice" ? "direction:@clockwise" : `side: ${value}`;
    const token = mode === "boolean" ? "true" : mode === "numeric" ? "3" : mode === "other choice" ? "@clockwise" : value;
    const from = source.indexOf(field) + field.length - token.length;
    const start = mode === "comment" ? source.indexOf("// @right") + 4 : from;
    const end = mode === "partial" ? from + 2 : mode === "choice" && direction === -1 ? from + token.length : start;
    const directory = realpathSync(await mkdtemp(join(tmpdir(), "nui-2730-")));
    const path = join(directory, "root.nui"), dep = join(directory, "lib.nui");
    const registry = createOpenDocumentAnalysisRegistry({ stagedRootScalarReferenceRoles: true });
    const host = createVscodeModuleMultiDocumentHost(registry, true);
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: inject("rustStdioParityBinaryPath" as never) as unknown as string });
    try {
      await writeFile(path, source);
      if (saved) await writeFile(dep, lib);
      const doc = documentFor(path, `file://${path}`, source);
      doc.languageId = "nui";
      const native = doc as unknown as vscode.TextDocument;
      const editor = editorFor(doc);
      const anchor = doc.positionAt(start), active = doc.positionAt(end);
      Object.assign(editor.selection, { start: anchor, end: active, anchor, active, isEmpty: start === end });
      editor.selections = [editor.selection];
      const edits: Array<{ from: number; to: number; text: string }> = [];
      let undoSource: string | undefined;
      const publish = (text: string, reason?: number) => {
        doc.setSourceText(text);
        doc.version++;
        doc.isDirty = true;
        emitDocumentChange(doc, reason);
      };
      editor.edit.mockImplementation(async (callback, options) => {
        expect(options).toEqual({undoStopBefore: true, undoStopAfter: true});
        callback({ replace: (range: vscode.Range, text: string) => {
          const from = doc.offsetAt(range.start), to = doc.offsetAt(range.end);
          edits.push({ from, to, text });
          undoSource = doc.getText();
          publish(undoSource.slice(0, from) + text + undoSource.slice(to));
        } });
        return true;
      });
      setup(false, editor, [doc], undefined, () => { registry.start(); host.start(); },
        (context, focus) => { context.subscriptions.push(registry); activate(context, focus, registry); });
      const getCompiled = async (expected: string) => vi.waitFor(async () => {
        const state = host.diagnosticsStateFor(native);
        expect(state.status).toBe("current");
        const art = (await host.languageSemanticSnapshotFor(native))?.compiled;
        expect(art?.spans.sourceMap.source).toBe(expected);
        expect(art?.diagnostics.filter(item => item.severity === "error")).toEqual([]);
        if (!art || !isLastGoodDslDocument(art)) throw Error("missing compiled doc");
        return art;
      });
      const original = await getCompiled(source);
      if (saved) expect(original.moduleRuntimeContext?.graph.dependencyFingerprints.size).toBe(1);
      const observe = async (art: LastGoodDslDocument) => {
        const prepared = prepareRustEvaluation(art.document.elements, buildEvaluationOptions({
          compiledDocument: art,
          evaluationLimitIndex: art.document.evaluationLimitIndex,
        }));
        expect(prepared.rustEligible).toBe(true);
        const evaluated = await evaluatePreparedRust(prepared, rust.evaluateInput);
        expect(evaluated.errors).toEqual([]);
        const lines = [...evaluated.computedGeometry.entries()].filter(([, value]) => value.name === "Target");
        expect(lines).toHaveLength(inModule ? 2 : 1);
        if (inModule) expect(lines.some(([, value]) => value.kind === "offsetLine" && value.start?.x === 99 && value.start.y === -4)).toBe(true);
        const target = lines.find(([, value]) => value.kind === "offsetLine" && value.start?.x === 0);
        if (!target) throw new Error("Missing intended offset after evaluation");
        return target;
      };
      const before = mode === "choice" ? await observe(original) : undefined;
      let intercepted = false;
      if (mode.startsWith("stale ")) {
        const current = host.isSavedGraphSnapshotCurrent.bind(host);
        trackMock(vi.spyOn(host, "isSavedGraphSnapshotCurrent")).mockImplementationOnce(async (...args) => {
          intercepted = true;
          if (mode === "stale saved") await writeFile(dep, lib.replace("20,0", "21,0"));
          else if (mode === "stale Source") publish(source + "// different Source\n");
          else {
            const moved = doc.positionAt(0);
            editor.selection = { ...editor.selection, start: moved, end: moved, anchor: moved, active: moved };
            editor.selections = [editor.selection];
          }
          return current(...args);
        });
      }
      const cmd = commandHandlerFor(direction === 1 ? "nuinuiCAD.stepSourceValueForward" : "nuinuiCAD.stepSourceValueBackward.keybinding");
      if (!cmd) throw new Error("Missing registered Source Value Step");
      await cmd();
      expect(mocks.executeCommand.mock.calls.filter(([c]) => String(c).startsWith("editor.action.inPlaceReplace"))).toEqual([]);
      const positive = mode === "choice" || mode === "boolean" || mode === "numeric";
      if (!positive) {
        if (mode.startsWith("stale ")) expect(intercepted).toBe(true);
        expect(edits).toEqual([]);
        expect(doc.getText()).toBe(mode === "stale Source" && intercepted ? source + "// different Source\n" : source);
      } else {
        const next = mode === "boolean" ? "false" : mode === "numeric" ? "4" : old === "@right" ? "@left" : "@right";
        expect(edits).toEqual([{ from, to: from + token.length, text: next }]);
        const rewritten = source.slice(0, from) + next + source.slice(from + token.length);
        expect(doc.getText()).toBe(rewritten);
        expect([doc.offsetAt(editor.selection.start),doc.offsetAt(editor.selection.end)]).toEqual([from, from + next.length]);
        if (before) {
          const after = await observe(await getCompiled(rewritten));
          expect(after[0]).toBe(before[0]);
          const expectedY = old === "@right" ? -3 : 3;
          expect(before[1]).toMatchObject({ kind: "offsetLine", start: { x: 0, y: expectedY }, end: { x: 20, y: expectedY } });
          expect(after[1]).toMatchObject({ kind: "offsetLine", start: { x: 0, y: -expectedY }, end: { x: 20, y: -expectedY } });
        }
        mocks.executeCommand.mockImplementationOnce(async name => {
          expect(name).toBe("undo");
          expect(undoSource).toBe(source);
          publish(undoSource!, 1);
          undoSource = undefined;
        });
        await vscode.commands.executeCommand("undo");
        expect(doc.getText()).toBe(source);
        if (before) expect(await observe(await getCompiled(source))).toEqual(before);
      }
      expect(await readFile(path, "utf8")).toBe(source);
    } finally {
      host.dispose();
      registry.dispose();
      await rust.dispose();
      await rm(directory, { recursive: true, force: true });
    }
  });
});

describe("#2759 registered Source Value Step for materialized declaration booleans", () => {
  const lib = "nui 1\nexport module Fixture() {\n line Rail = segment(start: (2,1),end:(20,1))\n export { Out: Rail }\n}\n";
  const cases = [
    ...(["file","example","module","group"] as const).flatMap(scope => [false,true].flatMap(saved =>
      (["mirrorX","enabled","visible","extract.enabled","extract.visible"] as const).flatMap(variant =>
        ([1,-1] as const).map(direction => ({scope,saved,variant,direction,mode:"positive"}))))),
    ...[false,true].flatMap(saved => ([1,-1] as const).map(direction =>
      ({scope:"group",saved,variant:"mirrorX",direction,mode:"opposite-interior"} as const))),
    ...[
      "reference", "expression", "partial", "comment", "duplicate", "invalid sibling",
      "stale saved", "stale selection", "stale Source", "illegal extract mirrorX", "deeper", "numeric"
    ].map(mode =>
      ({scope:"group",saved:true,variant:"mirrorX",direction:1,mode} as const))
  ];
  it.each(cases)("$scope $saved $direction $variant $mode", async ({scope,saved,variant,direction,mode}) => {
    const inModule = scope === "module" || scope === "group";
    const isExtract = variant.startsWith("extract.") || mode === "illegal extract mirrorX";
    const field = mode === "numeric" ? "angleDeg" : variant.split(".").at(-1)!;
    const old = (direction === 1) !== (mode === "opposite-interior") ? "true" : "false";
    const value = mode === "reference" ? "Flag" : mode === "expression" ? "(true)" : mode === "numeric" ? "0" : old;
    const fromGeom = saved ? "In.Out" : "Base";
    const options = isExtract ? `source: ${fromGeom}, parts: [Out: start..end]` :
      `startPoint: (0,0), parts: [Out: ${fromGeom}, More: ${fromGeom}]`;
    const similarlyNamed = inModule ? ["module Other() {", "line Base = segment(start:(99,2),end:(119,2))", "transformCopy Target(startPoint:(0,0), mirrorX: false, parts:[Out:Base])", "}"] : [];
    const rows = [
      "nui 1", ...(saved ? ['import "./lib.nui" as lib'] : []),
      ...(inModule ? ["module Panel() {"] : scope === "example" ? ["example {"] : []),
      ...(mode === "reference" ? ["const Flag: boolean = true"] : []),
      ...(saved ? ["instance In = lib::Fixture()"] : ["line Base = segment(start:(2,1),end:(20,1))"]),
      ...(scope === "group" ? ["namespace Inner {"] : []),
      ...(mode === "deeper" ? ["namespace Deeper {"] : []),
      `${isExtract ? "extract" : "transformCopy"} Target(`,
      `  ${field}: ${value}, // ${old}`,
      ...(mode === "duplicate" ? [`  ${field}: false,`] : mode === "invalid sibling" ? ["  bogus: true,"] : []),
      `  ${options}`,
      ")",
      ...(mode === "deeper" ? ["}"] : []),
      ...(scope === "group" ? ["}"] : []),
      ...(inModule ? ["}", ...similarlyNamed, "example {", "instance PanelDemo = Panel()", "instance OtherDemo = Other()", "}"] : scope === "example" ? ["}"] : []),
      ""
    ];
    const source = rows.join("\n");
    const markedValue = `  ${field}: ${value},`;
    expect(source).toContain(markedValue);
    const from = source.indexOf(markedValue) + markedValue.length - value.length - 1;
    const start = mode === "comment" ? source.indexOf(`// ${old}`) + 3 :
      mode === "expression" || mode === "opposite-interior" ? from + 1 : direction === -1 ? from + value.length : from;
    const end = mode === "partial" ? from + 1 : start;
    const binary: unknown = inject("rustStdioParityBinaryPath" as never);
    if (typeof binary !== "string" || !binary.trim()) {
      throw new Error("Source Value Step requires the provisioned Rust stdio parity executable");
    }
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    let directory: string | undefined;
    let ownedRegistry: ReturnType<typeof createOpenDocumentAnalysisRegistry> | undefined;
    let ownedHost: ReturnType<typeof createVscodeModuleMultiDocumentHost> | undefined;
    try {
      directory = await mkdtemp(join(tmpdir(), "nui-2759-"));
      const canonicalDirectory = realpathSync(directory);
      const path = join(canonicalDirectory, "root.nui");
      const dep = join(canonicalDirectory, "lib.nui");
      const registry = ownedRegistry = createOpenDocumentAnalysisRegistry({ stagedRootScalarReferenceRoles: true });
      const host = ownedHost = createVscodeModuleMultiDocumentHost(registry, true);
      await writeFile(path, source);
      if (saved) await writeFile(dep, lib);
      const doc = documentFor(path, `file://${path}`, source);
      doc.languageId = "nui";
      const native = doc as unknown as vscode.TextDocument;
      const editor = editorFor(doc);
      const anchor = doc.positionAt(start), active = doc.positionAt(end);
      Object.assign(editor.selection, { start: anchor, end: active, anchor, active, isEmpty: start === end });
      editor.selections = [editor.selection];
      const edits: Array<{ from: number; to: number; text: string }> = [];
      let undoSource: string | undefined;
      const publish = (text: string, reason?: number) => {
        doc.setSourceText(text);
        doc.version++;
        doc.isDirty = true;
        emitDocumentChange(doc, reason);
      };
      editor.edit.mockImplementation(async (callback, options) => {
        expect(options).toEqual({undoStopBefore: true, undoStopAfter: true});
        callback({ replace: (range: vscode.Range, text: string) => {
          const from = doc.offsetAt(range.start), to = doc.offsetAt(range.end);
          edits.push({ from, to, text });
          undoSource = doc.getText();
          publish(undoSource.slice(0, from) + text + undoSource.slice(to));
        } });
        return true;
      });
      setup(false, editor, [doc], undefined, () => { registry.start(); host.start(); },
        (context, focus) => { context.subscriptions.push(registry); activate(context, focus, registry); });
      const getCompiled=async(expected:string)=>{
        const version=doc.version;
        const state=await waitForRegisteredSourceDiagnostics(host,doc,expected);
        if(saved&&state.owner!=="multi-document")throw Error("Expected current saved Source graph");
        const current=await host.languageSemanticSnapshotFor(native);
        expect(current).toMatchObject({documentVersion:version,sourceText:expected});
        const art=current?.compiled;
        expect(art?.spans.sourceMap.source).toBe(expected);
        expect(art?.diagnostics.filter(item=>item.severity==="error")).toEqual([]);
        if(!art||!isLastGoodDslDocument(art)||doc.version!==version)throw Error("missing compiled doc");
        return art;
      };

      const retired = field === "enabled" || field === "visible";
      const invalid = retired || ["duplicate","invalid sibling","illegal extract mirrorX"].includes(mode);
      if (retired) {
        await waitForRegisteredSourceDiagnostics(host,doc,source);
        const parsed = parseDslSnapshot({normalizedSource:source,sourceRevision:doc.version},true);
        expect(parsed.diagnostics.some(d=>d.code?.startsWith("retired-activity-")&&d.code.endsWith("-"+field))).toBe(true);
      }
      const first = invalid ? undefined : await getCompiled(source);
      const observe = async (art: LastGoodDslDocument) => {
        const prepared = prepareRustEvaluation(art.document.elements, buildEvaluationOptions({
          compiledDocument: art, evaluationLimitIndex: art.document.evaluationLimitIndex
        }));
        expect(prepared.rustEligible).toBe(true);
        const evaluated = await evaluatePreparedRust(prepared, rust.evaluateInput);
        expect(evaluated.errors).toEqual([]);
        expect(evaluated.geometryValueErrors).toEqual([]);
        return { element: art.document.elements, geometry: [...evaluated.computedGeometry.entries()] };
      };
      const positive = !retired && (mode === "positive" || mode === "opposite-interior" || mode === "deeper");
      const before = positive && first ? await observe(first) : undefined;
      let intercepted = false;
      if (mode.startsWith("stale ")) {
        const current = host.isSavedGraphSnapshotCurrent.bind(host);
        trackMock(vi.spyOn(host, "isSavedGraphSnapshotCurrent")).mockImplementationOnce(async (...args) => {
          intercepted = true;
          if (mode === "stale saved") await writeFile(dep, lib.replace("20,1", "21,1"));
          else if (mode === "stale Source") publish(source + "// different Source\n");
          else {
            const moved = doc.positionAt(0);
            editor.selection = { ...editor.selection, start: moved, end: moved, anchor: moved, active: moved };
            editor.selections = [editor.selection];
          }
          return current(...args);
        });
      }
      const cmd = commandHandlerFor(direction === 1 ? "nuinuiCAD.stepSourceValueForward" : "nuinuiCAD.stepSourceValueBackward.keybinding");
      if (!cmd) throw Error("Expected native registration");
      await cmd();
      expect(mocks.executeCommand.mock.calls.filter(([c]) => String(c).startsWith("editor.action.inPlaceReplace"))).toEqual([]);
      if (!positive) {
        if (mode.startsWith("stale ")) expect(intercepted).toBe(true);
        expect(edits).toEqual([]);
      } else {
        const next = old === "true" ? "false" : "true";
        expect(edits).toEqual([{from,to:from+old.length,text:next}]);
        const rewritten = source.slice(0,from)+next+source.slice(from+old.length);
        expect(doc.getText()).toBe(rewritten);
        expect([doc.offsetAt(editor.selection.start),doc.offsetAt(editor.selection.end)]).toEqual([from,from+next.length]);
        const after = await observe(await getCompiled(rewritten));
        expect(after).not.toEqual(before);
        if (field === "mirrorX") {
          const sign = old === "true" ? -1 : 1;
          const exactOut = (result: typeof after, x: number) => result.geometry.some(([,g]) =>
            g.name === "Out" && g.kind === "offsetLine" && g.start?.x === x && g.start.y === 1);
          expect(exactOut(before!, sign*2)).toBe(true);
          expect(exactOut(after, -sign*2)).toBe(true);
          if (inModule) {
            const untouched = (result: typeof after) => result.geometry.some(([,g]) =>
              g.name === "Out" && g.kind === "offsetLine" && g.start?.x === 99 && g.start.y === 2);
            expect(untouched(before!)).toBe(true);
            expect(untouched(after)).toBe(true);
          }
        }
        mocks.executeCommand.mockImplementationOnce(async name => {
          expect(name).toBe("undo");
          expect(undoSource).toBe(source);
          publish(undoSource!,1);
          undoSource = undefined;
        });
        await vscode.commands.executeCommand("undo");
        expect(doc.getText()).toBe(source);
        expect(await observe(await getCompiled(source))).toEqual(before);
      }
      expect(await readFile(path,"utf8")).toBe(source);
    } finally {
      try {
        await rust.dispose();
      } finally {
        try {
          ownedHost?.dispose();
        } finally {
          try {
            ownedRegistry?.dispose();
          } finally {
            if (directory) await rm(directory, { recursive: true, force: true });
          }
        }
      }
    }
  });
});

it.each((["start", "end"] as const).flatMap(endpoint =>
  [false, true].map(saved => ({ endpoint, saved })))
)("#2735 publishes only current extend point diagnostics (#$endpoint, saved import: $saved)", async ({ endpoint, saved }) => {
  const x = endpoint === "start" ? -3 : 13;
  const dir = realpathSync(await mkdtemp(join(tmpdir(), "nui-2735-")));
  let context: ReturnType<typeof setup> | undefined;
  const path = join(dir, "pattern.nui");
  const source = [
    "nui 1", ...(saved ? ['import "./lib.nui" as lib'] : []),
    "module M() {", "line L = segment(start:(0,0),end:(10,0))",
    `line V = segment(start:(${x},-1),end:(${x},1))`, "namespace G {",
    "point P = intersection(line1:L,line2:V)", `extend L#${endpoint}(to: P)`, "}",
    "export { L }", "}", "example {", "instance I = M()", "instance J = M()", "}", ""
  ].join("\n");
  try {
    if (saved) await writeFile(join(dir, "lib.nui"), "nui 1\n");
    await writeFile(path, source);
    const doc = documentFor(path, `file://${path}`, source);
    doc.languageId = "nui";
    const native = doc as unknown as vscode.TextDocument;
    context = setup(false, editorFor(doc), [doc], undefined, undefined, activateProductionEntry);
    const host = (await import("./multiDocumentHost")).activeVscodeMultiDocumentHost()!;
    const diagnostics = mocks.diagnosticCollections.find(collection => collection.name === "nuinuiCAD")!;
    const settled = async (codes: readonly string[]) => vi.waitFor(() => {
      expect(host.diagnosticsStateFor(native)).toMatchObject({ status: "current", documentVersion: doc.version });
      const published = diagnostics.entries.get(doc.uri.toString()) as readonly vscode.Diagnostic[] | undefined;
      expect(published?.map(item => item.code).sort()).toEqual([...codes, ...(saved && codes.length === 0 ? ["unused-import"] : [])].sort());
    });
    await settled([]);
    const art = (await host.languageSemanticSnapshotFor(native))?.compiled;
    if (!art || !isLastGoodDslDocument(art)) throw Error("Missing exact compiled source");
    expect(art.moduleRuntimeContext?.graph.dependencyFingerprints.size ?? 0).toBe(saved ? 1 : 0);
    const prepared = prepareRustEvaluation(art.document.elements, buildEvaluationOptions({
      compiledDocument: art, evaluationLimitIndex: art.document.evaluationLimitIndex
    }));
    expect(prepared.rustEligible).toBe(true);
    const client = createRustStdioParityClient(process.cwd(), {
      prebuiltBinaryPath: inject("rustStdioParityBinaryPath" as never) as unknown as string
    });
    try {
      const evaluated = await evaluatePreparedRust(prepared, client.evaluateInput);
      expect(evaluated.errors).toEqual([]);
      const lines = [...evaluated.computedGeometry.entries()].filter(([, item]) => item.name === "L");
      expect(lines).toHaveLength(2);
      expect(new Set(lines.map(([id]) => id)).size).toBe(2);
      for (const [, line] of lines) expect(line).toMatchObject({
        start: { x: endpoint === "start" ? x : 0, y: 0 }, end: { x: endpoint === "end" ? x : 10, y: 0 }
      });
    } finally {
      await client.dispose();
    }
    doc.setSourceText(source.replace("to: P", "to: Missing"));
    doc.version++;
    doc.isDirty = true;
    emitDocumentChange(doc);
    await settled([saved ? "module-semantic-invalid" : "module-undefined-geometry-reference"]);
    doc.setSourceText(source);
    doc.version++;
    emitDocumentChange(doc);
    await settled([]);
    if (saved) {
      await commandHandlerFor("nuinuiCAD.openCanvas")?.();
      const canvas = mocks.panels.at(-1);
      if (!canvas) throw Error("Missing registered Canvas");
      await messageHandlerFor(canvas)({ type: "webviewReady" });
      const obsoleteVersion = doc.version + 1;
      const freshVersion = obsoleteVersion + 1;
      const messageStart = canvas.webview.postMessage.mock.calls.length;
      let prepared: VscodeMultiDocumentGraphPhaseEvent | undefined;
      let writesAfterObsoletePrepared = -1;
      const phases = observeVscodeMultiDocumentGraphPhases(event => {
        if (event.name !== "currentGraphPrepared" || event.documentUri !== doc.uri.toString() ||
            event.documentVersion !== obsoleteVersion || prepared) return;
        prepared = event;
        writesAfterObsoletePrepared = diagnostics.set.mock.calls.length;
        doc.setSourceText(source);
        doc.version = freshVersion;
        emitDocumentChange(doc);
      });
      try {
        doc.setSourceText(source.replace("to: P", "to: Missing"));
        doc.version = obsoleteVersion;
        emitDocumentChange(doc);
        await vi.waitFor(() => {
          expect(prepared).toBeDefined();
          expect(doc.version).toBe(freshVersion);
        });
        await settled([]);
        const publications = canvas.webview.postMessage.mock.calls.slice(messageStart).map(([message]) => message);
        expect(publications).toEqual(expect.arrayContaining([
          expect.objectContaining({ type: "multiDocumentGraphPublication", status: "building", documentVersion: obsoleteVersion }),
          expect.objectContaining({ type: "multiDocumentGraphPublication", status: "current", documentVersion: freshVersion })
        ]));
        expect(publications).not.toEqual(expect.arrayContaining([
          expect.objectContaining({ type: "multiDocumentGraphPublication", status: "current", documentVersion: obsoleteVersion })
        ]));
        const newDiagnostics = diagnostics.set.mock.calls.slice(writesAfterObsoletePrepared)
          .filter(([uri]) => uri.toString() === doc.uri.toString())
          .flatMap(([, values]) => (values as readonly vscode.Diagnostic[]).map(item => item.code));
        expect(newDiagnostics).toContain("unused-import");
        expect(newDiagnostics).not.toContain("module-semantic-invalid");
      } finally {
        phases.dispose();
        canvas.dispose();
      }
    }
    doc.setSourceText(source.replace("to: P", "to: V"));
    doc.version++;
    emitDocumentChange(doc);
    await settled([saved ? "module-semantic-invalid" : "module-geometry-type-mismatch"]);
    const wrongType = (diagnostics.entries.get(doc.uri.toString()) as readonly vscode.Diagnostic[] | undefined)?.[0];
    expect(wrongType?.message).toContain("wrong type");
    expect(await readFile(path, "utf8")).toBe(source);
  } finally {
    for (const subscription of context?.subscriptions ?? []) subscription.dispose();
    await rm(dir, { recursive: true, force: true });
  }
});

const borrowedEdgeSource = (body: string, saved = false) => [
  "nui 1",
  ...(saved ? ['import "./library.nui" as lib'] : []),
  "module Demo(Borrowed: path) {",
  "  line Local = segment(start: (8,-5), end: (8,5))",
  "  point Marker = coordinate(x: 4, y: 2)",
  ...body.split("\n").map(line => "  " + line),
  "}",
  "line Caller = segment(start: (0,0), end: (10,0))",
  "example {",
  ...(saved ? ["  instance Saved = lib::Seed()"] : []),
  "  instance First = Demo(Borrowed: Caller)",
  "  instance Second = Demo(Borrowed: Caller)",
  "}", ""
].join("\n");

it.each((["ja", "en"] as const).flatMap(locale => [false, true].map(saved => ({ locale, saved }))))(
  "#2753 publishes exact borrowed edge target diagnostics ($locale, saved graph $saved)", async ({ locale, saved }) => {
  mocks.displayLanguage = locale;
  const directory = realpathSync(await mkdtemp(join(tmpdir(), "nui-2753-")));
  const path = join(directory, "borrow.nui");
  const body = "edge [\n  Borrowed#end,\n  Local#start\n](index: 0)";
  const original = borrowedEdgeSource(body, saved);
  const ownership = "module-geometry-parameter-mutation";
  const incompatible = "transformation-target-kind-incompatible";
  const unresolved = "unresolved-transformation-target";
  const cases = [
    { body, marked: ["Borrowed#end"], codes: [ownership] },
    { body: "edge [Borrowed, Local](index: 0)", marked: ["Borrowed"], codes: [ownership, incompatible] },
    { body: "edge [Borrowed#end, Marker#start](index: 0)", marked: ["Borrowed#end"], codes: [ownership, incompatible] },
    { body: "edge [Borrowed#end, Missing#start](index: 0)", marked: ["Borrowed#end"],
      codes: [ownership, unresolved, incompatible], unresolvedTarget: "Missing#start" },
    { body: "edge [Borrowed#end, Local#start[0]](index: 0)", marked: ["Borrowed#end"],
      retained: "malformed-transformation-target" },
    { body: "edge [Borrowed#end, Borrowed#start](index: 0)", marked: ["Borrowed#end", "Borrowed#start"],
      codes: [ownership, ownership] },
    { body: "line Owned = join(paths: [Borrowed])\nedge [Owned#end, Local#start](index: 0)", marked: [], codes: [] },
    { body: "point Else = offset(from: Missing,dx:0,dy:0)", marked: [], codes: ["module-undefined-geometry-reference"] }
  ];
  let context: ReturnType<typeof setup> | undefined;
  try {
    if (saved) await writeFile(join(directory, "library.nui"), "nui 1\nexport module Seed() {\n point Origin = coordinate(x:1,y:1)\n}\n");
    await writeFile(path, original);
    const doc = documentFor(path, `file://${path}`, original);
    doc.languageId = "nui";
    const native = doc as unknown as vscode.TextDocument;
    const editor = editorFor(doc);
    context = setup(false, editor, [doc], undefined, undefined, activateProductionEntry);
    const host = (await import("./multiDocumentHost")).activeVscodeMultiDocumentHost()!;
    const diagnostics = mocks.diagnosticCollections.find(value => value.name === "nuinuiCAD")!;
    for (const entry of cases) {
      const source = borrowedEdgeSource(entry.body, saved);
      if (doc.getText() !== source) {
        doc.setSourceText(source);
        doc.version += 1;
        doc.isDirty = true;
        emitDocumentChange(doc);
      }
      const published = await vi.waitFor(() => {
        expect(host.diagnosticsStateFor(native)).toMatchObject({ status: "current", documentVersion: doc.version });
        const rows = diagnostics.entries.get(native.uri.toString()) as readonly vscode.Diagnostic[] | undefined;
        if (!rows) throw new Error("Missing current Source diagnostics");
        return rows;
      });
      if (entry.codes) {
        const expected = entry.codes.map(code => saved && code === "module-undefined-geometry-reference"
          ? "module-semantic-invalid" : code);
        expect(published.map(row => row.code).sort(), entry.body).toEqual(expected.sort());
      }
      if (entry.retained) expect(published.some(row => row.code === entry.retained)).toBe(true);
      // In a saved graph the parser error prevents Module ownership analysis;
      // the original malformed operand must still be published.
      const marked = saved && entry.retained ? [] : entry.marked;
      const borrowed = published.filter(row => row.code === ownership);
      const spanOf = (row: vscode.Diagnostic) => source.slice(doc.offsetAt(row.range.start), doc.offsetAt(row.range.end));
      expect(borrowed.map(spanOf), entry.body).toEqual(marked);
      for (const [index, row] of borrowed.entries()) {
        const target = marked[index];
        expect(row.message).toBe(locale === "ja" ? `geometry Module parameter「${target}」はここでは変更できません。`
          : `Geometry Module parameter '${target}' cannot be mutated here.`);
      }
      const unresolvedRows = published.filter(row => row.code === unresolved);
      expect(unresolvedRows).toHaveLength(entry.unresolvedTarget ? 1 : 0);
      if (entry.unresolvedTarget) expect(unresolvedRows[0]!.message).toContain(entry.unresolvedTarget);
      expect(doc.getText()).toBe(source);
      expect(await readFile(path, "utf8")).toBe(original);
      expect(editor.edit).not.toHaveBeenCalled();
    }
  } finally {
    context?.subscriptions.forEach(item => item.dispose?.());
    await rm(directory, {recursive:true,force:true});
  }
});

it.each([
  { targets: "Borrowed#end", borrowed: true, unresolved: undefined },
  { targets: "Borrowed#end, Local#start, Local#end", borrowed: true, unresolved: undefined },
  { targets: "Borrowed[0]#end, Local#start", borrowed: false, unresolved: "Borrowed[0]#end" },
  { targets: "::Borrowed#end, Local#start", borrowed: false, unresolved: "::Borrowed#end" }
])("#2753 keeps genuine edge arity or selector rejection without emitting a recipe ($targets)", ({ targets, borrowed, unresolved }) => {
  const compiled = compileDslDocument(borrowedEdgeSource(`edge [${targets}](index: 0)`), {
    stagedRootScalarReferenceRoles: true
  });
  expect(compiled.document).toBeNull();
  expect(compiled.transformationRecipes ?? []).toEqual([]);
  expect(compiled.runtimeTransformationRecipes ?? []).toEqual([]);
  expect(compiled.diagnostics.map(row => row.code)).toEqual([
    borrowed ? "module-geometry-parameter-mutation" : "unresolved-transformation-target",
    "transformation-target-kind-incompatible"
  ]);
  if (borrowed) expect(compiled.diagnostics[1]?.message).toContain("target 数");
  if (unresolved) expect(compiled.diagnostics[0]?.presentation?.parameters).toEqual({ target: unresolved });
});

it("#2753 real Rust keeps reads and owned edge writes separate from the caller", async () => {
  const client = createRustStdioParityClient(process.cwd(), {
    prebuiltBinaryPath: inject("rustStdioParityBinaryPath" as never) as unknown as string
  });
  try {
    for (const [body, formerEnd, movedName] of [
      ["point Read = offset(from: Borrowed#end, dx: 2, dy: 3)", -5, null],
      ["line Owned = join(paths: [Borrowed])\nedge [Owned#end, Local#start](index: 0)", 0, "Owned"],
      ["namespace Inner {\n  line Borrowed = segment(start:(0,0),end:(10,0))\n  edge [Borrowed#end, Local#start](index: 0)\n}", 0, "Borrowed"]
    ] as const) {
      const compiled = compileDslDocument(borrowedEdgeSource(body), { stagedRootScalarReferenceRoles: true });
      expect(compiled.diagnostics).toEqual([]);
      if (!isLastGoodDslDocument(compiled)) throw new Error("Missing the executable owned Source");
      const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined });
      const run = await client.evaluate(compiled.document.elements, options);
      expect(run.errors).toEqual([]);
      const caller = run.computedGeometry.filter(row => row.name === "Caller");
      expect(caller).toEqual([expect.objectContaining({ start: expect.objectContaining({ x: 0, y: 0 }),
        end: expect.objectContaining({ x: 10, y: 0 }) })]);
      const local = run.computedGeometry.filter(row => row.name === "Local");
      expect(local).toHaveLength(2);
      for (const row of local) expect(row).toMatchObject({ start: { x: 8, y: formerEnd }, end: { x: 8, y: 5 } });
      if (movedName) {
        const moved = run.computedGeometry.filter(row => row.name === movedName);
        expect(moved).toHaveLength(2);
        for (const row of moved) expect(row).toMatchObject({ end: { x: 8, y: 0 } });
      } else {
        const read = run.computedGeometry.filter(row => row.name === "Read");
        expect(read).toHaveLength(2);
        for (const row of read) expect(row).toMatchObject({ kind: "point", x: 12, y: 3 });
      }
    }
  } finally {
    await client.dispose();
  }
});

it("#2766 rejects native Layer updates before the exact registered frame and ignores old write messages", async () => {
  const dir = realpathSync(await mkdtemp(join(tmpdir(), "nui-2766-layer-host-")));
  const file = join(dir, "one.nui");
  const source = "nui 1\nlayer default(visible: false)\npoint P = coordinate(x:1,y:2)\n";
  await writeFile(file, source);
  const doc = documentFor(file, "file://" + file, source);
  doc.languageId = "nui";
  const editor = editorFor(doc);
  const context = setup(false, editor, [doc], undefined, undefined, activateProductionEntry);
  try {
    const panel = openPanelFor(editor);
    const handlers = panel.webview.onDidReceiveMessage.mock.calls.map(([listener]) =>
      listener as (message: unknown) => Promise<void> | void);
    (panel as TestPanel & { messageHandler: (message: unknown) => Promise<void> }).messageHandler = async message => {
      for (const listener of handlers) await listener(message);
    };
    const receive = messageHandlerFor(panel);
    const incarnationId = "layer-current-incarnation";
    const hostDocumentUri = String(canonicalVscodeDocumentId(doc.uri));
    await receive({ type: "webviewReady", incarnationId });
    await receive({ type: "webviewAuthoritativeDocumentReady", incarnationId, documentVersion: doc.version });
    const old = { type: "canvasLayerVisibilityEdit", documentUri: hostDocumentUri, documentVersion: 1,
      sourceRevision: 1, normalizedSource: source, operation: { targets: [{ kind: "default" }], visible: true } };
    await receive(old);
    mocks.visibleTextEditors = [];
    await receive(old);
    await receive({ type: "canvasLayerViewUpdate", hostDocumentUri, incarnationId, requestId: 1,
      frame: { documentVersion: 1, updateGeneration: 1, sourceRevision: 1, evaluationRevision: 1, evaluationRequestRevision: 1 },
      changes: [{ rowId: "source-layer:builtin:default", visible: true }] });
    expect(panel.webview.postMessage.mock.calls.map(([message]) => message)).not.toContainEqual(
      expect.objectContaining({ type: "canvasLayerViewRestore" }));
    expect(doc.getText()).toBe(source);
    expect(doc.version).toBe(1);
    expect(editor.edit).not.toHaveBeenCalled();
    expect(mocks.applyEdit).not.toHaveBeenCalled();
    expect(mocks.workspaceEdits).toEqual([]);
    expect(mocks.executeCommand.mock.calls.filter(([command]) => command === "undo" || command === "redo")).toEqual([]);
    expect(await readFile(file, "utf8")).toBe(source);
  } finally {
    for (const subscription of context.subscriptions) subscription.dispose();
    await rm(dir, { recursive: true, force: true });
  }
});

it.each([
  { layout: "root", endpoint: "start", example: false },
  { layout: "oneGroup", endpoint: "end", example: false },
  { layout: "twoGroups", endpoint: "start", example: true },
] as const)("#2793 publishes real endpoint diagnostics but does not reject a typed path in $layout", async ({ layout, endpoint, example }) => {
  const directory = realpathSync(await mkdtemp(join(tmpdir(), "nui-2793-")));
  const path = join(directory, "pattern.nui");
  let context: ReturnType<typeof setup> | undefined;
  const caseBody = [
    "line L = segment(start:(-10,0),end:(-10,10))",
    ...(example ? [] : ["line R = segment(start:(10,0),end:(10,10))"]),
    "const Side: path = if (flip) { R } else { L }",
    `point Out = onLine(from: Side#${endpoint}, ratio: 0.7)`,
    ...(example ? ["line R = segment(start:(10,0),end:(10,10))"] : []),
  ];
  const body = layout === "root" ? caseBody :
    layout === "oneGroup" ? ["namespace Outer {", ...caseBody, "}"] :
    ["namespace Outer {", "namespace Inner {", ...caseBody, "}", "}"];
  const instances = ["instance A = Demo(flip:true)", "instance B = Demo(flip:false)"];
  const source = ["nui 1", "module Demo(flip:boolean = false) {", ...body, "}",
    ...(example ? ["example {", ...instances, "}"] : instances), ""].join("\n");
  try {
    await writeFile(path, source);
    const doc = documentFor(path, `file://${path}`, source);
    doc.languageId = "nui";
    const native = doc as unknown as vscode.TextDocument;
    context = setup(false, editorFor(doc), [doc], undefined, undefined, activateProductionEntry);
    const host = (await import("./multiDocumentHost")).activeVscodeMultiDocumentHost()!;
    const diagnostics = mocks.diagnosticCollections.find(collection => collection.name === "nuinuiCAD")!;
    const settled = async (codes: readonly string[]) => vi.waitFor(() => {
      expect(host.diagnosticsStateFor(native)).toMatchObject({ status: "current", documentVersion: doc.version });
      const published = diagnostics.entries.get(doc.uri.toString()) as readonly vscode.Diagnostic[] | undefined;
      expect(published?.map(item => item.code).sort()).toEqual([...codes].sort());
    });
    await settled([]);
    const art = (await host.languageSemanticSnapshotFor(native))?.compiled;
    if (!art || !isLastGoodDslDocument(art)) throw Error("Missing exact compiled source");
    const prepared = prepareRustEvaluation(art.document.elements, buildEvaluationOptions({
      compiledDocument: art, evaluationLimitIndex: art.document.evaluationLimitIndex
    }));
    expect(prepared.rustEligible).toBe(true);
    const client = createRustStdioParityClient(process.cwd(), {
      prebuiltBinaryPath: inject("rustStdioParityBinaryPath" as never) as unknown as string
    });
    try {
      const result = await evaluatePreparedRust(prepared, client.evaluateInput);
      expect(result.errors).toEqual([]);
      const points = [...result.computedGeometry.values()]
        .flatMap(item => item.kind === "point" && item.name === "Out" ? [[item.x, item.y] as const] : [])
        .sort(([ax], [bx]) => ax - bx);
      const y = endpoint === "start" ? 7 : 3;
      expect(points).toEqual([[-10, y], [10, y]]);
    } finally {
      await client.dispose();
    }
    const publish = async (next: string, codes: readonly string[]) => {
      doc.setSourceText(next);
      doc.version++;
      doc.isDirty = true;
      emitDocumentChange(doc);
      await settled(codes);
    };
    if (layout === "root") {
      await publish(source.replace("from: Side#", "from: Missing#"), ["module-undefined-geometry-reference"]);
      await publish(source.replace("const Side: path = if (flip) { R } else { L }", "const Side: number = 1"),
        ["module-geometry-type-mismatch"]);
      await publish(source.replace(`Side#${endpoint}`, "Side#length"), ["invalid-source-reference"]);
      await publish(source, []);
    }
    expect(await readFile(path, "utf8")).toBe(source);
  } finally {
    for (const subscription of context?.subscriptions ?? []) subscription.dispose();
    await rm(directory, { recursive: true, force: true });
  }
});

it.each(["warning", "clean", "collision", "capture", "source-error"] as const)(
  "#2826 registered private numeric Rename preserves the existing Style warning and Bézier (%s)",
  async variant => {
    const folder = await mkdtemp(join(realpathSync(tmpdir()), "nui-2826-"));
    const path = join(folder, "pattern.nui");
    const source = [
      "nui 1",
      'import "./guide.nui" as guide',
      "module Demo() {",
      "  const old_angle: number = 15",
      ...(variant === "clean" ? [] : ["  style Unused {", "    width: 1px,", "  }"]),
      ...(variant === "collision" ? ["  const new_angle: number = 70"] : []),
      "  line Root = segment(start: (0, 0), end: (10, 0))",
      "  namespace Inner {",
      ...(variant === "capture" ? ["    const new_angle: number = 70"] : []),
      "    curve Bend = bezier(start: Root#start, end: Root#end, startAngle: old_angle + 5, startLength: 5, endAngle: old_angle, endLength: 5)",
      ...(variant === "source-error" ? ["    point Invalid = from(source: Missing)"] : []),
      "  }",
      "}",
      "example {",
      "  instance Helper = guide::Guide()",
      "  instance Example = Demo()",
      "}",
      ""
    ].join("\n");
    let context: ReturnType<typeof setup> | undefined;
    try {
      await writeFile(path, source);
      await writeFile(join(folder, "guide.nui"), "nui 1\nexport module Guide() {\n}\n");
      const doc = documentFor(path, `file://${path}`, source);
      doc.languageId = "nui";
      const native = doc as unknown as vscode.TextDocument;
      context = setup(false, editorFor(doc), [doc], undefined, undefined, activateProductionEntry);
      mocks.displayLanguage = "ja";
      const host = (await import("./multiDocumentHost")).activeVscodeMultiDocumentHost()!;
      const diagnostics = mocks.diagnosticCollections.find(collection => collection.name === "nuinuiCAD")!;
      const settled = (text: string) => vi.waitFor(async () => {
        const state = host.diagnosticsStateFor(native);
        if (state.status !== "current" || state.owner !== "multi-document" ||
            state.documentVersion !== doc.version || state.snapshot.graph.rootSource.normalizedSource !== text) {
          throw new Error("Expected the current registered Source graph");
        }
        expect(state.snapshot.graph.dependencyFingerprints.size).toBe(1);
        const compiled = (await host.languageSemanticSnapshotFor(native))?.compiled;
        if (variant === "source-error") {
          expect(state.snapshot.diagnostics).toContainEqual(expect.objectContaining({
            code: "module-semantic-invalid", severity: "error",
            presentation: expect.objectContaining({ key: "diagnostic.module-undefined-geometry-reference" })
          }));
        } else {
          const expected = variant === "clean" ? [] : ["unused-drawing-style"];
          expect((diagnostics.entries.get(doc.uri.toString()) as readonly vscode.Diagnostic[] | undefined)
            ?.map(item => item.code)).toEqual(expected);
          expect(compiled?.diagnostics.map(item => [item.code, item.severity])).toEqual(
            expected.map(code => [code, "warning"])
          );
        }
        return compiled;
      });
      const original = await settled(source);
      const provider = mocks.renameRegistrations[0]!.provider as vscode.RenameProvider;
      const nameAt = source.indexOf("const old_angle") + "const ".length;
      const caret = doc.positionAt(nameAt + 1) as unknown as vscode.Position;
      const token = undefined as never;
      if (variant !== "source-error") {
        await expect(Promise.resolve(provider.prepareRename!(native, caret, token))).resolves.toMatchObject({
          placeholder: "old_angle",
          range: { start: doc.positionAt(nameAt), end: doc.positionAt(nameAt + "old_angle".length) }
        });
      }
      const rename = () => Promise.resolve().then(() => provider.provideRenameEdits(native, caret, "new_angle", token));
      if (variant === "collision" || variant === "source-error") {
        await expect(rename()).rejects.toThrow(variant === "collision" ? "すでに存在します" : undefined);
        expect(doc.getText()).toBe(source);
        expect(mocks.applyEdit).not.toHaveBeenCalled();
        return;
      }

      const edit = await rename() as unknown as {
        replacements: Array<{ uri: vscode.Uri; range: vscode.Range; replacement: string }>;
      };
      expect(edit).toBeInstanceOf(vscode.WorkspaceEdit);
      const ranges = edit.replacements.map(row => {
        expect(row.uri.toString()).toBe(native.uri.toString());
        return [doc.offsetAt(row.range.start), doc.offsetAt(row.range.end), row.replacement] as const;
      }).sort(([a], [b]) => a - b);
      const expectedOffsets = [nameAt, source.indexOf("startAngle: old_angle") + "startAngle: ".length,
        source.indexOf("endAngle: old_angle") + "endAngle: ".length];
      expect(ranges).toEqual(expectedOffsets.map(from => [from, from + "old_angle".length,
        variant==="capture"&&from!==nameAt?"::new_angle":"new_angle"]));
      expect(doc.getText()).toBe(source);
      expect(mocks.applyEdit).not.toHaveBeenCalled();

      const renamed = ranges.reduceRight((text, [from, to, replacement]) =>
        text.slice(0, from) + replacement + text.slice(to), source);
      doc.setSourceText(renamed);
      doc.version++;
      doc.isDirty = true;
      emitDocumentChange(doc);
      const updated = await settled(renamed);
      expect(await readFile(path, "utf8")).toBe(source);

      if (variant === "warning" || variant === "capture") {
        const client = createRustStdioParityClient(process.cwd(), {
          prebuiltBinaryPath: inject("rustStdioParityBinaryPath" as never) as unknown as string
        });
        try {
          const observe = async (compiled: typeof original) => {
            if (!compiled || !isLastGoodDslDocument(compiled)) throw new Error("Expected executable Source");
            const prepared = prepareRustEvaluation(compiled.document.elements, buildEvaluationOptions({
              compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex
            }));
            expect(prepared.rustEligible).toBe(true);
            const result = await evaluatePreparedRust(prepared, client.evaluateInput);
            expect(result.errors).toEqual([]);
            const curves = [...result.computedGeometry.values()].filter(row => row.name === "Bend");
            expect(curves).toHaveLength(1);
            const curve = curves[0];
            if (!curve || curve.kind !== "bezierCurve") throw new Error("Expected the evaluated Bend Bézier");
            expect(curve).toMatchObject({
              startHandleAngleDeg: 20, endHandleAngleDeg: 15, startHandleLength: 5, endHandleLength: 5
            });
            expect(curve.segments).toHaveLength(1);
            const segment = curve.segments[0]!;
            expect(segment.start).toMatchObject({ x: 0, y: 0 });
            expect(segment.end).toMatchObject({ x: 10, y: 0 });
            return [segment.start, segment.end, segment.control1, segment.control2].map(({ x, y }) => [x, y]);
          };
          const before = await observe(original);
          expect(before[2]![0]).toBeCloseTo(5 * Math.cos(20 * Math.PI / 180), 9);
          expect(before[2]![1]).toBeCloseTo(5 * Math.sin(20 * Math.PI / 180), 9);
          expect(await observe(updated)).toEqual(before);
        } finally {
          await client.dispose();
        }
      }
    } finally {
      for (const subscription of context?.subscriptions ?? []) subscription.dispose();
      await rm(folder, { recursive: true, force: true });
    }
  }
);

describe("#2852 registered label anchor Step Value", () => {
  const canonical = ["topLeft","bottomLeft","topRight","bottomRight","topCenter","bottomCenter"];
  const lib = ["nui 1","export module Ref() {","point Anchor = coordinate(x: 20, y: 10)","export { Anchor }","}",""].join("\n");
  const cases = [
    ...canonical.flatMap((position,i) => [1,-1].map(direction=>({position,direction, saved:i%2===0, scope:i%3===0?"direct":i%3===1?"nested":"group",mode:"step"}))),
    {position:"topRight",direction:1,saved:false,scope:"root",mode:"step"},
    {position:"topRight",direction:-1,saved:false,scope:"root",mode:"step"},
    {position:"topRight",direction:1,saved:true,scope:"group",mode:"step multiline"},
    {position:"topRight",direction:-1,saved:true,scope:"group",mode:"step multiline"},
    {position:"topRight",direction:1,saved:true,scope:"group",mode:"stale saved"},
    {position:"topRight",direction:-1,saved:true,scope:"group",mode:"stale source"},
    {position:"topRight",direction:1,saved:true,scope:"group",mode:"stale selection"},
    ...["invalid","implicit","comment","partial","duplicate","dynamic","invalid neighbor","nonliteral","wrong construction"].map(mode=>({
      position:"topRight",direction:1,saved:false,scope:"group",mode
    }))
  ];
  it.each(cases)("$scope $position $direction $saved $mode",async ({position,direction,saved,scope,mode})=>{
    const dir=realpathSync(await mkdtemp(join(tmpdir(),"nui-2852-")));
    const path=join(dir,"root.nui"), dep=join(dir,"ref.nui");
    const registry=createOpenDocumentAnalysisRegistry({stagedRootScalarReferenceRoles:true});
    const host=createVscodeModuleMultiDocumentHost(registry,true);
    const positionToken=mode==="invalid"?"@topMiddle":mode==="nonliteral"?"Position":"@"+position;
    const arg=mode==="implicit"?"":`,${mode==="step multiline"?"\r\n    ":" "}anchorPosition: ${positionToken}${mode==="duplicate"?", anchorPosition: @topLeft":""}`;
    const ref=saved?"Saved.Anchor":"A";
    const target=mode==="wrong construction"
      ? `point Probe = coordinate(x: 0, y: 0, anchorPosition: ${positionToken})`
      : `text = label(text: "audit", anchor: ${ref}, size: ${mode==="invalid neighbor"?"Bogus":"3.5"}${arg}) // @topRight`;
    const body=[
      ...(saved?["instance Saved = lib::Ref()"]:["point A = coordinate(x: 1, y: 2)"]),
      ...(mode==="nonliteral"?["const Position: choice(topLeft, bottomLeft, topRight, bottomRight, topCenter, bottomCenter) = @topRight"]:[]),
      ...(mode==="dynamic"?["if (true) {"]:[]),target,...(mode==="dynamic"?["}"]:[])
    ];
    const group=scope==="nested"?["namespace Outer {","namespace Draft {"]:scope==="group"?["namespace Draft {"]:[];
    const source=[
      "nui 1",...(saved?['import "./ref.nui" as lib']:[]),
      ...(scope==="root"?body:["module M() {",...group,...body,...group.map(()=>"}"),"}","example {","instance I = M()","}"]),
      ""
    ].join("\r\n");
    const from=mode==="implicit"?source.indexOf("label(")+2:source.indexOf("anchorPosition: ")+16;
    const selectionOffset=mode==="comment"?source.indexOf("// @topRight")+4
      : mode==="implicit"?from
      : direction===1?from+1:from+positionToken.length;
    const edits:Array<{from:number;to:number;text:string}>=[];
    let undo:string|undefined;
    let stale="";
    try{
      await writeFile(path,source); if(saved) await writeFile(dep,lib);
      const doc=documentFor(path,`file://${path}`,source);doc.languageId="nui";
      const native=doc as unknown as vscode.TextDocument;
      const editor=editorFor(doc);
      const setSelection=(start:number,end:number)=>{
        const anchor=doc.positionAt(start),active=doc.positionAt(end);
        const selection = { ...editor.selection, start: anchor, end: active, anchor, active, isEmpty: start === end };
        editor.selection = selection;
        editor.selections = [selection];
      };
      setSelection(mode==="partial"?from+1:selectionOffset,mode==="partial"?from+3:selectionOffset);
      const publish=(text:string,reason?:number)=>{
        doc.setSourceText(text);doc.version++;doc.isDirty=true;emitDocumentChange(doc,reason);
      };
      editor.edit.mockImplementation(async (callback,opts)=>{
        expect(opts).toEqual({undoStopBefore:true,undoStopAfter:true});
        editor.editBuilder.replace.mockClear();
        callback(editor.editBuilder);
        expect(editor.editBuilder.replace).toHaveBeenCalledTimes(1);
        const [range, text] = editor.editBuilder.replace.mock.calls[0]!;
        const from = doc.offsetAt(range.start), to = doc.offsetAt(range.end);
        edits.push({from, to, text});
        undo = doc.getText();
        publish(undo.slice(0, from) + text + undo.slice(to));
        return true;
      });
      setup(false,editor,[doc],undefined,()=>{registry.start();host.start();},(ctx,focus)=>{
        ctx.subscriptions.push(registry);activate(ctx,focus,registry);
      });
      const getCompiled=async(expected:string)=>vi.waitFor(async()=>{
        expect(host.diagnosticsStateFor(native).status).toBe("current");
        const current=(await host.languageSemanticSnapshotFor(native))?.compiled;
        expect(current?.spans.sourceMap.source).toBe(expected.replaceAll("\r\n","\n"));
        expect(current?.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
        if(!current||!isLastGoodDslDocument(current))throw Error("No exact compiled view");
        return current;
      });
      let before;
      if(mode.startsWith("step")||mode.startsWith("stale")){
        before=await getCompiled(source);
        if(saved)expect(before.moduleRuntimeContext?.graph.dependencyFingerprints.size).toBe(1);
      }
      if (mode.startsWith("stale")) {
        const original=host.isSavedGraphSnapshotCurrent.bind(host);
        trackMock(vi.spyOn(host,"isSavedGraphSnapshotCurrent")).mockImplementationOnce(async (...args)=>{
          stale=mode;
          if(mode==="stale saved")await writeFile(dep,lib.replace("20, y: 10","21, y: 10"));
          if(mode==="stale source")publish(source+"// edit\r\n");
          if(mode==="stale selection")setSelection(0,0);
          return original(...args);
        });
      }
      const cmd=commandHandlerFor(direction>0?"nuinuiCAD.stepSourceValueForward":"nuinuiCAD.stepSourceValueBackward.keybinding");
      expect(cmd).toBeDefined();
      await cmd!();
      expect(mocks.executeCommand.mock.calls.filter(([c])=>String(c).startsWith("editor.action.inPlaceReplace"))).toEqual([]);
      if (mode.startsWith("step")) {
        const next="@"+canonical[(canonical.indexOf(position)+direction+6)%6];
        expect(edits).toEqual([{from,to:from+positionToken.length,text:next}]);
        const revised=source.slice(0,from)+next+source.slice(from+positionToken.length);
        expect(doc.getText()).toBe(revised);
        expect([doc.offsetAt(editor.selection.start),doc.offsetAt(editor.selection.end)]).toEqual([from,from+next.length]);
        const current=await getCompiled(revised);
        const textOf=(c:LastGoodDslDocument)=>c.document.elements.find(e=>e.type==="text"&&e.text==="audit")!;
        const old=textOf(before!), newLabel=textOf(current);
        expect(old).toMatchObject({type:"text",anchorPosition:position});
        expect(newLabel).toEqual({...old,anchorPosition:next.slice(1)});
        mocks.executeCommand.mockImplementationOnce(async name=>{
          expect(name).toBe("undo");expect(undo).toBe(source);publish(undo!,1);undo=undefined;
        });
        await vscode.commands.executeCommand("undo");
        expect(doc.getText()).toBe(source);
        expect(textOf(await getCompiled(source))).toEqual(old);
      } else {
        if(mode.startsWith("stale"))expect(stale).toBe(mode);
        expect(edits).toEqual([]);
        expect(doc.getText()).toBe(mode==="stale source"?source+"// edit\r\n":source);
      }
      expect(await readFile(path,"utf8")).toBe(source);
    }finally{host.dispose();registry.dispose();await rm(dir,{recursive:true,force:true});}
  });
});

describe("#2860 registered typed instance completion", () => {
  const definitions = [
    "export module Piece() {",
    "  line Upper = segment(start: (0, 0), end: (6, 0))",
    "  line Lower = segment(start: (0, 2), end: (6, 2))",
    "  line Secret = segment(start: (0, 4), end: (6, 4))",
    "  point Knot = coordinate(x: 1, y: 2)",
    "  const Scale: number = 3",
    "  export { Upper, Lower, Knot, Scale }",
    "}",
    "export module PointOnly() {",
    "  point Pin = coordinate(x: 4, y: 4)",
    "  export { Pin }",
    "}",
    "export module PrivateOnly() {",
    "  line NotPublic = segment(start: (0, 11), end: (6, 11))",
    "}"
  ];
  const exposedLabels = ["Upper", "Lower", "Knot", "Scale", "Secret", "Pin", "NotPublic"];
  const library = ["nui 1", ...definitions, ""].join("\n");
  const cases = (modes: readonly string[], saved = true, scope = "example") => modes.map(mode => ({ mode, saved, scope }));

  it.each([
    ...cases(["empty", "prefix", "suffix", "before dot", "before existing member", "after dot", "member", "member middle", "valid"]),
    ...cases(["prefix", "after dot", "member"], false),
    ...cases(["prefix", "member"], true, "module"),
    ...cases(["prefix", "member"], true, "root"),
    ...cases(["Japanese prefix", "Japanese middle", "Japanese member", "Japanese stale member", "Japanese forward member"]),
    ...cases([
      "forward", "scope", "duplicate", "shadow", "wrong type", "private only", "expression", "stale saved", "stale member",
      "stale source", "scalar prefix", "scalar member", "point prefix", "point member", "forward member", "scope member",
      "shadow member", "wrong type member", "private only member", "incompatible existing member"
    ])
  ])("$mode $scope saved=$saved", async ({ mode, saved, scope }) => {
    const directory = realpathSync(await mkdtemp(join(tmpdir(), "nui-2860-")));
    const sourcePath = join(directory, "root.nui");
    const dependency = join(directory, "library.nui");
    const registry = createOpenDocumentAnalysisRegistry({ stagedRootScalarReferenceRoles: true });
    const host = createVscodeModuleMultiDocumentHost(registry, true);
    const insideModule = scope === "module";
    const atRoot = scope === "root";
    const japanese = mode.startsWith("Japanese ");
    const instanceName = japanese ? "前・身頃" : "Front";
    const scalar = mode.startsWith("scalar");
    const point = mode.startsWith("point");
    const argument = scalar ? "count" : point ? "anchor" : "outline";
    const tokenByMode: Record<string, string> = {
      empty: "|", suffix: "Fro|nt", "before dot": "Fro|nt.", "before existing member": "Fro|nt.Upper",
      "after dot": "Front.|", member: "Front.U|", "member middle": "Front.Up|per", valid: "Front.Upper|",
      "Japanese prefix": "前・|", "Japanese middle": "前|・身頃", "Japanese member": "前・身頃.U|pper",
      "Japanese stale member": "前・身頃.U|", "Japanese forward member": "前・身頃.U|",
      expression: "Fro| + 1", "stale member": "Front.U|", "scalar member": "Front.Sc|", "point member": "Front.K|",
      "forward member": "Front.U|", "scope member": "Front.U|", "shadow member": "Front.U|",
      "wrong type member": "Front.P|", "private only member": "Front.N|", "incompatible existing member": "Fro|nt.Knot"
    };
    const reference = tokenByMode[mode] ?? "Fro|";
    const producer = mode.startsWith("wrong type") ? "PointOnly" : mode.startsWith("private only") ? "PrivateOnly" : "Piece";
    const front = `  instance ${instanceName} = ${saved ? "lib::" : ""}${producer}()`;
    const back = `  instance Back = Consumer(${argument}: ${reference}, size: 5) // preserve`;
    const placedFront = mode.startsWith("scope") ? ["  namespace One {", front, "  }"] : [front];
    const placedBack = mode.startsWith("shadow") ? ["  namespace Shadow {", "    point Front = coordinate(x: 5, y: 6)", back, "  }"] : [back];
    const consumer = scalar ? ["module Consumer(count: number, size: number) {", "  point P = coordinate(x: count, y: size)"] :
      point ? ["module Consumer(anchor: point, size: number) {", "  point P = from(source: anchor)"] :
        ["module Consumer(outline: path, size: number) {", "  path Copy = from(source: outline)"];
    const fixture = [
      "nui 1", ...(saved ? ['import "./library.nui" as lib'] : definitions),
      ...consumer, "}",
      ...(insideModule ? ["module Wrapper() {", "  namespace Work {"] : atRoot ? [] : ["example {"]),
      ...(mode.startsWith("forward") || mode === "Japanese forward member" ? [back, front] : [...placedFront, ...(mode === "duplicate" ? [front] : []), ...placedBack]),
      ...(insideModule ? ["  }", "}", "example {", "  instance Show = Wrapper()", "}"] : atRoot ? [] : ["}"]),
      ""
    ].join("\n");
    const offset = fixture.indexOf("|");
    const source = fixture.replace("|", "");
    try {
      if (saved) await writeFile(dependency, library);
      await writeFile(sourcePath, source);
      const doc = documentFor(sourcePath, `file://${sourcePath}`, source);
      doc.languageId = "nui";
      const native = doc as unknown as vscode.TextDocument;
      setup(false, null, [doc], undefined, () => {
        registry.start();
        host.start();
      }, (ctx, focus) => {
        ctx.subscriptions.push(registry);
        activate(ctx, focus, registry);
      });
      const snapshot = await host.completionSemanticSnapshotFor(native);
      expect(host.diagnosticsStateFor(native).status).toBe("current");
      if (mode !== "duplicate") expect(snapshot).toBeTruthy();
      const updateEditorSource = (text: string) => {
        doc.setSourceText(text);
        doc.version++;
        emitDocumentChange(doc);
      };
      let changedAfterCapture = false;
      if (mode === "stale source") {
        const original = host.completionSemanticSnapshotFor.bind(host);
        trackMock(vi.spyOn(host, "completionSemanticSnapshotFor")).mockImplementationOnce(async document => {
          const captured = await original(document);
          updateEditorSource(source + "// drift\n");
          changedAfterCapture = true;
          return captured;
        });
      }
      if (mode === "stale saved" || mode === "stale member" || mode === "Japanese stale member") {
        await writeFile(dependency, library.replace("export { Upper, Lower, Knot, Scale }", "export { Knot }"));
      }
      const provider = mocks.completionRegistrations[0]!.provider as vscode.CompletionItemProvider;
      const run = async (at: number, triggerCharacter?: string) => {
        const { line, character } = doc.positionAt(at);
        return Array.from(await provider.provideCompletionItems(
          native, new vscode.Position(line, character), undefined as never,
          { triggerKind: 0, triggerCharacter } as never
        ) as vscode.CompletionItem[]);
      };
      const items = await run(offset, mode === "after dot" ? "." : undefined);
      const nameOf = (item: vscode.CompletionItem) => typeof item.label === "string" ? item.label : item.label.label;
      const names = items.map(nameOf);
      const heads = items.filter(item => nameOf(item) === `${instanceName}.`);
      const memberItems = items.filter(item => exposedLabels.includes(nameOf(item)));
      const headModes = [
        "empty", "prefix", "suffix", "before dot", "before existing member", "scalar prefix", "point prefix",
        "Japanese prefix", "Japanese middle"
      ];
      const memberModes = ["after dot", "member", "member middle", "valid", "scalar member", "point member", "Japanese member"];
      const edit = (item: vscode.CompletionItem, text: string) => {
        const range = item.range as vscode.Range;
        const from = doc.offsetAt(range.start);
        const to = doc.offsetAt(range.end);
        expect(typeof item.insertText).toBe("string");
        const insertion = String(item.insertText);
        return { from, to, insertion, updated: text.slice(0, from) + insertion + text.slice(to) };
      };
      if (!atRoot && headModes.includes(mode)) {
        expect(heads).toHaveLength(1);
        const result = edit(heads[0]!, source);
        const hasDot = mode.startsWith("before ");
        const expectedRange = japanese ? (mode === "Japanese middle" ? instanceName : "前・") :
          mode === "empty" ? "" : mode === "suffix" || hasDot ? instanceName : "Fro";
        expect(source.slice(result.from, result.to)).toBe(expectedRange);
        expect(result.insertion).toBe(hasDot ? instanceName : `${instanceName}.`);
        const preservedMember = mode === "before existing member" ? "Upper" : "";
        expect(result.updated).toContain(`Consumer(${argument}: ${instanceName}.${preservedMember}, size: 5) // preserve`);
        if (mode === "prefix" && !insideModule && saved) {
          updateEditorSource(result.updated);
          const followups = await run(result.from + result.insertion.length, ".");
          const member = followups.find(item => nameOf(item) === "Upper");
          expect(member).toBeDefined();
          updateEditorSource(edit(member!, result.updated).updated);
          const strict = await host.languageSemanticSnapshotFor(native);
          expect(strict?.compiled.document).toBeTruthy();
          expect(strict?.compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
        }
      } else if (memberModes.includes(mode)) {
        expect(heads).toEqual([]);
        expect(memberItems.map(nameOf).sort()).toEqual(scalar ? ["Scale"] : point ? ["Knot"] : ["Lower", "Upper"]);
        const chosen = scalar ? "Scale" : point ? "Knot" : "Upper";
        const result = edit(memberItems.find(item => nameOf(item) === chosen)!, source);
        expect(result.updated).toContain(`Consumer(${argument}: ${instanceName}.${chosen}, size: 5) // preserve`);
        if (mode === "valid") expect(snapshot?.compiled.document).toBeTruthy();
      } else {
        if (mode === "stale source") expect(changedAfterCapture).toBe(true);
        expect(heads).toEqual([]);
        if (mode.startsWith("stale") || mode.endsWith(" member")) {
          expect(names.filter(name => exposedLabels.includes(name))).toEqual([]);
        }
      }
      expect(await readFile(sourcePath, "utf8")).toBe(source);
      expect(mocks.createWebviewPanel).not.toHaveBeenCalled();expect(mocks.createCustomEditorPanel).not.toHaveBeenCalled();
      expect(mocks.rustProcesses).toHaveLength(0);
    } finally {
      host.dispose();
      registry.dispose();
      await rm(directory, { recursive: true, force: true });
    }
  });
});

it.each(["declaration", "move", "edge", "static Group, no import", "sibling collision", "stale dependency"] as const)(
  "#2862 registered F2 keeps every exact Extract part reference (%s)", async variant => {
    const folder = await mkdtemp(join(realpathSync(tmpdir()), "nui-extract-f2-"));
    const path = join(folder, "main.nui");
    const dependency = join(folder, "lib.nui");
    const library = ["nui 1", "export module Other() {", "  point A = coordinate(x: 1, y: 2)", "}", ""].join("\n");
    const grouped = variant === "static Group, no import";
    const source = [
      "nui 1",
      ...(grouped ? [] : ['import "./lib.nui" as lib', "instance Imported = lib::Other()"]),
      "module M() {",
      ...(grouped ? ["  namespace Body {"] : []),
      "  line Original = segment(start: (0, 0), end: (10, 0))",
      "  extract E(source: Original, parts: [Side: start..end, Conflict: start..end])",
      "  move E.Side(from: (0, 0), to: (0, 1))",
      "  line Joint = segment(start: (-4, -3), end: (0, 1))",
      "  edge [Joint#end, E.Side#start](index: 0)",
      ...(grouped ? ["  }"] : []),
      "  namespace seam {",
      "    line Side = segment(start: (30, 0), end: (32, 0))",
      "    point P = from(source: Side#end)",
      "  }",
      `  export { Side: ${grouped ? "Body::" : ""}E.Side, Seam: seam::Side }`,
      "}",
      "example {",
      "  instance One = M()",
      "  point Q = from(source: One.Side#end)",
      "}",
      ""
    ].join("\n");
    let context: ReturnType<typeof setup> | undefined;
    try {
      await writeFile(path, source);
      if (!grouped) await writeFile(dependency, library);
      const doc = documentFor(path, `file://${path}`, source);
      doc.languageId = "nui";
      const native = doc as unknown as vscode.TextDocument;
      context = setup(false, editorFor(doc), [doc], undefined, undefined, activateProductionEntry);
      mocks.displayLanguage = "ja";
      const host = (await import("./multiDocumentHost")).activeVscodeMultiDocumentHost()!;
      const current = await host.languageSemanticSnapshotFor(native);
      expect(current?.compiled.diagnostics).toEqual([]);
      expect(current?.compiled.moduleRuntimeContext?.graph.dependencyFingerprints.size).toBe(grouped ? 0 : 1);
      const provider = mocks.renameRegistrations[0]!.provider as vscode.RenameProvider;
      const declaration = source.indexOf("Side: start");
      const move = source.indexOf("move E.Side") + "move E.".length;
      const edge = source.indexOf("E.Side#start") + "E.".length;
      const backing = source.lastIndexOf("E.Side") + "E.".length;
      const from = variant === "move" ? move : variant === "edge" ? edge : declaration;
      const { line, character } = doc.positionAt(from + 2);
      const where = new vscode.Position(line, character);
      await expect(Promise.resolve(provider.prepareRename!(native, where, undefined as never))).resolves.toMatchObject({
        placeholder: "Side", range: { start: doc.positionAt(from), end: doc.positionAt(from + 4) }
      });
      const rename = (name: string) => Promise.resolve().then(() => provider.provideRenameEdits(native, where, name, undefined as never));
      if (variant === "sibling collision" || variant === "stale dependency") {
        if (variant === "stale dependency") {
          await writeFile(dependency, library.replace("x: 1", "x: 3"));
        }
        await expect(rename(variant === "sibling collision" ? "Conflict" : "Renamed")).rejects.toThrow();
      } else {
        const plan = await rename("Renamed") as unknown as {
          replacements: { uri: vscode.Uri; range: vscode.Range; replacement: string }[];
        };
        const edits = plan.replacements.map(edit => {
          expect(edit.uri.toString()).toBe(native.uri.toString());
          return { from: doc.offsetAt(edit.range.start), to: doc.offsetAt(edit.range.end), text: edit.replacement };
        }).sort((a, b) => a.from - b.from);
        expect(edits).toEqual([declaration, move, edge, backing].map(start => ({ from: start, to: start + 4, text: "Renamed" })));
        if (variant === "declaration") {
          const before = current?.compiled;
          if (!before || !isLastGoodDslDocument(before)) throw Error("Missing exact original Source");
          const renamed = [...edits].reverse().reduce((text, edit) => text.slice(0, edit.from) + edit.text + text.slice(edit.to), source);
          doc.setSourceText(renamed);
          doc.version++;
          emitDocumentChange(doc);
          const after = (await host.languageSemanticSnapshotFor(native))?.compiled;
          if (!after || !isLastGoodDslDocument(after)) throw Error("Missing exact renamed Source");
          expect(after.diagnostics).toEqual([]);
          const rust = createRustStdioParityClient(process.cwd(), {
            prebuiltBinaryPath: inject("rustStdioParityBinaryPath" as never) as unknown as string
          });
          try {
            const geometryOf = async (art: LastGoodDslDocument) => {
              const prepared = prepareRustEvaluation(art.document.elements, buildEvaluationOptions({
                compiledDocument: art, evaluationLimitIndex: art.document.evaluationLimitIndex
              }));
              expect(prepared.rustEligible).toBe(true);
              const result = await evaluatePreparedRust(prepared, rust.evaluateInput);
              expect(result.errors).toEqual([]);
              expect(result.computedGeometry.size).toBe(8);
              const geometries = [...result.computedGeometry.values()];
              // The selected part and its generated endpoints acquire the new
              // display name. Compare every other field, including runtime IDs.
              expect(geometries.filter(geometry => geometry.name === "Renamed")).toHaveLength(art === after ? 1 : 0);
              return JSON.parse(JSON.stringify(geometries, (key, value: unknown) =>
                key === "name" && typeof value === "string" && (value === "Renamed" || value.startsWith("Renamed."))
                  ? "Side" + value.slice("Renamed".length) : value)) as unknown;
            };
            expect(await geometryOf(after)).toEqual(await geometryOf(before));
          } finally {
            await rust.dispose();
          }
        } else {
          expect(doc.getText()).toBe(source);
        }
      }
      expect(mocks.applyEdit).not.toHaveBeenCalled();
      expect(await readFile(path, "utf8")).toBe(source);
    } finally {
      for (const subscription of context?.subscriptions ?? []) subscription.dispose();
      await rm(folder, { recursive: true, force: true });
    }
  }
);

const modulePointFromShorteningCases = [
  { fixture: "count0 first caret via Refactor", count:0, at:"first", operand:"Seam::Box::Anchor", replacement:"Anchor" },
  { fixture: "count1", count:1, operand:"Seam::Box::Anchor", replacement:"Anchor" },
  { fixture: "count2 terminal caret via Palette", count:2, at:"terminal", palette:true, multiline:true, operand:"Seam::Box::Anchor", replacement:"Anchor" },
  { fixture: "outside target scope", count:2, operand:"Seam::Box::Anchor", replacement:null, outsideBox:true },
  { fixture: "bare would capture the polar itself", count:1, operand:"Seam::Box::Anchor", replacement:null, outsideSeam:true, self:true },
  { fixture: "wrong nearer name", count:1, operand:"Seam::Box::Anchor", replacement:null, outsideSeam:true },
  { fixture: "caret on numeric dx", count:1, operand:"Seam::Box::Anchor", replacement:null, at:"outside" },
  { fixture: "already shortest", count:1, operand:"Anchor", replacement:null },
  { fixture: "current Source drifts", count:1, operand:"Seam::Box::Anchor", replacement:"Anchor", stale:"source" },
  { fixture: "saved import drifts", count:1, operand:"Seam::Box::Anchor", replacement:"Anchor", stale:"dependency" },
  { fixture: "dynamic owner", count:1, operand:"Seam::Box::Anchor", replacement:null, excluded:"dynamic" },
  { fixture: "endpoint does not qualify", count:1, operand:"Seam::Box::Inner#start", replacement:null, excluded:"derived" },
  { fixture: "Module body root", count:1, operand:"Face::Seam::Box::Anchor", replacement:null, excluded:"body-root" },
  { fixture: "file-root control", count:0, operand:"Seam::Box::Anchor", replacement:"Anchor", root:true }
] as const;

it.each([
  ...(["offset", "polar"] as const).flatMap(construction =>
    modulePointFromShorteningCases.map(row => ({ ...row, construction }))),
  { fixture: "polar angle bound to a variable", count: 1, operand: "Seam::Box::Anchor", replacement: null,
    construction: "polar", computedAngle: true },
  { fixture: "polar without a used saved import", count: 1, operand: "Seam::Box::Anchor", replacement: null,
    construction: "polar", unusedImport: true }
] as const)("#2709 registered Shorten Reference for $construction from: $fixture", async row => {
  const { count, operand, replacement } = row;
  const root = "root" in row;
  const excluded = "excluded" in row ? row.excluded : undefined;
  const folder = await mkdtemp(join(realpathSync(tmpdir()), "nui-2709-endpoint-"));
  const path = join(folder, "root.nui");
  const library = join(folder, "library.nui");
  const dependency = "nui 1\nexport module External() {\n  point X = coordinate(x: 20, y: 20)\n}\n";
  const targetName = "self" in row ? "Anchor" : "Target";
  const { construction } = row;
  const options = construction === "polar"
    ? `angle: ${"computedAngle" in row ? "Bearing" : "0"}, distance: 2` : "dx: 2, dy: -3";
  const point = (value: string) => "multiline" in row
    ? `point ${targetName} = ${construction}(
  ${options},
  from: ${value}
) // exact remainder`
    : `point ${targetName} = ${construction}(from: ${value},  ${options}) // exact remainder`;
  const sourceFor = (spelling: string) => [
    "nui 1", 'import "./library.nui" as lib',
    ...("unusedImport" in row ? [] : ["instance Saved = lib::External()"]),
    ...(root ? [] : ["module Draft(X: number) {"]),
    ...("computedAngle" in row ? ["const Bearing: number = 0"] : []),
    ...(excluded === "dynamic" ? ["for i in range(min:0,max:1,step:1) {"] : []),
    "namespace Face {", "point B = coordinate(x: 31, y: 12)", "namespace Seam {",
    "point Anchor = coordinate(x: -51, y: 9)",
    "namespace Box {", `point Anchor = coordinate(x: ${root ? "4" : "X"}, y: 9)`,
    ...(excluded === "derived" ? ["line Inner = segment(start: B, end: (12, 13))"] : []),
    ...(!("outsideBox" in row) && !("outsideSeam" in row) && excluded !== "body-root" ? [point(spelling)] : []),
    "}", ...("outsideBox" in row ? [point(spelling)] : []), "}",
    ...("outsideSeam" in row ? [
      ...("self" in row ? [] : ["point Anchor = coordinate(x: -71, y: 34)"]), "namespace Box {",
      "point Anchor = coordinate(x: -81, y: 43)", "}", point(spelling)
    ] : []),
    "namespace Sibling {", "point Anchor = coordinate(x: -91, y: 27)", "}", "}",
    ...(excluded === "dynamic" ? ["}"] : []), ...(excluded === "body-root" ? [point(spelling)] : []),
    ...(root ? [] : ["}", ...Array.from({ length: count }, (_, i) => `instance Draft${i} = Draft(X: ${4 + 10 * i})`)])
  ].join("\n");
  const source = sourceFor(operand);
  let context: ReturnType<typeof setup> | undefined;
  try {
    await writeFile(path, source);
    await writeFile(library, dependency);
    const doc = documentFor(path, `file://${path}`, source);
    doc.languageId = "nui";
    const raw = doc.getText;
    doc.getText = (range?: vscode.Range) => range
      ? raw().slice(doc.offsetAt(range.start), doc.offsetAt(range.end)) : raw();
    const from = source.indexOf(operand, source.indexOf(`point ${targetName} = ${construction}`));
    const caret = "at" in row ? row.at : "interior";
    const at = doc.positionAt(caret === "first" ? from : caret === "terminal" ? from + operand.length :
      caret === "outside" ? source.indexOf(options, source.indexOf(`point ${targetName} = ${construction}`)) + 4 : from + 1);
    const editor = editorFor(doc);
    editor.selection = { anchor: at, active: at, start: at, end: at };
    editor.selections = [editor.selection];
    context = setup(false, editor, [doc], undefined, undefined, activateProductionEntry);
    const host = (await import("./multiDocumentHost")).activeVscodeMultiDocumentHost()!;
    const native = doc as unknown as vscode.TextDocument;
    const current = () => host.diagnosticsStateFor(native);
    const capture = async () => {
      await vi.waitFor(() => expect(current()).toMatchObject({
        status: "current", owner: "multi-document", documentVersion: doc.version,
        snapshot: { compiled: { document: expect.any(Object) }, graph: { valid: true } }
      }));
      const state = current();
      const compiled = state.status === "current" && state.owner === "multi-document" ? state.snapshot.compiled : null;
      if (!compiled || !isLastGoodDslDocument(compiled)) throw new Error("Expected current graph-backed compiler product");
      return compiled;
    };
    const original = await capture();
    const provider = mocks.codeActionRegistrations
      .find(isNuiRefactorRegistration)!.provider as vscode.CodeActionProvider;
    const actions = provider.provideCodeActions(native, undefined as never,
      { diagnostics: [], triggerKind: vscode.CodeActionTriggerKind.Invoke, only: undefined },
      { isCancellationRequested: false } as vscode.CancellationToken) as vscode.CodeAction[];
    const offers = actions.filter(action => action.command?.command === "nuinuiCAD.shortenReference");
    if (!root) expect(actions.some(action => action.command?.command === "nuinuiCAD.expandReference")).toBe(false);
    const effective = replacement;
    expect(offers).toHaveLength(effective ? 1 : 0);
    const before = current();
    const stale = "stale" in row ? row.stale : undefined;
    if (stale === "source") {
      doc.setSourceText(source + "\n// new Source");
      doc.version += 1;
      emitDocumentChange(doc);
    } else if (stale === "dependency") {
      await writeFile(library, dependency.replace("20, y:", "30, y:"));
      expect(current()).toEqual(before);
    }
    await commandHandlerFor("nuinuiCAD.shortenReference")!(
      ...(("palette" in row || ("stale" in row && row.stale === "dependency")) ? [] : offers[0]?.command?.arguments ?? [])
    );
    if (!effective || stale) {
      expect(editor.edit).not.toHaveBeenCalled();
      expect(doc.getText()).toBe(stale === "source" ? source + "\n// new Source" : source);
      if (stale && effective) expect(mocks.showInformationMessage).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/^Cannot verify the reference/));
      return;
    }
    expect(editor.edit).toHaveBeenCalledExactlyOnceWith(expect.any(Function), { undoStopBefore: true, undoStopAfter: true });
    expect(editor.editBuilder.replace).toHaveBeenCalledExactlyOnceWith(
      { start: doc.positionAt(from), end: doc.positionAt(from + operand.length) }, replacement
    );
    const [range, newText] = editor.editBuilder.replace.mock.calls[0]!;
    const candidate = source.slice(0, doc.offsetAt(range.start)) + newText + source.slice(doc.offsetAt(range.end));
    expect(candidate).toBe(sourceFor(effective));
    expect(await readFile(library, "utf8")).toBe(dependency);
    const authorPoint = (compiled: LastGoodDslDocument, spelling: string) => {
      if (root) return null;
      const owner = [...(compiled.moduleSemanticAnalysis?.definitionsByStatementId.values() ?? [])].find(definition => definition.name === "Draft");
      const slot = owner?.bodyStatements.flatMap(entry => entry.geometryReferences).find(site =>
        site.parameterKey === "fromPoint" && site.reference.source === spelling && !site.runtimeOnly);
      expect(slot?.reference).toMatchObject({
        role: "pointReference", expectedGeometryKind: "point", resolution: "resolved",
        target: { kind: "sourceGeometry", geometryKind: "point", stagePath: ["final"], identity: { documentId: expect.any(String) } }
      });
      return slot?.reference.target;
    };
    const rust = createRustStdioParityClient(process.cwd(), {
      prebuiltBinaryPath: inject("rustStdioParityBinaryPath" as never) as unknown as string
    });
    try {
      const observe = async (compiled: LastGoodDslDocument, spelling: string) => {
        const { elements, evaluationLimitIndex } = compiled.document;
        const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex });
        const prepared = prepareRustEvaluation(elements, options);
        expect(prepared.rustEligible).toBe(true);
        const lines = elements.filter(element => element.type === (construction === "polar" ? "polarOffsetPoint" : "offsetPoint") && element.name?.split("::").at(-1) === "Target");
        expect(lines).toHaveLength(root ? 1 : count);
        const endpoints = (evaluation: ReturnType<typeof evaluateElementsReference>) => {
          expect(evaluation.errors).toEqual([]);
          return lines.map((element, i) => {
            const value = evaluation.computedGeometry.get(element.id);
            expect(value).toMatchObject({
              kind: "point", x: 6 + 10 * i, y: construction === "polar" ? 9 : 6
            });
            return [element.id, value];
          });
        };
        return { author: authorPoint(compiled, spelling), reference: endpoints(evaluateElementsReference(elements, options)),
          native: endpoints(await evaluatePreparedRust(prepared, rust.evaluateInput)) };
      };
      const originalEvidence = await observe(original, operand);
      // Deliver the edit and one native Undo publication through the Host
      // test double, without replacing the fixture's saved dependency.
      for (const [text, spelling, reason] of [[candidate, effective, undefined], [source, operand, 1]] as const) {
        doc.setSourceText(text);
        doc.version += 1;
        doc.isDirty = true;
        emitDocumentChange(doc, reason);
        expect(doc.getText()).toBe(text);
        expect(await observe(await capture(), spelling)).toEqual(originalEvidence);
      }
    } finally {
      rust.dispose();
    }
  } finally {
    for (const subscription of context?.subscriptions ?? []) subscription.dispose();
    await rm(folder, { recursive: true, force: true });
  }
});

it.each([
  { fixture: "count0 first caret via Refactor", count:0, at:"first", operand:"Seam::Box::Anchor", replacement:"Anchor" },
  { fixture: "count1 with default index and extensions", count:1, operand:"Seam::Box::Anchor", replacement:"Anchor", defaultOptions:true },
  { fixture: "extensions enabled", count:1, operand:"Seam::Box::Anchor", replacement:null, extensions:true },
  { fixture: "count2 terminal caret via Palette", count:2, at:"terminal", palette:true, multiline:true, operand:"Seam::Box::Anchor", replacement:"Anchor" },
  { fixture: "outside target scope", count:2, operand:"Seam::Box::Anchor", replacement:null, outsideBox:true },
  { fixture: "wrong nearer name", count:1, operand:"Seam::Box::Anchor", replacement:null, outsideSeam:true },
  { fixture: "caret on numeric index", count:1, operand:"Seam::Box::Anchor", replacement:null, at:"outside" },
  { fixture: "already shortest", count:1, operand:"Anchor", replacement:null },
  { fixture: "current Source drifts", count:1, operand:"Seam::Box::Anchor", replacement:"Anchor", stale:"source" },
  { fixture: "saved import drifts", count:1, operand:"Seam::Box::Anchor", replacement:"Anchor", stale:"dependency" },
  { fixture: "dynamic owner", count:1, operand:"Seam::Box::Anchor", replacement:null, excluded:"dynamic" },
  { fixture: "Module body root", count:1, operand:"Face::Seam::Box::Anchor", replacement:null, excluded:"body-root" },
  { fixture: "file-root control", count:0, operand:"Seam::Box::Anchor", replacement:"Anchor", root:true }
] as const)("#2709 saved intersection line1 $fixture", async row => {
  const { count, operand, replacement } = row;
  const root = "root" in row;
  const excluded = "excluded" in row ? row.excluded : undefined;
  const folder = await mkdtemp(join(realpathSync(tmpdir()), "nui-2709-endpoint-"));
  const path = join(folder, "root.nui");
  const library = join(folder, "library.nui");
  const dependency = "nui 1\nexport module External() {\n  point X = coordinate(x: 20, y: 20)\n}\n";
  const targetName = "Target";
  const options = "defaultOptions" in row ? "" : "extensions" in row ? ", index: 0, extensions: true" : ", index: 0";
  const point = (value: string) => "multiline" in row
    ? `point ${targetName} = intersection(
  line2: ${excluded==="body-root" ? "Face::Guide":"Guide"}${options},
  line1: ${value}
) // exact remainder`
    : `point ${targetName} = intersection(line1: ${value}, line2: ${excluded==="body-root" ? "Face::Guide":"Guide"}${options}) // exact remainder`;
  const sourceFor = (spelling: string) => [
    "nui 1", 'import "./library.nui" as lib', "instance Saved = lib::External()",
    ...(root ? [] : ["module Draft(X: number) {"]),
    ...(excluded === "dynamic" ? ["for i in range(min:0,max:1,step:1) {"] : []),
    "namespace Face {", "line Guide = segment(start:(-110,9),end:(110,9))", "namespace Seam {",
    "line Anchor = segment(start:(-51,0),end:(-51,18))",
    "namespace Box {", `line Anchor = segment(start:(${root ? "4" : "X"},0),end:(${root ? "4" : "X"},18))`,
    ...(!("outsideBox" in row) && !("outsideSeam" in row) && excluded !== "body-root" ? [point(spelling)] : []),
    "}", ...("outsideBox" in row ? [point(spelling)] : []), "}",
    ...("outsideSeam" in row ? [
      ...("self" in row ? [] : ["line Anchor = segment(start:(-71,0),end:(-71,18))"]), "namespace Box {",
      "line Anchor = segment(start:(-81,0),end:(-81,18))", "}", point(spelling)
    ] : []),
    "namespace Sibling {", "line Anchor = segment(start:(-91,0),end:(-91,18))", "}", "}",
    ...(excluded === "dynamic" ? ["}"] : []), ...(excluded === "body-root" ? [point(spelling)] : []),
    ...(root ? [] : ["}", ...Array.from({ length: count }, (_, i) => `instance Draft${i} = Draft(X: ${4 + 10 * i})`)])
  ].join("\n");
  const source = sourceFor(operand);
  let context: ReturnType<typeof setup> | undefined;
  try {
    await writeFile(path, source);
    await writeFile(library, dependency);
    const doc = documentFor(path, `file://${path}`, source);
    doc.languageId = "nui";
    const raw = doc.getText;
    doc.getText = (range?: vscode.Range) => range
      ? raw().slice(doc.offsetAt(range.start), doc.offsetAt(range.end)) : raw();
    const from = source.indexOf(operand, source.indexOf(`point ${targetName} = polar`));
    const caret = "at" in row ? row.at : "interior";
    const at = doc.positionAt(caret === "first" ? from : caret === "terminal" ? from + operand.length :
      caret === "outside" ? source.indexOf("index: 0", source.indexOf(`point ${targetName} = polar`)) + 4 : from + 1);
    const editor = editorFor(doc);
    editor.selection = { anchor: at, active: at, start: at, end: at };
    editor.selections = [editor.selection];
    context = setup(false, editor, [doc], undefined, undefined, activateProductionEntry);
    const host = (await import("./multiDocumentHost")).activeVscodeMultiDocumentHost()!;
    const native = doc as unknown as vscode.TextDocument;
    const current = () => host.diagnosticsStateFor(native);
    const capture = async () => {
      await vi.waitFor(() => expect(current()).toMatchObject({
        status: "current", owner: "multi-document", documentVersion: doc.version,
        snapshot: { compiled: { document: expect.any(Object) }, graph: { valid: true } }
      }));
      const state = current();
      const compiled = state.status === "current" && state.owner === "multi-document" ? state.snapshot.compiled : null;
      if (!compiled || !isLastGoodDslDocument(compiled)) throw new Error("Expected current graph-backed compiler product");
      return compiled;
    };
    const original = await capture();
    const provider = mocks.codeActionRegistrations
      .find(isNuiRefactorRegistration)!.provider as vscode.CodeActionProvider;
    const actions = provider.provideCodeActions(native, undefined as never,
      { diagnostics: [], triggerKind: vscode.CodeActionTriggerKind.Invoke, only: undefined },
      { isCancellationRequested: false } as vscode.CancellationToken) as vscode.CodeAction[];
    const offers = actions.filter(action => action.command?.command === "nuinuiCAD.shortenReference");
    if (!root) expect(actions.some(action => action.command?.command === "nuinuiCAD.expandReference")).toBe(false);
    expect(offers).toHaveLength(replacement ? 1 : 0);
    const before = current();
    const stale = "stale" in row ? row.stale : undefined;
    if (stale === "source") {
      doc.setSourceText(source + "\n// new Source");
      doc.version += 1;
      emitDocumentChange(doc);
    } else if (stale === "dependency") {
      await writeFile(library, dependency.replace("20, y:", "30, y:"));
      expect(current()).toEqual(before);
    }
    await commandHandlerFor("nuinuiCAD.shortenReference")!(
      ...(("palette" in row || ("stale" in row && row.stale === "dependency")) ? [] : offers[0]?.command?.arguments ?? [])
    );
    if (!replacement || stale) {
      expect(editor.edit).not.toHaveBeenCalled();
      expect(doc.getText()).toBe(stale === "source" ? source + "\n// new Source" : source);
      if (stale && replacement) expect(mocks.showInformationMessage).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/^Cannot verify the reference/));
      return;
    }
    expect(editor.edit).toHaveBeenCalledExactlyOnceWith(expect.any(Function), { undoStopBefore: true, undoStopAfter: true });
    expect(editor.editBuilder.replace).toHaveBeenCalledExactlyOnceWith(
      { start: doc.positionAt(from), end: doc.positionAt(from + operand.length) }, replacement
    );
    const [range, newText] = editor.editBuilder.replace.mock.calls[0]!;
    const candidate = source.slice(0, doc.offsetAt(range.start)) + newText + source.slice(doc.offsetAt(range.end));
    expect(candidate).toBe(sourceFor(replacement));
    expect(await readFile(library, "utf8")).toBe(dependency);
    const authorPoint = (compiled: LastGoodDslDocument, spelling: string) => {
      if (root) return null;
      const owner = [...(compiled.moduleSemanticAnalysis?.definitionsByStatementId.values() ?? [])].find(definition => definition.name === "Draft");
      const slot = owner?.bodyStatements.flatMap(entry => entry.geometryReferences).find(site =>
        site.parameterKey === "line1Id" && site.reference.source === spelling && !site.runtimeOnly);
      expect(slot?.reference).toMatchObject({
        role: "lineReference", expectedGeometryKind: "line", resolution: "resolved",
        target: { kind: "sourceGeometry", geometryKind: "line", stagePath: ["final"], identity: { documentId: expect.any(String) } }
      });
      return slot?.reference.target;
    };
    const rust = createRustStdioParityClient(process.cwd(), {
      prebuiltBinaryPath: inject("rustStdioParityBinaryPath" as never) as unknown as string
    });
    try {
      const observe = async (compiled: LastGoodDslDocument, spelling: string) => {
        const { elements, evaluationLimitIndex } = compiled.document;
        const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex });
        const prepared = prepareRustEvaluation(elements, options);
        expect(prepared.rustEligible).toBe(true);
        const lines = elements.filter(element => element.type === "intersectionPoint" && element.name?.split("::").at(-1) === "Target");
        expect(lines).toHaveLength(root ? 1 : count);
        const endpoints = (evaluation: ReturnType<typeof evaluateElementsReference>) => {
          expect(evaluation.errors).toEqual([]);
          return lines.map((element, i) => {
            const value = evaluation.computedGeometry.get(element.id);
            expect(value).toMatchObject({
              kind: "point", x: 4 + 10 * i, y: 9
            });
            return [element.id, value];
          });
        };
        return { author: authorPoint(compiled, spelling), reference: endpoints(evaluateElementsReference(elements, options)),
          native: endpoints(await evaluatePreparedRust(prepared, rust.evaluateInput)) };
      };
      const originalEvidence = await observe(original, operand);
      // Deliver the edit and one native Undo publication through the Host
      // test double, without replacing the fixture's saved dependency.
      for (const [text, spelling, reason] of [[candidate, replacement, undefined], [source, operand, 1]] as const) {
        doc.setSourceText(text);
        doc.version += 1;
        doc.isDirty = true;
        emitDocumentChange(doc, reason);
        expect(doc.getText()).toBe(text);
        expect(await observe(await capture(), spelling)).toEqual(originalEvidence);
      }
    } finally {
      rust.dispose();
    }
  } finally {
    for (const subscription of context?.subscriptions ?? []) subscription.dispose();
    await rm(folder, { recursive: true, force: true });
  }
});

it.each(["warning","multiple","generated","clean","collision","capture","stale-saved","source-error"] as const)(
  "#2914 registered Module path parameter rename preserves unchanged warnings (%s)",async variant=>{
    const folder=await mkdtemp(join(realpathSync(tmpdir()),"nui-2914-"));
    const path=join(folder,"pattern.nui"),dependency=join(folder,"guide.nui");
    const guide=["nui 1","export module Guide(w:number) {",
      "namespace Outline {","line Edge=segment(start:(0,0),end:(w,0))",
      ...(variant==="generated"?["extract Parts(source:Edge,parts:[Whole:start..end])"]:[]),"}",
      variant==="generated"?"export { Path: Outline::Parts.Whole }":"export { Path: Outline::Edge }","}"].join("\n");
    const source=["nui 1",'import "./guide.nui" as guide',
      "module Demo(input: path) {",
      ...(variant==="clean"?[]:["style Unused {","width: 1px,","}"]),
      ...(variant==="multiple"?["namespace Second {","style Unused {","width: 1px,","}","}"]:[]),
      ...(variant==="collision"?["const replacement: number=2"]:[]),
      "namespace Drawing {",
      ...(variant==="capture"?["const replacement: number=2"]:[]),
      "point Out=onLine(from:input#start,ratio:0.5)",
      ...(variant==="source-error"?["point Invalid=from(source:Missing)"]:[]),
      "}","}","example {","instance A=guide::Guide(w:10)","instance B=guide::Guide(w:20)",
      "instance One=Demo(input:A.Path)","instance Two=Demo(input:B.Path)","}"].join("\n");
    let context:ReturnType<typeof setup>|undefined;
    try{
      await writeFile(path,source);await writeFile(dependency,guide);
      const doc=documentFor(path,`file://${path}`,source);doc.languageId="nui";
      const native=doc as unknown as vscode.TextDocument;
      context=setup(false,editorFor(doc),[doc],undefined,undefined,activateProductionEntry);
      const host=(await import("./multiDocumentHost")).activeVscodeMultiDocumentHost()!;
      const settled=(text:string)=>vi.waitFor(async()=>{
        const state=host.diagnosticsStateFor(native);
        if(state.status!=="current"||state.owner!=="multi-document"||state.documentVersion!==doc.version||
          state.snapshot.graph.rootSource.normalizedSource!==text)throw Error("expected current graph");
        const compiled=(await host.languageSemanticSnapshotFor(native))?.compiled;
        if(variant==="source-error")expect(state.snapshot.diagnostics.some(d=>d.severity==="error")).toBe(true);
        else {
          const count=variant==="clean"?0:variant==="multiple"?2:1;
          expect(compiled?.diagnostics.map(d=>[d.code,d.severity])).toEqual(Array.from({length:count},()=>["unused-drawing-style","warning"]));
        }
        return compiled;
      });
      const original=await settled(source);
      const provider=mocks.renameRegistrations[0]!.provider as vscode.RenameProvider;
      const from=source.indexOf("input: path"),caret=doc.positionAt(from+1) as unknown as vscode.Position;
      const replacement="replacement";
      if(variant==="stale-saved")await writeFile(dependency,guide.replace("end:(w,0)","end:(w+1,0)"));
      const rename=()=>Promise.resolve().then(()=>provider.provideRenameEdits(native,caret,replacement,undefined as never));
      if(["collision","capture","stale-saved","source-error"].includes(variant)){
        await expect(rename()).rejects.toThrow();
        expect(doc.getText()).toBe(source);expect(mocks.applyEdit).not.toHaveBeenCalled();return;
      }
      const edit=await rename() as unknown as {replacements:Array<{uri:vscode.Uri;range:vscode.Range;replacement:string}>};
      expect(edit).toBeInstanceOf(vscode.WorkspaceEdit);
      const ranges=edit.replacements.map(row=>{
        expect(row.uri.toString()).toBe(native.uri.toString());
        return [doc.offsetAt(row.range.start),doc.offsetAt(row.range.end),row.replacement] as const;
      }).sort(([a],[b])=>a-b);
      const offsets=[from,source.indexOf("from:input")+"from:".length,source.indexOf("Demo(input:A")+"Demo(".length,source.indexOf("Demo(input:B")+"Demo(".length];
      expect(ranges).toEqual(offsets.map(start=>[start,start+"input".length,replacement]));
      expect(doc.getText()).toBe(source);expect(mocks.applyEdit).not.toHaveBeenCalled();
      const changed=ranges.reduceRight((text,[start,end,word])=>text.slice(0,start)+word+text.slice(end),source);
      doc.setSourceText(changed);doc.version++;doc.isDirty=true;emitDocumentChange(doc);
      const updated=await settled(changed);
      expect(await readFile(path,"utf8")).toBe(source);expect(await readFile(dependency,"utf8")).toBe(guide);
      const client=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
      try{
        const observe=async(compiled:typeof original)=>{
          if(!compiled||!isLastGoodDslDocument(compiled))throw Error("missing executable source");
          const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex}));
          expect(prepared.rustEligible).toBe(true);
          const result=await evaluatePreparedRust(prepared,client.evaluateInput);
          expect(result.errors).toEqual([]);
          const points=[...result.computedGeometry.values()].filter(row=>row.name==="Out");
          expect(points).toEqual(expect.arrayContaining([expect.objectContaining({x:5,y:0}),expect.objectContaining({x:10,y:0})]));
          return [...result.computedGeometry.entries()];
        };
        expect(await observe(updated)).toEqual(await observe(original));
      }finally{await client.dispose();}
    }finally{
      for(const subscription of context?.subscriptions??[])subscription.dispose();
      await rm(folder,{recursive:true,force:true});
    }
  }
);

it.each([["start: A","A"],["end: B","B"],["point: C","C"]])("#2997 S3 const Bézier %s identifies exact leaf and requires its own execution receipt",async(marker,token)=>{
  const folder=realpathSync(await mkdtemp(join(tmpdir(),"nui-2997-owner-")));
  const root=join(folder,"root.nui"),library=join(folder,"lib.nui");
  const source=["nui 1",'import "./lib.nui" as lib',"instance Other=lib::Guide()",
    "module Draft() {","namespace Box {","point A=coordinate(x:0,y:0)","point B=coordinate(x:20,y:0)",
    "point C=coordinate(x:10,y:8)","point D=coordinate(x:11,y:10)",
    "const Work:path=bezier(start: A,end: B,startAngle:30,startLength:3,endAngle:30,endLength:3,intermediates:[knot(point: C,angle:0,incoming:2,outgoing:2)])",
    "path Out=from(source:Work)","}","}","example {","instance Demo=Draft()","}"].join("\n");
  const registry=createOpenDocumentAnalysisRegistry({stagedRootScalarReferenceRoles:true});
  const host=createVscodeModuleMultiDocumentHost(registry,true);
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
  let panel:TestPanel|undefined;
  try{
    await writeFile(root,source);await writeFile(library,"nui 1\nexport module Guide() {\npoint X=coordinate(x:90,y:90)\n}\n");
    const doc=documentFor(root,`file://${root}`,source);doc.languageId="nui";
    const editor=editorFor(doc),from=source.lastIndexOf(marker)+marker.length-token.length,caret=doc.positionAt(from);
    editor.selection={anchor:caret,active:caret,start:caret,end:caret};editor.selections=[editor.selection];
    mocks.evaluateRust=rust.evaluateInput;
    setup(false,editor,[doc],undefined,()=>{registry.start();host.start();},(context,focus)=>{context.subscriptions.push(registry);activate(context,focus,registry);});
    const canvas=panel=openPanelFor(editor);canvas.webview.postMessage.mockResolvedValue(true);
    const receive=messageHandlerFor(canvas);await receive({type:"webviewReady"});
    const native=doc as unknown as vscode.TextDocument;
    await vi.waitFor(()=>expect(host.diagnosticsStateFor(native)).toMatchObject({status:"current",owner:"multi-document"}));
    const semantic=await host.languageSemanticSnapshotFor(native),artifact=semantic?.compiled;
    if(!semantic||!artifact||!isLastGoodDslDocument(artifact))throw Error("missing actual saved graph");
    expect(artifact.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
    const lang=await import("@nuinuicad/nui-language");
    const target=lang.queryDslReferencePickTarget({source:{normalizedSource:source,sourceRevision:semantic.sourceRevision},position:from,semantic});
    expect(target?.range).toEqual({from,to:from+token.length});
    expect(target&&lang.pureConstructionPickTargetRequiresReceipt(artifact,target)).toBe(true);
    const prep=prepareRustEvaluation(artifact.document.elements,buildEvaluationOptions({compiledDocument:artifact,evaluationLimitIndex:undefined}));
    expect(prep.rustEligible).toBe(true);
    const evaluation=await evaluatePreparedRust(prep,rust.evaluateInput);
    expect(evaluation.errors).toEqual([]);
    expect([...evaluation.computedGeometry.values()].some(row=>row.name==="Out")).toBe(true);
    await receive({type:"webviewAuthoritativeDocumentReady",documentVersion:doc.version});
    const old=mocks.showErrorMessage.mock.calls.length;
    const start=await runAndWaitForRegisteredPickStart(canvas,commandHandlerFor("nuinuiCAD.pickReferenceFromCanvas")!).then(publication=>{
      const req=canvas.webview.postMessage.mock.calls.map(([message])=>message as ExtensionToVscodeMessage)
        .findLast(m=>m.type==="referencePickStartRequest"); expect(req).toBe(publication);
      if(!req?.graphSnapshot)throw Error("Missing pure Bézier input receipt");
      return req;
    });
    expect(mocks.showErrorMessage.mock.calls.length).toBe(old);
    expect(start.graphSnapshot?.session.draft.draftReferences).toEqual([{base:token}]);
    expect(start.targetProof?.range).toEqual({from,to:from+token.length});
    expect(doc.getText()).toBe(source);expect(editor.edit).not.toHaveBeenCalled();
  }finally{panel?.dispose();host.dispose();registry.dispose();await rust.dispose();await rm(folder,{recursive:true,force:true});}
});

it.each(["current","module-multiple","example-only","cold","stale-saved","stale-output","selection-changed","conditional-active","conditional-inactive","conditional-else","loop-one","loop-many","module-conditional","module-loop"])("#3084 registered exact generated part Reveal (%s)",withRegisteredHostProof(async mode=>{
  const folder=realpathSync(await mkdtemp(join(tmpdir(),"nui-3084-")));
  const path=join(folder,"root.nui"),dependency=join(folder,"lib.nui");
  const multiple=mode.startsWith("module-"),exampleOnly=mode==="example-only";
  const loop=mode.includes("loop"),inactive=mode==="conditional-inactive";
  const conditional=mode.includes("conditional"),control=loop||conditional;
  const controlLines=loop?[`for i in range(min:0,max:${mode==="loop-one"?0:1},step:1) {`]:
    mode==="conditional-else"?["if (false) {","} else {"]:conditional?[inactive?"if (false) {":"if (true) {"]:[];
  const positive=mode==="current"||multiple||exampleOnly||mode==="cold"||control;
  const source=["nui 1",'import "./lib.nui" as lib',...(multiple?["module Draft() {"]:exampleOnly?["example {"]:[]),
    "namespace G {","point A=coordinate(x:0,y:0)",
    "point B=coordinate(x:50,y:0)","point Mid=coordinate(x:25,y:0)","instance I=lib::M()",
    "line L=from(source:I.Edge)",...controlLines,"extract Work(source:L,parts:[Lower:start..Mid,Upper:Mid..end])",
    "transformCopy Other(startPoint:A,endPoint:B,parts:[Copy:L,Dot:A])","move Work.Upper(from:A,to:Mid)",...(control?["}"]:[]),
    "}",...(multiple?["}","instance One=Draft()","instance Two=Draft()"]:exampleOnly?["}","point Printer=coordinate(x:3,y:4)","group GP=[Printer]"]:["group GP=G::*"]),
    "layout Printed {",multiple?"place One(at:(0,0))":"place GP(at:(0,0))","}",
    "print S(layout:Printed,layers:[default],paper:a4,orientation:portrait,overlap:0)"].join("\n");
  const library="nui 1\nexport module M() {\nline Edge=segment(start:(0,0),end:(50,0))\nexport { Edge }\n}";
  await writeFile(path,source);await writeFile(dependency,library);
  const doc=documentFor(path,"file://"+path,source);doc.languageId="nui";
  const editor=editorFor(doc);
  const host=createVscodeModuleMultiDocumentHost();
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
  mocks.evaluateRust=rust.evaluateInput;
  const context=setup(false,editor,[doc],undefined,()=>host.start());
  try{
    const state=await waitForRegisteredSourceDiagnostics(host,doc,source);
    if(state.owner!=="multi-document")throw Error("Missing saved graph");
    const graph=state.snapshot;
    expect(graph.diagnostics).toEqual([]);
    const compiled=graph.compiled!;
    const elements=compiled.document!.elements;
    const expectedIds=(name:string)=>elements.filter(element=>element.name===name).map(element=>element.id);
    for(const part of ["Lower","Upper","Copy","Dot"])expect(expectedIds(part)).toHaveLength(multiple?2:1);
    const focus=(part:string)=>{
      mocks.activeTextEditor=editor;mocks.activeTabInput=new mocks.TabInputText(doc.uri);
      const at=doc.positionAt(source.indexOf(part+":")+1);
      editor.selection={anchor:at,active:at,start:at,end:at};editor.selections=[editor.selection];
    };
    const output=openOutputPreviewPanelFor(editor),receiveOutput=messageHandlerFor(output);
    await receiveOutput({type:"webviewReady"});
    await receiveOutput({type:"webviewAuthoritativeDocumentReady",documentVersion:doc.version});
    const outputMessages=()=>output.webview.postMessage.mock.calls.map(([message])=>message as ExtensionToVscodeMessage);
    if(mode==="current"||multiple||control)for(const part of ["Lower","Upper","Copy","Dot"]){
      focus(part);const before=outputMessages().length;await commandHandlerFor("nuinuiCAD.revealInOutputPreview")!();
      const req=await vi.waitFor(()=>{
        const message=outputMessages().slice(before).find(m=>m.type==="outputPreviewReveal");
        if(!message)throw Error("Missing exact printed part");return message;
      });
      expect(req).toMatchObject({runtimeTarget:{runtimeElementIds:expectedIds(part)}});
    }
    if(exampleOnly){
      focus("Upper");const before=outputMessages().length,errors=mocks.showErrorMessage.mock.calls.length;
      await commandHandlerFor("nuinuiCAD.revealInOutputPreview")!();
      expect(outputMessages().slice(before).filter(m=>m.type==="outputPreviewReveal")).toEqual([]);
      expect(mocks.showErrorMessage.mock.calls.length).toBeGreaterThan(errors);
    }
    if(mode==="stale-output"){
      const {fingerprintFor}=await import("./scalarInspectionSavedFiles");
      const changedLibrary=library.replace("(50,0)","(60,0)");
      const fingerprint=(text:string)=>fingerprintFor(new TextEncoder().encode(text));
      const publicationFor=(text:string)=>outputMessages().findLast(message=>
        message.type==="multiDocumentGraphPublication"&&message.status==="current"&&!!message.outputPreview?.sourceEditing&&
        message.graph.dependencyFingerprints.some(row=>row.documentId==="file://"+dependency&&row.savedSourceFingerprint===fingerprint(text))&&
        message.graph.nodes.some(row=>row.documentId==="file://"+dependency&&row.source.kind==="dependency-saved"&&row.source.normalizedSource===text));
      const old=await vi.waitFor(()=>{
        const value=publicationFor(library);
        if(!value||value.type!=="multiDocumentGraphPublication"||value.status!=="current")throw Error("Missing exact initial saved output publication");
        return value;
      });
      const authority=(publication:typeof old)=>({
        hostDocumentUri:publication.hostDocumentUri,documentVersion:publication.documentVersion,
        graphRevision:publication.graph.revision,rootSourceRevision:publication.graph.rootSource.sourceRevision
      });
      const {outputPreviewCandidatesFor}=await import("../../src/vscode/outputPreviewSelection");
      const currentOutputKey=()=>{
        const current=host.diagnosticsStateFor(doc as unknown as vscode.TextDocument);
        if(current.status!=="current"||current.owner!=="multi-document")throw Error("Missing current output source");
        const snapshot=current.snapshot.formalOutput??current.snapshot;
        const candidates=snapshot.compiled&&outputPreviewCandidatesFor(source,snapshot.compiled);
        if(!candidates||candidates.length!==1||candidates[0]?.kind!=="print")throw Error("Missing unique print S owner");
        const candidate=candidates[0];
        return candidate.key;
      };
      const oldKey=currentOutputKey();
      const plan=async(publication:typeof old,requestId:number,expected:number)=>{
        await receiveOutput({type:"outputPreviewPlanRequest",requestId,graphAuthority:authority(publication),outputKey:currentOutputKey()});
        const reply=outputMessages().findLast(message=>message.type==="outputPreviewPlanResult"&&message.requestId===requestId);
        if(reply?.type!=="outputPreviewPlanResult"||!("plan" in reply))throw Error("Missing exact native printed plan: "+JSON.stringify(reply));
        expect(reply.graphAuthority).toEqual(authority(publication));
        const line=reply.plan.drawables.find(drawable=>drawable.kind==="line"&&drawable.name==="L");
        if(!line||line.kind!=="line")throw Error("Missing imported line L in actual physical plan");
        expect(Math.hypot(line.end.x-line.start.x,line.end.y-line.start.y)).toBeCloseTo(expected);
      };
      await plan(old,30840,50);
      focus("Dot");const before=outputMessages().length;
      // The command owns the old, materialized graph before the dependency
      // edit. Gate its saved-byte check rather than racing background graph
      // publication: a fresh rebuilt graph is allowed to Reveal later.
      const read=vscode.workspace.fs.readFile.bind(vscode.workspace.fs);
      let release!:()=>void,entered=false;
      const gate=new Promise<void>(resolve=>{release=resolve});
      const readSpy=vi.spyOn(vscode.workspace.fs,"readFile").mockImplementation(async uri=>{
        if(uri.fsPath===dependency){entered=true;await gate;}
        return read(uri);
      });
      let pending:Promise<unknown>|undefined;
      try{
        pending=Promise.resolve(commandHandlerFor("nuinuiCAD.revealInOutputPreview")!());
        await vi.waitFor(()=>expect(entered).toBe(true));
        expect(outputMessages().slice(before).filter(m=>m.type==="outputPreviewReveal")).toEqual([]);
        await writeFile(dependency,changedLibrary);
        release();await pending;
      }finally{release();try{await pending;}finally{readSpy.mockRestore();}}
      expect(outputMessages().slice(before).filter(m=>m.type==="outputPreviewReveal")).toEqual([]);
      const fresh=await vi.waitFor(()=>{
        const value=publicationFor(changedLibrary);
        if(!value||value.type!=="multiDocumentGraphPublication"||value.status!=="current")throw Error("Missing exact rebuilt saved output publication");
        return value;
      });
      expect(fresh.graph.revision).toBeGreaterThan(old.graph.revision);
      await receiveOutput({type:"outputPreviewPlanRequest",requestId:30841,graphAuthority:authority(old),outputKey:oldKey});
      expect(outputMessages().findLast(m=>m.type==="outputPreviewPlanResult"&&m.requestId===30841)).toMatchObject({error:expect.any(String)});
      await plan(fresh,30842,60);
      focus("Dot");const freshBefore=outputMessages().length;
      await commandHandlerFor("nuinuiCAD.revealInOutputPreview")!();
      const reveal=await vi.waitFor(()=>{
        const value=outputMessages().slice(freshBefore).find(m=>m.type==="outputPreviewReveal");
        if(!value)throw Error("Missing Reveal of exact rebuilt output");
        return value;
      });
      const rebuilt=host.diagnosticsStateFor(doc as unknown as vscode.TextDocument);
      if(rebuilt.status!=="current"||rebuilt.owner!=="multi-document")throw Error("Missing rebuilt source graph");
      const rebuiltElements=(rebuilt.snapshot.formalOutput??rebuilt.snapshot).compiled!.document!.elements;
      const rebuiltDotIds=rebuiltElements.filter(element=>element.name==="Dot").map(element=>element.id);
      expect(rebuiltDotIds).toHaveLength(1);
      expect(reveal).toMatchObject({graphAuthority:authority(fresh),runtimeTarget:{kind:"geometry",runtimeElementIds:rebuiltDotIds}});
      expect(doc.getText()).toBe(source);return;
    }
    if(mode==="cold"){
      focus("Upper");
      await commandHandlerFor("nuinuiCAD.revealInCanvas")!();
    }
    const canvas=mode==="cold"?await vi.waitFor(()=>{const open=mocks.panels.find(panel=>panel.viewType==="nuinuiCAD.canvas");
      if(!open)throw Error("Reveal did not open Canvas");return open;}):openPanelFor(editor),receive=messageHandlerFor(canvas);
    await receive({type:"webviewReady"});
    await receive({type:"webviewAuthoritativeDocumentReady",documentVersion:doc.version});
    const messages=()=>canvas.webview.postMessage.mock.calls.map(([message])=>message as ExtensionToVscodeMessage);
    if(mode==="cold") {
      const request=await vi.waitFor(()=>{
        const message=messages().find(m=>m.type==="canvasNavigationRequest");
        if(!message)throw Error("Missing cold navigation");return message;
      });
      expect(request).toMatchObject({runtimeProjection:{candidates:expectedIds("Upper"),ownerCandidates:[]}});
    }
    const publication=await vi.waitFor(()=>{
      const p=messages().findLast(m=>m.type==="multiDocumentGraphPublication"&&m.status==="current"&&m.canvasRuntime);
      if(!p||p.type!=="multiDocumentGraphPublication"||p.status!=="current"||!p.canvasRuntime)throw Error("Missing Canvas graph");
      return p;
    });
    const prepared=publication.canvasRuntime!.preparedRustEvaluation;
    expect(prepared.rustEligible).toBe(true);
    await receive({type:"rustEvaluationRequest",id:3084,input:prepared.input,canvasGraphIdentity:{
      hostDocumentUri:String(publication.graph.rootDocumentId),documentVersion:doc.version,
      graphRevision:publication.graph.revision,sourceRevision:publication.graph.rootSource.sourceRevision}});
    const evaluated=await vi.waitFor(()=>{
      const message=messages().find(m=>m.type==="rustEvaluationResponse"&&m.id===3084);
      if(message?.type!=="rustEvaluationResponse")throw Error("Missing native response");return message;
    });
    const evaluation=evaluationPayloadToResult(evaluated.payload as EvaluationPayload);
    expect(evaluation.errors).toEqual([]);
    const {runtimeOccurrenceIdsFor}=await import("../../src/model/runtimeOccurrence");
    const {canvasPresentationEligibleElementIds}=await import("../../src/geometry/canvasDrawingBounds");
    const {projectCanvasLayerPresentation}=await import("../../src/model/canvasLayerPresentation");
    const rows=evaluation.forGroupGeneratedRows??[],elementById=new Map(elements.map(row=>[row.id,row]));
    const evaluatedIds=(part:string)=>loop?rows.filter(row=>expectedIds(part).includes(row.templateElementId)).map(row=>{
      expect(runtimeOccurrenceIdsFor(elementById.get(row.templateElementId)!,elementById,row)).not.toBeNull();
      return row.generatedElementId;
    }):inactive?[]:expectedIds(part);
    for(const part of ["Lower","Upper","Copy","Dot"]){
      const ids=evaluatedIds(part);
      expect(ids).toHaveLength(inactive?0:(multiple?2:1)*(loop&&mode!=="loop-one"?2:1));
      for(const id of ids)expect(evaluation.computedGeometry.has(id)).toBe(true);
    }
    for(const id of evaluatedIds("Upper"))expect(evaluation.computedGeometry.get(id)).toMatchObject({start:{x:50,y:0},end:{x:75,y:0}});
    for(const id of evaluatedIds("Dot"))expect(evaluation.computedGeometry.get(id)).toMatchObject({x:50,y:0});
    if(multiple||control){
      const {buildOutputPlan}=await import("../../src/output/outputCore");
      const {resolveOutputPreviewReveal}=await import("../../src/output/outputPreviewReveal");
      if(!isLastGoodDslDocument(compiled))throw Error("Missing compiled output");
      const plan=buildOutputPlan({compiledDocument:compiled,output:compiled.document.printOutputs[0]!,evaluation});
      for(const name of ["Upper","Copy"]){
        const ids=expectedIds(name);
        const target=outputMessages().find(m=>m.type==="outputPreviewReveal"&&
          m.runtimeTarget?.kind==="geometry"&&m.runtimeTarget.runtimeElementIds.includes(ids[0]!));
        if(target?.type!=="outputPreviewReveal"||!target.runtimeTarget)throw Error("Missing registered output target");
        const revealed=resolveOutputPreviewReveal({target:target.runtimeTarget,elements,plans:[plan],selectedOutputKey:null});
        if(inactive){expect(revealed).toEqual({status:"failed",reason:"no-containing-output"});continue;}
        expect(revealed.status).toBe("resolved");
        if(revealed.status!=="resolved")throw Error("No printed target");
        const drawn=loop?rows.filter(row=>row.templateElementId===ids[0]).map(row=>row.generatedElementId):[ids[0]];
        expect([...new Set(revealed.highlightedDrawables.map(row=>row.elementId))]).toEqual(drawn);
      }
    }
    if(positive)for(const part of ["Lower","Upper","Copy","Dot"]){
      focus(part);const before=messages().length;await commandHandlerFor("nuinuiCAD.revealInCanvas")!();
      const req=await vi.waitFor(()=>{
        const message=messages().slice(before).find(m=>m.type==="canvasNavigationRequest");
        if(!message)throw Error("Missing exact Canvas part");return message;
      });
      expect(req).toMatchObject({runtimeProjection:{candidates:expectedIds(part),ownerCandidates:[]}});
      const {isDslRevealRuntimeSemanticProjection}=await import("@nuinuicad/nui-language");
      const {queryDslCanvasRevealRuntimeSemantic}=await import("../../src/dsl/dslCanvasRevealRuntime");
      if(req.type!=="canvasNavigationRequest"||req.sourceTarget?.kind!=="semantic"||
        !("runtimeProjection" in req)||!isDslRevealRuntimeSemanticProjection(req.runtimeProjection))throw Error("Missing exact semantic navigation");
      const layers=projectCanvasLayerPresentation({compiledDocument:compiled,elements,evaluation,moduleMaterialization:compiled.moduleMaterialization,sourceVisibility:true});
      const eligible=canvasPresentationEligibleElementIds({elements,evaluation,showCanvasPoints:true,canvasLayerPresentation:layers});
      const presentation={elements,effectiveVisibleElementIds:eligible,effectiveEnabledElementIds:eligible,selectionEligibleElementIds:eligible};
      const result=queryDslCanvasRevealRuntimeSemantic(req.sourceTarget,req.runtimeProjection,presentation);
      // Loop instances are read-only generated occurrences, not ordinary
      // Canvas selection IDs. No ordinal or sibling can substitute for them.
      if(inactive||loop)expect(result).toEqual({status:"failed",reason:"no-revealable-runtime-target"});
      else expect(result).toMatchObject({status:"resolved",runtimeElementIds:expectedIds(part),degradations:[]});
      expect(queryDslCanvasRevealRuntimeSemantic(req.sourceTarget,req.runtimeProjection,
        {...presentation,effectiveVisibleElementIds:new Set([...eligible].filter(id=>!expectedIds(part).includes(id)))}))
        .toEqual({status:"failed",reason:"no-revealable-runtime-target"});
    }else{
      focus("Upper");
      const before=messages().length,errors=mocks.showErrorMessage.mock.calls.length;
      const verify=host.verifySavedPickGraph.bind(host);
      let observed=false,verifiedRevision:number|undefined,changedSaved=false,refusedSaved=false;
      let beginVerify!:()=>void,releaseVerify!:()=>void;
      const started=new Promise<void>(resolve=>{beginVerify=resolve;});
      const gate=new Promise<void>(resolve=>{releaseVerify=resolve;});
      vi.spyOn(host,"verifySavedPickGraph").mockImplementationOnce(async (...args)=>{
        observed=true;verifiedRevision=args[1].graphRevision;
        beginVerify();await gate;
        if(mode==="stale-saved"){
          // Change the real saved dependency after the command captured the
          // graph it will verify, not in a race with background publication.
          await writeFile(dependency,library.replace("(50,0)","(60,0)"));
          changedSaved=true;
          const fence=await verify(...args);
          refusedSaved=!fence?.();return fence;
        }
        const fence=await verify(...args);focus("Dot");return fence;
      });
      // The command returns its actual navigation/refusal lifecycle. Waiting
      // for an arbitrary notification deadline masked unfinished requests.
      let completed=false;
      const completion=Promise.resolve(commandHandlerFor("nuinuiCAD.revealInCanvas")!()).then(()=>{completed=true;});
      try{
        expect(await Promise.race([started.then(()=>"verification"),completion.then(()=>"completed")])).toBe("verification");
        expect(completed).toBe(false);
      }finally{releaseVerify();}
      await completion;
      expect(observed).toBe(true);
      expect(verifiedRevision).toBe(publication.graph.revision);
      if(mode==="stale-saved")expect({changedSaved,refusedSaved}).toEqual({changedSaved:true,refusedSaved:true});
      expect(mocks.showErrorMessage.mock.calls.length).toBeGreaterThan(errors);
      expect(messages().slice(before).filter(m=>m.type==="canvasNavigationRequest")).toEqual([]);
    }
    expect(doc.getText()).toBe(source);expect(editor.edit).not.toHaveBeenCalled();
  }finally{
    for(const subscription of context.subscriptions)subscription.dispose();
    await rust.dispose();await rm(folder,{recursive:true,force:true});
  }
}));

it.each(["source","right","left","start","end","line","point","saved","endpoint","label","parts","cancel","selection","version","dependency"] as const)(
  "#3027 registered generated input copy (%s)",withRegisteredHostProof(async mode=>{
  const folder=await mkdtemp(join(realpathSync(tmpdir()),"nui-3027-saved-"));
  const path=join(folder,"pattern.nui"),library=join(folder,"library.nui");
  const provider=["nui 1","export module Producer(Origin:point) {","line Edge=segment(start:Origin,end:(50,0))","export { Edge }","}"].join("\n");
  const source=["nui 1",'import "./library.nui" as lib',"namespace G {","namespace Inner {",
    "point A=coordinate(x:0,y:0)","point B=coordinate(x:50,y:0)","point C=coordinate(x:0,y:20)","point Mid=coordinate(x:25,y:0)",
    "instance Source=lib::Producer(Origin:A)","line L=from(source: Source.Edge)",
    "extract Work(source: L,parts:[Lower:start..Mid,Upper:Mid..end])",
    "transformCopy Other(startPoint: A,endPoint: C,parts:[Copy: L,Dot: A,Saved: Source.Edge,Tip: L#end])",
    "move L(from:A,to:C)","}","}"].join("\n");
  const cases={
    source:["source: L,parts",8,"L","Work","Lower","source"],
    right:["start..Mid",7,"Mid","Work","Lower","right"],
    left:["Upper:Mid",6,"Mid","Work","Upper","left"],
    start:["startPoint: A",12,"A","Other","Copy","startPoint"],
    end:["endPoint: C",10,"C","Other","Copy","endPoint"],
    line:["Copy: L",6,"L","Other","Copy","source"],
    point:["Dot: A",5,"A","Other","Dot","source"],
    saved:["Saved: Source.Edge",7,"Source.Edge","Other","Saved","source"],
    endpoint:["Tip: L#end",5,"L#end","Other","Tip","source"],
    label:["source: L,parts",8,"L","Work","Lower","source"],
    parts:["parts:[Lower",0,"L","Work","Lower","source"],
    cancel:["source: L,parts",8,"L","Work","Lower","source"],
    selection:["Copy: L",6,"L","Other","Copy","source"],
    version:["Dot: A",5,"A","Other","Dot","source"],
    dependency:["Saved: Source.Edge",7,"Source.Edge","Other","Saved","source"]
  } as const;
  const [token,offset,operand,head,part,field]=cases[mode];
  const start=source.indexOf(token)+offset;
  let context:ReturnType<typeof setup>|undefined;
  try{
    await writeFile(path,source);await writeFile(library,provider);
    const doc=documentFor(path,`file://${path}`,source);doc.languageId="nui";
    const editor=editorFor(doc);
    const at=doc.positionAt(mode==="label"?source.indexOf(token)+2:start);
    editor.selection={anchor:at,active:at,start:at,end:at};editor.selections=[editor.selection];
    context=setup(false,editor,[doc],undefined,undefined,activateProductionEntry);
    const host=(await import("./multiDocumentHost")).activeVscodeMultiDocumentHost()!;
    await waitForRegisteredSourceDiagnostics(host,doc,source);
    const compiled=(await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument))!.compiled;
    expect(compiled.diagnostics).toEqual([]);
    const typedTarget=(c:typeof compiled)=>{
      const hi=c.statements.findIndex(s=>s.kind==="extract"&&s.name===head);
      const member=c.statements.findIndex(s=>s.kind==="element"&&s.extractPart?.declarationIndex===hi&&s.name===part);
      const value=(c.moduleSemanticAnalysis??c.sourceSemanticAnalysis!)?.geometryValuesByStatementIndex.get(member)?.construction;
      const reference=value?.kind==="extractInterval"?
        field==="source"?value.source:field==="left"?value.left:value.right:
        value?.kind==="transformCopy"?field==="source"?value.source:field==="startPoint"?value.startPoint:value.endPoint:null;
      if(!reference||typeof reference==="string"||!reference.target)throw Error("No exact typed generated input");
      const target=reference.target;
      // Source span changes when the equivalent spelling is inserted; the
      // symbolic receiver, published definition, stage and endpoint may not.
      if(target.kind==="deferredModuleExport")return {kind:target.kind,instanceIdentity:target.instanceIdentity,
        exportedIdentity:target.exportedIdentity,exportName:target.exportName,pointKey:target.pointKey,stagePath:target.stagePath};
      return target;
    };
    const originalTarget=typedTarget(compiled);
    const full="::G::Inner::"+operand;
    const version=doc.version,commands=mocks.executeCommand.mock.calls.length;
    mocks.writeReferenceClipboard.mockClear();mocks.showQuickPick.mockClear();
    mocks.showQuickPick.mockImplementation(async(items:readonly {text?:string}[])=>{
      expect(items.flatMap(x=>x.text?[x.text]:[])).toEqual([full,"G::Inner::"+operand,"Inner::"+operand,operand,
        ...(mode==="endpoint"?["::G::Inner::L"]:[])]);
      if(mode==="dependency")await writeFile(library,provider.replace("50,0","52,0"));
      if(mode==="version")doc.version++;
      if(mode==="selection"){
        const beginning=doc.positionAt(0);
        editor.selection={anchor:beginning,active:beginning,start:beginning,end:beginning};editor.selections=[editor.selection];
      }
      return mode==="cancel"?undefined:items.find(item=>item.text===full);
    });
    await commandHandlerFor("nuinuiCAD.copySourceGeometryReference")!();
    const positive=!["parts","cancel","selection","version","dependency"].includes(mode);
    expect(mocks.showQuickPick).toHaveBeenCalledTimes(mode==="parts"?0:1);
    expect(mocks.writeReferenceClipboard.mock.calls).toEqual(positive?[[full]]:[]);
    expect(doc.version).toBe(version+Number(mode==="version"));expect(doc.getText()).toBe(source);
    expect(await readFile(path,"utf8")).toBe(source);
    expect(editor.edit).not.toHaveBeenCalled();expect(mocks.createWebviewPanel).not.toHaveBeenCalled();expect(mocks.createCustomEditorPanel).not.toHaveBeenCalled();
    const invoked=mocks.executeCommand.mock.calls.slice(commands).map(([name])=>name);
    expect(invoked).not.toContain("undo");expect(invoked).not.toContain("redo");
    if(positive){
      expect(source.slice(start,start+operand.length)).toBe(operand);
      const pasted=source.slice(0,start)+(source[start-1]===":"?" ":"")+full+source.slice(start+operand.length);
      doc.setSourceText(pasted);doc.version++;emitDocumentChange(doc,1);
      await waitForRegisteredSourceDiagnostics(host,doc,pasted);
      const next=(await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument))!.compiled;
      expect(next.diagnostics).toEqual([]);
      expect(typedTarget(next)).toEqual(originalTarget);
    }
  }finally{
    for(const subscription of context?.subscriptions??[])subscription.dispose();
    await rm(folder,{recursive:true,force:true});
  }
}));

it.each(["occurrence","collection","record","extract","endpoint","outside","dynamic","collection-outside","collection-dynamic","consumer-collection","consumer-carry","consumer-both"] as const)(
  "#3027 registered existing static input composition (%s)",withRegisteredHostProof(async mode=>{
  const folder=await mkdtemp(join(realpathSync(tmpdir()),"nui-3027-composed-"));
  const path=join(folder,"pattern.nui"),library=join(folder,"library.nui");
  const dependency=["nui 1","export module Producer() {","line Edge=segment(start:(0,0),end:(50,0))","export { Edge }","}"].join("\n");
  const token=mode==="record"?"Rec.l":mode==="collection"||mode==="extract"?"Lines[0]":
    mode==="collection-outside"?"Lines[1]":mode==="collection-dynamic"?"Lines[idx]":
    mode==="outside"?"Mark[2]":mode==="dynamic"?"Mark[idx]":mode==="endpoint"?"Mark[1]#end":"Mark[1]";
  const excluded=["outside","dynamic","collection-outside","collection-dynamic"].includes(mode);
  const form=mode==="extract"?"extract Work(source: "+token+",parts:[Edge:start..end])":
    mode==="endpoint"?"transformCopy Work(startPoint: "+token+",parts:[Edge:L])":
    "transformCopy Work(startPoint:A,parts:[Edge: "+token+"])";
  const consumer=mode==="consumer-collection"?"for j in Ns {":mode==="consumer-carry"?"for j in range(min:0,max:1,step:1) carry Prev:point=A {":
    mode==="consumer-both"?"for j in Ns carry Prev:point=A {":null;
  const source=["nui 1",'import "./library.nui" as lib',"record R(l:line)","namespace G {",
    "point A=coordinate(x:0,y:0)","instance I=lib::Producer()","line L=from(source: I.Edge)",
    "const Lines:line[]=[L]","const Rec:R=R(l:L)","const idx:number=0",
    "for i in range(min:0,max:1,step:1) {","line Mark=segment(start:(i*10,0),end:(i*10+5+i,0))","}",
    ...(mode==="consumer-collection"||mode==="consumer-both"?["const Ns:number[]=[0,1]"]:[]),
    ...(consumer?[consumer]:[]),form,...(mode==="consumer-carry"||mode==="consumer-both"?["next Prev=A"]:[]),
    ...(consumer?["}"]:[]),"}"].join("\n");
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
  let context:ReturnType<typeof setup>|undefined;
  try{
    await writeFile(path,source);await writeFile(library,dependency);
    const doc=documentFor(path,`file://${path}`,source);doc.languageId="nui";
    const editor=editorFor(doc),native=doc as unknown as vscode.TextDocument;
    const start=source.indexOf(form)+form.indexOf(token);
    const caret=doc.positionAt(start+Math.floor(token.length/2));
    editor.selection={anchor:caret,active:caret,start:caret,end:caret};editor.selections=[editor.selection];
    context=setup(false,editor,[doc],undefined,undefined,activateProductionEntry);
    const host=(await import("./multiDocumentHost")).activeVscodeMultiDocumentHost()!;
    const capture=async(text:string)=>{
      const state=await waitForRegisteredSourceDiagnostics(host,doc,text);
      expect(state.owner==="multi-document"?state.snapshot.diagnostics:state).toEqual([]);
      const compiled=(await host.languageSemanticSnapshotFor(native))!.compiled;
      if(!isLastGoodDslDocument(compiled))throw Error("Missing exact generated input graph");
      return compiled;
    };
    const original=await capture(source);
    const observe=async(compiled:LastGoodDslDocument,ordinal=1)=>{
      const elements=compiled.document.elements;
      const prepared=prepareRustEvaluation(elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex}));
      expect(prepared.rustEligible).toBe(true);
      const result=await evaluatePreparedRust(prepared,rust.evaluateInput);
      expect(result.errors).toEqual([]);
      const member=compiled.statements.findIndex(s=>s.kind==="element"&&s.name==="Edge"&&s.extractPart);
      const templateId=compiled.statementMap!.elementIdByStatementIndex.get(member);
      const edge=elements.find(row=>row.id===templateId)!;
      expect(edge).toMatchObject({name:"Edge",type:"materializedPath"});
      const rows=result.forGroupGeneratedRows?.filter(row=>row.templateElementId===edge.id)??[];
      const geometry=consumer?rows.map(row=>result.computedGeometry.get(row.generatedElementId)):result.computedGeometry.get(edge.id);
      if(consumer){
        expect(rows).toHaveLength(2);
        expect(geometry).toEqual([expect.objectContaining({kind:"offsetLine"}),expect.objectContaining({kind:"offsetLine"})]);
      }else expect(geometry).toBeDefined();
      const analysis=compiled.moduleSemanticAnalysis??compiled.sourceSemanticAnalysis!;
      const construction=analysis.geometryValuesByStatementIndex.get(member)?.construction;
      const reference=construction?.kind==="extractInterval"?construction.source:construction?.kind==="transformCopy"?
        mode==="endpoint"?construction.startPoint:construction.source:null;
      const target=reference?.target;
      if(mode==="record")expect(target).toMatchObject({kind:"recordFieldValue",fieldName:"l"});
      else if(mode==="collection"||mode==="extract")expect(target).toMatchObject({kind:"collectionIndex",index:{ast:{kind:"numberLiteral",value:0}}});
      else{
        expect(target).toMatchObject({kind:"forGroupOccurrence",index:{ast:{kind:"numberLiteral",value:ordinal}},...mode==="endpoint"?{pointKey:"end"}:{}});
        const mark=elements.find(row=>row.name==="Mark")!;
        const rows=result.forGroupGeneratedRows!.filter(row=>row.templateElementId===mark.id);
        expect(rows).toHaveLength(2);
        expect(result.computedGeometry.get(rows[1]!.generatedElementId)).toMatchObject({start:{x:10,y:0},end:{x:16,y:0}});
      }
      return geometry;
    };
    const before=excluded?undefined:await observe(original);
    const version=doc.version,full="::G::"+token;
    mocks.writeReferenceClipboard.mockClear();mocks.showQuickPick.mockClear();
    mocks.showQuickPick.mockImplementation(async(items:readonly {text?:string}[])=>{
      expect(items.flatMap(row=>row.text?[row.text]:[])).toEqual([full,"G::"+token,token,...mode==="endpoint"?["::G::Mark[1]"]:[]]);
      return items.find(row=>row.text===full);
    });
    await commandHandlerFor("nuinuiCAD.copySourceGeometryReference")!();
    expect(mocks.showQuickPick).toHaveBeenCalledTimes(excluded?0:1);
    expect(mocks.writeReferenceClipboard.mock.calls).toEqual(excluded?[]:[[full]]);
    expect(doc.version).toBe(version);expect(doc.getText()).toBe(source);
    expect(editor.edit).not.toHaveBeenCalled();expect(mocks.createWebviewPanel).not.toHaveBeenCalled();expect(mocks.createCustomEditorPanel).not.toHaveBeenCalled();
    if(!excluded){
      const pasted=source.slice(0,start)+full+source.slice(start+token.length);
      doc.setSourceText(pasted);doc.version++;emitDocumentChange(doc,1);
      expect(await observe(await capture(pasted))).toEqual(before);
      if(mode==="occurrence"){
        // Wrong occurrence is a different physical generated result, even
        // though both rows have the same authored name.
        const wrong=pasted.replace(full,"::G::Mark[0]");
        doc.setSourceText(wrong);doc.version++;emitDocumentChange(doc,1);
        expect(await observe(await capture(wrong),0)).not.toEqual(before);
      }
    }
    expect(await readFile(path,"utf8")).toBe(source);
  }finally{
    for(const subscription of context?.subscriptions??[])subscription.dispose();
    await rust.dispose();await rm(folder,{recursive:true,force:true});
  }
}));


it.each(["nested-root","local-module","saved-module","local-with-saved","local-with-saved-reads"] as const)("#2056 S1 ordered generated declaration Reveal through registered Host: %s", async testCase => {
  // The combined external/local graph has the largest serial native workload.
  // Give its declaration/receipt and read/lifecycle oracles independent 25s
  // budgets, with a fresh real Host and the same exact fixture in each lane.
  // Other S1 scenarios retain their original complete sequence.
  const readsOnly=testCase==="local-with-saved-reads";
  const declarationsOnly=testCase==="local-with-saved";
  const scenario=readsOnly?"local-with-saved":testCase;
  const external=scenario==="saved-module"||scenario==="local-with-saved";
  const localModule=scenario==="local-module"||scenario==="local-with-saved";
  const folder = realpathSync(await mkdtemp(join(tmpdir(), "nui-2614-host-")));
  const root = join(folder, "root.nui");
  const body=[
    `${scenario==="saved-module"?"export ":""}module Selected(N:number,I:number) {`,
    " layer BodyLines",
    " for i in range(min:0,max:1,step:1) {",
    "  for j in range(min:0,max:1,step:1) {",
    "   line L in BodyLines=segment(start:(N+i*10+j,0),end:(N+i*10+j,10))",
    "  }",
    " }",
    " line UseInside=from(source:L[I])",
    " const BodyLength:number=L[I]#length",
    " const BodyValue:line=L[I]",
    " line BodyValueUse=from(source:BodyValue)",
    " point NumericBody=coordinate(x:L[I]#length,y:N+800)",
    " for k in range(min:0,max:1,step:1){",
    "  const LocalLength:number=L[k]#length",
    "  point LocalRead=coordinate(x:LocalLength,y:N+900+k)",
    " }",
    " for k in range(min:0,max:1,step:1) carry BodyCarry:number=L[2]#length {",
    "  next BodyCarry=BodyCarry+L[k]#length+lineAngle(L[k]#start,L[3-k]#end)",
    " }",
    " point BodyCarryRead=coordinate(x:BodyCarry,y:N+950)",
    " export { Dynamic:L[I], Fixed:L[1+1], Unused:L[0], layer BodyLines }",
    "}"
  ];
  const library=scenario==="local-with-saved"
    ? ["nui 1","export module Neighbor() {","for i in range(min:0,max:1,step:1) {",
       "line L=segment(start:(500+i,0),end:(500+i,10))","}","}"].join("\n")
    : ["nui 1",...body].join("\n");
  const source=[
    "nui 1",
    ...(external?['import "./lib.nui" as lib']:[]),
    ...(localModule?body:[]),
    ...(localModule?["module GeneratedProvider(I:number,N:number){","for j in range(min:0,max:2,step:1){",
      "line Member=segment(start:(N+j*10,0),end:(N+j*10,10))","}",
      "export { Generated:Member[I] }","}",
      "for z in range(min:0,max:2,step:1){","instance G=GeneratedProvider(I:z,N:7000+z*100)","}"]:[]),
    ...(scenario==="local-with-saved"?["instance Foreign=lib::Neighbor()"]:[]),
    "line Normal=segment(start:(0,0),end:(80,0))",
    "for i in range(min:0,max:1,step:1) {",
    " for j in range(min:0,max:1,step:1) {",
    "  line L=segment(start:(10+i*10+j,0),end:(10+i*10+j,10))",
    "  point P=coordinate(x:10+i*10+j,y:30)",
    " }",
    "}",
    "for i in range(min:0,max:2,step:1) {",
    " line C=segment(start:(20+i*30,0),end:(20+i*30,25))",
    "}",
    "line UseLocal=from(source:L[3])",
    "const RootValue:line=L[1]",
    "line RootValueUse=from(source:RootValue)",
    "const RootGeometryMeasure:point=coordinate(x:L[2]#length,y:980)",
    "line RootGeometryUse=segment(start:RootGeometryMeasure,end:(80,981))",
    "for k in range(min:0,max:1,step:1) carry RootCarry:number=L[2]#length carry RootAngle:number=lineAngle(L[1]#start,L[2]#end) {",
    " next RootCarry=RootCarry+L[k]#length",
    " next RootAngle=RootAngle",
    "}",
    "point RootCarryRead=coordinate(x:RootCarry,y:950)",
    "const Measure:number=L[1]#length + L[3]#length",
    "const MeasurePoints:number=distance(P[0],P[3])",
    "const MeasureAngle:number=lineAngle(L[0]#start,L[3]#end)",
    "point NumericRoot=coordinate(x:L[2]#length,y:distance(P[0],P[3]))",
    "const BranchLength:number=if(false){L[0]#length}else{L[2]#length}",
    "line UsePoint=segment(start:P[1],end:(90,90))",
    "for q in range(min:0,max:2,step:1) {",
    " line S=segment(start:(q*10,60),end:(q*10+10,60))",
    "}",
    "line UseArray=offset(sources:[S[0],S[1],S[2]],distance:1,side:@left,closed:false)",
    "line UsePoints=polyline(points:[P[0],P[1],P[2]],closed:false)",
    "for k in range(min:0,max:1,step:1) {",
    " line UseGenerated=segment(start:P[k],end:(92,92))",
    " point NumericGenerated=coordinate(x:L[k]#length,y:800+k)",
    " const RootLocalLength:number=L[k]#length",
    " const RootLocalValue:point=P[k]",
    " line RootLocalValueUse=segment(start:RootLocalValue,end:(93,93))",
    " point RootLocalRead=coordinate(x:RootLocalLength,y:900+k)",
    "}",
    ...(scenario==="nested-root"?[]:[
      `instance A=${scenario==="saved-module"?"lib::":""}Selected(N:100,I:1)`,
      `instance B=${scenario==="saved-module"?"lib::":""}Selected(N:200,I:3)`,
      "line UseA=from(source:A.Dynamic)",
      "line UseB=from(source:B.Dynamic)",
      "line UseFixed=from(source:A.Fixed)",
      "const PublicLength:number=A.Dynamic#length",
      "point PublicRead=coordinate(x:PublicLength,y:960)",
      "point PublicNumeric=coordinate(x:B.Dynamic#length,y:961)",
      "const PublicDistance:number=distance(A.Dynamic#start,B.Dynamic#end)",
      "point PublicDistanceRead=coordinate(x:PublicDistance,y:962)",
      "for k in range(min:0,max:1,step:1) carry PublicCarry:number=0 {",
      " next PublicCarry=PublicCarry+A.Fixed#length",
      "}",
      "point PublicCarryRead=coordinate(x:PublicCarry,y:963)"
    ])
  ].join("\n");
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown as string;
  const native = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  const actualNative=new RustEvaluationProcess(binary,{localLabelPresentation:true});
  const inspected=trackMock(vi.spyOn(actualNative,"requestWithWireReceipt"));
  const registry = createOpenDocumentAnalysisRegistry({ stagedRootScalarReferenceRoles: true });
  const graph = createVscodeModuleMultiDocumentHost(registry, true);
  const previousApi = vscodeWebviewApi();
  vi.stubEnv("VITE_EVALUATION_ENGINE", "rust");
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  const context = new Proxy({}, {
    get: (_target, key) => key === "measureText" ? (value: string) => ({ width: value.length * 6 }) : () => undefined,
    set: () => true
  }) as CanvasRenderingContext2D;
  const getContext = trackMock(vi.spyOn(HTMLCanvasElement.prototype, "getContext")).mockReturnValue(context);
  const size = scenario === "nested-root" ? { width: 500, height: 400 } : { width: 900, height: 500 };
  const width = trackMock(vi.spyOn(HTMLElement.prototype, "clientWidth", "get")).mockReturnValue(size.width);
  const height = trackMock(vi.spyOn(HTMLElement.prototype, "clientHeight", "get")).mockReturnValue(size.height);
  const bounds = trackMock(vi.spyOn(HTMLElement.prototype, "getBoundingClientRect")).mockReturnValue({
    x: 0, y: 0, ...size, top: 0, right: size.width, bottom: size.height, left: 0, toJSON: () => ({})
  } as DOMRect);
  let mounted: ReturnType<typeof render> | undefined;
  let panel: TestPanel | undefined;
  const errors: unknown[] = [];
  const pending = new Set<Promise<void>>();
  try {
    await writeFile(root, source);
    await writeFile(join(folder, "lib.nui"), library);
    const doc = documentFor(root, `file://${root}`, source);
    const editor = editorFor(doc);
    doc.languageId = "nui";
    mocks.evaluateRust = trackMock(vi.fn(native.evaluateInput));
    mocks.actualNativeRustProcess=actualNative;
    copyTestReferenceRoles.staged = true;
    setup(false, editor, [doc], undefined, () => { registry.start(); graph.start(); }, (ctx, focus) => {
      ctx.subscriptions.push(registry);
      activate(ctx, focus, registry);
    });
    panel = openPanelFor(editor);
    const handle = messageHandlerFor(panel);
    const toView: ExtensionToVscodeMessage[] = [];
    const toHost: VscodeToExtensionMessage[] = [];
    panel.webview.postMessage.mockImplementation((message: ExtensionToVscodeMessage) => {
      toView.push(message);
      const data = JSON.parse(JSON.stringify(message));
      queueMicrotask(() => act(() => window.dispatchEvent(new MessageEvent("message", { data }))));
      return Promise.resolve(true);
    });
    const api: VscodeWebviewApi = { postMessage: message => {
      toHost.push(message);
      const request = handle(JSON.parse(JSON.stringify(message))).catch(error => { errors.push(error); });
      pending.add(request);
      void request.then(() => pending.delete(request));
    } };
    setVscodeWebviewApi(api);
    useCadDocumentStore.setState(initialCadDocumentState());
    useCadUiStore.setState(initialCadUiState());
    const { VSCodeApp } = await vi.importActual<typeof import("../../src/vscode/VSCodeApp")>(
      "../../src/vscode/VSCodeApp.tsx?issue2056-real-canvas"
    );
    mounted = render(createElement(VSCodeApp, { api }));
    const expectCurrentFrame = () => {
      const publication = toView.findLast(message => message.type === "multiDocumentGraphPublication");
      expect(publication).toMatchObject({
        status: "current", documentVersion: doc.version, graph: { valid: true },
        ...(external ? { canvasRuntime: { preparedRustEvaluation: { rustEligible: true } } } : {})
      });
      expect(toHost.findLast(message => message.type === "canvasFrameDrawn")).toMatchObject({
        documentVersion: doc.version,
        ...(external ? { graphIdentity: { graphRevision: publication?.type === "multiDocumentGraphPublication" ? publication.graph?.revision : undefined } } : {})
      });
    };
    await vi.waitFor(expectCurrentFrame, { timeout: 10000 });
    const rows=await vi.waitFor(()=>{const row=toView.findLast(m=>m.type==="rustEvaluationResponse");if(row?.type!=="rustEvaluationResponse")throw Error("Native evaluation missing");return row;},{timeout:10000});
    const ev=evaluationPayloadToResult(rows.payload as EvaluationPayload);
    expect(ev.errors).toEqual([]);
    const generated=(x:number)=>[...ev.computedGeometry.entries()].find(([id,g])=>g.kind==="line"&&g.start.x===x&&g.start.y===0&&g.end.y===10&&(rows.payload as EvaluationPayload).forGroupGeneratedRows?.some(row=>row.generatedElementId===id))![0];
    const expectedRoot=[10,11,20,21].map(generated);
    const expectedC=[20,50,80].map(x=>[...ev.computedGeometry.entries()].find(([id,g])=>
      g.kind==="line"&&g.start.x===x&&g.start.y===0&&g.end.y===25&&
      (rows.payload as EvaluationPayload).forGroupGeneratedRows?.some(row=>row.generatedElementId===id))![0]);
    expect(new Set(expectedC).size).toBe(3);
    expect(expectedRoot).toHaveLength(4);
    if(scenario!=="nested-root")for(const x of [100,101,110,111,200,201,210,211])expect(generated(x)).toBeDefined();
    const input=toHost.findLast(m=>m.type==="rustEvaluationRequest");
    expect(input?.id).toBe(rows.id);
    const publication=toView.findLast(m=>m.type==="multiDocumentGraphPublication") ;
    if(external){expect(publication).toMatchObject({canvasRuntime:{preparedRustEvaluation:{input:input?.input}}});}
    const expectedNormal=[...ev.computedGeometry.entries()].find(([,g])=>g.kind==="line"&&g.start.x===0&&g.start.y===0&&g.end.x===80&&g.end.y===0)![0];
    const selectionIds=()=>{
      const state=useCadUiStore.getState(),subject=state.selectionSubject;
      return subject.kind==="generated"?[subject.generatedElementId]:subject.kind==="canvas"?subject.canvasMembers.map(m=>m.kind==="generated"?m.generatedElementId:m.elementId):state.selectedElementIds;
    };
    const probe=async(fragment:string,inside:number,expected:readonly string[])=>{

      editor.selection.active=doc.positionAt(source.indexOf(fragment)+inside);
      const start=toView.length,errorStart=mocks.showErrorMessage.mock.calls.length;
      await act(async()=>{commandHandlerFor("nuinuiCAD.revealInCanvas")!();await Promise.all([...pending]);});
      await vi.waitFor(()=>expect(toView.slice(start).some(m=>m.type==="canvasNavigationRequest")||mocks.showErrorMessage.mock.calls.length>errorStart).toBe(true),{timeout:10000});
      const req=toView.slice(start).find(m=>m.type==="canvasNavigationRequest");
      if(req?.type==="canvasNavigationRequest")await vi.waitFor(()=>expect(toHost.some(m=>m.type==="canvasNavigationResult"&&m.requestId===req.requestId&&m.status!=="focused")).toBe(true));
      const result=req?.type==="canvasNavigationRequest"?toHost.find(m=>m.type==="canvasNavigationResult"&&m.requestId===req.requestId&&m.status!=="focused"):null;
      const ids=selectionIds();
      expect(ids,fragment+" / "+JSON.stringify(mocks.showErrorMessage.mock.calls.slice(errorStart))).toEqual(expected);
      if(fragment.startsWith("next ")||fragment.startsWith("carry "))expect(req,fragment+" / "+JSON.stringify(mocks.showErrorMessage.mock.calls.slice(errorStart))).toBeDefined();
      return {ids,req,result};
    };
    const assertFittedHighlight = async (xs: readonly number[], topY: number, fitXs:readonly number[]=xs) => {
      const minX=fitXs[0]!, maxX=fitXs[fitXs.length-1]!;
      // Independently use literal world extents and the public Reveal padding/zoom limits.
      const zoom=Math.min(20,(size.height-64)/topY,maxX===minX?Infinity:(size.width-64)/(maxX-minX));
      const state=useCadUiStore.getState();
      expect(state.canvasViewport.zoom).toBeCloseTo(zoom);
      expect(state.canvasViewport.panX).toBeCloseTo(-(minX+maxX)/2*zoom);
      expect(state.canvasViewport.panY).toBeCloseTo(topY/2*zoom);
      await vi.waitFor(()=>{
        const highlights=Array.from(mounted!.container.querySelectorAll("line.overlay-selected-line"));
        expect(highlights).toHaveLength(xs.length);
        const screenXs=highlights.map(el=>Number(el.getAttribute("x1"))).sort((a,b)=>a-b);
        for(const [i,x] of xs.entries()){
          expect(screenXs[i]).toBeCloseTo(size.width/2+zoom*(x-(minX+maxX)/2));
          expect(screenXs[i]).toBeGreaterThanOrEqual(31.99);
          expect(screenXs[i]).toBeLessThanOrEqual(size.width-31.99);
        }
        for(const el of highlights){
          expect(Number(el.getAttribute("y1"))).toBeCloseTo(size.height/2+topY/2*zoom);
          expect(Number(el.getAttribute("y2"))).toBeCloseTo(size.height/2-topY/2*zoom);
        }
      });
    };
    expect((await probe("line Normal",6,[expectedNormal])).ids).toEqual([expectedNormal]);
    const cResponse=await probe("line C=segment",5,expectedC);
    expect(cResponse.result).toMatchObject({status:"resolved",degradations:[]});
    expect(useCadUiStore.getState().selectionSubject).toMatchObject({kind:"canvas",canvasPrimaryId:expectedC[0]});
    await assertFittedHighlight([20,50,80],25);
    const nativeCount=toHost.filter(m=>m.type==="rustEvaluationRequest").length;
    const pointRows=[10,11,20,21].map(x=>[...ev.computedGeometry.entries()].find(([id,g])=>g.kind==="point"&&g.x===x&&g.y===30&&(rows.payload as EvaluationPayload).forGroupGeneratedRows?.some(row=>row.generatedElementId===id))![0]);
    if(!readsOnly){
      expect((await probe("line L=segment(start:(10",5,expectedRoot)).ids).toEqual(expectedRoot);
      await assertFittedHighlight([10,11,20,21],10);
      if(localModule){
        const moduleRows=[100,101,110,111,200,201,210,211].map(generated);
        expect((await probe("line L in BodyLines=segment(start:(N",5,moduleRows)).ids).toEqual(moduleRows);
        await assertFittedHighlight([100,101,110,111,200,201,210,211],10);
        if(scenario==="local-with-saved"){
          // Acknowledged Canvas-only view override for the first instance's
          // public layer, with the real evaluator and visibility index intact.
          if(publication?.type!=="multiDocumentGraphPublication"||publication.status!=="current"||!publication.canvasRuntime)
            throw Error("Missing current Canvas graph");
          const {canvasRuntimePresentationFor}=await import("../../src/vscode/multiDocumentRuntimeTransport");
          const {projectCanvasLayerPresentation}=await import("../../src/model/canvasLayerPresentation");
          const runtime=canvasRuntimePresentationFor(publication.canvasRuntime);
          const layers=projectCanvasLayerPresentation({compiledDocument:runtime.sourceEditing?.compiled,
            elements:runtime.elements,sourceDocuments:runtime.layerSourceDocuments,moduleMaterialization:runtime.revealMaterialization,
            evaluation:ev,sourceVisibility:true});
          const layerId=layers.layerIdByElementId.get(moduleRows[0]!)!;
          expect(layers.layers.find(row=>row.id===layerId)).toMatchObject({name:"BodyLines",sourceVisible:true});
          expect(moduleRows.slice(0,4).map(id=>layers.layerIdByElementId.get(id))).toEqual(Array(4).fill(layerId));
          expect(layers.layerIdByElementId.get(moduleRows[4]!)).not.toBe(layerId);
          await act(async()=>useCadUiStore.setState({canvasLayerViewOverrides:new Map([[layerId,{rowId:layerId,sourceVisible:true,visible:false}]])}));
          const partial=await probe("line L in BodyLines=segment(start:(N",5,moduleRows.slice(4));
          expect(partial.result).toMatchObject({status:"resolved",degradations:[]});
          expect(mounted!.container.querySelector('[data-immutable-geometry-reveal="cohort"]')?.getAttribute("data-layer-only-reveal-count")).toBe("4");
          expect(useCadUiStore.getState().selectionSubject).toMatchObject({kind:"canvas",canvasPrimaryId:moduleRows[4]});
          await assertFittedHighlight([200,201,210,211],10,[100,101,110,111,200,201,210,211]);
          await act(async()=>useCadUiStore.setState({canvasLayerViewOverrides:new Map()}));
          expect((await probe("line L in BodyLines=segment(start:(N",5,moduleRows)).ids).toEqual(moduleRows);
        }
      }
      const history=useCadDocumentStore.getState().selectionPast.length;
      const priorDeclaration=localModule?"line L in BodyLines=segment(start:(N":"line L=segment(start:(10";
      const lineEnd=source.indexOf("\n",source.indexOf(priorDeclaration))-source.indexOf(priorDeclaration);
      const repeat=await probe(priorDeclaration,lineEnd,localModule?[100,101,110,111,200,201,210,211].map(generated):expectedRoot);
      expect(repeat.result).toMatchObject({status:"resolved",degradations:[]});
      expect(useCadDocumentStore.getState().selectionPast).toHaveLength(history);
      const beforeHide=selectionIds();
      const viewportBeforeHide=useCadUiStore.getState().canvasViewport;
      const historyBeforeHide=useCadDocumentStore.getState().selectionPast.length;
      await act(async()=>useCadUiStore.getState().setShowCanvasPoints(false));
      const hidden=await probe("point P=coordinate",6,beforeHide);
      expect(hidden.result).toMatchObject({status:"failed",reason:"no-revealable-runtime-target"});
      expect(hidden.ids).toEqual(beforeHide);
      expect(useCadUiStore.getState().canvasViewport).toEqual(viewportBeforeHide);
      expect(useCadDocumentStore.getState().selectionPast).toHaveLength(historyBeforeHide);
      await act(async()=>useCadUiStore.getState().setShowCanvasPoints(true));
      const shown=await probe("point P=coordinate",6,pointRows);
      expect(shown.result).toMatchObject({status:"resolved",degradations:[]});
      expect(shown.ids).toEqual(pointRows);
      expect(toHost.filter(m=>m.type==="rustEvaluationRequest")).toHaveLength(nativeCount);
    }
    const selectedQueries=()=>inspected.mock.calls.filter(([input])=>requestsGeneratedOccurrenceInspection(input)).length;
    expect(selectedQueries()).toBe(0);
    const rootSelected=await probe("source:L[3]",7,[expectedRoot[3]!]);
    expect(rootSelected.result).toMatchObject({status:"resolved",degradations:[]});
    await assertFittedHighlight([21],10);
    if(external)expect(rootSelected.req).toMatchObject({generatedOccurrenceReveal:{native:{status:"complete"}}});
    else expect(rootSelected.req).toMatchObject({generatedOccurrenceLocalQuery:true});
    expect(selectedQueries()).toBe(1);
    const selectedWire=inspected.mock.calls.map(([wire])=>wire).find(requestsGeneratedOccurrenceInspection);
    expect(selectedWire).toBeDefined();
    const ordinaryWire=Object.fromEntries(Object.entries(selectedWire!).filter(([key])=>key!=="inspectionSelector"));
    expect(ordinaryWire).toEqual(input?.input);
    if(!readsOnly){
      if(localModule){
        const bodySelected=await probe("source:L[I]",7,[101,211].map(generated));
        expect(bodySelected.result).toMatchObject({status:"resolved",degradations:[]});
        expect(selectedQueries()).toBe(2);
        expect((await probe("Dynamic:L[I]",8,[101,211].map(generated))).result).toMatchObject({status:"resolved",degradations:[]});
        expect((await probe("Fixed:L[1+1]",6,[110,210].map(generated))).result).toMatchObject({status:"resolved",degradations:[]});
        expect((await probe("Unused:L[0]",7,[100,200].map(generated))).result).toMatchObject({status:"resolved",degradations:[]});
        expect((await probe("Generated:Member[I]",12,[7000,7110,7220].map(generated))).result).toMatchObject({status:"resolved",degradations:[]});
        expect(selectedQueries()).toBe(6);
      }
      if(scenario!=="nested-root"){
        expect((await probe("source:A.Dynamic",8,[generated(101)])).result).toMatchObject({status:"resolved",degradations:[]});
        expect((await probe("source:B.Dynamic",8,[generated(211)])).result).toMatchObject({status:"resolved",degradations:[]});
        expect((await probe("source:A.Fixed",8,[generated(110)])).result).toMatchObject({status:"resolved",degradations:[]});
        expect((await probe("A.Dynamic#length",2,[generated(101)])).result).toMatchObject({status:"resolved",degradations:[]});
        expect((await probe("B.Dynamic#length",2,[generated(211)])).result).toMatchObject({status:"resolved",degradations:[]});
        expect((await probe("A.Dynamic#start",2,[generated(101)])).result).toMatchObject({status:"resolved",degradations:[]});
        expect((await probe("B.Dynamic#end",2,[generated(211)])).result).toMatchObject({status:"resolved",degradations:[]});
        expect((await probe("A.Fixed#length",2,[generated(110)])).result).toMatchObject({status:"resolved",degradations:[]});
      }
    }
    if(declarationsOnly){
      expect(toHost.filter(m=>m.type==="rustEvaluationRequest"&&!requestsGeneratedOccurrenceInspection(m.input))).toHaveLength(nativeCount);
      expect(editor.edit).not.toHaveBeenCalled();expect(errors).toEqual([]);
      return;
    }
    const arrayTarget=[...ev.computedGeometry.entries()].find(([,g])=>g.kind==="line"&&g.start.x===10&&g.start.y===60&&g.end.x===20&&g.end.y===60)![0];
    expect((await probe("S[1]",1,[arrayTarget])).result).toMatchObject({status:"resolved",degradations:[]});
    expect((await probe("points:[P[0],P[1],P[2]]",14,[pointRows[1]!])).result).toMatchObject({status:"resolved",degradations:[]});
    expect((await probe("L[1]#length",2,[expectedRoot[1]!])).result).toMatchObject({status:"resolved",degradations:[]});
    expect((await probe("L[3]#length",2,[expectedRoot[3]!])).result).toMatchObject({status:"resolved",degradations:[]});
    expect((await probe("distance(P[0],P[3])",10,[pointRows[0]!])).result).toMatchObject({status:"resolved",degradations:[]});
    expect((await probe("distance(P[0],P[3])",15,[pointRows[3]!])).result).toMatchObject({status:"resolved",degradations:[]});
    expect((await probe("lineAngle(L[0]#start,L[3]#end)",11,[expectedRoot[0]!])).result).toMatchObject({status:"resolved",degradations:[]});
    expect((await probe("L[3]#end",2,[expectedRoot[3]!])).result).toMatchObject({status:"resolved",degradations:[]});
    expect((await probe("else{L[2]#length",7,[expectedRoot[2]!])).result).toMatchObject({status:"resolved",degradations:[]});
    const inactive=await probe("L[0]#length",2,[expectedRoot[2]!]);
    expect(inactive.result).toMatchObject({status:"failed"});
    if(localModule)expect((await probe("L[I]#length",2,[101,211].map(generated))).result).toMatchObject({status:"resolved",degradations:[]});
    expect((await probe("x:L[2]#length",4,[expectedRoot[2]!])).result).toMatchObject({status:"resolved",degradations:[]});
    expect((await probe("y:distance(P[0],P[3])",12,[pointRows[0]!])).result).toMatchObject({status:"resolved",degradations:[]});
    expect((await probe("y:distance(P[0],P[3])",17,[pointRows[3]!])).result).toMatchObject({status:"resolved",degradations:[]});
    expect((await probe("x:L[k]#length",4,expectedRoot.slice(0,2))).result).toMatchObject({status:"resolved",degradations:[]});
    if(localModule)expect((await probe("x:L[I]#length",4,[101,211].map(generated))).result).toMatchObject({status:"resolved",degradations:[]});
    expect((await probe("RootLocalLength:number=L[k]#length",24,expectedRoot.slice(0,2))).result).toMatchObject({status:"resolved",degradations:[]});
    if(localModule)expect((await probe("const LocalLength:number=L[k]#length",27,[100,101,200,201].map(generated))).result).toMatchObject({status:"resolved",degradations:[]});
    expect((await probe("carry RootCarry:number=L[2]#length",25,[expectedRoot[2]!])).result).toMatchObject({status:"resolved",degradations:[]});
    expect((await probe("L[2]#end",2,[expectedRoot[2]!])).result).toMatchObject({status:"resolved",degradations:[]});
    expect((await probe("next RootCarry=RootCarry+L[k]#length",27,expectedRoot.slice(0,2))).result).toMatchObject({status:"resolved",degradations:[]});
    if(localModule){
      expect((await probe("carry BodyCarry:number=L[2]#length",25,[110,210].map(generated))).result).toMatchObject({status:"resolved",degradations:[]});
      expect((await probe("next BodyCarry=BodyCarry+L[k]#length",27,[100,101,200,201].map(generated))).result).toMatchObject({status:"resolved",degradations:[]});
      expect((await probe("L[3-k]#end",2,[110,111,210,211].map(generated))).result).toMatchObject({status:"resolved",degradations:[]});
    }
    expect((await probe("const RootValue:line=L[1]",22,[expectedRoot[1]!])).result).toMatchObject({status:"resolved",degradations:[]});
    expect((await probe("const RootGeometryMeasure:point=coordinate(x:L[2]#length",46,[expectedRoot[2]!])).result).toMatchObject({status:"resolved",degradations:[]});
    expect((await probe("const RootLocalValue:point=P[k]",28,pointRows.slice(0,2))).result).toMatchObject({status:"resolved",degradations:[]});
    if(localModule)expect((await probe("const BodyValue:line=L[I]",22,[101,211].map(generated))).result).toMatchObject({status:"resolved",degradations:[]});
    const pointOwner=[...ev.computedGeometry.entries()].find(([,g])=>g.kind==="line"&&g.start.x===11&&g.start.y===30&&g.end.x===90&&g.end.y===90)![0];
    await act(async()=>useCadUiStore.getState().setShowCanvasPoints(false));
    const ownerFallback=await probe("start:P[1]",6,[pointOwner]);
    expect(ownerFallback.result).toMatchObject({status:"resolved",degradations:[{kind:"owner-fallback",cause:"runtime-target-unavailable"}]});
    const generatedOwners=[10,11].map(x=>[...ev.computedGeometry.entries()].find(([,g])=>g.kind==="line"&&g.start.x===x&&g.start.y===30&&g.end.x===92&&g.end.y===92)![0]);
    const generatedFallback=await probe("start:P[k]",6,generatedOwners);
    expect(generatedFallback.result).toMatchObject({status:"resolved",degradations:[{kind:"owner-fallback",cause:"runtime-target-unavailable"}]});
    await act(async()=>useCadUiStore.getState().setShowCanvasPoints(true));
    expect(toHost.filter(m=>m.type==="rustEvaluationRequest"&&!requestsGeneratedOccurrenceInspection(m.input))).toHaveLength(nativeCount);
    const prior=rootSelected.req;
    expect((await probe("line Normal",6,[expectedNormal])).ids).toEqual([expectedNormal]);
    const originalRequest=RustEvaluationProcess.prototype.requestWithWireReceipt.bind(actualNative);
    let release!:()=>void;
    const gate=new Promise<void>(r=>{release=r;});
    const beforeQueries=selectedQueries(),beforeRace=toHost.length,beforeView=toView.length;
    inspected.mockImplementationOnce(async(...args)=>{await gate;return originalRequest(...args);});
    try{
      editor.selection.active=doc.positionAt(source.indexOf("source:L[3]")+7);
      await act(async()=>{commandHandlerFor("nuinuiCAD.revealInCanvas")!();});
      await vi.waitFor(()=>expect(selectedQueries()).toBe(beforeQueries+1),{timeout:10000});
      await act(async()=>useCadUiStore.getState().setShowCanvasPoints(false));
      expect(selectionIds()).toEqual([expectedNormal]);
    }finally{release();}
    const raceStart=toView.slice(beforeView).find(m=>m.type==="canvasRevealStarted");
    if(raceStart?.type!=="canvasRevealStarted")throw Error("Missing Reveal boundary");
    await vi.waitFor(()=>expect(toHost.slice(beforeRace)).toContainEqual(expect.objectContaining({
      type:"canvasNavigationResult",requestId:raceStart.requestId,status:"failed"
    })),{timeout:10000});
    expect(selectionIds()).toEqual([expectedNormal]);
    await act(async()=>useCadUiStore.getState().setShowCanvasPoints(true));
    const changed=source.replace("end:(80,0)","end:(81,0)");
    await act(async()=>{doc.setSourceText(changed);doc.version++;doc.isDirty=true;emitDocumentChange(doc);});
    await vi.waitFor(expectCurrentFrame,{timeout:10000});
    await act(async()=>{await Promise.all([...pending]);});
    const before=selectionIds(),start=toHost.length;
    const beforeStaleViewport=useCadUiStore.getState().canvasViewport;
    const beforeStaleHistory=useCadDocumentStore.getState().selectionPast.length;
    if(prior){
      await act(async()=>{await (panel!.webview.postMessage as (m:unknown)=>Promise<boolean>)(prior);});
      await vi.waitFor(()=>expect(toHost.slice(start)).toContainEqual(expect.objectContaining({type:"canvasNavigationResult",requestId:prior!.requestId,status:"failed",reason:"source-mismatch"})));
      expect(selectionIds()).toEqual(before);
      expect(useCadUiStore.getState().canvasViewport).toEqual(beforeStaleViewport);
      expect(useCadDocumentStore.getState().selectionPast).toHaveLength(beforeStaleHistory);
    }


    if(scenario==="nested-root"){
      const beforeMalformed=selectionIds(),beforeMessages=toView.length;
      await act(async()=>{await handle({type:"rustEvaluationRequest",id:99001,input:{elements:[],inspectionSelector:{mode:"generatedOccurrenceInputs",selector:null}}});});
      const malformed=toView.slice(beforeMessages).find(m=>m.type==="rustEvaluationResponse"&&m.id===99001);
      expect(malformed?.type).toBe("rustEvaluationResponse");
      if(malformed?.type!=="rustEvaluationResponse")throw Error("Malformed inspection did not return its bounded native result");
      expect((malformed.payload as EvaluationPayload).generatedOccurrenceInputInspectionResult).toBeUndefined();
      expect(selectionIds()).toEqual(beforeMalformed);
      await act(async()=>{await handle({type:"rustEvaluationRequest",id:99002,input:null});});
      expect(toView.slice(beforeMessages)).toContainEqual(expect.objectContaining({type:"rustEvaluationError",id:99002}));
      // Host-only Source inspection cannot enter either Canvas publication lane.
      const ordinaryRequest=vi.spyOn(actualNative,"request");
      const ordinaryCount=ordinaryRequest.mock.calls.length,selectedCount=inspected.mock.calls.length;
      try{
        await act(async()=>{await handle({type:"rustEvaluationRequest",id:99003,input:{...ordinaryWire,
          inspectionSelector:{mode:"localRangeGeneratedInput",selector:null}}});});
        expect(toView.slice(beforeMessages)).toContainEqual(expect.objectContaining({type:"rustEvaluationError",id:99003}));
        expect(ordinaryRequest).toHaveBeenCalledTimes(ordinaryCount);
        expect(inspected).toHaveBeenCalledTimes(selectedCount);
        expect(selectionIds()).toEqual(beforeMalformed);
      }finally{ordinaryRequest.mockRestore();}

    }

    if(external){
      let releaseClose!:()=>void,done!:()=>void;
      const closeGate=new Promise<void>(r=>{releaseClose=r;});
      const nativeDone=new Promise<void>(r=>{done=r;});
      const countBeforeClose=selectedQueries(),panelsBefore=mocks.createCustomEditorPanel.mock.calls.length;
      inspected.mockImplementationOnce(async(...args)=>{await closeGate;try{return await originalRequest(...args);}finally{done();}});
      try{
        editor.selection.active=doc.positionAt(source.indexOf("source:L[3]")+7);
        await act(async()=>{commandHandlerFor("nuinuiCAD.revealInCanvas")!();});
        await vi.waitFor(()=>expect(selectedQueries()).toBe(countBeforeClose+1),{timeout:10000});
        await act(async()=>{mounted?.unmount();mounted=undefined;panel?.dispose();panel=undefined;});
      }finally{releaseClose();}
      await act(async()=>{await nativeDone;await new Promise<void>(resolve=>setImmediate(resolve));});
      expect(mocks.createCustomEditorPanel).toHaveBeenCalledTimes(panelsBefore);
    }
    expect(editor.edit).not.toHaveBeenCalled();expect(errors).toEqual([]);
  } finally {
    await act(async () => { mounted?.unmount(); await Promise.all([...pending]); });
    panel?.dispose();
    setVscodeWebviewApi(previousApi);
    getContext.mockRestore();
    width.mockRestore();
    height.mockRestore();
    bounds.mockRestore();
    actualNative.dispose();mocks.actualNativeRustProcess=undefined;
    await native.dispose();
    graph.dispose();
    registry.dispose();
    await rm(folder, { recursive: true, force: true });
  }
}, 25000);

it.each([
  { publicLayer: false, mixed: false },
  { publicLayer: true, mixed: false },
  { publicLayer: true, mixed: true }
])("#2056 H2 generated-only and mixed instance declarations and receiving-instance captions (public Layer: $publicLayer, mixed: $mixed)", async ({ publicLayer, mixed }) => {
  const folder = realpathSync(await mkdtemp(join(tmpdir(), "nui-2056-h2-")));
  const root = join(folder, "02_Module.nui");
  const body = [
    "module Piece(N:number,I:number) {",
    "  layer Lines",
    "  for j in range(min: 0, max: 2, step: 1) {",
    "    line C in Lines = segment(start: (N + j * 20, 0), end: (N + j * 20, 25))",
    "  }",
    ...(mixed ? [
      "  layer Fixed",
      "  line Ordinary in Fixed = segment(start: (N + 60, -10), end: (N + 60, 35))"
    ] : []),
    `  export { Selected:C[I]${publicLayer ? ", layer Lines" : ""} }`,
    "}"
  ];
  const library = ["nui 1", "export " + body[0], ...body.slice(1), ""].join("\n");
  const source = [
    "nui 1", 'import "./lib.nui" as lib', "", ...body,
    "instance Left = Piece(N:10, I:1)", "instance Right = Piece(N:100, I:2)",
    "instance External = lib::Piece(N:190, I:0)", "",
    "// 別実体の同名 C を混同しない。参照名から Reveal。",
    "const LeftLength:number = Left.Selected#length",
    "const RightLength:number = Right.Selected#length",
    "const ExternalLength:number = External.Selected#length",
    "point ReadLeft = coordinate(x: LeftLength, y: 45)",
    "point ReadRight = coordinate(x: RightLength + 100, y: 45)",
    "point ReadExternal = coordinate(x: ExternalLength + 190, y: 45)", ""
  ].join("\n");
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown as string;
  const native = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  const actualNative = new RustEvaluationProcess(binary, { localLabelPresentation: true });
  let context: ReturnType<typeof setup> | undefined;
  const previousApi = vscodeWebviewApi();
  vi.stubEnv("VITE_EVALUATION_ENGINE", "rust");
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  const canvasContext = new Proxy({}, {
    get: (_target, key) => key === "measureText" ? (value: string) => ({ width: value.length * 6 }) : () => undefined,
    set: () => true
  }) as CanvasRenderingContext2D;
  const getContext = trackMock(vi.spyOn(HTMLCanvasElement.prototype, "getContext")).mockReturnValue(canvasContext);
  const width = trackMock(vi.spyOn(HTMLElement.prototype, "clientWidth", "get")).mockReturnValue(500);
  const height = trackMock(vi.spyOn(HTMLElement.prototype, "clientHeight", "get")).mockReturnValue(400);
  const bounds = trackMock(vi.spyOn(HTMLElement.prototype, "getBoundingClientRect")).mockReturnValue({
    x: 0, y: 0, width: 500, height: 400, top: 0, right: 500, bottom: 400, left: 0, toJSON: () => ({})
  } as DOMRect);
  let mounted: ReturnType<typeof render> | undefined;
  let panel: TestPanel | undefined;
  const errors: unknown[] = [];
  const pending = new Set<Promise<void>>();
  try {
    await writeFile(root, source);
    await writeFile(join(folder, "lib.nui"), library);
    const doc = documentFor(root, `file://${root}`, source);
    doc.languageId = "nui";
    const editor = editorFor(doc);
    mocks.evaluateRust = trackMock(vi.fn(native.evaluateInput));
    mocks.actualNativeRustProcess = actualNative;
    copyTestReferenceRoles.staged = true;
    context = setup(false, editor, [doc], undefined, undefined, activateProductionEntry);
    const host = (await import("./multiDocumentHost")).activeVscodeMultiDocumentHost()!;
    await waitForRegisteredSourceDiagnostics(host, doc, source);
    const placeSourceCaret = async (fragment: string, offset: number) => {
      const at = doc.positionAt(source.indexOf(fragment) + offset);
      await act(async () => {
        mocks.activeTabInput = new mocks.TabInputText(doc.uri);
        editor.selection = { active: at, anchor: at, start: at, end: at };
        editor.selections = [editor.selection];
        emitActiveEditorChange(editor);
        for (const listener of [...mocks.selectionChangeListeners]) listener({ textEditor: editor, selections: editor.selections });
      });
    };
    for (const name of ["Left", "Right", "External"]) {
      await placeSourceCaret("instance " + name, 9);
      await vi.waitFor(() => expect(latestContextValueFor("nuinuiCAD.revealInCanvasSourceTarget"), name + " before Canvas open").toBe(true));
    }
    panel = openPanelFor(editor);
    // The production activation subscribes both Canvas and editable-focus listeners.
    // Dispatch to every registered listener, as VS Code's Event does.
    const handle = async (message: VscodeToExtensionMessage) => {
      for (const [listener] of panel!.webview.onDidReceiveMessage.mock.calls) await listener(message);
    };
    const toView: ExtensionToVscodeMessage[] = [];
    const toHost: VscodeToExtensionMessage[] = [];
    panel.webview.postMessage.mockImplementation((message: ExtensionToVscodeMessage) => {
      toView.push(message);
      const data = JSON.parse(JSON.stringify(message));
      queueMicrotask(() => act(() => window.dispatchEvent(new MessageEvent("message", { data }))));
      return Promise.resolve(true);
    });
    const api: VscodeWebviewApi = { postMessage: message => {
      toHost.push(message);
      const request = handle(JSON.parse(JSON.stringify(message))).catch(error => { errors.push(error); });
      pending.add(request);
      void request.then(() => pending.delete(request));
    } };
    setVscodeWebviewApi(api);
    useCadDocumentStore.setState(initialCadDocumentState());
    useCadUiStore.setState(initialCadUiState());
    const { VSCodeApp } = await vi.importActual<typeof import("../../src/vscode/VSCodeApp")>(
      "../../src/vscode/VSCodeApp.tsx?issue2056-h2-real-canvas"
    );
    mounted = render(createElement(VSCodeApp, { api }));
    await vi.waitFor(() => {
      expect(toView.findLast(message => message.type === "multiDocumentGraphPublication")).toMatchObject({
        status: "current", documentVersion: doc.version, graph: { valid: true }
      });
      expect(toHost.findLast(message => message.type === "canvasFrameDrawn")).toMatchObject({ documentVersion: doc.version });
    }, { timeout: 10000 });
    const rows = await vi.waitFor(() => {
      const row = toView.findLast(m => m.type === "rustEvaluationResponse");
      if (row?.type !== "rustEvaluationResponse") throw Error("Native evaluation missing");
      return row;
    });
    const ev = evaluationPayloadToResult(rows.payload as EvaluationPayload);
    expect(ev.errors).toEqual([]);
    const generated = (x: number) => [...ev.computedGeometry.entries()].find(([id, g]) =>
      g.kind === "line" && g.start.x === x && g.start.y === 0 && g.end.y === 25 &&
      (rows.payload as EvaluationPayload).forGroupGeneratedRows?.some(row => row.generatedElementId === id))![0];
    expect([10, 30, 50, 100, 120, 140, 190, 210, 230].map(generated)).toHaveLength(9);
    if (mixed) {
      const generatedIds = new Set((rows.payload as EvaluationPayload).forGroupGeneratedRows?.map(row => row.generatedElementId));
      expect([...ev.computedGeometry.entries()].filter(([id, g]) =>
        !generatedIds.has(id) && g.kind === "line" && g.start.y === -10 && g.end.y === 35
      ).map(([, g]) => g.kind === "line" ? g.start.x : null).sort((a, b) => a! - b!)).toEqual([70, 160, 250]);
    }
    const probe = async (fragment: string, offset: number) => {
      await placeSourceCaret(fragment, offset);
      await vi.waitFor(() => expect(latestContextValueFor("nuinuiCAD.revealInCanvasSourceTarget"), fragment + " @" + offset).toBe(true));
      const start = toView.length;
      await act(async () => { commandHandlerFor("nuinuiCAD.revealInCanvas")!(); await Promise.all([...pending]); });
      const request = await vi.waitFor(() => {
        const message = toView.slice(start).find(m => m.type === "canvasNavigationRequest");
        if (message?.type !== "canvasNavigationRequest") throw Error("Missing registered Reveal request");
        return message;
      });
      return vi.waitFor(() => {
        const result = toHost.find(m => m.type === "canvasNavigationResult" &&
          m.requestId === request.requestId && m.status !== "focused");
        expect(result).toBeDefined();
        return result;
      });
    };
    // Independent world bounds, projected using the actual mounted viewport.
    // The ordinary geometry deliberately extends beyond the generated roster
    // in both axes; hidden generated lines must not enlarge the mixed frame.
    const assertFrame = (name: "Left" | "Right" | "External") => vi.waitFor(() => {
      const frame = mounted!.container.querySelector("[data-module-instance-selection-frame] rect");
      expect(frame).not.toBeNull();
      expect(mounted!.container.querySelectorAll("[data-module-instance-selection-frame]")).toHaveLength(1);
      expect(frame).toHaveAttribute("fill", "none");
      expect(frame).toHaveAttribute("stroke", "var(--canvas-selection-outline)");
      expect(frame).toHaveAttribute("stroke-dasharray", "6 4");
      expect(frame).toHaveAttribute("vector-effect", "non-scaling-stroke");
      const left = Number(frame!.getAttribute("x")), top = Number(frame!.getAttribute("y"));
      const width = Number(frame!.getAttribute("width")), height = Number(frame!.getAttribute("height"));
      const viewport = useCadUiStore.getState().canvasViewport;
      const base = name === "Left" ? 10 : name === "Right" ? 100 : 190;
      const p = worldToScreen({
        x: base, y: mixed ? 35 : 25
      }, { width: 500, height: 400 }, viewport);
      const q = worldToScreen({
        x: base + (mixed ? 60 : 40), y: mixed ? -10 : 0
      }, { width: 500, height: 400 }, viewport);
      expect(left).toBeCloseTo(p.x - 8);
      expect(top).toBeCloseTo(p.y - 8);
      expect(left + width).toBeCloseTo(q.x + 8);
      expect(top + height).toBeCloseTo(q.y + 8);
      expect(left).toBeGreaterThanOrEqual(0);
      expect(top).toBeGreaterThanOrEqual(0);
      expect(left + width).toBeLessThanOrEqual(500);
      expect(top + height).toBeLessThanOrEqual(400);
      const label = mounted!.container.querySelector("[data-module-instance-selection-label]");
      expect(label?.textContent).toBe(name);
      expect(label?.getAttribute("data-module-instance-selection-label")).toBe(useCadUiStore.getState().selectedElementId);
    });
    const assertTemporaryInstanceFrame=(name:"Left"|"Right"|"External")=>{
      const frame=mounted!.container.querySelector("[data-temporary-instance-reveal-frame] rect")!;
      expect(frame).toBeTruthy();
      const camera=useCadUiStore.getState().canvasViewport;
      const base=name==="Left"?10:name==="Right"?100:190;
      const lo=worldToScreen({x:base,y:mixed?35:25},{width:500,height:400},camera);
      const hi=worldToScreen({x:base+(mixed?60:40),y:mixed?-10:0},{width:500,height:400},camera);
      expect(Number(frame.getAttribute("x"))).toBeCloseTo(lo.x-8);
      expect(Number(frame.getAttribute("y"))).toBeCloseTo(lo.y-8);
      expect(Number(frame.getAttribute("width"))).toBeCloseTo(hi.x-lo.x+16);
      expect(Number(frame.getAttribute("height"))).toBeCloseTo(hi.y-lo.y+16);
      expect(mounted!.container.querySelector("[data-temporary-instance-reveal-label]")?.textContent).toBe(name);
    };
    await act(async () => useCadUiStore.getState().setShowCanvasGeometryNames(false));
    for (const [name, x, ordinal] of [["Left", 30, 1], ["Right", 140, 2], ["External", 190, 0]] as const) {
      for (const caret of [9, 10, 9 + name.length]) {
        expect(await probe("instance " + name, caret)).toMatchObject({ status: "resolved", degradations: [] });
        await assertFrame(name);
      }
      expect(await probe(name + ".Selected#length", name.length + 1)).toMatchObject({ status: "resolved", degradations: [] });
      const generatedId = generated(x);
      await vi.waitFor(() => {
        const label = [...mounted!.container.querySelectorAll("[data-element-identity]")].find(node =>
          node.getAttribute("data-element-identity") === generatedId);
        expect(label).toHaveClass("overlay-element-identity-primary-selected");
        expect(label?.textContent).toMatch(new RegExp(`^${name} › .* › \\[j=${ordinal}\\] C$`));
        expect(mounted!.container.querySelector("[data-module-instance-selection-label]")).toBeNull();
      });
    }
    const disclosure = mounted.getByRole("button", { name: "Individual layers for Lines" });
    fireEvent.click(disclosure);
    const layerRows = ["Left", "Right", "External"].map(name => mounted!.getByRole("checkbox", {
      name: publicLayer ? `Show layer ::${name}.Lines` : `Show layer ${name} / Module Piece / Lines`
    }) as HTMLInputElement);
    const namedLayer = mounted.getByRole("checkbox", { name: "Show all layers named Lines" });
    await vi.waitFor(() => expect(namedLayer).not.toBeDisabled());
    for (const control of layerRows) {
      expect(control.checked).toBe(true);
      if (publicLayer) expect(control).not.toBeDisabled();
      else expect(control).toBeDisabled();
    }
    const overlayCount=()=>mounted!.container.querySelector('[data-immutable-geometry-reveal="cohort"]')?.getAttribute("data-layer-only-reveal-count");
    const normalNativeRequests=()=>toHost.filter(message=>message.type==="rustEvaluationRequest"&&!requestsGeneratedOccurrenceInspection(message.input)).length;
    if (publicLayer) {
      await act(async () => fireEvent.click(layerRows[0]!));
      await vi.waitFor(() => expect(layerRows.map(row => row.checked)).toEqual([false, true, true]));
      const priorSelection=useCadUiStore.getState().selectionSubject;
      const priorHistory=useCadDocumentStore.getState().selectionPast;
      const beforeNative=normalNativeRequests();
      expect(await probe("instance Left", 9)).toMatchObject({ status: "resolved", degradations: [] });
      expect(overlayCount()).toBe("3");
      if (mixed) {
        // The ordinary selection survives, while the noninteractive Reveal
        // frame encloses the full visible + temporarily displayed extent.
        expect(useCadUiStore.getState().selectedElementId).toBeTruthy();
        expect(mounted!.container.querySelector("[data-module-instance-selection-frame]")).toBeNull();
        assertTemporaryInstanceFrame("Left");
        const currentViewport=useCadUiStore.getState().canvasViewport;
        for(const x of [10,30,50])for(const y of [0,25]){
          const screen=worldToScreen({x,y},{width:500,height:400},currentViewport);
          expect(screen.x).toBeGreaterThanOrEqual(0);expect(screen.x).toBeLessThanOrEqual(500);
          expect(screen.y).toBeGreaterThanOrEqual(0);expect(screen.y).toBeLessThanOrEqual(400);
        }
      } else {
        expect(useCadUiStore.getState().selectionSubject).toEqual(priorSelection);
        expect(useCadDocumentStore.getState().selectionPast).toBe(priorHistory);
        assertTemporaryInstanceFrame("Left");
      }
      expect(normalNativeRequests()).toBe(beforeNative);
      // Exact hidden generated ordinal takes precedence over its unrelated
      // visible statement owner. Keep the current normal selection and history.
      const beforeOrdinalSelection=useCadUiStore.getState().selectionSubject;
      const beforeOrdinalHistory=useCadDocumentStore.getState().selectionPast;
      expect(await probe("Left.Selected#length", "Left".length+1)).toMatchObject({status:"resolved",degradations:[]});
      expect(overlayCount()).toBe("1");
      expect(useCadUiStore.getState().selectionSubject).toEqual(beforeOrdinalSelection);
      expect(useCadDocumentStore.getState().selectionPast).toBe(beforeOrdinalHistory);
      expect(normalNativeRequests()).toBe(beforeNative);
      await act(async()=>useCadUiStore.getState().setShowCanvasGeometryNames(true));
      expect([...mounted!.container.querySelectorAll("[data-immutable-geometry-reveal-name]")].map(el=>el.textContent))
        .toEqual([expect.stringMatching(/^Left › /)]);
      await act(async()=>useCadUiStore.getState().setShowCanvasGeometryNames(false));
      expect(await probe("instance Right", 9)).toMatchObject({ status: "resolved", degradations: [] });
      await assertFrame("Right");
      expect(overlayCount()).toBeUndefined();
      expect(await probe("line C in Lines", 5)).toMatchObject({ status: "resolved",degradations:[] });
      expect(overlayCount()).toBe("3");
      await act(async () => fireEvent.click(layerRows[0]!));
      await vi.waitFor(() => expect(layerRows.map(row => row.checked)).toEqual([true, true, true]));
      expect(overlayCount()).toBeUndefined();
      expect(await probe("instance Left", 9)).toMatchObject({ status: "resolved", degradations: [] });
      await assertFrame("Left");
    }
    // The shared named control is valid for private as well as public Layers.
    await act(async()=>fireEvent.click(namedLayer));
    await vi.waitFor(()=>expect(layerRows.map(row=>row.checked)).toEqual([false,false,false]));
    const priorAllHidden=useCadUiStore.getState().selectionSubject;
    const beforeAllHiddenNative=normalNativeRequests();
    expect(await probe("instance Right",9)).toMatchObject({status:"resolved",degradations:[]});
    expect(overlayCount()).toBe("3");
    assertTemporaryInstanceFrame("Right");
    if(mixed)expect(mounted!.container.querySelector("[data-module-instance-selection-frame]")).toBeNull();
    else expect(useCadUiStore.getState().selectionSubject).toEqual(priorAllHidden);
    expect(normalNativeRequests()).toBe(beforeAllHiddenNative);
    await act(async()=>fireEvent.click(namedLayer));
    await vi.waitFor(()=>expect(layerRows.map(row=>row.checked)).toEqual([true,true,true]));
    expect(overlayCount()).toBeUndefined();
    expect(doc.getText()).toBe(source);
    expect(editor.edit).not.toHaveBeenCalled();
    expect(await readFile(join(folder, "lib.nui"), "utf8")).toBe(library);
    expect(errors).toEqual([]);
  } finally {
    await act(async () => { mounted?.unmount(); await Promise.all([...pending]); });
    panel?.dispose();
    setVscodeWebviewApi(previousApi);
    getContext.mockRestore();
    width.mockRestore();
    height.mockRestore();
    bounds.mockRestore();
    actualNative.dispose(); mocks.actualNativeRustProcess = undefined;
    await native.dispose();
    context?.subscriptions.forEach(disposable => disposable.dispose());
    await rm(folder, { recursive: true, force: true });
  }
}, 25000);

it("#3302 registered Source container authority, exact rendered frames and viewport lifecycle", async () => {
  const folder = realpathSync(await mkdtemp(join(tmpdir(), "nui-3302-source-")));
  const root = join(folder, "root.nui");
  const library = [
    "nui 1", "export module Piece(X:number) {", "  layer SavedLayer",
    "  line SavedLine in SavedLayer=segment(start:(X,0),end:(X,10))", "}", ""
  ].join("\n");
  const source = [
    "nui 1", 'import "./lib.nui" as lib',
    "layer Hide", "module Local(X:number) {", "  layer Lines", "  namespace Body {",
    "    for j in range(min:0,max:1,step:1) {",
    "      line C in Lines=segment(start:(X+j*10,0),end:(X+j*10,10))", "    }", "  }",
    "  group Inside=Body::*", "}",
    "namespace Outer {",
    "  line RootLine in Hide=segment(start:(0,0),end:(10,0))",
    "  instance Left=Local(X:100)", "  instance Right=Local(X:200)",
    "  instance Saved=lib::Piece(X:300)", "}",
    "group All=Outer::*", "group HiddenOnly=[Outer::RootLine]", "group Empty=[]", "",
    "line Ordinary in Hide=segment(start:(400,0),end:(410,0))", "",
    "for i in range(min:0,max:1,step:1) {", "  instance Repeated=lib::Piece(X:500+i*100)", "}", ""
  ].join("\n");
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown as string;
  const native = new RustEvaluationProcess(binary, { localLabelPresentation: true });
  const previousApi = vscodeWebviewApi();
  vi.stubEnv("VITE_EVALUATION_ENGINE", "rust");
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  const canvasContext = new Proxy({}, {
    get: (_target, key) => key === "measureText" ? (value: string) => ({ width: value.length * 6 }) : () => undefined,
    set: () => true
  }) as CanvasRenderingContext2D;
  const getContext = trackMock(vi.spyOn(HTMLCanvasElement.prototype, "getContext")).mockReturnValue(canvasContext);
  const width = trackMock(vi.spyOn(HTMLElement.prototype, "clientWidth", "get")).mockReturnValue(500);
  const height = trackMock(vi.spyOn(HTMLElement.prototype, "clientHeight", "get")).mockReturnValue(400);
  const bounds = trackMock(vi.spyOn(HTMLElement.prototype, "getBoundingClientRect")).mockReturnValue({
    x: 0, y: 0, width: 500, height: 400, top: 0, right: 500, bottom: 400, left: 0, toJSON: () => ({})
  } as DOMRect);
  let context: ReturnType<typeof setup> | undefined;
  let mounted: ReturnType<typeof render> | undefined;
  let panel: TestPanel | undefined;
  const pending = new Set<Promise<void>>();
  const errors: unknown[] = [];
  try {
    await writeFile(root, source);
    await writeFile(join(folder, "lib.nui"), library);
    const doc = documentFor(root, `file://${root}`, source);
    doc.languageId = "nui";
    const editor = editorFor(doc);
    mocks.actualNativeRustProcess = native;
    copyTestReferenceRoles.staged = true;
    context = setup(false, editor, [doc], undefined, undefined, activateProductionEntry);
    const host = (await import("./multiDocumentHost")).activeVscodeMultiDocumentHost()!;
    await waitForRegisteredSourceDiagnostics(host, doc, source);
    const graph = await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument);
    if (!graph?.compiled.document) throw Error("No current exact compiled graph");
    const compiled = graph.compiled;
    const manifest = JSON.parse(await readFile("vscode-extension/package.json", "utf8")).contributes as {
      keybindings: {command:string;key:string;mac?:string;when:string}[];
      commands: {command:string;enablement?:string}[];
      menus: Record<string,{command:string;when:string}[]>;
    };
    const placeCaret = async (offset:number) => {
      await act(async () => {
        mocks.activeTabInput = new mocks.TabInputText(doc.uri);
        const at = doc.positionAt(offset);
        editor.selection = { anchor:at, active:at, start:at, end:at };
        editor.selections = [editor.selection];
        emitActiveEditorChange(editor);
        for (const listener of [...mocks.selectionChangeListeners]) listener({textEditor:editor,selections:editor.selections});
      });
    };
    const shortcut = (targetAvailable:boolean) => {
      const actual = latestContextValueFor("nuinuiCAD.revealInCanvasSourceTarget");
      expect(actual).toBe(targetAvailable);
      const flags = {editorTextFocus:true,editorLangId:"nui",nui:"nui",typescript:"typescript",resourceScheme:"file",file:"file",
        resourceExtname:".nui",resource:doc.uri.toString(),activeWebviewPanelId:undefined,inputFocus:false,
        nuinuiCAD:{revealInCanvasSourceTarget:actual,tsCanvasRevealAvailable:false,tsCanvasEntrySources:{},tsCanvasPickSources:{},tsCanvasVisualSources:{},tsCanvasVisualAvailable:false,webviewEditableFocus:false}};
      // VS Code when clauses use unquoted file extensions; quote all
      // three actual source-extension literals for the JS context evaluator.
      const matches = (when?:string) => !when || runInNewContext(when.replace(/== (\.(?:nui|mts|ts))/g,'== "$1"')
        // VS Code's resource membership has a distinct negative spelling.
        // Model the same roster, including the non-TS resource in this test.
        .replace(/resource not in (nuinuiCAD\.tsCanvas(?:Entry|Pick|Visual)Sources)/g,'!(resource in $1)'), flags, {timeout:100}) === true;
      const ids = ["nuinuiCAD.revealInCanvas","nuinuiCAD.openCanvas"];
      for (const platform of ["mac","other"] as const) {
        const keys = manifest.keybindings.filter(binding=>ids.includes(binding.command)&&
          (platform==="mac"?binding.mac:binding.key)===(platform==="mac"?"ctrl+shift+c":"ctrl+shift+alt+c")&&
          matches(binding.when)&&matches(manifest.commands.find(command=>command.command===binding.command)?.enablement));
        expect(keys.map(key=>key.command)).toEqual([targetAvailable?ids[0]:ids[1]]);
      }
      const revealMenu = manifest.menus["nuinuiCAD.sourceContext"].find(item=>item.command===ids[0]);
      const palette = manifest.menus.commandPalette.find(item=>item.command===ids[0]);
      expect(matches(revealMenu?.when)).toBe(targetAvailable);
      expect(matches(palette?.when)).toBe(true);
      expect(matches(manifest.commands.find(command=>command.command===ids[0])?.enablement)).toBe(targetAvailable);
      return targetAvailable?ids[0]!:ids[1]!;
    };
    await placeCaret(source.indexOf("group All")+6);
    await vi.waitFor(() => expect(latestContextValueFor("nuinuiCAD.revealInCanvasSourceTarget")).toBe(true));
    expect(shortcut(true)).toBe("nuinuiCAD.revealInCanvas");
    panel = openPanelFor(editor);
    const toView: ExtensionToVscodeMessage[] = [];
    const toHost: VscodeToExtensionMessage[] = [];
    panel.webview.postMessage.mockImplementation((message: ExtensionToVscodeMessage) => {
      const data = JSON.parse(JSON.stringify(message));
      toView.push(data);
      queueMicrotask(() => act(() => window.dispatchEvent(new MessageEvent("message",{data}))));
      return Promise.resolve(true);
    });
    const api: VscodeWebviewApi = { postMessage: message => {
      toHost.push(message);
      const request = (async () => {
        for (const [listener] of panel!.webview.onDidReceiveMessage.mock.calls) await listener(JSON.parse(JSON.stringify(message)));
      })().catch(error=>{errors.push(error);});
      pending.add(request);
      void request.then(()=>pending.delete(request));
    } };
    setVscodeWebviewApi(api);
    useCadDocumentStore.setState(initialCadDocumentState());
    useCadUiStore.setState(initialCadUiState());
    const { VSCodeApp } = await vi.importActual<typeof import("../../src/vscode/VSCodeApp")>("../../src/vscode/VSCodeApp.tsx?issue3302-stage2");
    mounted = render(createElement(VSCodeApp,{api}));
    await vi.waitFor(()=>expect(toHost.findLast(message=>message.type==="canvasFrameDrawn")).toMatchObject({documentVersion:doc.version}),{timeout:10000});
    const evaluationReply = toView.findLast(message=>message.type==="rustEvaluationResponse");
    if(evaluationReply?.type!=="rustEvaluationResponse")throw Error("Missing registered normal native evaluation");
    const evaluation=evaluationPayloadToResult(evaluationReply.payload as EvaluationPayload);
    expect(evaluation.errors).toEqual([]);
    const evaluationRequests=toHost.filter(message=>message.type==="rustEvaluationRequest").length;
    const {decodeContainerReveal,containerRevealMembershipAuthorityFor}=await import("../../src/vscode/containerRevealProjection");
    const {canvasRuntimePresentationFor}=await import("../../src/vscode/multiDocumentRuntimeTransport");
    const publication=toView.findLast(message=>message.type==="multiDocumentGraphPublication");
    if(publication?.type!=="multiDocumentGraphPublication"||publication.status!=="current"||!publication.canvasRuntime)
      throw Error("Missing current graph membership publication");
    const authority=canvasRuntimePresentationFor(publication.canvasRuntime);
    expect(authority.containerRevealMembership?.declarations.length).toBeGreaterThan(2);
    const sharedAuthority=containerRevealMembershipAuthorityFor(compiled,graph.rootDocumentId,graph.graphRevision,graph.sourceRevision);
    expect(sharedAuthority).toBe(containerRevealMembershipAuthorityFor(compiled,graph.rootDocumentId,graph.graphRevision,graph.sourceRevision));
    expect(authority.containerRevealMembership).toEqual(sharedAuthority);
    const {decodeBelongingRangeTemplates}=await import("../../src/vscode/containerRevealProjection");
    expect(decodeBelongingRangeTemplates(authority)).not.toBeNull();
    const rangeRoot=compiled.document!.elements.find(element=>element.name==="RootLine")!;
    const {replaceCanvasSelection,selectGeneratedCanvasOccurrence}=await import("../../src/commands/selectionCommands");
    await act(async()=>{
      panel!.active=true;mocks.activeTabInput=canvasTabInputFor();emitPanelViewState(panel!);emitTabsChange();
      expect(replaceCanvasSelection([rangeRoot.id],rangeRoot.id,true,"requested",
        useCadUiStore.getState().canvasSelectionEligibleElementIds??undefined,authority.elements)).toBe(true);
    });
    expect(useCadUiStore.getState().selectedElementIds).toEqual([rangeRoot.id]);
    await vi.waitFor(()=>expect(toHost.findLast(m=>m.type==="canvasObservationPublication")?.snapshot).toMatchObject({canvasCanSelectBelongingRange:true}));

    await vi.waitFor(()=>expect(latestContextValueFor("nuinuiCAD.canvasCanSelectBelongingRange")).toBe(true));
    const viewportBeforeRange=useCadUiStore.getState().canvasViewport;
    let equivalentChoice:((value:unknown)=>void)|undefined;
    let equivalentItems:readonly {label:string}[]=[];
    mocks.showQuickPick.mockImplementationOnce(async(items:readonly {label:string}[])=>{
      equivalentItems=items;return new Promise(resolve=>{equivalentChoice=resolve;});
    });
    await act(async()=>{commandHandlerFor("nuinuiCAD.selectParentGroup")!();});
    await vi.waitFor(()=>expect(equivalentItems.some(item=>item.label==="Outer")).toBe(true));
    await act(async()=>{
      const ui=useCadUiStore.getState();
      useCadUiStore.setState({hiddenCanvasLayerIds:new Set(ui.hiddenCanvasLayerIds),
        canvasLayerViewOverrides:new Map([...ui.canvasLayerViewOverrides].map(([id,row])=>[id,{...row}]))});
    });
    await act(async()=>{equivalentChoice!(equivalentItems.find(item=>item.label==="Outer"));await Promise.all([...pending]);});
    await vi.waitFor(()=>expect(useCadUiStore.getState().selectionSubject).toMatchObject({kind:"range",subject:{name:"Outer"}}));
    expect(useCadUiStore.getState().selectedElementIds).toEqual([]);
    const rangeOverlay=await vi.waitFor(()=>{
      const frame=mounted!.container.querySelector('[data-belonging-range-frame]');
      expect(frame).not.toBeNull();return frame!;
    });
    expect(rangeOverlay.querySelector("text")?.textContent).toBe("Outer");
    expect(rangeOverlay.getAttribute("data-belonging-range-kind")).toBe("namespace");
    const selectedRange=useCadUiStore.getState().selectionSubject;
    const priorHidden=useCadUiStore.getState().hiddenCanvasLayerIds;
    const priorOverrides=useCadUiStore.getState().canvasLayerViewOverrides;
    await act(async()=>{
      useCadUiStore.setState({hiddenCanvasLayerIds:new Set(priorHidden),
        canvasLayerViewOverrides:new Map([...priorOverrides].map(([id,row])=>[id,{...row}]))});
      await Promise.all([...pending]);
    });
    expect(useCadUiStore.getState().selectionSubject).toBe(selectedRange);
    expect(mounted!.container.querySelector('[data-belonging-range-frame]')).not.toBeNull();
    const belongingContext=mounted!.container.querySelector("[data-vscode-context]")!;
    await act(async()=>fireEvent.contextMenu(belongingContext,{button:2,clientX:490,clientY:390}));
    expect(JSON.parse(belongingContext.getAttribute("data-vscode-context")!)).toMatchObject({
      "nuinuiCAD.canvasHasRangeSelection":true,"nuinuiCAD.canvasHasSelection":false,
      "nuinuiCAD.canvasCanSelectBelongingRange":false
    });
    expect(useCadUiStore.getState().canvasViewport).toEqual(viewportBeforeRange);
    const rectBefore=Number(rangeOverlay.querySelector("rect")!.getAttribute("x"));
    await act(async()=>useCadUiStore.getState().setCanvasViewport({...viewportBeforeRange,panX:viewportBeforeRange.panX+15}));
    await vi.waitFor(()=>expect(Number(mounted!.container.querySelector('[data-belonging-range-frame] rect')!.getAttribute("x"))).toBeCloseTo(rectBefore+15));
    await act(async()=>useCadUiStore.getState().setCanvasViewport(viewportBeforeRange));
    expect(mounted!.container.querySelector('[data-logical-container-reveal]')).toBeNull();
    expect(doc.getText()).toBe(source);
    expect(toHost.filter(message=>message.type==="rustEvaluationRequest")).toHaveLength(evaluationRequests);
    await act(async()=>{commandHandlerFor("nuinuiCAD.clearCanvasSelection")!();await Promise.all([...pending]);});
    await vi.waitFor(()=>expect(useCadUiStore.getState().selectionSubject.kind).toBe("elements"));
    expect(mounted!.container.querySelector('[data-belonging-range-frame]')).toBeNull();
    await act(async()=>expect(replaceCanvasSelection([rangeRoot.id],rangeRoot.id,true,"requested",
      useCadUiStore.getState().canvasSelectionEligibleElementIds??undefined,authority.elements)).toBe(true));
    let staleVisibilityChoice:((value:unknown)=>void)|undefined;
    let staleVisibilityItems:readonly {label:string}[]=[];
    mocks.showQuickPick.mockImplementationOnce(async(items:readonly {label:string}[])=>{
      staleVisibilityItems=items;return new Promise(resolve=>{staleVisibilityChoice=resolve;});
    });
    await act(async()=>{commandHandlerFor("nuinuiCAD.selectParentGroup")!();});
    await vi.waitFor(()=>expect(staleVisibilityItems.some(item=>item.label==="Outer")).toBe(true));
    const originalPoints=useCadUiStore.getState().showCanvasPoints;
    await act(async()=>useCadUiStore.getState().setShowCanvasPoints(!originalPoints));
    await act(async()=>useCadUiStore.getState().setShowCanvasPoints(originalPoints));
    // Snapshot the ordinary selection after the actual presentation
    // transitions, then always settle the native chooser before assertions.
    // The old choice cannot replace that selection with a retired range.
    const afterVisibility=useCadUiStore.getState().selectedElementIds;
    await act(async()=>{staleVisibilityChoice!(staleVisibilityItems.find(item=>item.label==="Outer"));await Promise.all([...pending]);});
    expect(useCadUiStore.getState().selectionSubject.kind).toBe("elements");
    expect(useCadUiStore.getState().selectedElementIds).toEqual(afterVisibility);
    await vi.waitFor(()=>expect(useCadUiStore.getState().canvasSelectionEligibleElementIds?.has(rangeRoot.id)).toBe(true));
    await act(async()=>expect(replaceCanvasSelection([rangeRoot.id],rangeRoot.id,true,"requested",
      useCadUiStore.getState().canvasSelectionEligibleElementIds??undefined,authority.elements)).toBe(true));
    mocks.showQuickPick.mockImplementationOnce(async(items:readonly {label:string}[])=>items.find(item=>item.label==="Outer"));
    await act(async()=>{commandHandlerFor("nuinuiCAD.selectParentGroup")!();await Promise.all([...pending]);});
    await vi.waitFor(()=>expect(useCadUiStore.getState().selectionSubject).toMatchObject({kind:"range"}));
    const pointsBefore=useCadUiStore.getState().showCanvasPoints;
    await act(async()=>useCadUiStore.getState().setShowCanvasPoints(!pointsBefore));
    expect(useCadUiStore.getState().selectionSubject.kind).toBe("elements");
    expect(mounted!.container.querySelector('[data-belonging-range-frame]')).toBeNull();
    await act(async()=>useCadUiStore.getState().setShowCanvasPoints(pointsBefore));
    await act(async()=>expect(replaceCanvasSelection([rangeRoot.id],rangeRoot.id,true,"requested",
      useCadUiStore.getState().canvasSelectionEligibleElementIds??undefined,authority.elements)).toBe(true));
    mocks.showQuickPick.mockImplementationOnce(async(items:readonly {label:string}[])=>items.find(item=>item.label==="Outer"));
    await act(async()=>{commandHandlerFor("nuinuiCAD.selectParentGroup")!();await Promise.all([...pending]);});
    await vi.waitFor(()=>expect(useCadUiStore.getState().selectionSubject).toMatchObject({kind:"range"}));
    const actualHide=mounted!.getByRole("checkbox",{name:"Show all layers named Hide"}) as HTMLInputElement;
    expect(actualHide.checked).toBe(true);
    await act(async()=>{fireEvent.click(actualHide);await Promise.all([...pending]);});
    await vi.waitFor(()=>expect(useCadUiStore.getState().canvasSelectionEligibleElementIds?.has(rangeRoot.id)).toBe(false));
    expect(useCadUiStore.getState().selectionSubject.kind).toBe("elements");
    expect(mounted!.container.querySelector('[data-belonging-range-frame]')).toBeNull();
    await act(async()=>{fireEvent.click(actualHide);await Promise.all([...pending]);});
    await vi.waitFor(()=>expect(useCadUiStore.getState().canvasSelectionEligibleElementIds?.has(rangeRoot.id)).toBe(true));
    const savedLine=[...evaluation.computedGeometry.values()].find(g=>g.kind==="line"&&g.start.x===300)!;
    const savedInstance=authority.elements.find(element=>element.type==="moduleInstance"&&element.name==="Saved")!;
    await act(async()=>expect(replaceCanvasSelection([savedLine.elementId],savedLine.elementId,true,"requested",
      useCadUiStore.getState().canvasSelectionEligibleElementIds??undefined,authority.elements)).toBe(true));
    await vi.waitFor(()=>expect(latestContextValueFor("nuinuiCAD.canvasCanSelectBelongingRange")).toBe(true));
    mocks.showQuickPick.mockImplementationOnce(async(items:readonly {label:string;description:string}[])=>{
      expect(items.find(item=>item.label==="Saved")?.description).toContain("1 drawable");
      return items.find(item=>item.label==="Saved");
    });
    await act(async()=>{commandHandlerFor("nuinuiCAD.selectParentGroup")!();await Promise.all([...pending]);});
    await vi.waitFor(()=>expect(useCadUiStore.getState().selectedElementIds).toEqual([savedInstance.id]));
    expect(useCadUiStore.getState().selectionSubject.kind).toBe("elements");
    expect(mounted!.container.querySelector('[data-module-instance-selection-frame]')).not.toBeNull();
    expect(mounted!.container.querySelector('[data-belonging-range-frame]')).toBeNull();
    await act(async()=>{commandHandlerFor("nuinuiCAD.clearCanvasSelection")!();await Promise.all([...pending]);});
    const generated=[...evaluation.computedGeometry.values()].find(g=>g.kind==="line"&&g.start.x===500)!;
    await act(async()=>{expect(selectGeneratedCanvasOccurrence(generated.elementId)).toBe(true);});
    await vi.waitFor(()=>expect(latestContextValueFor("nuinuiCAD.canvasCanSelectBelongingRange")).toBe(true));
    await act(async()=>fireEvent.contextMenu(belongingContext,{button:2,clientX:490,clientY:390}));
    expect(JSON.parse(belongingContext.getAttribute("data-vscode-context")!)).toMatchObject({
      "nuinuiCAD.canvasHasRangeSelection":false,"nuinuiCAD.canvasHasSelection":false,
      "nuinuiCAD.canvasCanSelectBelongingRange":true
    });
    const beforeSingle=mocks.showQuickPick.mock.calls.length;
    await act(async()=>{commandHandlerFor("nuinuiCAD.selectParentGroup")!();await Promise.all([...pending]);});
    await vi.waitFor(()=>expect(useCadUiStore.getState().selectionSubject).toMatchObject({kind:"range",subject:{name:"Repeated",visibleMemberIds:[generated.elementId]}}));
    expect(mocks.showQuickPick.mock.calls.length).toBe(beforeSingle);
    await vi.waitFor(()=>expect(mounted!.container.querySelector('[data-belonging-range-label]')?.textContent).toBe("Repeated[0]"));
    await act(async()=>{commandHandlerFor("nuinuiCAD.clearCanvasSelection")!();await Promise.all([...pending]);});
    await act(async()=>{expect(replaceCanvasSelection([rangeRoot.id],rangeRoot.id,true,"requested",
      useCadUiStore.getState().canvasSelectionEligibleElementIds??undefined,authority.elements)).toBe(true);});
    let chooseRange:((value:unknown)=>void)|undefined;
    let chooseItems:readonly {label:string}[]=[];
    mocks.showQuickPick.mockImplementationOnce(async(items:readonly {label:string}[])=>{
      chooseItems=items;return new Promise(resolve=>{chooseRange=resolve;});
    });
    await act(async()=>{commandHandlerFor("nuinuiCAD.selectParentGroup")!();});
    await vi.waitFor(()=>expect(chooseItems.some(item=>item.label==="Outer")).toBe(true));
    // A different selection while the native chooser is open retires its exact authority.
    await act(async()=>{expect(selectGeneratedCanvasOccurrence(generated.elementId)).toBe(true);});
    await act(async()=>{chooseRange!(chooseItems.find(item=>item.label==="Outer"));await Promise.all([...pending]);});
    expect(useCadUiStore.getState().selectionSubject).toMatchObject({kind:"generated",generatedElementId:generated.elementId});
    await act(async()=>{commandHandlerFor("nuinuiCAD.clearCanvasSelection")!();await Promise.all([...pending]);});
    await act(async()=>{expect(replaceCanvasSelection([rangeRoot.id],rangeRoot.id,true,"requested",
      useCadUiStore.getState().canvasSelectionEligibleElementIds??undefined,authority.elements)).toBe(true);});
    chooseRange=undefined;chooseItems=[];
    mocks.showQuickPick.mockImplementationOnce(async(items:readonly {label:string}[])=>{
      chooseItems=items;return new Promise(resolve=>{chooseRange=resolve;});
    });
    await act(async()=>{commandHandlerFor("nuinuiCAD.selectParentGroup")!();});
    await vi.waitFor(()=>expect(chooseItems.some(item=>item.label==="Outer")).toBe(true));
    await act(async()=>useCadUiStore.getState().setActiveMeasurementInsertTarget({
      elementId:rangeRoot.id,parameterKey:"start",mode:"distance",point1Anchor:null,point2Anchor:null,lineId:null,
      displayedExpression:"",selectionStart:0,selectionEnd:0
    }));
    await act(async()=>useCadUiStore.getState().setActiveMeasurementInsertTarget(null));
    await act(async()=>{chooseRange!(chooseItems.find(item=>item.label==="Outer"));await Promise.all([...pending]);});
    expect(useCadUiStore.getState().selectedElementIds).toEqual([rangeRoot.id]);
    expect(useCadUiStore.getState().selectionSubject.kind).toBe("elements");
    await act(async()=>{commandHandlerFor("nuinuiCAD.clearCanvasSelection")!();await Promise.all([...pending]);});
    expect(toHost.filter(message=>message.type==="rustEvaluationRequest")).toHaveLength(evaluationRequests);

    const {resolveContainerMembershipFrames}=await import("../../src/model/containerRevealMembership");
    const invoke = async(fragment:string,offset:number,available=true) => {
      await placeCaret(source.indexOf(fragment)+offset);
      await vi.waitFor(()=>expect(latestContextValueFor("nuinuiCAD.revealInCanvasSourceTarget"),fragment).toBe(available));
      const id=shortcut(available);
      const start=toView.length;
      await act(async()=>{commandHandlerFor(id)!();await Promise.all([...pending]);});
      return start;
    };
    for(const [fragment,offset,kind,name,expected] of [
      ["group All",6,"geometrySet","All",[[0,100,110,200,210,300]]],
      ["namespace Outer",10,"namespace","Outer",[[0,100,110,200,210,300]]],
      ["group Inside",6,"geometrySet","Inside",[[100,110],[200,210]]],
      ["instance Repeated",9,"moduleInstance","Repeated",[[500],[600]]]
    ] as const){
      const start=await invoke(fragment,offset);
      const request=await vi.waitFor(()=>{
        const message=toView.slice(start).find(m=>m.type==="canvasNavigationRequest");
        if(message?.type!=="canvasNavigationRequest")throw Error("No registered container navigation");
        return message;
      });
      expect(request).toMatchObject({documentVersion:doc.version,graphRevision:graph.graphRevision,
        sourceRevision:graph.sourceRevision,sourceTarget:{kind:"container-declaration",containerKind:kind,name,documentId:graph.rootDocumentId}});
      if(request.sourceTarget?.kind!=="container-declaration")throw Error("Container target not transported");
      expect("runtimeProjection" in request ? request.runtimeProjection : undefined).toBeUndefined();
      const decoded=decodeContainerReveal(request.sourceTarget,request.containerProjection,authority);
      if(!decoded)throw Error("Exact typed graph projection not decoded: "+name);
      const frames=resolveContainerMembershipFrames(decoded,compiled.document!.elements,evaluation);
      if(frames.status!=="ready")throw Error(frames.reason);
      expect(frames.frames.map(frame=>frame.members.map(member=>{
        const g=evaluation.computedGeometry.get(member.elementId);
        return g?.kind==="line"?g.start.x:null;
      }))).toEqual(expected);
      await vi.waitFor(()=>expect(toHost.find(m=>m.type==="canvasNavigationResult"&&m.requestId===request.requestId))
        .toMatchObject({status:"resolved",degradations:[]}));
      await vi.waitFor(()=>{
        const overlays=Array.from(mounted!.container.querySelectorAll("[data-container-reveal-frame]"));
        expect(overlays).toHaveLength(expected.length);
        expect(overlays.map(el=>el.getAttribute("data-container-reveal-kind"))).toEqual(expected.map(()=>kind));
        expect(overlays.map(el=>el.getAttribute("data-container-reveal-owner"))).toEqual(frames.frames.map(f=>f.owner?.runtimeElementId??null));
        for(const [i,overlay] of overlays.entries()){
          const r=overlay.querySelector("rect")!;
          const x=Number(r.getAttribute("x")),y=Number(r.getAttribute("y"));
          const w=Number(r.getAttribute("width")),h=Number(r.getAttribute("height"));
          expect(x).toBeGreaterThanOrEqual(0);expect(y).toBeGreaterThanOrEqual(0);
          expect(x+w).toBeLessThanOrEqual(500);expect(y+h).toBeLessThanOrEqual(400);
          const worldXs=expected[i]!;
          const v=useCadUiStore.getState().canvasViewport;
          const left=worldToScreen({x:Math.min(...worldXs),y:10},{width:500,height:400},v);
          const right=worldToScreen({x:Math.max(...worldXs),y:0},{width:500,height:400},v);
          expect(x).toBeCloseTo(left.x-8);expect(y).toBeCloseTo(left.y-8);
          expect(w).toBeCloseTo(right.x-left.x+16);expect(h).toBeCloseTo(right.y-left.y+16);
          expect(r.getAttribute("stroke")).toBe("var(--canvas-selection-outline)");
          expect(overlay.querySelector("text")?.textContent).toContain(name);
          if(kind==="moduleInstance")expect(overlay.querySelector("text")?.textContent).toContain(`[${i}]`);
        }
      });
      expect(useCadUiStore.getState().selectedElementIds).toEqual([]);
      if (!request.containerProjection) throw Error("Missing authentic member wire");
      // The genuine current JSON above succeeds. Malformed nested provenance
      // on the same member must instead return null, never throw in the
      // decoder or navigate using a partially present source location.
      const malformedMember = (edit: (member: Record<string,unknown>)=>void) => {
        const wire=JSON.parse(JSON.stringify(request.containerProjection));
        edit(wire.contexts[0].selection.members[0]);
        return wire as NonNullable<typeof request.containerProjection>;
      };
      const malformedOwner = (edit: (owner: Record<string,unknown>)=>void) =>
        malformedMember(member=>edit(member.owner as Record<string,unknown>));
      const malformedOrigin = (edit: (origin: Record<string,unknown>)=>void) =>
        malformedOwner(owner=>edit(owner.origin as Record<string,unknown>));
      const malformed = [
        malformedOwner(owner=>{owner.sourceLocation={};}),
        malformedOwner(owner=>{owner.sourceLocation={source:owner.source,range:null};}),
        malformedOwner(owner=>{owner.statement={range:{}};}),
        malformedOwner(owner=>{owner.sourceIdentity=false;})
      ];
      if(name==="Outer")malformed.push(malformedMember(member=>{
        (member.source as Record<string,unknown>).via=null;
      }));
      if(name==="Inside")malformed.push(
        malformedOrigin(origin=>{origin.sourceLocation={};}),
        malformedOrigin(origin=>{origin.sourceLocation={source:origin.source,range:null};}),
        malformedOrigin(origin=>{origin.runtimeInstancePath=null;}),
        malformedOrigin(origin=>{origin.instancePath={};})
      );
      for(const wire of malformed)expect(decodeContainerReveal(request.sourceTarget,wire,authority)).toBeNull();
      const beforeMalformed=toHost.length;
      await act(async()=>window.dispatchEvent(new MessageEvent("message",{data:{
        ...request,containerProjection:malformed[0]
      }})));
      await vi.waitFor(()=>expect(toHost.slice(beforeMalformed).find(m=>m.type==="canvasNavigationResult"&&m.requestId===request.requestId))
        .toMatchObject({status:"failed",reason:"source-mismatch"}));
      expect(useCadUiStore.getState().selectedElementIds).toEqual([]);
      if (name === "All") {
        // Inject delayed/incorrect transport copies at the same actual
        // Webview receiver, not a second membership resolver.
        const actualForeign=compiled.document!.elements.find(element=>element.name==="Ordinary");
        if(!actualForeign||!request.containerProjection)throw Error("Missing unrelated control drawable");
        const forged=JSON.parse(JSON.stringify(request.containerProjection)) as NonNullable<typeof request.containerProjection>;
        const original=forged.contexts[0]!.selection.members[0]!;
        // The originally reported pair swap: both runtime IDs agree, but
        // independent source-owner and declaration membership do not.
        const swapped = {...forged,contexts:[{...forged.contexts[0]!,selection:{...forged.contexts[0]!.selection,
          members:[{...original,templateElementId:actualForeign.id,owner:{...original.owner,runtimeElementId:actualForeign.id}},
            ...forged.contexts[0]!.selection.members.slice(1)]}},...forged.contexts.slice(1)]};
        expect(decodeContainerReveal(request.sourceTarget,swapped,authority)).toBeNull();
        const {sourceOwnerForRuntimeElementId}=await import("@nuinuicad/nui-language");
        const actualForeignOwner=sourceOwnerForRuntimeElementId({...compiled,statementMap:compiled.statementMap!},actualForeign.id);
        if(!actualForeignOwner||!("via" in original.source))throw Error("Missing source owner");
        // Even a complete, genuinely current nonmember owner and a forged
        // source atom pointing at it cannot replace the published Group plan.
        const swappedOwner={...swapped,contexts:[{...swapped.contexts[0]!,selection:{...swapped.contexts[0]!.selection,
          members:[{...original,templateElementId:actualForeign.id,owner:actualForeignOwner,
            source:{...original.source,atom:{kind:"drawable" as const,statementId:actualForeignOwner.sourceStatementId,
              statementIndex:actualForeignOwner.sourceStatementIndex}}},...swapped.contexts[0]!.selection.members.slice(1)]}},
          ...swapped.contexts.slice(1)]};
        expect(decodeContainerReveal(request.sourceTarget,swappedOwner,authority)).toBeNull();
        // Membership itself remains correct; the independent current owner
        // still has to prove its Source identity, not just the ordered ID.
        const wrongSourceOwner={...forged,contexts:[{...forged.contexts[0]!,selection:{...forged.contexts[0]!.selection,
          members:[{...original,owner:{...original.owner,statement:{...original.owner.statement,sourceRevision:original.owner.statement.sourceRevision+1}}},
            ...forged.contexts[0]!.selection.members.slice(1)]}},...forged.contexts.slice(1)]};
        expect(decodeContainerReveal(request.sourceTarget,wrongSourceOwner,authority)).toBeNull();
        const wrongRanks={...forged,templateRanks:forged.templateRanks.slice(1)};
        expect(decodeContainerReveal(request.sourceTarget,wrongRanks,authority)).toBeNull();
        expect(decodeContainerReveal(request.sourceTarget,{...forged,contexts:[...forged.contexts,...forged.contexts]},authority)).toBeNull();
        for (const stale of [
          { ...request, containerProjection:swapped },
          { ...request, containerProjection:swappedOwner },
          { ...request, containerProjection:wrongSourceOwner },
          { ...request, graphRevision: graph.graphRevision - 1 },
          { ...request, sourceRevision: graph.sourceRevision + 1 },
          { ...request, containerProjection: undefined }
        ]) {
          const before = toHost.length;
          await act(async()=>window.dispatchEvent(new MessageEvent("message",{data:JSON.parse(JSON.stringify(stale))})));
          await vi.waitFor(()=>expect(toHost.slice(before).find(m=>m.type==="canvasNavigationResult"&&m.requestId===request.requestId))
            .toMatchObject({status:"failed",reason:"source-mismatch"}));
          expect(useCadUiStore.getState().selectedElementIds).toEqual([]);
        }
      }
      if(name==="Inside"&&request.containerProjection){
        const projection=request.containerProjection;
        const first=projection.contexts[0]!,second=projection.contexts[1]!;
        const member=first.selection.members[0]!;
        const origin=member.owner.origin;
        if(!origin)throw Error("Missing concrete Module owner");
        const wrongPath={...projection,contexts:[{...first,selection:{...first.selection,members:[
          {...member,owner:{...member.owner,origin:{...origin,runtimeInstancePath:second.instancePath}}},
          ...first.selection.members.slice(1)]}},second]};
        expect(decodeContainerReveal(request.sourceTarget,wrongPath,authority)).toBeNull();
      }
    }
    expect(toHost.filter(message=>message.type==="rustEvaluationRequest")).toHaveLength(evaluationRequests);
    const emptyStart=toView.length, emptyErrors=mocks.showErrorMessage.mock.calls.length;
    await invoke("group Empty",6);
    await vi.waitFor(()=>expect(mocks.showErrorMessage.mock.calls.length).toBeGreaterThan(emptyErrors));
    expect(toView.slice(emptyStart).some(message=>message.type==="canvasNavigationRequest")).toBe(false);
    const blankStart=await invoke("\n\nline Ordinary",1,false);
    expect(toView.slice(blankStart).some(message=>message.type==="canvasNavigationRequest")).toBe(false);
    for (const fragment of ["line Ordinary","instance Left"]) {
      const start=await invoke(fragment,fragment.indexOf(" ")+1);
      const request=await vi.waitFor(()=>{
        const message=toView.slice(start).find(m=>m.type==="canvasNavigationRequest");
        if(message?.type!=="canvasNavigationRequest")throw Error("No ordinary navigation");
        return message;
      });
      expect(request.sourceTarget).toMatchObject({kind:"statement-owner"});
      expect(request.containerProjection).toBeUndefined();
      await vi.waitFor(()=>expect(toHost.find(m=>m.type==="canvasNavigationResult"&&m.requestId===request.requestId))
        .toMatchObject({status:"resolved",degradations:[]}));
      expect(useCadUiStore.getState().selectedElementIds).toHaveLength(1);
    }
    // Normal Instance selection still owns its frame and history; logical
    // Reveal neither consumes that selection nor makes an edit/undo entry.
    const selectionBefore=useCadUiStore.getState().selectionSubject;
    const pastBefore=useCadDocumentStore.getState().selectionPast;
    const futureBefore=useCadDocumentStore.getState().selectionFuture;
    const nativeBefore=toHost.filter(message=>message.type==="rustEvaluationRequest").length;
    const logicalReveal=async(fragment:string,offset:number)=>{
      const start=await invoke(fragment,offset);
      const request=await vi.waitFor(()=>{
        const m=toView.slice(start).find(m=>m.type==="canvasNavigationRequest");
        if(m?.type!=="canvasNavigationRequest")throw Error("No logical Reveal request");
        return m;
      });
      await vi.waitFor(()=>expect(toHost.find(m=>m.type==="canvasNavigationResult"&&m.requestId===request.requestId))
        .toMatchObject({status:"resolved",degradations:[]}));
      expect(useCadUiStore.getState().selectionSubject).toEqual(selectionBefore);
      expect(useCadDocumentStore.getState().selectionPast).toBe(pastBefore);
      expect(useCadDocumentStore.getState().selectionFuture).toBe(futureBefore);
      return request;
    };
    const logicalFrames=()=>Array.from(mounted!.container.querySelectorAll("[data-container-reveal-frame]"));
    const temporaryCount=()=>mounted!.container.querySelector('[data-immutable-geometry-reveal="cohort"]')?.getAttribute("data-layer-only-reveal-count");
    const assertFit=(minX:number,maxX:number,minY:number,maxY:number)=>{
      const zoom=Math.min(20,maxX===minX?Infinity:436/(maxX-minX),maxY===minY?Infinity:336/(maxY-minY));
      const v=useCadUiStore.getState().canvasViewport;
      expect(v.zoom).toBeCloseTo(zoom);
      expect(v.panX).toBeCloseTo(-(minX+maxX)/2*zoom);
      expect(v.panY).toBeCloseTo((minY+maxY)/2*zoom);
    };
    const hide=mounted.getByRole("checkbox",{name:"Show all layers named Hide"}) as HTMLInputElement;
    expect(hide.checked).toBe(true);
    await act(async()=>fireEvent.click(hide));
    await vi.waitFor(()=>expect(hide.checked).toBe(false));
    await logicalReveal("group All",6);
    await vi.waitFor(()=>expect(logicalFrames()).toHaveLength(1));
    expect(temporaryCount()).toBe("1"); // RootLine only, not Ordinary on same Layer.
    assertFit(0,300,0,10);
    await logicalReveal("group HiddenOnly",6);
    expect(temporaryCount()).toBe("1");
    assertFit(0,10,0,0);
    await act(async()=>fireEvent.keyDown(window,{key:"Escape"}));
    expect(logicalFrames()).toHaveLength(0);expect(temporaryCount()).toBeUndefined();
    await logicalReveal("namespace Outer",10);
    expect(temporaryCount()).toBe("1");
    await act(async()=>fireEvent.click(hide));
    await vi.waitFor(()=>expect(hide.checked).toBe(true));
    expect(logicalFrames()).toHaveLength(0);expect(temporaryCount()).toBeUndefined();
    const lines=mounted.getByRole("checkbox",{name:"Show all layers named Lines"}) as HTMLInputElement;
    await act(async()=>fireEvent.click(lines));
    await vi.waitFor(()=>expect(lines.checked).toBe(false));
    await logicalReveal("namespace Body",10);
    expect(logicalFrames()).toHaveLength(2);
    expect(temporaryCount()).toBe("4");
    assertFit(100,210,0,10);
    await act(async()=>fireEvent.click(lines));
    expect(logicalFrames()).toHaveLength(0);expect(temporaryCount()).toBeUndefined();
    const savedLayer=mounted.getByRole("checkbox",{name:"Show all layers named SavedLayer"}) as HTMLInputElement;
    await act(async()=>fireEvent.click(savedLayer));
    await vi.waitFor(()=>expect(savedLayer.checked).toBe(false));
    await logicalReveal("instance Repeated",9);
    expect(logicalFrames()).toHaveLength(2);
    expect(temporaryCount()).toBe("2"); // Not the ordinary Saved call sharing the layer.
    assertFit(500,600,0,10);
    await act(async()=>fireEvent.click(savedLayer));
    expect(logicalFrames()).toHaveLength(0);expect(temporaryCount()).toBeUndefined();
    await logicalReveal("group Inside",6);
    expect(logicalFrames()).toHaveLength(2);
    await act(async()=>useCadUiStore.getState().setShowCanvasPoints(false));
    expect(logicalFrames()).toHaveLength(0);
    await logicalReveal("group Inside",6);
    await act(async()=>useCadUiStore.getState().setSelectedElementId(null));
    expect(logicalFrames()).toHaveLength(0);
    await invoke("line Ordinary",5);
    await vi.waitFor(()=>expect(logicalFrames()).toHaveLength(0));
    expect(toHost.filter(message=>message.type==="rustEvaluationRequest")).toHaveLength(nativeBefore);
    expect(doc.getText()).toBe(source);
    expect(editor.edit).not.toHaveBeenCalled();
    expect(errors).toEqual([]);
  } finally {
    await act(async()=>{mounted?.unmount();await Promise.all([...pending]);});
    panel?.dispose();
    setVscodeWebviewApi(previousApi);
    getContext.mockRestore();width.mockRestore();height.mockRestore();bounds.mockRestore();
    native.dispose();mocks.actualNativeRustProcess=undefined;
    context?.subscriptions.forEach(disposable=>disposable.dispose());
    await rm(folder,{recursive:true,force:true});
  }
},30000);

it("#3306 registered nested public member definition, reference copy and standalone snapshot", async () => {
  const folder = realpathSync(await mkdtemp(join(tmpdir(), "nui-3306-nested-public-")));
  const root = join(folder, "root.nui");
  const library = ["nui 1","export module NotchConvexDoubleCurveTrim(X:number) {",
    "line center=segment(start:(X,0),end:(X+12,5))", "line inner=segment(start:(X,12),end:(X+12,17))",
    "export { center:center }", "}", ""].join("\n");
  const source=["nui 1",'import "./lib.nui" as notchLib',"module BackBody(Shift:number) {",
    "namespace seam {", "namespace notch {",
    "instance hand_notch=notchLib::NotchConvexDoubleCurveTrim(X:10+Shift)",
    "instance leg_notch=notchLib::NotchConvexDoubleCurveTrim(X:60+Shift)", "}", "}", "}",
    "example {","instance Demo=BackBody(Shift:0)","instance Other=BackBody(Shift:120)","}", ""].join("\n");
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown as string;
  const native = new RustEvaluationProcess(binary, { localLabelPresentation: true });
  const previousApi = vscodeWebviewApi();
  vi.stubEnv("VITE_EVALUATION_ENGINE", "rust");
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  const canvasContext = new Proxy({}, {
    get: (_target, key) => key === "measureText" ? (value: string) => ({ width: value.length * 6 }) : () => undefined,
    set: () => true
  }) as CanvasRenderingContext2D;
  const getContext = trackMock(vi.spyOn(HTMLCanvasElement.prototype, "getContext")).mockReturnValue(canvasContext);
  const width = trackMock(vi.spyOn(HTMLElement.prototype, "clientWidth", "get")).mockReturnValue(500);
  const height = trackMock(vi.spyOn(HTMLElement.prototype, "clientHeight", "get")).mockReturnValue(400);
  const bounds = trackMock(vi.spyOn(HTMLElement.prototype, "getBoundingClientRect")).mockReturnValue({
    x: 0, y: 0, width: 500, height: 400, top: 0, right: 500, bottom: 400, left: 0, toJSON: () => ({})
  } as DOMRect);
  let context: ReturnType<typeof setup> | undefined;
  let mounted: ReturnType<typeof render> | undefined;
  let panel: TestPanel | undefined;
  const pending = new Set<Promise<void>>();
  const delivering = new Set<Promise<void>>();
  const drainBridge = async () => {
    // A host response can synchronously enqueue another webview request.
    // Drain both tracked sides, not merely the original inbound snapshot.
    for(let pass=0;pass<10;pass++){
      const work=[...pending,...delivering];
      if(!work.length)return;
      await Promise.all(work);
    }
    throw Error("Nested public member Host bridge did not drain");
  };
  const errors: unknown[] = [];
  try {
    await writeFile(root, source);
    await writeFile(join(folder, "lib.nui"), library);
    const doc = documentFor(root, `file://${root}`, source);
    doc.languageId = "nui";
    const editor = editorFor(doc);
    mocks.actualNativeRustProcess = native;
    copyTestReferenceRoles.staged = true;
    context = setup(false, editor, [doc], undefined, undefined, activateProductionEntry);
    const host = (await import("./multiDocumentHost")).activeVscodeMultiDocumentHost()!;
    await waitForRegisteredSourceDiagnostics(host, doc, source);
    const graph = await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument);
    if (!graph?.compiled.document) throw Error("Missing current exact compiled graph");
    const compiled = graph.compiled;
    panel = openPanelFor(editor);
    const toView: ExtensionToVscodeMessage[] = [];
    const toHost: VscodeToExtensionMessage[] = [];
    panel.webview.postMessage.mockImplementation((message: ExtensionToVscodeMessage) => {
      const data = JSON.parse(JSON.stringify(message));
      toView.push(data);
      const delivery=Promise.resolve().then(()=>{window.dispatchEvent(new MessageEvent("message",{data}));});
      delivering.add(delivery);
      void delivery.then(()=>delivering.delete(delivery),error=>{errors.push(error);delivering.delete(delivery);});
      return Promise.resolve(true);
    });
    const api: VscodeWebviewApi = { postMessage: message => {
      toHost.push(message);
      const request = Promise.resolve().then(async () => {
        for (const [listener] of panel!.webview.onDidReceiveMessage.mock.calls) await listener(JSON.parse(JSON.stringify(message)));
      }).catch(error=>{errors.push(error);});
      pending.add(request);
      void request.then(()=>pending.delete(request));
    } };
    setVscodeWebviewApi(api);
    useCadDocumentStore.setState(initialCadDocumentState());
    useCadUiStore.setState(initialCadUiState());
    const { VSCodeApp } = await vi.importActual<typeof import("../../src/vscode/VSCodeApp")>("../../src/vscode/VSCodeApp.tsx?issue3306-nested-public");
    await act(async()=>{mounted=render(createElement(VSCodeApp,{api}));await drainBridge();});
    await vi.waitFor(()=>expect(toHost.findLast(message=>message.type==="canvasFrameDrawn")).toMatchObject({documentVersion:doc.version}),{timeout:10000});
    const evaluationReply = toView.findLast(message=>message.type==="rustEvaluationResponse");
    if(evaluationReply?.type!=="rustEvaluationResponse")throw Error("Missing registered normal native evaluation");
    const evaluation=evaluationPayloadToResult(evaluationReply.payload as EvaluationPayload);
    expect(evaluation.errors).toEqual([]);
    const viewport=mounted!.container.querySelector<HTMLElement>("[data-canvas-viewport='true']")!;
    const click=async(x:number,y:number)=>{
      const p=worldToScreen({x,y},{width:500,height:400},useCadUiStore.getState().canvasViewport);
      await act(async()=>{
        panel!.active=true;mocks.activeTabInput=canvasTabInputFor();emitPanelViewState(panel!);
        viewport.focus();fireEvent.pointerDown(viewport,{clientX:p.x,clientY:p.y,pointerId:3306,button:0,buttons:1});
        fireEvent.pointerUp(viewport,{clientX:p.x,clientY:p.y,pointerId:3306,button:0,buttons:0});await drainBridge();
      });
    };
    const {nestedPublicCanvasMemberFor,queryDslCanvasSourceDefinitionQualified}=await import("@nuinuicad/nui-language");
    const observation=()=>toHost.findLast(m=>m.type==="canvasObservationPublication");
    const command=async(id:string,argument?:unknown)=>act(async()=>{
      await commandHandlerFor(id)!(argument);await drainBridge();
    });
    const contextMenu=async(x:number,y:number)=>{
      const p=worldToScreen({x,y},{width:500,height:400},useCadUiStore.getState().canvasViewport);
      await act(async()=>{fireEvent.contextMenu(viewport,{clientX:p.x,clientY:p.y,button:2});await drainBridge();});
      return JSON.parse(viewport.dataset.vscodeContext??"{}");
    };
    const select=async(x:number,y:number,id:string)=>{
      await click(x,y);
      if(!useCadUiStore.getState().selectedElementIds.length)await click(x,y);
      await vi.waitFor(()=>expect(useCadUiStore.getState().selectedElementIds).toEqual([id]));
      await vi.waitFor(()=>expect(observation()).toMatchObject({snapshot:{selectedElementIds:[id],isCurrent:true}}));
    };
    const centerId=(x:number,y:number)=>{
      const row=[...evaluation.computedGeometry.entries()].find(([,g])=>g.kind==="line"&&g.start.x===x&&g.start.y===y);
      if(!row||row[1].kind!=="line")throw Error("missing actual evaluated segment");
      expect(row[1].end).toMatchObject({x:x+12,y:y+5});
      return row[0];
    };
    const copyCommand="nuinuiCAD.copyCanvasReference",snapshotCommand="nuinuiCAD.duplicateAsSnapshot",definitionCommand="nuinuiCAD.goToSourceDefinition";
    const evaluationCount=toHost.filter(m=>m.type==="rustEvaluationRequest").length;
    for(const [name,x] of [["hand_notch",10],["leg_notch",60],["hand_notch",130]] as const){
      const id=centerId(x,0),callee="NotchConvexDoubleCurveTrim";
      const offset=source.indexOf("instance "+name)+("instance "+name+"=notchLib::").length;
      const proof=nestedPublicCanvasMemberFor(compiled,id);
      expect(proof).toMatchObject({runtimeElementId:id,receiver:{segments:["seam","notch",name]},memberName:"center",moduleDefinitionScope:"BackBody"});
      expect(queryDslCanvasSourceDefinitionQualified({source:compiled.moduleRuntimeContext!.graph.rootSource,compiled,runtimeElementId:id}))
        .toMatchObject({source:{documentId:compiled.moduleRuntimeContext!.rootDocumentId},range:{from:offset,to:offset+callee.length}});
      await select(x+6,2.5,id);
      expect(observation()).toMatchObject({snapshot:{nativeSelection:{count:1,containsReadOnlyOrdinary:true,readOnlyPublicSnapshot:true}}});
      await vi.waitFor(()=>expect(latestContextValueFor("nuinuiCAD.canvasPublicSnapshotReady")).toBe(true));
      expect(latestContextValueFor("nuinuiCAD.canvasSelectionReadOnly")).toBe(true);
      const reference="seam::notch::"+name+".center";
      // The host's boolean can already be true before the current proof reply
      // is delivered. Demand the exact concrete member's receipt, then drain
      // its delivery before simulating a user who can see the command ready.
      const copyProof=await vi.waitFor(()=>{
        const request=toHost.findLast(message=>message.type==="canvasReferenceCopyProof");
        expect(request?.identity).toMatchObject({runtimeElementId:id});
        const result=toView.findLast(message=>message.type==="canvasReferenceCopyProofResult"&&message.generation===request?.generation);
        expect(result?.type==="canvasReferenceCopyProofResult"?result.leaves.map(leaf=>leaf.sourceText):undefined).toContain(reference);
        expect(latestContextValueFor("nuinuiCAD.canvasCanCopyReference")).toBe(true);
        return request!;
      });
      await act(drainBridge);
      const menu=await contextMenu(x+6,2.5);
      expect(menu).toMatchObject({"nuinuiCAD.canvasPublicSnapshotReady":true,webviewSection:"element",
        "nuinuiCAD.canvasCanCopyReference":true,"nuinuiCAD.canvasReferenceCopyGeneration":copyProof.generation});
      // Snapshot-specific permission is not the ordinary Source edit menu receipt.
      expect(menu["nuinuiCAD.canvasSnapshotReady"]).toBeUndefined();
      const clipBefore=mocks.writeReferenceClipboard.mock.calls.length;
      const copyPopup=async()=>{
        await command(copyCommand);
        const popup=await screen.findByRole("tree",{name:"Copy Reference"});
        expect(popup.querySelector("[role=heading]")?.textContent).toBe(reference);
        const leaf=popup.querySelector("[role=treeitem]")!;
        expect(leaf.textContent).toContain("Use inside the definition of BackBody");
        return {popup,leaf};
      };
      const canceled=await copyPopup();
      const cancelOpen=toView.findLast(message=>message.type==="canvasReferenceCopyOpen");
      expect(cancelOpen).toMatchObject({generation:copyProof.generation});
      await act(async()=>{fireEvent.keyDown(canceled.popup,{key:"Escape"});await drainBridge();});
      expect(toView.findLast(message=>message.type==="canvasReferenceCopyFinish")).toMatchObject({requestId:cancelOpen?.requestId,generation:copyProof.generation});
      expect(screen.queryByRole("tree",{name:"Copy Reference"})).toBeNull();
      expect(mocks.writeReferenceClipboard.mock.calls).toHaveLength(clipBefore);
      const confirmed=await copyPopup();
      await act(async()=>{fireEvent.click(confirmed.leaf);await drainBridge();});
      await vi.waitFor(()=>expect(mocks.writeReferenceClipboard.mock.calls.slice(clipBefore)).toEqual([[reference]]));
      mocks.showTextDocument.mockResolvedValue(editor);mocks.openTextDocument.mockResolvedValue(doc);editor.revealRange.mockClear();
      await command(definitionCommand);
      await vi.waitFor(()=>expect(editor.revealRange).toHaveBeenCalledWith(
        expect.objectContaining({start:doc.positionAt(offset),end:doc.positionAt(offset+callee.length)}),expect.anything()));
      expect(mocks.showTextDocument.mock.lastCall?.[0]).toBe(doc);
      const definitionProvider=mocks.definitionRegistrations[0]!.provider as vscode.DefinitionProvider;
      const position=doc.positionAt(offset+1);
      const second=await definitionProvider.provideDefinition(doc as unknown as vscode.TextDocument,new vscode.Position(position.line,position.character),
        {isCancellationRequested:false,onCancellationRequested:()=>({dispose(){}})});
      expect(second).toEqual([expect.objectContaining({targetUri:expect.objectContaining({fsPath:join(folder,"lib.nui")}),
        targetSelectionRange:expect.objectContaining({start:expect.objectContaining({line:1,character:14}),end:expect.objectContaining({line:1,character:40})})})]);
      await select(x+6,2.5,id);
      const target=join(folder,name+"-"+x+".nui");
      const dialogBefore=mocks.showSaveDialog.mock.calls.length;
      mocks.showSaveDialog.mockResolvedValueOnce(undefined);
      await command(snapshotCommand);
      await vi.waitFor(()=>expect(mocks.showSaveDialog.mock.calls).toHaveLength(dialogBefore+1));
      await vi.waitFor(()=>expect(toView.findLast(m=>m.type==="canvasSnapshotSaveFinished")).toBeDefined());
      await expect(readFile(target,"utf8")).rejects.toMatchObject({code:"ENOENT"});
      mocks.showSaveDialog.mockResolvedValue(vscode.Uri.file(target));
      mocks.openTextDocument.mockImplementation(async uri=>documentFor(target,uri.toString(),await readFile(target,"utf8")));
      mocks.showTextDocument.mockImplementation(async (document)=>editorFor(document));
      const start=toHost.length;
      if(name==="hand_notch") await command(snapshotCommand);
      else await command("nuinuiCAD.webview.duplicateAsSnapshot",{...await contextMenu(x+6,2.5),webview:"nuinuiCAD.canvas"});
      await vi.waitFor(async()=>expect(await readFile(target,"utf8")).toBe(`nui 1\n\nline center = segment(start: (${x}, 0), end: (${x+12}, 5))\n`),{timeout:3000});
      await vi.waitFor(()=>expect(mocks.showTextDocument.mock.lastCall?.[0].fileName).toBe(target));
      expect(toHost.slice(start)).toContainEqual(expect.objectContaining({type:"canvasSnapshotSaveValidated",current:true}));
      const fresh=compileDslDocument(await readFile(target,"utf8"));
      if(!isLastGoodDslDocument(fresh))throw Error(JSON.stringify(fresh.diagnostics));
      expect(fresh.document.elements).toHaveLength(1);
      const plan=prepareRustEvaluation(fresh.document.elements,buildEvaluationOptions({compiledDocument:fresh,evaluationLimitIndex:undefined}));
      const reloaded=await evaluatePreparedRust(plan,async input=>await native.request(input) as EvaluationPayload);
      expect(reloaded.errors).toEqual([]);
      expect([...reloaded.computedGeometry.values()]).toEqual([expect.objectContaining({kind:"line",start:expect.objectContaining({x,y:0}),end:expect.objectContaining({x:x+12,y:5})})]);
    }
    // Neither the true private sibling nor an earlier selection's menu may
    // inherit the single public read-only permission.
    const savedMenu=await contextMenu(136,2.5);
    const privateId=centerId(10,12);
    expect(nestedPublicCanvasMemberFor(compiled,privateId)).toBeNull();
    await select(16,14.5,privateId);
    expect(observation()).toMatchObject({snapshot:{nativeSelection:{containsReadOnlyOrdinary:true}}});
    await vi.waitFor(()=>expect(latestContextValueFor("nuinuiCAD.canvasPublicSnapshotReady")).toBe(false));
    expect((await contextMenu(16,14.5))["nuinuiCAD.canvasPublicSnapshotReady"]).toBeUndefined();
    const clipboard=mocks.writeReferenceClipboard.mock.calls.length, dialog=mocks.showSaveDialog.mock.calls.length;
    await command(copyCommand);
    expect(mocks.writeReferenceClipboard.mock.calls).toHaveLength(clipboard);
    await command(snapshotCommand);
    await command("nuinuiCAD.webview.duplicateAsSnapshot",{...savedMenu,webview:"nuinuiCAD.canvas"});
    expect(mocks.showSaveDialog.mock.calls).toHaveLength(dialog);
    // A selection change while the native destination picker is pending
    // cannot reuse the earlier public receipt or save another instance.
    const staleSelectionFile=join(folder,"stale-selection.nui");
    const finished=()=>toView.filter(m=>m.type==="canvasSnapshotSaveFinished").length;
    await select(16,2.5,centerId(10,0));
    let finishBefore=finished();
    mocks.showSaveDialog.mockImplementationOnce(async()=>{
      useCadUiStore.getState().setSelectedElementIds([centerId(60,0)],centerId(60,0));
      return vscode.Uri.file(staleSelectionFile);
    });
    await command(snapshotCommand);
    await vi.waitFor(()=>expect(finished()).toBeGreaterThan(finishBefore));
    await expect(readFile(staleSelectionFile,"utf8")).rejects.toMatchObject({code:"ENOENT"});
    expect(toHost.filter(m=>m.type==="rustEvaluationRequest")).toHaveLength(evaluationCount);
    // A changed saved dependency invalidates the exact graph even when its
    // notification has not yet arrived at the open Canvas.
    await select(16,2.5,centerId(10,0));
    const staleDependencyFile=join(folder,"stale-dependency.nui");
    finishBefore=finished();
    mocks.showSaveDialog.mockImplementationOnce(async()=>{
      await writeFile(join(folder,"lib.nui"),library+"// changed while saving\n");
      return vscode.Uri.file(staleDependencyFile);
    });
    await command(snapshotCommand);
    await vi.waitFor(()=>expect(finished()).toBeGreaterThan(finishBefore));
    await expect(readFile(staleDependencyFile,"utf8")).rejects.toMatchObject({code:"ENOENT"});
    await writeFile(join(folder,"lib.nui"),library);
    expect(doc.getText()).toBe(source);expect(await readFile(root,"utf8")).toBe(source);expect(await readFile(join(folder,"lib.nui"),"utf8")).toBe(library);expect(errors).toEqual([]);
  } finally {
    await act(async()=>{await drainBridge();mounted?.unmount();await drainBridge();});
    panel?.dispose();
    setVscodeWebviewApi(previousApi);
    getContext.mockRestore();width.mockRestore();height.mockRestore();bounds.mockRestore();
    native.dispose();mocks.actualNativeRustProcess=undefined;
    context?.subscriptions.forEach(disposable=>disposable.dispose());
    await rm(folder,{recursive:true,force:true});
  }
},30000);

it.each(["current","cold","module-multiple"] as const)("#3323 registered local generated part Reveal (%s)", withRegisteredHostProof(async mode => {
  const folder = realpathSync(await mkdtemp(join(tmpdir(), "nui-3323-source-")));
  const root = join(folder, "root.nui");
  const fixture = "nui 1\n\nnamespace Outer {\n  line OuterLine=segment(start:(0,30),end:(35,30))\n  namespace Inner {\n    line Top=segment(start:(0,0),end:(20,0))\n    line Bottom=segment(start:(0,15),end:(20,15))\n  }\n}\nline Extra=segment(start:(40,10),end:(55,10))\ngroup Both=Outer::Inner::*\ngroup Overlap=[Outer::Inner::Top,Extra]\n\nmodule Panel(X:number,Y:number) {\n  namespace Edge {\n    line Top=segment(start:(X,Y),end:(X+25,Y))\n    line Bottom=segment(start:(X,Y+15),end:(X+25,Y+15))\n  }\n  line Side=segment(start:(X+25,Y),end:(X+25,Y+15))\n}\ninstance Left=Panel(X:0,Y:65)\ninstance Right=Panel(X:50,Y:65)\n\nline Rail=segment(start:(0,110),end:(25,110))\nline Rail2=segment(start:(0,125),end:(25,125))\ntransformCopy Copies(\n  startPoint:(0,110),\n  endPoint:(50,110),\n  parts:[Top:Rail,Bottom:Rail2],\n)\n";
  const source=mode==="module-multiple"?[
    "nui 1","module Piece(X:number){","namespace Inner {",
    "point A=coordinate(x:X,y:0)","point M=coordinate(x:X+10,y:0)",
    "line L=segment(start:A,end:(X+20,0))",
    "extract Split(source:L,parts:[Lower:start..M,Upper:M..end])",
    "transformCopy Copies(startPoint:A,endPoint:(X,20),parts:[Copy:L,Dot:A])",
    "}","}","instance First=Piece(X:0)","instance Second=Piece(X:100)"
  ].join("\n"):fixture;
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown as string;
  const native = new RustEvaluationProcess(binary, { localLabelPresentation: true });
  const previousApi = vscodeWebviewApi();
  vi.stubEnv("VITE_EVALUATION_ENGINE", "rust");
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  const canvasContext = new Proxy({}, {
    get: (_target, key) => key === "measureText" ? (value: string) => ({ width: value.length * 6 }) : () => undefined,
    set: () => true
  }) as CanvasRenderingContext2D;
  const getContext = trackMock(vi.spyOn(HTMLCanvasElement.prototype, "getContext")).mockReturnValue(canvasContext);
  const width = trackMock(vi.spyOn(HTMLElement.prototype, "clientWidth", "get")).mockReturnValue(500);
  const height = trackMock(vi.spyOn(HTMLElement.prototype, "clientHeight", "get")).mockReturnValue(400);
  const bounds = trackMock(vi.spyOn(HTMLElement.prototype, "getBoundingClientRect")).mockReturnValue({
    x: 0, y: 0, width: 500, height: 400, top: 0, right: 500, bottom: 400, left: 0, toJSON: () => ({})
  } as DOMRect);
  let context: ReturnType<typeof setup> | undefined;
  let mounted: ReturnType<typeof render> | undefined;
  let panel: TestPanel | undefined;
  const pending = new Set<Promise<void>>();
  const errors: unknown[] = [];
  try {
    await writeFile(root, source);
    const doc = documentFor(root, `file://${root}`, source);
    doc.languageId = "nui";
    const editor = editorFor(doc);
    mocks.actualNativeRustProcess = native;
    copyTestReferenceRoles.staged = true;
    context = setup(false, editor, [doc], undefined, undefined, activateProductionEntry);
    const host = (await import("./multiDocumentHost")).activeVscodeMultiDocumentHost()!;
    await waitForRegisteredSourceDiagnostics(host, doc, source);
    const graph = await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument);
    if (!graph?.compiled.document) throw Error("No current exact compiled graph");
    const placeCaret = async (offset:number) => {
      await act(async () => {
        mocks.activeTabInput = new mocks.TabInputText(doc.uri);
        const at = doc.positionAt(offset);
        editor.selection = { anchor:at, active:at, start:at, end:at };
        editor.selections = [editor.selection];
        emitActiveEditorChange(editor);
        for (const listener of [...mocks.selectionChangeListeners]) listener({textEditor:editor,selections:editor.selections});
      });
    };
    if(mode==="cold"){
      await placeCaret(source.lastIndexOf("Top:")+1);
      await act(async()=>{commandHandlerFor("nuinuiCAD.revealInCanvas")!();});
      panel=await vi.waitFor(()=>{
        const opened=mocks.panels.find(candidate=>candidate.viewType==="nuinuiCAD.canvas");
        if(!opened)throw Error("Cold Reveal did not open Canvas");
        return opened;
      });
    }else panel = openPanelFor(editor);
    const toView: ExtensionToVscodeMessage[] = [];
    const toHost: VscodeToExtensionMessage[] = [];
    panel.webview.postMessage.mockImplementation((message: ExtensionToVscodeMessage) => {
      const data = JSON.parse(JSON.stringify(message));
      toView.push(data);
      queueMicrotask(() => act(() => window.dispatchEvent(new MessageEvent("message",{data}))));
      return Promise.resolve(true);
    });
    const api: VscodeWebviewApi = { postMessage: message => {
      toHost.push(message);
      const request = (async () => {
        for (const [listener] of panel!.webview.onDidReceiveMessage.mock.calls) await listener(JSON.parse(JSON.stringify(message)));
      })().catch(error=>{errors.push(error);});
      pending.add(request);
      void request.then(()=>pending.delete(request));
    } };
    setVscodeWebviewApi(api);
    useCadDocumentStore.setState(initialCadDocumentState());
    useCadUiStore.setState(initialCadUiState());
    const { VSCodeApp } = await vi.importActual<typeof import("../../src/vscode/VSCodeApp")>("../../src/vscode/VSCodeApp.tsx?issue3323-local");
    mounted = render(createElement(VSCodeApp,{api}));
    await vi.waitFor(()=>expect(toHost.findLast(message=>message.type==="canvasFrameDrawn")).toMatchObject({documentVersion:doc.version}),{timeout:10000});
    const evaluationReply = toView.findLast(message=>message.type==="rustEvaluationResponse");
    if(evaluationReply?.type!=="rustEvaluationResponse")throw Error("Missing registered normal native evaluation");
    const evaluation=evaluationPayloadToResult(evaluationReply.payload as EvaluationPayload);
    expect(evaluation.errors).toEqual([]);

    const names=mode==="module-multiple"?["Lower","Upper","Copy","Dot"] as const:["Top","Bottom"] as const;
    for(const part of names) {
      const expected=[...evaluation.computedGeometry.entries()].filter(([,geometry])=>{
        if(mode!=="module-multiple"){
          const y=part==="Top"?110:125;
          if(geometry.kind!=="offsetLine")return false;
          if(!geometry.start||!geometry.end)throw Error("Missing evaluated offset line endpoints");
          return geometry.start.x===50&&geometry.start.y===y&&geometry.end.x===75&&geometry.end.y===y;
        }
        if(part==="Dot")return geometry.kind==="point"&&[0,100].includes(geometry.x)&&geometry.y===20;
        const x=part==="Upper"?10:0,y=part==="Copy"?20:0,length=part==="Copy"?20:10;
        if(!("start" in geometry)||!("end" in geometry))return false;
        if(!geometry.start||!geometry.end)throw Error("Missing evaluated generated line endpoints");
        return [x,x+100].includes(geometry.start.x)&&geometry.start.y===y&&
          geometry.end.x===geometry.start.x+length&&geometry.end.y===y;
      }).map(([id])=>id);
      expect(expected,part+JSON.stringify([...evaluation.computedGeometry.values()].map(g=>({kind:g.kind,name:g.name,...("start" in g?{start:g.start,end:"end" in g?g.end:undefined}:{})})))).toHaveLength(mode==="module-multiple"?2:1);
      const coldFirst=mode==="cold"&&part==="Top";
      const before=coldFirst?0:toView.length,errorCount=mocks.showErrorMessage.mock.calls.length;
      if(!coldFirst){
        await placeCaret(source.lastIndexOf(part+":")+1);
        await act(async()=>{commandHandlerFor("nuinuiCAD.revealInCanvas")!();await Promise.all([...pending]);});
      }
      const request=await vi.waitFor(()=>{
        const message=toView.slice(before).find(m=>m.type==="canvasNavigationRequest");
        if(message?.type!=="canvasNavigationRequest")throw Error("Missing local navigation: "+JSON.stringify(mocks.showErrorMessage.mock.calls.slice(errorCount)));
        return message;
      });
      expect(request).not.toHaveProperty("graphRevision");
      await vi.waitFor(()=>expect(toHost.find(m=>m.type==="canvasNavigationResult"&&m.requestId===request.requestId&&m.status!=="focused"))
        .toMatchObject({status:"resolved"}));
      expect([...useCadUiStore.getState().selectedElementIds].sort()).toEqual([...expected].sort());
      expect(mocks.showErrorMessage.mock.calls.length).toBe(errorCount);
    }
    if(mode==="current"){
      // A current caret does not authorize a stale semantic graph proof.
      // The same saved-source fence is not usable in a local file.
      await placeCaret(source.lastIndexOf("Top:")+1);
      const previous=useCadUiStore.getState().selectedElementIds;
      const from=toView.length,errorCount=mocks.showErrorMessage.mock.calls.length;
      const snapshotFor=host.languageSemanticSnapshotFor.bind(host);
      const stale=vi.spyOn(host,"languageSemanticSnapshotFor").mockImplementation(async(document)=>{
        const snapshot=await snapshotFor(document);
        return snapshot?{...snapshot,isCurrentGraph:()=>false}:null;
      });
      try{
        await act(async()=>{commandHandlerFor("nuinuiCAD.revealInCanvas")!();await Promise.all([...pending]);});
        await vi.waitFor(()=>expect(mocks.showErrorMessage.mock.calls.length).toBeGreaterThan(errorCount));
        expect(toView.slice(from).some(m=>m.type==="canvasNavigationRequest")).toBe(false);
        expect(useCadUiStore.getState().selectedElementIds).toEqual(previous);
      }finally{stale.mockRestore();}
    }
    expect(doc.getText()).toBe(source);
    expect(editor.edit).not.toHaveBeenCalled();
    expect(errors).toEqual([]);
  }finally{
    await act(async()=>{mounted?.unmount();await Promise.all([...pending]);});
    panel?.dispose();for(const subscription of context?.subscriptions??[])subscription.dispose();
    mocks.actualNativeRustProcess=undefined;setVscodeWebviewApi(previousApi);getContext.mockRestore();width.mockRestore();height.mockRestore();bounds.mockRestore();
    vi.unstubAllGlobals();vi.unstubAllEnvs();await native.dispose();await rm(folder,{recursive:true,force:true});
  }
}),30000);
