import { expect, inject, it } from "vitest";
import { fixtureFromSource, optionsFor, createRustStdioParityClient } from "./evaluationParitySupport";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { evaluationPayloadToResult } from "../src/geometry/evaluationPayload";

it("#2923 exact and genuinely distinct shallow tangent directions remain distinguishable in TS and Rust",async()=>{
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown as string;
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  try{
    for(const [x,y] of [[0,0],[116.25155969772146,-20],[116.35155969772146,-19.9]]){
      for(const delta of [0,2e-9,5e-9,1e-8,5e-8]){
        const source=[
          "nui 1",
          "line A=segment(start:("+x+","+y+"),end:("+(x!+10)+","+y+"))",
          "line B=segment(start:("+x+","+y+"),end:("+(x!+10)+","+(y!+delta)+"))",
          "edge [A#start,B#start](index:0)",
          "line M=mirrorCopy(axis1:("+x+","+y+"),axis2:("+x+","+(y!+10)+"),baseLines:[A,B])"
        ].join("\n");
        const fixture=fixtureFromSource(source,true);
        expect(fixture.compiled?.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
        for(const payload of [evaluateElementsReferencePayload(fixture.elements,optionsFor(fixture)),
          await rust.evaluate(fixture.elements,optionsFor(fixture))]){
          const r=evaluationPayloadToResult(payload);
          if(delta===0){
            expect(r.errors.some(error=>error.message.includes("重なって"))).toBe(true);
            expect(r.mirrorCopyPreviews?.size??0).toBe(0);
            continue;
          }
          expect(r.errors,source).toEqual([]);
          const a=[...r.computedGeometry.values()].find(row=>row.name==="A");
          const b=[...r.computedGeometry.values()].find(row=>row.name==="B");
          for(const shape of [a,b]){
            expect(shape?.kind).toBe("line");
            if(shape?.kind!=="line")throw Error("expected evaluated line");
            expect(shape.start.x).toBeCloseTo(x!,8);
            expect(shape.start.y).toBeCloseTo(y!,8);
          }
          const preview=[...(r.mirrorCopyPreviews?.values()??[])];
          expect(preview).toHaveLength(1);
          expect(preview[0]?.groups).toHaveLength(2);
        }
      }
    }
  }finally{await rust.dispose();}
},60000);
