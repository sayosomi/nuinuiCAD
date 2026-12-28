import {expect,it,vi} from "vitest";

const projectionCalls=vi.hoisted(()=>({count:0}));
vi.mock("@nuinuicad/nui-language",async(importOriginal)=>{
  const actual=await importOriginal<typeof import("@nuinuicad/nui-language")>();
  return {...actual,resolveTypedDependencyGraphRuntime:(...args:Parameters<typeof actual.resolveTypedDependencyGraphRuntime>)=>{
    projectionCalls.count++;
    return actual.resolveTypedDependencyGraphRuntime(...args);
  }};
});
import {fixtureFromSource,optionsFor} from "./evaluationParitySupport";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";

it("#3309 projection advances with selected controller facts, not unrelated pending drawables",()=>{
  const countProjections=(unrelated:number)=>{
    const source=["nui 1","const L:point[]=[(23,41)]","const Flag:boolean=true",
      "const C:point[]=if(Flag){L}else{[(1/0,47)]}","const I:number=0","point Result=from(source:C[I])",
      ...Array.from({length:unrelated},(_,i)=>`point Other${i}=coordinate(x:${i},y:0)`)].join("\n");
    const fixture=fixtureFromSource(source,true,true),options=optionsFor(fixture);
    projectionCalls.count=0;
    const result=evaluateElementsReferencePayload(fixture.elements,options);
    expect(result.errors).toEqual([]);
    expect(result.geometryValueErrors??[]).toEqual([]);
    expect(result.computedGeometry.find(geometry=>geometry.name==="Result")).toMatchObject({x:23,y:41});
    expect(result.computedGeometry).toHaveLength(unrelated+1);
    return projectionCalls.count;
  };
  const isolated=countProjections(0);
  const many=countProjections(100);
  expect(isolated).toBe(2);
  expect(many).toBe(isolated);
});
