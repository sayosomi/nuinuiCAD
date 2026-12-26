import { withRegisteredHostProof } from "../../test/registeredHostProof";
import { sourceOwnerForRuntimeElementId,queryDslOutputPreviewRevealSourceTarget,projectDslOutputPreviewRevealRuntimeTarget } from "@nuinuicad/nui-language";
import { buildOutputPlan } from "../../src/output/outputCore";
import { resolveOutputPreviewReveal } from "../../src/output/outputPreviewReveal";
import type { ExtensionToVscodeMessage } from "../../src/vscode/protocol";
import { canvasIdentityOwnerCaptionsFor } from "../../src/model/referencePickPresentationPath";

import { sourceReferenceText } from "../../src/model/moduleSemanticCandidateBoundary";

import { referencePickCandidates, referencePickCandidateForSelectedElement, referencePickCandidateForSelectedGeneratedOccurrence } from "../../src/model/referencePickCandidates";
import { referencePickBrowseTree,visibleReferencePickBrowseRows } from "../../src/vscode/referencePickCandidatePresentation";
import { navigateReferencePickTree } from "../../src/vscode/referencePickTreeNavigation";
import { indexGeneratedCanvasSelection } from "../../src/model/generatedCanvasSelection";
import { canvasReferenceCopyLeavesForCandidate, canvasModuleDefinitionReferenceCopyLeaf, canvasExampleTailPublicCopyLeaves, canvasExampleCopyOccurrenceFor, hostCanvasExampleCopyOccurrenceFor, canvasPartialExampleTailCopyLeaf } from "../../src/vscode/canvasReferenceCopy";
import { readFileSync, writeFileSync } from "node:fs";
import { expect,it,vi } from "vitest";
import { mocks,emitDocumentChange,commandHandlerFor,messageHandlerFor,openOutputPreviewPanelFor,canvasObservationSnapshotFor,publishCanvasObservation } from "./extensionTestFixture";
import { setupNative } from "./extensionReferencePickNativeFixture";
import * as vscode from "vscode";
import { buildEvaluationOptions } from "../../src/geometry/productionEvaluationContext";
import { evaluationPayloadToResult } from "../../src/geometry/evaluationPayload";
import { projectCanvasLayerPresentation } from "../../src/model/canvasLayerPresentation";
import { effectiveCanvasVisibleElementIds } from "../../src/geometry/canvasDrawingBounds";
import { queryRuntimeDeclarationFacts } from "@nuinuicad/nui-language/workspace";

const root=readFileSync("test/fixtures/namespace-canvas/root.nui","utf8");
const library=readFileSync("test/fixtures/namespace-canvas/lib.nui","utf8");

