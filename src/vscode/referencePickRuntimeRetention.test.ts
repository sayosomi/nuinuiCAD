import { it, expect } from "vitest";
import { compileFreshCanonicalText, isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { prepareRustEvaluation } from "../geometry/rustEvaluationRunner";
import { evaluateElementsReference } from "../geometry/evaluationEngine";
import { equalFinite } from "../geometry/runtimePublicationEquality";
import { exactRuntimePublicationsMatch } from "./referencePickNumericPublication";
import { affectedRuntimeFromSeeds, retainedAffectedRuntimeMatches } from "./referencePickRuntimeRetention";

it("retains the new consumed input publication even when the final geometry is unchanged",()=>{
  const compiled=compileFreshCanonicalText("nui 1\npoint O=coordinate(x:0,y:0)\npoint P=polar(from:O,angle:0,distance:10)\npoint Other=coordinate(x:50,y:0)",true).currentCompiled;
  if(!isLastGoodDslDocument(compiled))throw Error("expected compiled fixture");
  const elements=compiled.document.elements,options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex});
  const prepared=prepareRustEvaluation(elements,options),actual=evaluateElementsReference(elements,options);
  const id=elements.find(element=>element.name==="P")!.id,other=elements.find(element=>element.name==="Other")!.id;
  const row=actual.consumedGeometryInputs?.get(id);if(!row)throw Error("missing receipt");
  const changed={...actual,consumedGeometryInputs:new Map([[id,{...row,angleDeg:360}]])};
  expect(exactRuntimePublicationsMatch(actual,actual)).toBe(true);
  expect(exactRuntimePublicationsMatch(actual,changed)).toBe(false);
  const retained=affectedRuntimeFromSeeds(compiled,{elements:[other]});
  expect(retainedAffectedRuntimeMatches(compiled,prepared,actual,compiled,prepared,actual,retained,retained,equalFinite)).toBe(true);
  expect(retainedAffectedRuntimeMatches(compiled,prepared,actual,compiled,prepared,changed,retained,retained,equalFinite)).toBe(false);
  const affected=affectedRuntimeFromSeeds(compiled,{elements:[id]});
  expect(retainedAffectedRuntimeMatches(compiled,prepared,actual,compiled,prepared,changed,affected,affected,equalFinite)).toBe(true);
});
