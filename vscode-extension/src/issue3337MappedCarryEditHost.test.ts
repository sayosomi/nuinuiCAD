import type * as vscode from "vscode";
import {expect,it,vi} from "vitest";
import {commandHandlerFor,mocks} from "./extensionTestFixture";
import {setupNative} from "./extensionReferencePickNativeFixture";
import * as evaluation from "../../src/geometry/evaluate";
import {evaluationPayloadToResult} from "../../src/geometry/evaluationPayload";
import {buildEvaluationOptions} from "../../src/geometry/productionEvaluationContext";
import * as native from "../../src/node/nativeRuntimePublication";

const coordinate="coordinate(x:Anchor#x+3,y:Anchor#y+4)";
const drawable="point Subject="+coordinate;
const constant="const Subject: point="+coordinate;
const shifted="point Subject=offset(from: Anchor, dx:3,dy:4)";
const fixture=(dynamic:boolean)=>[
  "nui 1",
  ...(dynamic?["module Probe(){","point P=coordinate(x:21,y:22)","export {P}","}","const instance I=Probe()","point Reader=from(source:I.P)"]:[]),
  "line A=segment(start:(3,4),end:(5,4))","line B=segment(start:(7,8),end:(9,8))","const Base:path[]=[A,B]",
  "for i in range(min:0,max:1,step:1) carry Q:path[]=Base {","const Mapped:path[]=for item in Q {item}","next Q=Mapped","}",
  "const K:number=1","line Result=segment(start:Q[0]#start,end:Q[K]#end)","point Anchor=coordinate(x:10,y:20)",drawable,
  "point Check=offset(from:Subject,dx:1,dy:2)"
].join("\n");

for(const mode of ["root","dynamic-module","forged-prior-generation"] as const)
  it(`#3337 registered two-generation edit proof ${mode}`,async()=>{
    const source=fixture(mode==="dynamic-module");
    await setupNative(source,source.indexOf("Subject"),"Subject",async({doc,editor,currentCompleted,rust,undo,redo})=>{
      const read=doc.getText.bind(doc);
      doc.getText=(range?:vscode.Range)=>range?read().slice(doc.offsetAt(range.start),doc.offsetAt(range.end)):read();
      mocks.activeTextEditor=editor;
      mocks.activeTabInput=new mocks.TabInputText(doc.uri);
      const select=()=>{
        const caret=doc.positionAt(doc.getText().indexOf("Subject"));
        Object.assign(editor.selection,{anchor:caret,active:caret,start:caret,end:caret,isEmpty:true});
        editor.selections=[editor.selection];
      };
      const observe=async(text:string)=>{
        expect(doc.getText(),JSON.stringify(mocks.showWarningMessage.mock.calls)).toBe(text);
        const compiled=await currentCompleted(text);
        const result=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,
          buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
        expect(result.errors).toEqual([]);expect(result.geometryValueErrors??[]).toEqual([]);
        const rows=[...result.computedGeometry.values()];
        expect(rows.find(row=>row.name==="Result")).toMatchObject({start:{x:3,y:4},end:{x:9,y:8}});
        expect(rows.find(row=>row.name==="Check")).toMatchObject({x:14,y:26});
        if(mode==="dynamic-module")expect(rows.find(row=>row.name==="Reader")).toMatchObject({x:21,y:22});
        if(text.includes(constant))expect(rows.some(row=>row.name==="Subject")).toBe(false);
        else expect(rows.find(row=>row.name==="Subject")).toMatchObject({x:13,y:24});
      };
      await observe(source);
      const process=mocks.actualNativeRustProcess!;
      const request=vi.spyOn(process,"request");
      const scheduleRead=native.verifiedNativeScheduleForPayload;
      const schedule=vi.spyOn(native,"verifiedNativeScheduleForPayload");
      const reference=vi.spyOn(evaluation,"evaluateElements");
      try{
        if(mode==="forged-prior-generation"){
          schedule.mockImplementation((...args)=>{
            const actual=scheduleRead(...args);
            if(!actual)return actual;
            const forged=structuredClone(actual);
            const previous=forged.events.findIndex(event=>event.kind==="geometryValue"&&event.occurrence.runtimeGeneration===0);
            if(previous>=0)forged.events.splice(previous,1);
            return forged;
          });
          select();
          await commandHandlerFor("nuinuiCAD.convertGeometryToConst")!();
          expect(request.mock.calls.length).toBeGreaterThanOrEqual(1);
          expect(schedule.mock.calls.length).toBeGreaterThanOrEqual(1);
          expect(editor.edit).not.toHaveBeenCalled();
          expect(doc.getText()).toBe(source);
          expect(reference).not.toHaveBeenCalled();
          return;
        }
        const convert=async(command:string,expected:string,point:boolean)=>{
          const old=doc.getText(),writes=editor.edit.mock.calls.length;
          select();request.mockClear();schedule.mockClear();reference.mockClear();
          await commandHandlerFor("nuinuiCAD."+command)!();
          expect(request).toHaveBeenCalledTimes(2);
          // Existing point command verification does its established
          // reference checks; const conversion must not add a TS rerun.
          expect(reference).toHaveBeenCalledTimes(point?2:0);
          for(const [index,[input]] of request.mock.calls.entries()){
            const returned=request.mock.results[index];
            if(returned?.type!=="return")throw Error("Missing native evaluation return");
            const payload=await returned.value;
            const exact=schedule.mock.calls.flatMap(([owner,observed,result],i)=>{
              if(owner!==process||observed!==input||result!==payload)return [];
              const receipt=schedule.mock.results[i];
              if(receipt?.type!=="return")throw Error("Missing native schedule receipt return");
              return [receipt.value];
            });
            if(!point||mode==="dynamic-module"){
              expect(exact.length).toBeGreaterThanOrEqual(1);
              for(const journal of exact){
                expect(journal?.status).toBe("complete");
                const reached=journal?.events.filter(event=>event.kind==="geometryValue"&&event.occurrence.runtimeGeneration!==undefined)??[];
                expect(new Set(reached.map(event=>"occurrence" in event&&`${event.occurrence.runtimeGeneration}:${event.occurrence.mappedMemberIndex}`)))
                  .toEqual(new Set(["0:0","0:1","1:0","1:1"]));
              }
            }
          }
          await observe(expected);
          expect(editor.edit).toHaveBeenCalledTimes(writes+1);
          await undo();await observe(old);await redo();await observe(expected);
        };
        await convert("convertGeometryToConst",source.replace(drawable,constant),false);
        await convert("convertConstToDrawableGeometry",source,false);
        await convert("convertPointToXYOffset",source.replace(drawable,shifted),true);
        await convert("convertPointToCoordinate",source.replace(coordinate,"coordinate( x:Anchor#x + 3,y:Anchor#y + 4)"),true);
      }finally{reference.mockRestore();schedule.mockRestore();request.mockRestore();}
    },undefined,undefined,undefined,undefined,{namespaceTransition:true,nativeTransition:true,multipleReplacements:true});
  },60000);
