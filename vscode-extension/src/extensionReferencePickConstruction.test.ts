import { emitDocumentChange, mocks, trackMock } from "./extensionTestFixture";
import { sourceReferenceText } from "../../src/model/moduleSemanticCandidateBoundary";
import type { ComputedGeometry } from "../../src/types/geometry";
import { buildEvaluationOptions } from "../../src/geometry/productionEvaluationContext";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { startVscodeReferencePickCanvasSession } from "../../src/vscode/referencePickCanvasSession";
import { evaluationPayloadToResult } from "../../src/geometry/evaluationPayload";
import { library, setupNative } from "./extensionReferencePickNativeFixture";
import { structuredCases } from "./extensionReferencePickConstructionCases";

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
});
