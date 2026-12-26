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
import { issue2923EdgeRoot, issue2923EdgeLibrary } from "../../test/fixtures/evaluation/issue2923EdgeContact";
import { worldToScreen } from "../../src/components/canvasViewport";

it("#2923 registered Canvas drag and equivalent Source edit preserve edge and mirror results",async()=>{
  const folder=await mkdtemp(join(realpathSync(tmpdir()),"nui-2923-edge-"));
  const root=join(folder,"root.nui"),lib=join(folder,"lib.nui");
  const source=issue2923EdgeRoot;
  const library=issue2923EdgeLibrary;
  const expected=source.replace("x: 10, y: 20","x: 20, y: 16");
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
    panel.webview.postMessage.mockImplementation((message:ExtensionToVscodeMessage)=>{
      toView.push(message);
      const data=JSON.parse(JSON.stringify(message));
      queueMicrotask(()=>act(()=>window.dispatchEvent(new MessageEvent("message",{data}))));
      return Promise.resolve(true);
    });
    const api:VscodeWebviewApi={postMessage:message=>{
      toHost.push(message);
      const request=handle(JSON.parse(JSON.stringify(message))).catch(error=>{errors.push(error);});
      pending.add(request);void request.then(()=>pending.delete(request));
    }};
    setVscodeWebviewApi(api);
    useCadDocumentStore.setState(initialCadDocumentState());useCadUiStore.setState(initialCadUiState());
    const {VSCodeApp}=await vi.importActual<typeof import("../../src/vscode/VSCodeApp")>("../../src/vscode/VSCodeApp.tsx?issue2923-native-edge");
    mounted=render(createElement(VSCodeApp,{api}));
    const currentFrame=()=>expect(toHost.findLast(message=>message.type==="canvasFrameDrawn")).toMatchObject({documentVersion:doc.version});
    await vi.waitFor(currentFrame,{timeout:5000});
    const viewport=mounted.container.querySelector<HTMLDivElement>(".canvas-viewport")!;
    Object.assign(viewport,{setPointerCapture:trackMock(vi.fn()),releasePointerCapture:trackMock(vi.fn()),hasPointerCapture:()=>false});
    act(()=>useCadUiStore.getState().setShowCanvasDraggableTargets(true));
    const snapshot=()=>{
      const response=toView.findLast(message=>message.type==="rustEvaluationResponse");
      if(response?.type!=="rustEvaluationResponse")throw Error("Expected actual Rust frame");
      const evaluation=evaluationPayloadToResult(response.payload as never);
      expect(evaluation.errors).toEqual([]);
      const values=[...evaluation.computedGeometry.values()];
      const point=(value:{x:number;y:number})=>[value.x,value.y];
      const shapes=values.filter(row=>["SideA","SideB"].includes(row.name));
      expect(shapes.map(row=>row.name)).toEqual(expect.arrayContaining(["SideA","SideB"]));
      const coords=shapes.map(row=>({name:row.name,kind:row.kind,...("start" in row&&"end" in row&&row.start&&row.end?{start:point(row.start),end:point(row.end)}:{}),...("length" in row?{length:row.length}:{})}));
      const mirrors=[...(evaluation.mirrorCopyPreviews?.values()??[])];
      expect(mirrors).toHaveLength(1);
      expect(mirrors[0]!.groups).toHaveLength(2);
      const mirrored=mirrors[0]!.groups.map(group=>group.segments.map(segment=>({kind:segment.kind,start:point(segment.start),end:point(segment.end)})));
      return {base:values.find(row=>row.name==="Base"),coords,mirrored,count:values.length};
    };
    const before=snapshot();
    expect(before.base).toMatchObject({x:10,y:20});
    for(const shape of before.coords.filter(row=>row.name==="SideA"||row.name==="SideB")){
      expect(shape.start?.[0]).toBeCloseTo(10,7);expect(shape.start?.[1]).toBeCloseTo(20,7);
    }
    const p=worldToScreen({x:10,y:20},{width:500,height:400},useCadUiStore.getState().canvasViewport);
    fireEvent.pointerDown(viewport,{button:0,buttons:1,clientX:p.x,clientY:p.y,pointerId:2});
    fireEvent.pointerMove(viewport,{buttons:1,clientX:p.x+10,clientY:p.y+4,pointerId:2});
    fireEvent.pointerUp(viewport,{button:0,buttons:0,clientX:p.x+10,clientY:p.y+4,pointerId:2});
    await vi.waitFor(()=>expect(doc.getText()).toBe(expected),{timeout:8000});
    expect(editor.edit).toHaveBeenCalledTimes(1);
    expect(toHost.filter(message=>message.type==="canvasCommit")).toHaveLength(1);
    await vi.waitFor(currentFrame,{timeout:8000});
    const dragged=snapshot();
    expect(dragged.base).toMatchObject({x:20,y:16});
    expect(dragged.count).toBe(before.count);
    for(const [groupIndex,group] of dragged.mirrored.entries())for(const [segmentIndex,segment] of group.entries()){
      const original=before.mirrored[groupIndex]![segmentIndex]!;
      for(const key of ["start","end"] as const){expect(segment[key][0]!-original[key][0]!).toBeCloseTo(10,7);expect(segment[key][1]!-original[key][1]!).toBeCloseTo(-4,7);}
    }
    for(const shape of dragged.coords.filter(row=>row.name==="SideA"||row.name==="SideB")){
      expect(shape.start?.[0]).toBeCloseTo(20,7);expect(shape.start?.[1]).toBeCloseTo(16,7);
    }
    expect(await readFile(lib,"utf8")).toBe(library);
    // Native Undo restores both the exact authored bytes and their evaluated frame.
    await act(async()=>{doc.setSourceText(source);doc.version++;emitDocumentChange(doc,1);await Promise.all([...pending]);});
    await vi.waitFor(currentFrame,{timeout:8000});
    expect(doc.getText()).toBe(source);expect(snapshot().coords).toEqual(before.coords);expect(snapshot().mirrored).toEqual(before.mirrored);
    // The user can manually enter the same final coordinates; that independent
    // Source edit must evaluate identically without a second Canvas edit.
    await act(async()=>{doc.setSourceText(expected);doc.version++;emitDocumentChange(doc);await Promise.all([...pending]);});
    await vi.waitFor(currentFrame,{timeout:8000});
    const manuallyEdited=snapshot();
    expect(manuallyEdited.coords).toEqual(dragged.coords);expect(manuallyEdited.mirrored).toEqual(dragged.mirrored);
    expect(manuallyEdited.count).toBe(dragged.count);
    expect(errors).toEqual([]);
    expect(editor.edit).toHaveBeenCalledTimes(1);
  }finally{
    await act(async()=>{mounted?.unmount();await Promise.all([...pending]);});
    panel?.dispose();setVscodeWebviewApi(previousApi);getContext.mockRestore();width.mockRestore();height.mockRestore();bounds.mockRestore();
    await native.dispose();graph.dispose();registry.dispose();await rm(folder,{recursive:true,force:true});
  }
},60000);
