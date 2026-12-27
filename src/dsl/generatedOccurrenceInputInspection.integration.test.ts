import {expect,inject,it} from "vitest";
import {compileDslDocument,parseDslSnapshot,queryDslCanvasRevealSourceTarget} from "@nuinuicad/nui-language";
import {isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {proveGeneratedOccurrenceInputSite} from "../../packages/nui-language/src/dsl/dslGeneratedOccurrenceInputProof";
import {parseGeneratedOccurrenceInputInspectionResult,prepareGeneratedOccurrenceInputInspection} from "../geometry/generatedOccurrenceInputInspection";
import {prepareRustEvaluation} from "../geometry/rustEvaluationRunner";
import {buildEvaluationOptions} from "../geometry/productionEvaluationContext";
import {createRustStdioParityClient} from "../../test/evaluationParitySupport";
import {evaluationPayloadToResult} from "../geometry/evaluationPayload";
import {indexGeneratedCanvasSelection} from "../model/generatedCanvasSelection";
import {resolveGeneratedOccurrenceReveal} from "./dslCanvasRevealRuntime";
import {resolveGeneratedOccurrenceReveal as resolveNativeReveal} from "../vscode/generatedOccurrenceReveal";

it.each(["root","module","generated-consumer"] as const)("captures the actual native selected occurrence, not a re-resolved index: %s",async mode=>{
  const index=mode==="root"?"1":mode==="module"?"I":"j";
  const source=["nui 1",...(mode==="module"?["module M(I:number) {"]:[]),
    "for n in range(min:0,max:2,step:1) {", "point P=coordinate(x:10+n*10,y:20)", "}",
    ...(mode==="generated-consumer"?["for j in range(min:0,max:2,step:1) {"]:[]),
    `line Consumer=segment(start:P[${index}],end:(80,0))`,
    ...(mode==="generated-consumer"?["}"]:[]),...(mode==="module"?["}","instance A=M(I:0)","instance B=M(I:2)"]:[])].join("\n");
  const snapshot={normalizedSource:source,sourceRevision:9};
  const parsed=parseDslSnapshot(snapshot,true);
  const compiled=compileDslDocument(source,{preparsed:parsed,stagedRootScalarReferenceRoles:true,
    assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,`occurrence:${i}`]))});
  expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("No compiled document");
  const query=queryDslCanvasRevealSourceTarget({source:snapshot,compiled,position:source.indexOf("start:P[")+6});
  if(query.status!=="resolved")throw Error("No source site");
  const proof=proveGeneratedOccurrenceInputSite(snapshot,compiled,query.target);
  if(!proof)throw Error("No exact consumer slot proof");
  const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
  expect(prepared.rustEligible).toBe(true);
  const selected=prepareGeneratedOccurrenceInputInspection(proof,prepared.input);
  if(!selected)throw Error("No exact native input proof");
  const native=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
  try{
    const ordinary=await native.evaluateInput(prepared.input),actual=await native.evaluateInput(selected);
    expect(ordinary.generatedOccurrenceInputInspectionResult).toBeUndefined();
    const {generatedOccurrenceInputInspectionResult:receipt,...sameOutput}=actual;
    expect(sameOutput).toEqual(ordinary);
    expect(actual.errors).toEqual([]);
    const result=receipt as {status:string;rows:Array<{addressIndex:number;runtimeConsumerId:string;status:string;generatedElementId:string}>};
    expect(result.status).toBe("complete");
    expect(result.rows).toHaveLength(mode==="root"?1:mode==="module"?2:3);
    const geometry=evaluationPayloadToResult(actual).computedGeometry;
    const selectedX=result.rows.map(row=>{
      expect(row.status).toBe("resolved");
      const target=geometry.get(row.generatedElementId),consumer=geometry.get(row.runtimeConsumerId);
      expect(target?.kind).toBe("point");expect(consumer?.kind).toBe("line");
      if(target?.kind!=="point"||consumer?.kind!=="line")throw Error("Missing resolved shapes");
      expect(consumer.start).toMatchObject({x:target.x,y:target.y});
      expect(actual.forGroupGeneratedRows?.find(g=>g.generatedElementId===row.generatedElementId)?.templateElementId)
        .toBe(proof.addresses[row.addressIndex]!.targetTemplateId);
      return target.x;
    }).sort((a,b)=>a-b);
    expect(selectedX).toEqual(mode==="root"?[20]:mode==="module"?[10,30]:[10,20,30]);
    if(mode==="root"){
      let current=true,release!:()=>void,started!:()=>void;
      const hold=new Promise<void>(resolve=>{release=resolve;});
      const requestStarted=new Promise<void>(resolve=>{started=resolve;});
      const pending=resolveNativeReveal(compiled,query.target,prepared.input,async input=>{
        started();
        const payload=await native.evaluateInput(input);
        await hold;
        return payload;
      },()=>current);
      await requestStarted;
      current=false;release();
      expect(await pending).toEqual({status:"unavailable"});
    }
    const nativeReceipt=parseGeneratedOccurrenceInputInspectionResult(receipt);
    if(!nativeReceipt)throw Error("Missing decoded native receipt");
    const evaluation=evaluationPayloadToResult(ordinary);
    const frame={},selectionIndex=indexGeneratedCanvasSelection({elements:compiled.document.elements,evaluation,frame});
    const eligibility=new Map([...selectionIndex].map(([id,row])=>[id,{...row,visibilityToken:{}}]));
    const resolve=(candidate:typeof nativeReceipt)=>resolveGeneratedOccurrenceReveal({receipt:{proof,native:candidate},
      input:prepared.input,evaluation,index:selectionIndex,eligibility}).result;
    expect(resolve(nativeReceipt)).toMatchObject({status:"resolved",runtimeElementIds:expect.arrayContaining(result.rows.map(row=>row.generatedElementId))});
    if(mode==="generated-consumer"){
      // The address is still present, so a parser-only check cannot detect
      // this incomplete roster. The accepted current frame must reject it.
      expect(resolve({...nativeReceipt,rows:nativeReceipt.rows.slice(1)})).toMatchObject({status:"failed"});
      const omitted=nativeReceipt.rows[0]!;
      expect(resolve({...nativeReceipt,status:"partial",rows:[{status:"unavailable",addressIndex:omitted.addressIndex,
        runtimeConsumerId:"foreign-consumer",consumerOccurrencePath:omitted.consumerOccurrencePath},...nativeReceipt.rows.slice(1)]}))
        .toMatchObject({status:"failed"});
    }

    const selector=selected.inspectionSelector;
    if(selector?.mode!=="generatedOccurrenceInputs")throw Error("No selector");
    const forged={...selected,inspectionSelector:{...selector,selector:{addresses:selector.selector.addresses.map(a=>({...a,targetTemplateId:"foreign"}))}}};
    expect((await native.evaluateInput(forged)).generatedOccurrenceInputInspectionResult).toBeUndefined();
    const changed={...prepared.input,geometryInputTargets:prepared.input.geometryInputTargets?.filter(row=>row.elementId!==proof.addresses[0]!.consumerTemplateId)};
    expect(prepareGeneratedOccurrenceInputInspection(proof,changed)).toBeNull();
    // A valid consumer address whose native index cannot select a row must
    // not manufacture an owner or a nearest-coordinate selection.
    const address=proof.addresses[0]!;
    const invalid={...selected,geometryInputTargets:selected.geometryInputTargets?.map(row=>row.elementId!==address.consumerTemplateId?row:{...row,
      parameters:row.parameters.map(param=>param.parameterKey!==address.parameterKey?param:{...param,target:{...address.expectedTarget,
        index:{kind:"numberLiteral" as const,value:99,span:{start:0,end:2},type:{kind:"number" as const}}}})})};
    const invalidResult=await native.evaluateInput(invalid);
    expect(invalidResult.generatedOccurrenceInputInspectionResult).toMatchObject({status:mode==="module"?"partial":"unavailable"});
    const invalidRows=(invalidResult.generatedOccurrenceInputInspectionResult as {rows:Array<{addressIndex:number;status:string;generatedElementId?:string}>}).rows;
    expect(invalidRows.filter(row=>row.addressIndex===0).every(row=>row.status==="unavailable"&&row.generatedElementId===undefined)).toBe(true);
  }finally{native.dispose();}
});

it("native selected inspection on a saved graph does not read the foreign same-named instance",async()=>{
  const {buildMultiDocumentImportGraph,analyzeMultiDocumentModuleSemantics,documentIdFromHost,moduleDeclarationContributor,savedSourceFingerprintFromHost}
    =await import("@nuinuicad/nui-language/workspace");
  const {createModuleRuntimeContext}=await import("@nuinuicad/nui-language");
  const id=documentIdFromHost("file:///native/main.nui");
  const source=["nui 1",'import "./lib.nui" as lib',"module M(I:number) {",
    "for n in range(min:0,max:2,step:1) {","point P=coordinate(x:10+n*10,y:20)","}",
    "line Consumer=segment(start:P[I],end:(80,0))","}","instance A=M(I:0)","instance B=M(I:2)","instance Foreign=lib::M(I:1)"].join("\n");
  const graph=await buildMultiDocumentImportGraph({root:{kind:"root-current",documentId:id,sourceRevision:9,normalizedSource:source},
    stagedAuthoredEndpoint:true,declarationContributors:[moduleDeclarationContributor],loader:{loadSavedDependency:async()=>({status:"loaded",snapshot:{
      kind:"dependency-saved",documentId:documentIdFromHost("file:///native/lib.nui"),savedSourceFingerprint:savedSourceFingerprintFromHost("lib:1"),
      normalizedSource:"nui 1\nexport module M(I:number) {\nfor n in range(min:0,max:2,step:1) {\npoint P=coordinate(x:100+n*10,y:20)\n}\nline Consumer=segment(start:P[I],end:(80,0))\n}"}})}});
  const artifact=graph.nodes.get(id)!.artifact;
  const compiled=compileDslDocument(source,{preparsed:artifact.parsed,sourceRevision:9,assignedStatementIds:artifact.statementIdByStatementIndex,
    stagedRootScalarReferenceRoles:true,moduleRuntimeContext:createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}))});
  expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("No saved graph");
  const snapshot={normalizedSource:source,sourceRevision:9};
  const query=queryDslCanvasRevealSourceTarget({source:snapshot,compiled,position:source.indexOf("start:P[")+6});
  if(query.status!=="resolved")throw Error("No exact source site");
  const proof=proveGeneratedOccurrenceInputSite(snapshot,compiled,query.target);
  if(!proof)throw Error("No direct graph addresses");
  expect(proof.addresses).toHaveLength(2);
  const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
  const selected=prepareGeneratedOccurrenceInputInspection(proof,prepared.input);
  if(!selected||!prepared.rustEligible)throw Error("Expected exact native graph wire");
  const native=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
  try{
    const ordinary=await native.evaluateInput(prepared.input),actual=await native.evaluateInput(selected);
    const {generatedOccurrenceInputInspectionResult:receipt,...sameOutput}=actual;
    expect(sameOutput).toEqual(ordinary);
    const result=receipt as {status:string;rows:Array<{addressIndex:number;generatedElementId:string;status:string}>};
    expect(result.status).toBe("complete");expect(result.rows).toHaveLength(2);
    const ev=evaluationPayloadToResult(actual);
    const xs=result.rows.map(row=>{
      expect(row.status).toBe("resolved");
      const point=ev.computedGeometry.get(row.generatedElementId);
      expect(point?.kind).toBe("point");
      return point?.kind==="point"?point.x:null;
    });
    expect(xs.sort()).toEqual([10,30]);
  }finally{native.dispose();}
});

