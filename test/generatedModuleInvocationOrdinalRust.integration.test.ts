import {afterAll,beforeAll,expect,inject,it,vi} from "vitest";
import {compileDslDocument,createModuleRuntimeContext} from "@nuinuicad/nui-language";
import {isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {analyzeMultiDocumentModuleSemantics,buildMultiDocumentImportGraph,documentIdFromHost,moduleDeclarationContributor,savedSourceFingerprintFromHost} from "@nuinuicad/nui-language/workspace";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";
import {prepareRustEvaluation} from "../src/geometry/rustEvaluationRunner";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
import {PublishedGeneratedModuleOwners,ScopedGeneratedExpectedCounts} from "../src/geometry/generatedOrdinalRows";
import {createRustStdioParityClient} from "./evaluationParitySupport";

let rust:ReturnType<typeof createRustStdioParityClient>;
beforeAll(()=>{rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});});
afterAll(()=>rust?.dispose());

const evaluate=async (body:readonly string[],provider?:readonly string[])=>{
  const source=["nui 1",...body].join("\n");
  const root={kind:"root-current" as const,documentId:documentIdFromHost("file:///3271/root.nui"),sourceRevision:9,normalizedSource:source};
  const graph=await buildMultiDocumentImportGraph({root,stagedAuthoredEndpoint:true,declarationContributors:[moduleDeclarationContributor],
    loader:{loadSavedDependency:async()=>provider?{status:"loaded",snapshot:{kind:"dependency-saved",documentId:documentIdFromHost("file:///3271/provider.nui"),
      savedSourceFingerprint:savedSourceFingerprintFromHost("provider:1"),normalizedSource:["nui 1",...provider].join("\n")}}:{status:"failed",reason:"missing"}}});
  const artifact=graph.nodes.get(root.documentId)!.artifact;
  const compiled=compileDslDocument(source,{preparsed:artifact.parsed,sourceRevision:9,assignedStatementIds:artifact.statementIdByStatementIndex,
    stagedRootScalarReferenceRoles:true,moduleRuntimeContext:createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}))});
  expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("Missing canonical document");
  const options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined});
  const prepared=prepareRustEvaluation(compiled.document.elements,options);
  expect(prepared.rustEligible).toBe(true);
  return [evaluateElementsReferencePayload(compiled.document.elements,options),await rust.evaluateInput(prepared.input)];
};
const consumers=[
  {name:"UseP",statement:"line UseP=from(source:L[Guide#x])",expected:[0,110,220]},
  {name:"UseD",statement:"line UseD=from(source:L[distance(Base,Guide)-1])",expected:[0,110,220]},
  {name:"Use",statement:"line Use=from(source:L[I])",expected:[0,110,220]},
  {name:"Read",statement:"point Read=coordinate(x:L[I]#length,y:I)",expected:[10,111,212]},
  {name:"Measure",statement:"point Measure=coordinate(x:distance(L[I]#start,L[I]#end),y:I)",expected:[10,111,212]},
  {name:"Poly",statement:"line Poly=polyline(points:[Base,P[I]],closed:false)",expected:[0,110,220]},
  {name:"NestedIndex",statement:"line NestedIndex=from(source:L[L[I]#length-10-I*100])",expected:[0,110,220]}
] as const;
it.each(["generated","ordinary","saved-generated"].flatMap(scope=>consumers.map(c=>({scope,...c}))))(
  "#3271 $scope/$name resolves the exact invocation ordinal",async({scope,name,statement,expected})=>{
    const provider=["export module M(I:number){","point Base=coordinate(x:-1,y:0)","point Guide=coordinate(x:I,y:0)","for n in range(min:0,max:2,step:1){",
      "line L=segment(start:(I*100+n*10,0),end:(I*100+n*10,10+I*100+n))","point P=coordinate(x:I*100+n*10,y:20)","}",
      statement,"export { Dynamic:L[I] }","}"];
    const callee=scope==="saved-generated"?"p::M":"M";
    const source=[...(scope==="saved-generated"?['import "./provider.nui" as p']:provider),
      ...(scope==="ordinary"?[0,1,2].map(k=>`instance A${k}=${callee}(I:${k})`):["for k in range(min:0,max:2,step:1){",`instance A=${callee}(I:k)`,"}"])];
    for(const output of await evaluate(source,scope==="saved-generated"?provider:undefined)){
      expect(output.errors).toEqual([]);
      const shapes=output.computedGeometry.filter(row=>row.name?.endsWith(name));
      expect(shapes.map(row=>row.kind==="point"?row.x:
        name==="Poly"&&"end" in row?row.end.x:"start" in row?row.start.x:null)).toEqual(expected);
    }
  }
);
it.each([
  {mode:"moduleNested",body:["module M(I:number){","for n in range(min:0,max:1,step:1){","for j in range(min:0,max:1,step:1){",
    "line L=segment(start:(I*100+n*10+j,0),end:(I*100+n*10+j,10+n))","}","}","line Use=from(source:L[3])","}",
    "for k in range(min:0,max:2,step:1){","instance A=M(I:k)","}"],expected:[11,111,211]},
  {mode:"rootForward",body:["for k in range(min:0,max:2,step:1){","line L=segment(start:(k*10,0),end:(k*10,10+k))","}",
    "module M(source:line){","line Use=from(source:source)","}","for k in range(min:0,max:2,step:1){","instance A=M(source:L[k])","}"],expected:[0,10,20]},
  {mode:"rootNested",body:["for i in range(min:0,max:1,step:1){","for j in range(min:0,max:1,step:1){",
    "line L=segment(start:(i*100+j*10,0),end:(i*100+j*10,10+j))","}","}","line Use=from(source:L[3])"],expected:[110]},
  {mode:"nestedCallerLoops",body:["module M(I:number,N:number){","for n in range(min:0,max:2,step:1){",
    "line L=segment(start:(N+n*10,0),end:(N+n*10,10+n))","}","line Use=from(source:L[I])","}",
    "for k in range(min:0,max:1,step:1){","for j in range(min:0,max:1,step:1){","instance A=M(I:k+j,N:k*1000+j*100)","}","}"],expected:[0,110,1010,1120]},
] as const)("#3271 preserves $mode ordinal scope",async({body,expected})=>{
  for(const output of await evaluate(body)){
    expect(output.errors).toEqual([]);
    expect(output.computedGeometry.filter(row=>row.kind==="line"&&row.name?.endsWith("Use")).map(row=>row.kind==="line"?row.start.x:null)).toEqual(expected);
  }
});
it("#3271 rejects ordinals outside the concrete provider even when a sibling row exists",async()=>{
  const body=["module M(I:number){","for n in range(min:0,max:2,step:1){",
    "line L=segment(start:(I*100+n*10,0),end:(I*100+n*10,10+n))","}","line Use=from(source:L[I])","}",
    "for k in range(min:0,max:2,step:1){","instance A=M(I:k*3)","}"];
  for(const output of await evaluate(body)){
    expect(output.errors).toHaveLength(2);
    expect(output.errors.every(error=>error.message.includes("evaluation-collection-index-invalid"))).toBe(true);
    expect(output.computedGeometry.filter(row=>row.name?.endsWith("Use")).every(row=>row.kind==="line"&&row.start.x===0)).toBe(true);
  }
});

