import {describe,expect,it} from "vitest";
import {projectAuthoredLoopMember} from "../scalars/expressionAst";
import {parseScalarExpression} from "../scalars/expressionParser";
import {resolveLoopMemberSourceTarget} from "./moduleSemanticAnalysis";
import {materializedLoopMemberTarget} from "./moduleMaterialization";
import {moduleIterationIdFor} from "../scalars/moduleScalarRuntime";
import {compileFreshCanonicalText} from "../document/canonicalDocument";

const compile=(body:string[])=>compileFreshCanonicalText(["nui 1",...body].join("\n"),true,true);
const resolve=(body:string[],expression:string,consumer="Read")=>{
 const compiled=compile(body).currentCompiled;
 expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
 const statementIndex=compiled.statements.findIndex(s=>s.name===consumer);
 expect(statementIndex).toBeGreaterThanOrEqual(0);
 const ast=parseScalarExpression(expression,{start:0,end:expression.length},{rolePostfix:true}).ast;
 if(ast?.kind!=="referenceAccess")return null;
 const access=projectAuthoredLoopMember(ast);
 return access&&resolveLoopMemberSourceTarget(compiled.sourceLexicalNamespace!,compiled.statements,compiled.statementMap!.statementIdByStatementIndex!,statementIndex,access);
};
describe("#2163 compiler-owned loop member source target",()=>{
 it("preserves exact selected template and both authored binder identities",()=>{
  const body=["for i in range(min:0,max:1,step:1) {","for j in range(min:2,max:3,step:1) {","point Mark=coordinate(x:i,y:j)","}","}","const Read:number=0"];
  const outer=resolve(body,"Mark[2].loop.i"),inner=resolve(body,"Mark[2].loop.j");
  expect(outer).toMatchObject({kind:"loopMember",templateStatementIndex:3,binderStatementIndex:1,binderName:"i",valueType:{kind:"number"},access:{ordinal:{kind:"numberLiteral",value:2},binderSpan:{start:13,end:14}}});
  expect(inner).toMatchObject({kind:"loopMember",templateStatementIndex:3,binderStatementIndex:2,binderName:"j",valueType:{kind:"number"}});
  expect(outer?.binderId).toBe(`binding:iteration:${outer?.binderOwnerStatementId}`);
  expect(inner?.binderId).not.toBe(outer?.binderId);
  const dynamic=resolve([...body.slice(0,-1),"const Index:number=2","const Read:number=0"],"Mark[Index].loop.i");
  expect(dynamic?.access.ordinal).toMatchObject({kind:"reference",name:"Index"});
  expect(resolve(body,"Mark[2].loop.missing")).toBeNull();
 });
 it.each([["number","[7,23]"],["boolean","[false,true]"],["string",'["","abc"]'],["point","[(1,2),(10,20)]"]] as const)("retains exact %s iteration element type",(type,values)=>{
  const body=[`const Items:${type}[]=${values}`,"for item in Items {","point Mark=coordinate(x:1,y:2)","}","const Read:number=0"];
  expect(resolve(body,"Mark[0].loop.item")).toMatchObject({valueType:{kind:type},binderName:"item"});
 });
 it("keeps optional and nominal collection binder types",()=>{
  const common=["for item in Items {","point Mark=coordinate(x:1,y:2)","}","const Read:number=0"];
  expect(resolve(["const Items:number?[]=[none,7]",...common],"Mark[1].loop.item")).toMatchObject({valueType:{kind:"optional",valueType:{kind:"number"}}});
  const record=["record Pair(x:number)","const A:Pair=Pair(x:7)","const Items:Pair[]=[A]",...common];
  const target=resolve(record,"Mark[0].loop.item.x");
  expect(target?.valueType).toMatchObject({kind:"record",name:"Pair"});
  expect(target?.access.suffix).toMatchObject([{kind:"member",name:"x"}]);
 });
 it("does not give an alias or ordinary drawable the source binder namespace",()=>{
  const body=["for i in range(min:0,max:0,step:1) {","point Mark=coordinate(x:i,y:0)","}","const Alias:point=Mark[0]","point Own=from(source:Mark[0])","const Read:number=0"];
  expect(resolve(body,"Mark.loop.i")).toMatchObject({access:{ordinal:null}});
  expect(resolve(body,"Alias.loop.i")).toBeNull();expect(resolve(body,"Own.loop.i")).toBeNull();
  expect(resolve(body,"Mark.loop")).toBeNull();expect(resolve(body,"Mark[0]#x")).toBeNull();
 });
 it("preserves Module-local identity and rejects outside/direct public receiver",()=>{
  const body=["module M(N:number) {","for i in range(min:0,max:0,step:1) {","point Mark=coordinate(x:i,y:N)","}","const LocalRead:number=0","point PublicPoint=from(source:Mark[0])","export {PublicPoint}","}","instance A=M(N:0)","const Read:number=0"];
  expect(resolve(body,"Mark[0].loop.i","LocalRead")).toMatchObject({binderName:"i",moduleDefinitionStatementIndex:1});
  expect(resolve(body,"Mark[0].loop.i")).toBeNull();expect(resolve(body,"A.PublicPoint.loop.i")).toBeNull();
 });
});