it("#2970 registered Outline and folding use lexical namespaces, not membership or materialization",async()=>{
  const raw=root.replaceAll("\n","\r\n"),caret=raw.indexOf("point Tip")+6;
  await setupNative(raw,caret,"Tip",async({doc,currentCompleted,rust})=>{
    const compiled=await currentCompleted(raw);
    const native=doc as unknown as vscode.TextDocument,token={isCancellationRequested:false} as vscode.CancellationToken;
    const provider=mocks.documentSymbolRegistrations[0]!.provider as vscode.DocumentSymbolProvider;
    const folds=mocks.foldingRegistrations[0]!.provider as vscode.FoldingRangeProvider;
    const symbols=await provider.provideDocumentSymbols(native,token) as vscode.DocumentSymbol[];
    expect(symbols.map(node=>node.name)).toEqual(["Tip","Pattern","Shared","Composite"]);
    const pattern=symbols[1]!;
    let node=pattern;
    for(const [index,name] of ["Pattern","Guide","Seam","Ends","Detail"].entries()){
      expect(node.name).toBe(name);expect(node.kind).toBe(vscode.SymbolKind.Namespace);
      expect(raw.slice(doc.offsetAt(node.selectionRange.start),doc.offsetAt(node.selectionRange.end))).toBe(name);
      if(index<4){expect(node.children).toHaveLength(1);node=node.children[0]!;}
    }
    expect(node.children.map(child=>child.name)).toEqual(["Tip","Axis","Target","Rail","First","Second","for i"]);
    expect(node.children.filter(child=>child.name==="First"||child.name==="Second").map(child=>[child.name,child.detail]))
      .toEqual([["First","instance"],["Second","instance"]]);
    expect(node.children.at(-1)?.children.map(child=>child.name)).toEqual(["Generated"]);
    for(const set of symbols.slice(2)){expect(set.kind).toBe(vscode.SymbolKind.Constant);expect(set.children).toEqual([]);}
    const ranges=await folds.provideFoldingRanges(native,{},token);
    expect(ranges?.length).toBe(6);
    const ev=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,
      buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
    expect(ev.errors).toEqual([]);
    const tips=[...ev.computedGeometry.values()].filter(geometry=>geometry.kind==="point"&&geometry.name==="Tip");
    expect(tips.map(geometry=>geometry.kind==="point"?[geometry.x,geometry.y]:null)).toEqual([[0,10],[0,10],[0,10],[20,10]]);
    expect(new Set(tips.map(geometry=>geometry.elementId)).size).toBe(4);
    const captions=canvasIdentityOwnerCaptionsFor(compiled)!;
    expect(tips.map(tip=>captions.get(tip.elementId)?.filter(segment=>segment.kind==="instance").map(segment=>segment.label)))
      .toEqual([[],[],["First"],["Second"]]);
    expect(captions.get(tips[1]!.elementId)?.map(segment=>segment.kind)).toEqual(Array(5).fill("namespace"));
    const facts=tips.map(geometry=>queryRuntimeDeclarationFacts(compiled,geometry.elementId));
    expect(facts.map(row=>row.status==="ready"?row.facts.lexicalScopes.filter(scope=>scope.kind==="namespace").length:undefined)).toEqual([0,5,5,5]);
    const layer=projectCanvasLayerPresentation({compiledDocument:compiled,elements:compiled.document.elements,evaluation:ev});
    const draft=layer.layers.find(item=>item.name==="Draft")!;
    const off=projectCanvasLayerPresentation({compiledDocument:compiled,elements:compiled.document.elements,evaluation:ev,hiddenLayerIds:new Set([draft.id])});
    const before=effectiveCanvasVisibleElementIds({elements:compiled.document.elements,evaluation:ev,canvasLayerPresentation:layer});
    const after=effectiveCanvasVisibleElementIds({elements:compiled.document.elements,evaluation:ev,canvasLayerPresentation:off});
    const rails=[...ev.computedGeometry.values()].filter(item=>item.name==="Rail");
    expect(rails.map(item=>[before.has(item.elementId),after.has(item.elementId)])).toEqual([[true,false],[true,false],[true,true]]);
    const candidates=referencePickCandidates({compiled,evaluation:ev,target:null,stagedAuthoredMembers:true});

    const hits=tips.flatMap(tip=>{
      const candidate=candidates.find(row=>row.elementId===tip.elementId);
      const option=candidate?.options.find(option=>option.kind==="point"&&option.reference.pointKey===undefined);
      return option?[{candidateElementId:tip.elementId,option}]:[];
    });
    expect(hits).toHaveLength(4);
    const tree=referencePickBrowseTree(hits,true);
    expect(tree.map(node=>node.label)).toEqual(["Tip","Pattern"]);
    let current=tree[1]!;
    const expansions=new Set<string>();
    for(const name of ["Pattern","Guide","Seam","Ends","Detail"]){
      expect(current.label).toBe(name);expect(current.scopeKind).toBe("namespace");expansions.add(current.id);
      if(name!=="Detail"){
        const child=current.children[0];
        if(child?.kind!=="branch")throw Error("Expected namespace branch");
        current=child;
      }
    }
    expect(current.children.map(node=>node.label)).toEqual(["Tip","First","Second"]);
    const first=current.children.find(node=>node.label==="First");
    const second=current.children.find(node=>node.label==="Second");
    if(first?.kind!=="branch"||second?.kind!=="branch")throw Error("Expected public instance branches");
    expect(first.scopeKind).toBe("instance");expect(second.scopeKind).toBe("instance");
    expect(first.children.map(node=>node.label)).toEqual(["Tip"]);
    expect(second.children.map(node=>node.label)).toEqual(["Tip"]);
    for(const child of current.children)if(child.kind==="branch"){expansions.add(child.id);for(const nested of child.children)if(nested.kind==="branch")expansions.add(nested.id);}
    expansions.add(tree[0]!.id);
    const rows=visibleReferencePickBrowseRows(tree,expansions);
    expect(rows.filter(row=>row.node.kind==="leaf").map(row=>row.node.kind==="leaf"?row.node.hit.candidateElementId:null)).toEqual(tips.map(tip=>tip.elementId));
    // Same authorized hits, actual namespace levels and arrow navigation;
    // selecting the leaf resolves the exact runtime occurrence.
    const leaf=rows.find(row=>row.node.kind==="leaf"&&row.node.hit.candidateElementId===tips[2]!.elementId)!;
    const nav=navigateReferencePickTree(rows,{activeId:leaf.node.id,expanded:expansions},"Enter");
    expect(nav?.kind).toBe("activate");
    if(nav?.kind==="activate")expect(nav.node.hit.candidateElementId).toBe(tips[2]!.elementId);

    const prefix="Pattern::Guide::Seam::Ends::Detail";
    const selected = (id:string,eligible:ReadonlySet<string>) => canvasReferenceCopyLeavesForCandidate(
      referencePickCandidateForSelectedElement({compiled,evaluation:ev,selectedElementId:id,
        canvasEligibleElementIds:eligible,singleCanvasCopy:true,stagedAuthoredMembers:true}),true);
    expect(tips.map(tip=>selected(tip.elementId,before).find(leaf=>leaf.kind==="point")?.sourceText))
      .toEqual(["Tip",prefix+"::Tip",prefix+"::First.Tip",prefix+"::Second.Tip"]);
    const secret=[...ev.computedGeometry.values()].filter(item=>item.name==="Secret");
    expect(secret).toHaveLength(2);
    expect(secret.map(item=>selected(item.elementId,before))).toEqual([[],[]]);
    expect(rails.map(item=>selected(item.elementId,after).some(leaf=>leaf.kind==="geometry"))).toEqual([false,false,true]);
    const generated=indexGeneratedCanvasSelection({elements:compiled.document.elements,evaluation:ev,frame:{}});
    expect([...generated.values()].map(row=>row.ordinal)).toEqual([0,1,2]);
    for(const [id,row] of generated){
      const candidate=candidates.find(item=>item.elementId===id);
      const point=candidate?.options.find(option=>option.kind==="point");
      expect(point?.presentationPath?.scopes.map(scope=>scope.label)).toEqual(["Pattern","Guide","Seam","Ends","Detail"]);
      const selected=referencePickCandidateForSelectedGeneratedOccurrence({
        compiled,evaluation:ev,selectedElementId:id,eligibleOccurrences:generated,stagedAuthoredMembers:true});
      expect(selected?.identity.generated?.ordinal).toBe(row.ordinal);
      expect(canvasReferenceCopyLeavesForCandidate(selected,true).find(leaf=>leaf.kind==="point")?.sourceText)
        .toBe(`Pattern::Guide::Seam::Ends::Detail::Generated[${row.ordinal}]`);
    }

    // Provider invalidates its exact source cache on ordinary caller edit.
    const next=raw.replace("namespace Pattern","namespace Pattern2").replaceAll("Pattern::","Pattern2::");
    doc.setSourceText(next);doc.version++;emitDocumentChange(doc);
    await currentCompleted(next);
    const updated=await provider.provideDocumentSymbols(native,token) as vscode.DocumentSymbol[];
    expect(updated[1]?.name).toBe("Pattern2");
    expect(next.slice(doc.offsetAt(updated[1]!.selectionRange.start),doc.offsetAt(updated[1]!.selectionRange.end))).toBe("Pattern2");
  },undefined,undefined,library,undefined,{namespaceTransition:true});
});

