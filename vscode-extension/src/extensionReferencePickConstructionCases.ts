import { mocks } from "./extensionTestFixture";
import { buildEvaluationOptions } from "../../src/geometry/productionEvaluationContext";
import { prepareRustEvaluation } from "../../src/geometry/rustEvaluationRunner";
import { expect } from "vitest";
import { type LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import type { EvaluationPayload } from "../../src/geometry/evaluationPayload";

/** Corrupt the actual retained opening receipt, not a hypothetical future
 * confirmation evaluation which the authoring contract no longer requests. */
export const corruptCurrentPickReceipt=(compiled:LastGoodDslDocument)=>{
  const input=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex,purpose:"canvas-authoring"}));
  const cached=mocks.actualNativeRustProcess!.reusableEvaluationWireReceipt(input.input);
  expect(cached).toBeDefined();
  const row=(cached!.receipt.payload as EvaluationPayload).computedGeometry.find(item=>item.kind==="point");
  if(row?.kind!=="point")throw Error("Expected native point receipt");
  row.x+=1e-12;
};

export const structuredCases = [
    ["polyline", "line Work = polyline(points: [<?>, <?>, B])", "A", "Mid", "point", "polyline"],
    ["knot", "curve Work = bezier(start:A,end:B,startAngle:0,endAngle:0,startLength:4,endLength:4,intermediates:[knot(point:<?>,angle:0,incoming:3,outgoing:3), knot(angle:15,point:<?>,incoming:4,outgoing:5)])", "Mid", "High", "point", "bezierCurve"],
    ["join", "line Work = join(paths: [<?>, <?>])", "Seed", "Second", "path", "joinedPath"],
    ["mirrorCopy", "line Work = mirrorCopy(axis1:A,axis2:Mid,baseLines: [<?>, <?>])", "Seed", "Second", "path", "preview"],
    ["offset", "line Work = offset(sources: [<?>, <?>],distance:2,side:@left)", "Seed", "Second", "path", "offsetLine"]
  ] as const;
