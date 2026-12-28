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
import { isScalarInspectionSelector } from "../src/scalars/scalarInspection";
import { createRustStdioParityClient } from "./evaluationParitySupport";

const prefix = ["nui 1","const factor: number = 2","namespace G {",
  "  line AB = segment(start: (0, 0), end: (10, 0))","}","group GSet = G::*"];
const source = [...prefix,"layout L(scale: factor + 1) {",
  "  place GSet(at: (factor + 1, factor * 4), scale: factor * 2, angle: factor - 92)",
  "  place GSet(at: (0, 0))","}",
  "svg S(layout: L, layers: [default], margin: factor + 1)",
  "print P(layout: L, layers: [default], paper: a4, overlap: factor + 1)"];
const compile = (lines: readonly string[]) => {
  const c = compileFreshCanonicalText(lines.join("\n"));
  if(c.status==="fatal")throw new Error(JSON.stringify(c.diagnostics));
  return c.doc;
};
const nativeClient = () => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if(typeof binary!=="string" || !isAbsolute(binary))throw new Error("missing immutable Rust binary");
  return createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
};
const at = (lines: readonly string[], line:number, token:string, from=0) =>
  ({line,character:lines[line]!.indexOf(token,from)});
const targetFor = (doc:ReturnType<typeof compile>,lines:readonly string[],line:number,token:string,from=0) => {
  const target=queryDslOutputNumericEvaluationResult(doc,at(lines,line,token,from));
  if(!target)throw new Error(`no exact output selector: ${line} ${token}`);
  return target;
};

it("uses each exact typed output argument once, and leaves the normal output plan unchanged",async()=>{
  const rust=nativeClient();
  try{
    const doc=compile(source),opts=buildEvaluationOptions({compiledDocument:doc});
    const input=buildRustEvaluationInput(doc.document.elements,opts);
    expect(input).not.toHaveProperty("inspectionSelector");
    const results=[evaluateElementsReference(doc.document.elements,opts),evaluationPayloadToResult(await rust.evaluateInput(input))];
    const angles=source[7]!.indexOf("angle");
    const cases=[
      [6,"+",0,"scale",3],[7,"+",0,"at:x",3],[7,"*",0,"at:y",8],
      [7,"*",source[7]!.indexOf("scale"),"scale",4],[7,"-",angles,"angle",-90],
      [10,"+",0,"margin",3],[11,"+",0,"overlap",3],
      [7,"92",angles,"angle",92],[7,"factor",angles,"angle",2]
    ] as const;
    for(const evaluation of results) {
      expect(evaluation.errors).toEqual([]);
      const evaluateSpy=vi.spyOn(scalarEvaluator,"evaluateTypedExpression");
      const planSpy=vi.spyOn(output,"buildOutputPlan");
      const evaluatePlanSpy=vi.spyOn(output,"evaluateOutputPlan");
      const mapSpy=vi.spyOn(doc.document.elements,"map");
      try{
        for(const [line,token,from,key,value] of cases){
          evaluateSpy.mockClear();
          const target=targetFor(doc,source,line,token,from);
          expect(target.selector.parameterKey).toBe(key);
          expect(isScalarInspectionSelector(target.selector)).toBe(false);
          const result=output.evaluateOutputNumericInspection(doc,target,evaluation);
          expect(result?.status).toBe("ok");
          expect(readDslScalarInspectionRows(doc,target,result)?.[0]).toMatchObject({value:{kind:"number",value}});
          expect(evaluateSpy).toHaveBeenCalledOnce();
          expect(evaluateSpy.mock.calls[0]?.[1].onExpressionEvaluated).toBeTypeOf("function");
        }
        expect(mapSpy).not.toHaveBeenCalled();
        expect(planSpy).not.toHaveBeenCalled();
        expect(evaluatePlanSpy).not.toHaveBeenCalled();
        evaluateSpy.mockClear();
        const plan=output.buildOutputPlan({compiledDocument:doc,output:doc.document.svgOutputs[0]!,evaluation});
        expect(plan.placements.map(p=>({scale:p.scale,at:p.at,angle:p.angleDeg}))).toEqual([
          {scale:4,at:{x:3,y:8},angle:270},{scale:3,at:{x:0,y:0},angle:0}]);
        expect(plan.marginMm).toBe(3);
        expect(evaluateSpy).toHaveBeenCalledTimes(6);
        expect(evaluateSpy.mock.calls.every(call=>call[1].onExpressionEvaluated===undefined)).toBe(true);
        evaluateSpy.mockClear();
        const print=output.buildOutputPlan({compiledDocument:doc,output:doc.document.printOutputs[0]!,evaluation});
        expect(print.print?.overlapMm).toBe(3);
        expect(evaluateSpy).toHaveBeenCalledTimes(6);
      }finally{mapSpy.mockRestore();evaluateSpy.mockRestore();planSpy.mockRestore();evaluatePlanSpy.mockRestore();}
    }
  }finally{await rust.dispose();}
});