it.each(["root","module"] as const)("selected generated literal array member has an exact pre-expansion native slot: %s",async mode=>{
  const body=["for n in range(min:0,max:2,step:1) {",
    "point P=coordinate(x:N+10*n,y:20)","line L=segment(start:(N+10*n,0),end:(N+10*n+10,0))","}",
    "line Joined=offset(sources:[L[0],L[1],L[2]],distance:1,side:@left,closed:false)","line Multi=polyline(points:[P[0],P[1],P[2]],closed:false)"];
  const source=["nui 1",...(mode==="module"?["module M(N:number){",...body,"}","instance A=M(N:100)","instance B=M(N:200)"]:["const N:number=0",...body])].join("\n");
  const snapshot={normalizedSource:source,sourceRevision:9},parsed=parseDslSnapshot(snapshot,true);
  const compiled=compileDslDocument(source,{preparsed:parsed,assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,"array:"+i])),stagedRootScalarReferenceRoles:true});
  expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("No compiled array document");
  const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
  expect(prepared.rustEligible).toBe(true);
  const native=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
  try{
    const ordinary=await native.evaluateInput(prepared.input);
    expect(ordinary.errors).toEqual([]);
    for(const [token,member,parameterKey,point] of [["L[1]",1,"baseLineIds",false],["P[1]",0,"points:1",true]] as const){
      const query=queryDslCanvasRevealSourceTarget({source:snapshot,compiled,position:source.indexOf(token)+1});
      if(query.status!=="resolved")throw Error("No exact authored array member");
      const proof=proveGeneratedOccurrenceInputSite(snapshot,compiled,query.target);
      expect(proof?.addresses).toHaveLength(mode==="module"?2:1);
      if(!proof)throw Error("Missing exact member proof");
      expect(proof.addresses.every(address=>address.targetMemberIndex===member&&address.parameterKey===parameterKey)).toBe(true);
      const selected=prepareGeneratedOccurrenceInputInspection(proof,prepared.input);
      if(!selected)throw Error("Missing exact array wire proof");
      const actual=await native.evaluateInput(selected);
      const {generatedOccurrenceInputInspectionResult:receipt,...sameOutput}=actual;
      expect(sameOutput).toEqual(ordinary);
      const result=parseGeneratedOccurrenceInputInspectionResult(receipt);
      expect(result?.status).toBe("complete");
      const evaluation=evaluationPayloadToResult(actual);
      const xs=result!.rows.map(row=>{
        if(row.status!=="resolved")throw Error("Missing selected output");
        const geometry=evaluation.computedGeometry.get(row.generatedElementId);
        return point&&geometry?.kind==="point"?geometry.x:!point&&geometry?.kind==="line"?geometry.start.x:null;
      });
      expect(xs.sort()).toEqual(mode==="root"?[10]:[110,210]);
      if(!point){
        const address=proof.addresses[0]!;
        const changed={...prepared.input,geometryInputTargets:prepared.input.geometryInputTargets?.map(row=>row.elementId!==address.consumerTemplateId?row:
          {...row,parameters:row.parameters.map(p=>p.parameterKey!==address.parameterKey||!Array.isArray(p.target)?p:
            {...p,target:[p.target[1]!,p.target[0]!,...p.target.slice(2)]})})};
        expect(prepareGeneratedOccurrenceInputInspection(proof,changed)).toBeNull();
        const invalid={...prepared.input,geometryInputTargets:prepared.input.geometryInputTargets?.map(row=>row.elementId!==address.consumerTemplateId?row:
          {...row,parameters:row.parameters.map(p=>p.parameterKey!==address.parameterKey||!Array.isArray(p.target)?p:
            {...p,target:p.target.slice(0,-1)})})};
        expect(prepareGeneratedOccurrenceInputInspection(proof,invalid)).toBeNull();
      }
    }
  }finally{native.dispose();}
});

it.each(["root","module"] as const)("linear scalar exact authored AST site observes the actual native generated read: %s",async mode=>{
  const body=["for i in range(min:0,max:2,step:1){","line L=segment(start:(N+i*10,0),end:(N+i*10,i*5+10))",
    "point P=coordinate(x:N+10*i,y:0)","}",
    "const Total:number=L[1]#length + L[1]#length","const D:number=distance(P[0],P[2])",
    "const C:number=if(false){L[2]#length}else{L[1]#length}","point Use=coordinate(x:Total+D+C,y:0)"];
  const source=["nui 1",...(mode==="module"?["module M(N:number){",...body,"}","instance A=M(N:100)","instance B=M(N:200)"]:["const N:number=0",...body])].join("\n");
  const snapshot={normalizedSource:source,sourceRevision:9},parsed=parseDslSnapshot(snapshot,true);
  const compiled=compileDslDocument(source,{preparsed:parsed,assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,"scalar:"+i])),stagedRootScalarReferenceRoles:true});
  expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("Missing scalar document");
  const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
  expect(prepared.rustEligible).toBe(true);
  const native=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
  try{
    const ordinary=await native.evaluateInput(prepared.input);
    expect(ordinary.errors).toEqual([]);
    const evaluation=evaluationPayloadToResult(ordinary);
    const cases=[...source.matchAll(/L\[[12]\]#length|P\[[02]\]/g)];
    expect(cases).toHaveLength(6);
    for(const [ordinal,match] of cases.entries()){
      const query=queryDslCanvasRevealSourceTarget({source:snapshot,compiled,position:match.index!+1});
      if(query.status!=="resolved")throw Error("Missing source scalar site");
      const proof=proveGeneratedOccurrenceInputSite(snapshot,compiled,query.target);
      expect(proof?.addresses).toHaveLength(mode==="root"?1:2);
      if(!proof)throw Error("Missing scalar proof");
      const expectedPath=[["left","property"],["right","property"],["geometryArg","0"],["geometryArg","1"],["then","property"],["else","property"]][ordinal];
      expect(proof.addresses.every(a=>a.parameterKey===JSON.stringify(expectedPath)&&!!a.scalarVersion)).toBe(true);
      const selected=prepareGeneratedOccurrenceInputInspection(proof,prepared.input);
      if(!selected)throw Error("Missing native scalar carrier");
      const actual=await native.evaluateInput(selected);
      const {generatedOccurrenceInputInspectionResult:receipt,...sameOutput}=actual;
      expect(sameOutput).toEqual(ordinary);
      const result=parseGeneratedOccurrenceInputInspectionResult(receipt);
      expect(result?.status).toBe(ordinal===4?"unavailable":"complete");
      if(ordinal===4){expect(result?.rows.every(row=>row.status==="unavailable")).toBe(true);continue;}
      const xs=result!.rows.map(row=>{
        if(row.status!=="resolved")throw Error("Missing selected scalar read");
        const geometry=evaluation.computedGeometry.get(row.generatedElementId);
        return geometry?.kind==="point"?geometry.x:geometry?.kind==="line"?geometry.start.x:null;
      }).sort((a,b)=>Number(a)-Number(b));
      const offset=ordinal===2?0:ordinal===3?20:10;
      expect(xs).toEqual(mode==="root"?[offset]:[100+offset,200+offset]);
      const frame={},index=indexGeneratedCanvasSelection({elements:compiled.document.elements,evaluation,frame});
      const eligibility=new Map([...index].map(([id,row])=>[id,{...row,visibilityToken:{}}]));
      expect(resolveGeneratedOccurrenceReveal({receipt:{proof,native:result!},input:prepared.input,evaluation,index,eligibility}).result)
        .toMatchObject({status:"resolved"});
      const altered={...prepared.input,bindingVersions:{...prepared.input.bindingVersions!,versions:prepared.input.bindingVersions!.versions.map(v=>
        v.versionId===proof.addresses[0]!.consumerTemplateId?{...v,sourceOrder:Number(v.sourceOrder)+1}:v)}};
      expect(prepareGeneratedOccurrenceInputInspection(proof,altered)).toBeNull();
    }
  }finally{native.dispose();}
});

it("native rejects noncanonical selected scalar argument ordinal before observing the index",async()=>{
  const source=["nui 1","for i in range(min:0,max:1,step:1){","line L=segment(start:(i*10,0),end:(i*10,10))","}",
    "const N:number=abs(L[0]#length)","point P=coordinate(x:N,y:0)"].join("\n");
  const snapshot={normalizedSource:source,sourceRevision:9},parsed=parseDslSnapshot(snapshot,true);
  const compiled=compileDslDocument(source,{preparsed:parsed,assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,"scalar-path:"+i])),stagedRootScalarReferenceRoles:true});
  if(!isLastGoodDslDocument(compiled))throw Error("Missing scalar document");
  const query=queryDslCanvasRevealSourceTarget({source:snapshot,compiled,position:source.indexOf("L[0]#length")+2});
  if(query.status!=="resolved")throw Error("Missing source scalar site");
  const proof=proveGeneratedOccurrenceInputSite(snapshot,compiled,query.target);
  if(!proof)throw Error("Missing canonical scalar proof");
  const input=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})).input;
  const selected=prepareGeneratedOccurrenceInputInspection(proof,input);
  if(selected?.inspectionSelector?.mode!=="generatedOccurrenceInputs")throw Error("Missing selected request");
  const native=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
  try{
    expect((await native.evaluateInput(selected)).generatedOccurrenceInputInspectionResult).toMatchObject({status:"complete"});
    const selector=selected.inspectionSelector;
    for(const ordinal of ["","00","-0","0.0","0e0","+0"]){
      const changed={...selected,inspectionSelector:{...selector,selector:{
        addresses:selector.selector.addresses.map(a=>({...a,parameterKey:JSON.stringify(["arg",ordinal,"property"])}))
      }}};
      expect((await native.evaluateInput(changed)).generatedOccurrenceInputInspectionResult).toBeUndefined();
    }
  }finally{native.dispose();}
});

it.each(["root","module","generated"] as const)("selected numeric operand uses the actual successful native carrier %s",async mode=>{
  const index=mode==="module"?"I":mode==="generated"?"j":"1";
  const common=["for i in range(min:0,max:2,step:1){","line L=segment(start:(i*10,0),end:(i*10,10+i*5))","}"];
  const body=[...common,...(mode==="generated"?["for j in range(min:0,max:2,step:1){"]:[]),
    `point P=coordinate(x:L[${index}]#length+L[${index}]#length,y:distance(L[${index}]#start,L[2]#end))`,
    ...(mode==="generated"?["}"]:[])];
  const source=["nui 1",...(mode==="module"?["module M(I:number){",...body,"}","instance A=M(I:0)","instance B=M(I:2)"]:body)].join("\n");
  const snapshot={normalizedSource:source,sourceRevision:9},parsed=parseDslSnapshot(snapshot,true);
  const compiled=compileDslDocument(source,{preparsed:parsed,assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,`numeric-proof:${i}`])),stagedRootScalarReferenceRoles:true});
  if(!isLastGoodDslDocument(compiled))throw Error("Missing canonical document");
  const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
  expect(prepared.rustEligible).toBe(true);
  const native=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
  try{
    const ordinary=await native.evaluateInput(prepared.input);
    expect(ordinary.errors).toEqual([]);
    const tokens=[...source.matchAll(/L\[[^\]]+\]#(?:length|start|end)/g)];
    expect(tokens).toHaveLength(4);
    for(const [ordinal,token] of tokens.entries()){
      const query=queryDslCanvasRevealSourceTarget({source:snapshot,compiled,position:token.index!+2});
      if(query.status!=="resolved")throw Error("Missing source slot");
      const proof=proveGeneratedOccurrenceInputSite(snapshot,compiled,query.target);
      expect(proof?.addresses).toHaveLength(mode==="module"?2:1);
      expect(proof?.addresses.every(a=>a.numericParameter===(ordinal<2?"x":"y")&&
        a.parameterKey===JSON.stringify(ordinal<2?[ordinal?"right":"left","property"]:["geometryArg",String(ordinal-2)]))).toBe(true);
      const selected=proof&&prepareGeneratedOccurrenceInputInspection(proof,prepared.input);
      if(!selected)throw Error("Missing exact numeric wire");
      const actual=await native.evaluateInput(selected);
      const {generatedOccurrenceInputInspectionResult:receipt,...sameOutput}=actual;
      expect(sameOutput).toEqual(ordinary);
      const result=parseGeneratedOccurrenceInputInspectionResult(receipt);
      expect(result?.status).toBe("complete");
      expect(result?.rows).toHaveLength(mode==="root"?1:mode==="module"?2:3);
      const indices=result?.rows.map(r=>r.status==="resolved"?r.targetOccurrencePath.at(-1)?.iterationIndex:null);
      expect(indices).toEqual(mode==="root"?[ordinal===3?2:1]:mode==="module"?(ordinal===3?[2,2]:[0,2]):ordinal===3?[2,2,2]:[0,1,2]);
      expect(prepareGeneratedOccurrenceInputInspection({...proof!,addresses:proof!.addresses.map(a=>({...a,numericParameter:a.numericParameter==="x"?"y":"x"}))},prepared.input)).toBeNull();
      const forged={...proof!,addresses:proof!.addresses.map(a=>({...a,expectedNumericBinding:{...a.expectedNumericBinding!,expression:"0"}}))};
      expect(prepareGeneratedOccurrenceInputInspection(forged,prepared.input)).toBeNull();
      const selector=selected.inspectionSelector;
      if(selector?.mode!=="generatedOccurrenceInputs")throw Error("Wrong selector");
      const wrong={...selected,inspectionSelector:{...selector,selector:{addresses:selector.selector.addresses.map(a=>({...a,numericParameter:"missing"}))}}};
      expect((await native.evaluateInput(wrong)).generatedOccurrenceInputInspectionResult).toBeUndefined();
    }
  }finally{native.dispose();}
});

