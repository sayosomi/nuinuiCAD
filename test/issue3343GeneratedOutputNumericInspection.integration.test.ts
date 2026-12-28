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

// #3343 next bounded slice: every explicitly audited simple property
// family. The expected values come from the existing geometry semantics
// (curve lengths retain the independently audited old-kernel numerical
// approximation); neither result is derived from the new inspection.
const simpleGeneratedFamilies = [
  ["offset point","point A=offset(from:(0,0),dx:2+5*i,dy:i)",[], "offsetPoint","point",{x:7,y:1}],
  ["polar point","point A=polar(from:(0,0),angle:0,distance:2+5*i)",[], "polarOffsetPoint","point",{x:7,y:0}],
  ["segment","line A=segment(start:(0,i),end:(2+5*i,i))",[], "line","line",{length:7,startAngleDeg:0,endAngleDeg:180}],
  ["polar line","line A=polar(start:(0,i),angle:0,length:2+5*i)",[], "angleLengthLine","line",{length:7,startAngleDeg:0,endAngleDeg:180}],
  ["arc","arc A=arc(center:(0,i),radius:2+5*i,start:0,end:90)",[], "arcLine","arcLine",
    {length:7*Math.PI/2,radius:7,sweepAngleDeg:90,startAngleDeg:90,endAngleDeg:0,startRadiusAngleDeg:0,endRadiusAngleDeg:90}],
  ["through arc","arc A=through(point1:(0,i),point2:(5,5+i),point3:(10,i),start:0,end:90)",[], "threePointArcLine","arcLine",
    {length:5*Math.PI/2,radius:5,sweepAngleDeg:90,startAngleDeg:90,endAngleDeg:0,startRadiusAngleDeg:0,endRadiusAngleDeg:90}],
  ["corner arc","arc A=corner(end1:X#end,end2:Y#start,radius:2+i,index:0)",
    ["line X=segment(start:(0,0),end:(20,0))","line Y=segment(start:(20,0),end:(20,20))"],"cornerRadiusArcLine","arcLine",
    {length:3*Math.PI/2,radius:3,sweepAngleDeg:90,startAngleDeg:0,endAngleDeg:270,startRadiusAngleDeg:270,endRadiusAngleDeg:0}],
  ["bezier","curve A=bezier(start:(0,i),end:(20,i),startAngle:0,startLength:2+5*i,endAngle:180,endLength:3)",[], "bezierCurve","bezierCurve",
    {length:20.731689453125,startAngleDeg:0,endAngleDeg:0,startHandleLength:7,endHandleLength:3}],
  ["bezier with knot","curve A=bezier(start:(0,i),end:(20,i),startAngle:0,startLength:2,endAngle:180,endLength:3,intermediates:[knot(point:(10,4+i),angle:0,incoming:2+i,outgoing:3+i)])",[], "bezierCurve","bezierCurve",
    {length:22.993193039129316,startAngleDeg:0,endAngleDeg:0,startHandleLength:2,endHandleLength:3}],
  ["polyline","line A=polyline(points:[(0,i),(2+5*i,i),(2+5*i,i+3)],closed:false)",[], "polyline","polyline",
    {length:10,startAngleDeg:0,endAngleDeg:270}],
  ["join of external sources","line A=join(paths:[X,Y],closed:false)",
    ["line X=segment(start:(0,0),end:(10,0))","line Y=segment(start:(10,0),end:(10,3))"],"joinedPath","joinedPath",
    {length:13,startAngleDeg:0,endAngleDeg:270}],
  ["join of same-occurrence sources","line X=segment(start:(0,i),end:(2+5*i,i))\nline Y=segment(start:(2+5*i,i),end:(2+5*i,i+3))\nline A=join(paths:[X,Y],closed:false)",[], "joinedPath","joinedPath",
    {length:10,startAngleDeg:0,endAngleDeg:270}],
  ["offset","line A=offset(sources:[X],distance:2+i,side:@left,closed:false)",["line X=segment(start:(0,0),end:(10,0))"],"offsetLine","offsetLine",
    {length:10,startAngleDeg:0,endAngleDeg:180}],
  ["label","text A=label(text:\"hello\",anchor:(0,i),size:2+5*i)",[], "text","text",{fontSize:7}]
] as const;

