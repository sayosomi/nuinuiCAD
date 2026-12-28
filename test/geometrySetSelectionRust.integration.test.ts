import { expect, inject, it } from "vitest";
import { compileDslDocument, createModuleRuntimeContext, createDslSemanticOccurrenceIndex, selectGeometrySetTemplates, selectGeometrySetOccurrences,selectContainerDeclarationTemplates, type ContainerMembershipDeclaration } from "@nuinuicad/nui-language";
import { analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, documentIdFromHost, moduleDeclarationContributor, savedSourceFingerprintFromHost } from "@nuinuicad/nui-language/workspace";
import { evaluateElements } from "../src/geometry/evaluate";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { evaluatePreparedRust, prepareRustEvaluation } from "../src/geometry/rustEvaluationRunner";
import { createRustStdioParityClient } from "./evaluationParitySupport";
import { resolveContainerMembershipFrames } from "../src/model/containerRevealMembership";

const library=[
  "nui 1","export module Eye(X:number) {",
  "point Private=coordinate(x:X,y:1)","line Outline=segment(start:Private,end:(X+1,1))","group Inside=[Outline,Private]","export { Outline }","}"
].join("\n");
const rootText=[
  "nui 1",'import "./eye.nui" as lib',"namespace Face {","point Base=coordinate(x:1,y:2)",
  "namespace Detail {","line Upper=segment(start:Base,end:(3,2))","const Guide:line=segment(start:(0,0),end:(3,0))",
  "instance Eye1=lib::Eye(X:10)","instance Eye2=lib::Eye(X:20)",
  "for i in range(min:0,max:1,step:1) {","point Repeated=coordinate(x:i,y:9)","}",
  "if (false) {","point Dormant=coordinate(x:99,y:0)","}",
  "transformCopy Copy(startPoint:(0,0),endPoint:(0,1),parts:[Part:Upper])",
  "}","}","line Upper=segment(start:(100,100),end:(101,100))",
  "group FaceSet = ::Face::*","group Explicit = [::Face::Detail::Upper, ::Face::Base, Face::Detail::Copy.Part]",
  "group Combined = [Explicit, FaceSet, ::Face::Base]",
  "group Public = [Face::Detail::Eye1.Outline, Face::Detail::Eye2.Outline, FaceSet]"
].join("\n");

