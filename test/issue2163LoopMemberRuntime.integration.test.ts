import {afterAll,beforeAll,expect,inject,it} from "vitest";
import {compileFreshCanonicalText,isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
import {evaluationPayloadToResult} from "../src/geometry/evaluationPayload";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";
import {prepareRustEvaluation} from "../src/geometry/rustEvaluationRunner";
import {createRustStdioParityClient} from "./evaluationParitySupport";
import {buildRecordImport} from "./issue1439Support";

let rust:ReturnType<typeof createRustStdioParityClient>;
beforeAll(()=>{rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});});
afterAll(()=>rust?.dispose());
const cases:readonly [string,readonly string[],string|null][]=[
  ["reads the selected range value, not the ordinal", ["for i in range(min:-100,max:100,step:100) {", "point Mark=coordinate(x:i,y:0)", "}", "const Read:number=Mark[2].loop.i", "point Out=coordinate(x:Read,y:0)"], null],
  ["reads both nested frame identities and uses the selected actual collection value", ["const Items:number[]=[7,23]", "for i in range(min:5,max:7,step:2) {", "for item in Items {", "point Mark=coordinate(x:i,y:item)", "}", "}", "const Outer:number=Mark[3].loop.i", "const Inner:number=Mark[3].loop.item"], null],
  ["distinguishes optional none from an actual scalar value", ["const Items:number?[]=[none,23]", "for item in Items {", "point Mark=coordinate(x:1,y:0)", "}", "const Absent:number?=Mark[0].loop.item", "const Present:number?=Mark[1].loop.item"], null],
  ["reads a bare singleton and refuses ambiguous or invalid ordinals", ["for i in range(min:7,max:7,step:1) {", "point Mark=coordinate(x:i,y:0)", "}", "const Read:number=Mark.loop.i"], null],
  ["reads a bare singleton and refuses ambiguous or invalid ordinals", ["for i in range(min:7,max:9,step:2) {", "point Mark=coordinate(x:i,y:0)", "}", "const Read:number=Mark.loop.i", "const Invalid:number=Mark[2].loop.i", "const Negative:number=Mark[-1].loop.i"], null],
  ["captures an executed binder even when the owner's coordinate evaluation fails", ["for i in range(min:7,max:7,step:1) {", "point Mark=coordinate(x:1/(i-i),y:0)", "}", "const Read:number=Mark[0].loop.i"], null],
  ["does not read an unpublished gated frame or force a short-circuited read", ["for i in range(min:7,max:7,step:1) {", "if (false) {", "point Mark=coordinate(x:i,y:0)", "}", "}", "const Read:number=Mark[0].loop.i"], null],
  ["does not read an unpublished gated frame or force a short-circuited read", ["const Items:boolean[]=[true]", "for item in Items {", "point Mark=coordinate(x:1,y:0)", "}", "const Safe:boolean=false && Mark[99].loop.item"], null],
  ["retains typed direct construction argument without an intermediate const", ["for i in range(min:7,max:7,step:1) {", "point Mark=coordinate(x:i,y:0)", "}", "point Out=coordinate(x:Mark[0].loop.i,y:0)"], null],
  ["preserves per-Module invocation binder ownership", ["module M(N:number) {", "for i in range(min:N,max:N,step:1) {", "point Mark=coordinate(x:0,y:0)", "}", "const Read:number=Mark[0].loop.i", "point Out=coordinate(x:Read,y:N)", "}", "instance A=M(N:7)", "instance B=M(N:100)"], null],
  ["reads the actual nominal Record field from the selected frame", ["record Pair(x:number)", "const A:Pair=Pair(x:7)", "const B:Pair=Pair(x:23)", "const Items:Pair[]=[A,B]", "for item in Items {", "point Mark=coordinate(x:1,y:0)", "}", "const Read:number=Mark[1].loop.item.x"], null],
  ["reads a selected immutable geometry coordinate instead of an ordinal", ["const Items:point[]=[(7,2),(23,3)]", "for item in Items {", "point Mark=coordinate(x:1,y:0)", "}", "const Read:number=Mark[1].loop.item#x"], null],
  ["reads whole immutable geometry through its ordinary value occurrence", ["const Items:point[]=[(7,2),(23,3)]", "for item in Items {", "point Mark=coordinate(x:1,y:0)", "}", "const P:point=Mark[1].loop.item", "point Out=from(source:P)"], null],
  ["evaluates a measurement on the actual selected geometry binder", ["const Items:point[]=[(7,2),(23,3)]", "for item in Items {", "point Mark=coordinate(x:1,y:0)", "}", "point Origin=coordinate(x:0,y:0)", "const Read:number=distance(Mark[1].loop.item,Origin)"], null],
  ["direct drawable geometry input consumes only the selected binder", ["const Items:point[]=[(7,2),(23,3)]", "for item in Items {", "point Mark=coordinate(x:1,y:0)", "}", "point Out=from(source:Mark[1].loop.item)"], null],
  ["direct Module geometry input remains private to its concrete invocation", ["module M(N:number) {", "const Items:point[]=[(7+N,2),(23+N,3)]", "for item in Items {", "point Mark=coordinate(x:1,y:0)", "}", "point Out=from(source:Mark[1].loop.item)", "}", "instance A=M(N:0)", "instance B=M(N:100)"], null],
  ["reads the exact selected line path and endpoint without making a drawable alias", ["point A=coordinate(x:0,y:0)", "point B=coordinate(x:2,y:0)", "point C=coordinate(x:7,y:3)", "line Left=segment(start:A,end:B)", "line Right=segment(start:B,end:C)", "const Items:line[]=[Left,Right]", "for item in Items {", "point Mark=coordinate(x:1,y:0)", "}", "const Read:number=Mark[1].loop.item#length", "point Out=from(source:Mark[1].loop.item#end)"], null],
  ["whole nominal Record value preserves its scalar field identity", ["record Pair(x:number)", "const A:Pair=Pair(x:7)", "const B:Pair=Pair(x:23)", "const Items:Pair[]=[A,B]", "for item in Items {", "point Mark=coordinate(x:1,y:0)", "}", "const R:Pair=Mark[1].loop.item", "const Read:number=R.x"], null],
  ["whole optional nominal Record preserves explicit none vs some in coalesce", ["record Pair(x:number)", "const A:Pair=Pair(x:7)", "const B:Pair=Pair(x:23)", "const Items:Pair?[]=[none,A]", "for item in Items {", "point Mark=coordinate(x:1,y:0)", "}", "const R:Pair=Mark[0].loop.item ?? B", "const S:Pair=Mark[1].loop.item ?? B", "const Read:number=R.x", "const Other:number=S.x"], null],
  ["sparse Module captures the selected binder without evaluating its poison drawable", ["module M() {", "for i in range(min:7,max:9,step:2) {", "point Mark=coordinate(x:1/(i-i),y:0)", "point Unrelated=coordinate(x:1/(i-i),y:0)", "}", "const Read:number=Mark[1].loop.i", "export {Read}", "}", "instance I=M()", "point Out=coordinate(x:I.Read,y:0)"], "I"],
  ["sparse dynamic selection evaluates only the reached geometry binder input", ["module M(good:number,bad:number,I:number) {", "const A:point=coordinate(x:good,y:3)", "const B:point=coordinate(x:bad,y:4)", "const Items:point[]=[A,B]", "for item in Items {", "point Mark=coordinate(x:1/0,y:0)", "}", "const Read:number=Mark[I].loop.item#x", "export {Read}", "}", "instance M0=M(good:23,bad:1/0,I:0)", "point Out=coordinate(x:M0.Read,y:0)"], "M0"],
  ["nested sparse selection keeps flattened ordinal and both lexical owners", ["module M() {", "for i in range(min:5,max:7,step:2) {", "for j in range(min:11,max:13,step:2) {", "point Mark=coordinate(x:1/0,y:0)", "}", "}", "const Read:number=Mark[3].loop.i*100+Mark[3].loop.j", "export {Read}", "}", "instance M0=M()", "point Out=coordinate(x:M0.Read,y:0)"], "M0"],
];
for(const [ordinal,[name,body,sparse]] of cases.entries())it(`#2163 ${ordinal+1} ${name}`,async()=>{
  const compiled=compileFreshCanonicalText(["nui 1",...body].join("\n"),true,true).currentCompiled;
  expect(compiled.diagnostics).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("missing compiled document");
  const elements=compiled.document.elements,options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined});
  if(sparse)options.calculationOnlyModuleIds=new Set([elements.find(element=>element.name===sparse)!.id]);
  const prepared=prepareRustEvaluation(elements,options);
  expect(prepared.rustEligible).toBe(true);
  const reference=evaluationPayloadToResult(evaluateElementsReferencePayload(elements,options));
  const result=evaluationPayloadToResult(await rust.evaluateInput(prepared.input));
  const reads=compiled.bindingAnalysis?.catalog.bindings.filter(binding=>binding.kind==="typed"&&["Read","Outer","Inner","Absent","Present","Invalid","Negative","Safe","Other"].includes(binding.name))??[];
  for(const binding of reads){
    const projected=(value:import("@nuinuicad/nui-language").ScalarEvaluation|undefined)=>value?.status==="ok"?{status:value.status,value:value.value}:{status:value?.status,issueCode:value?.issueCode};
    const actual=projected(result.computedScalarBindings?.get(binding.id)),expected=projected(reference.computedScalarBindings?.get(binding.id));
    if(expected.status==="ok"&&expected.value?.kind==="number"){
      expect(actual,binding.name).toEqual({status:"ok",value:{kind:"number",value:expect.closeTo(expected.value.value,10)}});
    }else expect(actual,binding.name).toEqual(expected);
  }
  const points=(geometry:typeof reference.computedGeometry)=>[...geometry.values()].flatMap(value=>value.kind==="point"&&value.name.endsWith("Out")?[[value.name,value.x,value.y]]:[]).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
  expect(points(result.computedGeometry)).toEqual(points(reference.computedGeometry));
  if(!reference.errors.length)expect(result.errors).toEqual([]);
  if(sparse)expect([...result.computedGeometry.values()].some(row=>row.name.endsWith("Mark")||row.name.endsWith("Unrelated"))).toBe(false);
});

