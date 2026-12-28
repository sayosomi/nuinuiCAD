import { isAbsolute } from "node:path";
import { expect, inject, it, vi } from "vitest";
import { queryDslOutputNumericEvaluationResult, readDslScalarInspectionRows } from "@nuinuicad/nui-language";
import { compileFreshCanonicalText } from "@nuinuicad/nui-language/document";
import { evaluateElementsReference } from "../src/geometry/evaluationEngine";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { buildRustEvaluationInput } from "../src/geometry/rustEvaluationInput";
import { evaluationPayloadToResult } from "../src/geometry/evaluationPayload";
import * as scalarEvaluator from "../src/scalars/expressionEvaluator";
import * as output from "../src/output/outputCore";
import { createRustStdioParityClient } from "./evaluationParitySupport";

const fixture=(expression:string,body="point A=coordinate(x:2+5*i,y:i)",range="range(min:0,max:1,step:1)",prefix:string[]=[])=>[
  "nui 1",...prefix,`for i in ${range} {`,body,"}","namespace N {","line AB=segment(start:(0,0),end:(10,0))","}",
  "group G=N::*",`layout L(scale:${expression}) {`,"place G(at:(0,0))","}","svg S(layout:L,layers:[default],margin:1)"];
const compile=(lines:string[])=>{
  const c=compileFreshCanonicalText(lines.join("\n"));
  if(c.status==="fatal")throw new Error(JSON.stringify(c.diagnostics));
  return c.doc;
};
const locate=(lines:string[],token:string,line=lines.findIndex(x=>x.startsWith("layout L")),from=0)=>({line,character:lines[line]!.indexOf(token,from)});
const nativeClient=()=>{
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
  if(typeof binary!=="string"||!isAbsolute(binary))throw new Error("missing immutable Rust binary");
  return createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
};
const engines=async(doc:ReturnType<typeof compile>,rust:ReturnType<typeof nativeClient>)=>{
  const options=buildEvaluationOptions({compiledDocument:doc}),input=buildRustEvaluationInput(doc.document.elements,options);
  expect(input).not.toHaveProperty("inspectionSelector");
  return [evaluateElementsReference(doc.document.elements,options),evaluationPayloadToResult(await rust.evaluateInput(input))];
};
const selected=(doc:ReturnType<typeof compile>,lines:string[],token:string,line?:number,from?:number)=>{
  const target=queryDslOutputNumericEvaluationResult(doc,locate(lines,token,line,from));
  if(!target)throw new Error(`no selected ${token}`);
  return target;
};

it.each([
  ["A[0]#x + 1","point A=coordinate(x:2,y:i)",[],0,2],
  ["A[1]#x + 1","point A=coordinate(x:2,y:i)",[],1,2],
  ["A[0]#x + 1",undefined,[],0,2],["A[1]#x + 1",undefined,[],1,7],
  ["A[k]#x + 1",undefined,["const k:number=1"],1,7],
  ["A[k+1]#x + 1",undefined,["const k:number=0"],1,7],
  ["A[(k + 1)]#x + 1",undefined,["const k:number=0"],1,7],
  ["A[1]#y + 1",undefined,[],1,1],
] as const)("observes exact generated member once: %s",async(expression,body,prefix,ordinal,value)=>{
  const rust=nativeClient();
  try{
    const lines=fixture(expression,body,undefined,[...prefix]),doc=compile(lines),line=lines.findIndex(x=>x.startsWith("layout L"));
    const property=expression.includes("#y")?"y":"x",root=selected(doc,lines,"+",line,lines[line]!.indexOf("#"));
    const target=selected(doc,lines,property,line,lines[line]!.indexOf("#"));
    for(const token of ["[","]","A",expression.slice(expression.indexOf("[")+1,expression.indexOf("]"))])
      expect(queryDslOutputNumericEvaluationResult(doc,locate(lines,token,line,lines[line]!.indexOf("scale")))).toBeNull();
    for(const evaluation of await engines(doc,rust)){
      expect(evaluation.errors).toEqual([]);
      const map=vi.spyOn(doc.document.elements,"map"),evaluate=vi.spyOn(scalarEvaluator,"evaluateTypedExpression");
      try{
        const result=output.evaluateOutputNumericInspection(doc,target,evaluation);
        if(result?.status!=="ok")throw new Error("generated property not captured");
        expect(result.nodes[0]?.value).toEqual({kind:"number",value});
        expect(result.nodes[1]).toMatchObject({path:[{role:"index"}],value:{kind:"number",value:ordinal}});
        expect(readDslScalarInspectionRows(doc,target,result)).toEqual([{expression:expression.slice(0,expression.lastIndexOf(" + ")),value:{kind:"number",value}}]);
        expect(readDslScalarInspectionRows(doc,target,{...result})).toBeNull();
        expect(Object.isFrozen(result.nodes[1]?.value)).toBe(true);
        expect(map).not.toHaveBeenCalled();
        expect(evaluate).toHaveBeenCalledTimes(2); // one root, one actual nested generated-index lookup
        evaluate.mockClear();
        const full=output.evaluateOutputNumericInspection(doc,root,evaluation);
        expect(readDslScalarInspectionRows(doc,root,full)?.[0]?.value).toEqual({kind:"number",value:value+1});
        expect(evaluate).toHaveBeenCalledTimes(2);
      }finally{map.mockRestore();evaluate.mockRestore();}
      expect(output.buildOutputPlan({compiledDocument:doc,output:doc.document.svgOutputs[0]!,evaluation}).placements[0]?.scale).toBe(value+1);
    }
  }finally{await rust.dispose();}
});