it.each(["<?>","Tip"])("#2970 registered Pick selects the exact saved receiver among equal names (%s)",async value=>{
  const raw=root+`point Reader = from(source: ${value})\n`;
  const from=raw.lastIndexOf(value);
  const expectedRef="Pattern::Guide::Seam::Ends::Detail::Second.Tip";
  await setupNative(raw,from,value,async({doc,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentDraftAt,currentCompleted,rust,undo})=>{
    if(value==="<?>")expect((await currentDraftAt(from)).compiled.unassignedReferenceDraft).toBeDefined();
    else expect((await currentCompleted(raw)).diagnostics).toEqual([]);
    const idle=pickListenerCount(),request=await runAndWaitForPickStart(),pick=request.graphSnapshot?.result;
    if(pick?.status!=="started")throw Error("Missing current Pick");
    const ref=pick.candidateReferences.find(candidate=>sourceReferenceText(candidate,true)===expectedRef);
    expect(ref).toBeDefined();
    expect(pick.candidateReferences.some(candidate=>sourceReferenceText(candidate,true)?.includes("Secret"))).toBe(false);
    const retired=waitForPickRetirement(idle);await emit(pick);
    await emit({...pick,status:"confirmed",resultKind:"geometry",references:[ref!]});await retired;
    const expected=raw.slice(0,from)+expectedRef+raw.slice(from+value.length);
    expect(doc.getText()).toBe(expected);
    expect(patches).toEqual([{from,to:from+value.length,text:expectedRef}]);
    const compiled=await currentCompleted(expected);
    const ev=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,
      buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
    expect(ev.errors).toEqual([]);
    expect([...ev.computedGeometry.values()].find(item=>item.name==="Reader")).toMatchObject({kind:"point",x:20,y:10});
    await undo();expect(doc.getText()).toBe(raw);
  },undefined,undefined,library,undefined,{namespaceTransition:true});
});

it("#2970 deep Example tail Copy retains the exact lexical declaration and private definition boundary",async()=>{
  const raw=[ "nui 1",'import "./lib.nui" as lib',"module Own() {",
    ...["A","B","C","D","E"].map(name=>"namespace "+name+" {"),
    "point P = coordinate(x:30, y:40)", ...Array.from({length:5},()=>"}"),"}",
    "example {","instance View = Own()","instance Saved = lib::Marker(dx:90)",
    ...["A","B","C","D","E"].map(name=>"namespace "+name+" {"),
    "point P = coordinate(x:20, y:50)", ...Array.from({length:5},()=>"}"),"}"
  ].join("\n");
  await setupNative(raw,raw.lastIndexOf("point P")+6,"P",async({currentCompleted,rust})=>{
    const compiled=await currentCompleted(raw);
    const ev=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,
      buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
    expect(ev.errors).toEqual([]);
    const points=[...ev.computedGeometry.values()].filter(item=>item.kind==="point"&&item.name==="P");
    expect(points).toHaveLength(2);
    const eligible=new Set(points.map(item=>item.elementId));
    const ordinary=points.find(item=>item.kind==="point"&&item.x===20)!;
    const leaf=canvasReferenceCopyLeavesForCandidate(referencePickCandidateForSelectedElement({
      compiled,evaluation:ev,selectedElementId:ordinary.elementId,canvasEligibleElementIds:eligible,
      singleCanvasCopy:true,stagedAuthoredMembers:true
    }),true);
    expect(leaf).toHaveLength(1);
    expect(leaf[0]).toMatchObject({sourceText:"A::B::C::D::E::P",exampleTailScope:true});
    const privatePoint=points.find(item=>item.kind==="point"&&item.x===30)!;
    expect(canvasModuleDefinitionReferenceCopyLeaf(compiled,privatePoint.elementId)).toMatchObject({
      sourceText:"A::B::C::D::E::P",moduleDefinitionScope:"Own"
    });
  },undefined,undefined,library,undefined,{namespaceTransition:true});
});

it("#2970 registered Reveal maps a deep saved public member to exactly its receiver",async()=>{
  const ref="Pattern::Guide::Seam::Ends::Detail::Second.Tip";
  const raw=root+`point Reader = from(source: ${ref})\n`;
  const caret=raw.lastIndexOf(".Tip")+1;
  await setupNative(raw,caret,"Tip",async({currentCompleted,rust,replies})=>{
    const compiled=await currentCompleted(raw);
    const ev=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,
      buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
    const source= [...ev.computedGeometry.values()].find(item=>item.kind==="point"&&item.name==="Tip"&&item.x===20)!;
    expect(source).toBeDefined();
    await commandHandlerFor("nuinuiCAD.revealInCanvas")!();
    await vi.waitFor(()=>{
      const request=replies().findLast(message=>message.type==="canvasNavigationRequest");
      expect(request).toMatchObject({runtimeProjection:{candidates:[source.elementId]}});
    });
  },undefined,undefined,library,undefined,{namespaceTransition:true});
});

it("#2970 transports distinct nested saved caller captions even when their instances and geometry have equal names",async()=>{
  const raw='nui 1\nimport "./lib.nui" as lib\ninstance First = lib::Outer()\n';
  const saved=["nui 1","module Inner() {","point Tip=coordinate(x:0,y:10)","}",
    "export module Outer() {",
    "namespace A {","namespace B {","instance Same=Inner()","}","}",
    "namespace C {","namespace D {","instance Same=Inner()","}","}","}"].join("\n");
  await setupNative(raw,raw.indexOf("First"),"First",async({currentCompleted,rust})=>{
    const compiled=await currentCompleted(raw);
    const ev=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,
      buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
    expect(ev.errors).toEqual([]);
    const tips=[...ev.computedGeometry.values()].filter(row=>row.kind==="point"&&row.name==="Tip");
    expect(tips).toHaveLength(2);
    const graph=compiled.moduleRuntimeContext!.graph;
    const {canvasRuntimePresentationFor,projectVscodeMultiDocumentCanvasRuntime}=await import("../../src/vscode/multiDocumentRuntimeTransport");
    const snapshot=projectVscodeMultiDocumentCanvasRuntime({graph,compiled,graphRevision:1});
    expect(snapshot).toBeTruthy();
    const runtime=canvasRuntimePresentationFor(JSON.parse(JSON.stringify(snapshot)));
    expect(tips.map(tip=>runtime.identityOwnerPaths?.get(tip.elementId)))
      .toEqual(["First › A › B › Same","First › C › D › Same"]);
    expect(tips.map(tip=>runtime.identityOwnerCaptions?.get(tip.elementId)?.map(segment=>[segment.label,segment.kind])))
      .toEqual([
        [["First","instance"],["A","namespace"],["B","namespace"],["Same","instance"]],
        [["First","instance"],["C","namespace"],["D","namespace"],["Same","instance"]]
      ]);
    const privateCandidates=referencePickCandidates({compiled,evaluation:ev,target:null,stagedAuthoredMembers:true})
      .filter(row=>tips.some(tip=>tip.elementId===row.elementId));
    expect(privateCandidates).toHaveLength(2);
    expect(privateCandidates.every(row=>row.options.length===0)).toBe(true);
  },undefined,undefined,saved,undefined,{namespaceTransition:true});
});

