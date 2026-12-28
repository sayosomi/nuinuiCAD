import { expect,it } from "vitest";
import {
  compileDslDocument, queryDslCanvasSourceTarget, queryDslOutputPreviewRevealSourceTarget,
  selectContainerDeclarationTemplates,selectGeometrySetTemplates,selectGeometrySetOccurrences,
  selectNamespaceTemplates,selectNamespaceOccurrences,selectInstanceDeclarationTemplates,selectInstanceDeclarationOccurrences,
  type ContainerMembershipDeclaration
} from "@nuinuicad/nui-language";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { evaluateElements } from "../geometry/evaluate";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { resolveContainerMembershipFrames } from "./containerRevealMembership";

const fixture=(source:string)=>{
  const compiled=compileDslDocument(source);
  if(!isLastGoodDslDocument(compiled))throw Error(JSON.stringify(compiled.diagnostics));
  expect(compiled.diagnostics).toEqual([]);
  const elements=compiled.document.elements;
  const evaluation=evaluateElements(elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
  expect(evaluation.errors).toEqual([]);
  const target=(kind:ContainerMembershipDeclaration["kind"],name:string,index?:number):ContainerMembershipDeclaration=>{
    const rows=compiled.sourceLexicalNamespace!.allDeclarations.filter(row=>row.kind===kind&&row.name===name&&
      (index===undefined||row.statementIndex===index));
    if(rows.length!==1)throw Error("Cannot prove fixture declaration: "+kind+"/"+name);
    return {kind,statementId:rows[0]!.statementId,statementIndex:rows[0]!.statementIndex};
  };
  const membership=(target:ContainerMembershipDeclaration)=>selectContainerDeclarationTemplates(compiled,target);
  const frames=(target:ContainerMembershipDeclaration)=>{
    const result=resolveContainerMembershipFrames(membership(target),elements,evaluation);
    if(result.status!=="ready")throw Error(JSON.stringify(result));
    return result.frames;
  };
  const x=(id:string)=>{
    const g=evaluation.computedGeometry.get(id);
    return g?.kind==="line"?g.start.x:g?.kind==="point"?g.x:undefined;
  };
  return {compiled,elements,evaluation,target,membership,frames,x};
};

const moduleBody=[
  "module Piece(X:number) {",
  "  namespace Body {","    line A=segment(start:(X,10),end:(X+5,10))",
  "    namespace Inner {","      for j in range(min:0,max:1,step:1) {",
  "        line B=segment(start:(X+j*10,20),end:(X+j*10,30))","      }",
  "      const Ignored:line=segment(start:(X+999,90),end:(X+1005,90))","    }",
  "  }","  group Inside=Body::*","  export { Out:Body::A }","}"
];

it("uses one exact root aggregate and the Group's existing ordered deduplication, without a logical runtime ID",()=>{
  const source=["nui 1",...moduleBody,
    "namespace Outer {","  line R=segment(start:(0,0),end:(5,0))","  namespace Inner {",
    "    for k in range(min:0,max:1,step:1) {","      instance M=Piece(X:100+k*100)","    }",
    "    instance Single=Piece(X:300)",
    "    if(false) {","      line Dormant=segment(start:(900,0),end:(910,0))","    }",
    "  }","}",
    "namespace Other {","  namespace Inner {","    line R=segment(start:(500,0),end:(510,0))","  }","}",
    "group Collection=Outer::*",
    "group Compose=[Collection,Outer::R,Other::Inner::R,Outer::Inner::Single.Out]",
    "group Empty=[]"
  ].join("\n");
  const f=fixture(source);
  const outer=f.target("namespace","Outer"),collection=f.target("geometrySet","Collection"),compose=f.target("geometrySet","Compose");
  const xFor=(frame:ReturnType<typeof f.frames>[number])=>frame.members.map(m=>f.x(m.elementId));
  const expected=[0,100,100,110,200,200,210,300,300,310];
  const ns=f.frames(outer),group=f.frames(collection);
  expect(ns).toHaveLength(1);expect(group).toHaveLength(1);
  expect(ns[0]?.owner).toBeUndefined();expect(group[0]?.owner).toBeUndefined();
  expect(xFor(ns[0]!)).toEqual(expected);
  expect(xFor(group[0]!)).toEqual(expected);
  expect(ns[0]!.members.map(m=>m.elementId)).toEqual(group[0]!.members.map(m=>m.elementId));
  expect(ns[0]!.members.map(m=>m.source)).toEqual(ns[0]!.members.map(m=>expect.objectContaining({
    kind:"namespace",namespaceStatementId:outer.statementId,atom:m.source.atom
  })));
  expect(group[0]!.members.every(m=>"via" in m.source)).toBe(true);
  expect(xFor(f.frames(compose)[0]!)).toEqual([...expected,500]);
  expect(f.frames(f.target("geometrySet","Empty"))).toEqual([]);
  const original=selectGeometrySetOccurrences(selectGeometrySetTemplates(f.compiled,{groupStatementId:compose.statementId,instancePath:[]}),f.evaluation);
  expect(original.status).toBe("ready");
  if(original.status!=="ready")throw Error(original.reason);
  expect(f.frames(compose)[0]!.members.map(m=>m.elementId)).toEqual(original.members.map(m=>m.elementId));
  const direct=selectNamespaceOccurrences(selectNamespaceTemplates(f.compiled,{namespaceStatementId:outer.statementId,instancePath:[]}),f.evaluation);
  if(direct.status!=="ready")throw Error(direct.reason);
  expect(direct.members.map(m=>m.elementId)).toEqual(ns[0]!.members.map(m=>m.elementId));
  expect(f.elements.some(e=>[outer.statementId,collection.statementId,compose.statementId].includes(e.id))).toBe(false);

  // Existing independent Output Preview Group targeting and Bake ownership
  // are not widened by the pure membership helper.
  const snapshot={normalizedSource:source,sourceRevision:f.compiled.spans.sourceMap.sourceRevision};
  expect(queryDslOutputPreviewRevealSourceTarget({source:snapshot,compiled:f.compiled,position:source.indexOf("Collection=")}))
    .toMatchObject({status:"resolved",target:{kind:"geometrySet",statementId:collection.statementId}});
  expect(queryDslCanvasSourceTarget({source:snapshot,compiled:f.compiled,position:source.indexOf("Collection=")})).toBeNull();
  expect(queryDslCanvasSourceTarget({source:snapshot,compiled:f.compiled,position:source.indexOf("namespace Outer")+10})).toBeNull();
});

it("partitions Module-body declarations and generated Instance calls by each actual invocation",()=>{
  const source=["nui 1",...moduleBody,"example {",
    "  namespace Context {",
    "    for k in range(min:0,max:1,step:1) {","      instance M=Piece(X:100+k*100)","    }",
    "    instance Single=Piece(X:300)","  }","  group ExampleSet=Context::*","}"
  ].join("\n");
  const f=fixture(source);
  const group=f.target("geometrySet","Inside"),ns=f.target("namespace","Body");
  const instances=f.target("moduleInstance","M"),single=f.target("moduleInstance","Single");
  const frameXs=(target:ContainerMembershipDeclaration)=>f.frames(target).map(frame=>frame.members.map(m=>f.x(m.elementId)));
  const expected=[[100,100,110],[200,200,210],[300,300,310]];
  expect(frameXs(group)).toEqual(expected);
  expect(frameXs(ns)).toEqual(expected);
  expect(frameXs(instances)).toEqual(expected.slice(0,2));
  expect(frameXs(single)).toEqual(expected.slice(2));
  expect(frameXs(f.target("geometrySet","ExampleSet"))).toEqual([expected.flat()]);
  const generated=f.frames(instances);
  expect(generated.map(frame=>frame.owner?.ordinal)).toEqual([0,1]);
  expect(generated.map(frame=>frame.owner?.runtimeElementId)).toEqual(
    f.evaluation.forGroupGeneratedRows!.filter(row=>row.elementType==="moduleInstance").map(row=>row.generatedElementId)
  );
  expect(f.frames(group).map(frame=>frame.owner?.runtimeElementId)).toEqual([
    ...generated.map(frame=>frame.owner?.runtimeElementId),f.frames(single)[0]?.owner?.runtimeElementId
  ]);
  expect(generated.every(frame=>!f.elements.some(el=>el.id===frame.owner?.runtimeElementId))).toBe(true);
  const direct=selectInstanceDeclarationOccurrences(selectInstanceDeclarationTemplates(f.compiled,{
    instanceStatementId:instances.statementId,instancePath:[]
  }),f.evaluation);
  if(direct.status!=="ready")throw Error(direct.reason);
  expect(direct.members.map(m=>m.elementId)).toEqual(generated.flatMap(frame=>frame.members.map(m=>m.elementId)));
});

it("keeps legitimate empty and uninstantiated declarations distinct from a mismatched authored declaration",()=>{
  const source=["nui 1","module Unused() {","namespace N {","line C=segment(start:(0,0),end:(1,1))","}","group G=N::*","}",
    "namespace Empty {","const Value:point=coordinate(x:5,y:5)","}","group EmptySet=Empty::*"].join("\n");
  const f=fixture(source);
  const unused=f.target("geometrySet","G"),empty=f.target("namespace","Empty");
  expect(f.membership(unused)).toMatchObject({status:"ready",contexts:[]});
  expect(f.frames(unused)).toEqual([]);
  expect(f.frames(empty)).toEqual([]);
  expect(f.frames(f.target("geometrySet","EmptySet"))).toEqual([]);
  expect(f.membership({...empty,statementId:unused.statementId})).toMatchObject({status:"invalid",reason:"unavailable"});
  expect(f.membership({...empty,statementIndex:unused.statementIndex})).toMatchObject({status:"invalid",reason:"unavailable"});
  expect(f.membership({...empty,kind:"geometrySet"})).toMatchObject({status:"invalid",reason:"unavailable"});
});

it("fails closed when generated concrete owner/member evidence is missing, duplicated, or malformed",()=>{
  const source=["nui 1",...moduleBody,"for k in range(min:0,max:1,step:1) {","instance M=Piece(X:100+k*100)","}"].join("\n");
  const f=fixture(source);
  const plan=f.membership(f.target("geometrySet","Inside"));
  const rows=f.evaluation.forGroupGeneratedRows!;
  const owner=rows.find(row=>row.elementType==="moduleInstance")!;
  const member=rows.find(row=>row.elementType==="line")!;
  const invalid=(forGroupGeneratedRows:typeof rows)=>resolveContainerMembershipFrames(plan,f.elements,{...f.evaluation,forGroupGeneratedRows});
  expect(f.frames(f.target("geometrySet","Inside"))).toHaveLength(2);
  expect(invalid(rows.filter(row=>row!==owner))).toMatchObject({status:"invalid",reason:"unprovedOccurrence"});
  expect(invalid([...rows,owner])).toMatchObject({status:"invalid",reason:"unprovedOccurrence"});
  expect(invalid([...rows,member])).toMatchObject({status:"invalid",reason:"unprovedOccurrence"});
  expect(invalid(rows.map(row=>row===member?{...row,occurrencePath:row.occurrencePath.map(step=>({...step,iterationIndex:999}))}:row)))
    .toMatchObject({status:"invalid",reason:"unprovedOccurrence"});
  expect(resolveContainerMembershipFrames(plan,[...f.elements,f.elements[0]!],f.evaluation))
    .toMatchObject({status:"invalid",reason:"unprovedOccurrence"});
  const materialization=f.compiled.moduleMaterialization!;
  const call=materialization.executionStatements.find(row=>row.type==="moduleInstance")!;
  const broken={...f.compiled,moduleMaterialization:{...materialization,executionStatements:materialization.executionStatements.map(
    row=>row===call?{...row,origin:{...row.origin!}}:row
  )}};
  expect(selectContainerDeclarationTemplates(broken,f.target("geometrySet","Inside"))).toMatchObject({status:"invalid"});
});

it("never turns calculation-only instances or geometry values into a frame",()=>{
  const source=["nui 1",...moduleBody,"namespace Outer {","const instance Hidden=Piece(X:999)",
    "line Visible=segment(start:(5,0),end:(10,0))","const Draft:point=coordinate(x:1000,y:1000)","}",
    "const Length:number=Outer::Hidden.Out#length","group G=Outer::*"].join("\n");
  const f=fixture(source);
  expect(f.evaluation.calculationOnlyElementIds?.size).toBeGreaterThan(0);
  const group=f.frames(f.target("geometrySet","G")),ns=f.frames(f.target("namespace","Outer"));
  expect(group.map(frame=>frame.members.map(m=>f.x(m.elementId)))).toEqual([[5]]);
  expect(ns.map(frame=>frame.members.map(m=>f.x(m.elementId)))).toEqual([[5]]);
  expect(f.membership(f.target("moduleInstance","Hidden"))).toMatchObject({status:"invalid",reason:"unavailable"});
  expect(f.frames(f.target("geometrySet","Inside"))).toEqual([]);
});

it("expands the global evaluator row inventory once across many concrete Module contexts",()=>{
  const callCount=24;
  const source=["nui 1",...moduleBody,...Array.from({length:callCount},(_,i)=>
    `instance Call${i}=Piece(X:${100+i*100})`)].join("\n");
  const f=fixture(source);
  const rows=f.evaluation.forGroupGeneratedRows!;
  expect(rows.length).toBeGreaterThanOrEqual(callCount*2);
  const expected=Array.from({length:callCount},(_,i)=>[100+i*100,100+i*100,110+i*100]);
  const results=[];
  for(const target of [f.target("geometrySet","Inside"),f.target("namespace","Body")]){
    const plan=f.membership(target);
    expect(plan).toMatchObject({status:"ready"});
    if(plan.status!=="ready")throw Error(plan.reason);
    expect(plan.contexts).toHaveLength(callCount);
    let traversals=0,visited=0;
    const countedRows=new Proxy(rows,{
      get(target,key,receiver){
        if(key===Symbol.iterator)return function*(){
          traversals++;
          for(const row of target){visited++;yield row;}
        };
        return Reflect.get(target,key,receiver);
      }
    });
    const result=resolveContainerMembershipFrames(plan,f.elements,{...f.evaluation,forGroupGeneratedRows:countedRows});
    expect(result.status).toBe("ready");
    if(result.status!=="ready")throw Error(result.reason);
    expect(result.frames.map(frame=>frame.members.map(member=>f.x(member.elementId)))).toEqual(expected);
    expect(traversals).toBe(1);
    expect(visited).toBe(rows.length);
    results.push(result.frames.map(frame=>frame.members.map(member=>member.elementId)));
  }
  expect(results[0]).toEqual(results[1]);
});
