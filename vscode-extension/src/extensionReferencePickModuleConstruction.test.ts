import { confirmRawCanvasIncarnation, documentFor, editorFor, emitDocumentChange, emitTabsChange, mockTabGroup, mocks, rawMessageHandlerFor, trackMock } from "./extensionTestFixture";
import { sourceReferenceText } from "../../src/model/moduleSemanticCandidateBoundary";
import { buildEvaluationOptions } from "../../src/geometry/productionEvaluationContext";
import * as vscode from "vscode";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { describe, expect, inject, it, vi } from "vitest";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { type CompiledDslDocument } from "@nuinuicad/nui-language";
import { startVscodeReferencePickCanvasSession } from "../../src/vscode/referencePickCanvasSession";
import { evaluationPayloadToResult } from "../../src/geometry/evaluationPayload";
import { projectVscodeMultiDocumentCanvasRuntime } from "../../src/vscode/multiDocumentRuntimeTransport";
import type { EvaluationPayload } from "../../src/geometry/evaluationPayload";
import { setupNative } from "./extensionReferencePickNativeFixture";

describe("#2570 S2a registered transformCopy slot command (contract fixture)", () => {
  it.each(["complete", "cancel", "newest", "source stale", "dependency stale", "ordinary editable", "both fixed", "zero return", "zero initial", "negative initial", "angle depends on length", "hidden source", "hidden source stale", "two instance angles", "CRLF", "commit cancel", "commit stale"] as const)("#2827 registered isolated locked Bézier candidate %s", async mode => {
    const initialLength = mode === "zero initial" ? 0 : mode === "negative initial" ? -25 : 25;
    const source = ["nui 1", 'import "./lib.nui" as lib', "module Shape(X: number) {",
      "point Start = coordinate(x:X,y:0)", "point End = coordinate(x:X+100,y:0)", mode === "two instance angles" ? "const Theta: number = 15+X/18" : "const Theta: number = 15",
      mode === "angle depends on length" ? "curve Bend = bezier(start: Start, startLength: 25, startAngle: .startLength, end: End, endAngle: 0, endLength: .startLength)" :
      `curve Bend = bezier(start: Start, startAngle: ${mode === "ordinary editable" ? "30" : "Theta*2"}, startLength: ${mode === "both fixed" ? "25*1" : initialLength}, end: End, endAngle: 0, endLength: .startLength)`,
      "point Follow = onLine(from:Bend#start, ratio:0.5)", "line Connector = segment(start:Start,end:Follow)",
      'text Caption = label(text: "length=${Bend#length}", anchor: Start, size: 3)',
      "}", "example {", "instance A = Shape(X:0)", "instance B = Shape(X:180)", "instance C = lib::Mark()", "}"
    ].join(mode==="CRLF"?"\r\n":"\n");
    await setupNative(source,source.indexOf("startLength: ")+"startLength: ".length,String(initialLength),async({doc,editor,panel,host,replies,rust,patches,savedPath,undo, currentCompleted})=>{
      const { RustEvaluationProcess: NativeProcess } = await import("../../src/node/rustEvaluationProcess");
      const nativeProcess = new NativeProcess(inject("rustStdioParityBinaryPath" as never) as unknown as string, { localLabelPresentation:true });
      let resume!: () => void;
      const held = new Promise<void>(resolve => { resume = resolve; });
      let started = false, holdNext = false;
      mocks.evaluateRust = async input => {
        const payload = await nativeProcess.request(input) as EvaluationPayload;
        if (holdNext) { holdNext = false; started = true; await held; }
        return payload;
      };
      try {
        const nativeDoc = doc as unknown as vscode.TextDocument;
        const handler = rawMessageHandlerFor(panel);
        const incarnationId = await confirmRawCanvasIncarnation(panel,handler);
        const state = host.diagnosticsStateFor(nativeDoc);
        if (state.status !== "current" || state.owner !== "multi-document" || !state.snapshot.compiled || !isLastGoodDslDocument(state.snapshot.compiled)) throw Error("No current graph");
        const {graph,compiled,graphRevision} = state.snapshot;
        const projection = projectVscodeMultiDocumentCanvasRuntime({ graph, compiled, graphRevision })!;
        const frame = { documentVersion: doc.version, graphRevision, sourceRevision: graph.rootSource.sourceRevision, evaluationRequestId:700 };
        await handler({type:"rustEvaluationRequest",id:700,input:projection.preparedRustEvaluation.input,
          canvasGraphIdentity:{hostDocumentUri:String(graph.rootDocumentId), documentVersion:frame.documentVersion,graphRevision,sourceRevision:frame.sourceRevision}});
        const baseReply = replies().find(msg => msg.type === "rustEvaluationResponse" && msg.id === 700);
        if (baseReply?.type !== "rustEvaluationResponse") throw Error("Missing formal native reply");
        const base = evaluationPayloadToResult(baseReply.payload as EvaluationPayload);
        const curve = [...base.preMutationGeometry!.values()].find(g=>g.kind==="bezierCurve" && g.name==="Bend" && g.segments[0]?.start.x===0)!;
        expect(projection.modulePresentation.lockedBezierStartLengthIds ?? []).toHaveLength(mode === "ordinary editable" || mode === "both fixed" ? 0 : 2);
        const geometry = (payload: EvaluationPayload, length:number) => {
          const evaled = evaluationPayloadToResult(payload);
          expect(evaled.errors).toEqual([]);
          const curves = [...evaled.preMutationGeometry!.values()].filter(g=>g.name==="Bend");
          expect(curves).toHaveLength(2);
          for (const g of curves) {
            if (g.kind !== "bezierCurve") throw Error("Not curve");
            expect(g.startHandleAngleDeg).toBe(mode==="two instance angles" && g.segments[0]?.start.x===180 ? 50 : 30); expect(g.endHandleAngleDeg).toBe(0);
            expect(g.startHandleLength).toBeCloseTo(length,10); expect(g.endHandleLength).toBeCloseTo(length,10);
          }
          const dependents = [...evaled.computedGeometry.values()].filter(g=>["Follow","Connector","Caption"].includes(g.name));
          expect(dependents).toHaveLength(6);
          for (const dependent of dependents) expect(dependent).not.toEqual(base.computedGeometry.get(dependent.elementId));
          expect(payload.labelPresentation).toBeDefined();
          return [...curves,...dependents];
        };
        const request = (requestId:number, phase:"preview"|"commit",dx=10,dy=10) => handler({type:"lockedBezierStartLengthRequest",incarnationId,
          gestureId:1,requestId,phase,elementId:curve.elementId,frame,dx,dy});
        const result = (requestId:number) => replies().filter(msg=>msg.type==="lockedBezierStartLengthResult" && msg.requestId===requestId);
        const cancel = () => handler({type:"lockedBezierStartLengthCancel",incarnationId,gestureId:1});
        const shapeRecord = trackMock(vi.spyOn(host,"recordCanvasEvaluationShapes"));
        if (mode === "ordinary editable" || mode === "both fixed" || mode === "angle depends on length") {
          await request(1,"preview");
          expect(result(1)).toEqual([expect.objectContaining({status:"rejected"})]);
          expect(patches).toEqual([]); expect(doc.getText()).toBe(source); return;
        }
        const expected=initialLength+10*Math.cos(Math.PI/6)+10*Math.sin(Math.PI/6);
        if (["newest","cancel","source stale","dependency stale","commit cancel","commit stale"].includes(mode)) {
          holdNext=true;
          const pending=request(1,mode==="commit cancel"||mode==="commit stale"?"commit":"preview");
          await vi.waitFor(()=>expect(started).toBe(true),{timeout:10000});
          if (mode === "newest") {
            await request(2,"preview",20,-5);
            const newResult=result(2).find(msg=>msg.type==="lockedBezierStartLengthResult" && msg.status==="candidate");
            if (newResult?.type!=="lockedBezierStartLengthResult" || newResult.status!=="candidate") throw Error("No newest candidate");
            geometry(newResult.payload,25+20*Math.cos(Math.PI/6)-5*Math.sin(Math.PI/6));
          } else if(mode==="cancel"||mode==="commit cancel") await cancel();
          else if(mode==="source stale"||mode==="commit stale") {doc.setSourceText(source+"\n// newer");doc.version++;emitDocumentChange(doc);}
          else await writeFile(savedPath,(await readFile(savedPath,"utf8")).replace("31,y:41","73,y:41"));
          resume(); await pending;
          expect(result(1).some(msg=>msg.type==="lockedBezierStartLengthResult"&&msg.status==="candidate")).toBe(false);
          expect(patches).toEqual([]); expect(editor.edit).not.toHaveBeenCalled();
          return;
        }
        await request(1,"preview");
        const preview=result(1).find(msg=>msg.type==="lockedBezierStartLengthResult"&&msg.status==="candidate");
        if(preview?.type!=="lockedBezierStartLengthResult"||preview.status!=="candidate") throw Error("No candidate: "+JSON.stringify(result(1)));
        const expectedGeometry=geometry(preview.payload,expected);
        expect(doc.getText()).toBe(source); expect(patches).toEqual([]); expect(shapeRecord).not.toHaveBeenCalled();
        expect(host.diagnosticsStateFor(nativeDoc)).toMatchObject({status:"current",owner:"multi-document",snapshot:state.snapshot});
        if (mode === "zero return") {
          await request(2,"preview",0,0);
          const reset=result(2).find(msg=>msg.type==="lockedBezierStartLengthResult"&&msg.status==="candidate");
          if(reset?.type!=="lockedBezierStartLengthResult"||reset.status!=="candidate") throw Error("No reset preview");
          expect(reset.payload).toEqual(baseReply.payload);
          await request(3,"preview",20,-5);
          const next=result(3).find(msg=>msg.type==="lockedBezierStartLengthResult"&&msg.status==="candidate");
          if(next?.type!=="lockedBezierStartLengthResult"||next.status!=="candidate") throw Error("No second preview");
          geometry(next.payload,25+20*Math.cos(Math.PI/6)-5*Math.sin(Math.PI/6));
          await request(4,"commit",0,0);
          expect(result(4)).toEqual([expect.objectContaining({status:"noop"})]);
          expect(patches).toEqual([]); expect(doc.getText()).toBe(source); return;
        }
        if(mode==="hidden source" || mode==="hidden source stale") {
          const other=documentFor(join(dirname(savedPath),"other.nui"),"file://"+join(dirname(savedPath),"other.nui"),"nui 1");
          const otherEditor=editorFor(other);
          editor.viewColumn=2; otherEditor.viewColumn=2;
          const canvasInput=mocks.activeTabInput;
          const canvasTab={input:canvasInput,isActive:true};
          const sourceTab={input:new mocks.TabInputText(doc.uri),isActive:false,isPreview:false};
          const otherTab={input:new mocks.TabInputText(other.uri),isActive:true,isPreview:false};
          const canvasGroup=Object.assign(mockTabGroup(1,true),{tabs:[canvasTab]});
          const sourceGroup={viewColumn:2,tabs:[sourceTab,otherTab],get activeTab(){return sourceTab.isActive?sourceTab:otherTab;}};
          mocks.tabGroupsForDefinition=[canvasGroup,sourceGroup];
          mocks.activeTabColumn=1;
          mocks.activeTextEditor=otherEditor;
          mocks.visibleTextEditors=[otherEditor];
          mocks.textDocuments=[doc,other];
          mocks.showTextDocument.mockImplementation(async (target, options) => {
            expect(target).toBe(doc);
            expect(options).toMatchObject({viewColumn:2,preserveFocus:true,preview:false});
            sourceTab.isActive=true; otherTab.isActive=false;
            mocks.visibleTextEditors=[editor];
            emitTabsChange();
            if(mode==="hidden source stale") await writeFile(savedPath,(await readFile(savedPath,"utf8")).replace("31,y:41","73,y:41"));
            return editor;
          });
          await request(2,"commit");
          expect(mocks.showTextDocument).toHaveBeenCalledTimes(1);
          expect(otherEditor.edit).not.toHaveBeenCalled();
          expect(mocks.activeTabColumn).toBe(1); expect(mocks.activeTabInput).toBe(canvasInput);
          if(mode==="hidden source stale") {
            expect(result(2).at(-1)).toMatchObject({status:"rejected"});
            expect(patches).toEqual([]);expect(doc.getText()).toBe(source);return;
          }
        } else await request(2,"commit");
        expect(result(2)).toEqual([expect.objectContaining({status:"candidate"}),expect.objectContaining({status:"committed"})]);
        expect(patches).toHaveLength(1);
        const changed=doc.getText();
        expect(changed).not.toBe(source);
        expect(changed.replace(/startLength: [^,]+,/,`startLength: ${initialLength},`)).toBe(source);
        const after = await currentCompleted(changed.replace(/\r\n/g,"\n"));
        const finalPayload=await rust.evaluateInput(projectVscodeMultiDocumentCanvasRuntime({graph:after.moduleRuntimeContext!.graph,compiled:after,graphRevision:graphRevision+1})!.preparedRustEvaluation.input);
        expect([...evaluationPayloadToResult(finalPayload).preMutationGeometry!.values()].filter(g=>g.name==="Bend")).toEqual(expectedGeometry.slice(0,2));
        expect([...evaluationPayloadToResult(finalPayload).computedGeometry.values()].filter(g=>["Follow","Connector","Caption"].includes(g.name))).toEqual(expectedGeometry.slice(2));
        await undo(); expect(doc.getText()).toBe(source);
      } finally { resume(); nativeProcess.dispose(); }
    });
  },30000);

  const moduleArgumentLibrary=["nui 1","export module Shape(base:point,track:line,route:path) {",
    "point P=offset(from:base,dx:2,dy:3)","line L=from(source:track)","path R=from(source:route)",
    "export { P, L, R }","}"].join("\n");
  const moduleArgumentCompletedCases=["root","example","group","nested"].flatMap(scope=>[false,true].flatMap(external=>
    ["point","line","path"].flatMap(role=>[false,true].flatMap(forged=>[false,...(!forged?[true]:[])].map(native=>({scope,external,role,forged,native}))))));
  // Production-label native fixtures include a real process lifecycle, font
  // initialization and nested saved-graph rebuilds; use the same bounded
  // native test budget as the other registered real-process cases.
  for(const realNative of [false,true])it.each(moduleArgumentCompletedCases.filter(row=>row.native===realNative))("#2916 completed Module geometry argument $scope external=$external $role forged=$forged native=$native",async({scope,external,role,forged,native})=>{
    const definitions=external?['import "./lib.nui" as lib']:moduleArgumentLibrary.split("\n").slice(1).map(line=>line.replace("export module","module"));
    const callee=external?"lib::Shape":"Shape";
    const body=["point Old=coordinate(x:0,y:0)","point New=coordinate(x:20,y:10)",
      "line OldLine=segment(start:(0,4),end:(10,4))","line NewLine=segment(start:(0,8),end:(10,8))",
      "curve OldPath=bezier(start:(0,12),end:(10,12),startAngle:45,endAngle:45,startLength:2,endLength:2)",
      "curve NewPath=bezier(start:(0,20),end:(10,20),startAngle:45,endAngle:45,startLength:4,endLength:4)",
      "instance Work="+callee+"(base:Old,track:OldLine,route:OldPath)",
      "point Read=offset(from:Work.P,dx:1,dy:1)","point Keep=coordinate(x:17,y:19)"];
    const source=["nui 1",...definitions,...(scope==="root"?body:scope==="example"?["example {",...body,"}"]:
      scope==="group"?["namespace G {",...body,"}"]:["module Outer(dx:number) {",...body.map(line=>line.replace(/coordinate\(x:(\d+)/u,(_,x)=>"coordinate(x:dx+"+x)),
        "export { Keep }","}","example {","instance Demo=Outer(dx:0)","instance Sibling=Outer(dx:70)","}","instance Output=Outer(dx:140)"])].join("\n");
    const [key,old,replacement]=role==="point"?["base","Old","New"]:role==="line"?["track","OldLine","NewLine"]:["route","OldPath","NewPath"];
    const from=source.indexOf(key+":"+old,source.indexOf("instance Work"))+key.length+1;
    await setupNative(source,from,old,async({doc,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo})=>{
      const compiled=await currentCompleted(source);
      const lang=await import("@nuinuicad/nui-language");
      const target=lang.queryDslReferencePickTarget({source:{normalizedSource:source,sourceRevision:compiled.spans.sourceMap.sourceRevision},
        position:from,semantic:{compiled,sourceRevision:compiled.spans.sourceMap.sourceRevision}});
      expect(target&&lang.completedModuleArgumentSourceAt(compiled,target)).toMatchObject({label:key,geometryInterface:role});
      const idle=pickListenerCount();const request=await runAndWaitForPickStart();
      const evaluation=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
      const pick=request.graphSnapshot?.result??startVscodeReferencePickCanvasSession({request,compiled,
        source:{normalizedSource:source,sourceRevision:compiled.spans.sourceMap.sourceRevision},evaluation,evaluationIsCurrent:true,
        authoritativeDocumentUri:doc.uri.toString(),authoritativeDocumentVersion:doc.version}).result;
      if(pick.status!=="started")throw Error("No target-bound module argument Pick");
      const selected=pick.candidateReferences.find(ref=>sourceReferenceText(ref,true)===replacement);
      expect(selected).toBeDefined();
      const retired=waitForPickRetirement(idle);await emit(pick);
      const actualWire=mocks.actualNativeRustProcess&&vi.spyOn(mocks.actualNativeRustProcess,"requestWithWireReceipt");
      const original=mocks.evaluateRust;let calls=0;
      try{mocks.evaluateRust=async input=>{
        const real=await rust.evaluateInput(input);
        if(++calls!==2||!forged)return real;
        const id=input.elements.filter(element=>element.name===(role==="point"?"P":role==="line"?"L":"R")).at(-1)!.id;
        return {...real,computedGeometry:real.computedGeometry.filter(row=>row.elementId!==id)};
      };
        await emit({...pick,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
        if(native)expect(actualWire).toHaveBeenCalledTimes(0);else expect(calls).toBe(2);
      }finally{mocks.evaluateRust=original;actualWire?.mockRestore();}
      expect(doc.getText()).toBe(forged?source:source.slice(0,from)+replacement+source.slice(from+old.length));
      expect(patches).toHaveLength(forged?0:1);
      if(!forged){await undo();expect(doc.getText()).toBe(source);}
    },undefined,undefined,moduleArgumentLibrary,undefined,native?{nativeTransition:true}:undefined);
  },realNative?60000:undefined);

  it.each(["root","example","group","nested"].flatMap(scope=>[false,true].flatMap(external=>["complete","forge","partial"].flatMap(mode=>[false,...(mode!=="forge"?[true]:[])].map(native=>({scope,external,mode,native}))))))(
    "#2916 draft Module geometry argument $scope external=$external $mode native=$native",async({scope,external,mode,native})=>{
    const definitions=external?['import "./lib.nui" as lib']:moduleArgumentLibrary.split("\n").slice(1).map(line=>line.replace("export module","module"));
    const callee=external?"lib::Shape":"Shape";
    const body=["point Old=coordinate(x:0,y:0)","point New=coordinate(x:20,y:10)",
      "line OldLine=segment(start:(0,4),end:(10,4))",
      "curve OldPath=bezier(start:(0,12),end:(10,12),startAngle:45,endAngle:45,startLength:2,endLength:2)",
      "instance Work="+callee+"(base:<?>,track:"+(mode==="partial"?"<?>":"OldLine")+",route:OldPath)","point Keep=coordinate(x:17,y:19)"];
    const source=["nui 1",...definitions,...(scope==="root"?body:scope==="example"?["example {",...body,"}"]:
      scope==="group"?["namespace G {",...body,"}"]:["module Outer(dx:number) {",...body.map(line=>line.replace(/coordinate\(x:(\d+)/u,(_,x)=>"coordinate(x:dx+"+x)),
        "export { Keep }","}","example {","instance Demo=Outer(dx:0)","instance Sibling=Outer(dx:70)","}","instance Output=Outer(dx:140)"])].join("\n");
    const from=source.indexOf("<?>"),replacement="New";
    await setupNative(source,from,"<?>",async({doc,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentDraftAt,rust,undo,redo})=>{
      const {compiled}=await currentDraftAt(from);
      const lang=await import("@nuinuicad/nui-language");
      const target=lang.queryDslReferencePickTarget({source:{normalizedSource:source,sourceRevision:compiled.spans.sourceMap.sourceRevision},
        position:from,semantic:{compiled,sourceRevision:compiled.spans.sourceMap.sourceRevision}});
      expect(target&&lang.moduleArgumentDraftSourceAt(compiled,target)).toMatchObject({slot:{label:"base",geometryInterface:"point"},marker:true});
      const idle=pickListenerCount();const request=await runAndWaitForPickStart();
      const pick=request.graphSnapshot!.result;if(pick.status!=="started")throw Error("No target-bound draft Pick");
      const selected=pick.candidateReferences.find(ref=>sourceReferenceText(ref,true)===replacement);expect(selected).toBeDefined();
      const retired=waitForPickRetirement(idle);await emit(pick);
      const actualWire=mocks.actualNativeRustProcess&&vi.spyOn(mocks.actualNativeRustProcess,"requestWithWireReceipt");
      const original=mocks.evaluateRust;let calls=0;
      try{mocks.evaluateRust=async input=>{
        const real=await rust.evaluateInput(input);
        if(++calls!==2||mode!=="forge")return real;
        const id=input.elements.filter(element=>element.name==="P").at(-1)!.id;
        return {...real,computedGeometry:real.computedGeometry.filter(row=>row.elementId!==id)};
      };
        await emit({...pick,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
        if(native)expect(actualWire).toHaveBeenCalledTimes(0);else expect(calls).toBe(2);
      }finally{mocks.evaluateRust=original;actualWire?.mockRestore();}
      expect(doc.getText()).toBe(mode==="forge"?source:source.slice(0,from)+replacement+source.slice(from+3));
      expect(patches).toHaveLength(mode==="forge"?0:1);
      if(mode!=="forge"){const filled=doc.getText();await undo();expect(doc.getText()).toBe(source);if(native){await redo();expect(doc.getText()).toBe(filled);}}
    },undefined,undefined,moduleArgumentLibrary,undefined,native?{nativeTransition:true}:undefined);
  },60000);

  it.each([false,true].flatMap(external=>["root","nested"].flatMap(scope=>[false,true].map(native=>({external,scope,native})))))(
    "#2916 occupied Module argument preserves its unresolved sibling $scope external=$external native=$native",async({external,scope,native})=>{
    const definitions=external?['import "./lib.nui" as lib']:moduleArgumentLibrary.split("\n").slice(1).map(line=>line.replace("export module","module"));
    const body=["point Old=coordinate(x:0,y:0)","point New=coordinate(x:20,y:10)","line OldLine=segment(start:(0,4),end:(10,4))",
      "line NewLine=segment(start:(0,8),end:(10,8))","curve OldPath=bezier(start:(0,12),end:(10,12),startAngle:45,endAngle:45,startLength:2,endLength:2)",
      `instance Work=${external?"lib::Shape":"Shape"}(base:<?>,track:OldLine,route:OldPath)`,"point Keep=coordinate(x:17,y:19)"];
    const source=["nui 1",...definitions,...(scope==="root"?body:["module Outer(dx:number) {",...body.map(line=>line.replace(/coordinate\(x:(\d+)/u,(_,x)=>"coordinate(x:dx+"+x)),
      "export { Keep }","}","example {","instance Demo=Outer(dx:0)","instance Sibling=Outer(dx:70)","}"])].join("\n");
    const from=source.indexOf("track:OldLine")+"track:".length;
    await setupNative(source,from,"OldLine",async({doc,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentDraftAt,rust,undo,redo})=>{
      const {compiled}=await currentDraftAt(from);const lang=await import("@nuinuicad/nui-language");
      const target=lang.queryDslReferencePickTarget({source:{normalizedSource:source,sourceRevision:compiled.spans.sourceMap.sourceRevision},position:from,
        semantic:{compiled,sourceRevision:compiled.spans.sourceMap.sourceRevision}});
      expect(target&&lang.moduleArgumentDraftSourceAt(compiled,target)).toMatchObject({slot:{label:"track",geometryInterface:"line"},marker:false});
      const evaluate=async(c:CompiledDslDocument)=>{const d=c.unassignedReferenceDraft?.compiled;if(!d||!isLastGoodDslDocument(d))throw Error("No withheld argument frame");
        return evaluationPayloadToResult(await rust.evaluate(d.document.elements,buildEvaluationOptions({compiledDocument:d,evaluationLimitIndex:undefined})));};
      const before=await evaluate(compiled);expect(before.errors).toEqual([]);
      const idle=pickListenerCount();const request=await runAndWaitForPickStart();
      const result=request.graphSnapshot!.result;const selected=result.candidateReferences.find(ref=>ref.base==="NewLine");expect(selected).toBeDefined();
      const retired=waitForPickRetirement(idle);await emit(result);
      const actualWire=mocks.actualNativeRustProcess&&vi.spyOn(mocks.actualNativeRustProcess,"requestWithWireReceipt");
      try{await emit({...result,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
        if(native)expect(actualWire).toHaveBeenCalledTimes(0);
      }finally{actualWire?.mockRestore();}
      const filled=source.slice(0,from)+"NewLine"+source.slice(from+7);expect(doc.getText()).toBe(filled);expect(patches).toEqual([{from,to:from+7,text:"NewLine"}]);
      const after=await evaluate((await currentDraftAt(filled.indexOf("<?>"))).compiled);expect(after).toEqual(before);
      await undo();expect(doc.getText()).toBe(source);if(native){await redo();expect(doc.getText()).toBe(filled);}
    },undefined,undefined,moduleArgumentLibrary,undefined,native?{nativeTransition:true}:undefined);
  },60000);

  it.each([false,true].flatMap(external=>["completed","draft","failed occurrence"].flatMap(mode=>[false,...(mode!=="failed occurrence"?[true]:[])].map(native=>({external,mode,native})))))(
    "#2916 nested static caller paths $mode external=$external native=$native",async({external,mode,native})=>{
      const definitions=external?['import "./lib.nui" as lib']:moduleArgumentLibrary.split("\n").slice(1).map(line=>line.replace("export module","module"));
      const old=mode==="draft"?"<?>" : "Old";
      const source=["nui 1",...definitions,"module Inner(dx:number) {", "point Old=coordinate(x:dx,y:0)","point New=coordinate(x:dx+20,y:10)",
        "line OldLine=segment(start:(0,4),end:(10,4))","curve OldPath=bezier(start:(0,12),end:(10,12),startAngle:45,endAngle:45,startLength:2,endLength:2)",
        `instance Work=${external?"lib::Shape":"Shape"}(base:${old},track:OldLine,route:OldPath)`,"point Keep=coordinate(x:dx+17,y:19)","export { Keep }","}",
        "module Outer(dx:number) {", "instance Left=Inner(dx:dx)","namespace G {","instance Right=Inner(dx:dx+40)","}","export { Keep: Left.Keep }","}",
        "example {", "instance Demo=Outer(dx:0)",`instance Sibling=Outer(dx:${mode==="failed occurrence"?"100/0":"100"})`,"}","instance Formal=Outer(dx:200)"].join("\n");
      const from=source.indexOf("instance Work");const start=source.indexOf("base:",from)+5;
      await setupNative(source,start,old,async({doc,run,replies,emit,patches,pickListenerCount,waitForPickRetirement,currentDraftAt,currentCompleted,rust,undo,redo,runAndWaitForPickStart})=>{
        const compiled=mode==="draft"?(await currentDraftAt(start)).compiled:await currentCompleted(source);
        const lang=await import("@nuinuicad/nui-language");
        const target=lang.queryDslReferencePickTarget({source:{normalizedSource:source,sourceRevision:compiled.spans.sourceMap.sourceRevision},position:start,semantic:{compiled,sourceRevision:compiled.spans.sourceMap.sourceRevision}});
        const slot=target&&(mode==="draft"?lang.moduleArgumentDraftSourceAt(compiled,target)?.slot:lang.completedModuleArgumentSourceAt(compiled,target));
        expect(slot?.exampleRuntimePaths).toHaveLength(4);expect(slot?.exampleRuntimePaths?.every(path=>path.length===2)).toBe(true);
        const idle=pickListenerCount();if(mode==="failed occurrence")await run();
        if(mode==="failed occurrence"){
          await vi.waitFor(()=>expect(mocks.showErrorMessage).toHaveBeenCalled());expect(replies().some(item=>item.type==="referencePickStartRequest"&&item.graphSnapshot?.result.status==="started")).toBe(false);
          expect(patches).toEqual([]);expect(doc.getText()).toBe(source);return;
        }
        const request=await runAndWaitForPickStart();
        const result=request.graphSnapshot!.result;const selected=result.candidateReferences.find(ref=>ref.base==="New");expect(selected).toBeDefined();
        const retired=waitForPickRetirement(idle);await emit(result);
        const actualWire=mocks.actualNativeRustProcess&&vi.spyOn(mocks.actualNativeRustProcess,"requestWithWireReceipt");
        try{await emit({...result,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
          if(native)expect(actualWire).toHaveBeenCalledTimes(0);
        }finally{actualWire?.mockRestore();}
        const filled=source.slice(0,start)+"New"+source.slice(start+old.length);expect(doc.getText()).toBe(filled);expect(patches).toEqual([{from:start,to:start+old.length,text:"New"}]);
        const completed=await currentCompleted(filled),evaluation=evaluationPayloadToResult(await rust.evaluate(completed.document.elements,buildEvaluationOptions({compiledDocument:completed,evaluationLimitIndex:undefined})));
        expect(evaluation.errors).toEqual([]);const points=[...evaluation.computedGeometry.values()].filter(row=>row.name==="P"&&row.kind==="point");
        expect(points.map(point=>point.kind==="point"?point.x:null).sort((a,b)=>Number(a)-Number(b))).toEqual([22,62,122,162,222,262]);
        await undo();expect(doc.getText()).toBe(source);if(native){await redo();expect(doc.getText()).toBe(filled);}
      },undefined,undefined,moduleArgumentLibrary,undefined,native?{nativeTransition:true}:undefined);
    },60000);

  it.each(["ordinary","structured"].flatMap(kind=>["completed","draft","failed occurrence"].map(mode=>({kind,mode}))))(
    "#2916 shared nested static occurrence proof $kind $mode",async({kind,mode})=>{
      const old=mode==="draft"?"<?>" : "Old";
      const statement=kind==="ordinary"?`point Trial=offset(from:${old},dx:2,dy:3)`:`line Trial=polyline(points:[Start,${old},End])`;
      const source=["nui 1","module Inner(dx:number) {", "point Old=coordinate(x:dx+2,y:5)","point New=coordinate(x:dx+20,y:10)",
        "point Start=coordinate(x:dx,y:0)","point End=coordinate(x:dx+30,y:0)",statement,"point Keep=coordinate(x:dx+17,y:19)","export { Keep }","}",
        "module Outer(dx:number) {", "instance Left=Inner(dx:dx)","namespace G {","instance Right=Inner(dx:dx+40)","}","export { Keep: Left.Keep }","}",
        "example {", "instance Demo=Outer(dx:0)",`instance Sibling=Outer(dx:${mode==="failed occurrence"?"100/0":"100"})`,"}","instance Formal=Outer(dx:200)"].join("\n");
      const start=source.indexOf(old,source.indexOf(statement));
      await setupNative(source,start,old,async({doc,run,replies,emit,patches,pickListenerCount,waitForPickRetirement,currentDraftAt,currentCompleted,rust,undo})=>{
        const compiled=mode==="draft"?(await currentDraftAt(start)).compiled:await currentCompleted(source);
        const lang=await import("@nuinuicad/nui-language");const target=lang.queryDslReferencePickTarget({source:{normalizedSource:source,sourceRevision:compiled.spans.sourceMap.sourceRevision},position:start,semantic:{compiled,sourceRevision:compiled.spans.sourceMap.sourceRevision}});
        expect(target).not.toBeNull();
        const scope=lang.structuredAuthoredPickScope(compiled.moduleRuntimeContext!,target!.sourceAnchor.statementIndex,target!.sourceAnchor.statementId);
        expect(scope).toMatchObject({kind:"module",runtimePaths:expect.arrayContaining([expect.any(Array)])});
        const idle=pickListenerCount();await run();
        if(mode==="failed occurrence"){
          await vi.waitFor(()=>expect(mocks.showErrorMessage).toHaveBeenCalled());expect(replies().some(item=>item.type==="referencePickStartRequest"&&item.graphSnapshot?.result.status==="started")).toBe(false);
          expect(patches).toEqual([]);expect(doc.getText()).toBe(source);return;
        }
        const request=await vi.waitFor(()=>{const m=replies().findLast(item=>item.type==="referencePickStartRequest");if(!m?.graphSnapshot||m.graphSnapshot.result.status!=="started")throw Error("No nested construction Pick");return m;});
        const result=request.graphSnapshot!.result;
        const wholeList=kind==="structured"&&mode==="completed";
        const names=wholeList?["Start","New","End"]:["New"];
        const selected=names.map(name=>result.candidateReferences.find(ref=>ref.base===name));expect(selected.every(Boolean)).toBe(true);
        expect(request.targetProof?.multiplicity).toBe(wholeList?"multiple":"single");
        const retired=waitForPickRetirement(idle);await emit(result);await emit({...result,status:"confirmed",resultKind:"geometry",references:selected});await retired;
        const from=wholeList?source.indexOf("[Start,Old,End]"):start,to=wholeList?from+"[Start,Old,End]".length:start+old.length;
        const replacement=wholeList?"[Start, New, End]":"New";
        const filled=source.slice(0,from)+replacement+source.slice(to);expect(doc.getText()).toBe(filled);expect(patches).toEqual([{from,to,text:replacement}]);
        const completed=await currentCompleted(filled),native=evaluationPayloadToResult(await rust.evaluate(completed.document.elements,buildEvaluationOptions({compiledDocument:completed,evaluationLimitIndex:undefined})));
        expect(native.errors).toEqual([]);const trials=[...native.computedGeometry.values()].filter(row=>row.name==="Trial");expect(trials).toHaveLength(6);
        if(kind==="ordinary")expect(trials.map(point=>point.kind==="point"?point.x:null).sort((a,b)=>Number(a)-Number(b))).toEqual([22,62,122,162,222,262]);
        else for(const path of trials)expect(path).toMatchObject({kind:"polyline",segments:[expect.objectContaining({end:expect.objectContaining({y:10})}),expect.objectContaining({start:expect.objectContaining({y:10})})]});
        await undo();expect(doc.getText()).toBe(source);
      });
    });

  it.each(["point","path"].flatMap(kind=>[false,true].flatMap(saved=>[false,true].map(native=>({kind,saved,native})))))("#2916 generated draft shared nested occurrence proof $kind saved=$saved native=$native",async({kind,saved,native})=>{
    const source=["nui 1",...(saved?['import "./lib.nui" as lib']:[]),"module Inner(dx:number) {", "point A=coordinate(x:dx,y:0)","point B=coordinate(x:dx+20,y:3)",
      "point End=coordinate(x:dx+40,y:0)","line Rail=segment(start:A,end:End)","transformCopy Copy(startPoint:A,endPoint:B,parts:[First:<?>,Second:Rail])",
      "point Keep=coordinate(x:dx+17,y:19)","export { Keep }","}",
      "module Outer(dx:number) {", "instance Left=Inner(dx:dx)","namespace G {","instance Right=Inner(dx:dx+40)","}","export { Keep: Left.Keep }","}",
      "example {", "instance Demo=Outer(dx:0)","instance Sibling=Outer(dx:100)",...(saved?["instance Saved=lib::Mark()"]:[]),"}","instance Formal=Outer(dx:200)"].join("\n");
    const from=source.indexOf("<?>"),name=kind==="point"?"A":"Rail";
    await setupNative(source,from,"<?>",async({doc,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentDraftAt,currentCompleted,rust,undo,redo})=>{
      const {compiled}=await currentDraftAt(from),lang=await import("@nuinuicad/nui-language");
      const target=lang.queryDslReferencePickTarget({source:{normalizedSource:source,sourceRevision:compiled.spans.sourceMap.sourceRevision},position:from,semantic:{compiled,sourceRevision:compiled.spans.sourceMap.sourceRevision}});
      expect(target&&lang.generatedDraftReferenceSourceAt(compiled,target)).toMatchObject({slot:{label:"parts",structuredSlot:{name:"First",index:0,field:"source"},copySource:true}});
      const idle=pickListenerCount();const request=await runAndWaitForPickStart();
      const result=request.graphSnapshot!.result;const selected=result.candidateReferences.find(ref=>ref.base===name);expect(selected).toBeDefined();
      const retired=waitForPickRetirement(idle);await emit(result);
      const actualWire=mocks.actualNativeRustProcess&&vi.spyOn(mocks.actualNativeRustProcess,"requestWithWireReceipt");
      try{await emit({...result,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
        if(native)expect(actualWire).toHaveBeenCalledTimes(0);
      }finally{actualWire?.mockRestore();}
      const filled=source.slice(0,from)+name+source.slice(from+3);expect(doc.getText()).toBe(filled);expect(patches).toEqual([{from,to:from+3,text:name}]);
      const completed=await currentCompleted(filled),evaluation=evaluationPayloadToResult(await rust.evaluate(completed.document.elements,buildEvaluationOptions({compiledDocument:completed,evaluationLimitIndex:undefined})));
      expect(evaluation.errors).toEqual([]);const first=[...evaluation.computedGeometry.values()].filter(row=>row.name==="First");expect(first).toHaveLength(6);
      if(kind==="point")expect(first.map(row=>row.kind==="point"?row.x:null).sort((a,b)=>Number(a)-Number(b))).toEqual([20,60,120,160,220,260]);
      else expect(first.every(row=>row.kind!=="point")).toBe(true);
      await undo();expect(doc.getText()).toBe(source);if(native){await redo();expect(doc.getText()).toBe(filled);}
    },undefined,undefined,undefined,undefined,native?{nativeTransition:true}:undefined);
  },60000);

  it.each(["point","path"].flatMap(kind=>[false,true].flatMap(saved=>[false,true].flatMap(forged=>[false,...(!forged?[true]:[])].map(native=>({kind,saved,forged,native}))))))("#2916 generated occupied shared nested occurrence proof $kind saved=$saved forged=$forged native=$native",async({kind,saved,forged,native})=>{
    const source=["nui 1",...(saved?['import "./lib.nui" as lib']:[]),"module Inner(dx:number) {", "point A=coordinate(x:dx,y:0)","point B=coordinate(x:dx+20,y:3)",
      "point End=coordinate(x:dx+40,y:0)","line Rail=segment(start:A,end:End)","line Rail2=segment(start:B,end:End)","transformCopy Copy(startPoint:A,endPoint:B,parts:[First:Rail,Second:Rail])",
      "point Keep=coordinate(x:dx+17,y:19)","export { Keep }","}",
      "module Outer(dx:number) {", "instance Left=Inner(dx:dx)","namespace G {","instance Right=Inner(dx:dx+40)","}","export { Keep: Left.Keep }","}",
      "example {", "instance Demo=Outer(dx:0)","instance Sibling=Outer(dx:100)",...(saved?["instance Saved=lib::Mark()"]:[]),"}","instance Formal=Outer(dx:200)"].join("\n");
    const from=source.indexOf("First:Rail")+6,name=kind==="point"?"A":"Rail2";
    await setupNative(source,from,"Rail",async({doc,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo,redo})=>{
      const compiled=await currentCompleted(source),lang=await import("@nuinuicad/nui-language");
      const target=lang.queryDslReferencePickTarget({source:{normalizedSource:source,sourceRevision:compiled.spans.sourceMap.sourceRevision},position:from,semantic:{compiled,sourceRevision:compiled.spans.sourceMap.sourceRevision}});
      expect(target&&lang.completedGeneratedReferenceSourceAt(compiled,target)).toMatchObject({slot:{label:"parts",structuredSlot:{name:"First",index:0,field:"source"},copySource:true}});
      const idle=pickListenerCount();const request=await runAndWaitForPickStart();
      const result=request.graphSnapshot!.result;const selected=result.candidateReferences.find(ref=>ref.base===name);expect(selected).toBeDefined();
      const retired=waitForPickRetirement(idle);await emit(result);
      const actualWire=mocks.actualNativeRustProcess&&vi.spyOn(mocks.actualNativeRustProcess,"requestWithWireReceipt");
      const original=mocks.evaluateRust;let calls=0;
      try{mocks.evaluateRust=async input=>{
        const real=await rust.evaluateInput(input);if(++calls!==2||!forged)return real;
        const sibling=input.elements.filter(element=>element.name==="Second").at(-1);expect(sibling).toBeDefined();
        const row=real.computedGeometry.find(row=>row.elementId===sibling!.id);
        expect(row&&"length" in row&&typeof row.length==="number").toBe(true);
        return {...real,computedGeometry:real.computedGeometry.map(row=>row.elementId===sibling!.id&&"length" in row?
          {...row,length:999}:row)};
      };
      await emit({...result,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
      if(native)expect(actualWire).toHaveBeenCalledTimes(0);else expect(calls).toBe(2);
      }finally{mocks.evaluateRust=original;actualWire?.mockRestore();}
      if(forged){expect(doc.getText()).toBe(source);expect(patches).toEqual([]);return;}
      const filled=source.slice(0,from)+name+source.slice(from+4);expect(doc.getText()).toBe(filled);expect(patches).toEqual([{from,to:from+4,text:name}]);
      const completed=await currentCompleted(filled),evaluation=evaluationPayloadToResult(await rust.evaluate(completed.document.elements,buildEvaluationOptions({compiledDocument:completed,evaluationLimitIndex:undefined})));
      expect(evaluation.errors).toEqual([]);const first=[...evaluation.computedGeometry.values()].filter(row=>row.name==="First");expect(first).toHaveLength(6);
      if(kind==="point")expect(first.map(row=>row.kind==="point"?row.x:null).sort((a,b)=>Number(a)-Number(b))).toEqual([20,60,120,160,220,260]);
      else expect(first.every(row=>row.kind!=="point")).toBe(true);
      await undo();expect(doc.getText()).toBe(source);if(native){await redo();expect(doc.getText()).toBe(filled);}
    },undefined,undefined,undefined,undefined,native?{nativeTransition:true}:undefined);
  },60000);

  it.each(["loop","nested loop","conditional","unrelated loop"].flatMap(mode=>[false,true].map(saved=>({mode,saved}))))(
    "#2916 stable control occupied construction $mode saved=$saved",async({mode,saved})=>{
      const trial=mode==="nested loop"?"point Trial=offset(from:A,dx:i+j,dy:4)":mode==="loop"?"point Trial=offset(from:A,dx:i,dy:4)":"point Trial=offset(from:A,dx:1,dy:4)";
      const source=["nui 1",...(saved?['import "./lib.nui" as lib',"instance Saved=lib::Mark()"]:[]),
        "point A=coordinate(x:0,y:0)","point B=coordinate(x:20,y:0)",
        ...(mode==="nested loop"?["for i in range(min:0,max:1,step:1) {","for j in range(min:0,max:1,step:1) {",trial,"point Keep=coordinate(x:i+j,y:50)","}","}"]:mode==="loop"?["for i in range(min:0,max:2,step:1) {",trial,"point Keep=coordinate(x:i,y:50)","}"]:
          mode==="conditional"?["if (true) {",trial,"point Keep=coordinate(x:7,y:50)","} else {","point Other=coordinate(x:9,y:60)","}"]:
          [trial,"for i in range(min:0,max:2,step:1) {","point Keep=coordinate(x:i,y:50)","}"])].join("\n");
      const from=source.indexOf("from:A")+5;
      await setupNative(source,from,"A",async({doc,run,replies,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo})=>{
        const compiled=await currentCompleted(source),lang=await import("@nuinuicad/nui-language");
        const target=lang.queryDslReferencePickTarget({source:{normalizedSource:source,sourceRevision:compiled.spans.sourceMap.sourceRevision},position:from,semantic:{compiled,sourceRevision:compiled.spans.sourceMap.sourceRevision}});
        expect(target&&lang.occupiedConstructionPickSource(compiled,target)).toMatchObject({label:"from",slotKind:"ordinary"});
        const idle=pickListenerCount();await run();const request=await vi.waitFor(()=>{const m=replies().findLast(item=>item.type==="referencePickStartRequest");if(!m?.graphSnapshot||m.graphSnapshot.result.status!=="started")throw Error("No stable control Pick");return m;});
        const result=request.graphSnapshot!.result,selected=result.candidateReferences.find(ref=>ref.base==="B");expect(selected).toBeDefined();
        const retired=waitForPickRetirement(idle);await emit(result);await emit({...result,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
        const filled=source.slice(0,from)+"B"+source.slice(from+1);expect(doc.getText()).toBe(filled);expect(patches).toEqual([{from,to:from+1,text:"B"}]);
        const complete=await currentCompleted(filled),native=evaluationPayloadToResult(await rust.evaluate(complete.document.elements,buildEvaluationOptions({compiledDocument:complete,evaluationLimitIndex:undefined})));
        expect(native.errors).toEqual([]);
        const template=complete.document.elements.find(element=>element.name==="Trial");expect(template).toBeDefined();
        const trials=mode.includes("loop")&&mode!=="unrelated loop"?native.forGroupGeneratedRows?.filter(row=>row.templateElementId===template!.id).map(row=>native.computedGeometry.get(row.generatedElementId)):[...native.computedGeometry.values()].filter(row=>row.name==="Trial");
        expect(trials?.map(row=>row?.kind==="point"?row.x:null).sort((a,b)=>Number(a)-Number(b))).toEqual(mode==="nested loop"?[20,21,21,22]:mode==="loop"?[20,21,22]:[21]);
        await undo();expect(doc.getText()).toBe(source);
      });
    });

  it.each(["loop","nested loop","conditional","unrelated loop"].flatMap(mode=>[false,true].map(saved=>({mode,saved}))))(
    "#2916 stable control draft construction $mode saved=$saved",async({mode,saved})=>{
      const trial=mode==="nested loop"?"point Trial=offset(from:<?>,dx:i+j,dy:4)":mode==="loop"?"point Trial=offset(from:<?>,dx:i,dy:4)":"point Trial=offset(from:<?>,dx:1,dy:4)";
      const source=["nui 1",...(saved?['import "./lib.nui" as lib',"instance Saved=lib::Mark()"]:[]),
        "point A=coordinate(x:0,y:0)","point B=coordinate(x:20,y:0)",
        ...(mode==="nested loop"?["for i in range(min:0,max:1,step:1) {","for j in range(min:0,max:1,step:1) {",trial,"point Keep=coordinate(x:i+j,y:50)","}","}"]:mode==="loop"?["for i in range(min:0,max:2,step:1) {",trial,"point Keep=coordinate(x:i,y:50)","}"]:
          mode==="conditional"?["if (true) {",trial,"point Keep=coordinate(x:7,y:50)","} else {","point Other=coordinate(x:9,y:60)","}"]:
          [trial,"for i in range(min:0,max:2,step:1) {","point Keep=coordinate(x:i,y:50)","}"])].join("\n");
      const from=source.indexOf("<?>");
      await setupNative(source,from,"<?>",async({doc,run,replies,emit,patches,pickListenerCount,waitForPickRetirement,currentDraftAt,currentCompleted,rust,undo})=>{
        const compiled=(await currentDraftAt(from)).compiled,lang=await import("@nuinuicad/nui-language");
        const target=lang.queryDslReferencePickTarget({source:{normalizedSource:source,sourceRevision:compiled.spans.sourceMap.sourceRevision},position:from,semantic:{compiled,sourceRevision:compiled.spans.sourceMap.sourceRevision}});
        expect(target&&lang.ordinaryConstructionDraftSource(compiled,target)).toMatchObject({label:"from",state:"marker"});
        const idle=pickListenerCount();await run();const request=await vi.waitFor(()=>{const m=replies().findLast(item=>item.type==="referencePickStartRequest");if(!m?.graphSnapshot||m.graphSnapshot.result.status!=="started")throw Error("No stable control Pick");return m;});
        const result=request.graphSnapshot!.result,selected=result.candidateReferences.find(ref=>ref.base==="B");expect(selected).toBeDefined();
        const retired=waitForPickRetirement(idle);await emit(result);await emit({...result,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
        const filled=source.slice(0,from)+"B"+source.slice(from+3);expect(doc.getText()).toBe(filled);expect(patches).toEqual([{from,to:from+3,text:"B"}]);
        const complete=await currentCompleted(filled),native=evaluationPayloadToResult(await rust.evaluate(complete.document.elements,buildEvaluationOptions({compiledDocument:complete,evaluationLimitIndex:undefined})));
        expect(native.errors).toEqual([]);
        const template=complete.document.elements.find(element=>element.name==="Trial");expect(template).toBeDefined();
        const trials=mode.includes("loop")&&mode!=="unrelated loop"?native.forGroupGeneratedRows?.filter(row=>row.templateElementId===template!.id).map(row=>native.computedGeometry.get(row.generatedElementId)):[...native.computedGeometry.values()].filter(row=>row.name==="Trial");
        expect(trials?.map(row=>row?.kind==="point"?row.x:null).sort((a,b)=>Number(a)-Number(b))).toEqual(mode==="nested loop"?[20,21,21,22]:mode==="loop"?[20,21,22]:[21]);
        await undo();expect(doc.getText()).toBe(source);
      });
    });

  it.each(["example","module"].flatMap(scope=>["loop","conditional"].flatMap(mode=>[false,true].flatMap(draft=>[false,true].map(saved=>({scope,mode,draft,saved}))))))(
    "#2916 stable control $scope $mode draft=$draft saved=$saved",async({scope,mode,draft,saved})=>{
      const old=draft?"<?>":"A";
      const body=["point A=coordinate(x:0,y:0)","point B=coordinate(x:20,y:0)",
        ...(mode==="loop"?["for i in range(min:0,max:2,step:1) {",`point Trial=offset(from:${old},dx:i,dy:4)`,"point Keep=coordinate(x:i,y:50)","}"]:
          ["if (true) {",`point Trial=offset(from:${old},dx:1,dy:4)`,"point Keep=coordinate(x:7,y:50)","} else {","point Other=coordinate(x:9,y:60)","}"])];
      const source=["nui 1",...(saved?['import "./lib.nui" as lib',"instance Saved=lib::Mark()"]:[]),
        ...(scope==="module"?["module Inner() {",...body,"point Anchor=coordinate(x:2,y:70)","export { Anchor }","}",
          "example {","instance Demo=Inner()","instance Sibling=Inner()","}","instance Formal=Inner()"]:["example {",...body,"}"])].join("\n");
      const from=source.indexOf("from:")+5;
      await setupNative(source,from,old,async({doc,run,replies,emit,patches,pickListenerCount,waitForPickRetirement,currentDraftAt,currentCompleted,rust,undo})=>{
        const compiled=draft?(await currentDraftAt(from)).compiled:await currentCompleted(source),lang=await import("@nuinuicad/nui-language");
        const target=lang.queryDslReferencePickTarget({source:{normalizedSource:source,sourceRevision:compiled.spans.sourceMap.sourceRevision},position:from,semantic:{compiled,sourceRevision:compiled.spans.sourceMap.sourceRevision}});
        expect(target&&(draft?lang.ordinaryConstructionDraftSource(compiled,target):lang.occupiedConstructionPickSource(compiled,target))).toMatchObject({label:"from"});
        const idle=pickListenerCount();await run();const request=await vi.waitFor(()=>{const m=replies().findLast(item=>item.type==="referencePickStartRequest");if(!m?.graphSnapshot||m.graphSnapshot.result.status!=="started")throw Error("No scoped stable control Pick");return m;});
        const result=request.graphSnapshot!.result,selected=result.candidateReferences.find(ref=>ref.base==="B");expect(selected).toBeDefined();
        const retired=waitForPickRetirement(idle);await emit(result);await emit({...result,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
        const filled=source.slice(0,from)+"B"+source.slice(from+old.length);expect(doc.getText()).toBe(filled);expect(patches).toEqual([{from,to:from+old.length,text:"B"}]);
        const complete=await currentCompleted(filled),native=evaluationPayloadToResult(await rust.evaluate(complete.document.elements,buildEvaluationOptions({compiledDocument:complete,evaluationLimitIndex:undefined})));
        expect(native.errors).toEqual([]);
        const templates=new Set(complete.document.elements.filter(element=>element.name==="Trial").map(element=>element.id));expect(templates.size).toBe(scope==="module"?3:1);
        const trials=mode==="loop"?native.forGroupGeneratedRows?.filter(row=>templates.has(row.templateElementId)).map(row=>native.computedGeometry.get(row.generatedElementId)):[...native.computedGeometry.values()].filter(row=>templates.has(row.elementId));
        expect(trials?.map(row=>row?.kind==="point"?row.x:null).sort((a,b)=>Number(a)-Number(b))).toEqual(Array.from({length:scope==="module"?3:1},()=>mode==="loop"?[20,21,22]:[21]).flat().sort((a,b)=>a-b));
        await undo();expect(doc.getText()).toBe(source);
      });
    });

  it.each(["missing released occurrence","forged retained occurrence"] as const)("#2916 stable control draft refuses %s",async mode=>{
    const source=["nui 1","point A=coordinate(x:0,y:0)","point B=coordinate(x:20,y:0)",
      "for i in range(min:0,max:2,step:1) {","point Trial=offset(from:<?>,dx:i,dy:4)","point Keep=coordinate(x:i,y:50)","}"].join("\n");
    const from=source.indexOf("<?>");
    await setupNative(source,from,"<?>",async({doc,run,replies,emit,patches,pickListenerCount,waitForPickRetirement,rust})=>{
      const idle=pickListenerCount();await run();const request=await vi.waitFor(()=>{const m=replies().findLast(item=>item.type==="referencePickStartRequest");if(!m?.graphSnapshot||m.graphSnapshot.result.status!=="started")throw Error("No stable draft control Pick");return m;});
      const result=request.graphSnapshot!.result,selected=result.candidateReferences.find(ref=>ref.base==="B");expect(selected).toBeDefined();
      const retired=waitForPickRetirement(idle);await emit(result);
      const original=mocks.evaluateRust;let calls=0;
      try{mocks.evaluateRust=async input=>{
        const real=await rust.evaluateInput(input);if(++calls!==2)return real;
        const template=input.elements.find(element=>element.name===(mode==="missing released occurrence"?"Trial":"Keep"));expect(template).toBeDefined();
        const row=real.forGroupGeneratedRows?.find(item=>item.templateElementId===template!.id);expect(row).toBeDefined();
        return mode==="missing released occurrence"?{...real,forGroupGeneratedRows:real.forGroupGeneratedRows?.filter(item=>item!==row)}:
          {...real,computedGeometry:real.computedGeometry.map(item=>item.elementId===row!.generatedElementId&&item.kind==="point"?{...item,x:item.x+100}:item)};
      };
      await emit({...result,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
      expect(calls).toBe(2);
      }finally{mocks.evaluateRust=original;}
      expect(patches).toEqual([]);expect(doc.getText()).toBe(source);
    });
  });

  it.each(["wrong generated row","missing generated row","changed control"] as const)("#2916 stable control refuses %s",async mode=>{
    const source=["nui 1","point A=coordinate(x:0,y:0)","point B=coordinate(x:20,y:0)",
      ...(mode==="changed control"?["point Trial=offset(from:A,dx:1,dy:4)","if (Trial#x < 10) {","point Keep=coordinate(x:3,y:50)","} else {","point Other=coordinate(x:9,y:50)","}"]:
        ["for i in range(min:0,max:2,step:1) {","point Trial=offset(from:A,dx:i,dy:4)","point Keep=coordinate(x:i,y:50)","}"])].join("\n");
    const from=source.indexOf("from:A")+5;
    await setupNative(source,from,"A",async({doc,run,replies,emit,patches,pickListenerCount,waitForPickRetirement,rust})=>{
      const idle=pickListenerCount();await run();const request=await vi.waitFor(()=>{const m=replies().findLast(item=>item.type==="referencePickStartRequest");if(!m?.graphSnapshot||m.graphSnapshot.result.status!=="started")throw Error("No stable control Pick");return m;});
      const result=request.graphSnapshot!.result,selected=result.candidateReferences.find(ref=>ref.base==="B");expect(selected).toBeDefined();
      const retired=waitForPickRetirement(idle);await emit(result);
      const original=mocks.evaluateRust;let calls=0;
      try{mocks.evaluateRust=async input=>{
        const real=await rust.evaluateInput(input);if(++calls!==2||mode==="changed control")return real;
        const template=input.elements.find(element=>element.name==="Keep");expect(template).toBeDefined();
        const row=real.forGroupGeneratedRows?.find(item=>item.templateElementId===template!.id);expect(row).toBeDefined();
        if(mode==="missing generated row")return {...real,forGroupGeneratedRows:real.forGroupGeneratedRows?.filter(item=>item!==row)};
        return {...real,computedGeometry:real.computedGeometry.map(item=>item.elementId===row!.generatedElementId&&item.kind==="point"?{...item,x:item.x+100}:item)};
      };
      await emit({...result,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
      expect(calls).toBe(2);
      }finally{mocks.evaluateRust=original;}
      expect(patches).toEqual([]);expect(doc.getText()).toBe(source);
    });
  });

  it.each([false,true].flatMap(saved=>["binding","parameter"].flatMap(site=>[false,true].flatMap(draft=>[false,true].map(native=>({saved,site,draft,native}))))) )(
    "#2916 nested measurement occurrence $site draft=$draft saved=$saved native=$native",async({saved,site,draft,native})=>{
      const old=draft?"<?>":"B";
      const source=["nui 1",...(saved?['import "./lib.nui" as lib']:[]),"module Inner(dx:number) {",
        "point A=coordinate(x:dx,y:0)","point B=coordinate(x:dx+10,y:0)","point C=coordinate(x:dx+20,y:0)",
        ...(site==="binding"?[`const D:number=distance(A,${old})`,"point Trial=coordinate(x:D,y:15)"]:[`point Trial=coordinate(x:distance(A,${old}),y:15)`]),
        "point Keep=coordinate(x:dx+17,y:50)","export { Keep }","}","module Outer(dx:number) {",
        "instance Left=Inner(dx:dx)","namespace G {","instance Right=Inner(dx:dx+40)","}","export { Keep: Left.Keep }","}",
        "example {","instance Demo=Outer(dx:0)","instance Sibling=Outer(dx:100)",...(saved?["instance Saved=lib::Mark()"]:[]),"}","instance Formal=Outer(dx:200)"].join("\n");
      const from=source.indexOf("distance(A,")+11;
      await setupNative(source,from,old,async({doc,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentDraftAt,currentCompleted,rust,undo,redo})=>{
        if(draft)await currentDraftAt(from);else await currentCompleted(source);
        const idle=pickListenerCount();const request=await runAndWaitForPickStart();
        const result=request.graphSnapshot!.result,selected=result.candidateReferences.find(ref=>ref.base==="C");expect(selected).toBeDefined();
        const retired=waitForPickRetirement(idle);await emit(result);
        const wire=mocks.actualNativeRustProcess&&vi.spyOn(mocks.actualNativeRustProcess,"requestWithWireReceipt");
        try{await emit({...result,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;if(native)expect(wire).toHaveBeenCalledTimes(0);}finally{wire?.mockRestore();}
        const filled=source.slice(0,from)+"C"+source.slice(from+old.length);expect(doc.getText()).toBe(filled);expect(patches).toEqual([{from,to:from+old.length,text:"C"}]);
        const complete=await currentCompleted(filled),evaluation=evaluationPayloadToResult(await rust.evaluate(complete.document.elements,buildEvaluationOptions({compiledDocument:complete,evaluationLimitIndex:undefined})));
        expect(evaluation.errors).toEqual([]);const trials=[...evaluation.computedGeometry.values()].filter(row=>row.name==="Trial");expect(trials).toHaveLength(6);
        for(const trial of trials)expect(trial).toMatchObject({kind:"point",x:20,y:15});
        await undo();expect(doc.getText()).toBe(source);if(native){await redo();expect(doc.getText()).toBe(filled);}
      },undefined,undefined,undefined,undefined,native?{nativeTransition:true}:undefined);
    },60000);

  it.each([false,true].flatMap(external=>["literal","named","draft"].flatMap(seed=>["point","line","path"].flatMap(kind=>[false,true].map(native=>({external,seed,kind,native}))))))(
    "#2916 Module geometry-array argument $kind $seed external=$external native=$native",async({external,seed,kind,native})=>{
      const lib=["nui 1",`export module Shape(Ps:${kind}[]) {`,kind==="point"?"line Out=polyline(points:Ps)":"line Out=join(paths:Ps)","export { Out }","}"].join("\n");
      const definition=external?['import "./lib.nui" as lib']:lib.split("\n").slice(1).map(line=>line.replace("export module","module"));
      const [a,b,c]=kind==="point"?["A","B","C"]:["L1","L2","L3"];
      const old=seed==="literal"?`[${a},${b}]`:seed==="draft"?"<?>":"Points";
      const source=["nui 1",...definition,"point A=coordinate(x:0,y:0)","point B=coordinate(x:10,y:0)","point C=coordinate(x:20,y:0)",
        ...(kind==="point"?[]:["line L1=segment(start:A,end:B)","line L2=segment(start:B,end:C)","line L3=segment(start:B,end:(30,0))"]),
        ...(seed==="named"?[`const Points:${kind==="path"?"line":kind}[]=[${a},${b}]`]:[]),`instance Work=${external?"lib::Shape":"Shape"}(Ps:${old})`].join("\n");
      const from=source.indexOf("Ps:",source.indexOf("instance Work"))+3;
      await setupNative(source,from,old,async({doc,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentDraftAt,currentCompleted,rust,undo,redo})=>{
        const compiled=seed==="draft"?(await currentDraftAt(from)).compiled:await currentCompleted(source),lang=await import("@nuinuicad/nui-language");
        const target=lang.queryDslReferencePickTarget({source:{normalizedSource:source,sourceRevision:compiled.spans.sourceMap.sourceRevision},position:from,semantic:{compiled,sourceRevision:compiled.spans.sourceMap.sourceRevision}});
        expect(target&&(seed==="draft"?lang.moduleArgumentDraftSourceAt(compiled,target)?.slot:lang.completedModuleArgumentSourceAt(compiled,target))).toMatchObject({label:"Ps",geometryInterface:kind,multiplicity:"multiple"});
        if(seed!=="draft")expect(lang.completedModuleArgumentCollectionSeed(compiled,target!)).toBe(seed==="named");
        const idle=pickListenerCount();const request=await runAndWaitForPickStart();
        const result=request.graphSnapshot!.result;expect(request.targetProof?.multiplicity).toBe("multiple");
        if(seed==="named")expect(request.graphSnapshot!.session.draft.draftReferences).toEqual([]);
        const refs=[a,c].map(name=>result.candidateReferences.find(ref=>ref.base===name));expect(refs.every(Boolean)).toBe(true);
        const retired=waitForPickRetirement(idle);await emit(result);
        const wire=mocks.actualNativeRustProcess&&vi.spyOn(mocks.actualNativeRustProcess,"requestWithWireReceipt");
        try{await emit({...result,status:"confirmed",resultKind:"geometry",references:refs});await retired;if(native)expect(wire).toHaveBeenCalledTimes(0);}finally{wire?.mockRestore();}
        const replacement=`[${a}, ${c}]`,filled=source.slice(0,from)+replacement+source.slice(from+old.length);expect(doc.getText()).toBe(filled);expect(patches).toEqual([{from,to:from+old.length,text:replacement}]);
        const completed=await currentCompleted(filled),evaluation=evaluationPayloadToResult(await rust.evaluate(completed.document.elements,buildEvaluationOptions({compiledDocument:completed,evaluationLimitIndex:undefined})));
        expect(evaluation.errors).toEqual([]);expect([...evaluation.computedGeometry.values()].find(row=>row.name==="Out")).toMatchObject({kind:kind==="point"?"polyline":"joinedPath",length:kind==="point"?20:30});
        await undo();expect(doc.getText()).toBe(source);if(native){await redo();expect(doc.getText()).toBe(filled);}
      },undefined,undefined,lib,undefined,native?{nativeTransition:true}:undefined);
    },60000);

  it.each([false,true].flatMap(external=>["member","members forward","members reverse"].flatMap(seed=>["point","line","path"].flatMap(kind=>[false,true].map(native=>({external,seed,kind,native}))))))(
    "#2916 Module geometry-array argument $kind $seed external=$external native=$native",async({external,seed,kind,native})=>{
      const lib=["nui 1",`export module Shape(Ps:${kind}[]) {`,kind==="point"?"line Out=polyline(points:Ps)":"line Out=join(paths:Ps)","export { Out }","}"].join("\n");
      const definition=external?['import "./lib.nui" as lib']:lib.split("\n").slice(1).map(line=>line.replace("export module","module"));
      const [a,c]=kind==="point"?["A","C"]:["L1","L3"];
      const old=seed==="member"?`[${a},<?>]`:"[<?>,<?>]";
      const source=["nui 1",...definition,"point A=coordinate(x:0,y:0)","point B=coordinate(x:10,y:0)","point C=coordinate(x:20,y:0)",
        ...(kind==="point"?[]:["line L1=segment(start:A,end:B)","line L2=segment(start:B,end:C)","line L3=segment(start:B,end:(30,0))"]),`instance Work=${external?"lib::Shape":"Shape"}(Ps:${old})`].join("\n");
      const order=seed==="member"?[1]:seed==="members forward"?[0,1]:[1,0];
      await setupNative(source,source.indexOf("<?>"),"<?>",async({doc,editor,acknowledge,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentDraftAt,currentCompleted,rust,undo,redo})=>{
        let filled=source,last:number|undefined;
        const expected:typeof patches=[];
        const lang=await import("@nuinuicad/nui-language");
        for(const index of order){
          const markers=[...filled.matchAll(/<\?>/g)];
          const from=markers.length===2?markers[index]!.index:markers[0]!.index;
          const anchor=doc.positionAt(from),active=doc.positionAt(from+3);
          Object.assign(editor.selection,{anchor,active,start:anchor,end:active,isEmpty:false});editor.selections=[editor.selection];await acknowledge();
          const compiled=(await currentDraftAt(from)).compiled;
          const target=lang.queryDslReferencePickTarget({source:{normalizedSource:filled,sourceRevision:compiled.spans.sourceMap.sourceRevision},position:from,semantic:{compiled,sourceRevision:compiled.spans.sourceMap.sourceRevision}});
          expect(target&&lang.moduleArgumentDraftSourceAt(compiled,target)?.slot).toMatchObject({label:"Ps",geometryInterface:kind,multiplicity:"single",moduleArrayMemberIndex:index});
          const idle=pickListenerCount();const request=await runAndWaitForPickStart();expect(request.requestId).not.toBe(last);
          last=request.requestId;const result=request.graphSnapshot!.result;expect(request.targetProof?.multiplicity).toBe("single");
          const replacement=index===0?a:c,ref=result.candidateReferences.find(ref=>ref.base===replacement);expect(ref).toBeDefined();
          const retired=waitForPickRetirement(idle);await emit(result);
          const wire=mocks.actualNativeRustProcess&&vi.spyOn(mocks.actualNativeRustProcess,"requestWithWireReceipt");
          try{await emit({...result,status:"confirmed",resultKind:"geometry",references:[ref!]});await retired;if(native)expect(wire).toHaveBeenCalledTimes(0);}finally{wire?.mockRestore();}
          filled=filled.slice(0,from)+replacement+filled.slice(from+3);expected.push({from,to:from+3,text:replacement});
          expect(doc.getText()).toBe(filled);expect(patches).toEqual(expected);
        }
        const completed=await currentCompleted(filled),evaluation=evaluationPayloadToResult(await rust.evaluate(completed.document.elements,buildEvaluationOptions({compiledDocument:completed,evaluationLimitIndex:undefined})));
        expect(evaluation.errors).toEqual([]);expect([...evaluation.computedGeometry.values()].find(row=>row.name==="Out")).toMatchObject({kind:kind==="point"?"polyline":"joinedPath",length:kind==="point"?20:30});
        for(let i=0;i<order.length;i++)await undo();expect(doc.getText()).toBe(source);if(native){for(let i=0;i<order.length;i++)await redo();expect(doc.getText()).toBe(filled);}
      },undefined,undefined,lib,undefined,native?{nativeTransition:true}:undefined);
    },60000);
});

it.each(["saved graph","local argument"] as const)("#2949 registered display and Step share source argument ownership across Undo/Redo (%s)",async(mode)=>{
 const local=mode==="local argument";
 const source=local?["nui 1","point Twin = coordinate(x: 3, y: 4)","point Target = coordinate(x: 3(step: 2), y: 4)","line Follow = segment(start: Target, end: (20, 0))"].join("\n"):["nui 1",'import "./lib.nui" as lib',"instance Other = lib::Mark()",
 "const Twin: number = 3","const Size: number = 3(step: 2)","point Target = coordinate(x: Size, y: 4)",
 "line Follow = segment(start: Target, end: (20, 0))"].join("\n");
 const fixed=source.replace("3(step: 2)","5(step: 2)");
 await setupNative(source,source.indexOf("3(step"),"3",async({doc,editor,panel,host,patches,currentCompleted,undo,redo})=>{
   const {commandHandlerFor}=await import("./extensionTestFixture");
   panel.active=false;
   mocks.activeTextEditor=editor;
   mocks.activeTabInput=new mocks.TabInputText(doc.uri);
   const pickers:Array<{items:readonly vscode.QuickPickItem[]}>=[];
   mocks.createEvaluationResultPicker=()=>{
     const picker={items:[] as readonly vscode.QuickPickItem[],show:vi.fn(),hide:vi.fn(),dispose:vi.fn(),
       onDidAccept:()=>({dispose:()=>{}}),onDidHide:()=>({dispose:()=>{}})};
     pickers.push(picker);return picker as unknown as vscode.QuickPick<vscode.QuickPickItem>;
   };
   const select=(offset:number)=>{
     const p=doc.positionAt(offset);
     Object.assign(editor.selection,{anchor:p,active:p,start:p,end:p,isEmpty:true});
     editor.selections=[editor.selection];
   };
   const show=async(text:string,value:number)=>{
     if(local){
       const native=doc as unknown as vscode.TextDocument;
       await vi.waitFor(()=>expect(host.diagnosticsStateFor(native)).toMatchObject({status:"current",documentVersion:doc.version}));
     }else await currentCompleted(text);
     select(local?text.lastIndexOf("Target"):text.indexOf("Size: number"));
     const edits=patches.length;
     await commandHandlerFor("nuinuiCAD.showEvaluationResult")!();
     expect(pickers.at(-1)?.items.map(item=>item.label),JSON.stringify(pickers.at(-1)?.items)).toContain(local?`(${value}, 4)`:String(value));
     expect(doc.getText()).toBe(text);
     expect(patches).toHaveLength(edits);
   };
   await show(source,3);
   select(source.indexOf("3(step"));
   await commandHandlerFor("nuinuiCAD.stepSourceValueForward")!();
   expect(doc.getText()).toBe(fixed);
   expect(patches).toEqual([{from:source.indexOf("3(step"),to:source.indexOf("3(step")+1,text:"5"}]);
   await show(fixed,5);
   await undo();await show(source,3);
   await redo();await show(fixed,5);
 },undefined,undefined,undefined,undefined,{namespaceTransition:true});
});
