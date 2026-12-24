import { mocks, type TestDocument } from "./extensionTestFixture";
import { sourceReferenceText } from "../../src/model/moduleSemanticCandidateBoundary";
import { buildEvaluationOptions } from "../../src/geometry/productionEvaluationContext";
import { realpathSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { evaluationPayloadToResult } from "../../src/geometry/evaluationPayload";
import { documentMeasurementFixture, setupNative } from "./extensionReferencePickNativeFixture";

describe("#2570 S2a registered transformCopy slot command (contract fixture)", () => {
  const sharedMeasurementFixture = (form: "direct" | "alias" | "private") => {
    const measurement = "const Measure:number=pathDistance(path:Parts::Rail,point1:Parts::Rail#start,point2:Parts::Rail#end)";
    return ["nui 1", 'import "./lib.nui" as lib', "module Shape(base:point,len:number) {",
      "point A=from(source:base)", "point B=offset(from:A,dx:len,dy:0)", "point C=offset(from:B,dx:0,dy:5)",
      "point Outside=offset(from:A,dx:2,dy:-8)", "namespace Parts {", "line AB=segment(start:A,end:B)",
      "line BC=segment(start:B,end:C)", "line Rail=join(paths:[AB,BC],closed:false)", "}",
      ...(form === "direct" ? [`export { ${measurement} }`] : [measurement, ...(form === "alias" ? ["export { Measure }"] : [])]),
      "}", "example {", "instance One=Shape(base:(0,0),len:10)", "instance Two=Shape(base:(30,40),len:35)",
      ...(form === "private" ? [] : ["point First=coordinate(x:One.Measure,y:1)", "point Second=coordinate(x:Two.Measure,y:2)"]),
      "instance Saved=lib::Mark()", "}"].join("\n");
  };
  it.each([
    {form:"direct",mode:"valid",ordinal:2},{form:"alias",mode:"valid",ordinal:2},{form:"private",mode:"valid",ordinal:2},
    ...["offpath","wrong-owner","wrong-kind","stale","cancel","noop"].map(mode => ({form:"direct",mode,ordinal:2})),
    {form:"direct",mode:"cancel",ordinal:0},{form:"direct",mode:"cancel",ordinal:1},
  ] as const)("#2916 registered occupied measurement $form $mode $ordinal", async ({form,mode,ordinal}) => {
    const source=sharedMeasurementFixture(form as "direct"|"alias"|"private");
    const values=["Parts::Rail","Parts::Rail#start","Parts::Rail#end"], keys=["path","point1","point2"];
    const old=values[ordinal]!;
    const at=source.indexOf(keys[ordinal]+":"+old,source.indexOf("const Measure"))+keys[ordinal]!.length+1;
    await setupNative(source,at+1,"",async({doc,run,replies,patches,emit,pickListenerCount,waitForPickRetirement,currentCompleted,rust,savedPath,undo})=>{
      const idle=pickListenerCount(); await run();
      const req=await vi.waitFor(()=>{
        const r=replies().findLast(q=>q.type==="referencePickStartRequest");
        if(!r?.graphSnapshot) throw Error("No exact registered measurement Pick");
        return r;
      },{timeout:5000});
      expect(req.mode).toBe("target-bound");
      expect(req.targetProof).toMatchObject({range:{from:at,to:at+old.length},oldText:old});
      const started=req.graphSnapshot!.result;
      if(started.status!=="started") throw Error("missing current measurement candidate proof");
      const spelling=mode==="noop"?old:"B";
      const picked=started.candidateReferences.find(ref=>sourceReferenceText(ref,true)===spelling);
      expect(started.candidateReferences.some(ref=>sourceReferenceText(ref,true)==="Outside")).toBe(false);
      if(mode==="valid"||mode==="noop"||mode==="stale")expect(picked).toBeDefined();
      await emit(started);const retired=waitForPickRetirement(idle);
      if(mode==="cancel"){await emit({...started,status:"canceled"});await retired;}
      else {
        const beforeSaved=await readFile(savedPath,"utf8");
        if(mode==="stale")await writeFile(savedPath,beforeSaved+"\n");
        try { await emit({...started,status:"confirmed",resultKind:"geometry",references:[
          mode==="offpath"?{base:"Outside"}:mode==="wrong-owner"?{base:"Sibling::Rail",pointKey:"end"}:
          mode==="wrong-kind"?{base:"Parts::Rail"}:picked! ]}); await retired; }
        finally {if(mode==="stale")await writeFile(savedPath,beforeSaved);}
      }
      if(mode!=="valid"){expect(patches).toEqual([]);expect(doc.getText()).toBe(source);return;}
      const edited=source.slice(0,at)+spelling+source.slice(at+old.length);
      expect(patches).toEqual([{from:at,to:at+old.length,text:spelling}]);expect(doc.getText()).toBe(edited);
      const completed=await currentCompleted(edited);
      const evaluated=evaluationPayloadToResult(await rust.evaluate(completed.document.elements,
        buildEvaluationOptions({compiledDocument:completed,evaluationLimitIndex:undefined})));
      expect(evaluated.errors).toEqual([]);
      if(form!=="private"){
        expect([...evaluated.computedGeometry.values()].find(g=>g.name==="First")).toMatchObject({x:10,y:1});
        expect([...evaluated.computedGeometry.values()].find(g=>g.name==="Second")).toMatchObject({x:35,y:2});
      }
      await undo();expect(doc.getText()).toBe(source);
    });
  });

  it.each([
    {builtin:"tangentAngle",call:"tangentAngle(path:Parts::Rail,point:Parts::Rail#start)",old:"Parts::Rail#start",next:"C",bad:{base:"Outside"},expected:90},
    {builtin:"lineDistance",call:"lineDistance(C,Parts::AB)",old:"Parts::AB",next:"Parts::BC",bad:{base:"Parts::Rail"},expected:0},
    {builtin:"lineAngle",call:"lineAngle(Parts::AB#end,Parts::BC#start)",old:"Parts::AB#end",next:"Parts::BC#end",bad:{base:"Parts::BC"},expected:0}
  ].flatMap(row=>[false,true].flatMap(saved=>["valid","forged"].map(mode=>({...row,saved,mode})))) )(
    "#2916 registered occupied builtin $builtin saved=$saved $mode",async({builtin,call,old,next,bad,expected,saved,mode})=>{
      let source=sharedMeasurementFixture("direct").replace("pathDistance(path:Parts::Rail,point1:Parts::Rail#start,point2:Parts::Rail#end)",call);
      if(!saved)source=source.replace('import "./lib.nui" as lib\n',"").replace("instance Saved=lib::Mark()\n","");
      const at=source.indexOf(old,source.indexOf("const Measure"));
      await setupNative(source,at+1,"",async({doc,run,replies,patches,emit,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo})=>{
        const idle=pickListenerCount();await run();
        const req=await vi.waitFor(()=>{const r=replies().findLast(q=>q.type==="referencePickStartRequest");
          if(r?.graphSnapshot?.result.status!=="started")throw Error("missing current shared builtin receipt");return r;});
        expect(req.targetProof).toMatchObject({range:{from:at,to:at+old.length},oldText:old});
        const started=req.graphSnapshot!.result;if(started.status!=="started")throw Error("builtin not started");
        const selected=started.candidateReferences.find(ref=>sourceReferenceText(ref,true)===next);expect(selected).toBeDefined();
        expect(started.candidateReferences.some(ref=>sourceReferenceText(ref,true)===sourceReferenceText(bad,true))).toBe(false);
        if(builtin==="lineAngle")expect(started.candidateReferences.every(ref=>ref.pointKey==="start"||ref.pointKey==="end")).toBe(true);
        await emit(started);const retired=waitForPickRetirement(idle);
        await emit({...started,status:"confirmed",resultKind:"geometry",references:[mode==="valid"?selected!:bad]});await retired;
        if(mode==="forged"){expect(patches).toEqual([]);expect(doc.getText()).toBe(source);return;}
        const edited=source.slice(0,at)+next+source.slice(at+old.length);expect(doc.getText()).toBe(edited);expect(patches).toEqual([{from:at,to:at+old.length,text:next}]);
        const compiled=await currentCompleted(edited),evaluated=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
        expect(evaluated.errors).toEqual([]);
        for(const name of ["First","Second"])expect([...evaluated.computedGeometry.values()].find(row=>row.name===name)).toMatchObject({kind:"point",x:expected});
        await undo();expect(doc.getText()).toBe(source);
      });
    });
  it.each((["joined","extract","transformCopy"] as const).flatMap(kind=>[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]].map(order=>({kind,order}))))(
    "#2916 registered shared measurement all-hole $kind $order",async({kind,order})=>{
      const [a,b,c]=order;
      let source=sharedMeasurementFixture("direct").replace("path:Parts::Rail,point1:Parts::Rail#start,point2:Parts::Rail#end",
        "path:<?>,point1:<?>,point2:<?>");
      if(kind!=="joined")source=source.replace("line Rail=join(paths:[AB,BC],closed:false)",
        "line Rail=join(paths:[AB,BC],closed:false)\n"+(kind==="extract"?
          "extract Gen(source:Rail,parts:[Whole:start..end])":"transformCopy Gen(startPoint:A,endPoint:C,parts:[Whole:Rail])"));
      const keys=["path","point1","point2"],picks=kind==="joined"?["Parts::Rail","Parts::Rail#start","B"]:
        ["Parts::Gen.Whole","Parts::Gen.Whole#start","Parts::Gen.Whole#end"];
      const position=(text:string,ordinal:number)=>text.indexOf(keys[ordinal]+":<?>",text.indexOf("const Measure"))+keys[ordinal]!.length+1;
      await setupNative(source,position(source,a!),"<?>",async({doc,editor,run,replies,patches,emit,pickListenerCount,waitForPickRetirement,currentDraftAt,currentCompleted,acknowledge,rust,undo})=>{
        let expected=source;let last:number|undefined;const edits:typeof patches=[];
        for(const ordinal of [a!,b!,c!]){
          const at=position(expected,ordinal),anchor=doc.positionAt(at),active=doc.positionAt(at+3);
          Object.assign(editor.selection,{anchor,active,start:anchor,end:active,isEmpty:false});editor.selections=[editor.selection];await acknowledge();
          const opening=await currentDraftAt(at+1);expect(opening.compiled.document).toBeNull();
          const idle=pickListenerCount();await run();
          const request=await vi.waitFor(()=>{
            const r=replies().findLast(q=>q.type==="referencePickStartRequest");
            if(!r?.graphSnapshot||r.requestId===last)throw Error("missing exact current draft measurement");
            return r;
          },{timeout:5000});last=request.requestId;
          expect(request.mode).toBe("target-bound");
          expect(request.targetProof).toMatchObject({range:{from:at,to:at+3},oldText:"<?>"});
          const started=request.graphSnapshot!.result;if(started.status!=="started")throw Error("draft rejected");
          const selected=started.candidateReferences.find(ref=>sourceReferenceText(ref,true)===picks[ordinal]);
          expect(selected).toBeDefined();
          expect(started.candidateReferences.some(ref=>sourceReferenceText(ref,true)==="Outside")).toBe(false);
          await emit(started);const retired=waitForPickRetirement(idle);
          await emit({...started,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
          expected=expected.slice(0,at)+picks[ordinal]+expected.slice(at+3);edits.push({from:at,to:at+3,text:picks[ordinal]!});
          expect(doc.getText()).toBe(expected);expect(patches).toEqual(edits);
        }
        const compiled=await currentCompleted(expected);
        const evaluation=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,
          buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
        expect(evaluation.errors).toEqual([]);
        expect([...evaluation.computedGeometry.values()].find(g=>g.name==="First")).toMatchObject({x:kind==="joined"?10:15,y:1});
        expect([...evaluation.computedGeometry.values()].find(g=>g.name==="Second")).toMatchObject({x:kind==="joined"?35:40,y:2});
        for(let i=0;i<3;i++)await undo();expect(doc.getText()).toBe(source);
      });
    });
  it.each(["angle","distance","tangentAngle","lineDistance","lineAngle"].flatMap(builtin=>[true,false].flatMap(saved=>[1,2].flatMap(count=>
    [[0,1],[1,0]].map(order=>({builtin,saved,count,order}))))))(
    "#2916 registered whole $builtin saved=$saved count=$count order=$order",async({builtin,saved,count,order})=>{
      let source=sharedMeasurementFixture("direct").replace("pathDistance(path:Parts::Rail,point1:Parts::Rail#start,point2:Parts::Rail#end",builtin==="tangentAngle"?"tangentAngle(path:<?>,point:<?>":builtin+"(<?>,<?>");
      if(!saved)source=source.replace('import "./lib.nui" as lib\n',"").replace("instance Saved=lib::Mark()\n","");
      if(count===1)source=source.replace("instance Two=Shape(base:(30,40),len:35)\n","").replace("point Second=coordinate(x:Two.Measure,y:2)\n","");
      const picks=builtin==="tangentAngle"?["Parts::BC","C"]:builtin==="lineDistance"?["C","Parts::AB"]:builtin==="lineAngle"?["Parts::AB#end","Parts::BC#start"]:["A","C"];
      const valuePosition=(text:string,ordinal:number)=>{
        const start=text.indexOf(builtin+"(",text.indexOf("const Measure"))+builtin.length+1;
        if(builtin==="tangentAngle"){const key=["path","point"][ordinal]!;return text.indexOf(key+":",start)+key.length+1;}
        return ordinal===0?start:text.indexOf(",",start)+1;
      };
      await setupNative(source,valuePosition(source,order[0]!),"<?>",async({doc,editor,run,replies,patches,emit,pickListenerCount,waitForPickRetirement,currentDraftAt,currentCompleted,acknowledge,rust})=>{
        let expected=source;let previous:number|undefined;const edits:typeof patches=[];
        for(const ordinal of order){
          const at=valuePosition(expected,ordinal),anchor=doc.positionAt(at),active=doc.positionAt(at+3);
          Object.assign(editor.selection,{anchor,active,start:anchor,end:active,isEmpty:false});editor.selections=[editor.selection];await acknowledge();
          expect((await currentDraftAt(at+1)).compiled.document).toBeNull();
          const idle=pickListenerCount();await run();
          const request=await vi.waitFor(()=>{const r=replies().findLast(q=>q.type==="referencePickStartRequest");
            if(!r?.graphSnapshot||r.requestId===previous)throw Error("missing typed measurement graph");return r;},{timeout:5000});previous=request.requestId;
          const started=request.graphSnapshot!.result;if(started.status!=="started")throw Error("measurement draft rejected");
          const selected=started.candidateReferences.find(ref=>sourceReferenceText(ref,true)===picks[ordinal]);expect(selected).toBeDefined();
          await emit(started);const retired=waitForPickRetirement(idle);await emit({...started,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
          expected=expected.slice(0,at)+picks[ordinal]+expected.slice(at+3);edits.push({from:at,to:at+3,text:picks[ordinal]!});
          expect(doc.getText()).toBe(expected);expect(patches).toEqual(edits);
        }
        const completed=await currentCompleted(expected);
        const evaluation=evaluationPayloadToResult(await rust.evaluate(completed.document.elements,buildEvaluationOptions({compiledDocument:completed,evaluationLimitIndex:undefined})));
        expect(evaluation.errors).toEqual([]);
        const first=[...evaluation.computedGeometry.values()].find(g=>g.name==="First");
        expect(first?.kind).toBe("point");
        if(first?.kind==="point")expect(first.x).toBeCloseTo(builtin==="angle"?Math.atan2(5,10)*180/Math.PI:builtin==="tangentAngle"||builtin==="lineAngle"?90:builtin==="lineDistance"?5:Math.hypot(10,5),10);
      });
    });

  it.each((["file","example","module"] as const).flatMap(owner=>(owner==="module"?["measurement","valid"]:["measurement","dependent","valid"]).flatMap(mode=>[false,...(mode==="valid"?[true]:[])].map(native=>({owner,mode,native})))))("#2916 registered declared scalar publication $owner $mode native=$native",async({owner,mode,native})=>{
    const source=owner==="module"?sharedMeasurementFixture("direct"):documentMeasurementFixture(owner,"angle",0,true,false).replace("angle(<?>,<?>)","angle(A,C)");
    const old=owner==="module"?"Parts::Rail#end":"A";
    const at=source.indexOf(owner==="module"?"point2:"+old:"angle("+old,source.indexOf("const Measure"))+(owner==="module"?"point2:".length:"angle(".length);
    await setupNative(source,at,old,async({doc,runAndWaitForPickStart,patches,emit,pickListenerCount,waitForPickRetirement,rust,undo,redo})=>{
      const idle=pickListenerCount();const request=await runAndWaitForPickStart();
      const started=request.graphSnapshot!.result;if(started.status!=="started")throw Error("occupied rejected");
      const selected=started.candidateReferences.find(ref=>sourceReferenceText(ref,true)==="B");expect(selected).toBeDefined();
      await emit(started);const retired=waitForPickRetirement(idle);
      let intervened=false;let decoded=false;
      if(mode!=="valid")mocks.evaluateRust=async input=>{
        const result=await rust.evaluateInput(input);
        const measurementIds=input.bindingVersions?.versions.filter(version=>
          (version.initializer as {target?:{name?:string}}|undefined)?.target?.name===(owner==="module"?"pathDistance":"angle")).map(version=>version.bindingId);
        const target=result.computedScalarBindings?.filter(row=>(mode==="dependent"?!measurementIds?.includes(row.bindingId):!measurementIds||measurementIds.includes(row.bindingId))&&row.evaluation.status==="ok"&&
          row.evaluation.value.kind==="number"&&row.evaluation.value.value===(owner==="module"?35:mode==="dependent"?180:90))??[];
        // Actual completed replacement has Measure=90 (or second Module
        // occurrence=35), while the prewrite tuple is independently different.
        if(target.length&&!intervened){
          expect(target).toHaveLength(1);
          const selectedRow=target[0]!;expect(selectedRow.evaluation.type).toEqual({kind:"number"});
          intervened=true;
          const forged={...result,computedScalarBindings:result.computedScalarBindings?.map(row=>
            row.bindingId===selectedRow.bindingId&&row.evaluation.status==="ok"?
              {...row,evaluation:{...row.evaluation,type:{kind:"optional" as const,valueType:{kind:"number" as const}}}}:row)};
          // This publication is internally well-typed and survives the
          // existing raw decoder. It is wrong for the authored declaration.
          expect(evaluationPayloadToResult(forged).computedScalarBindings?.get(selectedRow.bindingId)?.type).toEqual({kind:"optional",valueType:{kind:"number"}});
          decoded=true;return forged;
        }
        return result;
      };
      const wire=mocks.actualNativeRustProcess&&vi.spyOn(mocks.actualNativeRustProcess,"requestWithWireReceipt");
      try{await emit({...started,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;if(native)expect(wire).toHaveBeenCalledTimes(0);}finally{wire?.mockRestore();}
      if(mode!=="valid"){expect(intervened).toBe(true);expect(decoded).toBe(true);expect(patches).toEqual([]);expect(doc.getText()).toBe(source);}
      else{
        expect(patches).toEqual([{from:at,to:at+old.length,text:"B"}]);
        expect(doc.getText()).toBe(source.slice(0,at)+"B"+source.slice(at+old.length));
        const filled=doc.getText();await undo();expect(doc.getText()).toBe(source);if(native){await redo();expect(doc.getText()).toBe(filled);}
      }
    },undefined,undefined,undefined,undefined,native?{nativeTransition:true}:undefined);
  },60000);

  const registeredBuiltinFixtures=[
    {builtin:"angle",roles:["point","point"],picks:["A","C"],expected:Math.atan2(5,12)*180/Math.PI},
    {builtin:"distance",roles:["point","point"],picks:["A","C"],expected:13},
    {builtin:"pathDistance",roles:["path","point","point"],picks:["Rail","Rail#start","B"],expected:12},
    {builtin:"tangentAngle",roles:["path","point"],picks:["BC","C"],expected:90},
    {builtin:"lineDistance",roles:["point","line"],picks:["C","AB"],expected:5},
    {builtin:"lineAngle",roles:["geometryEndpoint","geometryEndpoint"],picks:["AB#end","BC#start"],expected:90}
  ] as const;
  it("#2916 registered builtin matrix covers every geometry-only numeric signature and ordinal",async()=>{
    const {BUILTIN_FUNCTION_DEFINITIONS}=await import("@nuinuicad/nui-language");
    const registry=BUILTIN_FUNCTION_DEFINITIONS.flatMap(fn=>fn.signatures.flatMap((signature,index)=>{
      const roles=signature.parameters.map(parameter=>typeof parameter.type==="string"?parameter.type:parameter.type.kind);
      return signature.returnType.kind==="number"&&roles.length&&roles.every(role=>["point","line","path","geometryEndpoint"].includes(role))
        ?roles.map((role,ordinal)=>[fn.name,index,ordinal,role].join(".")):[];
    }));
    const covered=registeredBuiltinFixtures.flatMap(fixture=>{
      expect(fixture.picks).toHaveLength(fixture.roles.length);
      return fixture.roles.map((role,ordinal)=>[fixture.builtin,0,ordinal,role].join("."));
    });
    expect(new Set(covered).size).toBe(covered.length);
    expect(covered.sort()).toEqual(registry.sort());
  });
  it.each((["file","example"] as const).flatMap(owner=>registeredBuiltinFixtures.flatMap(({builtin,picks,expected:expectedValue})=>[0,1,2].flatMap(depth=>
    [true,false].flatMap(saved=>[false,...(saved&&(owner==="file"?depth===1:depth===2)?[true]:[])].map(native=>({owner,builtin,picks,expectedValue,depth,saved,native,withModule:owner==="example"&&depth===2,order:builtin==="pathDistance"?[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]][depth*2+(saved?0:1)]!:(saved?[0,1]:[1,0])})))))))(
    "#2916 registered document $owner whole $builtin depth=$depth saved=$saved order=$order native=$native",async({owner,builtin,picks,expectedValue,depth,saved,withModule,order,native})=>{
      const source=documentMeasurementFixture(owner,builtin,depth,saved,withModule);
      const valuePosition=(text:string,ordinal:number)=>{
        const start=text.indexOf(builtin+"(",text.indexOf("const Measure"))+builtin.length+1;
        if(builtin==="pathDistance"||builtin==="tangentAngle"){
          const key=(builtin==="pathDistance"?["path","point1","point2"]:["path","point"])[ordinal]!;return text.indexOf(key+":",start)+key.length+1;
        }
        return ordinal===0?start:text.indexOf(",",start)+1;
      };
      await setupNative(source,valuePosition(source,order[0]!),"<?>",async({doc,editor,runAndWaitForPickStart,patches,emit,pickListenerCount,waitForPickRetirement,currentDraftAt,currentCompleted,acknowledge,rust,undo,redo})=>{
        let expected=source;let previous:number|undefined;const edits:typeof patches=[];
        for(const ordinal of order){
          const at=valuePosition(expected,ordinal),anchor=doc.positionAt(at),active=doc.positionAt(at+3);
          Object.assign(editor.selection,{anchor,active,start:anchor,end:active,isEmpty:false});editor.selections=[editor.selection];await acknowledge();
          const draft=await currentDraftAt(at+1);expect(draft.compiled.document).toBeNull();expect(draft.compiled.unassignedReferenceDraft?.measurementSource?.scalarId).toBeDefined();
          const idle=pickListenerCount();const request=await runAndWaitForPickStart();expect(request.requestId).not.toBe(previous);previous=request.requestId;
          const started=request.graphSnapshot!.result;if(started.status!=="started")throw Error("document draft rejected");
          const selected=started.candidateReferences.find(ref=>sourceReferenceText(ref,true)===picks[ordinal]);expect(selected).toBeDefined();
          await emit(started);const retired=waitForPickRetirement(idle);
          const wire=mocks.actualNativeRustProcess&&vi.spyOn(mocks.actualNativeRustProcess,"requestWithWireReceipt");
          try{await emit({...started,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;if(native)expect(wire).toHaveBeenCalledTimes(0);}finally{wire?.mockRestore();}
          expected=expected.slice(0,at)+picks[ordinal]+expected.slice(at+3);edits.push({from:at,to:at+3,text:picks[ordinal]!});
          expect(doc.getText()).toBe(expected);expect(patches).toEqual(edits);
        }
        const completed=await currentCompleted(expected);
        const evaluation=evaluationPayloadToResult(await rust.evaluate(completed.document.elements,buildEvaluationOptions({compiledDocument:completed,evaluationLimitIndex:undefined})));
        expect(evaluation.errors).toEqual([]);
        const reader=[...evaluation.computedGeometry.values()].find(g=>g.name==="Reader");
        expect(reader?.kind).toBe("point");if(reader?.kind==="point")expect(reader.x).toBeCloseTo(2*expectedValue,10);
        for(let undoIndex=0;undoIndex<order.length;undoIndex++)await undo();expect(doc.getText()).toBe(source);if(native){for(let i=0;i<order.length;i++)await redo();expect(doc.getText()).toBe(expected);}
      },undefined,undefined,undefined,undefined,native?{nativeTransition:true}:undefined);
    },60000);

  it.each((["file","example"] as const).flatMap(owner=>["extract","transformCopy","bezier","prefix"].flatMap(kind=>
    [[0,1,2],[2,1,0]].map(order=>({owner,kind,order})))))(
    "#2916 registered static document $owner $kind stages order=$order",async({owner,kind,order})=>{
      let source=documentMeasurementFixture(owner,"pathDistance",1,true,false);
      const rail="line Rail=join(paths:[AB,BC],closed:false)";
      if(kind==="extract")source=source.replace(rail,rail+"\nextract Gen(source:Rail,parts:[Whole:start..end])");
      if(kind==="transformCopy")source=source.replace(rail,rail+"\ntransformCopy Gen(startPoint:A,endPoint:C,parts:[Whole:Rail])");
      if(kind==="bezier")source=source.replace(rail,"curve Rail=bezier(start:A,end:B,startAngle:20,startLength:3,endAngle:0,endLength:3)");
      if(kind==="prefix")source=source.replace(rail,rail+"\nreverse Rail()").replace("point2:<?>)","point2:<?>)\nreverse Rail()");
      const path=kind==="extract"||kind==="transformCopy"?(owner==="example"?"Gen.Whole":"G0::Gen.Whole"):"Rail";
      const picks=[path,path+"#start",path+"#end"];
      const valuePosition=(text:string,ordinal:number)=>{const key=["path","point1","point2"][ordinal]!;
        return text.indexOf(key+":",text.indexOf("const Measure"))+key.length+1;};
      await setupNative(source,valuePosition(source,order[0]!),"<?>",async({doc,editor,run,replies,patches,emit,pickListenerCount,waitForPickRetirement,currentDraftAt,currentCompleted,acknowledge,rust,undo})=>{
        let expected=source;let previous:number|undefined;const edits:typeof patches=[];
        for(const ordinal of order){
          const at=valuePosition(expected,ordinal),anchor=doc.positionAt(at),active=doc.positionAt(at+3);
          Object.assign(editor.selection,{anchor,active,start:anchor,end:active,isEmpty:false});editor.selections=[editor.selection];await acknowledge();
          const draft=await currentDraftAt(at+1);expect(draft.compiled.document).toBeNull();expect(draft.compiled.unassignedReferenceDraft?.measurementSource?.scalarId).toBeDefined();
          const idle=pickListenerCount();await run();
          const request=await vi.waitFor(()=>{const r=replies().findLast(q=>q.type==="referencePickStartRequest");
            if(!r?.graphSnapshot||r.requestId===previous)throw Error("missing typed generated/stage draft");return r;},{timeout:5000});previous=request.requestId;
          const started=request.graphSnapshot!.result;if(started.status!=="started")throw Error("document stage draft rejected");
          const selected=started.candidateReferences.find(ref=>sourceReferenceText(ref,true)===picks[ordinal]);expect(selected).toBeDefined();
          await emit(started);const retired=waitForPickRetirement(idle);await emit({...started,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
          expected=expected.slice(0,at)+picks[ordinal]+expected.slice(at+3);edits.push({from:at,to:at+3,text:picks[ordinal]!});
          expect(doc.getText()).toBe(expected);expect(patches).toEqual(edits);
        }
        const completed=await currentCompleted(expected);
        const evaluation=evaluationPayloadToResult(await rust.evaluate(completed.document.elements,buildEvaluationOptions({compiledDocument:completed,evaluationLimitIndex:undefined})));
        expect(evaluation.errors).toEqual([]);
        const pathGeometry=[...evaluation.computedGeometry.values()].find(geometry=>geometry.name===(path.includes(".")?"Whole":"Rail"));
        if(!pathGeometry||pathGeometry.kind==="point"||pathGeometry.kind==="text"||pathGeometry.kind==="image")throw Error("missing native path");
        const measured=kind==="bezier"?pathGeometry.length:17;
        expect(measured).toBeGreaterThan(12);
        const reader=[...evaluation.computedGeometry.values()].find(g=>g.name==="Reader");
        expect(reader?.kind).toBe("point");if(reader?.kind==="point")expect(reader.x).toBeCloseTo(measured*2,9);
        for(let undoIndex=0;undoIndex<order.length;undoIndex++)await undo();expect(doc.getText()).toBe(source);
      });
    });

  it.each((["file","example"] as const).flatMap(owner=>["occupied","forged-scalar","forged-type","missing-reader","stale-final","offpath","cancel"].map(mode=>({owner,mode}))))(
    "#2916 registered document $owner partial $mode",async({owner,mode})=>{
      const source=documentMeasurementFixture(owner,"pathDistance",1,true,false)
        .replace("path:<?>,point1:<?>,point2:<?>","path:Rail,point1:A,point2:<?>");
      const occupied=mode==="occupied";
      const at=source.indexOf(occupied?"point1:A":"point2:<?>",source.indexOf("const Measure"))+"point1:".length;
      await setupNative(source,at,occupied?"A":"<?>",async({doc,editor,acknowledge,run,replies,patches,emit,pickListenerCount,waitForPickRetirement,currentDraftAt,currentCompleted,rust,savedPath,undo})=>{
        async function choose(name:string,previous?:number){
          const idle=pickListenerCount();await run();
          const request=await vi.waitFor(()=>{const r=replies().findLast(q=>q.type==="referencePickStartRequest");
            if(!r?.graphSnapshot||r.requestId===previous)throw Error("missing current typed draft");return r;},{timeout:5000});
          const started=request.graphSnapshot!.result;if(started.status!=="started")throw Error("partial rejected");
          const selected=started.candidateReferences.find(ref=>sourceReferenceText(ref,true)===name);
          expect(selected).toBeDefined();expect(started.candidateReferences.some(ref=>sourceReferenceText(ref,true)==="Outside")).toBe(false);
          await emit(started);return {started,selected,retired:waitForPickRetirement(idle),request};
        }
        if(occupied){
          const first=await choose("A");expect(first.request.targetProof).toMatchObject({range:{from:at,to:at+1},oldText:"A"});
          await emit({...first.started,status:"confirmed",resultKind:"geometry",references:[first.selected!]});await first.retired;
          expect(patches).toEqual([]);expect(doc.getText()).toBe(source);
          const caret=doc.positionAt(at);Object.assign(editor.selection,{anchor:caret,active:caret,start:caret,end:caret,isEmpty:true});editor.selections=[editor.selection];await acknowledge();
          const next=await choose("B",first.request.requestId);
          await emit({...next.started,status:"confirmed",resultKind:"geometry",references:[next.selected!]});await next.retired;
          const partial=source.slice(0,at)+"B"+source.slice(at+1);expect(doc.getText()).toBe(partial);
          const hole=partial.indexOf("point2:<?>",partial.indexOf("const Measure"))+"point2:".length;
          expect((await currentDraftAt(hole+1)).compiled.document).toBeNull();
          const anchor=doc.positionAt(hole),active=doc.positionAt(hole+3);Object.assign(editor.selection,{anchor,active,start:anchor,end:active,isEmpty:false});editor.selections=[editor.selection];await acknowledge();
          const last=await choose("C",next.request.requestId);
          await emit({...last.started,status:"confirmed",resultKind:"geometry",references:[last.selected!]});await last.retired;
          const final=partial.slice(0,hole)+"C"+partial.slice(hole+3);expect(doc.getText()).toBe(final);
          expect(patches).toEqual([{from:at,to:at+1,text:"B"},{from:hole,to:hole+3,text:"C"}]);
          const completed=await currentCompleted(final);
          const result=evaluationPayloadToResult(await rust.evaluate(completed.document.elements,buildEvaluationOptions({compiledDocument:completed,evaluationLimitIndex:undefined})));
          expect(result.errors).toEqual([]);expect([...result.computedGeometry.values()].find(g=>g.name==="Reader")).toMatchObject({x:10,y:1});
          await undo();await undo();expect(doc.getText()).toBe(source);return;
        }
        const {started,selected,retired}=await choose("B");
        const saved=await readFile(savedPath,"utf8");let intervened=false;let decodedType=false;
        if(mode==="forged-scalar"||mode==="forged-type"||mode==="missing-reader"||mode==="stale-final")mocks.evaluateRust=async input=>{
          const result=await rust.evaluateInput(input);
          const reader=result.computedGeometry.find(g=>g.name==="Reader");
          if(reader&&!intervened){
            expect(result.effectiveEnabledElementIds).toContain(reader.elementId);expect(result.evaluatedElementIds).toContain(reader.elementId);
            intervened=true;
            if(mode==="stale-final")await writeFile(savedPath,saved+"\n");
            else if(mode==="missing-reader")return {...result,computedGeometry:result.computedGeometry.filter(g=>g.elementId!==reader.elementId)};
            else {
              const rows=result.computedScalarBindings?.filter(row=>row.evaluation.status==="ok"&&row.evaluation.value.kind==="number"&&row.evaluation.value.value===12)??[];
              expect(rows).toHaveLength(1);
              const forged={...result,computedScalarBindings:result.computedScalarBindings?.map(row=>row.bindingId===rows[0]!.bindingId&&row.evaluation.status==="ok"&&row.evaluation.value.kind==="number"?
                {...row,evaluation:mode==="forged-type"?{...row.evaluation,type:{kind:"optional" as const,valueType:{kind:"number" as const}}}:
                  {...row.evaluation,value:{kind:"number" as const,value:13}}}:row)};
              if(mode==="forged-type"){
                expect(evaluationPayloadToResult(forged).computedScalarBindings?.get(rows[0]!.bindingId)?.type).toEqual({kind:"optional",valueType:{kind:"number"}});
                decodedType=true;
              }
              return forged;
            }
          }
          return result;
        };
        try{
          if(mode==="cancel")await emit({...started,status:"canceled"});
          else await emit({...started,status:"confirmed",resultKind:"geometry",references:[mode==="offpath"?{base:"Outside"}:selected!]});
          await retired;
          if(mode==="forged-scalar"||mode==="forged-type"||mode==="missing-reader"||mode==="stale-final")expect(intervened).toBe(true);
          if(mode==="forged-type")expect(decodedType).toBe(true);
          expect(patches).toEqual([]);expect(doc.getText()).toBe(source);
        }finally{if(mode==="stale-final")await writeFile(savedPath,saved);}
      });
    });

  it("#2916 registered existing closed path measurement keeps canonical shortest interval",async()=>{
    const source=sharedMeasurementFixture("direct").replace("line Rail=join(paths:[AB,BC],closed:false)",
      "line CA=segment(start:C,end:A)\nline Rail=join(paths:[AB,BC,CA],closed:true)")
      .replace("point1:Parts::Rail#start,point2:Parts::Rail#end","point1:A,point2:B");
    const at=source.indexOf("point2:B",source.indexOf("const Measure"))+"point2:".length;
    await setupNative(source,at,"B",async({doc,run,replies,patches,emit,pickListenerCount,waitForPickRetirement,currentCompleted,rust})=>{
      const idle=pickListenerCount();await run();
      const request=await vi.waitFor(()=>{const r=replies().findLast(q=>q.type==="referencePickStartRequest");
        if(!r?.graphSnapshot)throw Error("missing exact closed measurement");return r;},{timeout:5000});
      const started=request.graphSnapshot!.result;if(started.status!=="started")throw Error("closed rejected");
      const selected=started.candidateReferences.find(ref=>sourceReferenceText(ref,true)==="C");
      expect(selected).toBeDefined();expect(started.candidateReferences.some(ref=>sourceReferenceText(ref,true)==="Outside")).toBe(false);
      await emit(started);const retired=waitForPickRetirement(idle);
      await emit({...started,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
      const edited=source.slice(0,at)+"C"+source.slice(at+1);
      expect(patches).toEqual([{from:at,to:at+1,text:"C"}]);expect(doc.getText()).toBe(edited);
      const completed=await currentCompleted(edited);
      const evaluation=evaluationPayloadToResult(await rust.evaluate(completed.document.elements,buildEvaluationOptions({compiledDocument:completed,evaluationLimitIndex:undefined})));
      expect(evaluation.errors).toEqual([]);
      const first=[...evaluation.computedGeometry.values()].find(g=>g.name==="First");
      expect(first?.kind).toBe("point");if(first?.kind==="point")expect(first.x).toBeCloseTo(Math.hypot(10,5),10);
    });
  });

  it.each(["offpath","wrong-owner","wrong-kind","stale-final","forged-scalar","missing-first-release","missing-second-release","cancel"] as const)(
    "#2916 registered partial measurement refuses %s",async mode=>{
      const source=sharedMeasurementFixture("direct").replace("point2:Parts::Rail#end","point2:<?>");
      const at=source.indexOf("point2:<?>",source.indexOf("const Measure"))+"point2:".length;
      await setupNative(source,at,"<?>",async({doc,run,replies,patches,emit,pickListenerCount,waitForPickRetirement,rust,savedPath})=>{
        const idle=pickListenerCount();await run();
        const request=await vi.waitFor(()=>{const r=replies().findLast(q=>q.type==="referencePickStartRequest");
          if(!r?.graphSnapshot)throw Error("missing partial measurement graph");return r;},{timeout:5000});
        const started=request.graphSnapshot!.result;if(started.status!=="started")throw Error("partial rejected");
        const selected=started.candidateReferences.find(ref=>sourceReferenceText(ref,true)==="Parts::Rail#end");
        expect(selected).toBeDefined();
        expect(started.candidateReferences.some(ref=>sourceReferenceText(ref,true)==="Outside")).toBe(false);
        await emit(started);const retired=waitForPickRetirement(idle);
        const saved=await readFile(savedPath,"utf8");let intervened=false;let removedRelease=false;
        if(mode==="stale-final"||mode==="forged-scalar"||mode==="missing-first-release"||mode==="missing-second-release")mocks.evaluateRust=async input=>{
          const result=await rust.evaluateInput(input);
          const measurements=input.bindingVersions?.versions.filter(version=>
            (version.initializer as {target?:{name?:string}}|undefined)?.target?.name==="pathDistance")??[];
          if(measurements.length===2&&!intervened){
            intervened=true;
            if(mode==="stale-final")await writeFile(savedPath,saved+"\n");
            else if(mode==="missing-first-release"||mode==="missing-second-release"){
              const name=mode==="missing-first-release"?"First":"Second";
              const removed=result.computedGeometry.filter(row=>row.name===name);
              removedRelease=removed.length===1&&result.effectiveEnabledElementIds.includes(removed[0]!.elementId)&&
                result.evaluatedElementIds.includes(removed[0]!.elementId);
              return {...result,computedGeometry:result.computedGeometry.filter(row=>row.name!==name)};
            }else{
              const id=measurements[1]!.bindingId;
              return {...result,computedScalarBindings:result.computedScalarBindings?.map(row=>
                row.bindingId===id&&row.evaluation.status==="ok"&&row.evaluation.value.kind==="number"
                  ?{...row,evaluation:{...row.evaluation,value:{kind:"number",value:row.evaluation.value.value+1}}}:row)};
            }
          }
          return result;
        };
        try{
          if(mode==="cancel")await emit({...started,status:"canceled"});
          else await emit({...started,status:"confirmed",resultKind:"geometry",references:[
            mode==="offpath"?{base:"Outside"}:mode==="wrong-owner"?{base:"Sibling::Rail",pointKey:"end"}:
            mode==="wrong-kind"?{base:"Parts::Rail"}:selected!]});
          await retired;
          if(mode==="stale-final"||mode==="forged-scalar"||mode==="missing-first-release"||mode==="missing-second-release")expect(intervened).toBe(true);
          if(mode==="missing-first-release"||mode==="missing-second-release")expect(removedRelease).toBe(true);
          expect(patches).toEqual([]);expect(doc.getText()).toBe(source);
        }finally{if(mode==="stale-final")await writeFile(savedPath,saved);}
      });
    });

  it("#2916 registered partial occupied reselect, no-op, save/reopen and final one-edit Undo",async()=>{
    const dir=realpathSync(await mkdtemp(join(tmpdir(),"nui-2916-measurement-reopen-")));
    const source=sharedMeasurementFixture("direct").replace("point2:Parts::Rail#end","point2:<?>");
    const old="Parts::Rail#start",at=source.indexOf("point1:"+old,source.indexOf("const Measure"))+"point1:".length;
    let original:TestDocument|undefined;
    try{
      await setupNative(source,at+1,"",async({doc,editor,run,replies,patches,emit,pickListenerCount,waitForPickRetirement,acknowledge,currentDraftAt})=>{
        original=doc;let previous:number|undefined;
        for(const replacement of [old,"B"]){
          const idle=pickListenerCount();await run();
          const request=await vi.waitFor(()=>{const r=replies().findLast(q=>q.type==="referencePickStartRequest");
            if(!r?.graphSnapshot||r.requestId===previous)throw Error("missing occupied partial graph");return r;},{timeout:5000});
          previous=request.requestId;
          expect(request.targetProof).toMatchObject({range:{from:at,to:at+old.length},oldText:old});
          const started=request.graphSnapshot!.result;if(started.status!=="started")throw Error("partial rejected");
          const selected=started.candidateReferences.find(ref=>sourceReferenceText(ref,true)===replacement);expect(selected).toBeDefined();
          await emit(started);const retired=waitForPickRetirement(idle);
          await emit({...started,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
          if(replacement===old){expect(patches).toEqual([]);expect(doc.getText()).toBe(source);
            const caret=doc.positionAt(at+1);Object.assign(editor.selection,{anchor:caret,active:caret,start:caret,end:caret,isEmpty:true});
            editor.selections=[editor.selection];await acknowledge();}
        }
        const saved=source.slice(0,at)+"B"+source.slice(at+old.length);
        expect(patches).toEqual([{from:at,to:at+old.length,text:"B"}]);expect(doc.getText()).toBe(saved);
        const partial=await currentDraftAt(saved.indexOf("point2:<?>",saved.indexOf("const Measure"))+"point2:".length+1);
        expect(partial.compiled.document).toBeNull();
        await writeFile(join(dir,"root.nui"),saved);
      },dir);
      const saved=await readFile(join(dir,"root.nui"),"utf8");
      const hole=saved.indexOf("point2:<?>",saved.indexOf("const Measure"))+"point2:".length;
      await setupNative(saved,hole,"<?>",async({doc,run,replies,patches,emit,pickListenerCount,waitForPickRetirement,currentCompleted,rust,undo})=>{
        expect(doc).not.toBe(original);expect(doc.uri.toString()).toBe(original?.uri.toString());
        const idle=pickListenerCount();await run();
        const request=await vi.waitFor(()=>{const r=replies().findLast(q=>q.type==="referencePickStartRequest");
          if(!r?.graphSnapshot)throw Error("missing saved resumed graph");return r;},{timeout:5000});
        const started=request.graphSnapshot!.result;if(started.status!=="started")throw Error("resume rejected");
        const selected=started.candidateReferences.find(ref=>sourceReferenceText(ref,true)==="Parts::Rail#end");expect(selected).toBeDefined();
        await emit(started);const retired=waitForPickRetirement(idle);
        await emit({...started,status:"confirmed",resultKind:"geometry",references:[selected!]});await retired;
        const final=saved.slice(0,hole)+"Parts::Rail#end"+saved.slice(hole+3);
        expect(patches).toEqual([{from:hole,to:hole+3,text:"Parts::Rail#end"}]);expect(doc.getText()).toBe(final);
        const completed=await currentCompleted(final);
        const evaluated=evaluationPayloadToResult(await rust.evaluate(completed.document.elements,buildEvaluationOptions({compiledDocument:completed,evaluationLimitIndex:undefined})));
        expect(evaluated.errors).toEqual([]);
        expect([...evaluated.computedGeometry.values()].find(g=>g.name==="First")).toMatchObject({x:5,y:1});
        expect([...evaluated.computedGeometry.values()].find(g=>g.name==="Second")).toMatchObject({x:5,y:2});
        await undo();expect(doc.getText()).toBe(saved);
      },dir);
    }finally{await rm(dir,{recursive:true,force:true});}
  });
});