it.each(["point","line"] as const)("all existing output slots use exact %s final property; angle raw differs from plan",async kind=>{
  const rust=nativeClient();
  try{
    const ref=kind==="point"?"A[1]#x":"A[1]#length";
    const lines=fixture(ref+"+1",kind==="point"?undefined:"line A=segment(start:(0,0),end:(2+5*i,0))");
    lines[9]=`place G(at:(${ref}+1,${ref}+2),scale:${ref}+1,angle:${ref}-97)`;
    lines[11]=`svg S(layout:L,layers:[default],margin:${ref}+1)`;
    lines.push(`print P(layout:L,layers:[default],paper:a4,overlap:${ref}+1)`);
    const doc=compile(lines);
    for(const evaluation of await engines(doc,rust)){
      const cases=[[8,"+",0,"scale",8],[9,"+",0,"at:x",8],[9,"+",lines[9]!.indexOf(","),"at:y",9],
        [9,"+",lines[9]!.indexOf("scale"),"scale",8],[9,"-",lines[9]!.indexOf("angle"),"angle",-90],
        [11,"+",0,"margin",8],[12,"+",0,"overlap",8]] as const;
      for(const [line,token,from,key,value] of cases){
        const target=selected(doc,lines,token,line,from);
        expect(target.selector.parameterKey).toBe(key);
        expect(readDslScalarInspectionRows(doc,target,output.evaluateOutputNumericInspection(doc,target,evaluation))?.[0]?.value).toEqual({kind:"number",value});
      }
      const plan=output.buildOutputPlan({compiledDocument:doc,output:doc.document.svgOutputs[0]!,evaluation});
      expect(plan.placements[0]).toMatchObject({scale:8,at:{x:8,y:9},angleDeg:270});
      expect(plan.marginMm).toBe(8);
      expect(output.buildOutputPlan({compiledDocument:doc,output:doc.document.printOutputs[0]!,evaluation}).print?.overlapMm).toBe(8);
    }
  }finally{await rust.dispose();}
});

