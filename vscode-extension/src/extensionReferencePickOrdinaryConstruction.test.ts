import { mocks } from "./extensionTestFixture";
import { sourceReferenceText } from "../../src/model/moduleSemanticCandidateBoundary";
import type { ComputedGeometry } from "../../src/types/geometry";
import { buildEvaluationOptions } from "../../src/geometry/productionEvaluationContext";
import { readFile, writeFile } from "node:fs/promises";
import { describe, expect, it, vi } from "vitest";
import { startVscodeReferencePickCanvasSession } from "../../src/vscode/referencePickCanvasSession";
import { evaluationPayloadToResult } from "../../src/geometry/evaluationPayload";
import type { EvaluationPayload } from "../../src/geometry/evaluationPayload";
import { setupNative } from "./extensionReferencePickNativeFixture";
import { structuredCases } from "./extensionReferencePickConstructionCases";

describe("#2570 S2a registered transformCopy slot command (contract fixture)", () => {
  const ordinaryCompletedCases = [
    ["point Work=offset(from:A,dx:3,dy:2)","from","A","C"],
    ["point Work=polar(from:A,angle:45,distance:5)","from","A","C"],
    ["point Work=between(start:A,end:B,ratio:0.4)","start","A","C"],
    ["point Work=between(start:A,end:B,ratio:0.4)","end","B","D"],
    ["point Work=onLine(from:L#start,distance:5)","from","L#start","L#end"],
    ["point Work=intersection(line1:L,line2:Rail)","line1","L","Upper"],
    ["point Work=intersection(line1:L,line2:Rail)","line2","Rail","Right"],
    ["point Work=tangentOffset(line:L,base:Mid,angle:90,distance:4)","line","L","Lcopy"],
    ["point Work=tangentOffset(line:L,base:Mid,angle:90,distance:4)","base","Mid","B"],
    ["point Work=bezierExtremePoint(source:Curve1,direction:90)","source","Curve1","Curve2"],
    ["point Work=bezierBulgePoint(source:Curve1)","source","Curve1","Curve2"],
    ["line Work=segment(start:A,end:B)","start","A","C"],
    ["line Work=segment(start:A,end:B)","end","B","D"],
    ["line Work=polar(start:A,angle:45,length:5)","start","A","C"],
    ["line Work=commonTangent(first:Circle1,second:Circle2,kind:@external,side:@left)","first","Circle1","Circle3"],
    ["line Work=commonTangent(first:Circle1,second:Circle2,kind:@external,side:@left)","second","Circle2","Circle3"],
    ["curve Work=bezier(start:A,end:B,startAngle:45,startLength:5,endAngle:45,endLength:5)","start","A","C"],
    ["curve Work=bezier(start:A,end:B,startAngle:45,startLength:5,endAngle:45,endLength:5)","end","B","D"],
    ["arc Work=arc(center:A,radius:3,start:0,end:180)","center","A","C"],
    ["arc Work=through(point1:A,point2:C,point3:B)","point1","A","New"],
    ["arc Work=through(point1:A,point2:C,point3:B)","point2","C","D"],
    ["arc Work=through(point1:A,point2:C,point3:B)","point3","B","D"],
    ["point Work=from(source:A)","source","A","C"],
    ["line Work=from(source:L)","source","L","Upper"],
    ["path Work=from(source:L)","source","L","Upper"],
    ["line Work=split(source:L,at:Mid)","source","L","Lcopy"],
    ["line Work=split(source:L,at:Mid)","at","Mid","Cut2"],
    ["arc Work=corner(end1:L#end,end2:Right#start,radius:2)","end1","L#end","Lcopy#end"],
    ["arc Work=corner(end1:L#end,end2:Right#start,radius:2)","end2","Right#start","RightCopy#start"],
    ["line Work=mirrorCopy(axis1:A,axis2:C,baseLines:[L])","axis1","A","B"],
    ["line Work=mirrorCopy(axis1:A,axis2:C,baseLines:[L])","axis2","C","D"],
    ['image Work=image(source:"guide.png",origin:A,naturalWidthPx:300,naturalHeightPx:150,sourceDpi:300)',"origin","A","C"],
    ['text Work=label(text:"X",anchor:A,size:3)',"anchor","A","C"]
  ] as const;
  it("#2916 registered ordinary and structured fixture matrices cover every canonical construction reference role",async()=>{
    const {geometryConstructionReferenceInventory,parseDslSnapshot}=await import("@nuinuicad/nui-language");
    const entries=geometryConstructionReferenceInventory();
    const keyFor=(form:string,key:string)=>{
      const normalizedSource="nui 1\n"+form;
      const parsed=parseDslSnapshot({normalizedSource,sourceRevision:1},true);
      const owner=parsed.statements.find(item=>item.kind==="element"&&item.name==="Work");
      if(owner?.kind!=="element")throw Error("Fixture has no typed construction: "+form);
      return [owner.category,owner.construction,key].join(".");
    };
    expect(ordinaryCompletedCases.map(([form,key])=>keyFor(form,key)).sort()).toEqual(entries.filter(item=>!item.structure&&item.role?.multiplicity==="single").map(item=>item.id).sort());
    const structuredKeys={polyline:"points",knot:"intermediates",join:"paths",mirrorCopy:"baseLines",offset:"sources"} as const;
    expect(structuredCases.map(([kind,form])=>keyFor(form,structuredKeys[kind])).sort()).toEqual(entries.filter(item=>item.structure||item.role?.multiplicity==="multiple").map(item=>item.id).sort());
  });
  const ordinaryConstructionFixture=(form:string,group:boolean)=>{
    return ["nui 1",...(group?['import "./lib.nui" as lib',"namespace Outer {","namespace Inside {"]:[]),"point A=coordinate(x:0,y:0)","point B=coordinate(x:50,y:0)",
      "point C=coordinate(x:0,y:20)","point D=coordinate(x:50,y:20)","point Mid=coordinate(x:25,y:0)",
      "point High=coordinate(x:25,y:20)","point New=coordinate(x:10,y:7)","point Cut2=coordinate(x:35,y:0)",
      "line L=segment(start:A,end:B)","line Lcopy=segment(start:A,end:B)","line Upper=segment(start:C,end:D)",
      "line Rail=segment(start:Mid,end:High)","line Right=segment(start:B,end:D)","line RightCopy=segment(start:B,end:D)",
      "curve Curve1=bezier(start:A,end:B,startAngle:90,startLength:8,endAngle:90,endLength:8)",
      "curve Curve2=bezier(start:A,end:B,startAngle:90,startLength:12,endAngle:90,endLength:12)",
      "arc Circle1=arc(center:A,radius:3,start:0,end:360)","arc Circle2=arc(center:B,radius:4,start:0,end:360)",
      "arc Circle3=arc(center:C,radius:2,start:0,end:360)",form,
      ...(form.includes("split(")||form.includes("corner(")?["point Reader=from(source:L#end)","point ReaderCopy=from(source:Lcopy#end)",
        "point RightReader=from(source:Right#start)","const Len:number=L#length"]:[]),
      "point Keep=coordinate(x:17,y:19)",...(group?["}","}"]:[])].join("\n");
  };
  // The root matrix exercises every compiler-registered ordinary role.
  // The per-scope CI contrasts the distinct runtime ownership/publication
  // families; the existing full legacy matrices cover every role × scope.
  // Opt into the entire native cross-product for migration audits.
  const nativeOrdinaryScopedWitnesses=[
    ["offset(","from"],["segment(","start"],["intersection(","line2"],
    ["path Work=from(","source"],["split(","source"],["corner(","end1"],
    ["mirrorCopy(","axis2"],["image(","origin"],["label(","anchor"]
  ] as const;
  const allNativeOrdinaryScopes=process.env.NUINUICAD_PICK_NATIVE_ALL_SCOPES==="1";
  const nativeOrdinaryScopeCases=ordinaryCompletedCases.flatMap(([form,key,old,replacement])=>["occupied","release","blank"].flatMap(mode=>
      ["root",...(allNativeOrdinaryScopes||nativeOrdinaryScopedWitnesses.some(([syntax,role])=>form.includes(syntax)&&key===role)
        ?["namespace","example","file-import","module"]:[])].map(scope=>({form,key,old,replacement,mode,scope}))));
  it("#3012 native ordinary registry covers every role and scoped proof family",()=>{
    expect(nativeOrdinaryScopeCases.filter(row=>row.scope==="root")).toHaveLength(ordinaryCompletedCases.length*3);
    for(const [syntax,role] of nativeOrdinaryScopedWitnesses){
      const matching=ordinaryCompletedCases.filter(([form,key])=>form.includes(syntax)&&key===role);
      expect(matching).toHaveLength(1);
      for(const scope of ["namespace","example","file-import","module"])
        expect(nativeOrdinaryScopeCases.filter(row=>row.scope===scope&&row.form===matching[0]?.[0]&&row.key===role)).toHaveLength(3);
    }
  });
  it.each(nativeOrdinaryScopeCases)(
    "#3012 actual native ordinary $mode $scope $form $key",async({form,key,old,replacement,mode,scope})=>{
      const complete=scope==="root"||scope==="namespace"?ordinaryConstructionFixture(form,scope==="namespace"):ordinaryOccurrenceFixture(form,scope);
      const from=complete.indexOf(key+":"+old,complete.indexOf(" Work"))+key.length+1;
      const previous=mode==="release"?"<?>":mode==="blank"?"":old;
      const raw=complete.slice(0,from)+previous+complete.slice(from+old.length);
      await setupNative(raw,from,previous,async({doc,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo,redo})=>{
        const idle=pickListenerCount(),request=await runAndWaitForPickStart();
        const pick=request.graphSnapshot?.result;
        if(pick?.status!=="started")throw Error("Missing native ordinary graph");
        const selected=pick.candidateReferences.find(ref=>sourceReferenceText(ref,true)===replacement);
        if(!selected)throw Error("Missing candidate "+replacement);
        const wire=vi.spyOn(mocks.actualNativeRustProcess!,"requestWithWireReceipt");
        const retired=waitForPickRetirement(idle);await emit(pick);
        await emit({...pick,status:"confirmed",resultKind:"geometry",references:[selected]});await retired;
        expect(wire).toHaveBeenCalledTimes(0);
        const edited=raw.slice(0,from)+replacement+raw.slice(from+previous.length);
        expect(doc.getText()).toBe(edited);
        expect(patches).toHaveLength(1);
        const compiled=await currentCompleted(edited);
        const result=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
        expect(result.errors).toEqual([]);
        await undo();expect(doc.getText()).toBe(raw);
        await redo();expect(doc.getText()).toBe(edited);
        await currentCompleted(edited);
        wire.mockRestore();
      },undefined,undefined,undefined,undefined,{nativeTransition:true});
    },60000
  );

  it.each((["root","namespace","example","module"] as const).flatMap(scope=>["single","collection"].flatMap(kind=>[-2,-1,0,1,2].flatMap(offset=>[false,...(offset===1?[true]:[])].map(multiline=>({scope,kind,offset,multiline}))))))(
    "#3012 canonical whitespace blank $scope $kind caret=$offset multiline=$multiline",async({scope,kind,offset,multiline})=>{
      const field=kind==="single"?"start":"points";
      const form=kind==="single"?(multiline?"line Work=segment(\nstart:  ,\nend:B\n)":"line Work=segment(start:  ,end:B)"):(multiline?"line Work=polyline(\npoints:  \n)":"line Work=polyline(points:  )");
      const raw=scope==="root"||scope==="namespace"?ordinaryConstructionFixture(form,scope==="namespace"):ordinaryOccurrenceFixture(form,scope);
      const first=raw.indexOf(field+":",raw.indexOf(" Work"))+field.length+1,from=multiline&&kind==="collection"?raw.indexOf(")",first):first+2;
      await setupNative(raw,from,"",async({doc,editor,acknowledge,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo,redo})=>{
        const cursor=doc.positionAt(offset===-2?first-field.length-1:first+offset);
        Object.assign(editor.selection,{anchor:cursor,active:cursor,start:cursor,end:cursor,isEmpty:true});editor.selections=[editor.selection];await acknowledge();
        const idle=pickListenerCount(),request=await runAndWaitForPickStart();
        expect(request.targetProof?.range).toEqual({from,to:from});
        const pick=request.graphSnapshot?.result;if(pick?.status!=="started")throw Error("No canonical blank candidate frame");
        const names=kind==="single"?["A"]:["A","B"],refs=names.map(name=>pick.candidateReferences.find(ref=>sourceReferenceText(ref,true)===name));
        expect(refs.every(Boolean)).toBe(true);
        const wire=vi.spyOn(mocks.actualNativeRustProcess!,"requestWithWireReceipt"),retired=waitForPickRetirement(idle);
        try{await emit(pick);await emit({...pick,status:"confirmed",resultKind:"geometry",references:refs.map(ref=>ref!)});await retired;expect(wire).toHaveBeenCalledTimes(0);}finally{wire.mockRestore();}
        const replacement=kind==="single"?"A":"[A, B]",edited=raw.slice(0,from)+replacement+raw.slice(from);
        expect(doc.getText()).toBe(edited);expect(patches).toEqual([{from,to:from,text:replacement}]);
        const compiled=await currentCompleted(edited),result=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
        expect(result.errors).toEqual([]);await undo();expect(doc.getText()).toBe(raw);await redo();expect(doc.getText()).toBe(edited);
      },undefined,undefined,undefined,undefined,{nativeTransition:true});
    },60000);

  it.each((["root","namespace","example","module"] as const).flatMap(scope=>["key","value"].map(caret=>({scope,caret}))))(
    "#3012 occupied sibling is not redirected to whitespace blank $scope $caret",async({scope,caret})=>{
      const form="line Work=segment(start:  ,end:B)";
      const raw=scope==="root"||scope==="namespace"?ordinaryConstructionFixture(form,scope==="namespace"):ordinaryOccurrenceFixture(form,scope);
      const from=raw.indexOf("end:B",raw.indexOf(" Work"))+4,blank=raw.indexOf("start:  ",raw.indexOf(" Work"))+8;
      await setupNative(raw,from,"B",async({doc,editor,acknowledge,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentDraftAt,undo,redo})=>{
        const cursor=doc.positionAt(caret==="key"?from-4:from);
        Object.assign(editor.selection,{anchor:cursor,active:cursor,start:cursor,end:cursor,isEmpty:true});editor.selections=[editor.selection];await acknowledge();
        const idle=pickListenerCount(),request=await runAndWaitForPickStart();
        expect(request.targetProof?.range).toEqual({from,to:from+1});const pick=request.graphSnapshot?.result;
        if(pick?.status!=="started")throw Error("No occupied sibling candidate");
        const ref=pick.candidateReferences.find(ref=>sourceReferenceText(ref,true)==="C");expect(ref).toBeDefined();
        const wire=vi.spyOn(mocks.actualNativeRustProcess!,"requestWithWireReceipt"),retired=waitForPickRetirement(idle);
        try{await emit(pick);await emit({...pick,status:"confirmed",resultKind:"geometry",references:[ref!]});await retired;expect(wire).toHaveBeenCalledTimes(0);}finally{wire.mockRestore();}
        const edited=raw.slice(0,from)+"C"+raw.slice(from+1);
        expect(doc.getText()).toBe(edited);expect(patches).toEqual([{from,to:from+1,text:"C"}]);
        await currentDraftAt(blank);await undo();expect(doc.getText()).toBe(raw);await redo();expect(doc.getText()).toBe(edited);
      },undefined,undefined,undefined,undefined,{nativeTransition:true});
    },60000);

  it.each([false,true].flatMap(namespace=>[0,1].map(caret=>({namespace,caret}))))(
    "#3012 comment preceding continuation blank namespace=$namespace caret=$caret",async({namespace,caret})=>{
      const raw=ordinaryConstructionFixture("line Work=segment(start:  // keep\n  ,end:B)",namespace);
      const first=raw.indexOf("start:  ",raw.indexOf(" Work"))+6,from=raw.indexOf(",",first);
      await setupNative(raw,from,"",async({doc,editor,acknowledge,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,undo,redo})=>{
        const cursor=doc.positionAt(first+caret);
        Object.assign(editor.selection,{anchor:cursor,active:cursor,start:cursor,end:cursor,isEmpty:true});editor.selections=[editor.selection];await acknowledge();
        const idle=pickListenerCount(),request=await runAndWaitForPickStart();
        expect(request.targetProof?.range).toEqual({from,to:from});const pick=request.graphSnapshot?.result;
        if(pick?.status!=="started")throw Error("No comment-adjacent canonical blank");
        const ref=pick.candidateReferences.find(ref=>sourceReferenceText(ref,true)==="A");expect(ref).toBeDefined();
        const wire=vi.spyOn(mocks.actualNativeRustProcess!,"requestWithWireReceipt"),retired=waitForPickRetirement(idle);
        try{await emit(pick);await emit({...pick,status:"confirmed",resultKind:"geometry",references:[ref!]});await retired;expect(wire).toHaveBeenCalledTimes(0);}finally{wire.mockRestore();}
        const edited=raw.slice(0,from)+"A"+raw.slice(from);
        expect(doc.getText()).toBe(edited);expect(patches).toEqual([{from,to:from,text:"A"}]);await currentCompleted(edited);
        await undo();expect(doc.getText()).toBe(raw);await redo();expect(doc.getText()).toBe(edited);
      },undefined,undefined,undefined,undefined,{nativeTransition:true});
    },60000);

  // Real process custody is required for opening/current candidates, not
  // two more full evaluations at Source confirmation.
  it.each(["occupied","release","partial"].flatMap(editState=>
    ["valid","corrupt-opening","replay-opening","corrupt-retained","saved-stale","retired-before-write"].map(mode=>({editState,mode}))))(
    "#3022 native ordinary authoring controls $editState $mode",async({editState,mode})=>{
      const form=editState==="occupied"?"line Work=segment(start:A,end:B)":
        editState==="release"?"line Work=segment(start:<?>,end:B)":"line Work=segment(start:<?>,end:<?>)";
      const raw=ordinaryConstructionFixture(form,true);
      const old=editState==="occupied"?"A":"<?>";
      const from=raw.indexOf("start:"+old,raw.indexOf(" Work"))+6;
      await setupNative(raw,from,old,async({doc,editor,run,replies,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,savedPath,undo,redo})=>{
        const process=mocks.actualNativeRustProcess!,actual=process.requestWithWireReceipt.bind(process);
        const saved=await readFile(savedPath,"utf8");
        const spy=vi.spyOn(process,"requestWithWireReceipt").mockImplementation(async(input,invocation)=>{
          const prior=mode==="replay-opening"?await actual(input,{}):undefined;
          const receipt=await actual(input,invocation);
          if(mode==="corrupt-opening"){
            const row=(receipt.payload as EvaluationPayload).computedGeometry.find(row=>row.kind==="point");
            if(row?.kind!=="point")throw Error("No point publication");
            row.x+=1e-12;
          }
          return prior??receipt;
        });
        try{
          if(mode==="corrupt-opening"||mode==="replay-opening"){
            mocks.showErrorMessage.mockClear();
            await run();
            await vi.waitFor(()=>expect(mocks.showErrorMessage).toHaveBeenCalled(),{timeout:10000});
            expect(replies().filter(message=>message.type==="referencePickStartRequest").some(message=>message.graphSnapshot?.result.status==="started")).toBe(false);
            expect(patches).toEqual([]);expect(doc.getText()).toBe(raw);
            return;
          }
          const idle=pickListenerCount(),request=await runAndWaitForPickStart(),pick=request.graphSnapshot?.result;
          if(pick?.status!=="started")throw Error("Missing native ordinary graph");
          const selected=pick.candidateReferences.find(ref=>sourceReferenceText(ref,true)==="C");
          expect(selected).toBeDefined();expect(spy).toHaveBeenCalledTimes(1);
          if(mode==="corrupt-retained"){
            const receipt=await spy.mock.results[0]!.value;
            const row=(receipt.payload as EvaluationPayload).computedGeometry.find(item=>item.kind==="point");
            if(row?.kind!=="point")throw Error("No point publication");
            row.x+=1e-12;
          }
          spy.mockClear();
          const retired=waitForPickRetirement(idle);await emit(pick);
          let reachedFocus=false;
          if(mode==="retired-before-write"||mode==="saved-stale")mocks.showTextDocument.mockImplementationOnce(async()=>{
            reachedFocus=true;
            if(mode==="retired-before-write")process.dispose();else await writeFile(savedPath,saved+"\n");
            return editor;
          });
          await emit({...pick,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
          expect(spy).not.toHaveBeenCalled();
          if(mode==="retired-before-write"||mode==="saved-stale"){expect(reachedFocus).toBe(true);expect(editor.edit).not.toHaveBeenCalled();}
          expect(doc.getText()).toBe(mode==="valid"?raw.slice(0,from)+"C"+raw.slice(from+old.length):raw);
          expect(patches).toHaveLength(mode==="valid"?1:0);
          if(mode==="valid"){const edited=doc.getText();await undo();expect(doc.getText()).toBe(raw);await redo();expect(doc.getText()).toBe(edited);}
        }finally{
          spy.mockRestore();
          if(mode==="saved-stale")await writeFile(savedPath,saved);
        }
      },undefined,undefined,undefined,undefined,{nativeTransition:true});
    },60000
  );

  it.each(ordinaryCompletedCases.flatMap(([form,key,old,replacement])=>
    [false,true].flatMap(forged=>[false,...(form.includes("offset(from:")||form.includes("onLine(")||form.includes("intersection(")||form.includes("segment(")||form.includes("through(")||form.includes("split(")||form.includes("corner(")||form.includes("mirrorCopy(")||form.includes("label(")?[true]:[])].map(group=>({form,key,old,replacement,forged,group})))
  ))("#2916 completed ordinary source $form $key group=$group forged=$forged",async({form,key,old,replacement,forged,group})=>{
    const raw=ordinaryConstructionFixture(form,group);
    const from=raw.indexOf(key+":"+old,raw.indexOf(" Work"))+key.length+1;
    expect(from).toBeGreaterThan(0);
    await setupNative(raw,from,old,async({doc,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,rust,undo,currentCompleted})=>{
      const compiled=await currentCompleted(raw);
      const evaluation=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
      expect(evaluation.errors).toEqual([]);
      const idle=pickListenerCount();
      const request=await runAndWaitForPickStart();
      const pick=request.graphSnapshot?.result??startVscodeReferencePickCanvasSession({request,compiled,source:{normalizedSource:raw,sourceRevision:compiled.spans.sourceMap.sourceRevision},evaluation,evaluationIsCurrent:true,authoritativeDocumentUri:doc.uri.toString(),authoritativeDocumentVersion:doc.version}).result;
      if(pick.status!=="started")throw Error("Completed ordinary Pick rejected");
      const selected=pick.candidateReferences.find(ref=>sourceReferenceText(ref,true)===replacement);
      expect(selected).toBeDefined();
      const retired=waitForPickRetirement(idle);
      await emit(pick);
      const original=mocks.evaluateRust;
      let calls=0;
      try{
        mocks.evaluateRust=async input=>{
          const real=await rust.evaluateInput(input);
          if(++calls!==2||!forged)return real;
          const id=input.elements.find(element=>element.name==="Work")!.id;
          return {...real,computedGeometry:real.computedGeometry.filter(row=>row.elementId!==id),
            mirrorCopyPreviews:real.mirrorCopyPreviews?.filter(row=>row.elementId!==id)};
        };
        await emit({...pick,status:"confirmed",resultKind:"geometry",references:[selected!]});
        await retired;
        if(forged){
          expect(doc.getText()).toBe(raw);
          expect(patches).toEqual([]);
          expect(calls).toBe(2);
        }else{
          expect(doc.getText()).toBe(raw.slice(0,from)+replacement+raw.slice(from+old.length));
          expect(patches).toHaveLength(1);
          expect(calls).toBe(2);
          await undo();
          expect(doc.getText()).toBe(raw);
        }
      }finally{mocks.evaluateRust=original;}
    });
  });

  it.each(ordinaryCompletedCases.flatMap(([form,key,old,replacement])=>["valid","missing",...(form.includes("split(")||form.includes("corner(")?["retained"]:[])]
    .flatMap(mode=>[false,...(form.includes("offset(from:")||form.includes("split(")||form.includes("corner(")||form.includes("label(")?[true]:[])]
      .map(group=>({form,key,old,replacement,mode,group})))))("#2916 ordinary draft $form $key $mode group=$group",async({form,key,old,replacement,mode,group})=>{
    const complete=ordinaryConstructionFixture(form,group);
    const from=complete.indexOf(key+":"+old,complete.indexOf(" Work"))+key.length+1;
    const raw=complete.slice(0,from)+"<?>"+complete.slice(from+old.length);
    await setupNative(raw,from,"<?>",async({doc,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentDraftAt,rust,undo})=>{
      const graph=await currentDraftAt(from);
      const {ordinaryConstructionDraftSource,queryDslReferencePickTarget}=await import("@nuinuicad/nui-language");
      const target=queryDslReferencePickTarget({source:{normalizedSource:raw,sourceRevision:graph.sourceRevision},position:from,semantic:graph});
      expect(target).toBeDefined();
      expect(ordinaryConstructionDraftSource(graph.compiled,target!)).toMatchObject({label:key});
      if(form.includes("offset(from:")&&mode==="valid"&&!group){
        const markerMap=graph.compiled.graphUnassignedReferenceTargets!;
        const index=target!.sourceAnchor.statementIndex;
        const slots=markerMap.get(index)!;
        const wrong=new Map(markerMap);
        wrong.set(index,[...slots,...slots]);
        expect(ordinaryConstructionDraftSource({...graph.compiled,graphUnassignedReferenceTargets:wrong},target!)).toBeNull();
      }
      const idle=pickListenerCount();
      const req=await runAndWaitForPickStart();
      if(!req.graphSnapshot)throw Error("No exact draft Pick request");
      const pick=req.graphSnapshot!.result;
      const selected=pick.candidateReferences.find(ref=>sourceReferenceText(ref,true)===replacement);
      expect(selected).toBeDefined();
      const retired=waitForPickRetirement(idle);await emit(pick);
      const original=mocks.evaluateRust;let calls=0;
      try{
        mocks.evaluateRust=async input=>{
          const real=await rust.evaluateInput(input);
          if(++calls!==2||mode==="valid")return real;
          if(mode==="retained"){
            const keep=input.elements.find(element=>element.name==="Keep")!.id;
            const change=(row:ComputedGeometry):ComputedGeometry=>row.elementId===keep&&row.kind==="point"?{...row,x:row.x+1e-12}:row;
            return {...real,computedGeometry:real.computedGeometry.map(change),preMutationGeometry:real.preMutationGeometry?.map(change)};
          }
          const id=input.elements.find(element=>element.name==="Work")!.id;
          return {...real,computedGeometry:real.computedGeometry.filter(row=>row.elementId!==id),
            mirrorCopyPreviews:real.mirrorCopyPreviews?.filter(row=>row.elementId!==id)};
        };
        await emit({...pick,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
        expect(calls).toBe(2);
        if(mode!=="valid"){expect(doc.getText()).toBe(raw);expect(patches).toEqual([]);}
        else{
          expect(doc.getText()).toBe(raw.slice(0,from)+replacement+raw.slice(from+3));
          expect(patches).toHaveLength(1);await undo();expect(doc.getText()).toBe(raw);
        }
      }finally{mocks.evaluateRust=original;}
    });
  });

  it.each(["ordinary","mixed"].flatMap(kind=>[false,true].map(reverse=>({kind,reverse}))))("#2916 proof for every partial and final construction marker $kind reverse=$reverse",async({kind,reverse})=>{
    const form=kind==="ordinary"?"line Work=segment(start:<?>,end:<?>)":"line Work=mirrorCopy(axis1:<?>,axis2:C,baseLines:[<?>])";
    const values=kind==="ordinary"?["A","B"]:["A","L"];
    const raw=ordinaryConstructionFixture(form,false);
    const order=reverse?[1,0]:[0,1];
    await setupNative(raw,raw.indexOf("<?>",raw.indexOf(" Work")),"<?>",async({doc,editor,run,replies,emit,patches,pickListenerCount,waitForPickRetirement,currentDraftAt,rust,undo,acknowledge})=>{
      let expected=raw,previous=-1;
      for(let step=0;step<2;step++){
        const ordinal=order[step]!;
        const markers=[...expected.matchAll(/<\?>/gu)].map(match=>match.index!);
        const from=markers[step===0?ordinal:0]!;
        const anchor=doc.positionAt(from),active=doc.positionAt(from+3);
        Object.assign(editor.selection,{anchor,active,start:anchor,end:active,isEmpty:false});editor.selections=[editor.selection];
        await currentDraftAt(from);await acknowledge();
        const idle=pickListenerCount();await run();
        const req=await vi.waitFor(()=>{
          const m=replies().findLast(item=>item.type==="referencePickStartRequest");
          if(!m?.graphSnapshot||m.requestId===previous)throw Error("Missing current construction draft");return m;
        });
        previous=req.requestId;
        const pick=req.graphSnapshot!.result;
        const selected=pick.candidateReferences.find(ref=>sourceReferenceText(ref,true)===values[ordinal]);
        expect(selected).toBeDefined();
        const retired=waitForPickRetirement(idle);await emit(pick);
        const original=mocks.evaluateRust;let calls=0;
        try{mocks.evaluateRust=async input=>{calls++;return rust.evaluateInput(input);};
          await emit({...pick,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
          expect(calls).toBe(2);
        }finally{mocks.evaluateRust=original;}
        expected=expected.slice(0,from)+values[ordinal]+expected.slice(from+3);
        expect(doc.getText()).toBe(expected);expect(patches).toHaveLength(step+1);
      }
      await undo();await undo();expect(doc.getText()).toBe(raw);
    });
  });

  it.each(["ordinary","mirror"].flatMap(kind=>[false,true].map(forged=>({kind,forged}))))("#2916 occupied argument before another marker $kind forged=$forged",async({kind,forged})=>{
    const form=kind==="ordinary"?"line Work=segment(start:A,end:<?>)":"line Work=mirrorCopy(axis1:A,axis2:<?>,baseLines:[L])";
    const key=kind==="ordinary"?"start":"axis1";
    const raw=ordinaryConstructionFixture(form,false);
    const from=raw.indexOf(key+":A",raw.indexOf(" Work"))+key.length+1;
    await setupNative(raw,from,"A",async({doc,run,replies,emit,patches,pickListenerCount,waitForPickRetirement,currentDraftAt,rust,undo})=>{
      const graph=await currentDraftAt(from);
      const {ordinaryConstructionDraftSource,queryDslReferencePickTarget}=await import("@nuinuicad/nui-language");
      const target=queryDslReferencePickTarget({source:{normalizedSource:raw,sourceRevision:graph.sourceRevision},position:from,semantic:graph});
      expect(target).toBeDefined();expect(ordinaryConstructionDraftSource(graph.compiled,target!)).toMatchObject({label:key,state:"occupied"});
      const idle=pickListenerCount();await run();
      const request=await vi.waitFor(()=>{const m=replies().findLast(item=>item.type==="referencePickStartRequest");
        if(!m?.graphSnapshot)throw Error("Missing Pick on occupied argument");return m;});
      const pick=request.graphSnapshot!.result;
      const selected=pick.candidateReferences.find(ref=>sourceReferenceText(ref,true)==="C");
      expect(selected).toBeDefined();
      expect(request.graphSnapshot!.session.draft.draftReferences).toEqual([{base:"A"}]);
      const retired=waitForPickRetirement(idle);await emit(pick);
      const original=mocks.evaluateRust;let calls=0;
      try{mocks.evaluateRust=async input=>{
        const real=await rust.evaluateInput(input);
        if(++calls!==2||!forged)return real;
        const keep=input.elements.find(e=>e.name==="Keep")!.id;
        const change=(row:ComputedGeometry):ComputedGeometry=>row.elementId===keep&&row.kind==="point"?{...row,x:row.x+1e-12}:row;
        return {...real,computedGeometry:real.computedGeometry.map(change),preMutationGeometry:real.preMutationGeometry?.map(change)};
      };
        await emit({...pick,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
        expect(calls).toBe(2);
      }finally{mocks.evaluateRust=original;}
      expect(doc.getText()).toBe(forged?raw:raw.slice(0,from)+"C"+raw.slice(from+1));
      expect(patches).toHaveLength(forged?0:1);
      if(!forged){await undo();expect(doc.getText()).toBe(raw);}
    });
  });

  const ordinaryOccurrenceFixture=(form:string,scope:string)=>{
    const body=ordinaryConstructionFixture(form,false).split("\n").slice(1);
    if(scope==="example")return ["nui 1","example {",...body,"}"].join("\n");
    if(scope==="file-import")return ["nui 1",'import "./lib.nui" as lib',...body,"instance External=lib::Mark()"].join("\n");
    const shifted=body.map(line=>line.replace(/coordinate\(x:(-?\d+)/u,(_,x)=>"coordinate(x:dx+"+x));
    return ["nui 1",'import "./lib.nui" as lib',"module Part(dx:number) {",...shifted,"export { A }","}",
      "example {","instance Demo=Part(dx:0)","instance Sibling=Part(dx:70)","}",
      "namespace Product {","instance OutputCopy=Part(dx:140)","}","instance External=lib::Mark()"].join("\n");
  };
  it.each(ordinaryCompletedCases.flatMap(([form,key,old,replacement])=>["example","file-import","module"].flatMap(scope=>[false,true].map(forged=>({form,key,old,replacement,scope,forged})))))("#2916 ordinary static occurrence $form $key $scope forged=$forged",async({form,key,old,replacement,scope,forged})=>{
    const raw=ordinaryOccurrenceFixture(form,scope);
    const from=raw.indexOf(key+":"+old,raw.indexOf(" Work"))+key.length+1;
    await setupNative(raw,from,old,async({doc,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo})=>{
      const compiled=await currentCompleted(raw);
      const evaluation=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
      expect(evaluation.errors).toEqual([]);
      const idle=pickListenerCount();
      const request=await runAndWaitForPickStart();
      const pick=request.graphSnapshot?.result??startVscodeReferencePickCanvasSession({request,compiled,source:{normalizedSource:raw,sourceRevision:compiled.spans.sourceMap.sourceRevision},evaluation,evaluationIsCurrent:true,authoritativeDocumentUri:doc.uri.toString(),authoritativeDocumentVersion:doc.version}).result;
      if(pick.status!=="started")throw Error("No candidate graph");
      const selected=pick.candidateReferences.find(ref=>sourceReferenceText(ref,true)===replacement);
      expect(selected).toBeDefined();
      const retired=waitForPickRetirement(idle);await emit(pick);
      const original=mocks.evaluateRust;let calls=0;
      try{mocks.evaluateRust=async input=>{
        const real=await rust.evaluateInput(input);
        if(++calls!==2||!forged)return real;
        const id=input.elements.filter(element=>element.name==="Work").at(-1)!.id;
        return {...real,computedGeometry:real.computedGeometry.filter(row=>row.elementId!==id),
          mirrorCopyPreviews:real.mirrorCopyPreviews?.filter(row=>row.elementId!==id)};
      };
        await emit({...pick,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
        expect(calls).toBe(2);
      }finally{mocks.evaluateRust=original;}
      expect(doc.getText()).toBe(forged?raw:raw.slice(0,from)+replacement+raw.slice(from+old.length));
      expect(patches).toHaveLength(forged?0:1);
      if(!forged){await undo();expect(doc.getText()).toBe(raw);}
    });
  });

  it.each(ordinaryCompletedCases.flatMap(([form,key,old,replacement])=>["example","file-import","module"].flatMap(scope=>
    [false,true].map(forged=>({form,key,old,replacement,scope,forged})))))("#2916 ordinary draft occurrence $form $key $scope forged=$forged",async({form,key,old,replacement,scope,forged})=>{
    const complete=ordinaryOccurrenceFixture(form,scope);
    const from=complete.indexOf(key+":"+old,complete.indexOf(" Work"))+key.length+1;
    const raw=complete.slice(0,from)+"<?>"+complete.slice(from+old.length);
    await setupNative(raw,from,"<?>",async({doc,runAndWaitForPickStart,emit,patches,pickListenerCount,waitForPickRetirement,currentDraftAt,rust,undo})=>{
      const graph=await currentDraftAt(from);
      const {ordinaryConstructionDraftSource,queryDslReferencePickTarget}=await import("@nuinuicad/nui-language");
      const target=queryDslReferencePickTarget({source:{normalizedSource:raw,sourceRevision:graph.sourceRevision},position:from,semantic:graph});
      expect(target&&ordinaryConstructionDraftSource(graph.compiled,target)).toMatchObject({label:key});
      const idle=pickListenerCount();
      const request=await runAndWaitForPickStart();
      if(!request.graphSnapshot)throw Error("Missing current occurrence draft");
      const pick=request.graphSnapshot!.result;
      const selected=pick.candidateReferences.find(ref=>sourceReferenceText(ref,true)===replacement);
      expect(selected).toBeDefined();
      const retired=waitForPickRetirement(idle);await emit(pick);
      const original=mocks.evaluateRust;let calls=0;
      try{mocks.evaluateRust=async input=>{
        const real=await rust.evaluateInput(input);
        if(++calls!==2||!forged)return real;
        const id=input.elements.filter(element=>element.name==="Work").at(-1)!.id;
        return {...real,computedGeometry:real.computedGeometry.filter(row=>row.elementId!==id),
          mirrorCopyPreviews:real.mirrorCopyPreviews?.filter(row=>row.elementId!==id)};
      };
        await emit({...pick,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
        expect(calls).toBe(2);
      }finally{mocks.evaluateRust=original;}
      expect(doc.getText()).toBe(forged?raw:raw.slice(0,from)+replacement+raw.slice(from+3));
      expect(patches).toHaveLength(forged?0:1);
      if(!forged){await undo();expect(doc.getText()).toBe(raw);}
    });
  });

  it.each([false,true])("#2916 shared construction does not offer an inactive occurrence draft=%s",async(draft)=>{
    const form=draft?"point Work=offset(from:<?>,dx:3,dy:2)":"point Work=offset(from:A,dx:3,dy:2)";
    const raw=ordinaryOccurrenceFixture(form,"module").replace("point C=coordinate(x:dx+0,y:20)","if(dx < 40) {\npoint C=coordinate(x:dx+0,y:20)\n}").replace("line Upper=segment(start:C,end:D)","line Upper=segment(start:(dx,20),end:D)").replace("arc Circle3=arc(center:C,","arc Circle3=arc(center:(dx,20),");
    const old=draft?"<?>":"A",from=raw.indexOf("from:"+old,raw.indexOf(" Work"))+5;
    await setupNative(raw,from,old,async({run,replies,patches,doc})=>{
      await run();
      const message=await vi.waitFor(()=>{const m=replies().findLast(item=>item.type==="referencePickStartRequest");
        if(!m?.graphSnapshot)throw Error("Missing shared construction Pick");return m;});
      expect(message.graphSnapshot!.result.candidateReferences).toContainEqual({base:"A"});
      expect(message.graphSnapshot!.result.candidateReferences).not.toContainEqual({base:"C"});
      expect(patches).toEqual([]);expect(doc.getText()).toBe(raw);
    });
  });
});