it.each(["if(false){L[0]#length}else{L[2]#length}","L[0]#length/0"])("an inactive or failed numeric carrier cannot report an executed selected occurrence: %s",async expression=>{
  const source=["nui 1","for i in range(min:0,max:2,step:1){",
    "line L=segment(start:(i*10,0),end:(i*10,10+i*5))","}",`point P=coordinate(x:${expression},y:0)`].join("\n");
  const snapshot={normalizedSource:source,sourceRevision:9},parsed=parseDslSnapshot(snapshot,true);
  const compiled=compileDslDocument(source,{preparsed:parsed,assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,`numeric-inactive:${i}`])),stagedRootScalarReferenceRoles:true});
  if(!isLastGoodDslDocument(compiled))throw Error("Missing canonical document");
  const query=queryDslCanvasRevealSourceTarget({source:snapshot,compiled,position:source.indexOf("L[0]#length")+2});
  if(query.status!=="resolved")throw Error("Missing selected source");
  const proof=proveGeneratedOccurrenceInputSite(snapshot,compiled,query.target);
  const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
  const selected=proof&&prepareGeneratedOccurrenceInputInspection(proof,prepared.input);
  if(!selected)throw Error("Missing selected carrier");
  const native=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
  try{
    const actual=await native.evaluateInput(selected);
    expect(parseGeneratedOccurrenceInputInspectionResult(actual.generatedOccurrenceInputInspectionResult)?.status).toBe("unavailable");
  }finally{native.dispose();}
});

it.each(["coordinate","const"] as const)("nested generated reference inside a generated ordinal: %s",async carrier=>{
  const source=["nui 1","for n in range(min:0,max:2,step:1){",
    "line L=segment(start:(n*10,0),end:(n*10,10+n*5))",
    "line Q=segment(start:(n*10,0),end:(n*10,1+n))","}",
    ...(carrier==="coordinate"?["point P=coordinate(x:L[Q[0]#length]#length,y:0)"]:
      ["const Len:number=L[Q[0]#length]#length","point P=coordinate(x:Len,y:0)"])].join("\n");
  const snapshot={normalizedSource:source,sourceRevision:9},parsed=parseDslSnapshot(snapshot,true);
  const compiled=compileDslDocument(source,{preparsed:parsed,assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,`nested-ordinal:${i}`])),stagedRootScalarReferenceRoles:true});
  if(!isLastGoodDslDocument(compiled))throw Error("Missing canonical document");
  const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
  const native=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
  try{
    const ordinary=await native.evaluateInput(prepared.input);
    expect(ordinary.errors).toEqual([]);
    for(const [token,ordinal] of [["L[Q",1],["Q[0]",0]] as const){
      const query=queryDslCanvasRevealSourceTarget({source:snapshot,compiled,position:source.indexOf(token)+1});
      if(query.status!=="resolved")throw Error("Missing authored occurrence");
      const proof=proveGeneratedOccurrenceInputSite(snapshot,compiled,query.target);
      expect(proof?.addresses[0]?.parameterKey,token).toBe(JSON.stringify(ordinal===1?["property"]:["occurrenceIndex","property"]));
      const selected=proof&&prepareGeneratedOccurrenceInputInspection(proof,prepared.input);
      if(!selected)throw Error("Missing exact nested carrier");
      const actual=await native.evaluateInput(selected);
      const {generatedOccurrenceInputInspectionResult:receipt,...sameOutput}=actual;
      expect(sameOutput).toEqual(ordinary);
      const result=parseGeneratedOccurrenceInputInspectionResult(receipt);
      expect(result?.status).toBe("complete");
      expect(result?.rows.map(row=>row.status==="resolved"?row.targetOccurrencePath.at(-1)?.iterationIndex:null)).toEqual([ordinal]);
      const row=result?.rows[0];
      const declaration=compiled.statements.findIndex(st=>st.kind==="element"&&st.name===(ordinal===1?"L":"Q"));
      expect(row?.status==="resolved"&&actual.forGroupGeneratedRows?.find(g=>g.generatedElementId===row.generatedElementId)?.templateElementId)
        .toBe(compiled.statementMap.elementIdByStatementIndex.get(declaration));
    }
  }finally{native.dispose();}
});

it("nested builtin index retains all exact generated operand paths",async()=>{
  const source=["nui 1","for n in range(min:0,max:2,step:1){",
    "line L=segment(start:(n*10,0),end:(n*10,10+n*5))","point P=coordinate(x:n,y:0)","}",
    "point Read=coordinate(x:L[distance(P[0],P[1])]#length,y:0)"].join("\n");
  const snapshot={normalizedSource:source,sourceRevision:9},parsed=parseDslSnapshot(snapshot,true);
  const compiled=compileDslDocument(source,{preparsed:parsed,assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,`nested-builtin:${i}`])),stagedRootScalarReferenceRoles:true});
  if(!isLastGoodDslDocument(compiled))throw Error("Missing canonical document");
  const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
  const native=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
  try{
    const ordinary=await native.evaluateInput(prepared.input);expect(ordinary.errors).toEqual([]);
    for(const [token,steps,ordinal] of [["L[distance",["property"],1],["P[0]",["occurrenceIndex","geometryArg","0"],0],["P[1]",["occurrenceIndex","geometryArg","1"],1]] as const){
      const query=queryDslCanvasRevealSourceTarget({source:snapshot,compiled,position:source.indexOf(token)+1});
      const proof=query.status==="resolved"?proveGeneratedOccurrenceInputSite(snapshot,compiled,query.target):null;
      expect(proof?.addresses[0]?.parameterKey,token).toBe(JSON.stringify(steps));
      const selected=proof&&prepareGeneratedOccurrenceInputInspection(proof,prepared.input);
      if(!selected)throw Error("Missing exact nested builtin carrier");
      const actual=await native.evaluateInput(selected);
      const {generatedOccurrenceInputInspectionResult:receipt,...sameOutput}=actual;
      expect(sameOutput).toEqual(ordinary);
      const result=parseGeneratedOccurrenceInputInspectionResult(receipt);
      expect(result?.status).toBe("complete");
      expect(result?.rows.map(row=>row.status==="resolved"?row.targetOccurrencePath.at(-1)?.iterationIndex:null)).toEqual([ordinal]);
    }
  }finally{native.dispose();}
});

it("nested index keeps exact per-Module instances despite same-named root binding",async()=>{
  const source=["nui 1","const I:number=2","module M(I:number){","for n in range(min:0,max:2,step:1){",
    "line L=segment(start:(n*10,0),end:(n*10,10+n*5))","line Q=segment(start:(n*10,0),end:(n*10,1+n))","}",
    "point P=coordinate(x:L[Q[I]#length]#length,y:0)","}","instance A=M(I:0)","instance B=M(I:1)"].join("\n");
  const snapshot={normalizedSource:source,sourceRevision:9},parsed=parseDslSnapshot(snapshot,true);
  const compiled=compileDslDocument(source,{preparsed:parsed,assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,`nested-module:${i}`])),stagedRootScalarReferenceRoles:true});
  if(!isLastGoodDslDocument(compiled))throw Error("Missing canonical document");
  const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
  const native=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
  try{
    const ordinary=await native.evaluateInput(prepared.input);expect(ordinary.errors).toEqual([]);
    for(const [token,expected] of [["L[Q",[1,2]],["Q[I]",[0,1]]] as const){
      const query=queryDslCanvasRevealSourceTarget({source:snapshot,compiled,position:source.indexOf(token)+1});
      const proof=query.status==="resolved"?proveGeneratedOccurrenceInputSite(snapshot,compiled,query.target):null;
      expect(proof?.addresses).toHaveLength(2);
      const selected=proof&&prepareGeneratedOccurrenceInputInspection(proof,prepared.input);
      if(!selected)throw Error("Missing exact per-Module nested index proof");
      const actual=await native.evaluateInput(selected);
      const {generatedOccurrenceInputInspectionResult:receipt,...sameOutput}=actual;
      expect(sameOutput).toEqual(ordinary);
      const result=parseGeneratedOccurrenceInputInspectionResult(receipt);
      expect(result?.status).toBe("complete");
      expect(result?.rows.map(row=>row.status==="resolved"?row.targetOccurrencePath.at(-1)?.iterationIndex:null)).toEqual(expected);
    }
  }finally{native.dispose();}
});

it.each(["root","module","nested","conditional","unused"] as const)("local generated scalar uses actual scheduler context roster: %s",async mode=>{
  const body=["for i in range(min:0,max:2,step:1){","line L=segment(start:(i*10,0),end:(i*10,10+i*5))","}",
    ...(mode==="nested"?["for k in range(min:0,max:1,step:1){"]:[]),
    "for j in range(min:0,max:2,step:1){",...(mode==="conditional"?["if(j>0){"]:[]),"const Len:number=L[j]#length",
    ...(mode==="unused"?[]:["point P=coordinate(x:Len,y:900+j)"]),...(mode==="conditional"?["}"]:[]),"}",...(mode==="nested"?["}"]:[])];
  const source=["nui 1",...(mode==="module"?["module M(I:number){",...body,"}","instance A=M(I:0)","instance B=M(I:2)"]:body)].join("\n");
  const snapshot={normalizedSource:source,sourceRevision:9},parsed=parseDslSnapshot(snapshot,true);
  const compiled=compileDslDocument(source,{preparsed:parsed,assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,`local-proof:${i}`])),stagedRootScalarReferenceRoles:true});
  if(!isLastGoodDslDocument(compiled))throw Error("Missing canonical local declaration");
  const query=queryDslCanvasRevealSourceTarget({source:snapshot,compiled,position:source.indexOf("L[j]#length")+2});
  const proof=query.status==="resolved"?proveGeneratedOccurrenceInputSite(snapshot,compiled,query.target):null;
  expect(proof?.addresses).toHaveLength(mode==="module"?2:1);
  const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
  const selected=proof&&prepareGeneratedOccurrenceInputInspection(proof,prepared.input);
  if(!selected)throw Error("Missing local scalar inspection wire");
  const native=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
  try{
    const ordinary=await native.evaluateInput(prepared.input),actual=await native.evaluateInput(selected);
    const {generatedOccurrenceInputInspectionResult:receipt,...sameOutput}=actual;
    expect(sameOutput).toEqual(ordinary);expect(actual.errors).toEqual([]);
    const result=parseGeneratedOccurrenceInputInspectionResult(receipt);
    expect(result?.status).toBe(mode==="conditional"?"partial":"complete");
    const expected=mode==="nested"||mode==="module"?[0,1,2,0,1,2]:mode==="conditional"?[null,1,2]:[0,1,2];
    expect(result?.rows.map(r=>r.status==="resolved"?r.targetOccurrencePath.at(-1)?.iterationIndex:null)).toEqual(expected);
    const paths=mode==="nested"?[[0,0],[0,1],[0,2],[1,0],[1,1],[1,2]]:mode==="module"?[[0],[1],[2],[0],[1],[2]]:[[0],[1],[2]];
    expect(result?.rows.map(r=>r.consumerOccurrencePath.map(step=>step.iterationIndex))).toEqual(paths);
    expect(result?.executionContexts?.map(r=>r.consumerOccurrencePath.map(step=>step.iterationIndex))).toEqual(paths);
    if(!result||!proof)throw Error("Missing local scheduler receipt");
    const evaluation=evaluationPayloadToResult(ordinary);
    const index=indexGeneratedCanvasSelection({elements:compiled.document.elements,evaluation,frame:{}});
    const eligibility=new Map([...index].map(([id,row])=>[id,{...row,visibilityToken:{}}]));
    const resolve=(candidate:typeof result)=>resolveGeneratedOccurrenceReveal({receipt:{proof,native:candidate},input:prepared.input,evaluation,index,eligibility}).result;
    expect(resolve(result)).toMatchObject({status:"resolved"});
    // Even a scalar-only loop has an authoritative execution-context roster.
    expect(resolve({...result,rows:result.rows.slice(1)})).toMatchObject({status:"failed"});
    const first=result.rows[0]!;
    expect(resolve({...result,rows:[{...first,runtimeConsumerId:"foreign-frame"},...result.rows.slice(1)]})).toMatchObject({status:"failed"});
    const wire=selected.inspectionSelector;
    if(wire?.mode!=="generatedOccurrenceInputs")throw Error("Wrong selector");
    const forged={...selected,inspectionSelector:{...wire,selector:{addresses:wire.selector.addresses.map(a=>({...a,scalarVersion:{...a.scalarVersion!,loopOwners:a.scalarVersion!.loopOwners!.map(owner=>({...owner,iterationBindingId:"foreign"}))}}))}}};
    expect((await native.evaluateInput(forged)).generatedOccurrenceInputInspectionResult).toBeUndefined();
    const wrongControl={...proof!,addresses:proof!.addresses.map(a=>({...a,scalarVersion:{...a.scalarVersion!,localControl:{...a.scalarVersion!.localControl!,ownerChain:[]}}}))};
    expect(prepareGeneratedOccurrenceInputInspection(wrongControl,prepared.input)).toBeNull();
  }finally{native.dispose();}
});