it.each([0,5])("#2970 definition-only Copy inside a static Example at depth %s",async depth=>{
  const names=Array.from({length:depth},(_,i)=>"Call"+i);
  const raw=["nui 1",'import "./lib.nui" as lib',"module Own() {","point P=coordinate(x:30,y:40)","}",
    "example {",...names.map(name=>"namespace "+name+" {"),"instance View=Own()",
    ...names.map(()=>"}"),"instance Saved=lib::Marker(dx:90)","}"].join("\n");
  await setupNative(raw,raw.indexOf("View"),"View",async({currentCompleted,rust})=>{
    const compiled=await currentCompleted(raw);
    const ev=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
    expect(ev.errors).toEqual([]);
    const point=[...ev.computedGeometry.values()].find(item=>item.name==="P")!;
    expect(point).toMatchObject({kind:"point",x:30,y:40});
    expect(canvasModuleDefinitionReferenceCopyLeaf(compiled,point.elementId)).toMatchObject({sourceText:"P",moduleDefinitionScope:"Own"});
    expect(canvasExampleCopyOccurrenceFor(compiled,point.elementId)).toMatchObject({runtimeElementId:point.elementId});
  },undefined,undefined,library,undefined,{namespaceTransition:true});
});

it.each([1,5].flatMap(depth=>[false,true].map(generated=>({depth,generated}))))(
  "#2970 public Example-tail Copy caller and definition depth $depth (generated=$generated)",async({depth,generated})=>{
    const bodyNames=Array.from({length:depth},(_,i)=>"Body"+i);
    const callerNames=Array.from({length:depth},(_,i)=>"Call"+i);
    const operand=bodyNames.join("::")+"::"+(generated?"Copy.Moved":"P");
    const raw=["nui 1",'import "./lib.nui" as lib',"module Own() {",...bodyNames.map(name=>"namespace "+name+" {"),
      "line P=segment(start:(0,30),end:(10,30))",
      ...(generated?["transformCopy Copy(startPoint:(0,30),endPoint:(0,40),parts:[Moved:P])"]:[]),
      ...bodyNames.map(()=>"}"),"export { Out: "+operand+" }","}",
      "example {",...callerNames.map(name=>"namespace "+name+" {"),"instance View=Own()",...callerNames.map(()=>"}"),
      ...(generated?["instance Saved=lib::Marker(dx:90)"]:[]),"}"].join("\n");
    await setupNative(raw,raw.indexOf("View"),"View",async({currentCompleted,rust})=>{
      const compiled=await currentCompleted(raw);
      const ev=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
      expect(ev.errors).toEqual([]);
      const shape=[...ev.computedGeometry.values()].find(item=>item.name===(generated?"Moved":"P"))!;
      expect(shape).toBeDefined();
      const expected=callerNames.join("::")+"::View.Out";
      expect(canvasExampleTailPublicCopyLeaves(compiled,shape,shape.elementId).map(leaf=>leaf.sourceText))
        .toEqual(generated?[expected]:[expected,expected+"#start",expected+"#end"]);
      if(!generated){
        const publication=canvasExampleCopyOccurrenceFor(compiled,shape.elementId);
        expect(publication).toMatchObject({exampleTailPublic:true,runtimeElementId:shape.elementId});
        const {compileFreshCanonicalText}=await import("@nuinuicad/nui-language/document");
        const local=compileFreshCanonicalText(raw,true,true).doc;
        const localShape=local.document.elements.find(row=>row.name==="P");
        // The local frame has an independently reconciled ID; physical
        // receiver/declaration sites must select the sole Host occurrence.
        expect(localShape).toBeDefined();
        expect(hostCanvasExampleCopyOccurrenceFor(local,localShape!.id,[publication!])).toEqual(publication);
      }
    },undefined,undefined,library,undefined,{namespaceTransition:true});
  });

it("#2970 ordinary overlap captions distinguish identical generated part names by their authored head",async()=>{
  const raw=["nui 1",'import "./lib.nui" as lib',"namespace A {","line Rail=segment(start:(0,30),end:(10,30))",
    "transformCopy Left(startPoint:(0,30),endPoint:(0,10),parts:[Part:Rail])",
    "transformCopy Right(startPoint:(0,30),endPoint:(0,10),parts:[Part:Rail])","}","instance Saved=lib::Marker(dx:90)"].join("\n");
  await setupNative(raw,raw.indexOf("Left"),"Left",async({currentCompleted,rust})=>{
    const compiled=await currentCompleted(raw);
    const ev=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
    expect(ev.errors).toEqual([]);
    const parts=[...ev.computedGeometry.values()].filter(item=>item.name==="Part");
    expect(parts).toHaveLength(2);
    const {canvasIdentityOwnerPathsFor}=await import("../../src/model/referencePickPresentationPath");
    const captions=canvasIdentityOwnerPathsFor(compiled);
    expect(parts.map(part=>captions?.get(part.elementId))).toEqual(["A › Left","A › Right"]);
    const kindCaptions=canvasIdentityOwnerCaptionsFor(compiled);
    expect(parts.map(part=>kindCaptions?.get(part.elementId)?.map(segment=>[segment.label,segment.kind])))
      .toEqual([[["A","namespace"],["Left","transformCopy"]],[["A","namespace"],["Right","transformCopy"]]]);
  },undefined,undefined,library,undefined,{namespaceTransition:true});
});

it.each([0,5])("#2970 import-free generated public Example member at depth %s",async depth=>{
  const names=Array.from({length:depth},(_,i)=>"Call"+i);
  const raw=["nui 1","module Own() {","line P=segment(start:(0,30),end:(10,30))",
    "transformCopy Copy(startPoint:(0,30),endPoint:(0,40),parts:[Moved:P])","export { Out: Copy.Moved }","}",
    "example {",...names.map(name=>"namespace "+name+" {"),"instance View=Own()",...names.map(()=>"}"),"}"].join("\n");
  await setupNative(raw,raw.indexOf("View"),"View",async({currentCompleted,rust})=>{
    const compiled=await currentCompleted(raw);
    const ev=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
    expect(ev.errors).toEqual([]);
    const shape=[...ev.computedGeometry.values()].find(item=>item.name==="Moved")!;
    expect(shape).toBeDefined();
    const leaves=canvasReferenceCopyLeavesForCandidate(referencePickCandidateForSelectedElement({
      compiled,evaluation:ev,selectedElementId:shape.elementId,canvasEligibleElementIds:new Set([shape.elementId]),
      singleCanvasCopy:true,stagedAuthoredMembers:true
    }),true);
    const expected=[...names,"View"].join("::")+".Out";
    expect(leaves.some(leaf=>leaf.sourceText===expected)).toBe(true);
  },undefined,undefined,undefined,undefined,{namespaceTransition:true});
});

