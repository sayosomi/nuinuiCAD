import {
  commandHandlerFor, copyTestReferenceRoles, documentFor, editorFor, emitDocumentChange, emitPanelViewState, emitTabsChange, emitActiveEditorChange, messageHandlerFor,
  mockTabGroup, mocks, openPanelFor, rawMessageHandlerFor, setup, trackMock, type TestPanel
} from "./extensionTestFixture";
import * as vscode from "vscode";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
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

const completeCases=(["local","local-import","external"] as const).flatMap(author=>
  [false,true].flatMap(nested=>(["point","line"] as const).flatMap(kind=>
    [false,true].map(other=>({author,nested,kind,other,draft:false,localTarget:false,escape:false,interpose:"none" as const})))));
const draftCases=(["ordinary-point","ordinary-line","local-public-point","saved-public-point"] as const).flatMap(target=>
  [false,true].map(escape=>({author:target==="saved-public-point"?"external" as const:"local-import" as const,
    nested:true,kind:target==="ordinary-line"?"line" as const:"point" as const,other:false,draft:true,localTarget:target.startsWith("ordinary"),escape,interpose:"none" as const})));
const noDependencyDraftCases=draftCases.filter(row=>row.author==="local-import").map(row=>({...row,author:"local" as const}));
const invalidationCases=(["source","saved","focus","selection","restart","cancel","active"] as const).flatMap(interpose=>[false,true].map(localTarget=>({
  author:localTarget?"local-import" as const:"external" as const,
  nested:true,kind:"point" as const,other:false,draft:true,localTarget,escape:false,interpose
})));
const lateSelectionCases=(["local-import","external"] as const).map(author=>({
  author,nested:true,kind:"point" as const,other:false,draft:false,localTarget:false,escape:false,interpose:"late-selection" as const
}));
it.each([...completeCases,...draftCases,...noDependencyDraftCases,...invalidationCases,...lateSelectionCases])("#2701 copy scope $author nested=$nested $kind other=$other draft=$draft local=$localTarget escape=$escape interpose=$interpose",
async({author,nested,kind,other,draft,localTarget,escape,interpose})=>{
  const folder=await mkdtemp(join(realpathSync(tmpdir()),"nui-2701-public-"));
  const root=join(folder,"root.nui"),lib=join(folder,"lib.nui");
  const module=[
    "module Face(y:number) {",
    "  point Tip=coordinate(x:-14,y:y)",
    "  line Rail=segment(start:(0,y),end:(10,y))",
    "  export { P:Tip, Out:Rail }",
    "}"
  ];
  const library=author==="external"?["nui 1",...module.map((row,index)=>index===0?"export "+row:row)].join("\n"):"nui 1\nexport module Dummy() {\n point P=coordinate(x:100,y:100)\n export {P}\n}";
  const callable=author==="external"?"lib::Face":"Face";
  const receivers=nested?["One::Demo","Two::Demo"]:["Demo","Other"];
  const source=["nui 1",...(author==="local"?[]:['import "./lib.nui" as lib']),
    ...(author==="external"?[]:module),"example {",
    ...(interpose==="late-selection"&&author==="local-import"?["instance IO=lib::Dummy()"]:[]),
    ...(nested?["namespace One {",`instance Demo=${callable}(y:0)`,"}","namespace Two {",`instance Demo=${callable}(y:20)`,"}"]:
      [`instance Demo=${callable}(y:0)`,`instance Other=${callable}(y:20)`]),
    `point CheckP=offset(from:${receivers[0]}.P,dx:60,dy:1)`,
    `point CheckL=offset(from:${receivers[1]}.Out#start,dx:60,dy:1)`,
    ...(draft?["namespace Work {","point A=coordinate(x:-30,y:-20)",
      "line L=segment(start:(0,-10),end:(10,-10))",
      "transformCopy Copy(startPoint:A,endPoint:A,parts:[Top:<?>])","point Dependent=offset(from:Copy.Top#start,dx:0,dy:0)","}"]:[]),
    "}"].join("\n");
  const expected=localTarget?"Work::"+(kind==="point"?"A":"L"):receivers[other?1:0]+(kind==="point"?".P":".Out");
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
    panel=openPanelFor(editor);
    const primary=rawMessageHandlerFor(panel);
    const handle=async(message:unknown)=>{
      const latest=rawMessageHandlerFor(panel!);
      if(latest===primary)return messageHandlerFor(panel!)(message);
      await primary(message);await latest(message);
    };
    const canvasInput=new mocks.TabInputWebview("nuinuiCAD.canvas");
    const canvasTab={input:canvasInput},sourceTab={input:new mocks.TabInputText(doc.uri)};
    const canvasGroup={...mockTabGroup(1,true),tabs:[canvasTab],activeTab:canvasTab};
    const sourceGroup={...mockTabGroup(3,true),tabs:[sourceTab],activeTab:sourceTab};
    const focusCanvas=()=>{
      mocks.tabGroupsForDefinition=[canvasGroup,sourceGroup];mocks.historyActiveGroupOverride=canvasGroup;
      mocks.activeTabInput=canvasInput;panel!.active=true;emitTabsChange();emitPanelViewState(panel!);
    };
    const focusSource=()=>{
      mocks.tabGroupsForDefinition=[canvasGroup,sourceGroup];mocks.historyActiveGroupOverride=sourceGroup;
      mocks.activeTabInput=sourceTab.input;mocks.activeTextEditor=editor;panel!.active=false;
      emitTabsChange();emitPanelViewState(panel!);emitActiveEditorChange(editor);return editor;
    };
    mocks.showTextDocument.mockImplementation(async()=>focusSource());
    const toView:ExtensionToVscodeMessage[]=[],toHost:VscodeToExtensionMessage[]=[];
    let heldConfirmation:Extract<ExtensionToVscodeMessage,{type:"canvasReferenceCopyConfirm"}>|undefined;
    const postToView=(message:ExtensionToVscodeMessage)=>{
      const data=JSON.parse(JSON.stringify(message));
      queueMicrotask(()=>act(()=>window.dispatchEvent(new MessageEvent("message",{data}))));
    };
    panel.webview.postMessage.mockImplementation((message:ExtensionToVscodeMessage)=>{
      toView.push(message);
      if(interpose!=="none"&&interpose!=="cancel"&&message.type==="canvasReferenceCopyConfirm"){
        heldConfirmation=message;return Promise.resolve(true);
      }
      postToView(message);
      return Promise.resolve(true);
    });
    const delayedCopyPublications:Extract<VscodeToExtensionMessage,{type:"canvasReferenceCopyProof"}>[]=[];
    const api:VscodeWebviewApi={postMessage:message=>{
      toHost.push(message);
      if(interpose==="late-selection"&&message.type==="canvasReferenceCopyProof"){
        delayedCopyPublications.push(message);return;
      }
      const request=handle(JSON.parse(JSON.stringify(message))).catch(error=>{errors.push(error);});
      pending.add(request);void request.then(()=>pending.delete(request));
    }};
    setVscodeWebviewApi(api);
    useCadDocumentStore.setState(initialCadDocumentState());useCadUiStore.setState(initialCadUiState());
    const {VSCodeApp}=await vi.importActual<typeof import("../../src/vscode/VSCodeApp")>("../../src/vscode/VSCodeApp.tsx?issue2701-native-public");
    mounted=render(createElement(VSCodeApp,{api}));
    const currentFrame=()=>expect(toHost.findLast(message=>message.type==="canvasFrameDrawn")).toMatchObject({documentVersion:doc.version});
    if(draft)await vi.waitFor(()=>{
      const response=toView.findLast(m=>m.type==="rustEvaluationResponse");
      if(response?.type!=="rustEvaluationResponse")throw Error("No real draft Rust frame: "+JSON.stringify(toView.map(m=>m.type)));
      const evalResult=evaluationPayloadToResult(response.payload as never);
      expect([...evalResult.computedGeometry.values()].some(g=>g.name==="Tip")).toBe(true);
    },{timeout:5000});
    else await vi.waitFor(currentFrame,{timeout:5000});
    const viewport=mounted.container.querySelector<HTMLDivElement>(".canvas-viewport")!;
    Object.assign(viewport,{setPointerCapture:trackMock(vi.fn()),releasePointerCapture:trackMock(vi.fn()),hasPointerCapture:()=>false});
    const response=toView.findLast(message=>message.type==="rustEvaluationResponse");
    if(response?.type!=="rustEvaluationResponse")throw Error("Expected actual Rust frame");
    const evaluation=evaluationPayloadToResult(response.payload as never);
    expect(evaluation.errors).toEqual([]);
    expect([...evaluation.computedGeometry.values()].find(row=>row.name==="CheckP")).toMatchObject({kind:"point",x:46,y:1});
    expect([...evaluation.computedGeometry.values()].find(row=>row.name==="CheckL")).toMatchObject({kind:"point",x:60,y:21});
    const y=localTarget?(kind==="point"?-20:-10):other?20:0,x=kind==="point"?(localTarget?-30:-14):5;
    const target=[...evaluation.computedGeometry.values()].find(row=>kind==="point"
      ?row.kind==="point"&&row.name===(localTarget?"A":"Tip")&&row.y===y
      :row.kind==="line"&&row.name===(localTarget?"L":"Rail")&&row.start.y===y);
    expect(target).toBeDefined();
    const runPickAndEscape=async(checkActive=false)=>{
      const from=source.indexOf("<?>"),to=from+3;
      const startedBefore=toHost.filter(message=>message.type==="referencePickResult"&&message.status==="started").length;
      const canceledBefore=toHost.filter(message=>message.type==="referencePickResult"&&message.status==="canceled").length;
      const revealsBefore=panel!.reveal.mock.calls.length;
      const start=doc.positionAt(from),end=doc.positionAt(to);
      Object.assign(editor.selection,{anchor:start,active:end,start,end,isEmpty:false});
      editor.selections=[editor.selection];mocks.activeTextEditor=editor;mocks.activeTabInput=new mocks.TabInputText(doc.uri);
      focusSource();
      await act(async()=>{await commandHandlerFor("nuinuiCAD.pickReferenceFromCanvas")!();});
      await vi.waitFor(()=>expect(toHost.filter(message=>message.type==="referencePickResult"&&message.status==="started")).toHaveLength(startedBefore+1),{timeout:5000});
      // The Webview's receipt is asynchronous. Wait for the Host to admit
      // the current Pick before checking its later cancellation.
      await vi.waitFor(()=>expect(panel!.reveal.mock.calls.slice(revealsBefore)).toContainEqual([vscode.ViewColumn.Beside,false]),{timeout:5000});
      const focusRestorations=mocks.showTextDocument.mock.calls.length;
      focusCanvas();
      if(checkActive){
        await act(async()=>{viewport.focus();await commandHandlerFor("nuinuiCAD.copyCanvasReference")!();await Promise.all([...pending]);});
        expect(mocks.writeReferenceClipboard).not.toHaveBeenCalled();
        expect(screen.queryByRole("tree",{name:"Copy Reference"})).toBeNull();
        expect(mocks.showErrorMessage).toHaveBeenCalledWith("nuinuiCAD: Close the active Pick before copying a Canvas reference.");
      }
      await act(async()=>{viewport.focus();fireEvent.keyDown(viewport,{key:"Escape",code:"Escape"});await Promise.all([...pending]);});
      await vi.waitFor(()=>expect(toHost.filter(message=>message.type==="referencePickResult"&&message.status==="canceled")).toHaveLength(canceledBefore+1),{timeout:5000});
      await vi.waitFor(()=>expect(mocks.showTextDocument.mock.calls.length).toBeGreaterThan(focusRestorations),{timeout:5000});
      await act(async()=>{await Promise.all([...pending]);});
      expect(doc.getText()).toBe(source);
    };
    if(interpose==="active"){
      await runPickAndEscape(true);
      expect(mocks.writeReferenceClipboard).not.toHaveBeenCalled();
      expect(editor.edit).not.toHaveBeenCalled();
      return;
    }
    if(draft&&escape)await runPickAndEscape();
    await vi.waitFor(()=>expect(useCadUiStore.getState().canvasSelectionEligibleElementIds?.has(target!.elementId)).toBe(true));
    const p=worldToScreen({x,y},{width:500,height:400},useCadUiStore.getState().canvasViewport);
    focusCanvas();
    viewport.focus();
    await act(async()=>{
      fireEvent.pointerDown(viewport,{button:0,buttons:1,clientX:p.x,clientY:p.y,pointerId:2});
      fireEvent.pointerUp(viewport,{button:0,buttons:0,clientX:p.x,clientY:p.y,pointerId:2});
      await Promise.all([...pending]);
    });
    await vi.waitFor(()=>expect(useCadUiStore.getState().selectedElementId).toBe(target!.elementId));
    if(interpose==="late-selection"){
      // The first real proof can be delayed while Canvas selection advances.
      // The accepted frame is unchanged; the selection itself is not.
      const first=await vi.waitFor(()=>{
        const request=delayedCopyPublications.find(message=>message.identity?.runtimeElementId===target!.elementId);
        expect(request).toBeDefined();return request!;
      });
      const nextTarget=[...evaluation.computedGeometry.values()].find(row=>row.kind==="point"&&row.name==="Tip"&&row.y===20)!;
      const next=worldToScreen({x:-14,y:20},{width:500,height:400},useCadUiStore.getState().canvasViewport);
      await act(async()=>{
        fireEvent.pointerDown(viewport,{button:0,buttons:1,clientX:next.x,clientY:next.y,pointerId:4});
        fireEvent.pointerUp(viewport,{button:0,buttons:0,clientX:next.x,clientY:next.y,pointerId:4});
      });
      await vi.waitFor(()=>expect(useCadUiStore.getState().selectedElementId).toBe(nextTarget.elementId));
      const latest=await vi.waitFor(()=>{
        const request=delayedCopyPublications.findLast(message=>message.identity?.runtimeElementId===nextTarget.elementId);
        expect(request).toBeDefined();return request!;
      });
      await act(async()=>{await handle(first);await Promise.all([...pending]);});
      expect(toView.findLast(message=>message.type==="canvasReferenceCopyProofResult"&&message.generation===first.generation))
        .toMatchObject({leaves:[]});
      expect(mocks.writeReferenceClipboard).not.toHaveBeenCalled();
      await act(async()=>{await handle(latest);await Promise.all([...pending]);});
      expect(toView.findLast(message=>message.type==="canvasReferenceCopyProofResult"&&message.generation===latest.generation))
        .toMatchObject({leaves:expect.arrayContaining([expect.objectContaining({sourceText:"Two::Demo.P",exampleTailScope:true})])});
      expect(doc.getText()).toBe(source);expect(editor.edit).not.toHaveBeenCalled();
      return;
    }
    const proof=await vi.waitFor(()=>{
      const request=toHost.findLast(message=>message.type==="canvasReferenceCopyProof"&&message.identity);
      if(request?.type!=="canvasReferenceCopyProof")throw Error("No actual native copy proof");
      const result=toView.findLast(message=>message.type==="canvasReferenceCopyProofResult"&&message.generation===request.generation);
      if(result?.type!=="canvasReferenceCopyProofResult")throw Error("No registered copy result "+JSON.stringify({request,host:toHost.slice(-12).map(m=>m.type),view:toView.slice(-12).map(m=>m.type),errors}));
      return result;
    });
    expect(proof.leaves).toEqual(expect.arrayContaining([expect.objectContaining({sourceText:expected,exampleTailScope:true})]));
    if(!draft&&author!=="external"&&(!nested||kind==="point")){
      expect(proof.leaves).toEqual(expect.arrayContaining([expect.objectContaining({sourceText:kind==="point"?"Tip":"Rail",moduleDefinitionScope:"Face"})]));
    }
    await act(async()=>{await commandHandlerFor("nuinuiCAD.copyCanvasReference")!();await Promise.all([...pending]);});
    const popup=await screen.findByRole("tree",{name:"Copy Reference"});
    expect(mocks.writeReferenceClipboard).not.toHaveBeenCalled();
    const group=within(popup).getByRole("group",{name:expected});
    if(interpose==="cancel") {
      await act(async()=>{fireEvent.keyDown(popup,{key:"Escape",code:"Escape"});await Promise.all([...pending]);});
      await vi.waitFor(()=>expect(toHost.some(message=>message.type==="canvasReferenceCopyCancel")).toBe(true));
      expect(mocks.writeReferenceClipboard).not.toHaveBeenCalled();
    }else{
      await act(async()=>{fireEvent.click(within(group).getByRole("treeitem",{name:/Body Use inside this Example/}));await Promise.all([...pending]);});
      if(interpose==="none"){
        await vi.waitFor(()=>expect(mocks.writeReferenceClipboard).toHaveBeenCalledExactlyOnceWith(expected));
        const receipt=toHost.findLast(message=>message.type==="canvasReferenceCopyConfirmed");
        expect(receipt).toBeDefined();
        await act(async()=>{await handle(receipt);});
        expect(mocks.writeReferenceClipboard).toHaveBeenCalledExactlyOnceWith(expected);
      }else{
        await vi.waitFor(()=>expect(heldConfirmation).toBeDefined());
        expect(mocks.writeReferenceClipboard).not.toHaveBeenCalled();
        if(interpose==="source"){
          await act(async()=>{doc.setSourceText(source+"\n// changed");doc.version++;doc.isDirty=true;emitDocumentChange(doc);});
        }else if(interpose==="saved"){
          await writeFile(lib, library+"\n// changed");
        }else if(interpose==="focus"){
          await act(async()=>{focusSource();});
        }else if(interpose==="selection"){
          const otherPoint=worldToScreen({x:46,y:1},{width:500,height:400},useCadUiStore.getState().canvasViewport);
          const click=()=>act(async()=>{
            fireEvent.pointerDown(viewport,{button:0,buttons:1,clientX:otherPoint.x,clientY:otherPoint.y,pointerId:3});
            fireEvent.pointerUp(viewport,{button:0,buttons:0,clientX:otherPoint.x,clientY:otherPoint.y,pointerId:3});
          });
          await click();if(useCadUiStore.getState().selectedElementId===target!.elementId)await click();
          await vi.waitFor(()=>expect(useCadUiStore.getState().selectedElementId).not.toBe(target!.elementId));
        }else if(interpose==="restart"){
          await runPickAndEscape();
          focusCanvas();
        }
        await act(async()=>{await Promise.all([...pending]);postToView(heldConfirmation!);await Promise.all([...pending]);});
        expect(mocks.writeReferenceClipboard).not.toHaveBeenCalled();
      }
    }
    expect(editor.edit).not.toHaveBeenCalled();
    expect(doc.getText()).toBe(source+(interpose==="source"?"\n// changed":""));
    expect(await readFile(lib,"utf8")).toBe(library+(interpose==="saved"?"\n// changed":""));
    expect(errors).toEqual([]);
  }finally{
    await act(async()=>{mounted?.unmount();await Promise.all([...pending]);});
    panel?.dispose();setVscodeWebviewApi(previousApi);getContext.mockRestore();width.mockRestore();height.mockRestore();bounds.mockRestore();
    await native.dispose();graph.dispose();registry.dispose();await rm(folder,{recursive:true,force:true});
  }
},60000);