type ExpectedScalar = number | string | boolean | null;
const verifyMatrix = async (
  compiled:ReturnType<typeof compileFreshCanonicalText>["currentCompiled"],
  expected:Readonly<Record<string,ExpectedScalar>>,
  pointRows:readonly (readonly [string,number,number])[]=[],
  textRows:readonly (readonly [string,string])[]=[]
)=>{
  expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("missing canonical document");
  const elements=compiled.document.elements,options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined});
  const prepared=prepareRustEvaluation(elements,options);
  expect(prepared.rustEligible).toBe(true);
  for(const payload of [evaluateElementsReferencePayload(elements,options),await rust.evaluateInput(prepared.input)]){
    const result=evaluationPayloadToResult(payload);
    expect(result.errors).toEqual([]);
    for(const [name,value] of Object.entries(expected)){
      const binding=compiled.bindingAnalysis?.catalog.bindings.find(b=>b.kind==="typed"&&b.name===name);
      expect(binding,name).toBeDefined();
      const actual=result.computedScalarBindings?.get(binding!.id);
      expect(actual?.status,name).toBe("ok");
      if(actual?.status!=="ok")throw Error(`missing ${name}`);
      if(value===null)expect(actual.value).toEqual({kind:"none"});
      else expect(actual.value).toMatchObject({value});
    }
    for(const [name,x,y] of pointRows)expect([...result.computedGeometry.values()]).toContainEqual(expect.objectContaining({kind:"point",name,x,y}));
    for(const [name,text] of textRows)expect([...result.computedGeometry.values()]).toContainEqual(expect.objectContaining({kind:"text",name,text}));
  }
};
const bodyDocument=(body:readonly string[])=>compileFreshCanonicalText(["nui 1",...body].join("\n"),true,true).currentCompiled;
const marker=["point Mark=coordinate(x:1,y:0)"];
it("#2163 strings and boolean in actual text and conditional consumers",async()=>{
  await verifyMatrix(bodyDocument([
    'const Words:string[]=["","abc"]',"for word in Words {",...marker,"}",
    "const Read:string=Mark[0].loop.word","const Other:string=Mark[1].loop.word",
    "text Label=label(text:Mark[1].loop.word,anchor:none,size:3)",
    "const Flags:boolean[]=[false,true]","for flag in Flags {","point Flag=coordinate(x:0,y:0)","}",
    "const Absent:boolean=Flag[0].loop.flag","const Present:boolean=Flag[1].loop.flag",
    "if (Flag[1].loop.flag) {","point Out=coordinate(x:7,y:9)","}"
  ]),{Read:"",Other:"abc",Absent:false,Present:true},[["Out",7,9]],[["Label","abc"]]);
});
it("#2163 choice binder keeps exact nominal options and selected value",async()=>{
  await verifyMatrix(bodyDocument(["const Items:choice(left,right)[]=[@right,@left]","for item in Items {",...marker,"}","const Read:choice(left,right)=Mark[0].loop.item","const Other:choice(left,right)=Mark[1].loop.item"]),{Read:"right",Other:"left"});
});
it("#2163 Example dynamic selector and ordered scalar carry",async()=>{
  await verifyMatrix(bodyDocument(["example {","const N:number=1","const Items:number[]=[7,23]","for j in Items carry total:number=0 {",...marker,"next total=total+j","}","const Read:number=Mark[N].loop.j","point Out=coordinate(x:Read,y:total)","}"]),{},[["Out",23,30]]);
});
for (const mode of ["alias","direct"] as const) it(`#2163 root incoming nested geometry carry captures each actual selected generation via ${mode}`,async()=>{
  await verifyMatrix(bodyDocument([
    "const Seed:point[]=[(7,2)]","const Later:point[]=[(23,3)]",
    "for i in range(min:0,max:1,step:1) carry a:point[]=Seed {",
    ...(mode==="alias"?["const Items:point[]=a"]:[]),`for item in ${mode==="alias"?"Items":"a"} {`,"point Mark=from(source:item)","}",
    "next a=Later","}",
    "const Read:number=Mark[0].loop.item#x","const Other:number=Mark[1].loop.item#x",
    "point Out=from(source:Mark[1].loop.item)"
  ]),{Read:7,Other:23},[["Out",23,3]]);
});
for (const mode of ["direct","alias","ordinary"] as const) it(`#2163 root completed geometry carry or ordinary source captures selected frame via ${mode}`,async()=>{
  const expected=mode==="ordinary"?7:23;
  await verifyMatrix(bodyDocument([
    "const Seed:point[]=[(7,2)]","const Later:point[]=[(23,3)]",
    "for i in range(min:0,max:0,step:1) carry a:point[]=Seed {",
    "next a=Later","}",
    ...(mode==="alias"?["const Items:point[]=a"]:[]),
    `for item in ${mode==="direct"?"a":mode==="alias"?"Items":"Seed"} {`,
    "point Mark=from(source:item)","}",
    "const Read:number=Mark[0].loop.item#x",
    "point Out=from(source:Mark[0].loop.item)"
  ]),{Read:expected},[["Out",expected,mode==="ordinary"?2:3]]);
});
it("#2163 root incoming nested scalar collection carry captures each actual selected generation",async()=>{
  await verifyMatrix(bodyDocument([
    "const Seed:number[]=[7]","for i in range(min:0,max:1,step:1) carry a:number[]=Seed {",
    "for item in a {","point Mark=coordinate(x:item,y:0)","}","next a=[23]","}",
    "const Read:number=Mark[0].loop.item","const Other:number=Mark[1].loop.item",
    "point Out=coordinate(x:Mark[1].loop.item,y:Mark[1].loop.i)"
  ]),{Read:7,Other:23},[["Out",23,1]]);
});
it("#2163 root optional point explicit none versus some, selected property and whole coalesced input",async()=>{
  await verifyMatrix(bodyDocument([
    "point A=coordinate(x:7,y:2)","point Spare=coordinate(x:99,y:3)","const Items:point?[]=[none,A]","for item in Items {",...marker,"}",
    "const Read:number?=Mark[0].loop.item?#x","const Other:number?=Mark[1].loop.item?#x",
    "const P:point=Mark[0].loop.item ?? Spare","const Q:point=Mark[1].loop.item ?? Spare",
    "point Out=from(source:P)","point OtherOut=from(source:Q)"
  ]),{Read:null,Other:7},[["Out",99,3],["OtherOut",7,2]]);
});
it("#2163 nested nominal Record field and optional absence",async()=>{
  await verifyMatrix(bodyDocument([
    "record InnerRec(x:number)","record OuterRec(inner:InnerRec,y:number)","const A:OuterRec=OuterRec(inner:InnerRec(x:7),y:3)",
    "const B:OuterRec=OuterRec(inner:InnerRec(x:23),y:5)","const Items:OuterRec[]=[A,B]","for item in Items {",...marker,"}",
    "const Read:number=Mark[1].loop.item.inner.x","const Other:number=Mark[0].loop.item.y"
  ]),{Read:23,Other:3});
});
it("#2163 same-document path whole and endpoint property return exact selected path",async()=>{
  await verifyMatrix(bodyDocument([
    "line A=segment(start:(0,0),end:(2,0))","line B=segment(start:(1,1),end:(7,1))","path Left=from(source:A)","path Right=from(source:B)",
    "const Items:path[]=[Left,Right]","for item in Items {",...marker,"}",
    "const Read:number=Mark[1].loop.item#length","const P:path=Mark[1].loop.item","point Out=from(source:P#end)"
  ]),{Read:6},[["Out",7,1]]);
});