it("#2970 two same-name generated loops have distinct readable control owners",async()=>{
  const raw=["nui 1","namespace A {","for i in range(min:0,max:2,step:1) {",
    "point P=coordinate(x:10*i,y:30)","}","for j in range(min:0,max:2,step:1) {",
    "point P=coordinate(x:10*j,y:30)","}","}"].join("\n");
  await setupNative(raw,raw.indexOf("point P")+6,"P",async({currentCompleted,rust})=>{
    const compiled=await currentCompleted(raw);
    const ev=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
    expect(ev.errors).toEqual([]);
    const rows=indexGeneratedCanvasSelection({elements:compiled.document.elements,evaluation:ev,frame:{}});
    expect(rows.size).toBe(6);
    const {canvasIdentityOwnerPathsFor}=await import("../../src/model/referencePickPresentationPath");
    const captions=canvasIdentityOwnerPathsFor(compiled);
    const names=[...rows.values()].map(row=>captions?.get(row.templateElementId));
    expect(new Set(names)).toEqual(new Set(["A › for i (L3)","A › for j (L6)"]));
    expect([...rows.values()].map(row=>row.ordinal)).toEqual([0,1,2,0,1,2]);
  },undefined,undefined,undefined,undefined,{namespaceTransition:true});
});


it("#2970 partial graph public segment Copy retains exact static Example owner inside a deep namespace",async()=>{
  const names=["A","B","C","D","E"];
  const body=["G","H","I","J","K"];
  const raw=["nui 1",'import "./lib.nui" as lib',"module Own() {",...body.map(name=>"namespace "+name+" {"),
    "line P=segment(start:(0,30),end:(10,30))",...body.map(()=>"}"),"export { Out: G::H::I::J::K::P }","}",
    "example {",...names.map(name=>"namespace "+name+" {"),"instance View=Own()",...names.map(()=>"}"),
    "namespace Work {","point Anchor=coordinate(x:0,y:0)",
    "transformCopy Copy(startPoint:Anchor,endPoint:Anchor,parts:[Moved:<?>])",
    "point After=from(source:Copy.Moved#start)","}","instance Saved=lib::Marker(dx:90)","}"].join("\n");
  await setupNative(raw,raw.indexOf("<?>"),"<?>",async({currentDraftAt,rust})=>{
    const authored=(await currentDraftAt(raw.indexOf("<?>"))).compiled;
    const projection=authored.unassignedReferenceDraft?.compiled;
    if(!projection?.document||!projection.statementMap)throw Error("Missing independent partial projection");
    const ev=evaluationPayloadToResult(await rust.evaluate(projection.document.elements,
      buildEvaluationOptions({compiledDocument:projection as Parameters<typeof buildEvaluationOptions>[0]["compiledDocument"],evaluationLimitIndex:undefined})));
    expect(ev.errors).toEqual([]);
    const shape=[...ev.computedGeometry.values()].find(item=>item.name==="P");
    expect(shape).toBeDefined();
    expect(canvasPartialExampleTailCopyLeaf(authored,ev,shape!.elementId)).toMatchObject({
      sourceText:"A::B::C::D::E::View.Out",exampleTailScope:true
    });
  },undefined,undefined,library,undefined,{namespaceTransition:true});
});

it("C1: distinguishes a same-named namespace and instance in one exact saved caller path",async()=>{
  const raw=["nui 1",'import "./lib.nui" as lib',"namespace Same {",
    " point Tip=coordinate(x:0,y:10)"," instance Same=lib::Marker(dx:0)","}"].join("\n");
  await setupNative(raw,raw.indexOf("point Tip")+6,"Tip",async({currentCompleted,rust})=>{
    const compiled=await currentCompleted(raw);
    const evaluation=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
    expect(evaluation.errors).toEqual([]);
    const tips=[...evaluation.computedGeometry.values()].filter(g=>g.kind==="point"&&g.name==="Tip");
    expect(tips).toHaveLength(2);
    expect(tips.map(g=>g.kind==="point"?[g.x,g.y]:null)).toEqual([[0,10],[0,10]]);
    const graph=compiled.moduleRuntimeContext!.graph;
    const {canvasRuntimePresentationFor,projectVscodeMultiDocumentCanvasRuntime}=await import("../../src/vscode/multiDocumentRuntimeTransport");
    const snapshot=projectVscodeMultiDocumentCanvasRuntime({graph,compiled,graphRevision:1});
    const runtime=canvasRuntimePresentationFor(JSON.parse(JSON.stringify(snapshot)));
    const first=runtime.identityOwnerCaptions?.get(tips[0]!.elementId),second=runtime.identityOwnerCaptions?.get(tips[1]!.elementId);
    expect(first?.map(segment=>[segment.label,segment.kind])).toEqual([["Same","namespace"]]);
    expect(second?.slice(0,2).map(segment=>[segment.label,segment.kind])).toEqual([["Same","namespace"],["Same","instance"]]);
    expect(first?.[0]?.id).not.toBe(second?.[1]?.id);
    const options=referencePickCandidates({compiled,evaluation,target:null,stagedAuthoredMembers:true});
    const hits=tips.flatMap(tip=>{
      const opt=options.find(candidate=>candidate.elementId===tip.elementId)?.options.find(option=>option.kind==="point"&&option.reference.pointKey===undefined);
      return opt?[{candidateElementId:tip.elementId,option:opt}]:[];
    });
    expect(hits).toHaveLength(2);
    const branch=referencePickBrowseTree(hits,true)[0]!;
    expect(branch).toMatchObject({label:"Same",scopeKind:"namespace"});
    const instance=branch.children.find(child=>child.label==="Same");
    expect(instance).toMatchObject({label:"Same",scopeKind:"instance"});
  },undefined,undefined,library,undefined,{namespaceTransition:true});
});

