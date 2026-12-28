import { isAbsolute } from "node:path";
import { describe, expect, inject, it } from "vitest";
import { isCurrentTextRawNumericInspectionSelector, queryDslTextRawNumericEvaluationResult, readDslTextRawNumericInspectionRow } from "@nuinuicad/nui-language";
import { isScalarInspectionSelector, sameScalarInspectionSelector } from "../src/scalars/scalarInspection";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { buildRustEvaluationInput } from "../src/geometry/rustEvaluationInput";
import { createRustStdioParityClient, fixtureFromSource, optionsFor } from "./evaluationParitySupport";

describe.each(["TS","Rust"] as const)("#2151 %s raw text selected operator",engine=>{
  const evaluateWith=async(lines:string[],run:(context:{fixture:ReturnType<typeof fixtureFromSource>;doc:NonNullable<ReturnType<typeof fixtureFromSource>["compiled"]>["doc"];evaluate:(selector?:NonNullable<ReturnType<typeof queryDslTextRawNumericEvaluationResult>>["selector"],duplicate?:boolean)=>Promise<ReturnType<typeof evaluateElementsReferencePayload>>})=>Promise<void>)=>{
    const fixture=fixtureFromSource(lines.join("\n"),true,true),doc=fixture.compiled!.doc,opts=optionsFor(fixture);
    expect(doc.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
    const binary=engine==="Rust"?inject("rustStdioParityBinaryPath" as never) as unknown:null;
    if(engine==="Rust"&&(typeof binary!=="string"||!isAbsolute(binary)))throw Error("missing immutable native");
    const rust=typeof binary==="string"?createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary}):null;
    try{await run({fixture,doc,evaluate:async(selector,duplicate)=>{
      const elements=duplicate?[...fixture.elements,fixture.elements.find(e=>e.name==="T")!]:fixture.elements;
      const options=selector?{...opts,inspectionSelector:selector}:opts;
      return rust?rust.evaluateInput(buildRustEvaluationInput(elements,options)):evaluateElementsReferencePayload(elements,options);
    }});}finally{await rust?.dispose();}
  };
  const lineFor=(body:string,anchor="none")=>`text T=label(text: "${body}", anchor:${anchor}, size:3)`;
  it.each([false,true])("repeated and trimmed exact ordinal, typed priority and distinct reductions (ordered=%s)",async ordered=>{
    const line=lineFor("縫い代🧵 ${2+3} typed ${AB#length+3} trim ${ 2+3 } third ${2+3} product ${2+3*4} tail ${2+3+4}");
    const lines=["nui 1","line AB=segment(start:(0,0),end:(50,0))",...(ordered?["const Values:number[]=[1]","const Read:number=Values[0]"]:[]),line];
    await evaluateWith(lines,async({doc,evaluate})=>{
      const baseline=await evaluate();expect(baseline.inspectionResult).toBeUndefined();expect(baseline.errors).toEqual([]);
      expect(baseline.computedGeometry.find(g=>g.name==="T")).toMatchObject({kind:"text",text:"縫い代🧵 5 typed 53 trim 5 third 5 product 14 tail 9"});
      const operators=[...line.matchAll(/[+*]/g)].map(m=>m.index!);const expected=[
        [1,5,"2+3"],null,[5,5,"2+3"],[7,5,"2+3"],[9,14,"2+3*4"],[9,12,"3*4"],[11,5,"2+3"],[11,9,"2+3+4"]
      ] as const;const targets=[];
      for(const [i,at] of operators.entries()){
        const target=queryDslTextRawNumericEvaluationResult(doc,{line:lines.length-1,character:at});const want=expected[i];
        if(!want){expect(target).toBeNull();continue;}
        expect(target?.selector).toMatchObject({ownerKind:"textRawNumeric",ordinal:want[0],mode:ordered?"ordered":"ordinary"});
        expect(isCurrentTextRawNumericInspectionSelector(doc,target!.selector)).toBe(true);
        expect(isScalarInspectionSelector(target!.selector)).toBe(true);
        expect(doc.spans.sourceMap.source.slice(target!.token.from,target!.token.to)).toBe(line[at]);
        const {inspectionResult,...normal}=await evaluate(target!.selector);expect(normal).toEqual(baseline);
        expect(inspectionResult?.status).toBe("ok");expect(readDslTextRawNumericInspectionRow(doc,target!,inspectionResult)).toEqual({expression:want[2],value:{kind:"number",value:want[1]}});
        targets.push(target!);
      }
      const first=targets[0]!,other=targets[2]!;
      const forged={...first.selector,ordinal:other.selector.ordinal};
      expect(sameScalarInspectionSelector(first.selector,forged)).toBe(false);
      expect(isCurrentTextRawNumericInspectionSelector(doc,forged)).toBe(false);
      // A different real ordinal with identical raw is a valid runtime address
      // only in its own Source target. Host rejects mismatched physical span.
      const wrongResult=await evaluate(forged);expect(readDslTextRawNumericInspectionRow(doc,first,wrongResult.inspectionResult)).toBeNull();
      for(const selector of [{...first.selector,ordinal:2},{...first.selector,raw:"8+9"},{...first.selector,ordinal:3}] ){
        const {inspectionResult,...normal}=await evaluate(selector);expect(normal).toEqual(baseline);expect(inspectionResult?.status).toBe("unavailable");
      }
      if (engine === "Rust" && ordered) {
        // Actual ordered payload validation rejects duplicate source-order
        // identity before admission. That is stronger than no selected row.
        await expect(evaluate(first.selector,true)).rejects.toThrow("elementSourceExecutionUnits contains an unknown or duplicate element id");
      } else {
        const duplicate=await evaluate(first.selector,true);expect(duplicate.inspectionResult?.status).not.toBe("ok");
      }
    });
  });
  it("preserves raw builtin arithmetic and UTF-16 interior whitespace parser spans",async()=>{
    const line=lineFor("raw ${sqrt(4)+3} fullwidth ${2　+3}");
    await evaluateWith(["nui 1",line],async({doc,evaluate})=>{
      const baseline=await evaluate();expect(baseline.errors).toEqual([]);
      expect(baseline.computedGeometry.find(g=>g.name==="T")).toMatchObject({kind:"text",text:"raw 5 fullwidth 5"});
      for(const [at,expression] of [[line.indexOf("+"),"sqrt(4)+3"],[line.lastIndexOf("+"),"2　+3"]] as const){
        const target=queryDslTextRawNumericEvaluationResult(doc,{line:1,character:at})!;expect(target).not.toBeNull();
        const {inspectionResult,...normal}=await evaluate(target.selector);expect(normal).toEqual(baseline);
        expect(readDslTextRawNumericInspectionRow(doc,target,inspectionResult)).toEqual({expression,value:{kind:"number",value:5}});
      }
    });
  });
  it.each(["raw","typed","anchor"] as const)("withholds selected reduction after %s failure",async reason=>{
    const line=reason==="raw"?lineFor("first ${2+3} later ${1/0}"):reason==="typed"?lineFor("first ${2+3} later ${1/zero}"):lineFor("first ${2+3}","Bad");
    const lines=["nui 1",...(reason==="typed"?["const zero:number=0"]:reason==="anchor"?["point Bad=coordinate(x:1/0,y:0)"]:[]),line];
    await evaluateWith(lines,async({doc,evaluate})=>{
      const baseline=await evaluate();expect(baseline.errors.length).toBeGreaterThan(0);expect(baseline.computedGeometry.some(g=>g.name==="T")).toBe(false);
      const target=queryDslTextRawNumericEvaluationResult(doc,{line:lines.length-1,character:line.indexOf("+")})!;expect(target).not.toBeNull();
      const {inspectionResult,...normal}=await evaluate(target.selector);expect(normal).toEqual(baseline);expect(inspectionResult?.status).toBe("unavailable");expect(readDslTextRawNumericInspectionRow(doc,target,inspectionResult)).toBeNull();
    });
  });
  it("refuses a conditional child remapped to an ordinary selector",async()=>{
    const line=lineFor("raw ${2+3}");const child=line.replace("text T=","text Child=");
    const lines=["nui 1",line,"const on:boolean=true","if(on){",child,"}"];
    await evaluateWith(lines,async({fixture,doc,evaluate})=>{
      const target=queryDslTextRawNumericEvaluationResult(doc,{line:1,character:line.indexOf("+")})!;
      expect(queryDslTextRawNumericEvaluationResult(doc,{line:4,character:child.indexOf("+")})).toBeNull();
      const element=fixture.elements.find(e=>e.name==="Child")!;const forged={...target.selector,elementId:element.id};
      expect(isCurrentTextRawNumericInspectionSelector(doc,forged)).toBe(false);
      const payload=await evaluate(forged);expect(payload.computedGeometry.some(g=>g.elementId===element.id)).toBe(true);expect(payload.inspectionResult?.status).toBe("unavailable");
    });
  });
});