const lexicalConsumers=[
  {role:"point",body:["point Anchor=coordinate(x:X*100+j,y:4)","point Probe=from(source:Anchor)"]},
  {role:"alias",body:["point Anchor=coordinate(x:X*100+j,y:4)","const Alias:point=Anchor","point Probe=from(source:Alias)"]},
  {role:"line endpoint",body:["line Anchor=segment(start:(X*100+j,4),end:(X*100+j,8))","point Probe=from(source:Anchor#start)"]},
  {role:"path endpoint",body:["arc Anchor=arc(center:(X*100+j-5,4),radius:5,start:0,end:180)","point Probe=from(source:Anchor#start)"]},
  {role:"scalar property",body:["point Anchor=coordinate(x:X*100+j,y:4)","point Probe=coordinate(x:Anchor#x,y:Anchor#y)"]}
] as const;
it.each(["generated","static","nested","saved-generated","nested-loop"].flatMap(scope=>lexicalConsumers.map(row=>({scope,...row}))))(
  "#3286 $scope/$role uses the unique current invocation roster",async({scope,body})=>{
    const loop=["for j in range(min:1,max:1,step:1){",...body,"}"];
    const provider=["export module M(X:number){",...(scope==="nested-loop"?["for n in range(min:1,max:1,step:1){",...loop,"}"]:loop),"}"];
    const source=[...(scope==="saved-generated"?['import "./provider.nui" as p']:provider),
      ...(scope==="nested"?["module Outer(X:number){","instance Inner=M(X:X)","}"]:[]),
      ...(scope==="static"?["instance A=M(X:1)","instance B=M(X:2)"]:["for i in range(min:1,max:2,step:1){",
        `instance I=${scope==="saved-generated"?"p::M":scope==="nested"?"Outer":"M"}(X:i)`,"}"])];
    const outputs=await evaluate(source,scope==="saved-generated"?provider:undefined);
    const observations=outputs.map(output=>{
      expect(output.errors).toEqual([]);
      const points=output.computedGeometry.filter(row=>row.name?.endsWith("Probe"));
      expect(points.map(row=>row.kind==="point"?[row.x,row.y]:null)).toEqual([[101,4],[201,4]]);
      const rows=points.map(point=>{
        const owner=output.forGroupGeneratedRows?.find(row=>row.generatedElementId===point.elementId);
        expect(owner).toBeDefined();
        const anchor=output.forGroupGeneratedRows?.find(row=>row.elementName.endsWith("Anchor")&&
          JSON.stringify(row.occurrencePath)===JSON.stringify(owner!.occurrencePath));
        expect(anchor).toBeDefined();
        expect(output.computedGeometry.some(row=>row.elementId===anchor!.generatedElementId)).toBe(true);
        return [owner!.generatedElementId,owner!.occurrencePath];
      });
      expect(rows[0]).not.toEqual(rows[1]);
      return rows;
    });
    expect(observations[0]).toEqual(observations[1]);
  }
);
it.each([
  {name:"root",body:["for j in range(min:1,max:1,step:1){","point Anchor=coordinate(x:j,y:4)","point Probe=from(source:Anchor)","}"],expected:[[1,4]]},
  {name:"minimal",body:["module M(){","for j in range(min:1,max:1,step:1){","point Anchor=coordinate(x:j,y:4)","point Probe=from(source:Anchor)","}","}","for i in range(min:1,max:2,step:1){","instance I=M()","}"],expected:[[1,4],[1,4]]},
  {name:"indexed",body:["module M(X:number){","for j in range(min:1,max:2,step:1){","point Anchor=coordinate(x:X*100+j,y:4)","}","point Probe=from(source:Anchor[1])","}","for i in range(min:1,max:2,step:1){","instance I=M(X:i)","}"],expected:[[102,4],[202,4]]},
  {name:"inactive",body:["module M(X:number){","for j in range(min:1,max:1,step:1){","if(X==2){","point Anchor=coordinate(x:X*100+j,y:4)","point Probe=from(source:Anchor)","}","}","}","for i in range(min:1,max:2,step:1){","instance I=M(X:i)","}"],expected:[[201,4]]}
] as const)("#3286 $name preserves independent occurrence semantics",async({body,expected})=>{
  for(const output of await evaluate(body)){
    expect(output.errors).toEqual([]);
    expect(output.computedGeometry.filter(row=>row.name?.endsWith("Probe")).map(row=>row.kind==="point"?[row.x,row.y]:null)).toEqual(expected);
  }
});
it("#3286 cannot turn the first published row of a multiple-iteration loop into a unique point",async()=>{
  const body=["module M(){","for j in range(min:1,max:2,step:1){","point Anchor=coordinate(x:j,y:4)","const Alias:point=Anchor","point Probe=from(source:Alias)","}","}","for i in range(min:1,max:2,step:1){","instance I=M()","}"];
  for(const output of await evaluate(body)){
    expect(output.errors.some(error=>error.message.includes("evaluation-collection-index-unavailable"))).toBe(true);
    expect(output.computedGeometry.filter(row=>row.name?.endsWith("Probe"))).toEqual([]);
  }
});
it.each([
  {name:"different cardinality",loop:"for j in range(min:1,max:X,step:1){",anchor:"point Anchor=coordinate(x:X*100+j,y:4)",expected:[],error:"evaluation-collection-index-unavailable"},
  {name:"invalid producer",loop:"for j in range(min:1,max:1,step:1){",anchor:"point Anchor=coordinate(x:X*100+j,y:4/(2-X))",expected:[],error:"0での除算"},
  {name:"zero iterations",loop:"for j in Empty{",anchor:"point Anchor=coordinate(x:X*100+j,y:4)",expected:[],error:null}
] as const)("#3286 $name never borrows another invocation's occurrence",async({loop,anchor,expected,error})=>{
  const body=["module M(X:number){","const Empty:number[]=[]",loop,anchor,"point Probe=from(source:Anchor)","}","}",
    "for i in range(min:1,max:2,step:1){","instance I=M(X:i)","}"];
  for(const output of await evaluate(body)){
    const points=output.computedGeometry.filter(row=>row.name?.endsWith("Probe"));
    expect(points.map(row=>row.kind==="point"?[row.x,row.y]:null)).toEqual(expected);
    if(error){
      expect(output.errors.some(row=>row.message.includes(error))).toBe(true);
      // Evaluation errors suppress the entire ordinary geometry payload. The
      // failures themselves must still belong exclusively to the bad call.
      for(const failure of output.errors){
        const row=output.forGroupGeneratedRows?.find(row=>row.generatedElementId===failure.elementId);
        expect(row?.occurrencePath[0]?.iterationIndex).toBe(1);
      }
    }
    else expect(output.errors).toEqual([]);
  }
});