it("C1 follow-up fixture: actual overlapped generated parts have their authored kind captions",async()=>{
  const raw=readFileSync("test/fixtures/namespace-canvas/c1-kinds.nui","utf8");
  await setupNative(raw,raw.indexOf("point Tip")+6,"Tip",async({currentCompleted,rust})=>{
    const compiled=await currentCompleted(raw);
    const evaluation=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
    expect(evaluation.errors).toEqual([]);
    const parts=[...evaluation.computedGeometry.values()].filter(g=>g.name==="Part");
    expect(parts).toHaveLength(2);
    const captions=canvasIdentityOwnerCaptionsFor(compiled)!;
    expect(parts.map(shape=>captions.get(shape.elementId)?.map(segment=>[segment.label,segment.kind])))
      .toEqual([[["Extracts","namespace"],["Same","extract"]],[["Copies","namespace"],["Same","transformCopy"]]]);
  },undefined,undefined,library,undefined,{namespaceTransition:true});
});

const runIntegratedFixture=async(replaceSavedFor?:"A.Rail"|"B.Rail#end"|"A.Edge#start",reversed=false,interrupt?:"cancel"|"selection")=>{
  const {integratedRevealSource,integratedRevealLibrary,reversedGeneratedPublicLibrary}=await import("../../test/revealCopyIntegratedFixture");
  const name=reversed?"Hem":"Edge";
  const raw=reversed?integratedRevealSource.replaceAll(".Edge",".Hem"):integratedRevealSource;
  const library=reversed?reversedGeneratedPublicLibrary:integratedRevealLibrary;
  return setupNative(raw,raw.indexOf("source:A."+name)+7,"A."+name,async({currentCompleted,doc,editor,panel,replies,rust,patches,savedPath})=>{
    const compiled=await currentCompleted(raw);
    const elements=compiled.document.elements;
    const evaluation=evaluationPayloadToResult(await rust.evaluate(elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
    expect(evaluation.errors).toEqual([]);
    const a= [...evaluation.computedGeometry.values()].find(row=>row.name==="Edge"&&row.kind==="offsetLine"&&row.start?.x===(reversed?20:10))!;
    const b= [...evaluation.computedGeometry.values()].find(row=>row.name==="Edge"&&row.kind==="offsetLine"&&row.start?.x===(reversed?60:50))!;
    const generated=[...evaluation.computedGeometry.values()].find(row=>row.name==="LocalEdge"&&row.kind==="offsetLine")!;
    const tip=[...evaluation.computedGeometry.values()].find(row=>row.name==="Tip"&&row.kind==="point"&&row.x===90)!;
    expect([a?.elementId,b?.elementId,generated?.elementId,tip?.elementId].every(Boolean)).toBe(true);
    expect(new Set([a.elementId,b.elementId,generated.elementId,tip.elementId]).size).toBe(4);
    const sourceEditor=()=>{
      mocks.activeTextEditor=editor;
      mocks.activeTabInput=new mocks.TabInputText(doc.uri);
    };
    const caret=(offset:number)=>{
      sourceEditor();const at=doc.positionAt(offset);
      Object.assign(editor.selection,{anchor:at,active:at,start:at,end:at,isEmpty:true});
      editor.selections=[editor.selection];
    };
    const witnesses=[
      ["source:A."+name,7,"::A."+name,a.elementId],
      ["from:A."+name+"#start",5,"::A."+name+"#start",a.elementId],
      ["from:A."+name+"#end",5,"::A."+name+"#end",a.elementId],
      ["from:B."+name+"#start",5,"::B."+name+"#start",b.elementId],
      ["source:Generated.LocalEdge",7,"::Generated.LocalEdge",generated.elementId],
      ["from:Generated.LocalEdge#start",5,"::Generated.LocalEdge#start",generated.elementId],
      ["from:Generated.LocalEdge#end",5,"::Generated.LocalEdge#end",generated.elementId],
      ["from:Tip",5,"Face::Tip",tip.elementId]
    ] as const;
    for(const [token,offset,copy,id] of replaceSavedFor||interrupt ? [] : witnesses){
      caret(raw.lastIndexOf(token)+offset);
      const previous=replies().filter(message=>message.type==="canvasNavigationRequest").length;
      await commandHandlerFor("nuinuiCAD.revealInCanvas")!();
      await vi.waitFor(()=>{
        const requests=replies().filter(message=>message.type==="canvasNavigationRequest");
        expect(requests).toHaveLength(previous+1);
        expect(requests.at(-1)).toMatchObject({runtimeProjection:{candidates:[id]}});
      });
      sourceEditor();
      mocks.showQuickPick.mockImplementation(async(items:readonly {text?:string}[])=>items.find(item=>item.text===copy));
      const before=mocks.writeReferenceClipboard.mock.calls.length;
      await commandHandlerFor("nuinuiCAD.copySourceGeometryReference")!();
      expect(mocks.writeReferenceClipboard.mock.calls.slice(before)).toEqual([[copy]]);
    }
    // A native graph-backed Canvas Copy request is based on the actual Rust
    // response admitted by this panel, never a fabricated renderer geometry.
    const handle=messageHandlerFor(panel);
    const publication=await vi.waitFor(()=>{
      const found=replies().findLast(message=>message.type==="multiDocumentGraphPublication"&&message.status==="current"&&!!message.canvasRuntime&&!message.canvasRuntime.identityOnly);
      if(found?.type!=="multiDocumentGraphPublication"||found.status!=="current"||!found.canvasRuntime)throw Error("Missing current integrated graph");
      return found;
    });
    const hostDocumentUri=String(publication.graph.rootDocumentId),graphRevision=publication.graph.revision,sourceRevision=publication.graph.rootSource.sourceRevision;
    await handle({type:"rustEvaluationRequest",id:42,input:publication.canvasRuntime!.preparedRustEvaluation.input,canvasGraphIdentity:{documentVersion:doc.version,graphRevision,sourceRevision,hostDocumentUri}});
    expect(replies()).toContainEqual(expect.objectContaining({type:"rustEvaluationResponse",id:42}));
    mocks.activeTabInput=new mocks.TabInputWebview("nuinuiCAD.canvas");
    panel.active=true;
    const railA=[...evaluation.computedGeometry.values()].find(row=>row.kind==="line"&&row.name==="Rail"&&row.start.x===0)!;
    const railB=[...evaluation.computedGeometry.values()].find(row=>row.kind==="line"&&row.name==="Rail"&&row.start.x===40)!;
    const rootTip=[...evaluation.computedGeometry.values()].find(row=>row.kind==="point"&&row.name==="Tip"&&row.x===1)!;
    const hidden=[...evaluation.computedGeometry.values()].filter(row=>row.kind==="offsetLine"&&row.name==="Hidden");
    if(reversed)expect(hidden).toHaveLength(2);
    const canvasCases=[
      [generated,"Generated.LocalEdge"],[generated,"Generated.LocalEdge#start"],[generated,"Generated.LocalEdge#end"],
      [railA,"A.Rail"],[railB,"B.Rail#end"],[rootTip,"Face::Tip"],[tip,"Face::Tip"],[a,"A."+name],[a,"A."+name+"#start"],[a,"A."+name+"#end"],[b,"B."+name],[b,"B."+name+"#start"],[b,"B."+name+"#end"],...hidden.map(row=>[row,null] as const)
    ] as const;
    for(const [index,[subject,copy]] of canvasCases.entries()){
      if(replaceSavedFor && copy!==replaceSavedFor||interrupt&&copy!=="A.Edge#start")continue;
      expect(subject).toBeDefined();
      const owner=sourceOwnerForRuntimeElementId(compiled,subject.elementId)!;
      expect(owner).toBeDefined();
      const generation=index+1;
      // Host-only fixture: publish the normal single-selection observation
      // for the real evaluated shape, as the mounted Canvas does.
      await publishCanvasObservation(panel,{
        ...canvasObservationSnapshotFor(doc.version),compiledDocumentRevision:graphRevision,
        evaluationRevision:42,evaluationRequestRevision:42,
        selectedElementIds:[subject.elementId],
        nativeSelection:{generation,count:1,containsGenerated:false}
      });
      await handle({type:"canvasReferenceCopyProof",generation,incarnationId:panel.incarnationId,identity:{
        generation,incarnationId:panel.incarnationId!,documentVersion:doc.version,hostDocumentUri,normalizedSource:raw,runtimeElementId:subject.elementId,
        graph:{rootDocumentId:hostDocumentUri,graphRevision,sourceRevision,evaluationRequestId:42,sourceStatementId:owner.sourceStatementId,sourceDocumentId:owner.sourceDocumentId??hostDocumentUri,instancePath:owner.origin?.instancePath??[]}
      }});
      const proof=replies().findLast(message=>message.type==="canvasReferenceCopyProofResult"&&message.generation===generation);
      if(proof?.type!=="canvasReferenceCopyProofResult")throw Error("Missing actual Host copy proof");
      if(copy===null){
        expect(proof.leaves).toEqual([]);
        const before=mocks.writeReferenceClipboard.mock.calls.length;
        await commandHandlerFor("nuinuiCAD.copyCanvasReference")!();
        expect(mocks.writeReferenceClipboard.mock.calls).toHaveLength(before);
        continue;
      }
      if(subject===a||subject===b)expect(proof.leaves.map(item=>item.sourceText)).toEqual([(subject===a?"A.":"B.")+name,(subject===a?"A.":"B.")+name+"#start",(subject===a?"A.":"B.")+name+"#end"]);
      const leaf=proof.leaves.find(item=>item.sourceText===copy);
      expect(leaf).toBeDefined();
      if(subject===tip)expect(leaf).toMatchObject({exampleTailScope:true});
      if(subject===rootTip)expect(leaf?.exampleTailScope).toBeUndefined();
      const before=mocks.writeReferenceClipboard.mock.calls.length;
      const start=replies().length;
      await commandHandlerFor("nuinuiCAD.copyCanvasReference")!();
      const open=replies().slice(start).find(message=>message.type==="canvasReferenceCopyOpen");
      if(open?.type!=="canvasReferenceCopyOpen")throw Error("Missing registered Canvas copy invocation");
      await handle({...open,type:"canvasReferenceCopyLeaf",leafKey:leaf!.key});
      expect(replies().slice(start)).toContainEqual(expect.objectContaining({
        type:"canvasReferenceCopyConfirm",requestId:open.requestId,generation,leafKey:leaf!.key
      }));
      if(replaceSavedFor)writeFileSync(savedPath,library.replace("dx:10","dx:20"));
      if(interrupt==="cancel")await handle({...open,type:"canvasReferenceCopyCancel"});
      if(interrupt==="selection"){
        await publishCanvasObservation(panel,{...canvasObservationSnapshotFor(doc.version),compiledDocumentRevision:graphRevision,
          evaluationRevision:42,evaluationRequestRevision:42,selectedElementIds:[],
          nativeSelection:{generation:generation+1,count:0,containsGenerated:false}});
        await handle({type:"canvasReferenceCopyProof",incarnationId:panel.incarnationId!,generation:generation+1,identity:null});
      }
      await handle({...open,type:"canvasReferenceCopyConfirmed",leafKey:leaf!.key});
      expect(mocks.writeReferenceClipboard.mock.calls.slice(before)).toEqual(replaceSavedFor||interrupt?[]:[[copy]]);
      if(replaceSavedFor||interrupt)return {source:doc.getText(),raw,patches};
    }
    if(replaceSavedFor)throw Error("Missing saved Canvas copy case");
    // Output Preview uses the same fixture, actual registered command and
    // document-authoritative request; the exact placed runtime receipt is
    // independently evaluated from that request's offset and real Rust result.
    const out=openOutputPreviewPanelFor(editor);
    const receiveOutput=messageHandlerFor(out);
    await receiveOutput({type:"webviewReady"});
    await receiveOutput({type:"webviewAuthoritativeDocumentReady",documentVersion:doc.version});
    const outReplies=()=>out.webview.postMessage.mock.calls.map(([message])=>message as ExtensionToVscodeMessage);
    const plan=buildOutputPlan({compiledDocument:compiled,output:compiled.document.svgOutputs[0]!,evaluation});
    for(const [token,offset,,id] of witnesses.slice(0,-1)){
      caret(raw.lastIndexOf(token)+offset);
      const previous=outReplies().filter(message=>message.type==="outputPreviewReveal").length;
      await commandHandlerFor("nuinuiCAD.revealInOutputPreview")!();
      const request=await vi.waitFor(()=>{
        const found=outReplies().filter(message=>message.type==="outputPreviewReveal");
        expect(found).toHaveLength(previous+1);
        return found.at(-1)!;
      });
      expect(request.normalizedSourceOffset).toBe(raw.lastIndexOf(token)+offset);
      const query=queryDslOutputPreviewRevealSourceTarget({source:{normalizedSource:raw,sourceRevision:compiled.statementMap.sourceRevision},compiled,position:request.normalizedSourceOffset});
      if(query.status!=="resolved"||query.target.kind!=="semantic")throw Error("Missing exact placement from registered offset");
      const projection=projectDslOutputPreviewRevealRuntimeTarget({target:query.target,compiled,elements,moduleGeometryRuntime:compiled.moduleGeometryRuntime});
      if(projection.status!=="resolved")throw Error("Missing exact placement identity");
      const revealed=resolveOutputPreviewReveal({target:projection.target,elements,plans:[plan],selectedOutputKey:null});
      if(revealed.status!=="resolved")throw Error("Missing real output placement");
      expect(revealed.highlightedDrawables.map(item=>item.elementId)).toEqual(id===a.elementId?[id,id]:[id]);
      await receiveOutput({type:"outputPreviewRevealResult",requestId:request.requestId,documentVersion:doc.version,status:"resolved",outputKey:revealed.outputKey});
    }
    return {source:doc.getText(),raw,patches};
  },undefined,undefined,library,undefined,{namespaceTransition:true});
};

it("#2947 registered four operations share the same saved and generated fixture",withRegisteredHostProof(async()=>{
  const {source,raw,patches}=await runIntegratedFixture();
  expect(source).toBe(raw);expect(patches).toEqual([]);
}));

// A detected change invalidates this Host's graph, so each race owns a fresh publication.
it.each(["A.Rail","B.Rail#end","A.Edge#start"] as const)("#3070 rejects %s replaced after the Canvas confirmation request",async copy=>{
  const {source,raw,patches}=await runIntegratedFixture(copy);
  expect(source).toBe(raw);expect(patches).toEqual([]);
});

it("#3025 public alias and reversed endpoints are exact registered Canvas copy leaves",withRegisteredHostProof(async()=>{
  const {source,raw,patches}=await runIntegratedFixture(undefined,true);
  expect(source).toBe(raw);expect(patches).toEqual([]);
}));

it.each(["selection","cancel"] as const)("#3025 no clipboard after %s invalidates generated path confirmation",async interrupt=>{
  const {source,raw,patches}=await runIntegratedFixture(undefined,false,interrupt);
  expect(source).toBe(raw);expect(patches).toEqual([]);
});

it("#3025 imported generated public alias in a named Example uses its own static tail",withRegisteredHostProof(async()=>{
  const {reversedGeneratedPublicLibrary}=await import("../../test/revealCopyIntegratedFixture");
  const raw=['nui 1','import "./lib.nui" as lib','example {','namespace G {','namespace H {',
    'instance A=lib::Panel(base:(0,0))','}','}','}'].join('\n');
  await setupNative(raw,raw.indexOf('instance A')+9,'A',async({currentCompleted,doc,panel,replies,rust,patches})=>{
    const compiled=await currentCompleted(raw);
    const evaluation=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
    expect(evaluation.errors).toEqual([]);
    const edge=[...evaluation.computedGeometry.values()].find(row=>row.kind==='offsetLine'&&row.name==='Edge')!;
    expect(edge).toMatchObject({start:{x:20,y:0},end:{x:10,y:0}});
    const owner=sourceOwnerForRuntimeElementId(compiled,edge.elementId)!;
    const publication=await vi.waitFor(()=>{
      const found=replies().findLast(message=>message.type==='multiDocumentGraphPublication'&&message.status==='current'&&!!message.canvasRuntime&&!message.canvasRuntime.identityOnly);
      if(found?.type!=='multiDocumentGraphPublication'||found.status!=='current'||!found.canvasRuntime)throw Error('Missing graph');
      return found;
    });
    const hostDocumentUri=String(publication.graph.rootDocumentId),graphRevision=publication.graph.revision,sourceRevision=publication.graph.rootSource.sourceRevision;
    const handle=messageHandlerFor(panel);
    await handle({type:'rustEvaluationRequest',id:42,input:publication.canvasRuntime!.preparedRustEvaluation.input,canvasGraphIdentity:{documentVersion:doc.version,graphRevision,sourceRevision,hostDocumentUri}});
    expect(replies()).toContainEqual(expect.objectContaining({type:'rustEvaluationResponse',id:42}));
    mocks.activeTabInput=new mocks.TabInputWebview('nuinuiCAD.canvas');panel.active=true;
    const generation=1;
    await publishCanvasObservation(panel,{...canvasObservationSnapshotFor(doc.version),compiledDocumentRevision:graphRevision,
      evaluationRevision:42,evaluationRequestRevision:42,selectedElementIds:[edge.elementId],
      nativeSelection:{generation,count:1,containsGenerated:false}});
    await handle({type:'canvasReferenceCopyProof',generation,incarnationId:panel.incarnationId,identity:{generation,incarnationId:panel.incarnationId!,documentVersion:doc.version,hostDocumentUri,normalizedSource:raw,runtimeElementId:edge.elementId,
      graph:{rootDocumentId:hostDocumentUri,graphRevision,sourceRevision,evaluationRequestId:42,sourceStatementId:owner.sourceStatementId,sourceDocumentId:owner.sourceDocumentId??hostDocumentUri,instancePath:owner.origin?.instancePath??[]}}});
    const proof=replies().findLast(message=>message.type==='canvasReferenceCopyProofResult'&&message.generation===generation);
    if(proof?.type!=='canvasReferenceCopyProofResult')throw Error('Missing proof');
    expect(proof.leaves.map(leaf=>leaf.sourceText)).toEqual(['G::H::A.Hem','G::H::A.Hem#start','G::H::A.Hem#end']);
    expect(proof.leaves.every(leaf=>leaf.exampleTailScope)).toBe(true);
    const leaf=proof.leaves[1]!;
    const before=mocks.writeReferenceClipboard.mock.calls.length,start=replies().length;
    await commandHandlerFor('nuinuiCAD.copyCanvasReference')!();
    const open=replies().slice(start).find(message=>message.type==='canvasReferenceCopyOpen');
    if(open?.type!=='canvasReferenceCopyOpen')throw Error('Missing invocation');
    await handle({...open,type:'canvasReferenceCopyLeaf',leafKey:leaf.key});
    await handle({...open,type:'canvasReferenceCopyConfirmed',leafKey:leaf.key});
    expect(mocks.writeReferenceClipboard.mock.calls.slice(before)).toEqual([[leaf.sourceText]]);
    expect(doc.getText()).toBe(raw);expect(patches).toEqual([]);
  },undefined,undefined,reversedGeneratedPublicLibrary,undefined,{namespaceTransition:true});
}));