it.each(["conditional","invalid-range"] as const)("inactive local Module address preserves successful siblings: %s",async mode=>{
  const source=["nui 1","module M(I:number){","for i in range(min:0,max:2,step:1){",
    "line L=segment(start:(i*10,0),end:(i*10,10+i*5))","}",
    ...(mode==="conditional"?["if(I>0){"]:[]),
    `for j in range(min:0,max:${mode==="invalid-range"?"I-1":"2"},step:1){`,
    "const Len:number=L[j]#length","point P=coordinate(x:Len,y:900+j)","}",...(mode==="conditional"?["}"]:[]),"}",
    `instance A=M(I:${mode==="conditional"?1:3})`,"instance B=M(I:0)"].join("\n");
  const snapshot={normalizedSource:source,sourceRevision:9},parsed=parseDslSnapshot(snapshot,true);
  const compiled=compileDslDocument(source,{preparsed:parsed,assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,`inactive-local:${i}`])),stagedRootScalarReferenceRoles:true});
  if(!isLastGoodDslDocument(compiled))throw Error("Missing compiled document");
  const query=queryDslCanvasRevealSourceTarget({source:snapshot,compiled,position:source.indexOf("L[j]#length")+2});
  const proof=query.status==="resolved"?proveGeneratedOccurrenceInputSite(snapshot,compiled,query.target):null;
  expect(proof?.addresses).toHaveLength(2);
  const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
  const selected=proof&&prepareGeneratedOccurrenceInputInspection(proof,prepared.input);
  if(!selected||!proof)throw Error("Missing local scalar proof");
  const native=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
  try{
    const ordinary=await native.evaluateInput(prepared.input),actual=await native.evaluateInput(selected);
    const {generatedOccurrenceInputInspectionResult:receipt,...sameOutput}=actual;
    expect(sameOutput).toEqual(ordinary);
    const result=parseGeneratedOccurrenceInputInspectionResult(receipt);
    expect(result?.status).toBe("partial");
    expect(result?.unavailableAddresses).toEqual([1]);
    expect(result?.rows.map(r=>r.status==="resolved"?r.targetOccurrencePath.at(-1)?.iterationIndex:null)).toEqual([0,1,2]);
    expect(result?.rows.every(row=>row.addressIndex===0)).toBe(true);
    if(!result)throw Error("Missing receipt");
    const evaluation=evaluationPayloadToResult(ordinary);
    const index=indexGeneratedCanvasSelection({elements:compiled.document.elements,evaluation,frame:{}});
    const eligibility=new Map([...index].map(([id,row])=>[id,{...row,visibilityToken:{}}]));
    const resolve=(candidate:typeof result)=>resolveGeneratedOccurrenceReveal({receipt:{proof,native:candidate},input:prepared.input,evaluation,index,eligibility}).result;
    expect(resolve(result)).toMatchObject({status:"resolved",runtimeElementIds:expect.arrayContaining(result.rows.flatMap(r=>r.status==="resolved"?[r.generatedElementId]:[])),degradations:[expect.objectContaining({kind:"partial-targets"})]});
    expect(resolve({...result,unavailableAddresses:[]})).toMatchObject({status:"failed"});
    expect(resolve({...result,unavailableAddresses:[0]})).toMatchObject({status:"failed"});
  }finally{native.dispose();}
});

it.each(["root-next","nested-generic-next","root-seed","example-seed","root-empty-seed","nested-root-seed","module-next","module-seed","module-inactive-next","module-empty-seed"] as const)(
  "actual carry seed/commit scope preserves exact generated reads: %s",async mode=>{
    const module=mode.startsWith("module"),phase=mode.endsWith("seed")?"seed":"next";
    const inactive=mode==="module-inactive-next",empty=mode.endsWith("empty-seed");
    const outer=mode==="nested-generic-next"||mode==="nested-root-seed";
    const seed=mode==="nested-root-seed"?"L[k]#length":"L[1]#length";
    const body=["for n in range(min:0,max:2,step:1){","line L=segment(start:(n*10,0),end:(n*10,10+n*5))","}",
      ...(outer?["for k in range(min:0,max:1,step:1){"]:[]),
      ...(inactive?["if(I>0){"]:[]),...(empty?["const Empty:number[]=[]"]:[]),
      `for j in ${empty?"Empty":"range(min:0,max:2,step:1)"} carry Total:number=${phase==="seed"?seed:"0"} {`,
      "next Total=Total+L[j]#length","}","point Read=coordinate(x:Total,y:900)",
      ...(inactive?["}"]:[]),...(outer?["}"]:[])];
    const source=["nui 1",...(module?["module M(I:number){",...body,"}","instance A=M(I:1)","instance B=M(I:0)"]:mode==="example-seed"?["example {",...body,"}"]:body)].join("\n");
    const snapshot={normalizedSource:source,sourceRevision:9},parsed=parseDslSnapshot(snapshot,true);
    const compiled=compileDslDocument(source,{preparsed:parsed,assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,`carry-site:${i}`])),stagedRootScalarReferenceRoles:true});
    if(!isLastGoodDslDocument(compiled))throw Error("Missing canonical carry plan");
    const query=queryDslCanvasRevealSourceTarget({source:snapshot,compiled,position:source.indexOf(phase==="seed"?seed:"L[j]#length")+2});
    const proof=query.status==="resolved"?proveGeneratedOccurrenceInputSite(snapshot,compiled,query.target):null;
    expect(proof?.addresses).toHaveLength(module?2:1);
    const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
    const selected=proof&&prepareGeneratedOccurrenceInputInspection(proof,prepared.input);
    if(!proof||!selected)throw Error("Missing exact carry proof");
    const native=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
    try{
      const ordinary=await native.evaluateInput(prepared.input),actual=await native.evaluateInput(selected);
      const {generatedOccurrenceInputInspectionResult:receipt,...sameOutput}=actual;
      // The unordered scalar slot map is serialized in implementation order,
      // not authored order; compare the entire ordinary result by identity.
      const sorted=(payload:typeof ordinary)=>({...payload,computedScalarBindings:[...payload.computedScalarBindings??[]].sort((a,b)=>a.bindingId.localeCompare(b.bindingId))});
      expect(sorted(sameOutput)).toEqual(sorted(ordinary));expect(actual.errors).toEqual([]);
      const result=parseGeneratedOccurrenceInputInspectionResult(receipt);
      if(!result)throw Error("Missing carry receipt");
      expect(result.status).toBe(inactive?"partial":"complete");
      expect(result.unavailableAddresses??[]).toEqual(inactive?[1]:[]);
      expect(result.rows.map(r=>r.status==="resolved"?r.targetOccurrencePath.at(-1)?.iterationIndex:null))
        .toEqual(phase==="seed"?outer?[0,1]:module?[1,1]:[1]:mode==="nested-generic-next"||module&&!inactive?[0,1,2,0,1,2]:[0,1,2]);
      const expectedPaths=phase==="seed"?outer?[[0],[1]]:module?[[],[]]:[[]]:mode==="nested-generic-next"?[[0,0],[0,1],[0,2],[1,0],[1,1],[1,2]]:
        module&&!inactive?[[0],[1],[2],[0],[1],[2]]:[[0],[1],[2]];
      expect(result.executionContexts?.map(row=>row.consumerOccurrencePath.map(step=>step.iterationIndex))).toEqual(expectedPaths);
      const wire=selected.inspectionSelector;
      if(wire?.mode!=="generatedOccurrenceInputs")throw Error("Missing selector");
      const wrong={...selected,inspectionSelector:{...wire,selector:{addresses:wire.selector.addresses.map(a=>({...a,carryVersion:{...a.carryVersion!,nextBindingId:"foreign"}}))}}};
      expect((await native.evaluateInput(wrong)).generatedOccurrenceInputInspectionResult).toBeUndefined();
      const evaluation=evaluationPayloadToResult(ordinary),index=indexGeneratedCanvasSelection({elements:compiled.document.elements,evaluation,frame:{}});
      const eligibility=new Map([...index].map(([id,row])=>[id,{...row,visibilityToken:{}}]));
      expect(resolveGeneratedOccurrenceReveal({receipt:{proof,native:result},input:prepared.input,evaluation,index,eligibility}).result).toMatchObject({status:"resolved"});
    }finally{native.dispose();}
  }
);

it.each(["root-next","module-next","root-const","module-const","root-numeric","module-numeric"] as const)(
  "#2056 authored endpoint builtin selects exact generated argument: %s",async mode=>{
    const module=mode.startsWith("module"),carry=mode.endsWith("next");
    const expression="lineAngle(L[j]#start,L[2-j]#end)";
    const body=["for n in range(min:0,max:2,step:1){","line L=segment(start:(n*10,0),end:(n*10,10+n*5))","}",
      `for j in range(min:0,max:2,step:1)${carry?" carry Total:number=0":""}{`,
      ...(carry?[`next Total=${expression}`]:mode.endsWith("const")?[`const Angle:number=${expression}`,"point Read=coordinate(x:Angle,y:900)"]:[`point Read=coordinate(x:${expression},y:900)`]),
      "}",...(carry?["point Read=coordinate(x:Total,y:900)"]:[])];
    const source=["nui 1",...(module?["module M(){",...body,"}","instance A=M()","instance B=M()"]:body)].join("\n");
    const snapshot={normalizedSource:source,sourceRevision:9},parsed=parseDslSnapshot(snapshot,true);
    const compiled=compileDslDocument(source,{preparsed:parsed,assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,`endpoint-site:${i}`])),stagedRootScalarReferenceRoles:true});
    if(!isLastGoodDslDocument(compiled))throw Error(JSON.stringify(compiled.diagnostics));
    const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
    const native=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
    try{
      const ordinary=await native.evaluateInput(prepared.input);
      expect(ordinary.errors).toEqual([]);
      for(const [fragment,expected,ordinal] of [["L[j]#start",[0,1,2],0],["L[2-j]#end",[2,1,0],1]] as const){
        const query=queryDslCanvasRevealSourceTarget({source:snapshot,compiled,position:source.indexOf(fragment)+2});
        const proof=query.status==="resolved"?proveGeneratedOccurrenceInputSite(snapshot,compiled,query.target):null;
        expect(proof?.addresses).toHaveLength(module?2:1);
        expect(proof?.site.expectedText).toBe(fragment);
        expect(proof?.addresses.every(row=>JSON.parse(row.parameterKey).slice(-2).join(",")===`geometryArg,${ordinal}`)).toBe(true);
        const selected=proof&&prepareGeneratedOccurrenceInputInspection(proof,prepared.input);
        if(!proof||!selected)throw Error("Missing exact endpoint proof");
        const output=await native.evaluateInput(selected);
        const result=parseGeneratedOccurrenceInputInspectionResult(output.generatedOccurrenceInputInspectionResult);
        expect(result?.status).toBe("complete");
        expect(result?.rows.map(row=>row.status==="resolved"?row.targetOccurrencePath.at(-1)?.iterationIndex:null))
          .toEqual(module?[...expected,...expected]:expected);
        const evaluation=evaluationPayloadToResult(ordinary),index=indexGeneratedCanvasSelection({elements:compiled.document.elements,evaluation,frame:{}});
        const eligibility=new Map([...index].map(([id,row])=>[id,{...row,visibilityToken:{}}]));
        if(!result)throw Error("Missing receipt");
        expect(resolveGeneratedOccurrenceReveal({receipt:{proof,native:result},input:prepared.input,evaluation,index,eligibility}).result).toMatchObject({status:"resolved"});
      }
    }finally{native.dispose();}
  }
);

