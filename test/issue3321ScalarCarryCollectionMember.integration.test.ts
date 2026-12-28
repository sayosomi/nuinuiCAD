import {afterAll,beforeAll,expect,inject,it} from "vitest";
import {compileFreshCanonicalText,isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {createDslSemanticOccurrenceIndex,planDslRenameEditsResult,queryDslDefinition,queryDslReferences,queryDslReferenceSpellingEdits,type ScalarEvaluation} from "@nuinuicad/nui-language";
import {buildRecordImport} from "./issue1439Support";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
import {createRustStdioParityClient} from "./evaluationParitySupport";
import {prepareRustEvaluation} from "../src/geometry/rustEvaluationRunner";
import {RustEvaluationProcess} from "../src/node/rustEvaluationProcess";
import {nativeFrameLedger} from "../src/geometry/nativeFrameLedger";
import {nativeGeometryCarryCensus} from "../src/geometry/nativeGeometryCarryCensus";
import {inspectRuntimePublication} from "../src/geometry/runtimePublicationEvidence";
import {parseNativeScheduleReceipt} from "../src/node/nativeScheduleReceipt";

type Scope="root"|"example"|"module"|"saved";
type Shape="point"|"line"|"path";
const scopes=["root","example","module","saved"] as const;
const multiple=(scope:Scope)=>scope==="module"||scope==="saved";
const caller=["nui 1",'import "./lib.nui" as lib',"instance One=lib::T(N:0)","instance Two=lib::T(N:100)"].join("\n");
const wrap=(scope:Scope,body:readonly string[])=>
  (scope==="root"?["nui 1","const N:number=0",...body]:
  scope==="example"?["nui 1","example {","const N:number=0",...body,"}"]:
  scope==="module"?["nui 1","module T(N:number){",...body,"}","instance One=T(N:0)","instance Two=T(N:100)"]:
  ["nui 1","export module T(N:number){",...body,"}"]).join("\n");
let binary:string,rust:ReturnType<typeof createRustStdioParityClient>;
beforeAll(()=>{binary=inject("rustStdioParityBinaryPath" as never) as unknown as string;rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});});
afterAll(()=>rust?.dispose());
const compile=async(scope:Scope,body:readonly string[])=>{
  const source=wrap(scope,body);
  const compiled=scope==="saved"?(await buildRecordImport(caller,{"lib.nui":source},undefined,true)).compiled:compileFreshCanonicalText(source,true,true).doc;
  expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("missing canonical document");
  const elements=compiled.document.elements,options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex});
  const prepared=prepareRustEvaluation(elements,options);
  expect(prepared.rustEligible).toBe(true);
  return {compiled,elements,options,prepared};
};
const pointRows=(geometry:ReturnType<typeof evaluateElementsReferencePayload>["computedGeometry"])=>
  geometry.flatMap(g=>g.kind==="point"&&(g.name.endsWith("Incoming")||g.name==="Result")?[[g.name.endsWith("Incoming")?"Incoming":"Result",g.x,g.y]]:[])
    .sort((a,b)=>Number(a[1])-Number(b[1]));
const expectedRows=(scope:Scope,shape:Shape,dynamic:boolean)=>{
  const rows:(string|number)[][]=[["Incoming",3,4],["Result",dynamic?(shape==="point"?11:13):(shape==="point"?7:9),dynamic?12:8]];
  if(multiple(scope))rows.push(["Incoming",dynamic?107:103,dynamic?8:4],
    ["Result",dynamic?(shape==="point"?117:119):(shape==="point"?107:109),dynamic?18:8]);
  return rows;
};
const geometry=(shape:Shape,name:string,x:number,y:number)=>shape==="point"
  ?`point ${name}=coordinate(x:N+${x},y:${y})`
  :`line ${name}=segment(start:(N+${x},${y}),end:(N+${x+2},${y}))`;