it.each(simpleGeneratedFamilies)("#3343 next: exact simple generated %s properties",async(_family,body,prefix,templateKind,computedKind,properties)=>{
  const rust=nativeClient();
  try{
    for(const [property,value] of Object.entries(properties)){
      const ref=`A[1]#${property}`,lines=fixture(ref+" + 500",body,undefined,[...prefix]).flatMap(line=>line.split("\n"));
      const doc=compile(lines),line=lines.findIndex(x=>x.startsWith("layout L")),propertyTarget=selected(doc,lines,property,line,lines[line]!.indexOf("#"));
      const root=selected(doc,lines,"+",line,lines[line]!.indexOf("#"));
      const node=propertyTarget.authored.node;
      if(node.kind!=="geometryProperty"||!node.forGroupOccurrenceTemplateElementId)throw Error("not an exact generated source");
      const templateId=node.forGroupOccurrenceTemplateElementId;
      expect(queryDslOutputNumericEvaluationResult(doc,locate(lines,"1",line,lines[line]!.indexOf("[")))).toBeNull();
      expect(queryDslOutputNumericEvaluationResult(doc,locate(lines,"]",line))).toBeNull();
      for(const evaluation of await engines(doc,rust)){
        expect(evaluation.errors).toEqual([]);
        const rows=evaluation.forGroupGeneratedRows!.filter(row=>row.templateElementId===templateId);
        expect(rows.map(row=>row.iterationIndex)).toEqual([0,1]);expect(rows[0]!.generatedElementId).not.toBe(rows[1]!.generatedElementId);
        expect(rows[1]!.elementType).toBe(templateKind);
        expect(evaluation.computedGeometry.get(rows[1]!.generatedElementId)?.kind).toBe(computedKind);
        const map=vi.spyOn(doc.document.elements,"map"),evaluate=vi.spyOn(scalarEvaluator,"evaluateTypedExpression");
        try{
          const result=output.evaluateOutputNumericInspection(doc,propertyTarget,evaluation);
          if(result?.status!=="ok")throw Error("missing property result");
          expect(result.nodes[1]).toMatchObject({path:[{role:"index"}],value:{kind:"number",value:1}});
          const display=readDslScalarInspectionRows(doc,propertyTarget,result);
          expect(display).toHaveLength(1);expect(display?.[0]?.expression).toBe(ref);
          expect(display?.[0]?.value.value).toBeCloseTo(value,9);
          expect(evaluate).toHaveBeenCalledTimes(2);
          evaluate.mockClear();
          const full=readDslScalarInspectionRows(doc,root,output.evaluateOutputNumericInspection(doc,root,evaluation));
          expect(full?.[0]?.value.value).toBeCloseTo(value+500,9);
          expect(evaluate).toHaveBeenCalledTimes(2);expect(map).not.toHaveBeenCalled();
        }finally{map.mockRestore();evaluate.mockRestore();}
        expect(output.buildOutputPlan({compiledDocument:doc,output:doc.document.svgOutputs[0]!,evaluation}).placements[0]?.scale).toBeCloseTo(value+500,9);
      }
    }
  }finally{await rust.dispose();}
});

it.each([
  ["signed sweep","arc A=arc(center:(0,i),radius:2+5*i,start:90,end:0,direction:@clockwise)","A[1]#sweepAngleDeg",[],-90,1],
  ["long signed sweep","arc A=arc(center:(0,i),radius:2+5*i,start:0,end:90,direction:@clockwise)","A[1]#sweepAngleDeg",[],-270,1],
  ["zero length","line A=segment(start:(0,i),end:(0,i))","A[1]#length",[],0,1],
  ["ordered binder","arc A=arc(center:(0,i),radius:2+5*i,start:0,end:90)","A[k]#radius",
    ["for t in range(min:0,max:1,step:1){","point Mark=coordinate(x:99,y:t)","}","const k:number=Mark[1].loop.t"],7,1],
  ["equal value first","arc A=arc(center:(0,i),radius:7,start:0,end:90)","A[0]#radius",[],7,0],
  ["equal value second","arc A=arc(center:(0,i),radius:7,start:0,end:90)","A[1]#radius",[],7,1]
] as const)("#3343 next controls %s",async(_case,body,ref,prefix,value,ordinal)=>{
  const rust=nativeClient();
  try{
    const lines=fixture(ref+" + 500",body,undefined,[...prefix]),doc=compile(lines),line=lines.findIndex(x=>x.startsWith("layout L"));
    const target=selected(doc,lines,ref.split("#")[1]!,line,lines[line]!.indexOf("#")),root=selected(doc,lines,"+",line,lines[line]!.indexOf("#"));
    for(const evaluation of await engines(doc,rust)){
      const result=output.evaluateOutputNumericInspection(doc,target,evaluation);
      if(result?.status!=="ok")throw Error("missing exact result");
      expect(result.nodes[1]?.value).toEqual({kind:"number",value:ordinal});
      expect(readDslScalarInspectionRows(doc,target,result)?.[0]?.value.value).toBeCloseTo(value);
      expect(readDslScalarInspectionRows(doc,root,output.evaluateOutputNumericInspection(doc,root,evaluation))?.[0]?.value.value).toBeCloseTo(value+500);
      expect(output.buildOutputPlan({compiledDocument:doc,output:doc.document.svgOutputs[0]!,evaluation}).placements[0]?.scale).toBeCloseTo(value+500);
    }
  }finally{await rust.dispose();}
});