it("#2163 saved Module exact independent invocation owners",async()=>{
  const lib=["nui 1","export module M(N:number){","const Items:point[]=[(7+N,2),(23+N,3)]","for item in Items {",...marker,"}","point Out=from(source:Mark[1].loop.item)","export {Out}","}"].join("\n");
  const caller=["nui 1",'import "./lib.nui" as lib',"instance One=lib::M(N:0)","instance Two=lib::M(N:100)","point Out=from(source:One.Out)","point OtherOut=from(source:Two.Out)"].join("\n");
  const {compiled}=await buildRecordImport(caller,{"lib.nui":lib},undefined,true);
  await verifyMatrix(compiled,{},[["Out",23,3],["OtherOut",123,3]]);
});

it("#2163 hidden presentation leaves an executed binder readable but disabled owner never supplies one",async()=>{
  const compiled=bodyDocument([
    "for i in range(min:7,max:7,step:1) {","point Hidden=coordinate(x:i,y:0)","point Disabled=coordinate(x:i,y:0)","}",
    "const Read:number=Hidden[0].loop.i","const Refused:number=Disabled[0].loop.i"
  ]);
  expect(compiled.diagnostics).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("missing compiled document");
  // Presentation state is no longer authored via retired DSL arguments.
  // Exercise the evaluator's existing model activity projection directly.
  const options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined});
  const elements=compiled.document.elements.map(element=>element.name==="Hidden"?{...element,activity:"hidden" as const,visible:false}:
    element.name==="Disabled"?{...element,activity:"disabled" as const,enabled:false}:element);
  const prepared=prepareRustEvaluation(elements,options);
  expect(prepared.rustEligible).toBe(true);
  for(const payload of [evaluateElementsReferencePayload(elements,options),await rust.evaluateInput(prepared.input)]){
    const out=evaluationPayloadToResult(payload);
    const get=(name:string)=>out.computedScalarBindings?.get(compiled.bindingAnalysis!.catalog.bindings.find(binding=>binding.name===name&&binding.kind==="typed")!.id);
    expect(get("Read")).toMatchObject({status:"ok",value:{kind:"number",value:7}});
    expect(get("Refused")).toMatchObject({status:"error"});
  }
});
it("#2163 empty collection, failed binder and dynamic out-of-bounds are distinct from valid captures",async()=>{
  const compiled=bodyDocument([
    "const Empty:number[]=[]","for item in Empty {","point EmptyMark=coordinate(x:1,y:0)","}",
    "const Values:number[]=[7,1/0]","for item in Values {",...marker,"}",
    "const Index:number=2","const Good:number=Mark[0].loop.item","const Bad:number=Mark[1].loop.item",
    "const Missing:number=Mark[Index].loop.item","const NoRows:number=EmptyMark[0].loop.item"
  ]);
  expect(compiled.diagnostics).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("missing compiled document");
  const elements=compiled.document.elements,options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined});
  const prepared=prepareRustEvaluation(elements,options);
  expect(prepared.rustEligible).toBe(true);
  for(const payload of [evaluateElementsReferencePayload(elements,options),await rust.evaluateInput(prepared.input)]){
    const out=evaluationPayloadToResult(payload);
    const get=(name:string)=>out.computedScalarBindings?.get(compiled.bindingAnalysis!.catalog.bindings.find(binding=>binding.name===name&&binding.kind==="typed")!.id);
    expect(get("Good")).toMatchObject({status:"ok",value:{kind:"number",value:7}});
    expect(get("Bad")).toMatchObject({status:"error"});
    expect(get("Missing")).toMatchObject({status:"error",issueCode:"evaluation-collection-index-invalid"});
    expect(get("NoRows")).toMatchObject({status:"error",issueCode:"evaluation-collection-index-invalid"});
  }
});