it("#3286 retains forward proof refusal for a not-yet-materialized generated point",async()=>{
  const body=["module M(X:number){","for j in range(min:1,max:1,step:1){","point Probe=from(source:Anchor)",
    "point Anchor=coordinate(x:X*100+j,y:4)","}","}","for i in range(min:1,max:2,step:1){","instance I=M(X:i)","}"];
  for(const output of await evaluate(body)){
    expect(output.errors).toHaveLength(2);
    expect(output.errors.every(row=>row.message.includes("evaluation-collection-index-unavailable"))).toBe(true);
    expect(output.computedGeometry.filter(row=>row.name?.endsWith("Probe"))).toEqual([]);
  }
});


it.each(["empty collection","invalid range","inactive branch"] as const)("#3286 nested %s followed by one occurrence uses completed cardinality receipts",async mode=>{
  const loop=mode==="empty collection"?["const Items:number[]=if(n==1){[]}else{[1]}","for j in Items{"]:
    mode==="invalid range"?["for j in range(min:1,max:n-1,step:1){"]:["if(n==2){","for j in range(min:1,max:1,step:1){"];
  const body=["module M(X:number){","for n in range(min:1,max:2,step:1){",...loop,
    "point Anchor=coordinate(x:X*100+j,y:4)","point Probe=from(source:Anchor)","}",...(mode==="inactive branch"?["}"]:[]),"}","}",
    "for i in range(min:1,max:2,step:1){","instance A=M(X:i)","}"];
  const outputs=await evaluate(body);
  for(const result of outputs){
    if(mode!=="invalid range")expect(result.errors).toEqual([]);
    else {
      expect(result.errors).toHaveLength(2);
      expect(result.errors.every(row=>row.message.includes("min は max 以下"))).toBe(true);
    }
    const points=result.computedGeometry.filter(row=>row.name?.endsWith("Probe"));
    expect(points.map(row=>row.kind==="point"?row.x:null)).toEqual([101,201]);
  }
  expect(outputs[0].errors).toEqual(outputs[1].errors);
});