describe("#2163 current materialized loop member authority",()=>{
 it("joins nested Root loops to the execution owner without depending on the drawable",()=>{
  const result=compile(["for i in range(min:0,max:1,step:1) {","for j in range(min:2,max:3,step:1) {","point Mark=coordinate(x:i,y:j)","}","}","const Read:number=Mark[2].loop.j"]);
  const compiled=result.currentCompiled;
  expect(compiled.diagnostics).toEqual([]);
  const node=compiled.scalarProgram?.statements.map(row=>row.declaration.initializer).find(row=>row?.kind==="loopMember");
  if(node?.kind!=="loopMember"||!compiled.document||!compiled.statementMap?.statementIdByStatementIndex)throw Error("Missing actual compile receipt");
  const root={statementIds:compiled.statementMap.statementIdByStatementIndex,elementIds:compiled.statementMap.elementIdByStatementIndex};
  const elements=new Map(compiled.document.elements.map(element=>[element.id,element]));
  expect(materializedLoopMemberTarget(node.source,elements,root)).toEqual({
   templateElementId:root.elementIds.get(3),binderOwnerElementId:root.elementIds.get(2),templateOwnerElementId:root.elementIds.get(2),
   binderId:node.source.binderId,executionOwnerElementId:root.elementIds.get(1)
  });
  expect(node.runtime).toEqual(materializedLoopMemberTarget(node.source,elements,root));
  expect(materializedLoopMemberTarget({...node.source,binderOwnerStatementId:"foreign"},elements,root)).toBeUndefined();
  expect(materializedLoopMemberTarget({...node.source,templateStatementIndex:1},elements,root)).toBeUndefined();
 });
 it("joins each actual Module invocation only to its own materialized frame",()=>{
  const result=compile(["module M(N:number) {","for i in range(min:0,max:1,step:1) {","point Mark=coordinate(x:i,y:N)","}","const Read:number=Mark[0].loop.i","point Out=coordinate(x:Read,y:N)","}","instance A=M(N:0)","instance B=M(N:100)"]);
  const compiled=result.currentCompiled;
  expect(compiled.diagnostics).toEqual([]);
  const node=compiled.scalarProgram?.statements.map(row=>row.declaration.initializer).find(row=>row?.kind==="loopMember");
  if(node?.kind!=="loopMember"||!compiled.document||!compiled.statementMap?.statementIdByStatementIndex||!compiled.moduleMaterialization)throw Error("Missing actual compile receipt");
  const root={statementIds:compiled.statementMap.statementIdByStatementIndex,elementIds:compiled.statementMap.elementIdByStatementIndex};
  const elements=new Map(compiled.document.elements.map(element=>[element.id,element]));
  const materialization=compiled.moduleMaterialization;
  const marks=[...materialization.originByRuntimeElementId].filter(([,row])=>row.sourceStatementId===node.source.templateStatementId);
  expect(marks).toHaveLength(2);
  const receipts=marks.map(([id,origin])=>{
   const path=origin.runtimeInstancePath??origin.instancePath;
   const binderId=moduleIterationIdFor(path,node.source.binderOwnerStatementId);
   const context={materialization,path,definitionStatementId:origin.moduleDefinitionStatementId,definitionStatementIndex:node.source.moduleDefinitionStatementIndex!,definitionDocumentId:origin.sourceDocumentId,binderId};
   const proof=materializedLoopMemberTarget(node.source,elements,root,context);
   expect(proof).toMatchObject({templateElementId:id,binderId});
   expect(proof?.binderOwnerElementId).toBe(proof?.executionOwnerElementId);
   expect(materializedLoopMemberTarget(node.source,elements,root,{...context,path:["foreign"]})).toBeUndefined();
   expect(materializedLoopMemberTarget(node.source,elements,root,{...context,definitionStatementId:"foreign"})).toBeUndefined();
   return proof;
  });
  const runtimeReceipts=compiled.scalarProgram?.statements.flatMap(row=>{
   const value=row.declaration.initializer;
   return value?.kind==="loopMember"?[value.runtime]:[];
  });
  expect(runtimeReceipts).toHaveLength(2);
  expect(runtimeReceipts).toEqual(expect.arrayContaining(receipts));
  expect(receipts[0]?.binderId).not.toBe(receipts[1]?.binderId);
  expect(receipts[0]?.binderOwnerElementId).not.toBe(receipts[1]?.binderOwnerElementId);
  expect(materializedLoopMemberTarget(node.source,elements,root)).toBeUndefined();
 });
});