it("#3343 next uses the exact qualified arc and singleton, refuses same-genericPath wrong-kind publications",async()=>{
  const rust=nativeClient();
  try{
    const qualified=fixture("C::A[k+1]#radius + 500","arc A=arc(center:(0,i),radius:2+5*i,start:0,end:90)",undefined,
      ["const k:number=0","namespace D {","for j in range(min:0,max:1,step:1){","arc A=arc(center:(0,j),radius:99,start:0,end:90)","}","}"]);
    const loop=qualified.findIndex(line=>line.startsWith("for i"));qualified.splice(loop,0,"namespace C {");qualified.splice(loop+4,0,"}");
    for(const [lines,value,ordinal] of [[qualified,7,1],[fixture("A[0]#radius+500","arc A=arc(center:(0,i),radius:7,start:0,end:90)","range(min:0,max:0,step:1)"),7,0]] as const){
      const doc=compile(lines),line=lines.findIndex(x=>x.startsWith("layout L")),target=selected(doc,lines,"radius",line);
      for(const evaluation of await engines(doc,rust)){
        const result=output.evaluateOutputNumericInspection(doc,target,evaluation);
        if(result?.status!=="ok")throw Error("missing exact radius");
        expect(result.nodes[1]?.value).toEqual({kind:"number",value:ordinal});
        expect(readDslScalarInspectionRows(doc,target,result)?.[0]?.value.value).toBe(value);
      }
    }
    for(const [name,other] of [["A","B"],["B","A"]] as const){
      const lines=fixture(`${name}[1]#length + 500`,"line A=offset(sources:[X],distance:2+i,side:@left,closed:false)\nline B=join(paths:[X,Y],closed:false)",undefined,
        ["line X=segment(start:(0,0),end:(10,0))","line Y=segment(start:(10,0),end:(10,3))"]).flatMap(line=>line.split("\n"));
      const doc=compile(lines),line=lines.findIndex(x=>x.startsWith("layout L")),target=selected(doc,lines,"length",line);
      const targetTemplate=doc.document.elements.find(element=>element.name===name)!,otherTemplate=doc.document.elements.find(element=>element.name===other)!;
      const templateStatement=doc.statementMap.byElementId.get(targetTemplate.id)!.statementIndex;
      const sourceElementsByStatementIndex=new Map(doc.sourceElementsByStatementIndex);
      sourceElementsByStatementIndex.set(templateStatement,{...otherTemplate,id:targetTemplate.id,name:targetTemplate.name,parentGroupId:targetTemplate.parentGroupId});
      expect(queryDslOutputNumericEvaluationResult({...doc,sourceElementsByStatementIndex},locate(lines,"length",line))).toBeNull();
      for(const evaluation of await engines(doc,rust)){
        expect(evaluation.errors).toEqual([]);
        expect(readDslScalarInspectionRows(doc,target,output.evaluateOutputNumericInspection(doc,target,evaluation))?.[0]?.value.value).toBe(name==="A"?10:13);
        const rows=evaluation.forGroupGeneratedRows!,row=rows.find(r=>r.templateElementId===targetTemplate.id&&r.iterationIndex===1)!;
        const foreign=rows.find(r=>r.templateElementId===otherTemplate.id&&r.iterationIndex===1)!;
        const actual=evaluation.computedGeometry.get(row.generatedElementId)!,wrong=evaluation.computedGeometry.get(foreign.generatedElementId)!;
        expect(actual.kind).toBe(name==="A"?"offsetLine":"joinedPath");expect(wrong.kind).toBe(name==="A"?"joinedPath":"offsetLine");
        const computedGeometry=new Map(evaluation.computedGeometry);
        computedGeometry.set(row.generatedElementId,{...wrong,elementId:row.generatedElementId,name:row.elementName});
        expect(readDslScalarInspectionRows(doc,target,output.evaluateOutputNumericInspection(doc,target,{...evaluation,computedGeometry}))).toBeNull();
        computedGeometry.set(row.generatedElementId,{...actual,name:"wrong"});
        expect(readDslScalarInspectionRows(doc,target,output.evaluateOutputNumericInspection(doc,target,{...evaluation,computedGeometry}))).toBeNull();
      }
    }
  }finally{await rust.dispose();}
});