it("#2965 source plan survives saved Graph compilation without any runtime Group entity",async()=>{
  const root={kind:"root-current" as const,documentId:documentIdFromHost("file:///tmp/group-set/root.nui"),normalizedSource:rootText,sourceRevision:2};
  const libraryId=documentIdFromHost("file:///tmp/group-set/eye.nui");
  const graph=await buildMultiDocumentImportGraph({root,namespaceTransition:true,declarationContributors:[moduleDeclarationContributor],
    loader:{async loadSavedDependency(){return{status:"loaded",snapshot:{kind:"dependency-saved",documentId:libraryId,normalizedSource:library,savedSourceFingerprint:savedSourceFingerprintFromHost("v1")}}}}});
  expect(graph.valid).toBe(true);
  const artifact=graph.nodes.get(root.documentId)!.artifact;
  const runtime=createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph));
  const compiled=compileDslDocument(rootText,{namespaceTransition:true,sourceRevision:2,preparsed:artifact.parsed,
    assignedStatementIds:artifact.statementIdByStatementIndex,moduleRuntimeContext:runtime});
  expect(compiled.diagnostics).toEqual([]);
  if(!compiled.document)throw Error("missing compiled document");
  const {elements,evaluationLimitIndex}=compiled.document;
  const namespace=compiled.sourceLexicalNamespace!;
  const group=(name:string)=>namespace.allDeclarations.find(d=>d.kind==="geometrySet"&&d.name===name)!;
  const names=(name:string)=>namespace.geometrySetPlans!.get(group(name).statementId)!.members.map(m=>compiled.statements[m.atom.statementIndex]?.name);
  expect(names("FaceSet")).toEqual(["Base","Upper","Eye1","Eye2","Repeated","Dormant","Part"]);
  expect(names("Explicit")).toEqual(["Upper","Base","Part"]);
  expect(names("Combined")).toEqual(["Upper","Base","Part","Eye1","Eye2","Repeated","Dormant"]);
  const ids=new Set(elements.map(e=>e.id));
  for(const name of ["FaceSet","Explicit","Combined"]){
    const decl=group(name);
    expect(ids.has(decl.statementId)).toBe(false);
    expect(elements.some(e=>e.name===name)).toBe(false);
  }
  const occurrences=createDslSemanticOccurrenceIndex(compiled).occurrences;
  const combined=group("Combined");
  const explicit=group("Explicit");
  const explicitRef=rootText.lastIndexOf("Explicit,");
  expect(occurrences.filter(o=>o.from===explicitRef&&o.to===explicitRef+"Explicit".length)).toEqual([
    {kind:"reference",from:explicitRef,to:explicitRef+"Explicit".length,identity:{kind:"source",statementId:explicit.statementId}}
  ]);
  expect(combined.statementId).not.toBe(explicit.statementId);
  const inside=runtime.documentFor(libraryId)!.sourceLexicalNamespace.allDeclarations.find(d=>d.kind==="geometrySet"&&d.name==="Inside")!;
  const instancePaths=[...compiled.moduleMaterialization!.originByRuntimeElementId.values()].filter(o=>o.kind==="moduleInstance").map(o=>o.runtimeInstancePath??o.instancePath);
  expect(instancePaths).toHaveLength(2);
  expect(selectGeometrySetTemplates(compiled,{documentId:libraryId,groupStatementId:inside.statementId,instancePath:[]})).toEqual({status:"invalid",reason:"wrongContext"});
  expect(selectGeometrySetTemplates(compiled,{documentId:root.documentId,groupStatementId:group("FaceSet").statementId,instancePath:instancePaths[0]!})).toEqual({status:"invalid",reason:"wrongContext"});
  const outlineRef=rootText.indexOf("Eye1.Outline")+5;
  expect(occurrences.filter(o=>o.from===outlineRef&&o.to===outlineRef+7)).toMatchObject([
    {kind:"reference",identity:{kind:"module",target:{kind:"moduleExportSlot"}}}
  ]);
  const options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex});
  const prepared=prepareRustEvaluation(elements,options);
  expect(prepared.rustEligible).toBe(true);
  const binary=inject("rustStdioParityBinaryPath");
  if(typeof binary!=="string")throw Error("Missing native evaluator");
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  try{
    for(const result of [evaluateElements(elements,options),await evaluatePreparedRust(prepared,rust.evaluateInput)]){
      expect(result.errors).toEqual([]);
      expect(result.computedGeometry.size).toBe(10);
      const selected=(name:string)=>selectGeometrySetOccurrences(selectGeometrySetTemplates(compiled,{
        documentId:root.documentId,groupStatementId:group(name).statementId,instancePath:[]
      }),result);
      const face=selected("FaceSet");
      expect(face.status).toBe("ready");
      if(face.status!=="ready")throw Error(JSON.stringify(face));
      const order=face.members.map(m=>result.computedGeometry.get(m.elementId)?.name);
      expect(order).toEqual(["Base","Upper","Private","Outline","Private","Outline","[i=0] Repeated","[i=1] Repeated","Part"]);
      expect(new Set(face.members.map(m=>m.elementId)).size).toBe(9);
      const insideSelections=instancePaths.map(instancePath=>selectGeometrySetOccurrences(selectGeometrySetTemplates(compiled,{
        documentId:libraryId,groupStatementId:inside.statementId,instancePath
      }),result));
      for(const insideSelection of insideSelections){
        expect(insideSelection.status==="ready"&&insideSelection.members.map(m=>result.computedGeometry.get(m.elementId)?.name)).toEqual(["Outline","Private"]);
      }
      if(insideSelections[0]?.status!=="ready"||insideSelections[1]?.status!=="ready")throw Error("inside missing");
      expect(new Set(insideSelections.flatMap(s=>s.status==="ready"?s.members.map(m=>m.elementId):[])).size).toBe(4);
      const combinedSelection=selected("Combined");
      expect(combinedSelection.status==="ready"&&combinedSelection.members.map(m=>result.computedGeometry.get(m.elementId)?.name)).toEqual(
        ["Upper","Base","Part","Private","Outline","Private","Outline","[i=0] Repeated","[i=1] Repeated"]);
      const publicSelection=selected("Public");
      expect(publicSelection.status==="ready"&&publicSelection.members.map(m=>result.computedGeometry.get(m.elementId)?.name)).toEqual(
        ["Outline","Outline","Base","Upper","Private","Private","[i=0] Repeated","[i=1] Repeated","Part"]);
      expect([...result.computedGeometry.values()].map(g=>g.name)).toEqual([
        "Private","Outline","Private","Outline","Base","Upper","Part","[i=0] Repeated","[i=1] Repeated","Upper"
      ]);
    }
  }finally{await rust.dispose();}
});

