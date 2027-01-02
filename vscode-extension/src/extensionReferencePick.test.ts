import {
  emitDocumentChange,
  messageHandlerFor,
  mocks,
  registerReleasingTestCleanup,
  trackMock,
  type TestDocument,
  type TestPanel
} from "./extensionTestFixture";
import { type VscodeReferencePickConfirmedResult } from "../../src/vscode/referencePickProtocol";
import { sourceReferenceText, type CanonicalGeometrySourceReference } from "../../src/model/moduleSemanticCandidateBoundary";
import { pathDistance } from "../../src/geometry/extractPathInterval";
import type { ComputedGeometry, ComputedPoint } from "../../src/types/geometry";
import { buildEvaluationOptions } from "../../src/geometry/productionEvaluationContext";
import { evaluatePreparedRust } from "../../src/geometry/rustEvaluationRunner";
import { worldToScreen } from "../../src/components/canvasViewport";
import { act, fireEvent, render, renderHook } from "@testing-library/react";
import { createElement } from "react";
import { realpathSync } from "node:fs";
import * as vscode from "vscode";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it, onTestFailed, onTestFinished, TestRunner, vi } from "vitest";
import { compileFreshCanonicalText, isLastGoodDslDocument, type LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { compileDslDocument, createModuleRuntimeContext, sourceOwnerForRuntimeElementId, lexicalReferencePathToDeclaration, formatDslReferencePath, type CompiledDslDocument } from "@nuinuicad/nui-language";
import { analyzeMultiDocumentModuleSemantics, sourceIdentityOf, type DependencySavedSourceSnapshot } from "@nuinuicad/nui-language/workspace";
import { useVSCodeReferencePickSession } from "../../src/vscode/useVSCodeReferencePickSession";
import type { ExtensionToVscodeMessage, VscodeToExtensionMessage, VscodeWebviewApi } from "../../src/vscode/protocol";
import { startVscodeReferencePickCanvasSession } from "../../src/vscode/referencePickCanvasSession";
import { evaluationPayloadToResult, type EvaluationPayload } from "../../src/geometry/evaluationPayload";
import { setVscodeWebviewApi, vscodeWebviewApi } from "../../src/vscode/vscodeWebviewApiContext";
import { projectVscodeMultiDocumentCanvasRuntime } from "../../src/vscode/multiDocumentRuntimeTransport";
import { createRustStdioParityClient } from "../../test/evaluationParitySupport";
import { initialCadDocumentState, useCadDocumentStore } from "../../src/state/cadDocumentStore";
import { initialCadUiState, useCadUiStore } from "../../src/state/cadUiStore";

import { complete, documentMeasurementFixture, holes, library, setupNative } from "./extensionReferencePickNativeFixture";
import { projectVscodeModuleDiagnostics } from "./moduleMultiDocumentHost";

it.each([
  { saved: false, action: "confirm" }, { saved: false, action: "cancel" }, { saved: false, action: "downstream-error" },
  { saved: true, action: "confirm" }, { saved: true, action: "cancel" }, { saved: true, action: "stale" }
] as const)("#1897 registered zero-width Extract with dependent move: saved=$saved $action", async ({ saved, action }) => {
  const sourceText = [
    "nui 1",
    ...(saved ? ['import "./lib.nui" as lib', "instance Neighbor = lib::Mark()"] : []),
    "line Base = segment(start: (0,0), end: (200,0))",
    "point Cut40 = coordinate(x: 40, y: 0)",
    "point Cut100 = coordinate(x: 100, y: 0)",
    "point OffLine = coordinate(x: 100, y: 20)",
    "extract F(source: Base, parts: [whole: start..end])",
    "path FromF = from(source: F.whole)",
    "extract E(source: Base, parts: [lower: start..Cut40, upper: Cut40..,])",
    "move E.upper(from: (0,0), to: (0,10))",
    "path Dependent = from(source: E.upper)"
  ].join("\n");
  const from = sourceText.indexOf("Cut40..,") + "Cut40..".length;
  await setupNative(sourceText, from, "", async ({ doc, rust, runAndWaitForPickStart, emit, replies, patches, undo, redo, savedPath, currentCompleted, pickListenerCount, waitForPickRetirement }) => {
    const idle = pickListenerCount(), request = await runAndWaitForPickStart({ requireGraphSnapshot: false });
    expect(request).toMatchObject({ mode: "target-bound", targetProof: { range: { from, to: from }, oldText: "" }, graphSnapshot: { terminalFrame: { recoveryKind: "temporary-extract" } } });
    const graphReceipt = request.graphSnapshot!;
    const publication = replies().findLast(m => m.type === "multiDocumentGraphPublication" && m.status === "current" &&
      m.hostDocumentUri === graphReceipt.rootDocumentId && m.graph.revision === graphReceipt.graphRevision &&
      m.graph.rootSource.sourceRevision === graphReceipt.source.sourceRevision);
    if (publication?.type !== "multiDocumentGraphPublication" || publication.status !== "current") {
      throw Error("Missing current authoritative graph publication");
    }
    const current = compileFreshCanonicalText(sourceText, true).currentCompiled;
    const source = { normalizedSource: sourceText, sourceRevision: current.spans.sourceMap.sourceRevision };
    const frame = graphReceipt.terminalFrame!;
    const evaluation = evaluationPayloadToResult(frame.evaluation);
    expect(evaluation.errors).toEqual([]);
    const api = { postMessage: vi.fn<(message: VscodeToExtensionMessage) => void>() };
    const hook = renderHook(() => useVSCodeReferencePickSession({
      api,
      currentContextFor: () => ({ source, compiled: current, evaluation, evaluationIsCurrent: false,
        terminalGraph: { rootDocumentId: publication.hostDocumentUri!, graphRevision: publication.graph.revision,
          sourceRevision: publication.graph.rootSource.sourceRevision, ready: false } }),
      currentReferencePickAuthorityFor: () => ({ documentVersion: request.documentVersion,
        normalizedSource: sourceText, hostDocumentUri: graphReceipt.rootDocumentId })
    }));
    try {
      await act(async () => window.dispatchEvent(new MessageEvent("message", { data: JSON.parse(JSON.stringify(request)) })));
      const receipt = api.postMessage.mock.calls.map(([m]) => m).findLast(m => m.type === "referencePickResult");
      if (receipt?.status !== "started") throw Error("Host recovery frame did not start Webview Pick");
      expect(receipt).toEqual(graphReceipt.result);
      expect(hook.result.current.candidateSnapshot?.temporaryExtract).toBe(true);
      expect(receipt.candidateReferences.map(r => r.base)).toEqual(expect.arrayContaining(["Cut100", "F::whole", "FromF"]));
      expect(receipt.candidateReferences.some(r => r.base.startsWith("E::") || r.base === "Dependent")).toBe(false);
      const selectedName = action === "downstream-error" ? "OffLine" : "Cut100";
      const candidate = hook.result.current.session?.candidates.find(c => c.options.some(o => o.reference.base === selectedName));
      const chosen = candidate?.options.find(o => o.reference.base === selectedName);
      if (!candidate || !chosen) throw Error("No independent candidate " + selectedName);
      const retired = waitForPickRetirement(idle);
      await emit(receipt);
      if (action === "stale") await writeFile(savedPath, library.replace("31,y:41", "32,y:41"));
      act(() => hook.result.current.select({ candidateElementId: candidate.elementId, reference: chosen.reference }));
      act(() => action === "cancel" ? hook.result.current.cancel() : hook.result.current.confirm());
      const result = api.postMessage.mock.calls.map(([m]) => m).findLast(m => m.type === "referencePickResult");
      expect(result?.status).toBe(action === "cancel" ? "canceled" : "confirmed");
      await emit(result);
      await retired;
    } finally {
      hook.unmount();
    }
    if (action === "cancel" || action === "stale") {
      expect(patches).toEqual([]);
      expect(doc.getText()).toBe(sourceText);
    } else {
      const replacement = action === "downstream-error" ? "OffLine" : "Cut100";
      const expected = sourceText.slice(0, from) + replacement + sourceText.slice(from);
      expect(patches).toEqual([{ from, to: from, text: replacement }]);
      expect(doc.getText()).toBe(expected);
      const completed = await currentCompleted(expected);
      const result = evaluationPayloadToResult(await rust.evaluate(completed.document.elements,
        buildEvaluationOptions({ compiledDocument: completed, evaluationLimitIndex: undefined })));
      if (action === "downstream-error") expect(result.errors.length).toBeGreaterThan(0);
      else expect(result.errors).toEqual([]);
      await undo(); expect(doc.getText()).toBe(sourceText);
      await redo(); expect(doc.getText()).toBe(expected);
    }
  }, undefined, undefined, undefined, undefined, { nativeTransition: true });
}, 60000);

it.each([
  { mode:"single", action:"confirm" }, {mode:"multi",action:"confirm"},
  {mode:"namespace",action:"confirm"}, {mode:"saved",action:"confirm"},
  {mode:"nested",action:"confirm"},{mode:"mixed",action:"confirm"},
  {mode:"unrelated-error",action:"confirm"}, {mode:"single",action:"downstream-error"},
  {mode:"multi",action:"cancel"}, {mode:"saved",action:"stale"}, {mode:"single",action:"source-stale"}
] as const)("#3242 registered Module Extract right-boundary $mode $action",async ({mode,action})=>{
  const saved=mode==="saved",ns=mode==="namespace";
  const sourceText=[
    "nui 1",...(saved?['import "./lib.nui" as lib',"instance Neighbor=lib::Mark()"]:[]),
    "module Shape(dx:number) {",...(ns?["namespace Inner {"]:[]),
    "line Base=segment(start:(dx,0),end:(dx+200,0))",
    "point Cut40=coordinate(x:dx+40,y:0)",
    "point Cut100=coordinate(x:dx+100,y:0)",
    "point OffLine=coordinate(x:dx+100,y:20)",
    "extract F(source:Base,parts:[whole:start..end])",
    "path FromF=from(source:F.whole)",
    ...(mode==="unrelated-error"?["extract Bad(source:Base,parts:[all:start..OffLine])"]:[]),
    "extract E(source: Base, parts: [lower: start..Cut40, upper: Cut40..,])",
    "move E.upper(from:(0,0),to:(0,10))",
    "path Dependent=from(source:E.upper)",
    ...(ns?["}"]:[]),"}",
    ...(mode==="nested"?["module Outer(dx:number) {"," instance Inside=Shape(dx:dx)","}"]:[]),
    ...(mode==="mixed"?["instance Formal=Shape(dx:500)"]:[]),
    "example {",`instance One=${mode==="nested"?"Outer":"Shape"}(dx:0)`,
    ...(mode==="multi"||mode==="saved"?["instance Two=Shape(dx:300)"]:[]),"}"
  ].join("\n");
  const from = sourceText.indexOf("Cut40..,") + "Cut40..".length;
  await setupNative(sourceText, from, "", async ({ doc, rust, runAndWaitForPickStart, emit, replies, patches, undo, redo, savedPath, currentCompleted, pickListenerCount, waitForPickRetirement }) => {
    const idle = pickListenerCount(), request = await runAndWaitForPickStart({ requireGraphSnapshot: false });
    expect(request).toMatchObject({ mode: "target-bound", targetProof: { range: { from, to: from }, oldText: "" }, graphSnapshot: { terminalFrame: { recoveryKind: "temporary-extract" } } });
    const graphReceipt = request.graphSnapshot!;
    const publication = replies().findLast(m => m.type === "multiDocumentGraphPublication" && m.status === "current" &&
      m.hostDocumentUri === graphReceipt.rootDocumentId && m.graph.revision === graphReceipt.graphRevision &&
      m.graph.rootSource.sourceRevision === graphReceipt.source.sourceRevision);
    if (publication?.type !== "multiDocumentGraphPublication" || publication.status !== "current") {
      throw Error("Missing current authoritative graph publication");
    }
    const current = compileFreshCanonicalText(sourceText, true).currentCompiled;
    const source = { normalizedSource: sourceText, sourceRevision: current.spans.sourceMap.sourceRevision };
    const frame = graphReceipt.terminalFrame!;
    const evaluation = evaluationPayloadToResult(frame.evaluation);
    if(mode==="unrelated-error")expect(evaluation.errors).toHaveLength(1);
    else expect(evaluation.errors).toEqual([]);
    const api = { postMessage: vi.fn<(message: VscodeToExtensionMessage) => void>() };
    const hook = renderHook(() => useVSCodeReferencePickSession({
      api,
      currentContextFor: () => ({ source, compiled: current, evaluation, evaluationIsCurrent: false,
        terminalGraph: { rootDocumentId: publication.hostDocumentUri!, graphRevision: publication.graph.revision,
          sourceRevision: publication.graph.rootSource.sourceRevision, ready: false } }),
      currentReferencePickAuthorityFor: () => ({ documentVersion: request.documentVersion,
        normalizedSource: sourceText, hostDocumentUri: graphReceipt.rootDocumentId })
    }));
    try {
      await act(async () => window.dispatchEvent(new MessageEvent("message", { data: JSON.parse(JSON.stringify(request)) })));
      const receipt = api.postMessage.mock.calls.map(([m]) => m).findLast(m => m.type === "referencePickResult");
      if (receipt?.status !== "started") throw Error("Host recovery frame did not start Webview Pick");
      expect(receipt).toEqual(graphReceipt.result);
      expect(hook.result.current.candidateSnapshot?.temporaryExtract).toBe(true);
      expect(receipt.candidateReferences.map(r => r.base)).toContain("Cut100");
      expect(receipt.candidateReferences.some(r=>r.base.startsWith("E::")||r.base==="Dependent"||r.base.startsWith("Bad::"))).toBe(false);
      const expectedCalls=mode==="multi"||mode==="saved"?2:1;
      const cutRows=hook.result.current.session?.candidates.filter(c=>c.options.some(o=>o.reference.base==="Cut100"))??[];
      expect(cutRows).toHaveLength(expectedCalls);
      const selectedName = action === "downstream-error" ? "OffLine" : "Cut100";
      const candidate = hook.result.current.session?.candidates.find(c => c.options.some(o => o.reference.base === selectedName));
      const chosen = candidate?.options.find(o => o.reference.base === selectedName);
      if (!candidate || !chosen) throw Error("No independent candidate " + selectedName);
      const retired = waitForPickRetirement(idle);
      await emit(receipt);
      if (action === "stale") await writeFile(savedPath, library.replace("31,y:41", "32,y:41"));
      if (action === "source-stale") {
        doc.setSourceText(sourceText+"\n// newer Source");
        doc.version+=1;
        emitDocumentChange(doc);
      }
      act(() => hook.result.current.select({ candidateElementId: candidate.elementId, reference: chosen.reference }));
      act(() => action === "cancel" ? hook.result.current.cancel() : hook.result.current.confirm());
      const result = api.postMessage.mock.calls.map(([m]) => m).findLast(m => m.type === "referencePickResult");
      expect(result?.status).toBe(action === "cancel" ? "canceled" : "confirmed");
      await emit(result);
      await retired;
    } finally {
      hook.unmount();
    }
    if (action === "cancel" || action === "stale" || action === "source-stale") {
      expect(patches).toEqual([]);
      expect(doc.getText()).toBe(action === "source-stale" ? sourceText+"\n// newer Source" : sourceText);
    } else {
      const replacement = action === "downstream-error" ? "OffLine" : "Cut100";
      const expected = sourceText.slice(0, from) + replacement + sourceText.slice(from);
      expect(patches).toEqual([{ from, to: from, text: replacement }]);
      expect(doc.getText()).toBe(expected);
      const completed = await currentCompleted(expected);
      const result = evaluationPayloadToResult(await rust.evaluate(completed.document.elements,
        buildEvaluationOptions({ compiledDocument: completed, evaluationLimitIndex: undefined })));
      if (action === "downstream-error") expect(result.errors.length).toBeGreaterThan(0);
      else if(mode==="unrelated-error")expect(result.errors).toEqual(evaluationPayloadToResult(request.graphSnapshot!.terminalFrame!.evaluation).errors);
      else expect(result.errors).toEqual([]);
      await undo(); expect(doc.getText()).toBe(sourceText);
      await redo(); expect(doc.getText()).toBe(expected);
    }
  }, undefined, undefined, undefined, undefined, { nativeTransition: true,...(ns?{namespaceTransition:true as const}:{}) });
}, 60000);

it.each(["no-instance","other-unproved-hole"] as const)("#3242 refuses unproved Module private recovery %s",async reason=>{
  const text=["nui 1","module Shape() {",
    "line Base=segment(start:(0,0),end:(200,0))",
    "point Cut40=coordinate(x:40,y:0)","point Cut100=coordinate(x:100,y:0)",
    ...(reason==="other-unproved-hole"?["point Independent=from(source: <?>x)"]:[]),
    "extract E(source:Base,parts:[lower:start..Cut40,upper:Cut40..,])",
    "}",...(reason==="no-instance"?[]:["example {","instance One=Shape()","}"])].join("\n");
  const from=text.indexOf("Cut40..,")+"Cut40..".length;
  await setupNative(text,from,"",async({run,replies,doc,patches,pickListenerCount})=>{
    const idle=pickListenerCount();
    await run();
    await vi.waitFor(()=>expect(mocks.showErrorMessage.mock.calls.length).toBeGreaterThan(0));
    expect(replies().some(message=>message.type==="referencePickStartRequest")).toBe(false);
    expect(doc.getText()).toBe(text);
    expect(patches).toEqual([]);
    expect(pickListenerCount()).toBe(idle);
  },undefined,undefined,undefined,undefined,{nativeTransition:true});
},60000);

describe("#2570 S2a registered transformCopy slot command (contract fixture)", () => {
  it.each([
    "example", "root", "key", "cancel", "scalar", "other callee", "path", "saved stale", "start stale", "source stale", "forged", "no-op", "CRLF", "shorthand", "optional", "invalid default"
  ] as const)("#2907 completed external point argument %s", async mode => {
    const dependency = ["nui 1", `export module Shape(base: ${mode === "optional" ? "point?" : mode === "invalid default" ? "point = (1,2)" : "point"}, size: number, track: path) {`,
      mode === "optional" ? "  point Out=coordinate(x: size, y: 0)" : "  point Out=offset(from: base, dx: size, dy: 0)", "  export { Out }", "}"].join("\n");
    const other = ["nui 1", "export module Shape(base: number) {",
      "  point Other=coordinate(x: base, y: 0)", "}"].join("\n");
    const raw = ["nui 1", 'import "./lib.nui" as lib', 'import "./other.nui" as other',
      ...(mode === "root" ? [] : ["example {"]),
      `point ${mode === "shorthand" ? "base" : "Old"}=coordinate(x:0,y:0)`, "point New=coordinate(x:10,y:6)", "line Rail=segment(start:(0,4),end:(10,4))", "line Rail2=segment(start:(0,8),end:(10,8))",
      "instance Demo=lib::Shape(", mode === "shorthand" ? "  base, // keep" : "  base: Old, // keep", "  size: 5,", "  track: Rail,", ")",
      "instance Other=other::Shape(base: 20)", ...(mode === "root" ? [] : ["}"])].join(mode === "CRLF" ? "\r\n" : "\n");
    const key = mode === "shorthand" ? raw.indexOf("  base, // keep") + 2 : mode === "scalar" ? "size" : mode === "path" ? "track" : "base";
    const old = mode === "shorthand" ? "base" : mode === "scalar" ? "5" : mode === "path" ? "Rail" : mode === "other callee" ? "20" : "Old";
    await setupNative(raw, key, old, async ({ run, replies, proof, doc, editor, host, rust, emit, patches, undo, savedPath, pickListenerCount, waitForPickRetirement, currentCompleted, redo, runAndWaitForPickStart }) => {
      if (mode === "key") {
        const caret = doc.positionAt(raw.indexOf("base: Old"));
        Object.assign(editor.selection, { anchor: caret, active: caret, start: caret, end: caret, isEmpty: true });
      }
      const idle = pickListenerCount();
      if (mode === "start stale") {
        // Change the dependency after the Host captures the saved snapshot,
        // at the actual verification boundary rather than racing its watcher.
        const verify = host.verifySavedPickGraph.bind(host);
        trackMock(vi.spyOn(host, "verifySavedPickGraph")).mockImplementationOnce(async (document, snapshot) => {
          await writeFile(savedPath, dependency.replace("dx: size", "dx: size + 5"));
          return verify(document, snapshot);
        });
      }
      const request=mode==="invalid default"||mode==="start stale"||mode==="shorthand"?undefined:await runAndWaitForPickStart({requireGraphSnapshot:true});
      if(!request)await run();
      if (mode === "invalid default") {
        // #1897: invalid declarations must be refused without opening a Pick.
        // Geometry defaults are invalid in the saved provider. Never turn
        // the occupied caller token into an authorized completed point slot.
        await vi.waitFor(() => expect(mocks.showErrorMessage).toHaveBeenCalledWith(
          expect.stringMatching(/Safe reference confirmation|安全な参照確定/)
        ));
        expect(replies().some(item => item.type === "referencePickStartRequest")).toBe(false);
        expect(patches).toEqual([]);
        expect(doc.getText()).toBe(raw);
        return;
      }
      if (mode === "start stale") {
        await vi.waitFor(() => expect(mocks.showErrorMessage).toHaveBeenCalled());
        expect(replies().some(item => item.type === "referencePickStartRequest")).toBe(false);
        expect(patches).toEqual([]);
        return;
      }
      if (mode === "shorthand") {
        const compiled = (await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument))?.compiled;
        expect(compiled && isLastGoodDslDocument(compiled)).toBe(true);
        if (!compiled || !isLastGoodDslDocument(compiled)) throw Error("Missing valid saved graph");
        const evaluation = evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,
          buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined })));
        expect(evaluation.errors).toEqual([]);
        expect([...evaluation.computedGeometry.values()].find(g => g.name === "Out")).toMatchObject({ kind: "point", x: 5, y: 0 });
        await vi.waitFor(() => expect(mocks.showErrorMessage).toHaveBeenCalledWith(
          expect.stringMatching(/Safe reference confirmation|安全な参照確定/)
        ));
        expect(replies().some(item => item.type === "referencePickStartRequest")).toBe(false);
        expect([...evaluation.computedGeometry.values()].find(g => g.name === "New")).toMatchObject({ kind: "point", x: 10, y: 6 });
        expect(patches).toEqual([]);
        expect(doc.getText()).toBe(raw);
        return;
      }
      if (!request?.graphSnapshot) throw new Error("Expected current graph Pick publication");
      if (mode === "scalar" || mode === "other callee") {
        // The old point-only route intentionally refused these formals.
        // The shared numeric route now admits the exact scalar receiver,
        // never a geometry replacement of the similarly named point formal.
        expect(request).toMatchObject({mode:"target-bound",targetProof:{role:"numericPropertyBase",
          range:proof,oldText:old,numericProperty:{kind:"propertySelectionRequired"}}});
        const started=request.graphSnapshot!.result;
        if(started.status!=="started")throw Error("Missing typed numeric Pick");
        const selected=started.numericCandidates?.find(ref=>sourceReferenceText(ref.reference,true)==="New"&&ref.properties.includes("x"));
        expect(selected).toBeDefined();expect(patches).toEqual([]);
        const retired=waitForPickRetirement(idle);await emit(started);
        await emit({...started,status:"confirmed",resultKind:"numericProperty",reference:selected!.reference,property:"x"});await retired;
        const changed=raw.slice(0,proof.from)+"New#x"+raw.slice(proof.to);
        expect(patches).toEqual([{...proof,text:"New#x"}]);expect(doc.getText()).toBe(changed);
        const compiled=await currentCompleted(changed);
        const evaluation=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,
          buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
        expect(evaluation.errors).toEqual([]);
        expect([...evaluation.computedGeometry.values()].find(value=>value.name==="Out")).toMatchObject({kind:"point",x:mode==="scalar"?10:5,y:0});
        expect([...evaluation.computedGeometry.values()].find(value=>value.name==="Other")).toMatchObject({kind:"point",x:mode==="other callee"?10:20,y:0});
        await undo();expect(doc.getText()).toBe(raw);await redo();expect(doc.getText()).toBe(changed);
        return;
      }
      const normalizedProof = { from: raw.slice(0, proof.from).replace(/\r\n/g, "\n").length, to: raw.slice(0, proof.to).replace(/\r\n/g, "\n").length };
      const replacement=mode==="path"?"Rail2":mode==="no-op"?"Old":"New";
      expect(request).toMatchObject({mode:"target-bound",targetProof:{range:normalizedProof,oldText:old,expectedGeometryInterface:mode==="path"?"path":"point"}});
      const started = request.graphSnapshot!.result;
      expect(started.status).toBe("started");
      if (started.status !== "started") throw new Error("Missing current target-bound session");
      expect(request.graphSnapshot!.session.draft.draftReferences).toEqual([{base:old}]);
      const candidate = started.candidateReferences.find(ref => ref.base === replacement && !ref.pointKey);
      expect(candidate).toBeDefined();
      expect(patches).toEqual([]);
      const retired = waitForPickRetirement(idle);
      await emit(started);
      if (mode === "cancel") {
        await emit({ ...started, status: "canceled" });
        await retired;
        expect(patches).toEqual([]);
        return;
      }
      if (mode === "saved stale") await writeFile(savedPath, dependency.replace("dx: size", "dx: size + 5"));
      if (mode === "source stale") {
        doc.setSourceText(raw + "\n// changed");
        doc.version++;
        emitDocumentChange(doc);
      }
      await emit({ ...started, status: "confirmed", resultKind: "geometry", references: [mode === "forged" ? { base: "Nonexistent" } : candidate!] });
      await retired;
      if (mode === "saved stale" || mode === "source stale" || mode === "forged" || mode === "no-op") {
        expect(patches).toEqual([]);
        expect(doc.getText()).toBe(mode === "source stale" ? raw + "\n// changed" : raw);
        return;
      }
      expect(patches).toEqual([{...proof,text:replacement}]);
      const changed=raw.slice(0,proof.from)+replacement+raw.slice(proof.to);
      expect(doc.getText()).toBe(changed);
      const compiled = await currentCompleted(changed);
      const evaluation = evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,
        buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined })));
      expect(evaluation.errors).toEqual([]);
      expect([...evaluation.computedGeometry.values()].find(value => value.name === "Out")).toMatchObject({kind:"point",x:mode==="path"||mode==="optional"?5:15,y:mode==="path"||mode==="optional"?0:6});
      expect([...evaluation.computedGeometry.values()].find(value => value.name === "Other")).toMatchObject({ kind: "point", x: 20, y: 0 });
      await undo();
      expect(doc.getText()).toBe(raw);
    }, undefined, undefined, dependency, dir => writeFile(join(dir, "other.nui"), other),
      mode==="scalar"||mode==="other callee"?{nativeTransition:true}:undefined);
  });

  it.each(["valid","valid-ja","bad-reference","malformed","other-error","unsupported","formal"] as const)(
    "#2698 registered E1 diagnostic %s",async mode=>{
    const valid=mode==="valid"||mode==="valid-ja"||mode==="formal";
    if(mode==="valid-ja")mocks.displayLanguage="ja";
    const line=mode==="bad-reference"?"line Rail = segment(start: Missing, end: B)":
      mode==="malformed"?"line Rail = segment(start: <?>x, end: B)":
      mode==="other-error"?"line Rail = segment(start: <?>, end: Missing)":
      mode==="unsupported"?"point Rail = coordinate(x: <?>#y, y:21)":"line Rail = segment(start: <?>, end: B)";
    const selected=mode==="bad-reference"?"Missing":mode==="malformed"?"<?>x":"<?>";
    const source=["nui 1",'import "./lib.nui" as lib',"module Draft() {","namespace Body {",
      "point A = coordinate(x:0,y:0)","point B = coordinate(x:40,y:0)",line,"}","}",
      ...(mode==="formal"?["instance Forbidden = Draft()"]:[]),
      "example {","namespace Nested {","instance Preview = Draft()","}","instance Saved=lib::Mark()","}",""].join("\n");
    await setupNative(source,source.indexOf(selected),selected,async({doc,host,proof,runAndWaitForPickStart,patches,rust,emit,undo, currentCompleted, pickListenerCount, emitAndWaitForPickRetirement })=>{
      const terminalIdle=pickListenerCount();
      const native=doc as unknown as vscode.TextDocument;
      const id=native.uri.toString();
      const collection=mocks.diagnosticCollections.find(x=>x.name==="nuinuiCAD")!;
      const published=await vi.waitFor(()=>{
        const values=collection.entries.get(id) as vscode.Diagnostic[]|undefined;
        if(!values?.length)throw Error("no published diagnostics");
        return values;
      });
      const state=host.diagnosticsStateFor(native);
      const c=state.status==="current"&&state.owner==="multi-document"?state.snapshot.compiled:undefined;
      const placeholderRows = published.filter(row =>
        row.code === "module-semantic-invalid" || row.code === "unassigned-geometry-reference");
      if (valid) {
        expect(placeholderRows).toHaveLength(1);
        expect(placeholderRows[0]).toMatchObject({severity:vscode.DiagnosticSeverity.Warning,code:"unassigned-geometry-reference"});
        expect([doc.offsetAt(placeholderRows[0]!.range.start),doc.offsetAt(placeholderRows[0]!.range.end)]).toEqual([proof.from,proof.to]);
        expect(placeholderRows[0]!.message).toBe(mode==="valid-ja"?"図形参照が仮置きです。Canvasから選択するか、参照を入力してください。":
          "The geometry reference is a placeholder. Pick in Canvas or enter a reference.");
        expect(c?.diagnostics.some(row => row.code === "unassigned-geometry-reference" && row.severity === "error")).toBe(true);
        if(mode==="formal"){
          expect(state).toMatchObject({status:"current",owner:"multi-document"});
          if(state.status!=="current"||state.owner!=="multi-document")throw Error("No formal projection");
          expect(state.snapshot.formalOutput?.compiled?.document??null).toBeNull();
        }
      } else {
        // #2994 preserves the graph's authored primary range rather than rewriting it
        // to the enclosing statement. The generation policy and severity are unchanged.
        const expected = {
          "bad-reference": [{ message: "Geometry 'Missing' is undefined.", token: "Missing" }],
          malformed: [{ message: "Invalid source reference '<?>x'.", token: "<" }],
          "other-error": [{ message: "Invalid source reference '<?>'.", token: "<" },
            { message: "Geometry 'Missing' is undefined.", token: "Missing" }],
          unsupported: [{ message: "unexpected character '?'", token: "?" }],
          formal: [{ message: "Invalid source reference '<?>'.", token: "<" }]
        } as const;
        expect(placeholderRows.map(row => ({
          code: row.code, severity: row.severity, message: row.message,
          from: doc.offsetAt(row.range.start), to: doc.offsetAt(row.range.end)
        }))).toEqual(expected[mode].map(({ message, token }) => {
          const from = source.indexOf(line) + line.indexOf(token);
          return { code: "module-semantic-invalid", severity: vscode.DiagnosticSeverity.Error,
            message, from, to: from + token.length };
        }));
      }
      if(valid){
        const pick=await host.unassignedReferencePickSemanticSnapshotFor(native,proof.to);
        expect(pick).not.toBeNull();expect(pick!.compiled.document).toBeNull();
        const result=await runAndWaitForPickStart().then(publication=>{
          const r=publication.graphSnapshot?.result;
          if(r?.status!=="started")throw Error("no valid Pick projection");
          return r;
        });
        const selected=result.candidateReferences.find(ref=>ref.base==="A");
        if(!selected)throw Error("no exact pick A");
        await emit(result);await emitAndWaitForPickRetirement(terminalIdle,{...result,status:"confirmed",resultKind:"geometry",references:[selected]});
        expect(patches).toEqual([{...proof,text:"A"}]);
        const c = await currentCompleted(source.replace("<?>", "A"));
        const e=evaluationPayloadToResult(await rust.evaluate(c.document.elements,buildEvaluationOptions({compiledDocument:c,evaluationLimitIndex:undefined})));
        expect(e.errors).toEqual([]);
        const rails=[...e.computedGeometry.values()].filter(x=>x.name==="Rail");
        expect(rails).toHaveLength(mode==="formal"?2:1);
        for(const rail of rails)expect(rail).toMatchObject({kind:"line",start:{x:0,y:0},end:{x:40,y:0}});
        await vi.waitFor(()=>expect(((collection.entries.get(id)??[]) as vscode.Diagnostic[])
          .some(d=>d.code==="unassigned-geometry-reference"||d.code==="module-semantic-invalid")).toBe(false));
        await undo();expect(doc.getText()).toBe(source);
      }else{
        expect(patches).toEqual([]);expect(doc.getText()).toBe(source);
      }
    });
  });

  it.each([false,true].flatMap(saved=>[false,true].flatMap(example=>[0,1,2].map(depth=>({saved,example,depth})))))(
    "#2698 ordinary segment.start saved=$saved example=$example depth=$depth",async({saved,example,depth})=>{
    const source=["nui 1",...(saved?['import "./lib.nui" as lib',"instance External = lib::Other()"]:[]),
      "point Outside = coordinate(x:100,y:99)", ...(example?["example {"]:[]),
      ...Array.from({length:depth},(_,i)=>`namespace G${i} {`),
      "point A = coordinate(x:1,y:2)","point B = coordinate(x:6,y:2)",
      "line Rail = segment(start: <?>, end: B)", "point Kept = coordinate(x:8,y:9)",
      ...Array.from({length:depth},()=>"}"),...(example?["}"]:[]),""].join("\n");
    const library="nui 1\nexport module Other() {\n point ExternalPoint = coordinate(x:90,y:91)\n export { ExternalPoint }\n}\n";
    await setupNative(source,source.indexOf("<?>"),"<?>",async({host,doc,proof,rust,runAndWaitForPickStart,emit,patches,undo, currentCompleted, pickListenerCount, emitAndWaitForPickRetirement })=>{
      const terminalIdle=pickListenerCount();
      const native=doc as unknown as vscode.TextDocument;
      const collection=mocks.diagnosticCollections.find(x=>x.name==="nuinuiCAD")!;
      const published=await vi.waitFor(()=>{
        const p=collection.entries.get(native.uri.toString()) as vscode.Diagnostic[]|undefined;
        if(!p?.length)throw Error("no native rows");return p;
      });
      const state=host.diagnosticsStateFor(native);
      const c=state.status==="current"&&state.owner==="multi-document"?state.snapshot.compiled:undefined;
      const formal=saved&&example&&state.status==="current"&&state.owner==="multi-document"?state.snapshot.formalOutput?.compiled:
        compileDslDocument(source,{sourcePurpose:"formal-output",stagedRootScalarReferenceRoles:true,
          ...(saved&&c?.moduleRuntimeContext?{moduleRuntimeContext:c.moduleRuntimeContext}:{}),
          ...(c?.statementMap?.statementIdByStatementIndex?{assignedStatementIds:c.statementMap.statementIdByStatementIndex}:{})});
      expect(formal?.unassignedReferenceDraft).toBeUndefined();
      if(example) {
        expect(formal?.document).not.toBeNull();
        expect(formal?.document?.elements.some(g=>g.name==="A"||g.name==="Rail")).toBe(false);
      }else expect(formal?.document??null).toBeNull();
      const draft=await host.unassignedReferencePickSemanticSnapshotFor(native,proof.to);
      const current = await runAndWaitForPickStart().then(publication=>{
        const result = publication.graphSnapshot?.result;
        if (result?.status !== "started") throw Error("Expected a proved Pick from ordinary segment.start");
        return result;
      });
      expect(draft).not.toBeNull();
      expect(published.filter(row => row.code === "unassigned-geometry-reference")).toEqual([
        expect.objectContaining({ severity: vscode.DiagnosticSeverity.Warning })
      ]);
      const marker = published.find(row => row.code === "unassigned-geometry-reference")!;
      expect([doc.offsetAt(marker.range.start), doc.offsetAt(marker.range.end)]).toEqual([proof.from, proof.to]);
      expect(published.some(row => row.code === "module-semantic-invalid")).toBe(false);
      const p=current.candidateReferences.find(r=>r.base==="A");
      if(!p)throw Error("no same-owner A");
      await emit(current);await emitAndWaitForPickRetirement(terminalIdle,{...current,status:"confirmed",resultKind:"geometry",references:[p]});
      expect(patches).toEqual([{...proof,text:"A"}]);
      const filled=source.replace("<?>","A");
      expect(doc.getText()).toEqual(filled);
      const completed = await currentCompleted(filled);
      const e=evaluationPayloadToResult(await rust.evaluate(completed.document.elements,buildEvaluationOptions({compiledDocument:completed,evaluationLimitIndex:undefined})));
      expect(e.errors).toEqual([]);
      expect([...e.computedGeometry.values()].find(g=>g.name==="Rail")).toMatchObject({kind:"line",start:{x:1,y:2},end:{x:6,y:2}});
      await vi.waitFor(()=>expect(((collection.entries.get(native.uri.toString())??[]) as vscode.Diagnostic[])
        .some(x=>x.code==="unassigned-geometry-reference")).toBe(false));
      await undo();expect(doc.getText()).toBe(source);
    },undefined,undefined,library);
  });
  it.each([
    ["root", "line Rail = segment(start: NotDefined, end: B)", "NotDefined",
      [["undefined-geometry-reference", 1, "Geometry reference 'NotDefined' could not be resolved.", 63, 73]]],
    ["example", "line Rail = segment(start: <?>x, end: B)", "<?>x",
      [["invalid-source-reference", 0, "Invalid source reference '<?>x'.", 73, 74]]],
    ["example", "line Rail = segment(start: <?>, end: NotDefined)", "<?>",
      [["unassigned-geometry-reference", 0, "Choose a geometry reference for argument 'start'.", 73, 76],
       ["undefined-geometry-reference", 1, "Geometry reference 'NotDefined' could not be resolved.", 83, 93]]],
    ["root", "point Rail = coordinate(x: <?>#y, y: 21)", "<?>",
      [["unexpected-token", 0, "Unexpected token.", 64, 65]]],
    ["example", "namespace A1 {\nnamespace A2 {\nnamespace A3 {\nline Rail = segment(start: <?>, end: B)\n}\n}\n}", "<?>",
      [["unassigned-geometry-reference", 1, "The geometry reference is a placeholder. Pick in Canvas or enter a reference.", 118, 121]]]
  ] as const)("#2698 ordinary invalid control %s %s", async (owner, line, token, expected) => {
    const source = ["nui 1", ...(owner === "example" ? ["example {"] : []), "point B = coordinate(x:1,y:2)",
      line, ...(owner === "example" ? ["}"] : []), ""].join("\n");
    await setupNative(source, source.indexOf(token), token, async ({ doc, patches }) => {
      const native = doc as unknown as vscode.TextDocument;
      const collection = mocks.diagnosticCollections.find(x => x.name === "nuinuiCAD")!;
      const rows = await vi.waitFor(() => {
        const rows = collection.entries.get(native.uri.toString()) as vscode.Diagnostic[] | undefined;
        if (!rows?.length) throw Error("no native diagnostics");
        return rows;
      });
      expect(rows.map(row => [row.code,row.severity,row.message,doc.offsetAt(row.range.start),doc.offsetAt(row.range.end)]))
        .toEqual(expected);
      expect(patches).toEqual([]);
      expect(doc.getText()).toBe(source);
    });
  });

  it.each([false, true].flatMap(example => (["unused-module", "used-record", "required-saved-end"] as const).map(kind => ({ example, kind }))))(
    "#2698 proved ordinary placeholder warns regardless of dependency shape $kind in Example=$example", async ({ example, kind }) => {
      const source = ["nui 1", 'import "./lib.nui" as lib',
        ...(kind === "used-record" ? ["const Settings: lib::Config = lib::Config(size: 7)",
          "point RecordProbe = coordinate(x:Settings.size,y:0)"] : []),
        ...(kind === "required-saved-end" ? ["instance External = lib::Other()"] : []),
        ...(example ? ["example {"] : []),
        "point B = coordinate(x:1,y:2)",
        kind === "required-saved-end" ? "line Rail = segment(start: <?>, end: External.Point)" :
          "line Rail = segment(start: <?>, end: B)",
        ...(example ? ["}"] : []), ""].join("\n");
      const library = kind === "used-record" ? "nui 1\nexport record Config(size: number)\n" :
        "nui 1\nexport module Other() {\n point Point = coordinate(x:1,y:2)\n export { Point }\n}\n";
      await setupNative(source, source.indexOf("<?>"), "<?>", async ({ doc, host, proof, patches }) => {
        const native = doc as unknown as vscode.TextDocument;
        const collection = mocks.diagnosticCollections.find(x => x.name === "nuinuiCAD")!;
        const marker = await vi.waitFor(() => {
          const rows = collection.entries.get(native.uri.toString()) as vscode.Diagnostic[] | undefined;
          const current = rows?.find(row => row.code === "unassigned-geometry-reference");
          if (!current) throw Error("Expected current marker diagnostic");
          return current;
        });
        expect(marker.severity).toBe(vscode.DiagnosticSeverity.Warning);
        expect([doc.offsetAt(marker.range.start), doc.offsetAt(marker.range.end)]).toEqual([proof.from, proof.to]);
        expect(await host.unassignedReferencePickSemanticSnapshotFor(native, proof.to)).not.toBeNull();
        expect(patches).toEqual([]);
      }, undefined, undefined, library);
    });
  const fileEndLibrary = "nui 1\nexport module Other() {\n point ExternalPoint = coordinate(x:90,y:91)\n export { ExternalPoint }\n}\n";

  it.each([0, 1, 2, 3, 5])("#2698 file-side segment.end with saved Module at depth %s", async depth => {
    if (depth === 1) mocks.displayLanguage = "ja";
    const source = ["nui 1", 'import "./lib.nui" as lib', "instance External = lib::Other()",
      ...Array.from({ length: depth }, (_, i) => `namespace G${i} {`),
      "point A = coordinate(x:1,y:2)", "point B = coordinate(x:6,y:2)",
      "line Rail = segment(start: A, end: <?>)", ...Array.from({ length: depth }, () => "}"),
      "example {", "point PreviewOnly = coordinate(x:3,y:4)", "}", ""].join("\n");
    await setupNative(source, source.indexOf("<?>"), "<?>", async ({ doc, host, proof, runAndWaitForPickStart, patches, rust, emit, undo, pickListenerCount, emitAndWaitForPickRetirement, currentCompleted }) => {
      const idle=pickListenerCount();
      const native = doc as unknown as vscode.TextDocument;
      const collection = mocks.diagnosticCollections.find(item => item.name === "nuinuiCAD")!;
      const published = () => (collection.entries.get(native.uri.toString()) ?? []) as vscode.Diagnostic[];
      const expectedMessage = depth === 1 ? "図形参照が仮置きです。Canvasから選択するか、参照を入力してください。" :
        "The geometry reference is a placeholder. Pick in Canvas or enter a reference.";
      const expectWarning = () => {
        const rows = published();
        expect(rows).toEqual([expect.objectContaining({
          code: "unassigned-geometry-reference", severity: vscode.DiagnosticSeverity.Warning, message: expectedMessage
        })]);
        expect([doc.offsetAt(rows[0]!.range.start), doc.offsetAt(rows[0]!.range.end)]).toEqual([proof.from, proof.to]);
      };
      await vi.waitFor(expectWarning);
      const state = host.diagnosticsStateFor(native);
      if (state.status !== "current" || state.owner !== "multi-document") throw Error("No saved native graph");
      expect(state.snapshot.compiled?.diagnostics).toEqual([expect.objectContaining({
        code: "unassigned-geometry-reference", severity: "error"
      })]);
      const formal = state.snapshot.formalOutput?.compiled;
      expect(formal?.document).toBeNull();
      expect(formal?.unassignedReferenceDraft).toBeUndefined();
      expect(state.snapshot.formalOutput?.graph.rootPurpose).toBe("formal-output");
      expect(formal?.diagnostics.some(row => row.code === "unassigned-geometry-reference" && row.severity === "error")).toBe(true);
      expect(await host.unassignedReferencePickSemanticSnapshotFor(native, proof.to)).not.toBeNull();
      const request = await runAndWaitForPickStart().then(publication=>{
        const result = publication.graphSnapshot?.result;
        if (result?.status !== "started") throw Error("Expected Pick on the file-owned segment end");
        return result;
      });
      const picked = request.candidateReferences.find(candidate => candidate.base === "B");
      if (!picked) throw Error("No same-owner end point B");
      await emit(request);
      await emitAndWaitForPickRetirement(idle,{ ...request, status: "confirmed", resultKind: "geometry", references: [picked] });
      const filled = source.replace("<?>", "B");
      expect(patches).toEqual([{ ...proof, text: "B" }]);
      expect(doc.getText()).toBe(filled);
      await currentCompleted(filled);
      const current = host.diagnosticsStateFor(native);
      if (current.status !== "current" || current.owner !== "multi-document") throw Error("Graph is not current");
      const completed=current.snapshot.formalOutput?.compiled;
      if (!completed || !isLastGoodDslDocument(completed) || completed.spans.sourceMap.source !== filled)
        throw Error("Expected completed formal-output graph");
      expect(completed.document.elements.some(element => element.name === "Rail")).toBe(true);
      expect(completed.document.elements.some(element => element.name === "PreviewOnly")).toBe(false);
      const result = evaluationPayloadToResult(await rust.evaluate(completed.document.elements,
        buildEvaluationOptions({ compiledDocument: completed, evaluationLimitIndex: undefined })));
      expect(result.errors).toEqual([]);
      expect([...result.computedGeometry.values()].find(shape => shape.name === "Rail")).toMatchObject({
        kind: "line", start: { x: 1, y: 2 }, end: { x: 6, y: 2 }
      });
      await vi.waitFor(() => expect(published()).toEqual([]));
      await undo();
      expect(doc.getText()).toBe(source);
      await vi.waitFor(expectWarning);
    }, undefined, undefined, fileEndLibrary);
  });

  const expandedExampleSegmentModes=new Set(["no-saved","unused-saved","local-module","computed-fixed","saved-fixed","two-holes","two-holes-reverse","parent-fixed","sibling-fixed","nested","depth3"]);
  const verifyExpandedExampleSegment=async(rig:Parameters<Parameters<typeof setupNative>[3]>[0],source:string,mode:string,depth:number)=>{
    const {doc,proof,rust,runAndWaitForPickStart,replies,emit,patches,undo,currentDraftAt,currentCompleted,editor,acknowledge,pickListenerCount,waitForPickRetirement}=rig;
    let expected=source,priorRequest:number|undefined;
    const chosen=mode==="two-holes-reverse"?["B","A"]:mode==="two-holes"?["A","B"]:["B"];
    const edits:typeof patches=[];
    const drafts:string[]=[];
    const frame=async(c:LastGoodDslDocument)=>evaluationPayloadToResult(await rust.evaluate(c.document.elements,buildEvaluationOptions({compiledDocument:c,evaluationLimitIndex:undefined})));
    let retained:ComputedGeometry[]|undefined;
    for(const name of chosen){
      drafts.push(expected);
      const from=mode==="two-holes-reverse"&&!edits.length?expected.lastIndexOf("<?>"):expected.indexOf("<?>"),to=from+3;
      if(!edits.length)expect({from,to}).toEqual(proof);
      const {compiled}=await currentDraftAt(from);
      const draft=compiled.unassignedReferenceDraft?.compiled;
      if(!draft||!isLastGoodDslDocument(draft))throw Error("No exact expanded segment draft");
      const before=await frame(draft);expect(before.errors).toEqual([]);
      expect([...before.computedGeometry.values()].some(row=>row.name==="Rail")).toBe(false);
      retained??=[...before.computedGeometry.values()];expect([...before.computedGeometry.values()]).toEqual(retained);
      const start=doc.positionAt(from),end=doc.positionAt(to);
      Object.assign(editor.selection,{start,end,anchor:start,active:end,isEmpty:false});
      await acknowledge();const idle=pickListenerCount();
      const request=await runAndWaitForPickStart().then(publication=>{const r=replies().findLast(m=>m.type==="referencePickStartRequest"&&m.requestId!==priorRequest); expect(r).toBe(publication);
        if(r?.type!=="referencePickStartRequest"||!r.graphSnapshot||r.graphSnapshot.result.status!=="started")throw Error("No expanded typed segment Pick");return r;});
      priorRequest=request.requestId;
      expect(request.targetProof).toMatchObject({range:{from,to},oldText:"<?>"});
      const result=request.graphSnapshot!.result;
      const selected=result.candidateReferences.find(ref=>ref.base===name);expect(selected).toBeDefined();
      const retired=waitForPickRetirement(idle);await emit(result);
      await emit({...result,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
      edits.push({from,to,text:name});expected=expected.slice(0,from)+name+expected.slice(to);
      expect(doc.getText()).toBe(expected);expect(patches).toEqual(edits);
    }
    const compiled=await currentCompleted(expected),after=await frame(compiled);expect(after.errors).toEqual([]);
    expect([...after.computedGeometry.values()].filter(row=>row.name!=="Rail")).toEqual(retained);
    const start=mode==="saved-fixed"?{x:90,y:91}:mode==="parent-fixed"?depth===2?{x:4,y:5}:{x:5,y:5}:mode==="sibling-fixed"?{x:5,y:6}:{x:1,y:2};
    expect([...after.computedGeometry.values()].find(row=>row.name==="Rail")).toMatchObject({kind:"line",start,end:{x:6,y:2}});
    for(const previous of drafts.reverse()){await undo();expect(doc.getText()).toBe(previous);}
  };

  it.each(["en","ja","stale-source","stale-saved","wrong-fixed","nested","malformed","no-saved","unused-saved","local-module","computed-fixed","saved-fixed","two-holes","two-holes-reverse"])(
    "#2698 direct Example segment.end mode=%s",async(mode)=>{
    const saved=mode!=="no-saved", example=true, depth=mode==="nested"?3:0;
    if(mode==="ja")mocks.displayLanguage="ja";
    const source=["nui 1",...(saved?['import "./lib.nui" as lib']:[]),
      ...(saved && mode!=="unused-saved"?["instance External = lib::Other()"]:[]),
      ...(mode==="local-module"?["module Local() {","}"]:[]),
      "point Outside = coordinate(x:100,y:99)", ...(example?["example {"]:[]),
      ...Array.from({length:depth},(_,i)=>`namespace G${i} {`),
      mode==="computed-fixed"?"point A = coordinate(x:1+0,y:2)":"point A = coordinate(x:1,y:2)","point B = coordinate(x:6,y:2)",
      mode==="saved-fixed" ? "line Rail = segment(start: External.ExternalPoint, end: <?>)" :
      mode.startsWith("two-holes") ? "line Rail = segment(start: <?>, end: <?>)" :
      mode==="wrong-fixed" ? "line Rail = segment(start: Missing, end: <?>)" : mode==="malformed" ? "line Rail = segment(start: A, end: <?>x)" : "line Rail = segment(start: A, end: <?>)", "point Kept = coordinate(x:8,y:9)",
      ...Array.from({length:depth},()=>"}"),...(example?["}"]:[]),""].join("\n");
    const library="nui 1\nexport module Other() {\n point ExternalPoint = coordinate(x:90,y:91)\n export { ExternalPoint }\n}\n";
    await setupNative(source,mode==="two-holes-reverse"?source.lastIndexOf("<?>"):source.indexOf("<?>"),"<?>",async(rig)=>{
      const {host,doc,proof,rust,run, runAndWaitForPickStart,replies,emit,patches,undo,savedPath,currentCompleted,pickListenerCount,waitForPickRetirement}=rig;
      const terminalIdle=pickListenerCount();
      const native=doc as unknown as vscode.TextDocument;
      const collection=mocks.diagnosticCollections.find(x=>x.name==="nuinuiCAD")!;
      const published=await vi.waitFor(()=>{
        const p=collection.entries.get(native.uri.toString()) as vscode.Diagnostic[]|undefined;
        if(!p?.length)throw Error("no native rows");return p;
      });
      const state=host.diagnosticsStateFor(native);
      const c=state.status==="current"&&state.owner==="multi-document"?state.snapshot.compiled:undefined;
      const formal=saved&&example&&state.status==="current"&&state.owner==="multi-document"?state.snapshot.formalOutput?.compiled:
        compileDslDocument(source,{sourcePurpose:"formal-output",stagedRootScalarReferenceRoles:true,
          ...(saved&&c?.moduleRuntimeContext?{moduleRuntimeContext:c.moduleRuntimeContext}:{}),
          ...(c?.statementMap?.statementIdByStatementIndex?{assignedStatementIds:c.statementMap.statementIdByStatementIndex}:{})});
      if(saved) expect(state).toMatchObject({status:"current",owner:"multi-document"});
      expect(formal?.document).toBeDefined();
      expect(formal?.document?.elements.some(g=>g.name==="Outside")).toBe(true);
      expect(formal?.unassignedReferenceDraft).toBeUndefined();
      if(example) {
        expect(formal?.document).not.toBeNull();
        expect(formal?.document?.elements.some(g=>g.name==="A"||g.name==="Rail")).toBe(false);
      }else expect(formal?.document??null).toBeNull();
      const draft=await host.unassignedReferencePickSemanticSnapshotFor(native,proof.to);
      if(expandedExampleSegmentModes.has(mode)){
        expect(draft).not.toBeNull();
        const rows=published.filter(row=>row.code==="unassigned-geometry-reference");
        expect(rows).toHaveLength(mode.startsWith("two-holes")?2:1);
        expect(rows.some(row=>doc.offsetAt(row.range.start)===proof.from&&doc.offsetAt(row.range.end)===proof.to)).toBe(true);
        expect(published.some(row=>row.code==="module-semantic-invalid"||row.code==="undefined-geometry-reference")).toBe(false);
        await verifyExpandedExampleSegment(rig,source,mode,depth);
        return;
      }
      if(["wrong-fixed","malformed"].includes(mode)) {
        expect(draft).toBeNull();
        expect(published.some(row=>row.code==="unassigned-geometry-reference" && row.severity===vscode.DiagnosticSeverity.Warning)).toBe(false);
        if(mode==="wrong-fixed"){
          const atMarker=published.find(row=>doc.offsetAt(row.range.start)===proof.from);
          expect(atMarker).toMatchObject({code:"unassigned-geometry-reference",severity:vscode.DiagnosticSeverity.Error,message:"Choose a geometry reference for argument 'end'."});
          expect(doc.offsetAt(atMarker!.range.end)).toBe(proof.to);
          expect(published).toContainEqual(expect.objectContaining({code:"undefined-geometry-reference",severity:vscode.DiagnosticSeverity.Warning,message:"Geometry reference 'Missing' could not be resolved."}));
        }
        await run();
        expect(replies().some(message=>message.type==="referencePickStartRequest" && message.graphSnapshot?.result.status==="started")).toBe(false);
        expect(patches).toEqual([]);
        return;
      }
      const current = await runAndWaitForPickStart().then(publication=>{
        const result = publication.graphSnapshot?.result;
        if (result?.status !== "started") throw Error("Expected a proved Pick from ordinary segment.end");
        return result;
      });
      expect(draft).not.toBeNull();
      expect(published.filter(row => row.code === "unassigned-geometry-reference")).toEqual([
        expect.objectContaining({ severity: vscode.DiagnosticSeverity.Warning })
      ]);
      const marker = published.find(row => row.code === "unassigned-geometry-reference")!;
      expect([doc.offsetAt(marker.range.start), doc.offsetAt(marker.range.end)]).toEqual([proof.from, proof.to]);
      expect(marker.message).toBe(mode==="ja" ? "図形参照が仮置きです。Canvasから選択するか、参照を入力してください。" :
        "The geometry reference is a placeholder. Pick in Canvas or enter a reference.");
      expect(published).toHaveLength(1);
      expect(published.some(row => row.code === "module-semantic-invalid")).toBe(false);
      expect(current.candidateReferences.map(r=>r.base).sort()).toEqual(["A","B","Kept"]);
      const p=current.candidateReferences.find(r=>r.base==="B");
      if(!p)throw Error("no same-owner B");
      const retired=waitForPickRetirement(terminalIdle);
      await emit(current);
      if(mode==="stale-source"){
        doc.setSourceText(source+"// edited in Source\n");doc.version++;emitDocumentChange(doc);
      }
      if(mode==="stale-saved"){
        await writeFile(savedPath,library.replace("x:90","x:92"));
      }
      await emit({...current,status:"confirmed",resultKind:"geometry",references:[p]});
      await retired;
      if(mode.startsWith("stale-")){expect(patches).toEqual([]);expect(doc.getText()).toContain("<?>");return;}
      expect(patches).toEqual([{...proof,text:"B"}]);
      const filled=source.replace("<?>","B");
      expect(doc.getText()).toEqual(filled);
      const completed = await currentCompleted(filled);
      const finalState=host.diagnosticsStateFor(native);
      if(finalState.status!=="current"||finalState.owner!=="multi-document")throw Error("missing current formal projection");
      expect(finalState.snapshot.formalOutput?.compiled?.document?.elements).toEqual(formal?.document?.elements);
      const e=evaluationPayloadToResult(await rust.evaluate(completed.document.elements,buildEvaluationOptions({compiledDocument:completed,evaluationLimitIndex:undefined})));
      expect(e.errors).toEqual([]);
      expect([...e.computedGeometry.values()].find(g=>g.name==="Rail")).toMatchObject({kind:"line",start:{x:1,y:2},end:{x:6,y:2}});
      await vi.waitFor(()=>expect(((collection.entries.get(native.uri.toString())??[]) as vscode.Diagnostic[])
        .some(x=>x.code==="unassigned-geometry-reference")).toBe(false));
      await undo();expect(doc.getText()).toBe(source);
    },undefined,undefined,library);
  });

  it.each(["en","ja","stale-source","stale-saved","wrong-fixed","depth2-en","depth2-ja","depth2-stale-source","depth2-stale-saved","depth2-foreign-confirm","depth2-parent-fixed","cancel","depth2-cancel","depth3","parent-fixed","sibling-fixed","foreign-confirm","malformed","no-saved","unused-saved","local-module","computed-fixed","saved-fixed","two-holes"])(
    "#2698 grouped Example segment.end mode=%s",async(testMode)=>{
    const mode=testMode.replace(/^depth2-/, "");
    const saved=mode!=="no-saved", example=true, depth=mode==="depth3"?3:testMode.startsWith("depth2-")?2:1;
    if(mode==="ja")mocks.displayLanguage="ja";
    const source=["nui 1",...(saved?['import "./lib.nui" as lib']:[]),
      ...(saved && mode!=="unused-saved"?["instance External = lib::Other()"]:[]),
      ...(mode==="local-module"?["module Local() {","}"]:[]),
      "point Outside = coordinate(x:100,y:99)", ...(example?["example {"]:[]),
      "point ParentPoint = coordinate(x:5,y:5)", "namespace Other {", "point Foreign = coordinate(x:5,y:6)","}",
      ...(mode==="sibling-fixed"?["namespace Extra {","point Seed = coordinate(x:1,y:2)","}"]:[]),
      ...Array.from({length:depth},(_,i)=>i === 0 && depth === 2 && mode === "parent-fixed"
        ? "namespace G0 {\npoint ImmediateParent = coordinate(x:4,y:5)" : `namespace G${i} {`),
      mode==="computed-fixed"?"point A = coordinate(x:1+0,y:2)":"point A = coordinate(x:1,y:2)","point B = coordinate(x:6,y:2)",
      mode==="saved-fixed" ? "line Rail = segment(start: External.ExternalPoint, end: <?>)" :
      mode==="two-holes" ? "line Rail = segment(start: <?>, end: <?>)" :
      mode==="parent-fixed" ? `line Rail = segment(start: ${depth === 2 ? "ImmediateParent" : "ParentPoint"}, end: <?>)` :
      mode==="sibling-fixed" ? "line Rail = segment(start: Other::Foreign, end: <?>)" :
      mode==="wrong-fixed" ? "line Rail = segment(start: Missing, end: <?>)" : mode==="malformed" ? "line Rail = segment(start: A, end: <?>x)" : "line Rail = segment(start: A, end: <?>)", "point Kept = coordinate(x:8,y:9)",
      ...Array.from({length:depth},()=>"}"),...(example?["}"]:[]),""].join("\n");
    const library="nui 1\nexport module Other() {\n point ExternalPoint = coordinate(x:90,y:91)\n export { ExternalPoint }\n}\n";
    await setupNative(source,source.indexOf("<?>"),"<?>",async(rig)=>{
      const {host,doc,proof,rust,run, runAndWaitForPickStart,replies,emit,patches,undo,savedPath,currentCompleted,pickListenerCount,waitForPickRetirement}=rig;
      const terminalIdle=pickListenerCount();
      const native=doc as unknown as vscode.TextDocument;
      const collection=mocks.diagnosticCollections.find(x=>x.name==="nuinuiCAD")!;
      const published=await vi.waitFor(()=>{
        const p=collection.entries.get(native.uri.toString()) as vscode.Diagnostic[]|undefined;
        if(!p?.length)throw Error("no native rows");return p;
      });
      const state=host.diagnosticsStateFor(native);
      const c=state.status==="current"&&state.owner==="multi-document"?state.snapshot.compiled:undefined;
      const formal=saved&&example&&state.status==="current"&&state.owner==="multi-document"?state.snapshot.formalOutput?.compiled:
        compileDslDocument(source,{sourcePurpose:"formal-output",stagedRootScalarReferenceRoles:true,
          ...(saved&&c?.moduleRuntimeContext?{moduleRuntimeContext:c.moduleRuntimeContext}:{}),
          ...(c?.statementMap?.statementIdByStatementIndex?{assignedStatementIds:c.statementMap.statementIdByStatementIndex}:{})});
      if(saved) expect(state).toMatchObject({status:"current",owner:"multi-document"});
      expect(formal?.document).toBeDefined();
      expect(formal?.document?.elements.some(g=>g.name==="Outside")).toBe(true);
      expect(formal?.unassignedReferenceDraft).toBeUndefined();
      if(example) {
        expect(formal?.document).not.toBeNull();
        expect(formal?.document?.elements.some(g=>g.name==="A"||g.name==="Rail")).toBe(false);
      }else expect(formal?.document??null).toBeNull();
      const draft=await host.unassignedReferencePickSemanticSnapshotFor(native,proof.to);
      if(expandedExampleSegmentModes.has(mode)){
        expect(draft).not.toBeNull();
        const rows=published.filter(row=>row.code==="unassigned-geometry-reference");
        expect(rows).toHaveLength(mode==="two-holes"?2:1);
        expect(rows.some(row=>doc.offsetAt(row.range.start)===proof.from&&doc.offsetAt(row.range.end)===proof.to)).toBe(true);
        expect(published.some(row=>row.code==="module-semantic-invalid"||row.code==="undefined-geometry-reference")).toBe(false);
        await verifyExpandedExampleSegment(rig,source,mode,depth);
        return;
      }
      if(["wrong-fixed","malformed"].includes(mode)) {
        expect(draft).toBeNull();
        expect(published.some(row=>row.code==="unassigned-geometry-reference" && row.severity===vscode.DiagnosticSeverity.Warning)).toBe(false);
        if(mode==="wrong-fixed"){
          const atMarker=published.find(row=>doc.offsetAt(row.range.start)===proof.from);
          expect(atMarker).toMatchObject({code:"unassigned-geometry-reference",severity:vscode.DiagnosticSeverity.Error,message:"Choose a geometry reference for argument 'end'."});
          expect(doc.offsetAt(atMarker!.range.end)).toBe(proof.to);
          expect(published).toContainEqual(expect.objectContaining({code:"undefined-geometry-reference",severity:vscode.DiagnosticSeverity.Warning,message:"Geometry reference 'Missing' could not be resolved."}));
        }
        await run();
        expect(replies().some(message=>message.type==="referencePickStartRequest" && message.graphSnapshot?.result.status==="started")).toBe(false);
        expect(patches).toEqual([]);
        return;
      }
      const current = await runAndWaitForPickStart().then(publication=>{
        const result = publication.graphSnapshot?.result;
        if (result?.status !== "started") throw Error("Expected a proved Pick from ordinary segment.end");
        return result;
      });
      expect(draft).not.toBeNull();
      expect(published.filter(row => row.code === "unassigned-geometry-reference")).toEqual([
        expect.objectContaining({ severity: vscode.DiagnosticSeverity.Warning })
      ]);
      const marker = published.find(row => row.code === "unassigned-geometry-reference")!;
      expect([doc.offsetAt(marker.range.start), doc.offsetAt(marker.range.end)]).toEqual([proof.from, proof.to]);
      expect(marker.message).toBe(mode==="ja" ? "図形参照が仮置きです。Canvasから選択するか、参照を入力してください。" :
        "The geometry reference is a placeholder. Pick in Canvas or enter a reference.");
      expect(published).toHaveLength(1);
      expect(published.some(row => row.code === "module-semantic-invalid")).toBe(false);
      expect(current.candidateReferences.map(r=>r.base).sort()).toEqual(["A","B","Kept"]);
      const draftDoc=draft?.compiled.unassignedReferenceDraft?.compiled;
      if(!draftDoc||!isLastGoodDslDocument(draftDoc))throw Error("missing draft evaluation");
      const frame=async (c:LastGoodDslDocument)=>evaluationPayloadToResult(await rust.evaluate(c.document.elements,buildEvaluationOptions({compiledDocument:c,evaluationLimitIndex:undefined})));
      const before=await frame(draftDoc); expect(before.errors).toEqual([]);
      expect([...before.computedGeometry.values()].map(g=>g.name)).not.toContain("Rail");
      const p=current.candidateReferences.find(r=>r.base==="B");
      if(!p)throw Error("no same-owner B");
      const retired=waitForPickRetirement(terminalIdle);
      await emit(current);
      if(mode==="stale-source"){
        doc.setSourceText(source+"// edited in Source\n");doc.version++;emitDocumentChange(doc);
      }
      if(mode==="stale-saved"){
        await writeFile(savedPath,library.replace("x:90","x:92"));
      }
      if (mode === "cancel") await emit({ ...current, status: "canceled" });
      await emit({...current,status:"confirmed",resultKind:"geometry",references:mode==="foreign-confirm"?[{base:"Other::Foreign"}]:[p]});
      await retired;
      if(mode==="foreign-confirm" || mode==="cancel"){expect(patches).toEqual([]);expect(doc.getText()).toBe(source);return;}
      if(mode.startsWith("stale-")){expect(patches).toEqual([]);expect(doc.getText()).toContain("<?>");return;}
      expect(patches).toEqual([{...proof,text:"B"}]);
      const filled=source.replace("<?>","B");
      expect(doc.getText()).toEqual(filled);
      const completed = await currentCompleted(filled);
      const finalState=host.diagnosticsStateFor(native);
      if(finalState.status!=="current"||finalState.owner!=="multi-document")throw Error("missing current formal projection");
      expect(finalState.snapshot.formalOutput?.compiled?.document?.elements).toEqual(formal?.document?.elements);
      const e=evaluationPayloadToResult(await rust.evaluate(completed.document.elements,buildEvaluationOptions({compiledDocument:completed,evaluationLimitIndex:undefined})));
      expect(e.errors).toEqual([]);
      expect([...e.computedGeometry.values()].filter(g=>g.name!=="Rail")).toEqual([...before.computedGeometry.values()]);
      expect([...e.computedGeometry.values()].find(g=>g.name==="Rail")).toMatchObject({kind:"line",start:{x:1,y:2},end:{x:6,y:2}});
      await vi.waitFor(()=>expect(((collection.entries.get(native.uri.toString())??[]) as vscode.Diagnostic[])
        .some(x=>x.code==="unassigned-geometry-reference")).toBe(false));
      await undo();expect(doc.getText()).toBe(source);
    },undefined,undefined,library);
  });

  it.each([
    ["nested-example", "A", "<?>", "unassigned-geometry-reference"],
    ["malformed", "A", "<?>x", "invalid-source-reference"],
    ["real-reference-error", "Missing", "<?>", "undefined-geometry-reference"],
    ["unused-module", "A", "<?>", "unassigned-geometry-reference"],
    ["no-saved-module", "A", "<?>", "unassigned-geometry-reference"],
    ["coordinate-expression", "A", "<?>", "unassigned-geometry-reference"],
    ["different-scope", "A", "<?>", "unassigned-geometry-reference"],
    ["saved-start", "External.ExternalPoint", "<?>", "unassigned-geometry-reference"],
    ["depth-three", "A", "<?>", "unassigned-geometry-reference"]
  ] as const)("#2698 file-side segment.end preserves real diagnostics and warns on proved slots %s", async (mode, fixed, marker, code) => {
    const example = mode === "nested-example";
    const groupDepth = mode === "depth-three" || example ? 3 : mode === "different-scope" ? 1 : 0;
    const source = ["nui 1", ...(mode === "no-saved-module" ? [] : ['import "./lib.nui" as lib']),
      ...(["unused-module", "no-saved-module"].includes(mode) ? [] : ["instance External = lib::Other()"]),
      ...(mode === "different-scope" ? ["point A = coordinate(x:1,y:2)"] : []),
      ...(example ? ["example {"] : []),
      ...Array.from({ length: groupDepth }, (_, i) => `namespace G${i} {`),
      ...(mode === "different-scope" ? [] : [`point A = coordinate(x:${mode === "coordinate-expression" ? "1+0" : "1"},y:2)`]),
      "point B = coordinate(x:6,y:2)", `line Rail = segment(start: ${fixed}, end: ${marker})`,
      ...Array.from({ length: groupDepth }, () => "}"), ...(example ? ["}"] : []), ""].join("\n");
    await setupNative(source, source.indexOf(marker), marker, async ({ doc, proof, patches,runAndWaitForPickStart,emit,pickListenerCount,waitForPickRetirement,rust,currentCompleted,undo }) => {
      const native = doc as unknown as vscode.TextDocument;
      const collection = mocks.diagnosticCollections.find(item => item.name === "nuinuiCAD")!;
      const rows = await vi.waitFor(() => {
        const found = collection.entries.get(native.uri.toString()) as vscode.Diagnostic[] | undefined;
        if (!found?.length) throw Error("No diagnostic rows");
        return found;
      });
      if(mode==="nested-example"||mode==="depth-three"){
        expect(rows).toContainEqual(expect.objectContaining({code:"unassigned-geometry-reference",severity:vscode.DiagnosticSeverity.Warning}));
        const idle=pickListenerCount();
        const request=await runAndWaitForPickStart().then(m=>{if(m?.graphSnapshot?.result.status!=="started")throw Error("No deep namespace Pick");return m;});
        const result=request.graphSnapshot!.result;
        expect(result.candidateReferences).toContainEqual({base:"B"});
        const retired=waitForPickRetirement(idle);await emit(result);await emit({...result,status:"confirmed",resultKind:"geometry",references:[{base:"B"}]});await retired;
        expect(patches).toEqual([{...proof,text:"B"}]);
        const compiled=await currentCompleted(doc.getText());const evaluated=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
        expect(evaluated.errors).toEqual([]);
        expect([...evaluated.computedGeometry.values()].find(g=>g.name==="Rail")).toMatchObject({kind:"line",start:{x:1,y:2},end:{x:6,y:2}});
        await undo();expect(doc.getText()).toBe(source);return;
      }
      const current = rows.find(row => row.code === code);
      expect(current).toBeDefined();
      if (code === "invalid-source-reference") {
        expect(current?.severity).toBe(vscode.DiagnosticSeverity.Error);
        expect(rows.some(row => row.message.includes("is a placeholder"))).toBe(false);
      } else {
        const placeholder=rows.find(row=>row.code==="unassigned-geometry-reference");
        expect(placeholder).toMatchObject({severity:vscode.DiagnosticSeverity.Warning,
          message:"The geometry reference is a placeholder. Pick in Canvas or enter a reference."});
        expect([doc.offsetAt(placeholder!.range.start),doc.offsetAt(placeholder!.range.end)]).toEqual([proof.from,proof.to]);
      }
      if (mode === "real-reference-error") expect(current).toMatchObject({message:"Geometry reference 'Missing' could not be resolved.",severity:vscode.DiagnosticSeverity.Warning});
      expect(patches).toEqual([]);
      expect(doc.getText()).toBe(source);
    }, undefined, undefined, fileEndLibrary);
  });

  const moduleSegmentDistanceCases = [0, 1, 2].flatMap(depth => [false, true].map(withLength => ({ depth, withLength })));
  it.each(moduleSegmentDistanceCases)("#2670 preserves the authored pathDistance closure ($depth, length=$withLength)",
    async ({ depth, withLength }) => {
      const source = [
        "nui 1", 'import "./lib.nui" as lib',
        "module Draft() {", ...Array.from({ length: depth }, (_, index) => `namespace Level${index} {`),
        "point A = coordinate(x: 0, y: 0)", "point B = coordinate(x: 40, y: 0)",
        "point Off = coordinate(x: 0, y: 5)",
        "line Rail = segment(start: <?>, end: B)",
        "const Dist: number = pathDistance(point2: B, path: Rail, point1: A)",
        ...(withLength ? ["const Len: number = Rail#length", "point Measures = coordinate(x: Dist, y: Len)"] : []),
        "const Shift: number = Dist + 2", "point After = coordinate(x: Shift, y: 22)",
        "const More: number = distance(After, B)", "point Downstream = coordinate(x: More, y: 18)",
        "const Measured: number = Downstream#x", "point AfterTail = coordinate(x: Measured, y: 19)",
        "point Independent = coordinate(x: 31, y: 17)", ...Array.from({ length: depth }, () => "}"), "}",
        "example {", "  instance Preview = Draft()", "  instance Saved = lib::Mark()", "}", ""
      ].join("\n");
      let savedCompleted: string | undefined;
      await setupNative(source, "start", "<?>", async ({ doc, host, rust, runAndWaitForPickStart, proof, emit, patches, undo, acknowledge, savedPath, currentDraftAt, currentCompleted, pickListenerCount, emitAndWaitForPickRetirement }) => {
        const terminalIdle=pickListenerCount();
        const native = doc as unknown as vscode.TextDocument;
        const current = host.diagnosticsStateFor(native);
        if (current.status !== "current" || current.owner !== "multi-document") throw new Error("No exact saved Graph");
        const beforeDoc = current.snapshot.graph.rootSource.documentId;
        const formal = current.snapshot.formalOutput?.compiled;
        expect(formal?.unassignedReferenceDraft).toBeUndefined();
        expect(formal?.document?.elements.some(element => element.name === "After" || element.name === "Rail") ?? false).toBe(false);
        const fingerprints = current.snapshot.graph.dependencyFingerprints;
        const incomplete = await host.unassignedReferencePickSemanticSnapshotFor(native, proof.to);
        const draft = incomplete?.compiled.unassignedReferenceDraft;
        if (!draft || !isLastGoodDslDocument(draft.compiled)) throw new Error("Missing editable closure");
        expect(incomplete?.compiled.document).toBeNull();
        const original = incomplete!.compiled;
        expect([...draft.excludedStatementIds].map(id => {
          const index = original.statementMap?.statementIndexByStatementId?.get(id);
          return index === undefined ? undefined : original.statements[index]?.name;
        }).sort()).toEqual(["After", "AfterTail", "Dist", "Downstream", "Measured", "More", "Rail", "Shift",
          ...(withLength ? ["Len", "Measures"] : [])].sort());
        expect(draft.compiled.moduleRuntimeContext?.graph.rootDocumentId).toBe(beforeDoc);
        expect(draft.compiled.moduleRuntimeContext?.graph.dependencyFingerprints).toEqual(fingerprints);
        const view = async (compiled: typeof draft.compiled) => {
          const e = evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,
            buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined })));
          expect(e.errors).toEqual([]);
          return new Map([...e.computedGeometry.values()].map(geometry => [geometry.name, geometry]));
        };
        const before = await view(draft.compiled);
        expect(before.has("Rail")).toBe(false);
        expect(before.has("After")).toBe(false);
        expect(before.has("Downstream")).toBe(false);
        expect(before.has("AfterTail")).toBe(false);
        expect(before.get("Independent")).toMatchObject({kind:"point",x:31,y:17});
        expect(before.get("Fixed")).toMatchObject({kind:"point",x:31,y:41});
        const open = async (previous?: number) => {
          return runAndWaitForPickStart().then(request=>{
            const result = request?.graphSnapshot?.result;
            if (request?.mode !== "target-bound" || result?.status !== "started" ||
                previous === result.requestId) throw new Error("No current registered start slot");
            expect(request.targetProof).toMatchObject({ range: proof, oldText: "<?>", expectedGeometryInterface: "point" });
            return result;
          });
        };
        let session = await open();
        const correct = session.candidateReferences?.find(ref => ref.base === "A");
        const off = session.candidateReferences?.find(ref => ref.base === "Off");
        expect(correct).toBeDefined();
        expect(off).toBeDefined();
        if (depth === 2) {
          const degenerate = session.candidateReferences?.find(ref => ref.base === "B");
          expect(degenerate).toBeDefined();
          expect(session.candidateReferences?.some(ref => ref.base === "Fixed" || ref.base === "Saved::Fixed")).toBe(false);
          for (const invalid of [off!, degenerate!, { base: "Saved::Fixed", authoredMember: { receiver: "Saved", name: "Fixed" } }]) {
            await emit(session);
            await emit({ ...session, status: "confirmed", resultKind: "geometry", references: [invalid] });
            expect(patches).toEqual([]);
            expect(doc.getText()).toBe(source);
            session = await open(session.requestId);
          }
          await emit(session);
          await emit({ ...session, status: "canceled" });
          await emit({ ...session, status: "confirmed", resultKind: "geometry", references: [correct!] });
          expect(patches).toEqual([]);
          session = await open(session.requestId);
        }
        await emit(session);
        await emitAndWaitForPickRetirement(terminalIdle,{ ...session, status: "confirmed", resultKind: "geometry", references: [correct!] });
        expect(patches).toEqual([{ ...proof, text: "A" }]);
        const completed = source.slice(0, proof.from) + "A" + source.slice(proof.to);
        savedCompleted = completed;
        const compiled = await currentCompleted(completed);
        const after = await view(compiled);
        expect(after.get("Rail")).toMatchObject({kind:"line",start:{x:0,y:0},end:{x:40,y:0}});
        expect(after.get("After")).toMatchObject({kind:"point",x:42,y:22});
        if (withLength) expect(after.get("Measures")).toMatchObject({kind:"point",x:40,y:40});
        const tail = after.get("AfterTail");
        expect(tail).toMatchObject({ kind: "point", y: 19 });
        expect(tail?.kind === "point" ? tail.x : NaN).toBeCloseTo(Math.hypot(2, 22), 12);
        expect(after.get("Independent")).toEqual(before.get("Independent"));
        expect(after.get("Fixed")).toEqual(before.get("Fixed"));
        await undo();
        expect(doc.getText()).toBe(source);
        if (depth === 2) {
          await currentDraftAt(proof.to);
          await acknowledge();
          session = await open(session.requestId);
          await emit(session);
          const dependency = await readFile(savedPath, "utf8");
          await writeFile(savedPath, dependency + "// changed after Pick was opened\n");
          await emit({ ...session, status: "confirmed", resultKind: "geometry", references: [correct!] });
          expect(patches).toEqual([{ ...proof, text: "A" }]);
          expect(doc.getText()).toBe(source);
        }
      });
      if (depth === 2) {
        expect(savedCompleted).toBeDefined();
        // Reopen the actual confirmed Source bytes as a fresh saved document.
        await setupNative(savedCompleted!, "start", "A", async ({ doc, host, rust }) => {
          const current = await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument);
          const compiled = current?.compiled;
          if (!compiled || !isLastGoodDslDocument(compiled)) throw new Error("Completed saved Module did not reopen");
          expect(compiled.unassignedReferenceDraft).toBeUndefined();
          expect(compiled.moduleRuntimeContext?.graph.dependencyFingerprints.size).toBe(1);
          const result = evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,
            buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined })));
          expect(result.errors).toEqual([]);
          expect([...result.computedGeometry.values()].find(geometry => geometry.name === "After"))
            .toMatchObject({kind:"point",x:42,y:22});
        });
      }
    });

  it.each([
    ["two direct instances", ["  instance Preview = Draft()", "  instance Duplicate = Draft()"]],
    ["instance inside Example Group", ["  namespace Nested {", "    instance Preview = Draft()", "  }"]]
  ] as const)("#2670 does not extend the saved Module graph to %s", async (_, instances) => {
    const source = [
      "nui 1", 'import "./lib.nui" as lib', "module Draft() {",
      "  point A = coordinate(x: 0, y: 0)", "  point B = coordinate(x: 40, y: 0)",
      "  line Rail = segment(start: <?>, end: B)",
      "  const Dist: number = pathDistance(path: Rail, point1: A, point2: B)",
      "  point After = coordinate(x: Dist, y: 22)", "}",
      "example {", ...instances, "  instance Saved = lib::Mark()", "}", ""
    ].join("\n");
    await setupNative(source, "start", "<?>", async ({ doc, host, proof, run, replies, patches }) => {
      expect(await host.unassignedReferencePickSemanticSnapshotFor(doc as unknown as vscode.TextDocument, proof.to)).toBeNull();
      await run();
      expect(replies().every(message => message.type !== "referencePickStartRequest" || !message.graphSnapshot)).toBe(true);
      expect(patches).toEqual([]);
      expect(doc.getText()).toBe(source);
    });
  });

  const groupedExampleSource = (kind: "point" | "line" | "path", occurrence: readonly string[]) => [
    "nui 1", 'import "./lib.nui" as lib',
    "point A = coordinate(x: 71, y: 17)",
    "module Draft() {",
    "namespace Sibling {", "  point A = coordinate(x: 81, y: 18)", "}",
    "namespace Body {",
    "  point A = coordinate(x: 0, y: 0)", "  point B = coordinate(x: 40, y: 0)",
    ...(kind === "point" ? ["  line Rail = segment(start: <?>, end: B)"] : [
      "  line Seed = segment(start: A, end: B)", `  ${kind} Rail = from(source: <?>)`
    ]),
    "}", "}",
    "example {", ...occurrence, "  instance Saved = lib::Mark()", "}", ""
  ].join("\n");

  it.each([
    { kind: "point", groups: ["Outer"], replacement: "A", key: "start" },
    { kind: "line", groups: ["Outer"], replacement: "Seed", key: "source" },
    { kind: "path", groups: ["Outer", "Inner"], replacement: "Seed", key: "source" },
  ] as const)("#2654 registered $kind slot uses the exact Module instance under Example $groups",
    async ({ kind, groups, replacement, key }) => {
      const source = groupedExampleSource(kind, [
        ...groups.map(name => `namespace ${name} {`), "instance Preview = Draft()", ...groups.map(() => "}")
      ]);
      const completed = source.replace("<?>", replacement);
      const evaluate = async (compiled: LastGoodDslDocument, rust: ReturnType<typeof createRustStdioParityClient>) => {
        const result = evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,
          buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined })));
        expect(result.errors).toEqual([]);
        return [...result.computedGeometry.values()];
      };
      await setupNative(source, key, "<?>", async ({ doc, host, rust, runAndWaitForPickStart, proof, emit, patches, undo, acknowledge, savedPath, currentDraftAt, currentCompleted,pickListenerCount,emitAndWaitForPickRetirement }) => {
        const terminalIdle=pickListenerCount();
        const native = doc as unknown as vscode.TextDocument;
        const diagnostics = host.diagnosticsStateFor(native);
        if (diagnostics.status !== "current" || diagnostics.owner !== "multi-document") throw Error("Expected current saved graph");
        expect(diagnostics.snapshot.formalOutput?.compiled?.unassignedReferenceDraft).toBeUndefined();
        const snapshot = await host.unassignedReferencePickSemanticSnapshotFor(native, proof.to);
        const draft = snapshot?.compiled.unassignedReferenceDraft;
        if (!snapshot || !draft || !isLastGoodDslDocument(draft.compiled)) throw Error("Expected private grouped occurrence draft");
        expect(snapshot.compiled.document).toBeNull();
        const ownerIndex = snapshot.compiled.statements.findIndex(row => row.kind === "element" && row.name === "Rail");
        const previewIndex = snapshot.compiled.statements.findIndex(row => row.kind === "moduleInstance" && row.name === "Preview");
        const previewId = snapshot.compiled.statementMap?.statementIdByStatementIndex?.get(previewIndex);
        expect(previewId).toBeDefined();
        expect(snapshot.compiled.graphUnassignedReferenceTargets?.get(ownerIndex)?.map(target => target.exampleInstanceIds))
          .toEqual([[previewId]]);
        expect(draft.compiled.moduleRuntimeContext?.graph.dependencyFingerprints).toEqual(diagnostics.snapshot.graph.dependencyFingerprints);
        const before = await evaluate(draft.compiled, rust);
        expect(before.some(g => g.name === "Rail")).toBe(false);
        const independent = before.filter(g => g.name === "A" || g.name === "Fixed");
        expect(independent).toEqual(expect.arrayContaining([
          expect.objectContaining({ kind: "point", name: "A", x: 0, y: 0 }),
          expect.objectContaining({ kind: "point", name: "A", x: 71, y: 17 }),
          expect.objectContaining({ kind: "point", name: "A", x: 81, y: 18 }),
          expect.objectContaining({ kind: "point", name: "Fixed", x: 31, y: 41 })
        ]));
        const open = async (previous?: number) => {
          return runAndWaitForPickStart().then(request=>{
            const result = request?.graphSnapshot?.result;
            if (request?.mode !== "target-bound" || result?.status !== "started" || result.requestId === previous)
              throw Error("Expected current registered grouped Pick");
            expect(request.targetProof).toMatchObject({ range: proof, oldText: "<?>", expectedGeometryInterface: kind });
            return result;
          });
        };
        let session = await open();
        const select = () => {
          const ref = session.candidateReferences.find(candidate => sourceReferenceText(candidate, true) === replacement);
          if (!ref) throw Error("Missing exact in-Module candidate");
          return ref;
        };
        const submit = async () => {
          const ref = select();
          await emit(session);
          await emitAndWaitForPickRetirement(terminalIdle,{ ...session, status: "confirmed", resultKind: "geometry", references: [ref] });
        };
        expect(session.candidateReferences.some(ref => ref.base === "Fixed" || ref.authoredMember?.name === "Fixed")).toBe(false);
        if (kind === "point") {
          await emit(session);
          await emitAndWaitForPickRetirement(terminalIdle,{ ...session, status: "confirmed", resultKind: "geometry", references: [{ base: "Saved.Fixed" }] });
          expect(patches).toEqual([]);
          session = await open(session.requestId);
          await emit(session);
          await emitAndWaitForPickRetirement(terminalIdle,{ ...session, status: "canceled" });
          await emit({ ...session, status: "confirmed", resultKind: "geometry", references: [select()] });
          expect(patches).toEqual([]);
          session = await open(session.requestId);
        }
        await submit();
        expect(patches).toEqual([{ ...proof, text: replacement }]);
        expect(doc.getText()).toBe(completed);
        const compiled = await currentCompleted(completed);
        const after = await evaluate(compiled, rust);
        expect(after.find(g => g.name === "Rail")).toMatchObject({ kind: "line", start: { x: 0, y: 0 }, end: { x: 40, y: 0 } });
        expect(after.filter(g => g.name === "A" || g.name === "Fixed")).toEqual(independent);
        await undo();
        expect(doc.getText()).toBe(source);
        if (kind === "point") {
          await currentDraftAt(proof.to);
          await acknowledge();
          session = await open(session.requestId);
          await emit(session);
          await writeFile(savedPath, (await readFile(savedPath, "utf8")) + "// changed after Pick opened\n");
          await emit({ ...session, status: "confirmed", resultKind: "geometry", references: [select()] });
          expect(patches).toEqual([{ ...proof, text: replacement }]);
          expect(doc.getText()).toBe(source);
        }
      });
      if (kind === "path") {
        await setupNative(completed, completed.indexOf("source: Seed") + "source: ".length, replacement, async ({ doc, host, rust }) => {
          const snapshot = await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument);
          const compiled = snapshot?.compiled;
          if (!compiled || !isLastGoodDslDocument(compiled)) throw Error("Completed grouped Module did not reopen");
          expect(compiled.unassignedReferenceDraft).toBeUndefined();
          expect((await evaluate(compiled, rust)).find(g => g.name === "Rail"))
            .toMatchObject({ kind: "line", start: { x: 0, y: 0 }, end: { x: 40, y: 0 } });
        });
      }
    });

  it.each([
    ["same-name calls in sibling Groups", ["namespace Outer {", "instance Preview = Draft()", "}", "namespace Other {", "instance Preview = Draft()", "}"]],
    ["a dynamic enclosing statement", ["if (true) {", "namespace Outer {", "instance Preview = Draft()", "}", "}"]],
    ["no Example occurrence", ["point Independent = coordinate(x: 1, y: 2)"]]
  ] as const)("#2654 grouped occurrence admission with %s", async (mode, instance) => {
    const source = groupedExampleSource("point", instance);
    await setupNative(source, "start", "<?>", async ({ doc, host, proof, run, runAndWaitForPickStart, replies, patches, emit, rust, currentCompleted, pickListenerCount, waitForPickRetirement, undo }) => {
      const draft=await host.unassignedReferencePickSemanticSnapshotFor(doc as unknown as vscode.TextDocument,proof.to);
      if(mode==="same-name calls in sibling Groups"){
        expect(draft).not.toBeNull();const idle=pickListenerCount();
        const request=await runAndWaitForPickStart().then(m=>{
          if(!m?.graphSnapshot||m.graphSnapshot.result.status!=="started")throw Error("No exact sibling call Pick");return m;});
        const result=request.graphSnapshot!.result;
        const selected=result.candidateReferences.find(ref=>ref.base==="A");expect(selected).toBeDefined();
        const retired=waitForPickRetirement(idle);await emit(result);
        await emit({...result,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
        expect(patches).toEqual([{...proof,text:"A"}]);
        const filled=source.replace("<?>","A");expect(doc.getText()).toBe(filled);
        const compiled=await currentCompleted(filled),native=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
        expect(native.errors).toEqual([]);const rails=[...native.computedGeometry.values()].filter(g=>g.name==="Rail");
        expect(rails).toHaveLength(2);expect(new Set(rails.map(g=>g.elementId)).size).toBe(2);
        for(const rail of rails)expect(rail).toMatchObject({kind:"line",start:{x:0,y:0},end:{x:40,y:0}});
        await undo();expect(doc.getText()).toBe(source);return;
      }
      expect(draft).toBeNull();
      await run();
      expect(replies().every(message => message.type !== "referencePickStartRequest" || !message.graphSnapshot)).toBe(true);
      expect(patches).toEqual([]);
      expect(doc.getText()).toBe(source);
    });
  });

  it.each([0, 1])("#2628 saved root angle keeps its graph and picks only its exact point at ordinal %s", async ordinal => {
    const expression = ordinal === 0 ? "angle(<?>, B)" : "angle(B, <?>)";
    const source = [
      "nui 1", 'import "./lib.nui" as lib',
      "point A = coordinate(x: 0, y: 0)", "point B = coordinate(x: 0, y: 20)",
      "namespace Sibling {", "  point A = coordinate(x: 41, y: 19)",
      "  line StableMeasure = segment(start: A,end: (41,39))",
      '  text StableLabel = label(text: "${StableMeasure#length}",anchor:A,size:3)', "}",
      `const Turn: number = ${expression}`,
      "point After = coordinate(x: Turn, y: 12)",
      "point Tail = offset(from: After, dx: 3, dy: 5)",
      ...(ordinal === 0 ? [
        "const ReadX: number = After#x", "point FromProperty = coordinate(x: ReadX+1,y:13)",
        "point C = coordinate(x: Turn,y:0)", "line MeasuredLine = segment(start: A,end: C)",
        'text MeasuredLength = label(text: "${MeasuredLine#length}",anchor:B,size:3)'
      ] : ["instance Follower = lib::Follow(X: Turn)"]),
      "instance Saved = lib::Mark()", ""
    ].join("\n");
    const exportedLibrary = library.replace("point Fixed = coordinate(x: 31,y:41)",
      "point Fixed = coordinate(x: 31,y:41)\n export { Public: Fixed }") +
      "export module Follow(X: number) {\n point FollowingPoint = coordinate(x: X,y:14)\n}\n";
    const completedSource = source.replace("<?>", "A");
    const expected = ordinal === 0 ? 90 : 270;
    const evalDrawables = async (compiled: LastGoodDslDocument, rust: ReturnType<typeof createRustStdioParityClient>) => {
      const result = evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,
        buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined })));
      expect(result.errors).toEqual([]);
      return [...result.computedGeometry.values()];
    };
    await setupNative(source, source.indexOf("<?>"), "<?>", async ({ doc, host, rust, runAndWaitForPickStart, proof, patches, emit, undo, acknowledge, savedPath, currentDraftAt, currentCompleted, pickListenerCount, emitAndWaitForPickRetirement }) => {
      const idle=pickListenerCount();
      const native = doc as unknown as vscode.TextDocument;
      const state = host.diagnosticsStateFor(native);
      if (state.status !== "current" || state.owner !== "multi-document") throw Error("Expected current saved graph");
      const graph = state.snapshot.graph;
      expect(graph.dependencyFingerprints.size).toBe(1);
      expect(state.snapshot.formalOutput?.compiled?.unassignedReferenceDraft).toBeUndefined();
      const opening = await host.unassignedReferencePickSemanticSnapshotFor(native, proof.to);
      const draft = opening?.compiled.unassignedReferenceDraft;
      if (!opening || !draft || !isLastGoodDslDocument(draft.compiled)) throw Error("Expected saved angle draft");
      expect(opening.compiled.document).toBeNull();
      expect(draft.compiled.moduleRuntimeContext?.graph.rootSource).toBe(graph.rootSource);
      expect(draft.compiled.moduleRuntimeContext?.graph.dependencyFingerprints).toBe(graph.dependencyFingerprints);
      expect([...draft.excludedStatementIds].map(id => {
        const index = opening.compiled.statementMap?.statementIndexByStatementId?.get(id);
        return index === undefined ? undefined : opening.compiled.statements[index]?.name;
      }).sort()).toEqual(ordinal === 0 ?
        ["After", "C", "FromProperty", "MeasuredLength", "MeasuredLine", "ReadX", "Tail", "Turn"] : ["After", "Follower", "Tail", "Turn"]);
      const before = await evalDrawables(draft.compiled, rust);
      expect(before).toEqual(expect.arrayContaining([
        expect.objectContaining({ kind: "point", name: "Fixed", x: 31, y: 41 }),
        expect.objectContaining({ kind: "point", name: "A", x: 0, y: 0 }),
        expect.objectContaining({ kind: "point", name: "A", x: 41, y: 19 }),
        expect.objectContaining({ kind: "text", name: "StableLabel", text: "20" })
      ]));
      const open = async (previous?: number) => {
        return runAndWaitForPickStart().then(request=>{
          const result = request?.graphSnapshot?.result;
          if (request?.mode !== "target-bound" || result?.status !== "started" || result.requestId === previous)
            throw Error("Expected registered target-bound angle Pick");
          expect(request.targetProof).toMatchObject({ range: proof, oldText: "<?>", expectedGeometryInterface: "point" });
          expect(result.candidateReferences.map(ref => sourceReferenceText(ref, true)).sort()).toEqual(["A", "B"]);
          return result;
        });
      };
      let session = await open();
      const selected = { base: "A" };
      const confirm = () => emit({ ...session, status: "confirmed", resultKind: "geometry", references: [selected] });
      if (ordinal === 0) {
        await emit(session);
        await emitAndWaitForPickRetirement(idle,{ ...session, status: "confirmed", resultKind: "geometry",
          references: [{ base: "Saved.Public", authoredMember: { receiver: "Saved", name: "Public" } }] });
        expect(patches).toEqual([]);
        session = await open(session.requestId);
        await emit(session);
        await emitAndWaitForPickRetirement(idle,{ ...session, status: "canceled" });
        await confirm();
        expect(patches).toEqual([]);
        session = await open(session.requestId);
      }
      await emit(session);
      await emitAndWaitForPickRetirement(idle,{ ...session,status:"confirmed",resultKind:"geometry",references:[selected] });
      expect(patches).toEqual([{ ...proof, text: "A" }]);
      expect(doc.getText()).toBe(completedSource);
      const complete = await currentCompleted(completedSource);
      const after = await evalDrawables(complete, rust);
      expect(after).toEqual(expect.arrayContaining([
        expect.objectContaining({ kind: "point", name: "After", x: expected, y: 12 }),
        expect.objectContaining({ kind: "point", name: "Tail", x: expected + 3, y: 17 })
      ]));
      expect(after.find(g => g.name === (ordinal === 0 ? "FromProperty" : "FollowingPoint"))).toMatchObject(ordinal === 0
        ? { kind: "point", x: expected + 1, y: 13 } : { kind: "point", x: expected, y: 14 });
      if (ordinal === 0) expect(after.find(g => g.name === "MeasuredLength")).toMatchObject({kind:"text", text:"90"});
      expect(after.filter(g => !["After", "Tail", "FromProperty", "FollowingPoint", "MeasuredLength", "MeasuredLine", "C"]
        .includes(g.name))).toEqual(before);
      await undo();
      expect(doc.getText()).toBe(source);
      if (ordinal === 0) {
        await currentDraftAt(proof.to);
        await acknowledge();
        session = await open(session.requestId);
        await emit(session);
        await writeFile(savedPath, exportedLibrary + "// changed since Pick began\n");
        await confirm();
        expect(doc.getText()).toBe(source);
        expect(patches).toEqual([{ ...proof, text: "A" }]);
      }
    }, undefined, undefined, exportedLibrary);
    if (ordinal === 1) {
      await setupNative(completedSource, source.indexOf("<?>"), "A", async ({ doc, host, rust }) => {
        const compiled = (await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument))?.compiled;
        if (!compiled || !isLastGoodDslDocument(compiled)) throw Error("Expected reopened saved angle");
        expect((await evalDrawables(compiled, rust)).find(g => g.name === "After"))
          .toMatchObject({ kind: "point", x: expected, y: 12 });
      }, undefined, undefined, exportedLibrary);
    }
  });

  it.each([
    ["both missing", "const Turn: number = angle(<?>, <?>)"],
    ["Group-owned", "namespace Other {\n  const Turn: number = angle(<?>, B)\n}"],
    ["fixed operand from a saved instance", "const Turn: number = angle(<?>, Saved.Public)"],
  ] as const)("#2628 saved root angle common owner %s", async (kind, statement) => {
    const source = [
      "nui 1", 'import "./lib.nui" as lib',
      "point A = coordinate(x: 0, y: 0)", "point B = coordinate(x: 0, y: 20)",
      "instance Saved = lib::Mark()", statement, ""
    ].join("\n");
    const dependency = library.replace("point Fixed = coordinate(x: 31,y:41)",
      "point Fixed = coordinate(x: 31,y:41)\n export { Public: Fixed }");
    await setupNative(source, source.indexOf("<?>"), "<?>", async input => {
      const {doc,host,proof,run, runAndWaitForPickStart,replies,patches,rust,currentDraftAt,currentCompleted,emit,pickListenerCount,waitForPickRetirement,undo}=input;
      if(kind==="fixed operand from a saved instance"){
        expect(await host.unassignedReferencePickSemanticSnapshotFor(doc as unknown as vscode.TextDocument, proof.to)).toBeNull();
        await run();expect(replies().every(message=>message.type!=="referencePickStartRequest"||!message.graphSnapshot)).toBe(true);
        expect(patches).toEqual([]);expect(doc.getText()).toBe(source);return;
      }
      const snap=await currentDraftAt(proof.to);
      const execution=snap.compiled.unassignedReferenceDraft?.compiled;
      if(!execution||!isLastGoodDslDocument(execution))throw Error("no current root measurement draft");
      expect(snap.compiled.document).toBeNull();
      const native=evaluationPayloadToResult(await rust.evaluate(execution.document.elements,buildEvaluationOptions({compiledDocument:execution,evaluationLimitIndex:undefined})));
      expect(native.errors).toEqual([]);const before=[...native.computedGeometry.values()];
      const idle=pickListenerCount();
      const request=await runAndWaitForPickStart().then(latest=>{
        if(latest?.graphSnapshot?.result.status!=="started")throw Error("no root measurement Pick");return latest;});
      const pick=request.graphSnapshot!.result;if(pick.status!=="started")throw Error("root measurement rejected");
      expect(request.targetProof).toMatchObject({range:proof,oldText:"<?>"});
      expectDocumentMeasurementCandidates(snap.compiled,execution,before,pick.candidateReferences,proof);
      const selected=pick.candidateReferences.find(reference=>reference.base==="A"&&reference.pointKey===undefined);expect(selected).toBeDefined();
      await emit(pick);const retired=waitForPickRetirement(idle);await emit({...pick,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
      expect(patches).toEqual([{...proof,text:"A"}]);let done=source.replace("<?>","A");
      expect(doc.getText()).toBe(done);
      if(kind==="both missing"){
        done=await completeRemainingDocumentMeasurementSlot(input,done,"B",pick.requestId,before);expect(patches).toHaveLength(2);
      }
      const compiled=await currentCompleted(done);
      const result=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
      const binding=compiled.bindingAnalysis?.catalog.bindings.find(binding=>binding.name==="Turn");expect(binding).toBeDefined();
      expect(result.errors).toEqual([]);expect(result.computedScalarBindings?.get(binding!.id)).toMatchObject({status:"ok",value:{kind:"number",value:90}});
      expect([...result.computedGeometry.values()]).toEqual(before);
      await undo();if(kind==="both missing")await undo();expect(doc.getText()).toBe(source);
    }, undefined, undefined, dependency);
  });

  const parameterTupleFixture=(owner:"file"|"example"|"module",builtin:"angle"|"distance"|"pathDistance"|"tangentAngle"|"lineDistance"|"lineAngle")=>{
    const expression=builtin==="pathDistance"?"pathDistance(path:<?>,point1:<?>,point2:<?>)":builtin==="tangentAngle"?"tangentAngle(path:<?>,point:<?>)":builtin+"(<?>,<?>)";
    const X=owner==="module"?"X":"0",W=owner==="module"?"Width":"12";
    return ["nui 1",'import "./lib.nui" as lib',
      ...(owner==="module"?["module Shape(X:number,Width:number) {","namespace Body {"]:owner==="example"?["example {","namespace Body {"]:["namespace Body {"]),
      `point A=coordinate(x:${X},y:0)`,`point B=coordinate(x:${X}+${W},y:0)`,`point C=coordinate(x:${X}+${W},y:5)`,
      "line AB=segment(start:A,end:B)","line BC=segment(start:B,end:C)","line Rail=join(paths:[AB,BC],closed:false)",
      "point Outside=coordinate(x:99,y:99)",`point Reader=coordinate(x:${expression}+3,y:1)`,
      "point After=offset(from:Reader,dx:2,dy:3)","}",
      ...(owner==="module"?["}","example {","instance One=Shape(X:0,Width:12)","instance Two=Shape(X:30,Width:35)"]:[]),
      "instance Saved=lib::Mark()",...(owner==="module"||owner==="example"?["}"]:[])].join("\n");
  };
  it.each((["file","example","module"] as const).flatMap(owner=>(["angle","distance","pathDistance","tangentAngle","lineDistance","lineAngle"] as const).flatMap(builtin=>
    (builtin==="pathDistance"?[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]]:[[0,1],[1,0]]).map(order=>({owner,builtin,order})))
    ))("#2916 registered shared parameter tuple $owner $builtin $order",async({owner,builtin,order})=>{
      const source=parameterTupleFixture(owner,builtin);
      const picks=builtin==="pathDistance"?["Rail","Rail#start","Rail#end"]:builtin==="tangentAngle"?["BC","C"]:builtin==="lineDistance"?["C","AB"]:builtin==="lineAngle"?["AB#end","BC#start"]:["A","C"];
      const position=(text:string,ordinal:number)=>builtin==="pathDistance"?
        text.indexOf(["path:<?>","point1:<?>","point2:<?>"][ordinal]!,text.indexOf("point Reader"))+
          ["path:","point1:","point2:"][ordinal]!.length:
        builtin==="tangentAngle"?text.indexOf(["path:<?>","point:<?>"][ordinal]!,text.indexOf("point Reader"))+["path:","point:"][ordinal]!.length:
        [...text.matchAll(/<\?>/g)].length===2?[...text.matchAll(/<\?>/g)][ordinal]!.index:text.indexOf("<?>");
      await setupNative(source,position(source,order[0]!),"<?>",async({doc,editor,runAndWaitForPickStart,patches,emit,pickListenerCount,
        waitForPickRetirement,currentDraftAt,currentCompleted,acknowledge,rust,undo})=>{
        let expected=source,last:number|undefined;const edits:typeof patches=[];
        for(const ordinal of order){
          const at=position(expected,ordinal),anchor=doc.positionAt(at),active=doc.positionAt(at+3);
          Object.assign(editor.selection,{anchor,active,start:anchor,end:active,isEmpty:false});editor.selections=[editor.selection];await acknowledge();
          const draft=await currentDraftAt(at+1);
          expect(draft.compiled.document).toBeNull();
          expect(draft.compiled.unassignedReferenceDraft?.parameterMeasurementSource).toBeDefined();
          expect(draft.compiled.unassignedReferenceDraft?.compiled.document?.elements.some(e=>e.name==="Reader"||e.name==="After")).toBe(false);
          const idle=pickListenerCount();
          const req=await runAndWaitForPickStart().then(latest=>{
            if(latest?.graphSnapshot?.result.status!=="started"||latest.requestId===last)throw Error("no parameter tuple start");return latest;});
          last=req.requestId;expect(req.targetProof).toMatchObject({range:{from:at,to:at+3},oldText:"<?>"});
          const started=req.graphSnapshot!.result;if(started.status!=="started")throw Error("tuple rejected");
          const selected=started.candidateReferences.find(ref=>sourceReferenceText(ref,true)===picks[ordinal]);expect(selected).toBeDefined();
          if(builtin==="pathDistance"&&expected.includes("path:Rail"))expect(started.candidateReferences.some(ref=>ref.base==="Outside")).toBe(false);
          await emit(started);const retired=waitForPickRetirement(idle);
          await emit({...started,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
          expected=expected.slice(0,at)+picks[ordinal]+expected.slice(at+3);
          edits.push({from:at,to:at+3,text:picks[ordinal]!});expect(patches).toEqual(edits);expect(doc.getText()).toBe(expected);
        }
        const compiled=await currentCompleted(expected);
        const evaluated=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
        expect(evaluated.errors).toEqual([]);
        const readers=[...evaluated.computedGeometry.values()].filter(g=>g.name==="Reader"),afters=[...evaluated.computedGeometry.values()].filter(g=>g.name==="After");
        expect(readers).toHaveLength(owner==="module"?2:1);expect(afters).toHaveLength(readers.length);
        const widths=owner==="module"?[12,35]:[12];
        for(const [i,width] of widths.entries()){
          const value=(builtin==="angle"?Math.atan2(5,width)*180/Math.PI:builtin==="distance"?Math.hypot(width,5):builtin==="tangentAngle"||builtin==="lineAngle"?90:builtin==="lineDistance"?5:width+5)+3;
          const reader=readers[i],after=afters[i];expect(reader?.kind).toBe("point");expect(after?.kind).toBe("point");
          if(reader?.kind==="point"&&after?.kind==="point"){expect(reader.x).toBeCloseTo(value,10);expect(reader.y).toBe(1);expect(after.x).toBeCloseTo(value+2,10);expect(after.y).toBe(4);}
        }
        for(let i=0;i<order.length;i++)await undo();expect(doc.getText()).toBe(source);
      });
    });

  it.each(["valid","offpath-one-occurrence","wrong-kind","cancel","stale-final","forged-other-field",
    "missing-dependent","forged-selected-value"] as const)("#2916 registered shared parameter tuple negative or valid %s",async mode=>{
      const source=parameterTupleFixture("module","pathDistance").replace("path:<?>,point1:<?>,point2:<?>","path:Rail,point1:Rail#start,point2:<?>")
        .replace("point Outside=coordinate(x:99,y:99)","point Outside=coordinate(x:99,y:99)\npoint OneOnly=coordinate(x:X+Width,y:if(Width>20){99}else{0})");
      const at=source.indexOf("<?>");
      await setupNative(source,at,"<?>",async({doc,runAndWaitForPickStart,patches,emit,pickListenerCount,waitForPickRetirement,currentDraftAt,
        currentCompleted,rust,undo,savedPath})=>{
        const draft=await currentDraftAt(at+1);expect(draft.compiled.unassignedReferenceDraft?.parameterMeasurementSource).toBeDefined();
        const idle=pickListenerCount();
        const req=await runAndWaitForPickStart().then(latest=>{
          if(latest?.graphSnapshot?.result.status!=="started")throw Error("missing parameter tuple");return latest;});
        const started=req.graphSnapshot!.result;if(started.status!=="started")throw Error("parameter tuple rejected");
        const selected=started.candidateReferences.find(ref=>sourceReferenceText(ref,true)==="Rail#end");expect(selected).toBeDefined();
        expect(started.candidateReferences.some(ref=>ref.base==="OneOnly"||ref.base==="Outside")).toBe(false);
        await emit(started);const retired=waitForPickRetirement(idle),saved=await readFile(savedPath,"utf8");
        let altered=false;
        if(["stale-final","forged-other-field","missing-dependent","forged-selected-value"].includes(mode))mocks.evaluateRust=async input=>{
          const actual=await rust.evaluateInput(input),readers=actual.computedGeometry.filter(g=>g.name==="Reader");
          if(readers.length===2&&!altered){
            altered=true;
            expect(readers[0]).toMatchObject({kind:"point",x:20,y:1});
            expect(readers[1]).toMatchObject({kind:"point",x:43,y:1});
            if(mode==="stale-final"){await writeFile(savedPath,saved+"\n");return actual;}
            if(mode==="missing-dependent"){
              const afters=actual.computedGeometry.filter(g=>g.name==="After");expect(afters).toHaveLength(2);
              const id=afters[1]!.elementId;
              expect(actual.effectiveEnabledElementIds).toContain(id);expect(actual.evaluatedElementIds).toContain(id);
              return {...actual,computedGeometry:actual.computedGeometry.filter(g=>g.elementId!==id),
                preMutationGeometry:actual.preMutationGeometry?.filter(g=>g.elementId!==id),
                effectiveEnabledElementIds:actual.effectiveEnabledElementIds.filter(g=>g!==id)};
            }
            const id=readers[1]!.elementId;
            const change=(g:typeof readers[number])=>g.elementId!==id||g.kind!=="point"?g:
              mode==="forged-other-field"?{...g,y:2}:{...g,x:g.x+1};
            return {...actual,computedGeometry:actual.computedGeometry.map(change),preMutationGeometry:actual.preMutationGeometry?.map(change)};
          }
          return actual;
        };
        try{
          if(mode==="cancel")await emit({...started,status:"canceled"});
          else await emit({...started,status:"confirmed",resultKind:"geometry",references:[
            mode==="offpath-one-occurrence"?{base:"OneOnly"}:mode==="wrong-kind"?{base:"Rail"}:selected!]});
          await retired;
          if(mode!=="valid"){
            if(["stale-final","forged-other-field","missing-dependent","forged-selected-value"].includes(mode))expect(altered).toBe(true);
            expect(patches).toEqual([]);expect(doc.getText()).toBe(source);return;
          }
        }finally{if(mode==="stale-final")await writeFile(savedPath,saved);}
        const final=source.replace("<?>","Rail#end");expect(patches).toEqual([{from:at,to:at+3,text:"Rail#end"}]);expect(doc.getText()).toBe(final);
        const compiled=await currentCompleted(final);
        const result=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
        expect(result.errors).toEqual([]);
        expect([...result.computedGeometry.values()].filter(g=>g.name==="Reader")).toMatchObject([{kind:"point",x:20,y:1},{kind:"point",x:43,y:1}]);
        await undo();expect(doc.getText()).toBe(source);
      });
  });

  it("#2916 registered shared parameter tuple occupied no-op and saved reopen",async()=>{
    const dir=realpathSync(await mkdtemp(join(tmpdir(),"nui-parameter-draft-reopen-")));
    const source=parameterTupleFixture("module","pathDistance").replace("path:<?>,point1:<?>,point2:<?>","path:Rail,point1:Rail#start,point2:<?>");
    const old="Rail#start",at=source.indexOf("point1:"+old,source.indexOf("point Reader"))+"point1:".length;
    let original:TestDocument|undefined;
    try{
      await setupNative(source,at+1,"",async({doc,runAndWaitForPickStart,patches,emit,pickListenerCount,waitForPickRetirement,acknowledge,currentDraftAt})=>{
        original=doc;let last:number|undefined;
        for(const replacement of [old,"B"]){
          const idle=pickListenerCount();
          const req=await runAndWaitForPickStart().then(latest=>{
            if(latest?.graphSnapshot?.result.status!=="started"||latest.requestId===last)throw Error("missing occupied parameter tuple");return latest;});
          last=req.requestId;expect(req.targetProof).toMatchObject({range:{from:at,to:at+old.length},oldText:old});
          const started=req.graphSnapshot!.result;if(started.status!=="started")throw Error("parameter reselect rejected");
          const selected=started.candidateReferences.find(ref=>sourceReferenceText(ref,true)===replacement);expect(selected).toBeDefined();
          await emit(started);const retired=waitForPickRetirement(idle);
          await emit({...started,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
          if(replacement===old){expect(patches).toEqual([]);expect(doc.getText()).toBe(source);await acknowledge();}
        }
        const saved=source.slice(0,at)+"B"+source.slice(at+old.length),hole=saved.indexOf("<?>");
        expect(patches).toEqual([{from:at,to:at+old.length,text:"B"}]);expect(doc.getText()).toBe(saved);
        const partial=await currentDraftAt(hole+1);expect(partial.compiled.document).toBeNull();
        expect(partial.compiled.unassignedReferenceDraft?.parameterMeasurementSource).toBeDefined();
        await writeFile(join(dir,"root.nui"),saved);
      },dir);
      const saved=await readFile(join(dir,"root.nui"),"utf8"),hole=saved.indexOf("<?>");
      await setupNative(saved,hole,"<?>",async({doc,runAndWaitForPickStart,patches,emit,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo})=>{
        expect(doc).not.toBe(original);expect(doc.uri.toString()).toBe(original?.uri.toString());
        const idle=pickListenerCount();
        const req=await runAndWaitForPickStart().then(latest=>{
          if(latest?.graphSnapshot?.result.status!=="started")throw Error("no resumed tuple");return latest;});
        const started=req.graphSnapshot!.result;if(started.status!=="started")throw Error("resumed tuple rejected");
        const selected=started.candidateReferences.find(ref=>sourceReferenceText(ref,true)==="Rail#end");expect(selected).toBeDefined();
        await emit(started);const retired=waitForPickRetirement(idle);
        await emit({...started,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
        const final=saved.replace("<?>","Rail#end");
        expect(patches).toEqual([{from:hole,to:hole+3,text:"Rail#end"}]);expect(doc.getText()).toBe(final);
        const compiled=await currentCompleted(final);
        const result=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
        expect(result.errors).toEqual([]);expect([...result.computedGeometry.values()].filter(g=>g.name==="Reader"))
          .toMatchObject([{kind:"point",x:8,y:1},{kind:"point",x:8,y:1}]);
        await undo();expect(doc.getText()).toBe(saved);
      },dir);
    }finally{await rm(dir,{recursive:true,force:true});}
  });

  const proveMigratedParameterAdmission=async(input:Parameters<Parameters<typeof setupNative>[3]>[0],
    source:string,replacements:readonly string[],receiverName:string,expectFormalBlocked:boolean,
    verify:(actual:ReturnType<typeof evaluationPayloadToResult>)=>void)=>{
    const {doc,editor,host,currentDraftAt,runAndWaitForPickStart,patches,emit,pickListenerCount,waitForPickRetirement,acknowledge,currentCompleted,rust,undo}=input;
    let expected=source,last:number|undefined;const edits:typeof patches=[];
    let retained:Map<string,import("../../src/types/geometry").ComputedGeometry>|undefined;
    for(const replacement of replacements){
      const at=expected.indexOf("<?>"),anchor=doc.positionAt(at),active=doc.positionAt(at+3);
      Object.assign(editor.selection,{anchor,active,start:anchor,end:active,isEmpty:false});editor.selections=[editor.selection];await acknowledge();
      const snapshot=await currentDraftAt(at+1),draft=snapshot.compiled.unassignedReferenceDraft!;
      expect(snapshot.compiled.document).toBeNull();expect(draft.parameterMeasurementSource).toBeDefined();
      if(!isLastGoodDslDocument(draft.compiled))throw Error("missing private numeric draft");
      expect(draft.compiled.document.elements.some(element=>element.name===receiverName||element.name==="After")).toBe(false);
      const diagnostic=host.diagnosticsStateFor(doc as unknown as vscode.TextDocument);
      if(diagnostic.status!=="current"||diagnostic.owner!=="multi-document")throw Error("missing exact authoring graph");
      const formal=diagnostic.snapshot.formalOutput?.compiled??compileDslDocument(expected,{
        sourcePurpose:"formal-output",stagedRootScalarReferenceRoles:true,moduleRuntimeContext:snapshot.compiled.moduleRuntimeContext,
        sourceRevision:snapshot.sourceRevision,assignedStatementIds:snapshot.compiled.statementMap?.statementIdByStatementIndex});
      expect(formal.unassignedReferenceDraft).toBeUndefined();
      if(expectFormalBlocked)expect(formal.document).toBeNull();
      else if(isLastGoodDslDocument(formal))
        expect(formal.document.elements.some(element=>element.name===receiverName||element.name==="After")).toBe(false);
      const before=evaluationPayloadToResult(await rust.evaluate(draft.compiled.document.elements,buildEvaluationOptions({
        compiledDocument:draft.compiled,evaluationLimitIndex:undefined})));
      expect(before.errors).toEqual([]);
      if(retained)expect(before.computedGeometry).toEqual(retained);else retained=new Map(before.computedGeometry);
      const idle=pickListenerCount();
      const req=await runAndWaitForPickStart().then(latest=>{
        if(latest?.graphSnapshot?.result.status!=="started"||latest.requestId===last)throw Error("missing migrated parameter tuple");return latest;});
      last=req.requestId;expect(req.targetProof).toMatchObject({range:{from:at,to:at+3},oldText:"<?>"});
      const started=req.graphSnapshot!.result;if(started.status!=="started")throw Error("migrated tuple rejected");
      const selected=started.candidateReferences.find(ref=>sourceReferenceText(ref,true)===replacement);expect(selected).toBeDefined();
      await emit(started);const retired=waitForPickRetirement(idle);
      await emit({...started,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
      expected=expected.slice(0,at)+replacement+expected.slice(at+3);edits.push({from:at,to:at+3,text:replacement});
      expect(patches).toEqual(edits);expect(doc.getText()).toBe(expected);
    }
    const complete=await currentCompleted(expected);
    const actual=evaluationPayloadToResult(await rust.evaluate(complete.document.elements,buildEvaluationOptions({compiledDocument:complete,evaluationLimitIndex:undefined})));
    expect(actual.errors).toEqual([]);
    for(const [id,geometry] of retained??[])expect(actual.computedGeometry.get(id)).toEqual(geometry);
    verify(actual);
    for(let i=0;i<replacements.length;i++)await undo();expect(doc.getText()).toBe(source);
  };

  const bezierAngleAuditSource = (side: "start"|"end", raw:string, typed = false, deep = false, saved = true) => [
    "nui 1",...(saved?['import "./lib.nui" as lib']:[]),"point RootKeep = coordinate(x: -25,y:4)","module Shape(X: number) {",
    "namespace Sibling {","point B = coordinate(x:X+200,y:400)","}",
    "namespace Body {", ...(deep?["namespace Nested {"]:[]), "point Begin = coordinate(x:X,y:0)", "point End = coordinate(x:X+100,y:0)",
    "point A = coordinate(x:X+10,y:10)", "point B = coordinate(x:X+40,y:50)",
    "point C = coordinate(x:X+10,y:70)", "line Wrong = segment(start:A,end:B)",
    ...(typed ? [`const Theta: number = ${raw}`] : []),
    `curve Bay = bezier(start:Begin,end:End,startAngle:${side==="start"?(typed?"Theta":raw):"0"},endAngle:${side==="end"?(typed?"Theta":raw):"0"},startLength:5,endLength:6)`,
    "point After = from(source:Bay#end)","point Keep = coordinate(x:X+70,y:12)",
    ...(deep?["const Measure: number = Bay#length","point Reader = coordinate(x: Measure,y:77)","}"]:[]),
    "}", "}", "example {", "instance Live = Shape(X:8)", ...(saved?["instance Saved = lib::Mark()"]:[]), "}", ""
  ].join("\n");
  it.each((["start","end"] as const).flatMap(side=>[0,10].map(add=>({side,add}))))("#2916 registered parameter partial occupied Bézier $side add=$add",async({side,add})=>{
    const source=bezierAngleAuditSource(side,"angle(A, <?>)"+(add?" + "+add:""),false,true,true);
    const at=source.indexOf("angle(A, <?>)")+"angle(".length;
    await setupNative(source,at,"A",async({doc,editor,runAndWaitForPickStart,patches,emit,pickListenerCount,waitForPickRetirement,currentDraftAt,currentCompleted,acknowledge,rust,undo})=>{
      let previous:number|undefined;
      const choose=async(from:number,old:string,spelling:string)=>{
        const anchor=doc.positionAt(from),active=doc.positionAt(from+old.length);
        Object.assign(editor.selection,{anchor,active,start:anchor,end:active,isEmpty:false});editor.selections=[editor.selection];await acknowledge();
        const idle=pickListenerCount();
        const request=await runAndWaitForPickStart().then(r=>{
          if(!r?.graphSnapshot||r.requestId===previous)throw Error("missing current typed parameter draft");return r;});
        previous=request.requestId;
        expect(request.targetProof).toMatchObject({range:{from,to:from+old.length},oldText:old});
        const started=request.graphSnapshot!.result;if(started.status!=="started")throw Error("parameter rejected");
        const selected=started.candidateReferences.find(ref=>sourceReferenceText(ref,true)===spelling);expect(selected).toBeDefined();
        await emit(started);const retired=waitForPickRetirement(idle);
        await emit({...started,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
      };
      await choose(at,"A","A");expect(patches).toEqual([]);expect(doc.getText()).toBe(source);
      await choose(at,"A","C");
      const partial=source.slice(0,at)+"C"+source.slice(at+1);expect(doc.getText()).toBe(partial);
      const hole=partial.indexOf("<?>");expect((await currentDraftAt(hole+1)).compiled.document).toBeNull();
      await choose(hole,"<?>","B");
      const final=partial.slice(0,hole)+"B"+partial.slice(hole+3);
      expect(patches).toEqual([{from:at,to:at+1,text:"C"},{from:hole,to:hole+3,text:"B"}]);expect(doc.getText()).toBe(final);
      const complete=await currentCompleted(final);
      const result=evaluationPayloadToResult(await rust.evaluate(complete.document.elements,buildEvaluationOptions({compiledDocument:complete,evaluationLimitIndex:undefined})));
      const curve=[...result.computedGeometry.values()].find(g=>g.name==="Bay");
      expect(result.errors).toEqual([]);expect(curve?.kind).toBe("bezierCurve");
      if(curve?.kind==="bezierCurve")expect(curve[side==="start"?"startHandleAngleDeg":"endHandleAngleDeg"]).toBeCloseTo(360+Math.atan2(-20,30)*180/Math.PI+add,10);
      await undo();await undo();expect(doc.getText()).toBe(source);
    });
  });

  it.each((["bezier","coordinate-distance","coordinate-path"] as const).flatMap(kind=>
    (["valid","forged-final","forged-capture","forged-both","forged-other-field","dependent-field","forged-dependent-field","missing-publication","stale","cancel","wrong-kind",...(kind==="coordinate-path"?["offpath"]:kind==="bezier"?["dependent-receiver-field","forged-dependent-receiver-field"]:[])]).map(mode=>({kind,mode}))))("#2916 registered occupied nested parameter $kind $mode",async({kind,mode})=>{
    let source:string,old:string,replacement:string,at:number;
    if(kind==="bezier"){
      source=bezierAngleAuditSource("start","angle(A, B)+15",false,true,true);
      if(mode.includes("dependent-field"))source=source.replace("endAngle:0","endAngle:A#x-8");
      if(mode.includes("dependent-receiver-field"))source=source.replace("endAngle:0","endAngle:.startAngle");
      old="A";replacement="C";at=source.indexOf("angle(A, B)")+"angle(".length;
    }else{
      source=documentMeasurementFixture("file","distance",0,true,false).replace("const Measure:number=distance(<?>,<?>)","const Measure:number=distance(A,C)")
        .replace("point Reader=coordinate(x:Twice,y:1)",kind==="coordinate-distance"?"point Reader=coordinate(x:distance(A,C)+3,y:1)":
          "point Reader=coordinate(x:1,y:pathDistance(path:Rail,point1:A,point2:C)+3)");
      if(mode.includes("dependent-field"))source=kind==="coordinate-distance"?
        source.replace("coordinate(x:distance(A,C)+3,y:1)","coordinate(x:distance(A,C)+3,y:A#x+1)"):
        source.replace("coordinate(x:1,y:pathDistance","coordinate(x:A#y+1,y:pathDistance");
      old=kind==="coordinate-distance"?"A":"C";replacement="B";
      at=source.indexOf(kind==="coordinate-distance"?"distance(A,C)":"point2:C",source.indexOf("point Reader"))+
        (kind==="coordinate-distance"?"distance(".length:"point2:".length);
    }
    await setupNative(source,at,old,async({doc,runAndWaitForPickStart,patches,emit,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo,savedPath})=>{
      const idle=pickListenerCount();
      const request=await runAndWaitForPickStart().then(r=>{
        if(!r?.graphSnapshot)throw Error("missing occupied parameter graph");return r;});
      expect(request.targetProof).toMatchObject({range:{from:at,to:at+old.length},oldText:old});
      const started=request.graphSnapshot!.result;if(started.status!=="started")throw Error("parameter rejected");
      const selected=started.candidateReferences.find(ref=>sourceReferenceText(ref,true)===replacement);expect(selected).toBeDefined();
      await emit(started);const retired=waitForPickRetirement(idle);
      let intervened=false;
      const saved=await readFile(savedPath,"utf8");
      const ownerName=kind==="bezier"?"Bay":"Reader";
      if(mode.startsWith("forged")||mode==="missing-publication"||mode==="stale")mocks.evaluateRust=async input=>{
        const result=await rust.evaluateInput(input);
        const owner=result.computedGeometry.find(g=>g.name===ownerName);
        if(owner&&!intervened){
          intervened=true;
          expect(result.effectiveEnabledElementIds).toContain(owner.elementId);
          expect(result.evaluatedElementIds).toContain(owner.elementId);
          const capture=result.preMutationGeometry?.find(g=>g.elementId===owner.elementId);
          expect(capture).toBeDefined();
          if(mode==="stale"){await writeFile(savedPath,saved+"\n");return result;}
          if(mode==="missing-publication")return {...result,
            computedGeometry:result.computedGeometry.filter(g=>g.elementId!==owner.elementId),
            preMutationGeometry:result.preMutationGeometry?.filter(g=>g.elementId!==owner.elementId)};
          const change=(g:typeof owner)=>g.elementId!==owner.elementId?g:g.kind==="bezierCurve"?
            {...g,...((mode==="forged-other-field"||mode==="forged-dependent-field"||mode==="forged-dependent-receiver-field")?{endHandleAngleDeg:g.endHandleAngleDeg+1}:{startHandleAngleDeg:g.startHandleAngleDeg+1})}:g.kind==="point"?
            {...g,...((kind==="coordinate-distance")===(mode!=="forged-other-field"&&mode!=="forged-dependent-field")?{x:g.x+1}:{y:g.y+1})}:g;
          return {...result,
            computedGeometry:mode==="forged-capture"?result.computedGeometry:result.computedGeometry.map(change),
            preMutationGeometry:mode==="forged-final"?result.preMutationGeometry:result.preMutationGeometry?.map(change)};
        }
        return result;
      };
      try{
        if(mode==="offpath")expect(started.candidateReferences.some(ref=>ref.base==="Outside")).toBe(false);
        if(mode==="cancel")await emit({...started,status:"canceled"});
        else await emit({...started,status:"confirmed",resultKind:"geometry",references:[
          mode==="offpath"?{base:"Outside"}:mode==="wrong-kind"?{base:kind==="bezier"?"Wrong":"Rail"}:selected!]});
        await retired;
        if(mode!=="valid"&&mode!=="dependent-field"&&mode!=="dependent-receiver-field"){
          if(mode.startsWith("forged")||mode==="missing-publication"||mode==="stale")expect(intervened).toBe(true);
          expect(patches).toEqual([]);expect(doc.getText()).toBe(source);return;
        }
      }finally{if(mode==="stale")await writeFile(savedPath,saved);}

      const final=source.slice(0,at)+replacement+source.slice(at+old.length);
      expect(patches).toEqual([{from:at,to:at+old.length,text:replacement}]);expect(doc.getText()).toBe(final);
      const complete=await currentCompleted(final);
      const result=evaluationPayloadToResult(await rust.evaluate(complete.document.elements,buildEvaluationOptions({compiledDocument:complete,evaluationLimitIndex:undefined})));
      expect(result.errors).toEqual([]);
      const owner=[...result.computedGeometry.values()].find(g=>g.name===(kind==="bezier"?"Bay":"Reader"));
      if(kind==="bezier"){expect(owner?.kind).toBe("bezierCurve");if(owner?.kind==="bezierCurve"){
        expect(owner.startHandleAngleDeg).toBeCloseTo(375+Math.atan2(-20,30)*180/Math.PI,10);
        if(mode==="dependent-receiver-field")expect(owner.endHandleAngleDeg).toBeCloseTo(owner.startHandleAngleDeg,10);
        else expect(owner.endHandleAngleDeg).toBe(mode==="dependent-field"?10:0);
      }}
      else expect(owner).toMatchObject(kind==="coordinate-distance"?{kind:"point",x:8,y:1}:{kind:"point",x:1,y:15});
      await undo();expect(doc.getText()).toBe(source);
    });
  });

  it.each((["x","y","start","end"] as const).flatMap(field=>
    ["valid","forged-final","forged-capture","forged-both",...(field==="start"||field==="end"?["forged-length","forged-anchor","dependent-length","intermediate","forged-intermediate"]:[])].map(mode=>({field,mode})) ))("#2916 registered draft receiver construction $field $mode",async({field,mode})=>{
      const bezier=field==="start"||field==="end";
      const source=bezier?bezierAngleAuditSource(field,"angle(<?>, <?>)+15",false,true,true)
        .replace("endLength:6",mode==="dependent-length"?"endLength:.startLength":
          mode.includes("intermediate")?"endLength:6,intermediates:[knot(point:C,angle:30,incoming:4,outgoing:5)]":"endLength:6"):
        ["nui 1","point A=coordinate(x:0,y:0)","point B=coordinate(x:12,y:0)","namespace G {",
          `point Reader=coordinate(x:${field==="x"?"angle(<?>,<?>)+15":"3"},y:${field==="y"?"angle(<?>,<?>)+15":"3"})`,
          "point After=offset(from:Reader,dx:2,dy:3)","}"].join("\n");
      await setupNative(source,source.indexOf("<?>"),"<?>",async({doc,editor,runAndWaitForPickStart,patches,emit,
        pickListenerCount,waitForPickRetirement,acknowledge,currentCompleted,rust,undo})=>{
        let expected=source,previous:number|undefined;
        const choose=async(step:number,replacement:string)=>{
          const offset=doc.getText().indexOf("<?>"),anchor=doc.positionAt(offset),active=doc.positionAt(offset+3);
          Object.assign(editor.selection,{anchor,active,start:anchor,end:active,isEmpty:false});editor.selections=[editor.selection];
          await acknowledge();const idle=pickListenerCount();
          const request=await runAndWaitForPickStart().then(latest=>{
            if(latest?.graphSnapshot?.result.status!=="started"||latest.requestId===previous)throw Error("missing exact parameter draft");return latest;});
          previous=request.requestId;expect(request.targetProof).toMatchObject({range:{from:offset,to:offset+3},oldText:"<?>"});
          const started=request.graphSnapshot!.result;if(started.status!=="started")throw Error("parameter draft rejected");
          const candidate=started.candidateReferences.find(ref=>sourceReferenceText(ref,true)===replacement);expect(candidate).toBeDefined();
          await emit(started);const retired=waitForPickRetirement(idle);
          let tampered=false;
          if(step===1&&mode.startsWith("forged"))mocks.evaluateRust=async input=>{
            const actual=await rust.evaluateInput(input);
            const owner=actual.computedGeometry.find(g=>g.name===(bezier?"Bay":"Reader"));
            if(owner&&!tampered){
              tampered=true;expect(actual.evaluatedElementIds).toContain(owner.elementId);
              expect(actual.preMutationGeometry?.find(g=>g.elementId===owner.elementId)).toEqual(owner);
              const rewrite=(row:typeof owner):typeof owner=>{
                if(row.elementId!==owner.elementId)return row;
                if(row.kind==="point"){
                  expect(row[field==="x"?"y":"x"]).toBe(3);
                  return {...row,...(field==="x"?{y:4}:{x:4})};
                }
                if(row.kind==="bezierCurve"){
                  if(mode==="forged-anchor")return {...row,segments:row.segments.map((segment,i)=>i===0?
                    {...segment,start:{...segment.start,x:segment.start.x+1}}:segment)};
                  if(mode==="forged-length")return {...row,endHandleLength:row.endHandleLength+1};
                  if(mode==="forged-intermediate"){
                    expect(row.segments).toHaveLength(2);
                    return {...row,segments:row.segments.map((segment,i)=>i===1?
                      {...segment,control1:{...segment.control1,x:segment.control1.x+1}}:segment)};
                  }
                  const other=field==="start"?"endHandleAngleDeg":"startHandleAngleDeg";
                  expect(row[other]).toBe(0);return {...row,[other]:1};
                }
                throw Error("unexpected receipt geometry");
              };
              return {...actual,computedGeometry:mode==="forged-capture"?actual.computedGeometry:actual.computedGeometry.map(rewrite),
                preMutationGeometry:mode==="forged-final"?actual.preMutationGeometry:actual.preMutationGeometry?.map(rewrite)};
            }
            return actual;
          };
          await emit({...started,status:"confirmed",resultKind:"geometry",references:[candidate!]});await retired;
          if(step===1&&mode.startsWith("forged")){
            expect(tampered).toBe(true);expect(patches).toHaveLength(1);expect(doc.getText()).toBe(expected);return;
          }
          expected=expected.slice(0,offset)+replacement+expected.slice(offset+3);
          expect(patches).toHaveLength(step+1);expect(patches[step]).toEqual({from:offset,to:offset+3,text:replacement});
          expect(doc.getText()).toBe(expected);
        };
        await choose(0,"A");await choose(1,"B");
        if(!mode.startsWith("forged")){
          const complete=await currentCompleted(expected);
          const result=evaluationPayloadToResult(await rust.evaluate(complete.document.elements,buildEvaluationOptions({compiledDocument:complete,evaluationLimitIndex:undefined})));
          expect(result.errors).toEqual([]);
          const owner=[...result.computedGeometry.values()].find(g=>g.name===(bezier?"Bay":"Reader"));
          if(bezier){
            expect(owner?.kind).toBe("bezierCurve");
            if(owner?.kind==="bezierCurve"){
              expect(owner[field==="start"?"startHandleAngleDeg":"endHandleAngleDeg"]).toBeCloseTo(Math.atan2(40,30)*180/Math.PI+15,10);
              expect(owner[field==="start"?"endHandleAngleDeg":"startHandleAngleDeg"]).toBe(0);
              expect(owner.startHandleLength).toBe(5);expect(owner.endHandleLength).toBe(mode==="dependent-length"?5:6);
              if(mode==="intermediate"){
                expect(owner.segments).toHaveLength(2);expect(owner.intermediatePointIds).toHaveLength(1);
                expect(owner.segments[1]!.control1.x).toBeCloseTo(18+5*Math.cos(Math.PI/6),10);
              }
            }
          }else expect(owner).toMatchObject(field==="x"?{kind:"point",x:15,y:3}:{kind:"point",x:3,y:15});
          await undo();
        }
        await undo();expect(doc.getText()).toBe(source);
      });
    });

  it.each((["file","example"] as const).flatMap(owner=>[false,true].map(forge=>({owner,forge}))))(
    "#2916 registered drawless receiver anchor $owner forge=$forge",async({owner,forge})=>{
      const source=documentMeasurementFixture(owner,"angle",0,true,false)
        .replace("const Measure:number=angle(<?>,<?>)","const Measure:number=angle(A,C)")
        .replace("point Reader=coordinate(x:Twice,y:1)",[
          "const Anchor:point=from(source:A)",
          "curve Reader=bezier(start:Anchor,end:B,startAngle:angle(A,C)+15,startLength:5,endAngle:0,endLength:6)"
        ].join("\n"));
      const at=source.indexOf("angle(A,C)",source.indexOf("curve Reader"))+"angle(".length;
      await setupNative(source,at,"A",async({doc,runAndWaitForPickStart,patches,emit,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo})=>{
        const compiled=await currentCompleted(source);
        const before=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
        expect(before.errors).toEqual([]);
        const prior=[...before.computedGeometry.values()].find(g=>g.name==="Reader");
        if(prior?.kind!=="bezierCurve")throw Error("missing actual drawless receiver");
        expect(prior.segments[0]?.start).toMatchObject({x:0,y:0});
        expect([...before.computedGeometry.values()].some(g=>g.name==="Anchor")).toBe(false);
        const idle=pickListenerCount();
        const request=await runAndWaitForPickStart().then(latest=>{
          if(latest?.graphSnapshot?.result.status!=="started")throw Error("missing drawless receiver Pick");return latest;});
        expect(request.targetProof).toMatchObject({range:{from:at,to:at+1},oldText:"A"});
        const started=request.graphSnapshot!.result;if(started.status!=="started")throw Error("drawless receiver rejected");
        const selected=started.candidateReferences.find(ref=>sourceReferenceText(ref,true)==="B");expect(selected).toBeDefined();
        await emit(started);const retired=waitForPickRetirement(idle);
        let editedNative=false;
        if(forge)mocks.evaluateRust=async input=>{
          const actual=await rust.evaluateInput(input);
          const target=actual.computedGeometry.find(g=>g.name==="Reader");
          if(target?.kind==="bezierCurve"&&!editedNative&&Math.abs(target.startHandleAngleDeg-105)<1e-10){
            editedNative=true;
            const rewrite=(g:typeof target):typeof target=>g.elementId===target.elementId&&g.kind==="bezierCurve"?
              {...g,segments:g.segments.map((segment,i)=>i===0?{...segment,start:{...segment.start,x:1}}:segment)}:g;
            return {...actual,computedGeometry:actual.computedGeometry.map(g=>g.kind==="bezierCurve"?rewrite(g):g),
              preMutationGeometry:actual.preMutationGeometry?.map(g=>g.kind==="bezierCurve"?rewrite(g):g)};
          }return actual;
        };
        await emit({...started,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
        if(forge){expect(editedNative).toBe(true);expect(patches).toEqual([]);expect(doc.getText()).toBe(source);return;}
        const final=source.slice(0,at)+"B"+source.slice(at+1);
        expect(patches).toEqual([{from:at,to:at+1,text:"B"}]);expect(doc.getText()).toBe(final);
        const completed=await currentCompleted(final);
        const after=evaluationPayloadToResult(await rust.evaluate(completed.document.elements,buildEvaluationOptions({compiledDocument:completed,evaluationLimitIndex:undefined})));
        expect(after.errors).toEqual([]);
        const receiver=[...after.computedGeometry.values()].find(g=>g.name==="Reader");
        expect(receiver?.kind).toBe("bezierCurve");
        if(receiver?.kind==="bezierCurve"){
          expect(receiver.startHandleAngleDeg).toBe(105);expect(receiver.segments[0]?.start).toEqual(prior.segments[0]?.start);
        }
        await undo();expect(doc.getText()).toBe(source);
      });
    });

  it("#2916 registered occupied numeric parameter refuses unproved transformed receiver",async()=>{
    const source=bezierAngleAuditSource("start","angle(A, B)+15",false,true,true)
      .replace("point After = from(source:Bay#end)","move Bay(from:A,to:B)\npoint After = from(source:Bay#end)");
    const at=source.indexOf("angle(A, B)")+"angle(".length;
    await setupNative(source,at,"A",async({doc,run,replies,patches,currentCompleted,rust,host})=>{
      const completed=await currentCompleted(source);
      const actual=evaluationPayloadToResult(await rust.evaluate(completed.document.elements,buildEvaluationOptions({compiledDocument:completed,evaluationLimitIndex:undefined})));
      expect(actual.errors).toEqual([]);
      const bay=[...actual.computedGeometry.values()].find(g=>g.name==="Bay");
      expect(bay?.kind).toBe("bezierCurve");
      const prior=bay&&actual.preMutationGeometry?.get(bay.elementId);
      if(bay?.kind!=="bezierCurve"||prior?.kind!=="bezierCurve")throw Error("missing actual receiver transformation");
      expect(prior.segments[0]!.start.x).toBe(8);
      expect(bay.segments[0]!.start.x).toBe(38);
      expect(await host.verifyWholeMeasurementReferencePickCompletion(doc as unknown as vscode.TextDocument,
        {range:{from:at,to:at+1},replacement:"C"},async prepared=>
          evaluationPayloadToResult(await rust.evaluateInput(prepared.input)))).toBe(false);
      await run();
      expect(replies().every(message=>message.type!=="referencePickStartRequest"||message.graphSnapshot?.result.status!=="started")).toBe(true);
      expect(patches).toEqual([]);expect(doc.getText()).toBe(source);
    });
  });

  const bezierAuditCases = (["start","end"] as const).flatMap(side =>
    ([["angle(<?>, B)",0],["angle(A, <?>)",0],["angle(<?>, <?>)",0],["angle(<?>, <?>)",1]] as const)
    .flatMap(([expr,caret])=>[true,false].map(saved=>({side,expr,caret,saved}))));
  it.each(bezierAuditCases)("#2823 registered curve $side $expr caret$caret saved=$saved",async ({side,expr,caret,saved})=>{
    const source = bezierAngleAuditSource(side,expr,false,false,saved);
    const marker = [...source.matchAll(/<\?>/g)][caret]!.index;
    await setupNative(source,marker,"<?>",async({doc,host,proof,runAndWaitForPickStart,patches})=>{
      const native=doc as unknown as vscode.TextDocument;
      const auth=await host.unassignedReferencePickSemanticSnapshotFor(native,proof.to);
      expect(auth?.compiled.unassignedReferenceDraft).toBeDefined();
      {const r=await runAndWaitForPickStart().then(req=>{ if(req?.mode!=="target-bound"||req.graphSnapshot?.result.status!=="started")throw Error("not started");return req.graphSnapshot.result;}); expect(r.candidateReferences.map(ref=>sourceReferenceText(ref,true)).sort()).toEqual(["A","B","Begin","C","End","Keep","Sibling::B","Wrong#start","Wrong#end"].sort());}
      expect(patches).toEqual([]);
      expect(doc.getText()).toBe(source);
    });
  });
  it.each(["start","end"] as const)("#2823 registered typed control %s",async side=>{
    const source=bezierAngleAuditSource(side,"angle(A, <?>)",true);
    await setupNative(source,source.indexOf("<?>"),"<?>",async({doc,host,proof,runAndWaitForPickStart,patches,emit,rust,undo, currentCompleted, pickListenerCount, emitAndWaitForPickRetirement })=>{
      const terminalIdle=pickListenerCount();
      const native=doc as unknown as vscode.TextDocument;
      expect((await host.unassignedReferencePickSemanticSnapshotFor(native,proof.to))?.compiled.unassignedReferenceDraft).toBeDefined();
      const result=await runAndWaitForPickStart().then(req=>{
        const r=req?.graphSnapshot?.result;
        if(req?.mode!=="target-bound" || r?.status!=="started") throw Error("Expected exact target");
        return r;
      });
      expect(result.candidateReferences.map(r=>r.base)).toContain("B");
      await emit(result);
      await emitAndWaitForPickRetirement(terminalIdle,{...result,status:"confirmed",resultKind:"geometry",references:[{base:"B"}]});
      expect(patches).toEqual([{...proof,text:"B"}]);
      const complete=source.replace("<?>","B");
      const compiled = await currentCompleted(complete);
      const evaluated=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
      expect(evaluated.errors).toEqual([]);
      const byName=(name:string)=>[...evaluated.computedGeometry.values()].find(g=>g.name===name);
      expect(byName("Bay")).toBeDefined(); expect(byName("After")).toBeDefined();
      await undo();expect(doc.getText()).toBe(source);
    });
  });
  it.each((["start","end"] as const).flatMap(side=>[[0,1],[1,0]].flatMap(order=>[false,true].flatMap(deep=>[true,false].flatMap(saved=>[0,15].map(add=>({side,order,deep,saved,add})))))))("#2823 sequential $side $order deep=$deep saved=$saved add=$add",async({side,order,deep,saved,add})=>{
    const source=bezierAngleAuditSource(side,"angle(<?>, <?>)"+(add?" + "+add:""),false,deep,saved);
    const first=[...source.matchAll(/<\?>/g)][order[0]!]!.index;
    await setupNative(source,first,"<?>",async({doc,editor,host,runAndWaitForPickStart,replies,patches,emit,rust,undo,acknowledge, currentDraftAt, currentCompleted,pickListenerCount,waitForPickRetirement})=>{
      const native=doc as unknown as vscode.TextDocument;
      function select(from:number,to:number){
        const a=doc.positionAt(from),b=doc.positionAt(to);
        Object.assign(editor.selection,{anchor:a,active:b,start:a,end:b,isEmpty:false}); editor.selections=[editor.selection];
      }
      const draftAt=async(from:number)=>{
        const auth=await currentDraftAt(from+3);
        const draft=auth.compiled.unassignedReferenceDraft;
        if(!draft || !isLastGoodDslDocument(draft.compiled)) throw Error("expected exact draft");
        return {auth,draft,projected:draft.compiled};
      };
      const evaluate=async(compiled:LastGoodDslDocument)=>{
        const result=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
        expect(result.errors).toEqual([]);
        return result.computedGeometry;
      };
      const checkDraft=async(from:number)=>{
        const {auth,draft,projected}=await draftAt(from);
        const excluded=[...draft.excludedStatementIds].map(id=>{
          const index=auth.compiled.statementMap?.statementIndexByStatementId?.get(id);
          return index===undefined?undefined:auth.compiled.statements[index]?.name;
        }).sort();
        expect(excluded).toEqual(deep?["After","Bay","Measure","Reader"]:["After","Bay"]);
        const formal=host.diagnosticsStateFor(native);
        expect(formal.status).toBe("current");
        if(formal.status==="current"&&formal.owner==="multi-document"){
          const compiled=formal.snapshot.formalOutput?.compiled;
          expect(compiled?.unassignedReferenceDraft).toBeUndefined();
          if(compiled&&isLastGoodDslDocument(compiled)){
            const output=await evaluate(compiled);
            expect([...output.values()].map(x=>x.name)).not.toContain("Bay");
            expect([...output.values()].map(x=>x.name)).not.toContain("After");
            expect([...output.values()].find(x=>x.name==="RootKeep")).toMatchObject({x:-25,y:4});
          }
        }
        const owner=[...(auth.compiled.graphUnassignedReferenceTargets??[])].flatMap(([index,slots])=>slots.map(slot=>({
          id:auth.compiled.statementMap?.statementIdByStatementIndex?.get(index), range:slot.range,label:slot.label,ordinal:slot.structuredSlot?.index,example:slot.exampleInstanceIds
        })));
        return {owner,geometry:[...await evaluate(projected)],ids:auth.compiled.statementMap?.statementIdByStatementIndex};
      };
      const initial=await checkDraft(first);
      expect(initial.owner).toHaveLength(2);
      let prev:number|undefined;
      let expectedSource=source;
      for(const [step,ordinal] of order.entries()){
        const from=[...doc.getText().matchAll(/<\?>/g)][step===0?ordinal:0]!.index;
        const current=await checkDraft(from);
        expect(current.geometry).toEqual(initial.geometry);
        const match=current.owner.find(slot=>slot.range.from===from);
        expect(match).toMatchObject({id:initial.owner[ordinal]!.id,label:side+"Angle",ordinal,range:{from,to:from+3},example:initial.owner[ordinal]!.example});
        select(from,from+3);
        await acknowledge();
        const count=replies().length,idle=pickListenerCount();
        const session=await runAndWaitForPickStart().then(publication=>{
          const req=replies().slice(count).findLast(msg=>msg.type==="referencePickStartRequest"); expect(req).toBe(publication);
          const r=req?.graphSnapshot?.result;
          if(req?.mode!=="target-bound"||r?.status!=="started"||r.requestId===prev)throw Error("not started");
          expect(req.targetProof).toMatchObject({range:{from,to:from+3},oldText:"<?>",expectedGeometryInterface:"point"});
          return r;
        });
        prev=session.requestId;
        expect(session.candidateReferences.map(ref=>sourceReferenceText(ref,true)).sort()).toEqual(["Begin","End","A","B","C","Keep","Sibling::B","Wrong#start","Wrong#end"].sort());
        const selected=ordinal===0?"A":"B";
        const retired=waitForPickRetirement(idle);
        await emit(session);
        await emit({...session,status:"confirmed",resultKind:"geometry",references:[{base:selected}]});
        // A patch and its new semantic graph may be published before the
        // old command has disposed its result listener. A second invocation
        // during that window toggles the old Pick instead of opening a new
        // one. Wait for the actual command retirement, not a timer or a
        // longer start timeout; all original edit and geometry oracles stay.
        await retired;
        expectedSource=expectedSource.slice(0,from)+selected+expectedSource.slice(from+3);
        expect(patches).toHaveLength(step+1);
        expect(patches[step]).toEqual({from,to:from+3,text:selected});
        expect(doc.getText()).toBe(expectedSource);
        if(step===0){
          const second=doc.getText().indexOf("<?>");
          const partial=await checkDraft(second);
          expect(partial.owner).toEqual([{...initial.owner[1-ordinal]!,range:{from:second,to:second+3}}]);
          expect(partial.geometry).toEqual(initial.geometry);
        }
      }
      const final = await currentCompleted(expectedSource);
      const after=[...await evaluate(final)];
      expect(after.filter(([,g])=>!["Bay","After","Reader"].includes(g.name))).toEqual(initial.geometry);
      const bay=after.find(([,g])=>g.name==="Bay"),dep=after.find(([,g])=>g.name==="After");
      expect(bay).toBeDefined();expect(dep?.[1]).toMatchObject({kind:"point",x:108,y:0});
      const curve=bay?.[1];
      expect(curve?.kind).toBe("bezierCurve");
      if(curve?.kind!=="bezierCurve")throw Error("missing curve");
      const expected=Math.atan2(40,30)*180/Math.PI+add;
      expect(side==="start"?curve.startHandleAngleDeg:curve.endHandleAngleDeg).toBeCloseTo(expected,10);
      if(side==="start"){expect(curve.segments[0]?.control1.x).toBeCloseTo(8+5*Math.cos(expected*Math.PI/180),10);expect(curve.segments[0]?.control1.y).toBeCloseTo(5*Math.sin(expected*Math.PI/180),10);}
      else {expect(curve.segments[0]?.control2.x).toBeCloseTo(108-6*Math.cos(expected*Math.PI/180),10);expect(curve.segments[0]?.control2.y).toBeCloseTo(-6*Math.sin(expected*Math.PI/180),10);}
      if(deep)expect(after.find(([,g])=>g.name==="Reader")?.[1]).toMatchObject({kind:"point",x:curve.length,y:77});
      await undo();expect(doc.getText().match(/<\?>/g)).toHaveLength(1);
      const undoDraft=await checkDraft(doc.getText().indexOf("<?>"));
      expect(undoDraft.geometry).toEqual(initial.geometry);
      await undo();expect(doc.getText()).toBe(source);
    });
  });
  it.each(([
    ["wrong fixed name","angle(Missing, <?>)"],
    ["wrong fixed line","angle(Wrong, <?>)"],
    ["sibling fixed point","angle(Sibling::B, <?>)"],
    ["fixed endpoint","angle(Wrong#end, <?>)"],
    ["sibling candidate","angle(A, <?>)"],
    ["endpoint candidate","angle(A, <?>)"],
    ["dynamic expression","if (X > 0) { angle(A, <?>) } else { 0 }"],
    ["duplicate call","angle(A, <?>)"],
    ["formal call","angle(A, <?>)"],
    ["group depth three","angle(A, <?>)"],
    ["module root","angle(A, <?>)"],
    ["conditional owner","angle(A, <?>)"],
    ["both angle fields","angle(A, <?>)"],
    ["mixed geometry marker","angle(A, <?>)"],
    ["independent marker","angle(A, <?>)"],
    ["duplicate field","angle(A, <?>)"]
  ] as const).flatMap(([mode,exp]) => [true,false].map(saved=>({mode,exp,saved}))))("#2823 static parameter admission $mode saved=$saved", async ({mode,exp,saved})=>{
    let source=bezierAngleAuditSource("start",exp,false,false,saved);
    if(mode==="duplicate call")source=source.replace("instance Live = Shape(X:8)","instance Live = Shape(X:8)\ninstance Second = Shape(X:80)");
    if(mode==="formal call")source=source.replace("example {","instance Outside = Shape(X:9)\nexample {");
    if(mode==="group depth three")source=source.replace("namespace Body {","namespace Body {\nnamespace Second {\nnamespace Third {").replace("point Keep = coordinate(x:X+70,y:12)","point Keep = coordinate(x:X+70,y:12)\n}\n}");
    if(mode==="module root")source=source.replace("namespace Body {\n","").replace("point Keep = coordinate(x:X+70,y:12)\n}","point Keep = coordinate(x:X+70,y:12)");
    if(mode==="conditional owner")source=source.replace("namespace Body {","namespace Body {\nif (X > 0) {").replace("point Keep = coordinate(x:X+70,y:12)","point Keep = coordinate(x:X+70,y:12)\n}");
    if(mode==="both angle fields")source=source.replace("endAngle:0","endAngle:angle(A, <?>)");
    if(mode==="mixed geometry marker")source=source.replace("bezier(start:Begin","bezier(start:<?>");
    if(mode==="independent marker")source=source.replace("segment(start:A,end:B)","segment(start:<?>,end:B)");
    if(mode==="duplicate field")source=source.replace("endAngle:0","startAngle:0");
    await setupNative(source,source.indexOf("<?>"),"<?>",async input=>{
      const {doc,host,proof,run,replies,patches}=input;
      if(["sibling fixed point","fixed endpoint","duplicate call","formal call","group depth three","module root","sibling candidate","endpoint candidate"].includes(mode)){
        const expected=mode==="sibling fixed point"?360+Math.atan2(-330,-190)*180/Math.PI:
          mode==="fixed endpoint"?Math.atan2(20,-30)*180/Math.PI:
          mode==="sibling candidate"?Math.atan2(390,190)*180/Math.PI:mode==="endpoint candidate"?Math.atan2(40,30)*180/Math.PI:90;
        const selected=mode==="sibling candidate"?"Sibling::B":mode==="endpoint candidate"?"Wrong#end":"C";
        await proveMigratedParameterAdmission(input,source,[selected],"Bay",mode==="formal call",actual=>{
          const bays=[...actual.computedGeometry.values()].filter(g=>g.name==="Bay"),afters=[...actual.computedGeometry.values()].filter(g=>g.name==="After");
          expect(bays).toHaveLength(mode==="duplicate call"||mode==="formal call"?2:1);expect(afters).toHaveLength(bays.length);
          for(const [i,bay] of bays.entries()){
            expect(bay.kind).toBe("bezierCurve");if(bay.kind==="bezierCurve"){expect(bay.startHandleAngleDeg).toBeCloseTo(expected,10);
              expect(bay.endHandleAngleDeg).toBe(0);expect(bay.startHandleLength).toBe(5);expect(bay.endHandleLength).toBe(6);}
            const after=afters[i]!;if(after.kind==="point"&&bay.kind==="bezierCurve")expect(after).toMatchObject({x:bay.segments.at(-1)!.end.x,y:bay.segments.at(-1)!.end.y});
          }
        });return;
      }
      expect(await host.unassignedReferencePickSemanticSnapshotFor(doc as unknown as vscode.TextDocument,proof.to)).toBeNull();
      await run();
      expect(replies().some(msg=>msg.type==="referencePickStartRequest"&&msg.graphSnapshot)).toBe(false);
      expect(patches).toEqual([]);expect(doc.getText()).toBe(source);
    });
  });
  it.each((["start","end"] as const).flatMap(side=>["forged sibling","forged line","forged endpoint","cancel","stale saved","bad angle"].flatMap(mode=>[true,false].filter(saved=>saved||mode!=="stale saved").map(saved=>({side,mode,saved})))) )("#2823 negative confirmation $side $mode saved=$saved",async({side,mode,saved})=>{
    const source=bezierAngleAuditSource(side,"angle(A, <?>)",false,false,saved);
    await setupNative(source,source.indexOf("<?>"),"<?>",async({doc,host,proof,runAndWaitForPickStart,patches,emit,rust,savedPath,pickListenerCount,waitForPickRetirement})=>{
      const native=doc as unknown as vscode.TextDocument;
      const before=await host.unassignedReferencePickSemanticSnapshotFor(native,proof.to);
      expect(before?.compiled.unassignedReferenceDraft).toBeDefined();
      const idle=pickListenerCount();
      const session=await runAndWaitForPickStart().then(req=>{
        const r=req?.graphSnapshot?.result;
        if(req?.mode!=="target-bound"||r?.status!=="started")throw Error("missing registered draft");
        return r;
      });
      await emit(session);
      const done=waitForPickRetirement(idle);
      if(mode==="cancel"){
        await emit({...session,status:"canceled"});await done;
      }else{
        let reference: {base:string; pointKey?:"end"}={base:"B"};
        if(mode==="forged sibling")reference={base:"Sibling::Missing"};
        if(mode==="forged line")reference={base:"Wrong"};
        if(mode==="forged endpoint")reference={base:"Wrong",pointKey:"center"} as unknown as typeof reference;
        if(mode==="stale saved")await writeFile(savedPath,(await readFile(savedPath,"utf8"))+"// Changed\n");
        let altered=false;
        if(mode==="bad angle"){
          mocks.evaluateRust=async input=>{
            const result=await rust.evaluateInput(input);
            const receiver=input.elements.find(element=>element.name==="Bay");
            if(!receiver)return result;
            altered=true;
            return {...result,computedGeometry:result.computedGeometry.map(shape=>shape.kind==="bezierCurve"&&shape.elementId===receiver.id?{...shape,[side+"HandleAngleDeg"]:18}:shape)};
          };
        }
        await emit({...session,status:"confirmed",resultKind:"geometry",references:[reference]});
        await done;
        if(mode==="bad angle")expect(altered).toBe(true);
      }
      expect(patches).toEqual([]);expect(doc.getText()).toBe(source);
    });
  });
  it.each((["start","end"] as const).flatMap(side=>[0,1].flatMap(ordinal=>[true,false].map(saved=>({side,ordinal,saved})))) )("#2823 saved reopen $side operand$ordinal saved=$saved",async({side,ordinal,saved})=>{
    // Reopen the saved partially completed form. The fixed other operand is
    // qualified, and the caret moves to the exact remaining three characters.
    const expr=ordinal===0?"angle(<?>, Body::B)":"angle(Body::A, <?>)";
    const partial=bezierAngleAuditSource(side,expr,false,false,saved);
    const from=partial.indexOf("<?>");
    const selected=ordinal===0?"A":"B";
    const dir=realpathSync(await mkdtemp(join(tmpdir(),"audit2823reopen-")));
    const root=join(dir,"root.nui");
    try{
      await setupNative(partial,from,"<?>",async({doc,host,proof,runAndWaitForPickStart,patches,emit,rust,undo, currentCompleted, pickListenerCount, emitAndWaitForPickRetirement })=>{
        const terminalIdle=pickListenerCount();
        const native=doc as unknown as vscode.TextDocument;
        const initial=await host.unassignedReferencePickSemanticSnapshotFor(native,proof.to);
        expect(initial?.compiled.unassignedReferenceDraft).toBeDefined();
        const status=host.diagnosticsStateFor(native);
        expect(status.status).toBe("current");
        if(status.status!=="current" || status.owner!=="multi-document") throw Error("no current formal output state");
        expect(status.snapshot.formalOutput?.compiled?.unassignedReferenceDraft).toBeUndefined();
        const r=await runAndWaitForPickStart().then(req=>{
          const r=req?.graphSnapshot?.result;
          if(req?.mode!=="target-bound"||r?.status!=="started")throw Error("not target bound");return r;
        });
        await emit(r);await emitAndWaitForPickRetirement(terminalIdle,{...r,status:"confirmed",resultKind:"geometry",references:[{base:selected}]});
        expect(patches).toEqual([{...proof,text:selected}]);
        const completed=partial.replace("<?>",selected);
        await writeFile(root,completed);
        expect(await readFile(root,"utf8")).toBe(completed);
        const c = await currentCompleted(completed);
        const result=evaluationPayloadToResult(await rust.evaluate(c.document.elements,buildEvaluationOptions({compiledDocument:c,evaluationLimitIndex:undefined})));
        expect(result.errors).toEqual([]);
        const bay=[...result.computedGeometry.values()].find(x=>x.name==="Bay");
        if(bay?.kind!=="bezierCurve")throw Error("missing completed curve");
        expect(side==="start"?bay.startHandleAngleDeg:bay.endHandleAngleDeg).toBeCloseTo(Math.atan2(40,30)*180/Math.PI,10);
        await undo();expect(doc.getText()).toBe(partial);
      },dir,root);
    }finally{await rm(dir,{recursive:true,force:true});}
  });
  it.each((["start","end"] as const).flatMap(side=>[0,1].flatMap(first=>[true,false].map(saved=>({side,first,saved})))) )("#2823 actual partial save-reopen $side first$first saved=$saved",async ({side,first,saved})=>{
    const original=bezierAngleAuditSource(side,"angle(<?>, <?>)",false,false,saved);
    const firstFrom=[...original.matchAll(/<\?>/g)][first]!.index;
    const values=["A","B"];
    const dir=realpathSync(await mkdtemp(join(tmpdir(),"a2823-persist-"))),root=join(dir,"root.nui");
    const complete=bezierAngleAuditSource(side,"angle(A, B)",false,false,saved);
    const partial=original.slice(0,firstFrom)+values[first]!+original.slice(firstFrom+3);
    const pick=async({runAndWaitForPickStart,emit,patches,proof,doc, pickListenerCount, emitAndWaitForPickRetirement }:Parameters<Parameters<typeof setupNative>[3]>[0],name:string,want:string)=>{
      const terminalIdle=pickListenerCount();
      const r=await runAndWaitForPickStart().then(publication=>{
        const req=publication,r=req?.graphSnapshot?.result;
        if(req?.mode!=="target-bound"||r?.status!=="started")throw Error("not target bound");return r;
      });
      await emit(r);await emitAndWaitForPickRetirement(terminalIdle,{...r,status:"confirmed",resultKind:"geometry",references:[{base:name}]});
      expect(patches).toEqual([{...proof,text:name}]);
      expect(doc.getText()).toBe(want);
    };
    try{
      await setupNative(original,firstFrom,"<?>",async input=>{
        await pick(input,values[first]!,partial);
        const second=input.doc.getText().indexOf("<?>");
        const state=await input.currentDraftAt(second+3);
        const remaining=[...(state.compiled.graphUnassignedReferenceTargets??[])].flatMap(([,slots])=>slots);
        expect(remaining).toHaveLength(1);expect(remaining[0]).toMatchObject({label:side+"Angle",range:{from:second,to:second+3},structuredSlot:{index:1-first}});
        await writeFile(root,input.doc.getText());
      },dir,root);
      expect(await readFile(root,"utf8")).toBe(partial);
      await setupNative(await readFile(root,"utf8"),partial.indexOf("<?>"),"<?>",async input=>{
        const native=input.doc as unknown as vscode.TextDocument;
        expect((await input.host.unassignedReferencePickSemanticSnapshotFor(native,input.proof.to))?.compiled.unassignedReferenceDraft).toBeDefined();
        await pick(input,values[1-first]!,complete);
        const compiled=await input.currentCompleted(complete);
        const result=evaluationPayloadToResult(await input.rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
        expect(result.errors).toEqual([]);
        const curve=[...result.computedGeometry.values()].find(x=>x.name==="Bay");
        if(curve?.kind!=="bezierCurve")throw Error("missing curve");
        expect(side==="start"?curve.startHandleAngleDeg:curve.endHandleAngleDeg).toBeCloseTo(Math.atan2(40,30)*180/Math.PI,10);
        await input.undo();expect(input.doc.getText()).toBe(partial);
      },dir,root);
    }finally{await rm(dir,{recursive:true,force:true});}
  });
  it("#2910 registered saved Host formal output point input",async()=>{
    const lib=["nui 1","export module Back(base:point) {","point End=offset(from:base,dx:10,dy:5)","line Edge=segment(start:base,end:End)","export { print_origin:base }","}"].join("\n");
    const raw=["nui 1",'import "./lib.nui" as lib',"point P=coordinate(x:10,y:20)","point Q=coordinate(x:50,y:60)",
      "instance A=lib::Back(base:P)","namespace Outer {","namespace Inner {","instance B=lib::Back(base:Q)","}","}","group G=Outer::*",
      "point Read=offset(from:Outer::Inner::B.print_origin,dx:1,dy:2)",
      "layout L {","place A(origin:A.print_origin,at:(100,110))","place G(origin:Outer::Inner::B.print_origin,at:(130,150),angle:90)","}",
      "svg S(layout:L,layers:[default])","print Pout(layout:L,layers:[default],paper:a4,orientation:portrait,overlap:10)","example {","point Preview=coordinate(x:9,y:9)","}"].join("\n");
    await setupNative(raw,raw.indexOf("A.print_origin"),"A.print_origin",async({host,doc,rust,savedPath,patches})=>{
      const native=doc as unknown as vscode.TextDocument;
      const state=await vi.waitFor(()=>{
        const v=host.diagnosticsStateFor(native);
        if(v.status!=="current"||v.owner!=="multi-document")throw Error("no current saved graph");
        return v;
      });
      expect(state.snapshot.compiled?.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
      const formalSnapshot=state.snapshot.formalOutput;
      const formal=formalSnapshot?.compiled;
      if(!formal||!isLastGoodDslDocument(formal))throw Error("no formal output");
      expect(formal.document.elements.some(e=>e.name==="Preview"||e.name==="print_origin")).toBe(false);
      const rootPoints=formal.document.elements.filter(e=>e.name==="P"||e.name==="Q");
      expect(formal.document.layouts[0]?.placements.map(p=>p.origin)).toEqual(rootPoints.map(p=>({kind:"point",pointId:p.id})));
      const v=evaluationPayloadToResult(await rust.evaluate(formal.document.elements,buildEvaluationOptions({compiledDocument:formal,evaluationLimitIndex:undefined})));
      expect(v.errors).toEqual([]);
      expect([...v.computedGeometry.values()].find(g=>g.name==="Read")).toMatchObject({x:51,y:62});
      const {buildOutputPlan}=await import("../../src/output/outputCore");
      for(const output of [...formal.document.svgOutputs,...formal.document.printOutputs]){
        const edges=buildOutputPlan({compiledDocument:formal,evaluation:v,output}).drawables.filter(e=>e.name==="Edge");
        expect(edges).toMatchObject([{start:{x:100,y:110},end:{x:110,y:115}},{start:{x:130,y:150},end:{x:125,y:160}}]);
      }
      expect(await readFile(savedPath,"utf8")).toBe(lib);
      expect(doc.getText()).toBe(raw);expect(patches).toEqual([]);
      if(!formalSnapshot)throw Error("missing exact formal snapshot");
      expect(await host.isSavedGraphSnapshotCurrent(native,formalSnapshot)).toBe(true);
      await writeFile(savedPath,lib.replace("print_origin:base","print_origin:End"));
      expect(await host.isSavedGraphSnapshotCurrent(native,formalSnapshot)).toBe(false);
      const refreshed=await vi.waitFor(()=>{
        const current=host.diagnosticsStateFor(native);
        if(current.status!=="current"||current.owner!=="multi-document"||current.snapshot===state.snapshot)throw Error("no refreshed graph");
        return current.snapshot.formalOutput?.compiled;
      });
      if(!refreshed||!isLastGoodDslDocument(refreshed))throw Error("missing refreshed formal graph");
      const refreshedOrigins=refreshed.document.layouts[0]?.placements.map(p=>p.origin);
      expect(refreshedOrigins).not.toEqual(formal.document.layouts[0]?.placements.map(p=>p.origin));
      const result=evaluationPayloadToResult(await rust.evaluate(refreshed.document.elements,buildEvaluationOptions({compiledDocument:refreshed,evaluationLimitIndex:undefined})));
      expect([...result.computedGeometry.values()].find(g=>g.name==="Read")).toMatchObject({x:61,y:67});
      expect(doc.getText()).toBe(raw);expect(patches).toEqual([]);
    },undefined,undefined,lib);
  });

  it("#2910 registered primitive input publication exact saved graph and F12",async()=>{
    const lib=["nui 1","export module Relay(input:number) {","export {out:input}","}"].join("\n");
    const raw=["nui 1",'import "./lib.nui" as lib',"instance A=lib::Relay(input:3)","instance B=lib::Relay(input:8)",
      "const X:number=A.out","const Y:number=B.out","point Read=coordinate(x:X,y:Y)"].join("\n");
    await setupNative(raw,raw.indexOf("A.out"),"A.out",async({host,doc,rust,savedPath,patches})=>{
      const native=doc as unknown as vscode.TextDocument;
      const snapshot=await host.languageSemanticSnapshotFor(native);
      const compiled=snapshot?.compiled;
      if(!snapshot||!compiled||!isLastGoodDslDocument(compiled))throw Error("Missing exact scalar publication");
      const {queryDslEvaluationResult,moduleParameterScalarBindingIdFor}=await import("@nuinuicad/nui-language");
      for(const name of ["A","B"]){
        const use=raw.indexOf(name+".out")+2;
        const definition=await host.provideDefinition(native,doc.positionAt(use) as vscode.Position);
        expect(definition).toMatchObject({handled:true,value:[{targetUri:{fsPath:savedPath},targetSelectionRange:{start:{line:2,character:8},end:{line:2,character:11}}}]});
        const instance=compiled.moduleSemanticAnalysis!.instances.find(row=>row.name===name)!;
        const context=compiled.moduleRuntimeContext!,def=context.definitionFor(instance.callee?.definitionIdentity)!;
        const binding=moduleParameterScalarBindingIdFor(context.runtimePathForInstance([],instance),def.statementId,"0");
        const pos=doc.positionAt(use);
        expect(queryDslEvaluationResult(compiled,{line:pos.line,character:pos.character})?.moduleExport?.bindingId).toBe(binding);
      }
      const result=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
      expect(result.errors).toEqual([]);expect([...result.computedGeometry.values()].find(row=>row.name==="Read")).toMatchObject({x:3,y:8});
      const state=host.diagnosticsStateFor(native);
      if(state.status!=="current"||state.owner!=="multi-document")throw Error("Missing saved graph receipt");
      expect(await host.isSavedGraphSnapshotCurrent(native,state.snapshot)).toBe(true);
      await writeFile(savedPath,lib.replace("export {out:input}","const Value:number=input+1\nexport {out:Value}"));
      expect(await host.isSavedGraphSnapshotCurrent(native,state.snapshot)).toBe(false);
      const refreshed=await vi.waitFor(async()=>{
        const next=(await host.languageSemanticSnapshotFor(native))?.compiled;
        if(!next||next===compiled||!isLastGoodDslDocument(next))throw Error("Await exact refreshed public binding");return next;
      });
      const updated=evaluationPayloadToResult(await rust.evaluate(refreshed.document.elements,buildEvaluationOptions({compiledDocument:refreshed,evaluationLimitIndex:undefined})));
      expect([...updated.computedGeometry.values()].find(row=>row.name==="Read")).toMatchObject({x:4,y:9});
      expect(doc.getText()).toBe(raw);expect(patches).toEqual([]);
    },undefined,undefined,lib);
  },60000);

  it.each(["Pair","number[]","point[]"])("#2910 registered aggregate input publication saved graph %s",async type=>{
    const lib=["nui 1",...(type==="Pair"?["export record Pair(value:number)"]:[]),
      "export module Relay(input:"+type+", alternate:"+type+") {","export {out:input}","}"].join("\n");
    const input=type==="Pair"?["lib::Pair(value:3)","lib::Pair(value:8)"]:type==="number[]"?["[3,5]","[8,9]"]:["[P,Q]","[R,Q]"];
    const alternate=type==="Pair"?["lib::Pair(value:13)","lib::Pair(value:18)"]:type==="number[]"?["[13,14,15]","[18]"]:["[P2,Q,R]","[R2]"];
    const selector=type==="Pair"?".value":type==="number[]"?"[0]":"[0]#x";
    const raw=["nui 1",'import "./lib.nui" as lib',"point P=coordinate(x:3,y:4)","point Q=coordinate(x:5,y:6)","point R=coordinate(x:8,y:9)",
      "point P2=coordinate(x:13,y:14)","point R2=coordinate(x:18,y:19)",
      "instance A=lib::Relay(input:"+input[0]+",alternate:"+alternate[0]+")",
      "instance B=lib::Relay(input:"+input[1]+",alternate:"+alternate[1]+")",
      "point Read=coordinate(x:A.out"+selector+",y:B.out"+selector+")",
      ...(type==="Pair"?[]:["point Count=coordinate(x:A.out.length,y:B.out.length)"])].join("\n");
    await setupNative(raw,raw.indexOf("A.out"),"A.out",async({host,doc,rust,savedPath,patches})=>{
      const native=doc as unknown as vscode.TextDocument;
      const compiled=(await host.languageSemanticSnapshotFor(native))?.compiled;
      if(!compiled||!isLastGoodDslDocument(compiled))throw Error("Missing exact aggregate publication");
      const evaluate=async(current:typeof compiled, coordinates:{x:number,y:number},lengths:{x:number,y:number})=>{
        const result=evaluationPayloadToResult(await rust.evaluate(current.document.elements,buildEvaluationOptions({compiledDocument:current,evaluationLimitIndex:undefined})));
        expect(result.errors).toEqual([]);expect([...result.computedGeometry.values()].find(row=>row.name==="Read")).toMatchObject(coordinates);
        if(type!=="Pair")expect([...result.computedGeometry.values()].find(row=>row.name==="Count")).toMatchObject(lengths);
      };
      const checkF12=async()=>{
        for(const name of ["A","B"]){
          const use=raw.indexOf(name+".out")+2;
          const definition=await host.provideDefinition(native,doc.positionAt(use) as vscode.Position);
          const line=type==="Pair"?3:2;
          expect(definition).toMatchObject({handled:true,value:[{targetUri:{fsPath:savedPath},targetSelectionRange:{start:{line,character:8},end:{line,character:11}}}]});
        }
      };
      await checkF12();await evaluate(compiled,{x:3,y:8},{x:2,y:2});
      const state=host.diagnosticsStateFor(native);
      if(state.status!=="current"||state.owner!=="multi-document")throw Error("Missing saved graph receipt");
      await writeFile(savedPath,lib.replace("out:input","out:alternate"));
      expect(await host.isSavedGraphSnapshotCurrent(native,state.snapshot)).toBe(false);
      const refreshed=await vi.waitFor(async()=>{
        const current=(await host.languageSemanticSnapshotFor(native))?.compiled;
        if(!current||current===compiled||!isLastGoodDslDocument(current))throw Error("Await current aggregate graph");
        return current;
      });
      await evaluate(refreshed,{x:13,y:18},{x:3,y:1});await checkF12();
      expect(doc.getText()).toBe(raw);expect(patches).toEqual([]);
    },undefined,undefined,lib);
  },60000);

  const savedStageSource = (scope: string, op: string) => {
    const form = op === "move" ? "move <?>(from: <?>, to: <?>)" : op === "mirrorMove" ? "mirrorMove <?>(axis1: <?>, axis2: <?>)" : op === "extend" ? "extend <?>(to: <?>)" : "edge [<?>, <?>](index:0)";
    const body = [
      "point A=coordinate(x:0,y:0)", "point B=coordinate(x:12,y:0)", "point C=coordinate(x:12,y:8)", "point D=coordinate(x:0,y:8)", "point E=coordinate(x:20,y:0)",
      "line Rail=segment(start:A,end:B)", "line Next=segment(start:(8,-2),end:(8,8))", "point Prior=from(source: Rail#end)",
      form, "point After=from(source: Rail#end)", "point Other=from(source: Next#end)", "line Dep=segment(start:After,end:E)", "line Keep=segment(start:(0,40),end:(12,40))"];
    const depth = scope === "module" ? 1 : Number(scope.slice(-1));
    const groups = Array.from({ length: Number.isInteger(depth) ? depth : 0 }, (_, i) => "namespace G" + i + " {"), ends = groups.map(() => "}");
    return ["nui 1", 'import "./lib.nui" as lib', ...(scope.startsWith("example") ? ["example {", ...groups, ...body, ...ends, "}"] : scope.startsWith("group") ? [...groups, ...body, ...ends] : scope === "file" ? body : ["module Piece() {", ...groups, ...body, ...ends, "}", "example {", "instance P=Piece()", "}"]),
      "namespace Decoy {", "point A=coordinate(x:90,y:92)", "line Rail=segment(start:(90,90),end:(92,90))", "}", "instance Saved=lib::Mark()", ""].join("\n");
  };
  it.each(["published", "superseded"] as const)("#2626 shared fixture waits for current saved-graph readiness (%s)", async mode => {
    const source = savedStageSource("module", "mirrorMove");
    const partial = source.replace("axis1: <?>", "axis1: A");
    await setupNative(source, source.indexOf("<?>"), "<?>", async ({ doc, host, rust, patches, currentDraftAt }) => {
      const native = doc as unknown as vscode.TextDocument;
      const owner = host as unknown as { readSavedSnapshot(uri: vscode.Uri): Promise<DependencySavedSourceSnapshot> };
      const realRead = owner.readSavedSnapshot.bind(owner);
      let acquired!: () => void;
      const readEntered = new Promise<void>(resolve => { acquired = resolve; });
      let release!: () => void;
      const heldRead = new Promise<void>(resolve => { release = resolve; });
      onTestFinished(release);
      trackMock(vi.spyOn(owner, "readSavedSnapshot")).mockImplementationOnce(async uri => {
        const result = await realRead(uri);
        acquired();
        await heldRead;
        return result;
      });
      const publishSource = (text: string) => {
        doc.setSourceText(text);
        doc.version++;
        emitDocumentChange(doc);
      };
      try {
        publishSource(partial);
        let settled = false;
        const offset = partial.indexOf("<?>") + 3;
        // Start listening while a real saved dependency read is held. No
        // sleep or default polling deadline decides when the graph is ready.
        const pending = currentDraftAt(offset).then(
          result => { settled = true; return { status: "ready" as const, result }; },
          error => { settled = true; return { status: "rejected" as const, error }; }
        );
        await readEntered;
        expect(host.diagnosticsStateFor(native)).toMatchObject({ status: "building", documentVersion: doc.version });
        expect(settled).toBe(false);
        if (mode === "superseded") {
          publishSource(partial + "// current newer source");
          const refused = await pending;
          expect(refused).toMatchObject({ status: "rejected", error: expect.objectContaining({ message: expect.stringContaining("Source changed") }) });
        }
        release();
        const current = mode === "superseded" ? await currentDraftAt(offset) : (await pending);
        const snapshot = "status" in current ? current.status === "ready" ? current.result : null : current;
        if (!snapshot) throw Error("Current saved stage must settle after release");
        expect(snapshot.documentVersion).toBe(doc.version);
        expect(snapshot.sourceText).toBe(doc.getText());
        const phase = snapshot.compiled.unassignedReferenceDraft?.rootStagePhase;
        expect(phase?.slots).toHaveLength(2);
        if (!phase || !isLastGoodDslDocument(phase.headerCandidate)) throw Error("Missing exact saved-stage header");
        const evaluated = evaluationPayloadToResult(await rust.evaluate(phase.headerCandidate.document.elements,
          buildEvaluationOptions({ compiledDocument: phase.headerCandidate, evaluationLimitIndex: undefined })));
        expect(evaluated.errors).toEqual([]);
        expect([...evaluated.computedGeometry.values()].find(g => g.name === "Rail" && g.kind === "line" && g.start.x === 0)).toMatchObject({
          kind: "line", start: { x: 0, y: 0 }, end: { x: 12, y: 0 }
        });
        expect(patches).toEqual([]);
      } finally {
        release();
      }
    });
  });
  const savedStageValues = (op: string) => op === "move" || op === "mirrorMove" ? ["Rail", "A", "D"] : op === "extend" ? ["Rail#end", "E"] : ["Rail#end", "Next#start"];
  const savedStageExpected = (op: string) => op === "move" ? { x: 12, y: 8 } : op === "mirrorMove" ? { x: -12, y: 0 } : op === "extend" ? { x: 20, y: 0 } : { x: 8, y: 0 };
  const completedSavedStageRows=[
    {op:"move",key:"from",old:"A",next:"B",x:0,y:8,depEnd:"(20,8)",depX:20,depY:8},
    {op:"move",key:"to",old:"D",next:"B",x:24,y:0,depEnd:"E",depX:20,depY:0},
    {op:"mirrorMove",key:"axis1",old:"A",next:"C",x:12,y:16,depEnd:"(12,0)",depX:12,depY:0},
    {op:"mirrorMove",key:"axis2",old:"D",next:"B",x:12,y:0,depEnd:"E",depX:20,depY:0},
    {op:"extend",key:"to",old:"E",next:"B",x:12,y:0,depEnd:"E",depX:20,depY:0}
  ] as const;
  it.each(["file","group1","group2","group3","example0","example1","example2","module0","module","module2","module3"].flatMap(scope=>
    completedSavedStageRows.flatMap((row,index)=>["positive",...(index===0&&["file","example2","module2"].includes(scope)?
      ["stale-saved","stale-saved-final","stale-source","cancel","wrong-owner","wrong-kind","forged-final","missing-reader","forged-reader","noop","parity"]:[]),...(index===2&&["file","example2","module2"].includes(scope)?["parity"]:[]),...(index===0&&scope==="module2"?["forged-instance-base"]:[]),
      ...(index===0&&["file","module2"].includes(scope)?["parity-reopen","parity-batch","observer-divergent","observer-equal"]:[]),
      ...(index===0&&scope==="file"?["witness-forged","witness-missing","witness-duplicate","witness-stale-source","witness-stale-saved","forged-roundoff","forged-roundoff-capture","witness-wrong-identity"]:[])].map(mode=>({scope,row,mode}))))
  )("#2916 completed saved stage $scope $row.op $row.key $mode",async({scope,row,mode})=>{
    let raw=savedStageSource(scope,row.op);
    for(const value of savedStageValues(row.op))raw=raw.replace("<?>",value);
    const numericCase=mode.startsWith("parity")||mode.startsWith("witness")||mode.startsWith("observer")||mode.startsWith("forged-roundoff");
    const positive=mode==="positive"||mode.startsWith("parity");
    // Preserve the six actual old diagonal-reader refusals. The new witness
    // derives their exact native measurements, not a relaxed edit comparison.
    if(!numericCase)raw=raw.replace("line Dep=segment(start:After,end:E)","line Dep=segment(start:After,end:"+row.depEnd+")");
    if(mode==="parity-batch")raw=raw.replace("line Dep=segment(start:After,end:E)","line Dep=segment(start:After,end:E)\nline Dep2=segment(start:After,end:E)");
    if(mode.startsWith("observer"))raw=raw.replace("line Dep=segment(start:After,end:E)","line Dep=segment(start:After,end:E)\npoint Observe=coordinate(x: if (Dep#length > "+(mode==="observer-divergent"?"21.540659228538015":"100")+") { 1 } else { 2 }, y:0)");
    const opText=raw.split("\n").find(line=>line.startsWith(row.op+" "))!;
    const from=raw.indexOf(opText)+opText.indexOf(row.key+": "+row.old)+row.key.length+2,to=from+row.old.length;
    await setupNative(raw,from,row.old,async({doc,editor,host,rust,runAndWaitForPickStart,patches,emit,undo,pickListenerCount,waitForPickRetirement,currentCompleted,savedPath,acknowledge})=>{
      const cursor=doc.positionAt(from);Object.assign(editor.selection,{anchor:cursor,active:cursor,start:cursor,end:cursor,isEmpty:true});editor.selections=[editor.selection];
      const c=await currentCompleted(raw),context=c.moduleRuntimeContext!;
      const lang=await import("@nuinuicad/nui-language");
      const target=lang.queryDslReferencePickTarget({source:context.graph.rootSource,position:from,
        semantic:{compiled:c,sourceRevision:context.graph.rootSource.sourceRevision}});
      expect(target).toMatchObject({range:{from,to},role:"geometry",expectedGeometryInterface:"point",multiplicity:"single"});
      if(!target)throw Error("missing completed stage target");
      const source=lang.completedStagePointSlotForTarget(c,target);
      expect(source?.source.occurrences[0]?.occurrence.runtimePath).toHaveLength(scope.startsWith("module")?1:0);
      if(scope==="module2"&&row.key==="from"&&mode==="positive"){
        const materialization=c.moduleMaterialization!;
        const runtimeId=source!.source.occurrences[0]!.pointIds[0]!;
        const origin=materialization.originByRuntimeElementId.get(runtimeId)!;
        const forgedOrigins=new Map(materialization.originByRuntimeElementId);
        forgedOrigins.set(runtimeId,{...origin,runtimeInstancePath:["forged-instance"]});
        expect(lang.completedStagePointSlotForTarget({...c,moduleMaterialization:{...materialization,originByRuntimeElementId:forgedOrigins}},target)).toBeNull();
        const recipes=c.runtimeTransformationRecipes!.map(recipe=>recipe.id===source!.source.occurrences[0]!.recipe.id?
          {...recipe,runtimeInstancePath:["forged-recipe-path"]}:recipe);
        expect(lang.completedStagePointSlotForTarget({...c,runtimeTransformationRecipes:recipes},target)).toBeNull();
      }
      const idle=pickListenerCount();
      const request=await runAndWaitForPickStart().then(m=>{
        if(!m?.graphSnapshot||m.mode!=="target-bound")throw Error("missing saved completed stage request");return m;});
      const frame=request.graphSnapshot!;
      expect(request.targetProof).toMatchObject({range:{from,to},oldText:row.old,expectedGeometryInterface:"point"});
      expect(frame.stageHeaderFrame).toBeUndefined();
      expect(frame.result.candidateReferences).toContainEqual({base:row.next});
      expect(frame.result.candidateReferences.some(ref=>ref.base.includes("Decoy")||["After","Prior","Other","Rail","Saved.Fixed"].includes(ref.base))).toBe(false);
      const retired=waitForPickRetirement(idle);await emit(frame.result);
      if(mode==="cancel"){
        await emit({...frame.result,status:"canceled"});await retired;
        await emit({...frame.result,status:"confirmed",resultKind:"geometry",references:[{base:row.next}]});
        expect(patches).toEqual([]);return;
      }
      if(mode==="stale-source"||mode==="stale-saved"){
        if(mode==="stale-source"){doc.setSourceText(raw+"\n// newer");doc.version++;emitDocumentChange(doc,1);}
        else await writeFile(join(dirname(savedPath),"lib.nui"),library+"\n// changed dependency");
        await emit({...frame.result,status:"confirmed",resultKind:"geometry",references:[{base:row.next}]});
        await retired;expect(patches).toEqual([]);return;
      }
      const replacement=mode==="noop"?row.old:mode==="wrong-kind"?"Rail":mode==="wrong-owner"?"Decoy::A":row.next;
      let confirmation:VscodeReferencePickConfirmedResult|undefined;
      const oldEvaluation=evaluationPayloadToResult(await rust.evaluate(c.document.elements,buildEvaluationOptions({compiledDocument:c,evaluationLimitIndex:undefined})));
      if(positive){
        const ctx={source:frame.source,compiled:c,evaluation:oldEvaluation,evaluationIsCurrent:true,
          graph:{rootDocumentId:frame.rootDocumentId,sourceRevision:frame.source.sourceRevision,graphRevision:frame.graphRevision,ready:true}};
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
          act(()=>mounted.result.current.setHover(hover));act(()=>mounted.result.current.select(hover));act(()=>mounted.result.current.confirm());
          confirmation=api.postMessage.mock.calls.map(([message])=>message).find(message=>message.status==="confirmed");
          expect(confirmation).toMatchObject({resultKind:"geometry",references:[{base:replacement}]});
        }finally{mounted.unmount();}
      }
      const original=mocks.evaluateRust;let forged=false,parityObserved=false,changedSaved=false,observerObserved=false,witnessRequests=0;
      mocks.evaluateRust=async input=>{
        const real=await rust.evaluateInput(input);
        if(input.elements.length&&input.elements.every(e=>e.name.startsWith("NumericPublicationWitness"))){
          witnessRequests++;
          expect(input.elements).toHaveLength(mode==="parity-batch"?2:1);
          const measured=real.computedGeometry[0];
          expect(measured).toMatchObject({kind:"line",start:{x:row.x,y:row.y},end:{x:20,y:0}});
          if(mode==="witness-stale-source"){doc.setSourceText(raw+"\n// changed during witness");doc.version++;emitDocumentChange(doc,1);return real;}
          if(mode==="witness-stale-saved"){await writeFile(join(dirname(savedPath),"lib.nui"),library+"\n// changed during witness");return real;}
          if(mode==="witness-missing")return {...real,preMutationGeometry:[]};
          if(mode==="witness-duplicate")return {...real,computedGeometry:[...real.computedGeometry,real.computedGeometry[0]!]};
          if(mode==="witness-wrong-identity")return {...real,computedGeometry:real.computedGeometry.map(g=>({...g,elementId:"forged-witness"}))};
          if(mode==="witness-forged"){
            const changed=(g:typeof measured)=>g?.kind==="line"?{...g,length:g.length+g.length*Number.EPSILON}:g!;
            return {...real,computedGeometry:real.computedGeometry.map(changed),preMutationGeometry:real.preMutationGeometry?.map(changed)};
          }
          return real;
        }
        const recipes=input.transformationRecipes;
        if(recipes&&!Array.isArray(recipes)&&"recipes" in recipes&&recipes.recipes.some(r=>{
          const operation=r.operation;
          const point=operation.kind==="move"?operation.startPoint:operation.kind==="mirrorMove"?operation.axisPoint1:undefined;
          return point?.mode==="reference"&&input.elements.find(e=>e.id===point.pointId)?.name===row.next;
        })){
          if(numericCase){

            const dependent=real.computedGeometry.find(g=>g.name==="Dep");
            if(dependent?.kind!=="line")throw Error("missing actual diagonal dependent");
            expect(dependent).toMatchObject({start:{x:row.x,y:row.y},end:{x:20,y:0}});
            const dx=dependent.end.x-dependent.start.x,dy=dependent.end.y-dependent.start.y;
            const {lineTangentAngles}=await import("../../src/geometry/lineMeasurements");
            const angles=lineTangentAngles(dependent.start,dependent.end);
            parityObserved=dependent.length!==Math.hypot(dx,dy)||dependent.endAngleDeg!==angles.endAngleDeg;
            if(mode.startsWith("observer")){
              const observe=real.computedGeometry.find(g=>g.name==="Observe");
              expect(observe).toMatchObject({kind:"point",x:2,y:0});observerObserved=true;
            }
            if(mode.startsWith("forged-roundoff")){
              forged=true;
              const changed=(g:(typeof real.computedGeometry)[number])=>g.kind==="line"&&g.name==="Dep"?{...g,length:g.length+g.length*Number.EPSILON}:g;
              return {...real,computedGeometry:real.computedGeometry.map(changed),
                preMutationGeometry:mode==="forged-roundoff-capture"?real.preMutationGeometry:real.preMutationGeometry?.map(changed),
                instanceBaseGeometry:real.instanceBaseGeometry?.map(row=>({...row,geometry:row.geometry.map(changed)}))};
            }
            return real;
          }
          if(mode==="positive"||mode==="noop")return real;
          if(mode==="stale-saved-final"){
            changedSaved=true;await writeFile(join(dirname(savedPath),"lib.nui"),library+"\n// changed during native proof");return real;
          }
          forged=true;
          if(mode==="forged-instance-base"){
            expect(real.instanceBaseGeometry?.some(row=>row.geometry.some(g=>g.name==="After"&&g.kind==="point"))).toBe(true);
            return {...real,instanceBaseGeometry:real.instanceBaseGeometry?.map(row=>({...row,geometry:row.geometry.map(g=>
              g.name==="After"&&g.kind==="point"?{...g,x:g.x+1}:g)}))};
          }
          if(mode==="forged-final")return {...real,computedGeometry:real.computedGeometry.map(g=>g.name==="Rail"&&g.kind==="line"?{...g,length:g.length+1}:g)};
          if(mode==="missing-reader"){
            const id=input.elements.find(e=>e.name==="After")!.id;
            return {...real,computedGeometry:real.computedGeometry.filter(g=>g.elementId!==id),preMutationGeometry:real.preMutationGeometry?.filter(g=>g.elementId!==id),
              evaluatedElementIds:real.evaluatedElementIds?.filter(item=>item!==id),effectiveEnabledElementIds:real.effectiveEnabledElementIds?.filter(item=>item!==id)};
          }
          return {...real,computedGeometry:real.computedGeometry.map(g=>g.name==="After"&&g.kind==="point"?{...g,x:g.x+1}:g),
            preMutationGeometry:real.preMutationGeometry?.map(g=>g.name==="After"&&g.kind==="point"?{...g,x:g.x+1}:g)};
        }return real;
      };
      try{
        const validate=trackMock(vi.spyOn(host,"verifyCompletedStagePointReferencePickCompletion"));
        await emit(confirmation??{...frame.result,status:"confirmed",resultKind:"geometry",references:[{base:replacement}]});
        await retired;
        if(!positive){
          expect(patches).toEqual([]);expect(doc.getText()).toBe(mode==="witness-stale-source"?raw+"\n// changed during witness":raw);
          if(mode.startsWith("forged")||mode==="missing-reader"){expect(forged).toBe(true);expect(await validate.mock.results.at(-1)?.value).toBe(false);}
          if(numericCase){
            expect(parityObserved).toBe(true);
            expect(witnessRequests).toBe(mode.startsWith("observer")||mode==="forged-roundoff-capture"?0:1);
            if(mode.startsWith("observer"))expect(observerObserved).toBe(true);
            expect(await validate.mock.results.at(-1)?.value).toBe(false);
          }
          if(mode==="stale-saved-final"){expect(changedSaved).toBe(true);expect(await validate.mock.results.at(-1)?.value).toBe(false);}
          return;
        }
        expect(await validate.mock.results.at(-1)?.value).toBe(true);expect(patches).toEqual([{from,to,text:replacement}]);
        if(numericCase){expect(parityObserved).toBe(true);expect(witnessRequests).toBe(1);}
        else expect(witnessRequests).toBe(0);
        const updated=raw.slice(0,from)+replacement+raw.slice(to);expect(doc.getText()).toBe(updated);
        const completed=await currentCompleted(updated);
        const ev=evaluationPayloadToResult(await rust.evaluate(completed.document.elements,buildEvaluationOptions({compiledDocument:completed,evaluationLimitIndex:undefined})));
        expect(ev.errors).toEqual([]);
        const geometry=(name:string)=>[...ev.computedGeometry.values()].find(g=>g.name===name);
        expect(geometry("After")).toMatchObject({x:row.x,y:row.y});expect(geometry("Dep")).toMatchObject({kind:"line",start:{x:row.x,y:row.y},end:{x:numericCase?20:row.depX,y:numericCase?0:row.depY}});
        if(mode==="parity-batch")expect(geometry("Dep2")).toMatchObject({kind:"line",start:{x:row.x,y:row.y},end:{x:20,y:0}});
        for(const label of ["Prior","Keep","Fixed"])expect(geometry(label)).toEqual([...oldEvaluation.computedGeometry.values()].find(g=>g.name===label));
        if(scope.startsWith("example")){
          const state=host.diagnosticsStateFor(doc as unknown as vscode.TextDocument);
          if(state.status!=="current"||state.owner!=="multi-document")throw Error("missing formal state");
          expect(state.snapshot.formalOutput?.compiled?.document?.elements.some(e=>["Keep","Prior","After","Next","Dep"].includes(e.name))??false).toBe(false);
        }
        if(mode==="parity-reopen"){
          await acknowledge();
          const reopenedCursor=doc.positionAt(from);
          Object.assign(editor.selection,{anchor:reopenedCursor,active:reopenedCursor,start:reopenedCursor,end:reopenedCursor,isEmpty:true});editor.selections=[editor.selection];
          const reopenedIdle=pickListenerCount();
          const reopened=await runAndWaitForPickStart().then(m=>{
            if(!m?.graphSnapshot||m.requestId===request.requestId)throw Error("missing reopened numerical witness");return m;});
          expect(reopened.targetProof?.oldText).toBe(replacement);expect(reopened.graphSnapshot!.session.draft.draftReferences).toEqual([{base:replacement}]);
          expect(witnessRequests).toBe(2);
          const reopenedRetired=waitForPickRetirement(reopenedIdle);
          await emit(reopened.graphSnapshot!.result);await emit({...reopened.graphSnapshot!.result,status:"canceled"});
          await reopenedRetired;expect(patches).toEqual([{from,to,text:replacement}]);
        }
        await undo();expect(doc.getText()).toBe(raw);
      }finally{mocks.evaluateRust=original;}
    });
  },20000);

  it.each(["multiple instances","nested instance","wrapped Example instance","deep Group"].flatMap(mode=>[false,true].flatMap(saved=>
    completedSavedStageRows.filter(row=>row.key==="from"||row.key==="axis1"||row.op==="extend").map(row=>({mode,saved,row})))))(
    "#2916 shared static stage $mode $row.op saved=$saved",async({mode,saved,row})=>{
      let raw=savedStageSource(mode==="deep Group"?"group3":"module0",row.op);
      for(const value of savedStageValues(row.op))raw=raw.replace("<?>",value);
      raw=raw.replace("line Dep=segment(start:After,end:E)","line Dep=segment(start:After,end:"+row.depEnd+")");
      if(mode==="multiple instances")raw=raw.replace("instance P=Piece()","instance P=Piece()\ninstance Q=Piece()").replace("namespace Decoy {","instance Formal=Piece()\nnamespace Decoy {");
      if(mode==="nested instance")raw=raw.replace("example {\ninstance P=Piece()\n}","module Outer() {\ninstance Inner=Piece()\n}\nexample {\ninstance P=Outer()\ninstance Q=Outer()\n}\ninstance Formal=Outer()");
      if(mode==="wrapped Example instance")raw=raw.replace("instance P=Piece()","namespace Wrapped {\ninstance P=Piece()\n}");
      if(!saved)raw=raw.replace('import "./lib.nui" as lib\n',"").replace("instance Saved=lib::Mark()\n","");
      const from=raw.indexOf(row.key+": "+row.old,raw.indexOf(row.op+" Rail"))+row.key.length+2,to=from+row.old.length;
      const count=mode==="multiple instances"||mode==="nested instance"?3:1;
      await setupNative(raw,from,row.old,async({doc,currentCompleted,rust,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,undo})=>{
        const c=await currentCompleted(raw),context=c.moduleRuntimeContext!,lang=await import("@nuinuicad/nui-language");
        const target=lang.queryDslReferencePickTarget({source:context.graph.rootSource,position:from,semantic:{compiled:c,sourceRevision:context.graph.rootSource.sourceRevision}});
        expect(target).toMatchObject({role:"geometry",expectedGeometryInterface:"point",multiplicity:"single"});expect(target?.syntax).not.toBe("transformationTarget");expect(target&&lang.completedStagePointSlotForTarget(c,target)?.source.occurrences).toHaveLength(count);
        const idle=pickListenerCount();const request=await runAndWaitForPickStart().then(m=>{
          if(!m?.graphSnapshot||m.graphSnapshot.result.status!=="started")throw Error("No shared stage Pick");return m;});
        const result=request.graphSnapshot!.result;expect(result.candidateReferences).toContainEqual({base:row.next});
        const retired=waitForPickRetirement(idle);await emit(result);await emit({...result,status:"confirmed",resultKind:"geometry",references:[{base:row.next}]});await retired;
        const filled=raw.slice(0,from)+row.next+raw.slice(to);expect(doc.getText()).toBe(filled);expect(patches).toEqual([{from,to,text:row.next}]);
        const complete=await currentCompleted(filled),native=evaluationPayloadToResult(await rust.evaluate(complete.document.elements,buildEvaluationOptions({compiledDocument:complete,evaluationLimitIndex:undefined})));
        expect(native.errors).toEqual([]);
        const after=[...native.computedGeometry.values()].filter(row=>row.name==="After");expect(after).toHaveLength(count);
        for(const item of after)expect(item).toMatchObject({kind:"point",x:row.x,y:row.y});
        await undo();expect(doc.getText()).toBe(raw);
      });
    });

  it.each(["failed call","forged call path","missing changed call reader"] as const)("#2916 shared stage refuses %s",async mode=>{
    let raw=savedStageSource("module0","move");
    for(const value of savedStageValues("move"))raw=raw.replace("<?>",value);
    raw=raw.replace("line Dep=segment(start:After,end:E)","line Dep=segment(start:After,end:(20,8))")
      .replace("module Piece() {","module Piece(fail: boolean = false) {\nif(fail) {\npoint Bad=coordinate(x:1/0,y:0)\n}")
      .replace("instance P=Piece()","instance P=Piece()\ninstance Q=Piece(fail:"+(mode==="failed call"?"true":"false")+")");
    const from=raw.indexOf("from: A",raw.indexOf("move Rail"))+6;
    await setupNative(raw,from,"A",async({doc,currentCompleted,rust,run,runAndWaitForPickStart,replies,emit,patches,pickListenerCount,waitForPickRetirement})=>{
      const c=await currentCompleted(raw),context=c.moduleRuntimeContext!,lang=await import("@nuinuicad/nui-language");
      const target=lang.queryDslReferencePickTarget({source:context.graph.rootSource,position:from,semantic:{compiled:c,sourceRevision:context.graph.rootSource.sourceRevision}});
      const proof=target&&lang.completedStagePointSlotForTarget(c,target);expect(proof?.source.occurrences).toHaveLength(2);
      if(mode==="forged call path"){
        const [first,second]=proof!.source.occurrences;
        const recipes=c.runtimeTransformationRecipes!.map(recipe=>recipe.id===second!.recipe.id?{...recipe,runtimeInstancePath:first!.occurrence.runtimePath}:recipe);
        expect(lang.completedStagePointSlotForTarget({...c,runtimeTransformationRecipes:recipes},target!)).toBeNull();
        return;
      }
      const idle=pickListenerCount();
      if(mode==="failed call"){
        await run();
        await vi.waitFor(()=>expect(mocks.showErrorMessage).toHaveBeenCalled());
        expect(replies().some(item=>item.type==="referencePickStartRequest"&&item.graphSnapshot?.result.status==="started")).toBe(false);
        expect(patches).toEqual([]);expect(doc.getText()).toBe(raw);return;
      }
      const request=await runAndWaitForPickStart().then(m=>{if(!m?.graphSnapshot||m.graphSnapshot.result.status!=="started")throw Error("No shared stage Pick");return m;});
      const result=request.graphSnapshot!.result;expect(result.candidateReferences).toContainEqual({base:"B"});
      const retired=waitForPickRetirement(idle);await emit(result);
      const original=mocks.evaluateRust;let removed=false;
      try{mocks.evaluateRust=async input=>{
        const real=await rust.evaluateInput(input);const readers=real.computedGeometry.filter(row=>row.name==="After"&&row.kind==="point"&&row.x===0&&row.y===8);
        if(readers.length!==2)return real;removed=true;
        return {...real,computedGeometry:real.computedGeometry.filter(row=>row.elementId!==readers[1]!.elementId)};
      };
      await emit({...result,status:"confirmed",resultKind:"geometry",references:[{base:"B"}]});await retired;
      expect(removed).toBe(true);
      }finally{mocks.evaluateRust=original;}
      expect(doc.getText()).toBe(raw);expect(patches).toEqual([]);
    });
  });

  it("#2916 refuses completed saved stage with unproved external operand",async()=>{
    let raw=savedStageSource("file","move");
    for(const value of savedStageValues("move"))raw=raw.replace("<?>",value);
    raw=raw.replace("instance Saved=lib::Mark()","").replace("move Rail(from: A, to: D)","instance Saved=lib::Mark()\nmove Rail(from: A, to: Saved.mark)");
    const token="Saved.mark",from=raw.indexOf("to: Saved.mark")+4;
    await setupNative(raw,from,token,async({currentCompleted,rust,run,replies,patches})=>{
      const c=await currentCompleted(raw),context=c.moduleRuntimeContext!,lang=await import("@nuinuicad/nui-language");
      const target=lang.queryDslReferencePickTarget({source:context.graph.rootSource,position:from,semantic:{compiled:c,sourceRevision:context.graph.rootSource.sourceRevision}});
      expect(target?.syntax).toBe("transformationTarget");
      expect(lang.completedStagePointSlotForTarget(c,{...target!,range:{from,to:from+token.length},syntax:"reference",role:"geometry",expectedGeometryInterface:"point",multiplicity:"single"})).toBeNull();
      const recipes=c.runtimeTransformationRecipes??c.transformationRecipes??[];
      expect(recipes.filter(recipe=>recipe.sourceStatementId===target!.sourceAnchor.statementId)).toHaveLength(1);
      const ev=evaluationPayloadToResult(await rust.evaluate(c.document.elements,buildEvaluationOptions({compiledDocument:c,evaluationLimitIndex:undefined})));
      expect(ev.errors).toEqual([]);await run();
      expect(replies().filter(r=>r.type==="referencePickStartRequest").some(r=>r.targetProof?.expectedGeometryInterface==="point"&&r.targetProof?.syntax!=="transformationTarget")).toBe(false);
      expect(patches).toEqual([]);
    },undefined,undefined,"nui 1\nexport module Mark() {\npoint Fixed=coordinate(x:31,y:41)\nexport { mark: Fixed }\n}\n");
  });

  it.each(["file", "group1", "group2", "module0", "module", "module2", "example0", "example1", "example2"].flatMap(scope => ["move", "extend", "mirrorMove", "edge"].flatMap(op => (op === "move" || op === "mirrorMove" ? [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]] : [[0, 1], [1, 0]]).flatMap((order,index) => [false,...(["file","module","example0"].includes(scope)&&index===0?[true]:[])].map(nativeMode=>({ scope, op, order,nativeMode }))))))(" #2626 permutation $scope $op $order native=$nativeMode", async ({ scope, op, order,nativeMode }) => {
    const src = savedStageSource(scope, op), values = savedStageValues(op);

    const start = [...src.matchAll(/<\?>/g)][order[0]!]!.index!;
    await setupNative(src, start, "<?>", async ({ doc, editor, host, rust, runAndWaitForPickStart, emit, patches, undo, acknowledge, pickListenerCount, waitForPickRetirement, currentDraftAt, currentCompleted }) => {
      let expected = src, prev: number | undefined, stageId: string | undefined, ownerIds: Map<number, string> | undefined;
      const undos = [src], edits = [] as Array<{ from: number; to: number; text: string }>;
      const native = doc as unknown as vscode.TextDocument;
      const evalDraft = async (c: LastGoodDslDocument) => evaluationPayloadToResult(await rust.evaluate(c.document.elements, buildEvaluationOptions({ compiledDocument: c, evaluationLimitIndex: undefined })));
      for (const [step, ordinal] of order.entries()) {
        const rem = order.slice(step).sort((a, b) => a - b), from = [...expected.matchAll(/<\?>/g)][rem.indexOf(ordinal)]!.index!, to = from + 3;
        const anchor = doc.positionAt(from), active = doc.positionAt(to);
        Object.assign(editor.selection, { anchor, active, start: anchor, end: active, isEmpty: false }); editor.selections = [editor.selection]; await acknowledge();
        const cur = (await currentDraftAt(to)).compiled;
        if (!cur.unassignedReferenceDraft?.rootStagePhase) throw Error("No proved saved stage");
        const draft = cur.unassignedReferenceDraft!, phase = draft.rootStagePhase!;
        expect(cur.spans.sourceMap.source).toBe(expected);
        if (stageId) expect(phase.ownerStatementId).toBe(stageId); else stageId = phase.ownerStatementId;
        if (ownerIds) expect(cur.statementMap?.statementIdByStatementIndex).toEqual(ownerIds); else ownerIds = cur.statementMap?.statementIdByStatementIndex;
        expect(phase.slots.length).toBe(values.length - step);
        if (!isLastGoodDslDocument(draft.compiled) || !isLastGoodDslDocument(phase.headerCandidate)) throw Error("no valid projections");
        const ev = await evalDraft(draft.compiled); expect(ev.errors).toEqual([]);
        const header = await evalDraft(phase.headerCandidate); expect(header.errors).toEqual([]);
        const rail = [...header.computedGeometry.values()].find(g => g.kind === "line" && g.name === "Rail" && g.start.x === 0 && g.end.x === 12);
        const next = [...header.computedGeometry.values()].find(g => g.kind === "line" && g.name === "Next");
        expect(rail).toBeDefined(); expect(next).toBeDefined();
        expect(header.effectiveVisibleElementIds?.has(rail!.elementId)).toBe(true);
        expect(header.effectiveVisibleElementIds?.has(next!.elementId)).toBe(true);
        expect(draft.compiled.document.elements.find(e => e.id === rail!.elementId)).toMatchObject({ visible: false, activity: "hidden" });
        expect(ev.effectiveVisibleElementIds?.has(rail!.elementId)).toBe(false);
        const bothPotential = op === "edge" || phase.slots.some(s => s.phase === "stageHeader");
        if (bothPotential) {
          expect(ev.computedGeometry.has(next!.elementId)).toBe(false);
          expect([...ev.computedGeometry.values()].some(g => g.name === "Other")).toBe(false);
        } else {
          expect(ev.effectiveVisibleElementIds?.has(next!.elementId)).toBe(true);
          expect([...ev.computedGeometry.values()].find(g => g.name === "Other")).toMatchObject({ x: 8, y: 8 });
        }

        expect([...ev.computedGeometry.values()].find(g => g.name === "Prior")).toMatchObject({ x: 12, y: 0 });
        expect([...ev.computedGeometry.values()].find(g => g.name === "Keep")).toMatchObject({ kind: "line", start: { x: 0, y: 40 }, end: { x: 12, y: 40 } });
        expect([...ev.computedGeometry.values()].some(g => g.name === "After" || g.name === "Dep")).toBe(false);
        const state = host.diagnosticsStateFor(native); expect(state.status).toBe("current");
        if (state.status === "current" && state.owner === "multi-document") {
          expect(state.snapshot.formalOutput?.compiled?.unassignedReferenceDraft).toBeUndefined();
          if (scope.startsWith("example")) {
            const formal = state.snapshot.formalOutput?.compiled;
            expect(formal?.document).not.toBeNull();
            expect(formal?.document?.elements.some(e => ["Keep", "Prior", "After", "Next", "Dep"].includes(e.name)) ?? false).toBe(false);
            expect(formal?.sourceLexicalNamespace?.allDeclarations.some(d=>d.kind==="namespace"&&d.name==="Decoy")).toBe(true);
            expect(formal?.document?.elements.some(e=>e.name==="Rail")).toBe(true);
            expect(formal?.document?.elements.some(e => e.name === "Saved")).toBe(true);
          } else expect(state.snapshot.formalOutput?.compiled?.document ?? null).toBeNull();
          expect(draft.compiled.moduleRuntimeContext?.graph.dependencyFingerprints).toBe(state.snapshot.graph.dependencyFingerprints);
        }
        const idleListenerCount = pickListenerCount();
        const req=await runAndWaitForPickStart();expect(req.requestId).not.toBe(prev);prev=req.requestId;
        const result = req.graphSnapshot!.result;
        // The actual registered Host proof must reconstruct the exact
        // authored leaf before either independent or pre-stage frame is
        // selected. Range/role alone is not a stage receipt.
        const targetProof = req.targetProof;
        if (!targetProof) throw Error("Missing exact registered stage source proof");
        const { rootStageSlotForPick } = await import("@nuinuicad/nui-language");
        const { referencePickDraftExecutionFor } = await import("../../src/vscode/referencePickDraftExecution");
        const selectedSlot = rootStageSlotForPick(cur, targetProof);
        expect(selectedSlot).toMatchObject({ range: { from, to }, phase: targetProof.syntax === "transformationTarget" ? "stageHeader" : "stagePoint" });
        expect(referencePickDraftExecutionFor(cur, targetProof)).toBe(targetProof.syntax === "transformationTarget" ? phase.headerCandidate : draft.compiled);
        for (const forged of [
          { ...targetProof, expectedGeometryInterface: "line" as const },
          { ...targetProof, multiplicity: "multiple" as const },
          { ...targetProof, sourceAnchor: { ...targetProof.sourceAnchor, statementIndex: 0 } },
          { ...targetProof, sourceAnchor: { ...targetProof.sourceAnchor, statementRange: { ...targetProof.sourceAnchor.statementRange,
            from: targetProof.sourceAnchor.statementRange.from + 1 } } }
        ]) {
          expect(rootStageSlotForPick(cur, forged)).toBeUndefined();
          expect(referencePickDraftExecutionFor(cur, forged)).toBeUndefined();
        }
        if (req.targetProof?.syntax === "transformationTarget") {
          const { referencePickGraphFreshness } = await import("../../src/vscode/referencePickGraphSnapshot");
          const g = req.graphSnapshot!;
          const graph = { rootDocumentId: g.rootDocumentId, graphRevision: g.graphRevision, sourceRevision: g.source.sourceRevision, ready: true };
          expect(referencePickGraphFreshness(req, expected, graph)).toBe("ready");
          expect(referencePickGraphFreshness(req, expected, { ...graph, graphRevision: graph.graphRevision + 1 })).toBe("stale");
          // Missing the entire private frame is not an ordinary graph Pick.
          expect(referencePickGraphFreshness({
            ...req, graphSnapshot: { ...g, stageHeaderFrame: undefined }
          }, expected, graph)).toBe("stale");
          const bad = { ...req, graphSnapshot: { ...g, stageHeaderFrame: { ...g.stageHeaderFrame!, savedStage: undefined } } };
          expect(referencePickGraphFreshness(bad, expected, graph)).toBe("stale");
          const receipt = g.stageHeaderFrame?.savedStage;
          expect(receipt).toBeDefined();
          for (const altered of [
            { ...receipt!, ownerStatementId: "incorrect" },
            { ...receipt!, scopeId: "incorrect" },
            { ...receipt!, exampleInstanceId: receipt!.exampleInstanceId ? undefined : "incorrect" }
          ]) {
            expect(referencePickGraphFreshness({
              ...req, graphSnapshot: { ...g, stageHeaderFrame: { ...g.stageHeaderFrame!, savedStage: altered } }
            }, expected, graph)).toBe("stale");
          }
        } else {
          const { referencePickGraphFreshness } = await import("../../src/vscode/referencePickGraphSnapshot");
          const g = req.graphSnapshot!;
          expect(g.stageHeaderFrame).toBeUndefined();
          expect(referencePickGraphFreshness(req, expected, {
            rootDocumentId: g.rootDocumentId, graphRevision: g.graphRevision, sourceRevision: g.source.sourceRevision, ready: true
          })).toBe("ready");
        }
        expect(result.status).toBe("started");
        expect(req.targetProof).toMatchObject({ range: { from, to }, oldText: "<?>" });
        const [base, pointKey] = values[ordinal]!.split("#");
        expect(result.candidateReferences).toContainEqual({ base, ...(pointKey ? { pointKey } : {}) });
        expect(result.candidateReferences.some(r => r.base.includes("Decoy") || r.base === "After" || r.base === "Dep")).toBe(false);
        await emit(result);
        // A confirmed result starts the saved-graph/Rust verification
        // asynchronously. Await this invocation's terminal receipt before
        // asserting the exact edit or moving on to the next physical slot.
        const retired = waitForPickRetirement(idleListenerCount);
        const wire=mocks.actualNativeRustProcess&&vi.spyOn(mocks.actualNativeRustProcess,"requestWithWireReceipt");
        try{await emit({ ...result, status: "confirmed", resultKind: "geometry", references: [{ base, ...(pointKey ? { pointKey } : {}) }] });
          await retired;if(nativeMode)expect(wire).toHaveBeenCalledTimes(0);
        }finally{wire?.mockRestore();}
        edits.push({ from, to, text: values[ordinal]! });
        expect(patches).toEqual(edits);
        expected = expected.slice(0, from) + values[ordinal] + expected.slice(to); expect(doc.getText()).toBe(expected); if (step < order.length - 1) undos.push(expected);
      }
      const c = await currentCompleted(expected);
      const ev = await evalDraft(c); expect(ev.errors).toEqual([]);
      if (scope.startsWith("example")) {
        const state = host.diagnosticsStateFor(native);
        if (state.status !== "current" || state.owner !== "multi-document") throw Error("missing formal snapshot");
        const formal = state.snapshot.formalOutput?.compiled;
        expect(formal?.document?.elements.some(e => ["Keep", "Prior", "After", "Next", "Dep"].includes(e.name)) ?? false).toBe(false);
        expect(formal?.sourceLexicalNamespace?.allDeclarations.some(d=>d.kind==="namespace"&&d.name==="Decoy")).toBe(true);
            expect(formal?.document?.elements.some(e=>e.name==="Rail")).toBe(true);
      }
      expect([...ev.computedGeometry.values()].find(g => g.name === "After")).toMatchObject(savedStageExpected(op));
      expect([...ev.computedGeometry.values()].find(g => g.name === "Dep")).toMatchObject({
        kind: "line", start: savedStageExpected(op), end: { x: 20, y: 0 }
      });
      expect([...ev.computedGeometry.values()].find(g => g.name === "Prior")).toMatchObject({ x: 12, y: 0 });
      const recipe = (c.runtimeTransformationRecipes ?? c.transformationRecipes ?? []).find(r => r.sourceStatementId === stageId);
      expect(recipe?.construction).toBe(op);
      for (const before of undos.reverse()) { await undo(); expect(doc.getText()).toBe(before); }
    },undefined,undefined,undefined,undefined,nativeMode?{nativeTransition:true}:undefined);
  },60000);
  it.each(["file", "module", "group1", "group2", "example0", "example1", "example2"].flatMap(scope => ["wrong target type", "wrong point type", "sibling target", "cancel", "stale saved", "edge sibling owner"].map(mode => ({ scope, mode }))))(" #2626 stage refuses $scope $mode", async ({ scope, mode }) => {
    let source = savedStageSource(scope, mode === "edge sibling owner" ? "edge" : "move");
    if (mode === "edge sibling owner") source = source.replace("edge [<?>,", "edge [Rail#end,");
    const holes = [...source.matchAll(/<\?>/g)].map(m => m.index!);
    const offset = holes[mode === "wrong point type" ? 1 : 0]!;
    await setupNative(source, offset, "<?>", async ({ doc, runAndWaitForPickStart, patches, emit, savedPath, pickListenerCount, waitForPickRetirement }) => {
      const before = pickListenerCount();
      const req = await runAndWaitForPickStart().then(publication=>{ const r = publication.graphSnapshot?.result; if (!r || r.status !== "started") throw Error("no exact stage start"); return r; });
      await emit(req); const retired = waitForPickRetirement(before);
      const ref = mode === "wrong target type" ? { base: "A" } : mode === "wrong point type" ? { base: "Rail" } : mode === "sibling target" ? { base: "Decoy::Rail" } : mode === "edge sibling owner" ? { base: "Rail", pointKey: "start" } : { base: "Rail" };
      if (mode === "edge sibling owner") expect(req.candidateReferences.some(x => x.base === "Rail")).toBe(false);
      if (mode === "stale saved") await writeFile(savedPath, (await readFile(savedPath, "utf8")) + "\n// changed");
      if (mode === "cancel") await emit({ ...req, status: "canceled" });
      else await emit({ ...req, status: "confirmed", resultKind: "geometry", references: [ref] });
      await retired; expect(patches).toEqual([]); expect(doc.getText()).toBe(source);
    });
  });
  it.each(["file", "module", "group1", "group2", "example0", "example1", "example2"])(" #2626 stage save/reopen %s", async (scope) => {
    const source = savedStageSource(scope, "extend");
    const dir = realpathSync(await mkdtemp(join(tmpdir(), "a2626-stage-persist-"))), root = join(dir, "root.nui");
    let expected = source;
    const first = source.lastIndexOf("<?>");
    const pick = async (input: Parameters<Parameters<typeof setupNative>[3]>[0], reference: { base: string; pointKey?: string }, text: string) => {
      const idle=input.pickListenerCount();
       const r = await input.runAndWaitForPickStart().then(publication=>{ const m = publication.graphSnapshot?.result; if (!m || m.status !== "started") throw Error("no saved reopened stage"); return m; });
      await input.emit(r); await input.emitAndWaitForPickRetirement(idle,{ ...r, status: "confirmed", resultKind: "geometry", references: [reference] }); expect(input.patches).toEqual([{ ...input.proof, text }]);
      const { from, to } = input.proof; expected = expected.slice(0, from) + text + expected.slice(to); expect(input.doc.getText()).toBe(expected);
    };
    try {
      await setupNative(source, first, "<?>", async input => { await pick(input, { base: "E" }, "E"); await writeFile(root, input.doc.getText()); }, dir, root);
      const partial = await readFile(root, "utf8"); expect(partial).toBe(expected);
      await setupNative(partial, partial.indexOf("<?>"), "<?>", async input => {
        await pick(input, { base: "Rail", pointKey: "end" }, "Rail#end");
        const c = await input.currentCompleted(expected);
        const ev = evaluationPayloadToResult(await input.rust.evaluate(c.document.elements, buildEvaluationOptions({ compiledDocument: c, evaluationLimitIndex: undefined })));
        expect(ev.errors).toEqual([]); expect([...ev.computedGeometry.values()].find(g => g.name === "After")).toMatchObject({ x: 20, y: 0 });
        await input.undo(); expect(input.doc.getText()).toBe(partial);
      }, dir, root);
    } finally { await rm(dir, { recursive: true, force: true }); }
  }); it.each(["file", "module", "group1", "group2", "example0", "example1", "example2"].flatMap(scope => ["move", "edge"].map(op => ({ scope, op }))))(" #2626 stage forged finite result $scope $op", async ({ scope, op }) => {
    const source = savedStageSource(scope, op).replace(op === "edge" ? "edge [<?>, <?>]" : "move <?>(from: <?>, to: <?>)", op === "edge" ? "edge [Rail#end, <?>]" : "move Rail(from: A, to: <?>)");
    await setupNative(source, source.indexOf("<?>"), "<?>", async ({ doc, runAndWaitForPickStart, patches, emit, rust, pickListenerCount, waitForPickRetirement }) => {
      const before = pickListenerCount();
      const req = await runAndWaitForPickStart().then(publication=>{ const r = publication.graphSnapshot?.result; if (!r || r.status !== "started") throw Error("no final stage start"); return r; });
      await emit(req); let reached = false;
      mocks.evaluateRust = async input => {
        const result = await rust.evaluateInput(input);
        const inputRecipes = input.transformationRecipes && ("recipes" in input.transformationRecipes ? input.transformationRecipes.recipes : input.transformationRecipes);
        const recipe = inputRecipes?.find(r => r.construction === op);
        if (!recipe) return result;
        const byId = new Map(recipe.targets.map(t => [t.ownerId, t]));
        const stage = result.transformationStageGeometry?.map(row => {
          const target = byId.get(row.geometry.elementId);
          if (!target || row.geometry.kind !== "line" || !row.key.endsWith(recipe.stageName ?? "")) return row;
          reached = true; const g = row.geometry;
          if (op === "move") return { ...row, geometry: { ...g, start: { ...g.start, y: g.start.y + 1 }, end: { ...g.end, y: g.end.y + 1 } } };
          const key = target.endpointKey; if (!key) return row;
          return { ...row, geometry: { ...g, [key]: { ...g[key], x: 9, y: 1 } } };
        });
        return { ...result, transformationStageGeometry: stage };
      };
      const retired = waitForPickRetirement(before);
      await emit({ ...req, status: "confirmed", resultKind: "geometry", references: [op === "edge" ? { base: "Next", pointKey: "start" } : { base: "D" }] });
      await retired; expect(reached).toBe(true); expect(patches).toEqual([]); expect(doc.getText()).toBe(source);
    });
  });

  it.each(["extra formal", "two direct calls", "grouped instance", "two stages", "mixed ordinary"] as const)(
    "#2626 refuses unproved stage scope %s", async mode => {
      let source = savedStageSource("module", "move");
      if (mode === "extra formal") source = source.replace("example {", "instance Extra=Piece()\nexample {");
      if (mode === "two direct calls") source = source.replace("instance P=Piece()", "instance P=Piece()\ninstance Other=Piece()");
      if (mode === "grouped instance") source = source.replace("instance P=Piece()", "namespace Preview {\ninstance P=Piece()\n}");
      if (mode === "two stages") source = source.replace("move <?>", "move Rail(from:A,to:D)\nmove <?>");
      if (mode === "mixed ordinary") source = source.replace("move <?>", "line Unfinished=segment(start: <?>,end:E)\nmove <?>");
      const offset = source.indexOf("move <?>") + "move ".length;
      await setupNative(source, offset, "<?>", async ({ doc, host, proof, run, replies, patches }) => {
        const snapshot = await host.unassignedReferencePickSemanticSnapshotFor(doc as unknown as vscode.TextDocument, proof.to);
        expect(snapshot?.compiled.unassignedReferenceDraft?.rootStagePhase?.savedStage).toBeUndefined();
        await run();
        expect(replies().every(message => message.type !== "referencePickStartRequest" || !message.graphSnapshot)).toBe(true);
        expect(patches).toEqual([]);
        expect(doc.getText()).toBe(source);
      });
    }
  );

  it.each(["file", "module"].flatMap(scope => ["independent", "pre-write receipt", "final target Rail", "final reader After", "final reader Dep", "missing reader capture"].map(mode => ({ scope, mode }))))(
    "#2626 rejects a forged completed stage $scope $mode", async ({ scope, mode }) => {
      const source = savedStageSource(scope, "move").replace("move <?>(from: <?>, to: <?>)", "move Rail(from: A, to: <?>)");
      await setupNative(source, source.indexOf("<?>"), "<?>", async ({ doc, runAndWaitForPickStart, patches, emit, rust, pickListenerCount, waitForPickRetirement }) => {
        const idle = pickListenerCount();
        const started = await runAndWaitForPickStart().then(publication=>{
          const result = publication.graphSnapshot?.result;
          if (result?.status !== "started") throw Error("No completed stage Pick");
          return result;
        });
        await emit(started);
        let reached = false;
        mocks.evaluateRust = async input => {
          const result = await rust.evaluateInput(input);
          const recipes = input.transformationRecipes && ("recipes" in input.transformationRecipes ? input.transformationRecipes.recipes : input.transformationRecipes);
          const recipe = recipes?.find(r => r.construction === "move");
          const target = recipe?.targets[0];
          if (!recipe || !target) return result;
          const shifted = (geometry: import("../../src/types/geometry").ComputedGeometry) => {
            if (geometry.kind !== "line") return geometry;
            reached = true;
            return { ...geometry, start: { ...geometry.start, x: geometry.start.x + 1 }, end: { ...geometry.end, x: geometry.end.x + 1 } };
          };
          if (mode === "independent") return {
            ...result, computedGeometry: result.computedGeometry.map(g => g.name === "Keep" ? shifted(g) : g)
          };
          if (mode === "final target Rail") return {
            ...result, computedGeometry: result.computedGeometry.map(g => g.elementId === target.ownerId ? shifted(g) : g)
          };
          if (mode === "final reader Dep") return {
            ...result, computedGeometry: result.computedGeometry.map(g => g.name === "Dep" ? shifted(g) : g)
          };
          if (mode === "missing reader capture") return {
            ...result, preMutationGeometry: result.preMutationGeometry?.filter(g => {
              if (g.name !== "After") return true;
              reached = true;
              return false;
            })
          };
          if (mode === "final reader After") return {
            ...result, computedGeometry: result.computedGeometry.map(g => {
              if (g.kind !== "point" || g.name !== "After") return g;
              reached = true;
              return { ...g, x: g.x + 1 };
            })
          };
          return {
            ...result,
            preMutationGeometry: result.preMutationGeometry?.map(g => g.elementId === target.ownerId ? shifted(g) : g),
            transformationStageGeometry: result.transformationStageGeometry?.map(row =>
              row.geometry.elementId === target.ownerId && row.key.endsWith(recipe.stageName ?? "") ? { ...row, geometry: shifted(row.geometry) } : row)
          };
        };
        const retired = waitForPickRetirement(idle);
        await emit({ ...started, status: "confirmed", resultKind: "geometry", references: [{ base: "D" }] });
        await retired;
        expect(reached).toBe(true);
        expect(patches).toEqual([]);
        expect(doc.getText()).toBe(source);
      });
    }
  );

  const moduleAngleInput = (depth: number, ordinal: number, calls: readonly string[], fixedOverride?: string) => {
    const fixed = fixedOverride ?? "B";
    const scalarReader = depth === 2 && ordinal === 0;
    const expression = ordinal === 0 ? `angle(<?>, ${fixed})` : `angle(${fixed}, <?>)`;
    const exampleReader = calls.length === 1 && calls[0] === "instance Live = Draft()";
    const after = [...Array.from({ length: depth }, (_, index) => `Level${index}`), "After"].join("::");
    return [
      "nui 1", 'import "./lib.nui" as lib',
      "point A = coordinate(x: -25,y: 4)",
      "module Draft() {",
      "namespace Sibling {", "  point A = coordinate(x: 31,y: 17)", "}",
      ...Array.from({ length: depth }, (_, index) => `namespace Level${index} {`),
      "point A = coordinate(x: 0, y: 0)", "point B = coordinate(x: 0, y: 20)",
      `const Turn: number = ${expression}`,
      "point After = coordinate(x: Turn, y: 12)",
      "const Measured: number = After#x",
      "point Tail = coordinate(x: Measured+3, y: 17)",
      "point C = coordinate(x: Turn,y:0)", "line MeasuredLine = segment(start:A,end:C)",
      'text MeasuredLength = label(text: "${MeasuredLine#length}",anchor:B,size:3)',
      "instance Follower = lib::Follow(X: Turn)",
      ...(exampleReader ? ["point FollowerRead = coordinate(x: Follower.Output#x + 4,y:14)"] : []),
      "point Kept = coordinate(x: 8,y: 11)",
      ...Array.from({ length: depth }, () => "}"),
      ...(exampleReader ? [`export { Public: ${after}${scalarReader ? ", Direction: Level0::Level1::Turn" : ""} }`] : []),
      "}", "example {", ...calls,
      ...(exampleReader ? ["namespace Readback {",
        ...(ordinal === 1 && depth === 2 ? ["const PublicX: number = Live.Public#x",
          "point Reader = coordinate(x: PublicX+1,y:13)"] : depth === 1 ?
          ["point Reader = offset(from: Live.Public, dx:1, dy:1)"] :
          [`point Reader = coordinate(x: ${scalarReader ? "Live.Direction" : "Live.Public#x"} + 1,y:13)`]),
        "point ReaderTail = offset(from: Reader, dx:2, dy:3)", "}"] : []),
      "instance Saved = lib::Mark()",
      ...(exampleReader ? ["point SavedRead = coordinate(x: Saved.Public#x,y:41)"] : []), "}", ""
    ].join("\n");
  };
  const moduleAngleLibrary = library.replace("point Fixed = coordinate(x: 31,y:41)",
    "point Fixed = coordinate(x: 31,y:41)\n export { Public: Fixed }") + "export module Follow(X: number) {\n point FollowingPoint = coordinate(x:X,y:14)\n export { Output: FollowingPoint }\n}\n";
  it.each([[0, 0, 90], [1, 1, 270], [2, 0, 90], [2, 1, 270], [3, 0, 90], [5, 1, 270]] as const)(
    "#2628 saved Module angle uses the exact direct occurrence at depth %s, operand %s",
    async (depth, ordinal, angle) => {
      const fixed = depth === 2 && ordinal === 1 ? "Level0::Level1::B" : undefined;
      const source = moduleAngleInput(depth, ordinal, ["instance Live = Draft()"], fixed);
      const completed = source.replace("<?>", "A");
      await setupNative(source, source.indexOf("<?>"), "<?>", async ({ doc, host, rust, proof, runAndWaitForPickStart, patches, emit, undo, acknowledge, savedPath, currentDraftAt, currentCompleted, pickListenerCount, waitForPickRetirement }) => {
        const native = doc as unknown as vscode.TextDocument;
        const current = host.diagnosticsStateFor(native);
        if (current.status !== "current" || current.owner !== "multi-document") throw Error("No current saved graph");
        expect(current.snapshot.formalOutput?.compiled?.unassignedReferenceDraft).toBeUndefined();
        const authored = await host.unassignedReferencePickSemanticSnapshotFor(native, proof.to);
        const draft = authored?.compiled.unassignedReferenceDraft;
        if (!authored || !draft || !isLastGoodDslDocument(draft.compiled)) throw Error("Expected exact Module angle draft");
        expect(authored.compiled.document).toBeNull();
        expect(draft.compiled.moduleRuntimeContext?.graph.dependencyFingerprints).toBe(current.snapshot.graph.dependencyFingerprints);
        expect([...draft.excludedStatementIds].map(id => {
          const at = authored.compiled.statementMap?.statementIndexByStatementId?.get(id);
          return at === undefined ? undefined : authored.compiled.statements[at]?.name;
        }).sort()).toEqual(["After", "C", "Follower", "FollowerRead", "Measured", "MeasuredLength", "MeasuredLine",
          ...(ordinal === 1 && depth === 2 ? ["PublicX"] : []), "Reader", "ReaderTail", "Tail", "Turn"]);
        const evaluate = async (compiled: LastGoodDslDocument) => {
          const result = evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,
            buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined })));
          expect(result.errors).toEqual([]);
          return [...result.computedGeometry.values()];
        };
        const before = await evaluate(draft.compiled);
        expect(before.filter(g => g.name === "A").map(g => g.kind === "point" ? [g.x, g.y] : undefined))
          .toEqual(expect.arrayContaining([[-25, 4], [0, 0], [31, 17]]));
        expect(before.some(g => g.name === "After" || g.name === "Tail")).toBe(false);
        expect(before.find(g => g.name === "SavedRead")).toMatchObject({ kind: "point", x: 31, y: 41 });
        const open = async (prior?: number) => {
          return runAndWaitForPickStart().then(req=>{
            const result = req?.graphSnapshot?.result;
            if (req?.mode !== "target-bound" || result?.status !== "started" || result.requestId === prior)
              throw Error("Expected current target-bound Module angle");
            expect(req.targetProof).toMatchObject({ range: proof, oldText: "<?>", expectedGeometryInterface: "point" });
            expect(result.candidateReferences.map(r => sourceReferenceText(r, true)).sort()).toEqual(["A", "B", "Kept"]);
            return result;
          });
        };
        const idlePickListeners=pickListenerCount();
        let session = await open();
        const submit = (base: string) => emit({ ...session, status: "confirmed", resultKind: "geometry", references: [{ base }] });
        if (depth === 2 && ordinal === 0) {
          await emit(session);
          await submit("Sibling::A");
          expect(patches).toEqual([]);
          session = await open(session.requestId);
          await emit(session);
          await emit({ ...session, status: "canceled" });
          await submit("A");
          expect(patches).toEqual([]);
          session = await open(session.requestId);
        }
        const retired=waitForPickRetirement(idlePickListeners);
        await emit(session);
        await submit("A");
        await retired;
        expect(patches).toEqual([{ ...proof, text: "A" }]);
        expect(doc.getText()).toBe(completed);
        const compiled = await currentCompleted(completed);
        const after = await evaluate(compiled);
        expect(after.find(g => g.name === "After")).toMatchObject({ kind: "point", x: angle, y: 12 });
        expect(after.find(g => g.name === "Tail")).toMatchObject({ kind: "point", x: angle+3, y: 17 });
        expect(after.find(g => g.name === "MeasuredLength")).toMatchObject({ kind: "text", text: String(angle) });
        expect(after.find(g => g.name === "FollowingPoint")).toMatchObject({ kind: "point", x: angle, y: 14 });
        expect(after.find(g => g.name === "FollowerRead")).toMatchObject({ kind: "point", x: angle+4, y: 14 });
        expect(after.find(g => g.name === "Reader")).toMatchObject({ kind: "point", x: angle+1, y: 13 });
        expect(after.find(g => g.name === "ReaderTail")).toMatchObject({ kind: "point", x: angle+3, y: 16 });
        expect(after.filter(g => !["After", "Tail", "C", "MeasuredLength", "MeasuredLine", "FollowingPoint", "FollowerRead", "Reader", "ReaderTail"].includes(g.name)))
          .toEqual(before);
        await undo();
        expect(doc.getText()).toBe(source);
        if (depth === 2 && ordinal === 0) {
          await currentDraftAt(proof.to);
          await acknowledge();
          session = await open(session.requestId);
          await emit(session);
          await writeFile(savedPath, (await readFile(savedPath, "utf8")) + "// saved dependency changed\n");
          await submit("A");
          expect(patches).toEqual([{ ...proof, text: "A" }]);
          expect(doc.getText()).toBe(source);
        }
      }, undefined, undefined, moduleAngleLibrary);
      if (depth === 2 && ordinal === 1) {
        await setupNative(completed, source.indexOf("<?>"), "A", async ({ doc, host, rust }) => {
          const current = (await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument))?.compiled;
          if (!current || !isLastGoodDslDocument(current)) throw Error("Expected current reopened Module");
          const result = evaluationPayloadToResult(await rust.evaluate(current.document.elements,
            buildEvaluationOptions({ compiledDocument: current, evaluationLimitIndex: undefined })));
          expect(result.errors).toEqual([]);
          expect([...result.computedGeometry.values()].find(g => g.name === "After"))
            .toMatchObject({ kind: "point", x: 270, y: 12 });
        }, undefined, undefined, moduleAngleLibrary);
      }
    });

  it.each([
    ["two direct calls", 2, ["instance Live = Draft()", "instance Second = Draft()"], undefined],
    ["only a grouped call", 2, ["namespace Nested {", "instance Live = Draft()", "}"], undefined],
    ["an operand in another owner", 2, ["instance Live = Draft()"], "Sibling::A"],
  ] as const)("#2628 saved Module angle rejects %s", async (_, depth, calls, fixed) => {
    const source = moduleAngleInput(depth, 0, calls, fixed);
    await setupNative(source, source.indexOf("<?>"), "<?>", async ({ doc, host, proof, run, replies, patches }) => {
      expect(await host.unassignedReferencePickSemanticSnapshotFor(doc as unknown as vscode.TextDocument, proof.to)).toBeNull();
      await run();
      expect(replies().some(message => message.type === "referencePickStartRequest" && message.graphSnapshot)).toBe(false);
      expect(patches).toEqual([]);
      expect(doc.getText()).toBe(source);
    }, undefined, undefined, moduleAngleLibrary);
  });

  it("#2628 saved Module angle does not activate a mixed unsupported end marker", async () => {
    const source = moduleAngleInput(2, 0, ["instance Live = Draft()"])
      .replace("point Kept = coordinate", "line Mixed = segment(start: B, end: <?>)\npoint Kept = coordinate");
    const markers = Array.from(source.matchAll(/<\?>/g)).map(match => match.index!);
    expect(markers).toHaveLength(2);
    await setupNative(source, markers[0]!, "<?>", async ({ doc, host, editor, run, replies, patches }) => {
      for (const from of markers) {
        const anchor = doc.positionAt(from), active = doc.positionAt(from + 3);
        Object.assign(editor.selection, { anchor, active, start: anchor, end: active, isEmpty: false });
        expect(await host.unassignedReferencePickSemanticSnapshotFor(doc as unknown as vscode.TextDocument, from + 3)).toBeNull();
        await run();
        expect(replies().some(message => message.type === "referencePickStartRequest" && message.graphSnapshot)).toBe(false);
      }
      expect(patches).toEqual([]);
    }, undefined, undefined, moduleAngleLibrary);
  });

  const singleHopPointCases = (["local", "saved", "unused-record", "used-record", "nested-record"] as const).flatMap(mode =>
    [false, true].flatMap(seed => (mode === "unused-record" ? [false, true] : [true])
      .map(forwarded => ({ mode, seed, forwarded, hops: 1 }))));
  const twoHopPointCases = (["local", "saved", "saved-leaf"] as const).flatMap(mode =>
    [false, true].flatMap(seed => (mode === "saved-leaf" ? [2] : [2, 3, 5])
      .map(hops => ({ mode, seed, forwarded: true, hops }))));
  it.each([...singleHopPointCases, ...twoHopPointCases])(
    "#2656/#2691 root offset.from publication (mode=$mode hops=$hops forwarded=$forwarded public seed=$seed)",
    async ({ mode, seed, forwarded, hops }) => {
      const savedLeaf = mode === "saved-leaf";
      const saved = mode === "saved" || savedLeaf;
      const consumesRecord = mode === "used-record" || mode === "nested-record";
      const record = mode === "unused-record" || consumesRecord;
      const child = [
        "module ChildPoint(X: number) {",
        "  point Tip = coordinate(x:X,y:3)",
        "  point Secret = coordinate(x:X,y:22)",
        "  line Wire = segment(start:Tip,end:Secret)",
        "  export { Pin: Tip, Wire: Wire }", "}"
      ];
      const provider = [
        ...(savedLeaf ? ['import "./leaf.nui" as leaf', "module ChildPoint(X: number) {",
          "  point Tip = coordinate(x:X+100,y:3)", "  export { Pin: Tip }", "}"] : child),
        ...(hops >= 2 ? ["module WrapPoint(X: number) {",
          `  instance Leaf = ${savedLeaf ? "leaf::" : ""}ChildPoint(X: X)`,
          "  export { Pin: Leaf.Pin, Wire: Leaf.Wire }", "}"] : []),
        ...Array.from({length:Math.max(0,hops-2)},(_,index)=>[
          `module MorePoint${index}(X: number) {`,
          `  instance Wrap = ${index===0?"WrapPoint":`MorePoint${index-1}`}(X: X)`,
          "  export { Pin: Wrap.Pin, Wire: Wrap.Wire }", "}"]).flat(),
        "export module PanelPoint(X: number) {",
        `  instance Inner = ${hops >= 3 ? `MorePoint${hops-3}` : hops === 2 ? "WrapPoint" : "ChildPoint"}(X: X)`,
        ...(forwarded ? ["  export { Edge: Inner.Pin, Wrong: Inner.Wire }"] :
          ["  point LocalPin = coordinate(x:X,y:3)", "  export { Edge: LocalPin, Wrong: Inner.Wire }"]), "}"
      ];
      const use = saved ? "lib::PanelPoint" : "PanelPoint";
      const old = seed ? "A.Edge" : "Seed";
      const source = ["nui 1", ...(saved || record ? ['import "./lib.nui" as lib'] : []), ...(saved ? [] : provider),
        ...(mode === "used-record" ? ["const Settings: lib::Config = lib::Config(value:100)",
          "point RecordRead = coordinate(x:Settings.value,y:99)"] : mode === "nested-record" ? [
          "record Envelope(config: lib::Config)",
          "const Settings: Envelope = Envelope(config:lib::Config(value:100))",
          "point RecordRead = coordinate(x:Settings.config.value,y:99)"
        ] : []),
        `instance A = ${use}(X:11)`, `instance B = ${use}(X:31)`,
        `if (false) {\ninstance Invisible = ${use}(X:31)\n}`,
        "namespace Sibling {", `  instance B = ${use}(X:51)`, "}",
        "point Seed = coordinate(x:2,y:4)",
        `point Trial = offset(from: ${old}, dx:1, dy:0) // keep`, ""
      ].join("\n");
      const libraryText = ["nui 1", ...(record ? ["export record Config(value: number)"] : provider), ""].join("\n");
      const leafSource = ["nui 1", "export " + child[0]!, ...child.slice(1), ""].join("\n");
      await setupNative(source, "from", old, async ({ doc, rust, runAndWaitForPickStart, replies, proof, emit, patches, undo, acknowledge, savedPath, currentCompleted, pickListenerCount, waitForPickRetirement }) => {
        const native = doc as unknown as vscode.TextDocument;
        const compiled = currentCompleted;
        const compute = async (current: LastGoodDslDocument) => {
          const value = evaluationPayloadToResult(await rust.evaluate(current.document.elements,
            buildEvaluationOptions({ compiledDocument: current, evaluationLimitIndex: undefined })));
          expect(value.errors).toEqual([]);
          return value;
        };
        const before = await compiled(source);
        const state = await compute(before);
        if (consumesRecord) expect([...state.computedGeometry.values()].find(shape => shape.name === "RecordRead"))
          .toMatchObject({ kind:"point", x:100, y:99 });
        expect([...state.computedGeometry.values()].find(shape => shape.name === "Trial"))
          .toMatchObject({ kind: "point", x: seed ? 12 : 3, y: seed ? 3 : 4 });
        const open = async (prior?: number) => {
          const request = await runAndWaitForPickStart().then(next=>{
            if (next?.mode !== "target-bound" || (prior !== undefined && next.graphSnapshot?.result.requestId === prior))
              throw Error("Expected registered Pick for occupied root offset.from");
            return next;
          });
          expect(request.targetProof).toMatchObject({ range: proof, oldText: old, expectedGeometryInterface: "point" });
          if (mode === "unused-record") expect(request.graphSnapshot?.localCompletedFrame).toBeDefined();
          if (consumesRecord) expect(request.graphSnapshot?.result.status).toBe("started");
          const session = request.graphSnapshot?.result ?? startVscodeReferencePickCanvasSession({
            request, compiled: before, source: { normalizedSource: source, sourceRevision: before.spans.sourceMap.sourceRevision },
            evaluation: state, evaluationIsCurrent: true,
            authoritativeDocumentUri: native.uri.toString(), authoritativeDocumentVersion: native.version
          }).result;
          if (session.status !== "started") throw Error("The exact occupied point has no canonical Pick candidate");
          return session;
        };
        // #2997 replaces the old fixed-hop refusal with a complete
        // graph-qualified forwarding proof. All depths exercise the same
        // actual binding, privacy, exact edit, and native evaluation oracle.
        const idlePickListeners=pickListenerCount();
        let session = await open();
        const refs = session.candidateReferences ?? [];
        const choices = refs.filter(ref => ref.authoredMember?.name === "Edge");
        expect(choices.map(ref => sourceReferenceText(ref, true)).sort()).toEqual(["A.Edge", "B.Edge", "Sibling::B.Edge"]);
        expect(refs.some(ref => ref.authoredMember && ["Wrong", "Secret", "Pin"].includes(ref.authoredMember.name))).toBe(false);
        const pick = choices.find(ref => ref.authoredMember?.receiver === "B")!;
        if (saved && seed) {
          await emit(session);
          await emit({ ...session, status: "confirmed", resultKind: "geometry",
            references: [{ base: "Invisible::Edge", authoredMember: { receiver: "Invisible", name: "Edge" } }] });
          expect(patches).toEqual([]);
          session = await open(session.requestId);
          await emit(session);
          await emit({ ...session, status: "canceled" });
          await emit({ ...session, status: "confirmed", resultKind: "geometry", references: [pick] });
          expect(patches).toEqual([]);
          session = await open(session.requestId);
        }
        const retired=waitForPickRetirement(idlePickListeners);
        await emit(session);
        await emit({ ...session, status: "confirmed", resultKind: "geometry", references: [pick] });
        await retired;
        expect(patches).toEqual([{ ...proof, text: "B.Edge" }]);
        const changed = source.slice(0, proof.from) + "B.Edge" + source.slice(proof.to);
        expect(doc.getText()).toBe(changed);
        const after = await compute(await compiled(changed));
        expect([...after.computedGeometry.values()].find(shape => shape.name === "Trial"))
          .toMatchObject({ kind: "point", x:32, y:3 });
        await undo();
        expect(doc.getText()).toBe(source);
        if (saved && seed) {
          await compiled(source);
          await acknowledge();
          session = await open(session.requestId);
          await emit(session);
          if (savedLeaf) {
            await writeFile(join(dirname(savedPath), "leaf.nui"), leafSource.replace("x:X,y:3", "x:X,y:7"));
            expect(await readFile(savedPath, "utf8")).toBe(libraryText);
          } else await writeFile(savedPath, libraryText.replace("x:X,y:3", "x:X,y:7"));
          await emit({ ...session, status: "confirmed", resultKind: "geometry", references: [pick] });
          await vi.waitFor(() => expect(replies().some(message =>
            message.type === "referencePickCancelRequest" && message.requestId === session.requestId)).toBe(true));
          expect(patches).toEqual([{ ...proof, text: "B.Edge" }]);
          expect(doc.getText()).toBe(source);
        }
      }, undefined, undefined, libraryText,
        savedLeaf ? dir => writeFile(join(dir, "leaf.nui"), leafSource) : undefined);
    });

  it.each(["other-construction", "group-consumer", "endpoint-seed", "pure-point"] as const)(
    "#2997 S5 static whole point slots use the same proven forwarded candidate (%s)",
    async form => {
      const source = ["nui 1",
        "module Child() {", "  point Pin = coordinate(x:5,y:3)", "  export { Pin }", "}",
        "module Outer() {", "  instance Inner = Child()", "  export { Edge: Inner.Pin }", "}",
        "instance A = Outer()", "point Seed = coordinate(x:2,y:4)",
        "line Rail = segment(start:(0,0),end:(10,0))",
        ...(form === "group-consumer" ? ["namespace Other {"] : []),
        form === "other-construction" ? "point Trial = polar(from: Seed, angle:30, distance:2)" :
          form === "pure-point" ? "const Trial:point=polar(from: Seed, angle:30, distance:2)\npoint Out=from(source:Trial)" :
          `point Trial = offset(from: ${form === "endpoint-seed" ? "Rail#end" : "Seed"}, dx:1, dy:0)`,
        ...(form === "group-consumer" ? ["}"] : []), ""].join("\n");
      const old = form === "endpoint-seed" ? "Rail#end" : "Seed";
      await setupNative(source, "from", old, async ({ doc, host, rust, runAndWaitForPickStart, emit, patches, proof, undo, pickListenerCount, emitAndWaitForPickRetirement, currentCompleted }) => {
        const terminalIdle=pickListenerCount();
        const native = doc as unknown as vscode.TextDocument;
        const compiled = (await host.languageSemanticSnapshotFor(native))?.compiled;
        if (!compiled || !isLastGoodDslDocument(compiled)) throw Error("No current ordinary point-slot control");
        const evaluation = evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,
          buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined })));
        expect(evaluation.errors).toEqual([]);
        const request = await runAndWaitForPickStart().then(next=>{
          if (!next) throw Error("Ordinary point Pick should still open");
          return next;
        });
        const session = request.graphSnapshot?.result ?? startVscodeReferencePickCanvasSession({
          request, compiled, source: { normalizedSource: source, sourceRevision: compiled.spans.sourceMap.sourceRevision },
          evaluation, evaluationIsCurrent: true, authoritativeDocumentUri: native.uri.toString(),
          authoritativeDocumentVersion: native.version
        }).result;
        if (session.status !== "started") throw Error("Ordinary point Pick no longer starts");
        const chosen=session.candidateReferences.find(ref=>ref.authoredMember?.name==="Edge"&&ref.authoredMember.receiver==="A");
        if(!chosen)throw Error("Missing exact forwarded point for typed static operand");
        await emit(session);
        await emitAndWaitForPickRetirement(terminalIdle,{...session,status:"confirmed",resultKind:"geometry",references:[chosen]});
        expect(patches).toEqual([{...proof,text:"A.Edge"}]);
        const expected=source.slice(0,proof.from)+"A.Edge"+source.slice(proof.to);
        const current=await currentCompleted(expected);
        const frame=evaluationPayloadToResult(await rust.evaluate(current.document.elements,buildEvaluationOptions({compiledDocument:current,evaluationLimitIndex:undefined})));
        expect(frame.errors).toEqual([]);
        const output=[...frame.computedGeometry.values()].find(row=>row.name===(form==="pure-point"?"Out":"Trial"));
        expect(output).toMatchObject({kind:"point"});
        if(output?.kind!=="point")throw Error("Missing resulting geometry");
        expect(output.x).toBeCloseTo(form==="other-construction"||form==="pure-point"?5+Math.sqrt(3):6);
        expect(output.y).toBeCloseTo(form==="other-construction"||form==="pure-point"?4:3);
        await undo();expect(doc.getText()).toBe(source);
      });
    });

  const mixedAngleSource=(withLength:boolean)=>[
      "nui 1", 'import "./lib.nui" as lib',
      "module Pattern() {", "namespace Outer {", "namespace Inner {",
      "point SeamStart = coordinate(x:7,y:0)", "point SeamEnd = coordinate(x:17,y:0)",
      "line Seam = segment(start:<?>,end:SeamEnd)",
      ...(withLength ? ["const SeamLength: number = Seam#length", "point SeamRead = coordinate(x:SeamLength,y:54)"] : []),
      "point PinA = coordinate(x:27,y:3)", "point PinB = coordinate(x:27,y:13)",
      "const Tilt: number = angle(<?>,PinB)", "point Read = coordinate(x:Tilt,y:31)",
      "point Kept = coordinate(x:36,y:39)", "}", "}", "}",
      "example {", "instance Current = Pattern()", "instance Neighbor = lib::Mark()",
      "namespace Other {", "point SeamStart = coordinate(x:-999,y:76)", "}", "}", ""
  ].join("\n");

  it.each(["plain","layered"] as const)("#2627 mixed Module measurement releases %s ordinary owner",async activity=>{
    const raw=activity==="layered"?mixedAngleSource(false).replace("line Seam =","layer Guide\nline Seam in Guide ="):mixedAngleSource(false);
    const at=raw.indexOf("start:<?>")+"start:".length;
    await setupNative(raw,at,"<?>" ,async({doc,runAndWaitForPickStart,patches,emit,rust,pickListenerCount,waitForPickRetirement,currentDraftAt})=>{
      const initial=await currentDraftAt(at+1);
      const before=initial.compiled.unassignedReferenceDraft?.compiled;
      if(!before||!isLastGoodDslDocument(before))throw Error("missing actual draft");
      expect(before.document.elements.some(row=>row.name==="Seam")).toBe(false);
      const idle=pickListenerCount();
      const request=await runAndWaitForPickStart().then(r=>{
        if(!r?.graphSnapshot)throw Error("missing mixed graph");return r;});
      const started=request.graphSnapshot!.result;if(started.status!=="started")throw Error("mixed rejected");
      const selected={base:"SeamStart"};expect(started.candidateReferences).toContainEqual(selected);
      await emit(started);const retired=waitForPickRetirement(idle);let published=false;
      mocks.evaluateRust=async input=>{
        const result=await rust.evaluateInput(input);
        const seam=input.elements.find(row=>row.name==="Seam");
        if(seam){
          expect(result.errors).toEqual([]);expect(result.evaluatedElementIds).toContain(seam.id);
          expect(result.effectiveVisibleElementIds).toContain(seam.id);
          expect(result.effectiveEnabledElementIds).toContain(seam.id);
          expect(result.computedGeometry.some(row=>row.elementId===seam.id)).toBe(true);
          expect(result.preMutationGeometry?.some(row=>row.elementId===seam.id)??false).toBe(true);
          published=true;
        }
        return result;
      };
      await emit({...started,status:"confirmed",resultKind:"geometry",references:[selected]});await retired;
      expect(published).toBe(true);expect(patches).toEqual([{from:at,to:at+3,text:"SeamStart"}]);
      const changed=raw.slice(0,at)+"SeamStart"+raw.slice(at+3);expect(doc.getText()).toBe(changed);
      const pending=await currentDraftAt(changed.indexOf("<?>")+1);
      expect(pending.compiled.document).toBeNull();expect(pending.compiled.unassignedReferenceDraft?.measurementSource).toBeDefined();
    });
  });

  const mixedAngleCases = (["ordinary-first", "angle-first"] as const)
    .flatMap(order => [false, true].map(withLength => ({ order, withLength })));
  it.each(mixedAngleCases)("#2627 mixed Module angle audit ($order, length=$withLength)", async ({ order, withLength }) => {
    const raw=mixedAngleSource(withLength);
    const controls = async (compiled: LastGoodDslDocument, rust: ReturnType<typeof createRustStdioParityClient>) => {
      const result = evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,
        buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined })));
      expect(result.errors).toEqual([]);
      const values = [...result.computedGeometry.values()];
      expect(values.find(shape => shape.name === "Kept")).toMatchObject({ kind:"point",x:36,y:39 });
      expect(values.find(shape => shape.name === "Fixed")).toMatchObject({ kind:"point",x:31,y:41 });
      return values;
    };
    const at = (text: string, kind: "ordinary" | "angle") => text.indexOf(kind === "ordinary" ? "start:<?>" : "angle(<?>") + 6;
    const choices = order === "ordinary-first" ? [["ordinary", "SeamStart"], ["angle", "PinA"]] as const :
      [["angle", "PinA"], ["ordinary", "SeamStart"]] as const;
    await setupNative(raw, at(raw, choices[0][0]), "<?>", async ({ doc, editor, host, runAndWaitForPickStart, replies, patches, emit, acknowledge, undo, rust, savedPath, pickListenerCount, waitForPickRetirement, currentDraftAt, currentCompleted }) => {
      const native = doc as unknown as vscode.TextDocument;
      let lastId: number | undefined;
      let expected = raw;
      for (const [kind, spelling] of choices) {
        const from = at(expected, kind), to = from+3;
        const anchor = doc.positionAt(from), active = doc.positionAt(to);
        Object.assign(editor.selection, {anchor,active,start:anchor,end:active,isEmpty:false});
        editor.selections = [editor.selection];
        const draft = await (async () => {
          const snapshot = await currentDraftAt(to);
          const state = host.diagnosticsStateFor(native);
          if (!snapshot?.compiled.unassignedReferenceDraft || state.status !== "current" || state.owner !== "multi-document")
            throw Error("missing typed mixed draft for "+kind);
          const formal = state.snapshot.formalOutput?.compiled;
          expect(formal?.unassignedReferenceDraft).toBeUndefined();
          expect(formal?.document?.elements.some(element => ["Seam","Read"].includes(element.name)) ?? false).toBe(false);
          return snapshot.compiled.unassignedReferenceDraft.compiled;
        })();
        if (!isLastGoodDslDocument(draft)) throw Error("invalid draft");
        const before = await controls(draft, rust);
        const seamReleased = patches.length===1 && order==="ordinary-first";
        expect(before.some(e=>e.name==="Seam")).toBe(seamReleased);
        expect(before.some(e=>e.name==="SeamRead")).toBe(withLength && seamReleased);
        expect(before.some(e=>e.name==="Read")).toBe(patches.length===1 && order==="angle-first");
        const idleListenerCount = pickListenerCount();
        const result = await runAndWaitForPickStart().then(request=>{
          const value = request?.graphSnapshot?.result;
          if (value?.status !== "started" || value.requestId === lastId) throw Error("missing registered Pick: "+kind);
          expect(request?.targetProof).toMatchObject({range:{from,to},oldText:"<?>"});
          return value;
        });
        expect(result.candidateReferences).toContainEqual({base:spelling});
        lastId = result.requestId;
        const patchCount = patches.length+1;
        await emit(result);
        // The registered receiver starts async graph validation and returns
        // before the native edit. Wait for this Pick's terminal outcome.
        const retired = waitForPickRetirement(idleListenerCount);
        await emit({...result,status:"confirmed",resultKind:"geometry",references:[{base:spelling}]});
        await retired;
        expect(patches).toHaveLength(patchCount);
        expect(patches.at(-1)).toEqual({from,to,text:spelling});
        expected = expected.slice(0,from)+spelling+expected.slice(to);
        expect(doc.getText()).toBe(expected);
        await acknowledge();
      }
      const completed = await currentCompleted(expected);
      const result = await controls(completed, rust);
      expect(result.find(shape=>shape.name==="Seam")).toMatchObject({start:{x:7,y:0},end:{x:17,y:0}});
      expect(result.find(shape=>shape.name==="Read")).toMatchObject({x:90,y:31});
      if (withLength) expect(result.find(shape=>shape.name==="SeamRead")).toMatchObject({x:10,y:54});
      await undo(); expect(doc.getText().match(/<\?>/g)).toHaveLength(1);
      await undo(); expect(doc.getText()).toBe(raw);
      const from = at(raw, choices[0][0]), to = from+3;
      const anchor = doc.positionAt(from), active = doc.positionAt(to);
      Object.assign(editor.selection,{anchor,active,start:anchor,end:active,isEmpty:false});
      editor.selections=[editor.selection];
      await acknowledge();
      const restoredVersion = doc.version;
      const restoredUri = native.uri.toString();
      // The two Undo operations invalidate the saved graph. Observe publication
      // for the exact restored Source before asking for its Pick proof.
      let restoreSubscription: vscode.Disposable | undefined;
      let stopRestoredWait: (() => void) | undefined;
      onTestFinished(() => stopRestoredWait?.());
      try {
        await new Promise<void>((resolve, reject) => {
          stopRestoredWait = () => {
            restoreSubscription?.dispose();
            restoreSubscription = undefined;
            reject(new Error("Test finished before the restored mixed Pick graph was published"));
          };
          const observe = () => {
            const state = host.diagnosticsStateFor(native);
            if (doc.version !== restoredVersion || doc.getText() !== raw) {
              reject(new Error("Source changed while awaiting the restored mixed Pick graph"));
            } else if (state.documentVersion === restoredVersion) {
              if (state.status === "current") resolve();
              if (state.status === "unavailable") reject(new Error("Restored mixed Pick graph is unavailable"));
            }
          };
          restoreSubscription = host.onDiagnosticsChanged(uri => {
            if (uri === restoredUri) observe();
          });
          observe();
        });
      } finally {
        restoreSubscription?.dispose();
        stopRestoredWait = undefined;
      }
      const restored = await host.unassignedReferencePickSemanticSnapshotFor(native, to);
      expect(restored?.documentVersion).toBe(restoredVersion);
      expect(restored?.compiled.unassignedReferenceDraft).toBeTruthy();
      const stale = await runAndWaitForPickStart().then(publication=>{
        const latest = publication.graphSnapshot?.result;
        if (latest?.status!=="started" || latest.requestId===lastId) throw Error("missing restarted Pick");
        return latest;
      });
      await emit(stale);
      await writeFile(savedPath, (await readFile(savedPath,"utf8"))+"// audit stale change\n");
      await emit({...stale,status:"confirmed",resultKind:"geometry",references:[{base:choices[0][1]}]});
      await vi.waitFor(()=>expect(replies().some(message=>message.type==="referencePickCancelRequest" && message.requestId===stale.requestId)).toBe(true));
      expect(patches).toHaveLength(2);
      expect(doc.getText()).toBe(raw);
    });
  });
  it.each(["pending-scalar","missing-released-drawable"] as const)("#2627 mixed Module angle transition refuses $mode",async mode=>{
    const source=mixedAngleSource(true),at=source.indexOf("start:<?>")+6;
    await setupNative(source,at,"<?>",async({doc,runAndWaitForPickStart,patches,emit,pickListenerCount,waitForPickRetirement,currentDraftAt,rust})=>{
      const draft=await currentDraftAt(at+1);
      const pending=draft.compiled.unassignedReferenceDraft?.missingScalarGeometryBindingId;
      expect(pending).toBeDefined();
      const idle=pickListenerCount();
      const request=await runAndWaitForPickStart().then(latest=>{
        if(latest?.graphSnapshot?.result.status!=="started")throw Error("missing mixed ordinary Pick");return latest;});
      const started=request.graphSnapshot!.result;if(started.status!=="started")throw Error("mixed rejected");
      const choice=started.candidateReferences.find(ref=>ref.base==="SeamStart");expect(choice).toBeDefined();
      await emit(started);const retired=waitForPickRetirement(idle);
      let tampered=false;
      mocks.evaluateRust=async input=>{
        const result=await rust.evaluateInput(input);
        const seam=result.computedGeometry.find(row=>row.name==="Seam");
        if(seam?.elementId&&result.effectiveEnabledElementIds.includes(seam.elementId)&&result.evaluatedElementIds.includes(seam.elementId)&&
          pending&&!result.computedScalarBindings?.some(row=>row.bindingId===pending)){
          tampered=true;
          return mode==="pending-scalar"?{...result,computedScalarBindings:[...result.computedScalarBindings??[],{
            bindingId:pending,evaluation:{status:"ok",type:{kind:"number"},value:{kind:"number",value:90}}
          }]}:{...result,computedGeometry:result.computedGeometry.filter(row=>row.elementId!==seam.elementId)};
        }
        return result;
      };
      await emit({...started,status:"confirmed",resultKind:"geometry",references:[choice!]});await retired;
      expect(tampered).toBe(true);expect(patches).toEqual([]);expect(doc.getText()).toBe(source);
    });
  });

  const unsupportedMixedAngleCases = (["start:<?>", "angle(<?>"] as const)
    .flatMap(at => (["shared", "unsupported-scalar", "unsupported-standalone-tail"] as const).map(reason => ({ at, reason })));
  it.each(unsupportedMixedAngleCases)("#2627 mixed Module angle audit rejects $reason ($at)", async ({ at, reason }) => {
    const source = [
      "nui 1", 'import "./lib.nui" as lib',
      "module Pattern() {", "namespace Outer {",
      "point A = coordinate(x:7,y:0)", "point B = coordinate(x:17,y:0)",
      "point C = coordinate(x:27,y:13)", "line Seam = segment(start:<?>,end:B)",
      "const Tilt: number = angle(<?>,C)", "point Read = coordinate(x:Tilt,y:31)",
      ...(reason === "shared" ? ["line Shared = segment(start:Read,end:Seam#end)"] :
        reason === "unsupported-scalar" ?
          ["const SeamLength: number = Seam#length+1", "point SeamRead = coordinate(x:SeamLength,y:54)"] : [
            "const SeamLength: number = pathDistance(path:Seam,point1:A,point2:B)",
            "point SeamRead = coordinate(x:SeamLength,y:54)",
            'text Label = label(text: "${Seam#length}",anchor:B,size:3)'
          ]),
      "}", "}",
      "example {", "instance Current = Pattern()", "instance Neighbor = lib::Mark()", "}", ""
    ].join("\n");
    await setupNative(source, source.indexOf(at)+6, "<?>", async ({ doc, host, proof, run, replies, patches }) => {
      expect(await host.unassignedReferencePickSemanticSnapshotFor(doc as unknown as vscode.TextDocument, proof.to)).toBeNull();
      await run();
      expect(replies().some(message => message.type === "referencePickStartRequest" && message.graphSnapshot)).toBe(false);
      expect(patches).toEqual([]);
      expect(doc.getText()).toBe(source);
    });
  });
  it.each([false,true].flatMap(saved=>[0,1,2].flatMap(depth=>(["segment","offset","parts","parts-point"] as const).map(kind=>({saved,depth,kind})))))(
    "#2693 Example without a local Module saved=$saved depth=$depth kind=$kind",async({saved,depth,kind})=>{
    const line=kind==="segment"?"line Trial = segment(start: <?>, end: B)":kind==="offset"?"point Trial = offset(from: <?>, dx:1, dy:2)":"transformCopy Work(startPoint: A, endPoint: B, parts:[Top: <?>])";
    const replacement=kind==="parts"?"Rail":kind==="parts-point"?"Inside":"A";
    const source=["nui 1",...(saved?['import "./lib.nui" as lib',"instance External = lib::Other()"]:[]),
      "point Outside = coordinate(x:100,y:99)", "line OutsideRail = segment(start:(20,0),end:(30,0))", "example {",
      "namespace Deep1 {", "namespace Deep2 {", "namespace Deep3 {", "point DeepPoint = coordinate(x:18,y:19)",
      "line DeepRail = segment(start:(20,10),end:(30,10))", "}", "}", "}", ...Array.from({length:depth},(_,i)=>`namespace G${i} {`),
      "point A = coordinate(x:1,y:2)","point B = coordinate(x:6,y:2)", "line Rail = segment(start:(0,0),end:(10,0))", "point Inside = coordinate(x:8,y:9)",line,
      ...(kind==="segment"?["point Dependent = offset(from: Trial#end,dx:1,dy:1)"]:kind==="offset"?["point Dependent = offset(from:Trial, dx:1,dy:1)"]:
        kind==="parts"?["point Dependent = offset(from: Work.Top#end,dx:1,dy:1)"]:[]),
      ...Array.from({length:depth},()=>"}"),"}",""].join("\n");
    const completed=source.replace("<?>",replacement);
    const library="nui 1\nexport module Other() {\n point ExternalPoint = coordinate(x:90,y:91)\n export { ExternalPoint }\n}\n";
    const evaluate=async(c:LastGoodDslDocument,rust:ReturnType<typeof createRustStdioParityClient>)=>{
       const e=evaluationPayloadToResult(await rust.evaluate(c.document.elements,buildEvaluationOptions({compiledDocument:c,evaluationLimitIndex:undefined})));
       expect(e.errors).toEqual([]);
       return [...e.computedGeometry.values()];
    };
    await setupNative(source,source.indexOf("<?>"),"<?>",async({host,doc,proof,rust,runAndWaitForPickStart,emit,patches,undo, currentCompleted, pickListenerCount, emitAndWaitForPickRetirement })=>{
      const terminalIdle=pickListenerCount();
      const native=doc as unknown as vscode.TextDocument;
      const diag=host.diagnosticsStateFor(native);
      const formal=saved&&diag.status==="current"&&diag.owner==="multi-document"?diag.snapshot.formalOutput?.compiled:
        compileDslDocument(source,{sourcePurpose:"formal-output"});
      if(!formal||!isLastGoodDslDocument(formal))throw Error("no formal compile");
      const fg=await evaluate(formal,rust);
      expect(fg.find(x=>x.name==="Outside")).toMatchObject({x:100,y:99});
      expect(fg.some(x=>["Inside","Trial","Top","Dependent"].includes(x.name))).toBe(false);
      const draft=await host.unassignedReferencePickSemanticSnapshotFor(native,proof.to);
      const request=await runAndWaitForPickStart().then(q=>{
        if(!q)throw Error("no request");return q;
      });
      const result=request.graphSnapshot?.result;
      expect(request.targetProof).toMatchObject({range:proof,oldText:"<?>"});
      if(!draft||result?.status!=="started")throw Error("no authorized draft/start");
      const projected=draft.compiled.unassignedReferenceDraft?.compiled;
      if(!projected||!isLastGoodDslDocument(projected))throw Error("no draft evaluation");
      const pg=await evaluate(projected,rust);
      expect(pg.find(g=>g.name==="Inside")).toMatchObject({x:8,y:9});
      expect(pg.find(g=>g.name==="Outside")).toMatchObject({x:100,y:99});
      expect(pg.some(g=>["Trial","Top","Dependent"].includes(g.name))).toBe(false);
      const pick=result.candidateReferences.find(ref=>ref.base===replacement);
      if(!pick)throw Error("no canonical local candidate");
      const ordinary=kind==="segment"||kind==="offset";
      expect([...result.candidateReferences, ...(result.browseReferences ?? [])].some(ref =>
        /Outside|External/.test(ref.base) || ref.authoredMember !== undefined ||
        (!ordinary&&ref.pointKey!==undefined) || ref.occurrenceIndex !== undefined)).toBe(false);
      if(ordinary){
        const endpoints=result.candidateReferences.filter(ref=>ref.pointKey!==undefined);
        expect(endpoints.map(ref=>[ref.base,ref.pointKey]).sort()).toEqual([["Deep1::Deep2::Deep3::DeepRail","end"],["Deep1::Deep2::Deep3::DeepRail","start"],["Rail","end"],["Rail","start"]]);
      }
      const foreign = kind === "parts" || kind === "parts-point" ?
        ["OutsideRail"] :
        ["Outside", "OutsideRail#end", ...(saved ? ["External.ExternalPoint"] : [])];
      const evaluateCandidate = trackMock(vi.fn().mockImplementation((prepared: Parameters<typeof evaluatePreparedRust>[0]) =>
        evaluatePreparedRust(prepared, rust.evaluateInput)));
      for (const replacement of foreign) {
        expect(await host.verifyUnassignedReferencePickCompletion(native,
          { range: proof, replacement }, evaluateCandidate)).toBe(false);
      }
      expect(evaluateCandidate).not.toHaveBeenCalled();
      // Deep qualified source is a real owner of this Example, not an
      // out-of-scope point. Prove the alternate edit before writing anything.
      const deep=ordinary?"Deep1::Deep2::Deep3::DeepPoint":"Deep1::Deep2::Deep3::DeepRail";
      expect(result.candidateReferences.some(ref=>sourceReferenceText(ref,true)===deep)).toBe(true);
      expect(await host.verifyUnassignedReferencePickCompletion(native,{range:proof,replacement:deep},evaluateCandidate)).toBe(true);
      expect(evaluateCandidate).toHaveBeenCalledTimes(2);evaluateCandidate.mockClear();
      expect(await host.verifyUnassignedReferencePickCompletion(native,
        { range: proof, replacement }, evaluateCandidate)).toBe(true);
      expect(evaluateCandidate).toHaveBeenCalledTimes(2);
      if(ordinary){
        evaluateCandidate.mockClear();
        expect(await host.verifyUnassignedReferencePickCompletion(native,{range:proof,replacement:"Rail#start"},evaluateCandidate)).toBe(true);
        expect(evaluateCandidate).toHaveBeenCalledTimes(2);
      }
      expect(patches).toEqual([]);
      expect(doc.getText()).toBe(source);
      await emit(result); await emitAndWaitForPickRetirement(terminalIdle,{...result,status:"confirmed",resultKind:"geometry",references:[pick]});
      expect(patches).toEqual([{...proof,text:replacement}]);
      expect(doc.getText()).toBe(completed);
      const after = await currentCompleted(completed);
      const ag=await evaluate(after,rust);
      if (kind === "parts-point") expect(ag.find(x=>x.name==="Top")).toMatchObject({kind:"point",x:13,y:9});
      else expect(ag.find(x=>x.name==="Dependent")).toMatchObject(kind==="segment"?{x:7,y:3}:kind==="offset"?{x:3,y:5}:{x:16,y:1});
      for(const name of ["Outside","Inside",...(saved?["ExternalPoint"]:[])]){
        expect(ag.find(x=>x.name===name)).toEqual(pg.find(x=>x.name===name));
        expect(ag.find(x=>x.name===name)).toBeDefined();
      }
      await undo();
      expect(doc.getText()).toBe(source);
    },undefined,undefined,library);
  });

  it.each([false, true].flatMap(saved => [0, 1, 2].map(depth => ({ saved, depth }))))(
    "#2774 warns on the exact Example XY Offset operand saved=$saved depth=$depth", async ({ saved, depth }) => {
    if (depth === 1) mocks.displayLanguage = "ja";
    const source = ["nui 1", ...(saved ? ['import "./lib.nui" as lib', "instance External = lib::Other()"] : []),
      "point Outside = coordinate(x:100,y:99)", "example {",
      ...Array.from({ length: depth }, (_, i) => `namespace G${i} {`),
      "point A = coordinate(x:1,y:2)", "point Trial = offset(from: <?>, dx:1, dy:2)",
      "point Dependent = offset(from: Trial, dx:1, dy:1)",
      ...Array.from({ length: depth }, () => "}"), "}", ""].join("\n");
    const library = "nui 1\nexport module Other() {\n point ExternalPoint = coordinate(x:90,y:91)\n export { ExternalPoint }\n}\n";
    await setupNative(source, source.indexOf("<?>"), "<?>", async ({doc, proof, runAndWaitForPickStart, emit, patches, host, rust, undo, currentCompleted, pickListenerCount, emitAndWaitForPickRetirement }) => {
      const terminalIdle=pickListenerCount();
      const native = doc as unknown as vscode.TextDocument;
      const collection = mocks.diagnosticCollections.find(item => item.name === "nuinuiCAD")!;
      const diagnostics = () => (collection.entries.get(native.uri.toString()) ?? []) as vscode.Diagnostic[];
      const warning = () => {
        const rows = diagnostics();
        expect(rows).toEqual([expect.objectContaining({ code: "unassigned-geometry-reference", severity: vscode.DiagnosticSeverity.Warning,
          message: depth === 1 ? "図形参照が仮置きです。Canvasから選択するか、参照を入力してください。" :
            "The geometry reference is a placeholder. Pick in Canvas or enter a reference." })]);
        expect([doc.offsetAt(rows[0]!.range.start), doc.offsetAt(rows[0]!.range.end)]).toEqual([proof.from, proof.to]);
      };
      await vi.waitFor(warning);
      const state = host.diagnosticsStateFor(native);
      if (state.status !== "current" || state.owner !== "multi-document") throw Error("no current authored Graph");
      expect(state.snapshot.compiled?.diagnostics).toEqual([expect.objectContaining({
        code: "unassigned-geometry-reference", severity: "error"
      })]);
      const formal = saved ? state.snapshot.formalOutput?.compiled : compileDslDocument(source, { sourcePurpose: "formal-output" });
      if (!formal || !isLastGoodDslDocument(formal)) throw Error("no independent formal root");
      expect(formal.unassignedReferenceDraft).toBeUndefined();
      const evaluate = async (compiled: LastGoodDslDocument) => {
        const result = evaluationPayloadToResult(await rust.evaluate(compiled.document.elements, buildEvaluationOptions({
          compiledDocument: compiled, evaluationLimitIndex: undefined
        })));
        expect(result.errors).toEqual([]);
        return [...result.computedGeometry.values()];
      };
      const formalGeometry = await evaluate(formal);
      expect(formalGeometry.find(shape => shape.name === "Outside")).toMatchObject({ x: 100, y: 99 });
      expect(formalGeometry.some(shape => ["A", "Trial", "Dependent"].includes(shape.name))).toBe(false);
      const request = await runAndWaitForPickStart().then(message=>{
        if (message?.graphSnapshot?.result.status !== "started") throw Error("no registered typed Pick");
        expect(message.targetProof).toMatchObject({ range: proof, oldText: "<?>" });
        return message.graphSnapshot.result;
      });
      expect(request.candidateReferences).toContainEqual({ base: "A" });
      expect(request.candidateReferences.some(candidate => /Outside|External/.test(candidate.base))).toBe(false);
      await emit(request);
      await emitAndWaitForPickRetirement(terminalIdle,{ ...request, status: "confirmed", resultKind: "geometry", references: [{ base: "A" }] });
      expect(patches).toEqual([{ ...proof, text: "A" }]);
      const filled = source.replace("<?>", "A");
      expect(doc.getText()).toBe(filled);
      const after = await currentCompleted(filled);
      expect((await evaluate(after)).find(shape => shape.name === "Dependent")).toMatchObject({ kind: "point", x: 3, y: 5 });
      await vi.waitFor(() => expect(diagnostics().some(row => row.code === "unassigned-geometry-reference")).toBe(false));
      await undo();
      expect(doc.getText()).toBe(source);
      await vi.waitFor(warning);
    }, undefined, undefined, library);
  });

  it.each([
    { mode: "one used declaration", second: "" },
    { mode: "two different used declarations", second: "instance Second = lib::Second()" },
    { mode: "two uses of the same declaration", second: "instance Reused = lib::First()" }
  ])("#2774 preserves authored imported uses with the same proved warning: $mode", async ({ second }) => {
    const source = ["nui 1", 'import "./lib.nui" as lib', "instance Saved = lib::First()",
      ...(second ? [second] : []), "example {", "point A = coordinate(x:1,y:2)",
      "point Trial = offset(from: <?>, dx:1, dy:2)", "}"].join("\n");
    const library = ["nui 1", "export module First() {", "point FirstPoint = coordinate(x:8,y:1)", "}",
      "export module Second() {", "point SecondPoint = coordinate(x:9,y:2)", "}"].join("\n");
    await setupNative(source, source.indexOf("<?>"), "<?>", async ({ doc, proof, host, patches }) => {
      const native = doc as unknown as vscode.TextDocument;
      const state = host.diagnosticsStateFor(native);
      if (state.status !== "current" || state.owner !== "multi-document") throw Error("no settled saved Graph");
      expect(state.snapshot.graph.dependencyFingerprints.size).toBe(1);
      const compiled = state.snapshot.compiled;
      expect(compiled?.moduleSemanticAnalysis?.instances).toHaveLength(second ? 2 : 1);
      expect(compiled?.diagnostics).toEqual([expect.objectContaining({
        code: "unassigned-geometry-reference", severity: "error"
      })]);
      const projected = compiled?.unassignedReferenceDraft?.compiled;
      expect(projected?.document).toBeTruthy();
      const instanceIds = new Set([...projected?.moduleMaterialization?.originByRuntimeElementId.values() ?? []]
        .filter(origin => origin.kind === "moduleInstance" && origin.sourceDocumentId === state.snapshot.graph.rootDocumentId)
        .map(origin => origin.sourceStatementId));
      expect(instanceIds.size).toBe(second ? 2 : 1);
      const collection = mocks.diagnosticCollections.find(item => item.name === "nuinuiCAD")!;
      const rows = (collection.entries.get(native.uri.toString()) ?? []) as vscode.Diagnostic[];
      expect(rows).toEqual([expect.objectContaining({ code: "unassigned-geometry-reference",
        severity: vscode.DiagnosticSeverity.Warning })]);
      expect([doc.offsetAt(rows[0]!.range.start), doc.offsetAt(rows[0]!.range.end)]).toEqual([proof.from, proof.to]);
      expect(patches).toEqual([]);
    }, undefined, undefined, library);
  });
  it.each(["source", "saved Graph"] as const)("#2774 does not publish a stale warning after a newer %s", async change => {
    const source = ["nui 1", 'import "./lib.nui" as lib', "instance External = lib::Other()", "example {",
      "point A = coordinate(x:1,y:2)", "point Trial = offset(from: A, dx:1, dy:2)", "}", ""].join("\n");
    const library = "nui 1\nexport module Other() {\n point ExternalPoint = coordinate(x:90,y:91)\n export { ExternalPoint }\n}\n";
    await setupNative(source, "from", "A", async ({doc, host, savedPath, patches}) => {
      const native = doc as unknown as vscode.TextDocument;
      const collection = mocks.diagnosticCollections.find(item => item.name === "nuinuiCAD")!;
      const update = (text: string) => { doc.setSourceText(text); doc.version++; emitDocumentChange(doc); };
      const warningSource = source.replace("from: A", "from: <?>");
      const current = change === "source" ? source.replace("from: A", "from: <?>x") : warningSource;
      collection.set.mockClear();
      if (change === "saved Graph") {
        await writeFile(savedPath, library.replace("module Other", "module Different"));
        const watchdog = mocks.savedFileWatchers[0]?.change;
        if (!watchdog) throw Error("missing real saved dependency watcher");
        update(warningSource);
        watchdog(vscode.Uri.file(savedPath));
      } else {
        update(warningSource);
        update(current);
      }
      await vi.waitFor(() => {
        const state = host.diagnosticsStateFor(native);
        expect(state).toMatchObject({ status: "current", documentVersion: doc.version });
        const rows = (collection.entries.get(native.uri.toString()) ?? []) as vscode.Diagnostic[];
        expect(rows.some(row => row.severity === vscode.DiagnosticSeverity.Error)).toBe(true);
      });
      const published = collection.set.mock.calls.flatMap(([, rows]) => rows as vscode.Diagnostic[]);
      expect(published.some(row => row.message.includes("is a placeholder"))).toBe(false);
      expect(doc.getText()).toBe(current);
      expect(patches).toEqual([]);
    }, undefined, undefined, library);
  });
  it.each([
    { kind: "malformed", expected: [["invalid-source-reference",0,"Invalid source reference '<?>x'.",132,133]], line: "point Trial = offset(from: <?>x, dx:1, dy:2)" },
    { kind: "bad scalar", expected: [["unassigned-geometry-reference",0,"Choose a geometry reference for argument 'from'.",132,135],["numeric-binding-unresolved",0,"Numeric binding reference 'MissingScalar' could not be resolved.",140,153]], line: "point Trial = offset(from: <?>, dx:MissingScalar, dy:2)" },
    { kind: "nonfinite", expected: [["unassigned-geometry-reference",1,"The geometry reference is a placeholder. Pick in Canvas or enter a reference.",132,135]], line: "point Trial = offset(from: <?>, dx:1e999, dy:2)" },
    { kind: "real same-graph error", expected: [["undefined-geometry-reference",1,"Geometry reference 'UndefinedPoint' could not be resolved.",181,195],["unassigned-geometry-reference",1,"The geometry reference is a placeholder. Pick in Canvas or enter a reference.",132,135]], line: "point Trial = offset(from: <?>, dx:1, dy:2)\nline FalseLine = segment(start: UndefinedPoint, end:A)" },
    { kind: "second hole", expected: [["unassigned-geometry-reference",1,"The geometry reference is a placeholder. Pick in Canvas or enter a reference.",132,135],["unassigned-geometry-reference",1,"The geometry reference is a placeholder. Pick in Canvas or enter a reference.",176,179]], line: "point Trial = offset(from: <?>, dx:1, dy:2)\nline Also = segment(start: <?>, end:A)" },
    { kind: "file-side formal", expected: [["unassigned-geometry-reference",1,"The geometry reference is a placeholder. Pick in Canvas or enter a reference.",122,125]], line: "point Trial = offset(from: <?>, dx:1, dy:2)" }
  ])("#2774 preserves real errors and proved marker warnings: $kind", async ({kind, line, expected}) => {
    const file = kind === "file-side formal";
    const source = ["nui 1", 'import "./lib.nui" as lib', "instance External = lib::Other()",
      ...(!file ? ["example {"] : []), "point A = coordinate(x:1,y:2)", line, ...(!file ? ["}"] : []), ""].join("\n");
    const library = "nui 1\nexport module Other() {\n point ExternalPoint = coordinate(x:90,y:91)\n export { ExternalPoint }\n}\n";
    await setupNative(source, source.indexOf("<?>"), "<?>", async ({doc, host, patches}) => {
      const native = doc as unknown as vscode.TextDocument;
      const rows = await vi.waitFor(() => {
        const current = (mocks.diagnosticCollections.find(x => x.name === "nuinuiCAD")?.entries.get(native.uri.toString()) ?? []) as vscode.Diagnostic[];
        expect(current.length).toBeGreaterThan(0);
        return current;
      });
      expect(rows.map(row => [row.code, row.severity, row.message, doc.offsetAt(row.range.start), doc.offsetAt(row.range.end)]))
        .toEqual(expected);
      if (file) {
        const state = host.diagnosticsStateFor(native);
        if (state.status !== "current" || state.owner !== "multi-document") throw Error("no exact formal graph");
        const c = state.snapshot.compiled;
        if (!c?.moduleRuntimeContext) throw Error("no saved input authority");
        const formal = state.snapshot.formalOutput?.compiled ?? compileDslDocument(source, {
          sourcePurpose: "formal-output", stagedRootScalarReferenceRoles: true,
          moduleRuntimeContext: c.moduleRuntimeContext,
          ...(c.statementMap?.statementIdByStatementIndex ? {assignedStatementIds: c.statementMap.statementIdByStatementIndex} : {})
        });
        expect(formal.document).toBeNull();
        expect(formal.unassignedReferenceDraft).toBeUndefined();
        expect(formal.diagnostics.some(row => row.severity === "error")).toBe(true);
      }
      expect(patches).toEqual([]);
      expect(doc.getText()).toBe(source);
    }, undefined, undefined, library);
  });
  it.each([
    "line Trial = segment(start: <?>, end: Rail)",
    "point Trial = offset(from: <?>, dx: 1/0, dy: 0)",
    "transformCopy Drop(startPoint: A, parts:[Top: <?>, Other: Missing])",
    "extract Trial(source: <?>, parts:[Part: Missing..end])"
  ])("#2693 Example without a local Module rejects ineligible sites %s",async line=>{
    const source=["nui 1","example {","point A = coordinate(x:1,y:2)",
      "line Rail = segment(start:(0,0),end:(10,0))",line,"}",""].join("\n");
    await setupNative(source,source.indexOf("<?>"),"<?>",async({host,doc,proof,patches})=>{
      expect(await host.unassignedReferencePickSemanticSnapshotFor(doc as unknown as vscode.TextDocument,proof.to)).toBeNull();
      expect(patches).toEqual([]);expect(doc.getText()).toBe(source);
    });
  });

  it.each(["if (true) {\npoint Trial = offset(from: <?>, dx:1,dy:0)\n}","namespace D1 {\nnamespace D2 {\nnamespace D3 {\npoint Trial = offset(from: <?>, dx:1,dy:0)\n}\n}\n}"])(
    "#2693 migrated Example scope %s",async line=>{
      const source=["nui 1","example {","point A = coordinate(x:1,y:2)","line Rail = segment(start:(0,0),end:(10,0))",line,"}",""].join("\n");
      await setupNative(source,source.indexOf("<?>"),"<?>",async({doc,host,proof,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,rust,currentCompleted,undo})=>{
        expect(await host.unassignedReferencePickSemanticSnapshotFor(doc as unknown as vscode.TextDocument,proof.to)).not.toBeNull();
        const idle=pickListenerCount();const request=await runAndWaitForPickStart().then(m=>{if(!m?.graphSnapshot||m.graphSnapshot.result.status!=="started")throw Error("No migrated Example scope Pick");return m;});
        const result=request.graphSnapshot!.result;expect(result.candidateReferences).toContainEqual({base:"A"});
        const retired=waitForPickRetirement(idle);await emit(result);await emit({...result,status:"confirmed",resultKind:"geometry",references:[{base:"A"}]});await retired;
        expect(patches).toEqual([{...proof,text:"A"}]);const filled=source.replace("<?>","A");expect(doc.getText()).toBe(filled);
        const complete=await currentCompleted(filled),native=evaluationPayloadToResult(await rust.evaluate(complete.document.elements,buildEvaluationOptions({compiledDocument:complete,evaluationLimitIndex:undefined})));
        expect(native.errors).toEqual([]);expect([...native.computedGeometry.values()].find(row=>row.name==="Trial")).toMatchObject({kind:"point",x:2,y:2});
        await undo();expect(doc.getText()).toBe(source);
      });
    });
  it.each([false,true])("#2916 independent Example construction markers reverse=%s",async reverse=>{
    const source=["nui 1","example {","point A=coordinate(x:1,y:2)","point B=coordinate(x:11,y:2)","point Trial=offset(from:<?>,dx:1,dy:0)","line Also=segment(start:<?>,end:A)","}"].join("\n");
    await setupNative(source,source.indexOf("<?>"),"<?>",async rig=>{
      let expected=source,last:number|undefined;const edits:typeof rig.patches=[];
      for(const name of reverse?["Also","Trial"]:["Trial","Also"]){
        const at=expected.indexOf("<?>",expected.indexOf(name)),anchor=rig.doc.positionAt(at),active=rig.doc.positionAt(at+3);
        Object.assign(rig.editor.selection,{anchor,active,start:anchor,end:active,isEmpty:false});rig.editor.selections=[rig.editor.selection];await rig.acknowledge();
        const current=await rig.currentDraftAt(at);expect(current.compiled.graphUnassignedReferenceTargets?.size).toBe(2-edits.length);
        const idle=rig.pickListenerCount();const req=await rig.runAndWaitForPickStart().then(m=>{if(!m?.graphSnapshot||m.graphSnapshot.result.status!=="started"||m.requestId===last)throw Error("No independent Example marker Pick");return m;});
        last=req.requestId;const result=req.graphSnapshot!.result,pick=name==="Trial"?"A":"B";expect(result.candidateReferences).toContainEqual({base:pick});
        const retired=rig.waitForPickRetirement(idle);await rig.emit(result);await rig.emit({...result,status:"confirmed",resultKind:"geometry",references:[{base:pick}]});await retired;
        expected=expected.slice(0,at)+pick+expected.slice(at+3);edits.push({from:at,to:at+3,text:pick});expect(rig.doc.getText()).toBe(expected);expect(rig.patches).toEqual(edits);
      }
      const completed=await rig.currentCompleted(expected),native=evaluationPayloadToResult(await rig.rust.evaluate(completed.document.elements,buildEvaluationOptions({compiledDocument:completed,evaluationLimitIndex:undefined})));
      expect(native.errors).toEqual([]);expect([...native.computedGeometry.values()].find(row=>row.name==="Trial")).toMatchObject({kind:"point",x:2,y:2});
      expect([...native.computedGeometry.values()].find(row=>row.name==="Also")).toMatchObject({kind:"line",start:{x:11,y:2},end:{x:1,y:2}});
      await rig.undo();await rig.undo();expect(rig.doc.getText()).toBe(source);
    });
  });

  // These old Example fixtures originally admitted only ordinary same-Group
  // names, open paths, and one marker. The common source owner admits every
  // exact statically addressable drawable, including qualified sibling/root
  // and derived endpoints. Census independently from the real native draft
  // geometry, compiler lexical IDs and the geometric interval kernel; never
  // take the production candidate list, names or guessed value as the oracle.
  const expectDocumentMeasurementCandidates=(compiled:CompiledDslDocument,execution:LastGoodDslDocument,
    geometries:readonly ComputedGeometry[],references:readonly CanonicalGeometrySourceReference[],range:{from:number;to:number})=>{
    const measurement=compiled.unassignedReferenceDraft?.measurementSource;
    const namespace=compiled.sourceLexicalNamespace;
    const owner=measurement&&compiled.statementMap?.statementIndexByStatementId?.get(measurement.scalarId);
    const slot=measurement?.slots.find(slot=>slot.range.from===range.from&&slot.range.to===range.to);
    if(!measurement||measurement.definitionId||!namespace||owner===undefined||!slot)throw Error("missing exact common measurement fixture");
    const points=new Map<string,ComputedPoint>(),paths=new Map<string,ComputedGeometry>();
    for(const geometry of geometries){
      const identity=sourceOwnerForRuntimeElementId(execution,geometry.elementId);
      if(identity?.kind!=="ordinary")continue;
      const path=lexicalReferencePathToDeclaration(namespace,owner,identity.sourceStatementId);
      if(!path||path.declaration.kind!=="geometry")continue;
      expect(compiled.sourceElementsByStatementIndex.get(path.declaration.statementIndex)?.id).toBe(geometry.elementId);
      const spelling=formatDslReferencePath(path.path);
      if(geometry.kind==="point")points.set(spelling,geometry);
      else if(geometry.kind==="line"||geometry.kind==="polyline"){
        paths.set(spelling,geometry);
        points.set(spelling+"#start",geometry.start);points.set(spelling+"#end",geometry.end);
      }else if(geometry.kind!=="text"&&geometry.kind!=="image")throw Error(`unexpected geometry kind in simple lexical fixture: ${geometry.kind}`);
    }
    const candidates=slot.geometryInterface==="path"?paths:points;
    const expected=[...candidates].flatMap(([spelling,value])=>{
      if(measurement.builtin!=="pathDistance")return [spelling];
      const tuple=new Map(measurement.fixedOperands.map(operand=>[operand.ordinal,
        (operand.geometryInterface==="path"?paths:points).get(operand.source)]));
      tuple.set(slot.structuredSlot!.index,value);
      const choices=(ordinal:number)=>tuple.has(ordinal)?[tuple.get(ordinal)]:[...(ordinal===0?paths:points).values()];
      const feasible=choices(0).some(line=>line&&choices(1).some(first=>first?.kind==="point"&&
        choices(2).some(second=>second?.kind==="point"&&pathDistance(line,first,second).ok)));
      return feasible?[spelling]:[];
    });
    expect(references.map(reference=>sourceReferenceText(reference,true)).sort()).toEqual(expected.sort());
    // A forged external/member or iteration reference cannot stand in for
    // an ordinary lexical owner even when its geometry has equal values.
    expect(references.every(reference=>!reference.authoredMember&&reference.occurrenceIndex===undefined)).toBe(true);
  };

  const completeRemainingDocumentMeasurementSlot=async(input:Parameters<Parameters<typeof setupNative>[3]>[0],source:string,chosen:string,
    previous:number,before:readonly ComputedGeometry[])=>{
    const {doc,editor,runAndWaitForPickStart,emit,patches,acknowledge,currentDraftAt,pickListenerCount,waitForPickRetirement,rust}=input;
    const from=source.indexOf("<?>"),to=from+3;
    expect(from).toBeGreaterThanOrEqual(0);expect(doc.getText()).toBe(source);
    const anchor=doc.positionAt(from),active=doc.positionAt(to);
    Object.assign(editor.selection,{anchor,active,start:anchor,end:active,isEmpty:false});editor.selections=[editor.selection];
    await acknowledge();const snap=await currentDraftAt(from+1);
    expect(snap.compiled.document).toBeNull();
    const execution=snap.compiled.unassignedReferenceDraft?.compiled;
    if(!execution||!isLastGoodDslDocument(execution))throw Error("no next private native execution");
    const evaluation=evaluationPayloadToResult(await rust.evaluate(execution.document.elements,buildEvaluationOptions({compiledDocument:execution,evaluationLimitIndex:undefined})));
    expect(evaluation.errors).toEqual([]);expect([...evaluation.computedGeometry.values()]).toEqual(before);
    const idle=pickListenerCount();
    const request=await runAndWaitForPickStart().then(latest=>{
      if(latest?.graphSnapshot?.result.status!=="started"||latest.requestId===previous)throw Error("no next exact Pick request");return latest;});
    const pick=request.graphSnapshot!.result;if(pick.status!=="started")throw Error("next draft rejected");
    expect(request.targetProof).toMatchObject({range:{from,to},oldText:"<?>"});
    expectDocumentMeasurementCandidates(snap.compiled,execution,[...evaluation.computedGeometry.values()],pick.candidateReferences,{from,to});
    const selected=pick.candidateReferences.find(reference=>sourceReferenceText(reference,true)===chosen);expect(selected).toBeDefined();
    await emit(pick);const retired=waitForPickRetirement(idle);await emit({...pick,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
    const done=source.slice(0,from)+chosen+source.slice(to);
    expect(patches.at(-1)).toEqual({from,to,text:chosen});expect(doc.getText()).toBe(done);return done;
  };

  const exampleDistanceLayouts = ([0, 1, 2] as const).flatMap(ordinal =>
    ([0, 1, 2] as const).flatMap(depth => (["none", "definition", "instance"] as const).map(local => ({
      mode: `position${ordinal}-depth${depth}-${local}`, ordinal, depth, local, outcome: "complete" as const
    }))));
  const examplePolylineLayouts = [
    ...exampleDistanceLayouts.filter(layout => layout.local !== "none").map(layout => ({ ...layout, mode: `polyline-${layout.mode}` })),
    { mode: "no-local-polyline-candidate", ordinal: 0, depth: 1, local: "none", outcome: "complete" },
    { mode: "polyline-no-local-fixed", ordinal: 1, depth: 1, local: "none", outcome: "complete" },
    { mode: "polyline-indirect-consumer", ordinal: 0, depth: 1, local: "instance", outcome: "complete" },
    { mode: "polyline-line-downstream", ordinal: 1, depth: 2, local: "definition", outcome: "complete" },
    { mode: "polyline-arithmetic-downstream", ordinal: 2, depth: 0, local: "instance", outcome: "complete" },
    { mode: "polyline-scalar-downstream", ordinal: 0, depth: 2, local: "definition", outcome: "complete" },
    { mode: "polyline-invalid-reader", ordinal: 0, depth: 2, local: "definition", outcome: "no-write" },
    { mode: "polyline-invalid-scalar-only", ordinal: 0, depth: 2, local: "definition", outcome: "no-write" },
    { mode: "polyline-near-seam", ordinal: 0, depth: 2, local: "definition", outcome: "complete" },
    { mode: "example-import-path", ordinal: 0, depth: 0, local: "none", outcome: "complete" },
    { mode: "example-import-first", ordinal: 1, depth: 1, local: "none", outcome: "complete" },
    { mode: "example-import-second", ordinal: 2, depth: 2, local: "none", outcome: "complete" },
    { mode: "polyline-first-interior", ordinal: 1, depth: 1, local: "definition", outcome: "complete" },
    { mode: "polyline-second-interior", ordinal: 2, depth: 2, local: "definition", outcome: "complete" }
  ] as const;
  const exampleDistanceControls = ([
    "first-interior", "second-interior", "first-near", "second-near", "off-line", "first-off-line", "off-path", "no-reader", "outside-consumer", "complex-consumer", "indirect-consumer",
    "first-deep-stale", "first-foreign-fixed", "both-missing", "depth3", "dynamic", "cancel", "stale", "wrong",
    "source", "foreign-fixed-point", "no-used-import", "foreign-point", "foreign-bare", "duplicate", "mixed", "expression"
  ] as const).map(mode => ({
    mode,
    ordinal: mode === "off-path" ? 0 : mode.startsWith("first") ? 1 : 2,
    depth: mode === "depth3" ? 3 : mode === "first-deep-stale" ? 2 : 1,
    local: "none",
    outcome: mode === "both-missing" ? "multi-complete" : mode.endsWith("interior") || mode.endsWith("-near") ||
      ["no-reader","outside-consumer","complex-consumer","indirect-consumer","first-foreign-fixed","foreign-fixed-point","depth3","no-used-import","foreign-point"].includes(mode) ? "complete" :
      ["cancel", "stale", "first-deep-stale", "wrong", "source", "foreign-bare", "off-line", "first-off-line", "off-path"].includes(mode) ? "no-write" : "no-start"
  }));
  it.each([...exampleDistanceLayouts, ...examplePolylineLayouts, ...exampleDistanceControls])(
    "#2628 Example pathDistance filter $mode", async ({ mode, ordinal, depth, local, outcome }) => {
    const fixedName = mode.endsWith("foreign-fixed") || mode === "foreign-fixed-point" ? "RootPoint" : ordinal === 1 ? "B" : "A";
    const polyline = mode.startsWith("polyline-");
    const rail = polyline ? "Bent" : "Rail";
    const path = ordinal === 0 ? "<?>" : rail;
    const point1 = mode === "both-missing" || ordinal === 1 ? "<?>" : ordinal === 2 ? fixedName : "A";
    const point2 = ordinal === 2 ? "<?>" : ordinal === 1 ? fixedName : "B";
    const args = `point2: ${point2}, path: ${path}, point1: ${point1}`;
    const dynamic = mode === "dynamic";
    const derived = mode === "polyline-scalar-downstream" || mode === "polyline-arithmetic-downstream" || mode==="complex-consumer";
    const tailLine = mode === "polyline-line-downstream" || mode === "polyline-scalar-downstream";
    const chosen = mode === "foreign-point" ? "Other::Foreign" : mode === "no-local-polyline-candidate" ? "Bent" : mode === "polyline-near-seam" ? "NearSeam" : mode === "off-path" ? "InvalidRail" : mode.endsWith("off-line") ? "Off" : mode.endsWith("-near") ? "Near" : mode.endsWith("interior") ? polyline ? "InBend" : "Interior" : ordinal === 0 ? rail : ordinal === 1 ? "A" : "B";
    const measured = chosen==="NearSeam"?12:chosen==="Other::Foreign"?7:mode==="first-foreign-fixed"?0:mode==="no-local-polyline-candidate"?20:polyline ? chosen === "InBend" ? ordinal === 1 ? 5 : 15 : 20 : chosen === "Interior" || chosen === "Near" ? ordinal === 1 ? 9 : 3 : 12;
    const raw = [
      "nui 1", 'import "./lib.nui" as lib', ...(mode === "no-used-import" || mode.startsWith("example-import") ? [] : ["instance Saved = lib::Mark()"]),
      ...(local === "none" ? [] : ["module Local() {", "point Own = coordinate(x:71,y:8)", "export { Own: Own }", "}"]),
      "point RootPoint = coordinate(x:0,y:0)", "line RootRail = segment(start:(0,0),end:(12,0))",
      "example {", ...(mode.startsWith("example-import") ? ["instance Saved = lib::Mark()"] : []), ...(local === "instance" ? ["instance LocalExample = Local()"] : []),
      ...(depth ? ["point Parent = coordinate(x:7,y:0)"] : []),
      "namespace Other {", "point Foreign = coordinate(x:7,y:0)", "}",
      ...(dynamic ? ["if (true) {"] : []),
      ...Array.from({ length: depth }, (_, i) => i ? `namespace Deep${i} {` : "namespace Work {"),
      "point A = coordinate(x:0,y:0)", "point B = coordinate(x:12,y:0)", "point Interior = coordinate(x:3,y:0)",
      ...(polyline ? ["point K = coordinate(x:6,y:8)", "point InBend = coordinate(x:9,y:4)",
        "line Bent = polyline(points:[A,K,B], closed:false)", "line Closed = polyline(points:[A,K,B], closed:true)",
        ...(mode === "polyline-near-seam" ? ["line NearSeam = polyline(points:[A,B,(12,10),(0,10),(0,0.0000000005)], closed:false)"] : [])]
        : ["line Rail = segment(start:A,end:B)",
          ...(mode === "no-local-polyline-candidate" ? ["line Bent = polyline(points:[A,(6,8),B], closed:false)"] : [])]), "point Off = coordinate(x:6,y:2)",
      "line InvalidRail = segment(start:(0,2),end:(12,2))", "line ShortRail = segment(start:(0,0),end:(2,0))",
      "line Looped = polyline(points:[A,B,A], closed:false)", "point Near = coordinate(x:3,y:0.00099)",
      "point JustOutside = coordinate(x:3,y:0.00101)",
      `const L: number = pathDistance(${args})${mode === "expression" ? " + 1" : ""}`,
      ...(mode === "polyline-scalar-downstream" ? ["const Shift: number = L + 1"] : []),
      ...(mode === "polyline-invalid-scalar-only" ? ["const Broken: number = 1 / (L - 20)"] : []),
      ...(mode === "no-reader" || mode === "outside-consumer" || mode === "polyline-invalid-scalar-only" ? [] :
        [`point Read = coordinate(x:${mode === "polyline-scalar-downstream" ? "Shift" : mode === "polyline-invalid-reader" ? "1/(L-20)" : mode === "complex-consumer" || derived ? "L+1" : "L"},y:42)`]),
      ...(mode.endsWith("indirect-consumer") ? ["point Tail = offset(from:Read,dx:1,dy:2)"] : []),
      ...(tailLine ? ["line Tail = segment(start: Read, end:(50,44))"] : []),
      "point Independent = coordinate(x:77,y:21)",
      ...(mode === "mixed" ? ["line Other = segment(start: <?>,end:B)"] : []),
      ...(mode === "duplicate" ? ["line Rail = segment(start:(0,0),end:(12,0))"] : []),
      ...Array.from({ length: depth + Number(dynamic) }, () => "}"),
      ...(mode === "outside-consumer" ? ["point Read = coordinate(x: Work::L,y:42)"] : []), "}", ""
    ].join("\n");
    await setupNative(raw, raw.indexOf("<?>"), "<?>", async input => {
      const {doc,host,rust,run,runAndWaitForPickStart,proof,replies,emit,patches,undo,savedPath,pickListenerCount,waitForPickRetirement,currentCompleted}=input;
      const native=doc as unknown as vscode.TextDocument;
      const diag=host.diagnosticsStateFor(native);
      if(diag.status!=="current" || diag.owner!=="multi-document") throw Error("no saved Graph");
      const view=async(c:LastGoodDslDocument)=>{
        const result=evaluationPayloadToResult(await rust.evaluate(c.document.elements,buildEvaluationOptions({compiledDocument:c,evaluationLimitIndex:undefined})));
        expect(result.errors).toEqual([]);
        return [...result.computedGeometry.values()];
      };
      const formal=diag.snapshot.formalOutput?.compiled;
      expect(formal?.unassignedReferenceDraft).toBeUndefined();
      if(!formal || !isLastGoodDslDocument(formal)) throw Error("no valid clean formal projection");
      const published=await view(formal);
      expect(published.map(g=>g.name).sort()).toEqual([...(mode==="no-used-import"||mode.startsWith("example-import")?[]:["Fixed"]),"RootPoint","RootRail"]);
      const snap=await host.unassignedReferencePickSemanticSnapshotFor(native,proof.to);
      const idleListenerCount = pickListenerCount();
      const request=outcome==="no-start"?undefined:await runAndWaitForPickStart();
      if (outcome === "no-start") {
        await run();
        expect(snap).toBeNull();
        expect(replies().some(m=>m.type==="referencePickStartRequest"&&m.graphSnapshot)).toBe(false);
        expect(patches).toEqual([]);return;
      }
      const projected=snap?.compiled.unassignedReferenceDraft?.compiled;
      if(!projected || !isLastGoodDslDocument(projected)) throw Error("no draft");
      const before=await view(projected);
      expect(before.map(g=>g.name)).not.toContain("Read");
      if (mode.startsWith("example-import")) expect(before.find(g=>g.name==="Fixed")).toBeDefined();
      else expect(before.find(g=>g.name==="Fixed")).toEqual(published.find(g=>g.name==="Fixed"));
      if(!request || request.graphSnapshot?.result.status!=="started") throw Error("no request");
      const pick=request.graphSnapshot!.result;
      if(pick.status!=="started")throw Error("not started");
      expect(pickListenerCount()).toBe(idleListenerCount + 1);
      expect(request.targetProof).toMatchObject({range:proof,oldText:"<?>",expectedGeometryInterface: ordinal === 0 ? "path" : "point"});
      expectDocumentMeasurementCandidates(snap!.compiled,projected,before,pick.candidateReferences,proof);
      const found=pick.candidateReferences.find(r=>sourceReferenceText(r,true)===chosen);
      if (mode.endsWith("off-line") || mode === "off-path") expect(found).toBeUndefined();
      else expect(found).toBeDefined();
      await emit(pick);const retired=waitForPickRetirement(idleListenerCount);
      if(mode.endsWith("stale")) await writeFile(savedPath,(await readFile(savedPath,"utf8"))+"// stale\n");
      if(mode==="source") { doc.setSourceText(raw+"// stale\n"); doc.version++; emitDocumentChange(doc); }
      if (mode === "cancel") await emit({ ...pick, status: "canceled" });
      await emit({...pick,status:"confirmed",resultKind:"geometry",references:[mode==="wrong"?{base:"Rail"}:mode==="foreign-bare"?{base:"Foreign"}:found ?? {base:chosen}]});
      await retired;
      if (outcome === "no-write") {
        expect(doc.getText()).toBe(mode === "source" ? raw + "// stale\n" : raw);
        expect(patches).toEqual([]);
        return;
      }
      expect(patches).toEqual([{...proof,text:chosen}]);
      let done=raw.replace("<?>",chosen);expect(doc.getText()).toBe(done);
      if(outcome==="multi-complete"){
        done=await completeRemainingDocumentMeasurementSlot(input,done,"A",pick.requestId,before);expect(patches).toHaveLength(2);
      }
      const completed=await currentCompleted(done);
      const scalar = completed.bindingAnalysis?.catalog.bindings.find(item => item.name === "L");
      expect(scalar).toBeDefined();
      const frame = evaluationPayloadToResult(await rust.evaluate(completed.document.elements,
        buildEvaluationOptions({ compiledDocument: completed, evaluationLimitIndex: undefined })));
      expect(frame.errors).toEqual([]);
      expect(frame.computedScalarBindings?.get(scalar!.id)).toMatchObject({
        status: "ok", value: { kind: "number", value: measured }
      });
      const after = [...frame.computedGeometry.values()];
      if (mode !== "no-reader") expect(after.find(g=>g.name==="Read")).toMatchObject({kind:"point",x:measured+Number(derived),y:42});
      if (mode.endsWith("indirect-consumer")) expect(after.find(g=>g.name==="Tail")).toMatchObject({kind:"point",x:measured+1,y:44});
      if (tailLine) expect(after.find(g=>g.name==="Tail")).toMatchObject({kind:"line",start:{x:measured+Number(derived),y:42},end:{x:50,y:44}});
      expect(after.filter(g=>g.name!=="Read"&&(!(tailLine||mode.endsWith("indirect-consumer"))||g.name!=="Tail"))).toEqual(before);
      const completedDiagnostics = host.diagnosticsStateFor(native);
      if (completedDiagnostics.status !== "current" || completedDiagnostics.owner !== "multi-document") {
        throw Error("no completed saved Graph");
      }
      const completedFormal = completedDiagnostics.snapshot.formalOutput?.compiled;
      if (!completedFormal || !isLastGoodDslDocument(completedFormal)) throw Error("no completed formal projection");
      expect(await view(completedFormal)).toEqual(published);
      await undo();if(outcome==="multi-complete")await undo();expect(doc.getText()).toBe(raw);
    });
  });
  const examplePointDistanceLayouts = ([1, 2] as const).flatMap(ordinal =>
    ([0, 1, 2] as const).flatMap(depth => (["none", "definition", "instance"] as const).map(local => ({
      mode: `position${ordinal}-depth${depth}-${local}`, ordinal, depth, local, outcome: "complete" as const
    }))));
  const examplePointDistanceControls = ([
    "saved-module-facade", "saved-module-facade-stale", "saved-record-facade", "used-saved-record-type", "used-saved-record", "shadow-branch", "shadow-text", "shadow-instance", "shadow-record", "independent-literal", "wrong-reader-other-axis", "first-interior", "second-interior", "first-example-import", "second-multiline", "wrong-fixed-kind", "no-reader", "outside-consumer", "complex-consumer", "indirect-consumer",
    "first-deep-stale", "first-foreign-fixed", "both-missing", "depth3", "dynamic", "cancel", "stale", "wrong",
    "source", "foreign-fixed-point", "no-used-import", "foreign-point", "foreign-bare", "duplicate", "mixed", "expression"
  ] as const).map(mode => ({
    mode,
    ordinal: mode.startsWith("first") ? 1 : 2,
    depth: mode === "depth3" ? 3 : mode === "first-deep-stale" ? 2 : 1,
    local: "none",
    outcome: mode==="both-missing" ? "multi-complete" : mode.endsWith("interior") || ["saved-module-facade", "saved-record-facade", "used-saved-record-type", "used-saved-record", "first-example-import", "second-multiline", "no-reader", "independent-literal","outside-consumer","complex-consumer","indirect-consumer","first-foreign-fixed","foreign-fixed-point","depth3","no-used-import","foreign-point"].includes(mode) ? "complete" :
      ["cancel", "stale", "saved-module-facade-stale", "first-deep-stale", "wrong", "source", "foreign-bare"].includes(mode) ? "no-write" : "no-start"
  }));
  it.each([...examplePointDistanceLayouts, ...examplePointDistanceControls])(
    "#2628 Example distance family $mode", async ({ mode, ordinal, depth, local, outcome }) => {
    const fixed = ordinal === 1 ? "B" : "A";
    const fixedName = mode.endsWith("foreign-fixed") || mode === "foreign-fixed-point" ? "RootPoint" :
      mode === "wrong-fixed-kind" ? "Rail" : fixed;
    const args = mode === "both-missing" ? "<?>, <?>" : ordinal === 1 ? `<?>, ${fixedName}` : `${fixedName}, <?>`;
    const importedInExample = mode === "first-example-import";
    const isRecord = ["used-saved-record", "used-saved-record-type", "saved-record-facade"].includes(mode);
    const isFacade = mode.startsWith("saved-") && mode.includes("-facade");
    const rootInstance = mode !== "no-used-import" && !isRecord && !importedInExample;
    const importedCoordinate = !isRecord ? ["point RootPoint = coordinate(x:0,y:0)"] :
      mode === "used-saved-record-type" ? ["const cfg: lib::Config? = none", "point RootPoint = coordinate(x:cfg?.x ?? 31,y:0)"] :
        ["const cfg: lib::Config = lib::Config(x:31)", "point RootPoint = coordinate(x:cfg.x,y:0)"];
    const initializer = mode === "second-multiline" ? `distance(\n    ${fixedName},\n    <?>,\n  )` : `distance(${args})`;
    const dynamic = mode === "dynamic";
    const chosen = mode==="both-missing"?"A":mode==="foreign-point"?"Other::Foreign":mode.endsWith("interior") ? "Interior" : fixed === "B" ? "A" : "B";
    const measured = mode==="foreign-point"?7:mode==="first-foreign-fixed"?0:chosen === "Interior" ? ordinal === 1 ? Math.sqrt(97) : 5 : 12;
    const raw = [
      "nui 1", 'import "./lib.nui" as lib', ...(rootInstance ? ["instance Saved = lib::Mark()"] : []),
      ...(mode === "shadow-instance" ? ["module Reader(V: number) {", "point Extra = coordinate(x:V,y:17)", "}"] : []),
      ...(local === "none" ? [] : ["module Local() {", "point Own = coordinate(x:71,y:8)", "export { Own: Own }", "}"]),
      ...(mode.startsWith("shadow-") ? ["const L: number = 1"] : []),
      ...importedCoordinate, "line RootRail = segment(start:(0,0),end:(12,0))",
      "example {", ...(importedInExample ? ["instance Saved = lib::Mark()"] : []), ...(local === "instance" ? ["instance LocalExample = Local()"] : []),
      ...(depth ? ["point Parent = coordinate(x:7,y:0)"] : []),
      "namespace Other {", "point Foreign = coordinate(x:7,y:0)", "}",
      ...(dynamic ? ["if (true) {"] : []),
      ...Array.from({ length: depth }, (_, i) => i ? `namespace Deep${i} {` : "namespace Work {"),
      "point A = coordinate(x:0,y:0)", "point B = coordinate(x:12,y:0)", "point Interior = coordinate(x:3,y:4)",
      "line Rail = segment(start:A,end:B)", "point Off = coordinate(x:6,y:2)",
      `const L: number = ${initializer}${mode === "expression" ? " + 1" : ""}`,
      ...(mode === "no-reader" || mode === "outside-consumer" ? [] :
        [`point Read = coordinate(x:${mode === "complex-consumer" ? "L+1" : "L"},y:${mode === "wrong-reader-other-axis" ? "MissingHere" : "42"})`]),
      ...(mode === "shadow-branch" ? ["if (L < 2) {", "point BranchPoint = coordinate(x:4,y:5)", "}"] : []),
      ...(mode === "shadow-text" ? ['text Label = label(text: "${L}", anchor:A)'] : []),
      ...(mode === "shadow-instance" ? ["instance LocalReader = Reader(V:L)"] : []),
      ...(mode === "shadow-record" ? ["const cfg: lib::Config = lib::Config(x:L)", "point Configured = coordinate(x:cfg.x,y:17)"] : []),
      ...(mode === "independent-literal" ? ['text Label = label(text: "L", anchor:A)'] : []),
      ...(mode === "indirect-consumer" ? ["point Tail = offset(from:Read,dx:1,dy:2)"] : []),
      "point Independent = coordinate(x:77,y:21)",
      ...(mode === "mixed" ? ["line Other = segment(start: <?>,end:B)"] : []),
      ...(mode === "duplicate" ? ["line Rail = segment(start:(0,0),end:(12,0))"] : []),
      ...Array.from({ length: depth + Number(dynamic) }, () => "}"),
      ...(mode === "outside-consumer" ? ["point Read = coordinate(x: Work::L,y:42)"] : []), "}", ""
    ].join("\n");
    await setupNative(raw, raw.indexOf("<?>"), "<?>", async input => {
      const {doc,host,rust,run,runAndWaitForPickStart,proof,replies,emit,patches,undo,savedPath,currentCompleted,pickListenerCount,waitForPickRetirement}=input;
      const native=doc as unknown as vscode.TextDocument;
      const diag=host.diagnosticsStateFor(native);
      if(diag.status!=="current" || diag.owner!=="multi-document") throw Error("no saved Graph");
      const view=async(c:LastGoodDslDocument)=>{
        const result=evaluationPayloadToResult(await rust.evaluate(c.document.elements,buildEvaluationOptions({compiledDocument:c,evaluationLimitIndex:undefined})));
        expect(result.errors).toEqual([]);
        return [...result.computedGeometry.values()];
      };
      const formal=diag.snapshot.formalOutput?.compiled;
      expect(formal?.unassignedReferenceDraft).toBeUndefined();
      if(!formal || !isLastGoodDslDocument(formal)) throw Error("no valid clean formal projection");
      const published=await view(formal);
      expect(published.map(g=>g.name).sort()).toEqual([...(rootInstance ? ["Fixed"] : []),"RootPoint","RootRail"]);
      if (isRecord) expect(published.find(shape => shape.name === "RootPoint")).toMatchObject({kind:"point",x:31,y:0});
      const snap=await host.unassignedReferencePickSemanticSnapshotFor(native,proof.to);
      const idleListenerCount=pickListenerCount();
      const request=outcome==="no-start"?undefined:await runAndWaitForPickStart();
      if (outcome === "no-start") {
        await run();
        expect(snap).toBeNull();
        expect(replies().some(m=>m.type==="referencePickStartRequest"&&m.graphSnapshot)).toBe(false);
        expect(patches).toEqual([]);return;
      }
      const projected=snap?.compiled.unassignedReferenceDraft?.compiled;
      if(!projected || !isLastGoodDslDocument(projected)) throw Error("no draft");
      const before=await view(projected);
      expect(before.map(g=>g.name)).not.toContain("Read");
      const savedPoint = before.find(geometry => geometry.name === "Fixed");
      if (importedInExample) expect(savedPoint).toMatchObject({ kind: "point", x: 31, y: 41 });
      else expect(savedPoint).toEqual(published.find(geometry => geometry.name === "Fixed"));
      if(!request || request.graphSnapshot?.result.status!=="started") throw Error("no request");
      const pick=request.graphSnapshot!.result;
      if(pick.status!=="started")throw Error("not started");
      expect(request.targetProof).toMatchObject({range:proof,oldText:"<?>",expectedGeometryInterface:"point"});
      expectDocumentMeasurementCandidates(snap!.compiled,projected,before,pick.candidateReferences,proof);
      const found=pick.candidateReferences.find(r=>sourceReferenceText(r,true)===chosen);
      expect(found).toBeDefined();
      await emit(pick);const retired=waitForPickRetirement(idleListenerCount);
      if (mode.endsWith("stale")) {
        const changedPath = isFacade ? join(dirname(savedPath), "original.nui") : savedPath;
        await writeFile(changedPath, (await readFile(changedPath, "utf8")) + "// stale\n");
      }
      if(mode==="source") { doc.setSourceText(raw+"// stale\n"); doc.version++; emitDocumentChange(doc); }
      if (mode === "cancel") await emit({ ...pick, status: "canceled" });
      await emit({...pick,status:"confirmed",resultKind:"geometry",references:[mode==="wrong"?{base:"Rail"}:mode==="foreign-bare"?{base:"Foreign"}:found!]});
      await retired;
      if (outcome === "no-write") {
        expect(patches).toEqual([]);
        return;
      }
      expect(patches).toEqual([{...proof,text:chosen}]);
      let done=raw.replace("<?>",chosen);expect(doc.getText()).toBe(done);
      if(outcome==="multi-complete"){
        done=await completeRemainingDocumentMeasurementSlot(input,done,"B",pick.requestId,before);expect(patches).toHaveLength(2);
      }
      const c = await currentCompleted(done);
      const scalar = c.bindingAnalysis?.catalog.bindings.find(item => item.name === "L");
      expect(scalar).toBeDefined();
      const frame = evaluationPayloadToResult(await rust.evaluate(c.document.elements,
        buildEvaluationOptions({ compiledDocument: c, evaluationLimitIndex: undefined })));
      expect(frame.errors).toEqual([]);
      expect(frame.computedScalarBindings?.get(scalar!.id)).toMatchObject({
        status: "ok", value: { kind: "number", value: measured }
      });
      const after = [...frame.computedGeometry.values()];
      if (mode !== "no-reader") expect(after.find(g=>g.name==="Read")).toMatchObject({kind:"point",x:measured+Number(mode==="complex-consumer"),y:42});
      if(mode==="indirect-consumer")expect(after.find(g=>g.name==="Tail")).toMatchObject({kind:"point",x:measured+1,y:44});
      expect(after.filter(g=>g.name!=="Read"&&(mode!=="indirect-consumer"||g.name!=="Tail"))).toEqual(before);
      const completedDiagnostics = host.diagnosticsStateFor(native);
      if (completedDiagnostics.status !== "current" || completedDiagnostics.owner !== "multi-document") {
        throw Error("no completed saved Graph");
      }
      const completedFormal = completedDiagnostics.snapshot.formalOutput?.compiled;
      if (!completedFormal || !isLastGoodDslDocument(completedFormal)) throw Error("no completed formal projection");
      expect(await view(completedFormal)).toEqual(published);
      await undo();if(outcome==="multi-complete")await undo();expect(doc.getText()).toBe(raw);
    }, undefined, undefined,
      isFacade ? ['nui 1', 'import "./original.nui" as upstream', `export upstream::${isRecord ? "Config" : "Mark"}`, ""].join("\n") : library,
      isFacade ? dir => writeFile(join(dir, "original.nui"), library) : undefined);
  });
  const exampleCoordinateReceiverSource = (statement: string, options: {
    saved?: boolean; localModule?: boolean; group?: boolean; secondMarker?: boolean;
  } = {}) => [
    "nui 1", ...(options.saved === false ? [] : ['import "./lib.nui" as lib']),
    "point A = coordinate(x: -20, y: -30)",
    "point RootOnly = coordinate(x: 99, y: 97)",
    ...(options.localModule ? ["module Unused() {", "point Local = coordinate(x: 3, y: 4)", "}"] : []),
    "example {",
    "point A = coordinate(x: 3, y: 4)",
    "point B = coordinate(x: 8, y: 9)",
    "namespace Other {", "point NestedOnly = coordinate(x: 18, y: 19)", "}",
    ...(options.group ? ["namespace Nested {", statement, "}"] : [statement]),
    "point After = offset(from: Measured, dx: 2, dy: 3)",
    "point ScalarAfter = coordinate(x: After#x + 1, y: After#y)",
    ...(options.secondMarker ? ["line OtherLine = segment(start: <?>, end: B)"] : []),
    ...(options.saved === false ? [] : ["instance Saved = lib::Mark()"]), "}", ""
  ].join("\n");

  const exampleCoordinateReceiver = "point Measured = coordinate(x: <?>#y, y: 11) // untouched";

  const yCoordinateReceiver = "point Measured = coordinate(x: 11, y: <?>#x) // untouched";

  const receiverCases = [
    { mode: "select A", selection: "A", expected: { x: 3, y: 4 } },
    { mode: "select B", selection: "B", expected: { x: 8, y: 9 } },
    { mode: "foreign file owner", selection: "RootOnly" },
    { mode: "foreign Example Group", selection: "Other::NestedOnly" },
    { mode: "dependent point", selection: "After" },
    { mode: "forged selector replacement", selection: "A" },
    { mode: "receiver overwritten", selection: "A" },
    { mode: "stale Source", selection: "A" },
    { mode: "cancel", selection: "A" },
    { mode: "stale saved import at selection", selection: "A" },
    { mode: "stale saved import during Rust", selection: "A" },
    { mode: "missing exact Rust point ID", selection: "A" },
    { mode: "wrong Rust coordinate value", selection: "A" },
    { mode: "wrong fixed-axis Rust value", selection: "A" }
  ];
  const receiverCasesWithAxis = (["x", "y"] as const).flatMap(axis => receiverCases.map(test => ({
    ...test, axis, selector: axis === "x" ? "y" as const : "x" as const, depth: 0, localModule: false
  })));
  const staticCoordinateReceivers = ([0, 1, 2, 3, 5] as const).flatMap(depth => (["x", "y"] as const).flatMap(axis =>
    (["x", "y"] as const).map(selector => ({
      mode: `local Module depth ${depth}, #${selector}`,
      selection: depth === 1 ? "B" : "A",
      expected: depth === 1 ? { x: 8, y: 9 } : { x: 3, y: 4 },
      axis, selector, depth, localModule: true
    }))));
  const instanceCoordinateReceiver = {
    mode: "unrelated local instance does not add a candidate", selection: "B",
    expected: { x: 8, y: 9 }, axis: "y" as const, selector: "y" as const,
    depth: 1, localModule: true, instantiateLocal: true
  };
  const staticReceiverControls = ["parent scope", "sibling scope", "wrong Rust coordinate value", "stale saved import during Rust", "cancel"].map(mode => ({
    mode: `local depth two: ${mode}`, selection: mode === "parent scope" ? "Parent" : mode === "sibling scope" ? "Other::NestedOnly" : "A",
    expected: undefined, axis: "x" as const, selector: "x" as const, depth: 2, localModule: true, control: mode
  }));
  it.each([...receiverCasesWithAxis, ...staticCoordinateReceivers, instanceCoordinateReceiver, ...staticReceiverControls])(
    "#2628 registers the Example-only coordinate receiver on $axis: $mode", async input => {
    const { selection, expected, axis, selector, depth, localModule } = input;
    const mode = "control" in input && typeof input.control === "string" ? input.control : input.mode;
    const suffix = `#${selector}`;
    const receiver = axis === "x" ? `point Measured = coordinate(x: <?>${suffix}, y: 11) // untouched`
      : `point Measured = coordinate(x: 11, y: <?>${suffix}) // untouched`;
    let source = exampleCoordinateReceiverSource(receiver, { localModule });
    if (depth) source = source
      .replace("example {\n", `example {\npoint Parent = coordinate(x:32,y:41)\n${"namespace Nested {\n"}${Array.from({length:depth-1},(_,i)=>"namespace Deep"+(i?i+1:"")+" {\n").join("")}`)
      .replace("namespace Other {\npoint NestedOnly = coordinate(x: 18, y: 19)\n}\n", "")
      .replace('instance Saved = lib::Mark()', `${"}\n".repeat(depth)}namespace Other {\npoint NestedOnly = coordinate(x:18,y:19)\n}\ninstance Saved = lib::Mark()`);
    const instantiateLocal = "instantiateLocal" in input && input.instantiateLocal;
    if (instantiateLocal) source = source.replace("instance Saved = lib::Mark()", "instance LocalExample = Unused()\ninstance Saved = lib::Mark()");
    const point = expected && { x: axis === "x" ? expected[selector] : 11, y: axis === "y" ? expected[selector] : 11 };
    await setupNative(source, source.indexOf("<?>"), "<?>", async ({ doc, host, proof, runAndWaitForPickStart, replies, patches, rust, emit, undo, savedPath, currentCompleted, pickListenerCount, waitForPickRetirement }) => {
      const native = doc as unknown as vscode.TextDocument;
      const diagnostic = host.diagnosticsStateFor(native);
      if (diagnostic.status !== "current" || diagnostic.owner !== "multi-document") throw Error("Expected current saved graph");
      const graph = diagnostic.snapshot.graph;
      expect(graph.valid).toBe(true);
      expect(diagnostic.snapshot.formalOutput?.compiled?.document?.elements.map(element => element.name))
        .toEqual(["A", "RootOnly"]);

      const semantic = await host.unassignedReferencePickSemanticSnapshotFor(native, proof.to);
      const draft = semantic?.compiled.unassignedReferenceDraft;
      if (!draft || !isLastGoodDslDocument(draft.compiled)) throw Error("Expected exact Example coordinate draft");
      expect(draft.compiled.moduleRuntimeContext?.graph.dependencyFingerprints).toBe(graph.dependencyFingerprints);

      const evaluate = async (compiled: LastGoodDslDocument) => {
        const evaluated = evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,
          buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined })));
        expect(evaluated.errors).toEqual([]);
        return [...evaluated.computedGeometry.entries()];
      };
      const withheld = new Set(["Measured", "After", "ScalarAfter"]);
      const formalBefore = diagnostic.snapshot.formalOutput?.compiled;
      if (!formalBefore || !isLastGoodDslDocument(formalBefore)) throw Error("Expected independent formal graph");
      const formalRust = point && await evaluate(formalBefore);
      const before = point && await evaluate(draft.compiled);
      if (before) {
        expect(before.map(([, geometry]) => geometry.name).sort()).toEqual(["A", "A", "B", "Fixed", ...(instantiateLocal ? ["Local"] : []), "NestedOnly", ...(depth ? ["Parent"] : []), "RootOnly"]);
        expect(before.find(([, geometry]) => geometry.name === "Fixed")?.[1]).toMatchObject({ x: 31, y: 41 });
      }

      const idle = pickListenerCount();
      const session = await runAndWaitForPickStart().then(request=>{
        const result = request?.graphSnapshot?.result;
        if (request?.mode !== "target-bound" || result?.status !== "started") throw Error("Expected registered coordinate receiver Pick");
        expect(request.targetProof).toMatchObject({ range: proof, oldText: "<?>", expectedGeometryInterface: "point" });
        return result;
      });
      expect(session.candidateReferences.map(reference => sourceReferenceText(reference, true)).sort()).toEqual(["A", "B"]);
      await emit(session);
      const retired = waitForPickRetirement(idle);

      const expectedSource = mode === "stale Source" ? source.replace("// untouched", "// newer Source")
        : mode === "receiver overwritten" ? source.replace("<?>", "B") : source;
      if (expectedSource !== source) {
        doc.setSourceText(expectedSource);
        doc.version++;
        emitDocumentChange(doc);
      }
      const changeDependency = async () => writeFile(savedPath, (await readFile(savedPath, "utf8")).replace("31,y:41", "77,y:41"));
      if (mode === "stale saved import at selection") await changeDependency();
      const interveneDuringRust = ["missing exact Rust point ID", "stale saved import during Rust",
        "wrong Rust coordinate value", "wrong fixed-axis Rust value"].includes(mode);
      let reachedRust = false;
      if (interveneDuringRust) mocks.evaluateRust = async input => {
        const result = await rust.evaluateInput(input);
        const receiver = input.elements.find(element => element.name === "Measured");
        if (!receiver) return result;
        expect(result.computedGeometry.find(shape => shape.elementId === receiver.id))
          .toMatchObject({ kind: "point", x: axis === "x" ? (selector === "x" ? 3 : 4) : 11, y: axis === "y" ? (selector === "x" ? 3 : 4) : 11 });
        reachedRust = true;
        if (mode === "stale saved import during Rust") {
          await changeDependency();
          return result;
        }
        if (mode === "missing exact Rust point ID") {
          return { ...result, computedGeometry: result.computedGeometry.filter(shape => shape.elementId !== receiver.id) };
        }
        const wrongAxis = mode === "wrong Rust coordinate value" ? axis : axis === "x" ? "y" : "x";
        return { ...result, computedGeometry: result.computedGeometry.map(shape =>
          shape.kind === "point" && shape.elementId === receiver.id ? { ...shape, [wrongAxis]: shape[wrongAxis] + 1 } : shape) };
      };
      const errorsBefore = mocks.showErrorMessage.mock.calls.length;
      if (mode === "cancel") {
        await emit({ ...session, status: "canceled" });
        await retired;
      }
      await emit({ ...session, status: "confirmed", resultKind: "geometry", references: [{
        base: mode === "forged selector replacement" ? selection + suffix : selection
      }] });

      await retired;
      if (!point) {
        if (interveneDuringRust) {
          expect(reachedRust && (patches.length > 0 || mocks.showErrorMessage.mock.calls.length > errorsBefore ||
            replies().some(reply => reply.type === "referencePickCancelRequest"))).toBe(true);
        }
        expect(patches).toEqual([]);
        expect(doc.getText()).toBe(expectedSource);
        return;
      }
      expect(patches).toEqual([{ ...proof, text: selection }]);
      const completed = source.replace("<?>", selection);
      expect(doc.getText()).toBe(completed);
      const compiled = await currentCompleted(completed);
      const after = await evaluate(compiled);
      const finalState = host.diagnosticsStateFor(native);
      if (finalState.status !== "current" || finalState.owner !== "multi-document") throw Error("Expected completed graph");
      const formalAfter = finalState.snapshot.formalOutput?.compiled;
      if (!formalAfter || !isLastGoodDslDocument(formalAfter)) throw Error("Expected unchanged formal graph");
      expect(await evaluate(formalAfter)).toEqual(formalRust);
      expect(after.find(([, geometry]) => geometry.name === "Measured")?.[1]).toMatchObject(point);
      expect(after.find(([, geometry]) => geometry.name === "After")?.[1]).toMatchObject({ x: point.x + 2, y: point.y + 3 });
      expect(after.find(([, geometry]) => geometry.name === "ScalarAfter")?.[1]).toMatchObject({ x: point.x + 3, y: point.y + 3 });
      expect(after.filter(([, geometry]) => !geometry.name || !withheld.has(geometry.name))).toEqual(before);
      await undo();
      expect(doc.getText()).toBe(source);
    });
  });

  it.each([
    ["another selector", "point Measured = coordinate(x: <?>#x, y: 11)", {}],
    ["another axis", "point Measured = coordinate(x: 11, y: <?>#y)", {}],
    ["a computed fixed axis", "point Measured = coordinate(x: <?>#y, y: 5 + 6)", {}],
    ["a non-finite literal", "point Measured = coordinate(x: <?>#y, y: 1e999)", {}],
    ["a compound x expression", "point Measured = coordinate(x: <?>#y + 3, y: 11)", {}],
    ["a computed fixed x axis", "point Measured = coordinate(x: 5 + 6, y: <?>#x)", {}],
    ["a non-finite fixed x literal", "point Measured = coordinate(x: 1e999, y: <?>#x)", {}],
    ["a compound y expression", "point Measured = coordinate(x: 11, y: <?>#x + 3)", {}],
    ["a y receiver in an Example Group", yCoordinateReceiver, { group: true }],
    ["a y receiver without saved imports", yCoordinateReceiver, { saved: false }],
    ["a y receiver and a second marker", yCoordinateReceiver, { secondMarker: true }],
    ["an Example Group", exampleCoordinateReceiver, { group: true }],
    ["no saved import", exampleCoordinateReceiver, { saved: false }],
    ["a second marker", exampleCoordinateReceiver, { secondMarker: true }],
    ["a condition with a local Module", exampleCoordinateReceiver, { localModule: true, outside: "conditional" }]
  ] as const)("#2628 does not admit an Example coordinate receiver for %s", async (_mode, statement, options) => {
    // Group fixtures need a qualified consumer; keep it valid if the receiver
    // is completed so rejection does not accidentally depend on another error.
    const original = exampleCoordinateReceiverSource(statement, options);
    const source = "group" in options ? original.replace("from: Measured", "from: Nested::Measured") :
      "outside" in options ? original.replace(exampleCoordinateReceiver,
        "if (true) {\n" + exampleCoordinateReceiver)
        .replace("instance Saved = lib::Mark()", "}".repeat(1).split("").join("\n") +
          "\ninstance Saved = lib::Mark()") : original;
    await setupNative(source, source.indexOf("<?>"), "<?>", async ({ doc, host, proof, run, replies, patches }) => {
      expect(await host.unassignedReferencePickSemanticSnapshotFor(doc as unknown as vscode.TextDocument, proof.to)).toBeNull();
      await run();
      expect(replies().some(message => message.type === "referencePickStartRequest" && message.graphSnapshot)).toBe(false);
      expect(patches).toEqual([]);
      expect(doc.getText()).toBe(source);
    });
  });

  it.each([
    { axis: "x", selector: "#x", coordinate: "x: <?>#x, y: 11", expected: {x: 8, y: 11} },
    { axis: "y", selector: "#y", coordinate: "x: 11, y: <?>#y", expected: {x: 11, y: 9} },
    { axis: "x", selector: "angle operand 1", coordinate: "x: angle(<?>, A), y: 11", expected: {x: 225, y: 11} },
    { axis: "y", selector: "angle operand 2", coordinate: "x: 11, y: angle(A, <?>)", expected: {x: 11, y: 45} },
    ...([false, true] as const).map(example => ({
      axis: "x", selector: `distance operand 1 (Example=${example})`, coordinate: "x: distance(<?>, A), y: 11",
      expected: {x: 5, y: 11}, distanceExample: example
    }))
  ])("#2628 resumes the saved static coordinate receiver on $axis with $selector", async ({ coordinate, expected, ...route }) => {
    const distanceCase = "distanceExample" in route;
    const example = !distanceCase || route.distanceExample;
    const directory = realpathSync(await mkdtemp(join(tmpdir(), "nui-2628-coordinate-reopen-")));
    const root = join(directory, "root.nui");
    const source = [
      "nui 1", 'import "./lib.nui" as lib', ...(example ? ["module Unused() {", "point Local = coordinate(x:64,y:19)", "}", "example {"] : []),
      "namespace Work {", "namespace Detail {",
      "point A = coordinate(x:3,y:4)", distanceCase ? "point B = coordinate(x:6,y:8)" : "point B = coordinate(x:8,y:9)",
      `point Measured = coordinate(${coordinate})`, "point After = offset(from:Measured,dx:2,dy:3)",
      "}", "}", "instance Saved = lib::Mark()", ...(example ? ["}"] : []), ""
    ].join("\n");
    const savedSource = source.replace("point Measured", "// saved before finishing the reference\n  point Measured");
    const start = async (rig: Pick<Parameters<Parameters<typeof setupNative>[3]>[0],"runAndWaitForPickStart">) => {
      return rig.runAndWaitForPickStart().then(message=>{
        const pick = message?.graphSnapshot?.result;
        if (message?.mode !== "target-bound" || pick?.status !== "started") throw Error("Expected an exact coordinate receiver Pick");
        return { message, pick };
      });
    };
    let original: TestDocument | undefined;
    try {
      await setupNative(source, source.indexOf("<?>"), "<?>", async rig => {
        original = rig.doc;
        const idle = rig.pickListenerCount();
        const { pick } = await start(rig);
        await rig.emit(pick);
        const retired = rig.waitForPickRetirement(idle);
        await rig.emit({ ...pick, status: "canceled" });
        await retired;
        expect(rig.patches).toEqual([]);
        rig.doc.setSourceText(savedSource);
        rig.doc.version++;
        emitDocumentChange(rig.doc);
        await writeFile(root, rig.doc.getText());
      }, directory, root);

      const reopened = await readFile(root, "utf8");
      expect(reopened).toBe(savedSource);
      expect(reopened.indexOf("<?>")).not.toBe(source.indexOf("<?>"));
      await setupNative(reopened, reopened.indexOf("<?>"), "<?>", async rig => {
        expect(rig.doc).not.toBe(original);
        expect(rig.doc.uri.toString()).toBe(original?.uri.toString());
        const idle = rig.pickListenerCount();
        const { message, pick } = await start(rig);
        expect(message.targetProof).toMatchObject({range:rig.proof,oldText:"<?>",expectedGeometryInterface:"point"});
        expect(pick.candidateReferences.map(reference => reference.base).sort()).toEqual(["A", "B"]);
        const chosen = pick.candidateReferences.find(reference => reference.base === "B")!;
        await rig.emit(pick);
        const retired = rig.waitForPickRetirement(idle);
        await rig.emit({ ...pick, status: "confirmed", resultKind: "geometry", references: [chosen] });
        await retired;
        expect(rig.patches).toEqual([{ ...rig.proof, text: "B" }]);
        const complete = reopened.replace("<?>", "B");
        expect(rig.doc.getText()).toBe(complete);
        const compiled = await rig.currentCompleted(complete);
        const outcome = evaluationPayloadToResult(await rig.rust.evaluate(compiled.document.elements,
          buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined })));
        expect(outcome.errors).toEqual([]);
        const geometry = [...outcome.computedGeometry.values()];
        expect(geometry.find(item => item.name === "Measured")).toMatchObject(expected);
        expect(geometry.find(item => item.name === "After")).toMatchObject({ x: expected.x + 2, y: expected.y + 3 });
        await rig.undo();
        expect(rig.doc.getText()).toBe(reopened);
      }, directory, root);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }, 15_000);

  const exampleCoordinateAngleCases = [0, 1, 2].flatMap(depth => (["x", "y"] as const).flatMap(axis =>
    ([0, 1] as const).map(operand => ({ depth, axis, operand, mode: "successful" }))
  ));
  it.each([
    ...exampleCoordinateAngleCases,
    ...exampleCoordinateAngleCases.filter(({ depth }) => depth > 0).map(entry => ({ ...entry, mode: "qualified fixed" })),
    ...["bad Rust angle", "bad fixed axis", "stale import", "cancel", "forged point"].map(mode =>
      ({ depth: 2, axis: "x" as const, operand: 1, mode }))
  ])("#2628 picks the static Example coordinate angle in Group depth $depth on $axis operand $operand ($mode)", async ({ depth, axis, operand, mode }) => {
      const fixed = mode === "qualified fixed" ? (depth === 2 ? "Work::Detail::A" : "Work::A") : "A";
      const expression = operand === 0 ? `angle(<?>, ${fixed})` : `angle(${fixed}, <?>)`;
      const coordinate = axis === "x" ? `x: ${expression}, y: 11` : `x: 11, y: ${expression}`;
      const angle = operand === 0 ? 270 : 90;
      const point = axis === "x" ? { x: angle, y: 11 } : { x: 11, y: angle };
      const source = [
        "nui 1", 'import "./lib.nui" as lib', "point Independent = coordinate(x:42,y:14)",
        "module Unused() {", "point Local = coordinate(x:64,y:19)", "}",
        "example {", ...(depth ? ["namespace Work {"] : []), ...(depth === 2 ? ["namespace Detail {"] : []),
        "point A = coordinate(x:3,y:4)", "point B = coordinate(x:3,y:9)",
        `point Measured = coordinate(${coordinate}) // keep`, "point After = offset(from:Measured,dx:2,dy:3)",
        ...Array.from({ length: depth }, () => "}"), "instance Saved = lib::Mark()", "}", ""
      ].join("\n");
      await setupNative(source, source.indexOf("<?>"), "<?>", async ({ doc, host, proof, runAndWaitForPickStart, replies, patches, rust, emit, undo, savedPath, currentCompleted, pickListenerCount, waitForPickRetirement }) => {
        const native = doc as unknown as vscode.TextDocument;
        const semantic = await host.unassignedReferencePickSemanticSnapshotFor(native, proof.to);
        const draft = semantic?.compiled.unassignedReferenceDraft?.compiled;
        if (!draft || !isLastGoodDslDocument(draft)) throw Error("Expected the typed Example coordinate angle draft");
        const evaluate = async (compiled: LastGoodDslDocument) => {
          const result = evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,
            buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined })));
          expect(result.errors).toEqual([]);
          return [...result.computedGeometry.values()];
        };
        const before = await evaluate(draft);
        expect(before.map(shape => shape.name).sort()).toEqual(["A", "B", "Fixed", "Independent"]);
        const formal = async () => {
          const state = host.diagnosticsStateFor(native);
          if (state.status !== "current" || state.owner !== "multi-document") throw Error("Expected current Example graph");
          const compiled = state.snapshot.formalOutput?.compiled;
          if (!compiled || !isLastGoodDslDocument(compiled)) throw Error("Expected independent formal output");
          return evaluate(compiled);
        };
        const formalBefore = await formal();
        expect(formalBefore.map(shape => shape.name)).toEqual(["Independent"]);
        const idle = pickListenerCount();
        const request=await runAndWaitForPickStart();
        expect(request.targetProof).toMatchObject({ range: proof, oldText: "<?>", expectedGeometryInterface: "point" });
        const session=request.graphSnapshot!.result;
        expect(session.candidateReferences.map(reference => sourceReferenceText(reference,true)).sort()).toEqual(["A","B","Independent"]);
        const selected = session.candidateReferences.find(reference => reference.base === "B")!;
        await emit(session);
        const retired = waitForPickRetirement(idle);
        if (mode === "cancel") {
          await emit({ ...session, status: "canceled" });
          await retired;
        }
        if (mode === "stale import") await writeFile(savedPath, (await readFile(savedPath, "utf8")).replace("31,y:41", "77,y:41"));
        const corrupted = mode === "bad Rust angle" || mode === "bad fixed axis";
        let checked = false;
        const errors = mocks.showErrorMessage.mock.calls.length;
        if (corrupted) mocks.evaluateRust = async input => {
          const result = await rust.evaluateInput(input);
          const receiver = input.elements.find(element => element.name === "Measured");
          if (!receiver) return result;
          checked = true;
          const key = mode === "bad Rust angle" ? axis : axis === "x" ? "y" : "x";
          return { ...result, computedGeometry: result.computedGeometry.map(shape =>
            shape.kind === "point" && shape.elementId === receiver.id ? { ...shape, [key]: shape[key] + 1 } : shape) };
        };
        await emit({ ...session, status: "confirmed", resultKind: "geometry",
          references: mode === "forged point" ? [{ base: "After" }] : [selected] });
        await retired;
        if (mode !== "successful" && mode !== "qualified fixed") {
          if (corrupted) expect(checked && (patches.length > 0 ||
            mocks.showErrorMessage.mock.calls.length > errors ||
            replies().some(message => message.type === "referencePickCancelRequest"))).toBe(true);
          expect(patches).toEqual([]);
          expect(doc.getText()).toBe(source);
          return;
        }
        expect(patches).toEqual([{ ...proof, text: "B" }]);
        const complete = source.replace("<?>", "B");
        expect(doc.getText()).toBe(complete);
        const compiled = await currentCompleted(complete);
        const after = await evaluate(compiled);
        expect(await formal()).toEqual(formalBefore);
        expect(after.find(shape => shape.name === "Measured")).toMatchObject(point);
        expect(after.find(shape => shape.name === "After")).toMatchObject({ x: point.x + 2, y: point.y + 3 });
        expect(after.filter(shape => shape.name !== "Measured" && shape.name !== "After")).toEqual(before);
        await undo();
        expect(doc.getText()).toBe(source);
      },undefined,undefined,undefined,undefined,mode.startsWith("bad ")?undefined:{nativeTransition:true});
    },60000);

  it.each([
    ["two operands missing", "angle(<?>, <?>)", { localModule: true }],
    ["compound axis", "2 + angle(<?>, A)", { localModule: true }],
    ["unresolved fixed point", "angle(<?>, Missing)", { localModule: true }],
    ["root fixed point", "angle(<?>, RootOnly)", { localModule: true }],
    ["qualified sibling fixed point", "angle(<?>, Other::NestedOnly)", { localModule: true }],
    ["qualified property instead of a point", "angle(<?>, Other::NestedOnly#x)", { localModule: true }],
    ["no local Module", "angle(<?>, A)", {}],
    ["without saved imports", "angle(<?>, A)", { localModule: true, saved: false }],
    ["second marker", "angle(<?>, A)", { localModule: true, secondMarker: true }]
  ] as const)("#2628 checks static Example coordinate angle admission for %s", async (reason, expression, options) => {
    const source = exampleCoordinateReceiverSource(`point Measured = coordinate(x: ${expression}, y: 11)`, options);
    await setupNative(source, source.indexOf("<?>"), "<?>", async input => {
      const {doc,host,proof,run,replies,patches}=input;
      if(["two operands missing","root fixed point","qualified sibling fixed point","no local Module","without saved imports"].includes(reason)){
        const expected=reason==="root fixed point"?Math.atan2(88,91)*180/Math.PI:
          reason==="qualified sibling fixed point"||reason==="two operands missing"?45:reason==="compound axis"?227:225;
        await proveMigratedParameterAdmission(input,source,reason==="two operands missing"?["A","B"]:["B"],"Measured",false,actual=>{
          const point=[...actual.computedGeometry.values()].find(g=>g.name==="Measured");
          if(point?.kind!=="point")throw Error("missing measured point");
          expect(point.x).toBeCloseTo(expected,10);expect(point.y).toBe(11);
          expect([...actual.computedGeometry.values()].find(g=>g.name==="After")).toMatchObject({kind:"point",x:point.x+2,y:14});
        });return;
      }
      expect(await host.unassignedReferencePickSemanticSnapshotFor(doc as unknown as vscode.TextDocument, proof.to)).toBeNull();
      await run();
      expect(replies().some(message => message.type === "referencePickStartRequest" && message.graphSnapshot)).toBe(false);
      expect(patches).toEqual([]);
      expect(doc.getText()).toBe(source);
    });
  });

  const coordinateDistanceCases = ([false, true] as const).flatMap(example =>
    [0, 1, 2].flatMap(depth => (["x", "y"] as const).flatMap(axis =>
      ([0, 1] as const).map(operand => ({ example, depth, axis, operand, mode: "successful" })))));
  it.each([
    ...coordinateDistanceCases,
    ...([false, true] as const).flatMap(example => ["qualified fixed", "bad Rust distance", "bad fixed axis",
      "stale import", "stale source", "cancel", "forged point", "different point", "foreign candidate", "large distance"].map(mode =>
        ({ example, depth: 2, axis: "x" as const, operand: 1, mode })))
  ])("#2628 coordinate distance in example=$example Group $depth axis $axis operand $operand ($mode)", async ({ example, depth, axis, operand, mode }) => {
    const fixed = mode === "qualified fixed" ? "Work::Detail::A" : "A";
    const expression = operand === 0 ? `distance(<?>, ${fixed})` : `distance(${fixed}, <?>)`;
    const coordinate = axis === "x" ? `x: ${expression}, y: 11` : `x: 11, y: ${expression}`;
    const chosen = mode === "different point" ? "C" : mode==="foreign candidate"?"Other::Foreign":"B";
    const expected = mode === "large distance" ? 7753244.473815596 : chosen === "C" ? 3 : mode==="foreign candidate"?Math.sqrt(77*77+8*8):5;
    const point = axis === "x" ? { x: expected, y: 11 } : { x: 11, y: expected };
    const source = [
      "nui 1", 'import "./lib.nui" as lib', "point Independent = coordinate(x:42,y:14)",
      ...(example ? ["module Unused() {", "point Local = coordinate(x:64,y:19)", "}", "example {"] : []),
      "namespace Other {", "point Foreign = coordinate(x:80,y:12)", "}",
      ...(depth ? ["namespace Work {"] : []), ...(depth === 2 ? ["namespace Detail {"] : []),
       "point A = coordinate(x:3,y:4)",
      mode === "large distance" ? "point B = coordinate(x:1234570.8,y:7654325.8)" : "point B = coordinate(x:6,y:8)",
      "point C = coordinate(x:3,y:7)",
      `point Measured = coordinate(${coordinate}) // keep`, "point After = offset(from:Measured,dx:2,dy:3)",
      ...Array.from({ length: depth }, () => "}"), "instance Saved = lib::Mark()", ...(example ? ["}"] : []), ""
    ].join("\n");
    await setupNative(source, source.indexOf("<?>"), "<?>", async ({ doc, host, proof, runAndWaitForPickStart, patches, rust, emit, undo, savedPath, pickListenerCount, waitForPickRetirement, currentCompleted }) => {
      const native = doc as unknown as vscode.TextDocument;
      const semantic = await host.unassignedReferencePickSemanticSnapshotFor(native, proof.to);
      const draft = semantic?.compiled.unassignedReferenceDraft?.compiled;
      if (!draft || !isLastGoodDslDocument(draft)) throw Error("Expected the typed coordinate distance draft");
      const evaluate = async (compiled: LastGoodDslDocument) => {
        const result = evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,
          buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined })));
        expect(result.errors).toEqual([]);
        return [...result.computedGeometry.values()];
      };
      const before = await evaluate(draft);
      expect(before.map(shape => shape.name).sort()).toEqual(["A", "B", "C", "Fixed", "Foreign", "Independent"]);
      const formal = () => {
        const state = host.diagnosticsStateFor(native);
        if (state.status !== "current" || state.owner !== "multi-document") throw Error("Expected current saved graph");
        const graph = state.snapshot.graph;
        const artifact = graph.nodes.get(graph.rootDocumentId)!.artifact;
        return state.snapshot.formalOutput?.compiled ?? compileDslDocument(doc.getText(), {
          sourcePurpose: "formal-output", stagedRootScalarReferenceRoles: true,
          preparsed: artifact.parsed, sourceRevision: graph.rootSource.sourceRevision,
          moduleRuntimeContext: state.snapshot.compiled?.moduleRuntimeContext,
          assignedStatementIds: artifact.statementIdByStatementIndex
        });
      };
      const unfinished = formal();
      expect(unfinished.unassignedReferenceDraft).toBeUndefined();
      if (example) {
        if (!isLastGoodDslDocument(unfinished)) throw Error("Expected independent formal output");
        expect((await evaluate(unfinished)).map(shape => shape.name)).toEqual(["Independent"]);
      } else {
        expect(unfinished.document).toBeNull();
        expect(unfinished.diagnostics.some(diagnostic => diagnostic.severity === "error")).toBe(true);
      }
      const idle = pickListenerCount();
      const request=await runAndWaitForPickStart();
      expect(request.targetProof).toMatchObject({ range: proof, oldText: "<?>", expectedGeometryInterface: "point" });
      const session=request.graphSnapshot!.result;
      expect(session.candidateReferences.map(reference => sourceReferenceText(reference,true)).sort())
        .toEqual(["A","B","C","Independent","Other::Foreign"]);
      const selected = session.candidateReferences.find(reference => reference.base === chosen)!;
      await emit(session);
      const retired = mode === "cancel" ? undefined : waitForPickRetirement(idle);
      if (mode === "cancel") await emit({ ...session, status: "canceled" });
      if (mode === "stale import") await writeFile(savedPath, (await readFile(savedPath, "utf8")).replace("31,y:41", "77,y:41"));
      if (mode === "stale source") {
        doc.setSourceText(source + "// changed while Pick was open\n");
        doc.version++;
        emitDocumentChange(doc);
      }
      const corrupted = mode.startsWith("bad ");
      let checked = false;
      if (corrupted) mocks.evaluateRust = async input => {
        const result = await rust.evaluateInput(input);
        const receiver = input.elements.find(element => element.name === "Measured");
        if (!receiver) return result;
        checked = true;
        const key = mode === "bad Rust distance" ? axis : axis === "x" ? "y" : "x";
        return { ...result, computedGeometry: result.computedGeometry.map(shape =>
          shape.kind === "point" && shape.elementId === receiver.id ? { ...shape, [key]: shape[key] + 1 } : shape) };
      };
      await emit({ ...session, status: "confirmed", resultKind: "geometry",
        references: mode === "forged point" ? [{ base: "After" }] : [selected] });
      await retired;
      if (mode !== "successful" && mode !== "qualified fixed" && mode !== "different point" && mode !== "foreign candidate" && mode !== "large distance") {
        if (corrupted) expect(checked).toBe(true);
        expect(patches).toEqual([]);
        expect(doc.getText()).toBe(mode === "stale source" ? source + "// changed while Pick was open\n" : source);
        return;
      }
      expect(patches).toEqual([{ ...proof, text: chosen }]);
      const complete = source.replace("<?>", chosen);
      expect(doc.getText()).toBe(complete);
      const compiled = await currentCompleted(complete);
      const after = await evaluate(compiled);
      if (mode === "foreign candidate") {
        const fixedPoint = before.find(shape => shape.name === "A");
        const foreign = before.find(shape => shape.name === "Foreign");
        if (fixedPoint?.kind !== "point" || foreign?.kind !== "point") throw Error("Missing actual operand points");
        expect(fixedPoint).toMatchObject({ x: 3, y: 4 });
        expect(foreign).toMatchObject({ x: 80, y: 12 });
        const dx = foreign.x - fixedPoint.x;
        const dy = foreign.y - fixedPoint.y;
        // Independent native arithmetic witness, not JS hypot's platform rounding.
        const witness = compileDslDocument([
          "nui 1", `point Expected = coordinate(x:sqrt(${dx}*${dx}+${dy}*${dy}),y:11)`,
          "point Dependent = offset(from:Expected,dx:2,dy:3)", ""
        ].join("\n"));
        if (!isLastGoodDslDocument(witness)) throw Error("Expected independent distance witness");
        const witnessPoints = await evaluate(witness);
        const measured = witnessPoints.find(shape => shape.name === "Expected");
        const dependent = witnessPoints.find(shape => shape.name === "Dependent");
        if (measured?.kind !== "point" || dependent?.kind !== "point") throw Error("Missing witness geometry");
        expect(measured.x).toBe(expected);
        expect(after.find(shape => shape.name === "Measured")).toMatchObject({ x: measured.x, y: measured.y });
        expect(after.find(shape => shape.name === "After")).toMatchObject({ x: dependent.x, y: dependent.y });
      } else if (mode === "large distance") {
        const measured = after.find(shape => shape.name === "Measured");
        const dependent = after.find(shape => shape.name === "After");
        if (measured?.kind !== "point" || dependent?.kind !== "point") throw Error("Missing completed distance points");
        expect(measured.x).toBeCloseTo(expected, 8);
        expect(measured.y).toBe(11);
        expect(dependent.x).toBeCloseTo(expected + 2, 8);
        expect(dependent.y).toBe(14);
      } else {
        expect(after.find(shape => shape.name === "Measured")).toMatchObject(point);
        expect(after.find(shape => shape.name === "After")).toMatchObject({ x: point.x + 2, y: point.y + 3 });
      }
      expect(after.filter(shape => shape.name !== "Measured" && shape.name !== "After")).toEqual(before);
      const finalFormal = formal();
      if (!isLastGoodDslDocument(finalFormal)) throw Error("Expected final formal output");
      expect(await evaluate(finalFormal)).toEqual(example ? before.filter(shape => shape.name === "Independent") : after);
      await undo();
      expect(doc.getText()).toBe(source);
    },undefined,undefined,undefined,undefined,mode.startsWith("bad ")?undefined:{nativeTransition:true});
  },60000);

  it.each([
    ...([false, true] as const).flatMap(example => [
      "both operands", "both axes", "composite", "nonliteral axis", "unknown point", "foreign point",
      "path endpoint", "cyclic point", "other marker", "third Group", "condition", "without saved import"
    ].map(mode => ({ example, mode }))),
    { example: true, mode: "without local Module" },
    { example: false, mode: "Module body" }
  ])("#2628 checks coordinate distance admission in example=$example ($mode)", async ({ example, mode }) => {
    const expression = mode === "both operands" ? "distance(<?>, <?>)" :
      mode === "composite" ? "distance(<?>, A) + 1" :
        `distance(<?>, ${mode === "unknown point" ? "Missing" : mode === "foreign point" ? "Other::Foreign" :
          mode === "path endpoint" ? "Rail#start" : mode === "cyclic point" ? "After" : "A"})`;
    const y = mode === "both axes" ? "distance(A, <?>)" : mode === "nonliteral axis" ? "2 + 3" : "11";
    const depth = mode === "third Group" ? 3 : 1;
    const source = [
      "nui 1", ...(mode === "without saved import" ? [] : ['import "./lib.nui" as lib', "instance Saved = lib::Mark()"]),
      ...(example && mode !== "without local Module" ? ["module Unused() {", "point Local = coordinate(x:64,y:19)", "}"] : []),
      ...(example ? ["example {"] : mode === "Module body" ? ["module Owner() {"] : []),
      "namespace Other {", "point Foreign = coordinate(x:80,y:12)", "}",
      ...(mode === "condition" ? ["if (true) {"] : []),
      ...Array.from({ length: depth }, (_, i) => `namespace G${i} {`),
      "point A = coordinate(x:3,y:4)", "point B = coordinate(x:6,y:8)", "line Rail = segment(start:A,end:B)",
      `point Measured = coordinate(x: ${expression}, y: ${y})`,
      "point After = offset(from:Measured,dx:2,dy:3)",
      ...(mode === "other marker" ? ["point Also = offset(from:<?>,dx:1,dy:1)"] : []),
      ...Array.from({ length: depth + Number(mode === "condition") }, () => "}"),
      ...(example || mode === "Module body" ? ["}"] : []), ...(mode === "Module body" ? ["example {", "instance Trial = Owner()", "}"] : []), ""
    ].join("\n");
    await setupNative(source,source.indexOf("<?>"),"<?>",async input=>{
      const {doc,host,proof,run,replies,patches}=input;
      if(["both operands","composite","nonliteral axis","foreign point","path endpoint","third Group","without saved import","without local Module","Module body"].includes(mode)){
        const expected=mode==="composite"?6:mode==="foreign point"?Math.hypot(74,4):5;
        const yValue=mode==="nonliteral axis"?5:11;
        await proveMigratedParameterAdmission(input,source,mode==="both operands"?["A","B"]:["B"],"Measured",!example&&mode!=="Module body",actual=>{
          const point=[...actual.computedGeometry.values()].find(g=>g.name==="Measured");
          if(point?.kind!=="point")throw Error("missing measured point");
          expect(point.x).toBeCloseTo(expected,10);expect(point.y).toBe(yValue);
          expect([...actual.computedGeometry.values()].find(g=>g.name==="After")).toMatchObject({kind:"point",x:point.x+2,y:yValue+3});
        });return;
      }
      expect(await host.unassignedReferencePickSemanticSnapshotFor(doc as unknown as vscode.TextDocument, proof.to)).toBeNull();
      await run();
      expect(replies().some(message => message.type === "referencePickStartRequest" && message.graphSnapshot)).toBe(false);
      expect(patches).toEqual([]);
      expect(doc.getText()).toBe(source);
    });
  });

  const directPublicCases = [false, true].flatMap(saved => [
    ...(["copy", "extract"] as const).flatMap(form => [false, true].map(seed => ({ saved, form, seed, example: seed, depth: 1 }))),
    ...[false, true].flatMap(example => [0, 1, 2].map(depth =>
      ({ saved, form: "child" as const, seed: example || depth === 2, example, depth })))
  ]);
  it.each(directPublicCases)(
    "#2656 replaces a direct public member (saved=$saved form=$form example=$example depth=$depth existing public=$seed)",
  async ({ saved, form, seed, example, depth }) => {
    const strictLine = form === "child";
    const provider = strictLine ? [
      "module Child(X: number) {",
      "  line Rail = segment(start: (X, 10), end: (X+10, 10))", "  export { Rail }", "}",
      "export module Maker(X: number) {", "  instance Inner = Child(X: X)",
      "  transformCopy Guard(startPoint: (0, 0), parts: [Part: Inner.Rail])",
      "  export { Edge: Inner.Rail, PathOnly: Guard.Part }", "}"
    ] : [
      "export module Maker(X: number) {", "  namespace SourceGroup {",
      "    line Rail = segment(start: (X, 10), end: (X+10, 10))",
      form === "extract" ? "    extract Build(source: Rail, parts: [Part: start..end])"
        : "    transformCopy Build(startPoint: (0, 0), parts: [Part: Rail])",
      "  }", "  export { Edge: SourceGroup::Build.Part }", "}"
    ];
    const old = seed ? "A.Edge" : "Seed";
    const source = [
      "nui 1", 'import "./lib.nui" as lib', ...(saved ? [] : provider),
      ...(strictLine ? ["module Consumer(Trace: line) {", "  point Tip = offset(from: Trace#end, dx: 1, dy: 0)",
        "  export { Tip }", "}"] : []),
      ...(example ? ["example {"] : []), ...Array.from({ length: depth }, (_, index) => `namespace Level${index} {`),
      `instance A = ${saved ? "lib::" : ""}Maker(X: 11)`,
      `instance B = ${saved ? "lib::" : ""}Maker(X: 31)`,
      `if (false) {\ninstance Hidden = ${saved ? "lib::" : ""}Maker(X: 61)\n}`,
      "line Seed = segment(start: (1, 2), end: (4, 2))",
      strictLine ? `instance Use = Consumer(Trace: ${old})`
        : `transformCopy Use(startPoint: (0, 0), endPoint: (1, 0), parts: [Check: ${old}])`,
      strictLine ? "point BeforeAfter = offset(from: Use.Tip, dx: 0, dy: 0)"
        : "point BeforeAfter = offset(from: Use.Check#end, dx: 0, dy: 0)", ...Array.from({ length: depth }, () => "}"),
      ...(example ? ["}"] : []), ""
    ].join("\n");
    const libraryText = ["nui 1", ...(saved ? provider : ["export record Settings(value: number)"]), ""].join("\n");
    await setupNative(source, strictLine ? "Trace" : "Check", old, async ({ proof, doc, rust, emit, patches, undo, acknowledge, savedPath,currentCompleted:current,
      pickListenerCount,waitForPickRetirement,runAndWaitForPickStart }) => {
      const native = doc as unknown as vscode.TextDocument;
      const idle=pickListenerCount();
      const pointAfter = async (compiled: Awaited<ReturnType<typeof current>>, x: number, y: number) => {
        const result = evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,
          buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined })));
        expect(result.errors).toEqual([]);
        expect([...result.computedGeometry.values()].find(geometry => geometry.name === "BeforeAfter"))
          .toMatchObject({ kind: "point", x, y });
      };
      const original = await current(source);
      await pointAfter(original, seed ? 22 : 5, seed ? 10 : 2);
      const start = await runAndWaitForPickStart();
      expect(start.mode).toBe("target-bound");
      expect(start).toMatchObject({ targetProof: { range: proof, oldText: old, expectedGeometryInterface: strictLine ? "line" : "path" } });
      const started = start.graphSnapshot?.result ?? startVscodeReferencePickCanvasSession({
        request: start, compiled: original, source: { normalizedSource: source, sourceRevision: original.spans.sourceMap.sourceRevision },
        evaluation: evaluationPayloadToResult(await rust.evaluate(original.document.elements,
          buildEvaluationOptions({ compiledDocument: original, evaluationLimitIndex: undefined }))),
        evaluationIsCurrent: true, authoritativeDocumentUri: native.uri.toString(), authoritativeDocumentVersion: native.version
      }).result;
      if (started.status !== "started") throw new Error(`Valid seed did not start: ${started.status}`);
      const candidates = started.candidateReferences ?? [];
      for (const receiver of ["A", "B"]) {
        expect(candidates).toContainEqual({ base: `${receiver}::Edge`, authoredMember: { receiver, name: "Edge" } });
      }
      expect(candidates.some(ref => ref.authoredMember?.name === "Part" ||
        ref.authoredMember?.name === "Rail" || ref.authoredMember?.name === "PathOnly" || ref.authoredMember?.receiver === "Hidden")).toBe(false);
      if (seed) expect(start.initialDraftReferences).toEqual([{ base: "A::Edge", authoredMember: { receiver: "A", name: "Edge" } }]);
      const pick = candidates.find(ref => ref.authoredMember?.receiver === "B" && ref.authoredMember.name === "Edge")!;
      let active = started;
      const reopen = async () => {
        const previous = active.requestId;
        const fresh=(await runAndWaitForPickStart()).graphSnapshot?.result;
        if(fresh?.status!=="started"||fresh.requestId===previous)throw Error("No current reopened graph Pick");
        active=fresh;
      };
      if (saved && form === "copy" && seed) {
        const hiddenRetirement=waitForPickRetirement(idle);
        await emit(active);
        await emit({ ...active, status: "confirmed", resultKind: "geometry",
          references: [{ base: "Hidden::Edge", authoredMember: { receiver: "Hidden", name: "Edge" } }] });
        await hiddenRetirement;
        expect(patches).toEqual([]);
        await reopen();
        const canceledRetirement=waitForPickRetirement(idle);
        await emit(active);
        await emit({ ...active, status: "canceled" });
        await canceledRetirement;
        await emit({ ...active, status: "confirmed", resultKind: "geometry", references: [pick] });
        expect(patches).toEqual([]);
        await reopen();
      }
      const confirmedRetirement=waitForPickRetirement(idle);
      await emit(active);
      await emit({ ...active, status: "confirmed", resultKind: "geometry", references: [pick] });
      await confirmedRetirement;
      expect(patches).toEqual([{ ...proof, text: "B.Edge" }]);
      const changed = source.slice(0, proof.from) + "B.Edge" + source.slice(proof.to);
      await pointAfter(await current(changed), 42, 10);
      await undo();
      expect(doc.getText()).toBe(source);
      if (saved && form === "copy" && seed) {
        await current(source);
        await acknowledge();
        await reopen();
        const staleRetirement=waitForPickRetirement(idle);
        await emit(active);
        await writeFile(savedPath, libraryText.replace("X+10", "X+12"));
        await emit({ ...active, status: "confirmed", resultKind: "geometry", references: [pick] });
        await staleRetirement;
        expect(patches).toEqual([{ ...proof, text: "B.Edge" }]);
        expect(doc.getText()).toBe(source);
      }
    }, undefined, undefined, libraryText);
  });

  it.each([
    "before-start-proof", "during-apply", "canceled", "canceled-during-apply", "source-changed",
    "dependency-changed", "replaced", "foreign-envelope", "forged"
  ] as const)("#2749 orders the matching registered Pick request (%s)", async mode => {
    // Reserve the previous default 1s wait budget for remaining assertions
    // and teardown, inside the unchanged enclosing test timeout.
    const test = TestRunner.getCurrentTest();
    if (!test || !Number.isFinite(test.timeout)) throw Error("Missing registered test deadline");
    const entryDeadline = performance.now() + Math.max(0, test.timeout - 1_000);
    const source = [
      "nui 1", 'import "./lib.nui" as lib', "module Face() {",
      "  point Pub = coordinate(x:55,y:11)",
      "  point Hidden = coordinate(x:55,y:199)",
      "  export { Point: Pub }", "}", "example {",
      "  instance Demo = Face()", "  instance Saved = lib::Saved()",
      "  point A = coordinate(x:0,y:0)",
      "  line Trial = segment(start: <?>, end: A) // untouched",
      "  point Dependent = offset(from: Trial#start, dx: 0, dy: 0)", "}", ""
    ].join("\n");
    const dependency = "nui 1\nexport module Saved() {\n point P = coordinate(x:91,y:12)\n export { Point: P }\n}\n";
    const block = () => {
      let release!: () => void;
      const pending = new Promise<void>(resolve => { release = resolve; });
      return { pending, release };
    };
    await setupNative(source, source.indexOf("<?>"), "<?>", async ({
      runAndWaitForPickStart, replies, proof, host, doc, editor, panel, rust, emit, patches, savedPath, undo,
      pickListenerCount,waitForPickRetirement,currentCompleted
    }) => {
      const startedAfter = (previous?: number) => runAndWaitForPickStart().then(publication => {
        const result = publication.graphSnapshot?.result;
        if (result?.status !== "started" || result.requestId === previous) throw new Error("Missing matching registered Start");
        return result;
      });
      const candidateIn = (result: Awaited<ReturnType<typeof startedAfter>>) => {
        const choice = result.candidateReferences?.find(value => value.authoredMember?.receiver === "Demo" &&
          value.authoredMember.name === "Point");
        if (!choice) throw new Error("Missing exact exported point");
        return choice;
      };
      const confirmation = (result: Awaited<ReturnType<typeof startedAfter>>) => ({
        ...result, status: "confirmed", resultKind: "geometry", references: [candidateIn(result)]
      });
      const canceled = (id: number) => replies().some(message =>
        message.type === "referencePickCancelRequest" && message.requestId === id);
      const admitted = () => panel.reveal.mock.calls.some(args => args[0] === vscode.ViewColumn.Beside && args[1] === false);
      const idle=pickListenerCount();
      const started = await startedAfter();
      let retired=waitForPickRetirement(idle);
      const exactConfirm = confirmation(started);
      const startProof = block(), focusProof = block();
      // A registered command's async native proof can outlive emit().
      // Observe the real entry callbacks within one finite budget derived
      // from the unchanged enclosing test deadline.
      const entryEvent = () => {
        let enter!: () => void;
        let stop!: (error: Error) => void;
        const pending = new Promise<void>((resolve, reject) => { enter = resolve; stop = reject; });
        void pending.catch(() => undefined);
        return { pending, enter, stop };
      };
      const startEntered = entryEvent(), admissionEntered = entryEvent(), focusEntered = entryEvent();
      const awaitEntry = async (entry: ReturnType<typeof entryEvent>, stage: string) => {
        const failure = (reason: string) => Error(`Pick request ${started.requestId} ${reason} before ${stage}; ${JSON.stringify({
          canceled: canceled(started.requestId), version: doc.version, listeners: pickListenerCount(),
          errors: mocks.showErrorMessage.mock.calls
        })}`);
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          await Promise.race([
            entry.pending,
            retired.then(() => { throw failure("retired"); }),
            new Promise<never>((_resolve, reject) => {
              timer = setTimeout(() => reject(failure("entry deadline expired")), Math.max(0, entryDeadline - performance.now()));
            })
          ]);
        } finally {
          clearTimeout(timer);
        }
      };
      const originalReveal = panel.reveal.getMockImplementation() as ((...args: unknown[]) => unknown) | undefined;
      const observeReveal = function(this: unknown, ...args: unknown[]) {
        const result = originalReveal?.apply(this, args);
        if (args[0] === vscode.ViewColumn.Beside && args[1] === false) admissionEntered.enter();
        return result;
      };
      panel.reveal.mockImplementation(observeReveal);
      const lookup = host.languageSemanticSnapshotFor.bind(host);
      const holdLookup = trackMock(vi.spyOn(host, "languageSemanticSnapshotFor")).mockImplementationOnce(async current => {
        startEntered.enter();
        await startProof.pending;
        return lookup(current);
      });
      let cleaned = false;
      const cleanup = () => {
        if (cleaned) return;
        cleaned = true;
        const error = Error(`Pick request ${started.requestId} fixture ended before entry settled`);
        for (const entry of [startEntered, admissionEntered, focusEntered]) entry.stop(error);
        startProof.release();
        focusProof.release();
        if (panel.reveal.getMockImplementation() === observeReveal) panel.reveal.mockImplementation(originalReveal!);
        holdLookup.mockRestore();
      };
      const releaseCleanup = registerReleasingTestCleanup(cleanup);
      try {
        await emit(started);
        await awaitEntry(startEntered, "Start semantic lookup");
        expect(admitted()).toBe(false);
        if (mode === "forged") {
          await emit({ ...exactConfirm, references: [{ base: "Demo::Hidden", authoredMember: { receiver: "Demo", name: "Hidden" } }] });
          startProof.release();
          await vi.waitFor(() => expect(canceled(started.requestId)).toBe(true));
          expect(patches).toEqual([]);
          expect(doc.getText()).toBe(source);
          return;
        }
        if (mode === "during-apply" || mode === "source-changed" || mode === "canceled-during-apply") {
          startProof.release();
          await awaitEntry(admissionEntered, "Canvas admission");
          expect(admitted()).toBe(true);
          mocks.showTextDocument.mockImplementationOnce(async () => {
            focusEntered.enter();
            await focusProof.pending;
            return editor;
          });
          await emit(exactConfirm);
          await awaitEntry(focusEntered, "Source focus before apply");
          expect(pickListenerCount()).toBe(idle + 1);
          expect(canceled(started.requestId)).toBe(false);
          expect(mocks.showTextDocument.mock.calls.at(-1)?.[0]).toBe(doc);
          expect(patches).toEqual([]);
          if (mode === "canceled-during-apply") {
            const before = mocks.showTextDocument.mock.calls.length;
            await emit({ ...started, status: "canceled" });
            await vi.waitFor(() => expect(mocks.showTextDocument.mock.calls.length).toBeGreaterThan(before));
            focusProof.release();
            expect(patches).toEqual([]);
            expect(doc.getText()).toBe(source);
            return;
          }
          if (mode === "source-changed") {
            const changed = source + "// intervening edit\n";
            doc.setSourceText(changed); doc.version++; doc.isDirty = true;
            emitDocumentChange(doc);
            focusProof.release();
            await vi.waitFor(() => expect(canceled(started.requestId)).toBe(true));
            expect(patches).toEqual([]);
            expect(doc.getText()).toBe(changed);
            return;
          }
          await emit(exactConfirm);
          expect(patches).toEqual([]);
          focusProof.release();
        } else {
          if (mode === "foreign-envelope") {
            await emit({ ...exactConfirm, requestId: started.requestId + 1000 });
            await emit({ ...exactConfirm, documentUri: "file:///different.nui" });
          }
          await emit(exactConfirm);
          expect(patches).toEqual([]);
          if (mode === "before-start-proof") await emit(exactConfirm);
          if (mode === "canceled") {
            const before = mocks.showTextDocument.mock.calls.length;
            await emit({ ...started, status: "canceled" });
            await vi.waitFor(() => expect(mocks.showTextDocument.mock.calls.length).toBeGreaterThan(before));
            startProof.release();
            await emit(exactConfirm);
            expect(patches).toEqual([]);
            expect(doc.getText()).toBe(source);
            return;
          }
          if (mode === "dependency-changed") {
            await writeFile(savedPath, dependency.replace("x:91", "x:92"));
            startProof.release();
            await vi.waitFor(() => expect(canceled(started.requestId)).toBe(true));
            expect(patches).toEqual([]);
            expect(doc.getText()).toBe(source);
            return;
          }
          if (mode === "replaced") {
            const replacement = await startedAfter(started.requestId);
            expect(canceled(started.requestId)).toBe(true);
            await retired;
            retired=waitForPickRetirement(idle);
            await emit(exactConfirm);
            startProof.release();
            await emit(replacement);
            await emit(confirmation(replacement));
          } else startProof.release();
        }
        const expectedPatch = [{ ...proof, text: "Demo.Point" }];
        await retired;
        expect(patches).toEqual(expectedPatch);
        const next = source.slice(0, proof.from) + "Demo.Point" + source.slice(proof.to);
        expect(doc.getText()).toBe(next);
        const compiled = await currentCompleted(next);
        const evaluated = evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,
          buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined })));
        expect(evaluated.errors).toEqual([]);
        const trial = compiled.document.elements.find(element => element.name === "Trial");
        expect(trial && evaluated.computedGeometry.get(trial.id)).toMatchObject({
          kind: "line", start: { x: 55, y: 11 }, end: { x: 0, y: 0 }
        });
        await undo();
        expect(doc.getText()).toBe(source);
        await emit(exactConfirm);
        expect(patches).toEqual(expectedPatch);
      } finally {
        releaseCleanup();
        cleanup();
      }
    }, undefined, undefined, dependency);
  });

  it.each([["root-hole","segment"],["root-hole","offset"],["example-blank","segment"],["example-blank","offset"],["example-filled","segment"],["example-filled","offset"],["root-hole","parts"],["example-blank","parts"],["example-filled","parts"],["example-direct","parts"],["example-direct","segment"],["example-direct","offset"],["example-no-import","parts"],["example-fixed-public-direct","segment"],["example-fixed-public-group","segment"],["example-fixed-public-group","parts"],["example-fixed-public-group","offset"],["example-fixed-public-endpoint","segment"]] as const)("#2655 registered Example typed slot $0 / $1",async (mode,kind)=>{
    const isRoot=mode==="root-hole", noImport=mode==="example-no-import", direct=mode==="example-direct" || mode==="example-fixed-public-direct" || noImport, fixedPublic=mode.startsWith("example-fixed-public"), hole=mode!=="example-filled", old=hole?"<?>":kind==="parts"?"L":"A";
    const fixedReceiver = direct ? "Other" : "Two::Demo";
    const fixedPoint = fixedPublic ? fixedReceiver + (mode === "example-fixed-public-endpoint" ? ".Out#start" : ".Point") : "A";
    const line = kind === "parts"
      ? `  transformCopy Copy(startPoint: ${fixedPoint}, endPoint: ${fixedPoint}, parts: [Top: ${old}${fixedPublic ? `, Bottom: ${fixedReceiver}.Out` : ""}]) // untouched`
      : kind === "segment"
        ? `  line Trial = segment(start: ${old}, end: ${fixedPoint}) // untouched`
        : `  point Trial = offset(from: ${old}, dx: ${fixedPublic ? fixedReceiver + ".Point#x" : 1}, dy: -2) // untouched`;
    const source=[
      "nui 1", ...(noImport ? [] : ['import "./lib.nui" as lib']),
      "export module Face(X:number) {",
      "  point Pub = coordinate(x:X,y:11)", "  point Hidden = coordinate(x:X,y:199)", "  line Rail=segment(start: (X,31), end:(X+10,31))", "  export { Point: Pub, Out: Rail }", "}",
      ...(isRoot?[]:["example {"]),
      ...(direct ? ["instance Demo = Face(X:55)", "instance Other = Face(X:77)", "instance Third = Face(X:88)"] : [
        "namespace One {", "  instance Demo = Face(X:55)", "}",
        "namespace Two {", "  instance Demo = Face(X:77)", "}",
        "namespace Work {", "  instance Demo = Face(X:88)"
      ]), "  point A=coordinate(x:0,y:0)", ...(noImport ? [] : ["  instance Saved = lib::Other()"]), "  line L=segment(start:(0,30),end:(10,30))",
      line,
      ...(kind === "segment" ? ["point Dependent = offset(from: Trial#start, dx: 0, dy: 0)"]
        : kind === "offset" ? ["point Dependent = offset(from: Trial, dx: 0, dy: 0)"]
        : ["point Dependent = offset(from: Copy.Top#start, dx: 0, dy: 0)"]),
      ...(direct ? [] : ["}"]), ...(isRoot?[]:["}"]), ""
    ].join("\n");
    const dependency="nui 1\nexport module Other() {\n point P=coordinate(x:91,y:12)\n export { Point: P }\n}\n";
    const offset=source.indexOf(line)+line.indexOf(old);
    await setupNative(source,offset,old,async ({runAndWaitForPickStart,proof,host,doc,rust,emit,patches,savedPath,acknowledge,undo,pickListenerCount})=>{
      const nd=doc as unknown as vscode.TextDocument;
      const snapshot=await host.unassignedReferencePickSemanticSnapshotFor(nd,proof.to);
      const idleListenerCount = pickListenerCount();
      const request=await runAndWaitForPickStart().then(m=>{if(!m)throw Error("no registered request"); return m;});
      expect(request).toMatchObject({mode:"target-bound", targetProof:{range:proof,oldText:old,expectedGeometryInterface:kind==="parts"?"path":"point"}});
      const sem=await host.languageSemanticSnapshotFor(nd);
      if (hole) {
        expect(snapshot).not.toBeNull();
        expect(request.graphSnapshot?.result.status).toBe("started");
      }
      if (!isRoot && hole) {
        const diagnosis = host.diagnosticsStateFor(nd);
        const formal = noImport ? compileDslDocument(source, { sourcePurpose: "formal-output" })
          : diagnosis.status === "current" && diagnosis.owner === "multi-document" ? diagnosis.snapshot.formalOutput?.compiled : undefined;
        if (!formal) throw new Error("Expected independent formal projection");
        expect(formal.unassignedReferenceDraft).toBeUndefined();
        expect(formal.document?.elements).toEqual([]);
        expect(formal.diagnostics).toEqual([]);
        const projected = snapshot?.compiled.unassignedReferenceDraft?.compiled;
        expect(projected?.document?.elements.some(element => ["Trial", "Top", "Dependent"].includes(element.name))).toBe(false);
        expect(snapshot?.compiled.document).toBeNull();
      }
      const canvasLocal = hole ? undefined : await (async()=>{
        const c=sem?.compiled;
        if(!c||!isLastGoodDslDocument(c))throw Error("no complete exact canvas input");
        const evaluation=evaluationPayloadToResult(await rust.evaluate(c.document.elements,buildEvaluationOptions({compiledDocument:c,evaluationLimitIndex:undefined})));
        expect(evaluation.errors).toEqual([]);
        const orig=c.document.elements.find(el=>el.name===(kind==="parts"?"Top":"Trial")); if(!orig)throw Error("missing before");
        const og=evaluation.computedGeometry.get(orig.id);
        expect(og).toMatchObject(kind==="parts"?{kind:"offsetLine",start:{x:0,y:30},end:{x:10,y:30}}:kind==="segment"?{kind:"line",start:{x:0,y:0},end:{x:0,y:0}}:{kind:"point",x:1,y:-2});
        return startVscodeReferencePickCanvasSession({request,compiled:c,source:{normalizedSource:source,sourceRevision:c.spans.sourceMap.sourceRevision},evaluation,evaluationIsCurrent:true,authoritativeDocumentUri:nd.uri.toString(),authoritativeDocumentVersion:nd.version}).result;
      })();
      const started=request.graphSnapshot?.result??canvasLocal; if(!started)throw Error("no started");
      expect(started.status).toBe("started"); if(started.status!=="started")throw Error("no candidates");
      const member = kind === "parts" ? "Out" : "Point";
      const receiver = direct ? "Demo" : "One::Demo";
      const spelling = receiver + "." + member;
      const pick = started.candidateReferences?.find(x => x.authoredMember?.receiver === receiver && x.authoredMember.name === member);
      expect(pick).toBeDefined(); if(!pick)throw Error("specific exported point missing");
      expect(started.candidateReferences?.map(x=>x.authoredMember?.receiver)).toEqual(expect.arrayContaining(direct ? ["Demo", "Other", "Third", ...(noImport ? [] : ["Saved"])] : ["One::Demo", "Two::Demo", "Demo", "Saved"]));
      expect(started.candidateReferences?.some(x=>/Hidden/.test(x.base) || hole && /Dependent/.test(x.base))).toBe(false);
      const confirm = (result: typeof started, reference: typeof pick) => emit({
        ...result, status: "confirmed", resultKind: "geometry", references: [reference]
      });
      const startAgain = async (previous: number) => {
        return runAndWaitForPickStart().then(publication=>{
          const current = publication.graphSnapshot?.result;
          if (!current || current.requestId === previous || current.status !== "started") throw new Error("Expected a new current draft");
          return current;
        });
      };
      let current = started;
      if (mode === "example-blank" || mode === "example-fixed-public-group") {
        for (const forged of [
          { base: "One::Demo::Hidden", authoredMember: { receiver: "One::Demo", name: "Hidden" } },
          { base: "Dependent" },
          { base: "Absent::Demo::Point", authoredMember: { receiver: "Absent::Demo", name: "Point" } },
          ...(kind === "parts" ? [] : [{ base: "One::Demo::Out", authoredMember: { receiver: "One::Demo", name: "Out" } }])
        ]) {
          await emit(current);
          await confirm(current, forged);
          expect(patches).toEqual([]);
          current = await startAgain(current.requestId);
        }
        await emit(current);
        await emit({ ...current, status: "canceled" });
        await confirm(current, pick);
        expect(doc.getText()).toBe(source);
        expect(patches).toEqual([]);
        current = await startAgain(current.requestId);
      }
      expect(pickListenerCount()).toBe(idleListenerCount + 1);
      await emit(current);
      await confirm(current, pick);
      // Receipt delivery does not await native graph validation or the edit.
      await vi.waitFor(() => expect(pickListenerCount()).toBe(idleListenerCount), { timeout: 4_000 });
      expect(patches).toEqual([{...proof,text:spelling}]);
      const next=source.slice(0,proof.from)+spelling+source.slice(proof.to);
      expect(doc.getText()).toBe(next);
      const c=await vi.waitFor(async()=>{const x=(await host.languageSemanticSnapshotFor(nd))?.compiled;if(!x||!isLastGoodDslDocument(x)||x.spans.sourceMap.source!==next)throw Error("no current post-edit compile");return x;});
      const e=evaluationPayloadToResult(await rust.evaluate(c.document.elements,buildEvaluationOptions({compiledDocument:c,evaluationLimitIndex:undefined})));
      expect(e.errors).toEqual([]);
      const pub=e.computedGeometry.values();
      const points=[...pub].filter(x=>x.kind==="point").map(x=>[x.x,x.y]);
      expect(points).toEqual(expect.arrayContaining([[55,11],[77,11],[88,11],...(noImport ? [] : [[91,12]])]));
      const trial=c.document.elements.find(x=>x.name===(kind==="parts"?"Top":"Trial")); if(!trial)throw Error("missing Trial");
      const g=e.computedGeometry.get(trial.id);
      if(kind==="segment") expect(g).toMatchObject({kind:"line",start:{x:55,y:11},end:fixedPublic?{x:77,y:mode==="example-fixed-public-endpoint"?31:11}:{x:0,y:0}});
      else if(kind==="offset")expect(g).toMatchObject({kind:"point",x:fixedPublic?132:56,y:9});
      else {
        expect(g).toMatchObject({kind:"offsetLine",start:{x:55,y:31},end:{x:65,y:31}});
        if (fixedPublic) {
          const bottom = c.document.elements.find(x => x.name === "Bottom");
          expect(bottom && e.computedGeometry.get(bottom.id)).toMatchObject({kind:"offsetLine", start:{x:77,y:31}, end:{x:87,y:31}});
        }
      }
      if (mode === "example-blank" || mode === "example-fixed-public-group") {
        await undo();
        expect(doc.getText()).toBe(source);
        await acknowledge();
        const stale = await startAgain(current.requestId);
        await emit(stale);
        if (kind === "offset") {
          doc.setSourceText(source + "// intervening edit\n");
          doc.version++;
          emitDocumentChange(doc);
          await confirm(stale, pick);
          expect(doc.getText()).toBe(source + "// intervening edit\n");
        } else {
          await writeFile(savedPath, dependency.replace("x:91", "x:92"));
          await confirm(stale, pick);
          expect(doc.getText()).toBe(source);
        }
        expect(patches).toHaveLength(1);
      }
    },undefined,undefined,dependency);
  });
  it.each([
    ["segment end", "line Trial = segment(start: A, end: <?>)"],
    ["transformCopy point", "transformCopy Work(startPoint: <?>, endPoint: A, parts: [Top: L])"],
    ["two declarations", "line Trial = segment(start: <?>, end: A)\npoint Other = offset(from: <?>, dx: 0, dy: 0)"],
    ["two declarations reverse", "line Trial = segment(start: <?>, end: A)\npoint Other = offset(from: <?>, dx: 0, dy: 0)"],
    ["two operands", "transformCopy Work(startPoint: A, endPoint: A, parts: [Top: <?>, Bottom: <?>])"],
    ["invalid offset", "point Trial = offset(from: <?>, dx: UnknownScalar, dy: 0)"],
    ["missing end", "line Trial = segment(start: <?>)"],
    ["invalid other part", "transformCopy Work(startPoint: A, endPoint: A, parts: [Top: <?>, Bottom: Missing])"],
    ["wrong-type fixed end", "line Trial = segment(start: <?>, end: L)"],
    ["wrong-type fixed public end", "line Trial = segment(start: <?>, end: Demo.Out)"],
    ["private fixed public end", "line Trial = segment(start: <?>, end: Demo.Hidden)"],
    ["out-of-scope fixed end", "line Trial = segment(start: <?>, end: Absent::Demo.Point)"],
    ["dynamic owner", "if (true) {\npoint Trial = offset(from: <?>, dx: 0, dy: 0)\n}"],
    ["malformed boundary", "point Trial = offset(from: <?>, dx: 0, dy: 0)\n{"]
  ])("#2655 typed draft admission for %s", async (kind, statement) => {
    const source = ["nui 1", "export module Face() {", "point Q = coordinate(x:55,y:11)", "point Hidden = coordinate(x:55,y:14)", "line B = segment(start:(0,21),end:(6,21))", "export { Point: Q, Out: B }", "}",
      "example {", "instance Demo = Face()", "point A = coordinate(x:0,y:0)",
      "line L=segment(start:(0,30),end:(10,30))", statement, "}", ""].join("\n");
    await setupNative(source, kind==="two declarations reverse"?source.lastIndexOf("<?>"):source.indexOf("<?>"), "<?>", async ({doc,editor,host,proof,patches,runAndWaitForPickStart,emit,rust,currentCompleted,currentDraftAt,acknowledge,pickListenerCount,waitForPickRetirement,undo}) => {
      const draft=await host.unassignedReferencePickSemanticSnapshotFor(doc as unknown as vscode.TextDocument,proof.to);
      if(kind.startsWith("two declarations")){
        expect(draft).not.toBeNull();
        let text=source,previousRequest:number|undefined;
        for(const name of kind.endsWith("reverse")?["Other","Trial"]:["Trial","Other"]){
          const from=text.indexOf("<?>",text.indexOf(" "+name+" =")),to=from+3;
          const start=doc.positionAt(from),end=doc.positionAt(to);
          Object.assign(editor.selection,{anchor:start,active:end,start,end,isEmpty:false});editor.selections=[editor.selection];
          await acknowledge();await currentDraftAt(from);
          const idle=pickListenerCount();
          const request=await runAndWaitForPickStart().then(m=>{if(m?.requestId===previousRequest||m?.graphSnapshot?.result.status!=="started")throw Error("Missing disjoint declaration Pick");return m;});
          previousRequest=request.requestId;
          const result=request.graphSnapshot!.result,spelling=name==="Trial"?"Demo.Point":"A";
          const selected=result.candidateReferences.find(ref=>sourceReferenceText(ref,true)===spelling);expect(selected).toBeDefined();
          const retired=waitForPickRetirement(idle);await emit(result);await emit({...result,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
          text=text.slice(0,from)+spelling+text.slice(to);expect(doc.getText()).toBe(text);expect(patches.at(-1)).toEqual({from,to,text:spelling});
        }
        expect(patches).toHaveLength(2);
        const compiled=await currentCompleted(text),native=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
        expect(native.errors).toEqual([]);
        expect([...native.computedGeometry.values()].find(row=>row.name==="Trial")).toMatchObject({kind:"line",start:{x:55,y:11},end:{x:0,y:0}});
        expect([...native.computedGeometry.values()].find(row=>row.name==="Other")).toMatchObject({kind:"point",x:0,y:0});
        await undo();await undo();expect(doc.getText()).toBe(source);return;
      }
      if(kind==="segment end"||kind==="dynamic owner"){
        expect(draft).not.toBeNull();const idle=pickListenerCount();
        const request=await runAndWaitForPickStart().then(m=>{
          if(!m?.graphSnapshot||m.graphSnapshot.result.status!=="started")throw Error("No exact same-file Module coexistence Pick");return m;});
        const result=request.graphSnapshot!.result;
        const selected=result.candidateReferences.find(ref=>sourceReferenceText(ref,true)==="Demo.Point");expect(selected).toBeDefined();
        const retired=waitForPickRetirement(idle);await emit(result);
        await emit({...result,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
        expect(patches).toEqual([{...proof,text:"Demo.Point"}]);
        const filled=source.replace("<?>","Demo.Point");expect(doc.getText()).toBe(filled);
        const compiled=await currentCompleted(filled),native=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
        expect(native.errors).toEqual([]);expect([...native.computedGeometry.values()].find(g=>g.name==="Trial")).toMatchObject(kind==="segment end"?{kind:"line",start:{x:0,y:0},end:{x:55,y:11}}:{kind:"point",x:55,y:11});
        await undo();expect(doc.getText()).toBe(source);return;
      }
      expect(draft).toBeNull();
      expect(doc.getText()).toBe(source);
      expect(patches).toEqual([]);
    });
  });

  it.each(["closed-offset", "bound-offset", "copy-angle"])("#2655 fails closed when a fixed numeric operand divides by zero (%s)", async (mode) => {
    const bound = mode === "bound-offset";
    const source = ["nui 1", "export module Face() {", "point Q = coordinate(x:55,y:11)", "export { Point: Q }", "}",
      "example {", "instance Demo = Face()", "point A = coordinate(x:0,y:0)",
      mode === "copy-angle" ? "transformCopy Copy(startPoint: A, angleDeg: 1 / 0, parts: [Top: <?>])"
        : `point Trial = offset(from: <?>, dx: ${bound ? "1 / (Demo.Point#x - 55)" : "1 / 0"}, dy: 0)`, "}", ""].join("\n");
    await setupNative(source, source.indexOf("<?>"), "<?>", async ({doc,host,proof,runAndWaitForPickStart,emit,patches,rust}) => {
      const native = doc as unknown as vscode.TextDocument;
      const snapshot = await host.unassignedReferencePickSemanticSnapshotFor(native, proof.to);
      const request = await runAndWaitForPickStart().then(candidate=>{
        if (!candidate) throw new Error("Expected a registered target request");
        return candidate;
      });
      expect(request).toMatchObject({mode:"target-bound",targetProof:{range:proof,oldText:"<?>"}});
      if (!bound) {
        expect(snapshot).toBeNull();
        expect(request.graphSnapshot).toBeUndefined();
        const state = host.diagnosticsStateFor(native);
        const compiled = state.status === "current" && state.owner === "multi-document" ? state.snapshot.compiled : undefined;
        const draft = compiled?.unassignedReferenceDraft?.compiled;
        if (!compiled || !draft || !isLastGoodDslDocument(draft)) throw new Error("Expected compiler draft, blocked before candidate admission");
        const currentSource = { normalizedSource: source, sourceRevision: compiled.spans.sourceMap.sourceRevision };
        const [{ queryDslReferencePickTarget }, { hasInvalidClosedExamplePickArgument }] = await Promise.all([
          import("@nuinuicad/nui-language"), import("../../src/vscode/referencePickDraftExecution")
        ]);
        const target = queryDslReferencePickTarget({ source: currentSource, position: proof.from,
          semantic: { sourceRevision: currentSource.sourceRevision, compiled } });
        if (!target) throw new Error("Expected the current authored slot for numeric validation");
        expect(hasInvalidClosedExamplePickArgument(compiled, target)).toBe(true);
        const evaluation = evaluationPayloadToResult(await rust.evaluate(draft.document.elements,
          buildEvaluationOptions({ compiledDocument: draft, evaluationLimitIndex: undefined })));
        expect(evaluation.errors).toEqual([]);
        expect(startVscodeReferencePickCanvasSession({
          request, source: currentSource, compiled, evaluation, evaluationIsCurrent: false,
          authoritativeDocumentUri: native.uri.toString(), authoritativeDocumentVersion: native.version,
          candidateSnapshot: { source: currentSource, compiled: draft, evaluation }
        })).toMatchObject({session: null});
      } else {
        expect(snapshot).not.toBeNull();
        const started = request.graphSnapshot?.result;
        if (started?.status !== "started") throw new Error("Expected a binding-dependent selection to require complete Rust validation");
        const fixed = started.candidateReferences?.find(ref => ref.authoredMember?.receiver === "Demo" && ref.authoredMember?.name === "Point");
        if (!fixed) throw new Error("Expected one lawful public candidate");
        await emit(started);
        await emit({ ...started, status: "confirmed", resultKind: "geometry", references: [fixed] });
      }
      expect(doc.getText()).toBe(source);
      expect(patches).toEqual([]);
    });
  });

  it("#2655 requires the current Module graph, and omits Example drafts from formal Source", () => {
    const source = ["nui 1", "point Outside = coordinate(x:20,y:31)", "example {",
      "point Inside=offset(from: <?>,dx:0,dy:0)", "}", ""].join("\n");
    const authoring = compileDslDocument(source);
    expect(authoring.unassignedReferenceDraft).toBeUndefined();
    expect(authoring.document).toBeNull();
    const formal = compileDslDocument(source, { sourcePurpose: "formal-output" });
    expect(formal.unassignedReferenceDraft).toBeUndefined();
    expect(formal.diagnostics).toEqual([]);
    expect(formal.document?.elements.map(element => element.name)).toEqual(["Outside"]);
    const rootHole = compileDslDocument(source + "line Incomplete = segment(start: <?>, end: Outside)\n",
      { sourcePurpose: "formal-output" });
    expect(rootHole.document).toBeNull();
    expect(rootHole.unassignedReferenceDraft).toBeUndefined();
    expect(rootHole.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "unassigned-geometry-reference", line: 6 })
    ]));
  });
  it.each(["point", "point-no-import", "value-alias", "drawable-alias", "line", "endpoint"] as const)(
    "#2655 accepts an occupied typed public value without adding it to Canvas Pick: %s", async kind => {
      const noImport = kind === "point-no-import";
      const line = kind === "line" || kind === "endpoint";
      const parts = kind === "line";
      const exported = kind === "value-alias" || kind === "drawable-alias" ? "Alias" : "Fixed";
      const fixture = [
        "nui 1", ...(noImport ? [] : ['import "./lib.nui" as lib']), "export module Face(X:number) {",
        "  point Q = coordinate(x:X,y:11)", "  line Rail=segment(start:(X,31),end:(X+10,31))",
        line ? "  const Fixed: line = segment(start:(X+24,15),end:(X+31,15))" : "  const Fixed: point = coordinate(x:X+24,y:15)",
        ...(kind === "value-alias" ? ["  const Alias: point = Fixed"]
          : kind === "drawable-alias" ? ["  const Alias: point = Q"] : []),
        `  export { Point: Q, Out: Rail, Value: ${exported} }`, "}",
        "example {", "  instance Demo = Face(X:55)", "  instance Other = Face(X:77)",
        "  point A = coordinate(x:0,y:0)", ...(noImport ? [] : ["  instance Witness=lib::Mark()"]),
        parts ? "  transformCopy Copy(startPoint:A,parts:[Top: <?>, Bottom: Other.Value])"
          : `  line Trial = segment(start: <?>, end: Other.Value${kind === "endpoint" ? "#end" : ""})`,
        "}", ""
      ].join("\n");
      await setupNative(fixture, fixture.indexOf("<?>"), "<?>", async ({doc,host,proof,rust,emit,patches,undo,acknowledge,savedPath,pickListenerCount,waitForPickRetirement,currentCompleted,runAndWaitForPickStart}) => {
        const native = doc as unknown as vscode.TextDocument;
        const snapshot = await host.unassignedReferencePickSemanticSnapshotFor(native, proof.to);
        expect(snapshot).not.toBeNull();
        const idle=pickListenerCount();
        const start = async (previous?: number) => {
          const request=await runAndWaitForPickStart();
          const started=request.graphSnapshot?.result;
          if(!started||started.requestId===previous||started.status!=="started")throw Error("Expected a native Example draft");
          expect(request.targetProof).toMatchObject({oldText:"<?>",range:proof});
          return started;
        };
        let started = await start();
        const member = parts ? "Out" : "Point";
        let picked = started.candidateReferences?.find(ref => ref.authoredMember?.receiver === "Demo" && ref.authoredMember.name === member);
        if (!picked) throw new Error("Expected the authored drawable of the selected instance");
        expect(started.candidateReferences?.some(ref => ref.authoredMember?.name === "Value" || /(?:^|::)Value$/.test(ref.base))).toBe(false);
        if (kind === "point") {
          const refused=waitForPickRetirement(idle);
          await emit(started);
          await emit({ ...started, status: "confirmed", resultKind: "geometry",
            references: [{base:"Other::Value", authoredMember:{receiver:"Other",name:"Value"}}] });
          await refused;
          expect(doc.getText()).toBe(fixture);
          expect(patches).toEqual([]);
          started = await start(started.requestId);
          picked=started.candidateReferences?.find(ref=>ref.authoredMember?.receiver==="Demo"&&ref.authoredMember.name===member);
          if(!picked)throw Error("Expected the newly issued candidate");
        }
        const retired=waitForPickRetirement(idle);
        await emit(started);
        await emit({ ...started, status: "confirmed", resultKind: "geometry", references: [picked] });
        const replacement = "Demo." + member;
        await retired;
        expect(patches).toEqual([{ ...proof, text: replacement }]);
        const completed=await currentCompleted(doc.getText());
        const evaluation = evaluationPayloadToResult(await rust.evaluate(completed.document.elements,
          buildEvaluationOptions({compiledDocument:completed,evaluationLimitIndex:undefined})));
        expect(evaluation.errors).toEqual([]);
        expect(evaluation.geometryValueErrors ?? []).toEqual([]);
        const drawable = (name: string) => {
          const element = completed.document.elements.find(el => el.name === name);
          return element && evaluation.computedGeometry.get(element.id);
        };
        if (parts) {
          expect(drawable("Top")).toMatchObject({start:{x:55,y:31},end:{x:65,y:31}});
          expect(drawable("Bottom")).toMatchObject({start:{x:101,y:15},end:{x:108,y:15}});
        } else {
          const end = kind === "drawable-alias" ? {x:77,y:11} : {x:kind === "endpoint"?108:101,y:15};
          expect(drawable("Trial")).toMatchObject({start:{x:55,y:11},end});
        }
        if (!noImport) expect(drawable("Fixed")).toMatchObject({kind:"point",x:31,y:41}); // independent saved witness, not the const
        await undo();
        await acknowledge();
        const stale = await start(started.requestId);
        const staleRetired=waitForPickRetirement(idle);
        await emit(stale);
        const interveningSource = noImport ? fixture + "// intervening edit\n" : fixture;
        if (noImport) {
          doc.setSourceText(interveningSource);
          doc.version++;
          emitDocumentChange(doc);
        } else await writeFile(savedPath, library.replace("31,y:41", "32,y:41"));
        await emit({ ...stale, status: "confirmed", resultKind: "geometry", references: [picked] });
        await staleRetired;
        expect(doc.getText()).toBe(interveningSource);
        expect(patches).toHaveLength(1);
      });
    }
  );


  it.each([
    ["private", "Demo.Hidden"],
    ["wrong interface", "Demo.FixedLine"],
    ["different lexical owner", "Other.Fixed"]
  ])("#2655 withholds an unproved occupied typed value: %s", async (_label, fixed) => {
    const source = [
      "nui 1", "export module Face(X:number) {",
      "  point Q=coordinate(x:X,y:0)", "  const PublicPoint: point = coordinate(x:X+1,y:0)",
      "  const Hidden: point = coordinate(x:X+2,y:0)",
      "  const PublicLine: line = segment(start:(X,0),end:(X+20,0))",
      "  export { Point: Q, Fixed: PublicPoint, FixedLine: PublicLine }", "}",
      "example {", "  instance Demo=Face(X:0)", "  namespace Sibling {", "    instance Other=Face(X:100)", "  }",
      `  line Trial = segment(start: <?>, end: ${fixed})`, "}", ""
    ].join("\n");
    await setupNative(source, source.indexOf("<?>"), "<?>", async ({doc,host,proof,patches}) => {
      expect(await host.unassignedReferencePickSemanticSnapshotFor(doc as unknown as vscode.TextDocument, proof.to)).toBeNull();
      expect(doc.getText()).toBe(source);
      expect(patches).toEqual([]);
    });
  });

  it.each([
    "argument-drawable", "argument-const", "argument-coordinate", "argument-coordinate-formula", "argument-alias-chain",
    "argument-line", "argument-line-endpoint", "argument-reversed-line", "argument-derived-line", "argument-imported",
    "argument-point-part", "argument-path", "argument-optional", "argument-instance-view",
    "publication-derived", "publication-parameter-endpoint", "nested-argument"
  ] as const)("#2655 occupied binding across canonical value routes: %s", async mode => {
    const lineParameter = ["argument-line", "argument-line-endpoint", "argument-reversed-line", "publication-parameter-endpoint"].includes(mode);
    const parts = ["argument-line", "argument-point-part", "argument-path"].includes(mode);
    const view = mode === "argument-instance-view";
    const optional = mode === "argument-optional";
    const imported = mode === "argument-imported";
    const derivedPublication = mode === "publication-derived";
    const directPublication = mode === "publication-parameter-endpoint";
    const nested = mode === "nested-argument";
    const provider = ["export module Provider(Base: point) {", "  const P: point = Base", "  export { Fixed: P }", "}"];
    const viewProvider = ["module Producer() {", "point Fixed = coordinate(x:24,y:15)", "export { Fixed }", "}"];
    const libraryFixture = ["nui 1", ...provider, "export module Witness() {",
      "point Marker = coordinate(x:91,y:12)", "}", ""].join("\n");
    const face = [
      `export module Face(Base: ${view ? "instance Producer" : mode === "argument-path" ? "path" : optional ? "point?" : lineParameter ? "line" : "point"}) {`,
      "  point Q = coordinate(x:55,y:11)", "  line RootRail=segment(start:(55,31),end:(65,31))",
      ...(derivedPublication || directPublication ? []
        : nested ? ["  instance Link = Provider(Base: Base)", "  const P: point = Link.Fixed"]
        : view ? ["  const P: point = Base.Fixed"]
        : optional ? ["  const P: point = Base ?? coordinate(x:24,y:15)"]
        : mode === "argument-alias-chain" ? ["  const Link: point = Base", "  const P: point = Link"]
        : [`  const P: ${mode === "argument-path" ? "path" : lineParameter ? "line" : "point"} = Base`]),
      `  export { Point: Q, Out: RootRail, Fixed: ${derivedPublication?"RootRail#end":directPublication?"Base#end":"P"} }`, "}"
    ];
    const input = view ? "Viewing" : mode === "argument-path" ? "InputPath" : mode === "argument-coordinate" ? "(24,15)" : mode === "argument-coordinate-formula" ? "(12 + 12,15)"
      : mode === "argument-derived-line" ? "InputRail#start" : lineParameter ? "InputRail" : "Base";
    const fixture = [
      "nui 1", ...(imported ? ['import "./lib.nui" as lib'] : []),
      ...(nested ? provider : []), ...(view ? viewProvider : []),
      ...face,
      "example {", "  point A=coordinate(x:0,y:0)",
      mode === "argument-const" ? "  const Base: point = coordinate(x:24,y:15)" : "  point Base=coordinate(x:24,y:15)",
      "  line InputRail=segment(start:(24,15),end:(41,15))",
      ...(view ? ["instance Viewing = Producer()"] : []),
      ...(mode === "argument-path" ? ["arc InputPath=arc(center:(24,15),radius:10,start:0,end:90)"] : []),
      ...(mode === "argument-reversed-line" ? ["  reverse InputRail()"] : []),
      `  instance Demo = Face(Base: ${input})`,
      ...(imported ? ["  instance Other = lib::Provider(Base: Base)", "  instance Kept = lib::Witness()"] : []),
      parts ? "  transformCopy Copy(startPoint:A,parts:[Top: <?>, Bottom: Demo.Fixed])"
        : `  line Trial = segment(start: <?>, end: ${imported?"Other":"Demo"}.Fixed${["argument-line-endpoint", "argument-reversed-line"].includes(mode) ? "#end" : ""})`,
      "}", ""
    ].join("\n");
    const member = parts ? "Out" : "Point";
    const expected = mode === "publication-derived" ? {x:65,y:31} : (mode === "argument-line-endpoint" || directPublication) ? {x:41,y:15} : {x:24,y:15};
    const evaluate = async (compiled: LastGoodDslDocument, rust: ReturnType<typeof createRustStdioParityClient>) => {
      const value = evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,
        buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
      expect(value.errors).toEqual([]);
      expect(value.geometryValueErrors ?? []).toEqual([]);
      const evaluated = (name: string) => {
        const element = compiled.document.elements.find(item => item.name === name);
        return element && value.computedGeometry.get(element.id);
      };
      if (mode === "argument-point-part") expect(evaluated("Bottom")).toMatchObject({kind:"point", x:24, y:15});
      else if (mode === "argument-path") {
        const bottom = evaluated("Bottom");
        if (!bottom || !("start" in bottom) || !("end" in bottom) || !bottom.start || !bottom.end) {
          throw new Error("Expected transformed path with endpoints");
        }
        expect(bottom.start.x).toBeCloseTo(34); expect(bottom.start.y).toBeCloseTo(15);
        expect(bottom.end.x).toBeCloseTo(24); expect(bottom.end.y).toBeCloseTo(25);
      } else if (parts) expect(evaluated("Bottom")).toMatchObject({start:{x:24,y:15},end:{x:41,y:15}});
      else expect(evaluated("Trial")).toMatchObject({end:expected});
      if (imported) expect(evaluated("Marker")).toMatchObject({kind:"point",x:91,y:12});
    };
    // The control proves this exact operand is legal in today's DSL before
    // attributing a missing provisional draft to Reference Pick.
    const filled = fixture.replace("<?>", parts ? "InputRail" : "A");
    await setupNative(filled, filled.indexOf(parts ? "Top: InputRail" : "start: A") + (parts ? 5 : 7), parts ? "InputRail" : "A",
      async ({doc,host,rust}) => {
        const current = (await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument))?.compiled;
        if (!current || !isLastGoodDslDocument(current)) throw new Error("Filled syntax is not accepted");
        await evaluate(current, rust);
      }, undefined, undefined, libraryFixture);
    await setupNative(fixture, fixture.indexOf("<?>"), "<?>", async ({doc,host,rust,runAndWaitForPickStart,emit,proof,patches,pickListenerCount}) => {
      const native = doc as unknown as vscode.TextDocument;
      expect(await host.unassignedReferencePickSemanticSnapshotFor(native, proof.to)).not.toBeNull();
      const idleListenerCount = pickListenerCount();
      const started = await runAndWaitForPickStart().then(publication=>{
        const result = publication.graphSnapshot?.result;
        if (result?.status !== "started") throw new Error("Missing registered Pick authority");
        return result;
      });
      const pick = started.candidateReferences?.find(ref => ref.authoredMember?.receiver === "Demo" && ref.authoredMember.name === member);
      expect(started.candidateReferences?.some(ref => ref.authoredMember?.name === "Fixed" && ref.authoredMember.receiver !== "Viewing")).toBe(false);
      if (!pick) throw new Error("Missing ordinary public drawable");
      expect(pickListenerCount()).toBe(idleListenerCount + 1);
      await emit(started);
      await emit({ ...started, status: "confirmed", resultKind: "geometry", references: [pick] });
      await vi.waitFor(() => expect(pickListenerCount()).toBe(idleListenerCount), { timeout: 4_000 });
      expect(patches).toEqual([{ ...proof, text: "Demo." + member }]);
      const complete = await vi.waitFor(async () => {
        const current = (await host.languageSemanticSnapshotFor(native))?.compiled;
        if (!current || !isLastGoodDslDocument(current) || current.spans.sourceMap.source !== doc.getText()) throw new Error("Missing exact completion");
        return current;
      });
      await evaluate(complete, rust);
    }, undefined, undefined, libraryFixture);
  });

  it("#2910 makes the former #2655 negative case a valid required input publication without widening optional inputs", () => {
    const source = [
      "nui 1", "export module Face(Base: point) {", "point Q=coordinate(x:55,y:11)", "export { Point: Q, Fixed: Base }", "}",
      "example {", "point A=coordinate(x:0,y:0)", "instance Demo=Face(Base:A)", "line Trial=segment(start:A,end:Demo.Fixed)", "}", ""
    ].join("\n");
    const completed = compileDslDocument(source);
    expect(completed.document).not.toBeNull();
    expect(completed.diagnostics.filter(issue => issue.severity === "error")).toEqual([]);
    const optional = compileDslDocument(source.replace("Base: point)", "Base: point?)"));
    expect(optional.document).toBeNull();
    expect(optional.diagnostics.some(issue => issue.severity === "error" && issue.line === 4 &&
      issue.code === "module-export-reference-ineligible")).toBe(true);
  });

  it("#2655 does not guess the binding of an ambiguous occupied parameter alias", async () => {
    const source = ["nui 1", "export module Face(Base: point) {",
      "point Q=coordinate(x:55,y:11)", "const P: point = Base", "const P: point = coordinate(x:71,y:17)",
      "export { Point: Q, Fixed: P }", "}", "example {",
      "point A=coordinate(x:24,y:15)", "instance Demo=Face(Base:A)", "line Trial=segment(start: <?>,end:Demo.Fixed)", "}", ""].join("\n");
    await setupNative(source, source.indexOf("<?>"), "<?>", async ({doc,host,proof,patches}) => {
      expect(await host.unassignedReferencePickSemanticSnapshotFor(doc as unknown as vscode.TextDocument, proof.to)).toBeNull();
      expect(doc.getText()).toBe(source);
      expect(patches).toEqual([]);
    });
  });

  const extractLibrary = library + "export module Pin() {\n point Origin = coordinate(x:60,y:4)\n export { Out: Origin }\n}\n";
  type ExtractSlot = "source" | "left" | "right";
  type ExtractProbeScope = "root" | "group" | "module" | "example" | "example-namespace";
  const extractProbe = (scope: ExtractProbeScope, holes: readonly ExtractSlot[], useLocalRight = false) => {
    const local = [
      "instance Track = lib::Pin()",
      "point A = coordinate(x:40,y:4)", "point B = coordinate(x:100,y:4)",
      "point CutEarly = coordinate(x:55,y:4)", "point CutEnd = coordinate(x:60,y:4)",
      "point CutLate = coordinate(x:75,y:4)",
      "line Seed = segment(start:A,end:B)",
      `extract Work(source: ${holes.includes("source") ? "<?>":"Seed"}, parts:[First: start..CutEarly, Middle: ${holes.includes("left") ? "<?>":"CutEarly"}..${holes.includes("right") ? "<?>" : useLocalRight ? "CutEnd" : "Track.Out"}, Last: CutLate..end])`,
      "point AfterMiddle = offset(from:Work.Middle#end,dx:0,dy:3)",
      "point AfterLast = offset(from:Work.Last#end,dx:0,dy:3)",
      scope === "module" ? "point Kept = coordinate(x:S.x,y:24)" : "point Kept = coordinate(x:18,y:24)"
    ];
    return [
      "nui 1", 'import "./lib.nui" as lib', "instance Saved = lib::Mark()",
      "point Outside = coordinate(x:111,y:171)",
      ...(scope==="module"?[
        "export module Face(S: lib::Config) {", " namespace Outer {","  namespace Inner {", ...local.map(line=>"   "+line), "  }", " }",
        " path ShowMid = from(source:Outer::Inner::Work.Middle)",
        " path ShowLate = from(source:Outer::Inner::Work.Last)",
        " export { Mid: ShowMid, Late: ShowLate }",
        "}", "const Settings: lib::Config = lib::Config(x:18)",
        "module Shadow() {", " namespace Outer {", "  namespace Inner {",
        "   line Seed = segment(start:(220,90),end:(280,90))",
        "   point CutEarly = coordinate(x:235,y:90)", "  }", " }", "}",
        "example {", " instance Homonym = Shadow()", " instance Demo = Face(S:Settings)",
        " point Published = offset(from:Demo.Late#end,dx:3,dy:0)", "}"
      ]:scope==="group"?["namespace Outer {"," namespace Inner {",...local.map(line=>"  "+line)," }","}"]:
        scope==="example"?["example {",...local,"}"]:
        scope==="example-namespace"?["example {","namespace Outer {","namespace Inner {",...local,"}","}","}"]:local)
    ].join("\n");
  };

  it.each((["root","group","module"] as const).flatMap(scope=>(["source","left","right","complete"] as const).map(hole=>({scope,hole}))))(
    "#2628 Extract slot $scope $hole", async ({scope,hole}) => {
      const source = extractProbe(scope, hole === "complete" ? [] : [hole]);
      const target = hole === "complete" ? "source" : "<?>";
      await setupNative(source, source.indexOf(target), target,async({doc,host,proof,runAndWaitForPickStart,rust})=>{
        const native=doc as unknown as vscode.TextDocument;
        const state=host.diagnosticsStateFor(native);
        expect(state).toMatchObject({status:"current",owner:"multi-document"});
        if(state.status!=="current"||state.owner!=="multi-document")throw Error("current saved graph required");
        const {graph,compiled,graphRevision}=state.snapshot;
        expect(graph.nodes.size).toBe(2);
        expect(graph.valid,JSON.stringify(state.snapshot.diagnostics.map(d=>[d.code,d.message]))).toBe(true);
        const auth=graph.nodes.get(graph.rootSource.documentId)?.artifact;
        if(!auth) throw Error("no retained authored graph");
        const artifacts=auth.parsed.statements;
        const extract=artifacts.findIndex(st=>st.kind==="extract"&&st.name==="Work");
        const head=artifacts[extract];
        expect(head?.kind==="extract"&&head.parts.map(part=>part.name)).toEqual(["First","Middle","Last"]);
        const members = artifacts.flatMap((item, index) => item.kind === "element" && item.extractPart
          ? [{ head: item.extractPart.declarationIndex, ordinal: item.extractPart.partIndex, name: item.name,
              id: auth.statementIdByStatementIndex.get(index) }] : []);
        expect(members.map(({ head, ordinal, name }) => [head, ordinal, name]))
          .toEqual([[extract, 0, "First"], [extract, 1, "Middle"], [extract, 2, "Last"]]);
        const headId = auth.statementIdByStatementIndex.get(extract)!;
        const snapshot=hole!=="complete"?await host.unassignedReferencePickSemanticSnapshotFor(native,proof.to):undefined;
        if (hole !== "complete") expect(snapshot).toBeDefined();
        const request = hole !== "complete" ? await runAndWaitForPickStart() : undefined;
        if (hole !== "complete") {
          expect(request?.mode).toBe("target-bound");
          expect(request?.targetProof).toMatchObject({ range: proof, oldText: "<?>",
            expectedGeometryInterface: hole === "source" ? "path" : "point" });
          const draft = snapshot?.compiled.unassignedReferenceDraft;
          expect(draft).toBeDefined();
          if (scope === "module") {
            const instanceId = (name: string) => auth.statementIdByStatementIndex.get(
              artifacts.findIndex(item => item.kind === "moduleInstance" && item.name === name));
            expect(instanceId("Demo")).toBeDefined();
            expect(instanceId("Homonym")).toBeDefined();
            expect(snapshot!.compiled.graphUnassignedReferenceTargets?.get(extract)?.[0]?.exampleInstanceIds)
              .toEqual([instanceId("Demo")]);
          }
          // Direct-Example graphs publish a distinct formal snapshot; file/Group
          // graphs use the same compiler with formal-output purpose.
          const formal = state.snapshot.formalOutput ?? compileDslDocument(source, {
            sourcePurpose: "formal-output",
            sourceRevision: graph.rootSource.sourceRevision,
            preparsed: auth.parsed,
            assignedStatementIds: auth.statementIdByStatementIndex,
            moduleRuntimeContext: compiled?.moduleRuntimeContext
          });
          if ("compiled" in formal) expect(formal.compiled?.unassignedReferenceDraft).toBeUndefined();
          else expect(formal.unassignedReferenceDraft).toBeUndefined();
          expect(formal.diagnostics.some(item => item.severity === "error")).toBe(true);
          const releasedHead = draft!.compiled.statementMap?.statementIndexByStatementId?.get(headId);
          if (hole === "source") {
            expect(releasedHead).toBeUndefined();
            expect(members.every(member => draft!.excludedStatementIds.has(member.id!))).toBe(true);
          } else {
            const retained = draft!.compiled.statements[releasedHead!];
            expect(retained?.kind === "extract" && retained.parts.map(part => part.name)).toEqual(["First", "Middle", "Last"]);
            for (const member of members) {
              const index = draft!.compiled.statementMap?.statementIndexByStatementId?.get(member.id!);
              if (member.ordinal === 1) {
                expect(index).toBeUndefined();
              } else {
                expect(draft!.compiled.statements[index!]).toMatchObject({
                  name: member.name, extractPart: { declarationIndex: releasedHead, partIndex: member.ordinal }
                });
              }
            }
          }
          expect(draft!.compiled.moduleRuntimeContext?.graph.dependencyFingerprints).toBe(graph.dependencyFingerprints);
        }
        if(!compiled)throw Error("no compiled fixture");
        const runtime=projectVscodeMultiDocumentCanvasRuntime({graph,compiled,graphRevision});
        expect(runtime?.preparedRustEvaluation.rustEligible).toBe(true);
        const payload=await rust.evaluateInput(runtime!.preparedRustEvaluation.input);
        expect(payload.errors).toEqual([]);
        const evaluated=payload.computedGeometry;
        const pathAt = (start: number, end: number) => evaluated.some(row => row.kind === "joinedPath" &&
          row.start?.x === start && row.start.y === 4 && row.end?.x === end && row.end.y === 4);
        const pointAt=(x:number,y:number)=>evaluated.some(row=>row.kind==="point"&&row.x===x&&row.y===y);
        expect(pointAt(18,24)).toBe(true);
        expect(pointAt(31,41)).toBe(true);
        expect(pointAt(111,171)).toBe(true);
        expect(pathAt(40,55)).toBe(hole!=="source");
        expect(pathAt(75,100)).toBe(hole!=="source");
        expect(pathAt(55,60)).toBe(hole==="complete");
        expect(pointAt(60,7)).toBe(hole==="complete");
        expect(pointAt(100,7)).toBe(hole!=="source");
        if (scope === "module") {
          expect(pointAt(103, 4)).toBe(hole !== "source");
          expect(pointAt(235, 90)).toBe(true);
        }
      }, undefined, undefined, extractLibrary);
    }, 12_000);


  type ExtractPickRig = Parameters<Parameters<typeof setupNative>[3]>[0];
  const extractReplacement: Record<ExtractSlot, string> = { source: "Seed", left: "CutEarly", right: "CutEnd" };
  const extractSlotStart = (source: string, slot: ExtractSlot) => {
    const head = source.indexOf("extract Work");
    const prefix = slot === "source" ? "source: <?>" : slot === "left" ? "Middle: <?>" : "..<?>";
    const middle = source.indexOf("Middle:", head);
    const input = source.indexOf(prefix, slot === "right" ? middle : head);
    if (head < 0 || input < 0) throw Error("Missing fixture slot " + slot);
    return input + prefix.length - "<?>".length;
  };
  const observeExtractPickRetirement = (panel: TestPanel, registeredBefore: number): Promise<void> => {
    const registrations = panel.webview.onDidReceiveMessage.mock.results.slice(registeredBefore);
    expect(registrations).toHaveLength(1);
    const registration = registrations[0]?.value;
    if (!registration || typeof registration.dispose !== "function") throw Error("Missing registered Extract Pick listener");
    // Confirmation queues async graph/Rust proof and then the native edit.
    // Retirement belongs to this exact request on success, refusal or cancellation.
    const terminal = new Promise<void>((resolve, reject) => {
      const dispose = registration.dispose.bind(registration);
      let ended = false;
      const observer = trackMock(vi.spyOn(registration, "dispose")).mockImplementation(() => {
        const result = dispose();
        ended = true;
        resolve();
        return result;
      });
      onTestFinished(() => {
        observer.mockRestore();
        if (!ended) reject(Error("Test finished before the registered Extract Pick listener retired"));
      });
    });
    void terminal.catch(() => {});
    return terminal;
  };
  const generatedMarkerOwner = async (compiled: CompiledDslDocument, from: number, to: number) => {
    const lang = await import("@nuinuicad/nui-language");
    const source = { normalizedSource: compiled.spans.sourceMap.source, sourceRevision: compiled.spans.sourceMap.sourceRevision };
    const query = (candidate: CompiledDslDocument) => lang.queryDslReferencePickTarget({
      source, position: from + 1, semantic: { compiled: candidate, sourceRevision: source.sourceRevision }
    });
    const target = query(compiled);
    expect(target?.range).toEqual({ from, to });
    if (!target) throw Error("Missing actual authored generated target");
    const index = target.sourceAnchor.statementIndex;
    const head = compiled.statements[index];
    if (head?.kind !== "extract") throw Error("Pick must edit the authored head, not a generated member");
    const markers = compiled.graphUnassignedReferenceTargets?.get(index);
    const selected = markers?.find(marker => marker.range.from === from && marker.range.to === to);
    if (markers?.length && selected) {
      // Runtime candidate and write authority must never move to a sibling
      // ordinal or a different field by reusing the original physical range.
      const forged = { ...selected, ...(selected.structuredSlot ? {
        structuredSlot: { ...selected.structuredSlot, index: selected.structuredSlot.index + 1 }
      } : { label: "incorrect" }) };
      const altered = new Map(compiled.graphUnassignedReferenceTargets);
      altered.set(index, markers.map(marker => marker === selected ? forged : marker));
      expect(query({ ...compiled, graphUnassignedReferenceTargets: altered })).toBeNull();
    }
    const ids = compiled.statementMap?.statementIdByStatementIndex;
    const members = compiled.statements.flatMap((statement, i) =>
      statement.kind === "element" && statement.extractPart?.declarationIndex === index
        ? [{ id: ids?.get(i), name: statement.name, ordinal: statement.extractPart.partIndex }] : []);
    expect(members).toHaveLength(head.parts.length);
    expect(members.every(member => !!member.id && head.parts[member.ordinal]?.name === member.name)).toBe(true);
    expect(new Set([target.sourceAnchor.statementId, ...members.map(member => member.id)]).size).toBe(members.length + 1);
    return { id: target.sourceAnchor.statementId, members };
  };
  const startExtractPick = async (rig: ExtractPickRig, slot: ExtractSlot) => {
    const from = extractSlotStart(rig.doc.getText(), slot);
    const to = from + "<?>".length;
    const anchor = rig.doc.positionAt(from), active = rig.doc.positionAt(to);
    Object.assign(rig.editor.selection, { anchor, active, start: anchor, end: active, isEmpty: false });
    const before = rig.replies().length;
    const current = await rig.currentDraftAt(to);
    expect(current.documentVersion).toBe(rig.doc.version);
    const owner = await generatedMarkerOwner(current.compiled, from, to);
    await rig.acknowledge();
    const registeredBefore = rig.panel.webview.onDidReceiveMessage.mock.results.length;
    const request=await rig.runAndWaitForPickStart({requireGraphSnapshot:true});
    expect(rig.replies().slice(before).find(item=>item.type==="referencePickStartRequest")).toBe(request);
    expect(request.targetProof).toMatchObject({ range: { from, to }, expectedGeometryInterface: slot === "source" ? "path" : "point" });
    const started = request.graphSnapshot!.result;
    expect(started.candidateReferences).toContainEqual({ base: extractReplacement[slot] });
    const terminal = observeExtractPickRetirement(rig.panel, registeredBefore);
    await rig.emit(started);
    const confirm = () => rig.emit({
      ...started, status: "confirmed", resultKind: "geometry", references: [{ base: extractReplacement[slot] }]
    });
    const complete = async () => {
      await confirm();
      await terminal;
    };
    return { started, confirm, complete, terminal, from, to, owner };
  };

  it.each([
    { label: "source first", order: ["source", "right", "left"] },
    { label: "bounds first", order: ["left", "right", "source"] },
    { label: "source-left-right", order: ["source", "left", "right"] },
    { label: "left-source-right", order: ["left", "source", "right"] },
    { label: "right-source-left", order: ["right", "source", "left"] },
    { label: "right-left-source", order: ["right", "left", "source"] },
  ] as const)("#2628 Extract commits exact slots in arbitrary Module order: $label", async ({ order }) => {
    const source = extractProbe("module", order, true);
    const initial = extractSlotStart(source, order[0]);
    await setupNative(source, initial, "<?>", async rig => {
      let undoSource = source;
      let previousOwner: Awaited<ReturnType<typeof generatedMarkerOwner>> | undefined;
      for (const [step, slot] of order.entries()) {
        const before = rig.doc.getText();
        const first = await startExtractPick(rig, slot);
        if (previousOwner) expect(first.owner).toEqual(previousOwner);
        else previousOwner = first.owner;
        if (step === 0) {
          await rig.emit({ ...first.started, status: "canceled" });
          await first.terminal;
          await first.confirm();
          expect(rig.patches).toEqual([]);
          expect(rig.doc.getText()).toBe(before);
        }
        const { complete, from, to } = step === 0 ? await startExtractPick(rig, slot) : first;
        undoSource = before;
        await complete();
        const replacement = extractReplacement[slot];
        expect(rig.patches).toHaveLength(step + 1);
        expect(rig.patches[step]).toEqual({ from, to, text: replacement });
        expect(rig.doc.getText()).toBe(before.slice(0, from) + replacement + before.slice(to));
        expect(rig.doc.getText().match(/<\?>/g) ?? []).toHaveLength(order.length - step - 1);
      }
      expect(rig.doc.getText()).toBe(extractProbe("module", [], true));
      const native = rig.doc as unknown as vscode.TextDocument;
      const completed=await rig.currentCompleted(rig.doc.getText());
      const state=rig.host.diagnosticsStateFor(native);
      if(state.status!=="current"||state.owner!=="multi-document")throw Error("Expected current completed Extract");
      expect(state.snapshot.formalOutput?.diagnostics.filter(item=>item.severity==="error")??[]).toEqual([]);
      const runtime=projectVscodeMultiDocumentCanvasRuntime({graph:state.snapshot.graph,compiled:completed,graphRevision:state.snapshot.graphRevision});
      if(!runtime?.preparedRustEvaluation.rustEligible)throw Error("Expected completed native input");
      const final=runtime.preparedRustEvaluation;
      const evaluated = await rig.rust.evaluateInput(final.input);
      expect(evaluated.errors).toEqual([]);
      expect(evaluated.computedGeometry).toEqual(expect.arrayContaining([
        expect.objectContaining({ kind: "joinedPath", start: expect.objectContaining({ x: 55, y: 4 }),
          end: expect.objectContaining({ x: 60, y: 4 }) }),
        expect.objectContaining({ kind: "point", x: 60, y: 7 }),
        expect.objectContaining({ kind: "point", x: 103, y: 4 })
      ]));
      // Single native edit had undo boundaries; deliver the exact restored
      // bytes from that edit's undo and verify the earlier draft reappears.
      await rig.undo();
      const marker=extractSlotStart(undoSource,order[2])+"<?>".length;
      expect((await rig.currentDraftAt(marker)).compiled.unassignedReferenceDraft).toBeDefined();
      expect(rig.doc.getText()).toBe(undoSource);
    }, undefined, undefined, extractLibrary);
  }, 15_000);

  it.each((["example","example-namespace"] as const).flatMap(scope=>
    ([
      ["source","right","left"], ["left","right","source"], ["source","left","right"],
      ["left","source","right"], ["right","source","left"], ["right","left","source"]
    ] as const).map(order=>({scope,order}))))("#3253 exact Example Extract $scope $order",async({scope,order})=>{
    const source=extractProbe(scope,order,true);
    await setupNative(source,extractSlotStart(source,order[0]),"<?>",async rig=>{
      let owner: Awaited<ReturnType<typeof generatedMarkerOwner>> | undefined;
      let before=source;
      for(const [step,slot] of order.entries()){
        let pick=await startExtractPick(rig,slot);
        if(owner)expect(pick.owner).toEqual(owner);
        else owner=pick.owner;
        expect(pick.started.candidateReferences.some(ref=>ref.base==="Outside")).toBe(false);
        if(step===0){
          await rig.emit({...pick.started,status:"canceled"});await pick.terminal;
          await pick.confirm();expect(rig.doc.getText()).toBe(before);expect(rig.patches).toEqual([]);
          pick=await startExtractPick(rig,slot);
        }
        const replacement=extractReplacement[slot];
        await pick.complete();
        expect(rig.patches[step]).toEqual({from:pick.from,to:pick.to,text:replacement});
        expect(rig.doc.getText()).toBe(before.slice(0,pick.from)+replacement+before.slice(pick.to));
        expect(rig.doc.getText().match(/<\?>/g)??[]).toHaveLength(order.length-step-1);
        before=rig.doc.getText();
      }
      expect(rig.doc.getText()).toBe(extractProbe(scope,[],true));
      await rig.currentCompleted(before);
      await rig.undo();
      expect((await rig.currentDraftAt(extractSlotStart(rig.doc.getText(),order[2])+3)).compiled.unassignedReferenceDraft).toBeDefined();
      await rig.redo();
      expect(rig.doc.getText()).toBe(before);
    },undefined,undefined,extractLibrary,undefined,{nativeTransition:true});
  },30000);

  it.each(["source","left","right"] as const)("#3253 Example-only $slot",async slot=>{
    const source=["nui 1","point Outside=coordinate(x:100,y:20)","example {",
      "point Cut40=coordinate(x:40,y:0)","point Cut100=coordinate(x:100,y:0)",
      "line Base=segment(start:(0,0),end:(200,0))",
      `extract Work(source:${slot==="source"?"<?>":"Base"},parts:[lower:start..Cut40,upper:${slot==="left"?"<?>":"Cut40"}..${slot==="right"?"<?>":"Cut100"}])`,
      "point Keep=offset(from:Work.lower#end,dx:0,dy:1)","point Dep=offset(from:Work.upper#end,dx:0,dy:2)","}"].join("\n");
    const offset=source.indexOf("<?>"),name=slot==="source"?"Base":slot==="left"?"Cut40":"Cut100";
    await setupNative(source,offset,"<?>",async rig=>{
      const draft=await rig.currentDraftAt(offset+3);
      expect(draft.compiled.unassignedReferenceDraft?.compiled.document).toBeTruthy();
      const idle=rig.pickListenerCount(),request=await rig.runAndWaitForPickStart({requireGraphSnapshot:true});
      const started=request.graphSnapshot!.result;
      expect(started.candidateReferences).toContainEqual({base:name});
      expect(started.candidateReferences.some(ref=>ref.base==="Outside")).toBe(false);
      await rig.emit(started);
      await rig.emitAndWaitForPickRetirement(idle,{...started,status:"confirmed",resultKind:"geometry",references:[{base:name}]});
      expect(rig.patches).toEqual([{from:offset,to:offset+3,text:name}]);
      expect(rig.doc.getText()).toBe(source.replace("<?>",name));
      await rig.currentCompleted(rig.doc.getText());
    },undefined,undefined,undefined,undefined,{nativeTransition:true});
  },30000);

  it("#2628 Extract preserves middle interval identity across a save/reopen", async () => {
    const directory = realpathSync(await mkdtemp(join(tmpdir(), "nui-2628-extract-reopen-")));
    const first = extractProbe("module", ["source", "right"], true);
    let original: TestDocument | undefined;
    try {
      await setupNative(first, extractSlotStart(first, "source"), "<?>", async rig => {
        original = rig.doc;
        await (await startExtractPick(rig, "source")).complete();
        const from = extractSlotStart(first, "source");
        expect(rig.patches).toEqual([{ from, to: from + "<?>".length, text: extractReplacement.source }]);
        expect(rig.doc.getText()).toBe(extractProbe("module", ["right"], true));
        await writeFile(join(directory, "root.nui"), rig.doc.getText());
      }, directory, undefined, extractLibrary);
      const saved = await readFile(join(directory, "root.nui"), "utf8");
      await setupNative(saved, extractSlotStart(saved, "right"), "<?>", async rig => {
        expect(rig.doc).not.toBe(original);
        expect(rig.doc.uri.toString()).toBe(original?.uri.toString());
        await (await startExtractPick(rig, "right")).complete();
        expect(rig.patches).toEqual([{
          from: extractSlotStart(saved, "right"), to: extractSlotStart(saved, "right") + "<?>".length, text: "CutEnd"
        }]);
        expect(rig.doc.getText()).toBe(extractProbe("module", [], true));
      }, directory, undefined, extractLibrary);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }, 15_000);


  it("#2630 confirms the nested saved public point in a #2628 Extract interval", async () => {
    const source = extractProbe("module", ["right"]);
    const from = extractSlotStart(source, "right");
    await setupNative(source, from, "<?>", async ({ doc, host, runAndWaitForPickStart, emit, patches, rust, proof, panel }) => {
      const registeredBefore = panel.webview.onDidReceiveMessage.mock.results.length;
      const request=await runAndWaitForPickStart({requireGraphSnapshot:true});
      expect(request.mode).toBe("target-bound");
      expect(request.targetProof).toMatchObject({ range: proof, expectedGeometryInterface: "point" });
      const started=request.graphSnapshot!.result;
      const chosen = started.candidateReferences.find(reference => sourceReferenceText(reference, true) === "Track.Out");
      expect(chosen).toBeDefined();
      const terminal = observeExtractPickRetirement(panel, registeredBefore);
      await emit(started);
      await emit({ ...started, status: "confirmed", resultKind: "geometry", references: [chosen!] });
      await terminal;
      expect(patches).toEqual([{ ...proof, text: "Track.Out" }]);
      expect(doc.getText()).toBe(extractProbe("module", []));
      const native = doc as unknown as vscode.TextDocument;
      const completed = await vi.waitFor(async () => {
        const current = await host.languageSemanticSnapshotFor(native);
        const state = host.diagnosticsStateFor(native);
        if (!current?.compiled.document || state.status !== "current" || state.owner !== "multi-document" ||
            state.snapshot.documentVersion !== doc.version) throw Error("Expected the completed Extract and saved graph");
        const runtime = projectVscodeMultiDocumentCanvasRuntime({
          graph: state.snapshot.graph, compiled: current.compiled, graphRevision: current.graphRevision
        });
        if (!runtime?.preparedRustEvaluation.rustEligible) throw Error("Expected actual completed Rust input");
        return runtime.preparedRustEvaluation;
      });
      const evaluated = await rust.evaluateInput(completed.input);
      expect(evaluated.errors).toEqual([]);
      expect(evaluated.computedGeometry).toEqual(expect.arrayContaining([
        expect.objectContaining({ kind: "joinedPath", start: expect.objectContaining({ x: 55, y: 4 }),
          end: expect.objectContaining({ x: 60, y: 4 }) }),
        expect.objectContaining({ kind: "point", x: 60, y: 7 }),
        expect.objectContaining({ kind: "point", x: 103, y: 4 })
      ]));
    }, undefined, undefined, extractLibrary);
  });

  it.each(["Group", "Module"] as const)("#2628 Extract rejects missing Rust evidence for newly released %s consumer", async scope => {
    const source = extractProbe(scope === "Group" ? "group" : "module", ["right"], true);
    const from = extractSlotStart(source, "right");
    await setupNative(source, from, "<?>", async rig => {
      const admitted = () => rig.panel.reveal.mock.calls.filter(call => call[1] === false).length;
      const previousAdmission = admitted();
      const { complete, started, from, to } = await startExtractPick(rig, "right");
      await vi.waitFor(() => expect(admitted()).toBe(previousAdmission + 1));
      const errorsBefore = mocks.showErrorMessage.mock.calls.length;
      let matchingCompletion = false;
      let verified: boolean | undefined;
      const verify = rig.host.verifyUnassignedReferencePickCompletion.bind(rig.host);
      const proof = trackMock(vi.spyOn(rig.host, "verifyUnassignedReferencePickCompletion")).mockImplementation(async (...args) => {
        matchingCompletion = args[1].range.from === from && args[1].range.to === to && args[1].replacement === "CutEnd";
        try {
          const result = await verify(...args);
          if (matchingCompletion) verified = result;
          return result;
        } finally {
          matchingCompletion = false;
        }
      });
      let stripped = false;
      mocks.evaluateRust = async input => {
        const result = await rig.rust.evaluateInput(input);
        const consumer = input.elements.find(element => element.name === "AfterMiddle");
        if (matchingCompletion && consumer && !stripped) {
          expect(result.errors).toEqual([]);
          const part = input.elements.find(element => element.name === "Middle");
          expect(result.computedGeometry.some(geometry => geometry.elementId === part?.id)).toBe(true);
          expect(result.computedGeometry.find(geometry => geometry.elementId === consumer.id))
            .toMatchObject({ kind: "point", x: 60, y: 7 });
          stripped = true;
          return { ...result, computedGeometry: result.computedGeometry.filter(geometry => geometry.elementId !== consumer.id) };
        }
        return result;
      };
      try {
        await complete();
        expect(verified).toBe(false);
        expect(stripped).toBe(true);
        await vi.waitFor(() => expect(rig.replies()).toContainEqual(expect.objectContaining({
          type: "referencePickCancelRequest", requestId: started.requestId
        })));
        await vi.waitFor(() => expect(mocks.showErrorMessage.mock.calls.length).toBeGreaterThan(errorsBefore));
        expect(rig.patches).toEqual([]);
        expect(rig.doc.getText()).toBe(source);
      } finally {
        proof.mockRestore();
      }
    }, undefined, undefined, extractLibrary);
  });

  it("#2628 Extract rechecks saved dependency and refuses the now-stale receipt", async () => {
    const source = extractProbe("module", ["left"]);
    await setupNative(source, extractSlotStart(source, "left"), "<?>", async rig => {
      const { complete } = await startExtractPick(rig, "left");
      let changedSavedDependency = false;
      mocks.evaluateRust = async input => {
        const result = await rig.rust.evaluateInput(input);
        if (input.elements.some(element => element.name === "Middle") && !changedSavedDependency) {
          expect(result.errors).toEqual([]);
          await writeFile(rig.savedPath, extractLibrary.replace("31,y:41", "39,y:41"));
          changedSavedDependency = true;
        }
        return result;
      };
      const errorsBefore = mocks.showErrorMessage.mock.calls.length;
      await complete();
      expect(changedSavedDependency).toBe(true);
      expect(mocks.showErrorMessage.mock.calls.length > errorsBefore ||
        rig.replies().some(reply => reply.type === "referencePickCancelRequest")).toBe(true);
      expect(rig.patches).toEqual([]);
      expect(rig.doc.getText()).toBe(source);
    }, undefined, undefined, extractLibrary);
  });

  it("#2916 Extract verifies both direct Example occurrences of the same Module",async()=>{
    const source=extractProbe("module",["right"],true).replace(" instance Demo = Face(S:Settings)",
      " instance Demo = Face(S:Settings)\n instance AlsoDemo = Face(S:Settings)");
    await setupNative(source,extractSlotStart(source,"right"),"<?>",async rig=>{
      const pick=await startExtractPick(rig,"right");await pick.complete();
      expect(rig.patches).toEqual([{from:pick.from,to:pick.to,text:"CutEnd"}]);
      const completed=await rig.currentCompleted(rig.doc.getText());
      const native=evaluationPayloadToResult(await rig.rust.evaluate(completed.document.elements,buildEvaluationOptions({compiledDocument:completed,evaluationLimitIndex:undefined})));
      expect(native.errors).toEqual([]);
      expect([...native.computedGeometry.values()].filter(row=>row.name==="Middle")).toHaveLength(2);
      await rig.undo();expect(rig.doc.getText()).toBe(source);
    },undefined,undefined,extractLibrary);
  });

  type TextScope = "Root" | "Group" | "Module";
  type TextSlot = "anchor" | "length";
  const textProbe = (scope: TextScope, holes: readonly TextSlot[]) => {
    const anchor = holes.includes("anchor") ? "<?>" : "P";
    const receiver = holes.includes("length") ? "<?>" : "L";
    const body = [
      "point P = coordinate(x:0,y:2)", "line L = segment(start:(0,0),end:(40,0))",
      `text Measured = label(text: "literal <?> | \${${receiver}#length}", anchor: ${anchor}, size:3)`,
      "point Independent = coordinate(x:" + (scope === "Module" ? "S.x" : "Settings.x") + ",y:31)"
    ];
    const block = scope === "Root" ? body : ["namespace Outer {", "  namespace Inner {", ...body.map(line => "    " + line), "  }", "}"];
    return ["nui 1", 'import "./lib.nui" as lib', "const Settings: lib::Config = lib::Config(x:23)",
      ...(scope === "Module"
        ? ["export module Ear(S:lib::Config) {", ...block.map(line => "  " + line), "}",
          "module Other() {", "  point P = coordinate(x:80,y:92)", "  line L = segment(start:(0,0),end:(90,0))", "}",
          "example {", "  instance Demo = Ear(S:Settings)", "  instance Homonym = Other()", "}"]
        : block), "instance Neighbor = lib::Mark()"].join("\n");
  };
  const textSlotStart = (source: string, slot: TextSlot) => slot === "anchor"
    ? source.indexOf("anchor: <?>") + "anchor: ".length : source.indexOf("${<?>#length}") + 2;
  const textAuditCases = ["complete", "anchor", "length", "dual-anchor", "dual-length"] as const;
  it.each((["Root", "Group", "Module"] as const).flatMap(scope => textAuditCases.map(pick => ({ scope, pick }))))(
    "#2628 scoped Text saved graph: $scope $pick", async ({ scope, pick }) => {
      const source = textProbe(scope, pick === "complete" ? [] : pick.startsWith("dual-") ? ["anchor", "length"] : [pick as TextSlot]);
      const picksAnchor = pick.endsWith("anchor");
      const from = pick === "complete" ? source.indexOf("anchor: P")+"anchor: ".length
        : picksAnchor ? source.indexOf("anchor: <?>")+"anchor: ".length : source.indexOf("${<?>#length}")+2;
      const value = pick === "complete" ? "P" : "<?>";
      await setupNative(source, from, value, async ({ run, runAndWaitForPickStart, proof, doc, host, rust, emit, patches, panel }) => {
        const authority = pick === "complete"
          ? await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument)
          : await host.unassignedReferencePickSemanticSnapshotFor(doc as unknown as vscode.TextDocument, proof.to);
        const registrations = panel.webview.onDidReceiveMessage.mock.results;
        const registeredBefore = registrations.length;
        const documentVersion = doc.version;
        const request=pick==="complete"?undefined:await runAndWaitForPickStart({requireGraphSnapshot:true});
        if(pick==="complete")await run();
        const visible = pick === "complete" ? authority?.compiled : authority?.compiled.unassignedReferenceDraft?.compiled;
        if (!visible || !isLastGoodDslDocument(visible)) throw Error("Missing current scoped Text authority");
        if (pick !== "complete") {
          const state = host.diagnosticsStateFor(doc as unknown as vscode.TextDocument);
          if (state.status !== "current" || state.owner !== "multi-document") throw Error("Missing saved Text graph");
          const graph = state.snapshot.graph;
          const authored = graph.nodes.get(graph.rootDocumentId)!.artifact;
          const label = authored.parsed.statements.findIndex(row => row.kind === "element" && row.name === "Measured");
          expect(authority?.compiled.unassignedReferenceDraft?.excludedStatementIds)
            .toEqual(new Set([authored.statementIdByStatementIndex.get(label)]));
          if (scope === "Module") {
            const demoIndex = authored.parsed.statements.findIndex(row => row.kind === "moduleInstance" && row.name === "Demo");
            const demoId = authored.statementIdByStatementIndex.get(demoIndex);
            expect(demoId).toBeDefined();
            for (const slot of authority?.compiled.graphUnassignedReferenceTargets?.get(label) ?? []) {
              expect(slot.exampleInstanceIds).toEqual([demoId]);
            }
          }
          const literal = source.indexOf("literal <?>") + "literal <?>".length;
          expect(await host.unassignedReferencePickSemanticSnapshotFor(doc as unknown as vscode.TextDocument, literal)).toBeNull();
          expect(visible.moduleRuntimeContext?.graph.rootSource).toBe(graph.rootSource);
          expect(visible.moduleRuntimeContext?.graph.dependencyFingerprints).toBe(graph.dependencyFingerprints);
          expect(graph.dependencyFingerprints.size).toBe(1);
          const formal = state.snapshot.formalOutput ?? compileDslDocument(source, {
            sourcePurpose: "formal-output", preparsed: authored.parsed, sourceRevision: graph.rootSource.sourceRevision,
            assignedStatementIds: authored.statementIdByStatementIndex, moduleRuntimeContext: visible.moduleRuntimeContext
          });
          expect(formal.diagnostics.some(item => item.severity === "error")).toBe(true);
          if ("compiled" in formal) expect(formal.compiled?.unassignedReferenceDraft).toBeUndefined();
          else expect(formal.unassignedReferenceDraft).toBeUndefined();
        }
        const result = evaluationPayloadToResult(await rust.evaluate(visible.document.elements,
          buildEvaluationOptions({ compiledDocument:visible,evaluationLimitIndex:undefined })));
        expect(result.errors).toEqual([]);
        const areas = [...result.computedGeometry.values()];
        expect(areas.find(shape=>shape.name==="Independent")).toMatchObject({kind:"point",x:23,y:31});
        expect(areas.find(shape=>shape.name==="Fixed")).toMatchObject({kind:"point",x:31,y:41});
        if (pick === "complete") {
          expect(areas.find(shape=>shape.name==="Measured")).toMatchObject({kind:"text",text:"literal <?> | 40",anchor:{x:0,y:2}});
          const shape = areas.find(area=>area.name==="Measured")!;
          const labelIndex = visible.statements.findIndex(row=>row.kind==="element"&&row.name==="Measured");
          const statementMap = visible.statementMap;
          if (scope === "Module") {
            expect(statementMap.elementIdByStatementIndex.get(labelIndex)).toBeUndefined();
            expect(sourceOwnerForRuntimeElementId(visible,shape.elementId)).toMatchObject({
              kind:"moduleBody",sourceStatementId:statementMap.statementIdByStatementIndex?.get(labelIndex),
              source:{kind:"root-current",documentId:visible.moduleRuntimeContext?.rootDocumentId}
            });
            expect(visible.moduleMaterialization?.originByRuntimeElementId.get(shape.elementId)?.instancePath).toHaveLength(1);
          } else {
            expect(statementMap.elementIdByStatementIndex.get(labelIndex)).toBe(shape.elementId);
          }
          return;
        }
        expect(areas.find(shape=>shape.name==="Measured")).toBeUndefined();
        if(!request?.graphSnapshot)throw Error("No registered Text Pick request");
        expect(request.targetProof).toMatchObject({range:proof,oldText:value,expectedGeometryInterface:picksAnchor?"point":"path"});
        const started=request.graphSnapshot!.result;
        const candidate=picksAnchor?"P":"L";
        expect(started.candidateReferences).toContainEqual({base:candidate});
        expect(started.candidateReferences).not.toContainEqual({base:picksAnchor?"L":"P"});
        expect(started).toMatchObject({ requestId: request.requestId, documentUri: doc.uri.toString(), documentVersion });
        const addedRegistrations = registrations.slice(registeredBefore);
        expect(addedRegistrations).toHaveLength(1);
        const registration = addedRegistrations[0]?.value;
        if (!registration || typeof registration.dispose !== "function") throw Error("Missing registered Text Pick listener");
        // The listener queues confirmation work; emitting is not its completion.
        const terminal = new Promise<{ edits: number; finalVersion: number }>((resolve, reject) => {
          const dispose = registration.dispose.bind(registration);
          let ended = false;
          const observer = trackMock(vi.spyOn(registration, "dispose")).mockImplementation(() => {
            const disposed = dispose();
            ended = true;
            resolve({ edits: patches.length, finalVersion: doc.version });
            return disposed;
          });
          onTestFinished(() => {
            observer.mockRestore();
            if (!ended) reject(Error("Test finished before the registered Text Pick listener terminated"));
          });
        });
        void terminal.catch(() => {});
        await emit(started);
        await emit({...started,status:"confirmed",resultKind:"geometry",references:[{base:candidate}]});
        // Refusal and cancellation can also terminate the registered listener.
        expect(await terminal).toEqual({ edits: 1, finalVersion: documentVersion + 1 });
        expect(patches).toEqual([{...proof,text:candidate}]);
        expect(doc.getText()).toBe(source.slice(0,from)+candidate+source.slice(proof.to));
      });
    });
  const startTextPick = async (
    rig: Parameters<Parameters<typeof setupNative>[3]>[0], slot: TextSlot, observeTerminal = false
  ) => {
    const idle=rig.pickListenerCount();
    const source = rig.doc.getText();
    const from = textSlotStart(source, slot), to = from + "<?>".length;
    const start = rig.doc.positionAt(from), end = rig.doc.positionAt(to);
    Object.assign(rig.editor.selection, { anchor: start, active: end, start, end, isEmpty: false });
    rig.editor.selections = [rig.editor.selection];
    const before = rig.replies().filter(reply => reply.type === "referencePickStartRequest").length;
    expect((await rig.currentDraftAt(to)).documentVersion).toBe(rig.doc.version);
    await rig.acknowledge();
    const registrations = rig.panel.webview.onDidReceiveMessage.mock.results;
    const registeredBefore = registrations.length;
    const request=await rig.runAndWaitForPickStart({requireGraphSnapshot:true});
    const starts=rig.replies().filter(reply=>reply.type==="referencePickStartRequest");
    expect(starts.length).toBeGreaterThan(before);
    expect(starts.at(-1)).toBe(request);
    const result = request.graphSnapshot!.result;
    const replacement = slot === "anchor" ? "P" : "L";
    expect(request.targetProof).toMatchObject({ range: { from, to }, expectedGeometryInterface: slot === "anchor" ? "point" : "path" });
    const terminal = observeTerminal ? new Promise<{
      requestId: number; documentUri: string; documentVersion: number;
      finalVersion: number; edits: number; canvasVisible: boolean;
    }>((resolve, reject) => {
      expect(registrations.slice(registeredBefore)).toHaveLength(1);
      const registration = registrations[registeredBefore]?.value;
      if (!registration || typeof registration.dispose !== "function") throw Error("Missing registered Text Pick listener");
      const { requestId, documentUri, documentVersion } = result;
      expect({ requestId, documentUri, documentVersion }).toEqual({
        requestId: request.requestId, documentUri: rig.doc.uri.toString(), documentVersion: rig.doc.version
      });
      const dispose = registration.dispose.bind(registration);
      let ended = false;
      const observer = trackMock(vi.spyOn(registration, "dispose")).mockImplementation(() => {
        const disposed = dispose();
        ended = true;
        resolve({ requestId, documentUri, documentVersion,
          finalVersion: rig.doc.version, edits: rig.patches.length, canvasVisible: rig.panel.visible });
        return disposed;
      });
      onTestFinished(() => {
        observer.mockRestore();
        if (!ended) reject(Error("Test finished before the registered Text Pick listener terminated"));
      });
      onTestFailed(() => {
        console.error("Text Pick terminal", { requestId, documentUri, documentVersion, ended,
          finalVersion: rig.doc.version, edits: rig.patches.length, canvasVisible: rig.panel.visible });
      });
    }) : undefined;
    // Teardown can reject even if an earlier assertion failed before awaiting
    // the receipt. The original promise still rejects for its actual caller.
    void terminal?.catch(() => {});
    await rig.emit(result);
    const message={...result,status:"confirmed",resultKind:"geometry",references:[{base:replacement}]};
    return {result,from,to,replacement,terminal,
      complete:()=>rig.emit(message),
      completeAndRetire:()=>rig.emitAndWaitForPickRetirement(idle,message),
      cancelAndRetire:()=>rig.emitAndWaitForPickRetirement(idle,{...result,status:"canceled"})
    };
  };

  it.each((["Group", "Module"] as const).flatMap(scope => (["anchor", "length"] as const).map(first => ({ scope, first }))))(
    "#2628 scoped Text saved graph: $scope fills $first first with one edit per role", async ({ scope, first }) => {
    const roles = [first, first === "anchor" ? "length" : "anchor"] as const;
    const source = textProbe(scope, roles);
    await setupNative(source, textSlotStart(source, roles[0]), "<?>", async rig => {
      const canceled = await startTextPick(rig, roles[0]);
      await canceled.cancelAndRetire();
      await canceled.complete();
      expect(rig.doc.getText()).toBe(source);
      expect(rig.patches).toEqual([]);
      let undoSource = source;
      for (const [step, slot] of roles.entries()) {
        undoSource = rig.doc.getText();
        const observeTerminal = scope === "Module" && first === "length" && step === 1;
        const expectedVersion = rig.doc.version;
        const pick = await startTextPick(rig, slot, observeTerminal);
        await pick.completeAndRetire();
        if (observeTerminal) {
          if (!pick.terminal) throw Error("Missing Text Pick terminal observation");
          // A queued confirmation is not the end of this request. Disposal is
          // also not proof of success; the exact edit is still required below.
          expect(await pick.terminal).toEqual({
            requestId: pick.result.requestId, documentUri: rig.doc.uri.toString(), documentVersion: expectedVersion,
            finalVersion: expectedVersion + 1, edits: step + 1, canvasVisible: true
          });
          expect(rig.patches).toHaveLength(step + 1);
        } else {
          expect(rig.patches).toHaveLength(step+1);
        }
        expect(rig.patches[step]).toEqual({ from: pick.from, to: pick.to, text: pick.replacement });
        expect(rig.doc.getText()).toBe(undoSource.slice(0, pick.from) + pick.replacement + undoSource.slice(pick.to));
      }
      expect(rig.doc.getText()).toBe(textProbe(scope, []));
      const native = rig.doc as unknown as vscode.TextDocument;
      const completeSource = rig.doc.getText();
      const completed = await rig.currentCompleted(completeSource);
      const completedVersion = rig.doc.version;
      const evaluateText = async (current: LastGoodDslDocument) => {
        const output = evaluationPayloadToResult(await rig.rust.evaluate(current.document.elements,
          buildEvaluationOptions({ compiledDocument: current, evaluationLimitIndex: undefined })));
        expect(output.errors).toEqual([]);
        expect([...output.computedGeometry.values()].find(shape => shape.name === "Measured"))
          .toMatchObject({ kind: "text", text: "literal <?> | 40", anchor: { x: 0, y: 2 } });
      };
      await evaluateText(completed);
      const offset = textSlotStart(undoSource, roles[1]) + "<?>".length;
      const readOwner = rig.host as unknown as { readSavedSnapshot(uri: vscode.Uri): Promise<DependencySavedSourceSnapshot> };
      const realRead = readOwner.readSavedSnapshot.bind(readOwner);
      let acquired!: () => void;
      const readEntered = new Promise<void>(resolve => { acquired = resolve; });
      let release!: () => void;
      const heldRead = new Promise<void>(resolve => { release = resolve; });
      // Exercise the previously timed-out Group length-first Undo with the
      // real saved dependency read deliberately held, not a timing deadline.
      const holdUndo = scope === "Group" && first === "length";
      const observer = holdUndo ? trackMock(vi.spyOn(readOwner, "readSavedSnapshot")).mockImplementationOnce(async uri => {
        expect(uri.fsPath).toBe(rig.savedPath);
        const result = await realRead(uri);
        acquired();
        await heldRead;
        return result;
      }) : undefined;
      onTestFinished(release);
      try {
        await rig.undo();
        expect(rig.doc.getText()).toBe(undoSource);
        expect(rig.doc.version).toBe(completedVersion + 1);
        expect(rig.patches).toHaveLength(2);
        let settled = false;
        const pending = rig.currentDraftAt(offset).finally(() => { settled = true; });
        void pending.catch(() => {});
        if (holdUndo) {
          await readEntered;
          expect(rig.host.diagnosticsStateFor(native)).toMatchObject({ status: "building", documentVersion: rig.doc.version });
          expect(settled).toBe(false);
          release();
        }
        const restored = await pending;
        expect(restored.sourceText).toBe(undoSource);
        expect(restored.documentVersion).toBe(completedVersion + 1);
        expect(restored.compiled.unassignedReferenceDraft).toBeDefined();
        const targets = [...restored.compiled.graphUnassignedReferenceTargets!.values()].flat();
        expect(targets).toHaveLength(1);
        expect(targets[0]).toMatchObject({
          role: "geometry",
          ...(roles[1] === "anchor" ? { label: "anchor", geometryInterface: "point", textLabelAnchor: true }
            : { label: "text", geometryInterface: "path", structuredSlot: { field: "lengthReceiver" } }),
          range: { from: offset - "<?>".length, to: offset }
        });
        const literal = undoSource.indexOf("literal <?>") + "literal <?>".length;
        expect(await rig.host.unassignedReferencePickSemanticSnapshotFor(native, literal)).toBeNull();
      } finally {
        release();
        observer?.mockRestore();
      }
      await rig.redo();
      expect(rig.doc.getText()).toBe(completeSource);
      expect(rig.doc.version).toBe(completedVersion + 2);
      await evaluateText(await rig.currentCompleted(completeSource));
      expect(rig.patches).toHaveLength(2);
    });
  });

  it("#2628 scoped Text saved graph: resumes the remaining Module role after saving and reopening", async () => {
    const dir = realpathSync(await mkdtemp(join(tmpdir(), "nui-2628-text-reopen-")));
    const source = textProbe("Module", ["anchor", "length"]);
    let original: TestDocument | undefined;
    try {
      await setupNative(source, textSlotStart(source, "length"), "<?>", async rig => {
        original = rig.doc;
        await (await startTextPick(rig, "length")).completeAndRetire();
        expect(rig.doc.getText()).toBe(textProbe("Module", ["anchor"]));
        await writeFile(join(dir, "root.nui"), rig.doc.getText());
      }, dir);
      const saved = await readFile(join(dir, "root.nui"), "utf8");
      await setupNative(saved, textSlotStart(saved, "anchor"), "<?>", async rig => {
        expect(rig.doc).not.toBe(original);
        expect(rig.doc.uri.toString()).toBe(original?.uri.toString());
        await (await startTextPick(rig, "anchor")).completeAndRetire();
        expect(rig.patches).toHaveLength(1);
        expect(rig.doc.getText()).toBe(textProbe("Module", []));
      }, dir);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it.each(["stale dependency", "missing Rust Text"] as const)("#2628 scoped Text saved graph: refuses %s at completion", async failure => {
    const source = textProbe("Module", ["anchor"]);
    await setupNative(source, textSlotStart(source, "anchor"), "<?>", async rig => {
      const pick = await startTextPick(rig, "anchor", true);
      let intervened = false;
      mocks.evaluateRust = async input => {
        const result = await rig.rust.evaluateInput(input);
        const label = input.elements.find(element => element.name === "Measured");
        if (label && !intervened) {
          expect(result.errors).toEqual([]);
          expect(result.computedGeometry.find(shape => shape.elementId === label.id))
            .toMatchObject({ kind: "text", text: "literal <?> | 40", anchor: { x: 0, y: 2 } });
          intervened = true;
          if (failure === "stale dependency") await writeFile(rig.savedPath, library.replace("31,y:41", "39,y:41"));
          else return { ...result, computedGeometry: result.computedGeometry.filter(shape => shape.elementId !== label.id) };
        }
        return result;
      };
      const errorsBefore = mocks.showErrorMessage.mock.calls.length;
      await pick.complete();
      // Confirmation is queued asynchronously; observe its actual terminal
      // listener lifetime rather than imposing a one-second polling deadline.
      if (!pick.terminal) throw Error("Missing Text Pick terminal observation");
      expect(await pick.terminal).toMatchObject({
        requestId:pick.result.requestId, documentUri:pick.result.documentUri,
        documentVersion:pick.result.documentVersion, finalVersion:pick.result.documentVersion,
        edits:0, canvasVisible:true
      });
      expect(intervened).toBe(true);
      expect(mocks.showErrorMessage.mock.calls.length > errorsBefore ||
        rig.replies().some(reply => reply.type === "referencePickCancelRequest")).toBe(true);
      expect(rig.patches).toEqual([]);
      expect(rig.doc.getText()).toBe(source);
    });
  });

  it.each(["Group", "Module"] as const)("#2628 scoped Text saved graph: %s picks an ordinary label anchor without a measurement", async scope => {
    const source = textProbe(scope, ["anchor"]).replace(" | ${L#length}", "");
    const from = textSlotStart(source, "anchor");
    await setupNative(source, from, "<?>", async rig => {
      await (await startTextPick(rig, "anchor")).completeAndRetire();
      expect(rig.patches).toEqual([{ from, to: from + "<?>".length, text: "P" }]);
      const current=await rig.currentCompleted(source.slice(0,from)+"P"+source.slice(from+3));
      const result = evaluationPayloadToResult(await rig.rust.evaluate(current.document.elements,
        buildEvaluationOptions({ compiledDocument: current, evaluationLimitIndex: undefined })));
      expect(result.errors).toEqual([]);
      expect([...result.computedGeometry.values()].find(shape => shape.name === "Measured"))
        .toMatchObject({ kind: "text", text: "literal <?>", anchor: { x: 0, y: 2 } });
    });
  });

  it("#2628 scoped Text saved graph rejects a non-geometry length sibling",async()=>{
    const invalid=textProbe("Module",["length"]).replace("${<?>#length}","${<?>#length} ${P#length}");
    await setupNative(invalid,textSlotStart(invalid,"length"),"<?>",async rig=>{
      expect(await rig.host.unassignedReferencePickSemanticSnapshotFor(rig.doc as unknown as vscode.TextDocument,rig.proof.to)).toBeNull();
      await rig.run();expect(rig.replies().some(reply=>reply.type==="referencePickStartRequest")).toBe(false);expect(rig.patches).toEqual([]);
    });
  });

  const sharedAnchorText = () => textProbe("Module", ["anchor"])
      .replace(" | ${L#length}", "")
      .replace("point P = coordinate(x:0,y:2)", "point P = coordinate(x:S.x,y:2)")
      .replace("const Settings: lib::Config = lib::Config(x:23)", [
        "const Settings: lib::Config = lib::Config(x:23)",
        "const OtherSettings: lib::Config = lib::Config(x:59)",
        "point P = coordinate(x:121,y:92)"
      ].join("\n"))
      .replace("instance Demo = Ear(S:Settings)", "instance Demo = Ear(S:Settings)\n  instance OtherDemo = Ear(S:OtherSettings)");
  it.each([
    { targetX: 23, mode: "first occurrence" },
    { targetX: 59, mode: "second occurrence" },
    { targetX: 23, mode: "missing second label" },
    { targetX: 23, mode: "changed independent point" },
    { targetX: 23, mode: "changed saved dependency" },
    { targetX: 23, mode: "forged reference" },
    { targetX: 23, mode: "canceled" }
  ] as const)("#2628 exact rendered shared Text anchor: $mode", async ({ targetX, mode }) => {
    const source = sharedAnchorText();
    const from = textSlotStart(source, "anchor");
    const previousApi = vscodeWebviewApi();
    const width = trackMock(vi.spyOn(HTMLElement.prototype, "clientWidth", "get")).mockReturnValue(500);
    const height = trackMock(vi.spyOn(HTMLElement.prototype, "clientHeight", "get")).mockReturnValue(400);
    const rect = trackMock(vi.spyOn(HTMLElement.prototype, "getBoundingClientRect")).mockReturnValue({
      x: 0, y: 0, top: 0, left: 0, width: 500, height: 400, right: 500, bottom: 400, toJSON: () => ({})
    } as DOMRect);
    const ctx = trackMock(vi.spyOn(HTMLCanvasElement.prototype, "getContext")).mockReturnValue(new Proxy({}, {
      get: (_target, key) => key === "measureText" ? (value: string) => ({ width: value.length * 6 }) : () => undefined,
      set: () => true
    }) as CanvasRenderingContext2D);
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    await setupNative(source, from, "<?>", async rig => {
      const panel = mocks.panels.at(-1)!;
      const baseReceive = messageHandlerFor(panel);
      const sent: VscodeToExtensionMessage[] = [];
      const received: ExtensionToVscodeMessage[] = [];
      const tasks = new Set<Promise<unknown>>();
      const errors: unknown[] = [];
      const track = (job: Promise<unknown>) => {
        const task = job.catch(e => { errors.push(e); });
        tasks.add(task);
        void task.then(() => tasks.delete(task));
      };
      const deliver = (message: ExtensionToVscodeMessage) => {
        const data = JSON.parse(JSON.stringify(message));
        track(Promise.resolve().then(() => act(() => window.dispatchEvent(new MessageEvent("message", { data })))));
      };
      panel.webview.postMessage.mockImplementation((message: ExtensionToVscodeMessage) => {
        received.push(message);
        deliver(message);
        return Promise.resolve(true);
      });
      const api: VscodeWebviewApi = { postMessage: message => {
        sent.push(message);
        track(Promise.resolve().then(async () => {
          await baseReceive(JSON.parse(JSON.stringify(message)));
          await rig.emit(mode === "forged reference" && message.type === "referencePickResult" &&
            message.status === "confirmed" && message.resultKind === "geometry"
            ? { ...message, references: [{ base: "::P" }] } : message);
        }));
      } };
      const flush = async () => {
        for (let count = 0; count < 30; count++) {
          await act(async () => { await Promise.all([...tasks]); });
          if (!tasks.size) return;
        }
        throw Error("Webview and Host did not settle");
      };
      useCadDocumentStore.setState(initialCadDocumentState());
      useCadUiStore.setState(initialCadUiState());
      setVscodeWebviewApi(api);
      const { VSCodeApp } = await vi.importActual<typeof import("../../src/vscode/VSCodeApp")>(
        "../../src/vscode/VSCodeApp.tsx?2624-shared-text-anchor"
      );
      const mounted = render(createElement(VSCodeApp, { api }));
      try {
        const viewport = mounted.container.querySelector<HTMLDivElement>("[data-canvas-viewport='true']")!;
        expect(viewport).toBeTruthy();
        Object.assign(viewport, { setPointerCapture: trackMock(vi.fn()), hasPointerCapture: () => false, releasePointerCapture: trackMock(vi.fn()) });
        await flush();
        const authoritative = await vi.waitFor(async () => {
          const snapshot = await rig.host.unassignedReferencePickSemanticSnapshotFor(rig.doc as unknown as vscode.TextDocument, rig.proof.to);
          const draft = snapshot?.compiled.unassignedReferenceDraft;
          if (!snapshot || !draft || !isLastGoodDslDocument(draft.compiled)) throw Error("No saved graph draft");
          expect(draft.excludedStatementIds.size).toBe(1);
          expect(snapshot.compiled.document).toBeNull();
          const graph = snapshot.compiled.moduleRuntimeContext?.graph;
          const context = draft.compiled.moduleRuntimeContext;
          expect(context?.graph.rootSource).toBe(graph?.rootSource);
          expect(context?.graph.dependencyFingerprints).toBe(graph?.dependencyFingerprints);
          return draft.compiled;
        });
        const baseline = evaluationPayloadToResult(await rig.rust.evaluate(authoritative.document.elements,
          buildEvaluationOptions({ compiledDocument: authoritative, evaluationLimitIndex: undefined })));
        const authentic = [...baseline.computedGeometry.values()].find(shape =>
          shape.kind === "point" && shape.name === "P" && shape.x === targetX && shape.y === 2);
        if (authentic?.kind !== "point") throw Error("No independently evaluated target point");
        const authored = authoritative.moduleMaterialization!.originByRuntimeElementId.get(authentic.elementId);
        expect(authored?.kind).toBe("moduleBody");
        expect(authored?.instancePath).toHaveLength(1);
        const other = [...baseline.computedGeometry.values()].find(point =>
          point.kind === "point" && point.name === "P" && point.y === 2 && point.x !== targetX);
        expect(other?.elementId).toBeDefined();
        const otherOwner = authoritative.moduleMaterialization!.originByRuntimeElementId.get(other!.elementId);
        expect(otherOwner?.sourceStatementId).toBe(authored?.sourceStatementId);
        expect(otherOwner?.instancePath).not.toEqual(authored?.instancePath);
        const terminalIdle=rig.pickListenerCount();
        await rig.acknowledge();
        await act(async () => { await rig.run(); });
        await flush();
        // #3087 exception: mounted Webview receipt, not the Host transport
        // publication. Keep the separate UI-delivery oracle.
        const request = await vi.waitFor(() => {
          const request = received.findLast(m => m.type === "referencePickStartRequest");
          if (!request?.graphSnapshot) throw Error(JSON.stringify({ received: received.map(m => m.type), sent: sent.map(m=>m.type),
            recentPanel: rig.replies().map(m => m.type), errors: errors.map(String), warning: mocks.showWarningMessage.mock.calls,
            errorsHost: mocks.showErrorMessage.mock.calls }));
          return request;
        }, {timeout: 3000});
        expect(new Set(request.graphSnapshot!.result.candidateReferences.map(reference=>sourceReferenceText(reference,true))))
          .toEqual(new Set(["P","Independent","L#start","L#end"]));
        expect(new Set(request.graphSnapshot!.session.candidates.filter(candidate =>
          candidate.options.some(option => option.reference.base === "P")).map(candidate => candidate.elementId)))
          .toEqual(new Set([authentic.elementId, other!.elementId]));
        await vi.waitFor(() => expect(sent.some(m => m.type === "referencePickResult" && m.status === "started")).toBe(true));
        const graphCandidates = request.graphSnapshot!.session.candidates;
        const accepted = graphCandidates.find(candidate => candidate.elementId === authentic.elementId);
        expect(accepted?.options).toContainEqual(expect.objectContaining({kind:"point",point:expect.objectContaining({x:targetX,y:2,elementId:authentic.elementId}),reference:{base:"P"}}));
        const circles = () => [...mounted.container.querySelectorAll<SVGCircleElement>("[data-reference-pick-visuals] circle")];
        const point = await vi.waitFor(() => {
          const view = mounted.container.querySelector("[data-reference-pick-visuals]");
          if (!view) throw Error("No rendered Pick overlay");
          const [w,h] = view.getAttribute("viewBox")!.split(" ").slice(2).map(Number);
          const screen = worldToScreen({x:authentic.x,y:authentic.y},{width:w!,height:h!},useCadUiStore.getState().canvasViewport);
          expect(circles().some(circle => Math.abs(Number(circle.getAttribute("cx")) - screen.x) < 1e-6 &&
            Math.abs(Number(circle.getAttribute("cy")) - screen.y) < 1e-6)).toBe(true);
          return screen;
        });
        viewport.focus();
        await act(async () => {
          fireEvent.pointerMove(viewport, {clientX:point.x,clientY:point.y,pointerId:2624});
        });
        await vi.waitFor(() => expect(circles().some(circle => circle.getAttribute("r") === "8" &&
          Math.abs(Number(circle.getAttribute("cx")) - point.x) < 1e-6 &&
          Math.abs(Number(circle.getAttribute("cy")) - point.y) < 1e-6)).toBe(true));
        await act(async () => {
          fireEvent.pointerDown(viewport, {button:0,buttons:1,clientX:point.x,clientY:point.y,pointerId:2624});
          fireEvent.pointerUp(viewport, {button:0,buttons:0,clientX:point.x,clientY:point.y,pointerId:2624});
        });
        const choiceButton = [...mounted.container.querySelectorAll<HTMLButtonElement>(".reference-pick-candidate-menu button")].find(
          option => option.textContent?.trim() === "P"
        );
        if (choiceButton) await act(async () => { fireEvent.click(choiceButton); });
        let sawProposedLabels = false;
        if (mode === "missing second label" || mode === "changed independent point" || mode === "changed saved dependency") {
          mocks.evaluateRust = async input => {
            const output = await rig.rust.evaluateInput(input);
            const labels = output.computedGeometry.filter(shape => shape.kind === "text");
            if (labels.length !== 2 || sawProposedLabels) return output;
            sawProposedLabels = true;
            if (mode === "changed saved dependency") {
              await writeFile(rig.savedPath, library.replace("31,y:41", "39,y:41"));
              return output;
            }
            if (mode === "missing second label") return { ...output, computedGeometry: output.computedGeometry.filter(
              shape => shape.elementId !== labels[1]!.elementId) };
            return { ...output, computedGeometry: output.computedGeometry.map(shape =>
              shape.kind === "point" && shape.name === "Fixed" ? { ...shape, x: shape.x + 1 } : shape) };
          };
        }
        const errorsBefore = mocks.showErrorMessage.mock.calls.length;
        const retired=rig.waitForPickRetirement(terminalIdle);
        await act(async () => { fireEvent.keyDown(viewport,{key:mode === "canceled" ? "Escape" : "Enter"}); });
        await flush();
        await retired;
        if (mode === "canceled") {
          expect(sent.some(m => m.type === "referencePickResult" && m.status === "canceled")).toBe(true);
          expect(rig.patches).toEqual([]);
          expect(rig.doc.getText()).toBe(source);
          return;
        }
        const confirmed = sent.findLast(m => m.type === "referencePickResult" && m.status === "confirmed");
        expect(confirmed).toMatchObject({status:"confirmed",resultKind:"geometry",references:[{base:"P"}]});
        if (mode !== "first occurrence" && mode !== "second occurrence") {
          if (mode !== "forged reference") await vi.waitFor(() => expect(sawProposedLabels).toBe(true));
          await vi.waitFor(() => expect(mocks.showErrorMessage.mock.calls.length > errorsBefore ||
            received.some(message => message.type === "referencePickCancelRequest")).toBe(true));
          await flush();
          expect(rig.patches).toEqual([]);
          expect(rig.doc.getText()).toBe(source);
          expect(errors).toEqual([]);
          return;
        }
        expect(rig.patches).toEqual([{from,to:from+3,text:"P"}]);
        expect(rig.doc.getText()).toBe(source.slice(0,from)+"P"+source.slice(from+3));
        const complete = await rig.currentCompleted(source.slice(0,from)+"P"+source.slice(from+3));
        const result = evaluationPayloadToResult(await rig.rust.evaluate(complete.document.elements,
          buildEvaluationOptions({ compiledDocument: complete, evaluationLimitIndex: undefined })));
        expect(result.errors).toEqual([]);
        const labels = [...result.computedGeometry.values()].filter(shape => shape.kind === "text");
        expect(labels.map(label => [label.anchor?.x, label.anchor?.y])).toEqual([[23,2],[59,2]]);
        expect(labels.find(label => label.anchor?.x === targetX)?.anchor).toMatchObject({elementId:authentic.elementId});
        const independent = [...result.computedGeometry].filter(([,shape]) => shape.kind !== "text");
        expect(independent).toHaveLength(10);
        expect(independent).toEqual([...baseline.computedGeometry]);
        expect(complete.moduleRuntimeContext?.graph.dependencyFingerprints).toEqual(authoritative.moduleRuntimeContext?.graph.dependencyFingerprints);
        await act(async () => { await rig.undo(); });
        expect(rig.doc.getText()).toBe(source);
        expect(errors).toEqual([]);
      } finally {
        mounted.unmount();
        await flush();
        setVscodeWebviewApi(previousApi);
      }
    }).finally(() => {
      width.mockRestore(); height.mockRestore(); rect.mockRestore(); ctx.mockRestore(); vi.unstubAllGlobals();
    });
  }, 20_000);

  it.each([{slots:["length"]},{slots:["anchor","length"]},{slots:["length","anchor"]}] as const)(
    "#2916 shared Text typed property and anchor roles $slots",async ({slots})=>{
      const source=textProbe("Module",slots).replace("instance Demo = Ear(S:Settings)","instance Demo = Ear(S:Settings)\n  instance OtherDemo = Ear(S:Settings)");
      await setupNative(source,textSlotStart(source,slots[0]),"<?>",async rig=>{
        let expected=source;const edits:typeof rig.patches=[];
        for(const slot of slots){
          const idle=rig.pickListenerCount(),pick=await startTextPick(rig,slot);expect(pick.result.candidateReferences).toContainEqual({base:pick.replacement});
          const retired=rig.waitForPickRetirement(idle);await pick.complete();await retired;
          expected=expected.slice(0,pick.from)+pick.replacement+expected.slice(pick.to);edits.push({from:pick.from,to:pick.to,text:pick.replacement});expect(rig.doc.getText()).toBe(expected);expect(rig.patches).toEqual(edits);
        }
        const completed=await rig.currentCompleted(expected),native=evaluationPayloadToResult(await rig.rust.evaluate(completed.document.elements,buildEvaluationOptions({compiledDocument:completed,evaluationLimitIndex:undefined})));
        expect(native.errors).toEqual([]);const labels=[...native.computedGeometry.values()].filter(row=>row.kind==="text");expect(labels).toHaveLength(2);
        for(const label of labels)expect(label).toMatchObject({text:"literal <?> | 40",anchor:{x:0,y:2}});
        for(let i=0;i<slots.length;i++)await rig.undo();expect(rig.doc.getText()).toBe(source);
      });
    });
  it("#2628 shared literal Text does not offer a point missing from one visible occurrence", async () => {
    const source = sharedAnchorText().replace("point P = coordinate(x:S.x,y:2)", "if(S.x < 40) {\npoint P = coordinate(x:S.x,y:2)\n}");
    await setupNative(source, textSlotStart(source, "anchor"), "<?>", async rig => {
      const native = rig.doc as unknown as vscode.TextDocument;
      const authority = await rig.host.unassignedReferencePickSemanticSnapshotFor(native, rig.proof.to);
      const draft = authority?.compiled.unassignedReferenceDraft?.compiled;
      if (!draft || !isLastGoodDslDocument(draft)) throw Error("Missing saved draft");
      const output = evaluationPayloadToResult(await rig.rust.evaluate(draft.document.elements,
        buildEvaluationOptions({ compiledDocument: draft, evaluationLimitIndex: undefined })));
      const visiblePoints = [...output.computedGeometry.values()].flatMap(shape => shape.kind === "point" && shape.name === "P" &&
        shape.y === 2 && output.effectiveVisibleElementIds?.has(shape.elementId) ? [shape.x] : []);
      expect(visiblePoints).toEqual([23]);
      const request=await rig.runAndWaitForPickStart({requireGraphSnapshot:true});
      expect(request.graphSnapshot!.result.candidateReferences.map(reference=>sourceReferenceText(reference,true)).sort()).toEqual(["Independent","L#end","L#start"]);
      expect(rig.patches).toEqual([]);
    });
  });

  it.each(["start","end"] as const)("#2916 literal Text anchor accepts canonical line endpoint %s",async endpoint=>{
    const source=sharedAnchorText(),from=textSlotStart(source,"anchor");
    await setupNative(source,from,"<?>",async({doc,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo})=>{
      const idle=pickListenerCount();
      const request=await runAndWaitForPickStart().then(m=>{if(!m?.graphSnapshot||m.graphSnapshot.result.status!=="started")throw Error("No shared Text endpoint Pick");return m;});
      const result=request.graphSnapshot!.result,selected=result.candidateReferences.find(reference=>sourceReferenceText(reference,true)==="L#"+endpoint);expect(selected).toBeDefined();
      const retired=waitForPickRetirement(idle);await emit(result);await emit({...result,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
      const filled=source.slice(0,from)+"L#"+endpoint+source.slice(from+3);expect(doc.getText()).toBe(filled);expect(patches).toEqual([{from,to:from+3,text:"L#"+endpoint}]);
      const complete=await currentCompleted(filled),native=evaluationPayloadToResult(await rust.evaluate(complete.document.elements,buildEvaluationOptions({compiledDocument:complete,evaluationLimitIndex:undefined})));
      expect(native.errors).toEqual([]);const labels=[...native.computedGeometry.values()].filter(row=>row.kind==="text");
      expect(labels).toHaveLength(2);for(const label of labels)expect(label).toMatchObject({anchor:{x:endpoint==="start"?0:40,y:0}});
      await undo();expect(doc.getText()).toBe(source);
    });
  });

  const sharedAnchorScopeSource=(mode:string)=>{
    const original = sharedAnchorText();
    return mode === "third direct"
        ? original.replace("  instance Homonym", "  instance Third = Ear(S:Settings)\n  instance Homonym")
        : mode === "grouped call" ? original.replace("  instance OtherDemo = Ear(S:OtherSettings)", "  namespace Calls {\n    instance OtherDemo = Ear(S:OtherSettings)\n  }")
        : mode === "formal call" ? original + "\ninstance Formal = Ear(S:Settings)"
        : mode === "shallower author" ? original.replace("    namespace Inner {\n", "").replace("    }\n  }\n}", "  }\n}")
        : mode === "interpolation" ? original.replace('literal <?>"','literal <?> | ${L#length}"')
        : original.replace("line L = segment(start:(0,0),end:(40,0))", "line L = segment(start: <?>,end:(40,0))");
  };
  it.each(["third direct","grouped call","formal call","shallower author"] as const)("#2916 literal Text anchor static occurrence proof $mode",async mode=>{
    const source=sharedAnchorScopeSource(mode);
    const from=textSlotStart(source,"anchor");
    await setupNative(source,from,"<?>",async({doc,host,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,rust,currentCompleted,undo})=>{
      if(mode==="formal call"){
        const state=host.diagnosticsStateFor(doc as unknown as vscode.TextDocument);
        if(state.status!=="current"||state.owner!=="multi-document")throw Error("Missing formal graph");
        const graph=state.snapshot.graph,artifact=graph.nodes.get(graph.rootDocumentId)!.artifact;
        const formal=compileDslDocument(source,{sourcePurpose:"formal-output",preparsed:artifact.parsed,sourceRevision:graph.rootSource.sourceRevision,
          assignedStatementIds:artifact.statementIdByStatementIndex,moduleRuntimeContext:createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph))});
        expect(formal.document).toBeNull();expect(formal.diagnostics.some(row=>row.severity==="error")).toBe(true);
        expect(formal.unassignedReferenceDraft).toBeUndefined();
      }
      const idle=pickListenerCount();
      const request=await runAndWaitForPickStart().then(m=>{
        if(!m?.graphSnapshot)throw Error("Missing static Text occurrence proof");return m;});
      const pick=request.graphSnapshot!.result;
      const selected=pick.candidateReferences.find(ref=>sourceReferenceText(ref,true)==="P");
      expect(selected).toBeDefined();
      const retired=waitForPickRetirement(idle);await emit(pick);
      await emit({...pick,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
      const expected=source.slice(0,from)+"P"+source.slice(from+3);
      expect(doc.getText()).toBe(expected);expect(patches).toHaveLength(1);
      const compiled=await currentCompleted(expected);
      const result=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
      expect(result.errors).toEqual([]);
      const coordinates=[...result.computedGeometry.values()].flatMap(row=>row.kind==="text"&&row.anchor?[row.anchor.x]:[]).sort((a,b)=>a-b);
      expect(coordinates).toEqual(mode==="third direct"||mode==="formal call"?[23,23,59]:[23,59]);
      await undo();expect(doc.getText()).toBe(source);
    });
  });
  it("#2916 shared Text anchor retains the measured label",async()=>{
    const source=sharedAnchorScopeSource("interpolation"),from=textSlotStart(source,"anchor");
    await setupNative(source,from,"<?>",async rig=>{
      const idle=rig.pickListenerCount(),pick=await startTextPick(rig,"anchor");
      const retired=rig.waitForPickRetirement(idle);await pick.complete();await retired;
      expect(rig.patches).toEqual([{from,to:from+3,text:"P"}]);
      const filled=source.slice(0,from)+"P"+source.slice(from+3);expect(rig.doc.getText()).toBe(filled);
      const completed=await rig.currentCompleted(filled),native=evaluationPayloadToResult(await rig.rust.evaluate(completed.document.elements,buildEvaluationOptions({compiledDocument:completed,evaluationLimitIndex:undefined})));
      expect(native.errors).toEqual([]);const labels=[...native.computedGeometry.values()].filter(row=>row.kind==="text");expect(labels).toHaveLength(2);
      for(const label of labels)expect(label).toMatchObject({text:"literal <?> | 40",anchor:{y:2}});
      await rig.undo();expect(rig.doc.getText()).toBe(source);
    });
  });

  it.each([false,true].flatMap(saved=>[false,true].map(draft=>({saved,draft}))))(
    "#2916 nested literal Text anchor draft=$draft saved=$saved",async({saved,draft})=>{
      const old=draft?"<?>":"A";
      const source=["nui 1",...(saved?['import "./lib.nui" as lib',"instance Saved=lib::Mark()"]:[]),
        "module Inner(dx:number) {","point A=coordinate(x:dx,y:3)","point P=coordinate(x:dx+20,y:9)",`text Note=label(text:"literal <?>",anchor:${old},size:3)`,
        "point Keep=coordinate(x:dx+17,y:50)","export { Keep }","}","module Outer(dx:number) {",
        "instance Left=Inner(dx:dx)","namespace G {","instance Right=Inner(dx:dx+40)","}","export { Keep: Left.Keep }","}",
        "example {","instance Demo=Outer(dx:0)","instance Sibling=Outer(dx:100)","}","instance Formal=Outer(dx:200)"].join("\n");
      const from=source.indexOf("anchor:")+7;
      await setupNative(source,from,old,async({doc,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,currentDraftAt,rust,undo})=>{
        const compiled=draft?(await currentDraftAt(from)).compiled:await currentCompleted(source),lang=await import("@nuinuicad/nui-language");
        const target=lang.queryDslReferencePickTarget({source:{normalizedSource:source,sourceRevision:compiled.spans.sourceMap.sourceRevision},position:from,semantic:{compiled,sourceRevision:compiled.spans.sourceMap.sourceRevision}});
        expect(target&&(draft?lang.ordinaryConstructionDraftSource(compiled,target):lang.occupiedConstructionPickSource(compiled,target))).toMatchObject({label:"anchor"});
        const idle=pickListenerCount();const request=await runAndWaitForPickStart().then(m=>{if(!m?.graphSnapshot||m.graphSnapshot.result.status!=="started")throw Error("No nested Text anchor Pick");return m;});
        const result=request.graphSnapshot!.result;expect(result.candidateReferences).toContainEqual({base:"P"});
        const retired=waitForPickRetirement(idle);await emit(result);await emit({...result,status:"confirmed",resultKind:"geometry",references:[{base:"P"}]});await retired;
        const filled=source.slice(0,from)+"P"+source.slice(from+old.length);expect(doc.getText()).toBe(filled);expect(patches).toEqual([{from,to:from+old.length,text:"P"}]);
        const completed=await currentCompleted(filled),native=evaluationPayloadToResult(await rust.evaluate(completed.document.elements,buildEvaluationOptions({compiledDocument:completed,evaluationLimitIndex:undefined})));
        expect(native.errors).toEqual([]);
        expect([...native.computedGeometry.values()].flatMap(row=>row.kind==="text"&&row.anchor?[row.anchor.x]:[]).sort((a,b)=>a-b)).toEqual([20,60,120,160,220,260]);
        await undo();expect(doc.getText()).toBe(source);
      });
    });

  it.each([false,true])("#2849 actual occupied tangentOffset angle property saved=%s",async saved=>{
    const source=["nui 1",...(saved?['import "./lib.nui" as lib',"instance Saved=lib::Mark()"]:[]),
      "line Rail=segment(start:(0,0),end:(10,0))","line Alt=segment(start:(5,0),end:(5,15))","point At=coordinate(x:4,y:0)",
      "point Out=tangentOffset(line:Rail,base:At,angle:0,distance:10)"].join("\n");
    const from=source.indexOf("angle:0")+6;
    await setupNative(source,from,"0",async({doc,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo})=>{
      const idle=pickListenerCount();const req=await runAndWaitForPickStart().then(m=>{if(!m?.graphSnapshot||m.graphSnapshot.result.status!=="started")throw Error("No tangent angle Pick");return m;});
      const result=req.graphSnapshot!.result,pick=result.numericCandidates?.find(item=>item.reference.base==="Alt"&&item.properties.includes("startAngleDeg"));expect(pick).toBeDefined();
      const retired=waitForPickRetirement(idle);await emit(result);await emit({...result,status:"confirmed",resultKind:"numericProperty",reference:pick!.reference,property:"startAngleDeg"});await retired;
      const replacement="Alt#startAngleDeg",filled=source.slice(0,from)+replacement+source.slice(from+1);expect(doc.getText()).toBe(filled);expect(patches).toEqual([{from,to:from+1,text:replacement}]);
      const complete=await currentCompleted(filled),native=evaluationPayloadToResult(await rust.evaluate(complete.document.elements,buildEvaluationOptions({compiledDocument:complete,evaluationLimitIndex:undefined})));
      expect(native.errors).toEqual([]);expect([...native.computedGeometry.values()].find(row=>row.name==="Out")).toMatchObject({kind:"point",x:expect.closeTo(4,10),y:expect.closeTo(10,10)});
      await undo();expect(doc.getText()).toBe(source);
    });
  });

  it.each([false,true].flatMap(saved=>["text","coordinate"].map(site=>({saved,site}))))(
    "#2916 occupied numeric property shared construction $site saved=$saved",async({saved,site})=>{
      const source=["nui 1",...(saved?['import "./lib.nui" as lib',"instance Saved=lib::Mark()"]:[]),
        "module Inner(dx:number) {","point A=coordinate(x:dx,y:3)","point P=coordinate(x:dx+20,y:3)",
        "line Short=segment(start:A,end:(10,3))","line Rail=segment(start:A,end:P)",
        site==="text"?'text Note=label(text:"literal <?> | ${Short#length}",anchor:P,size:3)':"point Trial=coordinate(x:Short#length,y:14)",
        "point Keep=coordinate(x:dx+17,y:50)","export { Keep }","}","module Outer(dx:number) {",
        "instance Left=Inner(dx:dx)","namespace G {","instance Right=Inner(dx:dx+40)","}","export { Keep: Left.Keep }","}",
        "example {","instance Demo=Outer(dx:0)","instance Sibling=Outer(dx:100)","}","instance Formal=Outer(dx:200)"].join("\n");
      const old="Short#length",from=source.indexOf(old);
      await setupNative(source,from,old,async({doc,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo,redo})=>{
        const compiled=await currentCompleted(source),lang=await import("@nuinuicad/nui-language");
        const target=lang.queryDslReferencePickTarget({source:{normalizedSource:source,sourceRevision:compiled.spans.sourceMap.sourceRevision},position:from,semantic:{compiled,sourceRevision:compiled.spans.sourceMap.sourceRevision}});
        expect(target).toMatchObject({role:"numericPropertyBase",range:{from,to:from+old.length}});
        expect(target&&lang.occupiedConstructionPickSource(compiled,target)).toMatchObject({slotKind:"numericProperty"});
        const idle=pickListenerCount();const request=await runAndWaitForPickStart();
        const result=request.graphSnapshot!.result,chosen=result.numericCandidates?.find(item=>item.reference.base==="Rail"&&item.properties.includes("length"));expect(chosen).toBeDefined();
        const retired=waitForPickRetirement(idle);await emit(result);
        const wire=vi.spyOn(mocks.actualNativeRustProcess!,"requestWithWireReceipt");
        try{await emit({...result,status:"confirmed",resultKind:"numericProperty",reference:chosen!.reference,property:"length"});await retired;expect(wire).toHaveBeenCalledTimes(0);}finally{wire.mockRestore();}
        const replacement="Rail#length",filled=source.slice(0,from)+replacement+source.slice(from+old.length);expect(doc.getText()).toBe(filled);expect(patches).toEqual([{from,to:from+old.length,text:replacement}]);
        const complete=await currentCompleted(filled),native=evaluationPayloadToResult(await rust.evaluate(complete.document.elements,buildEvaluationOptions({compiledDocument:complete,evaluationLimitIndex:undefined})));
        expect(native.errors).toEqual([]);const rows=[...native.computedGeometry.values()].filter(row=>row.name===(site==="text"?"Note":"Trial"));expect(rows).toHaveLength(6);
        for(const row of rows)expect(row).toMatchObject(site==="text"?{kind:"text",text:"literal <?> | 20"}:{kind:"point",x:20,y:14});
        await undo();expect(doc.getText()).toBe(source);await redo();expect(doc.getText()).toBe(filled);
      },undefined,undefined,undefined,undefined,{nativeTransition:true});
    },60000);

  it.each([false,true].flatMap(saved=>["file","module"].map(scope=>({saved,scope}))))(
    "#2916 occupied numeric binding property $scope saved=$saved",async({saved,scope})=>{
      const body=["point A=coordinate(x:0,y:3)","point P=coordinate(x:20,y:3)","line Short=segment(start:A,end:(10,3))","line Rail=segment(start:A,end:P)",
        "const D:number=Short#length","point Trial=coordinate(x:D,y:14)","point Keep=coordinate(x:17,y:50)"];
      const source=["nui 1",...(saved?['import "./lib.nui" as lib',"instance Saved=lib::Mark()"]:[]),
        ...(scope==="file"?body:["module Inner() {",...body,"export { Keep }","}","module Outer() {","instance Left=Inner()","namespace G {","instance Right=Inner()","}","export { Keep: Left.Keep }","}",
          "example {","instance Demo=Outer()","instance Sibling=Outer()","}","instance Formal=Outer()"])].join("\n");
      const old="Short#length",from=source.indexOf(old);
      await setupNative(source,from,old,async({doc,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo,redo})=>{
        const compiled=await currentCompleted(source),lang=await import("@nuinuicad/nui-language");
        const target=lang.queryDslReferencePickTarget({source:{normalizedSource:source,sourceRevision:compiled.spans.sourceMap.sourceRevision},position:from,semantic:{compiled,sourceRevision:compiled.spans.sourceMap.sourceRevision}});
        expect(target&&lang.occupiedConstructionPickSource(compiled,target)).toMatchObject({slotKind:"numericBinding"});
        const idle=pickListenerCount();const request=await runAndWaitForPickStart();
        const result=request.graphSnapshot!.result,chosen=result.numericCandidates?.find(item=>item.reference.base==="Rail"&&item.properties.includes("length"));expect(chosen).toBeDefined();
        const retired=waitForPickRetirement(idle);await emit(result);
        const wire=vi.spyOn(mocks.actualNativeRustProcess!,"requestWithWireReceipt");
        try{await emit({...result,status:"confirmed",resultKind:"numericProperty",reference:chosen!.reference,property:"length"});await retired;expect(wire).toHaveBeenCalledTimes(0);}finally{wire.mockRestore();}
        const replacement="Rail#length",filled=source.slice(0,from)+replacement+source.slice(from+old.length);expect(doc.getText()).toBe(filled);expect(patches).toEqual([{from,to:from+old.length,text:replacement}]);
        const complete=await currentCompleted(filled),native=evaluationPayloadToResult(await rust.evaluate(complete.document.elements,buildEvaluationOptions({compiledDocument:complete,evaluationLimitIndex:undefined})));
        expect(native.errors).toEqual([]);const rows=[...native.computedGeometry.values()].filter(row=>row.name==="Trial");expect(rows).toHaveLength(scope==="file"?1:6);
        for(const row of rows)expect(row).toMatchObject({kind:"point",x:20,y:14});
        await undo();expect(doc.getText()).toBe(source);await redo();expect(doc.getText()).toBe(filled);
      },undefined,undefined,undefined,undefined,{nativeTransition:true});
    },60000);

  it.each(["property change","forged scalar","forged geometry","failed call"] as const)("#2916 occupied numeric property verifies %s",async mode=>{
    const source=["nui 1","module Value(X:number) {","point A=coordinate(x:0,y:0)","point P=coordinate(x:X,y:3)",
      "line Short=segment(start:(0,0),end:(10,0))","const D:number=Short#length","point Trial=coordinate(x:D,y:14)",
      "point Keep=coordinate(x:X,y:50)","export { Keep }","}","example {","instance One=Value(X:20)",
      "instance Two=Value(X:"+(mode==="failed call"?"40/0":"40")+")","}","instance Formal=Value(X:60)"].join("\n");
    const old="Short#length",from=source.indexOf(old);
    await setupNative(source,from,old,async({doc,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo})=>{
      const idle=pickListenerCount();
      const request=await runAndWaitForPickStart();
      if(mode==="failed call"){
        const outcome=request.graphSnapshot?.result;
        if(outcome?.status!=="started")throw Error("Await current native candidate outcome");
        expect(outcome.numericCandidates?.some(row=>row.reference.base==="P")).toBe(false);
        expect(outcome.numericCandidates?.some(row=>row.reference.base==="Short"&&row.properties.includes("length"))).toBe(true);
        const retired=waitForPickRetirement(idle);await emit(outcome);
        // P depends on the failed call argument. It is not a candidate.
        await emit({...outcome,status:"confirmed",resultKind:"numericProperty",reference:{base:"P"},property:"x"});await retired;
        expect(patches).toEqual([]);expect(doc.getText()).toBe(source);return;
      }
      if(!request.graphSnapshot||request.graphSnapshot.result.status!=="started")throw Error("No numeric property Pick");
      const result=request.graphSnapshot!.result,chosen=result.numericCandidates?.find(item=>item.reference.base==="P"&&item.properties.includes("x"));expect(chosen).toBeDefined();
      const retired=waitForPickRetirement(idle);await emit(result);const original=mocks.evaluateRust;let calls=0,changed=false;
      try{mocks.evaluateRust=async input=>{
        const real=await rust.evaluateInput(input);if(++calls!==2||mode==="property change")return real;
        changed=true;
        if(mode==="forged scalar"){
          const row=real.computedScalarBindings?.find(item=>item.evaluation.status==="ok"&&item.evaluation.value.kind==="number"&&item.evaluation.value.value===20);
          expect(row).toBeDefined();return {...real,computedScalarBindings:real.computedScalarBindings?.filter(item=>item!==row)};
        }
        return {...real,computedGeometry:real.computedGeometry.map(item=>item.name==="Keep"&&item.kind==="point"?{...item,x:item.x+1}:item)};
      };
      await emit({...result,status:"confirmed",resultKind:"numericProperty",reference:chosen!.reference,property:"x"});await retired;
      expect(calls).toBe(2);
      }finally{mocks.evaluateRust=original;}
      if(mode!=="property change"){expect(changed).toBe(true);expect(patches).toEqual([]);expect(doc.getText()).toBe(source);return;}
      const filled=source.slice(0,from)+"P#x"+source.slice(from+old.length);expect(doc.getText()).toBe(filled);expect(patches).toEqual([{from,to:from+old.length,text:"P#x"}]);
      const complete=await currentCompleted(filled),native=evaluationPayloadToResult(await rust.evaluate(complete.document.elements,buildEvaluationOptions({compiledDocument:complete,evaluationLimitIndex:undefined})));
      expect(native.errors).toEqual([]);expect([...native.computedGeometry.values()].filter(row=>row.name==="Trial").map(row=>row.kind==="point"?row.x:null).sort((a,b)=>Number(a)-Number(b))).toEqual([20,40,60]);
      await undo();expect(doc.getText()).toBe(source);
    },undefined,undefined,undefined,undefined,mode==="failed call"?{nativeTransition:true}:undefined);
  });

  it.each([false,true])("#2916 nested Text length receiver saved=%s",async saved=>{
    const source=["nui 1",...(saved?['import "./lib.nui" as lib',"instance Saved=lib::Mark()"]:[]),
      "module Inner(dx:number) {","point A=coordinate(x:dx,y:3)","point P=coordinate(x:dx+20,y:3)","line Rail=segment(start:A,end:P)",
      'text Note=label(text:"literal <?> | ${<?>#length}",anchor:P,size:3)',
      "point Keep=coordinate(x:dx+17,y:50)","export { Keep }","}","module Outer(dx:number) {",
      "instance Left=Inner(dx:dx)","namespace G {","instance Right=Inner(dx:dx+40)","}","export { Keep: Left.Keep }","}",
      "example {","instance Demo=Outer(dx:0)","instance Sibling=Outer(dx:100)","}","instance Formal=Outer(dx:200)"].join("\n");
    const from=source.indexOf("${<?>#length}")+2;
    await setupNative(source,from,"<?>",async({doc,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,currentDraftAt,rust,undo})=>{
      await currentDraftAt(from);const idle=pickListenerCount();const request=await runAndWaitForPickStart().then(m=>{if(!m?.graphSnapshot||m.graphSnapshot.result.status!=="started")throw Error("No nested Text property Pick");return m;});
      const result=request.graphSnapshot!.result;expect(result.candidateReferences).toContainEqual({base:"Rail"});
      const retired=waitForPickRetirement(idle);await emit(result);await emit({...result,status:"confirmed",resultKind:"geometry",references:[{base:"Rail"}]});await retired;
      const filled=source.slice(0,from)+"Rail"+source.slice(from+3);expect(doc.getText()).toBe(filled);expect(patches).toEqual([{from,to:from+3,text:"Rail"}]);
      const completed=await currentCompleted(filled),native=evaluationPayloadToResult(await rust.evaluate(completed.document.elements,buildEvaluationOptions({compiledDocument:completed,evaluationLimitIndex:undefined})));
      expect(native.errors).toEqual([]);const labels=[...native.computedGeometry.values()].filter(row=>row.kind==="text");expect(labels).toHaveLength(6);
      for(const label of labels)expect(label).toMatchObject({text:"literal <?> | 20",anchor:{y:3}});
      await undo();expect(doc.getText()).toBe(source);
    });
  });

  it.each([false,true])("#2916 independent Text and line marker edits reverse=%s",async reverse=>{
    const source=sharedAnchorScopeSource("mixed slots"),from=textSlotStart(source,"anchor");
    await setupNative(source,from,"<?>",async rig=>{
      let expected=source,last:number|undefined;const edits:typeof rig.patches=[];
      const order=reverse?["line","anchor"]:["anchor","line"];
      for(const kind of order){
        const at=kind==="anchor"?textSlotStart(expected,"anchor"):expected.indexOf("start: <?>")+7;
        const anchor=rig.doc.positionAt(at),active=rig.doc.positionAt(at+3);
        Object.assign(rig.editor.selection,{anchor,active,start:anchor,end:active,isEmpty:false});rig.editor.selections=[rig.editor.selection];await rig.acknowledge();
        const opening=await rig.currentDraftAt(at);expect(opening.compiled.graphUnassignedReferenceTargets?.size).toBe(order.indexOf(kind)===0?2:1);
        const idle=rig.pickListenerCount();
        const req=await rig.runAndWaitForPickStart().then(m=>{if(!m?.graphSnapshot||m.graphSnapshot.result.status!=="started"||last===m.requestId)throw Error("No independent marker Pick");return m;});
        last=req.requestId;const result=req.graphSnapshot!.result;expect(result.candidateReferences).toContainEqual({base:"P"});
        const retired=rig.waitForPickRetirement(idle);await rig.emit(result);await rig.emit({...result,status:"confirmed",resultKind:"geometry",references:[{base:"P"}]});await retired;
        expected=expected.slice(0,at)+"P"+expected.slice(at+3);edits.push({from:at,to:at+3,text:"P"});expect(rig.doc.getText()).toBe(expected);expect(rig.patches).toEqual(edits);
      }
      const completed=await rig.currentCompleted(expected),native=evaluationPayloadToResult(await rig.rust.evaluate(completed.document.elements,buildEvaluationOptions({compiledDocument:completed,evaluationLimitIndex:undefined})));
      expect(native.errors).toEqual([]);expect([...native.computedGeometry.values()].filter(row=>row.kind==="text").map(row=>row.anchor?.x)).toEqual([23,59]);
      await rig.undo();await rig.undo();expect(rig.doc.getText()).toBe(source);
    });
  });

  const moduleCopy = (src: string) => {
    const lines = src.trimEnd().split("\n");
    return [...lines.slice(0,2), "export module Ear(S: lib::Config) {", "  namespace outer {", "    namespace ear {",
      ...lines.slice(2).filter(line => line !== "instance Neighbor = lib::Mark()").map(line =>
        "      " + line.replace("point Kept = coordinate(x:4,y:44)", "point Kept = coordinate(x:S.x,y:44)")),
      "    }", "  }", "}", "const Settings: lib::Config = lib::Config(x: 4)",
      "example {", "  instance Demo = Ear(S: Settings)", "  instance Neighbor = lib::Mark()", "}"].join("\n");
  };
  it("#2623 completed Module transformCopy control", async () => {
    await setupNative(moduleCopy(complete), "startPoint", "From", async ({runAndWaitForPickStart,doc,host}) => {
      const current = await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument);
      expect(current?.compiled?.diagnostics).toEqual([]);
      expect(current?.compiled?.document?.elements.map(element => element.name)).toEqual(expect.arrayContaining(["AfterCopy", "Kept", "Fixed"]));
      await runAndWaitForPickStart().then(publication=>expect(publication.graphSnapshot?.result.status).toBe("started"));
    });
  });
  it.each([["startPoint", "point"], ["endPoint", "point"], ["Top", "path"], ["Bottom", "path"]] as const)("#2623 registered Module transformCopy draft %s", async (key, type) => {
    const nested = moduleCopy(holes);
    await setupNative(nested, key, "<?>", async ({runAndWaitForPickStart,proof,doc,host}) => {
      const current = await host.unassignedReferencePickSemanticSnapshotFor(doc as unknown as vscode.TextDocument, proof.to);
      expect(current?.compiled.unassignedReferenceDraft).toBeDefined();
      const state = host.diagnosticsStateFor(doc as unknown as vscode.TextDocument);
      if (state.status !== "current" || state.owner !== "multi-document") throw new Error("Expected the current saved import graph");
      expect(state.snapshot.formalOutput).toBeDefined();
      expect(state.snapshot.formalOutput?.compiled?.unassignedReferenceDraft).toBeUndefined();
      expect(state.snapshot.formalOutput?.diagnostics.some(item => item.severity === "error")).toBe(true);
      const request = await runAndWaitForPickStart().then(message=>{
        if (!message?.graphSnapshot) throw new Error("Expected registered scoped Module Pick: " + JSON.stringify(mocks.showErrorMessage.mock.calls));
        return message;
      });
      expect(request.graphSnapshot?.result.status).toBe("started");
      expect(request.targetProof).toMatchObject({range:proof,oldText:"<?>",expectedGeometryInterface:type});
    });
  });

  it("#2623 cancels and refuses an old receipt without writing the Module draft", async () => {
    const source = moduleCopy(holes);
    await setupNative(source, "Top", "<?>", async ({ runAndWaitForPickStart, doc, emit, patches }) => {
      const started = await runAndWaitForPickStart().then(publication=>{
        const draft = publication.graphSnapshot?.result;
        if (!draft) throw new Error("No current draft to cancel");
        return draft;
      });
      await emit(started);
      await emit({ ...started, status: "canceled" });
      await emit({ ...started, status: "confirmed", resultKind: "geometry", references: [{ base: "A" }] });
      expect(patches).toEqual([]);
      expect(doc.getText()).toBe(source);
    });
  });

  it.each(["withheld sibling", "stale ordinal"] as const)("#2916 generated head rejects wrong member authority: %s",async mode=>{
    const source=moduleCopy(holes);
    await setupNative(source,"Top","<?>",async({runAndWaitForPickStart,doc,editor,emit,patches,acknowledge,currentDraftAt,pickListenerCount,waitForPickRetirement,undo})=>{
      let previous:number|undefined;
      const begin=async(key:"Top"|"Bottom")=>{
        const from=doc.getText().indexOf(`${key}: <?>`)+key.length+2,to=from+3;
        const anchor=doc.positionAt(from),active=doc.positionAt(to);
        Object.assign(editor.selection,{anchor,active,start:anchor,end:active,isEmpty:false});editor.selections=[editor.selection];
        const current=await currentDraftAt(to);await generatedMarkerOwner(current.compiled,from,to);
        await acknowledge();
        const idle=pickListenerCount();
        const request=await runAndWaitForPickStart().then(latest=>{
          if(!latest?.graphSnapshot||latest.requestId===previous)throw Error("Missing current generated member Pick");
          return latest;
        });
        previous=request.requestId;
        const started=request.graphSnapshot!.result;
        if(started.status!=="started")throw Error("Generated member Pick rejected");
        expect(request.targetProof).toMatchObject({range:{from,to},oldText:"<?>",copySource:true});
        await emit(started);
        return {started,from,to,retired:waitForPickRetirement(idle)};
      };
      const top=await begin("Top");
      if(mode==="withheld sibling"){
        expect(top.started.candidateReferences.some(ref=>ref.base.startsWith("Copy"))).toBe(false);
        await emit({...top.started,status:"confirmed",resultKind:"geometry",references:[{base:"Copy.Bottom"}]});
        await top.retired;
      }else{
        await emit({...top.started,status:"canceled"});await top.retired;
      }
      expect(patches).toEqual([]);expect(doc.getText()).toBe(source);
      const bottom=await begin("Bottom");
      // The Top receipt may not confirm a different member, even when A
      // would otherwise be an eligible path in the current scope.
      await emit({...top.started,status:"confirmed",resultKind:"geometry",references:[{base:"A"}]});
      expect(patches).toEqual([]);expect(doc.getText()).toBe(source);
      expect(bottom.started.candidateReferences).toContainEqual({base:"B"});
      await emit({...bottom.started,status:"confirmed",resultKind:"geometry",references:[{base:"B"}]});
      await bottom.retired;
      expect(patches).toEqual([{from:bottom.from,to:bottom.to,text:"B"}]);
      expect(doc.getText()).toBe(source.slice(0,bottom.from)+"B"+source.slice(bottom.to));
      await undo();expect(doc.getText()).toBe(source);
    });
  });

  it.each([false,true])("#2916 transformCopy verifies both direct Example occurrences hidden=%s",async hidden=>{
    const source=moduleCopy(complete.replace("Top: A","Top: <?>")).replace("instance Demo = Ear(S: Settings)",
      "instance Demo = Ear(S: Settings)\n  instance Other = Ear(S: "+(hidden?"lib::Config(x:1/0)":"Settings")+")");
    await setupNative(source,"Top","<?>",async({runAndWaitForPickStart,doc,proof,emit,patches,rust,currentCompleted,pickListenerCount,waitForPickRetirement,undo})=>{
      const idle=pickListenerCount();
      // Even with a failed Config field, the independently evaluated path A
      // is a valid candidate if the compiler can prove all its occurrences.
      const request=await runAndWaitForPickStart().then(publication=>{const result=publication.graphSnapshot?.result;
        if(result?.status!=="started")throw Error("No exact shared generated Pick");return result;});
      const selected=request.candidateReferences.find(reference=>reference.base==="A");expect(selected).toBeDefined();
      const retired=waitForPickRetirement(idle);await emit(request);await emit({...request,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
      expect(patches).toEqual([{...proof,text:"A"}]);
      const completed=await currentCompleted(doc.getText()),native=evaluationPayloadToResult(await rust.evaluate(completed.document.elements,buildEvaluationOptions({compiledDocument:completed,evaluationLimitIndex:undefined})));
      if(hidden)expect(native.errors.length+(native.geometryValueErrors?.length??0)).toBeGreaterThan(0);
      else{expect(native.errors).toEqual([]);expect([...native.computedGeometry.values()].filter(row=>row.name==="Top")).toHaveLength(2);}
      await undo();expect(doc.getText()).toBe(source);
    },undefined,undefined,undefined,undefined,hidden?{nativeTransition:true}:undefined);
  });

  it("#2623 saves and reopens a partially filled Module before resolving the remaining part", async () => {
    const dir = realpathSync(await mkdtemp(join(tmpdir(), "nui-module-copy-reopen-")));
    const initial = moduleCopy(complete.replace("startPoint: From", "startPoint: <?>").replace("Top: A", "Top: <?>"));
    let firstDocument: TestDocument | undefined;
    try {
      await setupNative(initial, "startPoint", "<?>", async ({ runAndWaitForPickStart, doc, emit, patches, proof, pickListenerCount, emitAndWaitForPickRetirement }) => {
        const terminalIdle=pickListenerCount();
        firstDocument = doc;
        const started = await runAndWaitForPickStart().then(publication=>{
          const result = publication.graphSnapshot?.result;
          if (!result) throw new Error("No first draft Pick");
          return result;
        });
        await emit(started);
        await emitAndWaitForPickRetirement(terminalIdle,{ ...started, status: "confirmed", resultKind: "geometry", references: [{ base: "From" }] });
        expect(patches).toEqual([{ ...proof, text: "From" }]);
        expect(doc.getText().match(/<\?>/g)).toHaveLength(1);
        await writeFile(join(dir, "root.nui"), doc.getText());
      }, dir);
      const saved = await readFile(join(dir, "root.nui"), "utf8");
      await setupNative(saved, "Top", "<?>", async ({ runAndWaitForPickStart, doc, emit, patches, proof, pickListenerCount, emitAndWaitForPickRetirement, currentCompleted }) => {
        const terminalIdle=pickListenerCount();
        expect(doc).not.toBe(firstDocument);
        expect(doc.uri.toString()).toBe(firstDocument?.uri.toString());
        const started = await runAndWaitForPickStart().then(publication=>{
          const result = publication.graphSnapshot?.result;
          if (!result) throw new Error("No saved reopened draft Pick");
          return result;
        });
        await emit(started);
        await emitAndWaitForPickRetirement(terminalIdle,{ ...started, status: "confirmed", resultKind: "geometry", references: [{ base: "A" }] });
        expect(patches).toEqual([{ ...proof, text: "A" }]);
        expect(doc.getText()).toBe(moduleCopy(complete));
        expect((await currentCompleted(moduleCopy(complete))).document).toBeTruthy();
      }, dir);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  const compositionSource = (kind: "angle" | "edge") => [
    "nui 1", "point A=coordinate(x:0,y:0)", "point B=coordinate(x:10,y:0)",
    "point C=coordinate(x:0,y:5)", "point D=coordinate(x:30,y:5)",
    "line Seed=segment(start:A,end:B)", "line Alt=segment(start:(10,-5),end:(10,10))",
    ...(kind === "angle"
      ? ["line Prior=segment(start:(0,8),end:(0,5))", "const Turn:number=angle(<?>,B)", "point After=coordinate(x:Turn,y:31)"]
      : ["edge [Seed#end, <?>](index: 0)", "point After=offset(from:Alt#start,dx:0,dy:0)"]),
    "line Draft=segment(start: <?>,end:D)", "point Kept=coordinate(x:23,y:31)"
  ].join("\n");
  const completeReference = (kind: "angle" | "edge") => kind === "angle" ? "A" : "Alt#start";

  it.each([["angle", true,false], ["angle", false,false],["angle",false,true], ["edge", true,false], ["edge", false,false]] as const)(
    "#2627 composes ordinary + %s (special first: %s, endpoint: %s) through the registered Pick", async (kind, specialFirst,angleEndpoint) => {
      const source = compositionSource(kind);
      const marker = "<?>";
      const position = (text: string, special: boolean) =>
        special ? text.indexOf(marker) : text.lastIndexOf(marker);
      await setupNative(source, position(source, specialFirst), marker, async ({
        runAndWaitForPickStart, doc, editor, emit, patches, host, rust, acknowledge,pickListenerCount,waitForPickRetirement
      }) => {
        const observations: { after: boolean; ordinary: boolean }[] = [];
        let confirming = false;
        mocks.evaluateRust = async input => {
          const payload = await rust.evaluateInput(input);
          if (confirming) {
            const names = new Set([...evaluationPayloadToResult(payload).computedGeometry.values()].map(element => element.name));
            observations.push({ after: names.has("After"), ordinary: names.has("Draft") });
          }
          return payload;
        };
        let requestId: number | undefined;
        for (const [step, special] of [specialFirst, !specialFirst].entries()) {
          const before = doc.getText();
          const from = position(before, step === 0 ? special : true);
          const to = from + marker.length;
          const anchor = doc.positionAt(from), active = doc.positionAt(to);
          Object.assign(editor.selection, { anchor, active, start:anchor, end:active, isEmpty:false });
          await acknowledge();
          const draft = await host.unassignedReferencePickSemanticSnapshotFor(doc as unknown as vscode.TextDocument, to);
          expect(draft?.compiled.unassignedReferenceDraft?.compiled.document?.elements.map(e => e.name)).toContain("Kept");
          const projectedNames = draft?.compiled.unassignedReferenceDraft?.compiled.document?.elements.map(e => e.name);
          expect(projectedNames?.includes("After")).toBe(step > 0 && specialFirst);
          expect(projectedNames?.includes("Draft")).toBe(step > 0 && !specialFirst);
          expect(compileDslDocument(before, { sourcePurpose: "formal-output",
            assignedStatementIds: draft?.compiled.statementMap?.statementIdByStatementIndex }).document).toBeNull();
          const idle=pickListenerCount();
          const started = await runAndWaitForPickStart().then(request=>{
            if (!request?.graphSnapshot || request.requestId === requestId) throw Error("Expected a new exact current composed Pick");
            expect(request.targetProof).toMatchObject({ range: {from, to}, oldText: marker,
              role: special && kind === "edge" ? "endpoint" : "geometry" });
            return request.graphSnapshot.result;
          });
          requestId = started.requestId;
          const selected = special ? kind === "edge" ? { base: "Alt", pointKey: "start" } : angleEndpoint?{base:"Prior",pointKey:"end"}:{ base: "A" } : kind === "angle" ? { base: "Prior", pointKey: "end" } : { base: "C" };
          expect(started.candidateReferences).toContainEqual(selected);
          if (special && kind === "angle") {
            if(step===0)expect(started.candidateReferences.some(candidate=>candidate.base==="Prior")).toBe(false);
            else{
              // The other authored obligation is now complete. Common typed
              // operand proof can admit the exact native path endpoints.
              expect(started.candidateReferences).toContainEqual({base:"Prior",pointKey:"start"});
              expect(started.candidateReferences).toContainEqual({base:"Prior",pointKey:"end"});
              expect(started.candidateReferences).not.toContainEqual({base:"Prior"});
            }
          }
          if (special && kind === "edge") {
            expect(started.candidateReferences.some(candidate => candidate.base === "Seed")).toBe(false);
          }
          await emit(started);
          confirming = true;
          const priorObserved = observations.length;
          const retired=waitForPickRetirement(idle);
          await emit({ ...started, status:"confirmed", resultKind:"geometry", references:[selected] });await retired;
          const replacement = special ? angleEndpoint?"Prior#end":completeReference(kind) : kind === "angle" ? "Prior#end" : "C";
          expect(patches[step]).toEqual({from,to,text:replacement});
          confirming = false;
          expect(patches).toHaveLength(step + 1);
          expect(doc.getText()).toBe(before.slice(0,from) + replacement + before.slice(to));
          if (special) {
            // Rust must see the released dependency even if the unrelated
            // ordinary marker still remains in authored Source.
            expect(observations.slice(priorObserved)).toContainEqual({ after: true, ordinary: step > 0 });
          }
        }
        const compiled = await vi.waitFor(async () => {
          const current = (await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument))?.compiled;
          if (!current || !isLastGoodDslDocument(current)) throw Error("Expected fully authored geometry");
          return current;
        });
        const result = evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({
          compiledDocument: compiled, evaluationLimitIndex: undefined
        })));
        expect(result.errors).toEqual([]);
        const byName = (name: string) => result.computedGeometry.get(compiled.document.elements.find(e => e.name === name)!.id);
        expect(byName("Kept")).toMatchObject({kind:"point", x:23, y:31});
        if(angleEndpoint){
          const after=byName("After");expect(after?.kind).toBe("point");
          if(after?.kind==="point"){expect(after.x).toBeCloseTo(360+Math.atan2(-5,10)*180/Math.PI,10);expect(after.y).toBe(31);}
        }else expect(byName("After")).toMatchObject(kind === "angle" ? {kind:"point",x:0,y:31} : {kind:"point",x:10,y:0});
        expect(byName("Draft")).toMatchObject({kind:"line",start:{x:0,y:5},end:{x:30,y:5}});
      });
    });

  it.each(["publishes withheld scalar","omits released ordinary","omits ordinary and enabled","forges entirely disabled owner","mutates retained independent","omits construction capture","omits evaluated status","omits visible status","claims conditional inactivity"] as const)("#2627 root mixed transition rejects native %s",async mode=>{
    const source=compositionSource("angle"),at=source.lastIndexOf("<?>");
    await setupNative(source,at,"<?>" ,async({doc,runAndWaitForPickStart,patches,emit,rust,pickListenerCount,waitForPickRetirement,currentDraftAt})=>{
      const snapshot=await currentDraftAt(at+1),pending=snapshot.compiled.unassignedReferenceDraft?.missingScalarGeometryBindingId;
      if(!pending)throw Error("missing old root binding receipt");
      const complete=source.replace("angle(<?>,B)","angle(A,B)").replace("start: <?>","start: Prior#end");
      const scratch=compileDslDocument(complete,{assignedStatementIds:snapshot.compiled.statementMap?.statementIdByStatementIndex,stagedRootScalarReferenceRoles:true});
      if(!isLastGoodDslDocument(scratch))throw Error("missing exact native scalar witness");
      const actual=await rust.evaluate(scratch.document.elements,buildEvaluationOptions({compiledDocument:scratch,evaluationLimitIndex:undefined}));
      const scalar=actual.computedScalarBindings?.find(row=>row.bindingId===pending);
      expect(scalar?.evaluation).toMatchObject({status:"ok",type:{kind:"number"},value:{kind:"number",value:0}});
      const idle=pickListenerCount();
      const request=await runAndWaitForPickStart().then(r=>{
        if(!r?.graphSnapshot)throw Error("missing mixed graph");return r;});
      const started=request.graphSnapshot!.result;if(started.status!=="started")throw Error("mixed rejected");
      const selected={base:"Prior",pointKey:"end"};expect(started.candidateReferences).toContainEqual(selected);
      await emit(started);const retired=waitForPickRetirement(idle);let intervened=false;
      mocks.evaluateRust=async input=>{
        const result=await rust.evaluateInput(input);
        const released=result.computedGeometry.find(row=>row.name==="Draft");
        if(released&&!intervened){
          expect(result.computedGeometry.some(row=>row.name==="After")).toBe(false);
          expect(result.computedScalarBindings?.some(row=>row.bindingId===pending)??false).toBe(false);
          expect(result.effectiveEnabledElementIds).toContain(released.elementId);
          expect(result.evaluatedElementIds).toContain(released.elementId);
          intervened=true;
          const id=released.elementId;
          if(mode==="publishes withheld scalar")return {...result,computedScalarBindings:[...(result.computedScalarBindings??[]),scalar!]};
          if(mode==="omits released ordinary")return {...result,computedGeometry:result.computedGeometry.filter(row=>row.elementId!==id)};
          if(mode==="omits ordinary and enabled"){
            return {...result,computedGeometry:result.computedGeometry.filter(row=>row.elementId!==id),
              effectiveEnabledElementIds:result.effectiveEnabledElementIds.filter(value=>value!==id)};
          }
          if(mode==="forges entirely disabled owner")return {...result,
            computedGeometry:result.computedGeometry.filter(row=>row.elementId!==id),
            preMutationGeometry:result.preMutationGeometry?.filter(row=>row.elementId!==id),
            effectiveEnabledElementIds:result.effectiveEnabledElementIds.filter(value=>value!==id),
            effectiveVisibleElementIds:result.effectiveVisibleElementIds.filter(value=>value!==id)};
          if(mode==="mutates retained independent"){
            const kept=result.computedGeometry.find(row=>row.name==="Kept");
            if(kept?.kind!=="point")throw Error("missing retained independent geometry");
            return {...result,computedGeometry:result.computedGeometry.map(row=>row.elementId===kept.elementId?{...kept,x:kept.x+1}:row)};
          }
          if(mode==="omits construction capture"){
            expect(result.preMutationGeometry?.some(row=>row.elementId===id)).toBe(true);
            return {...result,preMutationGeometry:result.preMutationGeometry?.filter(row=>row.elementId!==id)};
          }
          if(mode==="omits evaluated status")return {...result,evaluatedElementIds:result.evaluatedElementIds.filter(value=>value!==id)};
          if(mode==="omits visible status"){
            expect(result.effectiveVisibleElementIds).toContain(id);
            return {...result,effectiveVisibleElementIds:result.effectiveVisibleElementIds.filter(value=>value!==id)};
          }
          expect(result.conditionInactiveElementIds).not.toContain(id);
          return {...result,conditionInactiveElementIds:[...(result.conditionInactiveElementIds??[]),id]};
        }
        return result;
      };
      await emit({...started,status:"confirmed",resultKind:"geometry",references:[selected]});await retired;
      expect(intervened).toBe(true);expect(patches).toEqual([]);expect(doc.getText()).toBe(source);
    });
  });


  it.each(["angle", "edge"] as const)("#2627 refuses unproved cross-obligation dependencies for %s", async kind => {
    const source = kind === "angle" ? compositionSource(kind)
      .replace("const Turn:number=angle(<?>,B)", "point Dependent = offset(from: Draft#end, dx:1,dy:0)\nconst Turn:number=angle(<?>,Dependent)")
      : compositionSource(kind).replace("line Draft=segment(start: <?>,end:D)", "line Draft=segment(start: <?>,end:Seed#end)");
    await setupNative(source, source.indexOf("<?>"), "<?>", async ({doc,host,patches}) => {
      for (const from of [source.indexOf("<?>"), source.lastIndexOf("<?>")]) {
        expect(await host.unassignedReferencePickSemanticSnapshotFor(doc as unknown as vscode.TextDocument, from + 3)).toBeNull();
      }
      expect(doc.getText()).toBe(source);
      expect(patches).toEqual([]);
    });
  });

  it("#2627 cancels without writing and resumes the other owner after same-file save/reopen", async () => {
    const folder = realpathSync(await mkdtemp(join(tmpdir(), "nui-2627-reopen-")));
    const root = join(folder, "root.nui");
    try {
      const source = compositionSource("edge");
      const hole = "<?>";
      const oldFrom = source.lastIndexOf(hole);
      let prior: Extract<ExtensionToVscodeMessage, { type: "referencePickStartRequest" }>["graphSnapshot"];
      let saved = "";
      await setupNative(source, oldFrom, hole, async ({runAndWaitForPickStart, doc, emit, patches, pickListenerCount, emitAndWaitForPickRetirement }) => {
        const terminalIdle=pickListenerCount();
        const pick = async(previous?: number) => {
          return runAndWaitForPickStart().then(request=>{
            if (!request?.graphSnapshot || previous === request.requestId) throw Error("Expected a current ordinary marker");
            return request.graphSnapshot;
          });
        };
        const canceled = await pick();
        await emit(canceled.result);
        await emitAndWaitForPickRetirement(terminalIdle,{ ...canceled.result, status:"canceled" });
        await emit({ ...canceled.result, status:"confirmed",resultKind:"geometry",references:[{base:"C"}] });
        expect(patches).toEqual([]);
        expect(doc.getText()).toBe(source);
        prior = await pick(canceled.result.requestId);
        await emit(prior.result);
        await emitAndWaitForPickRetirement(terminalIdle,{ ...prior.result, status:"confirmed",resultKind:"geometry",references:[{base:"C"}] });
        expect(patches).toEqual([{from:oldFrom,to:oldFrom+3,text:"C"}]);
        saved = doc.getText();
        await writeFile(root, saved);
      }, undefined, root);
      const newFrom = saved.indexOf(hole);
      await setupNative(saved, newFrom, hole, async ({runAndWaitForPickStart, doc, emit, patches, pickListenerCount, emitAndWaitForPickRetirement }) => {
        const terminalIdle=pickListenerCount();
        const current = await runAndWaitForPickStart().then(request=>{
          if (!request?.graphSnapshot) throw Error("Expected a current Edge slot from saved Source");
          return request.graphSnapshot;
        });
        expect(current.result.targetProof?.range).toEqual({from:newFrom,to:newFrom+3});
        await emit(current.result);
        if (!prior) throw Error("Missing previous ordinary identity");
        await emit({ ...prior.result, status:"confirmed",resultKind:"geometry",references:[{base:"C"}] });
        expect(patches).toEqual([]);
        expect(doc.getText()).toBe(saved);
        await emitAndWaitForPickRetirement(terminalIdle,{ ...current.result, status:"confirmed",resultKind:"geometry",references:[{base:"Alt",pointKey:"start"}] });
        expect(patches).toEqual([{from:newFrom,to:newFrom+3,text:"Alt#start"}]);
        expect(doc.getText()).not.toContain(hole);
      }, undefined, root);
    } finally {
      await rm(folder, {recursive:true,force:true});
    }
  });

  const exportedDraftFixture = (mode: "root" | "nested-one" | "nested-two" | "private-only" | "lexical-shadow") => {
    const dependency = [
      "nui 1", "export module Pin(X:number) {", " point Origin=coordinate(x:X,y:4)",
      " point Private=coordinate(x:X,y:16)", " export { Out: Origin }", "}",
      "export module Other(X:number) {", " point Origin=coordinate(x:X,y:40)", " export { Out: Origin }", "}",
      "export module PrivateOnly() {"," point Hidden=coordinate(x:80,y:16)","}", ""
    ].join("\n");
    const local = mode === "private-only" ? "instance In=lib::PrivateOnly()" : "instance In=lib::Pin(X:X)";
    const target = ["point End=coordinate(x:X+80,y:3)", "line Draft=segment(start: <?>,end:End)"];
    const source = [
      "nui 1", 'import "./lib.nui" as lib', "const X:number=666", "instance In=lib::Pin(X:X)",
      ...(mode === "root" ? target : [
        "export module Unrelated(X:number) {", " instance In=lib::Pin(X:X)", "}",
        "export module Face(X:number) {",
        ...(mode === "lexical-shadow" ? ["namespace Sibling {"," instance In=lib::Other(X:X+100)", "}"] : []),
        "namespace Ear {", local, ...target, "}", "}",
        "example {", "instance Demo=Face(X:11)", ...(mode === "nested-two" ? ["instance Second=Face(X:41)"] : []),
        "instance Elsewhere=Unrelated(X:999)", "}"
      ])
    ].join("\n");
    return { source, dependency };
  };

  it.each([
    { mode:"root", spelling:"In.Out", starts:[[666,4]] },
    { mode:"nested-one", spelling:"In.Out", starts:[[11,4]] },
    { mode:"nested-two", spelling:"In.Out", starts:[[11,4],[41,4]] },
    { mode:"lexical-shadow", spelling:"Sibling::In.Out", starts:[[111,40]] }
  ] as const)("#2630 registered $mode placeholder uses exact saved public Export $spelling", async ({mode,spelling,starts}) => {
    const {source,dependency} = exportedDraftFixture(mode);
    await setupNative(source,"start","<?>",async({doc,proof,runAndWaitForPickStart,emit,patches,rust,pickListenerCount,waitForPickRetirement,currentCompleted})=>{
      const idle=pickListenerCount();
      const started=await runAndWaitForPickStart().then(request=>{
        if (!request?.graphSnapshot || request.mode !== "target-bound") throw Error("Expected a current registered draft pick");
        expect(request.targetProof).toMatchObject({range:proof,oldText:"<?>",expectedGeometryInterface:"point"});
        return request.graphSnapshot.result;
      });
      const spellings = started.candidateReferences.map(reference => sourceReferenceText(reference, true));
      const qualified = mode === "lexical-shadow" ? ["End", "In.Out", "Sibling::In.Out"] : ["End", "In.Out"];
      expect([...new Set(spellings)].sort()).toEqual(qualified);
      const selected = started.candidateReferences.find(reference => sourceReferenceText(reference, true) === spelling);
      if (!selected) throw Error("Missing exact saved public Export " + spelling);
      const retired=waitForPickRetirement(idle);
      await emit(started);
      await emit({...started,status:"confirmed",resultKind:"geometry",references:[selected]});
      await retired;
      expect(patches).toEqual([{...proof,text:spelling}]);
      const expected=source.slice(0,proof.from)+spelling+source.slice(proof.to);
      expect(doc.getText()).toBe(expected);
      const completed=await currentCompleted(expected);
      const evaluated=evaluationPayloadToResult(await rust.evaluate(completed.document.elements,
        buildEvaluationOptions({compiledDocument:completed,evaluationLimitIndex:undefined})));
      expect(evaluated.errors).toEqual([]);
      expect([...evaluated.computedGeometry.values()]
        .flatMap(g=>g.kind==="line"&&g.name==="Draft"?[[g.start.x,g.start.y]]:[])).toEqual(starts);
    }, undefined, undefined, dependency);
  });


  it.each([["point", "In.Track#end", 10], ["path", "In.Track", 0]] as const)(
    "#2630 uses saved exported line as a %s candidate according to the authored slot", async (kind, spelling, startX) => {
      const declaration = kind === "point" ? "line Draft=segment(start: <?>,end:End)" : "path Draft=from(source: <?>)";
      const dependency = [
        "nui 1", "export module Rail() {", " line Public=segment(start:(0,4),end:(10,4))",
        " line Hidden=segment(start:(0,17),end:(10,17))", " export { Track: Public }", "}"
      ].join("\n");
      const source = [
        "nui 1", 'import "./lib.nui" as lib', "module Face() {", "namespace Body {", "instance In=lib::Rail()",
        "point End=coordinate(x:25,y:4)", declaration, "}", "}", "example {","instance Demo=Face()","}"
      ].join("\n");
      await setupNative(source,kind==="point"?"start":"source","<?>",async({doc,proof,runAndWaitForPickStart,emit,patches,rust, pickListenerCount, emitAndWaitForPickRetirement, currentCompleted })=>{
        const terminalIdle=pickListenerCount();
        const started=await runAndWaitForPickStart().then(request=>{
          if(!request?.graphSnapshot || request.mode!=="target-bound")throw Error("Missing exact typed draft");
          expect(request.targetProof).toMatchObject({expectedGeometryInterface:kind});
          return request.graphSnapshot.result;
        });
        const selected=started.candidateReferences.find(reference=>sourceReferenceText(reference,true)===spelling);
        if(!selected)throw Error("Expected exact saved public " + spelling);
        expect(started.candidateReferences.some(reference=>reference.authoredMember?.name==="Hidden")).toBe(false);
        await emit(started);
        await emitAndWaitForPickRetirement(terminalIdle,{...started,status:"confirmed",resultKind:"geometry",references:[selected]});
        expect(patches).toEqual([{...proof,text:spelling}]);
        const expected=source.slice(0,proof.from)+spelling+source.slice(proof.to);
        expect(doc.getText()).toBe(expected);
        const completed=await currentCompleted(expected);
        const evaluated=evaluationPayloadToResult(await rust.evaluate(completed.document.elements,
          buildEvaluationOptions({compiledDocument:completed,evaluationLimitIndex:undefined})));
        expect(evaluated.errors).toEqual([]);
        expect([...evaluated.computedGeometry.values()].find(g=>g.name==="Draft"))
          .toMatchObject({kind:"line",start:{x:startX,y:4}});
      }, undefined, undefined, dependency);
    });

  it.each(["private-only", "cancel", "saved-change"] as const)(
    "#2630 rejects %s with the actual registered draft and no edit", async(mode)=>{
      const {source,dependency}=exportedDraftFixture(mode==="private-only"?"private-only":"nested-one");
      await setupNative(source,"start","<?>",async({doc,runAndWaitForPickStart,emit,patches,savedPath})=>{
        const started=await runAndWaitForPickStart().then(request=>{
          if(!request?.graphSnapshot || request.mode!=="target-bound")throw Error("Missing exact registered draft");
          return request.graphSnapshot.result;
        });
        const selected=started.candidateReferences.find(reference=>sourceReferenceText(reference,true)==="In.Out");
        await emit(started);
        if(mode==="private-only"){
          expect(started.candidateReferences.map(reference=>sourceReferenceText(reference,true))).toEqual(["End"]);
          await emit({...started,status:"confirmed",resultKind:"geometry",references:[
            {base:"In::Hidden",authoredMember:{receiver:"In",name:"Hidden"}}
          ]});
        } else {
          if(!selected)throw Error("Expected original public candidate");
          if(mode==="cancel") await emit({...started,status:"canceled"});
          else await writeFile(savedPath,dependency.replace("y:4)", "y:9)"));
          await emit({...started,status:"confirmed",resultKind:"geometry",references:[selected]});
        }
        expect(patches).toEqual([]);
        expect(doc.getText()).toBe(source);
      }, undefined, undefined, dependency);
    });

  it.each([["startPoint","From","To","point"],["Bottom","B","A","path"],["Bottom","B","From","path"]] as const)(
    "complete saved graph: registered Pick precisely replaces %s", async (key,old,chosen,type) => {
      await setupNative(complete,key,old,async ({runAndWaitForPickStart,proof,doc,emit,patches, pickListenerCount, emitAndWaitForPickRetirement })=>{
        const terminalIdle=pickListenerCount();
        const request=await runAndWaitForPickStart().then(msg=>{
          if (!msg?.graphSnapshot) throw Error("expected production graph-backed Pick: "+JSON.stringify(mocks.showErrorMessage.mock.calls));
          return msg;
        });
        expect(request.targetProof).toMatchObject({range:proof,oldText:old,expectedGeometryInterface:type,multiplicity:"single"});
        const started=request.graphSnapshot!.result;
        expect(started.candidateReferences).toContainEqual({base:chosen});
        await emit(started);
        await emitAndWaitForPickRetirement(terminalIdle,{...started,status:"confirmed",resultKind:"geometry",references:[{base:chosen}]});
        expect(patches).toEqual([{...proof,text:chosen}]);
        expect(doc.getText()).toBe(complete.slice(0,proof.from)+chosen+complete.slice(proof.to));
      });
    }
  );

  it("negative: duplicate named part plus hole cannot be made a current explicit draft",async()=>{
    const broken=holes.replace("Bottom: <?>","Top: <?>");
    await setupNative(broken,"Top","<?>",async({run,replies,doc,proof,host,patches})=>{
      expect(await host.unassignedReferencePickSemanticSnapshotFor(doc as unknown as vscode.TextDocument,proof.to)).toBeNull();
      await run();
      expect(replies().filter(m=>m.type==="referencePickStartRequest").every(m=>!m.graphSnapshot)).toBe(true);
      expect(patches).toEqual([]);
      expect(doc.getText()).toBe(broken);
    });
  });

  it.each([
    ["missing linear source", "Bottom: Missing"],
    ["scalar source", "Bottom: Distance"],
    ["unassigned scalar", "Bottom: B"]
  ] as const)("does not hide an unrelated error on the same %s copy", async (name, bottom) => {
    const invalid = holes.replace("Bottom: <?>", bottom)
      .replace("transformCopy Copy(", "const Distance: number = 10\ntransformCopy Copy(")
      .replace("endPoint: <?>,", name === "unassigned scalar" ? "endPoint: To, scale: <?>," : "endPoint: To,");
    await setupNative(invalid, "Top", "<?>", async ({ run, replies, doc, proof, host, patches }) => {
      expect(await host.unassignedReferencePickSemanticSnapshotFor(doc as unknown as vscode.TextDocument, proof.to)).toBeNull();
      await run();
      expect(replies().filter(message => message.type === "referencePickStartRequest").every(message => !message.graphSnapshot)).toBe(true);
      expect(doc.getText()).toBe(invalid);
      expect(patches).toEqual([]);
    });
  });

  it("a started request cannot rewrite the old ordinal after independent named-part reorder", async () => {
    await setupNative(complete,"Bottom","B",async({runAndWaitForPickStart,doc,emit,patches})=>{
      const request=await runAndWaitForPickStart().then(msg=>{
        if (!msg?.graphSnapshot) throw Error("expected production graph-backed Pick");
        return msg;
      });
      const started=request.graphSnapshot!.result;
      expect(started.candidateReferences).toContainEqual({base:"A"});
      await emit(started);
      const reordered=complete.replace("    Top: A,\n    Bottom: B,","    Bottom: B,\n    Top: A,");
      doc.setSourceText(reordered);
      doc.version++;
      emitDocumentChange(doc);
      await emit({...started,status:"confirmed",resultKind:"geometry",references:[{base:"A"}]});
      expect(patches).toEqual([]);
      expect(doc.getText()).toBe(reordered);
    });
  });

  it("repairs just the requested Bottom slot before other holes, without dropping any authored part",async()=>{
    await setupNative(holes,"Bottom","<?>",async({runAndWaitForPickStart,doc,proof,emit,patches, pickListenerCount, emitAndWaitForPickRetirement })=>{
      const terminalIdle=pickListenerCount();
      const request=await runAndWaitForPickStart().then(msg=>{
        if (!msg?.graphSnapshot) throw Error("MISSING CURRENT EXPLICIT TRANSFORMCOPY GRAPH DRAFT");
        return msg;
      });
      expect(request.targetProof).toMatchObject({range:proof,oldText:"<?>",expectedGeometryInterface:"path",multiplicity:"single"});
      const started=request.graphSnapshot!.result;
      expect(started.candidateReferences).toContainEqual({base:"B"});
      expect(started.candidateReferences.map(r=>r.base)).not.toContain("Copy");
      await emit(started);
      await emitAndWaitForPickRetirement(terminalIdle,{...started,status:"confirmed",resultKind:"geometry",references:[{base:"B"}]});
      expect(patches).toEqual([{...proof,text:"B"}]);
      expect(doc.getText()).toBe(holes.slice(0,proof.from)+"B"+holes.slice(proof.to));
      expect([...doc.getText().matchAll(/<\?>/g)]).toHaveLength(3);
      expect(doc.getText()).toContain("parts: [\n    Top: <?>,\n    Bottom: B,");
    });
  });
  it.each(["file", "Module"] as const)("keeps a same-named copy and generated part in a different Group within %s", async mode => {
    const source = holes + [
      "namespace Elsewhere {",
      "  transformCopy Copy(startPoint: From, endPoint: To, parts: [Top: A, Bottom: B])",
      "}",
      "point OtherAfter = offset(from: Elsewhere::Copy.Top#end, dx: 0, dy: 0)", ""
    ].join("\n");
    const shadow = mode === "Module" ? moduleCopy(source) : source;
    await setupNative(shadow, "Top", "<?>", async ({ doc, proof, host, rust }) => {
      const current = await host.unassignedReferencePickSemanticSnapshotFor(doc as unknown as vscode.TextDocument, proof.to);
      const projected = current?.compiled.unassignedReferenceDraft?.compiled;
      if (!projected || !isLastGoodDslDocument(projected)) throw new Error("No draft beside a homonymous independent copy");
      const elements = projected.document.elements;
      expect(elements.filter(item => item.name === "Top")).toHaveLength(1);
      expect(elements.filter(item => item.name === "Bottom")).toHaveLength(1);
      expect(elements.some(item => item.name === "AfterCopy")).toBe(false);
      const other = elements.find(item => item.name === "OtherAfter");
      if (!other) throw new Error("The independent copy consumer was lost");
      const result = evaluationPayloadToResult(await rust.evaluate(elements,
        buildEvaluationOptions({ compiledDocument: projected, evaluationLimitIndex: undefined })));
      expect(result.errors).toEqual([]);
      expect(result.computedGeometry.get(other.id)).toMatchObject({ kind: "point", x: 25, y: 0 });
    });
  });

  const downstreamCopyLibrary = "nui 1\nexport record Size(width: number = 2)\n";
  const downstreamCopySource = (seed: string, pivot: string, copiedLine: string) => [
    "nui 1", 'import "./lib.nui" as lib', "export module Piece(S: lib::Size) {",
    "  namespace G {",
    "    point A = coordinate(x: 0, y: 0)",
    "    point B = coordinate(x: 6, y: 0)",
    `    ${seed}`,
    "    line Independent = segment(start: A, end: B)",
    `    transformCopy Copy(startPoint: ${pivot}, endPoint: (12, 3), parts: [First: A, Second: B, Span: ${copiedLine}])`,
    "    point FromCopy = from(source: Copy.First)",
    "  }",
    "  namespace Other {",
    "    point C = coordinate(x: 8, y: 0)",
    "    point D = coordinate(x: 10, y: 0)",
    "    transformCopy Copy(startPoint: C, endPoint: (0, 4), parts: [Here: D])",
    "  }", "}",
    "example {",
    "  const Cfg: lib::Size = lib::Size()",
    "  instance P = Piece(S: Cfg)",
    "}", ""
  ].join("\n");

  it.each([
    { name: "between start then end", seed: "point Draft = between(start: <?>, end: <?>, ratio: 0.5)",
      pivot: "Draft", line: "Independent", picks: [["start", "A"], ["end", "B"]], firstX: 9 },
    { name: "between end then start", seed: "point Draft = between(start: <?>, end: <?>, ratio: 0.5)",
      pivot: "Draft", line: "Independent", picks: [["end", "B"], ["start", "A"]], firstX: 9 },
    { name: "offset source", seed: "point Draft = offset(from: <?>, dx: 3, dy: 0)",
      pivot: "Draft", line: "Independent", picks: [["from", "A"]], firstX: 9 },
    { name: "segment used as a part", seed: "line Draft = segment(start: <?>, end: B)",
      pivot: "A", line: "Draft", picks: [["start", "A"]], firstX: 12 },
    { name: "a valid independent part read by the source of another part",
      seed: "line Draft = segment(start: <?>, end: Copy.First)",
      pivot: "A", line: "Draft", picks: [["start", "A"]], firstX: 12 }
  ] as const)("#2856 keeps independent geometry while filling $name", async ({name, seed, pivot, line, picks, firstX}) => {
    const source = downstreamCopySource(seed, pivot, line);
    const first = source.indexOf(`${picks[0][0]}: <?>`) + picks[0][0].length + 2;
    await setupNative(source, first, "<?>", async rig => {
      const native = rig.doc as unknown as vscode.TextDocument;
      const evaluate = async (compiled: CompiledDslDocument) => {
        if (!isLastGoodDslDocument(compiled)) throw Error("No evaluable document");
        const result = evaluationPayloadToResult(await rig.rust.evaluate(compiled.document.elements,
          buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined })));
        expect(result.errors).toEqual([]);
        return new Map([...result.computedGeometry.values()].map(shape => [shape.name, shape]));
      };
      const expectIndependent = (shapes: Awaited<ReturnType<typeof evaluate>>) => {
        expect(shapes.get("Independent")).toMatchObject({ start: { x: 0, y: 0 }, end: { x: 6, y: 0 } });
        expect(shapes.get("Here")).toMatchObject({ x: 2, y: 4 });
      };
      const edits: typeof rig.patches = [];
      const draftInputs: string[] = [];
      const terminalIdle=rig.pickListenerCount();
      let priorRequest: number | undefined;
      let expected = source;
      for (const [slot, spelling] of picks) {
        draftInputs.push(expected);
        const from = expected.indexOf(`${slot}: <?>`) + slot.length + 2;
        const to = from + "<?>".length;
        const anchor = rig.doc.positionAt(from), active = rig.doc.positionAt(to);
        Object.assign(rig.editor.selection, { anchor, active, start: anchor, end: active, isEmpty: false });
        await rig.acknowledge();
        const draft = await vi.waitFor(async () => {
          const snapshot = await rig.host.unassignedReferencePickSemanticSnapshotFor(native, to);
          if (!snapshot?.compiled.unassignedReferenceDraft ||
              snapshot.compiled.spans.sourceMap.source !== expected) throw Error("No current draft for dependent copy");
          return snapshot.compiled.unassignedReferenceDraft.compiled;
        }, { timeout: 2500 });
        const shown = await evaluate(draft);
        expectIndependent(shown);
        for (const name of ["Draft", "First", "Second", "Span", "FromCopy"]) expect(shown.has(name)).toBe(false);
        const request = await rig.runAndWaitForPickStart().then(current=>{
          if (!current?.graphSnapshot || current.requestId === priorRequest) throw Error("No new exact Pick result");
          return current;
        });
        priorRequest = request.requestId;
        expect(request.targetProof).toMatchObject({ range: { from, to }, oldText: "<?>" });
        const started = request.graphSnapshot!.result;
        expect(started.candidateReferences).toContainEqual({ base: spelling });
        await rig.emit(started);
        await rig.emitAndWaitForPickRetirement(terminalIdle,{ ...started, status: "confirmed", resultKind: "geometry", references: [{ base: spelling }] });
        edits.push({ from, to, text: spelling });
        expected = expected.slice(0, from) + spelling + expected.slice(to);
        expect(rig.patches).toEqual(edits);
        expect(rig.doc.getText()).toBe(expected);
      }
      const compiled=await rig.currentCompleted(expected);
      const shapes = await evaluate(compiled);
      expectIndependent(shapes);
      expect(shapes.get("First")).toMatchObject({ x: firstX, y: 3 });
      expect(shapes.get("Second")).toMatchObject({ x: firstX + 6, y: 3 });
      const spanEnd = name === "a valid independent part read by the source of another part"
        ? { x: 24, y: 6 } : { x: firstX + 6, y: 3 };
      expect(shapes.get("Span")).toMatchObject({ start: { x: firstX, y: 3 }, end: spanEnd });
      expect(shapes.get("FromCopy")).toMatchObject({ x: firstX, y: 3 });
      for (const prior of draftInputs.reverse()) {
        await rig.undo();
        expect(rig.doc.getText()).toBe(prior);
      }
    }, undefined, undefined, downstreamCopyLibrary);
  }, 20000);

  it.each(["missing generated value","forged redundant tangent"] as const)("#2856 rejects %s in a released generated path",async(mode)=>{
    const source=downstreamCopySource("line Draft = segment(start: <?>, end: Copy.First)","A","Draft");
    await setupNative(source,"start","<?>",async rig=>{
      const idle=rig.pickListenerCount();
      const request=await rig.runAndWaitForPickStart().then(m=>{
        if(!m?.graphSnapshot||m.graphSnapshot.result.status!=="started")throw Error("No exact generated release Pick");return m;});
      const started=request.graphSnapshot!.result,retired=rig.waitForPickRetirement(idle);await rig.emit(started);
      const original=mocks.evaluateRust;let calls=0,changed=false;
      try{mocks.evaluateRust=async input=>{
        const raw=await rig.rust.evaluateInput(input);if(++calls!==2)return raw;
        const span=input.elements.find(element=>element.name==="Span");expect(span).toBeDefined();
        const row=raw.computedGeometryValues?.find(item=>item.value.kind==="offsetLine"&&item.value.start?.x===12&&item.value.end?.x===24);
        expect(row).toBeDefined();changed=true;
        return {...raw,computedGeometryValues:mode==="missing generated value"?raw.computedGeometryValues?.filter(candidate=>candidate!==row):
          raw.computedGeometryValues?.map(candidate=>candidate===row&&candidate.value.kind==="offsetLine"&&candidate.value.startTangentAngleDeg!==null?
            {...candidate,value:{...candidate.value,startTangentAngleDeg:candidate.value.startTangentAngleDeg+1e-12}}:candidate)};
      };
      await rig.emit({...started,status:"confirmed",resultKind:"geometry",references:[{base:"A"}]});await retired;
      // A numerically plausible but forged tangent requires the additional
      // independently recompiled native witness; missing publication fails immediately.
      expect(calls).toBe(mode==="forged redundant tangent"?3:2);expect(changed).toBe(true);expect(rig.patches).toEqual([]);expect(rig.doc.getText()).toBe(source);
      }finally{mocks.evaluateRust=original;}
    },undefined,undefined,downstreamCopyLibrary);
  });

  it.each(["cancel", "changed saved import"] as const)("#2856 makes no edit after %s", async outcome => {
    const source = downstreamCopySource("point Draft = offset(from: <?>, dx: 3, dy: 0)", "Draft", "Independent");
    await setupNative(source, "from", "<?>", async rig => {
      const idleListeners = rig.pickListenerCount();
      const started = await rig.runAndWaitForPickStart().then(publication=>{
        const message = publication.graphSnapshot?.result;
        if (!message) throw Error("No registered dependent-copy Pick");
        return message;
      });
      const retired = rig.waitForPickRetirement(idleListeners);
      await rig.emit(started);
      if (outcome === "cancel") {
        await rig.emit({ ...started, status: "canceled" });
        await rig.emit({ ...started, status: "confirmed", resultKind: "geometry", references: [{ base: "A" }] });
      } else {
        await writeFile(rig.savedPath, downstreamCopyLibrary.replace("= 2", "= 3"));
        await rig.emit({ ...started, status: "confirmed", resultKind: "geometry", references: [{ base: "A" }] });
      }
      await retired;
      expect(rig.patches).toEqual([]);
      expect(rig.doc.getText()).toBe(source);
    }, undefined, undefined, downstreamCopyLibrary);
  });

  it.each([
    { name: "line reads the copied part that depends on it", end: "Copy.Span#end", second: "B" },
    { name: "line reads its own endpoint", end: "Draft#end", second: "B" },
    { name: "a part of the dependent copy reads itself", end: "B", second: "Copy.Second" }
  ] as const)("#2856 refuses a dependency cycle when a $name", async ({end, second}) => {
    const source = downstreamCopySource(`line Draft = segment(start: <?>, end: ${end})`, "A", "Draft")
      .replace("Second: B", `Second: ${second}`);
    await setupNative(source, "start", "<?>", async rig => {
      const current = await rig.host.unassignedReferencePickSemanticSnapshotFor(rig.doc as unknown as vscode.TextDocument, rig.proof.to);
      expect(Boolean(current?.compiled.unassignedReferenceDraft)).toBe(false);
      await rig.run();
      expect(rig.replies().some(reply => reply.type === "referencePickStartRequest" && reply.graphSnapshot)).toBe(false);
      expect(rig.patches).toEqual([]);
      expect(rig.doc.getText()).toBe(source);
    }, undefined, undefined, downstreamCopyLibrary);
  });

  it.each(["bad copy reference", "ambiguous instance", "formal instance"] as const)(
    "#2856 still refuses an incomplete edit with %s", async mode => {
      const draft = downstreamCopySource("point Draft = offset(from: <?>, dx: 3, dy: 0)", "Draft", "Independent");
      const source = mode === "bad copy reference" ? draft.replace("endPoint: (12, 3)", "endPoint: Missing")
        : mode === "ambiguous instance" ? draft.replace("instance P = Piece(S: Cfg)", "instance P = Piece(S: Cfg)\n  instance Q = Piece(S: Cfg)")
          : draft.replace(/example \{\n {2}([^\n]+)\n {2}([^\n]+)\n\}/, "$1\n$2") +
            "layout L {\n  place P(at: (0, 0))\n}\nprint A4(layout: L, layers: [default], paper: a4, overlap: 0)\nexample {\n  point PreviewOnly = coordinate(x: 90, y: 90)\n}\n";
      await setupNative(source, "from", "<?>", async rig => {
        const native = rig.doc as unknown as vscode.TextDocument;
        if (mode !== "ambiguous instance") {
          expect(await rig.host.unassignedReferencePickSemanticSnapshotFor(native, rig.proof.to)).toBeNull();
        }
        await rig.run();
        expect(rig.replies().some(reply => reply.type === "referencePickStartRequest" && reply.graphSnapshot)).toBe(false);
        expect(rig.patches).toEqual([]);
        expect(rig.doc.getText()).toBe(source);
        if (mode !== "formal instance") return;
        const formal = () => {
          const state = rig.host.diagnosticsStateFor(native);
          if (state.status !== "current" || state.owner !== "multi-document" || state.documentVersion !== rig.doc.version)
            throw Error("No current formal graph");
          const output = state.snapshot.formalOutput;
          if (!output) throw Error("Expected a separate formal projection");
          return output;
        };
        const incomplete = formal();
        expect(incomplete.compiled?.unassignedReferenceDraft).toBeUndefined();
        expect(incomplete.compiled?.document ?? null).toBeNull();
        expect(incomplete.diagnostics.some(diagnostic => diagnostic.severity === "error")).toBe(true);
        const completeSource = source.replace("<?>", "A");
        rig.doc.setSourceText(completeSource);
        rig.doc.isDirty = true;
        rig.doc.version++;
        emitDocumentChange(rig.doc);
        const completed = await vi.waitFor(() => {
          const { compiled: result, diagnostics } = formal();
          if (!result || !isLastGoodDslDocument(result) || result.spans.sourceMap.source !== completeSource)
            throw Error("Expected completed formal output: " + JSON.stringify(diagnostics.map(d => [d.code, d.message])));
          return result;
        });
        const evaluated = evaluationPayloadToResult(await rig.rust.evaluate(completed.document.elements,
          buildEvaluationOptions({ compiledDocument: completed, evaluationLimitIndex: undefined })));
        expect(evaluated.errors).toEqual([]);
        expect(completed.document.elements.some(element => element.name === "PreviewOnly")).toBe(false);
        expect([...evaluated.computedGeometry.values()].find(shape => shape.name === "FromCopy"))
          .toMatchObject({ x: 9, y: 3 });
      }, undefined, undefined, downstreamCopyLibrary);
    });

  it("withholds all generated siblings of a dependent copy until the upstream copy is filled", async () => {
    const dependent = complete.replace("Top: A", "Top: <?>") + [
      "transformCopy Next(startPoint: From, endPoint: To, parts: [NextTop: Copy.Top, NextPeer: B])",
      "point AfterNext = offset(from: Next.NextTop#end, dx: 0, dy: 0)", ""
    ].join("\n");
    await setupNative(dependent, "Top", "<?>", async ({ doc, proof, host, rust, runAndWaitForPickStart, emit, patches, pickListenerCount, emitAndWaitForPickRetirement, currentCompleted }) => {
      const terminalIdle=pickListenerCount();
      const typed = await host.unassignedReferencePickSemanticSnapshotFor(doc as unknown as vscode.TextDocument, proof.to);
      const projected = typed?.compiled.unassignedReferenceDraft?.compiled;
      if (!projected || !isLastGoodDslDocument(projected)) throw new Error("No draft for the upstream and dependent copies");
      const names = projected.document.elements.map(item => item.name);
      expect(names).toContain("Kept");
      for (const missing of ["Top", "Bottom", "NextTop", "NextPeer", "AfterCopy", "AfterNext"]) expect(names).not.toContain(missing);
      const request = await runAndWaitForPickStart().then(message=>{
        if (!message?.graphSnapshot) throw new Error("No registered chained-copy Pick");
        return message;
      });
      const started = request.graphSnapshot!.result;
      await emit(started);
      await emitAndWaitForPickRetirement(terminalIdle,{ ...started, status: "confirmed", resultKind: "geometry", references: [{ base: "A" }] });
      expect(patches).toEqual([{ ...proof, text: "A" }]);
      const expected = dependent.replace("Top: <?>", "Top: A");
      expect(doc.getText()).toBe(expected);
      const completed = await currentCompleted(expected);
      const elements = completed.document.elements;
      const output = evaluationPayloadToResult(await rust.evaluate(elements,
        buildEvaluationOptions({ compiledDocument: completed, evaluationLimitIndex: undefined })));
      expect(output.errors).toEqual([]);
      expect(elements.some(item => item.name === "NextPeer" && output.computedGeometry.has(item.id))).toBe(true);
      const after = elements.find(item => item.name === "AfterNext");
      expect(after?.id).toBeDefined();
      expect(output.computedGeometry.get(after!.id)).toMatchObject({ kind: "point", x: 40, y: 0 });
    });
  });

  it("never commits the final copy slot when the real copy cannot evaluate", async () => {
    const invalid = complete.replace("Top: A", "Top: <?>").replace("startPoint: From,", "startPoint: From, scale: 0,");
    await setupNative(invalid, "Top", "<?>", async ({ runAndWaitForPickStart, doc, emit, patches, proof, host, rust, pickListenerCount, emitAndWaitForPickRetirement }) => {
      const terminalIdle=pickListenerCount();
      const typed = await host.unassignedReferencePickSemanticSnapshotFor(doc as unknown as vscode.TextDocument, proof.to);
      if (!typed) throw new Error("No exact draft for the otherwise successful case");
      const request = await runAndWaitForPickStart().then(message=>{
        if (!message?.graphSnapshot) throw new Error("No registered final copy slot");
        return message;
      });
      const started = request.graphSnapshot!.result;
      expect(started.candidateReferences).toContainEqual({ base: "A" });
      await emit(started);
      let rejectedByRust = false;
      mocks.evaluateRust = async input => {
        const result = await rust.evaluateInput(input);
        rejectedByRust ||= input.elements.some(element => element.name === "Top") && result.errors.length > 0;
        return result;
      };
      await emitAndWaitForPickRetirement(terminalIdle,{ ...started, status: "confirmed", resultKind: "geometry", references: [{ base: "A" }] });
      expect(patches.length + mocks.showErrorMessage.mock.calls.length).toBeGreaterThan(0);
      expect(rejectedByRust).toBe(true);
      expect(patches).toEqual([]);
      expect(doc.getText()).toBe(invalid);
    });
  });

  it("#2623 accepts a valid disabled point and a preview-only mirror in the released Module closure", async () => {
    const draft = moduleCopy(complete
      .replace("Top: A", "Top: <?>")
      .replace("point AfterCopy = offset(from: Copy.Top#end, dx:0, dy:0)",
        "if(false) {\npoint AfterCopy = offset(from: Copy.Top#end, dx:0, dy:0)\n}\n" +
        "line Preview = mirrorCopy(axis1: From, axis2: To, baseLines: [Copy.Top])"));
    await setupNative(draft, "Top", "<?>", async ({ runAndWaitForPickStart, emit, patches, proof, rust, pickListenerCount, waitForPickRetirement }) => {
      const idle=pickListenerCount();
      const started=(await runAndWaitForPickStart()).graphSnapshot?.result;
      if(!started)throw Error("No registered final slot with ordinary dependent drawables");
      await emit(started);
      let completedRuntime = false;
      mocks.evaluateRust = async input => {
        const result = await rust.evaluateInput(input);
        const disabled = input.elements.find(element => element.name === "AfterCopy");
        const preview = input.elements.find(element => element.name === "Preview");
        if (!disabled || !preview) return result;
        completedRuntime = true;
        expect(result.errors).toEqual([]);
        expect(result.evaluatedElementIds).toContain(preview.id);
        expect(result.effectiveEnabledElementIds).not.toContain(disabled.id);
        expect(result.computedGeometry.some(item => item.elementId === disabled.id || item.elementId === preview.id)).toBe(false);
        expect(result.mirrorCopyPreviews?.some(item => item.elementId === preview.id)).toBe(true);
        return result;
      };
      const retired=waitForPickRetirement(idle);
      await emit({ ...started, status: "confirmed", resultKind: "geometry", references: [{ base: "A" }] });
      await retired;
      expect(patches).toEqual([{ ...proof, text: "A" }]);
      expect(completedRuntime).toBe(true);
    });
  });

  it.each(["geometry", "observation"] as const)(
    "#2623 refuses a completed Module copy when Rust omits its released drawable's %s",
    async missing => {
      const source = moduleCopy(complete.replace("Top: A", "Top: <?>"));
      await setupNative(source, "Top", "<?>", async ({ runAndWaitForPickStart, doc, emit, patches, rust, pickListenerCount, emitAndWaitForPickRetirement }) => {
        const terminalIdle=pickListenerCount();
        const started = await runAndWaitForPickStart().then(publication=>{
          const result = publication.graphSnapshot?.result;
          if (!result) throw new Error("No registered final Module copy slot");
          return result;
        });
        expect(started.candidateReferences).toContainEqual({ base: "A" });
        await emit(started);
        let incompleteFinal = false;
        mocks.evaluateRust = async input => {
          const result = await rust.evaluateInput(input);
          const consumer = input.elements.find(element => element.name === "AfterCopy");
          if (!consumer) return result;
          const generated = input.elements.filter(element => element.name === "Top" || element.name === "Bottom");
          expect(generated).toHaveLength(2);
          expect(generated.every(element => result.computedGeometry.some(shape => shape.elementId === element.id))).toBe(true);
          expect(result.errors).toEqual([]);
          expect(result.effectiveEnabledElementIds).toContain(consumer.id);
          expect(result.evaluatedElementIds).toContain(consumer.id);
          expect(result.computedGeometry.find(shape => shape.elementId === consumer.id)).toMatchObject({ kind: "point", x: 25, y: 0 });
          incompleteFinal = true;
          return {
            ...result,
            ...(missing === "geometry"
              ? { computedGeometry: result.computedGeometry.filter(shape => shape.elementId !== consumer.id) }
              : { evaluatedElementIds: result.evaluatedElementIds.filter(id => id !== consumer.id) })
          };
        };
        await emitAndWaitForPickRetirement(terminalIdle,{ ...started, status: "confirmed", resultKind: "geometry", references: [{ base: "A" }] });
        expect(patches.length + mocks.showErrorMessage.mock.calls.length).toBeGreaterThan(0);
        expect(incompleteFinal).toBe(true);
        expect(patches).toEqual([]);
        expect(doc.getText()).toBe(source);
      });
    }
  );

  it.each(["file", "Module"] as const)("rechecks the saved dependency after final Copy evaluation in %s, before editing", async mode => {
    const source = complete.replace("Top: A", "Top: <?>");
    const initial = mode === "Module" ? moduleCopy(source) : source;
    await setupNative(initial, "Top", "<?>", async ({ runAndWaitForPickStart, replies, doc, emit, patches, rust, savedPath, pickListenerCount, emitAndWaitForPickRetirement }) => {
      const terminalIdle=pickListenerCount();
      const request = await runAndWaitForPickStart().then(message=>{
        if (!message?.graphSnapshot) throw new Error("No saved graph Copy slot");
        return message;
      });
      const started = request.graphSnapshot!.result;
      await emit(started);
      let changedDuringEvaluation = false;
      mocks.evaluateRust = async input => {
        const result = await rust.evaluateInput(input);
        if (input.elements.some(element => element.name === "Top")) {
          expect(result.errors).toEqual([]);
          await writeFile(savedPath, library.replace("31,y:41", "39,y:41"));
          changedDuringEvaluation = true;
        }
        return result;
      };
      await emitAndWaitForPickRetirement(terminalIdle,{ ...started, status: "confirmed", resultKind: "geometry", references: [{ base: "A" }] });
      expect(changedDuringEvaluation).toBe(true);
      expect(patches.length + mocks.showErrorMessage.mock.calls.length +
        replies().filter(message => message.type === "referencePickCancelRequest").length).toBeGreaterThan(0);
      expect(patches).toEqual([]);
      expect(doc.getText()).toBe(initial);
    });
  });

  it("rejects retired transformCopy activity without inventing geometry", async () => {
    const disabled=complete.replace("Top: A","Top: <?>").replace("startPoint: From,", "startPoint: From, enabled: false,");
    await setupNative(disabled, "Top", "<?>", async ({run,replies,doc,patches,host})=>{
      const state=await vi.waitFor(()=>{
        const d=host.diagnosticsStateFor(doc as unknown as vscode.TextDocument);
        if(d.status!=="current")throw Error("No current diagnostic");
        return d;
      });
      expect(state.owner==="multi-document"?state.snapshot.diagnostics:mocks.diagnosticCollections.find(c=>c.name==="nuinuiCAD")?.entries.get(doc.uri.toString())).toEqual(expect.arrayContaining([expect.objectContaining({code:expect.stringMatching(/^retired-activity-/)})]));
      await run();
      expect(replies().some(item=>item.type==="referencePickStartRequest"&&item.graphSnapshot?.result.status==="started")).toBe(false);
      expect(patches).toEqual([]);expect(doc.getText()).toBe(disabled);
    });
  });

  type CopySlot = "startPoint" | "endPoint" | "Top" | "Bottom";
  const copyOrders = (values: readonly CopySlot[]): CopySlot[][] => values.length === 0 ? [[]] :
    values.flatMap((value, i) => copyOrders(values.filter((_, j) => i !== j)).map(rest => [value, ...rest]));
  const allCopyOrders = copyOrders(["startPoint", "endPoint", "Top", "Bottom"]);
  type GeneratedOwnerReceipt = Awaited<ReturnType<typeof generatedMarkerOwner>>;
  const expectCopyOwnerTransition = (previous: GeneratedOwnerReceipt, owner: GeneratedOwnerReceipt, pointTypeResolved: boolean) => {
    // A formerly untyped copy part is provisionally a path. Selecting
    // an actual point may change exactly that member's materialized element
    // identity; its head/name/ordinal and every sibling remain.
    if (pointTypeResolved) {
      expect(owner.id).toBe(previous.id);
      expect(owner.members.filter(member=>member.name!=="Top")).toEqual(previous.members.filter(member=>member.name!=="Top"));
      const top=owner.members.find(member=>member.name==="Top");
      const priorTop=previous.members.find(member=>member.name==="Top");
      expect(top).toMatchObject({name:"Top",ordinal:priorTop!.ordinal});
      expect(top?.id).not.toBe(priorTop?.id);
    } else expect(owner).toEqual(previous);
  };
  it.each([
    ...([{ label: "saved dependency", module: false, imported: true },
      { label: "ordinary file", module: false, imported: false },
      { label: "#2623 Module / saved dependency", module: true, imported: true }] as const).flatMap(scope =>
      allCopyOrders.map(order => ({ ...scope, title: scope.label + " " + order.join("/"), order, pointPart: false }))),
    ...([["Top", "Bottom", "startPoint", "endPoint"], ["startPoint", "endPoint", "Bottom", "Top"]] as CopySlot[][])
      .map(order => ({ title: "#2623 mixed point/path member " + order.join("/"), module: true, imported: true, order, pointPart: true }))
  ])("fills every slot independently: $title", async ({module, imported, order, pointPart}) => {
    const raw = module ? moduleCopy(holes) : holes;
    let initial = imported ? raw : raw.replace('import "./lib.nui" as lib\n', "").replace("instance Neighbor = lib::Mark()\n", "");
    if (pointPart) initial = initial.replace("point AfterCopy = offset(from: Copy.Top#end, dx:0, dy:0)", "point AfterCopy = offset(from: Copy.Bottom#end, dx:0, dy:0)");
    const selections = { startPoint: "From", endPoint: "To", Top: pointPart ? "From" : "A", Bottom: "B" };
    await setupNative(initial, order[0], "<?>", async ({runAndWaitForPickStart, doc, editor, emit, patches, rust, acknowledge, currentDraftAt, currentCompleted, pickListenerCount, waitForPickRetirement, undo}) => {
      let authored = initial;
      let lastRequestId: number | undefined;
      let previousOwner: Awaited<ReturnType<typeof generatedMarkerOwner>> | undefined;
      for (const [index, key] of order.entries()) {
        const from = doc.getText().indexOf(`${key}: <?>`) + key.length + 2;
        const to = from + 3;
        const anchor = doc.positionAt(from), active = doc.positionAt(to);
        Object.assign(editor.selection, { anchor, active, start: anchor, end: active, isEmpty: false });
        const snapshot = await currentDraftAt(to);
        const owner = await generatedMarkerOwner(snapshot.compiled, from, to);
        if (previousOwner) expectCopyOwnerTransition(previousOwner, owner, pointPart && order[index - 1] === "Top");
        previousOwner = owner;
        const projected = snapshot.compiled.unassignedReferenceDraft?.compiled;
        expect(projected?.document?.elements.map(element => element.name)).toContain("Kept");
        for (const omitted of ["Top", "Bottom", "AfterCopy"]) {
          expect(projected?.document?.elements.some(element => element.name === omitted)).toBe(false);
        }
        await acknowledge();
        const idle = pickListenerCount();
        const request = await runAndWaitForPickStart().then(message=>{
          if (!message?.graphSnapshot || message.requestId === lastRequestId) throw new Error(`No started Pick for ${key}`);
          return message;
        });
        lastRequestId = request.requestId;
        expect(request.targetProof).toMatchObject({ range: { from, to }, oldText: "<?>",
          expectedGeometryInterface: key === "startPoint" || key === "endPoint" ? "point" : "path" });
        const started = request.graphSnapshot!.result;
        const selected = selections[key];
        expect(started.candidateReferences).toContainEqual({ base: selected });
        if (module) expect(started.candidateReferences.every(ref => !ref.base.includes("Fixed") && !ref.base.includes("Neighbor"))).toBe(true);
        await emit(started);
        const retired = waitForPickRetirement(idle);
        await emit({ ...started, status: "confirmed", resultKind: "geometry", references: [{ base: selected }] });
        await retired;
        expect(patches[index]).toEqual({ from, to, text: selected });
        authored = authored.slice(0, from) + selected + authored.slice(to);
        expect(doc.getText()).toBe(authored);
        expect(doc.getText().match(/<\?>/g)?.length ?? 0).toBe(order.length - index - 1);
      }
      const done = await currentCompleted(authored);
      const topFrom = authored.indexOf(`Top: ${selections.Top}`) + "Top: ".length;
      const finalOwner = await generatedMarkerOwner(done, topFrom, topFrom + selections.Top.length);
      if (!previousOwner) throw Error("Missing previous authored member census");
      expectCopyOwnerTransition(previousOwner, finalOwner, pointPart && order.at(-1) === "Top");
      const result = evaluationPayloadToResult(await rust.evaluate(done.document.elements,
        buildEvaluationOptions({ compiledDocument: done, evaluationLimitIndex: undefined })));
      expect(result.errors).toEqual([]);
      const after = done.document.elements.find(element => element.name === "AfterCopy");
      expect(after?.id).toBeDefined();
      expect(result.computedGeometry.get(after!.id)).toMatchObject({ kind: "point", x: 25, y: pointPart ? 10 : 0 });
      const top = done.document.elements.find(element => element.name === "Top");
      const bottom = done.document.elements.find(element => element.name === "Bottom");
      expect(top?.id).toBeDefined(); expect(bottom?.id).toBeDefined(); expect(top?.id).not.toBe(bottom?.id);
      expect(result.computedGeometry.get(top!.id)).toMatchObject(pointPart ? { kind: "point", x: 15, y: 0 } : { kind: "offsetLine", start: { x: 15, y: 0 }, end: { x: 25, y: 0 } });
      expect(result.computedGeometry.get(bottom!.id)).toMatchObject({ kind: "offsetLine", start: { x: 25, y: -10 }, end: { x: 25, y: 10 } });
      for (let i = 0; i < order.length; i++) await undo();
      expect(doc.getText()).toBe(initial);
    });
  });

});

it.each([
  ["root segment end","root","line Rail=segment(start:A,end:<?>)",""],
  ["root segment start","root","line Rail=segment(start:<?>,end:B)",""],
  ["root both","root","line Rail=segment(start:<?>,end:<?>)",""],
  ["root two owners","root","line First=segment(start:<?>,end:B)\nline Second=segment(start:A,end:<?>)",""],
  ["root offset","root","point Trial=offset(from:<?>,dx:1,dy:2)",""],
  ["root const","root","const Trial:point=offset(from:<?>,dx:1,dy:2)",""],
  ["root scalar measure","root","const Trial:number=distance(A,<?>)",""],
  ["root multi measure","root","line Track=segment(start:A,end:B)\nconst Trial:number=pathDistance(path:<?>,point1:<?>,point2:<?>)",""],
  ["root line from","root","line Trial=from(source:<?>)",""],
  ["root copy","root","transformCopy Work(startPoint:A,endPoint:B,parts:[Top: <?>])",""],
  ["root mirrorMove","root","line Track=segment(start:A,end:B)\nmirrorMove Track(axis1: <?>,axis2: <?>)",""],
  ["root extract","root","line Track=segment(start:A,end:B)\nextract Work(source: Track, parts:[First: start..<?>, Last: <?>..end])",""],
  ["root instance","root","module Own(base:point){\npoint P=offset(from:base,dx:1,dy:1)\n}\ninstance O=Own(base:<?>)",""],

  ["root bad scalar","root","point Trial=coordinate(x:<?>,y:2)",""],
  ["root malformed","root","line Rail=segment(start:<?>x,end:B)",""],
  ["root coexisting error","root","line Rail=segment(start:<?>,end:Missing)",""],
  ["root unused import","root","line Rail=segment(start:<?>,end:B)","unused"],
  ["root used import","root","line Rail=segment(start:<?>,end:B)","used"],
  ["example end","example","line Rail=segment(start:A,end:<?>)",""],
  ["example both","example","line Rail=segment(start:<?>,end:<?>)",""],
  ["example offset","example","point Trial=offset(from:<?>,dx:1,dy:2)",""],
  ["example const","example","const Trial:point=offset(from:<?>,dx:1,dy:2)",""],
  ["module start","module","line Rail=segment(start:<?>,end:B)",""],
  ["module end","module","line Rail=segment(start:A,end:<?>)","used"],
  ["module offset","module","point Trial=offset(from:<?>,dx:1,dy:2)",""],
  ["module both","module","line Rail=segment(start:<?>,end:<?>)",""],
] as const)("#2698 common typed marker presentation: %s",async(label,scope,line,dependency)=>{
  const common=["point A=coordinate(x:1,y:2)","point B=coordinate(x:6,y:2)",line];
  const src=["nui 1",...(dependency?['import "./lib.nui" as lib',...(dependency==="used"?["instance External=lib::Other()"]:[])]:[]),
    ...(scope==="root"?common:[scope==="example"?"example {":"module Probe(){",...common,"}",...(scope==="module"?["example {","instance One=Probe()","}"]:[])])].join("\n");
  const lib="nui 1\nexport module Other(){\npoint Thing=coordinate(x:90,y:91)\nexport {Thing}\n}";
  await setupNative(src,src.indexOf("<?>"),"<?>",async({doc,host,proof})=>{
    const native=doc as unknown as vscode.TextDocument;
    const col=mocks.diagnosticCollections.find(item=>item.name==="nuinuiCAD")!;
    const rows=await vi.waitFor(()=>{
      const r=col.entries.get(native.uri.toString()) as vscode.Diagnostic[]|undefined;
      if(!r?.length)throw Error("no diagnostic");return r;
    });
    const state=host.diagnosticsStateFor(native);
    const compiled=state.status==="current"&&state.owner==="multi-document"?state.snapshot.compiled:undefined;
    const negative=label==="root bad scalar"||label==="root malformed";
    const expectedRanges=[...src.matchAll(/<\?>/g)].map(match=>({from:match.index!,to:match.index!+3}));
    if(negative){
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({code:label==="root bad scalar"?"unexpected-token":"invalid-source-reference",severity:vscode.DiagnosticSeverity.Error});
      expect(await host.unassignedReferencePickSemanticSnapshotFor(native,proof.to)).toBeNull();
      return;
    }
    const slots=compiled?.graphUnassignedReferenceTargets;
    expect([...slots?.values()??[]].flatMap(s=>s.map(slot=>slot.range))).toEqual(expectedRanges);
    const markers=rows.filter(row=>row.code==="unassigned-geometry-reference");
    expect(markers.map(row=>({from:doc.offsetAt(row.range.start),to:doc.offsetAt(row.range.end)}))).toEqual(expectedRanges);
    for(const marker of markers)expect(marker).toMatchObject({severity:vscode.DiagnosticSeverity.Warning,
      message:"The geometry reference is a placeholder. Pick in Canvas or enter a reference."});
    expect(rows.filter(row=>row.code!=="unassigned-geometry-reference").map(row=>[row.code,row.severity])).toEqual(
      label==="root unused import"?[["unused-import",vscode.DiagnosticSeverity.Warning]]:
      label==="root coexisting error"?[["undefined-geometry-reference",vscode.DiagnosticSeverity.Warning]]:[]);
    expect(compiled?.document).toBeNull();
    expect(compiled?.unassignedReferenceDraft?.compiled.document).toBeTruthy();
    expect(compiled?.diagnostics.filter(d=>d.code==="unassigned-geometry-reference").map(d=>[d.severity,...d.physicalSpan!.segments])).toEqual(
      expectedRanges.map(range=>["error",range]));
    for(const range of expectedRanges)expect(await host.unassignedReferencePickSemanticSnapshotFor(native,range.to)).not.toBeNull();
    expect(doc.getText()).toBe(src);
  },undefined,undefined,lib);
},30000);

it("#2698 common marker receipt rejects stale, mismatched and duplicate proofs per slot",async()=>{
  const src=["nui 1","point A=coordinate(x:1,y:2)","point B=coordinate(x:6,y:2)",
    "line Rail=segment(start:<?>,end:<?>)"].join("\n");
  await setupNative(src,src.indexOf("<?>"),"<?>",async({doc,host})=>{
    const state=host.diagnosticsStateFor(doc as unknown as vscode.TextDocument);
    if(state.status!=="current"||state.owner!=="multi-document"||!state.snapshot.compiled)throw Error("missing exact editing graph");
    const {graph,compiled}=state.snapshot;
    const targets=compiled.graphUnassignedReferenceTargets;
    expect(targets?.size).toBe(1);
    const [index,slots]=[...targets!][0]!;
    expect(slots).toHaveLength(2);
    const [first,second]=slots;
    const severity=(candidate:CompiledDslDocument)=>projectVscodeModuleDiagnostics({graph,compiled:candidate},true)
      .filter(row=>row.code==="unassigned-geometry-reference").map(row=>[row.location.range.from,row.severity]);
    expect(severity(compiled)).toEqual([[first!.range.from,"warning"],[second!.range.from,"warning"]]);
    const badSlots=(changed:typeof slots)=>({...compiled,graphUnassignedReferenceTargets:new Map([[index,changed]])});
    for(const firstChanged of [
      {...first!,label:"wrong"},
      {...first!,physicalSpan:{...first!.physicalSpan,sourceRevision:first!.physicalSpan.sourceRevision+1}},
      {...first!,range:{from:second!.range.from,to:second!.range.to}}
    ])expect(severity(badSlots([firstChanged,second!]))[0]).toEqual([first!.range.from,"error"]);
    expect(severity(badSlots([first!,first!,second!]))).toEqual([[first!.range.from,"error"],[second!.range.from,"warning"]]);
    expect(severity({...compiled,spans:{...compiled.spans,sourceMap:{...compiled.spans.sourceMap,sourceRevision:compiled.spans.sourceMap.sourceRevision+1}}})
      .some(row=>row[1]==="warning")).toBe(false);
    const wrong=compiled.diagnostics.map(d=>d.physicalSpan?.segments[0]?.from===first!.range.from?
      {...d,presentation:{key:"diagnostic.unassigned-geometry-reference",parameters:{parameter:"wrong"}}}:d);
    expect(severity({...compiled,diagnostics:wrong})).toEqual([[first!.range.from,"error"],[second!.range.from,"warning"]]);
    const conflictingLocation=compiled.diagnostics.map(d=>d.physicalSpan?.segments[0]?.from===first!.range.from?
      {...d,location:{source:sourceIdentityOf(graph.rootSource),range:{from:first!.range.from+1,to:first!.range.to}}}:d);
    expect(severity({...compiled,diagnostics:conflictingLocation})).toEqual([[first!.range.from+1,"error"],[second!.range.from,"warning"]]);
    expect(doc.getText()).toBe(src);
  });
});

it.each(["root", "module", "saved", "namespace", "multi", "cancel", "source-stale", "saved-stale"] as const)(
  "#3250 retains the authored anonymous transformation of unrelated draft Pick in %s", async mode => {
    const module = mode !== "root";
    const saved = mode === "saved" || mode === "saved-stale";
    const x = (n: number) => module ? `dx+${n}` : String(n);
    const source = ["nui 1", ...(saved ? ['import "./lib.nui" as lib'] : []),
      ...(module ? ["module Shape(dx:number) {"] : []), ...(mode === "namespace" ? ["namespace G {"] : []),
      `line Base=segment(start:(${x(0)},0),end:(${x(200)},0))`,
      `point Cut40=coordinate(x:${x(40)},y:0)`, `point Cut100=coordinate(x:${x(100)},y:0)`,
      "point Unrelated=offset(from:<?>,dx:1,dy:1)",
      "extract E(source:Base,parts:[lower:start..Cut40,upper:Cut40..Cut100,])",
      "move E.upper(from:(0,0),to:(0,10))", "path Dependent=from(source:E.upper)",
      ...(mode === "namespace" ? ["}"] : []), ...(module ? ["}","example {", "instance One=Shape(dx:0)",
        ...(mode === "multi" ? ["instance Two=Shape(dx:300)"] : []),
        ...(saved ? ["instance Other=lib::Mark()"] : []), "}"] : [])].join("\n");
    const offset = source.indexOf("<?>");
    await setupNative(source, offset, "<?>", async ({doc,proof,patches,rust,currentDraftAt,currentCompleted,
      runAndWaitForPickStart,emit,pickListenerCount,waitForPickRetirement,undo,redo,savedPath}) => {
      const before = await currentDraftAt(offset);
      const runtime = before.compiled.unassignedReferenceDraft?.compiled;
      if (!runtime||!isLastGoodDslDocument(runtime)) throw Error("No retained draft authority");
      const evaluate = async (current: LastGoodDslDocument) => {
        const result = evaluationPayloadToResult(await rust.evaluate(current.document.elements,
          buildEvaluationOptions({compiledDocument:current,evaluationLimitIndex:undefined})));
        expect(result.errors).toEqual([]);
        const rows = [...result.computedGeometry.values()].filter(row => row.name === "Dependent");
        expect(rows).toHaveLength(mode === "multi" ? 2 : 1);
        expect(rows).toMatchObject((mode === "multi" ? [0,300] : [0]).map(dx => ({
          start:{x:40+dx,y:10},end:{x:100+dx,y:10},length:60
        })));
      };
      await evaluate(runtime);
      const idle = pickListenerCount();
      const request = await runAndWaitForPickStart({requireGraphSnapshot:true});
      const started = request.graphSnapshot!.result;
      if (started.status !== "started") throw Error("Retained draft Pick did not start");
      const selected = started.candidateReferences.find(r => r.base === "Cut40" && !r.pointKey);
      expect(selected).toBeDefined();
      const retired=waitForPickRetirement(idle);
      await emit(started);
      if (mode === "source-stale") {
        doc.setSourceText(source+"\n// newer Source");doc.version++;emitDocumentChange(doc);
      }
      if (mode === "saved-stale") await writeFile(savedPath, library.replace("31,y:41", "32,y:41"));
      await emit(mode === "cancel" ? {...started,status:"canceled"} :
        {...started,status:"confirmed",resultKind:"geometry",references:[selected]});
      await retired;
      if (mode === "cancel" || mode === "source-stale" || mode === "saved-stale") {
        expect(patches).toEqual([]);
        expect(doc.getText()).toBe(mode === "source-stale" ? source+"\n// newer Source" : source);
        return;
      }
      const expected=source.slice(0,offset)+"Cut40"+source.slice(offset+3);
      expect(doc.getText()).toBe(expected);
      expect(patches).toEqual([{...proof,text:"Cut40"}]);
      await evaluate(await currentCompleted(expected));
      await undo();expect(doc.getText()).toBe(source);
      await redo();expect(doc.getText()).toBe(expected);
    },undefined,undefined,undefined,undefined,{nativeTransition:true});
  },60000
);

it.each(["root","root-after","withheld-after","example","module","saved","namespace","multi","numeric","ordinary","other-extract","cancel","source-stale","saved-stale"] as const)(
  "#3247 composes a private Extract right boundary with the exact retained draft in %s",async mode=>{
    const after=mode==="root-after"||mode==="withheld-after";
    const module=mode!=="root"&&!after&&mode!=="example",saved=mode==="saved"||mode==="saved-stale";
    const x=(n:number)=>module?`dx+${n}`:String(n);
    const marker=mode==="withheld-after"?"point Unrelated=offset(from:<?>,dx:MissingScalar,dy:1)":mode==="numeric"?"point Unrelated=coordinate(x:,y:0)":mode==="ordinary"?
      "point Unrelated=offset(from:,dx:1,dy:1)":mode==="other-extract"?
      "extract Unrelated(source:Base,parts:[whole:start..<?>])":"point Unrelated=offset(from:<?>,dx:1,dy:1)";
    const source=["nui 1",...(saved?['import "./lib.nui" as lib']:[]),...(module?["module Shape(dx:number) {"]:mode==="example"?["example {"]:[]),
      ...(mode==="namespace"?["namespace Outer {","namespace Inner {"]:[]),
      `line Base=segment(start:(${x(0)},0),end:(${x(200)},0))`,`point Cut40=coordinate(x:${x(40)},y:0)`,
      `point Cut100=coordinate(x:${x(100)},y:0)`,...(!after?[marker]:[]),
      "extract E(source:Base,parts:[lower:start..Cut40,upper:Cut40..,])",
      "move E.upper(from:(0,0),to:(0,10))","path Dependent=from(source:E.upper)",...(after?[marker]:[]),
      ...(mode==="namespace"?["}","}"]:[]),...(module?["}","example {","instance One=Shape(dx:0)",
        ...(mode==="multi"?["instance Two=Shape(dx:300)"]:[]),...(saved?["instance Other=lib::Mark()"]:[]),"}"]:mode==="example"?["}"]:[])].join("\n");
    const offset=source.indexOf("Cut40..,")+"Cut40..".length;
    await setupNative(source,offset,"",async({doc,proof,patches,rust,currentDraftAt,runAndWaitForPickStart,emit,
        pickListenerCount,waitForPickRetirement,undo,redo,savedPath})=>{
      const idle=pickListenerCount();
      const request=await runAndWaitForPickStart({requireGraphSnapshot:true});
      const started=request.graphSnapshot!.result;
      expect(started.status).toBe("started");
      expect(request.graphSnapshot!.terminalFrame).toMatchObject({recoveryKind:"temporary-extract",runtime:{evaluationOnly:true}});
      const selected=started.candidateReferences.find(r=>r.base==="Cut100"&&!r.pointKey);
      expect(selected).toBeDefined();
      expect(started.candidateReferences.some(r=>r.base.includes("Dependent")||r.base.includes("E.upper")||r.base.includes("E.lower"))).toBe(false);
      expect(doc.getText()).toBe(source);expect(patches).toEqual([]);
      const retired=waitForPickRetirement(idle);
      await emit(started);
      if(mode==="source-stale"){doc.setSourceText(source+"\n// newer Source");doc.version++;emitDocumentChange(doc);}
      if(mode==="saved-stale")await writeFile(savedPath,library.replace("31,y:41","32,y:41"));
      await emit(mode==="cancel"?{...started,status:"canceled"}:{...started,status:"confirmed",resultKind:"geometry",references:[selected]});
      await retired;
      if(mode==="cancel"||mode==="source-stale"||mode==="saved-stale"){
        expect(patches).toEqual([]);expect(doc.getText()).toBe(mode==="source-stale"?source+"\n// newer Source":source);return;
      }
      const expected=source.slice(0,offset)+"Cut100"+source.slice(offset);
      expect(doc.getText()).toBe(expected);expect(patches).toEqual([{...proof,text:"Cut100"}]);
      const residual=mode==="numeric"?expected.indexOf("x:,")+2:mode==="ordinary"?expected.indexOf("from:,")+5:expected.indexOf("<?>");
      const after=await currentDraftAt(residual);
      const execution=after.compiled.unassignedReferenceDraft?.compiled;
      if(!execution||!isLastGoodDslDocument(execution))throw Error("Missing retained execution after exact edit");
      if(mode==="withheld-after"){
        expect(after.compiled.diagnostics.some(d=>d.code==="numeric-binding-unresolved")).toBe(true);
        expect(after.compiled.unassignedReferenceDraft?.withheldSourceDiagnostics?.some(d=>d.code==="numeric-binding-unresolved")).toBe(true);
      }
      const event=evaluationPayloadToResult(await rust.evaluate(execution.document.elements,
        buildEvaluationOptions({compiledDocument:execution,evaluationLimitIndex:undefined})));
      expect(event.errors).toEqual([]);
      const rows=[...event.computedGeometry.values()].filter(row=>row.name==="Dependent");
      expect(rows).toMatchObject((mode==="multi"?[0,300]:[0]).map(dx=>({start:{x:40+dx,y:10},end:{x:100+dx,y:10},length:60})));
      await undo();expect(doc.getText()).toBe(source);
      await redo();expect(doc.getText()).toBe(expected);
    },undefined,undefined,undefined,undefined,{nativeTransition:true});
  },60000);

it("#3242 paints independently complete Module geometry in ordinary Canvas before Pick on the exact E1 fixture", async () => {
  const source = [
    "nui 1", "module Shape(dx: number) {",
    "  line Base = segment(start: (dx,0), end: (dx+200,0))",
    "  point Cut40 = coordinate(x: dx+40, y: 0)",
    "  point Cut100 = coordinate(x: dx+100, y: 0)",
    "  point OffLine = coordinate(x: dx+100, y: 20)", "",
    "  extract F(source: Base, parts: [whole: start..end])",
    "  path FromF = from(source: F.whole)", "",
    "  // Pick: caret immediately after Cut40.. in upper.",
    "  extract E(source: Base, parts: [lower: start..Cut40, upper: Cut40..,])",
    "  move E.upper(from: (0,0), to: (0,10))",
    "  path Dependent = from(source: E.upper)",
    "}", "example {", "  instance One = Shape(dx:0)", "  instance Two = Shape(dx:300)", "}"
  ].join("\n") + "\n";
  const from = source.indexOf("Cut40..,") + "Cut40..".length;
  const previousApi = vscodeWebviewApi();
  const width = trackMock(vi.spyOn(HTMLElement.prototype, "clientWidth", "get")).mockReturnValue(500);
  const height = trackMock(vi.spyOn(HTMLElement.prototype, "clientHeight", "get")).mockReturnValue(400);
  const rect = trackMock(vi.spyOn(HTMLElement.prototype, "getBoundingClientRect")).mockReturnValue({
    x: 0, y: 0, top: 0, left: 0, width: 500, height: 400, right: 500, bottom: 400, toJSON: () => ({})
  } as DOMRect);
  const draw = { lineTo: vi.fn(), moveTo: vi.fn(), arc: vi.fn(), stroke: vi.fn() };
  const ctx = trackMock(vi.spyOn(HTMLCanvasElement.prototype, "getContext")).mockReturnValue(new Proxy(draw, {
    get: (target, key) => key === "measureText" ? (value: string) => ({ width: value.length * 6 }) :
      Reflect.get(target, key) ?? (() => undefined),
    set: () => true
  }) as unknown as CanvasRenderingContext2D);
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubEnv("VITE_EVALUATION_ENGINE", "rust");
  await setupNative(source, from, "", async rig => {
    const panel = rig.panel;
    const receive = messageHandlerFor(panel);
    const sent: VscodeToExtensionMessage[] = [];
    const received: ExtensionToVscodeMessage[] = [];
    const tasks = new Set<Promise<unknown>>();
    const errors: unknown[] = [];
    const track = (job: Promise<unknown>) => {
      const task = job.catch(error => { errors.push(error); });
      tasks.add(task);
      void task.then(() => tasks.delete(task));
    };
    panel.webview.postMessage.mockImplementation((message: ExtensionToVscodeMessage) => {
      received.push(message);
      const data = JSON.parse(JSON.stringify(message));
      track(Promise.resolve().then(() => act(() => window.dispatchEvent(new MessageEvent("message", { data })))));
      return Promise.resolve(true);
    });
    const api: VscodeWebviewApi = { postMessage: message => {
      sent.push(message);
      track(Promise.resolve().then(async () => {
        await receive(JSON.parse(JSON.stringify(message)));
        await rig.emit(message);
      }));
    } };
    useCadDocumentStore.setState(initialCadDocumentState());
    useCadUiStore.setState(initialCadUiState());
    setVscodeWebviewApi(api);
    const { VSCodeApp } = await vi.importActual<typeof import("../../src/vscode/VSCodeApp")>(
      "../../src/vscode/VSCodeApp.tsx?3242-normal-extract-draft"
    );
    const mounted = render(createElement(VSCodeApp, { api }));
    try {
      await vi.waitFor(() => expect(received.findLast(m => m.type === "multiDocumentGraphPublication")).toMatchObject({
        status: "current", graph: { rootSource: { normalizedSource: source }, valid: true },
        canvasRuntime: { partialEvaluation: true, unassignedReferenceDraft: true, evaluationOnly: true }
      }), { timeout: 10000 });
      const evaluation = await vi.waitFor(() => {
        const reply = received.findLast(m => m.type === "rustEvaluationResponse" &&
          evaluationPayloadToResult(m.payload as EvaluationPayload).computedGeometry.size > 0);
        if (reply?.type !== "rustEvaluationResponse") throw Error("Missing actual ordinary Canvas Rust response");
        return evaluationPayloadToResult(reply.payload as EvaluationPayload);
      }, { timeout: 10000 });
      expect(evaluation.errors).toEqual([]);
      const expected = ["Base", "Cut40", "Cut100", "OffLine", "whole", "FromF", "lower"];
      for (const name of expected) expect([...evaluation.computedGeometry.values()].filter(g => g.name === name)).toHaveLength(2);
      expect([...evaluation.computedGeometry.values()].some(g => g.name === "upper" || g.name === "Dependent")).toBe(false);
      const viewport = { zoom: 0.8, panX: -200, panY: 0 };
      for (const spy of Object.values(draw)) spy.mockClear();
      await act(async () => {
        useCadUiStore.getState().setCanvasViewport(viewport);
        useCadUiStore.getState().setShowCanvasPoints(true);
      });
      const at = (x: number, y: number) => worldToScreen({ x, y }, { width: 500, height: 400 }, viewport);
      for (const x of [0, 40, 100, 200, 300, 340, 400, 500]) {
        expect(at(x,0).x).toBeGreaterThan(0);
        expect(at(x,0).x).toBeLessThan(500);
      }
      await vi.waitFor(() => {
        for (const [x, y] of [[40, 0], [100, 0], [100, 20], [340, 0], [400, 0], [400, 20]]) {
          const point = at(x!, y!);
          // Normal Canvas point glyph, not the larger Pick candidate glyph.
          expect(draw.arc).toHaveBeenCalledWith(point.x, point.y, 4, 0, Math.PI * 2);
        }
        for (const x of [0, 300]) {
          expect(draw.moveTo).toHaveBeenCalledWith(at(x, 0).x, at(x, 0).y);
          for (const end of [x + 40, x + 200]) expect(draw.lineTo).toHaveBeenCalledWith(at(end, 0).x, at(end, 0).y);
        }
      });
      expect(sent.some(m => m.type === "referencePickResult")).toBe(false);
      expect(rig.doc.getText()).toBe(source);
      expect(rig.patches).toEqual([]);
      const canvas = mounted.container.querySelector<HTMLDivElement>("[data-canvas-viewport='true']")!;
      expect(canvas).toBeTruthy();
      Object.assign(canvas, { setPointerCapture: vi.fn(), hasPointerCapture: () => false, releasePointerCapture: vi.fn() });
      const idle = rig.pickListenerCount();
      await rig.acknowledge();
      await act(async () => {
        const start = await rig.runAndWaitForPickStart({ requireGraphSnapshot: true });
        expect(start).toMatchObject({ graphSnapshot: { terminalFrame: { recoveryKind: "temporary-extract" } } });
        if (!start.graphSnapshot) throw Error("Missing exact private Pick recovery");
        expect(start.graphSnapshot.result.candidateReferences.some(r => r.base.startsWith("E::") || r.base === "Dependent")).toBe(false);
      });
      const point = await vi.waitFor(() => {
        const overlay = mounted.container.querySelector("[data-reference-pick-visuals]");
        expect(overlay).toBeTruthy();
        const [w,h] = overlay!.getAttribute("viewBox")!.split(" ").slice(2).map(Number);
        const screen = worldToScreen({ x:100, y:0 }, { width:w!,height:h! }, useCadUiStore.getState().canvasViewport);
        expect([...overlay!.querySelectorAll("circle")].some(circle=>
          Math.abs(Number(circle.getAttribute("cx"))-screen.x)<1e-6&&Math.abs(Number(circle.getAttribute("cy"))-screen.y)<1e-6)).toBe(true);
        return screen;
      });
      canvas.focus();
      await act(async () => {
        fireEvent.pointerMove(canvas,{clientX:point.x,clientY:point.y,pointerId:3242});
        fireEvent.pointerDown(canvas,{button:0,buttons:1,clientX:point.x,clientY:point.y,pointerId:3242});
        fireEvent.pointerUp(canvas,{button:0,buttons:0,clientX:point.x,clientY:point.y,pointerId:3242});
      });
      const choice = [...mounted.container.querySelectorAll<HTMLButtonElement>(".reference-pick-candidate-menu button")].find(button=>button.textContent?.trim()==="Cut100");
      if(choice)await act(async()=>{fireEvent.click(choice);});
      const retired = rig.waitForPickRetirement(idle);
      await act(async()=>{fireEvent.keyDown(canvas,{key:"Enter"});});
      await retired;
      expect(rig.patches).toEqual([{from,to:from,text:"Cut100"}]);
      const complete = source.slice(0,from)+"Cut100"+source.slice(from);
      expect(rig.doc.getText()).toBe(complete);
      const completed=await rig.currentCompleted(complete);
      const result=evaluationPayloadToResult(await rig.rust.evaluate(completed.document.elements,
        buildEvaluationOptions({compiledDocument:completed,evaluationLimitIndex:undefined})));
      expect(result.errors).toEqual([]);
      for (const name of ["upper","Dependent"]) expect([...result.computedGeometry.values()].filter(g=>g.name===name)).toHaveLength(2);
      await vi.waitFor(()=>expect(mounted.container.querySelector("[data-reference-pick-visuals]")).toBeNull());
      await act(async()=>{await Promise.all([...tasks]);});
      for (const spy of Object.values(draw)) spy.mockClear();
      await act(async()=>{useCadUiStore.getState().setCanvasViewport(viewport);});
      await vi.waitFor(()=>{
        for(const x of [100,400]) expect(draw.lineTo).toHaveBeenCalledWith(at(x,10).x,at(x,10).y);
      });
      expect(errors).toEqual([]);
    } finally {
      mounted.unmount();
      await act(async () => { await Promise.all([...tasks]); });
      setVscodeWebviewApi(previousApi);
      width.mockRestore(); height.mockRestore(); rect.mockRestore(); ctx.mockRestore();
    }
  }, undefined, undefined, undefined, undefined, { nativeTransition: true });
}, 30000);

it("#3242 ordinary Extract draft publication never substitutes for an unavailable private edit proof", async () => {
  const source = [
    "nui 1", "module Shape() {",
    "line Base=segment(start:(0,0),end:(200,0))",
    "point Cut40=coordinate(x:40,y:0)", "point Cut100=coordinate(x:100,y:0)",
    "extract E(source:Base,parts:[lower:start..Cut40,upper:Cut40..,])",
    "move E.upper(from:(0,0),to:(0,10))", "}", "example {", "instance One=Shape()", "}"
  ].join("\n");
  const from = source.indexOf("Cut40..,") + "Cut40..".length;
  await setupNative(source,from,"",async rig=>{
    const draft=await rig.currentDraftAt(from);
    expect(draft.compiled.unassignedReferenceDraft?.compiled.document?.elements.map(e=>e.name))
      .toEqual(["One","Base","Cut40","Cut100","lower"]);
    const idle=rig.pickListenerCount(), count=mocks.showErrorMessage.mock.calls.length;
    const privateRecovery=trackMock(vi.spyOn(rig.host,"privateRecoveryReferencePickGraphFor")).mockResolvedValue(null);
    await rig.run();
    await vi.waitFor(()=>expect(mocks.showErrorMessage.mock.calls.length).toBeGreaterThan(count));
    expect(privateRecovery).toHaveBeenCalledTimes(1);
    expect(rig.replies().some(m=>m.type==="referencePickStartRequest")).toBe(false);
    expect(rig.pickListenerCount()).toBe(idle);
    expect(rig.doc.getText()).toBe(source);
    expect(rig.patches).toEqual([]);
  },undefined,undefined,undefined,undefined,{nativeTransition:true});
},30000);
