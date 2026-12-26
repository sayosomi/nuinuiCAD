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


it("#2923 signed tiny gaps/overlaps and disconnected extension intervals preserve native edge failure atomically",async()=>{
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown as string;
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  try{
    const evaluate=async(source:string)=>{
      const fixture=fixtureFromSource(source,true);
      expect(fixture.compiled?.diagnostics.filter(d=>d.severity==="error"),source).toEqual([]);
      return [evaluateElementsReferencePayload(fixture.elements,optionsFor(fixture)),
        await rust.evaluate(fixture.elements,optionsFor(fixture))].map(payload=>evaluationPayloadToResult(payload));
    };
    for(const [x,y] of [[0,0],[116.25155969772146,-20],[1e6,-1e6]]){
      for(const delta of [2e-10,5e-10,1e-9]){
        for(const [label,startY,startX,expectedError] of [
          ["parallel",y!+delta,x!,"交点"],
          ["overlap",y!,x!+10-delta,"重なって"],
          ["gap",y!,x!+10+delta,"重なって"],
          ["touch",y!,x!+10,undefined]
        ] as const){
          const endX=x!+20;
          const source=["nui 1",
            "line A=segment(start:("+x+","+y+"),end:("+(x!+10)+","+y+"))",
            "line B=segment(start:("+startX+","+startY+"),end:("+endX+","+startY+"))",
            "edge [A#end,B#start](index:0)"
          ].join("\n");
          const before=await evaluate(source.slice(0,source.lastIndexOf("\n")));
          for(const [engine,r] of (await evaluate(source)).entries()){
            if(expectedError){
              expect(r.errors,label).toHaveLength(1);
              expect(r.errors[0]?.message,label).toContain(expectedError);
              if(label==="parallel")expect(r.errors[0]?.message).not.toContain("重なって");
            }else expect(r.errors,label).toEqual([]);
            const a=[...r.computedGeometry.values()].find(row=>row.name==="A");
            const b=[...r.computedGeometry.values()].find(row=>row.name==="B");
            const baseA=[...before[engine]!.computedGeometry.values()].find(row=>row.name==="A");
            const baseB=[...before[engine]!.computedGeometry.values()].find(row=>row.name==="B");
            for(const [actual,base] of [[a,baseA],[b,baseB]]){
              expect(actual?.kind,label).toBe("line");expect(base?.kind,label).toBe("line");
              if(actual?.kind!=="line"||base?.kind!=="line")throw Error("missing line");
              expect([actual.start.x,actual.start.y,actual.end.x,actual.end.y,actual.length],label).toEqual([base.start.x,base.start.y,base.end.x,base.end.y,base.length]);
            }
          }
        }
      }
    }
    for(const gap of [5e-8,5e-6,2e-5]){
      const source=["nui 1","line A=segment(start:(0,0),end:(10,0))",
        "line SourceB=polyline(points:[(0,0),(-5,0),(-5,1),("+(-5-gap)+",1),("+(-5-gap)+",0),(-10,0),(-10,-1)],closed:false)",
        "line B=offset(sources:[SourceB],distance:0,side:@left)",
        "edge [A#start,B#start](index:0)"].join("\n");
      for(const r of await evaluate(source)){
        expect(r.errors,source).toHaveLength(1);
        expect(r.errors[0]?.message).toContain("重なって");
      }
    }
  }finally{await rust.dispose();}
},60000);

it("#2923 native edge uses distance order, not finite-contact priority",async()=>{
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown as string;
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  try{
    for(const [x,y] of [[0,0],[116.25155969772146,-20],[116.35155969772146,-19.9]]){
      const points=(values:number[][])=>values.map(([a,b])=>"("+(x!+a!)+","+(y!+b!)+")").join(",");
      for(const index of [0,1,2]){
        const source=["nui 1",
          "line PA=polyline(points:["+points([[0,0],[3,4],[6,4]])+"],closed:false)",
          "line PB=polyline(points:["+points([[0,0],[-3,-4],[-3,-8],[-8,-8],[-8,-6]])+"],closed:false)",
          "line A=offset(sources:[PA],distance:0,side:@left)",
          "line B=offset(sources:[PB],distance:0,side:@left)",
          "edge [A#start,B#start](index:"+index+")"
        ].join("\n");
        const fixture=fixtureFromSource(source,true);
        expect(fixture.compiled?.diagnostics.filter(d=>d.severity==="error"),source).toEqual([]);
        for(const payload of [evaluateElementsReferencePayload(fixture.elements,optionsFor(fixture)),
          await rust.evaluate(fixture.elements,optionsFor(fixture))]){
          const r=evaluationPayloadToResult(payload);
          if(index===2)expect(r.errors[0]?.message).toContain("2");
          else expect(r.errors,source).toEqual([]);
          for(const name of ["A","B"]){
            const line=[...r.computedGeometry.values()].find(row=>row.name===name);
            expect(line?.kind).toBe("offsetLine");
            if(line?.kind!=="offsetLine")throw Error("expected offset line");
            expect(line.start.x).toBeCloseTo(x!+(index===0?-6:0),7);
            expect(line.start.y).toBeCloseTo(y!+(index===0?-8:0),7);
          }
        }
      }
    }
  }finally{await rust.dispose();}
},60000);


it("#2923 an exactly shared represented endpoint survives near-parallel cancellation in both engines",async()=>{
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown as string;
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  try{
    for(const y of [0,-20,20,1000])for(const index of [0,1]){
      const source=["nui 1",
        "line A=segment(start:(-0.1,"+(y-0.3)+"),end:(0,"+y+"))",
        "line B=segment(start:(0,"+y+"),end:(0.020000000000000004,"+(y+0.06)+"))",
        "edge [A#end,B#start](index:"+index+")"
      ].join("\n");
      const fixture=fixtureFromSource(source,true);
      expect(fixture.compiled?.diagnostics.filter(d=>d.severity==="error"),source).toEqual([]);
      for(const payload of [evaluateElementsReferencePayload(fixture.elements,optionsFor(fixture)),await rust.evaluate(fixture.elements,optionsFor(fixture))]){
        const r=evaluationPayloadToResult(payload);
        if(index===0)expect(r.errors,source).toEqual([]);
        else expect(r.errors[0]?.message,source).toContain("交点数は 1 個");
        const a=[...r.computedGeometry.values()].find(g=>g.name==="A");
        const b=[...r.computedGeometry.values()].find(g=>g.name==="B");
        expect(a,source).toMatchObject({kind:"line",end:{x:0,y}});
        expect(b,source).toMatchObject({kind:"line",start:{x:0,y}});
      }
    }
  }finally{await rust.dispose();}
},60000);