it.each(["Private","Value"])("rejects non-public / non-drawable member %s at its exact selection",async member=>{
  const bad="Face::Detail::Eye1."+member;
  const rootSource=rootText+"\ngroup Invalid = ["+bad+","+bad+"]";
  const root={kind:"root-current" as const,documentId:documentIdFromHost("file:///tmp/group-set/root.nui"),normalizedSource:rootSource,sourceRevision:3};
  const graph=await buildMultiDocumentImportGraph({root,namespaceTransition:true,declarationContributors:[moduleDeclarationContributor],
    loader:{async loadSavedDependency(){return{status:"loaded",snapshot:{kind:"dependency-saved",documentId:documentIdFromHost("file:///tmp/group-set/eye.nui"),normalizedSource:library.replace("export { Outline }","const Value:point=coordinate(x:0,y:0)\nexport { Outline,Value }"),savedSourceFingerprint:savedSourceFingerprintFromHost("v2")}}}}});
  expect(graph.valid).toBe(true);
  const semantic=analyzeMultiDocumentModuleSemantics(graph);
  expect(semantic.valid).toBe(false);
  const diagnostics=semantic.diagnostics.filter(d=>d.authoredDiagnostic?.code==="geometry-set-public-drawable-unavailable");
  expect(diagnostics).toHaveLength(2);
  expect(diagnostics.map(d=>rootSource.slice(d.location.range.from,d.location.range.to))).toEqual([bad,bad]);
  expect(diagnostics[0]!.location.range.from).not.toBe(diagnostics[1]!.location.range.from);
});