it("#2163 graph schedules the actual loop owner and retains binder demand without a drawable stage",()=>{
 const result=compile(["for i in range(min:0,max:1,step:1) {","for j in range(min:2,max:3,step:1) {","point Mark=coordinate(x:i,y:j)","}","}","const Read:number=Mark[2].loop.j","point Out=coordinate(x:Read,y:0)"]);
 const compiled=result.currentCompiled;
 expect(compiled.diagnostics).toEqual([]);
 const node=compiled.scalarProgram?.statements.find(row=>row.declaration.initializer.kind==="loopMember");
 if(node?.declaration.initializer.kind!=="loopMember"||!node.declaration.initializer.runtime)throw Error("Missing exact runtime frame target");
 const runtime=node.declaration.initializer.runtime,graph=compiled.typedDependencyGraph!;
 const key="binding:"+node.bindingId;
 expect(graph.loopMemberDemands).toContainEqual(expect.objectContaining({target:runtime,sourceEndpointId:key,index:expect.objectContaining({kind:"numberLiteral",value:2})}));
 const edges=graph.directByEndpointId.get(key);
 expect(edges).toContainEqual(expect.objectContaining({to:expect.objectContaining({kind:"element",id:runtime.executionOwnerElementId})}));
 expect(edges?.some(edge=>edge.to.kind==="geometry-stage"&&edge.to.ownerId===runtime.templateElementId)).toBe(false);
});

it("#2163 graph keeps short-circuited frame demand conditional without an eager drawable prerequisite",()=>{
 const result=compile(["const Items:boolean[]=[true]","for item in Items {","point Mark=coordinate(x:0,y:0)","}","const Read:boolean=false && Mark[0].loop.item"]);
 const compiled=result.currentCompiled,graph=compiled.typedDependencyGraph!;
 expect(compiled.diagnostics).toEqual([]);
 expect(graph.loopMemberDemands).toContainEqual(expect.objectContaining({activation:{guards:[expect.objectContaining({staticSelection:"unselected"} )]}}));
 const demand=graph.loopMemberDemands![0]!;
 expect(graph.directByEndpointId.get(demand.sourceEndpointId)).toContainEqual(expect.objectContaining({requiredness:"conditional",to:expect.objectContaining({id:demand.target.executionOwnerElementId})}));
});