it("#3343 next refuses undefined direction, invalid/poison/empty and unreachable selected property",async()=>{
  const rust=nativeClient();
  try{
    for(const [expression,body,range,prefix,validRoot] of [
      ["A[1]#startAngleDeg + 500","line A=segment(start:(0,i),end:(0,i))",undefined,[],false],
      ["A[2]#radius + 500","arc A=arc(center:(0,i),radius:7,start:0,end:90)",undefined,[],false],
      ["A[0]#radius + 500","arc A=arc(center:(0,i),radius:7,start:0,end:90)","Empty",["const Empty:number[]=[]"],false],
      ["A[1]#radius + 500","arc A=arc(center:(0,i),radius:2/(i-i),start:0,end:90)",undefined,[],false],
      ["if(true){3}else{A[2]#radius + 500}","arc A=arc(center:(0,i),radius:7,start:0,end:90)",undefined,[],true]
    ] as const){
      const lines=fixture(expression,body,range,[...prefix]),doc=compile(lines),line=lines.findIndex(x=>x.startsWith("layout L"));
      const target=selected(doc,lines,expression.includes("startAngleDeg")?"startAngleDeg":"radius",line,lines[line]!.indexOf("#"));
      for(const evaluation of await engines(doc,rust)){
        expect(readDslScalarInspectionRows(doc,target,output.evaluateOutputNumericInspection(doc,target,evaluation))).toBeNull();
        if(validRoot){
          const root=selected(doc,lines,"if",line);
          expect(readDslScalarInspectionRows(doc,root,output.evaluateOutputNumericInspection(doc,root,evaluation))?.[0]?.value.value).toBe(3);
        }else expect(()=>output.buildOutputPlan({compiledDocument:doc,output:doc.document.svgOutputs[0]!,evaluation})).toThrow(output.OutputPlanError);
      }
    }
  }finally{await rust.dispose();}
});

it("#3343 does not admit variable-kind materialized path even if ordinary output succeeds",async()=>{
  const rust=nativeClient();
  try{
    for(const [expression,body,prefix,value] of [
      ["A[1]#length + 500","path A=from(source:X)",["const X:path=polyline(points:[(0,0),(10,0),(10,3)])"],513]
    ] as const){
      const lines=fixture(expression,body,undefined,[...prefix]),doc=compile(lines),line=lines.findIndex(x=>x.startsWith("layout L"));
      expect(queryDslOutputNumericEvaluationResult(doc,locate(lines,"+",line))).toBeNull();
      expect(queryDslOutputNumericEvaluationResult(doc,{line,character:lines[line]!.lastIndexOf("#")+1})).toBeNull();
      for(const evaluation of await engines(doc,rust))expect(output.buildOutputPlan({compiledDocument:doc,output:doc.document.svgOutputs[0]!,evaluation}).placements[0]?.scale).toBe(value);
    }
    const invalid=fixture("A[1]#fontSize + 500","arc A=arc(center:(0,i),radius:7,start:0,end:90)");
    const failed=compileFreshCanonicalText(invalid.join("\n"));
    expect(failed.status).toBe("fatal");expect(failed.diagnostics.some(d=>d.code==="numeric-binding-unresolved")).toBe(true);
  }finally{await rust.dispose();}
});