it("#3286 incomplete nested roster is not a proven singleton until all enclosing frame counts retire",()=>{
  const counts=new ScopedGeneratedExpectedCounts();
  counts.record("module-one","outer","outer-one",undefined,2,["inner"]);
  counts.record("module-one","inner","inner-zero","outer",1,["target"],{runtimeLoop:"outer-one",ordinal:0});
  // #3287: a later unknown frame is not a proved empty frame.
  expect(counts.expected("module-one","target")).toBeUndefined();
  counts.record("module-two","outer","outer-two",undefined,2,["inner"]);
  counts.record("module-two","inner","inner-zero-two","outer",0,["target"],{runtimeLoop:"outer-two",ordinal:0});
  counts.record("module-two","inner","inner-one-two","outer",1,["target"],{runtimeLoop:"outer-two",ordinal:1});
  expect(counts.expected("module-two","target")).toBe(1);
  expect(counts.expected("module-one","target")).toBeUndefined();
  counts.record("module-one","inner","inner-one","outer",0,["target"],{runtimeLoop:"outer-one",ordinal:1});
  expect(counts.expected("module-one","target")).toBe(1);
  counts.record("module-one","inner","inner-one","outer",0,["target"],{runtimeLoop:"outer-one",ordinal:1});
  expect(counts.expected("module-one","target")).toBe(1); // same frame replay is not a new occurrence
  counts.record("module-one","inner","inner-one","outer",1,["target"],{runtimeLoop:"outer-one",ordinal:1});
  expect(counts.expected("module-one","target")).toBeUndefined(); // inconsistent cardinality is not authority
  expect(counts.expected("module-two","target")).toBe(1);
  counts.record("duplicate-parent","outer","outer-three",undefined,2,["inner"]);
  counts.record("duplicate-parent","inner","inner-first","outer",0,["target"],{runtimeLoop:"outer-three",ordinal:0});
  counts.record("duplicate-parent","inner","inner-duplicate","outer",1,["target"],{runtimeLoop:"outer-three",ordinal:0});
  expect(counts.expected("duplicate-parent","target")).toBeUndefined();
  counts.record("foreign-parent","outer","outer-four",undefined,2,["inner"]);
  counts.record("foreign-parent","inner","inner-first-four","outer",0,["target"],{runtimeLoop:"outer-four",ordinal:0});
  counts.record("foreign-parent","inner","inner-foreign","outer",1,["target"],{runtimeLoop:"outer-three",ordinal:1});
  expect(counts.expected("foreign-parent","target")).toBeUndefined();
});


