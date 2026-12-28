import {describe,expect,it} from "vitest";
import {compileFreshCanonicalText,isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {evaluateElements} from "./evaluate";
import {buildEvaluationOptions} from "./productionEvaluationContext";
const evaluate=(body:readonly string[],calculationOnly?:string)=>{
 const result=compileFreshCanonicalText(["nui 1",...body].join("\n"),true,true),compiled=result.currentCompiled;
 expect(result.status,JSON.stringify(compiled.diagnostics)).toBe("valid");
 expect(compiled.diagnostics).toEqual([]);
 if(!isLastGoodDslDocument(compiled))throw Error("Missing compiled geometry");
 const options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined});
 if(calculationOnly) options.calculationOnlyModuleIds=new Set([compiled.document.elements.find(e=>e.name===calculationOnly)!.id]);
 return {compiled,result:evaluateElements(compiled.document.elements,options)};
};
const scalar=(evaluation:ReturnType<typeof evaluate>,name:string)=>{
 const id=evaluation.compiled.bindingAnalysis?.catalog.bindings.find(binding=>binding.name===name&&binding.kind==="typed")?.id;
 expect(id).toBeDefined();
 return evaluation.result.computedScalarBindings?.get(id!);
};
describe("#2163 selected actual scalar binder snapshots",()=>{
 it("reads the selected range value, not the ordinal",()=>{
  const out=evaluate(["for i in range(min:-100,max:100,step:100) {","point Mark=coordinate(x:i,y:0)","}","const Read:number=Mark[2].loop.i","point Out=coordinate(x:Read,y:0)"]);
  expect(out.result.errors).toEqual([]);
  expect(scalar(out,"Read")).toMatchObject({status:"ok",value:{kind:"number",value:100}});
 });
 it("reads both nested frame identities and uses the selected actual collection value",()=>{
  const out=evaluate(["const Items:number[]=[7,23]","for i in range(min:5,max:7,step:2) {","for item in Items {","point Mark=coordinate(x:i,y:item)","}","}","const Outer:number=Mark[3].loop.i","const Inner:number=Mark[3].loop.item"]);
  expect(out.result.errors).toEqual([]);
  expect(scalar(out,"Outer")).toMatchObject({status:"ok",value:{kind:"number",value:7}});
  expect(scalar(out,"Inner")).toMatchObject({status:"ok",value:{kind:"number",value:23}});
 });
 it("distinguishes optional none from an actual scalar value",()=>{
  const out=evaluate(["const Items:number?[]=[none,23]","for item in Items {","point Mark=coordinate(x:1,y:0)","}","const Absent:number?=Mark[0].loop.item","const Present:number?=Mark[1].loop.item"]);
  expect(out.result.errors).toEqual([]);
  expect(scalar(out,"Absent")).toMatchObject({status:"ok",value:{kind:"none"}});
  expect(scalar(out,"Present")).toMatchObject({status:"ok",value:{kind:"number",value:23}});
 });
 it("reads a bare singleton and refuses ambiguous or invalid ordinals",()=>{
  const single=evaluate(["for i in range(min:7,max:7,step:1) {","point Mark=coordinate(x:i,y:0)","}","const Read:number=Mark.loop.i"]);
  expect(scalar(single,"Read")).toMatchObject({status:"ok",value:{kind:"number",value:7}});
  const multiple=evaluate(["for i in range(min:7,max:9,step:2) {","point Mark=coordinate(x:i,y:0)","}","const Read:number=Mark.loop.i","const Invalid:number=Mark[2].loop.i","const Negative:number=Mark[-1].loop.i"]);
  expect(scalar(multiple,"Read")).toMatchObject({status:"error",issueCode:"evaluation-collection-index-unavailable"});
  expect(scalar(multiple,"Invalid")).toMatchObject({status:"error",issueCode:"evaluation-collection-index-invalid"});
  expect(scalar(multiple,"Negative")).toMatchObject({status:"error",issueCode:"evaluation-collection-index-invalid"});
 });
 it("captures an executed binder even when the owner's coordinate evaluation fails",()=>{
  const out=evaluate(["for i in range(min:7,max:7,step:1) {","point Mark=coordinate(x:1/(i-i),y:0)","}","const Read:number=Mark[0].loop.i"]);
  expect(out.result.errors.length).toBeGreaterThan(0);
  expect(scalar(out,"Read")).toMatchObject({status:"ok",value:{kind:"number",value:7}});
 });
 it("does not read an unpublished gated frame or force a short-circuited read",()=>{
  const out=evaluate(["for i in range(min:7,max:7,step:1) {","if (false) {","point Mark=coordinate(x:i,y:0)","}","}","const Read:number=Mark[0].loop.i"]);
  expect(scalar(out,"Read")).toMatchObject({status:"error"});
  const skipped=evaluate(["const Items:boolean[]=[true]","for item in Items {","point Mark=coordinate(x:1,y:0)","}","const Safe:boolean=false && Mark[99].loop.item"]);
  expect(scalar(skipped,"Safe")).toMatchObject({status:"ok",value:{kind:"boolean",value:false}});
 });
 it("retains typed direct construction argument without an intermediate const",()=>{
  const out=evaluate(["for i in range(min:7,max:7,step:1) {","point Mark=coordinate(x:i,y:0)","}","point Out=coordinate(x:Mark[0].loop.i,y:0)"]);
  expect(out.result.errors).toEqual([]);
  expect([...out.result.computedGeometry.values()]).toContainEqual(expect.objectContaining({kind:"point",name:"Out",x:7,y:0}));
 });
 it("preserves per-Module invocation binder ownership",()=>{
  const out=evaluate(["module M(N:number) {","for i in range(min:N,max:N,step:1) {","point Mark=coordinate(x:0,y:0)","}","const Read:number=Mark[0].loop.i","point Out=coordinate(x:Read,y:N)","}","instance A=M(N:7)","instance B=M(N:100)"]);
  expect(out.result.errors).toEqual([]);
  expect([...out.result.computedGeometry.values()].filter(row=>row.kind==="point"&&row.name.endsWith("Out"))).toEqual(expect.arrayContaining([expect.objectContaining({x:7,y:7}),expect.objectContaining({x:100,y:100})]));
 });
 it("reads the actual nominal Record field from the selected frame",()=>{
  const out=evaluate(["record Pair(x:number)","const A:Pair=Pair(x:7)","const B:Pair=Pair(x:23)","const Items:Pair[]=[A,B]","for item in Items {","point Mark=coordinate(x:1,y:0)","}","const Read:number=Mark[1].loop.item.x"]);
  expect(scalar(out,"Read")).toMatchObject({status:"ok",value:{kind:"number",value:23}});
 });
 it("reads a selected immutable geometry coordinate instead of an ordinal",()=>{
  const out=evaluate(["const Items:point[]=[(7,2),(23,3)]","for item in Items {","point Mark=coordinate(x:1,y:0)","}","const Read:number=Mark[1].loop.item#x"]);
  expect(scalar(out,"Read")).toMatchObject({status:"ok",value:{kind:"number",value:23}});
 });
 it("reads whole immutable geometry through its ordinary value occurrence",()=>{
  const out=evaluate(["const Items:point[]=[(7,2),(23,3)]","for item in Items {","point Mark=coordinate(x:1,y:0)","}","const P:point=Mark[1].loop.item","point Out=from(source:P)"]);
  expect(out.result.errors).toEqual([]);
  expect([...out.result.computedGeometry.values()]).toContainEqual(expect.objectContaining({kind:"point",name:"Out",x:23,y:3}));
 });
 it("evaluates a measurement on the actual selected geometry binder",()=>{
  const out=evaluate(["const Items:point[]=[(7,2),(23,3)]","for item in Items {","point Mark=coordinate(x:1,y:0)","}","point Origin=coordinate(x:0,y:0)","const Read:number=distance(Mark[1].loop.item,Origin)"]);
  expect(scalar(out,"Read")).toMatchObject({status:"ok",value:{kind:"number",value:Math.hypot(23,3)}});
 });
 it("direct drawable geometry input consumes only the selected binder",()=>{
  const out=evaluate(["const Items:point[]=[(7,2),(23,3)]","for item in Items {","point Mark=coordinate(x:1,y:0)","}","point Out=from(source:Mark[1].loop.item)"]);
  expect(out.result.errors).toEqual([]);
  expect([...out.result.computedGeometry.values()]).toContainEqual(expect.objectContaining({kind:"point",name:"Out",x:23,y:3}));
 });
 it("direct Module geometry input remains private to its concrete invocation",()=>{
  const out=evaluate(["module M(N:number) {","const Items:point[]=[(7+N,2),(23+N,3)]","for item in Items {","point Mark=coordinate(x:1,y:0)","}","point Out=from(source:Mark[1].loop.item)","}","instance A=M(N:0)","instance B=M(N:100)"]);
  expect(out.result.errors).toEqual([]);
  expect([...out.result.computedGeometry.values()].filter(row=>row.kind==="point"&&row.name.endsWith("Out"))).toEqual(expect.arrayContaining([expect.objectContaining({x:23,y:3}),expect.objectContaining({x:123,y:3})]));
 });
 it("reads the exact selected line path and endpoint without making a drawable alias",()=>{
  const out=evaluate(["point A=coordinate(x:0,y:0)","point B=coordinate(x:2,y:0)","point C=coordinate(x:7,y:3)","line Left=segment(start:A,end:B)","line Right=segment(start:B,end:C)","const Items:line[]=[Left,Right]","for item in Items {","point Mark=coordinate(x:1,y:0)","}","const Read:number=Mark[1].loop.item#length","point Out=from(source:Mark[1].loop.item#end)"]);
  expect(out.result.errors).toEqual([]);
  expect(scalar(out,"Read")).toMatchObject({status:"ok",value:{kind:"number",value:Math.hypot(5,3)}});
  expect([...out.result.computedGeometry.values()]).toContainEqual(expect.objectContaining({kind:"point",name:"Out",x:7,y:3}));
 });
 it("whole nominal Record value preserves its scalar field identity",()=>{
  const out=evaluate(["record Pair(x:number)","const A:Pair=Pair(x:7)","const B:Pair=Pair(x:23)","const Items:Pair[]=[A,B]","for item in Items {","point Mark=coordinate(x:1,y:0)","}","const R:Pair=Mark[1].loop.item","const Read:number=R.x"]);
  expect(scalar(out,"Read")).toMatchObject({status:"ok",value:{kind:"number",value:23}});
 });
 it("whole optional nominal Record preserves explicit none vs some in coalesce",()=>{
  const out=evaluate(["record Pair(x:number)","const A:Pair=Pair(x:7)","const B:Pair=Pair(x:23)","const Items:Pair?[]=[none,A]","for item in Items {","point Mark=coordinate(x:1,y:0)","}","const R:Pair=Mark[0].loop.item ?? B","const S:Pair=Mark[1].loop.item ?? B","const Read:number=R.x","const Other:number=S.x"]);
  expect(scalar(out,"Read")).toMatchObject({status:"ok",value:{kind:"number",value:23}});
  expect(scalar(out,"Other")).toMatchObject({status:"ok",value:{kind:"number",value:7}});
 });
 it("sparse Module captures the selected binder without evaluating its poison drawable",()=>{
  const out=evaluate(["module M() {","for i in range(min:7,max:9,step:2) {","point Mark=coordinate(x:1/(i-i),y:0)","point Unrelated=coordinate(x:1/(i-i),y:0)","}","const Read:number=Mark[1].loop.i","export {Read}","}","instance I=M()","point Out=coordinate(x:I.Read,y:0)"],"I");
  expect(out.result.errors).toEqual([]);
  expect([...out.result.computedGeometry.values()]).toContainEqual(expect.objectContaining({kind:"point",name:"Out",x:9,y:0}));
  expect([...out.result.computedGeometry.values()].some(row=>row.name.endsWith("Mark")||row.name.endsWith("Unrelated"))).toBe(false);
 });
 it("sparse dynamic selection evaluates only the reached geometry binder input",()=>{
  const out=evaluate(["module M(good:number,bad:number,I:number) {","const A:point=coordinate(x:good,y:3)","const B:point=coordinate(x:bad,y:4)","const Items:point[]=[A,B]","for item in Items {","point Mark=coordinate(x:1/0,y:0)","}","const Read:number=Mark[I].loop.item#x","export {Read}","}","instance M0=M(good:23,bad:1/0,I:0)","point Out=coordinate(x:M0.Read,y:0)"],"M0");
  expect(out.result.errors).toEqual([]);
  expect([...out.result.computedGeometry.values()]).toContainEqual(expect.objectContaining({kind:"point",name:"Out",x:23,y:0}));
  expect([...out.result.computedGeometry.values()].some(row=>row.name.endsWith("Mark"))).toBe(false);
 });
 it("nested sparse selection keeps flattened ordinal and both lexical owners",()=>{
  const out=evaluate(["module M() {","for i in range(min:5,max:7,step:2) {","for j in range(min:11,max:13,step:2) {","point Mark=coordinate(x:1/0,y:0)","}","}","const Read:number=Mark[3].loop.i*100+Mark[3].loop.j","export {Read}","}","instance M0=M()","point Out=coordinate(x:M0.Read,y:0)"],"M0");
  expect(out.result.errors).toEqual([]);
  expect([...out.result.computedGeometry.values()]).toContainEqual(expect.objectContaining({kind:"point",name:"Out",x:713,y:0}));
 });
});