it.each(["const","numeric","seed","next","const-builtin","numeric-builtin","seed-builtin","next-builtin"].flatMap(lane=>
  ["instance","const instance"].map(instanceKind=>({lane,instanceKind}))))("public generated scalar uses the $instanceKind provider index and actual $lane consumer",async ({lane,instanceKind})=>{
  const mode=lane.replace("-builtin","");
  const builtin=lane.endsWith("-builtin");
  const operand=builtin?"distance(A.Dynamic#start,A.Dynamic#end)":"A.Dynamic#length";
  const selectedToken=builtin?"A.Dynamic#start":operand;
  const source=["nui 1","module M(I:number){","for i in range(min:0,max:2,step:1){",
    "line L=segment(start:(i*10,0),end:(i*10,10+i))","}","export { Dynamic:L[I] }","}",
    `${instanceKind} A=M(I:1)`,...(mode==="const"?[`const Read:number=${operand}`,"point Visible=coordinate(x:Read,y:0)"]:
      mode==="numeric"?[`point Visible=coordinate(x:${operand},y:0)`]:
      [`for j in range(min:0,max:1,step:1) carry Total:number=${mode==="seed"?operand:"0"} {`,
        `next Total=${mode==="seed"?"Total":operand}`,"}","point Visible=coordinate(x:Total,y:0)"])].join("\n");
  const snapshot={normalizedSource:source,sourceRevision:9},parsed=parseDslSnapshot(snapshot,true);
  const compiled=compileDslDocument(source,{preparsed:parsed,assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,"public-scalar:"+i])),stagedRootScalarReferenceRoles:true});
  expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("No compiled document");
  const query=queryDslCanvasRevealSourceTarget({source:snapshot,compiled,position:source.indexOf(selectedToken)+2});
  if(query.status!=="resolved")throw Error("No source site");
  const proof=proveGeneratedOccurrenceInputSite(snapshot,compiled,query.target);
  expect(proof?.addresses).toHaveLength(1);
  if(!proof)throw Error("No public scalar proof");
  const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
  const selected=prepareGeneratedOccurrenceInputInspection(proof,prepared.input);
  if(!selected)throw Error("No native proof");
  const native=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
  try{
    const ordinary=await native.evaluateInput(prepared.input),actual=await native.evaluateInput(selected);
    const {generatedOccurrenceInputInspectionResult:receiptPayload,...same}=actual;
    const sort=(payload:typeof ordinary)=>({...payload,computedScalarBindings:[...payload.computedScalarBindings??[]].sort((a,b)=>a.bindingId.localeCompare(b.bindingId))});
    expect(sort(same)).toEqual(sort(ordinary));
    expect(actual.errors).toEqual([]);
    expect(actual.computedGeometry.find(g=>g.kind==="point"&&g.name==="Visible")).toMatchObject({x:11,y:0});
    const receipt=parseGeneratedOccurrenceInputInspectionResult(receiptPayload);
    expect(receipt?.status).toBe("complete");
    expect(receipt?.rows.length).toBe(mode==="next"?2:1);
    const geometry=evaluationPayloadToResult(actual).computedGeometry;
    for(const row of receipt?.rows??[]){
      if(row.status!=="resolved")throw Error("Generated read unavailable");
      expect(geometry.get(row.generatedElementId)).toMatchObject({kind:"line",start:{x:10,y:0},end:{x:10,y:11}});
    }
  }finally{native.dispose();}
});

it("public generated property proves the saved provider per concrete caller, not by shared names",async()=>{
  const {buildMultiDocumentImportGraph,analyzeMultiDocumentModuleSemantics,documentIdFromHost,moduleDeclarationContributor,savedSourceFingerprintFromHost}
    =await import("@nuinuicad/nui-language/workspace");
  const {createModuleRuntimeContext}=await import("@nuinuicad/nui-language");
  const id=documentIdFromHost("file:///native/main.nui");
  const operand="Provider.Dynamic#length";
  const source=["nui 1",'import "./lib.nui" as lib',"module Caller(I:number) {","instance Provider=lib::M(I:I)",
    `const Read:number=${operand}`,"point Visible=coordinate(x:Read,y:0)","}",
    "instance A=Caller(I:0)","instance B=Caller(I:2)"].join("\n");
  const saved=["nui 1","export module M(I:number){","for i in range(min:0,max:2,step:1){",
    "line L=segment(start:(i*10,0),end:(i*10,10+i))","}","export { Dynamic:L[I] }","}"].join("\n");
  const graph=await buildMultiDocumentImportGraph({root:{kind:"root-current",documentId:id,sourceRevision:9,normalizedSource:source},
    stagedAuthoredEndpoint:true,declarationContributors:[moduleDeclarationContributor],loader:{loadSavedDependency:async()=>({status:"loaded",snapshot:{
      kind:"dependency-saved",documentId:documentIdFromHost("file:///native/lib.nui"),savedSourceFingerprint:savedSourceFingerprintFromHost("lib:1"),
      normalizedSource:saved}})}});
  const artifact=graph.nodes.get(id)!.artifact;
  const compiled=compileDslDocument(source,{preparsed:artifact.parsed,sourceRevision:9,assignedStatementIds:artifact.statementIdByStatementIndex,
    stagedRootScalarReferenceRoles:true,moduleRuntimeContext:createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}))});
  expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("No saved graph");
  const snapshot={normalizedSource:source,sourceRevision:9};
  const query=queryDslCanvasRevealSourceTarget({source:snapshot,compiled,position:source.indexOf(operand)+2});
  if(query.status!=="resolved")throw Error("No source site");
  const proof=proveGeneratedOccurrenceInputSite(snapshot,compiled,query.target);
  expect(proof?.addresses).toHaveLength(2);
  if(!proof)throw Error("No public scalar proof");
  expect(new Set(proof.addresses.map(a=>a.targetTemplateId)).size).toBe(2);
  expect(new Set(proof.addresses.map(a=>a.consumerTemplateId)).size).toBe(2);
  const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
  const selected=prepareGeneratedOccurrenceInputInspection(proof,prepared.input);
  if(!selected)throw Error("No native proof");
  const native=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
  try{
    const actual=await native.evaluateInput(selected);
    expect(actual.errors).toEqual([]);
    const receipt=parseGeneratedOccurrenceInputInspectionResult(actual.generatedOccurrenceInputInspectionResult);
    expect(receipt?.status).toBe("complete");
    expect(receipt?.rows.length).toBe(2);
    const geometry=evaluationPayloadToResult(actual).computedGeometry;
    const x=receipt?.rows.map(row=>{
      if(row.status!=="resolved")throw Error("Generated read unavailable");
      const line=geometry.get(row.generatedElementId);
      if(line?.kind!=="line")throw Error("Missing generated line");
      return line.start.x;
    }).sort((a,b)=>a-b);
    expect(x).toEqual([0,20]);
  }finally{native.dispose();}
});

it.each(["root","example","module"] as const)("public generated next read follows the retired generic %s outer attempt",async scope=>{
  const operand="A.Dynamic#length";
  const body=["const instance A=M(I:1)","for k in range(min:0,max:1,step:1){",
    "for j in range(min:0,max:1,step:1) carry Total:number=0 {",`next Total=Total+${operand}`,"}",
    "point Visible=coordinate(x:Total,y:900)","}"];
  const source=["nui 1","module M(I:number){","for i in range(min:0,max:2,step:1){",
    "line L=segment(start:(i*10,0),end:(i*10,10+i))","}","export { Dynamic:L[I] }","}",
    ...(scope==="root"?body:[scope==="module"?"module Caller(){":"example {",...body,"}",...(scope==="module"?["instance Use=Caller()"]:[])])].join("\n");
  const snapshot={normalizedSource:source,sourceRevision:9},parsed=parseDslSnapshot(snapshot,true);
  const compiled=compileDslDocument(source,{preparsed:parsed,assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,"public-nested:"+i])),stagedRootScalarReferenceRoles:true});
  expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("No compiled document");
  const query=queryDslCanvasRevealSourceTarget({source:snapshot,compiled,position:source.indexOf(operand)+2});
  const proof=query.status==="resolved"?proveGeneratedOccurrenceInputSite(snapshot,compiled,query.target):null;
  expect(proof?.addresses).toHaveLength(1);
  if(!proof)throw Error("No public scalar proof");
  const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
  const selected=prepareGeneratedOccurrenceInputInspection(proof,prepared.input);
  if(!selected)throw Error("No native proof");
  const native=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
  try{
    const ordinary=await native.evaluateInput(prepared.input),actual=await native.evaluateInput(selected);
    const {generatedOccurrenceInputInspectionResult:receiptPayload,...same}=actual;
    const sort=(payload:typeof ordinary)=>({...payload,computedScalarBindings:[...payload.computedScalarBindings??[]].sort((a,b)=>a.bindingId.localeCompare(b.bindingId))});
    expect(sort(same)).toEqual(sort(ordinary));
    expect(actual.errors).toEqual([]);
    expect(actual.computedGeometry.flatMap(g=>g.kind==="point"&&g.name?.endsWith("Visible")?[g.x]:[])).toEqual([22,22]);
    const receipt=parseGeneratedOccurrenceInputInspectionResult(receiptPayload);
    expect(receipt?.status).toBe("complete");
    expect(receipt?.rows.map(r=>r.consumerOccurrencePath.map(step=>step.iterationIndex))).toEqual([[0,0],[0,1],[1,0],[1,1]]);
    expect(receipt?.rows.map(r=>r.status==="resolved"?r.targetOccurrencePath.at(-1)?.iterationIndex:null)).toEqual([1,1,1,1]);
  }finally{native.dispose();}
});