const fixture=(shape:Shape,collection:"ordinary"|"carry"|"scalar",dynamic:boolean)=>{
  const direct=collection==="scalar",body=[geometry(shape,"A",3,4),geometry(shape,"B",7,8)];
  if(dynamic)body.push(geometry(shape,"C",11,12),geometry(shape,"D",17,18));
  body.push(`const Seed:${shape}[]=[${dynamic?"A,B":"A"}]`,`const Following:${shape}[]=[${dynamic?"C,D":"B"}]`);
  if(collection==="ordinary")body.push(`const Q:${shape}[]=Seed`,`const Held:${shape}[]=Following`);
  if(collection==="carry")body.push(`for i in range(min:0,max:0,step:1) carry Q:${shape}[]=Seed {`,"next Q=Seed","}",
      `for k in range(min:0,max:0,step:1) carry Held:${shape}[]=Following {`,"next Held=Following","}");
  if(dynamic)body.push("const K:number=if(N==0){0}else{1}");
  const suffix=shape==="point"?"":"#start",end=shape==="point"?"":"#end",index=dynamic?"K":"0";
  body.push(`for j in range(min:0,max:0,step:1) carry Last:point=${direct?"A":`Q[${index}]`}${suffix} {`,
    "point Incoming=from(source:Last)",`next Last=${direct?"B":`Held[${index}]`}${end}`,"}","point Result=from(source:Last)");
  return body;
};
for(const scope of scopes)for(const shape of ["point","line"] as const)for(const collection of ["ordinary","carry","scalar"] as const)
  it(`#3321 fixed ${scope} ${shape} ${collection}`,async()=>{
    const {elements,options,prepared}=await compile(scope,fixture(shape,collection,false));
    for(const result of [evaluateElementsReferencePayload(elements,options),await rust.evaluateInput(prepared.input)]){
      expect(result.errors).toEqual([]);expect(pointRows(result.computedGeometry)).toEqual(expectedRows(scope,shape,false));
    }
    const plans=prepared.input.bindingVersions?.immutableForGroups?.flatMap(p=>p.geometryCarries??[])??[];
    expect(plans).toHaveLength(multiple(scope)?2:1);
    if(collection!=="scalar")for(const plan of plans){
      expect(plan.initializerTarget).toMatchObject({kind:"geometryCollectionIndex",geometryType:shape,index:{kind:"numberLiteral",value:0}});
      expect(plan.nextTarget).toMatchObject({kind:"geometryCollectionIndex",geometryType:shape,index:{kind:"numberLiteral",value:0}});
      if(shape==="line"){expect(plan.initializerTarget).toHaveProperty("pointKey","start");expect(plan.nextTarget).toHaveProperty("pointKey","end");}
    }
  });
for(const scope of scopes)for(const shape of ["point","path"] as const)for(const collection of ["ordinary","carry"] as const)
  it(`#3321 dynamic ${scope} ${shape} ${collection}`,async()=>{
    const {elements,options,prepared}=await compile(scope,fixture(shape,collection,true));
    for(const result of [evaluateElementsReferencePayload(elements,options),await rust.evaluateInput(prepared.input)]){
      expect(result.errors).toEqual([]);expect(pointRows(result.computedGeometry)).toEqual(expectedRows(scope,shape,true));
    }
    const plans=prepared.input.bindingVersions?.immutableForGroups?.flatMap(p=>p.geometryCarries??[])??[];
    expect(plans).toHaveLength(multiple(scope)?2:1);
    for(const plan of plans){
      expect(plan.initializerTarget).toMatchObject({kind:"geometryCollectionIndex",geometryType:shape,index:{kind:"reference",type:{kind:"number"}}});
      expect(plan.nextTarget).toMatchObject({kind:"geometryCollectionIndex",geometryType:shape,index:{kind:"reference",type:{kind:"number"}}});
    }
    if(multiple(scope))expect(plans[0]!.initializerTarget).not.toEqual(plans[1]!.initializerTarget);
  });
for(const scope of ["root","module"] as const)for(const phase of ["seed","next","invalid-index","wrong-type"] as const)
  it(`#3321 phase ${scope} ${phase}`,async()=>{
    const seed=phase==="seed"?"Q[0]":phase==="invalid-index"?"Q[0.5]":phase==="wrong-type"?"Wrong[0]":"A";
    const following=phase==="next"?"Held[0]":"B";
    const body=[geometry("point","A",3,4),geometry("point","B",7,8),geometry("line","L",3,4),"const Q:point[]=[A]","const Held:point[]=[B]","const Wrong:line[]=[L]",
      `for j in range(min:0,max:0,step:1) carry Last:point=${seed} {`,"point Incoming=from(source:Last)",`next Last=${following}`,"}","point Result=from(source:Last)"];
    const {elements,options,prepared}=await compile(scope,body);
    for(const result of [evaluateElementsReferencePayload(elements,options),await rust.evaluateInput(prepared.input)]){
      if(phase==="seed"||phase==="next"){expect(result.errors).toEqual([]);expect(pointRows(result.computedGeometry)).toEqual(expectedRows(scope,"point",false));}
      else if(phase==="invalid-index"){expect(pointRows(result.computedGeometry).some(row=>row[0]==="Incoming")).toBe(false);expect(result.errors.length).toBeGreaterThan(0);}
      else expect(pointRows(result.computedGeometry)).toEqual([]);
    }
  });
