import { expect, it } from "vitest";
import { setupNative } from "./extensionReferencePickNativeFixture";
import { buildEvaluationOptions } from "../../src/geometry/productionEvaluationContext";
import { evaluationPayloadToResult } from "../../src/geometry/evaluationPayload";
import { canvasExampleTailPublicCopyLeaves } from "../../src/vscode/canvasReferenceCopy";
import { nestedPublicCanvasMemberFor } from "@nuinuicad/nui-language";
const lib=`nui 1
export module Notch(X:number){
 line center = segment(start:(X,0),end:(X,10))
 line privateLine = segment(start:(X+1,0),end:(X+1,10))
 export { center }
}
`;
const source=`nui 1
import "./lib.nui" as notchLib
export module BackBody(X:number){
 namespace seam {
  namespace notch {
   instance hand_notch = notchLib::Notch(X:X+10)
   instance leg_notch = notchLib::Notch(X:X+30)
  }
 }
 path hand_use = from(source: seam::notch::hand_notch.center)
 path leg_use = from(source: seam::notch::leg_notch.center)
 EXPORT_LINE
}
example {
 instance back_body = BackBody(X:100)
}
`;
it.each([true,false])('#3306 copied direct public references resolve in parent with outer export=%s',async outer=>{
 const raw=source.replace('EXPORT_LINE',outer?'export { hand_notch: seam::notch::hand_notch.center, leg_notch: seam::notch::leg_notch.center }':'');
 await setupNative(raw,raw.indexOf('hand_notch'),'hand_notch',async({currentCompleted,rust})=>{
  const compiled=await currentCompleted(raw);
  const evaluation=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
  expect(evaluation.errors).toEqual([]);
  const used=[...evaluation.computedGeometry.values()].filter(g=>g.name==='hand_use'||g.name==='leg_use');
  expect(used).toHaveLength(2);
  expect(used).toMatchObject([{name:'hand_use',start:{x:110,y:0},end:{x:110,y:10}},{name:'leg_use',start:{x:130,y:0},end:{x:130,y:10}}]);
  const selected=[...evaluation.computedGeometry.values()].filter(g=>g.kind==='line'&&(g.name==='center'||g.name==='privateLine'));
  expect(selected).toHaveLength(4);
  const recovered=selected.map(g=>({
    name:g.name, proof:nestedPublicCanvasMemberFor(compiled,g.elementId), leaves:canvasExampleTailPublicCopyLeaves(compiled,g,g.elementId)
  }));
  expect(recovered.map(r=>[r.name,r.proof?.memberName,r.leaves.map(l=>l.sourceText)])).toEqual([
    ["center","center",["seam::notch::hand_notch.center"]],["privateLine",undefined,[]],
    ["center","center",["seam::notch::leg_notch.center"]],["privateLine",undefined,[]]
  ]);
 },undefined,undefined,lib,undefined,{namespaceTransition:true});
},30000);
