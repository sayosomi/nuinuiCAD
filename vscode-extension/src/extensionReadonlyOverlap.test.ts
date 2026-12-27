import {
  copyTestReferenceRoles, documentFor, editorFor, emitDocumentChange, messageHandlerFor,
  mocks, openPanelFor, setup, trackMock, type TestPanel
} from "./extensionTestFixture";
import { act, fireEvent, render } from "@testing-library/react";
import { createElement } from "react";
import { realpathSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, inject, it, vi } from "vitest";
import { createOpenDocumentAnalysisRegistry } from "./openDocumentAnalysisRegistry";
import { createVscodeModuleMultiDocumentHost } from "./moduleMultiDocumentHost";
import { activate } from "./extension";
import type { ExtensionToVscodeMessage,VscodeToExtensionMessage,VscodeWebviewApi } from "../../src/vscode/protocol";
import { setVscodeWebviewApi,vscodeWebviewApi } from "../../src/vscode/vscodeWebviewApiContext";
import { createRustStdioParityClient } from "../../test/evaluationParitySupport";
import { evaluationPayloadToResult } from "../../src/geometry/evaluationPayload";
import { initialCadDocumentState,useCadDocumentStore } from "../../src/state/cadDocumentStore";
import { initialCadUiState,useCadUiStore } from "../../src/state/cadUiStore";
import { worldToScreen } from "../../src/components/canvasViewport";