for(const collection of ["ordinary","carry","recurrent"] as const)
  it(`#3321 actual schedule selected member authority ${collection}`,async()=>{
    const body=fixture("line",collection==="recurrent"?"carry":collection,false);
    if(collection==="recurrent"){
      const initial=body.findIndex(line=>line.startsWith("for i "));
      body[initial]=body[initial]!.replace("max:0","max:3");
      body[initial+1]="next Q=Q";
    }
    const {compiled,prepared}=await compile("root",body);
    const process=new RustEvaluationProcess(binary,{scheduleReceipt:true});
    try{
      const wire=await process.requestWithWireReceipt(prepared.input,{}),journal=wire.scheduleReceipt,decoded=inspectRuntimePublication(wire.payload);
      if(!journal||decoded.status!=="decoded")throw Error("missing actual journal/publication");
      const ledger=nativeFrameLedger(prepared.input,journal,compiled.bindingVersions,undefined,decoded.result);
      expect(ledger).toBeDefined();if(!ledger)throw Error("missing frame authority");
      const env={lookupBinding:():ScalarEvaluation=>({status:"error",type:null,issueCode:"evaluation-binding-unavailable"})};
      const result=decoded.result,rows=result.forGroupGeneratedRows??[];
      const prove=(proof:typeof journal)=>nativeGeometryCarryCensus(prepared.input,proof,ledger,rows,result,env);
      expect(prove(journal)).toMatchObject({status:"matched"});
      const selected=journal.events.find(event=>event.kind==="typedCarry"&&event.carryType==="geometry"&&event.phase==="seed");
      if(!selected||selected.kind!=="typedCarry")throw Error("missing selected seed");
      const target=selected.values[0]?.target;if(!target||typeof target!=="object"||!("kind" in target))throw Error("missing selected receipt");
      expect(target).toMatchObject({kind:"collectionIndex",index:0,member:{kind:"drawable",geometryType:"point",pointKey:"start"}});
      for(const patch of [{index:1},{collectionValueId:"foreign"},{member:{...("member" in target?target.member as object:{}),pointKey:"end"}}]){
        const forged=structuredClone(journal);
        const row=forged.events.find(e=>e.kind==="typedCarry"&&e.carryType==="geometry"&&e.phase==="seed");
        if(!row||row.kind!=="typedCarry")throw Error("missing forged seed");
        row.values[0]!.target={...target,...patch};
        expect(parseNativeScheduleReceipt(forged)).toBeDefined();
        expect(prove(forged)).toBe("mismatch");
      }
      if(collection==="carry"){
        const forged=structuredClone(journal);
        const prior=forged.events.find(event=>event.kind==="typedCarry"&&event.carryType==="geometryCollection"&&event.phase==="commit");
        if(!prior||prior.kind!=="typedCarry")throw Error("missing prior capture receipt");
        const node=prior.values[0]!.node as {kind:string;members:Record<string,unknown>[]};
        expect(node.kind).toBe("leaf");
        node.members[0]!.elementId="foreign-captured-member";
        expect(parseNativeScheduleReceipt(forged)).toBeDefined();
        expect(prove(forged)).toBe("mismatch");
      }
    }finally{process.dispose();}
  });