it.each([100,1000])("#3286 registration-only owner lookup uses one indexed read per generated call (%d)",async count=>{
  const lookup=vi.spyOn(PublishedGeneratedModuleOwners.prototype,"lookup");
  const publish=vi.spyOn(PublishedGeneratedModuleOwners.prototype,"publish");
  try{
    // No geometry references, implicit ordinals or measurements: only ordinary
    // child-loop preparation can request a Module publication owner here.
    const body=["module M(X:number){","for j in range(min:1,max:1,step:1){","point Anchor=coordinate(x:X,y:j)","}","}",
      `for i in range(min:1,max:${count},step:1){`,"instance I=M(X:i)","}"];
    for(const result of await evaluate(body)){
      expect(result.errors).toEqual([]);
      const points=result.computedGeometry.filter(row=>row.name?.endsWith("Anchor"));
      expect(points.map(row=>row.kind==="point"?[row.x,row.y]:null)).toEqual(Array.from({length:count},(_,i)=>[i+1,1]));
    }
    expect(lookup).toHaveBeenCalledTimes(count);
    expect(publish.mock.calls.filter(([row])=>row.elementType==="moduleInstance")).toHaveLength(count);
    expect(publish.mock.calls).toHaveLength(count*2); // published Module and its generated point
    expect(lookup.mock.calls.map(([template,runtime])=>[template,runtime])).toEqual(
      publish.mock.calls.filter(([row])=>row.elementType==="moduleInstance").map(([row])=>[row.templateElementId,row.generatedElementId]));
  }finally {lookup.mockRestore();publish.mockRestore();}
},30_000);

it("#3286 published Module owner index rejects absent, foreign and duplicate owner evidence",()=>{
  const owners=new PublishedGeneratedModuleOwners();
  const row={forGroupId:"caller",templateElementId:"owner",generatedElementId:"runtime",iterationIndex:0,
    occurrencePath:[{templateForGroupId:"caller",iterationIndex:0}],variableName:"i",variableValue:1,
    elementName:"I",elementType:"moduleInstance" as const};
  expect(owners.lookup("owner","runtime")).toBeUndefined();
  owners.publish({...row,elementType:"freePoint"});
  expect(owners.lookup("owner","runtime")).toBeUndefined();
  owners.publish(row);
  expect(owners.lookup("owner","runtime")).toBe(row);
  expect(owners.lookup("other","runtime")).toBeUndefined();
  expect(owners.lookup("owner","foreign")).toBeUndefined();
  owners.publish({...row,templateElementId:"other"});
  expect(owners.lookup("owner","runtime")).toBeUndefined();
  expect(owners.lookup("other","runtime")).toBeUndefined();
  const duplicate={...row,generatedElementId:"duplicate"};
  owners.publish(duplicate);owners.publish(duplicate);
  expect(owners.lookup("owner","duplicate")).toBeUndefined();
});