it("maps multiline equal-coordinate components, direct/qualified geometry and record field arithmetic",async()=>{
  const rust=nativeClient();
  try{
    const lines=["nui 1","record Config(amount: number)","const config: Config = Config(amount: 12)",
      "const factor: number = 2","line Ref = segment(start: (0, 0),end: (10, 0))",
      "namespace G {","line AB = segment(start: (0, 0),end: (10, 0))","}","group GSet = G::*",
      "layout L(scale: config.amount + factor) {",
      "place GSet(at: (","factor + 1,","factor + 1","), scale: 2 + 3)","}",
      "svg S(layout:L,layers:[default],margin:Ref#length / 2)",
      "svg T(layout:L,layers:[default],margin:G::AB#length / 2)"];
    const doc=compile(lines),opts=buildEvaluationOptions({compiledDocument:doc});
    for(const evaluation of [evaluateElementsReference(doc.document.elements,opts),evaluationPayloadToResult(await rust.evaluateInput(buildRustEvaluationInput(doc.document.elements,opts)))]){
      for(const [line,token,key,value] of [[9,"+","scale",14],[11,"+","at:x",3],[12,"+","at:y",3],[13,"+","scale",5],
        [15,"/","margin",5],[16,"/","margin",5],[15,"length","margin",10],[16,"length","margin",10]] as const) {
        const target=targetFor(doc,lines,line,token);
        expect(target.selector.parameterKey).toBe(key);
        const result=output.evaluateOutputNumericInspection(doc,target,evaluation);
        expect(readDslScalarInspectionRows(doc,target,result)?.[0]?.value).toEqual({kind:"number",value});
      }
    }
    // The record leaf has no proven authored field token in the current sidecar.
    expect(queryDslOutputNumericEvaluationResult(doc,at(lines,9,"amount"))).toBeNull();
  }finally{await rust.dispose();}
});