it.each([
 ["I",[0,2],"complete"],["I+0",[0,2],"complete"],["distance(P,Q)-10",[1,1],"complete"],
 ["Indices[0]",[0,2],"complete"],["I+1",[1,null],"partial"],["I+3",[null,null],"unavailable"],
 ["P#x+I",[0,2],"complete"],["L[0]#length-9",[1,1],"complete"]
] as const)("#2056 standalone generated export %s has exact selected-only native receipt",async (operand,expected,status)=>{
 const {buildMultiDocumentImportGraph,analyzeMultiDocumentModuleSemantics,documentIdFromHost,moduleDeclarationContributor}=await import("@nuinuicad/nui-language/workspace");
 const {createModuleRuntimeContext}=await import("@nuinuicad/nui-language");
 const source=["nui 1","module M(I:number){","point P=coordinate(x:0,y:0)","point Q=coordinate(x:11,y:0)","const Indices:number[]=[I]","for i in range(min:0,max:2,step:1){","line L=segment(start:(i*10,0),end:(i*10,10+i))","}","export { Dynamic:L["+operand+"] }","}","instance A=M(I:0)","instance B=M(I:2)"].join("\n");
 const id=documentIdFromHost("file:///native/export.nui");
 const graph=await buildMultiDocumentImportGraph({root:{kind:"root-current",documentId:id,sourceRevision:9,normalizedSource:source},stagedAuthoredEndpoint:true,declarationContributors:[moduleDeclarationContributor],loader:{loadSavedDependency:async()=>({status:"failed",reason:"missing"})}});
 const context=createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}));
 const artifact=graph.nodes.get(id)!.artifact;
 const compiled=compileDslDocument(source,{preparsed:artifact.parsed,sourceRevision:9,assignedStatementIds:artifact.statementIdByStatementIndex,stagedRootScalarReferenceRoles:true,moduleRuntimeContext:context});
 expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
 const query=queryDslCanvasRevealSourceTarget({source:{normalizedSource:source,sourceRevision:9},compiled,position:source.indexOf("Dynamic:L[")+8});
 expect(query).toMatchObject({status:"resolved",target:{kind:"semantic",semantic:{exactOccurrence:"export-entry"}}});
 if(query.status!=="resolved"||!isLastGoodDslDocument(compiled))throw Error("No compiled source");
 const proof=proveGeneratedOccurrenceInputSite({normalizedSource:source,sourceRevision:9},compiled,query.target);
 expect(proof?.addresses).toHaveLength(2);
 if(!proof)throw Error("No proof");
 const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
 const selected=prepareGeneratedOccurrenceInputInspection(proof,prepared.input);
 if(!selected)throw Error("No selected wire");
 const native=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
 try{
  const ordinary=await native.evaluateInput(prepared.input);
  const actual=await native.evaluateInput(selected);
  const {generatedOccurrenceInputInspectionResult:raw,...same}=actual;
  const norm=(payload:typeof ordinary)=>({...payload,computedScalarBindings:[...payload.computedScalarBindings??[]].sort((a,b)=>a.bindingId.localeCompare(b.bindingId))});
  expect(norm(same)).toEqual(norm(ordinary));
  const receipt=parseGeneratedOccurrenceInputInspectionResult(raw);
  expect(receipt?.status).toBe(status);
  expect(receipt?.rows.map(r=>r.status==="resolved"?r.targetOccurrencePath.at(-1)?.iterationIndex:null)).toEqual(expected);
  const evaluation=evaluationPayloadToResult(ordinary);
  const index=indexGeneratedCanvasSelection({elements:compiled.document.elements,evaluation,frame:{}});
  const eligibility=new Map([...index].map(([id,row])=>[id,{...row,visibilityToken:{}}]));
  if(!receipt)throw Error("No receipt");
  const resolve=(candidate:typeof receipt)=>resolveGeneratedOccurrenceReveal({receipt:{proof,native:candidate},input:prepared.input,evaluation,index,eligibility}).result;
  expect(resolve(receipt)).toMatchObject({status:status==="unavailable"?"failed":"resolved"});
  expect(proveGeneratedOccurrenceInputSite({normalizedSource:source,sourceRevision:10},compiled,query.target)).toBeNull();
  const selector=selected.inspectionSelector;
  if(selector?.mode!=="generatedOccurrenceInputs")throw Error("No selected wire");
  const cross={...selector,selector:{addresses:selector.selector.addresses.map((a,i)=>i===0?{...a,
    publicExport:selector.selector.addresses[1]!.publicExport,targetTemplateId:selector.selector.addresses[1]!.targetTemplateId}:a)}};
  const forged=parseGeneratedOccurrenceInputInspectionResult((await native.evaluateInput({...selected,inspectionSelector:cross})).generatedOccurrenceInputInspectionResult);
  if(operand==="I"){
    // A valid provider template cannot be paired with another concrete
    // provider's scalar parameter identity. The exact graph wire supplies
    // the native owner partition independently of the selected query.
    const [a,b]=selector.selector.addresses;
    if(!a?.publicExport||!b?.publicExport)throw Error("Missing public export");
    const swapped={...selector,selector:{addresses:[{...a,publicExport:{...a.publicExport,
      target:{...a.publicExport.target,index:b.publicExport.target.index}}},b]}};
    expect((await native.evaluateInput({...selected,inspectionSelector:swapped})).generatedOccurrenceInputInspectionResult).toBeUndefined();
  }
  if(forged){
    expect(forged.rows[0]?.status).toBe("unavailable");
    expect(resolve(forged)).toMatchObject({status:"failed"});
  }
 }finally{native.dispose();}
});


it.each(["I","Indices[0]"] as const)("#2056 an inactive nested provider does not suppress the active export (%s)",async operand=>{
  const {buildMultiDocumentImportGraph,analyzeMultiDocumentModuleSemantics,documentIdFromHost,moduleDeclarationContributor}=await import("@nuinuicad/nui-language/workspace");
  const {createModuleRuntimeContext}=await import("@nuinuicad/nui-language");
  const source=["nui 1","module M(I:number){","const Indices:number[]=[I]","for i in range(min:0,max:2,step:1){",
    "line L=segment(start:(i*10,0),end:(i*10,10+i))","}",`export { Dynamic:L[${operand}] }`,"}",
    "module Outer(I:number){","if(I>0){","instance In=M(I:I)","}","}","instance A=Outer(I:0)","instance B=Outer(I:2)"].join("\n");
  const id=documentIdFromHost("file:///native/conditional-export.nui"),snapshot={normalizedSource:source,sourceRevision:9};
  const graph=await buildMultiDocumentImportGraph({root:{kind:"root-current",documentId:id,...snapshot},stagedAuthoredEndpoint:true,
    declarationContributors:[moduleDeclarationContributor],loader:{loadSavedDependency:async()=>({status:"failed",reason:"missing"})}});
  const artifact=graph.nodes.get(id)!.artifact;
  const compiled=compileDslDocument(source,{preparsed:artifact.parsed,sourceRevision:9,assignedStatementIds:artifact.statementIdByStatementIndex,
    stagedRootScalarReferenceRoles:true,moduleRuntimeContext:createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}))});
  expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("No compiled source");
  const query=queryDslCanvasRevealSourceTarget({source:snapshot,compiled,position:source.indexOf("Dynamic:L[")+8});
  const proof=query.status==="resolved"?proveGeneratedOccurrenceInputSite(snapshot,compiled,query.target):null;
  expect(proof?.addresses).toHaveLength(2);
  if(!proof)throw Error("No export proof");
  const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
  const selected=prepareGeneratedOccurrenceInputInspection(proof,prepared.input);
  if(!selected)throw Error("No native query");
  const native=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
  try{
    const ordinary=await native.evaluateInput(prepared.input),actual=await native.evaluateInput(selected);
    const {generatedOccurrenceInputInspectionResult:raw,...same}=actual;
    const norm=(payload:typeof ordinary)=>({...payload,computedScalarBindings:[...payload.computedScalarBindings??[]].sort((a,b)=>a.bindingId.localeCompare(b.bindingId))});
    expect(norm(same)).toEqual(norm(ordinary));
    expect(actual.errors).toEqual([]);
    const receipt=parseGeneratedOccurrenceInputInspectionResult(raw);
    expect(receipt?.status).toBe("partial");
    expect(receipt?.rows.map(row=>row.status==="resolved"?row.targetOccurrencePath.at(-1)?.iterationIndex:null)).toEqual([null,2]);
    const evaluation=evaluationPayloadToResult(ordinary);
    const index=indexGeneratedCanvasSelection({elements:compiled.document.elements,evaluation,frame:{}});
    const eligibility=new Map([...index].map(([id,row])=>[id,{...row,visibilityToken:{}}]));
    if(!receipt)throw Error("No native receipt");
    expect(resolveGeneratedOccurrenceReveal({receipt:{proof,native:receipt},input:prepared.input,evaluation,index,eligibility}).result)
      .toMatchObject({status:"resolved",degradations:[{kind:"partial-targets",omittedCount:1}]});
  }finally{native.dispose();}
});

it.each([
  {mode:"direct",index:"I",expected:[[0,0],[1,1],[2,2]]},
  {mode:"property",index:"Guide#x",expected:[[0,0],[1,1],[2,2]]},
  {mode:"builtin",index:"distance(Base,Guide)-1",expected:[[0,0],[1,1],[2,2]]},
  {mode:"nestedIndex",index:"L[I]#length-10",expected:[[0,0],[1,1],[2,2]]},
  {mode:"invalid",index:"I+1",expected:[[0,1],[1,2],null]},
  {mode:"nestedProvider",index:"I",expected:[[0,0],[1,1],[2,2]]},
  {mode:"nestedCaller",index:"I",expected:[[0,0,0],[0,1,1],[1,0,1],[1,1,2]]},
] as const)("#2056 standalone export from generated Module provider $mode",async({mode,index:operand,expected})=>{
  const {buildMultiDocumentImportGraph,analyzeMultiDocumentModuleSemantics,documentIdFromHost,moduleDeclarationContributor}=await import("@nuinuicad/nui-language/workspace");
  const {createModuleRuntimeContext}=await import("@nuinuicad/nui-language");
  const source=["nui 1","module M(I:number,N:number){","point Base=coordinate(x:-1,y:0)","point Guide=coordinate(x:I,y:0)",
    "for n in range(min:0,max:2,step:1){","line L=segment(start:(N+n*10,0),end:(N+n*10,10+n))","}",
    `export { Dynamic:L[${operand}] }`,"}",
    ...(mode==="nestedProvider"?["module Outer(I:number){","instance Inner=M(I:I,N:I*100)","}","for k in range(min:0,max:2,step:1){","instance A=Outer(I:k)","}"]:
      mode==="nestedCaller"?["for k in range(min:0,max:1,step:1){","for j in range(min:0,max:1,step:1){",
        "instance A=M(I:k+j,N:k*1000+j*100)","}","}"]:
      ["for k in range(min:0,max:2,step:1){","instance A=M(I:k,N:k*100)","}"])].join("\n");
  const id=documentIdFromHost("file:///native/generated-provider.nui"),snapshot={normalizedSource:source,sourceRevision:9};
  const graph=await buildMultiDocumentImportGraph({root:{kind:"root-current",documentId:id,...snapshot},stagedAuthoredEndpoint:true,
    declarationContributors:[moduleDeclarationContributor],loader:{loadSavedDependency:async()=>({status:"failed",reason:"missing"})}});
  const artifact=graph.nodes.get(id)!.artifact;
  const compiled=compileDslDocument(source,{preparsed:artifact.parsed,sourceRevision:9,assignedStatementIds:artifact.statementIdByStatementIndex,
    stagedRootScalarReferenceRoles:true,moduleRuntimeContext:createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}))});
  expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("No compiled source");
  const query=queryDslCanvasRevealSourceTarget({source:snapshot,compiled,position:source.indexOf("Dynamic:L[")+8});
  const proof=query.status==="resolved"?proveGeneratedOccurrenceInputSite(snapshot,compiled,query.target):null;
  expect(proof?.addresses).toHaveLength(1);
  if(!proof)throw Error("No export proof");
  const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
  const selected=prepareGeneratedOccurrenceInputInspection(proof,prepared.input);
  if(!selected)throw Error("No native query");
  const native=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
  try{
    const ordinary=await native.evaluateInput(prepared.input),actual=await native.evaluateInput(selected);
    const {generatedOccurrenceInputInspectionResult:raw,...same}=actual;
    const norm=(payload:typeof ordinary)=>({...payload,computedScalarBindings:[...payload.computedScalarBindings??[]].sort((a,b)=>a.bindingId.localeCompare(b.bindingId))});
    expect(norm(same)).toEqual(norm(ordinary));
    expect(actual.errors).toEqual([]);
    const receipt=parseGeneratedOccurrenceInputInspectionResult(raw);
    expect(receipt?.status).toBe(mode==="invalid"?"partial":"complete");
    expect(receipt?.rows.map(row=>row.status==="resolved"?row.targetOccurrencePath.map(p=>p.iterationIndex):null)).toEqual(expected);
    const evaluation=evaluationPayloadToResult(ordinary);
    const index=indexGeneratedCanvasSelection({elements:compiled.document.elements,evaluation,frame:{}});
    const eligibility=new Map([...index].map(([id,row])=>[id,{...row,visibilityToken:{}}]));
    if(!receipt)throw Error("No native receipt");
    const resolve=(candidate:typeof receipt)=>resolveGeneratedOccurrenceReveal({receipt:{proof,native:candidate},input:prepared.input,evaluation,index,eligibility}).result;
    expect(resolve(receipt)).toMatchObject({status:"resolved"});
    const resolved=receipt.rows.filter(row=>row.status==="resolved");
    if(resolved.length>=2){
      const first=resolved[0]!,second=resolved[1]!;
      expect(resolve({...receipt,rows:receipt.rows.map(row=>row===first?{...first,generatedElementId:second.generatedElementId,targetOccurrencePath:second.targetOccurrencePath}:row)}))
        .toMatchObject({status:"failed"});
    }
  }finally{native.dispose();}
});