it("#3343 next mixed simple families use every existing output numeric slot and preserve the raw signed angle",async()=>{
  const rust=nativeClient();
  try{
    const lines=["nui 1","line X=segment(start:(0,0),end:(10,0))","line Y=segment(start:(10,0),end:(10,3))",
      "for i in range(min:0,max:1,step:1){","point P=offset(from:(0,0),dx:2+5*i,dy:i)",
      "arc A=arc(center:(0,i),radius:7,start:90,end:0,direction:@clockwise)",
      "line O=offset(sources:[X],distance:2+i,side:@left,closed:false)","line J=join(paths:[X,Y],closed:false)",
      "text T=label(text:\"hello\",anchor:(0,i),size:2+5*i)","}","namespace G {","line AB=segment(start:(0,0),end:(10,0))","}",
      "group GSet=G::*","layout L(scale:A[1]#radius+1){","place GSet(at:(P[1]#x+1,P[1]#y+2),scale:T[1]#fontSize+1,angle:A[1]#sweepAngleDeg+0)",
      "}","svg S(layout:L,layers:[default],margin:O[1]#length+1)","print Q(layout:L,layers:[default],paper:a4,overlap:J[1]#length+1)"];
    const doc=compile(lines);
    for(const evaluation of await engines(doc,rust)){
      expect(evaluation.errors).toEqual([]);
      for(const [line,property,from,key,value,raw] of [
        [14,"radius",0,"scale",8,7],[15,"x",0,"at:x",8,7],[15,"y",lines[15]!.indexOf(","),"at:y",3,1],
        [15,"fontSize",lines[15]!.indexOf("scale"),"scale",8,7],[15,"sweepAngleDeg",lines[15]!.indexOf("angle"),"angle",-90,-90],
        [17,"length",0,"margin",11,10],[18,"length",0,"overlap",14,13]
      ] as const){
        const p=selected(doc,lines,property,line,from),r=selected(doc,lines,"+",line,lines[line]!.indexOf(property,from));
        expect(p.selector.parameterKey).toBe(key);expect(r.selector.parameterKey).toBe(key);
        expect(readDslScalarInspectionRows(doc,p,output.evaluateOutputNumericInspection(doc,p,evaluation))?.[0]?.value.value).toBe(raw);
        expect(readDslScalarInspectionRows(doc,r,output.evaluateOutputNumericInspection(doc,r,evaluation))?.[0]?.value.value).toBe(value);
      }
      const plan=output.buildOutputPlan({compiledDocument:doc,output:doc.document.svgOutputs[0]!,evaluation});
      expect(plan.placements[0]).toMatchObject({scale:8,at:{x:8,y:3},angleDeg:270});expect(plan.marginMm).toBe(11);
      expect(output.buildOutputPlan({compiledDocument:doc,output:doc.document.printOutputs[0]!,evaluation}).print?.overlapMm).toBe(14);
    }
  }finally{await rust.dispose();}
});

// Independently audited coordinates, rather than values derived from the
// inspection itself. Every direct path construction has all four selectors.
const endpointFamilies = [
  ["segment","line A=segment(start:(1+i,2+i),end:(7+i,10+i))",[],[2,3,8,11]],
  ["polar","line A=polar(start:(1+i,2+i),angle:0,length:2+5*i)",[],[2,3,9,3]],
  ["arc","arc A=arc(center:(1+i,2+i),radius:2+5*i,start:0,end:90)",[],[9,3,2,10]],
  ["through","arc A=through(point1:(0,i),point2:(5,5+i),point3:(10,i),start:0,end:90)",[],[10,1,5,6]],
  ["corner","arc A=corner(end1:X#end,end2:Y#start,radius:2+i,index:0)",["line X=segment(start:(0,0),end:(20,0))","line Y=segment(start:(20,0),end:(20,20))"],[17,0,20,3]],
  ["bezier","curve A=bezier(start:(1+i,2+i),end:(7+i,10+i),startAngle:0,startLength:2+5*i,endAngle:180,endLength:3)",[],[2,3,8,11]],
  ["bezier knot","curve A=bezier(start:(1+i,2+i),end:(20,10+i),startAngle:0,startLength:2,endAngle:180,endLength:3,intermediates:[knot(point:(10,4+i),angle:0,incoming:2+i,outgoing:3+i)])",[],[2,3,20,11]],
  ["polyline","line A=polyline(points:[(1+i,2+i),(7+i,2+i),(7+i,10+i)],closed:false)",[],[2,3,8,11]],
  ["join exterior","line A=join(paths:[X,Y],closed:false)",["line X=segment(start:(0,0),end:(10,0))","line Y=segment(start:(10,0),end:(10,3))"],[0,0,10,3]],
  ["join same occurrence","line X=segment(start:(1+i,2+i),end:(7+i,2+i))\nline Y=segment(start:(7+i,2+i),end:(7+i,10+i))\nline A=join(paths:[X,Y],closed:false)",[],[2,3,8,11]],
  ["offset","line A=offset(sources:[X],distance:2+i,side:@left,closed:false)",["line X=segment(start:(0,0),end:(10,0))"],[0,3,10,3]]
] as const;