it("displays a finite negative scale independently of output validation; excludes bare literals, absence and stale proofs",async()=>{
  const rust=nativeClient();
  try{
    const lines=[...prefix,"layout L(scale: factor - 3) {","place GSet(at: (3, 3), angle: -90)","}",
      "svg S(layout: L, layers: [default], margin: 3)"];
    const doc=compile(lines),opts=buildEvaluationOptions({compiledDocument:doc});
    const target=targetFor(doc,lines,6,"-");
    for(const evaluation of [evaluateElementsReference(doc.document.elements,opts),evaluationPayloadToResult(await rust.evaluateInput(buildRustEvaluationInput(doc.document.elements,opts)))]){
      expect(readDslScalarInspectionRows(doc,target,output.evaluateOutputNumericInspection(doc,target,evaluation))?.[0]?.value)
        .toEqual({kind:"number",value:-1});
      expect(()=>output.buildOutputPlan({compiledDocument:doc,output:doc.document.svgOutputs[0]!,evaluation})).toThrow(output.OutputPlanError);
      for(const [line,token] of [[7,"3"],[7,"-"],[7,"GSet"],[7,"angle"],[9,"3"],[6,"scale"]] as const)
        expect(queryDslOutputNumericEvaluationResult(doc,at(lines,line,token))).toBeNull();
      const stale=compile(lines);
      expect(output.evaluateOutputNumericInspection(stale,target,evaluation)).toBeUndefined();
      expect(output.evaluateOutputNumericInspection(doc,{...target,selector:{...target.selector,parameterKey:"margin"}},evaluation)).toBeUndefined();
      const result=output.evaluateOutputNumericInspection(doc,target,evaluation);
      if(result?.status!=="ok")throw new Error("missing result");
      expect(readDslScalarInspectionRows(doc,target,{...result,selector:{...result.selector,statementIndex:7}})).toBeNull();
      expect(readDslScalarInspectionRows(doc,target,{...result,nodes:result.nodes.slice(0,1)})).toBeNull();
    }
    const bare=["nui 1","const factor:number=2","layout L(scale:factor + 1) {","}"];
    const bareDoc=compile(bare),bareOpts=buildEvaluationOptions({compiledDocument:bareDoc});
    const bareTarget=targetFor(bareDoc,bare,2,"+");
    for(const evaluation of [evaluateElementsReference(bareDoc.document.elements,bareOpts),evaluationPayloadToResult(await rust.evaluateInput(buildRustEvaluationInput(bareDoc.document.elements,bareOpts)))])
      expect(readDslScalarInspectionRows(bareDoc,bareTarget,output.evaluateOutputNumericInspection(bareDoc,bareTarget,evaluation))?.[0]?.value)
        .toEqual({kind:"number",value:3});
  }finally{await rust.dispose();}
});

it("refuses failed owner roots, unreached branches, missing carriers and unavailable runtime dependencies",async()=>{
  const rust=nativeClient();
  try{
    const lines=[...prefix,"layout L(scale: if (factor > 0) { factor + 1 } else { 1 / 0 }) {",
      "  place GSet(at: (0, 0), angle: factor / 0)","}","svg S(layout:L,layers:[default],margin:factor + 1)"];
    const doc=compile(lines),opts=buildEvaluationOptions({compiledDocument:doc});
    const root=targetFor(doc,lines,6,"if"),condition=targetFor(doc,lines,6,">");
    const inactive=targetFor(doc,lines,6,"/");
    const failed=targetFor(doc,lines,7,"factor");
    const actualMargin=targetFor(doc,lines,9,"+");
    for(const evaluation of [evaluateElementsReference(doc.document.elements,opts),evaluationPayloadToResult(await rust.evaluateInput(buildRustEvaluationInput(doc.document.elements,opts)))]){
      expect(readDslScalarInspectionRows(doc,root,output.evaluateOutputNumericInspection(doc,root,evaluation))?.[0]?.value).toEqual({kind:"number",value:3});
      expect(readDslScalarInspectionRows(doc,condition,output.evaluateOutputNumericInspection(doc,condition,evaluation))?.[0]?.value).toEqual({kind:"boolean",value:true});
      expect(readDslScalarInspectionRows(doc,inactive,output.evaluateOutputNumericInspection(doc,inactive,evaluation))).toBeNull();
      expect(readDslScalarInspectionRows(doc,failed,output.evaluateOutputNumericInspection(doc,failed,evaluation))).toBeNull();
      expect(readDslScalarInspectionRows(doc,actualMargin,output.evaluateOutputNumericInspection(doc,actualMargin,{...evaluation,computedScalarBindings:new Map()}))).toBeNull();
    }
    const pure=["nui 1","layout L(scale: 2 + 3) {","}"];
    const pureDoc=compile(pure),pureOpts=buildEvaluationOptions({compiledDocument:pureDoc});
    const pureTarget=targetFor(pureDoc,pure,1,"+");
    for(const evaluation of [evaluateElementsReference(pureDoc.document.elements,pureOpts),evaluationPayloadToResult(await rust.evaluateInput(buildRustEvaluationInput(pureDoc.document.elements,pureOpts)))])
      expect(readDslScalarInspectionRows(pureDoc,pureTarget,output.evaluateOutputNumericInspection(pureDoc,pureTarget,evaluation))?.[0]?.value).toEqual({kind:"number",value:5});
    const legacy=[...prefix,"layout L {","place GSet(at:(0,0))","}","svg S(layout:L,layers:[default],margin:distance(G::AB#start,G::AB#end))"];
    const c=compileFreshCanonicalText(legacy.join("\n"));
    if(c.status!=="fatal"){
      expect(queryDslOutputNumericEvaluationResult(c.doc,at(legacy,9,"distance"))).toBeNull();
      const evaluation=evaluateElementsReference(c.doc.document.elements,buildEvaluationOptions({compiledDocument:c.doc}));
      expect(()=>output.buildOutputPlan({compiledDocument:c.doc,output:c.doc.document.svgOutputs[0]!,evaluation})).toThrow();
    }else expect(queryDslOutputNumericEvaluationResult(c.doc,at(legacy,9,"distance"))).toBeNull();
  }finally{await rust.dispose();}
});

