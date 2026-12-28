import { isAbsolute } from "node:path";
import { describe, expect, inject, it } from "vitest";
import { compileFreshCanonicalText, isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { queryDslEvaluationResult, queryDslLocalRangeInspectionSite, readDslEvaluationResult } from "@nuinuicad/nui-language";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { evaluationPayloadToResult } from "../src/geometry/evaluationPayload";
import { prepareRustEvaluation } from "../src/geometry/rustEvaluationRunner";
import { localLoopInspectionSelectorFor, type LocalLoopInspectionSelector } from "../src/scalars/localLoopInspectionCapture";
import { parseLocalLoopInspectionResult, parseLocalLoopInspectionSelector } from "../src/scalars/localLoopInspectionPayload";
import { createRustStdioParityClient } from "./evaluationParitySupport";

const linesFor=(range="min:0,max:0,step:1",seed="10+2",local="total*2",next="total+5")=>
  ["nui 1",`for i in range(${range}) carry total:number=${seed} {`,`const local:number=${local}`,
    "point Mark=coordinate(x:total,y:local)",`next total=${next}`,"}","const result:number=total","point Out=coordinate(x:result,y:0)"];
const compile=(lines:readonly string[])=>{
  const doc=compileFreshCanonicalText(lines.join("\n"),true,true).currentCompiled;
  expect(doc.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(doc))throw Error("missing canonical current Source");
  const elements=doc.document.elements,options=buildEvaluationOptions({compiledDocument:doc,evaluationLimitIndex:undefined});
  const prepared=prepareRustEvaluation(elements,options);
  expect(prepared.rustEligible).toBe(true);
  return {doc,elements,options,prepared};
};

describe.each(["TS","Rust"] as const)("#1947 %s single carry actual phase",engine=>{
  it.each([
    {name:"healthy",range:"min:0,max:0,step:1",seed:"10+2",local:"total*2",next:"total+5",values:[12,24,17],final:17},
    {name:"next poisoned",range:"min:0,max:0,step:1",seed:"10+2",local:"total*2",next:"total/0",values:[12,24,null],final:null},
    {name:"local poisoned",range:"min:0,max:0,step:1",seed:"10+2",local:"total/0",next:"total+5",values:[12,null,17],final:17},
    {name:"seed poisoned",range:"min:0,max:0,step:1",seed:"10/0",local:"2*3",next:"7+5",values:[null,6,12],final:12},
    {name:"multiple",range:"min:0,max:1,step:1",seed:"10+2",local:"total*2",next:"total+5",values:null,final:22},
    {name:"invalid zero",range:"min:1,max:0,step:1",seed:"10+2",local:"total*2",next:"total+5",values:null,final:null}
  ])("$name",async cell=>{
    const binary=engine==="Rust"?inject("rustStdioParityBinaryPath" as never) as unknown:null;
    if(engine==="Rust"&&(typeof binary!=="string"||!isAbsolute(binary)))throw Error("missing immutable native binary");
    const rust=typeof binary==="string"?createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary}):null;
    try{
      const lines=linesFor(cell.range,cell.seed,cell.local,cell.next),{doc,elements,options,prepared}=compile(lines);
      const normal=await (rust?rust.evaluateInput(prepared.input):evaluateElementsReferencePayload(elements,options));
      expect(normal).not.toHaveProperty("localLoopInspectionResult");
      const normalFinal=queryDslEvaluationResult(doc,{line:6,character:lines[6]!.indexOf("result")})!;
      expect(normalFinal).toBeTruthy();
      if(cell.final!==null)expect(readDslEvaluationResult(normalFinal,evaluationPayloadToResult(normal))).toEqual({kind:"number",value:cell.final});
      const plan=[...doc.bindingVersions!.immutableForGroups!.values()][0]!,carry=plan.carries[0]!;
      for(const [i,line,expression,phase] of [[0,1,cell.seed,"seed"],[1,2,cell.local,"local"],[2,4,cell.next,"next"]] as const){
        const op=expression.includes("/")?"/":expression.includes("*")?"*":"+";
        const caret={line,character:lines[line]!.indexOf(op)};
        const query=queryDslLocalRangeInspectionSite(doc,caret)!;
        expect(query).not.toBeNull();
        expect(query.expression).toBe(expression);
        expect(query.carrySourceStatementId).toBe(doc.statementMap!.statementIdByStatementIndex?.get(line));
        expect(query.carryPhase).toEqual({kind:phase,carryBindingId:carry.bindingId,nextBindingId:carry.nextBindingId,nextSourceOrder:carry.nextSourceOrder});
        const selector=localLoopInspectionSelectorFor(query);
        if(phase==="next")expect(selector.selected).toMatchObject({bindingId:carry.nextBindingId,statementId:carry.nextBindingId,sourceOrder:carry.nextSourceOrder});
        expect(parseLocalLoopInspectionSelector(selector)).toEqual(selector);
        const selected=await (rust?rust.evaluateInput({...prepared.input,inspectionSelector:{mode:"localRange",selector}}):
          evaluateElementsReferencePayload(elements,{...options,localLoopInspectionSelector:selector}));
        const {localLoopInspectionResult,...unchanged}=selected;
        expect(unchanged).toEqual(normal);
        if(cell.values===null){
          if(phase==="seed"&&cell.name==="multiple")expect(localLoopInspectionResult).toMatchObject({status:"complete",failed:false,unreached:false,rows:[],
            seedInvocation:{terminal:"completed",iterationCount:2,value:{kind:"number",value:12}}});
          else expect(localLoopInspectionResult).toBeUndefined();
        }
        else{
          const expected=cell.values[i];
          expect(parseLocalLoopInspectionResult(localLoopInspectionResult)).toEqual(localLoopInspectionResult);
          expect(localLoopInspectionResult?.selector).toEqual(selector);
          if(expected===null)expect(localLoopInspectionResult).toMatchObject({status:"complete",failed:true,rows:[]});
          else expect(localLoopInspectionResult).toMatchObject({status:"complete",failed:false,unreached:false,
            rows:[{route:"ordered",terminal:"committed",ordinal:0,value:{kind:"number",value:expected}}]});
        }
      }
    }finally{await rust?.dispose();}
  });

  it.each([
    {body:["const Local:number=total*3","next total=total+7"],nextValue:20},
    {body:["next total=total+7","const Local:number=total*3"],nextValue:20},
    {body:["next total=Local+7","const Local:number=total*3"],nextValue:46}
  ])("proves the same local before or after authored next (final=$nextValue)",async({body,nextValue})=>{
    const binary=engine==="Rust"?inject("rustStdioParityBinaryPath" as never) as unknown:null;
    if(engine==="Rust"&&(typeof binary!=="string"||!isAbsolute(binary)))throw Error("missing immutable native binary");
    const rust=typeof binary==="string"?createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary}):null;
    try{
      const lines=["nui 1","for i in range(min:0,max:0,step:1) carry total:number=8+5 {",
        ...body,"point Mark=coordinate(x:total,y:Local)","}","point Out=coordinate(x:total,y:0)"];
      const {doc,elements,options,prepared}=compile(lines);
      const normal=await (rust?rust.evaluateInput(prepared.input):evaluateElementsReferencePayload(elements,options));
      expect(normal.computedGeometry.flatMap(row=>row.kind==="point"&&(row.name.endsWith("Mark")||row.name==="Out")?[[row.x,row.y]]:[])).toEqual([[13,39],[nextValue,0]]);
      const plan=[...doc.bindingVersions!.immutableForGroups!.values()][0]!;
      const localIndex=lines.findIndex(line=>line.startsWith("const Local"));
      const nextIndex=lines.findIndex(line=>line.startsWith("next"));
      for(const [line,operator,value] of [[1,"+",13],[localIndex,"*",39],[nextIndex,"+",nextValue]] as const){
        const query=queryDslLocalRangeInspectionSite(doc,{line,character:lines[line]!.indexOf(operator)})!;
        expect(query).not.toBeNull();
        if(line===localIndex&&query.selected.kind==="const-expression"){
          expect(query.selected.sourceOrder).toBeLessThan(plan.executionOwner!.exitSourceOrder);
          expect(query.selected.sourceOrder<plan.carries[0]!.nextSourceOrder).toBe(localIndex<nextIndex);
        }
        const selector=localLoopInspectionSelectorFor(query);
        const {localLoopInspectionResult,...unchanged}=await (rust?rust.evaluateInput({...prepared.input,inspectionSelector:{mode:"localRange",selector}}):
          evaluateElementsReferencePayload(elements,{...options,localLoopInspectionSelector:selector}));
        expect(unchanged).toEqual(normal);
        expect(localLoopInspectionResult).toMatchObject({status:"complete",failed:false,unreached:false,
          rows:[{route:"ordered",terminal:"committed",ordinal:0,value:{kind:"number",value}}]});
      }
    }finally{await rust?.dispose();}
  });

  it("rejects forged runtime address/phase, duplicate owner, missing terminal and stale Source statement/span",async()=>{
    const binary=engine==="Rust"?inject("rustStdioParityBinaryPath" as never) as unknown:null;
    if(engine==="Rust"&&(typeof binary!=="string"||!isAbsolute(binary)))throw Error("missing immutable native binary");
    const rust=typeof binary==="string"?createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary}):null;
    try{
      const lines=linesFor(),{doc,elements,options,prepared}=compile(lines);
      const caret={line:4,character:lines[4]!.indexOf("+")},query=queryDslLocalRangeInspectionSite(doc,caret)!;
      const selector=localLoopInspectionSelectorFor(query), phase=selector.carryPhase!;
      if(selector.selected.kind!=="const-expression")throw Error("missing full expression address");
      const actual=doc.statementMap!.statementIdByStatementIndex!.get(4)!;
      const forgedMap={...doc.statementMap!,statementIdByStatementIndex:new Map(doc.statementMap!.statementIdByStatementIndex).set(4,"forged-next")};
      expect(queryDslLocalRangeInspectionSite({...doc,statementMap:forgedMap},caret)).toBeNull();
      const altered=doc.statements.map((statement,index)=>index===4&&statement.kind==="next"?{...statement,expressionSpan:{start:12,end:18}}:statement);
      expect(queryDslLocalRangeInspectionSite({...doc,statements:altered},caret)).toBeNull();
      expect(query.carrySourceStatementId).toBe(actual);
      for(const [line,token] of [[1,"total:number"],[1,"10"],[2,"local"],[2,"total"],[4,"total"],[4,"5"]] as const)
        expect(queryDslLocalRangeInspectionSite(doc,{line,character:lines[line]!.indexOf(token)})).toBeNull();
      const forged=[
        {...selector,carryPhase:{...phase,kind:"seed"}},
        {...selector,carryPhase:{...phase,nextBindingId:"fake-next"},selected:{...selector.selected,bindingId:"fake-next",statementId:"fake-next"}},
        {...selector,selected:{...selector.selected,statementId:actual}},
        {...selector,carryPhase:{...phase,nextSourceOrder:phase.nextSourceOrder+1},selected:{...selector.selected,sourceOrder:phase.nextSourceOrder+1}},
        {...selector,selected:{...selector.selected,rootSpan:{start:12,end:18},targetSpan:{start:12,end:18}}},
        {...selector,carryPhase:undefined}
      ] as LocalLoopInspectionSelector[];
      const evaluate=(address:LocalLoopInspectionSelector,limit?:number,duplicate=false)=>{
        const actualElements=duplicate?[...elements,elements.find(e=>e.id===selector.ownerElementId)!]:elements;
        return rust?rust.evaluateInput({...prepared.input,elements:actualElements,evaluationLimitIndex:limit,inspectionSelector:{mode:"localRange",selector:address}}):
          evaluateElementsReferencePayload(actualElements,{...options,evaluationLimitIndex:limit,localLoopInspectionSelector:address});
      };
      for(const address of forged)expect((await evaluate(address)).localLoopInspectionResult?.rows??[]).toEqual([]);
      expect((await evaluate(selector,0)).localLoopInspectionResult?.rows??[]).toEqual([]);
      // The validated native mutation owner may reject a duplicate earlier
      // than inspection; neither a repeated owner nor a partial frame yields a row.
      if(!rust)expect((await evaluate(selector,undefined,true)).localLoopInspectionResult?.rows??[]).toEqual([]);
      const positive=await evaluate(selector);
      expect(positive.localLoopInspectionResult?.rows).toHaveLength(1);
      const result=positive.localLoopInspectionResult!;
      expect(parseLocalLoopInspectionResult({...result,rows:[...result.rows,{...result.rows[0],ordinal:1}]})).toBeUndefined();
      expect(parseLocalLoopInspectionResult({...result,status:"truncated"})).toBeUndefined();
    }finally{await rust?.dispose();}
  });
});

