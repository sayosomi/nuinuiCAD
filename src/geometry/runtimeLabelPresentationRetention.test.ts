import {expect,it} from "vitest";
import type { EvaluationResult,ComputedGeometry } from "./evaluationTypes";
import { retainedRuntimeLabelPresentation } from "./runtimeLabelPresentationRetention";

const frame=(text:string,retainedAdvance=0.5):EvaluationResult=>{
  const geometry=(id:string,value:string):ComputedGeometry=>({kind:"text",elementId:id,name:id,text:value,anchor:null,fontSize:3});
  const receipt=(value:string,advance:number)=>({text:value,lines:[[{text:value,advancesEm:[advance]}]]});
  return {computedGeometry:new Map([["fixed",geometry("fixed","fixed")],["change",geometry("change",text)]]),errors:[],warnings:[],
    labelPresentation:{face:{family:"fixture",postScriptName:"fixture",fingerprint:"same"},texts:[receipt("fixed",retainedAdvance),receipt(text,0.5)],unsupported:[],error:null}};
};
it("retains native presentation by actual text content while allowing independently proved new dependent text",()=>{
  const before=frame("old"),after=frame("new");
  expect(retainedRuntimeLabelPresentation(before,after)).toBe(true);
  expect(retainedRuntimeLabelPresentation(before,frame("new",0.5000000001))).toBe(false);
  expect(retainedRuntimeLabelPresentation(before,{...after,labelPresentation:{...after.labelPresentation!,texts:[after.labelPresentation!.texts[0]!]}})).toBe(false);
  expect(retainedRuntimeLabelPresentation(before,{...after,labelPresentation:{...after.labelPresentation!,unsupported:["surprise"]}})).toBe(false);
  expect(retainedRuntimeLabelPresentation(before,{...after,labelPresentation:{...after.labelPresentation!,face:{family:"fixture",postScriptName:"fixture",fingerprint:"different"}}})).toBe(false);
});