const overlapScenarios = [false, true].flatMap(markers => [
  { markers, fixture: "saved", action: "once" },
  { markers, fixture: "saved", action: "repeat" },
  ...(!markers ? ["resource-first-once", "resource-first-repeat"].map(action=>({ markers, fixture:"saved", action })) : []),
  ...["repeat", "readonly", "cancel", "selection", "stale", "escape", "noop", "rejected"].map(action => ({ markers, fixture: "local", action })),
  ...(!markers ? ["viewport","during-selection","during-viewport","multi-selection"].map(action=>({ markers, fixture:"local",action })) : [])
]);
it.each(overlapScenarios)("#2912/#3227 registered overlap $fixture $action markers=$markers",async ({ markers, fixture, action: scenarioAction })=>{
  const resourceFirst=scenarioAction.startsWith("resource-first-");
  const action=resourceFirst?scenarioAction.slice("resource-first-".length):scenarioAction;
  const folder=await mkdtemp(join(realpathSync(tmpdir()),"nui-2912-overlap-"));
  const root=join(folder,"root.nui"),lib=join(folder,"lib.nui");
  const source=(fixture==="saved"
    ? ["nui 1",'import "./lib.nui" as lib',"point Base = coordinate(x: 10, y: 20)","instance S = lib::Sample(base: Base)"]
    : ["nui 1","module Head(base: point) {","  point PrintOrigin = from(source: base)","}","example {",
      "  point Base = coordinate(x: 0, y: 0)","  instance Back = Head(base: Base)","  point Guide = coordinate(x: 50, y: 0)","}"]).join("\n");
  const library=["nui 1","export module Sample(base:point) {","point PrintOrigin = from(source:base)","export {origin:PrintOrigin}","}"].join("\n");
  const origin=fixture==="saved"?{x:10,y:20}:{x:0,y:0};
  const expected=source.replace(`x: ${origin.x}, y: ${origin.y}`,`x: ${origin.x+10}, y: ${origin.y-4}`);
  const expected2=source.replace(`x: ${origin.x}, y: ${origin.y}`,`x: ${origin.x+20}, y: ${origin.y-8}`);
  const native=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
  const registry=createOpenDocumentAnalysisRegistry({stagedRootScalarReferenceRoles:true});
  const graph=createVscodeModuleMultiDocumentHost(registry,true),previousApi=vscodeWebviewApi();
  const width=trackMock(vi.spyOn(HTMLElement.prototype,"clientWidth","get")).mockReturnValue(500);
  const height=trackMock(vi.spyOn(HTMLElement.prototype,"clientHeight","get")).mockReturnValue(400);
  const bounds=trackMock(vi.spyOn(HTMLElement.prototype,"getBoundingClientRect")).mockReturnValue({x:0,y:0,width:500,height:400,
    top:0,left:0,right:500,bottom:400,toJSON:()=>({})} as DOMRect);
  const context=new Proxy({}, {get:(_target,key)=>key==="measureText"?(value:string)=>({width:value.length*6}):()=>undefined,
    set:()=>true}) as CanvasRenderingContext2D;
  const getContext=trackMock(vi.spyOn(HTMLCanvasElement.prototype,"getContext")).mockReturnValue(context);
  vi.stubGlobal("ResizeObserver",class {observe(){} disconnect(){}});
  vi.stubEnv("VITE_EVALUATION_ENGINE","rust");
  const pending=new Set<Promise<void>>(),errors:unknown[]=[];
  let mounted:ReturnType<typeof render>|undefined,panel:TestPanel|undefined;
  try{
    await writeFile(root,source);await writeFile(lib,library);
    const doc=documentFor(root,`file://${root}`,source),editor=editorFor(doc);
    doc.languageId="nui";
    mocks.evaluateRust=trackMock(vi.fn(native.evaluateInput));copyTestReferenceRoles.staged=true;
    setup(false,editor,[doc],undefined,()=>{registry.start();graph.start();},(ctx,focus)=>{
      ctx.subscriptions.push(registry);activate(ctx,focus,registry);
    });
    mocks.showTextDocument.mockResolvedValue(editor);
    editor.edit.mockImplementation(async(callback,options)=>{
      expect(options).toEqual({undoStopBefore:true,undoStopAfter:true});
      editor.editBuilder.replace.mockClear();callback(editor.editBuilder);
      const edits=editor.editBuilder.replace.mock.calls.map(([range,text])=>({from:doc.offsetAt(range.start),to:doc.offsetAt(range.end),text}));
      expect(edits.length).toBeGreaterThan(0);
      const changed=[...edits].sort((a,b)=>b.from-a.from).reduce((text,item)=>text.slice(0,item.from)+item.text+text.slice(item.to),doc.getText());
      doc.setSourceText(changed);doc.version++;doc.isDirty=true;emitDocumentChange(doc);
      return true;
    });
    panel=openPanelFor(editor);const handle=messageHandlerFor(panel);
    const toView:ExtensionToVscodeMessage[]=[],toHost:VscodeToExtensionMessage[]=[];
    let heldCommit:ExtensionToVscodeMessage|undefined,resourceDeliveredFirst=false,graphDeliveredFirst=false;
    panel.webview.postMessage.mockImplementation((message:ExtensionToVscodeMessage)=>{
      toView.push(message);
      const data=JSON.parse(JSON.stringify(message));
      const deliver=(item:ExtensionToVscodeMessage)=>queueMicrotask(()=>act(()=>window.dispatchEvent(new MessageEvent("message",{data:item}))));
      // Preserve the actual Host messages but explicitly cover a graph resource
      // refresh arriving before the Source edit publication for the same version.
      if(resourceFirst&&message.type==="commitText"&&message.documentVersion===2&&!(resourceDeliveredFirst&&graphDeliveredFirst)){
        heldCommit=data;
      }else{
        if(resourceFirst&&"documentVersion" in message&&message.documentVersion===2){
          if(message.type==="canvasImageResources"||message.type==="replaceTextDocument")resourceDeliveredFirst=true;
          if(message.type==="multiDocumentGraphPublication"&&message.status==="current")graphDeliveredFirst=true;
        }
        deliver(data);
        if(heldCommit&&resourceDeliveredFirst&&graphDeliveredFirst){deliver(heldCommit);heldCommit=undefined;}
      }
      return Promise.resolve(true);
    });
    const api:VscodeWebviewApi={postMessage:message=>{
      toHost.push(message);
      const request=handle(JSON.parse(JSON.stringify(message))).catch(error=>{errors.push(error);});
      pending.add(request);void request.then(()=>pending.delete(request));
    }};
    setVscodeWebviewApi(api);
    useCadDocumentStore.setState(initialCadDocumentState());useCadUiStore.setState(initialCadUiState());
    const {VSCodeApp}=await vi.importActual<typeof import("../../src/vscode/VSCodeApp")>("../../src/vscode/VSCodeApp.tsx?issue2912-native-overlap");
    mounted=render(createElement(VSCodeApp,{api}));
    const currentFrame=()=>expect(toHost.findLast(message=>message.type==="canvasFrameDrawn")).toMatchObject({documentVersion:doc.version});
    await vi.waitFor(currentFrame,{timeout:5000});
    const viewport=mounted.container.querySelector<HTMLDivElement>(".canvas-viewport")!;
    Object.assign(viewport,{setPointerCapture:trackMock(vi.fn()),releasePointerCapture:trackMock(vi.fn()),hasPointerCapture:()=>false});
    if(markers)act(()=>useCadUiStore.getState().setShowCanvasDraggableTargets(true));
    const p=worldToScreen(origin,{width:500,height:400},useCadUiStore.getState().canvasViewport);
    const rows=()=>[...viewport.querySelectorAll<HTMLButtonElement>('.canvas-overlap-candidate-menu [role="option"]')];
    fireEvent.pointerDown(viewport,{button:0,buttons:1,clientX:p.x,clientY:p.y,pointerId:1});
    expect(rows()).toHaveLength(0);expect(editor.edit).not.toHaveBeenCalled();
    fireEvent.pointerUp(viewport,{button:0,buttons:0,clientX:p.x,clientY:p.y,pointerId:1});
    expect(rows().map(row=>row.querySelector("strong")?.textContent)).toEqual(["PrintOrigin","Base"]);
    if(action==="cancel"){
      fireEvent.keyDown(viewport,{key:"Escape"});expect(rows()).toHaveLength(0);
      expect(editor.edit).not.toHaveBeenCalled();expect(doc.getText()).toBe(source);return;
    }
    fireEvent.click(rows()[action==="readonly"?0:1]!);
    expect(editor.edit).not.toHaveBeenCalled();
    if(action==="rejected")editor.edit.mockResolvedValueOnce(false);
    fireEvent.pointerDown(viewport,{button:0,buttons:1,clientX:p.x,clientY:p.y,pointerId:2});
    fireEvent.pointerMove(viewport,{buttons:1,clientX:p.x+10,clientY:p.y+4,pointerId:2});
    if(action==="during-selection"){
      const elements=useCadDocumentStore.getState().elements;
      const guide=elements.find(element=>element.name==="Guide");
      expect(guide).toBeDefined();
      act(()=>useCadUiStore.getState().setSelectedElementIds([guide!.id],guide!.id));
      expect(useCadUiStore.getState().selectedElementId).toBe(guide!.id);
    }else if(action==="during-viewport"){
      const previous=useCadUiStore.getState().canvasViewport;
      act(()=>useCadUiStore.getState().setCanvasViewport({...previous,panX:previous.panX+20}));
    }
    fireEvent.pointerUp(viewport,{button:0,buttons:0,clientX:p.x+10,clientY:p.y+4,pointerId:2});
    if(action.startsWith("during-")){
      await act(async()=>{await Promise.all([...pending]);});
      expect(editor.edit).not.toHaveBeenCalled();expect(doc.getText()).toBe(source);
      expect(toHost.filter(message=>message.type==="canvasCommit")).toHaveLength(0);return;
    }
    if(action==="readonly"){
      await act(async()=>{await Promise.all([...pending]);});
      expect(editor.edit).not.toHaveBeenCalled();expect(doc.getText()).toBe(source);return;
    }
    if(action==="rejected"){
      await vi.waitFor(()=>expect(editor.edit).toHaveBeenCalledTimes(1),{timeout:5000});
      await act(async()=>{await Promise.all([...pending]);});
      await vi.waitFor(currentFrame,{timeout:5000});
      expect(doc.getText()).toBe(source);
      fireEvent.pointerDown(viewport,{button:0,buttons:1,clientX:p.x,clientY:p.y,pointerId:3});
      fireEvent.pointerMove(viewport,{buttons:1,clientX:p.x+10,clientY:p.y+4,pointerId:3});
      fireEvent.pointerUp(viewport,{button:0,buttons:0,clientX:p.x+10,clientY:p.y+4,pointerId:3});
      await act(async()=>{await Promise.all([...pending]);});
      expect(editor.edit).toHaveBeenCalledTimes(1);expect(doc.getText()).toBe(source);return;
    }
    await vi.waitFor(()=>expect(doc.getText()).toBe(expected),{timeout:5000});
    expect(editor.edit).toHaveBeenCalledTimes(1);
    expect(toHost.filter(message=>message.type==="canvasCommit")).toHaveLength(1);
    await vi.waitFor(currentFrame,{timeout:5000});
    if(resourceFirst)expect([resourceDeliveredFirst,graphDeliveredFirst],"resource and current graph publications must both precede Source delivery").toEqual([true,true]);
    const response=toView.findLast(message=>message.type==="rustEvaluationResponse");
    if(response?.type!=="rustEvaluationResponse")throw Error("Expected actual Rust frame");
    const evaluation=evaluationPayloadToResult(response.payload as never);
    expect(evaluation.errors).toEqual([]);
    const pointsMatch=(result:typeof evaluation,x:number,y:number)=>{
      expect(result.errors).toEqual([]);
      for(const name of ["Base","PrintOrigin"])expect([...result.computedGeometry.values()].find(row=>row.name===name)).toMatchObject({x,y});
    };
    pointsMatch(evaluation,origin.x+10,origin.y-4);
    expect(await readFile(lib,"utf8")).toBe(library);
    await vi.waitFor(()=>expect(useCadUiStore.getState().selectedElementId).toBe(
      [...evaluation.computedGeometry.values()].find(row=>row.name==="Base")!.elementId),{timeout:5000});
    if(action==="selection"){
      const guide=worldToScreen({x:50,y:0},{width:500,height:400},useCadUiStore.getState().canvasViewport);
      fireEvent.pointerDown(viewport,{button:0,buttons:1,clientX:guide.x,clientY:guide.y,pointerId:3});
      fireEvent.pointerUp(viewport,{button:0,buttons:0,clientX:guide.x,clientY:guide.y,pointerId:3});
      expect(useCadUiStore.getState().selectedElementId).toBe([...evaluation.computedGeometry.values()].find(row=>row.name==="Guide")!.elementId);
    }else if(action==="multi-selection"){
      const base=[...evaluation.computedGeometry.values()].find(row=>row.name==="Base")!.elementId;
      const guide=[...evaluation.computedGeometry.values()].find(row=>row.name==="Guide")!.elementId;
      act(()=>useCadUiStore.getState().setSelectedElementIds([guide,base],base));
      expect(useCadUiStore.getState().selectedElementId).toBe(base);
      expect(useCadUiStore.getState().selectedElementIds).toEqual([guide,base]);
    }else if(action==="stale"){
      await act(async()=>{doc.setSourceText(expected+"\n// stale");doc.version++;emitDocumentChange(doc);await Promise.all([...pending]);});
      await vi.waitFor(currentFrame,{timeout:5000});
    }else if(action==="escape"){
      fireEvent.keyDown(viewport,{key:"Escape"});
    }else if(action==="viewport"){
      const previous=useCadUiStore.getState().canvasViewport;
      act(()=>useCadUiStore.getState().setCanvasViewport({...previous,panX:previous.panX+20}));
    }
    if(action!=="once"){
      const next=worldToScreen({x:origin.x+10,y:origin.y-4},{width:500,height:400},useCadUiStore.getState().canvasViewport);
      fireEvent.pointerDown(viewport,{button:0,buttons:1,clientX:next.x,clientY:next.y,pointerId:4});
      if(action!=="noop")fireEvent.pointerMove(viewport,{buttons:1,clientX:next.x+10,clientY:next.y+4,pointerId:4});
      fireEvent.pointerUp(viewport,{button:0,buttons:0,clientX:next.x+(action==="noop"?0:10),clientY:next.y+(action==="noop"?0:4),pointerId:4});
      await act(async()=>{await Promise.all([...pending]);});
      if(action==="repeat"){
        await vi.waitFor(()=>expect(doc.getText()).toBe(expected2),{timeout:5000});
        await vi.waitFor(currentFrame,{timeout:5000});
        expect(editor.edit).toHaveBeenCalledTimes(2);
        expect(toHost.filter(message=>message.type==="canvasCommit")).toHaveLength(2);
        const second=toView.findLast(message=>message.type==="rustEvaluationResponse");
        if(second?.type!=="rustEvaluationResponse")throw Error("Expected formal second frame");
        pointsMatch(evaluationPayloadToResult(second.payload as never),origin.x+20,origin.y-8);
        await act(async()=>{doc.setSourceText(expected);doc.version++;emitDocumentChange(doc,1);await Promise.all([...pending]);});
        await vi.waitFor(currentFrame,{timeout:5000});
        expect(doc.getText()).toBe(expected);
      }else{
        expect(editor.edit).toHaveBeenCalledTimes(1);
        expect(doc.getText()).toBe(action==="stale"?expected+"\n// stale":expected);
        expect(errors).toEqual([]);return;
      }
    }
    // Registered native Undo notification must restore the source and its drawn frame.
    await act(async()=>{doc.setSourceText(source);doc.version++;emitDocumentChange(doc,1);await Promise.all([...pending]);});
    await vi.waitFor(currentFrame,{timeout:5000});
    expect(doc.getText()).toBe(source);expect(errors).toEqual([]);
    expect(editor.edit).toHaveBeenCalledTimes(action==="repeat"?2:1);
  }finally{
    await act(async()=>{mounted?.unmount();await Promise.all([...pending]);});
    panel?.dispose();setVscodeWebviewApi(previousApi);getContext.mockRestore();width.mockRestore();height.mockRestore();bounds.mockRestore();
    await native.dispose();graph.dispose();registry.dispose();await rm(folder,{recursive:true,force:true});
  }
},60000);