for(const scope of scopes){
  it(`#3321 captured endpoint stage and scalar carry snapshots ${scope}`,async()=>{
    const body=["line A=segment(start:(N+3,4),end:(N+5,4))","line B=segment(start:(N+7,8),end:(N+9,8))",
      "const Earlier:path=B","move B(from:(0,0),to:(10,20))","const Shifted:path=B","move B(from:(0,0),to:(100,200))",
      "const Q:path[]=[A]","const Held:path[]=[Earlier,Shifted]","const K:number=1",
      "for j in range(min:0,max:1,step:1) carry Last:point=Q[0]#start {","point Incoming=from(source:Last)","next Last=Held[K]#end","}",
      "point Result=from(source:Last)"];
    const {elements,options,prepared}=await compile(scope,body);
    const ns=multiple(scope)?[0,100]:[0];
    const expected=ns.flatMap(n=>[["Incoming",n+3,4],["Incoming",n+19,28],["Result",n+19,28]]);
    for(const result of [evaluateElementsReferencePayload(elements,options),await rust.evaluateInput(prepared.input)]){
      expect(result.errors).toEqual([]);expect(pointRows(result.computedGeometry)).toEqual(expected);
    }
  });
  it(`#3321 zero iteration retains selected seed ${scope}`,async()=>{
    const body=fixture("path","carry",false);
    const n=body.findIndex(s=>s.startsWith("for j "));
    body.splice(n,1,"const Empty:number[]=[]","for j in Empty carry Last:point=Q[0]#start {");
    const {elements,options,prepared}=await compile(scope,body);
    for(const result of [evaluateElementsReferencePayload(elements,options),await rust.evaluateInput(prepared.input)]){
      expect(result.errors).toEqual([]);expect(pointRows(result.computedGeometry)).toEqual((multiple(scope)?[0,100]:[0]).map(n=>["Result",n+3,4]));
    }
  });
  it(`#3321 current generated member captured by scalar carry next ${scope}`,async()=>{
    const body=["point A=coordinate(x:N+3,y:4)","const Q:point[]=[A]",
      "for j in range(min:0,max:1,step:1) carry Last:point=Q[0] {","point Incoming=from(source:Last)",
      "point Generated=coordinate(x:N+7+j*10,y:8)","const Held:point[]=[Generated]","next Last=Held[0]","}","point Result=from(source:Last)"];
    const {elements,options,prepared}=await compile(scope,body);
    for(const result of [evaluateElementsReferencePayload(elements,options),await rust.evaluateInput(prepared.input)]){
      expect(result.errors).toEqual([]);expect(pointRows(result.computedGeometry)).toEqual((multiple(scope)?[0,100]:[0]).flatMap(n=>[["Incoming",n+3,4],["Incoming",n+7,8],["Result",n+17,8]]));
    }
  });
  for(const selected of [false,true])it(`#3321 ${scope} ${selected?"selected":"unselected"} poison`,async()=>{
    const body=["line A=segment(start:(N+3,4),end:(N+5,4))","line B=segment(start:(N+7,8),end:(N+9,8))",
      "const Bad:path=segment(start:(1/0,8),end:(9,8))","const Q:path[]=[A]","const Held:path[]=[B,Bad]",
      "for j in range(min:0,max:0,step:1) carry Last:point=Q[0]#start {","point Incoming=from(source:Last)",
      `next Last=Held[${selected?1:0}]#end`,"}","point Result=from(source:Last)"];
    const {elements,options,prepared}=await compile(scope,body);
    for(const result of [evaluateElementsReferencePayload(elements,options),await rust.evaluateInput(prepared.input)]){
      if(selected){expect(result.errors.length).toBeGreaterThan(0);expect(pointRows(result.computedGeometry).some(row=>row[0]==="Result")).toBe(false);}
      else{expect(result.errors).toEqual([]);expect(result.geometryValueErrors??[]).toEqual([]);expect(pointRows(result.computedGeometry)).toEqual(expectedRows(scope,"path",false));}
    }
  });
  it(`#3321 ordinary mapped endpoint ${scope}`,async()=>{
    const body=["line A=segment(start:(N+3,4),end:(N+5,4))","line B=segment(start:(N+7,8),end:(N+9,8))",
      "const Source:path[]=[A,B]","const Q:path[]=for item in Source {item}","const K:number=1",
      "for j in range(min:0,max:0,step:1) carry Last:point=Q[0]#start {","point Incoming=from(source:Last)","next Last=Q[K]#end","}","point Result=from(source:Last)"];
    const {elements,options,prepared}=await compile(scope,body);
    for(const result of [evaluateElementsReferencePayload(elements,options),await rust.evaluateInput(prepared.input)]){
      expect(result.errors).toEqual([]);expect(pointRows(result.computedGeometry)).toEqual(expectedRows(scope,"path",false));
    }
  });
}

it("#3321 strict native carry-only typed target shape rejects forged selector and owner",async()=>{
  const {prepared}=await compile("root",fixture("line","ordinary",false));
  const original=prepared.input.bindingVersions?.immutableForGroups?.find(p=>p.geometryCarries?.length)?.geometryCarries?.[0]?.initializerTarget as Record<string,unknown>;
  expect(original.kind).toBe("geometryCollectionIndex");
  for(const patch of [{pointKey:"middle"},{pointKey:null},{pointKey:undefined},{geometryType:"point"},{stagePath:["base"]},
    {collectionValueId:"foreign"},{collectionValueId:"foreign",statementId:"foreign"},{statementIndex:999},{collectionLength:-1},{index:{kind:"booleanLiteral",value:true,span:{start:0,end:1},type:{kind:"boolean"}}}]){
    const clone=structuredClone(prepared.input),plan=clone.bindingVersions?.immutableForGroups?.find(p=>p.geometryCarries?.length);
    if(!plan?.geometryCarries?.[0])throw Error("missing carry wire");
    plan.geometryCarries[0].initializerTarget={...original,...patch};
    await expect(rust.evaluateInput(clone)).rejects.toThrow();
  }
});