it.each(endpointFamilies)("#3343 compound %s: terminal axis and root read exact current endpoint",async(_family,body,prefix,expected)=>{
  const rust=nativeClient();
  try{
    for(const [i,suffix] of ["start#x","start#y","end#x","end#y"].entries()){
      const ref=`A[1]#${suffix}`,lines=fixture(`${ref} + 500`,body,undefined,[...prefix]).flatMap(text=>text.split("\n"));
      const doc=compile(lines),line=lines.findIndex(text=>text.startsWith("layout L")),text=lines[line]!;
      const first=text.indexOf("#"),last=text.lastIndexOf("#"),[pointKey,axis]=suffix.split("#");
      const terminal=selected(doc,lines,axis!,line,last),root=selected(doc,lines,"+",line,last);
      expect(terminal.token.to-terminal.token.from).toBe(1);
      expect(terminal.authored.node).toMatchObject({kind:"geometryProperty",forGroupOccurrencePointKey:pointKey,property:axis});
      for(const character of [text.indexOf("A["),text.indexOf("["),text.indexOf("[")+1,text.indexOf("]"),first,first+1,last])
        expect(queryDslOutputNumericEvaluationResult(doc,{line,character})).toBeNull();
      for(const evaluation of await engines(doc,rust)){
        expect(evaluation.errors).toEqual([]);
        const map=vi.spyOn(doc.document.elements,"map"),evaluate=vi.spyOn(scalarEvaluator,"evaluateTypedExpression");
        try{
          const result=output.evaluateOutputNumericInspection(doc,terminal,evaluation);
          if(result?.status!=="ok")throw Error("missing selected endpoint");
          expect(result.nodes[1]).toMatchObject({path:[{role:"index"}],value:{kind:"number",value:1}});
          const visible=readDslScalarInspectionRows(doc,terminal,result);
          expect(visible).toEqual([{expression:ref,value:{kind:"number",value:expect.closeTo(expected[i]!,9)}}]);
          // Exact raw copy, not a rounded or neighboring equal-valued coordinate.
          expect(visible?.[0]?.value.value).toBe(result.nodes[0]?.value.value);
          expect(readDslScalarInspectionRows(doc,terminal,{...result})).toBeNull();
          expect(evaluate).toHaveBeenCalledTimes(2);evaluate.mockClear();
          expect(readDslScalarInspectionRows(doc,root,output.evaluateOutputNumericInspection(doc,root,evaluation))?.[0]?.value.value).toBeCloseTo(expected[i]!+500,9);
          expect(evaluate).toHaveBeenCalledTimes(2);expect(map).not.toHaveBeenCalled();
        }finally{map.mockRestore();evaluate.mockRestore();}
        expect(output.buildOutputPlan({compiledDocument:doc,output:doc.document.svgOutputs[0]!,evaluation}).placements[0]?.scale).toBeCloseTo(expected[i]!+500,9);
      }
    }
  }finally{await rust.dispose();}
});