it("rejects invalid, unreached and forged receipts without selecting another equal-valued row",async()=>{
  const rust=nativeClient();
  try{
    for(const expression of ["A[2]#x + 1","A[-1]#x + 1","if (true) { 3 } else { A[2]#x + 1 }"]){
      const lines=fixture(expression),doc=compile(lines),target=selected(doc,lines,"x",undefined,lines[8]!.indexOf("#"));
      for(const evaluation of await engines(doc,rust)){
        expect(readDslScalarInspectionRows(doc,target,output.evaluateOutputNumericInspection(doc,target,evaluation))).toBeNull();
        if(expression.startsWith("if")){
          const root=selected(doc,lines,"if");
          expect(readDslScalarInspectionRows(doc,root,output.evaluateOutputNumericInspection(doc,root,evaluation))?.[0]?.value).toEqual({kind:"number",value:3});
        }
      }
    }
    const lines=fixture("A[1]#x + 1","point A=coordinate(x:2,y:i)"),doc=compile(lines),target=selected(doc,lines,"x",undefined,lines[8]!.indexOf("#"));
    for(const evaluation of await engines(doc,rust)){
      const rows=evaluation.forGroupGeneratedRows!,[first,last]=rows;
      const invalid=[
        [last!,first!],[last!],[first!,first!,last!],[first!,{...last!,generatedElementId:first!.generatedElementId}],
        [first!,{...last!,iterationIndex:0}],[first!,{...last!,occurrencePath:first!.occurrencePath}],
        [first!,{...last!,elementType:"line" as const}],[first!,{...last!,forGroupId:"other"}],
        [first!,{...last!,templateElementId:"other"}],[first!,last!,{...last!,templateElementId:"other"}],
        [first!,{...last!,elementName:"wrong"}],[first!,{...last!,variableName:"wrong"}],
        [first!,last!,...Array.from({length:20000},(_,i)=>({...last!,templateElementId:"other",generatedElementId:`other-${i}`}))],
      ];
      for(const forged of invalid)
        expect(readDslScalarInspectionRows(doc,target,output.evaluateOutputNumericInspection(doc,target,{...evaluation,forGroupGeneratedRows:forged}))).toBeNull();
      const computed=new Map(evaluation.computedGeometry);
      computed.set(last!.generatedElementId,computed.get(first!.generatedElementId)!);
      expect(readDslScalarInspectionRows(doc,target,output.evaluateOutputNumericInspection(doc,target,{...evaluation,computedGeometry:computed}))).toBeNull();
      expect(output.evaluateOutputNumericInspection(doc,target,{...evaluation,evaluationLimitIndex:0})).toBeUndefined();
      expect(output.evaluateOutputNumericInspection(compile(lines),target,evaluation)).toBeUndefined();
    }
  }finally{await rust.dispose();}
});

it("distinguishes exact qualified template owners, singleton and empty rosters",async()=>{
  const rust=nativeClient();
  try{
    const ns=fixture("C::A[1]#x + 1");
    ns.splice(1,0,"namespace C {");ns.splice(5,0,"}","namespace D {","for i in range(min:0,max:1,step:1){","point A=coordinate(x:99,y:i)","}","}");
    for(const [lines,expected] of [[ns,7],[fixture("A[0]#x + 1",undefined,"range(min:0,max:0,step:1)"),2],
      [fixture("A[0]#x + 1",undefined,"Empty",["const Empty:number[]=[]"]),null],
      [fixture("A[1]#x + 1","point A=coordinate(x:2/(i-i),y:i)"),null]] as const){
      const doc=compile(lines),line=lines.findIndex(x=>x.startsWith("layout L")),target=selected(doc,lines,"x",line,lines[line]!.indexOf("#"));
      for(const evaluation of await engines(doc,rust)){
        const rows=readDslScalarInspectionRows(doc,target,output.evaluateOutputNumericInspection(doc,target,evaluation));
        if(expected===null)expect(rows).toBeNull();else expect(rows?.[0]?.value).toEqual({kind:"number",value:expected});
      }
    }
  }finally{await rust.dispose();}
});

it("rejects an incompatible typed sidecar without re-resolving another authored name",()=>{
  const lines=fixture("A[1]#x"),doc=compile(lines);
  const current=selected(doc,lines,"x",8,lines[8]!.indexOf("#"));
  const entry=[...doc.numericBindings!.entries()].find(([,binding])=>binding.parameterKey==="scale")!;
  const root=entry[1].typedExpression;
  if(root?.kind!=="geometryProperty")throw new Error("missing typed source property");
  for(const patch of [{stagePath:["base"]},{targetSourceOrder:root.targetSourceOrder!+1},
    {forGroupOccurrenceTemplateElementId:"other"},{elementName:"B"},{property:"y"},
    {forGroupOccurrenceIndex:{...root.forGroupOccurrenceIndex!,span:{start:0,end:1}}}]){
    const other={...doc,numericBindings:new Map(doc.numericBindings)};
    other.numericBindings.set(entry[0],{...entry[1],typedExpression:{...root,...patch}});
    expect(queryDslOutputNumericEvaluationResult(other,locate(lines,"x",8,lines[8]!.indexOf("#")))).toBeNull();
  }
  expect(current.expression).toBe("A[1]#x");
});

