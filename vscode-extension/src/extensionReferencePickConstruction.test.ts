import {
  confirmRawCanvasIncarnation,
  documentFor,
  editorFor,
  emitDocumentChange,
  emitTabsChange,
  mockTabGroup,
  mocks,
  rawMessageHandlerFor,
  trackMock,
  type TestDocument
} from "./extensionTestFixture";
import { sourceReferenceText } from "../../src/model/moduleSemanticCandidateBoundary";
import type { ComputedGeometry } from "../../src/types/geometry";
import { buildEvaluationOptions } from "../../src/geometry/productionEvaluationContext";
import { prepareRustEvaluation } from "../../src/geometry/rustEvaluationRunner";

import { realpathSync } from "node:fs";
import { act,renderHook } from "@testing-library/react";
import * as vscode from "vscode";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, inject, it, vi } from "vitest";
import { isLastGoodDslDocument, type LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { type CompiledDslDocument } from "@nuinuicad/nui-language";
import { referencePickHoverForCanvasOption,startVscodeReferencePickCanvasSession } from "../../src/vscode/referencePickCanvasSession";
import { useVSCodeReferencePickSession } from "../../src/vscode/useVSCodeReferencePickSession";
import { evaluationPayloadToResult } from "../../src/geometry/evaluationPayload";
import { projectVscodeMultiDocumentCanvasRuntime } from "../../src/vscode/multiDocumentRuntimeTransport";
import type { EvaluationPayload } from "../../src/geometry/evaluationPayload";

import { documentMeasurementFixture, library, setupNative } from "./extensionReferencePickNativeFixture";

/** Corrupt the actual retained opening receipt, not a hypothetical future
 * confirmation evaluation which the authoring contract no longer requests. */
const corruptCurrentPickReceipt=(compiled:LastGoodDslDocument)=>{
  const input=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex,purpose:"canvas-authoring"}));
  const cached=mocks.actualNativeRustProcess!.reusableEvaluationWireReceipt(input.input);
  expect(cached).toBeDefined();
  const row=(cached!.receipt.payload as EvaluationPayload).computedGeometry.find(item=>item.kind==="point");
  if(row?.kind!=="point")throw Error("Expected native point receipt");
  row.x+=1e-12;
};


describe("#3013 common native publication evidence on a registered source edit", () => {
  it("observes real Rust publications for a saved graph without replacing the current admission", async()=>{
    const source=["nui 1",'import "./lib.nui" as lib',"module Part(dx:number) {",
      "point A=coordinate(x:dx,y:0)","point B=coordinate(x:dx+10,y:0)","point C=coordinate(x:dx,y:20)","point D=coordinate(x:dx+20,y:10)",
      "line Work=segment(start:A,end:B)",
      "curve Bend=bezier(start:C,end:D,startAngle:30,endAngle:180,startLength:3,endLength:3)",
      "line Seam=offset(sources:[Bend],distance:2,side:@left)",
      'text Label=label(text:"label",anchor:A+(1,2),size:3)',
      "point Reader=from(source:Work#end)","}","example {",
      "instance First=Part(dx:0)","instance Second=Part(dx:80)","instance Saved=lib::Mark()","}"].join("\n");
    const from=source.indexOf("end:B")+4;
    await setupNative(source,from,"B",async({doc,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo})=>{
      const compiled=await currentCompleted(source);
      const {prepareRustEvaluation}=await import("../../src/geometry/rustEvaluationRunner");
      const {observeRuntimePublication,compareObservedRuntimeReplay}=await import("../../src/geometry/runtimePublicationEvidence");
      const prepare=()=>prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
      const request={},a=prepare(),b=prepare(),current=()=>doc.getText()===source;
      const first=observeRuntimePublication(request,a,await rust.evaluateInput(a.input),current);
      const second=observeRuntimePublication(request,b,await rust.evaluateInput(b.input),current);
      expect(first.status).toBe("observed");expect(second.status).toBe("observed");
      if(first.status!=="observed"||second.status!=="observed")throw Error("Unobservable native frame: "+JSON.stringify([first,second]));
      expect(compareObservedRuntimeReplay(first.observation,second.observation)).toEqual({status:"repeatable"});
      expect(first.observation.result.errors).toEqual([]);
      expect(first.observation.result.computedGeometryValues?.size).toBeGreaterThan(0);
      expect(first.observation.result.instanceBaseGeometry?.size).toBeGreaterThan(1);
      const idle=pickListenerCount(),start=await runAndWaitForPickStart(),pick=start.graphSnapshot?.result;
      if(pick?.status!=="started")throw Error("Registered Pick not started");
      const reference=pick.candidateReferences.find(row=>sourceReferenceText(row,true)==="D");
      expect(reference).toBeDefined();
      const retired=waitForPickRetirement(idle);await emit(pick);await emit({...pick,status:"confirmed",resultKind:"geometry",references:[reference!]});await retired;
      const expected=source.slice(0,from)+"D"+source.slice(from+1);
      expect(doc.getText()).toBe(expected);expect(patches).toEqual([{from,to:from+1,text:"D"}]);
      expect(compareObservedRuntimeReplay(first.observation,second.observation)).toEqual({status:"stale-request"});
      const edited=await currentCompleted(expected);
      const editedInput=prepareRustEvaluation(edited.document.elements,buildEvaluationOptions({compiledDocument:edited,evaluationLimitIndex:undefined}));
      const evaluated=evaluationPayloadToResult(await rust.evaluateInput(editedInput.input));
      expect(evaluated.errors).toEqual([]);
      expect([...evaluated.computedGeometry.values()].filter(row=>row.kind==="point"&&row.name==="Reader").map(row=>row.kind==="point"&&[row.x,row.y])).toEqual([[20,10],[100,10]]);
      await undo();expect(doc.getText()).toBe(source);
    });
  });
});