it("reads a direct published Style numeric property through the existing output branch",async()=>{
  const rust=nativeClient();
  try{
    const lines=["nui 1","style Wide {","width: 4px,","}","namespace G {",
      "line AB[Wide]=segment(start:(0,0),end:(10,0))","}","group GSet=G::*",
      "layout L {","place GSet(at:(0,0))","}","svg S(layout:L,layers:[default],margin:G::AB#style#width / 2)"];
    const doc=compile(lines),opts=buildEvaluationOptions({compiledDocument:doc});
    const target=targetFor(doc,lines,11,"/");
    for(const evaluation of [evaluateElementsReference(doc.document.elements,opts),evaluationPayloadToResult(await rust.evaluateInput(buildRustEvaluationInput(doc.document.elements,opts)))]){
      const map=vi.spyOn(doc.document.elements,"map");
      try{
        expect(readDslScalarInspectionRows(doc,target,output.evaluateOutputNumericInspection(doc,target,evaluation))?.[0]?.value).toEqual({kind:"number",value:2});
        expect(map).not.toHaveBeenCalled();
      }finally{map.mockRestore();}
      expect(output.buildOutputPlan({compiledDocument:doc,output:doc.document.svgOutputs[0]!,evaluation}).marginMm).toBe(2);
    }
  }finally{await rust.dispose();}
});

it("does not inspect an arbitrarily wide expression beyond the common AST budget",()=>{
  const expression=Array.from({length:110},()=>`(${Array.from({length:100},()=>"1").join(" + ")})`).join(" + ");
  const lines=["nui 1",`layout L(scale: ${expression}) {`,"}"];
  const compiled=compileFreshCanonicalText(lines.join("\n"));
  expect(compiled.status).not.toBe("fatal");
  expect(compiled.doc.numericBindings?.size).toBeGreaterThan(0);
  expect(queryDslOutputNumericEvaluationResult(compiled.doc,at(lines,1,"+"))).toBeNull();
});