it("uses the actual ordered template execution position, not its authored statement ordinal",async()=>{
  const rust=nativeClient();
  try{
    const lines=fixture("A[k]#x + 1",undefined,undefined,["for t in range(min:0,max:1,step:1){",
      "point Mark=coordinate(x:99,y:t)","}","const k:number=Mark[1].loop.t"]);
    const doc=compile(lines),line=lines.findIndex(x=>x.startsWith("layout L")),root=selected(doc,lines,"+",line),property=selected(doc,lines,"x",line,lines[line]!.indexOf("#"));
    const node=property.authored.node;
    if(node.kind!=="geometryProperty"||!node.forGroupOccurrenceTemplateElementId)throw Error("missing exact generated property");
    const id=node.forGroupOccurrenceTemplateElementId,authoredOrder=doc.statementMap.byElementId.get(id)!.statementIndex;
    const positions=doc.scalarExecutionPositionByRuntimeElementId!;
    expect(doc.bindingVersions?.requiresExecutionOrdering).toBe(true);
    expect(positions.get(id)).toBe(node.targetSourceOrder);
    expect(authoredOrder).not.toBe(node.targetSourceOrder);
    for(const evaluation of await engines(doc,rust)){
      expect(evaluation.errors).toEqual([]);
      expect(output.buildOutputPlan({compiledDocument:doc,output:doc.document.svgOutputs[0]!,evaluation}).placements[0]?.scale).toBe(8);
      expect(readDslScalarInspectionRows(doc,root,output.evaluateOutputNumericInspection(doc,root,evaluation))?.[0]?.value).toEqual({kind:"number",value:8});
      const result=output.evaluateOutputNumericInspection(doc,property,evaluation);
      if(result?.status!=="ok")throw Error("missing actual ordered index");
      expect(result.nodes[1]).toMatchObject({path:[{role:"index"}],value:{kind:"number",value:1}});
      expect(readDslScalarInspectionRows(doc,property,result)).toEqual([{expression:"A[k]#x",value:{kind:"number",value:7}}]);
    }
    const caret=locate(lines,"x",line,lines[line]!.indexOf("#"));
    const entry=[...doc.numericBindings!.entries()].find(([,binding])=>binding.parameterKey==="scale")!;
    const typed=entry[1].typedExpression;
    if(typed?.kind!=="binary")throw Error("expected output binary");
    const numericBindings=new Map(doc.numericBindings);
    numericBindings.set(entry[0],{...entry[1],typedExpression:{...typed,left:{...node,targetSourceOrder:authoredOrder}}});
    const missing=new Map(positions);missing.delete(id);
    const conflicting=new Map(positions);conflicting.set(id,authoredOrder);
    for(const forged of [
      {...doc,numericBindings},
      {...doc,scalarExecutionPositionByRuntimeElementId:missing},
      {...doc,scalarExecutionPositionByRuntimeElementId:conflicting},
      {...doc,scalarExecutionPositionByRuntimeElementId:undefined},
      {...doc,scalarExecutionPositionByRuntimeElementId:undefined,numericBindings}
    ])expect(queryDslOutputNumericEvaluationResult(forged,caret)).toBeNull();
    // A separately unsupported directly embedded loop-member operand is
    // not a proven ordinary scalar reference; do not widen its admission.
    const direct=fixture("A[Mark[1].loop.t]#x + 1",undefined,undefined,["for t in range(min:0,max:1,step:1){",
      "point Mark=coordinate(x:99,y:t)","}"]);
    const directDoc=compile(direct),directLine=direct.findIndex(text=>text.startsWith("layout L"));
    for(const token of ["x","+"])expect(queryDslOutputNumericEvaluationResult(directDoc,locate(direct,token,directLine,direct[directLine]!.indexOf("#")))).toBeNull();
    for(const evaluation of await engines(directDoc,rust))
      expect(()=>output.buildOutputPlan({compiledDocument:directDoc,output:directDoc.document.svgOutputs[0]!,evaluation})).toThrow(output.OutputPlanError);
  }finally{await rust.dispose();}
});