it("#3343 compound refuses same-value wrong endpoint, axis, actual row and stale proof",async()=>{
  const rust=nativeClient();
  try{
    // All x/y coordinates equal, but neither another endpoint nor row is evidence.
    const lines=fixture("A[1]#start#x + 500","line A=segment(start:(2,2),end:(2,2))"),doc=compile(lines);
    const entry=[...doc.numericBindings!.entries()].find(([,binding])=>binding.parameterKey==="scale")!,typed=entry[1].typedExpression!;
    if(typed.kind!=="binary"||typed.left.kind!=="geometryProperty")throw Error("missing endpoint carrier");
    const leaf=typed.left,target=selected(doc,lines,"x",8,lines[8]!.lastIndexOf("#")),root=selected(doc,lines,"+",8);
    for(const patch of [{forGroupOccurrencePointKey:"end"},{property:"y"},{forGroupOccurrencePointKey:undefined},
      {propertySpan:{start:leaf.propertySpan.end-1,end:leaf.propertySpan.end}},{targetSourceOrder:leaf.targetSourceOrder!+1},
      {stagePath:["base"]},{forGroupOccurrenceTemplateElementId:"other"}]){
      const numericBindings=new Map(doc.numericBindings);
      numericBindings.set(entry[0],{...entry[1],typedExpression:{...typed,left:{...leaf,...patch}}});
      for(const token of ["x","+"])expect(queryDslOutputNumericEvaluationResult({...doc,numericBindings},locate(lines,token,8,lines[8]!.lastIndexOf("#")))).toBeNull();
    }
    for(const evaluation of await engines(doc,rust)){
      const result=output.evaluateOutputNumericInspection(doc,target,evaluation);
      expect(readDslScalarInspectionRows(doc,target,result)?.[0]?.value.value).toBe(2);
      const rows=evaluation.forGroupGeneratedRows!,[a,b]=rows;
      for(const forged of [[b!,a!],[a!,a!],[a!,{...b!,iterationIndex:0}],[a!,{...b!,occurrencePath:a!.occurrencePath}]])
        expect(readDslScalarInspectionRows(doc,target,output.evaluateOutputNumericInspection(doc,target,{...evaluation,forGroupGeneratedRows:forged}))).toBeNull();
      const computedGeometry=new Map(evaluation.computedGeometry);computedGeometry.set(b!.generatedElementId,computedGeometry.get(a!.generatedElementId)!);
      expect(readDslScalarInspectionRows(doc,target,output.evaluateOutputNumericInspection(doc,target,{...evaluation,computedGeometry}))).toBeNull();
      const actual=evaluation.computedGeometry.get(b!.generatedElementId)!;
      if(actual.kind!=="line")throw Error("missing line");
      computedGeometry.set(b!.generatedElementId,{...actual,start:undefined,x:2,y:2} as never);
      expect(readDslScalarInspectionRows(doc,target,output.evaluateOutputNumericInspection(doc,target,{...evaluation,computedGeometry}))).toBeNull();
      expect(output.evaluateOutputNumericInspection(compile(lines),target,evaluation)).toBeUndefined();
      expect(output.evaluateOutputNumericInspection(doc,target,{...evaluation,evaluationLimitIndex:0})).toBeUndefined();
      const mutable=leaf as unknown as {forGroupOccurrencePointKey:string;property:string};
      mutable.forGroupOccurrencePointKey="end";
      expect(output.evaluateOutputNumericInspection(doc,target,evaluation)).toBeUndefined();
      expect(readDslScalarInspectionRows(doc,target,result)).toBeNull();
      expect(output.evaluateOutputNumericInspection(doc,root,evaluation)).toBeUndefined();
      mutable.forGroupOccurrencePointKey="start";mutable.property="y";
      expect(output.evaluateOutputNumericInspection(doc,target,evaluation)).toBeUndefined();
      mutable.property="x";
    }
  }finally{await rust.dispose();}
});

it("#3343 compound preserves qualified/ordered index, whitespace and lazy non-reached endpoint",async()=>{
  const rust=nativeClient();
  try{
    const body=endpointFamilies[0][1],ns=fixture("C::A[k+1]#end#y + 500",body,undefined,["const k:number=0","namespace D {","for j in range(min:0,max:1,step:1){","line A=segment(start:(99,0),end:(100,0))","}","}"]);
    ns.splice(7,0,"namespace C {");ns.splice(11,0,"}");
    const ordered=fixture("A[k]#start#x + 500",body,undefined,["for t in range(min:0,max:1,step:1){","point Mark=coordinate(x:99,y:t)","}","const k:number=Mark[1].loop.t"]);
    for(const [lines,value,ordinal] of [[ns,11,1],[ordered,2,1],[fixture("A[ 1 ]#start#x + 500",body),2,1],[fixture("A[0]#start#x + 500",body),1,0]] as const){
      const doc=compile(lines),line=lines.findIndex(text=>text.startsWith("layout L")),target=selected(doc,lines,lines[line]!.includes("#end#y")?"y":"x",line,lines[line]!.lastIndexOf("#"));
      for(const evaluation of await engines(doc,rust)){
        const result=output.evaluateOutputNumericInspection(doc,target,evaluation);
        expect(readDslScalarInspectionRows(doc,target,result)?.[0]?.value.value).toBe(value);
        expect(result?.status==="ok"&&result.nodes[1]?.value.value).toBe(ordinal);
      }
    }
    for(const [expression,member,range,prefix,lazy] of [
      ["A[2]#end#x + 500",body,undefined,[],false],["A[-1]#end#x + 500",body,undefined,[],false],
      ["A[0]#end#x + 500",body,"Empty",["const Empty:number[]=[]"],false],
      ["A[1]#end#x + 500","line A=segment(start:(1/(i-i),2+i),end:(7+i,10+i))",undefined,[],false],
      ["if(true){3}else{A[2]#end#x + 500}",body,undefined,[],true]] as const){
      const lines=fixture(expression,member,range,[...prefix]),doc=compile(lines),line=lines.findIndex(text=>text.startsWith("layout L")),target=selected(doc,lines,"x",line,lines[line]!.lastIndexOf("#"));
      for(const evaluation of await engines(doc,rust)){
        expect(readDslScalarInspectionRows(doc,target,output.evaluateOutputNumericInspection(doc,target,evaluation))).toBeNull();
        if(lazy){const root=selected(doc,lines,"if",line);expect(readDslScalarInspectionRows(doc,root,output.evaluateOutputNumericInspection(doc,root,evaluation))?.[0]?.value.value).toBe(3);}
        else expect(()=>output.buildOutputPlan({compiledDocument:doc,output:doc.document.svgOutputs[0]!,evaluation})).toThrow(output.OutputPlanError);
      }
    }
  }finally{await rust.dispose();}
});