describe("#2570 S2a registered transformCopy slot command (contract fixture)", () => {
  it.each(["valid","forged-before","forged-after","forged-witness","missing"] as const)(
    "#2916 occupied mirror list with real arithmetic discrepancy %s",async mode=>{
      const raw=["nui 1",'import "./lib.nui" as lib',"module Part(dx:number) {",
        "point A=coordinate(x:dx,y:0)","point B=coordinate(x:dx,y:20)",
        "const Guide:line=polar(start:A,angle:233,length:10)",
        "line Seed=segment(start:(3,3),end:(8,7))","namespace Seam {","line Extra=from(source:Guide)","}",
        "line Work=mirrorCopy(axis1:A,axis2:B,baseLines:[Seed])","point Keep=coordinate(x:99,y:8)",
        "}","example {","instance First=Part(dx:0)","instance Other=Part(dx:40)","instance Saved=lib::Mark()","}"].join("\n");
      const from=raw.indexOf("[Seed]"),selected="[Seed, Seam::Extra]";
      await setupNative(raw,from,"[Seed]",async({doc,run,replies,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo})=>{
        const compiled=await currentCompleted(raw),options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined});
        const {evaluateElements}=await import("../../src/geometry/evaluate"),{equalFinite}=await import("../../src/geometry/staticSegmentMoveEvidence");
        const reference=evaluateElements(compiled.document.elements,options),native=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,options));
        expect(native.errors).toEqual([]);
        expect(equalFinite(reference.computedGeometryValues,native.computedGeometryValues)).toBe(false);
        const idle=pickListenerCount();await run();
        const pick=await vi.waitFor(()=>{const result=replies().findLast(message=>message.type==="referencePickStartRequest")?.graphSnapshot?.result;if(result?.status!=="started")throw Error("Missing mirror list Pick");return result;});
        const refs=["Seed","Seam::Extra"].map(name=>pick.candidateReferences.find(ref=>sourceReferenceText(ref,true)===name));
        expect(refs.every(Boolean)).toBe(true);
        const retired=waitForPickRetirement(idle);await emit(pick);
        const original=mocks.evaluateRust;let calls=0;
        try{
          mocks.evaluateRust=async input=>{
            const real=await rust.evaluateInput(input);calls++;
            if(mode==="missing"&&calls===1)return {...real,computedGeometryValues:real.computedGeometryValues?.slice(1)};
            if((mode==="forged-before"&&calls===1)||(mode==="forged-after"&&calls===3)||(mode==="forged-witness"&&calls===2)){
              const rows=real.computedGeometryValues!;
              const row=rows.find(value=>value.value.kind==="line")!;
              const lineValue=row.value;
              if(lineValue.kind!=="line")throw Error("missing line publication");
              return {...real,computedGeometryValues:rows.map(value=>value===row?{...row,value:{...lineValue,length:lineValue.length+1e-12}}:value)};
            }
            return real;
          };
          await emit({...pick,status:"confirmed",resultKind:"geometry",references:refs.map(ref=>ref!)});await retired;
          if(mode!=="valid"){
            expect(doc.getText()).toBe(raw);expect(patches).toEqual([]);
            expect(calls).toBe(mode==="missing"?1:mode==="forged-after"?4:2);
          }else{
            const expected=raw.slice(0,from)+selected+raw.slice(from+6);
            expect(doc.getText()).toBe(expected);expect(patches).toEqual([{from,to:from+6,text:selected}]);expect(calls).toBe(4);
            const completed=await currentCompleted(expected);
            const result=evaluationPayloadToResult(await rust.evaluate(completed.document.elements,buildEvaluationOptions({compiledDocument:completed,evaluationLimitIndex:undefined})));
            expect(result.errors).toEqual([]);
            expect([...result.mirrorCopyPreviews!.values()].map(preview=>preview.groups.length)).toEqual([2,2]);
            await undo();expect(doc.getText()).toBe(raw);
          }
        }finally{mocks.evaluateRust=original;}
      });
    });

  it.each([false,true].flatMap(saved=>[false,true].map(related=>({saved,related}))))(
    "#2916 ordinary completed operand in recipe-bearing Module related=$related saved=$saved",async({related,saved})=>{
      const raw=["nui 1",...(saved?['import "./lib.nui" as lib']:[]),"module Part(dx:number) {",
        "point A=coordinate(x:dx,y:0)","point B=coordinate(x:dx+10,y:0)","point C=coordinate(x:dx,y:20)","point D=coordinate(x:dx+30,y:10)",
        "line Work=segment(start:A,end:B)","line Spare=segment(start:C,end:D)",
        related?"move Work(from:A,to:C)":"move Spare(from:C,to:A)",
        "point Reader=from(source:Work#end)","point Keep=coordinate(x:99,y:8)",
        "}","example {","instance First=Part(dx:0)","instance Other=Part(dx:80)",...(saved?["instance Saved=lib::Mark()"]:[]),"}"].join("\n");
      const from=raw.indexOf("end:B")+4;
      await setupNative(raw,from,"B",async({doc,run,replies,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo})=>{
        const compiled=await currentCompleted(raw);
        expect(compiled.runtimeTransformationRecipes?.length).toBeGreaterThan(0);
        const old=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
        expect(old.errors).toEqual([]);
        const idle=pickListenerCount();await run();
        const pick=await vi.waitFor(()=>{const result=replies().findLast(message=>message.type==="referencePickStartRequest")?.graphSnapshot?.result;if(result?.status!=="started")throw Error("Missing recipe-bearing ordinary Pick");return result;});
        const ref=pick.candidateReferences.find(candidate=>sourceReferenceText(candidate,true)==="D");expect(ref).toBeDefined();
        const retired=waitForPickRetirement(idle);await emit(pick);await emit({...pick,status:"confirmed",resultKind:"geometry",references:[ref!]});await retired;
        const expected=raw.slice(0,from)+"D"+raw.slice(from+1);expect(doc.getText()).toBe(expected);expect(patches).toEqual([{from,to:from+1,text:"D"}]);
        const completed=await currentCompleted(expected),ev=evaluationPayloadToResult(await rust.evaluate(completed.document.elements,buildEvaluationOptions({compiledDocument:completed,evaluationLimitIndex:undefined})));
        expect(ev.errors).toEqual([]);
        expect([...ev.computedGeometry.values()].flatMap(row=>row.name==="Reader"&&row.kind==="point"?[row.y]:[])).toEqual([related?30:10,related?30:10]);
        expect([...ev.computedGeometry.values()].filter(row=>row.name==="Spare")).toEqual([...old.computedGeometry.values()].filter(row=>row.name==="Spare"));
        await undo();expect(doc.getText()).toBe(raw);
      });
    });

  it.each([false,true].flatMap(saved=>[false,true].map(related=>({saved,related}))))(
    "#2916 numeric property in recipe-bearing Module related=$related saved=$saved",async({related,saved})=>{
      const raw=["nui 1",...(saved?['import "./lib.nui" as lib']:[]),"module Part(dx:number) {",
        "point A=coordinate(x:dx,y:0)","point C=coordinate(x:dx,y:20)",
        "line Guide=segment(start:(0,0),end:(0,15))",
        "line Work=polar(start:A,angle:0,length:10)","line Spare=segment(start:(2,30),end:(6,35))",
        related?"move Work(from:A,to:C)":"move Spare(from:C,to:A)",
        "point Reader=from(source:Work#end)","point Keep=coordinate(x:99,y:8)",
        "}","example {","instance First=Part(dx:0)","instance Other=Part(dx:80)",...(saved?["instance Saved=lib::Mark()"]:[]),"}"].join("\n");
      const from=raw.indexOf("angle:0")+6,replacement="Guide#startAngleDeg";
      await setupNative(raw,from,"0",async({doc,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo,redo})=>{
        const compiled=await currentCompleted(raw);expect(compiled.runtimeTransformationRecipes?.length).toBeGreaterThan(0);
        const idle=pickListenerCount();const request=await runAndWaitForPickStart();const pick=request.graphSnapshot!.result;
        const ref=pick.numericCandidates?.find(candidate=>sourceReferenceText(candidate.reference,true)==="Guide"&&candidate.properties.includes("startAngleDeg"));expect(ref).toBeDefined();
        const retired=waitForPickRetirement(idle);await emit(pick);
        const wire=vi.spyOn(mocks.actualNativeRustProcess!,"requestWithWireReceipt");
        try{await emit({...pick,status:"confirmed",resultKind:"numericProperty",reference:ref!.reference,property:"startAngleDeg"});await retired;expect(wire).toHaveBeenCalledTimes(0);}finally{wire.mockRestore();}
        const expected=raw.slice(0,from)+replacement+raw.slice(from+1);expect(doc.getText()).toBe(expected);expect(patches).toEqual([{from,to:from+1,text:replacement}]);
        const completed=await currentCompleted(expected),ev=evaluationPayloadToResult(await rust.evaluate(completed.document.elements,buildEvaluationOptions({compiledDocument:completed,evaluationLimitIndex:undefined})));
        expect(ev.errors).toEqual([]);
        expect([...ev.computedGeometry.values()].flatMap(row=>row.name==="Reader"&&row.kind==="point"?[row.y]:[])).toEqual([related?30:10,related?30:10]);
        await undo();expect(doc.getText()).toBe(raw);await redo();expect(doc.getText()).toBe(expected);
      },undefined,undefined,undefined,undefined,{nativeTransition:true});
    },60000);

  it.each([false,true].flatMap(saved=>[false,true].flatMap(related=>["valid",...(related&&!saved?["missing-stage","forged-retained"]:[])].map(mode=>({saved,related,mode})))))(
    "#2916 ordinary draft operand in recipe-bearing Module related=$related saved=$saved $mode",async({related,saved,mode})=>{
      const raw=["nui 1",...(saved?['import "./lib.nui" as lib']:[]),"module Part(dx:number) {",
        "point A=coordinate(x:dx,y:0)","point C=coordinate(x:dx,y:20)","point D=coordinate(x:dx+30,y:10)",
        "line Work=segment(start:A,end:<?>)","line Spare=segment(start:C,end:D)",
        related?"move Work(from:A,to:C)":"move Spare(from:C,to:A)",
        "point Reader=from(source:Work#end)","point Keep=coordinate(x:99,y:8)",
        "}","example {","instance First=Part(dx:0)","instance Other=Part(dx:80)",...(saved?["instance Saved=lib::Mark()"]:[]),"}"].join("\n");
      const from=raw.indexOf("<?>");
      await setupNative(raw,from,"<?>",async({doc,run,replies,emit,patches,pickListenerCount,waitForPickRetirement,currentDraftAt,currentCompleted,rust,undo})=>{
        const draft=await currentDraftAt(from),lang=await import("@nuinuicad/nui-language");
        const target=lang.queryDslReferencePickTarget({source:{normalizedSource:raw,sourceRevision:draft.compiled.spans.sourceMap.sourceRevision},position:from,semantic:{compiled:draft.compiled,sourceRevision:draft.compiled.spans.sourceMap.sourceRevision}});
        expect(target&&lang.ordinaryConstructionDraftSource(draft.compiled,target)).toMatchObject({label:"end"});
        const idle=pickListenerCount();await run();
        const pick=await vi.waitFor(()=>{const result=replies().findLast(message=>message.type==="referencePickStartRequest")?.graphSnapshot?.result;if(result?.status!=="started")throw Error("Missing recipe-bearing draft Pick");return result;});
        const ref=pick.candidateReferences.find(candidate=>sourceReferenceText(candidate,true)==="D");expect(ref).toBeDefined();
        const retired=waitForPickRetirement(idle);await emit(pick);
        const original=mocks.evaluateRust;let forged=false;
        try{
          mocks.evaluateRust=async input=>{
            const real=await rust.evaluateInput(input);
            if(forged||mode==="valid"||!input.elements.some(element=>element.name==="Work"))return real;
            forged=true;
            if(mode==="missing-stage")return {...real,transformationStageGeometry:real.transformationStageGeometry?.slice(1)};
            const keep=real.computedGeometry.find(row=>row.name==="Keep"&&row.kind==="point")!;
            const change=(row:ComputedGeometry):ComputedGeometry=>row.elementId===keep.elementId&&row.kind==="point"?{...row,x:row.x+1e-12}:row;
            return {...real,computedGeometry:real.computedGeometry.map(change),preMutationGeometry:real.preMutationGeometry?.map(change),
              instanceBaseGeometry:real.instanceBaseGeometry?.map(base=>({...base,geometry:base.geometry.map(change)}))};
          };
          await emit({...pick,status:"confirmed",resultKind:"geometry",references:[ref!]});await retired;
        }finally{mocks.evaluateRust=original;}
        if(mode!=="valid"){expect(forged).toBe(true);expect(patches).toEqual([]);expect(doc.getText()).toBe(raw);return;}
        const expected=raw.slice(0,from)+"D"+raw.slice(from+3);expect(doc.getText()).toBe(expected);expect(patches).toEqual([{from,to:from+3,text:"D"}]);
        const completed=await currentCompleted(expected),ev=evaluationPayloadToResult(await rust.evaluate(completed.document.elements,buildEvaluationOptions({compiledDocument:completed,evaluationLimitIndex:undefined})));
        expect(ev.errors).toEqual([]);
        expect([...ev.computedGeometry.values()].flatMap(row=>row.name==="Reader"&&row.kind==="point"?[row.y]:[])).toEqual([related?30:10,related?30:10]);
        await undo();expect(doc.getText()).toBe(raw);
      });
    });

  it.each([false,true].flatMap(saved=>["single","forward","reverse"].map(order=>({saved,order}))))(
    "#2916 multi-target recipe draft release $order saved=$saved",async({saved,order})=>{
      const raw=["nui 1",...(saved?['import "./lib.nui" as lib']:[]),"module Part(dx:number) {",
        "point A=coordinate(x:dx,y:0)","point C=coordinate(x:dx,y:20)",
        "point D=coordinate(x:dx+30,y:10)","point E=coordinate(x:dx+40,y:13)",
        "line Work=segment(start:A,end:<?>)",`line Spare=segment(start:C,end:${order==="single"?"E":"<?>"} )`,
        "move [Work, Spare](from:A,to:C)","point Reader=from(source:Work#end)","point ExtraReader=from(source:Spare#end)",
        "point Keep=coordinate(x:99,y:8)","}","example {","instance First=Part(dx:0)","instance Other=Part(dx:80)",...(saved?["instance Saved=lib::Mark()"]:[]),"}"].join("\n");
      const first=order==="reverse"?raw.lastIndexOf("<?>"):raw.indexOf("<?>");
      await setupNative(raw,first,"<?>",async({doc,editor,run,replies,emit,patches,pickListenerCount,waitForPickRetirement,currentDraftAt,currentCompleted,rust,undo,acknowledge})=>{
        let text=raw,previous:number|undefined;
        const edits=order==="single"?[["Work","D"]]:order==="reverse"?[["Spare","E"],["Work","D"]]:[["Work","D"],["Spare","E"]];
        for(const [name,replacement] of edits){
          const from=text.indexOf("<?>",text.indexOf(" "+name+"=")),to=from+3;
          const start=doc.positionAt(from),end=doc.positionAt(to);Object.assign(editor.selection,{anchor:start,active:end,start,end,isEmpty:false});editor.selections=[editor.selection];
          await acknowledge();const draft=await currentDraftAt(from);
          const projected=draft.compiled.unassignedReferenceDraft!.compiled;
          expect(projected.document?.elements.filter(element=>["Work","Spare","Reader","ExtraReader"].includes(element.name))).toEqual([]);
          const idle=pickListenerCount();await run();
          const req=await vi.waitFor(()=>{const m=replies().findLast(message=>message.type==="referencePickStartRequest");if(m?.requestId===previous||m?.graphSnapshot?.result.status!=="started")throw Error("Missing multi-target recipe draft Pick");return m;});
          previous=req.requestId;
          const pick=req.graphSnapshot!.result,ref=pick.candidateReferences.find(candidate=>sourceReferenceText(candidate,true)===replacement);expect(ref).toBeDefined();
          const retired=waitForPickRetirement(idle);await emit(pick);await emit({...pick,status:"confirmed",resultKind:"geometry",references:[ref!]});await retired;
          text=text.slice(0,from)+replacement+text.slice(to);expect(doc.getText()).toBe(text);expect(patches.at(-1)).toEqual({from,to,text:replacement});
        }
        const completed=await currentCompleted(text),ev=evaluationPayloadToResult(await rust.evaluate(completed.document.elements,buildEvaluationOptions({compiledDocument:completed,evaluationLimitIndex:undefined})));
        expect(ev.errors).toEqual([]);
        expect([...ev.computedGeometry.values()].flatMap(row=>row.name==="Reader"&&row.kind==="point"?[row.y]:[])).toEqual([30,30]);
        expect([...ev.computedGeometry.values()].flatMap(row=>row.name==="ExtraReader"&&row.kind==="point"?[row.y]:[])).toEqual([33,33]);
        for(let i=0;i<edits.length;i++)await undo();expect(doc.getText()).toBe(raw);
      });
    });

  it.each(["null-forged","angle-forged","null-control","angle-control"] as const)(
    "#2916 short construction publication cannot bypass its exact native witness %s",async mode=>{
      const tiny=mode.startsWith("null");
      const raw=["nui 1",'import "./lib.nui" as lib',"module Part() {","point A=coordinate(x:0,y:0)","point B=coordinate(x:10,y:0)",
        `point C=coordinate(x:${tiny?"0.00000000104":"0.00000001"},y:0)`,"line Work=segment(start:A,end:B)",
        "point Keep=coordinate(x:99,y:8)","export { Keep }","}","example {","instance First=Part()","instance Other=Part()","instance Saved=lib::Mark()","}"].join("\n");
      const from=raw.indexOf("end:B")+4;
      await setupNative(raw,from,"B",async({doc,run,replies,emit,patches,pickListenerCount,waitForPickRetirement,rust,currentCompleted,undo})=>{
        const idle=pickListenerCount();await run();
        const pick=await vi.waitFor(()=>{const result=replies().findLast(message=>message.type==="referencePickStartRequest")?.graphSnapshot?.result;if(result?.status!=="started")throw Error("Missing Pick");return result;});
        const ref=pick.candidateReferences.find(candidate=>sourceReferenceText(candidate,true)==="C");expect(ref).toBeDefined();
        const retired=waitForPickRetirement(idle);await emit(pick);
        const original=mocks.evaluateRust;let calls=0,forged=false;
        try{
          mocks.evaluateRust=async input=>{
            const real=await rust.evaluateInput(input);
            if(++calls!==2||mode.endsWith("control"))return real;
            const change=(row:ComputedGeometry):ComputedGeometry=>{
              if(row.name!=="Work"||row.kind!=="line")return row;
              expect(row.startAngleDeg).toBe(0);forged=true;
              if(tiny)return {...row,end:{...row.end,x:0.96e-9},length:0.96e-9,startAngleDeg:null,endAngleDeg:null,startTangentAngleDeg:null,endTangentAngleDeg:null};
              const end={...row.end,y:9e-11},startAngleDeg=Math.atan2(end.y,end.x)*180/Math.PI,endAngleDeg=startAngleDeg+180;
              return {...row,end,length:Math.hypot(end.x,end.y),startAngleDeg,endAngleDeg,startTangentAngleDeg:startAngleDeg,endTangentAngleDeg:endAngleDeg};
            };
            return {...real,computedGeometry:real.computedGeometry.map(change),preMutationGeometry:real.preMutationGeometry?.map(change),
              instanceBaseGeometry:real.instanceBaseGeometry?.map(base=>({...base,geometry:base.geometry.map(change)}))};
          };
          await emit({...pick,status:"confirmed",resultKind:"geometry",references:[ref!]});await retired;
        }finally{mocks.evaluateRust=original;}
        if(mode.endsWith("forged")){
          expect(forged).toBe(true);expect(doc.getText()).toBe(raw);expect(patches).toEqual([]);
          expect(calls).toBe(tiny?2:3);
        }else{
          expect(forged).toBe(false);const expected=raw.slice(0,from)+"C"+raw.slice(from+1);
          expect(doc.getText()).toBe(expected);expect(patches).toEqual([{from,to:from+1,text:"C"}]);
          const completed=await currentCompleted(expected),result=evaluationPayloadToResult(await rust.evaluate(completed.document.elements,buildEvaluationOptions({compiledDocument:completed,evaluationLimitIndex:undefined})));
          expect(result.errors).toEqual([]);
          expect([...result.computedGeometry.values()].flatMap(row=>row.name==="Work"&&row.kind==="line"?[row.startAngleDeg]:[])).toEqual([0,0]);
          await undo();expect(doc.getText()).toBe(raw);
        }
      });
    });

  it.each(["root","example","module"].flatMap(scope=>[false,true].flatMap(saved=>["move","mirrorMove","reverse","multi-add","multi-remove"].flatMap(operation=>[false,true].map(native=>({scope,saved,operation,native}))))))(
    "#2916 completed stage header $operation $scope saved=$saved native=$native",async({scope,saved,operation,native})=>{
      const header=operation==="multi-remove"?"[L, R]":operation==="multi-add"||operation==="move"||operation==="mirrorMove"?"[L]":"L";
      const op=operation.startsWith("multi")?"move":operation;
      const replacement=operation==="multi-add"?"[L, R]":operation==="multi-remove"?"[R]":op==="reverse"?"R":"[R]";
      const body=["point A=coordinate(x:0,y:0)","point B=coordinate(x:0,y:10)",
        "line L=segment(start:(0,0),end:(10,0))","line R=segment(start:(0,20),end:(10,20))",
        `${op} ${header}(${op==="move"?"from:A,to:B":op==="mirrorMove"?"axis1:A,axis2:B":""})`,"point Keep=coordinate(x:99,y:8)"];
      const raw=["nui 1",...(saved?['import "./lib.nui" as lib']:[]),...(scope==="module"?["module Part() {",...body,"}","example {","instance First=Part()","instance Other=Part()"]:
        scope==="example"?["example {",...body]:body),...(saved?["instance Saved=lib::Mark()"]:[]),...(scope!=="root"?["}"]:[])].join("\n");
      const from=raw.indexOf(op+" "+header)+op.length+1;
      await setupNative(raw,from,header,async({doc,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo,redo})=>{
        const lang=await import("@nuinuicad/nui-language"),compiled=await currentCompleted(raw);
        const target=lang.queryDslReferencePickTarget({source:{normalizedSource:raw,sourceRevision:compiled.spans.sourceMap.sourceRevision},position:from,semantic:{compiled,sourceRevision:compiled.spans.sourceMap.sourceRevision}});
        expect(target&&lang.completedStageHeaderSourceForTarget(compiled,target)).not.toBeNull();
        expect(target&&lang.occupiedConstructionPickSource(compiled,target)).toMatchObject({slotKind:"stageHeader"});
        const idle=pickListenerCount();const req=await runAndWaitForPickStart();
        const pick=req.graphSnapshot!.result;
        const refs=(operation==="multi-add"?["L","R"]:["R"]).map(name=>pick.candidateReferences.find(candidate=>sourceReferenceText(candidate,true)===name));
        expect(refs.every(Boolean)).toBe(true);
        const retired=waitForPickRetirement(idle);await emit(pick);
        const actualWire=mocks.actualNativeRustProcess&&vi.spyOn(mocks.actualNativeRustProcess,"requestWithWireReceipt");
        try{await emit({...pick,status:"confirmed",resultKind:"geometry",references:refs.map(ref=>ref!)});await retired;
          if(native)expect(actualWire).toHaveBeenCalledTimes(0);
        }finally{actualWire?.mockRestore();}
        const expected=raw.slice(0,from)+replacement+raw.slice(from+header.length);expect(doc.getText()).toBe(expected);expect(patches).toEqual([{from,to:from+header.length,text:replacement}]);
        const completed=await currentCompleted(expected),ev=evaluationPayloadToResult(await rust.evaluate(completed.document.elements,buildEvaluationOptions({compiledDocument:completed,evaluationLimitIndex:undefined})));
        expect(ev.errors).toEqual([]);
        const left=[...ev.computedGeometry.values()].filter(row=>row.name==="L"),right=[...ev.computedGeometry.values()].filter(row=>row.name==="R");
        expect(left).toHaveLength(scope==="module"?2:1);expect(right).toHaveLength(left.length);
        for(const row of left)expect(row).toMatchObject({kind:"line",start:{x:0,y:operation==="multi-add"?10:0},end:{x:10,y:operation==="multi-add"?10:0}});
        for(const row of right)expect(row).toMatchObject(op==="move"?{kind:"line",start:{x:0,y:30},end:{x:10,y:30}}:op==="mirrorMove"?{kind:"line",start:{x:0,y:20},end:{x:-10,y:20}}:{kind:"line",start:{x:10,y:20},end:{x:0,y:20}});
        await undo();expect(doc.getText()).toBe(raw);if(native){await redo();expect(doc.getText()).toBe(expected);}
      },undefined,undefined,undefined,undefined,native?{nativeTransition:true}:undefined);
    },60000);

  it.each(["root","example","module"].flatMap(scope=>[false,true].flatMap(saved=>["edge","extend"].flatMap(operation=>[false,true].map(native=>({scope,saved,operation,native}))))))(
    "#2916 completed endpoint stage header $operation $scope saved=$saved native=$native",async({scope,saved,operation,native})=>{
      const edge=operation==="edge",header=edge?"[L#end, V#start]":"L#end",replacement=edge?"[R#end, V#start]":"R#end";
      const body=["point D=coordinate(x:25,y:0)","line L=segment(start:(0,0),end:(10,0))",
        edge?"line R=segment(start:(0,5),end:(20,5))":"line R=segment(start:(2,0),end:(8,0))",
        "line V=segment(start:(8,-8),end:(8,15))",
        `${operation} ${header}(${edge?"index:0":"to:D"})`,"point Keep=coordinate(x:99,y:8)"];
      const raw=["nui 1",...(saved?['import "./lib.nui" as lib']:[]),...(scope==="module"?["module Part() {",...body,"}","example {","instance First=Part()","instance Other=Part()"]:
        scope==="example"?["example {",...body]:body),...(saved?["instance Saved=lib::Mark()"]:[]),...(scope!=="root"?["}"]:[])].join("\n");
      const from=raw.indexOf(operation+" "+header)+operation.length+1;
      await setupNative(raw,from,header,async({doc,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo,redo})=>{
        const lang=await import("@nuinuicad/nui-language"),compiled=await currentCompleted(raw);
        const target=lang.queryDslReferencePickTarget({source:{normalizedSource:raw,sourceRevision:compiled.spans.sourceMap.sourceRevision},position:from,semantic:{compiled,sourceRevision:compiled.spans.sourceMap.sourceRevision}});
        expect(target&&lang.completedStageHeaderSourceForTarget(compiled,target)).not.toBeNull();
        const idle=pickListenerCount();const req=await runAndWaitForPickStart();
        const pick=req.graphSnapshot!.result,refs=(edge?["R#end","V#start"]:["R#end"]).map(name=>pick.candidateReferences.find(candidate=>sourceReferenceText(candidate,true)===name));expect(refs.every(Boolean)).toBe(true);
        const retired=waitForPickRetirement(idle);await emit(pick);
        const actualWire=mocks.actualNativeRustProcess&&vi.spyOn(mocks.actualNativeRustProcess,"requestWithWireReceipt");
        try{await emit({...pick,status:"confirmed",resultKind:"geometry",references:refs.map(ref=>ref!)});await retired;
          if(native)expect(actualWire).toHaveBeenCalledTimes(0);
        }finally{actualWire?.mockRestore();}
        const expected=raw.slice(0,from)+replacement+raw.slice(from+header.length);expect(doc.getText()).toBe(expected);expect(patches).toEqual([{from,to:from+header.length,text:replacement}]);
        const completed=await currentCompleted(expected),ev=evaluationPayloadToResult(await rust.evaluate(completed.document.elements,buildEvaluationOptions({compiledDocument:completed,evaluationLimitIndex:undefined})));
        expect(ev.errors).toEqual([]);
        const left=[...ev.computedGeometry.values()].filter(row=>row.name==="L"),right=[...ev.computedGeometry.values()].filter(row=>row.name==="R"),vertical=[...ev.computedGeometry.values()].filter(row=>row.name==="V");
        expect(left).toHaveLength(scope==="module"?2:1);expect(right).toHaveLength(left.length);
        for(const row of left)expect(row).toMatchObject({kind:"line",end:{x:10,y:0}});
        for(const row of right)expect(row).toMatchObject(edge?{kind:"line",end:{x:8,y:5}}:{kind:"line",end:{x:25,y:0}});
        if(edge)for(const row of vertical)expect(row).toMatchObject({kind:"line",start:{x:8,y:5}});
        await undo();expect(doc.getText()).toBe(raw);if(native){await redo();expect(doc.getText()).toBe(expected);}
      },undefined,undefined,undefined,undefined,native?{nativeTransition:true}:undefined);
    },60000);

  it.each([false,true].flatMap(saved=>["extend","edge","offpath"].flatMap(operation=>[false,true].map(native=>({saved,operation,native})))))(
    "#2916 registered public stage header $operation saved=$saved native=$native",async({saved,operation,native})=>{
      const extend=operation!=="edge";
      const local=["module Maker() {",operation==="offpath"?"line Edge=segment(start:(5,5),end:(18,5))":"line Edge=segment(start:(5,0),end:(18,0))","export { Edge: Edge }","}"];
      const raw=["nui 1",...(saved?['import "./lib.nui" as lib']:local),
        saved?"instance Use=lib::Maker()":"instance Use=Maker()","line A=segment(start:(0,0),end:(20,0))","line B=segment(start:(15,-10),end:(15,15))",
        ...(saved?["instance Saved=lib::Mark()"]:[]),
        extend?"extend A#end(to:(25,0))":"edge [A#end, B#start](index:0)"].join("\n");
      const old="A#end",next="Use.Edge#end",from=raw.lastIndexOf(old);
      await setupNative(raw,from+1,old,async({doc,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo,host,editor,acknowledge})=>{
        const idle=pickListenerCount();const req=await runAndWaitForPickStart();
        const pick=req.graphSnapshot!.result,selected=pick.candidateReferences.find(ref=>sourceReferenceText(ref,true)===next);expect(selected).toBeDefined();
        const validate=native?trackMock(vi.spyOn(host,"verifyCompletedReferencePickAuthoringEdit")):trackMock(vi.spyOn(host,"verifyOccupiedConstructionReferencePickCompletion"));
        const whole=!extend&&req.targetProof?.oldText==="[A#end, B#start]";
        const fixed=whole?pick.candidateReferences.find(ref=>sourceReferenceText(ref,true)==="B#start"):undefined;
        if(whole)expect(fixed).toBeDefined();
        const retired=waitForPickRetirement(idle);await emit(pick);
        const actualWire=mocks.actualNativeRustProcess&&vi.spyOn(mocks.actualNativeRustProcess,"requestWithWireReceipt");
        try{await emit({...pick,status:"confirmed",resultKind:"geometry",references:whole?[selected!,fixed!]:[selected!]});await retired;
          if(native)expect(actualWire).toHaveBeenCalledTimes(0);
        }finally{actualWire?.mockRestore();}
        expect(await validate.mock.results.at(-1)?.value).toBe(native||operation!=="offpath");
        if(operation==="offpath"&&!native){expect(doc.getText()).toBe(raw);expect(patches).toEqual([]);return;}
        const expected=raw.slice(0,from)+next+raw.slice(from+old.length);expect(doc.getText()).toBe(expected);expect(patches).toEqual([whole?{from:from-1,to:from-1+"[A#end, B#start]".length,text:"[Use.Edge#end, B#start]"}:{from,to:from+old.length,text:next}]);
        const compiled=await currentCompleted(expected),ev=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
        if(operation==="offpath"){expect(ev.errors.length).toBeGreaterThan(0);}
        else{expect(ev.errors).toEqual([]);expect(compiled.typedDependencyGraph?.transformationPlans.some(plan=>plan.ownerIds.some(id=>ev.computedGeometry.get(id)?.name==="Edge"))).toBe(true);}
        const anchor=doc.positionAt(from+1);Object.assign(editor.selection,{anchor,active:anchor,start:anchor,end:anchor,isEmpty:true});editor.selections=[editor.selection];await acknowledge();
        const reopenedIdle=pickListenerCount();const reopened=await runAndWaitForPickStart();expect(reopened.requestId).not.toBe(req.requestId);
        const result=reopened.graphSnapshot!.result,original=result.candidateReferences.find(ref=>sourceReferenceText(ref,true)===old);expect(original).toBeDefined();
        const kept=whole?result.candidateReferences.find(ref=>sourceReferenceText(ref,true)==="B#start"):undefined;
        if(whole)expect(kept).toBeDefined();
        const again=waitForPickRetirement(reopenedIdle);await emit(result);await emit({...result,status:"confirmed",resultKind:"geometry",references:whole?[original!,kept!]:[original!]});await again;
        expect(await validate.mock.results.at(-1)?.value).toBe(true);expect(doc.getText()).toBe(raw);
        await undo();expect(doc.getText()).toBe(expected);await undo();expect(doc.getText()).toBe(raw);
      },undefined,undefined,library+"\nexport "+local.join("\n")+"\n",undefined,native?{nativeTransition:true}:undefined);
    },60000);
  it.each(["missing-stage","forged-retained","stale-saved"] as const)("#2916 completed stage header refuses %s",async mode=>{
    const raw=["nui 1",'import "./lib.nui" as lib',"module Part() {","point A=coordinate(x:0,y:0)","point B=coordinate(x:0,y:10)",
      "line L=segment(start:(0,0),end:(10,0))","line R=segment(start:(0,20),end:(10,20))","move [L](from:A,to:B)",
      "point Keep=coordinate(x:99,y:8)","}","example {","instance First=Part()","instance Other=Part()","instance Saved=lib::Mark()","}"].join("\n");
    const from=raw.indexOf("[L]");
    await setupNative(raw,from,"[L]",async({doc,run,replies,emit,patches,pickListenerCount,waitForPickRetirement,rust,savedPath})=>{
      const idle=pickListenerCount();await run();const req=await vi.waitFor(()=>{const m=replies().findLast(item=>item.type==="referencePickStartRequest");if(m?.graphSnapshot?.result.status!=="started")throw Error("No completed stage header Pick");return m;});
      const pick=req.graphSnapshot!.result,ref=pick.candidateReferences.find(candidate=>sourceReferenceText(candidate,true)==="R");expect(ref).toBeDefined();
      const retired=waitForPickRetirement(idle);await emit(pick);
      const original=mocks.evaluateRust;let calls=0,exercised=false;
      try{
        mocks.evaluateRust=async input=>{
          const real=await rust.evaluateInput(input);if(++calls!==2)return real;
          exercised=true;
          if(mode==="stale-saved"){await writeFile(savedPath,library+"\n// changed");return real;}
          if(mode==="missing-stage")return {...real,transformationStageGeometry:real.transformationStageGeometry?.slice(1)};
          const keep=real.computedGeometry.find(row=>row.name==="Keep"&&row.kind==="point")!;
          const change=(row:ComputedGeometry):ComputedGeometry=>row.elementId===keep.elementId&&row.kind==="point"?{...row,x:row.x+1e-12}:row;
          return {...real,computedGeometry:real.computedGeometry.map(change),preMutationGeometry:real.preMutationGeometry?.map(change),
            instanceBaseGeometry:real.instanceBaseGeometry?.map(base=>({...base,geometry:base.geometry.map(change)}))};
        };
        await emit({...pick,status:"confirmed",resultKind:"geometry",references:[ref!]});await retired;
        expect(exercised).toBe(true);expect(doc.getText()).toBe(raw);expect(patches).toEqual([]);
      }finally{mocks.evaluateRust=original;}
    });
  });

  it.each([false,true].flatMap(saved=>["move","mirrorMove","extend"].flatMap(op=>[false,true].map(native=>({saved,op,native})))))(
    "#2916 completed named stage point across path targets $op saved=$saved native=$native",async({saved,op,native})=>{
      const extend=op==="extend",old=extend?"B":op==="move"?"B":"B",key=extend?"to":op==="move"?"to":"axis2";
      const raw=["nui 1",...(saved?['import "./lib.nui" as lib']:[]),"module Part() {",
        "point A=coordinate(x:0,y:0)",
        extend?"point B=coordinate(x:20,y:0)":"point B=coordinate(x:0,y:10)",
        extend?"point C=offset(from:B,dx:10,dy:0)":op==="move"?"point C=offset(from:A,dx:5,dy:20)":"point C=offset(from:A,dx:10,dy:0)",
        extend?"curve Work=bezier(start:(0,0),end:(10,0),startAngle:0,startLength:3,endAngle:180,endLength:3)":
          "curve Work=bezier(start:(2,4),end:(10,8),startAngle:0,startLength:3,endAngle:180,endLength:3)",
        "line Spare=segment(start:(0,15),end:(8,15))",
        extend?"extend Work#end(to:B)":op==="move"?"move [Work, Spare](from:A,to:B)":"mirrorMove [Work, Spare](axis1:A,axis2:B)",
        "point Keep=coordinate(x:99,y:8)","}","example {","instance First=Part()","instance Other=Part()",...(saved?["instance Saved=lib::Mark()"]:[]),"}"].join("\n");
      const from=raw.lastIndexOf(key+":"+old)+key.length+1;
      await setupNative(raw,from,old,async({doc,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo,redo})=>{
        const lang=await import("@nuinuicad/nui-language"),compiled=await currentCompleted(raw);
        const target=lang.queryDslReferencePickTarget({source:{normalizedSource:raw,sourceRevision:compiled.spans.sourceMap.sourceRevision},position:from,semantic:{compiled,sourceRevision:compiled.spans.sourceMap.sourceRevision}});
        expect(target&&lang.completedStagePointSlotForTarget(compiled,target)).not.toBeNull();
        const idle=pickListenerCount();const req=await runAndWaitForPickStart();
        const pick=req.graphSnapshot!.result,ref=pick.candidateReferences.find(candidate=>sourceReferenceText(candidate,true)==="C");expect(ref).toBeDefined();
        const retired=waitForPickRetirement(idle);await emit(pick);
        const actualWire=mocks.actualNativeRustProcess&&vi.spyOn(mocks.actualNativeRustProcess,"requestWithWireReceipt");
        try{await emit({...pick,status:"confirmed",resultKind:"geometry",references:[ref!]});await retired;
          if(native)expect(actualWire).toHaveBeenCalledTimes(0);
        }finally{actualWire?.mockRestore();}
        const expected=raw.slice(0,from)+"C"+raw.slice(from+1);expect(doc.getText()).toBe(expected);expect(patches).toEqual([{from,to:from+1,text:"C"}]);
        const completed=await currentCompleted(expected),ev=evaluationPayloadToResult(await rust.evaluate(completed.document.elements,buildEvaluationOptions({compiledDocument:completed,evaluationLimitIndex:undefined})));
        expect(ev.errors).toEqual([]);
        const work=[...ev.computedGeometry.values()].filter(row=>row.name==="Work");
        expect(work).toHaveLength(2);
        if(!extend){
          for(const row of work)expect(row).toMatchObject({kind:"bezierCurve"});
          const spare=[...ev.computedGeometry.values()].filter(row=>row.name==="Spare");
          for(const row of spare)expect(row).toMatchObject({kind:"line",start:op==="move"?{x:5,y:35}:{x:0,y:-15}});
        }
        await undo();expect(doc.getText()).toBe(raw);if(native){await redo();expect(doc.getText()).toBe(expected);}
      },undefined,undefined,undefined,undefined,native?{nativeTransition:true}:undefined);
    },60000);

  it("#3012 native partial repair uses a private typed withheld graph",async()=>{
    const raw=["nui 1",'import "./lib.nui" as lib',"instance Saved=lib::Mark()",
      "point A=coordinate(x:0,y:0)","line Visible=segment(start:A,end:(80,0))",
      "line Work=segment(start:Missing#start,end:(120,0))","point Keep=coordinate(x:17,y:19)"].join("\n");
    const old="Missing#start",replacement="Visible#start",from=raw.indexOf(old);
    await setupNative(raw,from,old,async({doc,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo,redo})=>{
      const idle=pickListenerCount(),request=await runAndWaitForPickStart();
      const pick=request.graphSnapshot?.result;if(pick?.status!=="started")throw Error("No canonical partial repair candidate");
      const ref=pick.candidateReferences.find(ref=>sourceReferenceText(ref,true)===replacement);expect(ref).toBeDefined();
      const wire=vi.spyOn(mocks.actualNativeRustProcess!,"requestWithWireReceipt"),retired=waitForPickRetirement(idle);
      try{await emit(pick);await emit({...pick,status:"confirmed",resultKind:"geometry",references:[ref!]});await retired;expect(wire).toHaveBeenCalledTimes(0);}finally{wire.mockRestore();}
      const filled=raw.slice(0,from)+replacement+raw.slice(from+old.length);
      expect(doc.getText()).toBe(filled);expect(patches).toEqual([{from,to:from+old.length,text:replacement}]);
      const compiled=await currentCompleted(filled),result=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
      expect(result.errors).toEqual([]);expect([...result.computedGeometry.values()].find(row=>row.name==="Work")).toMatchObject({kind:"line",start:{x:0,y:0},end:{x:120,y:0}});
      await undo();expect(doc.getText()).toBe(raw);await redo();expect(doc.getText()).toBe(filled);
    },undefined,undefined,undefined,undefined,{nativeTransition:true});
  },60000);

  const structuredCases = [
    ["polyline", "line Work = polyline(points: [<?>, <?>, B])", "A", "Mid", "point", "polyline"],
    ["knot", "curve Work = bezier(start:A,end:B,startAngle:0,endAngle:0,startLength:4,endLength:4,intermediates:[knot(point:<?>,angle:0,incoming:3,outgoing:3), knot(angle:15,point:<?>,incoming:4,outgoing:5)])", "Mid", "High", "point", "bezierCurve"],
    ["join", "line Work = join(paths: [<?>, <?>])", "Seed", "Second", "path", "joinedPath"],
    ["mirrorCopy", "line Work = mirrorCopy(axis1:A,axis2:Mid,baseLines: [<?>, <?>])", "Seed", "Second", "path", "preview"],
    ["offset", "line Work = offset(sources: [<?>, <?>],distance:2,side:@left)", "Seed", "Second", "path", "offsetLine"]
  ] as const;
  const structuredModuleSource = (form: string, saved: boolean, reader: boolean) =>
    ["nui 1", ...(saved ? ['import "./lib.nui" as lib'] : []),
      "module Part(dx:number) {", "point A=coordinate(x:dx,y:0)", "point B=coordinate(x:dx+50,y:0)",
      "point Mid=coordinate(x:dx+10,y:10)", "point High=coordinate(x:dx+30,y:8)",
      "line Seed=segment(start:A,end:B)", "line Second=segment(start:B,end:Mid)",
      form, ...(reader ? ["point Reader=onLine(from:Work#start,distance:1)"] : []), "point Keep=coordinate(x:17,y:19)", "export { Seed }", "}",
      "example {", "instance Demo=Part(dx:0)", "instance Sibling=Part(dx:70)", "}",
      "namespace Product {", "instance OutputCopy=Part(dx:140)", "}"].join("\n");

  it.each(["point","path"].flatMap(kind=>["occupied","marker","blank"].flatMap(mode=>[false,true].map(inModule=>({kind,mode,inModule})))))(
    "#3012 native pure $kind $mode module=$inModule",async({kind,mode,inModule})=>{
      const path=kind==="path";
      const original=path?"[Seed, Second]":"A";
      const old=mode==="occupied"?original:mode==="marker"?"<?>":"";
      const text=path?"const P:path=join(paths:"+old+")":"const P:point=offset(from:"+old+",dx:1,dy:2)";
      const body=["point A=coordinate(x:0,y:0)","point B=coordinate(x:30,y:0)","point C=coordinate(x:30,y:15)","point D=coordinate(x:40,y:8)",
        "line Seed=segment(start:A,end:B)","line Second=segment(start:B,end:C)","line Third=segment(start:B,end:D)",text,
        path?"path Work=from(source:P)":"point Work=from(source:P)"];
      const raw=inModule?["nui 1",'import "./lib.nui" as lib',"module Part() {",...body,"export { Work }","}",
        "example {","instance One=Part()","instance Two=Part()","}","instance Outside=lib::Mark()"].join("\n"):["nui 1",...body].join("\n");
      const from=raw.indexOf(path?"paths:":"from:",raw.indexOf("const P"))+(path?6:5);
      const choices=path?["Seed","Third"]:["C"];
      const replacement=path?"[Seed, Third]":"C";
      await setupNative(raw,from,old,async({doc,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo,redo})=>{
        const idle=pickListenerCount(),request=await runAndWaitForPickStart();
        const pick=request.graphSnapshot?.result;
        if(pick?.status!=="started")throw Error("Missing pure native graph");
        const selected=choices.map(choice=>pick.candidateReferences.find(ref=>sourceReferenceText(ref,true)===choice));
        if(selected.some(ref=>!ref))throw Error("Missing pure candidate "+choices.join(","));
        const wire=vi.spyOn(mocks.actualNativeRustProcess!,"requestWithWireReceipt");
        const retired=waitForPickRetirement(idle);await emit(pick);
        await emit({...pick,status:"confirmed",resultKind:"geometry",references:selected.map(ref=>ref!)});await retired;
        expect(wire).toHaveBeenCalledTimes(0);
        const edited=raw.slice(0,from)+replacement+raw.slice(from+old.length);
        expect(doc.getText()).toBe(edited);expect(patches).toHaveLength(1);
        const compiled=await currentCompleted(edited),evaluation=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
        expect(evaluation.errors).toEqual([]);expect([...evaluation.computedGeometry.values()].some(row=>row.name==="Work")).toBe(true);
        await undo();expect(doc.getText()).toBe(raw);await redo();expect(doc.getText()).toBe(edited);
        wire.mockRestore();
      },undefined,undefined,undefined,undefined,{nativeTransition:true});
    },60000
  );

  const nativeStructuredCases=structuredCases.flatMap(([key,form,first,second])=>[false,true].flatMap(inModule=>
    ["occupied","partial","release",...(key==="knot"?[]:["whole-marker","whole-blank"])].flatMap(mode=>[false,...(!inModule&&mode.startsWith("whole")?[true]:[])].map(inExample=>({key,form,first,second,inModule,inExample,mode})))));
  it("#3012 native structured coverage spans every registered list/knot and admitted authoring state",async()=>{
    const {geometryConstructionReferenceInventory}=await import("@nuinuicad/nui-language");
    const keys={polyline:"line.polyline.points",knot:"curve.bezier.intermediates",join:"line.join.paths",mirrorCopy:"line.mirrorCopy.baseLines",offset:"line.offset.sources"} as const;
    expect(structuredCases.map(([key])=>keys[key]).sort()).toEqual(geometryConstructionReferenceInventory().filter(row=>row.structure||row.role?.multiplicity==="multiple").map(row=>row.id).sort());
    for(const [key] of structuredCases){
      for(const mode of ["occupied","partial","release",...(key==="knot"?[]:["whole-marker","whole-blank"])]){
        for(const inModule of [false,true])expect(nativeStructuredCases.filter(row=>row.key===key&&row.mode===mode&&row.inModule===inModule&&!row.inExample)).toHaveLength(1);
        if(mode.startsWith("whole"))expect(nativeStructuredCases.filter(row=>row.key===key&&row.mode===mode&&row.inExample)).toHaveLength(1);
      }
    }
  });
  it.each(nativeStructuredCases)(
    "#3012 native structured $key module=$inModule example=$inExample $mode",async({key,form,first,second,inModule,inExample,mode})=>{
      const whole=mode.startsWith("whole");
      const authored=whole?form.replace(/\[<\?>, <\?>(?:, B)?\]/u,mode==="whole-marker"?"<?>":"").replace(mode==="whole-blank"?/: (?=[,)])/u:/$^/u,":"):mode==="occupied"?form.replace("<?>",first).replace("<?>",second):
        mode==="release"?form.replace(/<\?>/g,(()=>{let i=0;return ()=>++i===1?"<?>":second;})()):form;
      let raw=inModule?structuredModuleSource(authored,true,key==="polyline")
        .replace("point High=coordinate(x:dx+30,y:8)","point High=coordinate(x:dx+30,y:8)\npoint New=coordinate(x:dx+20,y:7)")
        .replace("line Second=segment(start:B,end:Mid)","line Second=segment(start:B,end:Mid)\nline Third=segment(start:B,end:High)"):
        ["nui 1","point A=coordinate(x:0,y:0)","point B=coordinate(x:50,y:0)","point Mid=coordinate(x:10,y:10)",
         "point High=coordinate(x:30,y:8)","point New=coordinate(x:20,y:7)","line Seed=segment(start:A,end:B)",
         "line Second=segment(start:B,end:Mid)","line Third=segment(start:B,end:High)",authored,
         ...(key==="polyline"?["point Reader=onLine(from:Work#start,distance:1)"]:[])].join("\n");
      if(inExample)raw="nui 1\nexample {\n"+raw.split("\n").slice(1).join("\n")+"\n}";
      const old=mode==="whole-blank"?"":mode!=="occupied"?"<?>":key==="knot"?first:key==="polyline"?"[A, Mid, B]":"[Seed, Second]";
      const choices=mode!=="occupied"&&!whole?[first]:key==="knot"?["New"]:key==="polyline"?["A","New","B"]:["Seed","Third"];
      const replacement=choices.length===1?choices[0]!:"["+choices.join(", ")+"]";
      const from=mode==="whole-blank"?raw.indexOf(key==="polyline"?"points:":key==="join"?"paths:":key==="mirrorCopy"?"baseLines:":"sources:",raw.indexOf(" Work"))+(key==="polyline"?7:key==="join"?6:key==="mirrorCopy"?10:8):raw.indexOf(old,raw.indexOf(" Work"));
      await setupNative(raw,from,old,async({doc,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,currentDraftAt,rust,undo,redo})=>{
        const idle=pickListenerCount(),request=await runAndWaitForPickStart();
        const pick=request.graphSnapshot?.result;
        if(pick?.status!=="started")throw Error("Missing structured native graph");
        const selected=choices.map(choice=>pick.candidateReferences.find(ref=>sourceReferenceText(ref,true)===choice));
        if(selected.some(ref=>!ref))throw Error("Missing structured candidate "+choices.join(","));
        const wire=vi.spyOn(mocks.actualNativeRustProcess!,"requestWithWireReceipt");
        const retired=waitForPickRetirement(idle);await emit(pick);
        await emit({...pick,status:"confirmed",resultKind:"geometry",references:selected.map(ref=>ref!)});await retired;
        expect(wire).toHaveBeenCalledTimes(0);
        const edited=raw.slice(0,from)+replacement+raw.slice(from+old.length);
        expect(doc.getText()).toBe(edited);expect(patches).toHaveLength(1);
        if(mode==="partial")await currentDraftAt(edited.indexOf("<?>"));
        else{
          const compiled=await currentCompleted(edited);
          const result=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
          expect(result.errors).toEqual([]);
        }
        await undo();expect(doc.getText()).toBe(raw);await redo();expect(doc.getText()).toBe(edited);
        wire.mockRestore();
      },undefined,undefined,undefined,undefined,{nativeTransition:true});
    },60000
  );

  it.each(structuredCases.flatMap(([key, form, first, second, geometry, kind]) =>
    [false, true].flatMap(inModule => [false, true].flatMap(saved => [false, true].map(reverse => ({ key, form, first, second, geometry, kind, saved, reverse, inModule })))))
  )("#2916 structured members $key module=$inModule saved=$saved reverse=$reverse", async ({ form, first, second, geometry, kind, saved, reverse, inModule }) => {
    const raw = inModule ? structuredModuleSource(form, saved, kind === "polyline" && saved) : ["nui 1", ...(saved ? ['import "./lib.nui" as lib'] : []),
      "point A=coordinate(x:0,y:0)", "point B=coordinate(x:50,y:0)", "point Mid=coordinate(x:10,y:10)",
      "point High=coordinate(x:30,y:8)", "line Seed=segment(start:A,end:B)", "line Second=segment(start:B,end:Mid)",
      form, ...(kind === "polyline" && saved ? ["point Reader=onLine(from:Work#start,distance:1)"] : []),
      "point Keep=coordinate(x:17,y:19)"].join("\n");
    await setupNative(raw, reverse ? raw.lastIndexOf("<?>") : raw.indexOf("<?>"), "<?>", async ({
      doc, editor, run, replies, emit, patches, pickListenerCount, waitForPickRetirement, currentDraftAt,
      acknowledge, currentCompleted, rust, undo
    }) => {
      const { queryDslReferencePickTarget } = await import("@nuinuicad/nui-language");
      let text = raw;
      const history: string[] = [];
      let previous: number | undefined;
      const edits: typeof patches = [];
      for (const replacement of reverse ? [second, first] : [first, second]) {
        const from = reverse ? text.lastIndexOf("<?>") : text.indexOf("<?>"), to = from + 3;
        const anchor = doc.positionAt(from), active = doc.positionAt(to);
        Object.assign(editor.selection, { anchor, active, start: anchor, end: active, isEmpty: false });
        editor.selections = [editor.selection];
        await acknowledge();
        const { compiled } = await currentDraftAt(from + 1);
        const source = { normalizedSource: text, sourceRevision: compiled.spans.sourceMap.sourceRevision };
        const query = (position: number, candidate = compiled) => queryDslReferencePickTarget({
          source, position, semantic: { compiled: candidate, sourceRevision: source.sourceRevision }
        });
        const target = query(from);
        expect(target).toMatchObject({ range: { from, to }, expectedGeometryInterface: geometry, multiplicity: "single" });
        expect(query(to)?.range).toEqual({ from, to });
        const index = target!.sourceAnchor.statementIndex;
        const slots = compiled.graphUnassignedReferenceTargets!.get(index)!;
        expect(slots).toHaveLength(2 - edits.length);
        const slot = slots.find(item => item.range.from === from)!;
        expect(slot.structuredSlot?.index).toBe(replacement === first ? 0 : 1);
        if (inModule) {
          const { structuredPickScope } = await import("@nuinuicad/nui-language");
          const calls = slot.exampleInstanceIds!;
          expect(calls).toHaveLength(2);
          for (const exampleInstanceIds of [undefined, calls.slice(1), [...calls].reverse(), [calls[0]!, calls[0]!]]) {
            expect(structuredPickScope(compiled.moduleRuntimeContext!, index, target!.sourceAnchor.statementId,
              slots.map(item => item === slot ? { ...slot, exampleInstanceIds } : item))).toBeNull();
          }
        }
        const invalid = [
          { ...slot, structuredSlot: { ...slot.structuredSlot!, index: 99 } },
          { ...slot, structuredSlot: { index: slot.structuredSlot!.index, field: "source" as const } },
          { ...slot, geometryInterface: "line" as const },
          { ...slot, physicalSpan: { ...slot.physicalSpan, segments: [{ from: from + 1, to }] } }
        ];
        expect(query(from + 1, { ...compiled, graphUnassignedReferenceTargets: undefined })).toBeNull();
        for (const changed of [...invalid.map(bad => slots.map(item => item === slot ? bad : item)), [...slots, slot], slots.slice(1)]) {
          expect(query(from + 1, { ...compiled, graphUnassignedReferenceTargets: new Map([[index, changed]]) })).toBeNull();
        }
        const idle = pickListenerCount();
        await run();
        const request = await vi.waitFor(() => {
          const latest = replies().findLast(message => message.type === "referencePickStartRequest");
          if (!latest?.graphSnapshot || latest.requestId === previous) throw Error("Missing structured member Pick");
          return latest;
        });
        previous = request.requestId;
        expect(request.targetProof).toMatchObject({ range: { from, to }, oldText: "<?>" });
        const pick = request.graphSnapshot!.result;
        if (pick.status !== "started") throw Error("Structured member rejected");
        const selected = pick.candidateReferences.find(ref => sourceReferenceText(ref, true) === replacement);
        expect(selected).toBeDefined();
        const retired = waitForPickRetirement(idle);
        await emit(pick);
        await emit({ ...pick, status: "confirmed", resultKind: "geometry", references: [selected!] });
        await retired;
        history.push(text);
        edits.push({ from, to, text: replacement });
        text = text.slice(0, from) + replacement + text.slice(to);
        expect(patches).toEqual(edits);
        expect(doc.getText()).toBe(text);
      }
      const completed = await currentCompleted(text);
      const result = evaluationPayloadToResult(await rust.evaluate(completed.document.elements,
        buildEvaluationOptions({ compiledDocument: completed, evaluationLimitIndex: undefined })));
      expect(result.errors).toEqual([]);
      if (kind === "polyline" && saved) {
        const reader = [...result.computedGeometry.values()].find(item => item.name === "Reader");
        expect(reader).toMatchObject({ kind: "point", x: expect.closeTo(Math.SQRT1_2), y: expect.closeTo(Math.SQRT1_2) });
      }
      if (inModule) {
        const snapshots = completed.moduleMaterialization!.instanceBaseGeometrySnapshots;
        expect(snapshots).toHaveLength(3);
        for (const [index, snapshot] of snapshots.entries()) {
          const rows = result.instanceBaseGeometry!.get(snapshot.instanceId)!;
          const dx = index * 70;
          expect(rows.find(row => row.name === "A")).toMatchObject({ x: dx });
          if (kind === "polyline" && saved)
            expect(rows.find(row => row.name === "Reader")).toMatchObject({ x: expect.closeTo(dx + Math.SQRT1_2) });
          const work = completed.document.elements.filter(item => item.name === "Work" && snapshot.descendantIds.includes(item.id));
          expect(work).toHaveLength(1);
          if (kind === "preview") {
            expect(result.mirrorCopyPreviews?.get(work[0]!.id)?.groups.map(group => group.sourceElementId)).toEqual(
              [first, second].map(name => rows.find(row => row.name === name)!.elementId));
          } else expect(rows.find(row => row.elementId === work[0]!.id)?.kind).toBe(kind);
        }
      }
      const work = completed.document.elements.find(item => item.name === "Work")!;
      const current = { normalizedSource: text, sourceRevision: completed.spans.sourceMap.sourceRevision };
      const occupied = queryDslReferencePickTarget({ source: current, position: text.lastIndexOf(second) + 1,
        semantic: { compiled: completed, sourceRevision: current.sourceRevision } });
      expect(occupied?.multiplicity).toBe(kind === "bezierCurve" ? "single" : "multiple");
      expect(text.slice(occupied!.range.from, occupied!.range.to)).toBe(kind === "bezierCurve" ? second :
        geometry === "point" ? "[A, Mid, B]" : "[Seed, Second]");
      if (kind === "preview") {
        expect(result.mirrorCopyPreviews?.get(work.id)?.groups.map(group => group.sourceElementId)).toEqual(
          [first, second].map(name => completed.document.elements.find(item => item.name === name)!.id));
      }
      else expect(result.computedGeometry.get(work.id)?.kind).toBe(kind);
      expect([...result.computedGeometry.values()].find(item => item.name === "Keep")).toMatchObject({ x: 17, y: 19 });
      await undo();
      expect(doc.getText()).toBe(history[1]);
      await undo();
      expect(doc.getText()).toBe(raw);
    });
  });

  it.each(structuredCases.flatMap(([key, form, first, second]) => [
    "missing", "forged", "module output", ...(key === "polyline"
      ? ["capture", "retained", "duplicate", "inactive", "partial", "stale saved", "stale source", "reader",
        "module duplicate", "module partial", "module drift", "module reader", "module missing base"] : [])
  ].map(mode => ({ key, form, first, second, mode })))
  )("#2916 structured prewrite refuses $key $mode", async ({ form, first, second, mode }) => {
    const partial = mode.endsWith("partial");
    const raw = mode.startsWith("module") ? structuredModuleSource(partial ? form : form.replace("<?>", first),
      true, mode === "module reader") : ["nui 1", 'import "./lib.nui" as lib',
      "point A=coordinate(x:0,y:0)", "point B=coordinate(x:50,y:0)", "point Mid=coordinate(x:10,y:10)",
      "point High=coordinate(x:30,y:8)", "line Seed=segment(start:A,end:B)", "line Second=segment(start:B,end:Mid)",
      partial ? form : form.replace("<?>", first), "point Keep=coordinate(x:17,y:19)",
      ...(mode === "reader" ? ["point Reader=onLine(from:Work#start,distance:1)"] : [])].join("\n");
    await setupNative(raw, raw.indexOf("<?>"), "<?>", async ({
      doc, run, replies, emit, patches, pickListenerCount, waitForPickRetirement, rust, host, savedPath
    }) => {
      const idle = pickListenerCount();
      await run();
      const pick = await vi.waitFor(() => {
        const result = replies().findLast(message => message.type === "referencePickStartRequest")?.graphSnapshot?.result;
        if (result?.status !== "started") throw Error("Missing structured Pick");
        return result;
      });
      const selected = pick.candidateReferences.find(ref => sourceReferenceText(ref, true) === (partial ? first : second));
      expect(selected).toBeDefined();
      const retired = waitForPickRetirement(idle);
      await emit(pick);
      const verify = trackMock(vi.spyOn(host, "verifyUnassignedReferencePickCompletion"));
      const original = mocks.evaluateRust;
      let calls = 0;
      let exercised = false;
      try {
        mocks.evaluateRust = async input => {
          const real = await rust.evaluateInput(input);
          if (++calls !== 2) return real;
          const work = input.elements.find(element => element.name === "Work");
          if (Boolean(work) === partial) throw Error("Wrong draft phase");
          if (mode.startsWith("module")) {
            const bases = real.instanceBaseGeometry!;
            const output = bases.find(base => base.geometry.some(row => row.kind === "point" && row.name === "A" && row.x === 140))!;
            const rows = output.geometry;
            if (mode === "module output" || mode === "module reader") {
              const id = rows.find(row => row.name === (mode === "module reader" ? "Reader" : "Work"))?.elementId ??
                real.mirrorCopyPreviews?.find(row => row.preview.groups[0]?.sourceElementId === rows.find(g => g.name === "Seed")?.elementId)?.elementId;
              if (!id) throw Error("Missing output receiver");
              exercised = true;
              return { ...real, computedGeometry: real.computedGeometry.filter(row => row.elementId !== id),
                mirrorCopyPreviews: real.mirrorCopyPreviews?.filter(row => row.elementId !== id) };
            }
            exercised = true;
            if (mode === "module duplicate") return { ...real, instanceBaseGeometry: [...bases, output] };
            if (mode === "module missing base") return { ...real, instanceBaseGeometry: bases.filter(base => base !== output) };
            return { ...real, instanceBaseGeometry: bases.map(base => base !== output ? base : {
              ...base, geometry: rows.map(row => row.kind === "point" && row.name === "Keep" ? { ...row, x: row.x + 1e-12 } : row)
            }) };
          }
          exercised = true;
          if (mode === "stale saved") await writeFile(savedPath, library + "\n// stale");
          if (mode === "stale source") {
            doc.setSourceText(raw + "\n// stale"); doc.version++; emitDocumentChange(doc, 1);
          }
          if (mode.startsWith("stale")) return real;
          if (mode === "duplicate") return { ...real, computedGeometry: [...real.computedGeometry, real.computedGeometry[0]!] };
          if (mode === "inactive") return { ...real, effectiveEnabledElementIds: real.effectiveEnabledElementIds.filter(id => id !== work!.id) };
          if (mode === "capture") return { ...real, preMutationGeometry: real.preMutationGeometry?.filter(row => row.name !== "Work") };
          if (mode === "missing" || mode === "reader") return {
            ...real, computedGeometry: real.computedGeometry.filter(row => row.name !== (mode === "reader" ? "Reader" : "Work")),
            mirrorCopyPreviews: real.mirrorCopyPreviews?.filter(row => row.elementId !== work!.id)
          };
          if (mode === "forged" && work?.type === "symmetricCopyLine") return {
            ...real, mirrorCopyPreviews: real.mirrorCopyPreviews?.map(row => ({
              ...row, preview: { groups: row.preview.groups.slice().reverse() }
            }))
          };
          const change = (g: ComputedGeometry): ComputedGeometry => {
            if (mode === "partial" || mode === "retained")
              return g.kind === "point" && g.name === "Keep" ? { ...g, x: g.x + 1e-12 } : g;
            if (g.name !== "Work") return g;
            if (g.kind === "polyline") return { ...g, segments: g.segments.slice().reverse() };
            if (g.kind === "bezierCurve") return { ...g, intermediateSlotIds: g.intermediateSlotIds.slice().reverse() };
            if (g.kind === "joinedPath") return { ...g, pathIds: g.pathIds.slice().reverse() };
            if (g.kind === "offsetLine") return { ...g, baseLineIds: g.baseLineIds.slice().reverse() };
            throw Error("Unexpected receiver");
          };
          return { ...real, computedGeometry: real.computedGeometry.map(change), preMutationGeometry: real.preMutationGeometry?.map(change) };
        };
        await emit({ ...pick, status: "confirmed", resultKind: "geometry", references: [selected!] });
        await retired;
        expect(await verify.mock.results.at(-1)?.value).toBe(false);
        expect(calls).toBe(2);
        expect(exercised).toBe(true);
        expect(patches).toEqual([]);
        expect(doc.getText()).toBe(mode === "stale source" ? raw + "\n// stale" : raw);
      } finally {
        mocks.evaluateRust = original;
      }
    });
  });

  it.each(structuredCases.flatMap(([key, form, first, second]) =>
    [false,true].flatMap(saved=>["valid","forged-final",...(key==="polyline"?["retained","duplicate","stale source","noop","cancel","reader","forged reader","array variable","shorter",...(saved?["stale saved"]:[])]:key==="join"?["single path"]:[])].map(mode=>({key,form,first,second,saved,mode})))
  ))("#2916 completed structured root $key saved=$saved $mode", async ({key,form,first,second,saved,mode})=>{
    let filled=form.replace("<?>",first).replace("<?>",second);
    if(mode==="array variable")filled=filled.replace("[A, Mid, B]","Points");
    if(mode==="single path")filled=filled.replace("[Seed, Second]","Seed");
    const raw=["nui 1",...(saved?['import "./lib.nui" as lib']:[]),
      "point A=coordinate(x:0,y:0)","point B=coordinate(x:50,y:0)","point Mid=coordinate(x:10,y:10)",
      "point High=coordinate(x:30,y:8)","point New=coordinate(x:20,y:7)",
      "line Seed=segment(start:A,end:B)","line Second=segment(start:B,end:Mid)",
      "line Third=segment(start:B,end:High)",...(mode==="array variable"?["const Points:point[]=[A, Mid, B]"]:[]),filled,"point Keep=coordinate(x:17,y:19)",...(mode.includes("reader")?["point Reader=onLine(from:Work#start,distance:1)"]:[])].join("\n");
    const old=key==="knot"?first:mode==="array variable"?"Points":mode==="single path"?"Seed":key==="polyline"?"[A, Mid, B]":"[Seed, Second]";
    const chosen=key==="knot"?["New"]:key==="polyline"?mode==="shorter"?["A","B"]:["A",mode==="noop"?"Mid":"New","B"]:["Seed","Third"];
    const from=raw.indexOf(old,raw.indexOf(" Work"));
    expect(from).toBeGreaterThan(0);
    await setupNative(raw,from,old,async({doc,run,replies,emit,patches,pickListenerCount,waitForPickRetirement,rust,undo,currentCompleted,savedPath})=>{
      const compiled=await currentCompleted(raw);
      const evaluation=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
      expect(evaluation.errors).toEqual([]);
      const idle=pickListenerCount();
      await run();
      const request=await vi.waitFor(()=>{
        const result=replies().findLast(message=>message.type==="referencePickStartRequest");
        if(!result)throw Error("Missing completed structured Pick: "+JSON.stringify(mocks.showErrorMessage.mock.calls));
        return result;
      });
      const pick=request.graphSnapshot?.result??startVscodeReferencePickCanvasSession({request,compiled,source:{normalizedSource:raw,sourceRevision:compiled.spans.sourceMap.sourceRevision},evaluation,evaluationIsCurrent:true,authoritativeDocumentUri:doc.uri.toString(),authoritativeDocumentVersion:doc.version}).result;
      if(pick.status!=="started")throw Error("Completed structured Pick rejected");
      const refs=chosen.map(name=>pick.candidateReferences.find(ref=>sourceReferenceText(ref,true)===name));
      expect(refs.every(Boolean)).toBe(true);
      const retired=waitForPickRetirement(idle);
      await emit(pick);
      const original=mocks.evaluateRust;
      let calls=0;
      try{
        mocks.evaluateRust=async input=>{
          const real=await rust.evaluateInput(input);
          if(++calls!==2)return real;
          if(mode==="stale saved")await writeFile(savedPath,library+"\n// changed");
          if(mode==="stale source"){doc.setSourceText(raw+"\n// changed");doc.version++;emitDocumentChange(doc);}
          const row=real.computedGeometry.find(item=>item.name==="Keep");
          if(mode==="retained"&&row?.kind==="point")return {...real,computedGeometry:real.computedGeometry.map(item=>item===row?{...row,x:row.x+1e-12}:item)};
          if(mode==="duplicate"&&row)return {...real,computedGeometry:[...real.computedGeometry,row]};
          if(mode==="forged reader")return {...real,computedGeometry:real.computedGeometry.filter(item=>item.name!=="Reader")};
          if(mode!=="forged-final")return real;
          const id=input.elements.find(element=>element.name==="Work")!.id;
          return {...real,computedGeometry:real.computedGeometry.filter(row=>row.elementId!==id),
            mirrorCopyPreviews:real.mirrorCopyPreviews?.filter(row=>row.elementId!==id)};
        };
        if(mode==="cancel")await emit({...pick,status:"canceled"});
        else await emit({...pick,status:"confirmed",resultKind:"geometry",references:refs.map(ref=>ref!)});
        await retired;
        if(!["valid","reader","array variable","single path","shorter"].includes(mode)){
          expect(doc.getText()).toBe(mode==="stale source"?raw+"\n// changed":raw);
          expect(patches).toEqual([]);
          expect(calls).toBe(mode==="noop"||mode==="cancel"?0:2);
        }else{
          const replacement=key==="knot"?"New":"["+chosen.join(", ")+"]";
          expect(doc.getText()).toBe(raw.slice(0,from)+replacement+raw.slice(from+old.length));
          expect(patches).toHaveLength(1);
          expect(calls).toBe(2);
          const after=await currentCompleted(doc.getText());
          const verified=evaluationPayloadToResult(await rust.evaluate(after.document.elements,buildEvaluationOptions({compiledDocument:after,evaluationLimitIndex:undefined})));
          expect(verified.errors).toEqual([]);
          if(mode==="reader")expect([...verified.computedGeometry.values()].find(item=>item.name==="Reader")).toMatchObject({x:expect.closeTo(20/Math.hypot(20,7)),y:expect.closeTo(7/Math.hypot(20,7))});
          await undo();
          expect(doc.getText()).toBe(raw);
        }
      }finally{mocks.evaluateRust=original;}
    });
  });

  it.each(structuredCases.flatMap(([key, form, first, second]) =>
    ["group","example","example-group","module",...(key==="polyline"||key==="knot"?["nested-group","module-group"]:[])].flatMap(scope=>
      (key==="polyline"||key==="knot"?[false,true]:[true]).flatMap(saved=>
        ["valid","missing",...(key==="polyline"&&scope==="module"&&saved?["base-retained","base-missing","base-duplicate","reader","reader-forged"]:[])].map(mode=>({key,form,first,second,scope,saved,mode}))))
  ))("#2916 completed structured scope $key $scope saved=$saved $mode",async({key,form,first,second,scope,saved,mode})=>{
    const filled=form.replace("<?>",first).replace("<?>",second);
    const ordinary=["point A=coordinate(x:0,y:0)","point B=coordinate(x:50,y:0)","point Mid=coordinate(x:10,y:10)",
      "point High=coordinate(x:30,y:8)","point New=coordinate(x:20,y:7)",
      "line Seed=segment(start:A,end:B)","line Second=segment(start:B,end:Mid)","line Third=segment(start:B,end:High)",
      filled,"point Keep=coordinate(x:17,y:19)"];
    const moduleBody=scope.startsWith("module");
    const raw=moduleBody?structuredModuleSource(scope==="module-group"?"namespace Inside {\n"+filled+"\n}":filled,saved,mode.startsWith("reader")).replace("point High=coordinate(x:dx+30,y:8)",
      "point High=coordinate(x:dx+30,y:8)\npoint New=coordinate(x:dx+20,y:7)").replace("line Second=segment(start:B,end:Mid)",
      "line Second=segment(start:B,end:Mid)\nline Third=segment(start:B,end:High)"):
      ["nui 1",...(saved?['import "./lib.nui" as lib']:[]),...(scope==="example-group"?["example {","namespace Inside {"]:scope==="nested-group"?["namespace Outer {","namespace Inside {"]:scope==="group"?["namespace Inside {"]:["example {"]),
        ...ordinary,...(scope==="example-group"||scope==="nested-group"?["}","}"]:["}"])].join("\n");
    const old=key==="knot"?first:key==="polyline"?"[A, Mid, B]":"[Seed, Second]";
    const chosen=key==="knot"?["New"]:key==="polyline"?["A","New","B"]:["Seed","Third"];
    const from=raw.indexOf(old,raw.indexOf(" Work"));
    expect(from).toBeGreaterThan(0);
    await setupNative(raw,from,old,async({doc,run,replies,emit,patches,pickListenerCount,waitForPickRetirement,rust,undo,currentCompleted})=>{
      const compiled=await currentCompleted(raw);
      const evaluation=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
      expect(evaluation.errors).toEqual([]);
      const idle=pickListenerCount();
      await run();
      const request=await vi.waitFor(()=>{
        const result=replies().findLast(message=>message.type==="referencePickStartRequest");
        if(!result)throw Error("Missing scoped structured Pick");
        return result;
      });
      const pick=request.graphSnapshot?.result??startVscodeReferencePickCanvasSession({request,compiled,source:{normalizedSource:raw,sourceRevision:compiled.spans.sourceMap.sourceRevision},evaluation,evaluationIsCurrent:true,authoritativeDocumentUri:doc.uri.toString(),authoritativeDocumentVersion:doc.version}).result;
      if(pick.status!=="started")throw Error("Scoped structured Pick rejected");
      const refs=chosen.map(name=>pick.candidateReferences.find(ref=>sourceReferenceText(ref,true)===name));
      expect(refs.every(Boolean)).toBe(true);
      const retired=waitForPickRetirement(idle);
      await emit(pick);
      const original=mocks.evaluateRust;
      let calls=0;
      try{
        mocks.evaluateRust=async input=>{
          const real=await rust.evaluateInput(input);
          if(++calls!==2||mode==="valid"||mode==="reader")return real;
          if(mode.startsWith("base-")){
            const bases=real.instanceBaseGeometry!;
            const output=bases.find(base=>base.geometry.some(row=>row.kind==="point"&&row.name==="A"&&row.x===140))!;
            if(mode==="base-duplicate")return {...real,instanceBaseGeometry:[...bases,output]};
            if(mode==="base-missing")return {...real,instanceBaseGeometry:bases.map(base=>base===output?{...base,geometry:base.geometry.filter(row=>row.name!=="Work")}:base)};
            const keep=output.geometry.find(row=>row.name==="Keep");
            if(keep?.kind!=="point")throw Error("Missing retained output point");
            const change=(row:ComputedGeometry):ComputedGeometry=>row.elementId===keep.elementId&&row.kind==="point"?{...row,x:row.x+1e-12}:row;
            return {...real,computedGeometry:real.computedGeometry.map(change),instanceBaseGeometry:bases.map(base=>base===output?{...base,geometry:base.geometry.map(change)}:base)};
          }
          if(mode==="reader-forged"){
            const id=input.elements.filter(element=>element.name==="Reader").at(-1)!.id;
            return {...real,computedGeometry:real.computedGeometry.filter(row=>row.elementId!==id)};
          }
          const receivers=input.elements.filter(element=>element.name==="Work");
          const id=receivers.at(-1)!.id;
          return {...real,computedGeometry:real.computedGeometry.filter(row=>row.elementId!==id),
            mirrorCopyPreviews:real.mirrorCopyPreviews?.filter(row=>row.elementId!==id)};
        };
        await emit({...pick,status:"confirmed",resultKind:"geometry",references:refs.map(ref=>ref!)});
        await retired;
        if(mode!=="valid"&&mode!=="reader"){
          expect(doc.getText()).toBe(raw);
          expect(patches).toEqual([]);
          expect(calls).toBe(2);
        }else{
          const replacement=key==="knot"?"New":"["+chosen.join(", ")+"]";
          expect(doc.getText()).toBe(raw.slice(0,from)+replacement+raw.slice(from+old.length));
          expect(patches).toHaveLength(1);
          expect(calls).toBe(2);
          await undo();
          expect(doc.getText()).toBe(raw);
        }
      }finally{mocks.evaluateRust=original;}
    });
  });

  it("#2542 completed generated Module members keep exact native preview proof",async()=>{
    const fixture=await readFile(join(process.cwd(),"test/fixtures/issue-2542/module-generated-members.nui"),"utf8");
    const raw=fixture.replace("nui 1\n",'nui 1\nimport "./lib.nui" as lib\ninstance Imported = lib::Panel(value: 100)\n');
    const expected=raw.replace("      Base,\n","      Extract.top_line,\n      face::head_dart_upper.upper,\n      Extract.side_lower_line,\n      face::Other,\n");
    const library="nui 1\nexport module Panel(value:number) {\n point P=coordinate(x:value,y:0)\n}";
    const from=raw.indexOf("Base,",raw.indexOf("baseLines:"));
    await setupNative(raw,from,"Base",async({doc,run,replies,emit,patches,pickListenerCount,waitForPickRetirement,host,undo})=>{
      const idle=pickListenerCount();
      const verify=trackMock(vi.spyOn(host,"verifyOccupiedConstructionReferencePickCompletion"));
      await run();
      const pick=await vi.waitFor(()=>{
        const result=replies().findLast(message=>message.type==="referencePickStartRequest")?.graphSnapshot?.result;
        if(result?.status!=="started")throw Error("Missing generated Member Pick");
        return result;
      });
      const selected=["Extract::top_line","face::head_dart_upper::upper","Extract::side_lower_line","face::Other"].map(base=>
        pick.candidateReferences.find(reference=>reference.base===base&&!reference.pointKey));
      expect(selected.every(Boolean)).toBe(true);
      const retired=waitForPickRetirement(idle);
      await emit(pick);
      await emit({...pick,status:"confirmed",resultKind:"geometry",references:selected.map(reference=>reference!)});
      await retired;
      expect(await verify.mock.results.at(-1)?.value).toBe(true);
      expect(doc.getText()).toBe(expected);
      expect(patches).toHaveLength(1);
      await undo();
      expect(doc.getText()).toBe(raw);
    },undefined,undefined,library);
  });

  it.each(["ordinary","structured"])("local Host candidate census refuses forged inactive candidate %s",async kind=>{
    const raw=["nui 1","point A=coordinate(x:0,y:0)","point B=coordinate(x:40,y:0)","if(false) {", "point C=coordinate(x:15,y:7)", "}",
      kind==="ordinary"?"point Work=offset(from:A,dx:3,dy:2)":"line Work=polyline(points:[A, B])"].join("\n");
    const old=kind==="ordinary"?"A":"[A, B]", from=raw.indexOf(old,raw.indexOf(" Work"));
    await setupNative(raw,from,old,async({doc,run,replies,emit,patches,pickListenerCount,waitForPickRetirement,rust,currentCompleted})=>{
      const compiled=await currentCompleted(raw);
      const evaluation=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
      const idle=pickListenerCount(); await run();
      const request=await vi.waitFor(()=>{const m=replies().findLast(item=>item.type==="referencePickStartRequest"); if(!m)throw Error("Missing Pick");return m;});
      expect(request.graphSnapshot?.localCompletedFrame).toBeDefined();
      expect(evaluation.computedGeometry.has(compiled.document.elements.find(e=>e.name==="C")!.id)).toBe(false);
      const pick=request.graphSnapshot!.result;
      if(pick.status!=="started")throw Error("Pick rejected");
      expect(pick.candidateReferences).not.toContainEqual({base:"C"});
      const retired=waitForPickRetirement(idle);
      await emit({...pick,candidateReferences:[...pick.candidateReferences,{base:"C"}]});
      await emit({...pick,status:"confirmed",resultKind:"geometry",references:kind==="ordinary"?[{base:"C"}]:[{base:"C"},{base:"B"}]});
      await retired;
      expect(patches).toEqual([]);expect(doc.getText()).toBe(raw);
    });
  });

  const ordinaryCompletedCases = [
    ["point Work=offset(from:A,dx:3,dy:2)","from","A","C"],
    ["point Work=polar(from:A,angle:45,distance:5)","from","A","C"],
    ["point Work=between(start:A,end:B,ratio:0.4)","start","A","C"],
    ["point Work=between(start:A,end:B,ratio:0.4)","end","B","D"],
    ["point Work=onLine(from:L#start,distance:5)","from","L#start","L#end"],
    ["point Work=intersection(line1:L,line2:Rail)","line1","L","Upper"],
    ["point Work=intersection(line1:L,line2:Rail)","line2","Rail","Right"],
    ["point Work=tangentOffset(line:L,base:Mid,angle:90,distance:4)","line","L","Lcopy"],
    ["point Work=tangentOffset(line:L,base:Mid,angle:90,distance:4)","base","Mid","B"],
    ["point Work=bezierExtremePoint(source:Curve1,direction:90)","source","Curve1","Curve2"],
    ["point Work=bezierBulgePoint(source:Curve1)","source","Curve1","Curve2"],
    ["line Work=segment(start:A,end:B)","start","A","C"],
    ["line Work=segment(start:A,end:B)","end","B","D"],
    ["line Work=polar(start:A,angle:45,length:5)","start","A","C"],
    ["line Work=commonTangent(first:Circle1,second:Circle2,kind:@external,side:@left)","first","Circle1","Circle3"],
    ["line Work=commonTangent(first:Circle1,second:Circle2,kind:@external,side:@left)","second","Circle2","Circle3"],
    ["curve Work=bezier(start:A,end:B,startAngle:45,startLength:5,endAngle:45,endLength:5)","start","A","C"],
    ["curve Work=bezier(start:A,end:B,startAngle:45,startLength:5,endAngle:45,endLength:5)","end","B","D"],
    ["arc Work=arc(center:A,radius:3,start:0,end:180)","center","A","C"],
    ["arc Work=through(point1:A,point2:C,point3:B)","point1","A","New"],
    ["arc Work=through(point1:A,point2:C,point3:B)","point2","C","D"],
    ["arc Work=through(point1:A,point2:C,point3:B)","point3","B","D"],
    ["point Work=from(source:A)","source","A","C"],
    ["line Work=from(source:L)","source","L","Upper"],
    ["path Work=from(source:L)","source","L","Upper"],
    ["line Work=split(source:L,at:Mid)","source","L","Lcopy"],
    ["line Work=split(source:L,at:Mid)","at","Mid","Cut2"],
    ["arc Work=corner(end1:L#end,end2:Right#start,radius:2)","end1","L#end","Lcopy#end"],
    ["arc Work=corner(end1:L#end,end2:Right#start,radius:2)","end2","Right#start","RightCopy#start"],
    ["line Work=mirrorCopy(axis1:A,axis2:C,baseLines:[L])","axis1","A","B"],
    ["line Work=mirrorCopy(axis1:A,axis2:C,baseLines:[L])","axis2","C","D"],
    ['image Work=image(source:"guide.png",origin:A,naturalWidthPx:300,naturalHeightPx:150,sourceDpi:300)',"origin","A","C"],
    ['text Work=label(text:"X",anchor:A,size:3)',"anchor","A","C"]
  ] as const;
  it("#2916 registered ordinary and structured fixture matrices cover every canonical construction reference role",async()=>{
    const {geometryConstructionReferenceInventory,parseDslSnapshot}=await import("@nuinuicad/nui-language");
    const entries=geometryConstructionReferenceInventory();
    const keyFor=(form:string,key:string)=>{
      const normalizedSource="nui 1\n"+form;
      const parsed=parseDslSnapshot({normalizedSource,sourceRevision:1},true);
      const owner=parsed.statements.find(item=>item.kind==="element"&&item.name==="Work");
      if(owner?.kind!=="element")throw Error("Fixture has no typed construction: "+form);
      return [owner.category,owner.construction,key].join(".");
    };
    expect(ordinaryCompletedCases.map(([form,key])=>keyFor(form,key)).sort()).toEqual(entries.filter(item=>!item.structure&&item.role?.multiplicity==="single").map(item=>item.id).sort());
    const structuredKeys={polyline:"points",knot:"intermediates",join:"paths",mirrorCopy:"baseLines",offset:"sources"} as const;
    expect(structuredCases.map(([kind,form])=>keyFor(form,structuredKeys[kind])).sort()).toEqual(entries.filter(item=>item.structure||item.role?.multiplicity==="multiple").map(item=>item.id).sort());
  });
  const ordinaryConstructionFixture=(form:string,group:boolean)=>{
    return ["nui 1",...(group?['import "./lib.nui" as lib',"namespace Outer {","namespace Inside {"]:[]),"point A=coordinate(x:0,y:0)","point B=coordinate(x:50,y:0)",
      "point C=coordinate(x:0,y:20)","point D=coordinate(x:50,y:20)","point Mid=coordinate(x:25,y:0)",
      "point High=coordinate(x:25,y:20)","point New=coordinate(x:10,y:7)","point Cut2=coordinate(x:35,y:0)",
      "line L=segment(start:A,end:B)","line Lcopy=segment(start:A,end:B)","line Upper=segment(start:C,end:D)",
      "line Rail=segment(start:Mid,end:High)","line Right=segment(start:B,end:D)","line RightCopy=segment(start:B,end:D)",
      "curve Curve1=bezier(start:A,end:B,startAngle:90,startLength:8,endAngle:90,endLength:8)",
      "curve Curve2=bezier(start:A,end:B,startAngle:90,startLength:12,endAngle:90,endLength:12)",
      "arc Circle1=arc(center:A,radius:3,start:0,end:360)","arc Circle2=arc(center:B,radius:4,start:0,end:360)",
      "arc Circle3=arc(center:C,radius:2,start:0,end:360)",form,
      ...(form.includes("split(")||form.includes("corner(")?["point Reader=from(source:L#end)","point ReaderCopy=from(source:Lcopy#end)",
        "point RightReader=from(source:Right#start)","const Len:number=L#length"]:[]),
      "point Keep=coordinate(x:17,y:19)",...(group?["}","}"]:[])].join("\n");
  };
  // The root matrix exercises every compiler-registered ordinary role.
  // The per-scope CI contrasts the distinct runtime ownership/publication
  // families; the existing full legacy matrices cover every role × scope.
  // Opt into the entire native cross-product for migration audits.
  const nativeOrdinaryScopedWitnesses=[
    ["offset(","from"],["segment(","start"],["intersection(","line2"],
    ["path Work=from(","source"],["split(","source"],["corner(","end1"],
    ["mirrorCopy(","axis2"],["image(","origin"],["label(","anchor"]
  ] as const;
  const allNativeOrdinaryScopes=process.env.NUINUICAD_PICK_NATIVE_ALL_SCOPES==="1";
  const nativeOrdinaryScopeCases=ordinaryCompletedCases.flatMap(([form,key,old,replacement])=>["occupied","release","blank"].flatMap(mode=>
      ["root",...(allNativeOrdinaryScopes||nativeOrdinaryScopedWitnesses.some(([syntax,role])=>form.includes(syntax)&&key===role)
        ?["namespace","example","file-import","module"]:[])].map(scope=>({form,key,old,replacement,mode,scope}))));
  it("#3012 native ordinary registry covers every role and scoped proof family",()=>{
    expect(nativeOrdinaryScopeCases.filter(row=>row.scope==="root")).toHaveLength(ordinaryCompletedCases.length*3);
    for(const [syntax,role] of nativeOrdinaryScopedWitnesses){
      const matching=ordinaryCompletedCases.filter(([form,key])=>form.includes(syntax)&&key===role);
      expect(matching).toHaveLength(1);
      for(const scope of ["namespace","example","file-import","module"])
        expect(nativeOrdinaryScopeCases.filter(row=>row.scope===scope&&row.form===matching[0]?.[0]&&row.key===role)).toHaveLength(3);
    }
  });
  it.each(nativeOrdinaryScopeCases)(
    "#3012 actual native ordinary $mode $scope $form $key",async({form,key,old,replacement,mode,scope})=>{
      const complete=scope==="root"||scope==="namespace"?ordinaryConstructionFixture(form,scope==="namespace"):ordinaryOccurrenceFixture(form,scope);
      const from=complete.indexOf(key+":"+old,complete.indexOf(" Work"))+key.length+1;
      const previous=mode==="release"?"<?>":mode==="blank"?"":old;
      const raw=complete.slice(0,from)+previous+complete.slice(from+old.length);
      await setupNative(raw,from,previous,async({doc,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo,redo})=>{
        const idle=pickListenerCount(),request=await runAndWaitForPickStart();
        const pick=request.graphSnapshot?.result;
        if(pick?.status!=="started")throw Error("Missing native ordinary graph");
        const selected=pick.candidateReferences.find(ref=>sourceReferenceText(ref,true)===replacement);
        if(!selected)throw Error("Missing candidate "+replacement);
        const wire=vi.spyOn(mocks.actualNativeRustProcess!,"requestWithWireReceipt");
        const retired=waitForPickRetirement(idle);await emit(pick);
        await emit({...pick,status:"confirmed",resultKind:"geometry",references:[selected]});await retired;
        expect(wire).toHaveBeenCalledTimes(0);
        const edited=raw.slice(0,from)+replacement+raw.slice(from+previous.length);
        expect(doc.getText()).toBe(edited);
        expect(patches).toHaveLength(1);
        const compiled=await currentCompleted(edited);
        const result=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
        expect(result.errors).toEqual([]);
        await undo();expect(doc.getText()).toBe(raw);
        await redo();expect(doc.getText()).toBe(edited);
        await currentCompleted(edited);
        wire.mockRestore();
      },undefined,undefined,undefined,undefined,{nativeTransition:true});
    },60000
  );

  it.each((["root","namespace","example","module"] as const).flatMap(scope=>["single","collection"].flatMap(kind=>[-2,-1,0,1,2].flatMap(offset=>[false,...(offset===1?[true]:[])].map(multiline=>({scope,kind,offset,multiline}))))))(
    "#3012 canonical whitespace blank $scope $kind caret=$offset multiline=$multiline",async({scope,kind,offset,multiline})=>{
      const field=kind==="single"?"start":"points";
      const form=kind==="single"?(multiline?"line Work=segment(\nstart:  ,\nend:B\n)":"line Work=segment(start:  ,end:B)"):(multiline?"line Work=polyline(\npoints:  \n)":"line Work=polyline(points:  )");
      const raw=scope==="root"||scope==="namespace"?ordinaryConstructionFixture(form,scope==="namespace"):ordinaryOccurrenceFixture(form,scope);
      const first=raw.indexOf(field+":",raw.indexOf(" Work"))+field.length+1,from=multiline&&kind==="collection"?raw.indexOf(")",first):first+2;
      await setupNative(raw,from,"",async({doc,editor,acknowledge,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo,redo})=>{
        const cursor=doc.positionAt(offset===-2?first-field.length-1:first+offset);
        Object.assign(editor.selection,{anchor:cursor,active:cursor,start:cursor,end:cursor,isEmpty:true});editor.selections=[editor.selection];await acknowledge();
        const idle=pickListenerCount(),request=await runAndWaitForPickStart();
        expect(request.targetProof?.range).toEqual({from,to:from});
        const pick=request.graphSnapshot?.result;if(pick?.status!=="started")throw Error("No canonical blank candidate frame");
        const names=kind==="single"?["A"]:["A","B"],refs=names.map(name=>pick.candidateReferences.find(ref=>sourceReferenceText(ref,true)===name));
        expect(refs.every(Boolean)).toBe(true);
        const wire=vi.spyOn(mocks.actualNativeRustProcess!,"requestWithWireReceipt"),retired=waitForPickRetirement(idle);
        try{await emit(pick);await emit({...pick,status:"confirmed",resultKind:"geometry",references:refs.map(ref=>ref!)});await retired;expect(wire).toHaveBeenCalledTimes(0);}finally{wire.mockRestore();}
        const replacement=kind==="single"?"A":"[A, B]",edited=raw.slice(0,from)+replacement+raw.slice(from);
        expect(doc.getText()).toBe(edited);expect(patches).toEqual([{from,to:from,text:replacement}]);
        const compiled=await currentCompleted(edited),result=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
        expect(result.errors).toEqual([]);await undo();expect(doc.getText()).toBe(raw);await redo();expect(doc.getText()).toBe(edited);
      },undefined,undefined,undefined,undefined,{nativeTransition:true});
    },60000);

  it.each((["root","namespace","example","module"] as const).flatMap(scope=>["key","value"].map(caret=>({scope,caret}))))(
    "#3012 occupied sibling is not redirected to whitespace blank $scope $caret",async({scope,caret})=>{
      const form="line Work=segment(start:  ,end:B)";
      const raw=scope==="root"||scope==="namespace"?ordinaryConstructionFixture(form,scope==="namespace"):ordinaryOccurrenceFixture(form,scope);
      const from=raw.indexOf("end:B",raw.indexOf(" Work"))+4,blank=raw.indexOf("start:  ",raw.indexOf(" Work"))+8;
      await setupNative(raw,from,"B",async({doc,editor,acknowledge,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentDraftAt,undo,redo})=>{
        const cursor=doc.positionAt(caret==="key"?from-4:from);
        Object.assign(editor.selection,{anchor:cursor,active:cursor,start:cursor,end:cursor,isEmpty:true});editor.selections=[editor.selection];await acknowledge();
        const idle=pickListenerCount(),request=await runAndWaitForPickStart();
        expect(request.targetProof?.range).toEqual({from,to:from+1});const pick=request.graphSnapshot?.result;
        if(pick?.status!=="started")throw Error("No occupied sibling candidate");
        const ref=pick.candidateReferences.find(ref=>sourceReferenceText(ref,true)==="C");expect(ref).toBeDefined();
        const wire=vi.spyOn(mocks.actualNativeRustProcess!,"requestWithWireReceipt"),retired=waitForPickRetirement(idle);
        try{await emit(pick);await emit({...pick,status:"confirmed",resultKind:"geometry",references:[ref!]});await retired;expect(wire).toHaveBeenCalledTimes(0);}finally{wire.mockRestore();}
        const edited=raw.slice(0,from)+"C"+raw.slice(from+1);
        expect(doc.getText()).toBe(edited);expect(patches).toEqual([{from,to:from+1,text:"C"}]);
        await currentDraftAt(blank);await undo();expect(doc.getText()).toBe(raw);await redo();expect(doc.getText()).toBe(edited);
      },undefined,undefined,undefined,undefined,{nativeTransition:true});
    },60000);

  it.each([false,true].flatMap(namespace=>[0,1].map(caret=>({namespace,caret}))))(
    "#3012 comment preceding continuation blank namespace=$namespace caret=$caret",async({namespace,caret})=>{
      const raw=ordinaryConstructionFixture("line Work=segment(start:  // keep\n  ,end:B)",namespace);
      const first=raw.indexOf("start:  ",raw.indexOf(" Work"))+6,from=raw.indexOf(",",first);
      await setupNative(raw,from,"",async({doc,editor,acknowledge,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,undo,redo})=>{
        const cursor=doc.positionAt(first+caret);
        Object.assign(editor.selection,{anchor:cursor,active:cursor,start:cursor,end:cursor,isEmpty:true});editor.selections=[editor.selection];await acknowledge();
        const idle=pickListenerCount(),request=await runAndWaitForPickStart();
        expect(request.targetProof?.range).toEqual({from,to:from});const pick=request.graphSnapshot?.result;
        if(pick?.status!=="started")throw Error("No comment-adjacent canonical blank");
        const ref=pick.candidateReferences.find(ref=>sourceReferenceText(ref,true)==="A");expect(ref).toBeDefined();
        const wire=vi.spyOn(mocks.actualNativeRustProcess!,"requestWithWireReceipt"),retired=waitForPickRetirement(idle);
        try{await emit(pick);await emit({...pick,status:"confirmed",resultKind:"geometry",references:[ref!]});await retired;expect(wire).toHaveBeenCalledTimes(0);}finally{wire.mockRestore();}
        const edited=raw.slice(0,from)+"A"+raw.slice(from);
        expect(doc.getText()).toBe(edited);expect(patches).toEqual([{from,to:from,text:"A"}]);await currentCompleted(edited);
        await undo();expect(doc.getText()).toBe(raw);await redo();expect(doc.getText()).toBe(edited);
      },undefined,undefined,undefined,undefined,{nativeTransition:true});
    },60000);

  // Real process custody is required for opening/current candidates, not
  // two more full evaluations at Source confirmation.
  it.each(["occupied","release","partial"].flatMap(editState=>
    ["valid","corrupt-opening","replay-opening","corrupt-retained","saved-stale","retired-before-write"].map(mode=>({editState,mode}))))(
    "#3022 native ordinary authoring controls $editState $mode",async({editState,mode})=>{
      const form=editState==="occupied"?"line Work=segment(start:A,end:B)":
        editState==="release"?"line Work=segment(start:<?>,end:B)":"line Work=segment(start:<?>,end:<?>)";
      const raw=ordinaryConstructionFixture(form,true);
      const old=editState==="occupied"?"A":"<?>";
      const from=raw.indexOf("start:"+old,raw.indexOf(" Work"))+6;
      await setupNative(raw,from,old,async({doc,editor,run,replies,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,savedPath,undo,redo})=>{
        const process=mocks.actualNativeRustProcess!,actual=process.requestWithWireReceipt.bind(process);
        const saved=await readFile(savedPath,"utf8");
        const spy=vi.spyOn(process,"requestWithWireReceipt").mockImplementation(async(input,invocation)=>{
          const prior=mode==="replay-opening"?await actual(input,{}):undefined;
          const receipt=await actual(input,invocation);
          if(mode==="corrupt-opening"){
            const row=(receipt.payload as EvaluationPayload).computedGeometry.find(row=>row.kind==="point");
            if(row?.kind!=="point")throw Error("No point publication");
            row.x+=1e-12;
          }
          return prior??receipt;
        });
        try{
          if(mode==="corrupt-opening"||mode==="replay-opening"){
            mocks.showErrorMessage.mockClear();
            await run();
            await vi.waitFor(()=>expect(mocks.showErrorMessage).toHaveBeenCalled(),{timeout:10000});
            expect(replies().filter(message=>message.type==="referencePickStartRequest").some(message=>message.graphSnapshot?.result.status==="started")).toBe(false);
            expect(patches).toEqual([]);expect(doc.getText()).toBe(raw);
            return;
          }
          const idle=pickListenerCount(),request=await runAndWaitForPickStart(),pick=request.graphSnapshot?.result;
          if(pick?.status!=="started")throw Error("Missing native ordinary graph");
          const selected=pick.candidateReferences.find(ref=>sourceReferenceText(ref,true)==="C");
          expect(selected).toBeDefined();expect(spy).toHaveBeenCalledTimes(1);
          if(mode==="corrupt-retained"){
            const receipt=await spy.mock.results[0]!.value;
            const row=(receipt.payload as EvaluationPayload).computedGeometry.find(item=>item.kind==="point");
            if(row?.kind!=="point")throw Error("No point publication");
            row.x+=1e-12;
          }
          spy.mockClear();
          const retired=waitForPickRetirement(idle);await emit(pick);
          let reachedFocus=false;
          if(mode==="retired-before-write"||mode==="saved-stale")mocks.showTextDocument.mockImplementationOnce(async()=>{
            reachedFocus=true;
            if(mode==="retired-before-write")process.dispose();else await writeFile(savedPath,saved+"\n");
            return editor;
          });
          await emit({...pick,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
          expect(spy).not.toHaveBeenCalled();
          if(mode==="retired-before-write"||mode==="saved-stale"){expect(reachedFocus).toBe(true);expect(editor.edit).not.toHaveBeenCalled();}
          expect(doc.getText()).toBe(mode==="valid"?raw.slice(0,from)+"C"+raw.slice(from+old.length):raw);
          expect(patches).toHaveLength(mode==="valid"?1:0);
          if(mode==="valid"){const edited=doc.getText();await undo();expect(doc.getText()).toBe(raw);await redo();expect(doc.getText()).toBe(edited);}
        }finally{
          spy.mockRestore();
          if(mode==="saved-stale")await writeFile(savedPath,saved);
        }
      },undefined,undefined,undefined,undefined,{nativeTransition:true});
    },60000
  );

  it.each(ordinaryCompletedCases.flatMap(([form,key,old,replacement])=>
    [false,true].flatMap(forged=>[false,...(form.includes("offset(from:")||form.includes("onLine(")||form.includes("intersection(")||form.includes("segment(")||form.includes("through(")||form.includes("split(")||form.includes("corner(")||form.includes("mirrorCopy(")||form.includes("label(")?[true]:[])].map(group=>({form,key,old,replacement,forged,group})))
  ))("#2916 completed ordinary source $form $key group=$group forged=$forged",async({form,key,old,replacement,forged,group})=>{
    const raw=ordinaryConstructionFixture(form,group);
    const from=raw.indexOf(key+":"+old,raw.indexOf(" Work"))+key.length+1;
    expect(from).toBeGreaterThan(0);
    await setupNative(raw,from,old,async({doc,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,rust,undo,currentCompleted})=>{
      const compiled=await currentCompleted(raw);
      const evaluation=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
      expect(evaluation.errors).toEqual([]);
      const idle=pickListenerCount();
      const request=await runAndWaitForPickStart();
      const pick=request.graphSnapshot?.result??startVscodeReferencePickCanvasSession({request,compiled,source:{normalizedSource:raw,sourceRevision:compiled.spans.sourceMap.sourceRevision},evaluation,evaluationIsCurrent:true,authoritativeDocumentUri:doc.uri.toString(),authoritativeDocumentVersion:doc.version}).result;
      if(pick.status!=="started")throw Error("Completed ordinary Pick rejected");
      const selected=pick.candidateReferences.find(ref=>sourceReferenceText(ref,true)===replacement);
      expect(selected).toBeDefined();
      const retired=waitForPickRetirement(idle);
      await emit(pick);
      const original=mocks.evaluateRust;
      let calls=0;
      try{
        mocks.evaluateRust=async input=>{
          const real=await rust.evaluateInput(input);
          if(++calls!==2||!forged)return real;
          const id=input.elements.find(element=>element.name==="Work")!.id;
          return {...real,computedGeometry:real.computedGeometry.filter(row=>row.elementId!==id),
            mirrorCopyPreviews:real.mirrorCopyPreviews?.filter(row=>row.elementId!==id)};
        };
        await emit({...pick,status:"confirmed",resultKind:"geometry",references:[selected!]});
        await retired;
        if(forged){
          expect(doc.getText()).toBe(raw);
          expect(patches).toEqual([]);
          expect(calls).toBe(2);
        }else{
          expect(doc.getText()).toBe(raw.slice(0,from)+replacement+raw.slice(from+old.length));
          expect(patches).toHaveLength(1);
          expect(calls).toBe(2);
          await undo();
          expect(doc.getText()).toBe(raw);
        }
      }finally{mocks.evaluateRust=original;}
    });
  });

  it.each(ordinaryCompletedCases.flatMap(([form,key,old,replacement])=>["valid","missing",...(form.includes("split(")||form.includes("corner(")?["retained"]:[])]
    .flatMap(mode=>[false,...(form.includes("offset(from:")||form.includes("split(")||form.includes("corner(")||form.includes("label(")?[true]:[])]
      .map(group=>({form,key,old,replacement,mode,group})))))("#2916 ordinary draft $form $key $mode group=$group",async({form,key,old,replacement,mode,group})=>{
    const complete=ordinaryConstructionFixture(form,group);
    const from=complete.indexOf(key+":"+old,complete.indexOf(" Work"))+key.length+1;
    const raw=complete.slice(0,from)+"<?>"+complete.slice(from+old.length);
    await setupNative(raw,from,"<?>",async({doc,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentDraftAt,rust,undo})=>{
      const graph=await currentDraftAt(from);
      const {ordinaryConstructionDraftSource,queryDslReferencePickTarget}=await import("@nuinuicad/nui-language");
      const target=queryDslReferencePickTarget({source:{normalizedSource:raw,sourceRevision:graph.sourceRevision},position:from,semantic:graph});
      expect(target).toBeDefined();
      expect(ordinaryConstructionDraftSource(graph.compiled,target!)).toMatchObject({label:key});
      if(form.includes("offset(from:")&&mode==="valid"&&!group){
        const markerMap=graph.compiled.graphUnassignedReferenceTargets!;
        const index=target!.sourceAnchor.statementIndex;
        const slots=markerMap.get(index)!;
        const wrong=new Map(markerMap);
        wrong.set(index,[...slots,...slots]);
        expect(ordinaryConstructionDraftSource({...graph.compiled,graphUnassignedReferenceTargets:wrong},target!)).toBeNull();
      }
      const idle=pickListenerCount();
      const req=await runAndWaitForPickStart();
      if(!req.graphSnapshot)throw Error("No exact draft Pick request");
      const pick=req.graphSnapshot!.result;
      const selected=pick.candidateReferences.find(ref=>sourceReferenceText(ref,true)===replacement);
      expect(selected).toBeDefined();
      const retired=waitForPickRetirement(idle);await emit(pick);
      const original=mocks.evaluateRust;let calls=0;
      try{
        mocks.evaluateRust=async input=>{
          const real=await rust.evaluateInput(input);
          if(++calls!==2||mode==="valid")return real;
          if(mode==="retained"){
            const keep=input.elements.find(element=>element.name==="Keep")!.id;
            const change=(row:ComputedGeometry):ComputedGeometry=>row.elementId===keep&&row.kind==="point"?{...row,x:row.x+1e-12}:row;
            return {...real,computedGeometry:real.computedGeometry.map(change),preMutationGeometry:real.preMutationGeometry?.map(change)};
          }
          const id=input.elements.find(element=>element.name==="Work")!.id;
          return {...real,computedGeometry:real.computedGeometry.filter(row=>row.elementId!==id),
            mirrorCopyPreviews:real.mirrorCopyPreviews?.filter(row=>row.elementId!==id)};
        };
        await emit({...pick,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
        expect(calls).toBe(2);
        if(mode!=="valid"){expect(doc.getText()).toBe(raw);expect(patches).toEqual([]);}
        else{
          expect(doc.getText()).toBe(raw.slice(0,from)+replacement+raw.slice(from+3));
          expect(patches).toHaveLength(1);await undo();expect(doc.getText()).toBe(raw);
        }
      }finally{mocks.evaluateRust=original;}
    });
  });

  it.each(["ordinary","mixed"].flatMap(kind=>[false,true].map(reverse=>({kind,reverse}))))("#2916 proof for every partial and final construction marker $kind reverse=$reverse",async({kind,reverse})=>{
    const form=kind==="ordinary"?"line Work=segment(start:<?>,end:<?>)":"line Work=mirrorCopy(axis1:<?>,axis2:C,baseLines:[<?>])";
    const values=kind==="ordinary"?["A","B"]:["A","L"];
    const raw=ordinaryConstructionFixture(form,false);
    const order=reverse?[1,0]:[0,1];
    await setupNative(raw,raw.indexOf("<?>",raw.indexOf(" Work")),"<?>",async({doc,editor,run,replies,emit,patches,pickListenerCount,waitForPickRetirement,currentDraftAt,rust,undo,acknowledge})=>{
      let expected=raw,previous=-1;
      for(let step=0;step<2;step++){
        const ordinal=order[step]!;
        const markers=[...expected.matchAll(/<\?>/gu)].map(match=>match.index!);
        const from=markers[step===0?ordinal:0]!;
        const anchor=doc.positionAt(from),active=doc.positionAt(from+3);
        Object.assign(editor.selection,{anchor,active,start:anchor,end:active,isEmpty:false});editor.selections=[editor.selection];
        await currentDraftAt(from);await acknowledge();
        const idle=pickListenerCount();await run();
        const req=await vi.waitFor(()=>{
          const m=replies().findLast(item=>item.type==="referencePickStartRequest");
          if(!m?.graphSnapshot||m.requestId===previous)throw Error("Missing current construction draft");return m;
        });
        previous=req.requestId;
        const pick=req.graphSnapshot!.result;
        const selected=pick.candidateReferences.find(ref=>sourceReferenceText(ref,true)===values[ordinal]);
        expect(selected).toBeDefined();
        const retired=waitForPickRetirement(idle);await emit(pick);
        const original=mocks.evaluateRust;let calls=0;
        try{mocks.evaluateRust=async input=>{calls++;return rust.evaluateInput(input);};
          await emit({...pick,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
          expect(calls).toBe(2);
        }finally{mocks.evaluateRust=original;}
        expected=expected.slice(0,from)+values[ordinal]+expected.slice(from+3);
        expect(doc.getText()).toBe(expected);expect(patches).toHaveLength(step+1);
      }
      await undo();await undo();expect(doc.getText()).toBe(raw);
    });
  });

  it.each(["ordinary","mirror"].flatMap(kind=>[false,true].map(forged=>({kind,forged}))))("#2916 occupied argument before another marker $kind forged=$forged",async({kind,forged})=>{
    const form=kind==="ordinary"?"line Work=segment(start:A,end:<?>)":"line Work=mirrorCopy(axis1:A,axis2:<?>,baseLines:[L])";
    const key=kind==="ordinary"?"start":"axis1";
    const raw=ordinaryConstructionFixture(form,false);
    const from=raw.indexOf(key+":A",raw.indexOf(" Work"))+key.length+1;
    await setupNative(raw,from,"A",async({doc,run,replies,emit,patches,pickListenerCount,waitForPickRetirement,currentDraftAt,rust,undo})=>{
      const graph=await currentDraftAt(from);
      const {ordinaryConstructionDraftSource,queryDslReferencePickTarget}=await import("@nuinuicad/nui-language");
      const target=queryDslReferencePickTarget({source:{normalizedSource:raw,sourceRevision:graph.sourceRevision},position:from,semantic:graph});
      expect(target).toBeDefined();expect(ordinaryConstructionDraftSource(graph.compiled,target!)).toMatchObject({label:key,state:"occupied"});
      const idle=pickListenerCount();await run();
      const request=await vi.waitFor(()=>{const m=replies().findLast(item=>item.type==="referencePickStartRequest");
        if(!m?.graphSnapshot)throw Error("Missing Pick on occupied argument");return m;});
      const pick=request.graphSnapshot!.result;
      const selected=pick.candidateReferences.find(ref=>sourceReferenceText(ref,true)==="C");
      expect(selected).toBeDefined();
      expect(request.graphSnapshot!.session.draft.draftReferences).toEqual([{base:"A"}]);
      const retired=waitForPickRetirement(idle);await emit(pick);
      const original=mocks.evaluateRust;let calls=0;
      try{mocks.evaluateRust=async input=>{
        const real=await rust.evaluateInput(input);
        if(++calls!==2||!forged)return real;
        const keep=input.elements.find(e=>e.name==="Keep")!.id;
        const change=(row:ComputedGeometry):ComputedGeometry=>row.elementId===keep&&row.kind==="point"?{...row,x:row.x+1e-12}:row;
        return {...real,computedGeometry:real.computedGeometry.map(change),preMutationGeometry:real.preMutationGeometry?.map(change)};
      };
        await emit({...pick,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
        expect(calls).toBe(2);
      }finally{mocks.evaluateRust=original;}
      expect(doc.getText()).toBe(forged?raw:raw.slice(0,from)+"C"+raw.slice(from+1));
      expect(patches).toHaveLength(forged?0:1);
      if(!forged){await undo();expect(doc.getText()).toBe(raw);}
    });
  });

  const ordinaryOccurrenceFixture=(form:string,scope:string)=>{
    const body=ordinaryConstructionFixture(form,false).split("\n").slice(1);
    if(scope==="example")return ["nui 1","example {",...body,"}"].join("\n");
    if(scope==="file-import")return ["nui 1",'import "./lib.nui" as lib',...body,"instance External=lib::Mark()"].join("\n");
    const shifted=body.map(line=>line.replace(/coordinate\(x:(-?\d+)/u,(_,x)=>"coordinate(x:dx+"+x));
    return ["nui 1",'import "./lib.nui" as lib',"module Part(dx:number) {",...shifted,"export { A }","}",
      "example {","instance Demo=Part(dx:0)","instance Sibling=Part(dx:70)","}",
      "namespace Product {","instance OutputCopy=Part(dx:140)","}","instance External=lib::Mark()"].join("\n");
  };
  it.each(ordinaryCompletedCases.flatMap(([form,key,old,replacement])=>["example","file-import","module"].flatMap(scope=>[false,true].map(forged=>({form,key,old,replacement,scope,forged})))))("#2916 ordinary static occurrence $form $key $scope forged=$forged",async({form,key,old,replacement,scope,forged})=>{
    const raw=ordinaryOccurrenceFixture(form,scope);
    const from=raw.indexOf(key+":"+old,raw.indexOf(" Work"))+key.length+1;
    await setupNative(raw,from,old,async({doc,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo})=>{
      const compiled=await currentCompleted(raw);
      const evaluation=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
      expect(evaluation.errors).toEqual([]);
      const idle=pickListenerCount();
      const request=await runAndWaitForPickStart();
      const pick=request.graphSnapshot?.result??startVscodeReferencePickCanvasSession({request,compiled,source:{normalizedSource:raw,sourceRevision:compiled.spans.sourceMap.sourceRevision},evaluation,evaluationIsCurrent:true,authoritativeDocumentUri:doc.uri.toString(),authoritativeDocumentVersion:doc.version}).result;
      if(pick.status!=="started")throw Error("No candidate graph");
      const selected=pick.candidateReferences.find(ref=>sourceReferenceText(ref,true)===replacement);
      expect(selected).toBeDefined();
      const retired=waitForPickRetirement(idle);await emit(pick);
      const original=mocks.evaluateRust;let calls=0;
      try{mocks.evaluateRust=async input=>{
        const real=await rust.evaluateInput(input);
        if(++calls!==2||!forged)return real;
        const id=input.elements.filter(element=>element.name==="Work").at(-1)!.id;
        return {...real,computedGeometry:real.computedGeometry.filter(row=>row.elementId!==id),
          mirrorCopyPreviews:real.mirrorCopyPreviews?.filter(row=>row.elementId!==id)};
      };
        await emit({...pick,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
        expect(calls).toBe(2);
      }finally{mocks.evaluateRust=original;}
      expect(doc.getText()).toBe(forged?raw:raw.slice(0,from)+replacement+raw.slice(from+old.length));
      expect(patches).toHaveLength(forged?0:1);
      if(!forged){await undo();expect(doc.getText()).toBe(raw);}
    });
  });

  it.each(ordinaryCompletedCases.flatMap(([form,key,old,replacement])=>["example","file-import","module"].flatMap(scope=>
    [false,true].map(forged=>({form,key,old,replacement,scope,forged})))))("#2916 ordinary draft occurrence $form $key $scope forged=$forged",async({form,key,old,replacement,scope,forged})=>{
    const complete=ordinaryOccurrenceFixture(form,scope);
    const from=complete.indexOf(key+":"+old,complete.indexOf(" Work"))+key.length+1;
    const raw=complete.slice(0,from)+"<?>"+complete.slice(from+old.length);
    await setupNative(raw,from,"<?>",async({doc,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentDraftAt,rust,undo})=>{
      const graph=await currentDraftAt(from);
      const {ordinaryConstructionDraftSource,queryDslReferencePickTarget}=await import("@nuinuicad/nui-language");
      const target=queryDslReferencePickTarget({source:{normalizedSource:raw,sourceRevision:graph.sourceRevision},position:from,semantic:graph});
      expect(target&&ordinaryConstructionDraftSource(graph.compiled,target)).toMatchObject({label:key});
      const idle=pickListenerCount();
      const request=await runAndWaitForPickStart();
      if(!request.graphSnapshot)throw Error("Missing current occurrence draft");
      const pick=request.graphSnapshot!.result;
      const selected=pick.candidateReferences.find(ref=>sourceReferenceText(ref,true)===replacement);
      expect(selected).toBeDefined();
      const retired=waitForPickRetirement(idle);await emit(pick);
      const original=mocks.evaluateRust;let calls=0;
      try{mocks.evaluateRust=async input=>{
        const real=await rust.evaluateInput(input);
        if(++calls!==2||!forged)return real;
        const id=input.elements.filter(element=>element.name==="Work").at(-1)!.id;
        return {...real,computedGeometry:real.computedGeometry.filter(row=>row.elementId!==id),
          mirrorCopyPreviews:real.mirrorCopyPreviews?.filter(row=>row.elementId!==id)};
      };
        await emit({...pick,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
        expect(calls).toBe(2);
      }finally{mocks.evaluateRust=original;}
      expect(doc.getText()).toBe(forged?raw:raw.slice(0,from)+replacement+raw.slice(from+3));
      expect(patches).toHaveLength(forged?0:1);
      if(!forged){await undo();expect(doc.getText()).toBe(raw);}
    });
  });

  it.each([false,true])("#2916 shared construction does not offer an inactive occurrence draft=%s",async(draft)=>{
    const form=draft?"point Work=offset(from:<?>,dx:3,dy:2)":"point Work=offset(from:A,dx:3,dy:2)";
    const raw=ordinaryOccurrenceFixture(form,"module").replace("point C=coordinate(x:dx+0,y:20)","if(dx < 40) {\npoint C=coordinate(x:dx+0,y:20)\n}").replace("line Upper=segment(start:C,end:D)","line Upper=segment(start:(dx,20),end:D)").replace("arc Circle3=arc(center:C,","arc Circle3=arc(center:(dx,20),");
    const old=draft?"<?>":"A",from=raw.indexOf("from:"+old,raw.indexOf(" Work"))+5;
    await setupNative(raw,from,old,async({run,replies,patches,doc})=>{
      await run();
      const message=await vi.waitFor(()=>{const m=replies().findLast(item=>item.type==="referencePickStartRequest");
        if(!m?.graphSnapshot)throw Error("Missing shared construction Pick");return m;});
      expect(message.graphSnapshot!.result.candidateReferences).toContainEqual({base:"A"});
      expect(message.graphSnapshot!.result.candidateReferences).not.toContainEqual({base:"C"});
      expect(patches).toEqual([]);expect(doc.getText()).toBe(raw);
    });
  });

  const sharedMeasurementFixture = (form: "direct" | "alias" | "private") => {
    const measurement = "const Measure:number=pathDistance(path:Parts::Rail,point1:Parts::Rail#start,point2:Parts::Rail#end)";
    return ["nui 1", 'import "./lib.nui" as lib', "module Shape(base:point,len:number) {",
      "point A=from(source:base)", "point B=offset(from:A,dx:len,dy:0)", "point C=offset(from:B,dx:0,dy:5)",
      "point Outside=offset(from:A,dx:2,dy:-8)", "namespace Parts {", "line AB=segment(start:A,end:B)",
      "line BC=segment(start:B,end:C)", "line Rail=join(paths:[AB,BC],closed:false)", "}",
      ...(form === "direct" ? [`export { ${measurement} }`] : [measurement, ...(form === "alias" ? ["export { Measure }"] : [])]),
      "}", "example {", "instance One=Shape(base:(0,0),len:10)", "instance Two=Shape(base:(30,40),len:35)",
      ...(form === "private" ? [] : ["point First=coordinate(x:One.Measure,y:1)", "point Second=coordinate(x:Two.Measure,y:2)"]),
      "instance Saved=lib::Mark()", "}"].join("\n");
  };
  it.each([
    {form:"direct",mode:"valid",ordinal:2},{form:"alias",mode:"valid",ordinal:2},{form:"private",mode:"valid",ordinal:2},
    ...["offpath","wrong-owner","wrong-kind","stale","cancel","noop"].map(mode => ({form:"direct",mode,ordinal:2})),
    {form:"direct",mode:"cancel",ordinal:0},{form:"direct",mode:"cancel",ordinal:1},
  ] as const)("#2916 registered occupied measurement $form $mode $ordinal", async ({form,mode,ordinal}) => {
    const source=sharedMeasurementFixture(form as "direct"|"alias"|"private");
    const values=["Parts::Rail","Parts::Rail#start","Parts::Rail#end"], keys=["path","point1","point2"];
    const old=values[ordinal]!;
    const at=source.indexOf(keys[ordinal]+":"+old,source.indexOf("const Measure"))+keys[ordinal]!.length+1;
    await setupNative(source,at+1,"",async({doc,run,replies,patches,emit,pickListenerCount,waitForPickRetirement,currentCompleted,rust,savedPath,undo})=>{
      const idle=pickListenerCount(); await run();
      const req=await vi.waitFor(()=>{
        const r=replies().findLast(q=>q.type==="referencePickStartRequest");
        if(!r?.graphSnapshot) throw Error("No exact registered measurement Pick");
        return r;
      },{timeout:5000});
      expect(req.mode).toBe("target-bound");
      expect(req.targetProof).toMatchObject({range:{from:at,to:at+old.length},oldText:old});
      const started=req.graphSnapshot!.result;
      if(started.status!=="started") throw Error("missing current measurement candidate proof");
      const spelling=mode==="noop"?old:"B";
      const picked=started.candidateReferences.find(ref=>sourceReferenceText(ref,true)===spelling);
      expect(started.candidateReferences.some(ref=>sourceReferenceText(ref,true)==="Outside")).toBe(false);
      if(mode==="valid"||mode==="noop"||mode==="stale")expect(picked).toBeDefined();
      await emit(started);const retired=waitForPickRetirement(idle);
      if(mode==="cancel"){await emit({...started,status:"canceled"});await retired;}
      else {
        const beforeSaved=await readFile(savedPath,"utf8");
        if(mode==="stale")await writeFile(savedPath,beforeSaved+"\n");
        try { await emit({...started,status:"confirmed",resultKind:"geometry",references:[
          mode==="offpath"?{base:"Outside"}:mode==="wrong-owner"?{base:"Sibling::Rail",pointKey:"end"}:
          mode==="wrong-kind"?{base:"Parts::Rail"}:picked! ]}); await retired; }
        finally {if(mode==="stale")await writeFile(savedPath,beforeSaved);}
      }
      if(mode!=="valid"){expect(patches).toEqual([]);expect(doc.getText()).toBe(source);return;}
      const edited=source.slice(0,at)+spelling+source.slice(at+old.length);
      expect(patches).toEqual([{from:at,to:at+old.length,text:spelling}]);expect(doc.getText()).toBe(edited);
      const completed=await currentCompleted(edited);
      const evaluated=evaluationPayloadToResult(await rust.evaluate(completed.document.elements,
        buildEvaluationOptions({compiledDocument:completed,evaluationLimitIndex:undefined})));
      expect(evaluated.errors).toEqual([]);
      if(form!=="private"){
        expect([...evaluated.computedGeometry.values()].find(g=>g.name==="First")).toMatchObject({x:10,y:1});
        expect([...evaluated.computedGeometry.values()].find(g=>g.name==="Second")).toMatchObject({x:35,y:2});
      }
      await undo();expect(doc.getText()).toBe(source);
    });
  });

  it.each([
    {builtin:"tangentAngle",call:"tangentAngle(path:Parts::Rail,point:Parts::Rail#start)",old:"Parts::Rail#start",next:"C",bad:{base:"Outside"},expected:90},
    {builtin:"lineDistance",call:"lineDistance(C,Parts::AB)",old:"Parts::AB",next:"Parts::BC",bad:{base:"Parts::Rail"},expected:0},
    {builtin:"lineAngle",call:"lineAngle(Parts::AB#end,Parts::BC#start)",old:"Parts::AB#end",next:"Parts::BC#end",bad:{base:"Parts::BC"},expected:0}
  ].flatMap(row=>[false,true].flatMap(saved=>["valid","forged"].map(mode=>({...row,saved,mode})))) )(
    "#2916 registered occupied builtin $builtin saved=$saved $mode",async({builtin,call,old,next,bad,expected,saved,mode})=>{
      let source=sharedMeasurementFixture("direct").replace("pathDistance(path:Parts::Rail,point1:Parts::Rail#start,point2:Parts::Rail#end)",call);
      if(!saved)source=source.replace('import "./lib.nui" as lib\n',"").replace("instance Saved=lib::Mark()\n","");
      const at=source.indexOf(old,source.indexOf("const Measure"));
      await setupNative(source,at+1,"",async({doc,run,replies,patches,emit,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo})=>{
        const idle=pickListenerCount();await run();
        const req=await vi.waitFor(()=>{const r=replies().findLast(q=>q.type==="referencePickStartRequest");
          if(r?.graphSnapshot?.result.status!=="started")throw Error("missing current shared builtin receipt");return r;});
        expect(req.targetProof).toMatchObject({range:{from:at,to:at+old.length},oldText:old});
        const started=req.graphSnapshot!.result;if(started.status!=="started")throw Error("builtin not started");
        const selected=started.candidateReferences.find(ref=>sourceReferenceText(ref,true)===next);expect(selected).toBeDefined();
        expect(started.candidateReferences.some(ref=>sourceReferenceText(ref,true)===sourceReferenceText(bad,true))).toBe(false);
        if(builtin==="lineAngle")expect(started.candidateReferences.every(ref=>ref.pointKey==="start"||ref.pointKey==="end")).toBe(true);
        await emit(started);const retired=waitForPickRetirement(idle);
        await emit({...started,status:"confirmed",resultKind:"geometry",references:[mode==="valid"?selected!:bad]});await retired;
        if(mode==="forged"){expect(patches).toEqual([]);expect(doc.getText()).toBe(source);return;}
        const edited=source.slice(0,at)+next+source.slice(at+old.length);expect(doc.getText()).toBe(edited);expect(patches).toEqual([{from:at,to:at+old.length,text:next}]);
        const compiled=await currentCompleted(edited),evaluated=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
        expect(evaluated.errors).toEqual([]);
        for(const name of ["First","Second"])expect([...evaluated.computedGeometry.values()].find(row=>row.name===name)).toMatchObject({kind:"point",x:expected});
        await undo();expect(doc.getText()).toBe(source);
      });
    });
  it.each((["joined","extract","transformCopy"] as const).flatMap(kind=>[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]].map(order=>({kind,order}))))(
    "#2916 registered shared measurement all-hole $kind $order",async({kind,order})=>{
      const [a,b,c]=order;
      let source=sharedMeasurementFixture("direct").replace("path:Parts::Rail,point1:Parts::Rail#start,point2:Parts::Rail#end",
        "path:<?>,point1:<?>,point2:<?>");
      if(kind!=="joined")source=source.replace("line Rail=join(paths:[AB,BC],closed:false)",
        "line Rail=join(paths:[AB,BC],closed:false)\n"+(kind==="extract"?
          "extract Gen(source:Rail,parts:[Whole:start..end])":"transformCopy Gen(startPoint:A,endPoint:C,parts:[Whole:Rail])"));
      const keys=["path","point1","point2"],picks=kind==="joined"?["Parts::Rail","Parts::Rail#start","B"]:
        ["Parts::Gen.Whole","Parts::Gen.Whole#start","Parts::Gen.Whole#end"];
      const position=(text:string,ordinal:number)=>text.indexOf(keys[ordinal]+":<?>",text.indexOf("const Measure"))+keys[ordinal]!.length+1;
      await setupNative(source,position(source,a!),"<?>",async({doc,editor,run,replies,patches,emit,pickListenerCount,waitForPickRetirement,currentDraftAt,currentCompleted,acknowledge,rust,undo})=>{
        let expected=source;let last:number|undefined;const edits:typeof patches=[];
        for(const ordinal of [a!,b!,c!]){
          const at=position(expected,ordinal),anchor=doc.positionAt(at),active=doc.positionAt(at+3);
          Object.assign(editor.selection,{anchor,active,start:anchor,end:active,isEmpty:false});editor.selections=[editor.selection];await acknowledge();
          const opening=await currentDraftAt(at+1);expect(opening.compiled.document).toBeNull();
          const idle=pickListenerCount();await run();
          const request=await vi.waitFor(()=>{
            const r=replies().findLast(q=>q.type==="referencePickStartRequest");
            if(!r?.graphSnapshot||r.requestId===last)throw Error("missing exact current draft measurement");
            return r;
          },{timeout:5000});last=request.requestId;
          expect(request.mode).toBe("target-bound");
          expect(request.targetProof).toMatchObject({range:{from:at,to:at+3},oldText:"<?>"});
          const started=request.graphSnapshot!.result;if(started.status!=="started")throw Error("draft rejected");
          const selected=started.candidateReferences.find(ref=>sourceReferenceText(ref,true)===picks[ordinal]);
          expect(selected).toBeDefined();
          expect(started.candidateReferences.some(ref=>sourceReferenceText(ref,true)==="Outside")).toBe(false);
          await emit(started);const retired=waitForPickRetirement(idle);
          await emit({...started,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
          expected=expected.slice(0,at)+picks[ordinal]+expected.slice(at+3);edits.push({from:at,to:at+3,text:picks[ordinal]!});
          expect(doc.getText()).toBe(expected);expect(patches).toEqual(edits);
        }
        const compiled=await currentCompleted(expected);
        const evaluation=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,
          buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
        expect(evaluation.errors).toEqual([]);
        expect([...evaluation.computedGeometry.values()].find(g=>g.name==="First")).toMatchObject({x:kind==="joined"?10:15,y:1});
        expect([...evaluation.computedGeometry.values()].find(g=>g.name==="Second")).toMatchObject({x:kind==="joined"?35:40,y:2});
        for(let i=0;i<3;i++)await undo();expect(doc.getText()).toBe(source);
      });
    });
  it.each(["angle","distance","tangentAngle","lineDistance","lineAngle"].flatMap(builtin=>[true,false].flatMap(saved=>[1,2].flatMap(count=>
    [[0,1],[1,0]].map(order=>({builtin,saved,count,order}))))))(
    "#2916 registered whole $builtin saved=$saved count=$count order=$order",async({builtin,saved,count,order})=>{
      let source=sharedMeasurementFixture("direct").replace("pathDistance(path:Parts::Rail,point1:Parts::Rail#start,point2:Parts::Rail#end",builtin==="tangentAngle"?"tangentAngle(path:<?>,point:<?>":builtin+"(<?>,<?>");
      if(!saved)source=source.replace('import "./lib.nui" as lib\n',"").replace("instance Saved=lib::Mark()\n","");
      if(count===1)source=source.replace("instance Two=Shape(base:(30,40),len:35)\n","").replace("point Second=coordinate(x:Two.Measure,y:2)\n","");
      const picks=builtin==="tangentAngle"?["Parts::BC","C"]:builtin==="lineDistance"?["C","Parts::AB"]:builtin==="lineAngle"?["Parts::AB#end","Parts::BC#start"]:["A","C"];
      const valuePosition=(text:string,ordinal:number)=>{
        const start=text.indexOf(builtin+"(",text.indexOf("const Measure"))+builtin.length+1;
        if(builtin==="tangentAngle"){const key=["path","point"][ordinal]!;return text.indexOf(key+":",start)+key.length+1;}
        return ordinal===0?start:text.indexOf(",",start)+1;
      };
      await setupNative(source,valuePosition(source,order[0]!),"<?>",async({doc,editor,run,replies,patches,emit,pickListenerCount,waitForPickRetirement,currentDraftAt,currentCompleted,acknowledge,rust})=>{
        let expected=source;let previous:number|undefined;const edits:typeof patches=[];
        for(const ordinal of order){
          const at=valuePosition(expected,ordinal),anchor=doc.positionAt(at),active=doc.positionAt(at+3);
          Object.assign(editor.selection,{anchor,active,start:anchor,end:active,isEmpty:false});editor.selections=[editor.selection];await acknowledge();
          expect((await currentDraftAt(at+1)).compiled.document).toBeNull();
          const idle=pickListenerCount();await run();
          const request=await vi.waitFor(()=>{const r=replies().findLast(q=>q.type==="referencePickStartRequest");
            if(!r?.graphSnapshot||r.requestId===previous)throw Error("missing typed measurement graph");return r;},{timeout:5000});previous=request.requestId;
          const started=request.graphSnapshot!.result;if(started.status!=="started")throw Error("measurement draft rejected");
          const selected=started.candidateReferences.find(ref=>sourceReferenceText(ref,true)===picks[ordinal]);expect(selected).toBeDefined();
          await emit(started);const retired=waitForPickRetirement(idle);await emit({...started,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
          expected=expected.slice(0,at)+picks[ordinal]+expected.slice(at+3);edits.push({from:at,to:at+3,text:picks[ordinal]!});
          expect(doc.getText()).toBe(expected);expect(patches).toEqual(edits);
        }
        const completed=await currentCompleted(expected);
        const evaluation=evaluationPayloadToResult(await rust.evaluate(completed.document.elements,buildEvaluationOptions({compiledDocument:completed,evaluationLimitIndex:undefined})));
        expect(evaluation.errors).toEqual([]);
        const first=[...evaluation.computedGeometry.values()].find(g=>g.name==="First");
        expect(first?.kind).toBe("point");
        if(first?.kind==="point")expect(first.x).toBeCloseTo(builtin==="angle"?Math.atan2(5,10)*180/Math.PI:builtin==="tangentAngle"||builtin==="lineAngle"?90:builtin==="lineDistance"?5:Math.hypot(10,5),10);
      });
    });

  it.each((["file","example","module"] as const).flatMap(owner=>(owner==="module"?["measurement","valid"]:["measurement","dependent","valid"]).flatMap(mode=>[false,...(mode==="valid"?[true]:[])].map(native=>({owner,mode,native})))))("#2916 registered declared scalar publication $owner $mode native=$native",async({owner,mode,native})=>{
    const source=owner==="module"?sharedMeasurementFixture("direct"):documentMeasurementFixture(owner,"angle",0,true,false).replace("angle(<?>,<?>)","angle(A,C)");
    const old=owner==="module"?"Parts::Rail#end":"A";
    const at=source.indexOf(owner==="module"?"point2:"+old:"angle("+old,source.indexOf("const Measure"))+(owner==="module"?"point2:".length:"angle(".length);
    await setupNative(source,at,old,async({doc,runAndWaitForPickStart,patches,emit,pickListenerCount,waitForPickRetirement,rust,undo,redo})=>{
      const idle=pickListenerCount();const request=await runAndWaitForPickStart();
      const started=request.graphSnapshot!.result;if(started.status!=="started")throw Error("occupied rejected");
      const selected=started.candidateReferences.find(ref=>sourceReferenceText(ref,true)==="B");expect(selected).toBeDefined();
      await emit(started);const retired=waitForPickRetirement(idle);
      let intervened=false;let decoded=false;
      if(mode!=="valid")mocks.evaluateRust=async input=>{
        const result=await rust.evaluateInput(input);
        const measurementIds=input.bindingVersions?.versions.filter(version=>
          (version.initializer as {target?:{name?:string}}|undefined)?.target?.name===(owner==="module"?"pathDistance":"angle")).map(version=>version.bindingId);
        const target=result.computedScalarBindings?.filter(row=>(mode==="dependent"?!measurementIds?.includes(row.bindingId):!measurementIds||measurementIds.includes(row.bindingId))&&row.evaluation.status==="ok"&&
          row.evaluation.value.kind==="number"&&row.evaluation.value.value===(owner==="module"?35:mode==="dependent"?180:90))??[];
        // Actual completed replacement has Measure=90 (or second Module
        // occurrence=35), while the prewrite tuple is independently different.
        if(target.length&&!intervened){
          expect(target).toHaveLength(1);
          const selectedRow=target[0]!;expect(selectedRow.evaluation.type).toEqual({kind:"number"});
          intervened=true;
          const forged={...result,computedScalarBindings:result.computedScalarBindings?.map(row=>
            row.bindingId===selectedRow.bindingId&&row.evaluation.status==="ok"?
              {...row,evaluation:{...row.evaluation,type:{kind:"optional" as const,valueType:{kind:"number" as const}}}}:row)};
          // This publication is internally well-typed and survives the
          // existing raw decoder. It is wrong for the authored declaration.
          expect(evaluationPayloadToResult(forged).computedScalarBindings?.get(selectedRow.bindingId)?.type).toEqual({kind:"optional",valueType:{kind:"number"}});
          decoded=true;return forged;
        }
        return result;
      };
      const wire=mocks.actualNativeRustProcess&&vi.spyOn(mocks.actualNativeRustProcess,"requestWithWireReceipt");
      try{await emit({...started,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;if(native)expect(wire).toHaveBeenCalledTimes(0);}finally{wire?.mockRestore();}
      if(mode!=="valid"){expect(intervened).toBe(true);expect(decoded).toBe(true);expect(patches).toEqual([]);expect(doc.getText()).toBe(source);}
      else{
        expect(patches).toEqual([{from:at,to:at+old.length,text:"B"}]);
        expect(doc.getText()).toBe(source.slice(0,at)+"B"+source.slice(at+old.length));
        const filled=doc.getText();await undo();expect(doc.getText()).toBe(source);if(native){await redo();expect(doc.getText()).toBe(filled);}
      }
    },undefined,undefined,undefined,undefined,native?{nativeTransition:true}:undefined);
  },60000);

  const registeredBuiltinFixtures=[
    {builtin:"angle",roles:["point","point"],picks:["A","C"],expected:Math.atan2(5,12)*180/Math.PI},
    {builtin:"distance",roles:["point","point"],picks:["A","C"],expected:13},
    {builtin:"pathDistance",roles:["path","point","point"],picks:["Rail","Rail#start","B"],expected:12},
    {builtin:"tangentAngle",roles:["path","point"],picks:["BC","C"],expected:90},
    {builtin:"lineDistance",roles:["point","line"],picks:["C","AB"],expected:5},
    {builtin:"lineAngle",roles:["geometryEndpoint","geometryEndpoint"],picks:["AB#end","BC#start"],expected:90}
  ] as const;
  it("#2916 registered builtin matrix covers every geometry-only numeric signature and ordinal",async()=>{
    const {BUILTIN_FUNCTION_DEFINITIONS}=await import("@nuinuicad/nui-language");
    const registry=BUILTIN_FUNCTION_DEFINITIONS.flatMap(fn=>fn.signatures.flatMap((signature,index)=>{
      const roles=signature.parameters.map(parameter=>typeof parameter.type==="string"?parameter.type:parameter.type.kind);
      return signature.returnType.kind==="number"&&roles.length&&roles.every(role=>["point","line","path","geometryEndpoint"].includes(role))
        ?roles.map((role,ordinal)=>[fn.name,index,ordinal,role].join(".")):[];
    }));
    const covered=registeredBuiltinFixtures.flatMap(fixture=>{
      expect(fixture.picks).toHaveLength(fixture.roles.length);
      return fixture.roles.map((role,ordinal)=>[fixture.builtin,0,ordinal,role].join("."));
    });
    expect(new Set(covered).size).toBe(covered.length);
    expect(covered.sort()).toEqual(registry.sort());
  });
  it.each((["file","example"] as const).flatMap(owner=>registeredBuiltinFixtures.flatMap(({builtin,picks,expected:expectedValue})=>[0,1,2].flatMap(depth=>
    [true,false].flatMap(saved=>[false,...(saved&&(owner==="file"?depth===1:depth===2)?[true]:[])].map(native=>({owner,builtin,picks,expectedValue,depth,saved,native,withModule:owner==="example"&&depth===2,order:builtin==="pathDistance"?[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]][depth*2+(saved?0:1)]!:(saved?[0,1]:[1,0])})))))))(
    "#2916 registered document $owner whole $builtin depth=$depth saved=$saved order=$order native=$native",async({owner,builtin,picks,expectedValue,depth,saved,withModule,order,native})=>{
      const source=documentMeasurementFixture(owner,builtin,depth,saved,withModule);
      const valuePosition=(text:string,ordinal:number)=>{
        const start=text.indexOf(builtin+"(",text.indexOf("const Measure"))+builtin.length+1;
        if(builtin==="pathDistance"||builtin==="tangentAngle"){
          const key=(builtin==="pathDistance"?["path","point1","point2"]:["path","point"])[ordinal]!;return text.indexOf(key+":",start)+key.length+1;
        }
        return ordinal===0?start:text.indexOf(",",start)+1;
      };
      await setupNative(source,valuePosition(source,order[0]!),"<?>",async({doc,editor,runAndWaitForPickStart,patches,emit,pickListenerCount,waitForPickRetirement,currentDraftAt,currentCompleted,acknowledge,rust,undo,redo})=>{
        let expected=source;let previous:number|undefined;const edits:typeof patches=[];
        for(const ordinal of order){
          const at=valuePosition(expected,ordinal),anchor=doc.positionAt(at),active=doc.positionAt(at+3);
          Object.assign(editor.selection,{anchor,active,start:anchor,end:active,isEmpty:false});editor.selections=[editor.selection];await acknowledge();
          const draft=await currentDraftAt(at+1);expect(draft.compiled.document).toBeNull();expect(draft.compiled.unassignedReferenceDraft?.measurementSource?.scalarId).toBeDefined();
          const idle=pickListenerCount();const request=await runAndWaitForPickStart();expect(request.requestId).not.toBe(previous);previous=request.requestId;
          const started=request.graphSnapshot!.result;if(started.status!=="started")throw Error("document draft rejected");
          const selected=started.candidateReferences.find(ref=>sourceReferenceText(ref,true)===picks[ordinal]);expect(selected).toBeDefined();
          await emit(started);const retired=waitForPickRetirement(idle);
          const wire=mocks.actualNativeRustProcess&&vi.spyOn(mocks.actualNativeRustProcess,"requestWithWireReceipt");
          try{await emit({...started,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;if(native)expect(wire).toHaveBeenCalledTimes(0);}finally{wire?.mockRestore();}
          expected=expected.slice(0,at)+picks[ordinal]+expected.slice(at+3);edits.push({from:at,to:at+3,text:picks[ordinal]!});
          expect(doc.getText()).toBe(expected);expect(patches).toEqual(edits);
        }
        const completed=await currentCompleted(expected);
        const evaluation=evaluationPayloadToResult(await rust.evaluate(completed.document.elements,buildEvaluationOptions({compiledDocument:completed,evaluationLimitIndex:undefined})));
        expect(evaluation.errors).toEqual([]);
        const reader=[...evaluation.computedGeometry.values()].find(g=>g.name==="Reader");
        expect(reader?.kind).toBe("point");if(reader?.kind==="point")expect(reader.x).toBeCloseTo(2*expectedValue,10);
        for(let undoIndex=0;undoIndex<order.length;undoIndex++)await undo();expect(doc.getText()).toBe(source);if(native){for(let i=0;i<order.length;i++)await redo();expect(doc.getText()).toBe(expected);}
      },undefined,undefined,undefined,undefined,native?{nativeTransition:true}:undefined);
    },60000);

  it.each((["file","example"] as const).flatMap(owner=>["extract","transformCopy","bezier","prefix"].flatMap(kind=>
    [[0,1,2],[2,1,0]].map(order=>({owner,kind,order})))))(
    "#2916 registered static document $owner $kind stages order=$order",async({owner,kind,order})=>{
      let source=documentMeasurementFixture(owner,"pathDistance",1,true,false);
      const rail="line Rail=join(paths:[AB,BC],closed:false)";
      if(kind==="extract")source=source.replace(rail,rail+"\nextract Gen(source:Rail,parts:[Whole:start..end])");
      if(kind==="transformCopy")source=source.replace(rail,rail+"\ntransformCopy Gen(startPoint:A,endPoint:C,parts:[Whole:Rail])");
      if(kind==="bezier")source=source.replace(rail,"curve Rail=bezier(start:A,end:B,startAngle:20,startLength:3,endAngle:0,endLength:3)");
      if(kind==="prefix")source=source.replace(rail,rail+"\nreverse Rail()").replace("point2:<?>)","point2:<?>)\nreverse Rail()");
      const path=kind==="extract"||kind==="transformCopy"?(owner==="example"?"Gen.Whole":"G0::Gen.Whole"):"Rail";
      const picks=[path,path+"#start",path+"#end"];
      const valuePosition=(text:string,ordinal:number)=>{const key=["path","point1","point2"][ordinal]!;
        return text.indexOf(key+":",text.indexOf("const Measure"))+key.length+1;};
      await setupNative(source,valuePosition(source,order[0]!),"<?>",async({doc,editor,run,replies,patches,emit,pickListenerCount,waitForPickRetirement,currentDraftAt,currentCompleted,acknowledge,rust,undo})=>{
        let expected=source;let previous:number|undefined;const edits:typeof patches=[];
        for(const ordinal of order){
          const at=valuePosition(expected,ordinal),anchor=doc.positionAt(at),active=doc.positionAt(at+3);
          Object.assign(editor.selection,{anchor,active,start:anchor,end:active,isEmpty:false});editor.selections=[editor.selection];await acknowledge();
          const draft=await currentDraftAt(at+1);expect(draft.compiled.document).toBeNull();expect(draft.compiled.unassignedReferenceDraft?.measurementSource?.scalarId).toBeDefined();
          const idle=pickListenerCount();await run();
          const request=await vi.waitFor(()=>{const r=replies().findLast(q=>q.type==="referencePickStartRequest");
            if(!r?.graphSnapshot||r.requestId===previous)throw Error("missing typed generated/stage draft");return r;},{timeout:5000});previous=request.requestId;
          const started=request.graphSnapshot!.result;if(started.status!=="started")throw Error("document stage draft rejected");
          const selected=started.candidateReferences.find(ref=>sourceReferenceText(ref,true)===picks[ordinal]);expect(selected).toBeDefined();
          await emit(started);const retired=waitForPickRetirement(idle);await emit({...started,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
          expected=expected.slice(0,at)+picks[ordinal]+expected.slice(at+3);edits.push({from:at,to:at+3,text:picks[ordinal]!});
          expect(doc.getText()).toBe(expected);expect(patches).toEqual(edits);
        }
        const completed=await currentCompleted(expected);
        const evaluation=evaluationPayloadToResult(await rust.evaluate(completed.document.elements,buildEvaluationOptions({compiledDocument:completed,evaluationLimitIndex:undefined})));
        expect(evaluation.errors).toEqual([]);
        const pathGeometry=[...evaluation.computedGeometry.values()].find(geometry=>geometry.name===(path.includes(".")?"Whole":"Rail"));
        if(!pathGeometry||pathGeometry.kind==="point"||pathGeometry.kind==="text"||pathGeometry.kind==="image")throw Error("missing native path");
        const measured=kind==="bezier"?pathGeometry.length:17;
        expect(measured).toBeGreaterThan(12);
        const reader=[...evaluation.computedGeometry.values()].find(g=>g.name==="Reader");
        expect(reader?.kind).toBe("point");if(reader?.kind==="point")expect(reader.x).toBeCloseTo(measured*2,9);
        for(let undoIndex=0;undoIndex<order.length;undoIndex++)await undo();expect(doc.getText()).toBe(source);
      });
    });

  it.each((["file","example"] as const).flatMap(owner=>["occupied","forged-scalar","forged-type","missing-reader","stale-final","offpath","cancel"].map(mode=>({owner,mode}))))(
    "#2916 registered document $owner partial $mode",async({owner,mode})=>{
      const source=documentMeasurementFixture(owner,"pathDistance",1,true,false)
        .replace("path:<?>,point1:<?>,point2:<?>","path:Rail,point1:A,point2:<?>");
      const occupied=mode==="occupied";
      const at=source.indexOf(occupied?"point1:A":"point2:<?>",source.indexOf("const Measure"))+"point1:".length;
      await setupNative(source,at,occupied?"A":"<?>",async({doc,editor,acknowledge,run,replies,patches,emit,pickListenerCount,waitForPickRetirement,currentDraftAt,currentCompleted,rust,savedPath,undo})=>{
        async function choose(name:string,previous?:number){
          const idle=pickListenerCount();await run();
          const request=await vi.waitFor(()=>{const r=replies().findLast(q=>q.type==="referencePickStartRequest");
            if(!r?.graphSnapshot||r.requestId===previous)throw Error("missing current typed draft");return r;},{timeout:5000});
          const started=request.graphSnapshot!.result;if(started.status!=="started")throw Error("partial rejected");
          const selected=started.candidateReferences.find(ref=>sourceReferenceText(ref,true)===name);
          expect(selected).toBeDefined();expect(started.candidateReferences.some(ref=>sourceReferenceText(ref,true)==="Outside")).toBe(false);
          await emit(started);return {started,selected,retired:waitForPickRetirement(idle),request};
        }
        if(occupied){
          const first=await choose("A");expect(first.request.targetProof).toMatchObject({range:{from:at,to:at+1},oldText:"A"});
          await emit({...first.started,status:"confirmed",resultKind:"geometry",references:[first.selected!]});await first.retired;
          expect(patches).toEqual([]);expect(doc.getText()).toBe(source);
          const caret=doc.positionAt(at);Object.assign(editor.selection,{anchor:caret,active:caret,start:caret,end:caret,isEmpty:true});editor.selections=[editor.selection];await acknowledge();
          const next=await choose("B",first.request.requestId);
          await emit({...next.started,status:"confirmed",resultKind:"geometry",references:[next.selected!]});await next.retired;
          const partial=source.slice(0,at)+"B"+source.slice(at+1);expect(doc.getText()).toBe(partial);
          const hole=partial.indexOf("point2:<?>",partial.indexOf("const Measure"))+"point2:".length;
          expect((await currentDraftAt(hole+1)).compiled.document).toBeNull();
          const anchor=doc.positionAt(hole),active=doc.positionAt(hole+3);Object.assign(editor.selection,{anchor,active,start:anchor,end:active,isEmpty:false});editor.selections=[editor.selection];await acknowledge();
          const last=await choose("C",next.request.requestId);
          await emit({...last.started,status:"confirmed",resultKind:"geometry",references:[last.selected!]});await last.retired;
          const final=partial.slice(0,hole)+"C"+partial.slice(hole+3);expect(doc.getText()).toBe(final);
          expect(patches).toEqual([{from:at,to:at+1,text:"B"},{from:hole,to:hole+3,text:"C"}]);
          const completed=await currentCompleted(final);
          const result=evaluationPayloadToResult(await rust.evaluate(completed.document.elements,buildEvaluationOptions({compiledDocument:completed,evaluationLimitIndex:undefined})));
          expect(result.errors).toEqual([]);expect([...result.computedGeometry.values()].find(g=>g.name==="Reader")).toMatchObject({x:10,y:1});
          await undo();await undo();expect(doc.getText()).toBe(source);return;
        }
        const {started,selected,retired}=await choose("B");
        const saved=await readFile(savedPath,"utf8");let intervened=false;let decodedType=false;
        if(mode==="forged-scalar"||mode==="forged-type"||mode==="missing-reader"||mode==="stale-final")mocks.evaluateRust=async input=>{
          const result=await rust.evaluateInput(input);
          const reader=result.computedGeometry.find(g=>g.name==="Reader");
          if(reader&&!intervened){
            expect(result.effectiveEnabledElementIds).toContain(reader.elementId);expect(result.evaluatedElementIds).toContain(reader.elementId);
            intervened=true;
            if(mode==="stale-final")await writeFile(savedPath,saved+"\n");
            else if(mode==="missing-reader")return {...result,computedGeometry:result.computedGeometry.filter(g=>g.elementId!==reader.elementId)};
            else {
              const rows=result.computedScalarBindings?.filter(row=>row.evaluation.status==="ok"&&row.evaluation.value.kind==="number"&&row.evaluation.value.value===12)??[];
              expect(rows).toHaveLength(1);
              const forged={...result,computedScalarBindings:result.computedScalarBindings?.map(row=>row.bindingId===rows[0]!.bindingId&&row.evaluation.status==="ok"&&row.evaluation.value.kind==="number"?
                {...row,evaluation:mode==="forged-type"?{...row.evaluation,type:{kind:"optional" as const,valueType:{kind:"number" as const}}}:
                  {...row.evaluation,value:{kind:"number" as const,value:13}}}:row)};
              if(mode==="forged-type"){
                expect(evaluationPayloadToResult(forged).computedScalarBindings?.get(rows[0]!.bindingId)?.type).toEqual({kind:"optional",valueType:{kind:"number"}});
                decodedType=true;
              }
              return forged;
            }
          }
          return result;
        };
        try{
          if(mode==="cancel")await emit({...started,status:"canceled"});
          else await emit({...started,status:"confirmed",resultKind:"geometry",references:[mode==="offpath"?{base:"Outside"}:selected!]});
          await retired;
          if(mode==="forged-scalar"||mode==="forged-type"||mode==="missing-reader"||mode==="stale-final")expect(intervened).toBe(true);
          if(mode==="forged-type")expect(decodedType).toBe(true);
          expect(patches).toEqual([]);expect(doc.getText()).toBe(source);
        }finally{if(mode==="stale-final")await writeFile(savedPath,saved);}
      });
    });

  it("#2916 registered existing closed path measurement keeps canonical shortest interval",async()=>{
    const source=sharedMeasurementFixture("direct").replace("line Rail=join(paths:[AB,BC],closed:false)",
      "line CA=segment(start:C,end:A)\nline Rail=join(paths:[AB,BC,CA],closed:true)")
      .replace("point1:Parts::Rail#start,point2:Parts::Rail#end","point1:A,point2:B");
    const at=source.indexOf("point2:B",source.indexOf("const Measure"))+"point2:".length;
    await setupNative(source,at,"B",async({doc,run,replies,patches,emit,pickListenerCount,waitForPickRetirement,currentCompleted,rust})=>{
      const idle=pickListenerCount();await run();
      const request=await vi.waitFor(()=>{const r=replies().findLast(q=>q.type==="referencePickStartRequest");
        if(!r?.graphSnapshot)throw Error("missing exact closed measurement");return r;},{timeout:5000});
      const started=request.graphSnapshot!.result;if(started.status!=="started")throw Error("closed rejected");
      const selected=started.candidateReferences.find(ref=>sourceReferenceText(ref,true)==="C");
      expect(selected).toBeDefined();expect(started.candidateReferences.some(ref=>sourceReferenceText(ref,true)==="Outside")).toBe(false);
      await emit(started);const retired=waitForPickRetirement(idle);
      await emit({...started,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
      const edited=source.slice(0,at)+"C"+source.slice(at+1);
      expect(patches).toEqual([{from:at,to:at+1,text:"C"}]);expect(doc.getText()).toBe(edited);
      const completed=await currentCompleted(edited);
      const evaluation=evaluationPayloadToResult(await rust.evaluate(completed.document.elements,buildEvaluationOptions({compiledDocument:completed,evaluationLimitIndex:undefined})));
      expect(evaluation.errors).toEqual([]);
      const first=[...evaluation.computedGeometry.values()].find(g=>g.name==="First");
      expect(first?.kind).toBe("point");if(first?.kind==="point")expect(first.x).toBeCloseTo(Math.hypot(10,5),10);
    });
  });

  it.each(["offpath","wrong-owner","wrong-kind","stale-final","forged-scalar","missing-first-release","missing-second-release","cancel"] as const)(
    "#2916 registered partial measurement refuses %s",async mode=>{
      const source=sharedMeasurementFixture("direct").replace("point2:Parts::Rail#end","point2:<?>");
      const at=source.indexOf("point2:<?>",source.indexOf("const Measure"))+"point2:".length;
      await setupNative(source,at,"<?>",async({doc,run,replies,patches,emit,pickListenerCount,waitForPickRetirement,rust,savedPath})=>{
        const idle=pickListenerCount();await run();
        const request=await vi.waitFor(()=>{const r=replies().findLast(q=>q.type==="referencePickStartRequest");
          if(!r?.graphSnapshot)throw Error("missing partial measurement graph");return r;},{timeout:5000});
        const started=request.graphSnapshot!.result;if(started.status!=="started")throw Error("partial rejected");
        const selected=started.candidateReferences.find(ref=>sourceReferenceText(ref,true)==="Parts::Rail#end");
        expect(selected).toBeDefined();
        expect(started.candidateReferences.some(ref=>sourceReferenceText(ref,true)==="Outside")).toBe(false);
        await emit(started);const retired=waitForPickRetirement(idle);
        const saved=await readFile(savedPath,"utf8");let intervened=false;let removedRelease=false;
        if(mode==="stale-final"||mode==="forged-scalar"||mode==="missing-first-release"||mode==="missing-second-release")mocks.evaluateRust=async input=>{
          const result=await rust.evaluateInput(input);
          const measurements=input.bindingVersions?.versions.filter(version=>
            (version.initializer as {target?:{name?:string}}|undefined)?.target?.name==="pathDistance")??[];
          if(measurements.length===2&&!intervened){
            intervened=true;
            if(mode==="stale-final")await writeFile(savedPath,saved+"\n");
            else if(mode==="missing-first-release"||mode==="missing-second-release"){
              const name=mode==="missing-first-release"?"First":"Second";
              const removed=result.computedGeometry.filter(row=>row.name===name);
              removedRelease=removed.length===1&&result.effectiveEnabledElementIds.includes(removed[0]!.elementId)&&
                result.evaluatedElementIds.includes(removed[0]!.elementId);
              return {...result,computedGeometry:result.computedGeometry.filter(row=>row.name!==name)};
            }else{
              const id=measurements[1]!.bindingId;
              return {...result,computedScalarBindings:result.computedScalarBindings?.map(row=>
                row.bindingId===id&&row.evaluation.status==="ok"&&row.evaluation.value.kind==="number"
                  ?{...row,evaluation:{...row.evaluation,value:{kind:"number",value:row.evaluation.value.value+1}}}:row)};
            }
          }
          return result;
        };
        try{
          if(mode==="cancel")await emit({...started,status:"canceled"});
          else await emit({...started,status:"confirmed",resultKind:"geometry",references:[
            mode==="offpath"?{base:"Outside"}:mode==="wrong-owner"?{base:"Sibling::Rail",pointKey:"end"}:
            mode==="wrong-kind"?{base:"Parts::Rail"}:selected!]});
          await retired;
          if(mode==="stale-final"||mode==="forged-scalar"||mode==="missing-first-release"||mode==="missing-second-release")expect(intervened).toBe(true);
          if(mode==="missing-first-release"||mode==="missing-second-release")expect(removedRelease).toBe(true);
          expect(patches).toEqual([]);expect(doc.getText()).toBe(source);
        }finally{if(mode==="stale-final")await writeFile(savedPath,saved);}
      });
    });

  it("#2916 registered partial occupied reselect, no-op, save/reopen and final one-edit Undo",async()=>{
    const dir=realpathSync(await mkdtemp(join(tmpdir(),"nui-2916-measurement-reopen-")));
    const source=sharedMeasurementFixture("direct").replace("point2:Parts::Rail#end","point2:<?>");
    const old="Parts::Rail#start",at=source.indexOf("point1:"+old,source.indexOf("const Measure"))+"point1:".length;
    let original:TestDocument|undefined;
    try{
      await setupNative(source,at+1,"",async({doc,editor,run,replies,patches,emit,pickListenerCount,waitForPickRetirement,acknowledge,currentDraftAt})=>{
        original=doc;let previous:number|undefined;
        for(const replacement of [old,"B"]){
          const idle=pickListenerCount();await run();
          const request=await vi.waitFor(()=>{const r=replies().findLast(q=>q.type==="referencePickStartRequest");
            if(!r?.graphSnapshot||r.requestId===previous)throw Error("missing occupied partial graph");return r;},{timeout:5000});
          previous=request.requestId;
          expect(request.targetProof).toMatchObject({range:{from:at,to:at+old.length},oldText:old});
          const started=request.graphSnapshot!.result;if(started.status!=="started")throw Error("partial rejected");
          const selected=started.candidateReferences.find(ref=>sourceReferenceText(ref,true)===replacement);expect(selected).toBeDefined();
          await emit(started);const retired=waitForPickRetirement(idle);
          await emit({...started,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
          if(replacement===old){expect(patches).toEqual([]);expect(doc.getText()).toBe(source);
            const caret=doc.positionAt(at+1);Object.assign(editor.selection,{anchor:caret,active:caret,start:caret,end:caret,isEmpty:true});
            editor.selections=[editor.selection];await acknowledge();}
        }
        const saved=source.slice(0,at)+"B"+source.slice(at+old.length);
        expect(patches).toEqual([{from:at,to:at+old.length,text:"B"}]);expect(doc.getText()).toBe(saved);
        const partial=await currentDraftAt(saved.indexOf("point2:<?>",saved.indexOf("const Measure"))+"point2:".length+1);
        expect(partial.compiled.document).toBeNull();
        await writeFile(join(dir,"root.nui"),saved);
      },dir);
      const saved=await readFile(join(dir,"root.nui"),"utf8");
      const hole=saved.indexOf("point2:<?>",saved.indexOf("const Measure"))+"point2:".length;
      await setupNative(saved,hole,"<?>",async({doc,run,replies,patches,emit,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo})=>{
        expect(doc).not.toBe(original);expect(doc.uri.toString()).toBe(original?.uri.toString());
        const idle=pickListenerCount();await run();
        const request=await vi.waitFor(()=>{const r=replies().findLast(q=>q.type==="referencePickStartRequest");
          if(!r?.graphSnapshot)throw Error("missing saved resumed graph");return r;},{timeout:5000});
        const started=request.graphSnapshot!.result;if(started.status!=="started")throw Error("resume rejected");
        const selected=started.candidateReferences.find(ref=>sourceReferenceText(ref,true)==="Parts::Rail#end");expect(selected).toBeDefined();
        await emit(started);const retired=waitForPickRetirement(idle);
        await emit({...started,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
        const final=saved.slice(0,hole)+"Parts::Rail#end"+saved.slice(hole+3);
        expect(patches).toEqual([{from:hole,to:hole+3,text:"Parts::Rail#end"}]);expect(doc.getText()).toBe(final);
        const completed=await currentCompleted(final);
        const evaluated=evaluationPayloadToResult(await rust.evaluate(completed.document.elements,buildEvaluationOptions({compiledDocument:completed,evaluationLimitIndex:undefined})));
        expect(evaluated.errors).toEqual([]);
        expect([...evaluated.computedGeometry.values()].find(g=>g.name==="First")).toMatchObject({x:5,y:1});
        expect([...evaluated.computedGeometry.values()].find(g=>g.name==="Second")).toMatchObject({x:5,y:2});
        await undo();expect(doc.getText()).toBe(saved);
      },dir);
    }finally{await rm(dir,{recursive:true,force:true});}
  });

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

describe("#3013 static compiler census with saved nested Modules",()=>{
  it("enumerates exact drawable and immutable value identities for two call paths",async()=>{
    const lib=["nui 1","module Nested(base:point) {",
      "point Mark=offset(from:base,dx:2,dy:4)",
      'text Caption=label(text:"label",anchor:base+(1,2),size:3)',
      "export { Mark }","}","export module Part(base:point) {",
      "instance Inner=Nested(base:base)","point Mark=from(source:Inner.Mark)","export { Mark }","}"].join("\n");
    const source=["nui 1",'import "./lib.nui" as lib',
      "point A=coordinate(x:0,y:0)","point B=coordinate(x:80,y:20)",
      "instance Work=lib::Part(base:A)","instance Other=lib::Part(base:B)",
      "point Read=offset(from:Work.Mark,dx:1,dy:1)"].join("\n");
    const from=source.indexOf("base:A")+5;
    await setupNative(source,from,"A",async({currentCompleted,rust})=>{
      const compiled=await currentCompleted(source);
      const {prepareRustEvaluation}=await import("../../src/geometry/rustEvaluationRunner");
      const {staticRuntimePublicationCensus,verifyStaticRuntimePublicationCensus}=await import("../../src/geometry/runtimePublicationCensus");
      const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
      const native=evaluationPayloadToResult(await rust.evaluateInput(prepared.input));
      expect(native.errors).toEqual([]);
      const census=staticRuntimePublicationCensus(compiled,prepared);
      if(census.status!=="static-census")throw Error("Expected static saved Module census: "+census.status);
      expect(verifyStaticRuntimePublicationCensus(census.census,native)).toEqual({status:"static-census-matches"});
      expect(census.census.instances.size).toBe(4);
      const inline=[...census.census.values].filter(([,row])=>row.occurrence.sourceStatementId.includes("inline-point-offset"));
      expect(inline).toHaveLength(2);
      expect(inline[0]![1].occurrence.instancePath).not.toEqual(inline[1]![1].occurrence.instancePath);
      const instanceRows=new Map(native.instanceBaseGeometry),first=[...instanceRows.keys()][0]!;
      instanceRows.delete(first);
      expect(verifyStaticRuntimePublicationCensus(census.census,{...native,instanceBaseGeometry:instanceRows}))
        .toEqual({status:"missing-publication",field:"instanceBaseGeometry",key:first});
    },undefined,undefined,lib);
  });
});

describe("#3013 compiler-owned change seeds across Module argument occurrences",()=>{
  it("includes changed nested inline values but never unrelated sibling calls or caller inputs",async()=>{
    const libraryText=["nui 1","module Nested(base:point) {",
      "point Mark=offset(from:base,dx:2,dy:4)",
      'text Caption=label(text:"label",anchor:base+(1,2),size:3)',
      "point Fixed=coordinate(x:9,y:7)","export { Mark }","}",
      "export module Shape(base:point) {","instance Inner=Nested(base:base)","point Mark=from(source:Inner.Mark)",
      "export { Mark }","}"].join("\n");
    const source=["nui 1",'import "./lib.nui" as lib',
      "point A=coordinate(x:0,y:0)","point B=coordinate(x:20,y:10)","point C=coordinate(x:80,y:30)",
      "instance Work=lib::Shape(base:A)","instance Other=lib::Shape(base:C)",
      "point Read=offset(from:Work.Mark,dx:1,dy:1)","point Preserve=offset(from:Other.Mark,dx:1,dy:1)"].join("\n");
    await setupNative(source,source.indexOf("base:A")+5,"A",async({doc,currentCompleted})=>{
      const {proveModuleTopologyImpact,typedDependencyEndpointId,geometryValueOccurrenceKey}=await import("@nuinuicad/nui-language");
      const before=await currentCompleted(source),a=before.typedDependencyGraph!;
      const snapshots=before.moduleMaterialization!.instanceBaseGeometrySnapshots;
      const work=snapshots.find(row=>before.document.elements.find(element=>element.id===row.instanceId)?.name==="Work")!;
      const other=snapshots.find(row=>before.document.elements.find(element=>element.id===row.instanceId)?.name==="Other")!;
      const change=async(text:string)=>{doc.setSourceText(text);doc.version++;emitDocumentChange(doc);return currentCompleted(text);};
      const after=await change(source.replace("base:A","base:B"));
      const result=proveModuleTopologyImpact(a,after.typedDependencyGraph!,[work.instanceId]);
      if(result.status!=="module-topology-impact")throw Error(JSON.stringify(result));
      expect(work.instancePath?.length).toBeGreaterThan(0);
      const inline=before.geometryValueProgram!.filter(row=>row.occurrence.sourceStatementId.includes("inline-point-offset"));
      expect(inline).toHaveLength(2);
      for(const entry of inline){
        const key=geometryValueOccurrenceKey(entry.occurrence),belongs=entry.occurrence.instancePath[0]===work.instancePath![0];
        expect(result.changedSources.has("geometry-value:"+key)).toBe(belongs);
        expect(result.before.values.has(key)).toBe(belongs);expect(result.after.values.has(key)).toBe(belongs);
      }
      for(const name of ["A","B","C","Preserve","Fixed"]){
        for(const element of before.document.elements.filter(row=>row.name===name)){
          expect(result.before.elements.has(element.id)).toBe(false);
        }
      }
      const read=before.document.elements.find(element=>element.name==="Read")!;
      expect(result.after.elements.has(read.id)).toBe(true);
      const proofMembers=a.moduleOccurrenceOwnedEndpoints!.get(work.instanceId)!;
      expect(proofMembers.some(endpoint=>endpoint.kind==="geometry-value"&&result.changedSources.has(typedDependencyEndpointId(endpoint)))).toBe(true);
      expect(proveModuleTopologyImpact(a,after.typedDependencyGraph!,[other.instanceId]).status).toBe("unexpected-dependency-change");
      const unrelated=await change(source.replace("base:A","base:B").replace("base:C","base:B"));
      expect(proveModuleTopologyImpact(a,unrelated.typedDependencyGraph!,[work.instanceId]).status).toBe("unexpected-dependency-change");
    },undefined,undefined,libraryText);
  });
});

it.each(["valid","branch","corrupt-retained","replay-opening"] as const)("#3022 registered Module argument uses current native candidates, including branch changes %s",async(mode)=>{
  const lib=["nui 1","export module Nested(base:point) {",
    "point Mark=offset(from:base,dx:2,dy:4)", 'text Caption=label(text:"x=${base#x}",anchor:(1,2),size:3)',
    'text Inline=label(text:"inline",anchor:base+(1,2),size:3)',
    "point Fixed=coordinate(x:9,y:7)","const closedFlag:boolean=base#x>10","line Poly=polyline(points:[(2,0),(3,1),(4,0)],closed:closedFlag)","if (base#x >= 0) {","point Conditional=offset(from:base,dx:3,dy:1)","}","export { Mark }","}",
    "export module Shape(base:point) {","instance Inner=Nested(base:base)","point Mark=from(source:Inner.Mark)","export {Mark}","}"].join("\n");
  const source=["nui 1",'import "./lib.nui" as lib',"point Old=coordinate(x:0,y:0)",`point New=coordinate(x:${mode==="branch"?-20:20},y:10)`,
    "point OtherBase=coordinate(x:80,y:30)","instance Work=lib::Shape(base:Old)","instance Other=lib::Shape(base:OtherBase)",
    "point Read=offset(from:Work.Mark,dx:1,dy:1)","point Keep=offset(from:Other.Mark,dx:1,dy:1)"].join("\n");
  const from=source.indexOf("base:Old")+5;
  await setupNative(source,from,"Old",async({doc,run,replies,runAndWaitForPickStart,emit,pickListenerCount,waitForPickRetirement,patches,undo,currentCompleted,rust})=>{
    const before=await currentCompleted(source);
    const process=mocks.actualNativeRustProcess!,actual=process.requestWithWireReceipt.bind(process);
    if(mode==="replay-opening"){
      const wire=vi.spyOn(process,"requestWithWireReceipt").mockImplementation(async(input,invocation)=>{
        const earlier=await actual(input,{});await actual(input,invocation);return earlier;
      });
      mocks.showErrorMessage.mockClear();
      try{await run();await vi.waitFor(()=>expect(mocks.showErrorMessage).toHaveBeenCalled(),{timeout:10000});
        expect(replies().filter(message=>message.type==="referencePickStartRequest").some(message=>message.graphSnapshot?.result.status==="started")).toBe(false);
        expect(patches).toEqual([]);expect(doc.getText()).toBe(source);
      }finally{wire.mockRestore();}
      return;
    }
    const idle=pickListenerCount(),request=await runAndWaitForPickStart(),pick=request.graphSnapshot?.result;
    if(pick?.status!=="started")throw Error("No graph Pick");
    const selected=pick.candidateReferences.find(ref=>sourceReferenceText(ref,true)==="New");expect(selected).toBeDefined();
    if(mode==="corrupt-retained")corruptCurrentPickReceipt(before);
    const wire=vi.spyOn(process,"requestWithWireReceipt");
    const retired=waitForPickRetirement(idle);await emit(pick);
    await emit({...pick,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
    expect(wire).not.toHaveBeenCalled();wire.mockRestore();
    const allowed=mode==="valid"||mode==="branch";
    expect(doc.getText()).toBe(allowed?source.replace("base:Old","base:New"):source);
    expect(patches).toHaveLength(allowed?1:0);
    if(mode==="branch"){
      const after=await currentCompleted(source.replace("base:Old","base:New"));
      const actual=evaluationPayloadToResult(await rust.evaluate(after.document.elements,buildEvaluationOptions({compiledDocument:after,evaluationLimitIndex:undefined})));
      expect(actual.errors).toEqual([]);
      expect([...actual.computedGeometry.values()].filter(row=>row.name==="Conditional")).toHaveLength(1);
      await undo();expect(doc.getText()).toBe(source);
    }
    if(mode==="valid"){
      const after=await currentCompleted(source.replace("base:Old","base:New"));
      const {proveModuleTopologyImpact}=await import("@nuinuicad/nui-language");
      const work=before.moduleMaterialization!.instanceBaseGeometrySnapshots.find(snapshot=>
        before.document.elements.find(row=>row.id===snapshot.instanceId)?.name==="Work")!;
      const owned=new Set(work.descendantIds);
      const impact=proveModuleTopologyImpact(before.typedDependencyGraph!,after.typedDependencyGraph!,[work.instanceId]);
      if(impact.status!=="module-topology-impact")throw Error(JSON.stringify(impact));
      for(const name of ["Caption","Poly","Conditional","Inline"]){
        const rows=before.document.elements.filter(row=>row.name===name);
        expect(rows).toHaveLength(2);
        expect(rows.map(row=>impact.before.elements.has(row.id))).toEqual(rows.map(row=>owned.has(row.id)));
      }
      const actual=evaluationPayloadToResult(await rust.evaluate(after.document.elements,buildEvaluationOptions({compiledDocument:after,evaluationLimitIndex:undefined})));
      expect(actual.errors).toEqual([]);
      const caption=[...actual.computedGeometry.values()].find(row=>row.name==="Caption"&&owned.has(row.elementId));
      const poly=[...actual.computedGeometry.values()].find(row=>row.name==="Poly"&&owned.has(row.elementId));
      expect(caption).toMatchObject({kind:"text",text:"x=20"});
      expect(poly).toMatchObject({kind:"polyline",closed:true});
      await undo();expect(doc.getText()).toBe(source);
    }
  },undefined,undefined,lib,undefined,{nativeTransition:true});
},60000);

const generatedNumericFixtureFields=["angleDeg","scale"] as const;
const nativeGeneratedNumericCases=generatedNumericFixtureFields.flatMap(field=>[false,true].flatMap(saved=>["root","module"].map(scope=>({field,saved,scope}))));
it("#3012 native generated numeric coverage tracks the declaration registry",async()=>{
  const {generatedNumericReferenceFieldsFor,generatedDeclarationKinds}=await import("@nuinuicad/nui-language");
  const fields=generatedDeclarationKinds.flatMap(kind=>generatedNumericReferenceFieldsFor(kind).map(field=>kind+"."+field));
  expect(generatedNumericFixtureFields.map(field=>"transformCopy."+field).sort()).toEqual(fields.sort());
  for(const field of generatedNumericFixtureFields)expect(nativeGeneratedNumericCases.filter(row=>row.field===field)).toHaveLength(4);
});
it.each(nativeGeneratedNumericCases)(
  "#3012 native generated numeric property $field saved=$saved $scope",async({field,saved,scope})=>{
    const body=["point A=coordinate(x:2,y:0)","point B=coordinate(x:3,y:0)","point D=coordinate(x:0,y:8)",
      "line Rail=segment(start:A,end:D)",`transformCopy Copied(startPoint:A,endPoint:D,${field}:A#x,parts:[Part:Rail,Tip:B])`,
      "point Reader=from(source:Copied.Part#end)","point Keep=coordinate(x:17,y:50)"];
    const source=["nui 1",...(saved?['import "./lib.nui" as lib',"instance Saved=lib::Mark()"]:[]),
      ...(scope==="root"?body:["module Inner(dx:number) {",...body,"export { Reader }","}","module Outer() {",
        "instance Left=Inner(dx:0)","namespace G {","instance Right=Inner(dx:40)","}","export { Reader: Left.Reader }","}",
        "example {","instance Demo=Outer()","instance Other=Outer()","}","instance Formal=Outer()"])].join("\n");
    const old="A#x",from=source.indexOf(old);
    await setupNative(source,from,old,async({doc,editor,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo,redo})=>{
      const compiled=await currentCompleted(source),lang=await import("@nuinuicad/nui-language");
      const target=lang.queryDslReferencePickTarget({source:{normalizedSource:source,sourceRevision:compiled.spans.sourceMap.sourceRevision},position:from,semantic:{compiled,sourceRevision:compiled.spans.sourceMap.sourceRevision}});
      expect(target&&lang.occupiedConstructionPickSource(compiled,target)).toMatchObject({slotKind:"numericGenerated",label:field});
      const idle=pickListenerCount(),request=await runAndWaitForPickStart();
      const result=request.graphSnapshot!.result,chosen=result.numericCandidates?.find(row=>row.reference.base==="B"&&row.properties.includes("x"));
      expect(chosen).toBeDefined();const retired=waitForPickRetirement(idle);await emit(result);
      const wire=vi.spyOn(mocks.actualNativeRustProcess!,"requestWithWireReceipt");
      try{await emit({...result,status:"confirmed",resultKind:"numericProperty",reference:chosen!.reference,property:"x"});await retired;expect(wire).toHaveBeenCalledTimes(0);}finally{wire.mockRestore();}
      const filled=source.slice(0,from)+"B#x"+source.slice(from+old.length);
      expect(doc.getText()).toBe(filled);expect(patches).toEqual([{from,to:from+old.length,text:"B#x"}]);
      expect(editor.edit).toHaveBeenCalledTimes(1);
      const evalDoc=async(c:LastGoodDslDocument)=>evaluationPayloadToResult(await rust.evaluate(c.document.elements,buildEvaluationOptions({compiledDocument:c,evaluationLimitIndex:undefined})));
      const before=await evalDoc(compiled),after=await evalDoc(await currentCompleted(filled));expect(after.errors).toEqual([]);
      const readers=[...before.computedGeometry.values()].filter(row=>row.name==="Reader");expect(readers).toHaveLength(scope==="root"?1:6);
      for(const row of readers)expect(after.computedGeometry.get(row.elementId)).not.toEqual(row);
      for(const row of [...before.computedGeometry.values()].filter(row=>row.name==="Keep"))expect(after.computedGeometry.get(row.elementId)).toEqual(row);
      await undo();expect(doc.getText()).toBe(source);await redo();expect(doc.getText()).toBe(filled);
    },undefined,undefined,undefined,undefined,{nativeTransition:true});
  },60000);

it.each(["root","module"].flatMap(scope=>[false,true].map(saved=>({scope,saved}))))(
  "#3012 native composite scalar measurement $scope saved=$saved",async({scope,saved})=>{
    const body=["point A=coordinate(x:0,y:0)","point B=coordinate(x:3,y:4)","point C=coordinate(x:6,y:8)",
      "const N:number=distance(A,B)+1","point Reader=coordinate(x:N,y:20)","point Keep=coordinate(x:17,y:50)"];
    const source=["nui 1",...(saved?['import "./lib.nui" as lib',"instance Saved=lib::Mark()"]:[]),
      ...(scope==="root"?body:["module Inner() {",...body,"export { Reader }","}","example {","instance One=Inner()","instance Two=Inner()","}","instance Formal=Inner()"])].join("\n");
    const from=source.indexOf("distance(A,B)")+"distance(A,".length;
    await setupNative(source,from,"B",async({doc,editor,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo,redo})=>{
      const compiled=await currentCompleted(source),lang=await import("@nuinuicad/nui-language");
      const target=lang.queryDslReferencePickTarget({source:{normalizedSource:source,sourceRevision:compiled.spans.sourceMap.sourceRevision},position:from,semantic:{compiled,sourceRevision:compiled.spans.sourceMap.sourceRevision}});
      expect(target&&lang.occupiedConstructionPickSource(compiled,target)).toMatchObject({slotKind:"numericBinding",operandIdentity:{callOrdinal:0,operandOrdinal:1}});
      const idle=pickListenerCount(),request=await runAndWaitForPickStart();
      const result=request.graphSnapshot!.result,chosen=result.candidateReferences.find(row=>row.base==="C");expect(chosen).toBeDefined();
      const retired=waitForPickRetirement(idle);await emit(result);
      const wire=vi.spyOn(mocks.actualNativeRustProcess!,"requestWithWireReceipt");
      try{await emit({...result,status:"confirmed",resultKind:"geometry",references:[chosen!]});await retired;expect(wire).toHaveBeenCalledTimes(0);}finally{wire.mockRestore();}
      const filled=source.slice(0,from)+"C"+source.slice(from+1);expect(doc.getText()).toBe(filled);
      expect(patches).toEqual([{from,to:from+1,text:"C"}]);expect(editor.edit).toHaveBeenCalledTimes(1);
      const c=await currentCompleted(filled),ev=evaluationPayloadToResult(await rust.evaluate(c.document.elements,buildEvaluationOptions({compiledDocument:c,evaluationLimitIndex:undefined})));
      expect(ev.errors).toEqual([]);const rows=[...ev.computedGeometry.values()].filter(row=>row.name==="Reader");expect(rows).toHaveLength(scope==="root"?1:3);
      for(const row of rows)expect(row).toMatchObject({kind:"point",x:11,y:20});
      await undo();expect(doc.getText()).toBe(source);await redo();expect(doc.getText()).toBe(filled);
    },undefined,undefined,undefined,undefined,{nativeTransition:true});
  },60000);

it.each(["unused","direct","scalar","property","measurement","text","pure","pure-alias","layout","forward","nested","view","external","external-forward","external-scalar","forged","stale"] as const)("#3012 native explicit Module export RHS %s",async(mode)=>{
  const source=["nui 1",...(mode.startsWith("external")?['import "./lib.nui" as lib']:[]),
    "module Shape(x:number) {","point Old=coordinate(x:x,y:0)","point NewPoint=coordinate(x:x+20,y:10)",
    "point Fixed=coordinate(x:x+50,y:7)","export { Public: Old, Keep:Fixed }","}",
    ...(mode==="forward"?["module Outer(x:number) {","instance Inner=Shape(x:x)","export { Public: Inner.Public, Keep:Inner.Keep }","}"]:[]),
    ...(mode==="nested"?["module Consumer(base:point) {","point Read=offset(from:base,dx:1,dy:2)","export { Read }","}"]:[]),
    ...(mode==="view"?["module Consumer(base:instance Shape) {","point Read=offset(from:base.Public,dx:1,dy:2)","const VX:number=base.Public#x","point ReadScalar=coordinate(x:VX,y:5)","export { Read }","}"]:[]),
    ...(mode==="text"?["module Consumer(base:point) {",'text Read=label(text:"x=${base#x}",anchor:(2,3),size:3)',"}"]:[]),
    ...(mode==="layout"?[]:["example {"]),"instance A="+(mode==="forward"?"Outer":"Shape")+"(x:0)","instance B="+(mode==="forward"?"Outer":"Shape")+"(x:80)",
    ...(mode==="direct"||mode==="forward"?["line Read=segment(start:A.Public,end:A.Keep)","point Other=offset(from:B.Public,dx:1,dy:2)"]:[]),
    ...(mode==="scalar"?["const X: number=A.Public#x","point Read=coordinate(x:X,y:7)"]:[]),
    ...(mode==="pure"?["const P:point=from(source:A.Public)","point Read=offset(from:P,dx:1,dy:2)"]:[]),
    ...(mode==="pure-alias"?["const P:point=A.Public","point Read=offset(from:P,dx:1,dy:2)"]:[]),
    ...(mode==="property"?["point Read=coordinate(x:A.Public#x,y:A.Keep#x)"]:[]),
    ...(mode==="measurement"?["point Read=coordinate(x:distance(A.Public,A.Keep),y:7)"]:[]),
    ...(mode==="text"?["instance C=Consumer(base:A.Public)","instance D=Consumer(base:B.Keep)"]:[]),
    ...(mode==="nested"?["instance C=Consumer(base:A.Public)","instance D=Consumer(base:B.Keep)"]:[]),
    ...(mode==="view"?["instance C=Consumer(base:A)","instance D=Consumer(base:B)"]:[]),
    ...(mode==="external"||mode==="external-forward"?["instance C=lib::Consumer(base:A.Public)","instance D=lib::Consumer(base:B.Keep)"]:[]),
    ...(mode==="external-forward"?["point Read=offset(from:C.Public,dx:1,dy:2)","point Other=offset(from:D.Public,dx:1,dy:2)"]:[]),
    ...(mode==="external-scalar"?["instance C=lib::Consumer(base:A.Public#x)","instance D=lib::Consumer(base:B.Keep#x)"]:[]),
    "point Unrelated=coordinate(x:4,y:7)",...(mode==="layout"?["layout L {","place A(origin:A.Public,at:(10,20))","place B(origin:B.Keep,at:(80,90))","}"]:["}"])].join("\n");
  const from=source.indexOf("Public: Old")+"Public: ".length;
  await setupNative(source,from,"Old",async({doc,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo,redo})=>{
    const before=await currentCompleted(source);
    const idle=pickListenerCount();const request=await runAndWaitForPickStart();
    const pick=request.graphSnapshot?.result;
    if(pick?.status!=="started")throw Error("No graph Pick");
    const selected=pick.candidateReferences.find(ref=>sourceReferenceText(ref,true)==="NewPoint");
    expect(selected).toBeDefined();
    if(mode==="forged")corruptCurrentPickReceipt(before);
    const retired=waitForPickRetirement(idle);
    await emit(pick);
    if(mode==="stale"){doc.setSourceText(source+"\n// newer");doc.version++;emitDocumentChange(doc);}
    await emit({...pick,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
    if(mode==="forged"||mode==="stale"){
      expect(patches).toEqual([]);
      expect(doc.getText()).toBe(mode==="stale"?source+"\n// newer":source);
      return;
    }
    const final=source.replace("Public: Old","Public: NewPoint");
    expect(doc.getText()).toBe(final);
    expect(patches).toEqual([{from,to:from+3,text:"NewPoint"}]);
    const after=await currentCompleted(final);
    const evalFor=async(compiled:typeof before)=>evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
    const a=await evalFor(before),b=await evalFor(after);expect(b.errors).toEqual([]);
    for(const row of a.computedGeometry.values())if(["Old","NewPoint","Fixed","Unrelated"].includes(row.name))expect(b.computedGeometry.get(row.elementId)).toEqual(row);
    const readers=[...b.computedGeometry.values()].filter(row=>["Read","Other"].includes(row.name));
    if(mode==="direct"||mode==="forward"||mode==="scalar"||mode==="property"||mode==="measurement"||mode==="text"||mode==="pure"||mode==="pure-alias")expect(readers.some(row=>JSON.stringify(row)!==JSON.stringify(a.computedGeometry.get(row.elementId)))).toBe(true);
    if(mode==="nested"||mode.startsWith("external"))expect(readers.filter(row=>JSON.stringify(row)!==JSON.stringify(a.computedGeometry.get(row.elementId)))).toHaveLength(1);
    if(mode==="layout"){
      const oldPlacements=before.document.layouts[0]!.placements,newPlacements=after.document.layouts[0]!.placements;
      expect(oldPlacements[0]!.origin).not.toEqual(newPlacements[0]!.origin);
      expect(oldPlacements[1]).toEqual(newPlacements[1]);
    }
    if(mode==="view")expect(readers.filter(row=>JSON.stringify(row)!==JSON.stringify(a.computedGeometry.get(row.elementId)))).toHaveLength(2);
    if(mode==="direct"){
      const {queryDslReferencePickTarget}=await import("@nuinuicad/nui-language");
      const {moduleExportPickTransitionSeeds}=await import("../../src/vscode/referencePickModuleExportReceipt");
      const target=(compiled:typeof before)=>queryDslReferencePickTarget({source:compiled.moduleRuntimeContext!.graph.rootSource,position:from,
        semantic:{compiled,sourceRevision:compiled.spans.sourceMap.sourceRevision}})!;
      expect(moduleExportPickTransitionSeeds(before,after,target(before),target(after))).not.toBeNull();
      const reader=after.document.elements.find(row=>row.name==="Read")!;
      if(reader.type!=="line")throw Error("Direct-reader fixture lost segment");
      // The selected alias changes only start. A different leaf on that
      // exact receiver must not be licensed by the owner's seed.
      const forged={...after,document:{...after.document,elements:after.document.elements.map(row=>
        row.id===reader.id?{...reader,endPoint:reader.startPoint}:row)}};
      expect(moduleExportPickTransitionSeeds(before,forged,target(before),target(forged))).toBeNull();
    }
    await undo();expect(doc.getText()).toBe(source);
    await redo();expect(doc.getText()).toBe(final);
  },undefined,undefined,mode==="external-forward"?"nui 1\nmodule Inner(base:point) {\npoint Internal=offset(from:base,dx:1,dy:2)\nexport { Internal }\n}\nexport module Consumer(base:point) {\ninstance Child=Inner(base:base)\nexport { Public:Child.Internal }\n}":
      mode==="external-scalar"?"nui 1\nexport module Consumer(base:number) {\npoint Read=coordinate(x:base,y:2)\nexport {Read}\n}":
      mode==="external"?"nui 1\nexport module Consumer(base:point) {\npoint Read=offset(from:base,dx:1,dy:2)\nexport {Read}\n}":undefined,undefined,{nativeTransition:true});
},60000);

it("#3012 native Module export RHS retargets an existing move recipe",async()=>{
  const source=["nui 1","module Shape(x:number) {","point P=coordinate(x:x,y:0)","point Q=coordinate(x:x+20,y:10)",
    "point R=coordinate(x:x+50,y:7)","line Old=segment(start:P,end:Q)","line NewLine=segment(start:Q,end:R)",
    "export { Public: Old, Keep:P }","}","example {","instance A=Shape(x:0)","instance B=Shape(x:80)",
    "move A.Public(from:A.Keep,to:B.Keep)","point Read=offset(from:A.Public#start,dx:1,dy:2)","}"].join("\n");
  const from=source.indexOf("Public: Old")+"Public: ".length;
  await setupNative(source,from,"Old",async({doc,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo,redo})=>{
    const before=await currentCompleted(source);
    const idle=pickListenerCount(),request=await runAndWaitForPickStart(),pick=request.graphSnapshot?.result;
    if(pick?.status!=="started")throw Error("Missing recipe export Pick");
    const selected=pick.candidateReferences.find(ref=>sourceReferenceText(ref,true)==="NewLine");expect(selected).toBeDefined();
    const retired=waitForPickRetirement(idle);await emit(pick);
    await emit({...pick,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
    const final=source.replace("Public: Old","Public: NewLine");expect(doc.getText()).toBe(final);
    expect(patches).toEqual([{from,to:from+3,text:"NewLine"}]);
    const after=await currentCompleted(final);
    const evaluate=async(compiled:typeof before)=>evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
    const old=await evaluate(before),next=await evaluate(after);expect(next.errors).toEqual([]);
    for(const [id,row] of old.preMutationGeometry??[])if(row.name!=="Read")expect(next.preMutationGeometry?.get(id)).toEqual(row);
    const beforeRecipe=before.runtimeTransformationRecipes?.[0]??before.transformationRecipes![0]!;
    const afterRecipe=after.runtimeTransformationRecipes?.[0]??after.transformationRecipes![0]!;
    expect(beforeRecipe.targets[0]!.ownerId).not.toBe(afterRecipe.targets[0]!.ownerId);
    expect(old.computedGeometry.get(beforeRecipe.targets[0]!.ownerId)).not.toEqual(next.computedGeometry.get(beforeRecipe.targets[0]!.ownerId));
    expect(old.computedGeometry.get(afterRecipe.targets[0]!.ownerId)).not.toEqual(next.computedGeometry.get(afterRecipe.targets[0]!.ownerId));
    expect([...next.computedGeometry.values()].find(row=>row.name==="Read")).toMatchObject({x:101,y:12});
    await undo();expect(doc.getText()).toBe(source);await redo();expect(doc.getText()).toBe(final);
  },undefined,undefined,undefined,undefined,{nativeTransition:true});
},60000);

it("#2651 registered native generated export RHS preserves other members",async()=>{
  const source=[
    "nui 1",'import "./lib.nui" as lib',"module Ear(x: number) {","namespace ear {",
    "curve outline=bezier(start:(0,0),end:(8,0),startAngle:0,startLength:2,endAngle:0,endLength:2)",
    "transformCopy moved(startPoint:(0,0),endPoint:(x,5),parts:[base_line:outline,other:outline,used:outline])",
    "}","export { base:ear::moved.base_line, untouched:ear::outline, extra:ear::moved.used }","}",
    "example {","instance first=Ear(x:10)","instance second=Ear(x:40)","instance Imported=lib::Mark()","}"
  ].join("\n");
  const old="ear::moved.base_line",replacement="ear::moved.other",from=source.indexOf(old);
  await setupNative(source,from,old,async({doc,runAndWaitForPickStart,emit,pickListenerCount,waitForPickRetirement,patches,currentCompleted,rust,undo,redo})=>{
    const before=await currentCompleted(source);
    const idle=pickListenerCount(),request=await runAndWaitForPickStart(),pick=request.graphSnapshot?.result;
    if(pick?.status!=="started")throw Error("No native export Pick");
    const selected=pick.candidateReferences.find(ref=>sourceReferenceText(ref,true)==="ear::moved::other"||sourceReferenceText(ref,true)===replacement);
    expect(selected).toBeDefined();
    for(const forbidden of ["ear::outline","ear::moved::used","ear::moved.used"])expect(pick.candidateReferences.some(ref=>sourceReferenceText(ref,true)===forbidden)).toBe(false);
    const retired=waitForPickRetirement(idle);await emit(pick);
    await emit({...pick,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
    const final=source.replace(old,replacement);
    expect(doc.getText()).toBe(final);
    expect(patches).toEqual([{from,to:from+old.length,text:replacement}]);
    const after=await currentCompleted(final);
    const evalFor=async(compiled:typeof before)=>evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
    const a=await evalFor(before),b=await evalFor(after);
    expect(b.errors).toEqual([]);
    expect(a.computedGeometry).toEqual(b.computedGeometry);
    await undo();expect(doc.getText()).toBe(source);
    await redo();expect(doc.getText()).toBe(final);
  },undefined,undefined,undefined,undefined,{nativeTransition:true});
},60000);

it.each(["root","imported","nested","nested-imported","literal","forged"] as const)("#3012 native Module scalar argument property Pick %s",async(mode)=>{
  const external=mode==="imported"||mode==="nested-imported",nested=mode==="nested"||mode==="nested-imported";
  const part=["module Part(X:number,Y:number) {","point Read=coordinate(x:X,y:Y)","export {Read}","}"];
  const initial=mode==="literal"?"4":"A#x";
  const body=["point A=coordinate(x:2,y:3)","point B=coordinate(x:20,y:30)",
    "instance I="+(external?"lib::Part":"Part")+"(X:"+initial+"+A#x,Y:A#y)",
    "instance Other="+(external?"lib::Part":"Part")+"(X:A#x,Y:B#y)"];
  const source=["nui 1",...(external?['import "./lib.nui" as lib']:part),
    ...(nested?["module Outer(dx:number) {",...body.map(line=>line.startsWith("point ")?line.replace("x:","x:dx+"):line),"}",
      "example {","instance First=Outer(dx:0)","instance Second=Outer(dx:80)","}"]:body)].join("\n");
  const from=source.indexOf("X:"+initial+"+")+2;
  await setupNative(source,from,initial,async({doc,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo,redo})=>{
    const before=await currentCompleted(source);
    const {queryDslReferencePickTarget,completedModuleScalarArgumentPickSource}=await import("@nuinuicad/nui-language");
    const target=queryDslReferencePickTarget({source:before.moduleRuntimeContext!.graph.rootSource,position:from,
      semantic:{compiled:before,sourceRevision:before.spans.sourceMap.sourceRevision}})!;
    expect(target.role).toBe("numericPropertyBase");
    const owner=completedModuleScalarArgumentPickSource(before,target);
    expect(owner?.bindings).toHaveLength(nested?2:1);
    const idle=pickListenerCount(),request=await runAndWaitForPickStart(),pick=request.graphSnapshot?.result;
    if(pick?.status!=="started")throw Error("Missing native scalar argument Pick");
    const candidate=pick.numericCandidates?.find(row=>sourceReferenceText(row.reference,true)==="B"&&row.properties.includes("x"));
    expect(candidate).toBeDefined();
    if(mode==="forged")corruptCurrentPickReceipt(before);
    const retired=waitForPickRetirement(idle);await emit(pick);
    await emit({...pick,status:"confirmed",resultKind:"numericProperty",reference:candidate!.reference,property:"x"});await retired;
    if(mode==="forged"){
      expect(patches).toEqual([]);expect(doc.getText()).toBe(source);return;
    }
    const final=source.slice(0,from)+"B#x"+source.slice(from+initial.length);
    expect(doc.getText()).toBe(final);expect(patches).toEqual([{from,to:from+initial.length,text:"B#x"}]);
    const after=await currentCompleted(final);
    const evaluate=async(compiled:typeof before)=>evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
    const old=await evaluate(before),next=await evaluate(after);expect(next.errors).toEqual([]);
    const changed=[...old.computedGeometry.values()].filter(row=>JSON.stringify(row)!==JSON.stringify(next.computedGeometry.get(row.elementId)));
    expect(changed.map(row=>row.name)).toEqual(Array(nested?2:1).fill("Read"));
    if(mode==="root"){
      const {moduleScalarArgumentPickTransitionSeeds}=await import("../../src/vscode/referencePickModuleScalarReceipt");
      const targetFor=(doc:typeof before)=>queryDslReferencePickTarget({source:doc.moduleRuntimeContext!.graph.rootSource,position:from,
        semantic:{compiled:doc,sourceRevision:doc.spans.sourceMap.sourceRevision}})!;
      expect(moduleScalarArgumentPickTransitionSeeds(before,after,targetFor(before),targetFor(after))).not.toBeNull();
      const bindingId=owner!.siblingBindings[0]!,graph=after.bindingVersions!,versionId=graph.versionIdsByBindingId.get(bindingId)![0]!;
      const version=graph.versionsById.get(versionId)!;
      if(version.initializer?.kind!=="geometryProperty"||version.initializer.property!=="y")throw Error("Missing retained sibling property");
      const versionsById=new Map(graph.versionsById);
      versionsById.set(versionId,{...version,initializer:{...version.initializer,property:"x"}});
      const forged={...after,bindingVersions:{...graph,versionsById}};
      // The dependency target owner is unchanged. Only exact untouched
      // typed leaf retention detects this unintended sibling modification.
      expect(moduleScalarArgumentPickTransitionSeeds(before,forged,targetFor(before),targetFor(forged))).toBeNull();
    }

    await undo();expect(doc.getText()).toBe(source);await redo();expect(doc.getText()).toBe(final);
  },undefined,undefined,external?["nui 1",...part.map(row=>row.replace("module Part","export module Part"))].join("\n"):undefined,undefined,{nativeTransition:true});
},60000);

it.each(["group","apply","style","group-layout"] as const)("#3012 native explicit Module export Group reader %s",async(mode)=>{
  const source=["nui 1","layer Finish","style Ink {","color: #ff0000,","}","module Shape(x:number) {","point Old=coordinate(x:x,y:0)","point New=coordinate(x:x+20,y:10)","point Keep=coordinate(x:x+5,y:10)","export { Public:Old, Fixed:Keep }","}",
    "instance A=Shape(x:0)","group G=[A.Public]","group Composed=[G,A.Fixed]",...(mode==="apply"?["apply Composed(layer:Finish)"]:[]),
    ...(mode==="style"?["apply Composed(style:Ink)"]:[]),
    ...(mode==="group-layout"?["layout L {","place Composed(at:(10,20))","}"]:[])].join("\n");
  const from=source.indexOf("Public:Old")+"Public:".length;
  await setupNative(source,from,"Old",async({doc,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo,redo})=>{
    const before=await currentCompleted(source);
    const idle=pickListenerCount(),request=await runAndWaitForPickStart(),pick=request.graphSnapshot?.result;
    if(pick?.status!=="started")throw Error("Missing group export Pick");
    const selected=pick.candidateReferences.find(ref=>sourceReferenceText(ref,true)==="New");expect(selected).toBeDefined();
    const retired=waitForPickRetirement(idle);await emit(pick);await emit({...pick,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
    const final=source.replace("Public:Old","Public:New");
    expect(patches).toEqual([{from,to:from+3,text:"New"}]);expect(doc.getText()).toBe(final);
    const after=await currentCompleted(final);
    const evaluate=async(compiled:typeof before)=>evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
    const old=await evaluate(before),next=await evaluate(after);expect(next.errors).toEqual([]);expect(next.computedGeometry).toEqual(old.computedGeometry);
    if(mode==="apply"){
      expect(before.document.elements.find(row=>row.name==="Old")?.effectiveApplyLayer?.layerName).toBe("Finish");
      expect(after.document.elements.find(row=>row.name==="New")?.effectiveApplyLayer?.layerName).toBe("Finish");
      expect(after.document.elements.find(row=>row.name==="Old")?.effectiveApplyLayer).toBeUndefined();
    }
    if(mode==="style"){
      expect(before.document.elements.find(row=>row.name==="Old")?.orderedStyleContributions).toBeDefined();
      expect(after.document.elements.find(row=>row.name==="New")?.orderedStyleContributions).toBeDefined();
      expect(after.document.elements.find(row=>row.name==="Old")?.orderedStyleContributions).toBeUndefined();
    }
    const {selectGeometrySetTemplates}=await import("@nuinuicad/nui-language");
    const members=(doc:typeof before)=>{
      const group=doc.sourceLexicalNamespace!.allDeclarations.find(row=>row.name==="Composed")!;
      const result=selectGeometrySetTemplates(doc,{documentId:doc.moduleRuntimeContext!.rootDocumentId,groupStatementId:group.statementId,instancePath:[]});
      if(result.status!=="ready")throw Error("Missing exact composed group");
      return result.members.map(row=>doc.document.elements.find(element=>element.id===row.templateElementId)?.name);
    };
    expect(members(before)).toEqual(["Old","Keep"]);expect(members(after)).toEqual(["New","Keep"]);
    if(mode==="style"){
      const oldId=before.document.elements.find(row=>row.name==="Old")!.id,newId=after.document.elements.find(row=>row.name==="New")!.id;
      expect(old.effectiveDrawingModifierStrokes?.has(oldId)).toBe(true);
      expect(next.effectiveDrawingModifierStrokes?.has(oldId)).toBe(false);
      expect(old.effectiveDrawingModifierStrokes?.has(newId)).toBe(false);
      expect(next.effectiveDrawingModifierStrokes?.get(newId)).toEqual(old.effectiveDrawingModifierStrokes?.get(oldId));
    }
    // Fixed member must remain selected and preserve all effective attributes.
    expect(after.document.elements.find(row=>row.name==="Keep")).toEqual(before.document.elements.find(row=>row.name==="Keep"));
    await undo();expect(doc.getText()).toBe(source);await redo();expect(doc.getText()).toBe(final);
  },undefined,undefined,undefined,undefined,{nativeTransition:true});
},60000);

it("#3012 native stage retarget rejoins previous checkpoint readers without changing earlier readers",async()=>{
  const raw=["nui 1","point A=coordinate(x:0,y:0)","point B=coordinate(x:10,y:0)","point C=coordinate(x:3,y:2)","point D=coordinate(x:7,y:4)",
    "line Rail=segment(start:A,end:B)","line Other=segment(start:(0,20),end:(10,20))",
    "move Rail(from:A,to:C)","const EarlyX:number=Rail#end#x","point Prior=from(source:Rail#end)",
    "move Rail(from:C,to:D)","const LateX:number=Rail#end#x","point After=from(source:Rail#end)",
    "point ReadEarly=coordinate(x:EarlyX,y:40)","point ReadLate=coordinate(x:LateX,y:50)"].join("\n");
  const from=raw.indexOf("move Rail(from:C")+"move ".length;
  await setupNative(raw,from,"Rail",async({doc,editor,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo,redo})=>{
    const compiled=await currentCompleted(raw);
    const evaluate=async(c:LastGoodDslDocument)=>evaluationPayloadToResult(await rust.evaluate(c.document.elements,buildEvaluationOptions({compiledDocument:c,evaluationLimitIndex:undefined})));
    const before=await evaluate(compiled);expect(before.errors).toEqual([]);
    const idle=pickListenerCount(),request=await runAndWaitForPickStart(),result=request.graphSnapshot!.result;
    const selected=result.candidateReferences.find(row=>row.base==="Other");expect(selected).toBeDefined();
    const retired=waitForPickRetirement(idle);await emit(result);
    const wire=vi.spyOn(mocks.actualNativeRustProcess!,"requestWithWireReceipt");
    try{await emit({...result,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;expect(wire).toHaveBeenCalledTimes(0);}finally{wire.mockRestore();}
    const expected=raw.slice(0,from)+"[Other]"+raw.slice(from+4);expect(doc.getText()).toBe(expected);
    expect(patches).toEqual([{from,to:from+4,text:"[Other]"}]);expect(editor.edit).toHaveBeenCalledTimes(1);
    const after=await evaluate(await currentCompleted(expected));expect(after.errors).toEqual([]);
    for(const row of [...before.computedGeometry.values()].filter(row=>["Prior","ReadEarly"].includes(row.name)))expect(after.computedGeometry.get(row.elementId)).toEqual(row);
    expect([...after.computedGeometry.values()].find(row=>row.name==="After")).toMatchObject({kind:"point",x:13,y:2});
    expect([...after.computedGeometry.values()].find(row=>row.name==="ReadLate")).toMatchObject({kind:"point",x:13,y:50});
    await undo();expect(doc.getText()).toBe(raw);await redo();expect(doc.getText()).toBe(expected);
  },undefined,undefined,undefined,undefined,{nativeTransition:true});
},60000);

it.each(["root","imported","nested","nested-imported","forged"] as const)("#3012 native Module scalar argument measurement Pick %s",async(mode)=>{
  const external=mode==="imported"||mode==="nested-imported",nested=mode==="nested"||mode==="nested-imported";
  const part=["module Part(X:number,Y:number) {","point Read=coordinate(x:X,y:Y)","export {Read}","}"];
  const body=["point A=coordinate(x:1,y:2)","point B=coordinate(x:10,y:14)","point Candidate=coordinate(x:20,y:24)",
    "instance I="+(external?"lib::Part":"Part")+"(X:distance(A,B)+distance(A,Candidate),Y:A#y)",
    "instance Other="+(external?"lib::Part":"Part")+"(X:distance(A,B),Y:B#y)"];
  const source=["nui 1",...(external?['import "./lib.nui" as lib']:part),
    ...(nested?["module Outer(dx:number) {",...body.map(line=>line.startsWith("point ")?line.replace("x:","x:dx+"):line),"}",
      "example {","instance First=Outer(dx:0)","instance Second=Outer(dx:80)","}"]:body)].join("\n");
  const from=source.indexOf("distance(A,B)")+"distance(".length;
  await setupNative(source,from,"A",async({doc,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo,redo})=>{
    const before=await currentCompleted(source);
    const {queryDslReferencePickTarget,completedModuleScalarArgumentPickSource}=await import("@nuinuicad/nui-language");
    const target=queryDslReferencePickTarget({source:before.moduleRuntimeContext!.graph.rootSource,position:from,
      semantic:{compiled:before,sourceRevision:before.spans.sourceMap.sourceRevision}})!;
    expect(target.role).toBe("geometry");
    const owner=completedModuleScalarArgumentPickSource(before,target);
    expect(owner?.measurement).toMatchObject({builtin:"distance",ordinal:0});
    expect(owner?.bindings).toHaveLength(nested?2:1);
    const idle=pickListenerCount(),request=await runAndWaitForPickStart(),pick=request.graphSnapshot?.result;
    if(pick?.status!=="started")throw Error("Missing native scalar measurement Pick");
    const candidate=pick.candidateReferences.find(ref=>sourceReferenceText(ref,true)==="Candidate");expect(candidate).toBeDefined();
    if(mode==="forged")corruptCurrentPickReceipt(before);
    const retired=waitForPickRetirement(idle);await emit(pick);
    await emit({...pick,status:"confirmed",resultKind:"geometry",references:[candidate!]});await retired;
    if(mode==="forged"){expect(patches).toEqual([]);expect(doc.getText()).toBe(source);return;}
    const final=source.slice(0,from)+"Candidate"+source.slice(from+1);
    expect(doc.getText()).toBe(final);expect(patches).toEqual([{from,to:from+1,text:"Candidate"}]);
    const after=await currentCompleted(final);
    const evaluate=async(compiled:typeof before)=>evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
    const old=await evaluate(before),next=await evaluate(after);expect(next.errors).toEqual([]);
    const changed=[...old.computedGeometry.values()].filter(row=>JSON.stringify(row)!==JSON.stringify(next.computedGeometry.get(row.elementId)));
    expect(changed.map(row=>row.name)).toEqual(Array(nested?2:1).fill("Read"));
    if(mode==="root"){
      // The sibling call still reads A and Candidate. Mutating its selected
      // target while preserving the overall set of dependency owners cannot
      // pass the exact typed call + ordinal witness.
      const {moduleScalarArgumentPickTransitionSeeds}=await import("../../src/vscode/referencePickModuleScalarReceipt");
      const targetFor=(doc:typeof before)=>queryDslReferencePickTarget({source:doc.moduleRuntimeContext!.graph.rootSource,position:from,
        semantic:{compiled:doc,sourceRevision:doc.spans.sourceMap.sourceRevision}})!;
      expect(moduleScalarArgumentPickTransitionSeeds(before,after,targetFor(before),targetFor(after))).not.toBeNull();
      const graph=after.bindingVersions!,bindingId=owner!.bindings[0]!.bindingId,versionId=graph.versionIdsByBindingId.get(bindingId)![0]!;
      const row=graph.versionsById.get(versionId)!,init=row.initializer;
      if(init?.kind!=="binary"||init.left.kind!=="call"||init.right.kind!=="call")throw Error("Measurement fixture lost call structure");
      const arg=init.left.args[0]!,other=init.right.args[0]!;
      if(arg.kind==="scalar"||other.kind==="scalar")throw Error("Measurement fixture lost typed geometry arg");
      const versionsById=new Map(graph.versionsById);
      versionsById.set(versionId,{...row,initializer:{...init,right:{...init.right,args:[arg,...init.right.args.slice(1)]}}});
      const forged={...after,bindingVersions:{...graph,versionsById}};
      expect(moduleScalarArgumentPickTransitionSeeds(before,forged,targetFor(before),targetFor(forged))).toBeNull();
    }

    await undo();expect(doc.getText()).toBe(source);await redo();expect(doc.getText()).toBe(final);
  },undefined,undefined,external?["nui 1",...part.map(row=>row.replace("module Part","export module Part"))].join("\n"):undefined,undefined,{nativeTransition:true});
},60000);

it.each(["named","endpoint"] as const)("#3012 native Module scalar argument measurement role %s",async(mode)=>{
  const named=mode==="named";
  const operand=named?"A":"Rail#end",replacement=named?"B":"OtherRail#end";
  const source=["nui 1","module Part(X:number) {","point Read=coordinate(x:X,y:7)","export {Read}","}",
    "point A=coordinate(x:0,y:0)","point B=coordinate(x:10,y:0)","point C=coordinate(x:20,y:0)",
    "line Rail=segment(start:A,end:C)","line OtherRail=segment(start:(0,0),end:(5,5))","line Diag=segment(start:(5,0),end:(10,5))",
    named?"instance I=Part(X:pathDistance(point2:C,path:Rail,point1:A))":"instance I=Part(X:lineAngle(Rail#end,Diag#start))"].join("\n");
  const from=named?source.indexOf("point1:A")+"point1:".length:source.indexOf("lineAngle(Rail#end")+"lineAngle(".length;
  await setupNative(source,from,operand,async({doc,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo,redo})=>{
    const before=await currentCompleted(source);
    const {queryDslReferencePickTarget,completedModuleScalarArgumentPickSource}=await import("@nuinuicad/nui-language");
    const target=queryDslReferencePickTarget({source:before.moduleRuntimeContext!.graph.rootSource,position:from,
      semantic:{compiled:before,sourceRevision:before.spans.sourceMap.sourceRevision}})!;
    expect(target.role).toBe(named?"geometry":"endpoint");
    const owner=completedModuleScalarArgumentPickSource(before,target);
    expect(owner?.measurement).toMatchObject({builtin:named?"pathDistance":"lineAngle",ordinal:named?1:0});
    const idle=pickListenerCount(),request=await runAndWaitForPickStart(),pick=request.graphSnapshot?.result;
    if(pick?.status!=="started")throw Error("Missing native scalar measurement role Pick");
    const selected=pick.candidateReferences.find(ref=>sourceReferenceText(ref,true)===replacement);expect(selected).toBeDefined();
    const retired=waitForPickRetirement(idle);await emit(pick);await emit({...pick,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
    const final=source.slice(0,from)+replacement+source.slice(from+operand.length);
    expect(patches).toEqual([{from,to:from+operand.length,text:replacement}]);expect(doc.getText()).toBe(final);
    const after=await currentCompleted(final);
    const evaluate=async(compiled:typeof before)=>evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
    const old=await evaluate(before),next=await evaluate(after);expect(next.errors).toEqual([]);
    const changed=[...old.computedGeometry.values()].filter(row=>JSON.stringify(row)!==JSON.stringify(next.computedGeometry.get(row.elementId)));
    expect(changed.map(row=>row.name)).toEqual(["Read"]);
    if(named)expect([...next.computedGeometry.values()].find(row=>row.name==="Read")).toMatchObject({x:10,y:7});
    await undo();expect(doc.getText()).toBe(source);await redo();expect(doc.getText()).toBe(final);
  },undefined,undefined,undefined,undefined,{nativeTransition:true});
},60000);

it.each(["coordinate","offset","const"].flatMap(kind=>["root","namespace","example","saved","module"].map(scope=>({kind,scope,forged:false}))).concat(
  ["coordinate","const"].map(kind=>({kind,scope:"root",forged:true}))))("#3012 native numeric vacancy $kind $scope forged=$forged", async({kind,scope,forged})=>{
 const line=kind==="coordinate"?"point Reader=coordinate(x:,y:3)":kind==="offset"?"point Reader=offset(from:A,dx:1,dy:)":"const N:number=";
 const body=["point A=coordinate(x:5,y:7)",line,...(kind==="const"?["point Use=coordinate(x:N,y:1)"]:[]),"point Keep=coordinate(x:99,y:99)"];
 const source=["nui 1",...(scope==="saved"?['import "./lib.nui" as lib']:[]),...(scope==="namespace"?["namespace Inner {",...body,"}"]:scope==="example"?["example {",...body,"}"]:
  scope==="module"?["module Part() {",...body,"}","example {","instance First=Part()","instance Second=Part()","}"]:body)].join("\n");
 const from=source.indexOf(line)+(kind==="coordinate"?line.indexOf("x:")+2:kind==="offset"?line.indexOf("dy:")+3:line.length);
 await setupNative(source,from,"",async({currentDraftAt,runAndWaitForPickStart,doc,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo,redo})=>{
   const draft=await currentDraftAt(from);
   expect(draft.compiled.unassignedReferenceDraft).toBeDefined();
   const idle=pickListenerCount(),request=await runAndWaitForPickStart();
   expect(request.graphSnapshot?.result.status).toBe("started");
   const pick=request.graphSnapshot!.result;
   if(pick.status!=="started")throw Error("Missing native vacancy graph");
   const chosen=pick.numericCandidates?.find(row=>sourceReferenceText(row.reference,true)==="A"&&row.properties.includes("x"));
   expect(chosen).toBeDefined();
   const retired=waitForPickRetirement(idle);
   await emit(pick);
   if(forged)corruptCurrentPickReceipt(draft.compiled.unassignedReferenceDraft!.compiled as LastGoodDslDocument);
   await emit({...pick,status:"confirmed",resultKind:"numericProperty",reference:chosen!.reference,property:"x"});
   await retired;
   if(forged){expect(patches).toEqual([]);expect(doc.getText()).toBe(source);return;}
   const final=source.slice(0,from)+"A#x"+source.slice(from);
   expect(patches).toEqual([{from,to:from,text:"A#x"}]);expect(doc.getText()).toBe(final);
   const completed=await currentCompleted(final);
   const actual=evaluationPayloadToResult(await rust.evaluate(completed.document.elements,buildEvaluationOptions({compiledDocument:completed,evaluationLimitIndex:undefined})));
   expect(actual.errors).toEqual([]);
   const receivers=[...actual.computedGeometry.values()].filter(row=>row.name===(kind==="const"?"Use":"Reader"));
   expect(receivers).toHaveLength(scope==="module"?2:1);
   expect(receivers.every(row=>row.kind==="point"&&(kind==="offset"?row.y===12:row.x===5))).toBe(true);
   await undo();expect(doc.getText()).toBe(source);await redo();expect(doc.getText()).toBe(final);
 },undefined,undefined,undefined,undefined,{nativeTransition:true});
},60000);

it.each(["root","example","module"].flatMap(scope=>["header","trailing"].map(caret=>({scope,caret}))))(
  "#3012 exact typed blank numeric whitespace $scope $caret",async({scope,caret})=>{
    const line="const N: number =   ";
    const body=["point A=coordinate(x:5,y:7)",line,"point Use=coordinate(x:N,y:1)"];
    const source=["nui 1",...(scope==="module"?["module Part() {",...body,"}","example {","instance First=Part()","instance Second=Part()","}"]:
      scope==="example"?["example {",...body,"}"]:body)].join("\n");
    const lineFrom=source.indexOf(line),from=lineFrom+line.indexOf("=")+1,position=caret==="header"?lineFrom:lineFrom+line.length;
    await setupNative(source,position,"",async({doc,currentDraftAt,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo,redo})=>{
      const draft=await currentDraftAt(from);
      expect(draft.compiled.unassignedReferenceDraft).toBeDefined();
      const idle=pickListenerCount(),request=await runAndWaitForPickStart(),result=request.graphSnapshot?.result;
      expect(request.targetProof?.range).toEqual({from,to:from});
      if(result?.status!=="started")throw Error("Missing exact typed vacancy");
      const chosen=result.numericCandidates?.find(row=>sourceReferenceText(row.reference,true)==="A"&&row.properties.includes("x"));expect(chosen).toBeDefined();
      const retired=waitForPickRetirement(idle);await emit(result);await emit({...result,status:"confirmed",resultKind:"numericProperty",reference:chosen!.reference,property:"x"});await retired;
      const final=source.slice(0,from)+"A#x"+source.slice(from);
      expect(patches).toEqual([{from,to:from,text:"A#x"}]);expect(doc.getText()).toBe(final);
      const completed=await currentCompleted(final),evaluation=evaluationPayloadToResult(await rust.evaluate(completed.document.elements,buildEvaluationOptions({compiledDocument:completed,evaluationLimitIndex:undefined})));
      expect(evaluation.errors).toEqual([]);
      const receivers=[...evaluation.computedGeometry.values()].filter(row=>row.name==="Use");
      expect(receivers).toHaveLength(scope==="module"?2:1);expect(receivers.every(row=>row.kind==="point"&&row.x===5)).toBe(true);
      await undo();expect(doc.getText()).toBe(source);await redo();expect(doc.getText()).toBe(final);
    },undefined,undefined,undefined,undefined,{nativeTransition:true});
  },60000);

it.each(["angleDeg","scale"].flatMap(field=>["root","saved","module"].map(scope=>({field,scope}))))("#3012 native generated numeric vacancy $field $scope",async({field,scope})=>{
 const call=`transformCopy Copied(startPoint:A,endPoint:B,${field}:,parts:[Part:Rail,Dot:A])`;
 const body=["point A=coordinate(x:5,y:7)","point B=coordinate(x:12,y:3)","line Rail=segment(start:A,end:B)",call,
   "point Reader=from(source:Copied.Part#end)","point Keep=coordinate(x:99,y:99)"];
 const source=["nui 1",...(scope==="saved"?['import "./lib.nui" as lib']:[]),...(scope==="module"?["module Part() {",...body,"}","example {","instance First=Part()","instance Second=Part()","}"]:body)].join("\n");
 const from=source.indexOf(field+":")+field.length+1;
 await setupNative(source,from,"",async({currentDraftAt,runAndWaitForPickStart,doc,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo,redo})=>{
   const d=await currentDraftAt(from);expect(d.compiled.graphUnassignedReferenceTargets?.size).toBe(1);
   const idle=pickListenerCount(),request=await runAndWaitForPickStart(),pick=request.graphSnapshot?.result;
   if(pick?.status!=="started")throw Error("Missing native numeric copy head vacancy");
   const chosen=pick.numericCandidates?.find(row=>sourceReferenceText(row.reference,true)==="A"&&row.properties.includes("x"));
   expect(chosen).toBeDefined();const retired=waitForPickRetirement(idle);
   await emit(pick);await emit({...pick,status:"confirmed",resultKind:"numericProperty",reference:chosen!.reference,property:"x"});await retired;
   const final=source.slice(0,from)+"A#x"+source.slice(from);
   expect(patches).toEqual([{from,to:from,text:"A#x"}]);expect(doc.getText()).toBe(final);
   const completed=await currentCompleted(final);
   const actual=evaluationPayloadToResult(await rust.evaluate(completed.document.elements,buildEvaluationOptions({compiledDocument:completed,evaluationLimitIndex:undefined})));
   expect(actual.errors).toEqual([]);
   expect([...actual.computedGeometry.values()].filter(row=>row.name==="Reader")).toHaveLength(scope==="module"?2:1);
   await undo();expect(doc.getText()).toBe(source);await redo();expect(doc.getText()).toBe(final);
 },undefined,undefined,undefined,undefined,{nativeTransition:true});
},60000);

it("#3012 native export RHS immutable alias scalar property",async()=>{
  const source=["nui 1","module Shape(x:number) {","point P=coordinate(x:x,y:0)",
    "point Q=coordinate(x:x+20,y:0)","point R=coordinate(x:x+50,y:0)",
    "line Old=segment(start:P,end:Q)","line New=segment(start:Q,end:R)","export { Public:Old, Keep:P }","}",
    "example {","instance A=Shape(x:0)","instance B=Shape(x:80)",
    "const L:path=from(source:A.Public)","const N:number=L#length","point Read=coordinate(x:N,y:2)",
    "const Other:path=from(source:B.Public)","point OtherRead=coordinate(x:Other#length,y:2)",
    "point Unrelated=coordinate(x:5,y:7)","}"].join("\n");
  const from=source.indexOf("Public:Old")+7;
  await setupNative(source,from,"Old",async({doc,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo,redo})=>{
    const before=await currentCompleted(source);
    const idle=pickListenerCount(),request=await runAndWaitForPickStart(),pick=request.graphSnapshot?.result;
    if(pick?.status!=="started")throw Error("No export Pick");
    const selected=pick.candidateReferences.find(ref=>sourceReferenceText(ref,true)==="New");expect(selected).toBeDefined();
    const retired=waitForPickRetirement(idle);await emit(pick);await emit({...pick,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
    const final=source.replace("Public:Old","Public:New");
    expect(patches).toEqual([{from,to:from+3,text:"New"}]);expect(doc.getText()).toBe(final);
    const after=await currentCompleted(final);
    const evaluate=async(compiled:typeof before)=>evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
    const a=await evaluate(before),b=await evaluate(after);expect(b.errors).toEqual([]);
    const changed=[...a.computedGeometry.values()].filter(row=>JSON.stringify(row)!==JSON.stringify(b.computedGeometry.get(row.elementId)));
    expect(changed.map(row=>row.name)).toEqual(["Read","OtherRead"]);
    for(const row of b.computedGeometry.values())if(["Read","OtherRead"].includes(row.name))expect(row).toMatchObject({x:30,y:2});
    await undo();expect(doc.getText()).toBe(source);await redo();expect(doc.getText()).toBe(final);
  },undefined,undefined,undefined,undefined,{nativeTransition:true});
},60000);

it.each(["width","paint","group-paint"] as const)("#3012 native export RHS public Style reader %s",async(mode)=>{
  const source=["nui 1","module Shape(x:number) {","style Thin {","width:1px,","color:#ff0000,","}",
    "style Thick {","width:3px,","color:#0000ff,","}","line Old[Thin]=segment(start:(0,x),end:(20,x))",
    "line New[Thick]=segment(start:(0,x+10),end:(30,x+10))","export { Public:Old }","}",
    "instance A=Shape(x:0)","instance B=Shape(x:80)",
    ...(mode==="paint"?["style Ink {","color:A.Public#style#color,","}","line Read[Ink]=segment(start:(0,2),end:(5,2))"]:
      mode==="group-paint"?["style Red {","color:#ff0000,","}","line Guide[Red]=segment(start:(0,60),end:(5,60))",
        "style Ink {","color:Guide#style#color,","}","group G=[A.Public]","apply G(style:Ink)","line Read=segment(start:(0,2),end:(5,2))"]:
      ["const Width:number=A.Public#style#width","point Read=coordinate(x:Width,y:2)"]),
    "point Unrelated=coordinate(x:5,y:7)"].join("\n");
  const from=source.indexOf("Public:Old")+7;
  await setupNative(source,from,"Old",async({doc,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo,redo})=>{
    const before=await currentCompleted(source);
    const idle=pickListenerCount(),request=await runAndWaitForPickStart(),pick=request.graphSnapshot?.result;
    if(pick?.status!=="started")throw Error("No export Pick");
    const selected=pick.candidateReferences.find(ref=>sourceReferenceText(ref,true)==="New");expect(selected).toBeDefined();
    const retired=waitForPickRetirement(idle);await emit(pick);await emit({...pick,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
    const final=source.replace("Public:Old","Public:New");
    expect(patches).toEqual([{from,to:from+3,text:"New"}]);expect(doc.getText()).toBe(final);
    const after=await currentCompleted(final);
    const evaluate=async(compiled:typeof before)=>evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
    const a=await evaluate(before),b=await evaluate(after);expect(b.errors).toEqual([]);
    const reader=before.document.elements.find(row=>row.name==="Read")!;
    const {moduleExportPickTransitionSeeds}=await import("../../src/vscode/referencePickModuleExportReceipt");
    const {queryDslReferencePickTarget}=await import("@nuinuicad/nui-language");
    const target=(compiled:typeof before)=>queryDslReferencePickTarget({source:compiled.moduleRuntimeContext!.graph.rootSource,position:from,
      semantic:{compiled,sourceRevision:compiled.spans.sourceMap.sourceRevision}})!;
    const receipt=moduleExportPickTransitionSeeds(before,after,target(before),target(after));
    expect(receipt).not.toBeNull();
    if(mode==="paint"){
      expect(receipt?.endpoints?.map(row=>row.kind)).toEqual(["style-property"]);
      const modifier=after.document.modifiers!.find(row=>row.name==="Ink")!;
      expect(modifier.paintReads?.color?.read.kind).toBe("geometryProperty");
      // A changed typed color leaf cannot license a sibling Style field
      // or allow the selected read to be redirected to another occurrence.
      const reject=(forged:typeof modifier)=>{
        const invalid={...after,document:{...after.document,modifiers:after.document.modifiers!.map(row=>row===modifier?forged:row)}};
        expect(moduleExportPickTransitionSeeds(before,invalid,target(before),target(after))).toBeNull();
      };
      reject({...modifier,widthPx:99});
      const cell=modifier.paintReads?.color;
      if(cell?.read.kind!=="geometryProperty")throw Error("Missing exact paint read");
      reject({...modifier,paintReads:{...modifier.paintReads,color:{...cell,read:{...cell.read,property:"style.fill"}}}});
      expect(b.computedGeometry).toEqual(a.computedGeometry);
      expect(a.effectiveDrawingModifierStrokes?.get(reader.id)?.color).toEqual({kind:"fixed",hex:"#ff0000"});
      expect(b.effectiveDrawingModifierStrokes?.get(reader.id)?.color).toEqual({kind:"fixed",hex:"#0000ff"});
    }else if(mode==="group-paint"){
      expect(receipt?.beforeOnlyEndpoints?.map(row=>row.kind)).toEqual(["style-property"]);
      expect(receipt?.afterOnlyEndpoints?.map(row=>row.kind)).toEqual(["style-property"]);
      expect(b.computedGeometry).toEqual(a.computedGeometry);
      for(const row of b.computedGeometry.values())if(row.name==="New"&&receipt!.afterOnlyEndpoints![0]!.kind==="style-property"&&
        receipt!.afterOnlyEndpoints![0]!.ownerId===row.elementId)
        expect(b.effectiveDrawingModifierStrokes?.get(row.elementId)?.color).toEqual({kind:"fixed",hex:"#ff0000"});
    }else expect(b.computedGeometry.get(reader.id)).toMatchObject({x:3,y:2});
    await undo();expect(doc.getText()).toBe(source);await redo();expect(doc.getText()).toBe(final);
  },undefined,undefined,undefined,undefined,{nativeTransition:true});
},60000);

it.each(["","10 +"] as const)("#3012 unproved Module scalar vacancy cannot fall through to the old Canvas write: %s",async value=>{
  const source=["nui 1","point A=coordinate(x:8,y:4)","module Part(dx:number) {","point Read=coordinate(x:dx,y:3)","export { Read }","}","instance P=Part(dx:"+value+")"].join("\n");
  const from=source.lastIndexOf("dx:")+"dx:".length+value.length;
  await setupNative(source,from,"",async({doc,editor,runAndWaitForPickStart,patches})=>{
    await expect(runAndWaitForPickStart()).rejects.toThrow(/Pick refused|Pick cancelled/);
    expect(doc.getText()).toBe(source);expect(patches).toEqual([]);expect(editor.edit).not.toHaveBeenCalled();
  },undefined,undefined,undefined,undefined,{nativeTransition:true});
},60000);

it.each([
 ["Missing","numeric-binding-unresolved"],["Missing#x","numeric-binding-unresolved"],
 ["Flag","numeric-binding-type-mismatch"],["Flag+1","numeric-binding-type-mismatch"],["Txt","numeric-binding-type-mismatch"],
 ["A#x+true","scalar-type-mismatch"],["distance(A,3)","builtin-geometry-argument-invalid"],
 ["distance(A,A,A)","function-arity-mismatch"],["Flag#x","numeric-binding-unresolved"]
])("#3012 numeric vacancy preserves sibling source diagnostic %s and independent edit",async(invalid,code)=>{
 const source=["nui 1","point A=coordinate(x:5,y:7)","const Flag:boolean=true","const Txt:string=\"abc\"",`point Reader=coordinate(x:,y:${invalid})`,"point Trial=coordinate(x:,y:3)"].join("\n");
 const from=source.indexOf("x:",source.indexOf("point Trial"))+2;
 await setupNative(source,from,"",async({currentDraftAt,runAndWaitForPickStart,doc,emit,patches,pickListenerCount,waitForPickRetirement,editor,acknowledge})=>{
   const assertBadReader=async(offset:number)=>{
      const draft=(await currentDraftAt(offset)).compiled;
      const text=draft.spans.sourceMap.source;
      expect(draft.diagnostics.some(diagnostic=>diagnostic.code===code&&
        diagnostic.physicalSpan?.segments.some(span=>span.from<span.to&&invalid.includes(text.slice(span.from,span.to))))).toBe(true);
   };
   await assertBadReader(from);
   const idle=pickListenerCount(),request=await runAndWaitForPickStart(),pick=request.graphSnapshot?.result;
   if(pick?.status!=="started")throw Error("Missing independent Trial candidate");
   const chosen=pick.numericCandidates?.find(row=>sourceReferenceText(row.reference,true)==="A"&&row.properties.includes("x"));expect(chosen).toBeDefined();
   const retired=waitForPickRetirement(idle);await emit(pick);await emit({...pick,status:"confirmed",resultKind:"numericProperty",reference:chosen!.reference,property:"x"});await retired;
   const final=source.slice(0,from)+"A#x"+source.slice(from);
   expect(patches).toEqual([{from,to:from,text:"A#x"}]);expect(doc.getText()).toBe(final);
   const reader=final.indexOf("x:",final.indexOf("point Reader"))+2;
   await assertBadReader(reader);
   const at=doc.positionAt(reader);Object.assign(editor.selection,{anchor:at,active:at,start:at,end:at,isEmpty:true});editor.selections=[editor.selection];await acknowledge();
   const secondIdle=pickListenerCount(),second=(await runAndWaitForPickStart()).graphSnapshot?.result;
   if(second?.status!=="started")throw Error("Missing Reader candidate for rejection test");
   const choice=second.numericCandidates?.find(row=>sourceReferenceText(row.reference,true)==="A"&&row.properties.includes("x"));expect(choice).toBeDefined();
   const secondRetired=waitForPickRetirement(secondIdle);await emit(second);await emit({...second,status:"confirmed",resultKind:"numericProperty",reference:choice!.reference,property:"x"});await secondRetired;
   expect(doc.getText()).toBe(final);expect(patches).toHaveLength(1);
 },undefined,undefined,undefined,undefined,{nativeTransition:true});
},60000);

it.each(["<?>",""].flatMap(marker=>["separate","same"].flatMap(mode=>["geometry","numeric"].map(first=>({marker,mode,first,scope:"root"})))).concat(
 ["example","module","saved"].flatMap(scope=>["separate","same"].flatMap(mode=>["geometry","numeric"].map(first=>({marker:"<?>",mode,first,scope}))))))(
 "#3012 mixed numeric and geometry vacancy $scope $mode marker=$marker first=$first",async({marker,mode,first,scope})=>{
  const lines=mode==="separate"?["point Trial=coordinate(x:,y:3)",`line Reader=segment(start:${marker},end:B)`]:
    [`point Reader=offset(from:${marker},dx:,dy:2)`];
  const body=["point A=coordinate(x:5,y:7)","point B=coordinate(x:20,y:3)",...lines];
  const raw=["nui 1",...(scope==="saved"?['import "./lib.nui" as lib']:[]),...(scope==="module"?["module Part() {",...body,"}","example {","instance First=Part()","instance Second=Part()","}"]:scope==="example"?["example {",...body,"}"]:body)].join("\n");
  const order=first==="geometry"?["geometry","numeric"]:["numeric","geometry"];
  const offset=(text:string,role:string)=>{
    const name=role==="numeric"&&mode==="separate"?"point Trial":"Reader";
    const key=role==="geometry"?(mode==="same"?"from:":"start:"):mode==="same"?"dx:":"x:";
    return text.indexOf(key,text.indexOf(name))+key.length;
  };
  const oldFor=(role:string)=>role==="geometry"?marker:"";
  const initial=offset(raw,first);
  await setupNative(raw,initial,oldFor(first),async({doc,editor,currentDraftAt,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo,redo,acknowledge})=>{
    let expected=raw;
    for(const [step,role] of order.entries()){
      const from=offset(expected,role),old=oldFor(role),replacement=role==="geometry"?"A":"A#x";
      if(step){const anchor=doc.positionAt(from),active=doc.positionAt(from+old.length);Object.assign(editor.selection,{anchor,active,start:anchor,end:active,isEmpty:!old});editor.selections=[editor.selection];await acknowledge();}
      await currentDraftAt(from);
      const idle=pickListenerCount(),request=await runAndWaitForPickStart(),pick=request.graphSnapshot?.result;
      if(pick?.status!=="started")throw Error("Missing native mixed vacancy");
      const retired=waitForPickRetirement(idle);await emit(pick);
      if(role==="geometry"){
        const ref=pick.candidateReferences.find(row=>sourceReferenceText(row,true)==="A");expect(ref).toBeDefined();
        await emit({...pick,status:"confirmed",resultKind:"geometry",references:[ref!]});
      }else{
        const ref=pick.numericCandidates?.find(row=>sourceReferenceText(row.reference,true)==="A"&&row.properties.includes("x"));expect(ref).toBeDefined();
        await emit({...pick,status:"confirmed",resultKind:"numericProperty",reference:ref!.reference,property:"x"});
      }
      await retired;expected=expected.slice(0,from)+replacement+expected.slice(from+old.length);
      expect(patches).toHaveLength(step+1);expect(patches.at(-1)).toEqual({from,to:from+old.length,text:replacement});expect(doc.getText()).toBe(expected);
    }
    const completed=await currentCompleted(expected);
    const result=evaluationPayloadToResult(await rust.evaluate(completed.document.elements,buildEvaluationOptions({compiledDocument:completed,evaluationLimitIndex:undefined})));
    expect(result.errors).toEqual([]);expect([...result.computedGeometry.values()].some(row=>row.name==="Reader")).toBe(true);
    await undo();await undo();expect(doc.getText()).toBe(raw);await redo();await redo();expect(doc.getText()).toBe(expected);
  },undefined,undefined,undefined,undefined,{nativeTransition:true});
},60000);

it.each(["<?>",""].flatMap(marker=>["geometry","numeric"].map(first=>({marker,first}))))(
 "#3012 mixed vacancy retains typed sibling error marker=$marker first=$first",async({marker,first})=>{
  const raw=["nui 1","point A=coordinate(x:5,y:7)","const Flag:boolean=true",`point Reader=offset(from:${marker},dx:,dy:Flag)`].join("\n");
  const order=first==="geometry"?["geometry","numeric"]:["numeric","geometry"];
  const offset=(text:string,role:string)=>{const key=role==="geometry"?"from:":"dx:";return text.indexOf(key,text.indexOf("point Reader"))+key.length;};
  const oldFor=(role:string)=>role==="geometry"?marker:"";
  await setupNative(raw,offset(raw,first),oldFor(first),async({doc,editor,currentDraftAt,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,acknowledge})=>{
    let expected=raw;
    for(const [step,role] of order.entries()){
      const from=offset(expected,role),old=oldFor(role),replacement=role==="geometry"?"A":"A#x";
      if(step){const anchor=doc.positionAt(from),active=doc.positionAt(from+old.length);Object.assign(editor.selection,{anchor,active,start:anchor,end:active,isEmpty:!old});editor.selections=[editor.selection];await acknowledge();}
      const draft=(await currentDraftAt(from)).compiled;
      expect(draft.diagnostics.some(issue=>issue.code==="numeric-binding-type-mismatch"&&issue.physicalSpan?.segments.some(span=>expected.slice(span.from,span.to)==="Flag"))).toBe(true);
      const idle=pickListenerCount(),request=await runAndWaitForPickStart(),pick=request.graphSnapshot?.result;
      if(pick?.status!=="started")throw Error("Missing mixed error candidate");
      const retired=waitForPickRetirement(idle);await emit(pick);
      if(role==="geometry"){
        const ref=pick.candidateReferences.find(row=>sourceReferenceText(row,true)==="A");expect(ref).toBeDefined();
        await emit({...pick,status:"confirmed",resultKind:"geometry",references:[ref!]});
      }else{
        const ref=pick.numericCandidates?.find(row=>sourceReferenceText(row.reference,true)==="A"&&row.properties.includes("x"));expect(ref).toBeDefined();
        await emit({...pick,status:"confirmed",resultKind:"numericProperty",reference:ref!.reference,property:"x"});
      }
      await retired;
      if(!step)expected=expected.slice(0,from)+replacement+expected.slice(from+old.length);
      expect(doc.getText()).toBe(expected);expect(patches).toHaveLength(1);
    }
  },undefined,undefined,undefined,undefined,{nativeTransition:true});
},60000);

it.each(["root","saved-module"] as const)("#3022 sequential edits through an invalid join with warm Rust candidate %s",async scope=>{
 const body=["point A=coordinate(x:0,y:0)","point B=coordinate(x:10,y:0)","point C=coordinate(x:20,y:0)","point D=coordinate(x:10,y:5)",
   "line Left=segment(start:A,end:B)","line Right=segment(start:B,end:C)","line Joined=join(paths:[Left,Right])"];
 const source=["nui 1",...(scope==="saved-module"?['import "./lib.nui" as lib',"module Part() {",...body,"}","example {","instance One=Part()","instance Two=Part()","}"]:body)].join("\n");
 const from=source.indexOf("end:B")+4;
 await setupNative(source,from,"B",async({doc,editor,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,acknowledge,rust,undo,redo})=>{
  const process=mocks.actualNativeRustProcess!;
  const evaluate=async(compiled:LastGoodDslDocument)=>{
    const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex,purpose:"canvas-authoring"}));
    expect(prepared.rustEligible).toBe(true);
    const payload=await process.request(prepared.input) as EvaluationPayload;
    return evaluationPayloadToResult(payload);
  };
  const initial=await currentCompleted(source),initialEvaluation=await evaluate(initial);expect(initialEvaluation.errors).toEqual([]);
  const intermediate=source.slice(0,from)+"D"+source.slice(from+1);
  const second=intermediate.indexOf("start:B")+6;
  const final=intermediate.slice(0,second)+"D"+intermediate.slice(second+1);
  const confirmed=async(compiled:LastGoodDslDocument,evaluation:Awaited<ReturnType<typeof evaluate>>)=>{
   const wire=vi.spyOn(process,"requestWithWireReceipt");
   try{
    const idle=pickListenerCount(),request=await runAndWaitForPickStart(),pick=request.graphSnapshot?.result;
    if(pick?.status!=="started")throw Error("Missing current authoring candidates");
    const ref=pick.candidateReferences.find(row=>sourceReferenceText(row,true)==="D");
    expect(ref).toBeDefined();
    const frame=request.graphSnapshot!,text=doc.getText();
    expect(pick.candidateReferences.some(row=>sourceReferenceText(row,true)==="Joined")).toBe(false);
    const ctx={source:{normalizedSource:text,sourceRevision:compiled.spans.sourceMap.sourceRevision},compiled,evaluation,evaluationIsCurrent:true,
      graph:{rootDocumentId:frame.rootDocumentId,sourceRevision:frame.source.sourceRevision,graphRevision:frame.graphRevision,ready:true,
        ...(frame.localCompletedFrame?{localFrame:true as const}:{})}};
    const api={postMessage:trackMock(vi.fn())};
    const hook=renderHook(()=>useVSCodeReferencePickSession({api,currentContextFor:()=>ctx,
      currentReferencePickAuthorityFor:()=>({documentVersion:doc.version,hostDocumentUri:request.documentUri,normalizedSource:text})}));
    try{
      act(()=>window.dispatchEvent(new MessageEvent("message",{data:request})));
      const session=hook.result.current.session;
      const candidate=session?.candidates.find(row=>row.options.some(option=>sourceReferenceText(option.reference,true)==="D"));
      const option=candidate?.options.find(option=>sourceReferenceText(option.reference,true)==="D");
      expect(option).toBeDefined();
      const hover=referencePickHoverForCanvasOption(candidate!,option!);
      act(()=>hook.result.current.setHover(hover));act(()=>hook.result.current.select(hover));
      act(()=>hook.result.current.confirm());
      const messages=api.postMessage.mock.calls.map(([message])=>message);
      const started=messages.find(message=>message.status==="started"),confirmation=messages.find(message=>message.status==="confirmed");
      expect(confirmation).toMatchObject({resultKind:"geometry",references:[ref]});
      const retired=waitForPickRetirement(idle);await emit(started);await emit(confirmation);await retired;
    }finally{hook.unmount();}
    expect(wire).not.toHaveBeenCalled();
   }finally{wire.mockRestore();}
  };
  await confirmed(initial,initialEvaluation);expect(patches).toEqual([{from,to:from+1,text:"D"}]);expect(doc.getText()).toBe(intermediate);
  const unfinished=await currentCompleted(intermediate),evaluated=await evaluate(unfinished);
  expect(evaluated.errors.some(issue=>issue.elementName==="Joined")).toBe(true);
  const formal=evaluationPayloadToResult(await rust.evaluate(unfinished.document.elements,buildEvaluationOptions({compiledDocument:unfinished,evaluationLimitIndex:undefined})));
  expect(formal.errors.some(issue=>issue.elementName==="Joined")).toBe(true);
  if(scope==="saved-module") {
    expect([...formal.computedGeometry.values()].filter(row=>row.kind==="point"&&row.x===10&&row.y===5)).toHaveLength(0);
  }
  expect([...evaluated.computedGeometry.values()].filter(row=>row.kind==="point"&&row.x===10&&row.y===5)).toHaveLength(scope==="saved-module"?2:1);
  const pos=doc.positionAt(second);editor.selection={anchor:pos,active:pos,start:pos,end:pos};editor.selections=[editor.selection];await acknowledge();
  await confirmed(unfinished,evaluated);expect(patches).toEqual([{from,to:from+1,text:"D"},{from:second,to:second+1,text:"D"}]);expect(doc.getText()).toBe(final);
  const restored=await currentCompleted(final);
  const actual=evaluationPayloadToResult(await rust.evaluate(restored.document.elements,buildEvaluationOptions({compiledDocument:restored,evaluationLimitIndex:undefined})));
  expect(actual.errors).toEqual([]);expect([...actual.computedGeometry.values()].filter(row=>row.kind==="joinedPath")).toHaveLength(scope==="saved-module"?2:1);
  await undo();expect(doc.getText()).toBe(intermediate);await undo();expect(doc.getText()).toBe(source);
  await redo();expect(doc.getText()).toBe(intermediate);await redo();expect(doc.getText()).toBe(final);
 },undefined,undefined,undefined,undefined,{nativeTransition:true});
},60000);

it("#3022 pathDistance authoring accepts a typed off-path point, then restores the measurement",async()=>{
 const source=["nui 1","point A=coordinate(x:0,y:0)","point B=coordinate(x:20,y:0)","point Off=coordinate(x:0,y:10)",
   "line Rail=segment(start:A,end:B)","const Measure:number=pathDistance(path:Rail,point1:A,point2:B)",
   "point Read=coordinate(x:Measure,y:7)","point Keep=coordinate(x:4,y:5)"].join("\n");
 const from=source.indexOf("point1:A")+"point1:".length;
 const intermediate=source.slice(0,from)+"Off"+source.slice(from+1);
 await setupNative(source,from,"A",async({doc,editor,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,acknowledge,rust,undo,redo})=>{
  const process=mocks.actualNativeRustProcess!;
  const evaluate=async(text:string)=>{
    const compiled=await currentCompleted(text);
    const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined,purpose:"canvas-authoring"}));
    return evaluationPayloadToResult(await process.request(prepared.input) as EvaluationPayload);
  };
  await evaluate(source);
  const select=async(name:string)=>{
    const idle=pickListenerCount(),request=await runAndWaitForPickStart(),pick=request.graphSnapshot?.result;
    if(pick?.status!=="started")throw Error("Missing measurement candidate graph");
    const ref=pick.candidateReferences.find(row=>sourceReferenceText(row,true)===name);
    expect(ref).toBeDefined();
    const wire=vi.spyOn(process,"requestWithWireReceipt"),retired=waitForPickRetirement(idle);
    try{await emit(pick);await emit({...pick,status:"confirmed",resultKind:"geometry",references:[ref!]});await retired;expect(wire).not.toHaveBeenCalled();}
    finally{wire.mockRestore();}
  };
  await select("Off");expect(doc.getText()).toBe(intermediate);
  const invalid=await evaluate(intermediate);
  expect([...invalid.computedGeometry.values()].some(row=>row.name==="Keep")).toBe(true);
  expect([...invalid.computedGeometry.values()].some(row=>row.name==="Read")).toBe(false);
  const pos=doc.positionAt(from);editor.selection={anchor:pos,active:pos,start:pos,end:pos};editor.selections=[editor.selection];await acknowledge();
  await select("A");expect(doc.getText()).toBe(source);expect(patches).toEqual([{from,to:from+1,text:"Off"},{from,to:from+3,text:"A"}]);
  const restored=await currentCompleted(source);
  const final=evaluationPayloadToResult(await rust.evaluate(restored.document.elements,buildEvaluationOptions({compiledDocument:restored,evaluationLimitIndex:undefined})));
  expect(final.errors).toEqual([]);expect([...final.computedGeometry.values()].find(row=>row.name==="Read")).toMatchObject({kind:"point",x:20,y:7});
  await undo();expect(doc.getText()).toBe(intermediate);await redo();expect(doc.getText()).toBe(source);
 },undefined,undefined,undefined,undefined,{nativeTransition:true});
},60000);

it.each(["root","module"] as const)("#3022 scalar geometry cycle cannot be committed %s",async scope=>{
 const body=["point A=coordinate(x:0,y:0)","line Short=segment(start:(0,0),end:(10,0))","const D:number=Short#length","point Trial=coordinate(x:D,y:14)"];
 const source=["nui 1",...(scope==="module"?["module Part() {",...body,"}","example {","instance One=Part()","instance Two=Part()","}"]:body)].join("\n");
 const from=source.indexOf("Short#length");
 await setupNative(source,from,"Short#length",async({doc,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement})=>{
  const idle=pickListenerCount(),request=await runAndWaitForPickStart(),pick=request.graphSnapshot?.result;
  if(pick?.status!=="started")throw Error("No current numeric Pick");
  expect(pick.numericCandidates?.some(row=>row.reference.base==="A"&&row.properties.includes("x"))).toBe(true);
  const retired=waitForPickRetirement(idle);await emit(pick);
  await emit({...pick,status:"confirmed",resultKind:"numericProperty",reference:{base:"Trial"},property:"x"});await retired;
  expect(patches).toEqual([]);expect(doc.getText()).toBe(source);
 },undefined,undefined,undefined,undefined,{nativeTransition:true});
},60000);

it.each(["draft","completed"].flatMap(mode=>["example","formal"].map(failed=>({mode,failed}))))("#3022 $mode measurement excludes a point unavailable in one $failed occurrence",async({mode,failed})=>{
 const old=mode==="draft"?"<?>":"B";
 const source=["nui 1","module Part(dx:number) {","point A=coordinate(x:0,y:0)","point B=coordinate(x:10,y:0)",
   "point D=coordinate(x:0,y:5)","line L=segment(start:A,end:B)","line V=segment(start:(dx,-10),end:(dx,10))","point C=intersection(line1:L,line2:V,index:0,extensions:false)",
   "const Measure:number=distance(A,"+old+")","point Read=coordinate(x:Measure,y:5)","}","example {","instance One=Part(dx:5)",
   ...(failed==="example"?["instance Two=Part(dx:20)","}"]:["}","instance Two=Part(dx:20)"])].join("\n");
 const from=source.indexOf("distance(A,")+"distance(A,".length;
 await setupNative(source,from,old,async({doc,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,undo})=>{
  const idle=pickListenerCount(),request=await runAndWaitForPickStart(),pick=request.graphSnapshot?.result;
  if(pick?.status!=="started")throw Error("No independent measurement candidates");
  expect(pick.candidateReferences).toContainEqual({base:"D"});
  expect(pick.candidateReferences).not.toContainEqual({base:"C"});
  const retired=waitForPickRetirement(idle);await emit(pick);
  await emit({...pick,status:"confirmed",resultKind:"geometry",references:[{base:"D"}]});await retired;
  expect(patches).toEqual([{from,to:from+old.length,text:"D"}]);
  expect(doc.getText()).toBe(source.slice(0,from)+"D"+source.slice(from+old.length));await undo();expect(doc.getText()).toBe(source);
 },undefined,undefined,undefined,undefined,{nativeTransition:true});
},60000);