it("selects one occurrence without enumerating layouts, placements, outputs or numeric sidecars",()=>{
  const lines=[...prefix,...Array.from({length:60},(_,i)=>[
    `layout L${i}(scale:factor + 1){`,"place GSet(at:(factor + 1,factor + 1))","}",
    `svg S${i}(layout:L${i},layers:[default],margin:factor + 1)`
  ]).flat()];
  const doc=compile(lines),evaluation=evaluateElementsReference(doc.document.elements,buildEvaluationOptions({compiledDocument:doc}));
  const line=prefix.length+4*41+1;
  const guards = (["layouts","svgOutputs","printOutputs","elements"] as const).map(key=>{
    const descriptor=Object.getOwnPropertyDescriptor(doc.document,key)!;
    Object.defineProperty(doc.document,key,{configurable:true,get:()=>{throw new Error(`unexpected output enumeration: ${key}`);}});
    return ()=>Object.defineProperty(doc.document,key,descriptor);
  });
  const bindings=[vi.spyOn(doc.numericBindings!,Symbol.iterator),vi.spyOn(doc.numericBindings!,"entries"),
    vi.spyOn(doc.numericBindings!,"values"),vi.spyOn(doc.numericBindings!,"forEach")];
  try{
    const target=targetFor(doc,lines,line,"+",lines[line]!.lastIndexOf("factor"));
    expect(target.selector.parameterKey).toBe("at:y");
    expect(readDslScalarInspectionRows(doc,target,output.evaluateOutputNumericInspection(doc,target,evaluation))?.[0]?.value)
      .toEqual({kind:"number",value:3});
    for(const spy of bindings)expect(spy).not.toHaveBeenCalled();
  }finally{for(const restore of guards)restore();for(const spy of bindings)spy.mockRestore();}

});

it("shows the authored layout scale even when every placement overrides it",async()=>{
  const rust=nativeClient();
  try{
    const lines=source.filter((_,index)=>index!==8);
    const doc=compile(lines),opts=buildEvaluationOptions({compiledDocument:doc});
    const target=targetFor(doc,lines,6,"+");
    for(const evaluation of [evaluateElementsReference(doc.document.elements,opts),evaluationPayloadToResult(await rust.evaluateInput(buildRustEvaluationInput(doc.document.elements,opts)))]){
      expect(readDslScalarInspectionRows(doc,target,output.evaluateOutputNumericInspection(doc,target,evaluation))?.[0]?.value)
        .toEqual({kind:"number",value:3});
      expect(output.buildOutputPlan({compiledDocument:doc,output:doc.document.svgOutputs[0]!,evaluation}).placements.map(p=>p.scale))
        .toEqual([4]);
    }
  }finally{await rust.dispose();}
});

it("requires the exact compiler-owned layout/output statement map identities even with a valid numeric carrier",()=>{
  const doc=compile(source),evaluation=evaluateElementsReference(doc.document.elements,buildEvaluationOptions({compiledDocument:doc}));
  const cases=[[6,"+","layout"],[7,"+","layout"],[10,"+","svg"],[11,"+","print"]] as const;
  for(const [line,token,kind] of cases){
    const target=targetFor(doc,source,line,token);
    // Resolve the actual source identity from the selected statement or its
    // direct layout parent, rather than test fixture name or array ordinal.
    const ownerIndex=kind==="layout"&&line===7?doc.statements[target.selector.statementIndex]!.enclosing!.statementIndex:target.selector.statementIndex;
    expect(doc.statements[ownerIndex]?.kind).toBe(kind);
    const ownerId=doc.statementMap.statementIdByStatementIndex!.get(ownerIndex)!;
    const key=`${kind}:${ownerId}`,last=doc.statementMap.byKey.get(key)!;
    expect(last).toBe(doc.statementMap.statements[ownerIndex]);
    for(const replacement of [undefined,doc.statementMap.statements[0]!]){
      if(replacement)doc.statementMap.byKey.set(key,replacement);else doc.statementMap.byKey.delete(key);
      expect(queryDslOutputNumericEvaluationResult(doc,at(source,line,token))).toBeNull();
      expect(output.evaluateOutputNumericInspection(doc,target,evaluation)).toBeUndefined();
    }
    doc.statementMap.byKey.set(key,last);
    expect(output.evaluateOutputNumericInspection(doc,target,evaluation)?.status).toBe("ok");
  }
});
