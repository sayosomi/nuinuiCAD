import { writeFile } from "node:fs/promises";
import { emitDocumentChange, mocks, trackMock } from "./extensionTestFixture";
import { sourceReferenceText } from "../../src/model/moduleSemanticCandidateBoundary";
import { buildEvaluationOptions } from "../../src/geometry/productionEvaluationContext";
import { prepareRustEvaluation } from "../../src/geometry/rustEvaluationRunner";
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { type LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { referencePickHoverForCanvasOption } from "../../src/vscode/referencePickCanvasSession";
import { useVSCodeReferencePickSession } from "../../src/vscode/useVSCodeReferencePickSession";
import { evaluationPayloadToResult } from "../../src/geometry/evaluationPayload";
import type { EvaluationPayload } from "../../src/geometry/evaluationPayload";
import { setupNative } from "./extensionReferencePickNativeFixture";
import { corruptCurrentPickReceipt } from "./extensionReferencePickConstructionCases";

describe("#3013 static compiler census with saved nested Modules",()=>{
  it("enumerates exact drawable and immutable value identities for two call paths",async()=>{
    const lib=["nui 1","module Nested(base:point) {",
      "point Mark=offset(from:base,dx:2,dy:4)",
      'text Caption=label(text:"label",anchor:base+(1,2),size:3)',
      "export { Mark }","}","export module Part(base:point) {",
      "instance Inner=Nested(base:base)","point Mark=from(source:Inner.Mark)","export { Mark }","}"].join("\n");
    const source=["nui 1",'import "./lib.nui" as lib',
      "point A=coordinate(x:0,y:0)","point B=coordinate(x:80,y:20)",
      "instance Work=lib::Part(base:A)","instance Other=lib::Part(base:B)",
      "point Read=offset(from:Work.Mark,dx:1,dy:1)"].join("\n");
    const from=source.indexOf("base:A")+5;
    await setupNative(source,from,"A",async({currentCompleted,rust})=>{
      const compiled=await currentCompleted(source);
      const {prepareRustEvaluation}=await import("../../src/geometry/rustEvaluationRunner");
      const {staticRuntimePublicationCensus,verifyStaticRuntimePublicationCensus}=await import("../../src/geometry/runtimePublicationCensus");
      const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
      const native=evaluationPayloadToResult(await rust.evaluateInput(prepared.input));
      expect(native.errors).toEqual([]);
      const census=staticRuntimePublicationCensus(compiled,prepared);
      if(census.status!=="static-census")throw Error("Expected static saved Module census: "+census.status);
      expect(verifyStaticRuntimePublicationCensus(census.census,native)).toEqual({status:"static-census-matches"});
      expect(census.census.instances.size).toBe(4);
      const inline=[...census.census.values].filter(([,row])=>row.occurrence.sourceStatementId.includes("inline-point-offset"));
      expect(inline).toHaveLength(2);
      expect(inline[0]![1].occurrence.instancePath).not.toEqual(inline[1]![1].occurrence.instancePath);
      const instanceRows=new Map(native.instanceBaseGeometry),first=[...instanceRows.keys()][0]!;
      instanceRows.delete(first);
      expect(verifyStaticRuntimePublicationCensus(census.census,{...native,instanceBaseGeometry:instanceRows}))
        .toEqual({status:"missing-publication",field:"instanceBaseGeometry",key:first});
    },undefined,undefined,lib);
  });
});

describe("#3013 compiler-owned change seeds across Module argument occurrences",()=>{
  it("includes changed nested inline values but never unrelated sibling calls or caller inputs",async()=>{
    const libraryText=["nui 1","module Nested(base:point) {",
      "point Mark=offset(from:base,dx:2,dy:4)",
      'text Caption=label(text:"label",anchor:base+(1,2),size:3)',
      "point Fixed=coordinate(x:9,y:7)","export { Mark }","}",
      "export module Shape(base:point) {","instance Inner=Nested(base:base)","point Mark=from(source:Inner.Mark)",
      "export { Mark }","}"].join("\n");
    const source=["nui 1",'import "./lib.nui" as lib',
      "point A=coordinate(x:0,y:0)","point B=coordinate(x:20,y:10)","point C=coordinate(x:80,y:30)",
      "instance Work=lib::Shape(base:A)","instance Other=lib::Shape(base:C)",
      "point Read=offset(from:Work.Mark,dx:1,dy:1)","point Preserve=offset(from:Other.Mark,dx:1,dy:1)"].join("\n");
    await setupNative(source,source.indexOf("base:A")+5,"A",async({doc,currentCompleted})=>{
      const {proveModuleTopologyImpact,typedDependencyEndpointId,geometryValueOccurrenceKey}=await import("@nuinuicad/nui-language");
      const before=await currentCompleted(source),a=before.typedDependencyGraph!;
      const snapshots=before.moduleMaterialization!.instanceBaseGeometrySnapshots;
      const work=snapshots.find(row=>before.document.elements.find(element=>element.id===row.instanceId)?.name==="Work")!;
      const other=snapshots.find(row=>before.document.elements.find(element=>element.id===row.instanceId)?.name==="Other")!;
      const change=async(text:string)=>{doc.setSourceText(text);doc.version++;emitDocumentChange(doc);return currentCompleted(text);};
      const after=await change(source.replace("base:A","base:B"));
      const result=proveModuleTopologyImpact(a,after.typedDependencyGraph!,[work.instanceId]);
      if(result.status!=="module-topology-impact")throw Error(JSON.stringify(result));
      expect(work.instancePath?.length).toBeGreaterThan(0);
      const inline=before.geometryValueProgram!.filter(row=>row.occurrence.sourceStatementId.includes("inline-point-offset"));
      expect(inline).toHaveLength(2);
      for(const entry of inline){
        const key=geometryValueOccurrenceKey(entry.occurrence),belongs=entry.occurrence.instancePath[0]===work.instancePath![0];
        expect(result.changedSources.has("geometry-value:"+key)).toBe(belongs);
        expect(result.before.values.has(key)).toBe(belongs);expect(result.after.values.has(key)).toBe(belongs);
      }
      for(const name of ["A","B","C","Preserve","Fixed"]){
        for(const element of before.document.elements.filter(row=>row.name===name)){
          expect(result.before.elements.has(element.id)).toBe(false);
        }
      }
      const read=before.document.elements.find(element=>element.name==="Read")!;
      expect(result.after.elements.has(read.id)).toBe(true);
      const proofMembers=a.moduleOccurrenceOwnedEndpoints!.get(work.instanceId)!;
      expect(proofMembers.some(endpoint=>endpoint.kind==="geometry-value"&&result.changedSources.has(typedDependencyEndpointId(endpoint)))).toBe(true);
      expect(proveModuleTopologyImpact(a,after.typedDependencyGraph!,[other.instanceId]).status).toBe("unexpected-dependency-change");
      const unrelated=await change(source.replace("base:A","base:B").replace("base:C","base:B"));
      expect(proveModuleTopologyImpact(a,unrelated.typedDependencyGraph!,[work.instanceId]).status).toBe("unexpected-dependency-change");
    },undefined,undefined,libraryText);
  });
});

it.each(["valid","branch","corrupt-retained","replay-opening"] as const)("#3022 registered Module argument uses current native candidates, including branch changes %s",async(mode)=>{
  const lib=["nui 1","export module Nested(base:point) {",
    "point Mark=offset(from:base,dx:2,dy:4)", 'text Caption=label(text:"x=${base#x}",anchor:(1,2),size:3)',
    'text Inline=label(text:"inline",anchor:base+(1,2),size:3)',
    "point Fixed=coordinate(x:9,y:7)","const closedFlag:boolean=base#x>10","line Poly=polyline(points:[(2,0),(3,1),(4,0)],closed:closedFlag)","if (base#x >= 0) {","point Conditional=offset(from:base,dx:3,dy:1)","}","export { Mark }","}",
    "export module Shape(base:point) {","instance Inner=Nested(base:base)","point Mark=from(source:Inner.Mark)","export {Mark}","}"].join("\n");
  const source=["nui 1",'import "./lib.nui" as lib',"point Old=coordinate(x:0,y:0)",`point New=coordinate(x:${mode==="branch"?-20:20},y:10)`,
    "point OtherBase=coordinate(x:80,y:30)","instance Work=lib::Shape(base:Old)","instance Other=lib::Shape(base:OtherBase)",
    "point Read=offset(from:Work.Mark,dx:1,dy:1)","point Keep=offset(from:Other.Mark,dx:1,dy:1)"].join("\n");
  const from=source.indexOf("base:Old")+5;
  await setupNative(source,from,"Old",async({doc,run,replies,runAndWaitForPickStart,emit,pickListenerCount,waitForPickRetirement,patches,undo,currentCompleted,rust})=>{
    const before=await currentCompleted(source);
    const process=mocks.actualNativeRustProcess!,actual=process.requestWithWireReceipt.bind(process);
    if(mode==="replay-opening"){
      const wire=vi.spyOn(process,"requestWithWireReceipt").mockImplementation(async(input,invocation)=>{
        const earlier=await actual(input,{});await actual(input,invocation);return earlier;
      });
      mocks.showErrorMessage.mockClear();
      try{await run();await vi.waitFor(()=>expect(mocks.showErrorMessage).toHaveBeenCalled(),{timeout:10000});
        expect(replies().filter(message=>message.type==="referencePickStartRequest").some(message=>message.graphSnapshot?.result.status==="started")).toBe(false);
        expect(patches).toEqual([]);expect(doc.getText()).toBe(source);
      }finally{wire.mockRestore();}
      return;
    }
    const idle=pickListenerCount(),request=await runAndWaitForPickStart(),pick=request.graphSnapshot?.result;
    if(pick?.status!=="started")throw Error("No graph Pick");
    const selected=pick.candidateReferences.find(ref=>sourceReferenceText(ref,true)==="New");expect(selected).toBeDefined();
    if(mode==="corrupt-retained")corruptCurrentPickReceipt(before);
    const wire=vi.spyOn(process,"requestWithWireReceipt");
    const retired=waitForPickRetirement(idle);await emit(pick);
    await emit({...pick,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
    expect(wire).not.toHaveBeenCalled();wire.mockRestore();
    const allowed=mode==="valid"||mode==="branch";
    expect(doc.getText()).toBe(allowed?source.replace("base:Old","base:New"):source);
    expect(patches).toHaveLength(allowed?1:0);
    if(mode==="branch"){
      const after=await currentCompleted(source.replace("base:Old","base:New"));
      const actual=evaluationPayloadToResult(await rust.evaluate(after.document.elements,buildEvaluationOptions({compiledDocument:after,evaluationLimitIndex:undefined})));
      expect(actual.errors).toEqual([]);
      expect([...actual.computedGeometry.values()].filter(row=>row.name==="Conditional")).toHaveLength(1);
      await undo();expect(doc.getText()).toBe(source);
    }
    if(mode==="valid"){
      const after=await currentCompleted(source.replace("base:Old","base:New"));
      const {proveModuleTopologyImpact}=await import("@nuinuicad/nui-language");
      const work=before.moduleMaterialization!.instanceBaseGeometrySnapshots.find(snapshot=>
        before.document.elements.find(row=>row.id===snapshot.instanceId)?.name==="Work")!;
      const owned=new Set(work.descendantIds);
      const impact=proveModuleTopologyImpact(before.typedDependencyGraph!,after.typedDependencyGraph!,[work.instanceId]);
      if(impact.status!=="module-topology-impact")throw Error(JSON.stringify(impact));
      for(const name of ["Caption","Poly","Conditional","Inline"]){
        const rows=before.document.elements.filter(row=>row.name===name);
        expect(rows).toHaveLength(2);
        expect(rows.map(row=>impact.before.elements.has(row.id))).toEqual(rows.map(row=>owned.has(row.id)));
      }
      const actual=evaluationPayloadToResult(await rust.evaluate(after.document.elements,buildEvaluationOptions({compiledDocument:after,evaluationLimitIndex:undefined})));
      expect(actual.errors).toEqual([]);
      const caption=[...actual.computedGeometry.values()].find(row=>row.name==="Caption"&&owned.has(row.elementId));
      const poly=[...actual.computedGeometry.values()].find(row=>row.name==="Poly"&&owned.has(row.elementId));
      expect(caption).toMatchObject({kind:"text",text:"x=20"});
      expect(poly).toMatchObject({kind:"polyline",closed:true});
      await undo();expect(doc.getText()).toBe(source);
    }
  },undefined,undefined,lib,undefined,{nativeTransition:true});
},60000);

const generatedNumericFixtureFields=["angleDeg","scale"] as const;
const nativeGeneratedNumericCases=generatedNumericFixtureFields.flatMap(field=>[false,true].flatMap(saved=>["root","module"].map(scope=>({field,saved,scope}))));
it("#3012 native generated numeric coverage tracks the declaration registry",async()=>{
  const {generatedNumericReferenceFieldsFor,generatedDeclarationKinds}=await import("@nuinuicad/nui-language");
  const fields=generatedDeclarationKinds.flatMap(kind=>generatedNumericReferenceFieldsFor(kind).map(field=>kind+"."+field));
  expect(generatedNumericFixtureFields.map(field=>"transformCopy."+field).sort()).toEqual(fields.sort());
  for(const field of generatedNumericFixtureFields)expect(nativeGeneratedNumericCases.filter(row=>row.field===field)).toHaveLength(4);
});
it.each(nativeGeneratedNumericCases)(
  "#3012 native generated numeric property $field saved=$saved $scope",async({field,saved,scope})=>{
    const body=["point A=coordinate(x:2,y:0)","point B=coordinate(x:3,y:0)","point D=coordinate(x:0,y:8)",
      "line Rail=segment(start:A,end:D)",`transformCopy Copied(startPoint:A,endPoint:D,${field}:A#x,parts:[Part:Rail,Tip:B])`,
      "point Reader=from(source:Copied.Part#end)","point Keep=coordinate(x:17,y:50)"];
    const source=["nui 1",...(saved?['import "./lib.nui" as lib',"instance Saved=lib::Mark()"]:[]),
      ...(scope==="root"?body:["module Inner(dx:number) {",...body,"export { Reader }","}","module Outer() {",
        "instance Left=Inner(dx:0)","namespace G {","instance Right=Inner(dx:40)","}","export { Reader: Left.Reader }","}",
        "example {","instance Demo=Outer()","instance Other=Outer()","}","instance Formal=Outer()"])].join("\n");
    const old="A#x",from=source.indexOf(old);
    await setupNative(source,from,old,async({doc,editor,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo,redo})=>{
      const compiled=await currentCompleted(source),lang=await import("@nuinuicad/nui-language");
      const target=lang.queryDslReferencePickTarget({source:{normalizedSource:source,sourceRevision:compiled.spans.sourceMap.sourceRevision},position:from,semantic:{compiled,sourceRevision:compiled.spans.sourceMap.sourceRevision}});
      expect(target&&lang.occupiedConstructionPickSource(compiled,target)).toMatchObject({slotKind:"numericGenerated",label:field});
      const idle=pickListenerCount(),request=await runAndWaitForPickStart();
      const result=request.graphSnapshot!.result,chosen=result.numericCandidates?.find(row=>row.reference.base==="B"&&row.properties.includes("x"));
      expect(chosen).toBeDefined();const retired=waitForPickRetirement(idle);await emit(result);
      const wire=vi.spyOn(mocks.actualNativeRustProcess!,"requestWithWireReceipt");
      try{await emit({...result,status:"confirmed",resultKind:"numericProperty",reference:chosen!.reference,property:"x"});await retired;expect(wire).toHaveBeenCalledTimes(0);}finally{wire.mockRestore();}
      const filled=source.slice(0,from)+"B#x"+source.slice(from+old.length);
      expect(doc.getText()).toBe(filled);expect(patches).toEqual([{from,to:from+old.length,text:"B#x"}]);
      expect(editor.edit).toHaveBeenCalledTimes(1);
      const evalDoc=async(c:LastGoodDslDocument)=>evaluationPayloadToResult(await rust.evaluate(c.document.elements,buildEvaluationOptions({compiledDocument:c,evaluationLimitIndex:undefined})));
      const before=await evalDoc(compiled),after=await evalDoc(await currentCompleted(filled));expect(after.errors).toEqual([]);
      const readers=[...before.computedGeometry.values()].filter(row=>row.name==="Reader");expect(readers).toHaveLength(scope==="root"?1:6);
      for(const row of readers)expect(after.computedGeometry.get(row.elementId)).not.toEqual(row);
      for(const row of [...before.computedGeometry.values()].filter(row=>row.name==="Keep"))expect(after.computedGeometry.get(row.elementId)).toEqual(row);
      await undo();expect(doc.getText()).toBe(source);await redo();expect(doc.getText()).toBe(filled);
    },undefined,undefined,undefined,undefined,{nativeTransition:true});
  },60000);

it.each(["root","module"].flatMap(scope=>[false,true].map(saved=>({scope,saved}))))(
  "#3012 native composite scalar measurement $scope saved=$saved",async({scope,saved})=>{
    const body=["point A=coordinate(x:0,y:0)","point B=coordinate(x:3,y:4)","point C=coordinate(x:6,y:8)",
      "const N:number=distance(A,B)+1","point Reader=coordinate(x:N,y:20)","point Keep=coordinate(x:17,y:50)"];
    const source=["nui 1",...(saved?['import "./lib.nui" as lib',"instance Saved=lib::Mark()"]:[]),
      ...(scope==="root"?body:["module Inner() {",...body,"export { Reader }","}","example {","instance One=Inner()","instance Two=Inner()","}","instance Formal=Inner()"])].join("\n");
    const from=source.indexOf("distance(A,B)")+"distance(A,".length;
    await setupNative(source,from,"B",async({doc,editor,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo,redo})=>{
      const compiled=await currentCompleted(source),lang=await import("@nuinuicad/nui-language");
      const target=lang.queryDslReferencePickTarget({source:{normalizedSource:source,sourceRevision:compiled.spans.sourceMap.sourceRevision},position:from,semantic:{compiled,sourceRevision:compiled.spans.sourceMap.sourceRevision}});
      expect(target&&lang.occupiedConstructionPickSource(compiled,target)).toMatchObject({slotKind:"numericBinding",operandIdentity:{callOrdinal:0,operandOrdinal:1}});
      const idle=pickListenerCount(),request=await runAndWaitForPickStart();
      const result=request.graphSnapshot!.result,chosen=result.candidateReferences.find(row=>row.base==="C");expect(chosen).toBeDefined();
      const retired=waitForPickRetirement(idle);await emit(result);
      const wire=vi.spyOn(mocks.actualNativeRustProcess!,"requestWithWireReceipt");
      try{await emit({...result,status:"confirmed",resultKind:"geometry",references:[chosen!]});await retired;expect(wire).toHaveBeenCalledTimes(0);}finally{wire.mockRestore();}
      const filled=source.slice(0,from)+"C"+source.slice(from+1);expect(doc.getText()).toBe(filled);
      expect(patches).toEqual([{from,to:from+1,text:"C"}]);expect(editor.edit).toHaveBeenCalledTimes(1);
      const c=await currentCompleted(filled),ev=evaluationPayloadToResult(await rust.evaluate(c.document.elements,buildEvaluationOptions({compiledDocument:c,evaluationLimitIndex:undefined})));
      expect(ev.errors).toEqual([]);const rows=[...ev.computedGeometry.values()].filter(row=>row.name==="Reader");expect(rows).toHaveLength(scope==="root"?1:3);
      for(const row of rows)expect(row).toMatchObject({kind:"point",x:11,y:20});
      await undo();expect(doc.getText()).toBe(source);await redo();expect(doc.getText()).toBe(filled);
    },undefined,undefined,undefined,undefined,{nativeTransition:true});
  },60000);

it.each(["unused","direct","scalar","property","measurement","text","pure","pure-alias","layout","forward","nested","view","external","external-forward","external-scalar","forged","stale"] as const)("#3012 native explicit Module export RHS %s",async(mode)=>{
  const source=["nui 1",...(mode.startsWith("external")?['import "./lib.nui" as lib']:[]),
    "module Shape(x:number) {","point Old=coordinate(x:x,y:0)","point NewPoint=coordinate(x:x+20,y:10)",
    "point Fixed=coordinate(x:x+50,y:7)","export { Public: Old, Keep:Fixed }","}",
    ...(mode==="forward"?["module Outer(x:number) {","instance Inner=Shape(x:x)","export { Public: Inner.Public, Keep:Inner.Keep }","}"]:[]),
    ...(mode==="nested"?["module Consumer(base:point) {","point Read=offset(from:base,dx:1,dy:2)","export { Read }","}"]:[]),
    ...(mode==="view"?["module Consumer(base:instance Shape) {","point Read=offset(from:base.Public,dx:1,dy:2)","const VX:number=base.Public#x","point ReadScalar=coordinate(x:VX,y:5)","export { Read }","}"]:[]),
    ...(mode==="text"?["module Consumer(base:point) {",'text Read=label(text:"x=${base#x}",anchor:(2,3),size:3)',"}"]:[]),
    ...(mode==="layout"?[]:["example {"]),"instance A="+(mode==="forward"?"Outer":"Shape")+"(x:0)","instance B="+(mode==="forward"?"Outer":"Shape")+"(x:80)",
    ...(mode==="direct"||mode==="forward"?["line Read=segment(start:A.Public,end:A.Keep)","point Other=offset(from:B.Public,dx:1,dy:2)"]:[]),
    ...(mode==="scalar"?["const X: number=A.Public#x","point Read=coordinate(x:X,y:7)"]:[]),
    ...(mode==="pure"?["const P:point=from(source:A.Public)","point Read=offset(from:P,dx:1,dy:2)"]:[]),
    ...(mode==="pure-alias"?["const P:point=A.Public","point Read=offset(from:P,dx:1,dy:2)"]:[]),
    ...(mode==="property"?["point Read=coordinate(x:A.Public#x,y:A.Keep#x)"]:[]),
    ...(mode==="measurement"?["point Read=coordinate(x:distance(A.Public,A.Keep),y:7)"]:[]),
    ...(mode==="text"?["instance C=Consumer(base:A.Public)","instance D=Consumer(base:B.Keep)"]:[]),
    ...(mode==="nested"?["instance C=Consumer(base:A.Public)","instance D=Consumer(base:B.Keep)"]:[]),
    ...(mode==="view"?["instance C=Consumer(base:A)","instance D=Consumer(base:B)"]:[]),
    ...(mode==="external"||mode==="external-forward"?["instance C=lib::Consumer(base:A.Public)","instance D=lib::Consumer(base:B.Keep)"]:[]),
    ...(mode==="external-forward"?["point Read=offset(from:C.Public,dx:1,dy:2)","point Other=offset(from:D.Public,dx:1,dy:2)"]:[]),
    ...(mode==="external-scalar"?["instance C=lib::Consumer(base:A.Public#x)","instance D=lib::Consumer(base:B.Keep#x)"]:[]),
    "point Unrelated=coordinate(x:4,y:7)",...(mode==="layout"?["layout L {","place A(origin:A.Public,at:(10,20))","place B(origin:B.Keep,at:(80,90))","}"]:["}"])].join("\n");
  const from=source.indexOf("Public: Old")+"Public: ".length;
  await setupNative(source,from,"Old",async({doc,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo,redo})=>{
    const before=await currentCompleted(source);
    const idle=pickListenerCount();const request=await runAndWaitForPickStart();
    const pick=request.graphSnapshot?.result;
    if(pick?.status!=="started")throw Error("No graph Pick");
    const selected=pick.candidateReferences.find(ref=>sourceReferenceText(ref,true)==="NewPoint");
    expect(selected).toBeDefined();
    if(mode==="forged")corruptCurrentPickReceipt(before);
    const retired=waitForPickRetirement(idle);
    await emit(pick);
    if(mode==="stale"){doc.setSourceText(source+"\n// newer");doc.version++;emitDocumentChange(doc);}
    await emit({...pick,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
    if(mode==="forged"||mode==="stale"){
      expect(patches).toEqual([]);
      expect(doc.getText()).toBe(mode==="stale"?source+"\n// newer":source);
      return;
    }
    const final=source.replace("Public: Old","Public: NewPoint");
    expect(doc.getText()).toBe(final);
    expect(patches).toEqual([{from,to:from+3,text:"NewPoint"}]);
    const after=await currentCompleted(final);
    const evalFor=async(compiled:typeof before)=>evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
    const a=await evalFor(before),b=await evalFor(after);expect(b.errors).toEqual([]);
    for(const row of a.computedGeometry.values())if(["Old","NewPoint","Fixed","Unrelated"].includes(row.name))expect(b.computedGeometry.get(row.elementId)).toEqual(row);
    const readers=[...b.computedGeometry.values()].filter(row=>["Read","Other"].includes(row.name));
    if(mode==="direct"||mode==="forward"||mode==="scalar"||mode==="property"||mode==="measurement"||mode==="text"||mode==="pure"||mode==="pure-alias")expect(readers.some(row=>JSON.stringify(row)!==JSON.stringify(a.computedGeometry.get(row.elementId)))).toBe(true);
    if(mode==="nested"||mode.startsWith("external"))expect(readers.filter(row=>JSON.stringify(row)!==JSON.stringify(a.computedGeometry.get(row.elementId)))).toHaveLength(1);
    if(mode==="layout"){
      const oldPlacements=before.document.layouts[0]!.placements,newPlacements=after.document.layouts[0]!.placements;
      expect(oldPlacements[0]!.origin).not.toEqual(newPlacements[0]!.origin);
      expect(oldPlacements[1]).toEqual(newPlacements[1]);
    }
    if(mode==="view")expect(readers.filter(row=>JSON.stringify(row)!==JSON.stringify(a.computedGeometry.get(row.elementId)))).toHaveLength(2);
    if(mode==="direct"){
      const {queryDslReferencePickTarget}=await import("@nuinuicad/nui-language");
      const {moduleExportPickTransitionSeeds}=await import("../../src/vscode/referencePickModuleExportReceipt");
      const target=(compiled:typeof before)=>queryDslReferencePickTarget({source:compiled.moduleRuntimeContext!.graph.rootSource,position:from,
        semantic:{compiled,sourceRevision:compiled.spans.sourceMap.sourceRevision}})!;
      expect(moduleExportPickTransitionSeeds(before,after,target(before),target(after))).not.toBeNull();
      const reader=after.document.elements.find(row=>row.name==="Read")!;
      if(reader.type!=="line")throw Error("Direct-reader fixture lost segment");
      // The selected alias changes only start. A different leaf on that
      // exact receiver must not be licensed by the owner's seed.
      const forged={...after,document:{...after.document,elements:after.document.elements.map(row=>
        row.id===reader.id?{...reader,endPoint:reader.startPoint}:row)}};
      expect(moduleExportPickTransitionSeeds(before,forged,target(before),target(forged))).toBeNull();
    }
    await undo();expect(doc.getText()).toBe(source);
    await redo();expect(doc.getText()).toBe(final);
  },undefined,undefined,mode==="external-forward"?"nui 1\nmodule Inner(base:point) {\npoint Internal=offset(from:base,dx:1,dy:2)\nexport { Internal }\n}\nexport module Consumer(base:point) {\ninstance Child=Inner(base:base)\nexport { Public:Child.Internal }\n}":
      mode==="external-scalar"?"nui 1\nexport module Consumer(base:number) {\npoint Read=coordinate(x:base,y:2)\nexport {Read}\n}":
      mode==="external"?"nui 1\nexport module Consumer(base:point) {\npoint Read=offset(from:base,dx:1,dy:2)\nexport {Read}\n}":undefined,undefined,{nativeTransition:true});
},60000);

it("#3012 native Module export RHS retargets an existing move recipe",async()=>{
  const source=["nui 1","module Shape(x:number) {","point P=coordinate(x:x,y:0)","point Q=coordinate(x:x+20,y:10)",
    "point R=coordinate(x:x+50,y:7)","line Old=segment(start:P,end:Q)","line NewLine=segment(start:Q,end:R)",
    "export { Public: Old, Keep:P }","}","example {","instance A=Shape(x:0)","instance B=Shape(x:80)",
    "move A.Public(from:A.Keep,to:B.Keep)","point Read=offset(from:A.Public#start,dx:1,dy:2)","}"].join("\n");
  const from=source.indexOf("Public: Old")+"Public: ".length;
  await setupNative(source,from,"Old",async({doc,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo,redo})=>{
    const before=await currentCompleted(source);
    const idle=pickListenerCount(),request=await runAndWaitForPickStart(),pick=request.graphSnapshot?.result;
    if(pick?.status!=="started")throw Error("Missing recipe export Pick");
    const selected=pick.candidateReferences.find(ref=>sourceReferenceText(ref,true)==="NewLine");expect(selected).toBeDefined();
    const retired=waitForPickRetirement(idle);await emit(pick);
    await emit({...pick,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
    const final=source.replace("Public: Old","Public: NewLine");expect(doc.getText()).toBe(final);
    expect(patches).toEqual([{from,to:from+3,text:"NewLine"}]);
    const after=await currentCompleted(final);
    const evaluate=async(compiled:typeof before)=>evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
    const old=await evaluate(before),next=await evaluate(after);expect(next.errors).toEqual([]);
    for(const [id,row] of old.preMutationGeometry??[])if(row.name!=="Read")expect(next.preMutationGeometry?.get(id)).toEqual(row);
    const beforeRecipe=before.runtimeTransformationRecipes?.[0]??before.transformationRecipes![0]!;
    const afterRecipe=after.runtimeTransformationRecipes?.[0]??after.transformationRecipes![0]!;
    expect(beforeRecipe.targets[0]!.ownerId).not.toBe(afterRecipe.targets[0]!.ownerId);
    expect(old.computedGeometry.get(beforeRecipe.targets[0]!.ownerId)).not.toEqual(next.computedGeometry.get(beforeRecipe.targets[0]!.ownerId));
    expect(old.computedGeometry.get(afterRecipe.targets[0]!.ownerId)).not.toEqual(next.computedGeometry.get(afterRecipe.targets[0]!.ownerId));
    expect([...next.computedGeometry.values()].find(row=>row.name==="Read")).toMatchObject({x:101,y:12});
    await undo();expect(doc.getText()).toBe(source);await redo();expect(doc.getText()).toBe(final);
  },undefined,undefined,undefined,undefined,{nativeTransition:true});
},60000);

it("#2651 registered native generated export RHS preserves other members",async()=>{
  const source=[
    "nui 1",'import "./lib.nui" as lib',"module Ear(x: number) {","namespace ear {",
    "curve outline=bezier(start:(0,0),end:(8,0),startAngle:0,startLength:2,endAngle:0,endLength:2)",
    "transformCopy moved(startPoint:(0,0),endPoint:(x,5),parts:[base_line:outline,other:outline,used:outline])",
    "}","export { base:ear::moved.base_line, untouched:ear::outline, extra:ear::moved.used }","}",
    "example {","instance first=Ear(x:10)","instance second=Ear(x:40)","instance Imported=lib::Mark()","}"
  ].join("\n");
  const old="ear::moved.base_line",replacement="ear::moved.other",from=source.indexOf(old);
  await setupNative(source,from,old,async({doc,runAndWaitForPickStart,emit,pickListenerCount,waitForPickRetirement,patches,currentCompleted,rust,undo,redo})=>{
    const before=await currentCompleted(source);
    const idle=pickListenerCount(),request=await runAndWaitForPickStart(),pick=request.graphSnapshot?.result;
    if(pick?.status!=="started")throw Error("No native export Pick");
    const selected=pick.candidateReferences.find(ref=>sourceReferenceText(ref,true)==="ear::moved::other"||sourceReferenceText(ref,true)===replacement);
    expect(selected).toBeDefined();
    for(const forbidden of ["ear::outline","ear::moved::used","ear::moved.used"])expect(pick.candidateReferences.some(ref=>sourceReferenceText(ref,true)===forbidden)).toBe(false);
    const retired=waitForPickRetirement(idle);await emit(pick);
    await emit({...pick,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
    const final=source.replace(old,replacement);
    expect(doc.getText()).toBe(final);
    expect(patches).toEqual([{from,to:from+old.length,text:replacement}]);
    const after=await currentCompleted(final);
    const evalFor=async(compiled:typeof before)=>evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
    const a=await evalFor(before),b=await evalFor(after);
    expect(b.errors).toEqual([]);
    expect(a.computedGeometry).toEqual(b.computedGeometry);
    await undo();expect(doc.getText()).toBe(source);
    await redo();expect(doc.getText()).toBe(final);
  },undefined,undefined,undefined,undefined,{nativeTransition:true});
},60000);

it.each(["root","imported","nested","nested-imported","literal","forged"] as const)("#3012 native Module scalar argument property Pick %s",async(mode)=>{
  const external=mode==="imported"||mode==="nested-imported",nested=mode==="nested"||mode==="nested-imported";
  const part=["module Part(X:number,Y:number) {","point Read=coordinate(x:X,y:Y)","export {Read}","}"];
  const initial=mode==="literal"?"4":"A#x";
  const body=["point A=coordinate(x:2,y:3)","point B=coordinate(x:20,y:30)",
    "instance I="+(external?"lib::Part":"Part")+"(X:"+initial+"+A#x,Y:A#y)",
    "instance Other="+(external?"lib::Part":"Part")+"(X:A#x,Y:B#y)"];
  const source=["nui 1",...(external?['import "./lib.nui" as lib']:part),
    ...(nested?["module Outer(dx:number) {",...body.map(line=>line.startsWith("point ")?line.replace("x:","x:dx+"):line),"}",
      "example {","instance First=Outer(dx:0)","instance Second=Outer(dx:80)","}"]:body)].join("\n");
  const from=source.indexOf("X:"+initial+"+")+2;
  await setupNative(source,from,initial,async({doc,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo,redo})=>{
    const before=await currentCompleted(source);
    const {queryDslReferencePickTarget,completedModuleScalarArgumentPickSource}=await import("@nuinuicad/nui-language");
    const target=queryDslReferencePickTarget({source:before.moduleRuntimeContext!.graph.rootSource,position:from,
      semantic:{compiled:before,sourceRevision:before.spans.sourceMap.sourceRevision}})!;
    expect(target.role).toBe("numericPropertyBase");
    const owner=completedModuleScalarArgumentPickSource(before,target);
    expect(owner?.bindings).toHaveLength(nested?2:1);
    const idle=pickListenerCount(),request=await runAndWaitForPickStart(),pick=request.graphSnapshot?.result;
    if(pick?.status!=="started")throw Error("Missing native scalar argument Pick");
    const candidate=pick.numericCandidates?.find(row=>sourceReferenceText(row.reference,true)==="B"&&row.properties.includes("x"));
    expect(candidate).toBeDefined();
    if(mode==="forged")corruptCurrentPickReceipt(before);
    const retired=waitForPickRetirement(idle);await emit(pick);
    await emit({...pick,status:"confirmed",resultKind:"numericProperty",reference:candidate!.reference,property:"x"});await retired;
    if(mode==="forged"){
      expect(patches).toEqual([]);expect(doc.getText()).toBe(source);return;
    }
    const final=source.slice(0,from)+"B#x"+source.slice(from+initial.length);
    expect(doc.getText()).toBe(final);expect(patches).toEqual([{from,to:from+initial.length,text:"B#x"}]);
    const after=await currentCompleted(final);
    const evaluate=async(compiled:typeof before)=>evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
    const old=await evaluate(before),next=await evaluate(after);expect(next.errors).toEqual([]);
    const changed=[...old.computedGeometry.values()].filter(row=>JSON.stringify(row)!==JSON.stringify(next.computedGeometry.get(row.elementId)));
    expect(changed.map(row=>row.name)).toEqual(Array(nested?2:1).fill("Read"));
    if(mode==="root"){
      const {moduleScalarArgumentPickTransitionSeeds}=await import("../../src/vscode/referencePickModuleScalarReceipt");
      const targetFor=(doc:typeof before)=>queryDslReferencePickTarget({source:doc.moduleRuntimeContext!.graph.rootSource,position:from,
        semantic:{compiled:doc,sourceRevision:doc.spans.sourceMap.sourceRevision}})!;
      expect(moduleScalarArgumentPickTransitionSeeds(before,after,targetFor(before),targetFor(after))).not.toBeNull();
      const bindingId=owner!.siblingBindings[0]!,graph=after.bindingVersions!,versionId=graph.versionIdsByBindingId.get(bindingId)![0]!;
      const version=graph.versionsById.get(versionId)!;
      if(version.initializer?.kind!=="geometryProperty"||version.initializer.property!=="y")throw Error("Missing retained sibling property");
      const versionsById=new Map(graph.versionsById);
      versionsById.set(versionId,{...version,initializer:{...version.initializer,property:"x"}});
      const forged={...after,bindingVersions:{...graph,versionsById}};
      // The dependency target owner is unchanged. Only exact untouched
      // typed leaf retention detects this unintended sibling modification.
      expect(moduleScalarArgumentPickTransitionSeeds(before,forged,targetFor(before),targetFor(forged))).toBeNull();
    }

    await undo();expect(doc.getText()).toBe(source);await redo();expect(doc.getText()).toBe(final);
  },undefined,undefined,external?["nui 1",...part.map(row=>row.replace("module Part","export module Part"))].join("\n"):undefined,undefined,{nativeTransition:true});
},60000);

it.each(["group","apply","style","group-layout"] as const)("#3012 native explicit Module export Group reader %s",async(mode)=>{
  const source=["nui 1","layer Finish","style Ink {","color: #ff0000,","}","module Shape(x:number) {","point Old=coordinate(x:x,y:0)","point New=coordinate(x:x+20,y:10)","point Keep=coordinate(x:x+5,y:10)","export { Public:Old, Fixed:Keep }","}",
    "instance A=Shape(x:0)","group G=[A.Public]","group Composed=[G,A.Fixed]",...(mode==="apply"?["apply Composed(layer:Finish)"]:[]),
    ...(mode==="style"?["apply Composed(style:Ink)"]:[]),
    ...(mode==="group-layout"?["layout L {","place Composed(at:(10,20))","}"]:[])].join("\n");
  const from=source.indexOf("Public:Old")+"Public:".length;
  await setupNative(source,from,"Old",async({doc,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo,redo})=>{
    const before=await currentCompleted(source);
    const idle=pickListenerCount(),request=await runAndWaitForPickStart(),pick=request.graphSnapshot?.result;
    if(pick?.status!=="started")throw Error("Missing group export Pick");
    const selected=pick.candidateReferences.find(ref=>sourceReferenceText(ref,true)==="New");expect(selected).toBeDefined();
    const retired=waitForPickRetirement(idle);await emit(pick);await emit({...pick,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
    const final=source.replace("Public:Old","Public:New");
    expect(patches).toEqual([{from,to:from+3,text:"New"}]);expect(doc.getText()).toBe(final);
    const after=await currentCompleted(final);
    const evaluate=async(compiled:typeof before)=>evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
    const old=await evaluate(before),next=await evaluate(after);expect(next.errors).toEqual([]);expect(next.computedGeometry).toEqual(old.computedGeometry);
    if(mode==="apply"){
      expect(before.document.elements.find(row=>row.name==="Old")?.effectiveApplyLayer?.layerName).toBe("Finish");
      expect(after.document.elements.find(row=>row.name==="New")?.effectiveApplyLayer?.layerName).toBe("Finish");
      expect(after.document.elements.find(row=>row.name==="Old")?.effectiveApplyLayer).toBeUndefined();
    }
    if(mode==="style"){
      expect(before.document.elements.find(row=>row.name==="Old")?.orderedStyleContributions).toBeDefined();
      expect(after.document.elements.find(row=>row.name==="New")?.orderedStyleContributions).toBeDefined();
      expect(after.document.elements.find(row=>row.name==="Old")?.orderedStyleContributions).toBeUndefined();
    }
    const {selectGeometrySetTemplates}=await import("@nuinuicad/nui-language");
    const members=(doc:typeof before)=>{
      const group=doc.sourceLexicalNamespace!.allDeclarations.find(row=>row.name==="Composed")!;
      const result=selectGeometrySetTemplates(doc,{documentId:doc.moduleRuntimeContext!.rootDocumentId,groupStatementId:group.statementId,instancePath:[]});
      if(result.status!=="ready")throw Error("Missing exact composed group");
      return result.members.map(row=>doc.document.elements.find(element=>element.id===row.templateElementId)?.name);
    };
    expect(members(before)).toEqual(["Old","Keep"]);expect(members(after)).toEqual(["New","Keep"]);
    if(mode==="style"){
      const oldId=before.document.elements.find(row=>row.name==="Old")!.id,newId=after.document.elements.find(row=>row.name==="New")!.id;
      expect(old.effectiveDrawingModifierStrokes?.has(oldId)).toBe(true);
      expect(next.effectiveDrawingModifierStrokes?.has(oldId)).toBe(false);
      expect(old.effectiveDrawingModifierStrokes?.has(newId)).toBe(false);
      expect(next.effectiveDrawingModifierStrokes?.get(newId)).toEqual(old.effectiveDrawingModifierStrokes?.get(oldId));
    }
    // Fixed member must remain selected and preserve all effective attributes.
    expect(after.document.elements.find(row=>row.name==="Keep")).toEqual(before.document.elements.find(row=>row.name==="Keep"));
    await undo();expect(doc.getText()).toBe(source);await redo();expect(doc.getText()).toBe(final);
  },undefined,undefined,undefined,undefined,{nativeTransition:true});
},60000);

it("#3012 native stage retarget rejoins previous checkpoint readers without changing earlier readers",async()=>{
  const raw=["nui 1","point A=coordinate(x:0,y:0)","point B=coordinate(x:10,y:0)","point C=coordinate(x:3,y:2)","point D=coordinate(x:7,y:4)",
    "line Rail=segment(start:A,end:B)","line Other=segment(start:(0,20),end:(10,20))",
    "move Rail(from:A,to:C)","const EarlyX:number=Rail#end#x","point Prior=from(source:Rail#end)",
    "move Rail(from:C,to:D)","const LateX:number=Rail#end#x","point After=from(source:Rail#end)",
    "point ReadEarly=coordinate(x:EarlyX,y:40)","point ReadLate=coordinate(x:LateX,y:50)"].join("\n");
  const from=raw.indexOf("move Rail(from:C")+"move ".length;
  await setupNative(raw,from,"Rail",async({doc,editor,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo,redo})=>{
    const compiled=await currentCompleted(raw);
    const evaluate=async(c:LastGoodDslDocument)=>evaluationPayloadToResult(await rust.evaluate(c.document.elements,buildEvaluationOptions({compiledDocument:c,evaluationLimitIndex:undefined})));
    const before=await evaluate(compiled);expect(before.errors).toEqual([]);
    const idle=pickListenerCount(),request=await runAndWaitForPickStart(),result=request.graphSnapshot!.result;
    const selected=result.candidateReferences.find(row=>row.base==="Other");expect(selected).toBeDefined();
    const retired=waitForPickRetirement(idle);await emit(result);
    const wire=vi.spyOn(mocks.actualNativeRustProcess!,"requestWithWireReceipt");
    try{await emit({...result,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;expect(wire).toHaveBeenCalledTimes(0);}finally{wire.mockRestore();}
    const expected=raw.slice(0,from)+"[Other]"+raw.slice(from+4);expect(doc.getText()).toBe(expected);
    expect(patches).toEqual([{from,to:from+4,text:"[Other]"}]);expect(editor.edit).toHaveBeenCalledTimes(1);
    const after=await evaluate(await currentCompleted(expected));expect(after.errors).toEqual([]);
    for(const row of [...before.computedGeometry.values()].filter(row=>["Prior","ReadEarly"].includes(row.name)))expect(after.computedGeometry.get(row.elementId)).toEqual(row);
    expect([...after.computedGeometry.values()].find(row=>row.name==="After")).toMatchObject({kind:"point",x:13,y:2});
    expect([...after.computedGeometry.values()].find(row=>row.name==="ReadLate")).toMatchObject({kind:"point",x:13,y:50});
    await undo();expect(doc.getText()).toBe(raw);await redo();expect(doc.getText()).toBe(expected);
  },undefined,undefined,undefined,undefined,{nativeTransition:true});
},60000);

it.each(["root","imported","nested","nested-imported","forged"] as const)("#3012 native Module scalar argument measurement Pick %s",async(mode)=>{
  const external=mode==="imported"||mode==="nested-imported",nested=mode==="nested"||mode==="nested-imported";
  const part=["module Part(X:number,Y:number) {","point Read=coordinate(x:X,y:Y)","export {Read}","}"];
  const body=["point A=coordinate(x:1,y:2)","point B=coordinate(x:10,y:14)","point Candidate=coordinate(x:20,y:24)",
    "instance I="+(external?"lib::Part":"Part")+"(X:distance(A,B)+distance(A,Candidate),Y:A#y)",
    "instance Other="+(external?"lib::Part":"Part")+"(X:distance(A,B),Y:B#y)"];
  const source=["nui 1",...(external?['import "./lib.nui" as lib']:part),
    ...(nested?["module Outer(dx:number) {",...body.map(line=>line.startsWith("point ")?line.replace("x:","x:dx+"):line),"}",
      "example {","instance First=Outer(dx:0)","instance Second=Outer(dx:80)","}"]:body)].join("\n");
  const from=source.indexOf("distance(A,B)")+"distance(".length;
  await setupNative(source,from,"A",async({doc,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo,redo})=>{
    const before=await currentCompleted(source);
    const {queryDslReferencePickTarget,completedModuleScalarArgumentPickSource}=await import("@nuinuicad/nui-language");
    const target=queryDslReferencePickTarget({source:before.moduleRuntimeContext!.graph.rootSource,position:from,
      semantic:{compiled:before,sourceRevision:before.spans.sourceMap.sourceRevision}})!;
    expect(target.role).toBe("geometry");
    const owner=completedModuleScalarArgumentPickSource(before,target);
    expect(owner?.measurement).toMatchObject({builtin:"distance",ordinal:0});
    expect(owner?.bindings).toHaveLength(nested?2:1);
    const idle=pickListenerCount(),request=await runAndWaitForPickStart(),pick=request.graphSnapshot?.result;
    if(pick?.status!=="started")throw Error("Missing native scalar measurement Pick");
    const candidate=pick.candidateReferences.find(ref=>sourceReferenceText(ref,true)==="Candidate");expect(candidate).toBeDefined();
    if(mode==="forged")corruptCurrentPickReceipt(before);
    const retired=waitForPickRetirement(idle);await emit(pick);
    await emit({...pick,status:"confirmed",resultKind:"geometry",references:[candidate!]});await retired;
    if(mode==="forged"){expect(patches).toEqual([]);expect(doc.getText()).toBe(source);return;}
    const final=source.slice(0,from)+"Candidate"+source.slice(from+1);
    expect(doc.getText()).toBe(final);expect(patches).toEqual([{from,to:from+1,text:"Candidate"}]);
    const after=await currentCompleted(final);
    const evaluate=async(compiled:typeof before)=>evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
    const old=await evaluate(before),next=await evaluate(after);expect(next.errors).toEqual([]);
    const changed=[...old.computedGeometry.values()].filter(row=>JSON.stringify(row)!==JSON.stringify(next.computedGeometry.get(row.elementId)));
    expect(changed.map(row=>row.name)).toEqual(Array(nested?2:1).fill("Read"));
    if(mode==="root"){
      // The sibling call still reads A and Candidate. Mutating its selected
      // target while preserving the overall set of dependency owners cannot
      // pass the exact typed call + ordinal witness.
      const {moduleScalarArgumentPickTransitionSeeds}=await import("../../src/vscode/referencePickModuleScalarReceipt");
      const targetFor=(doc:typeof before)=>queryDslReferencePickTarget({source:doc.moduleRuntimeContext!.graph.rootSource,position:from,
        semantic:{compiled:doc,sourceRevision:doc.spans.sourceMap.sourceRevision}})!;
      expect(moduleScalarArgumentPickTransitionSeeds(before,after,targetFor(before),targetFor(after))).not.toBeNull();
      const graph=after.bindingVersions!,bindingId=owner!.bindings[0]!.bindingId,versionId=graph.versionIdsByBindingId.get(bindingId)![0]!;
      const row=graph.versionsById.get(versionId)!,init=row.initializer;
      if(init?.kind!=="binary"||init.left.kind!=="call"||init.right.kind!=="call")throw Error("Measurement fixture lost call structure");
      const arg=init.left.args[0]!,other=init.right.args[0]!;
      if(arg.kind==="scalar"||other.kind==="scalar")throw Error("Measurement fixture lost typed geometry arg");
      const versionsById=new Map(graph.versionsById);
      versionsById.set(versionId,{...row,initializer:{...init,right:{...init.right,args:[arg,...init.right.args.slice(1)]}}});
      const forged={...after,bindingVersions:{...graph,versionsById}};
      expect(moduleScalarArgumentPickTransitionSeeds(before,forged,targetFor(before),targetFor(forged))).toBeNull();
    }

    await undo();expect(doc.getText()).toBe(source);await redo();expect(doc.getText()).toBe(final);
  },undefined,undefined,external?["nui 1",...part.map(row=>row.replace("module Part","export module Part"))].join("\n"):undefined,undefined,{nativeTransition:true});
},60000);

it.each(["named","endpoint"] as const)("#3012 native Module scalar argument measurement role %s",async(mode)=>{
  const named=mode==="named";
  const operand=named?"A":"Rail#end",replacement=named?"B":"OtherRail#end";
  const source=["nui 1","module Part(X:number) {","point Read=coordinate(x:X,y:7)","export {Read}","}",
    "point A=coordinate(x:0,y:0)","point B=coordinate(x:10,y:0)","point C=coordinate(x:20,y:0)",
    "line Rail=segment(start:A,end:C)","line OtherRail=segment(start:(0,0),end:(5,5))","line Diag=segment(start:(5,0),end:(10,5))",
    named?"instance I=Part(X:pathDistance(point2:C,path:Rail,point1:A))":"instance I=Part(X:lineAngle(Rail#end,Diag#start))"].join("\n");
  const from=named?source.indexOf("point1:A")+"point1:".length:source.indexOf("lineAngle(Rail#end")+"lineAngle(".length;
  await setupNative(source,from,operand,async({doc,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo,redo})=>{
    const before=await currentCompleted(source);
    const {queryDslReferencePickTarget,completedModuleScalarArgumentPickSource}=await import("@nuinuicad/nui-language");
    const target=queryDslReferencePickTarget({source:before.moduleRuntimeContext!.graph.rootSource,position:from,
      semantic:{compiled:before,sourceRevision:before.spans.sourceMap.sourceRevision}})!;
    expect(target.role).toBe(named?"geometry":"endpoint");
    const owner=completedModuleScalarArgumentPickSource(before,target);
    expect(owner?.measurement).toMatchObject({builtin:named?"pathDistance":"lineAngle",ordinal:named?1:0});
    const idle=pickListenerCount(),request=await runAndWaitForPickStart(),pick=request.graphSnapshot?.result;
    if(pick?.status!=="started")throw Error("Missing native scalar measurement role Pick");
    const selected=pick.candidateReferences.find(ref=>sourceReferenceText(ref,true)===replacement);expect(selected).toBeDefined();
    const retired=waitForPickRetirement(idle);await emit(pick);await emit({...pick,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
    const final=source.slice(0,from)+replacement+source.slice(from+operand.length);
    expect(patches).toEqual([{from,to:from+operand.length,text:replacement}]);expect(doc.getText()).toBe(final);
    const after=await currentCompleted(final);
    const evaluate=async(compiled:typeof before)=>evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
    const old=await evaluate(before),next=await evaluate(after);expect(next.errors).toEqual([]);
    const changed=[...old.computedGeometry.values()].filter(row=>JSON.stringify(row)!==JSON.stringify(next.computedGeometry.get(row.elementId)));
    expect(changed.map(row=>row.name)).toEqual(["Read"]);
    if(named)expect([...next.computedGeometry.values()].find(row=>row.name==="Read")).toMatchObject({x:10,y:7});
    await undo();expect(doc.getText()).toBe(source);await redo();expect(doc.getText()).toBe(final);
  },undefined,undefined,undefined,undefined,{nativeTransition:true});
},60000);

it.each(["coordinate","offset","const"].flatMap(kind=>["root","namespace","example","saved","module"].map(scope=>({kind,scope,forged:false}))).concat(
  ["coordinate","const"].map(kind=>({kind,scope:"root",forged:true}))))("#3012 native numeric vacancy $kind $scope forged=$forged", async({kind,scope,forged})=>{
 const line=kind==="coordinate"?"point Reader=coordinate(x:,y:3)":kind==="offset"?"point Reader=offset(from:A,dx:1,dy:)":"const N:number=";
 const body=["point A=coordinate(x:5,y:7)",line,...(kind==="const"?["point Use=coordinate(x:N,y:1)"]:[]),"point Keep=coordinate(x:99,y:99)"];
 const source=["nui 1",...(scope==="saved"?['import "./lib.nui" as lib']:[]),...(scope==="namespace"?["namespace Inner {",...body,"}"]:scope==="example"?["example {",...body,"}"]:
  scope==="module"?["module Part() {",...body,"}","example {","instance First=Part()","instance Second=Part()","}"]:body)].join("\n");
 const from=source.indexOf(line)+(kind==="coordinate"?line.indexOf("x:")+2:kind==="offset"?line.indexOf("dy:")+3:line.length);
 await setupNative(source,from,"",async({currentDraftAt,runAndWaitForPickStart,doc,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo,redo})=>{
   const draft=await currentDraftAt(from);
   expect(draft.compiled.unassignedReferenceDraft).toBeDefined();
   const idle=pickListenerCount(),request=await runAndWaitForPickStart();
   expect(request.graphSnapshot?.result.status).toBe("started");
   const pick=request.graphSnapshot!.result;
   if(pick.status!=="started")throw Error("Missing native vacancy graph");
   const chosen=pick.numericCandidates?.find(row=>sourceReferenceText(row.reference,true)==="A"&&row.properties.includes("x"));
   expect(chosen).toBeDefined();
   const retired=waitForPickRetirement(idle);
   await emit(pick);
   if(forged)corruptCurrentPickReceipt(draft.compiled.unassignedReferenceDraft!.compiled as LastGoodDslDocument);
   await emit({...pick,status:"confirmed",resultKind:"numericProperty",reference:chosen!.reference,property:"x"});
   await retired;
   if(forged){expect(patches).toEqual([]);expect(doc.getText()).toBe(source);return;}
   const final=source.slice(0,from)+"A#x"+source.slice(from);
   expect(patches).toEqual([{from,to:from,text:"A#x"}]);expect(doc.getText()).toBe(final);
   const completed=await currentCompleted(final);
   const actual=evaluationPayloadToResult(await rust.evaluate(completed.document.elements,buildEvaluationOptions({compiledDocument:completed,evaluationLimitIndex:undefined})));
   expect(actual.errors).toEqual([]);
   const receivers=[...actual.computedGeometry.values()].filter(row=>row.name===(kind==="const"?"Use":"Reader"));
   expect(receivers).toHaveLength(scope==="module"?2:1);
   expect(receivers.every(row=>row.kind==="point"&&(kind==="offset"?row.y===12:row.x===5))).toBe(true);
   await undo();expect(doc.getText()).toBe(source);await redo();expect(doc.getText()).toBe(final);
 },undefined,undefined,undefined,undefined,{nativeTransition:true});
},60000);

it.each(["root","example","module"].flatMap(scope=>["header","trailing"].map(caret=>({scope,caret}))))(
  "#3012 exact typed blank numeric whitespace $scope $caret",async({scope,caret})=>{
    const line="const N: number =   ";
    const body=["point A=coordinate(x:5,y:7)",line,"point Use=coordinate(x:N,y:1)"];
    const source=["nui 1",...(scope==="module"?["module Part() {",...body,"}","example {","instance First=Part()","instance Second=Part()","}"]:
      scope==="example"?["example {",...body,"}"]:body)].join("\n");
    const lineFrom=source.indexOf(line),from=lineFrom+line.indexOf("=")+1,position=caret==="header"?lineFrom:lineFrom+line.length;
    await setupNative(source,position,"",async({doc,currentDraftAt,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo,redo})=>{
      const draft=await currentDraftAt(from);
      expect(draft.compiled.unassignedReferenceDraft).toBeDefined();
      const idle=pickListenerCount(),request=await runAndWaitForPickStart(),result=request.graphSnapshot?.result;
      expect(request.targetProof?.range).toEqual({from,to:from});
      if(result?.status!=="started")throw Error("Missing exact typed vacancy");
      const chosen=result.numericCandidates?.find(row=>sourceReferenceText(row.reference,true)==="A"&&row.properties.includes("x"));expect(chosen).toBeDefined();
      const retired=waitForPickRetirement(idle);await emit(result);await emit({...result,status:"confirmed",resultKind:"numericProperty",reference:chosen!.reference,property:"x"});await retired;
      const final=source.slice(0,from)+"A#x"+source.slice(from);
      expect(patches).toEqual([{from,to:from,text:"A#x"}]);expect(doc.getText()).toBe(final);
      const completed=await currentCompleted(final),evaluation=evaluationPayloadToResult(await rust.evaluate(completed.document.elements,buildEvaluationOptions({compiledDocument:completed,evaluationLimitIndex:undefined})));
      expect(evaluation.errors).toEqual([]);
      const receivers=[...evaluation.computedGeometry.values()].filter(row=>row.name==="Use");
      expect(receivers).toHaveLength(scope==="module"?2:1);expect(receivers.every(row=>row.kind==="point"&&row.x===5)).toBe(true);
      await undo();expect(doc.getText()).toBe(source);await redo();expect(doc.getText()).toBe(final);
    },undefined,undefined,undefined,undefined,{nativeTransition:true});
  },60000);

it.each(["angleDeg","scale"].flatMap(field=>["root","saved","module"].map(scope=>({field,scope}))))("#3012 native generated numeric vacancy $field $scope",async({field,scope})=>{
 const call=`transformCopy Copied(startPoint:A,endPoint:B,${field}:,parts:[Part:Rail,Dot:A])`;
 const body=["point A=coordinate(x:5,y:7)","point B=coordinate(x:12,y:3)","line Rail=segment(start:A,end:B)",call,
   "point Reader=from(source:Copied.Part#end)","point Keep=coordinate(x:99,y:99)"];
 const source=["nui 1",...(scope==="saved"?['import "./lib.nui" as lib']:[]),...(scope==="module"?["module Part() {",...body,"}","example {","instance First=Part()","instance Second=Part()","}"]:body)].join("\n");
 const from=source.indexOf(field+":")+field.length+1;
 await setupNative(source,from,"",async({currentDraftAt,runAndWaitForPickStart,doc,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo,redo})=>{
   const d=await currentDraftAt(from);expect(d.compiled.graphUnassignedReferenceTargets?.size).toBe(1);
   const idle=pickListenerCount(),request=await runAndWaitForPickStart(),pick=request.graphSnapshot?.result;
   if(pick?.status!=="started")throw Error("Missing native numeric copy head vacancy");
   const chosen=pick.numericCandidates?.find(row=>sourceReferenceText(row.reference,true)==="A"&&row.properties.includes("x"));
   expect(chosen).toBeDefined();const retired=waitForPickRetirement(idle);
   await emit(pick);await emit({...pick,status:"confirmed",resultKind:"numericProperty",reference:chosen!.reference,property:"x"});await retired;
   const final=source.slice(0,from)+"A#x"+source.slice(from);
   expect(patches).toEqual([{from,to:from,text:"A#x"}]);expect(doc.getText()).toBe(final);
   const completed=await currentCompleted(final);
   const actual=evaluationPayloadToResult(await rust.evaluate(completed.document.elements,buildEvaluationOptions({compiledDocument:completed,evaluationLimitIndex:undefined})));
   expect(actual.errors).toEqual([]);
   expect([...actual.computedGeometry.values()].filter(row=>row.name==="Reader")).toHaveLength(scope==="module"?2:1);
   await undo();expect(doc.getText()).toBe(source);await redo();expect(doc.getText()).toBe(final);
 },undefined,undefined,undefined,undefined,{nativeTransition:true});
},60000);

it("#3012 native export RHS immutable alias scalar property",async()=>{
  const source=["nui 1","module Shape(x:number) {","point P=coordinate(x:x,y:0)",
    "point Q=coordinate(x:x+20,y:0)","point R=coordinate(x:x+50,y:0)",
    "line Old=segment(start:P,end:Q)","line New=segment(start:Q,end:R)","export { Public:Old, Keep:P }","}",
    "example {","instance A=Shape(x:0)","instance B=Shape(x:80)",
    "const L:path=from(source:A.Public)","const N:number=L#length","point Read=coordinate(x:N,y:2)",
    "const Other:path=from(source:B.Public)","point OtherRead=coordinate(x:Other#length,y:2)",
    "point Unrelated=coordinate(x:5,y:7)","}"].join("\n");
  const from=source.indexOf("Public:Old")+7;
  await setupNative(source,from,"Old",async({doc,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo,redo})=>{
    const before=await currentCompleted(source);
    const idle=pickListenerCount(),request=await runAndWaitForPickStart(),pick=request.graphSnapshot?.result;
    if(pick?.status!=="started")throw Error("No export Pick");
    const selected=pick.candidateReferences.find(ref=>sourceReferenceText(ref,true)==="New");expect(selected).toBeDefined();
    const retired=waitForPickRetirement(idle);await emit(pick);await emit({...pick,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
    const final=source.replace("Public:Old","Public:New");
    expect(patches).toEqual([{from,to:from+3,text:"New"}]);expect(doc.getText()).toBe(final);
    const after=await currentCompleted(final);
    const evaluate=async(compiled:typeof before)=>evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
    const a=await evaluate(before),b=await evaluate(after);expect(b.errors).toEqual([]);
    const changed=[...a.computedGeometry.values()].filter(row=>JSON.stringify(row)!==JSON.stringify(b.computedGeometry.get(row.elementId)));
    expect(changed.map(row=>row.name)).toEqual(["Read","OtherRead"]);
    for(const row of b.computedGeometry.values())if(["Read","OtherRead"].includes(row.name))expect(row).toMatchObject({x:30,y:2});
    await undo();expect(doc.getText()).toBe(source);await redo();expect(doc.getText()).toBe(final);
  },undefined,undefined,undefined,undefined,{nativeTransition:true});
},60000);

it.each(["width","paint","group-paint"] as const)("#3012 native export RHS public Style reader %s",async(mode)=>{
  const source=["nui 1","module Shape(x:number) {","style Thin {","width:1px,","color:#ff0000,","}",
    "style Thick {","width:3px,","color:#0000ff,","}","line Old[Thin]=segment(start:(0,x),end:(20,x))",
    "line New[Thick]=segment(start:(0,x+10),end:(30,x+10))","export { Public:Old }","}",
    "instance A=Shape(x:0)","instance B=Shape(x:80)",
    ...(mode==="paint"?["style Ink {","color:A.Public#style#color,","}","line Read[Ink]=segment(start:(0,2),end:(5,2))"]:
      mode==="group-paint"?["style Red {","color:#ff0000,","}","line Guide[Red]=segment(start:(0,60),end:(5,60))",
        "style Ink {","color:Guide#style#color,","}","group G=[A.Public]","apply G(style:Ink)","line Read=segment(start:(0,2),end:(5,2))"]:
      ["const Width:number=A.Public#style#width","point Read=coordinate(x:Width,y:2)"]),
    "point Unrelated=coordinate(x:5,y:7)"].join("\n");
  const from=source.indexOf("Public:Old")+7;
  await setupNative(source,from,"Old",async({doc,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo,redo})=>{
    const before=await currentCompleted(source);
    const idle=pickListenerCount(),request=await runAndWaitForPickStart(),pick=request.graphSnapshot?.result;
    if(pick?.status!=="started")throw Error("No export Pick");
    const selected=pick.candidateReferences.find(ref=>sourceReferenceText(ref,true)==="New");expect(selected).toBeDefined();
    const retired=waitForPickRetirement(idle);await emit(pick);await emit({...pick,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
    const final=source.replace("Public:Old","Public:New");
    expect(patches).toEqual([{from,to:from+3,text:"New"}]);expect(doc.getText()).toBe(final);
    const after=await currentCompleted(final);
    const evaluate=async(compiled:typeof before)=>evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
    const a=await evaluate(before),b=await evaluate(after);expect(b.errors).toEqual([]);
    const reader=before.document.elements.find(row=>row.name==="Read")!;
    const {moduleExportPickTransitionSeeds}=await import("../../src/vscode/referencePickModuleExportReceipt");
    const {queryDslReferencePickTarget}=await import("@nuinuicad/nui-language");
    const target=(compiled:typeof before)=>queryDslReferencePickTarget({source:compiled.moduleRuntimeContext!.graph.rootSource,position:from,
      semantic:{compiled,sourceRevision:compiled.spans.sourceMap.sourceRevision}})!;
    const receipt=moduleExportPickTransitionSeeds(before,after,target(before),target(after));
    expect(receipt).not.toBeNull();
    if(mode==="paint"){
      expect(receipt?.endpoints?.map(row=>row.kind)).toEqual(["style-property"]);
      const modifier=after.document.modifiers!.find(row=>row.name==="Ink")!;
      expect(modifier.paintReads?.color?.read.kind).toBe("geometryProperty");
      // A changed typed color leaf cannot license a sibling Style field
      // or allow the selected read to be redirected to another occurrence.
      const reject=(forged:typeof modifier)=>{
        const invalid={...after,document:{...after.document,modifiers:after.document.modifiers!.map(row=>row===modifier?forged:row)}};
        expect(moduleExportPickTransitionSeeds(before,invalid,target(before),target(after))).toBeNull();
      };
      reject({...modifier,widthPx:99});
      const cell=modifier.paintReads?.color;
      if(cell?.read.kind!=="geometryProperty")throw Error("Missing exact paint read");
      reject({...modifier,paintReads:{...modifier.paintReads,color:{...cell,read:{...cell.read,property:"style.fill"}}}});
      expect(b.computedGeometry).toEqual(a.computedGeometry);
      expect(a.effectiveDrawingModifierStrokes?.get(reader.id)?.color).toEqual({kind:"fixed",hex:"#ff0000"});
      expect(b.effectiveDrawingModifierStrokes?.get(reader.id)?.color).toEqual({kind:"fixed",hex:"#0000ff"});
    }else if(mode==="group-paint"){
      expect(receipt?.beforeOnlyEndpoints?.map(row=>row.kind)).toEqual(["style-property"]);
      expect(receipt?.afterOnlyEndpoints?.map(row=>row.kind)).toEqual(["style-property"]);
      expect(b.computedGeometry).toEqual(a.computedGeometry);
      for(const row of b.computedGeometry.values())if(row.name==="New"&&receipt!.afterOnlyEndpoints![0]!.kind==="style-property"&&
        receipt!.afterOnlyEndpoints![0]!.ownerId===row.elementId)
        expect(b.effectiveDrawingModifierStrokes?.get(row.elementId)?.color).toEqual({kind:"fixed",hex:"#ff0000"});
    }else expect(b.computedGeometry.get(reader.id)).toMatchObject({x:3,y:2});
    await undo();expect(doc.getText()).toBe(source);await redo();expect(doc.getText()).toBe(final);
  },undefined,undefined,undefined,undefined,{nativeTransition:true});
},60000);

it.each(["", "10 +"].flatMap(value => ["boolean","string","number[]","number?"].map(type => ({value,type}))))(
  "#3019 nonnumeric Module formal cannot fall through to the old Canvas write: $type $value",async ({value,type})=>{
  const source=["nui 1","point A=coordinate(x:8,y:4)",`module Part(dx:${type}) {`,"point Read=coordinate(x:2,y:3)","export { Read }","}","instance P=Part(dx:"+value+")"].join("\n");
  const from=source.lastIndexOf("dx:")+"dx:".length+value.length;
  await setupNative(source,from,"",async({doc,editor,runAndWaitForPickStart,patches,emit,pickListenerCount,waitForPickRetirement})=>{
    const idle=pickListenerCount();
    const started=await runAndWaitForPickStart().catch(error=>{
      expect(String(error)).toMatch(/Pick refused|Pick cancelled/);
      return null;
    });
    if(started){
      // Browse remains a separate legacy feature; it has no typed destination.
      // Even a fabricated numeric confirmation may not write to the unproved cell.
      expect(started.mode).toBe("browse");expect(started.targetProof).toBeNull();
      const retired=waitForPickRetirement(idle);
      const envelope={type:"referencePickResult",requestId:started.requestId,documentUri:started.documentUri,documentVersion:started.documentVersion,targetProof:null};
      await emit({...envelope,status:"started",sessionMode:"browse",candidateReferences:[],browseNumericCandidates:[{reference:{base:"A"},properties:["x"]}]});
      await emit({...envelope,status:"confirmed",resultKind:"numericProperty",reference:{base:"A"},property:"x"});
      await retired;
    }
    expect(doc.getText()).toBe(source);expect(patches).toEqual([]);expect(editor.edit).not.toHaveBeenCalled();
  },undefined,undefined,undefined,undefined,{nativeTransition:true});
},60000);

it.each([
 ["Missing","numeric-binding-unresolved"],["Missing#x","module-geometry-property-reference"],
 ["Flag","numeric-binding-type-mismatch"],["Flag+1","numeric-binding-type-mismatch"],["Txt","numeric-binding-type-mismatch"],
 ["A#x+true","scalar-type-mismatch"],["distance(A,3)","builtin-geometry-argument-invalid"],
 ["distance(A,A,A)","function-arity-mismatch"],["Flag#x","numeric-binding-unresolved"]
])("#3012 numeric vacancy preserves sibling source diagnostic %s and independent edit",async(invalid,code)=>{
 const source=["nui 1","point A=coordinate(x:5,y:7)","const Flag:boolean=true","const Txt:string=\"abc\"",`point Reader=coordinate(x:,y:${invalid})`,"point Trial=coordinate(x:,y:3)"].join("\n");
 const from=source.indexOf("x:",source.indexOf("point Trial"))+2;
 await setupNative(source,from,"",async({currentDraftAt,runAndWaitForPickStart,doc,emit,patches,pickListenerCount,waitForPickRetirement,editor,acknowledge})=>{
   const assertBadReader=async(offset:number)=>{
      const draft=(await currentDraftAt(offset)).compiled;
      const text=draft.spans.sourceMap.source;
      expect(draft.diagnostics.some(diagnostic=>diagnostic.code===code&&
        diagnostic.physicalSpan?.segments.some(span=>span.from<span.to&&invalid.includes(text.slice(span.from,span.to))))).toBe(true);
   };
   await assertBadReader(from);
   const idle=pickListenerCount(),request=await runAndWaitForPickStart(),pick=request.graphSnapshot?.result;
   if(pick?.status!=="started")throw Error("Missing independent Trial candidate");
   const chosen=pick.numericCandidates?.find(row=>sourceReferenceText(row.reference,true)==="A"&&row.properties.includes("x"));expect(chosen).toBeDefined();
   const retired=waitForPickRetirement(idle);await emit(pick);await emit({...pick,status:"confirmed",resultKind:"numericProperty",reference:chosen!.reference,property:"x"});await retired;
   const final=source.slice(0,from)+"A#x"+source.slice(from);
   expect(patches).toEqual([{from,to:from,text:"A#x"}]);expect(doc.getText()).toBe(final);
   const reader=final.indexOf("x:",final.indexOf("point Reader"))+2;
   await assertBadReader(reader);
   const at=doc.positionAt(reader);Object.assign(editor.selection,{anchor:at,active:at,start:at,end:at,isEmpty:true});editor.selections=[editor.selection];await acknowledge();
   const secondIdle=pickListenerCount(),second=(await runAndWaitForPickStart()).graphSnapshot?.result;
   if(second?.status!=="started")throw Error("Missing Reader candidate for rejection test");
   const choice=second.numericCandidates?.find(row=>sourceReferenceText(row.reference,true)==="A"&&row.properties.includes("x"));expect(choice).toBeDefined();
   const secondRetired=waitForPickRetirement(secondIdle);await emit(second);await emit({...second,status:"confirmed",resultKind:"numericProperty",reference:choice!.reference,property:"x"});await secondRetired;
   expect(doc.getText()).toBe(final);expect(patches).toHaveLength(1);
 },undefined,undefined,undefined,undefined,{nativeTransition:true});
},60000);

it.each(["<?>",""].flatMap(marker=>["separate","same"].flatMap(mode=>["geometry","numeric"].map(first=>({marker,mode,first,scope:"root"})))).concat(
 ["example","module","saved"].flatMap(scope=>["separate","same"].flatMap(mode=>["geometry","numeric"].map(first=>({marker:"<?>",mode,first,scope}))))))(
 "#3012 mixed numeric and geometry vacancy $scope $mode marker=$marker first=$first",async({marker,mode,first,scope})=>{
  const lines=mode==="separate"?["point Trial=coordinate(x:,y:3)",`line Reader=segment(start:${marker},end:B)`]:
    [`point Reader=offset(from:${marker},dx:,dy:2)`];
  const body=["point A=coordinate(x:5,y:7)","point B=coordinate(x:20,y:3)",...lines];
  const raw=["nui 1",...(scope==="saved"?['import "./lib.nui" as lib']:[]),...(scope==="module"?["module Part() {",...body,"}","example {","instance First=Part()","instance Second=Part()","}"]:scope==="example"?["example {",...body,"}"]:body)].join("\n");
  const order=first==="geometry"?["geometry","numeric"]:["numeric","geometry"];
  const offset=(text:string,role:string)=>{
    const name=role==="numeric"&&mode==="separate"?"point Trial":"Reader";
    const key=role==="geometry"?(mode==="same"?"from:":"start:"):mode==="same"?"dx:":"x:";
    return text.indexOf(key,text.indexOf(name))+key.length;
  };
  const oldFor=(role:string)=>role==="geometry"?marker:"";
  const initial=offset(raw,first);
  await setupNative(raw,initial,oldFor(first),async({doc,editor,currentDraftAt,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo,redo,acknowledge})=>{
    let expected=raw;
    for(const [step,role] of order.entries()){
      const from=offset(expected,role),old=oldFor(role),replacement=role==="geometry"?"A":"A#x";
      if(step){const anchor=doc.positionAt(from),active=doc.positionAt(from+old.length);Object.assign(editor.selection,{anchor,active,start:anchor,end:active,isEmpty:!old});editor.selections=[editor.selection];await acknowledge();}
      await currentDraftAt(from);
      const idle=pickListenerCount(),request=await runAndWaitForPickStart(),pick=request.graphSnapshot?.result;
      if(pick?.status!=="started")throw Error("Missing native mixed vacancy");
      const retired=waitForPickRetirement(idle);await emit(pick);
      if(role==="geometry"){
        const ref=pick.candidateReferences.find(row=>sourceReferenceText(row,true)==="A");expect(ref).toBeDefined();
        await emit({...pick,status:"confirmed",resultKind:"geometry",references:[ref!]});
      }else{
        const ref=pick.numericCandidates?.find(row=>sourceReferenceText(row.reference,true)==="A"&&row.properties.includes("x"));expect(ref).toBeDefined();
        await emit({...pick,status:"confirmed",resultKind:"numericProperty",reference:ref!.reference,property:"x"});
      }
      await retired;expected=expected.slice(0,from)+replacement+expected.slice(from+old.length);
      expect(patches).toHaveLength(step+1);expect(patches.at(-1)).toEqual({from,to:from+old.length,text:replacement});expect(doc.getText()).toBe(expected);
    }
    const completed=await currentCompleted(expected);
    const result=evaluationPayloadToResult(await rust.evaluate(completed.document.elements,buildEvaluationOptions({compiledDocument:completed,evaluationLimitIndex:undefined})));
    expect(result.errors).toEqual([]);expect([...result.computedGeometry.values()].some(row=>row.name==="Reader")).toBe(true);
    await undo();await undo();expect(doc.getText()).toBe(raw);await redo();await redo();expect(doc.getText()).toBe(expected);
  },undefined,undefined,undefined,undefined,{nativeTransition:true});
},60000);

it.each(["<?>",""].flatMap(marker=>["geometry","numeric"].map(first=>({marker,first}))))(
 "#3012 mixed vacancy retains typed sibling error marker=$marker first=$first",async({marker,first})=>{
  const raw=["nui 1","point A=coordinate(x:5,y:7)","const Flag:boolean=true",`point Reader=offset(from:${marker},dx:,dy:Flag)`].join("\n");
  const order=first==="geometry"?["geometry","numeric"]:["numeric","geometry"];
  const offset=(text:string,role:string)=>{const key=role==="geometry"?"from:":"dx:";return text.indexOf(key,text.indexOf("point Reader"))+key.length;};
  const oldFor=(role:string)=>role==="geometry"?marker:"";
  await setupNative(raw,offset(raw,first),oldFor(first),async({doc,editor,currentDraftAt,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,acknowledge})=>{
    let expected=raw;
    for(const [step,role] of order.entries()){
      const from=offset(expected,role),old=oldFor(role),replacement=role==="geometry"?"A":"A#x";
      if(step){const anchor=doc.positionAt(from),active=doc.positionAt(from+old.length);Object.assign(editor.selection,{anchor,active,start:anchor,end:active,isEmpty:!old});editor.selections=[editor.selection];await acknowledge();}
      const draft=(await currentDraftAt(from)).compiled;
      expect(draft.diagnostics.some(issue=>issue.code==="numeric-binding-type-mismatch"&&issue.physicalSpan?.segments.some(span=>expected.slice(span.from,span.to)==="Flag"))).toBe(true);
      const idle=pickListenerCount(),request=await runAndWaitForPickStart(),pick=request.graphSnapshot?.result;
      if(pick?.status!=="started")throw Error("Missing mixed error candidate");
      const retired=waitForPickRetirement(idle);await emit(pick);
      if(role==="geometry"){
        const ref=pick.candidateReferences.find(row=>sourceReferenceText(row,true)==="A");expect(ref).toBeDefined();
        await emit({...pick,status:"confirmed",resultKind:"geometry",references:[ref!]});
      }else{
        const ref=pick.numericCandidates?.find(row=>sourceReferenceText(row.reference,true)==="A"&&row.properties.includes("x"));expect(ref).toBeDefined();
        await emit({...pick,status:"confirmed",resultKind:"numericProperty",reference:ref!.reference,property:"x"});
      }
      await retired;
      if(!step)expected=expected.slice(0,from)+replacement+expected.slice(from+old.length);
      expect(doc.getText()).toBe(expected);expect(patches).toHaveLength(1);
    }
  },undefined,undefined,undefined,undefined,{nativeTransition:true});
},60000);

it.each(["root","saved-module"] as const)("#3022 sequential edits through an invalid join with warm Rust candidate %s",async scope=>{
 const body=["point A=coordinate(x:0,y:0)","point B=coordinate(x:10,y:0)","point C=coordinate(x:20,y:0)","point D=coordinate(x:10,y:5)",
   "line Left=segment(start:A,end:B)","line Right=segment(start:B,end:C)","line Joined=join(paths:[Left,Right])"];
 const source=["nui 1",...(scope==="saved-module"?['import "./lib.nui" as lib',"module Part() {",...body,"}","example {","instance One=Part()","instance Two=Part()","}"]:body)].join("\n");
 const from=source.indexOf("end:B")+4;
 await setupNative(source,from,"B",async({doc,editor,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,acknowledge,rust,undo,redo})=>{
  const process=mocks.actualNativeRustProcess!;
  const evaluate=async(compiled:LastGoodDslDocument)=>{
    const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex,purpose:"canvas-authoring"}));
    expect(prepared.rustEligible).toBe(true);
    const payload=await process.request(prepared.input) as EvaluationPayload;
    return evaluationPayloadToResult(payload);
  };
  const initial=await currentCompleted(source),initialEvaluation=await evaluate(initial);expect(initialEvaluation.errors).toEqual([]);
  const intermediate=source.slice(0,from)+"D"+source.slice(from+1);
  const second=intermediate.indexOf("start:B")+6;
  const final=intermediate.slice(0,second)+"D"+intermediate.slice(second+1);
  const confirmed=async(compiled:LastGoodDslDocument,evaluation:Awaited<ReturnType<typeof evaluate>>)=>{
   const wire=vi.spyOn(process,"requestWithWireReceipt");
   try{
    const idle=pickListenerCount(),request=await runAndWaitForPickStart(),pick=request.graphSnapshot?.result;
    if(pick?.status!=="started")throw Error("Missing current authoring candidates");
    const ref=pick.candidateReferences.find(row=>sourceReferenceText(row,true)==="D");
    expect(ref).toBeDefined();
    const frame=request.graphSnapshot!,text=doc.getText();
    expect(pick.candidateReferences.some(row=>sourceReferenceText(row,true)==="Joined")).toBe(false);
    const ctx={source:{normalizedSource:text,sourceRevision:compiled.spans.sourceMap.sourceRevision},compiled,evaluation,evaluationIsCurrent:true,
      graph:{rootDocumentId:frame.rootDocumentId,sourceRevision:frame.source.sourceRevision,graphRevision:frame.graphRevision,ready:true,
        ...(frame.localCompletedFrame?{localFrame:true as const}:{})}};
    const api={postMessage:trackMock(vi.fn())};
    const hook=renderHook(()=>useVSCodeReferencePickSession({api,currentContextFor:()=>ctx,
      currentReferencePickAuthorityFor:()=>({documentVersion:doc.version,hostDocumentUri:request.documentUri,normalizedSource:text})}));
    try{
      act(()=>window.dispatchEvent(new MessageEvent("message",{data:request})));
      const session=hook.result.current.session;
      const candidate=session?.candidates.find(row=>row.options.some(option=>sourceReferenceText(option.reference,true)==="D"));
      const option=candidate?.options.find(option=>sourceReferenceText(option.reference,true)==="D");
      expect(option).toBeDefined();
      const hover=referencePickHoverForCanvasOption(candidate!,option!);
      act(()=>hook.result.current.setHover(hover));act(()=>hook.result.current.select(hover));
      act(()=>hook.result.current.confirm());
      const messages=api.postMessage.mock.calls.map(([message])=>message);
      const started=messages.find(message=>message.status==="started"),confirmation=messages.find(message=>message.status==="confirmed");
      expect(confirmation).toMatchObject({resultKind:"geometry",references:[ref]});
      const retired=waitForPickRetirement(idle);await emit(started);await emit(confirmation);await retired;
    }finally{hook.unmount();}
    expect(wire).not.toHaveBeenCalled();
   }finally{wire.mockRestore();}
  };
  await confirmed(initial,initialEvaluation);expect(patches).toEqual([{from,to:from+1,text:"D"}]);expect(doc.getText()).toBe(intermediate);
  const unfinished=await currentCompleted(intermediate),evaluated=await evaluate(unfinished);
  expect(evaluated.errors.some(issue=>issue.elementName==="Joined")).toBe(true);
  const formal=evaluationPayloadToResult(await rust.evaluate(unfinished.document.elements,buildEvaluationOptions({compiledDocument:unfinished,evaluationLimitIndex:undefined})));
  expect(formal.errors.some(issue=>issue.elementName==="Joined")).toBe(true);
  if(scope==="saved-module") {
    expect([...formal.computedGeometry.values()].filter(row=>row.kind==="point"&&row.x===10&&row.y===5)).toHaveLength(0);
  }
  expect([...evaluated.computedGeometry.values()].filter(row=>row.kind==="point"&&row.x===10&&row.y===5)).toHaveLength(scope==="saved-module"?2:1);
  const pos=doc.positionAt(second);editor.selection={anchor:pos,active:pos,start:pos,end:pos};editor.selections=[editor.selection];await acknowledge();
  await confirmed(unfinished,evaluated);expect(patches).toEqual([{from,to:from+1,text:"D"},{from:second,to:second+1,text:"D"}]);expect(doc.getText()).toBe(final);
  const restored=await currentCompleted(final);
  const actual=evaluationPayloadToResult(await rust.evaluate(restored.document.elements,buildEvaluationOptions({compiledDocument:restored,evaluationLimitIndex:undefined})));
  expect(actual.errors).toEqual([]);expect([...actual.computedGeometry.values()].filter(row=>row.kind==="joinedPath")).toHaveLength(scope==="saved-module"?2:1);
  await undo();expect(doc.getText()).toBe(intermediate);await undo();expect(doc.getText()).toBe(source);
  await redo();expect(doc.getText()).toBe(intermediate);await redo();expect(doc.getText()).toBe(final);
 },undefined,undefined,undefined,undefined,{nativeTransition:true});
},60000);

it("#3022 pathDistance authoring accepts a typed off-path point, then restores the measurement",async()=>{
 const source=["nui 1","point A=coordinate(x:0,y:0)","point B=coordinate(x:20,y:0)","point Off=coordinate(x:0,y:10)",
   "line Rail=segment(start:A,end:B)","const Measure:number=pathDistance(path:Rail,point1:A,point2:B)",
   "point Read=coordinate(x:Measure,y:7)","point Keep=coordinate(x:4,y:5)"].join("\n");
 const from=source.indexOf("point1:A")+"point1:".length;
 const intermediate=source.slice(0,from)+"Off"+source.slice(from+1);
 await setupNative(source,from,"A",async({doc,editor,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,acknowledge,rust,undo,redo})=>{
  const process=mocks.actualNativeRustProcess!;
  const evaluate=async(text:string)=>{
    const compiled=await currentCompleted(text);
    const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined,purpose:"canvas-authoring"}));
    return evaluationPayloadToResult(await process.request(prepared.input) as EvaluationPayload);
  };
  await evaluate(source);
  const select=async(name:string)=>{
    const idle=pickListenerCount(),request=await runAndWaitForPickStart(),pick=request.graphSnapshot?.result;
    if(pick?.status!=="started")throw Error("Missing measurement candidate graph");
    const ref=pick.candidateReferences.find(row=>sourceReferenceText(row,true)===name);
    expect(ref).toBeDefined();
    const wire=vi.spyOn(process,"requestWithWireReceipt"),retired=waitForPickRetirement(idle);
    try{await emit(pick);await emit({...pick,status:"confirmed",resultKind:"geometry",references:[ref!]});await retired;expect(wire).not.toHaveBeenCalled();}
    finally{wire.mockRestore();}
  };
  await select("Off");expect(doc.getText()).toBe(intermediate);
  const invalid=await evaluate(intermediate);
  expect([...invalid.computedGeometry.values()].some(row=>row.name==="Keep")).toBe(true);
  expect([...invalid.computedGeometry.values()].some(row=>row.name==="Read")).toBe(false);
  const pos=doc.positionAt(from);editor.selection={anchor:pos,active:pos,start:pos,end:pos};editor.selections=[editor.selection];await acknowledge();
  await select("A");expect(doc.getText()).toBe(source);expect(patches).toEqual([{from,to:from+1,text:"Off"},{from,to:from+3,text:"A"}]);
  const restored=await currentCompleted(source);
  const final=evaluationPayloadToResult(await rust.evaluate(restored.document.elements,buildEvaluationOptions({compiledDocument:restored,evaluationLimitIndex:undefined})));
  expect(final.errors).toEqual([]);expect([...final.computedGeometry.values()].find(row=>row.name==="Read")).toMatchObject({kind:"point",x:20,y:7});
  await undo();expect(doc.getText()).toBe(intermediate);await redo();expect(doc.getText()).toBe(source);
 },undefined,undefined,undefined,undefined,{nativeTransition:true});
},60000);

it.each(["root","module"] as const)("#3022 scalar geometry cycle cannot be committed %s",async scope=>{
 const body=["point A=coordinate(x:0,y:0)","line Short=segment(start:(0,0),end:(10,0))","const D:number=Short#length","point Trial=coordinate(x:D,y:14)"];
 const source=["nui 1",...(scope==="module"?["module Part() {",...body,"}","example {","instance One=Part()","instance Two=Part()","}"]:body)].join("\n");
 const from=source.indexOf("Short#length");
 await setupNative(source,from,"Short#length",async({doc,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement})=>{
  const idle=pickListenerCount(),request=await runAndWaitForPickStart(),pick=request.graphSnapshot?.result;
  if(pick?.status!=="started")throw Error("No current numeric Pick");
  expect(pick.numericCandidates?.some(row=>row.reference.base==="A"&&row.properties.includes("x"))).toBe(true);
  const retired=waitForPickRetirement(idle);await emit(pick);
  await emit({...pick,status:"confirmed",resultKind:"numericProperty",reference:{base:"Trial"},property:"x"});await retired;
  expect(patches).toEqual([]);expect(doc.getText()).toBe(source);
 },undefined,undefined,undefined,undefined,{nativeTransition:true});
},60000);

it.each(["draft","completed"].flatMap(mode=>["example","formal"].map(failed=>({mode,failed}))))("#3022 $mode measurement excludes a point unavailable in one $failed occurrence",async({mode,failed})=>{
 const old=mode==="draft"?"<?>":"B";
 const source=["nui 1","module Part(dx:number) {","point A=coordinate(x:0,y:0)","point B=coordinate(x:10,y:0)",
   "point D=coordinate(x:0,y:5)","line L=segment(start:A,end:B)","line V=segment(start:(dx,-10),end:(dx,10))","point C=intersection(line1:L,line2:V,index:0,extensions:false)",
   "const Measure:number=distance(A,"+old+")","point Read=coordinate(x:Measure,y:5)","}","example {","instance One=Part(dx:5)",
   ...(failed==="example"?["instance Two=Part(dx:20)","}"]:["}","instance Two=Part(dx:20)"])].join("\n");
 const from=source.indexOf("distance(A,")+"distance(A,".length;
 await setupNative(source,from,old,async({doc,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,undo})=>{
  const idle=pickListenerCount(),request=await runAndWaitForPickStart(),pick=request.graphSnapshot?.result;
  if(pick?.status!=="started")throw Error("No independent measurement candidates");
  expect(pick.candidateReferences).toContainEqual({base:"D"});
  expect(pick.candidateReferences).not.toContainEqual({base:"C"});
  const retired=waitForPickRetirement(idle);await emit(pick);
  await emit({...pick,status:"confirmed",resultKind:"geometry",references:[{base:"D"}]});await retired;
  expect(patches).toEqual([{from,to:from+old.length,text:"D"}]);
  expect(doc.getText()).toBe(source.slice(0,from)+"D"+source.slice(from+old.length));await undo();expect(doc.getText()).toBe(source);
 },undefined,undefined,undefined,undefined,{nativeTransition:true});
},60000);

it.each(["root","saved","namespace","example","nested","nested-saved"].flatMap(scope=>["","10 +"].map(expr=>({scope,expr}))))(
  "#3019 native numeric formal vacancy $scope $expr",async({scope,expr})=>{
  const external=scope==="saved"||scope==="nested-saved",nested=scope==="nested"||scope==="nested-saved";
  const part=["module Part(X:number,Y:number) {","point Read=coordinate(x:X,y:Y)","export { Read }","}"];
  const library=["nui 1",...part.map(line=>line.replace("module Part","export module Part"))].join("\n");
  const call=external?"lib::Part":"Part";
  const body=[`point A=coordinate(x:${nested?"dx+5":"5"},y:7)`,"point Keep=coordinate(x:99,y:99)",
     `instance I=${call}(X:${expr},Y:A#y)`,`instance Other=${call}(X:99,Y:101)`];
  const source=["nui 1",...(external?['import "./lib.nui" as lib']:part),
    ...(nested?["module Outer(dx:number) {",...body,"}","example {","instance First=Outer(dx:0)","instance Second=Outer(dx:80)","}"]:
       scope==="namespace"?["namespace Inner {",...body,"}"]:scope==="example"?["example {",...body,"}"]:body)].join("\n");
  const from=source.indexOf("X:"+expr+",Y:")+2+expr.length;
  await setupNative(source,from,"",async({doc,currentDraftAt,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo,redo})=>{
    const draft=await currentDraftAt(from);expect(draft.compiled.unassignedReferenceDraft).toBeDefined();
    const idle=pickListenerCount(),request=await runAndWaitForPickStart(),pick=request.graphSnapshot?.result;
    expect(request.targetProof?.range).toEqual({from,to:from});
    if(pick?.status!=="started")throw Error("Missing native numeric formal vacancy");
    const ref=pick.numericCandidates?.find(row=>sourceReferenceText(row.reference,true)==="A"&&row.properties.includes("x"));expect(ref).toBeDefined();
    const retired=waitForPickRetirement(idle);await emit(pick);await emit({...pick,status:"confirmed",resultKind:"numericProperty",reference:ref!.reference,property:"x"});await retired;
    const expected=source.slice(0,from)+"A#x"+source.slice(from);
    expect(patches).toEqual([{from,to:from,text:"A#x"}]);expect(doc.getText()).toBe(expected);
    const compiled=await currentCompleted(expected),result=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
    expect(result.errors).toEqual([]);
    const reads=[...result.computedGeometry.values()].filter(row=>row.name==="Read");
    const wanted=expr.startsWith("10 +")?15:5;
    expect(reads.filter(row=>row.kind==="point").map(row=>[row.x,row.y]).sort()).toEqual((nested?[[wanted,7],[wanted+80,7],[99,101],[99,101]]:[[wanted,7],[99,101]]).sort());
    await undo();expect(doc.getText()).toBe(source);await redo();expect(doc.getText()).toBe(expected);
  },undefined,undefined,external?library:undefined,undefined,{nativeTransition:true});
},60000);

it.each(["const","point","generated"].flatMap(family=>["10 +"].map(expr=>({family,expr}))))("#3019 native shared numeric authoring $family $expr",async({family,expr})=>{
 const body=family==="const"?["const X:number="+expr,"point Read=coordinate(x:X,y:3)"]:family==="point"?["point Read=coordinate(x:"+expr+",y:3)"]:["transformCopy Copy(startPoint:A,endPoint:Keep,angleDeg:"+expr+",parts:[R:L])"];
 const source=["nui 1","point A=coordinate(x:5,y:7)","point Keep=coordinate(x:99,y:99)","line L=segment(start:A,end:Keep)",...body].join("\n");
 const old=expr.endsWith("<?>")?"<?>":"";
 const from=source.lastIndexOf(expr)+expr.length-old.length;
 await setupNative(source,from,old,async({doc,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo,currentDraftAt})=>{
 const draft=await currentDraftAt(from);expect(draft.compiled.unassignedReferenceDraft).toBeDefined();
  const idle=pickListenerCount(),request=await runAndWaitForPickStart(),pick=request.graphSnapshot?.result;
  if(pick?.status!=="started")throw Error("No trailing numeric Pick");
  const ref=pick.numericCandidates?.find(row=>row.reference.base==="A"&&row.properties.includes("x"));expect(ref).toBeDefined();
  const retired=waitForPickRetirement(idle);await emit(pick);await emit({...pick,status:"confirmed",resultKind:"numericProperty",reference:ref!.reference,property:"x"});await retired;
  const expected=source.slice(0,from)+"A#x"+source.slice(from+old.length);expect(patches).toEqual([{from,to:from+old.length,text:"A#x"}]);expect(doc.getText()).toBe(expected);
  const compiled=await currentCompleted(expected),result=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
  expect(result.errors).toEqual([]);
  if(family!=="generated")expect([...result.computedGeometry.values()].find(row=>row.name==="Read")).toMatchObject({x:expr.startsWith("10 +")?15:5,y:3});
  await undo();expect(doc.getText()).toBe(source);
 },undefined,undefined,undefined,undefined,{nativeTransition:true});
},60000);

it.each(["number","geometry"].flatMap(other=>["numeric","other"].map(first=>({other,first}))))(
  "#3019 sequential numeric and sibling vacancy $other $first",async({other,first})=>{
  const geometry=other==="geometry";
  const raw=["nui 1","point A=coordinate(x:5,y:7)", "point B=coordinate(x:20,y:3)",
    "module Part(X:number,Y:"+(geometry?"point":"number")+") {",
    geometry?"point Read=offset(from:Y,dx:X,dy:0)":"point Read=coordinate(x:X,y:Y)",
    "export {Read}","}",`instance I=Part(X:10 +,Y:${geometry?"<?>":""})`].join("\n");
  const order=first==="numeric"?["numeric","other"]:["other","numeric"];
  const offset=(text:string,role:string)=>role==="numeric"?text.indexOf("X:10 +,")+"X:10 +".length:text.lastIndexOf("Y:")+2;
  const oldFor=(role:string)=>role==="other"&&geometry?"<?>":"";
  await setupNative(raw,offset(raw,first),oldFor(first),async({doc,editor,currentDraftAt,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo,redo,acknowledge})=>{
    let expected=raw;
    for(const [step,role] of order.entries()){
      const from=offset(expected,role),old=oldFor(role),replacement=role==="other"&&geometry?"B":role==="numeric"?"A#x":"B#y";
      if(step){const anchor=doc.positionAt(from),active=doc.positionAt(from+old.length);Object.assign(editor.selection,{anchor,active,start:anchor,end:active,isEmpty:!old});editor.selections=[editor.selection];await acknowledge();}
      await currentDraftAt(from);
      const idle=pickListenerCount(),request=await runAndWaitForPickStart(),pick=request.graphSnapshot?.result;
      expect(request.targetProof?.range).toEqual({from,to:from+old.length});
      if(pick?.status!=="started")throw Error("Missing native sequential formal vacancy");
      const retired=waitForPickRetirement(idle);await emit(pick);
      if(role==="other"&&geometry){
        const ref=pick.candidateReferences.find(row=>sourceReferenceText(row,true)==="B");expect(ref).toBeDefined();await emit({...pick,status:"confirmed",resultKind:"geometry",references:[ref!]});
      }else{
        const base=role==="numeric"?"A":"B",property=role==="numeric"?"x":"y";
        const ref=pick.numericCandidates?.find(row=>sourceReferenceText(row.reference,true)===base&&row.properties.includes(property));expect(ref).toBeDefined();await emit({...pick,status:"confirmed",resultKind:"numericProperty",reference:ref!.reference,property});
      }
      await retired;expected=expected.slice(0,from)+replacement+expected.slice(from+old.length);
      expect(patches).toHaveLength(step+1);expect(patches.at(-1)).toEqual({from,to:from+old.length,text:replacement});expect(doc.getText()).toBe(expected);
    }
    const completed=await currentCompleted(expected),result=evaluationPayloadToResult(await rust.evaluate(completed.document.elements,buildEvaluationOptions({compiledDocument:completed,evaluationLimitIndex:undefined})));
    expect(result.errors).toEqual([]);expect([...result.computedGeometry.values()].find(row=>row.name==="Read")).toMatchObject({x:geometry?35:15,y:3});
    await undo();await undo();expect(doc.getText()).toBe(raw);await redo();await redo();expect(doc.getText()).toBe(expected);
  },undefined,undefined,undefined,undefined,{nativeTransition:true});
},60000);

it.each(["10 +","10 +\n   20 +"])(
  "#3019 numeric formal preserves multiline argument source: %s",async(expr)=>{
  const raw=["nui 1","point A=coordinate(x:5,y:7)","point B=coordinate(x:11,y:9)","module Part(X:number,Y:number) {","point Read=coordinate(x:X,y:Y)","export {Read}","}","instance I=Part("," X:"+expr+","," Y:A#y",")"].join("\n");
  const from=raw.lastIndexOf(expr)+expr.length;
  await setupNative(raw,from,"",async({doc,editor,currentDraftAt,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo,redo,acknowledge})=>{
    await currentDraftAt(from);
    const idle=pickListenerCount(),request=await runAndWaitForPickStart(),pick=request.graphSnapshot?.result;
    expect(request.targetProof?.range).toEqual({from,to:from});
    if(pick?.status!=="started")throw Error("Missing native numeric formal vacancy");
    const ref=pick.numericCandidates?.find(row=>sourceReferenceText(row.reference,true)==="A"&&row.properties.includes("x"));expect(ref).toBeDefined();
    const retired=waitForPickRetirement(idle);await emit(pick);await emit({...pick,status:"confirmed",resultKind:"numericProperty",reference:ref!.reference,property:"x"});await retired;
    const expected=raw.slice(0,from)+"A#x"+raw.slice(from);
    expect(patches).toEqual([{from,to:from,text:"A#x"}]);expect(doc.getText()).toBe(expected);
    const completed=await currentCompleted(expected),result=evaluationPayloadToResult(await rust.evaluate(completed.document.elements,buildEvaluationOptions({compiledDocument:completed,evaluationLimitIndex:undefined})));
    expect(result.errors).toEqual([]);expect([...result.computedGeometry.values()].find(row=>row.name==="Read")).toMatchObject({x:expr.includes("20")?35:15,y:7});
    const anchor=doc.positionAt(from),active=doc.positionAt(from+3);Object.assign(editor.selection,{anchor,active,start:anchor,end:active,isEmpty:false});editor.selections=[editor.selection];await acknowledge();
    const secondIdle=pickListenerCount(),second=(await runAndWaitForPickStart()).graphSnapshot?.result;
    if(second?.status!=="started")throw Error("Missing completed multiline scalar Pick");
    const next=second.numericCandidates?.find(row=>sourceReferenceText(row.reference,true)==="B"&&row.properties.includes("x"));expect(next).toBeDefined();
    const secondRetired=waitForPickRetirement(secondIdle);await emit(second);await emit({...second,status:"confirmed",resultKind:"numericProperty",reference:next!.reference,property:"x"});await secondRetired;
    const final=expected.slice(0,from)+"B#x"+expected.slice(from+3);
    expect(patches).toHaveLength(2);expect(patches[1]).toEqual({from,to:from+3,text:"B#x"});expect(doc.getText()).toBe(final);
    const after=await currentCompleted(final),later=evaluationPayloadToResult(await rust.evaluate(after.document.elements,buildEvaluationOptions({compiledDocument:after,evaluationLimitIndex:undefined})));
    expect(later.errors).toEqual([]);expect([...later.computedGeometry.values()].find(row=>row.name==="Read")).toMatchObject({x:expr.includes("20")?41:21,y:7});
    await undo();await undo();expect(doc.getText()).toBe(raw);await redo();await redo();expect(doc.getText()).toBe(final);
  },undefined,undefined,undefined,undefined,{nativeTransition:true});
},60000);

it.each(["stale-saved","forged-candidate","cancel"])(
  "#3019 native numeric formal vacancy rejects $mode",async mode=>{
  const lib=["nui 1","export module Part(X:number) {","point Read=coordinate(x:X,y:3)","export { Read }","}"].join("\n");
  const raw=["nui 1",'import "./lib.nui" as lib',"point A=coordinate(x:5,y:7)","instance I=lib::Part(X:10 +)"].join("\n");
  const from=raw.lastIndexOf("X:10 +")+"X:10 +".length;
  await setupNative(raw,from,"",async({doc,currentDraftAt,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,savedPath})=>{
    await currentDraftAt(from);
    const idle=pickListenerCount(),request=await runAndWaitForPickStart(),pick=request.graphSnapshot?.result;
    if(pick?.status!=="started")throw Error("Missing native numeric formal vacancy");
    const ref=pick.numericCandidates?.find(row=>sourceReferenceText(row.reference,true)==="A"&&row.properties.includes("x"));expect(ref).toBeDefined();
    const retired=waitForPickRetirement(idle);await emit(pick);
    if(mode==="stale-saved")await writeFile(savedPath,lib+"\n// changed");
    if(mode==="cancel")await emit({...pick,status:"canceled"});
    else await emit({...pick,status:"confirmed",resultKind:"numericProperty",reference:mode==="forged-candidate"?{base:"Missing"}:ref!.reference,property:"x"});
    await retired;
    expect(patches).toEqual([]);expect(doc.getText()).toBe(raw);
  },undefined,undefined,lib,undefined,{nativeTransition:true});
},60000);

it.each(["numeric","mixed-geometry","completed"].flatMap(mode=>["example","formal"].map(failed=>({mode,failed}))))(
  "#3019 $mode excludes a candidate missing in one $failed occurrence",async({mode,failed})=>{
  const geometry=mode==="mixed-geometry",completed=mode==="completed";
  const raw=["nui 1","module Inner(X:number,Y:point) {","point Read=offset(from:Y,dx:X,dy:0)","export { Read }","}",
    "module Outer(dx:number) {","point A=coordinate(x:0,y:0)","point B=coordinate(x:10,y:0)","point D=coordinate(x:0,y:5)",
    "line L=segment(start:A,end:B)","line V=segment(start:(dx,-10),end:(dx,10))","point C=intersection(line1:L,line2:V,index:0,extensions:false)",
    `instance I=Inner(X:10 +${completed?"A#x":""},Y:${geometry?"<?>":"A"})`,"}","example {","instance One=Outer(dx:5)",
    ...(failed==="example"?["instance Two=Outer(dx:20)","}"]:["}","instance Two=Outer(dx:20)"])].join("\n");
  const token=geometry?"Y:":"X:10 +",from=raw.lastIndexOf(token)+token.length,old=geometry?"<?>":completed?"A#x":"";
  await setupNative(raw,from,old,async({doc,currentDraftAt,currentCompleted,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,undo})=>{
    if(completed)await currentCompleted(raw);else await currentDraftAt(from);
    const idle=pickListenerCount(),request=await runAndWaitForPickStart(),pick=request.graphSnapshot?.result;
    if(pick?.status!=="started")throw Error("Missing independent formal vacancy candidates");
    const retired=waitForPickRetirement(idle);await emit(pick);
    if(geometry){
      expect(pick.candidateReferences).toContainEqual({base:"D"});expect(pick.candidateReferences).not.toContainEqual({base:"C"});
      await emit({...pick,status:"confirmed",resultKind:"geometry",references:[{base:"D"}]});
    }else{
      expect(pick.numericCandidates?.some(row=>row.reference.base==="D"&&row.properties.includes("x"))).toBe(true);
      expect(pick.numericCandidates?.some(row=>row.reference.base==="C")).toBe(false);
      await emit({...pick,status:"confirmed",resultKind:"numericProperty",reference:{base:"D"},property:"x"});
    }
    await retired;
    const replacement=geometry?"D":"D#x";
    expect(patches).toEqual([{from,to:from+old.length,text:replacement}]);expect(doc.getText()).toBe(raw.slice(0,from)+replacement+raw.slice(from+old.length));
    await undo();expect(doc.getText()).toBe(raw);
  },undefined,undefined,undefined,undefined,{nativeTransition:true});
},60000);
