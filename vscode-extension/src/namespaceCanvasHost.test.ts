
import { sourceReferenceText } from "../../src/model/moduleSemanticCandidateBoundary";

import { referencePickCandidates, referencePickCandidateForSelectedElement, referencePickCandidateForSelectedGeneratedOccurrence } from "../../src/model/referencePickCandidates";
import { referencePickBrowseTree,visibleReferencePickBrowseRows } from "../../src/vscode/referencePickCandidatePresentation";
import { navigateReferencePickTree } from "../../src/vscode/referencePickTreeNavigation";
import { indexGeneratedCanvasSelection } from "../../src/model/generatedCanvasSelection";
import { canvasReferenceCopyLeavesForCandidate, canvasModuleDefinitionReferenceCopyLeaf } from "../../src/vscode/canvasReferenceCopy";
import { readFileSync } from "node:fs";
import { expect,it,vi } from "vitest";
import { mocks,emitDocumentChange,commandHandlerFor } from "./extensionTestFixture";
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
      expect(current.label).toBe(name);expansions.add(current.id);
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
        .toBe(`Generated[${row.ordinal}]`);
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
    const privateCandidates=referencePickCandidates({compiled,evaluation:ev,target:null,stagedAuthoredMembers:true})
      .filter(row=>tips.some(tip=>tip.elementId===row.elementId));
    expect(privateCandidates).toHaveLength(2);
    expect(privateCandidates.every(row=>row.options.length===0)).toBe(true);
  },undefined,undefined,saved,undefined,{namespaceTransition:true});
});