describe.each(["TS","Rust"] as const)("#1947 %s seed invocation only",engine=>{
  it.each([
    {name:"range",source:"range(min:4,max:8,step:2)",prefix:[],count:3,expected:13,final:34},
    {name:"multi direct numbers",source:"Items",prefix:["const Items:number[]=[7,23,71]"],count:3,expected:13,final:34},
    {name:"empty direct numbers",source:"Items",prefix:["const Items:number[]=[]"],count:0,expected:13,final:13},
    {name:"singleton numbers excluded",source:"Items",prefix:["const Items:number[]=[7]"],count:1,expected:null,final:20},
    {name:"empty poison seed",source:"Items",prefix:["const Items:number[]=[]"],seed:"8/0",count:0,expected:null,final:null},
    {name:"poison next independent",source:"range(min:4,max:8,step:2)",prefix:[],next:"total/0",count:3,expected:13,final:null},
    {name:"poison seed subsequent recovery",source:"range(min:4,max:8,step:2)",prefix:[],seed:"8/0",next:"7+5",count:3,expected:null,final:12},
    {name:"invalid descending",source:"range(min:8,max:4,step:2)",prefix:[],count:null,expected:null,final:null},
    {name:"invalid zero step",source:"range(min:4,max:8,step:0)",prefix:[],count:null,expected:null,final:null},
    {name:"poison member",source:"Items",prefix:["const Bad:number=1/0","const Items:number[]=[7,Bad,71]"],count:null,expected:null,final:null}
  ])("$name",async cell=>{
    const binary=engine==="Rust"?inject("rustStdioParityBinaryPath" as never) as unknown:null;
    if(engine==="Rust"&&(typeof binary!=="string"||!isAbsolute(binary)))throw Error("missing immutable native binary");
    const rust=typeof binary==="string"?createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary}):null;
    try{
      const header=1+cell.prefix.length,seed=cell.seed??"8+5",next=cell.next??"total+7";
      const lines=["nui 1",...cell.prefix,`for i in ${cell.source} carry total:number=${seed} {`,
        "const Local:number=total*3",`next total=${next}`,"point Mark=coordinate(x:total,y:Local)","}","point Out=coordinate(x:total,y:0)"];
      const {doc,elements,options,prepared}=compile(lines);
      const normal=await(rust?rust.evaluateInput(prepared.input):evaluateElementsReferencePayload(elements,options));
      expect(normal).not.toHaveProperty("localLoopInspectionResult");
      if(cell.final!==null)expect(normal.computedGeometry.find(row=>row.kind==="point"&&row.name==="Out")).toMatchObject({x:cell.final,y:0});
      const query=queryDslLocalRangeInspectionSite(doc,{line:header,character:lines[header]!.lastIndexOf(seed.includes("/")?"/":"+")})!;
      expect(query?.carryPhase?.kind).toBe("seed");
      const selector=localLoopInspectionSelectorFor(query);
      if(cell.prefix.length)expect(selector.collection?.valueType).toBe("number");
      expect(parseLocalLoopInspectionSelector(selector)).toEqual(selector);
      const evaluate=async(address:LocalLoopInspectionSelector,limit?:number)=>rust
        ? rust.evaluateInput({...prepared.input,evaluationLimitIndex:limit,inspectionSelector:{mode:"localRange",selector:address}})
        : evaluateElementsReferencePayload(elements,{...options,evaluationLimitIndex:limit,localLoopInspectionSelector:address});
      const {localLoopInspectionResult:result,...unchanged}=await evaluate(selector);
      expect(unchanged).toEqual(normal);
      if(cell.expected!==null){
        expect(result).toMatchObject({selector,status:"complete",failed:false,unreached:false,nodeCount:1,rows:[],
          seedInvocation:{terminal:"completed",iterationCount:cell.count,value:{kind:"number",value:cell.expected}}});
        expect(parseLocalLoopInspectionResult(result)).toEqual(result);
        for(const bad of [
          {...result,failed:true},{...result,status:"truncated"},{...result,nodeCount:0},
          {...result,seedInvocation:{...result!.seedInvocation,iterationCount:1}},
          {...result,seedInvocation:{...result!.seedInvocation,terminal:"committed"}},
          {...result,seedInvocation:{...result!.seedInvocation,ordinal:0}},
          {...result,seedInvocation:{...result!.seedInvocation,value:{kind:"number",value:Infinity}}},
          {...result,rows:[{route:"ordered",terminal:"committed",ordinal:0,binder:0,nodes:2,value:{kind:"number",value:13}}]}
        ])expect(parseLocalLoopInspectionResult(bad)).toBeUndefined();
      }else expect(result?.seedInvocation).toBeUndefined();
      for(const [line,op] of [[header+1,"*"],[header+2,next.includes("/")?"/":"+"]] as const){
        const local=queryDslLocalRangeInspectionSite(doc,{line,character:lines[line]!.indexOf(op)});
        if(cell.prefix.length)expect(local).toBeNull();
        else if(local){const output=await evaluate(localLoopInspectionSelectorFor(local));expect(output.localLoopInspectionResult).toBeUndefined();}
      }
      for(const bad of [
        {...selector,carryPhase:{...selector.carryPhase!,carryBindingId:"wrong"}},
        {...selector,selected:{...selector.selected,sourceOrder:9999}},
        ...(selector.collection?[{...selector,collection:{...selector.collection,valueId:"wrong"}}]:[])
      ] as LocalLoopInspectionSelector[]){
        const output=await evaluate(bad);expect(output.localLoopInspectionResult?.seedInvocation).toBeUndefined();
      }
      expect((await evaluate(selector,0)).localLoopInspectionResult?.seedInvocation).toBeUndefined();
    }finally{await rust?.dispose();}
  });
});

it("#1947 source keeps alias/other typed collection and multiple carry outside the seed-only slice",()=>{
  for(const [prefix,source,carries]of [
    [["const Items:number[]=[7,23,71]","const Alias:number[]=Items"],"Alias","total:number=8+5"],
    [["const Items:boolean[]=[true,false]"],"Items","total:number=8+5"],
    [[],"range(min:0,max:2,step:1)","total:number=8+5 carry other:number=1+2"]
  ] as const){
    const header=1+prefix.length,lines=["nui 1",...prefix,`for i in ${source} carry ${carries} {`,
      "next total=total+7",...(carries.includes("other")?["next other=other+1"]:[]),"}","point Out=coordinate(x:total,y:0)"];
    const {doc}=compile(lines);
    expect(queryDslLocalRangeInspectionSite(doc,{line:header,character:lines[header]!.indexOf("+")})).toBeNull();
  }
});