it.each([
  ["point alias","const V:point=P[1]","P[1]","point Use=coordinate(x:V#x,y:9)",[20]],
  ["line alias","const V:line=L[1]","L[1]","line Use=from(source:V)",[20]],
  ["offset","const V:point=offset(from:P[1],dx:0,dy:2)","P[1]","point Use=coordinate(x:V#x,y:9)",[20]],
  ["segment second","const V:line=segment(start:P[1],end:P[2])","P[2]","line Use=from(source:V)",[30]],
  ["conditional active","const V:line=if(true){L[1]}else{L[2]}","L[1]","line Use=from(source:V)",[20]],
  ["conditional inactive","const V:line=if(true){L[1]}else{L[2]}","L[2]","line Use=from(source:V)",[]],
  ["property","const V:point=coordinate(x:L[1]#length,y:2)","L[1]#length","point Use=coordinate(x:V#x,y:9)",[20]],
  ["measurement","const V:point=coordinate(x:distance(P[1],P[2]),y:0)","P[2]","point Use=coordinate(x:V#x,y:9)",[30]],
] as const)("#2056 immutable geometry carrier %s",async(label,decl,token,use,expected)=>{
  const source=["nui 1","for n in range(min:0,max:2,step:1){","point P=coordinate(x:10+n*10,y:20)",
    "line L=segment(start:(10+n*10,0),end:(10+n*10,10+n))","}",decl,use].join("\n");
  const snapshot={normalizedSource:source,sourceRevision:9},parsed=parseDslSnapshot(snapshot,true);
  const compiled=compileDslDocument(source,{preparsed:parsed,assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,"value:"+i])),stagedRootScalarReferenceRoles:true});
  expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("Missing geometry const");
  const query=queryDslCanvasRevealSourceTarget({source:snapshot,compiled,position:source.indexOf(token)+1});
  if(query.status!=="resolved")throw Error("Missing authored site "+label);
  const proof=proveGeneratedOccurrenceInputSite(snapshot,compiled,query.target);
  expect(proof?.addresses.every(a=>a.geometryValue)).toBe(true);
  if(!proof)throw Error("Missing exact value proof "+label);
  const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
  const selected=prepareGeneratedOccurrenceInputInspection(proof,prepared.input);
  if(!selected)throw Error("Missing native admission "+label);
  const native=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
  try{
    const ordinary=await native.evaluateInput(prepared.input),actual=await native.evaluateInput(selected);
    const {generatedOccurrenceInputInspectionResult:receipt,...sameOutput}=actual;
    expect(sameOutput).toEqual(ordinary);
    expect(actual.errors).toEqual([]);
    const result=parseGeneratedOccurrenceInputInspectionResult(receipt);
    expect(result?.status).toBe(expected.length?"complete":"unavailable");
    const evaluation=evaluationPayloadToResult(ordinary);
    expect(result?.rows.flatMap(r=>{
      if(r.status!=="resolved")return [];
      const g=evaluation.computedGeometry.get(r.generatedElementId);
      return g?.kind==="point"?[g.x]:g?.kind==="line"?[g.start.x]:[];
    })).toEqual(expected);
    if(!result)throw Error("Missing receipt");
    const frame={},selectionIndex=indexGeneratedCanvasSelection({elements:compiled.document.elements,evaluation,frame});
    const eligibility=new Map([...selectionIndex].map(([id,row])=>[id,{...row,visibilityToken:{}}]));
    const resolved=resolveGeneratedOccurrenceReveal({receipt:{proof,native:result},input:prepared.input,evaluation,index:selectionIndex,eligibility}).result;
    expect(resolved.status).toBe(expected.length?"resolved":"failed");
    // Stale prepared immutable program cannot authorize a selected address.
    expect(prepareGeneratedOccurrenceInputInspection(proof,{...prepared.input,geometryValueProgram:[]})).toBeNull();
  }finally{native.dispose();}
});

it.each(["root","module","generated-module"] as const)("#2056 immutable generated const uses each actual frame: %s",async mode=>{
  const body=["for n in range(min:0,max:2,step:1){","point P=coordinate(x:10+n*10,y:20)","}",
    "for j in range(min:0,max:2,step:1){","const V:point=P[j]","line Use=segment(start:V,end:(80,0))","}"];
  const source=["nui 1",...(mode==="root"?body:["module M(){",...body,"}",...(mode==="module"?["instance A=M()","instance B=M()"]:["for k in range(min:0,max:1,step:1){","instance A=M()","}"])])].join("\n");
  const snapshot={normalizedSource:source,sourceRevision:9},parsed=parseDslSnapshot(snapshot,true);
  const compiled=compileDslDocument(source,{preparsed:parsed,assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,"frame:"+i])),stagedRootScalarReferenceRoles:true});
  expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("Missing frame const");
  const query=queryDslCanvasRevealSourceTarget({source:snapshot,compiled,position:source.indexOf("P[j]")+1});
  if(query.status!=="resolved")throw Error("Missing frame site");
  const proof=proveGeneratedOccurrenceInputSite(snapshot,compiled,query.target);
  if(!proof)throw Error("Missing frame proof");
  const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
  const selected=prepareGeneratedOccurrenceInputInspection(proof,prepared.input);
  if(!selected)throw Error("Missing frame admission");
  const native=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
  try{
    const ordinary=await native.evaluateInput(prepared.input),actual=await native.evaluateInput(selected);
    const {generatedOccurrenceInputInspectionResult:receipt,...sameOutput}=actual;
    expect(sameOutput).toEqual(ordinary);
    expect(actual.errors).toEqual([]);
    const result=parseGeneratedOccurrenceInputInspectionResult(receipt);
    expect(result?.status).toBe("complete");
    const evaluation=evaluationPayloadToResult(ordinary);
    expect(result?.rows.flatMap(r=>{
      if(r.status!=="resolved")return [];
      const g=evaluation.computedGeometry.get(r.generatedElementId);
      return g?.kind==="point"?[g.x]:[];
    })).toEqual(mode==="root"?[10,20,30]:[10,20,30,10,20,30]);
    if(!result)throw Error("Missing frame receipt");
    const frame={},selectionIndex=indexGeneratedCanvasSelection({elements:compiled.document.elements,evaluation,frame});
    const eligibility=new Map([...selectionIndex].map(([id,row])=>[id,{...row,visibilityToken:{}}]));
    expect(resolveGeneratedOccurrenceReveal({receipt:{proof,native:result},input:prepared.input,evaluation,index:selectionIndex,eligibility}).result.status).toBe("resolved");
  }finally{native.dispose();}
});

it("#2056 immutable Module const selects different actual generated rows in each concrete instance",async()=>{
  const source=["nui 1","module M(I:number){","for n in range(min:0,max:2,step:1){",
    "line L=segment(start:(10+n*10,0),end:(10+n*10,10+n))","}",
    "const V:line=L[I]","line Use=from(source:V)","}","instance A=M(I:0)","instance B=M(I:2)"].join("\n");
  const snapshot={normalizedSource:source,sourceRevision:9},parsed=parseDslSnapshot(snapshot,true);
  const compiled=compileDslDocument(source,{preparsed:parsed,assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,"value-module:"+i])),stagedRootScalarReferenceRoles:true});
  expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("Missing Module");
  const query=queryDslCanvasRevealSourceTarget({source:snapshot,compiled,position:source.indexOf("L[I]")+1});
  if(query.status!=="resolved")throw Error("Missing source target");
  const proof=proveGeneratedOccurrenceInputSite(snapshot,compiled,query.target);
  if(!proof)throw Error("Missing proof");
  expect(proof.addresses).toHaveLength(2);
  const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
  const selected=prepareGeneratedOccurrenceInputInspection(proof,prepared.input);
  if(!selected)throw Error("Missing admission");
  const native=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
  try{
    const ordinary=await native.evaluateInput(prepared.input),actual=await native.evaluateInput(selected);
    const {generatedOccurrenceInputInspectionResult:receipt,...sameOutput}=actual;
    expect(sameOutput).toEqual(ordinary);
    const result=parseGeneratedOccurrenceInputInspectionResult(receipt);
    expect(result?.status).toBe("complete");
    const evaluation=evaluationPayloadToResult(ordinary);
    expect(result?.rows.flatMap(r=>{
      if(r.status!=="resolved")return [];
      const g=evaluation.computedGeometry.get(r.generatedElementId);
      return g?.kind==="line"?[g.start.x]:[];
    })).toEqual([10,30]);
    if(!result)throw Error("Missing native receipt");
    const frame={},selectionIndex=indexGeneratedCanvasSelection({elements:compiled.document.elements,evaluation,frame});
    const eligibility=new Map([...selectionIndex].map(([id,row])=>[id,{...row,visibilityToken:{}}]));
    expect(resolveGeneratedOccurrenceReveal({receipt:{proof,native:result},input:prepared.input,evaluation,index:selectionIndex,eligibility}).result.status).toBe("resolved");
    // A selected proof forged to reference another concrete instance is refused.
    const selector=selected.inspectionSelector;
    if(selector?.mode!=="generatedOccurrenceInputs")throw Error("Missing selector");
    const [left,right]=selector.selector.addresses;
    if(!left?.geometryValue||!right?.geometryValue)throw Error("Missing immutable addresses");
    const forged={...selected,inspectionSelector:{...selector,selector:{addresses:[{...left,geometryValue:right.geometryValue}]}}};
    expect((await native.evaluateInput(forged)).generatedOccurrenceInputInspectionResult).toBeUndefined();
  }finally{native.dispose();}
});

it("#2056 generated Module immutable construction records its own actual caller frame",async()=>{
  const source=["nui 1","module M(I:number){","for n in range(min:0,max:2,step:1){",
    "point P=coordinate(x:10+n*10,y:20)","}","const V:point=offset(from:P[I],dx:0,dy:2)",
    "line Use=segment(start:V,end:(80,0))","}","for k in range(min:0,max:2,step:1){","instance A=M(I:k)","}"].join("\n");
  const snapshot={normalizedSource:source,sourceRevision:9},parsed=parseDslSnapshot(snapshot,true);
  const compiled=compileDslDocument(source,{preparsed:parsed,assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,"generated-value:"+i])),stagedRootScalarReferenceRoles:true});
  expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("Missing generated Module");
  const query=queryDslCanvasRevealSourceTarget({source:snapshot,compiled,position:source.indexOf("P[I]")+1});
  if(query.status!=="resolved")throw Error("Missing generated const site");
  const proof=proveGeneratedOccurrenceInputSite(snapshot,compiled,query.target);
  if(!proof)throw Error("Missing generated const proof");
  const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
  const selected=prepareGeneratedOccurrenceInputInspection(proof,prepared.input);
  if(!selected)throw Error("Missing generated const admission");
  const native=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
  try{
    const ordinary=await native.evaluateInput(prepared.input),actual=await native.evaluateInput(selected);
    const {generatedOccurrenceInputInspectionResult:receipt,...sameOutput}=actual;
    expect(sameOutput).toEqual(ordinary);
    const result=parseGeneratedOccurrenceInputInspectionResult(receipt);
    expect(result?.status).toBe("complete");
    const evaluation=evaluationPayloadToResult(ordinary);
    expect(result?.rows.flatMap(r=>{
      if(r.status!=="resolved")return [];
      const g=evaluation.computedGeometry.get(r.generatedElementId);
      return g?.kind==="point"?[g.x]:[];
    })).toEqual([10,20,30]);
    if(!result)throw Error("Missing native receipt");
    const frame={},selectionIndex=indexGeneratedCanvasSelection({elements:compiled.document.elements,evaluation,frame});
    const eligibility=new Map([...selectionIndex].map(([id,row])=>[id,{...row,visibilityToken:{}}]));
    expect(resolveGeneratedOccurrenceReveal({receipt:{proof,native:result},input:prepared.input,evaluation,index:selectionIndex,eligibility}).result.status).toBe("resolved");
  }finally{native.dispose();}
});