for(const scope of scopes)it(`#3321 exact authored collection and index source identity ${scope}`,async()=>{
  const source=wrap(scope,fixture("path","ordinary",true));
  const fresh=compileFreshCanonicalText(source,true,true),compiled=fresh.doc;
  expect(fresh.diagnostics).toEqual([]);
  const revision=compiled.spans.sourceMap.sourceRevision,query={source:{normalizedSource:source,sourceRevision:revision},semantic:{sourceRevision:revision,compiled}};
  const occurrenceIndex=createDslSemanticOccurrenceIndex(compiled);
  for(const [name,declaration,refs] of [
    ["Q",source.indexOf("const Q:")+6,[source.indexOf("Q[K]#start")]],
    ["Held",source.indexOf("const Held:")+6,[source.indexOf("Held[K]#end")]],
    ["K",source.indexOf("const K:")+6,[source.indexOf("Q[K]#start")+2,source.indexOf("Held[K]#end")+5]]
  ] as const){
    const range=(from:number)=>({from,to:from+name.length});
    const owners=occurrenceIndex.occurrences.filter(o=>o.from===declaration&&o.to===declaration+name.length);
    expect(owners).toHaveLength(1);
    for(const position of refs){
      expect(occurrenceIndex.occurrences.filter(o=>o.from===position&&o.to===position+name.length)).toEqual([expect.objectContaining({kind:"reference",identity:owners[0]!.identity})]);
      expect(queryDslDefinition({...query,position})?.declarationRange).toEqual(range(declaration));
    }
    expect(queryDslReferences({...query,position:declaration})?.referenceRanges).toEqual(refs.map(range));
    const expected=[declaration,...refs].map(from=>({...range(from),expectedText:name,newText:"Renamed"}));
    for(const position of [declaration,...refs]){
      const rename=planDslRenameEditsResult(query,position,"Renamed");
      expect(rename.status).toBe("ok");
      if(rename.status==="ok")expect(rename.plan.edits).toEqual(expected);
    }
    const changed=[...expected].sort((a,b)=>b.from-a.from).reduce((text,edit)=>text.slice(0,edit.from)+edit.newText+text.slice(edit.to),source);
    const candidate=scope==="saved"?(await buildRecordImport(caller,{"lib.nui":changed},undefined,true)).compiled:compileFreshCanonicalText(changed,true,true).doc;
    expect(candidate.diagnostics).toEqual([]);
    if(!isLastGoodDslDocument(candidate))throw Error("renamed carry source not canonical");
    const elements=candidate.document.elements,options=buildEvaluationOptions({compiledDocument:candidate,evaluationLimitIndex:candidate.document.evaluationLimitIndex});
    const prepared=prepareRustEvaluation(elements,options);
    expect(prepared.rustEligible).toBe(true);
    for(const result of [evaluateElementsReferencePayload(elements,options),await rust.evaluateInput(prepared.input)]){
      expect(result.errors).toEqual([]);expect(pointRows(result.computedGeometry)).toEqual(expectedRows(scope,"path",true));
    }
  }
});


it("#3321 ordinary indexed reference spelling retains precise independent collection/index controls",async()=>{
  const body=["point A=coordinate(x:3,y:4)","point B=coordinate(x:7,y:8)","const Q:point[]=[A]","const Held:point[]=[B]","const K:number=0",
    "for j in range(min:0,max:0,step:1) carry Last:point=::Q[::K] {","point Incoming=from(source:Last)","next Last=::Held[::K]","}","point Result=from(source:Last)",
    "line Probe=segment(start: ::Q[::K],end:B)"];
  const source=wrap("root",body),fresh=compileFreshCanonicalText(source,true,true),compiled=fresh.doc;
  expect(fresh.diagnostics).toEqual([]);
  const revision=compiled.spans.sourceMap.sourceRevision,snapshot={normalizedSource:source,sourceRevision:revision};
  for(const token of ["::Q","::K"]){
    const from=source.lastIndexOf(token);
    expect(queryDslReferenceSpellingEdits(snapshot,compiled,from+1).shorten).toEqual({from,to:from+token.length,expectedText:token,newText:token.slice(2)});
  }
  const {elements,options,prepared}=await compile("root",body);
  for(const result of [evaluateElementsReferencePayload(elements,options),await rust.evaluateInput(prepared.input)]){
    expect(result.errors).toEqual([]);expect(pointRows(result.computedGeometry)).toEqual(expectedRows("root","point",false));
  }
});