it("#3343 compound does not confer authority on other postfix roles or partial source",()=>{
  const body=endpointFamilies[0][1];
  for(const [ref,member,range] of [
    ["A[1]#start",body,undefined],["A[1]#start#z",body,undefined],["A[1]#center#x",body,undefined],
    ["A[1]#start#x","point A=coordinate(x:1+i,y:2+i)",undefined],["A[1]#startPoint#x",body,undefined],
    ["A[1]#start.x",body,undefined],["A[1].start#x",body,undefined],["A[1]#end#length",body,undefined],
    ["A[1]#end#x#y",body,undefined],["A#start#x",body,"range(min:0,max:0,step:1)"]
  ] as const){
    const lines=fixture(ref+" + 500",member,range),result=compileFreshCanonicalText(lines.join("\n"));
    expect(result.status).toBe("fatal");
    const line=lines.findIndex(text=>text.startsWith("layout L"));
    expect(queryDslOutputNumericEvaluationResult(result.currentCompiled,locate(lines,"+",line))).toBeNull();
  }
  const lines=fixture("A[1] #start #x + 500",body),result=compileFreshCanonicalText(lines.join("\n"));
  const line=lines.findIndex(text=>text.startsWith("layout L"));
  expect(queryDslOutputNumericEvaluationResult(result.currentCompiled,locate(lines,"+",line))).toBeNull();
  expect(queryDslOutputNumericEvaluationResult(result.currentCompiled,locate(lines,"x",line,lines[line]!.lastIndexOf("#")))).toBeNull();
});

it("#3343 compound uses all existing output numeric slots with exactly one actual root and axis read",async()=>{
  const rust=nativeClient();
  try{
    const ref="A[1]#end#x",lines=fixture(ref+"+1","line A=segment(start:(7,i),end:(7,i+3))");
    lines[9]=`place G(at:(${ref}+1,${ref}+2),scale:${ref}+1,angle:${ref}-97)`;
    lines[11]=`svg S(layout:L,layers:[default],margin:${ref}+1)`;
    lines.push(`print P(layout:L,layers:[default],paper:a4,overlap:${ref}+1)`);
    const doc=compile(lines);
    for(const evaluation of await engines(doc,rust)){
      for(const [line,operator,from,key,value] of [[8,"+",0,"scale",8],[9,"+",0,"at:x",8],[9,"+",lines[9]!.indexOf(","),"at:y",9],
        [9,"+",lines[9]!.indexOf("scale"),"scale",8],[9,"-",lines[9]!.indexOf("angle"),"angle",-90],[11,"+",0,"margin",8],[12,"+",0,"overlap",8]] as const){
        const target=selected(doc,lines,operator,line,from),axis=selected(doc,lines,"x",line,lines[line]!.indexOf(ref,from)+ref.length-1);
        expect(target.selector.parameterKey).toBe(key);expect(axis.selector.parameterKey).toBe(key);
        expect(readDslScalarInspectionRows(doc,target,output.evaluateOutputNumericInspection(doc,target,evaluation))?.[0]?.value.value).toBe(value);
        expect(readDslScalarInspectionRows(doc,axis,output.evaluateOutputNumericInspection(doc,axis,evaluation))?.[0]?.value.value).toBe(7);
      }
      const plan=output.buildOutputPlan({compiledDocument:doc,output:doc.document.svgOutputs[0]!,evaluation});
      expect(plan.placements[0]).toMatchObject({scale:8,at:{x:8,y:9},angleDeg:270});expect(plan.marginMm).toBe(8);
      expect(output.buildOutputPlan({compiledDocument:doc,output:doc.document.printOutputs[0]!,evaluation}).print?.overlapMm).toBe(8);
    }
  }finally{await rust.dispose();}
});