it.each(["local","saved"] as const)("#2056 identical provider index ASTs retain exact immutable measurement argument paths: %s",async mode=>{
  const {buildMultiDocumentImportGraph,analyzeMultiDocumentModuleSemantics,documentIdFromHost,moduleDeclarationContributor,savedSourceFingerprintFromHost}=await import("@nuinuicad/nui-language/workspace");
  const {createModuleRuntimeContext}=await import("@nuinuicad/nui-language");
  const provider=[mode==="saved"?"export module M(I:number){":"module M(I:number){","for n in range(min:0,max:2,step:1){",
    "line L=segment(start:(10+n*10,0),end:(10+n*10,10+n))","}","export { Dynamic:L[I] }","}"];
  const source=["nui 1",...(mode==="saved"?['import "./lib.nui" as lib']:provider),
    `instance A=${mode==="saved"?"lib::":""}M(I:2)`,
    "const V:point=coordinate(x:distance(A.Dynamic#start,A.Dynamic#end),y:0)",
    "point Use=coordinate(x:V#x,y:V#y)",
    "const W:point=onLine(from:A.Dynamic#start,ratio:0.5)","point Read=coordinate(x:W#x,y:W#y)"].join("\n");
  const id=documentIdFromHost("file:///native/immutable-measure/main.nui");
  const graph=await buildMultiDocumentImportGraph({root:{kind:"root-current",documentId:id,sourceRevision:9,normalizedSource:source},
    stagedAuthoredEndpoint:true,declarationContributors:[moduleDeclarationContributor],loader:{loadSavedDependency:async()=>mode==="saved"?({status:"loaded",snapshot:{
      kind:"dependency-saved",documentId:documentIdFromHost("file:///native/immutable-measure/lib.nui"),savedSourceFingerprint:savedSourceFingerprintFromHost("measure:1"),
      normalizedSource:["nui 1",...provider].join("\n")}}):({status:"failed",reason:"missing"})}});
  const artifact=graph.nodes.get(id)!.artifact;
  const compiled=compileDslDocument(source,{preparsed:artifact.parsed,sourceRevision:9,assignedStatementIds:artifact.statementIdByStatementIndex,
    stagedRootScalarReferenceRoles:true,moduleRuntimeContext:createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}))});
  expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("Missing graph");
  const snapshot={normalizedSource:source,sourceRevision:9};
  const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
  const native=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
  try{
    const ordinary=await native.evaluateInput(prepared.input);
    expect(ordinary.errors).toEqual([]);
    const keys:string[]=[];
    for(const token of ["A.Dynamic#start","A.Dynamic#end","from:A.Dynamic#start"]){
      const query=queryDslCanvasRevealSourceTarget({source:snapshot,compiled,position:source.indexOf(token)+(token.startsWith("from:")?7:2)});
      if(query.status!=="resolved")throw Error("Missing operand "+token);
      const proof=proveGeneratedOccurrenceInputSite(snapshot,compiled,query.target);
      if(!proof)throw Error("Missing immutable operand proof "+token);
      keys.push(proof.addresses[0]!.parameterKey);
      const selected=prepareGeneratedOccurrenceInputInspection(proof,prepared.input);
      if(!selected)throw Error("Missing operand admission");
      const actual=await native.evaluateInput(selected);
      const {generatedOccurrenceInputInspectionResult:receipt,...sameOutput}=actual;
      expect(sameOutput).toEqual(ordinary);
      const result=parseGeneratedOccurrenceInputInspectionResult(receipt);
      expect(result?.status).toBe("complete");
      expect(result?.rows).toHaveLength(1);
      const row=result?.rows[0];
      expect(row?.status).toBe("resolved");
      const evaluation=evaluationPayloadToResult(ordinary),geometry=row?.status==="resolved"?evaluation.computedGeometry.get(row.generatedElementId):undefined;
      expect(geometry).toMatchObject({kind:"line",start:{x:30,y:0},end:{x:30,y:12}});
    }
    expect(keys[0]).not.toBe(keys[1]);
  }finally{native.dispose();}
});

it.each((["local","saved"] as const).flatMap(origin=>[false,true].map(nested=>({origin,nested}))))("#2056 immutable public alias uses exact consumed slot $origin nested=$nested",async({origin,nested})=>{
  const {buildMultiDocumentImportGraph,analyzeMultiDocumentModuleSemantics,documentIdFromHost,moduleDeclarationContributor,savedSourceFingerprintFromHost}=await import("@nuinuicad/nui-language/workspace");
  const {createModuleRuntimeContext}=await import("@nuinuicad/nui-language");
  // #3281 provides the ordinary bound value for the dynamic nested alias.
  const provider=[origin==="saved"?"export module M(I:number){":"module M(I:number){","for n in range(min:0,max:2,step:1){",
    "line L=segment(start:(10+n*10,0),end:(10+n*10,10+n))","}","export { Dynamic:L[I] }","}"];
  const body=[`instance A=${origin==="saved"?"lib::":""}M(I:${nested?"I":"2"})`,
    "const V:line=A.Dynamic","const W:line=V","line Read=from(source:W)","line Decoy=from(source:A.Dynamic)"];
  const source=["nui 1",...(origin==="saved"?['import "./lib.nui" as lib']:provider),
    ...(nested?["module Caller(I:number){",...body,"export { Read }","}","instance One=Caller(I:0)","instance Two=Caller(I:2)","line OutOne=from(source:One.Read)","line OutTwo=from(source:Two.Read)"]:body)].join("\n");
  const id=documentIdFromHost("file:///native/public-immutable/main.nui");
  const graph=await buildMultiDocumentImportGraph({root:{kind:"root-current",documentId:id,sourceRevision:9,normalizedSource:source},
    stagedAuthoredEndpoint:true,declarationContributors:[moduleDeclarationContributor],loader:{loadSavedDependency:async()=>origin==="saved"?({status:"loaded",snapshot:{
      kind:"dependency-saved",documentId:documentIdFromHost("file:///native/public-immutable/lib.nui"),savedSourceFingerprint:savedSourceFingerprintFromHost("alias:1"),
      normalizedSource:["nui 1",...provider].join("\n")}}):({status:"failed",reason:"missing"})}});
  const artifact=graph.nodes.get(id)!.artifact;
  const compiled=compileDslDocument(source,{preparsed:artifact.parsed,sourceRevision:9,assignedStatementIds:artifact.statementIdByStatementIndex,
    stagedRootScalarReferenceRoles:true,moduleRuntimeContext:createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}))});
  expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("Missing graph");
  const snapshot={normalizedSource:source,sourceRevision:9},query=queryDslCanvasRevealSourceTarget({source:snapshot,compiled,position:source.indexOf("A.Dynamic")+2});
  if(query.status!=="resolved")throw Error("Missing alias site");
  const proof=proveGeneratedOccurrenceInputSite(snapshot,compiled,query.target);
  if(!proof)throw Error("Missing public alias proof");
  expect(proof.addresses).toHaveLength(nested?2:1);
  expect(proof.addresses.every(a=>compiled.document!.elements.find(e=>e.id===a.consumerTemplateId)?.name==="Read")).toBe(true);
  const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
  const selected=prepareGeneratedOccurrenceInputInspection(proof,prepared.input);
  if(!selected)throw Error("Missing alias admission");
  const native=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
  try{
    const ordinary=await native.evaluateInput(prepared.input),actual=await native.evaluateInput(selected);
    const {generatedOccurrenceInputInspectionResult:receipt,...sameOutput}=actual;
    expect(sameOutput).toEqual(ordinary);
    expect(actual.errors).toEqual([]);
    const result=parseGeneratedOccurrenceInputInspectionResult(receipt);
    expect(result?.status).toBe("complete");
    const evaluation=evaluationPayloadToResult(ordinary);
    expect(result?.rows.flatMap(r=>{
      if(r.status!=="resolved")return [];
      const g=evaluation.computedGeometry.get(r.generatedElementId);
      return g?.kind==="line"?[g.start.x]:[];
    })).toEqual(nested?[10,30]:[30]);
    if(!result)throw Error("Missing receipt");
    const frame={},selectionIndex=indexGeneratedCanvasSelection({elements:compiled.document.elements,evaluation,frame});
    const eligibility=new Map([...selectionIndex].map(([id,row])=>[id,{...row,visibilityToken:{}}]));
    expect(resolveGeneratedOccurrenceReveal({receipt:{proof,native:result},input:prepared.input,evaluation,index:selectionIndex,eligibility}).result.status).toBe("resolved");
  }finally{native.dispose();}
});

it.each(["later-demand","early-demand"] as const)("#2056 retained immutable frame read survives actual sparse-demand replay %s",async mode=>{
  const provider=["nui 1","module M(I:number){","for i in range(min:0,max:2,step:1){","line L=segment(start:(i*10,0),end:(i*10,10+i))","}","export { Dynamic:L[I] }","}",
    "module S(I:number){","for i in range(min:0,max:2,step:1){","point P=coordinate(x:i*10,y:20)","}",
    "const V:point=offset(from:P[I],dx:0,dy:2)","line Use=segment(start:V,end:(80,0))","}","const instance A=M(I:1)"];
  const consumer=["instance X=S(I:k)"],demand=["for j in range(min:0,max:1,step:1) carry Total:number=0 {","next Total=Total+A.Dynamic#length","}","point Visible=coordinate(x:Total,y:900)"];
  const source=[...provider,"for k in range(min:0,max:2,step:1){",...(mode==="early-demand"?[...demand,...consumer]:[...consumer,...demand]),"}"].join("\n");
  const snapshot={normalizedSource:source,sourceRevision:9},parsed=parseDslSnapshot(snapshot,true);
  const compiled=compileDslDocument(source,{preparsed:parsed,assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,"retained-value:"+i])),stagedRootScalarReferenceRoles:true});
  expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("Missing graph");
  const query=queryDslCanvasRevealSourceTarget({source:snapshot,compiled,position:source.indexOf("P[I]")+2});
  if(query.status!=="resolved")throw Error("Missing site");
  const proof=proveGeneratedOccurrenceInputSite(snapshot,compiled,query.target);
  if(!proof)throw Error("Missing proof");
  const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
  const selected=prepareGeneratedOccurrenceInputInspection(proof,prepared.input);
  if(!selected)throw Error("Missing admission");
  const native=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
  try{
    const ordinary=await native.evaluateInput(prepared.input),actual=await native.evaluateInput(selected);
    const {generatedOccurrenceInputInspectionResult:receipt,...sameOutput}=actual;
    const sorted=(p:typeof ordinary)=>({...p,computedScalarBindings:[...p.computedScalarBindings??[]].sort((a,b)=>a.bindingId.localeCompare(b.bindingId))});
    expect(sorted(sameOutput)).toEqual(sorted(ordinary));
    expect(actual.errors).toEqual([]);
    expect(actual.computedGeometry.filter(g=>g.kind==="line"&&g.name?.includes("Use")).map(g=>g.kind==="line"?g.start.x:null)).toEqual([0,10,20]);
    const result=parseGeneratedOccurrenceInputInspectionResult(receipt);
    expect(result?.status).toBe("complete");
    expect(result?.rows.flatMap(r=>r.status==="resolved"?[r.targetOccurrencePath.map(p=>p.iterationIndex)]:[])).toEqual([[0,0],[1,1],[2,2]]);
  }finally{native.dispose();}
});

it.each(["start","end"] as const)("#2056 immutable onLine retains the authored endpoint %s",async endpoint=>{
  const source=["nui 1","for i in range(min:0,max:2,step:1){","line L=segment(start:(i*10,0),end:(i*10,10+i))","}",
    `const V:point=onLine(from:L[1]#${endpoint},ratio:0.5)`,"point Read=coordinate(x:V#x,y:V#y)"].join("\n");
  const snapshot={normalizedSource:source,sourceRevision:9},parsed=parseDslSnapshot(snapshot,true);
  const compiled=compileDslDocument(source,{preparsed:parsed,assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,"onLine:"+i])),stagedRootScalarReferenceRoles:true});
  expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("Missing graph");
  const query=queryDslCanvasRevealSourceTarget({source:snapshot,compiled,position:source.indexOf("L[1]#")+1});
  if(query.status!=="resolved")throw Error("Missing onLine site");
  const proof=proveGeneratedOccurrenceInputSite(snapshot,compiled,query.target);
  if(!proof)throw Error("Missing endpoint proof");
  const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
  const selected=prepareGeneratedOccurrenceInputInspection(proof,prepared.input);
  if(!selected)throw Error("Missing endpoint admission");
  const native=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
  try{
    const ordinary=await native.evaluateInput(prepared.input),actual=await native.evaluateInput(selected);
    const {generatedOccurrenceInputInspectionResult:receipt,...sameOutput}=actual;
    expect(sameOutput).toEqual(ordinary);expect(actual.errors).toEqual([]);
    const result=parseGeneratedOccurrenceInputInspectionResult(receipt);
    expect(result?.status).toBe("complete");
    expect(result?.rows).toHaveLength(1);
    const row=result?.rows[0];
    expect(row?.status).toBe("resolved");
    const evaluation=evaluationPayloadToResult(ordinary),g=row?.status==="resolved"?evaluation.computedGeometry.get(row.generatedElementId):undefined;
    expect(g).toMatchObject({kind:"line",start:{x:10,y:0},end:{x:10,y:11}});
  }finally{native.dispose();}
});