for(const shape of ["generated","map","dynamic"] as const)it(`#3321 actual journal verifies ${shape} selected member`,async()=>{
  const body=shape==="generated"?["point A=coordinate(x:3,y:4)","const Q:point[]=[A]",
    "for j in range(min:0,max:1,step:1) carry Last:point=Q[0] {","point Incoming=from(source:Last)",
    "point Generated=coordinate(x:7+j*10,y:8)","const Held:point[]=[Generated]","next Last=Held[0]","}","point Result=from(source:Last)"]:
    shape==="map"?["line A=segment(start:(3,4),end:(5,4))","line B=segment(start:(7,8),end:(9,8))",
      "const Source:path[]=[A,B]","const Q:path[]=for item in Source {item}","const K:number=1",
      "for j in range(min:0,max:0,step:1) carry Last:point=Q[0]#start {","point Incoming=from(source:Last)","next Last=Q[K]#end","}","point Result=from(source:Last)"]:
    fixture("path","carry",true);
  const {compiled,prepared}=await compile("root",body);
  const process=new RustEvaluationProcess(binary,{scheduleReceipt:true});
  try{
    const wire=await process.requestWithWireReceipt(prepared.input,{}),journal=wire.scheduleReceipt,decoded=inspectRuntimePublication(wire.payload);
    if(!journal||decoded.status!=="decoded")throw Error("missing actual journal/publication");
    const ledger=nativeFrameLedger(prepared.input,journal,compiled.bindingVersions,undefined,decoded.result);
    if(!ledger)throw Error("missing exact ledger");
    const result=decoded.result;
    // The isolated fixture owns one constant K with the independent
    // expected value (1 for map, 0 for dynamic). The receipt cannot supply it.
    const scalar=compiled.bindingAnalysis?.catalog.bindings.find(binding=>binding.name==="K");
    const env={lookupBinding:(bindingId:string):ScalarEvaluation=>scalar?.id===bindingId?
      {status:"ok",type:{kind:"number"},value:{kind:"number",value:shape==="map"?1:0}}:
      {status:"error",type:null,issueCode:"evaluation-binding-unavailable"}};
    const prove=(proof:typeof journal)=>nativeGeometryCarryCensus(prepared.input,proof,ledger,decoded.result.forGroupGeneratedRows??[],result,env);
    expect(prove(journal)).toMatchObject({status:"matched"});
    const forged=structuredClone(journal);
    const commit=forged.events.find(event=>event.kind==="typedCarry"&&event.carryType==="geometry"&&event.phase==="commit");
    if(!commit||commit.kind!=="typedCarry")throw Error("missing commit");
    const target=commit.values[0]?.target as {kind:string;index:number;member:Record<string,unknown>};
    expect(target.kind).toBe("collectionIndex");
    target.member=target.member.kind==="geometryValue"?{...target.member,occurrence:{sourceStatementId:"foreign",instancePath:[]}}:
      {...target.member,elementId:"foreign"};
    expect(prove(forged)).toBe("mismatch");
  }finally{process.dispose();}
});

for(const scope of scopes)it(`#3321 selected endpoint from a captured mapped collection ${scope}`,async()=>{
  const body=["line A=segment(start:(N+3,4),end:(N+5,4))","line B=segment(start:(N+7,8),end:(N+9,8))",
    "const Base:path[]=[A,B]","for i in range(min:0,max:1,step:1) carry Q:path[]=Base {",
    "const Mapped:path[]=for item in Q {item}","next Q=Mapped","}","const K:number=1",
    "for j in range(min:0,max:0,step:1) carry Last:point=Q[0]#start {","point Incoming=from(source:Last)","next Last=Q[K]#end","}","point Result=from(source:Last)"];
  const {elements,options,prepared}=await compile(scope,body);
  for(const result of [evaluateElementsReferencePayload(elements,options),await rust.evaluateInput(prepared.input)]){
    expect(result.errors).toEqual([]);expect(pointRows(result.computedGeometry)).toEqual(expectedRows(scope,"path",false));
  }
});