it("#2163/#3187 typed geometry measurement keeps the exact selected loop owner before nominal projection",async()=>{
  await verifyMatrix(bodyDocument([
    "const Items:point[]=[(3,4),(6,8)]","for item in Items {",...marker,"}",
    "point Origin=coordinate(x:0,y:0)",
    "const Read:number=distance(Mark[1].loop.item,Origin)",
    "const Other:number=distance(Mark[0].loop.item,Origin)",
    "const One:point[]=[(3,4)]","for item in One {","point Single=coordinate(x:1,y:0)","}",
    "const Bare:number=distance(Single.loop.item,Origin)",
    "point Direct=coordinate(x:distance(Mark[1].loop.item,Origin),y:1)",
    "if (distance(Mark[0].loop.item,Origin)==5){","point Gated=coordinate(x:5,y:2)","}",
    'text Label=label(text:"${distance(Mark[1].loop.item,Origin)}",anchor:none,size:3)'
  ]),{Read:10,Other:5,Bare:5},[["Direct",10,1],["Gated",5,2]],[["Label","10"]]);
});
it("#2163/#3187 selected line endpoint reaches the exact builtin endpoint role",async()=>{
  await verifyMatrix(bodyDocument([
    "line A=segment(start:(3,4),end:(9,4))","line B=segment(start:(6,8),end:(6,18))",
    "const Items:line[]=[A,B]","for item in Items {",...marker,"}",
    "point Origin=coordinate(x:0,y:0)",
    "const Read:number=distance(Mark[1].loop.item#start,Origin)",
    "const Other:number=lineAngle(Mark[0].loop.item#start,Mark[0].loop.item#end)"
  ]),{Read:10,Other:0});
});
for(const operand of ["Mark[0].loop.missing","Mark[0].loop.item#start"] as const)
it(`#2163/#3187 rejects unproved binder geometry operand ${operand}`,()=>{
  const c=bodyDocument(["const Items:point[]=[(3,4)]","for item in Items {",...marker,"}",
    "point Origin=coordinate(x:0,y:0)",`const Read:number=distance(${operand},Origin)`]);
  expect(c.diagnostics.some(d=>d.severity==="error")).toBe(true);
});
