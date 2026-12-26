import {describe,expect,it} from "vitest";
import {fixtureFromSource, optionsFor} from "./evaluationParitySupport";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
const source=(scope:"root"|"example"|"module",lines:string[])=>["nui 1","record Pack(xs:number[],value:number)",...(scope==="root"?lines:[scope==="module"?"module Scan(){":"example {",...lines,"}",...(scope==="module"?["instance One=Scan()"]:[])])].join("\n");
describe("#3155 Record match constructor lexical frame",()=>{
  for(const scope of ["root","example","module"] as const)for(const outer of [false,true])for(const selected of ["7","none"])it(`${scope} outer=${outer} selected=${selected}`,()=>{
    const f=fixtureFromSource(source(scope,[...(outer?["const N:number=90"]:[]),
      "const Items:Pack[]=[Pack(xs:[2,3],value:3)]",`const K:number?=${selected}`,
      "const Choice:Pack[]=match K {none=>Items some N=>[Pack(xs:[N,N+1],value:N)]}",
      "point Result=coordinate(x:Choice[0].value,y:Choice[0].xs[1])"]),true,true);
    const ts=evaluateElementsReferencePayload(f.elements,optionsFor(f));
    expect(ts.errors).toEqual([]);
    expect(ts.computedGeometry.find(g=>g.kind==="point"&&g.name==="Result")).toMatchObject({x:selected==="none"?3:7,y:selected==="none"?3:8});
  });
});