it("preserves authored mirrorCopy line type/style/order/multiplicity during explicit migration",async()=>{
  const styles=[
    "nui 1","style Red {","color: #aa1122,","width: 3px,","}",
    "style Blue {","color: #2244cc,","width: 5px,","}"
  ];
  const shapes=[
    "line A[Red] = segment(start:(10,1),end:(15,1))",
    "line B[Blue] = polyline(points:[(20,2),(25,2),(25,5)],closed:false)"
  ];
  const legacy=[...styles,"group Half {",...shapes,"}",
    "line Preview=mirrorCopy(axis1:(0,0),axis2:(0,10),baseLines:[Half,Half::A])"].join("\n");
  const migrated=[...styles,"namespace Half {",...shapes,"}","group Set=Half::*",
    // A repeated legacy selector is a sequence, not a set; keep its explicit
    // occurrence in migration instead of silently dropping it.
    "line Preview=mirrorCopy(axis1:(0,0),axis2:(0,10),baseLines:[Half::A,Half::B,Half::A])",
    "group All=[Set,Preview]"].join("\n");
  const binary=inject("rustStdioParityBinaryPath");
  if(typeof binary!=="string")throw Error("Missing native evaluator");
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  const summaries=[];
  try{
    expect(compileDslDocument(legacy).diagnostics.some(d=>d.code==="namespace-group-block-retired")).toBe(true);
    {
      const compiled=compileDslDocument(migrated);
      expect(compiled.diagnostics).toEqual([]);
      const {elements,evaluationLimitIndex}=compiled.document!;
      const previewId=elements.find(e=>e.name==="Preview")!.id;
      const options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex});
      const prepared=prepareRustEvaluation(elements,options);
      expect(prepared.rustEligible).toBe(true);
      for(const result of [evaluateElements(elements,options),await evaluatePreparedRust(prepared,rust.evaluateInput)]){
        expect(result.errors).toEqual([]);
        const groups=result.mirrorCopyPreviews?.get(previewId)?.groups;
        expect(groups?.map(g=>g.segments[0]?.start.x)).toEqual([-10,-20,-10]);
        if(!groups)throw Error("missing preview");
        summaries.push(groups.map(({sourceElementId,...group})=>({...group,source:elements.find(e=>e.id===sourceElementId)?.name})));
        {
          const namespace=compiled.sourceLexicalNamespace!;
          const group=namespace.allDeclarations.find(d=>d.kind==="geometrySet"&&d.name==="All")!;
          const all=selectGeometrySetOccurrences(selectGeometrySetTemplates(compiled,{groupStatementId:group.statementId,instancePath:[]}),result);
          expect(all.status==="ready"&&all.members.map(m=>elements.find(e=>e.id===m.elementId)?.name)).toEqual(["A","B","Preview"]);
        }
      }
    }
    for(const summary of summaries)expect(summary).toEqual(summaries[0]);
  }finally{await rust.dispose();}
});

it("selects the exact repeated descendants of nested Module instances, not their template IDs",async()=>{
  const source=[
    "nui 1",
    "module Inner(width:number) {","point P=coordinate(x:width,y:0)","}",
    "module Outer(base:number) {","namespace Part {",
    "for i in range(min:1,max:2,step:1) {","instance Nested=Inner(width:base+i)","}",
    "if (false) {","point Hidden=coordinate(x:999,y:0)","}","}",
    "group Local=Part::*","}",
    "namespace Container {","instance First=Outer(base:10)","instance Second=Outer(base:20)","}",
    "group All=Container::*","group Explicit=[Container::First,Container::Second]","group Empty=[]",
    "point P=coordinate(x:99,y:0)"
  ].join("\n");
  const compiled=compileDslDocument(source,{namespaceTransition:true});
  expect(compiled.diagnostics).toEqual([]);
  const {elements,evaluationLimitIndex}=compiled.document!;
  const group=(name:string)=>compiled.sourceLexicalNamespace!.allDeclarations.find(d=>d.kind==="geometrySet"&&d.name===name)!;
  const paths=[...compiled.moduleMaterialization!.originByRuntimeElementId.values()].filter(o=>o.kind==="moduleInstance"&&o.instancePath.length===1).map(o=>o.runtimeInstancePath??o.instancePath);
  expect(paths).toHaveLength(2);
  const options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex});
  const prepared=prepareRustEvaluation(elements,options);
  expect(prepared.rustEligible).toBe(true);
  const binary=inject("rustStdioParityBinaryPath");
  if(typeof binary!=="string")throw Error("Missing native evaluator");
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  try{
    for(const result of [evaluateElements(elements,options),await evaluatePreparedRust(prepared,rust.evaluateInput)]){
      expect(result.errors).toEqual([]);
      const selected=(name:string,instancePath:readonly string[]=[])=>selectGeometrySetOccurrences(selectGeometrySetTemplates(compiled,{
        groupStatementId:group(name).statementId,instancePath
      }),result);
      const ids=(name:string,path:readonly string[]=[])=>{
        const selection=selected(name,path);
        if(selection.status!=="ready")throw Error(JSON.stringify(selection));
        return selection.members.map(m=>m.elementId);
      };
      const all=ids("All");
      expect(all).toEqual(ids("Explicit"));
      expect(all).toEqual([...ids("Local",paths[0]!),...ids("Local",paths[1]!)]);
      expect(new Set(all).size).toBe(4);
      const allOccurrences=selected("All");
      if(allOccurrences.status!=="ready")throw Error("missing occurrence proof");
      for(const member of allOccurrences.members){
        expect(member.generatedOccurrence).toEqual(result.forGroupGeneratedRows?.find(row=>row.generatedElementId===member.elementId));
        expect(member.generatedOccurrence?.occurrencePath).toHaveLength(1);
      }
      expect(all.map(id=>result.computedGeometry.get(id)).map(g=>g?.kind==="point"?g.x:null)).toEqual([11,12,21,22]);
      expect(ids("Empty")).toEqual([]);
      expect(result.computedGeometry.size).toBe(5);
      expect(selected("Local")).toEqual({status:"invalid",reason:"wrongContext"});
    }
  }finally{await rust.dispose();}
});

it("interleaves repeated siblings in wildcard and Module aggregate order, without reordering separate selectors",async()=>{
  const source=[
    "nui 1","module Pair(base:number) {","namespace Shape {",
    "point Before=coordinate(x:base,y:0)",
    "for i in range(min:1,max:2,step:1) {",
    "point A=coordinate(x:base+i*10,y:0)",
    "for j in range(min:1,max:2,step:1) {",
    "point X=coordinate(x:base+i*10+j,y:1)",
    "point Y=coordinate(x:base+i*10+j,y:2)","}",
    "point B=coordinate(x:base+i*10,y:3)","}",
    "point After=coordinate(x:base+30,y:0)","}",
    "group Local=Shape::*","}",
    "namespace N {","point Start=coordinate(x:0,y:0)",
    "for i in range(min:1,max:2,step:1) {","point A=coordinate(x:i,y:0)","point B=coordinate(x:i,y:1)",
    "transformCopy Copy(startPoint:(0,0),endPoint:(0,5),parts:[Part:A])",
    "instance Repeat=Pair(base:200+i*100)","}",
    "instance One=Pair(base:100)","point End=coordinate(x:999,y:0)","}",
    "group Wild=N::*","group Aggregate=[N::One]","group Explicit=[N::End,N::One,N::Start]"
  ].join("\n");
  const compiled=compileDslDocument(source,{namespaceTransition:true});
  expect(compiled.diagnostics).toEqual([]);
  const {elements,evaluationLimitIndex}=compiled.document!;
  const group=(name:string)=>compiled.sourceLexicalNamespace!.allDeclarations.find(d=>d.kind==="geometrySet"&&d.name===name)!;
  const instanceId=elements.find(element=>element.name==="One")!.id;
  const instance=compiled.moduleMaterialization!.originByRuntimeElementId.get(instanceId)!;
  const path=instance.runtimeInstancePath??instance.instancePath;
  const options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex});
  const prepared=prepareRustEvaluation(elements,options);
  expect(prepared.rustEligible).toBe(true);
  const binary=inject("rustStdioParityBinaryPath");
  if(typeof binary!=="string")throw Error("Missing native evaluator");
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  const expectedModule=[[100,0],[110,0],[111,1],[111,2],[112,1],[112,2],[110,3],[120,0],[121,1],[121,2],[122,1],[122,2],[120,3],[130,0]];
  try{
    for(const result of [evaluateElements(elements,options),await evaluatePreparedRust(prepared,rust.evaluateInput)]){
      expect(result.errors).toEqual([]);
      const positions=(name:string,instancePath:readonly string[]=[])=>{
        const selected=selectGeometrySetOccurrences(selectGeometrySetTemplates(compiled,{groupStatementId:group(name).statementId,instancePath}),result);
        if(selected.status!=="ready")throw Error(JSON.stringify(selected));
        return selected.members.map(m=>result.computedGeometry.get(m.elementId)).map(g=>g?.kind==="point"?[g.x,g.y]:null);
      };
      expect(positions("Aggregate")).toEqual(expectedModule);
      expect(positions("Local",path)).toEqual(expectedModule);
      const shifted=(dx:number)=>expectedModule.map(([x,y])=>[x!+dx,y]);
      expect(positions("Wild")).toEqual([[0,0],[1,0],[1,1],[1,5],...shifted(200),[2,0],[2,1],[2,5],...shifted(300),...expectedModule,[999,0]]);
      expect(positions("Explicit")).toEqual([[999,0],...expectedModule,[0,0]]);
    }
  }finally{await rust.dispose();}
});

it.each(["root","example"] as const)("#3302 %s aggregate memberships preserve native saved Graph Group order and split concrete generated Module invocations",async(context)=>{
  const library=[
    "nui 1","export module Piece(X:number) {"," namespace Shape {",
    "  line A=segment(start:(X,10),end:(X+5,10))",
    "  for j in range(min:0,max:1,step:1) {","   line B=segment(start:(X+j*10,20),end:(X+j*10,30))","  }",
    "  const Invisible:point=coordinate(x:X+999,y:999)"," }",
    " group Inside=Shape::*"," export { Out:Shape::A }","}"
  ].join("\n");
  const source=[
    "nui 1",'import "./piece.nui" as lib',...(context==="example"?["example {"]:[]),"namespace Outer {",
    " line Root=segment(start:(0,0),end:(5,0))"," namespace Inner {",
    "  for k in range(min:0,max:1,step:1) {","   instance M=lib::Piece(X:100+k*100)","  }",
    "  instance Single=lib::Piece(X:300)"," }","}",
    "namespace Other {"," namespace Inner {","  line Decoy=segment(start:(1000,1000),end:(1005,1000))"," }","}",
    "group Collection=Outer::*","group Mixed=[Collection,Outer::Root,Outer::Inner::Single.Out]","group Empty=[]",...(context==="example"?["}"]:[])
  ].join("\n");
  const rootId=documentIdFromHost("file:///tmp/3302/main.nui"),libraryId=documentIdFromHost("file:///tmp/3302/piece.nui");
  const root={kind:"root-current" as const,documentId:rootId,normalizedSource:source,sourceRevision:33};
  const graph=await buildMultiDocumentImportGraph({root,namespaceTransition:true,declarationContributors:[moduleDeclarationContributor],
    loader:{async loadSavedDependency(){return{status:"loaded",snapshot:{kind:"dependency-saved",documentId:libraryId,
      normalizedSource:library,savedSourceFingerprint:savedSourceFingerprintFromHost("fixture-3302-v1")}}}}});
  expect(graph.valid).toBe(true);
  const runtime=createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph));
  const artifact=graph.nodes.get(rootId)!.artifact;
  const compiled=compileDslDocument(source,{namespaceTransition:true,sourceRevision:33,preparsed:artifact.parsed,
    assignedStatementIds:artifact.statementIdByStatementIndex,moduleRuntimeContext:runtime});
  expect(compiled.diagnostics).toEqual([]);
  if(!compiled.document)throw Error("Missing current graph geometry");
  const {elements,evaluationLimitIndex}=compiled.document;
  const target=(kind:ContainerMembershipDeclaration["kind"],name:string,saved=false):ContainerMembershipDeclaration=>{
    const documentId=saved?libraryId:rootId;
    const index=saved?runtime.documentFor(libraryId)!.sourceLexicalNamespace:compiled.sourceLexicalNamespace!;
    const rows=index.allDeclarations.filter(row=>row.kind===kind&&row.name===name);
    if(rows.length!==1)throw Error("Missing canonical source identity");
    return {kind,documentId,statementId:rows[0]!.statementId,statementIndex:rows[0]!.statementIndex};
  };
  const aggregate=target("geometrySet","Collection"),mixed=target("geometrySet","Mixed");
  const namespace=target("namespace","Outer"),inside=target("geometrySet","Inside",true),shape=target("namespace","Shape",true);
  const repeated=target("moduleInstance","M"),single=target("moduleInstance","Single");
  const binary=inject("rustStdioParityBinaryPath");
  if(typeof binary!=="string")throw Error("Missing native evaluator");
  const options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex});
  const prepared=prepareRustEvaluation(elements,options);
  expect(prepared.rustEligible).toBe(true);
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  try{
    for(const evaluation of [evaluateElements(elements,options),await evaluatePreparedRust(prepared,rust.evaluateInput)]){
      expect(evaluation.errors).toEqual([]);
      const framesFor=(declaration:ContainerMembershipDeclaration)=>{
        const result=resolveContainerMembershipFrames(selectContainerDeclarationTemplates(compiled,declaration),elements,evaluation);
        if(result.status!=="ready")throw Error(JSON.stringify(result));
        return result.frames;
      };
      const coordinates=(frames:ReturnType<typeof framesFor>)=>frames.map(frame=>frame.members.map(member=>{
        const g=evaluation.computedGeometry.get(member.elementId);
        if(g?.kind!=="line")throw Error("Unexpected fixture geometry");
        return [g.start.x,g.start.y,g.end.x,g.end.y];
      }));
      const calls=[100,200,300].map(x=>[[x,10,x+5,10],[x,20,x,30],[x+10,20,x+10,30]]);
      const expected=[[0,0,5,0],...calls.flat()];
      expect(coordinates(framesFor(aggregate))).toEqual([expected]);
      expect(coordinates(framesFor(mixed))).toEqual([expected]);
      expect(coordinates(framesFor(namespace))).toEqual([expected]);
      expect(coordinates(framesFor(inside))).toEqual(calls);
      expect(coordinates(framesFor(shape))).toEqual(calls);
      expect(coordinates(framesFor(repeated))).toEqual(calls.slice(0,2));
      expect(coordinates(framesFor(single))).toEqual(calls.slice(2));
      expect(framesFor(target("geometrySet","Empty"))).toEqual([]);
      expect(framesFor(namespace)[0]!.owner).toBeUndefined();
      expect(framesFor(repeated).map(frame=>frame.owner?.ordinal)).toEqual([0,1]);
      expect(framesFor(inside).map(frame=>frame.owner?.runtimeElementId)).toEqual([
        ...framesFor(repeated).map(frame=>frame.owner?.runtimeElementId),framesFor(single)[0]!.owner?.runtimeElementId
      ]);
      for(const frame of framesFor(repeated)){
        const row=evaluation.forGroupGeneratedRows?.find(row=>row.generatedElementId===frame.owner?.runtimeElementId);
        expect(row).toBe(frame.owner?.generatedOccurrence);
        expect(row?.elementType).toBe("moduleInstance");
      }

      // The original output-facing Group selector retains its exact ordered
      // member identities and qualified saved-module context.
      const existing=selectGeometrySetOccurrences(selectGeometrySetTemplates(compiled,{
        documentId:rootId,groupStatementId:mixed.statementId,instancePath:[]
      }),evaluation);
      if(existing.status!=="ready")throw Error(existing.reason);
      expect(framesFor(mixed)[0]!.members.map(member=>member.elementId)).toEqual(existing.members.map(member=>member.elementId));
      expect(selectContainerDeclarationTemplates(compiled,{...inside,documentId:rootId})).toMatchObject({status:"invalid"});
      expect(selectContainerDeclarationTemplates(compiled,{...shape,statementIndex:inside.statementIndex})).toMatchObject({status:"invalid"});
      const materialization=compiled.moduleMaterialization!;
      const sourceOwnerRow=materialization.executionStatements.find(row=>row.type==="line"&&row.origin?.sourceDocumentId===libraryId)!;
      const broken={...compiled,moduleMaterialization:{...materialization,
        executionStatements:materialization.executionStatements.filter(row=>row!==sourceOwnerRow)}};
      expect(selectContainerDeclarationTemplates(broken,aggregate)).toMatchObject({status:"invalid"});
    }
  }finally{await rust.dispose();}
});
