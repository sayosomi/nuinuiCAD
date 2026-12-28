import {afterAll,beforeAll,describe,expect,inject,it} from "vitest";
import {fixtureFromSource,optionsFor,createRustStdioParityClient} from "./evaluationParitySupport";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
import {buildRecordImport} from "./issue1439Support";
import {isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";

describe("#3187 selected nominal Record geometry operand",()=>{
  let rust:ReturnType<typeof createRustStdioParityClient>;
  beforeAll(()=>{const binary=inject("rustStdioParityBinaryPath" as never) as unknown;if(typeof binary!=="string")throw Error("Missing native binary");rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});});
  afterAll(()=>rust?.dispose());
  for(const scope of ["root","example","module"] as const)
  for(const select of ["0","I + 1"] as const)
  for(const alias of [false,true])it(`${scope} ${select} alias=${alias}`,async()=>{
    const body=["const A:point=coordinate(x:23,y:41)","const B:point=coordinate(x:31,y:47)","const C:Q[]=[Q(p:A),Q(p:B)]","const I:number=0",...(alias?[`const Selected:Q=C[${select}]`]:[]),`point R=from(source:${alias?"Selected":`C[${select}]`}.p)`];
    const source=["nui 1","record Q(p:point)",...(scope==="root"?body:[scope==="example"?"example {":"module Pattern(){",...body,"}",...(scope==="module"?["instance One=Pattern()"]:[])])].join("\n");
    const fixture=fixtureFromSource(source,true,true),opts=optionsFor(fixture);
    for(const value of [evaluateElementsReferencePayload(fixture.elements,opts),await rust.evaluate(fixture.elements,opts)]){
      expect(value.errors).toEqual([]);
      const point=value.computedGeometry.find(row=>row.name==="R");
      expect(point).toMatchObject(select==="0"?{kind:"point",x:23,y:41}:{kind:"point",x:31,y:47});
    }
  });
 for(const scope of ["root","example","module"] as const)
 for(const select of ["0","I + 1"] as const)
 for(const alias of [false,true])it(`${scope} point scalar and derived line ${select} alias=${alias}`,async()=>{
    const body=["const A:point=coordinate(x:23,y:41)","const B:point=coordinate(x:31,y:47)","const L:line=segment(start:A,end:B)","const M:line=segment(start:B,end:A)","const C:Q[]=[Q(p:A,l:L),Q(p:B,l:M)]","const I:number=0",...(alias?[`const Selected:Q=C[${select}]`]:[])];
    const owner=alias?"Selected":`C[${select}]`;
    body.push(`point R=coordinate(x:${owner}.p#x,y:${owner}.p#y)`,`point E=from(source:${owner}.l#start)`,`point S=coordinate(x:${owner}.l#start#x,y:${owner}.l#start#y)`);
    const source=["nui 1","record Q(p:point,l:line)",...(scope==="root"?body:[scope==="example"?"example {":"module Pattern(){",...body,"}",...(scope==="module"?["instance One=Pattern()"]:[])])].join("\n");
    const fixture=fixtureFromSource(source,true,true),opts=optionsFor(fixture);
    const ts=evaluateElementsReferencePayload(fixture.elements,opts), native=await rust.evaluate(fixture.elements,opts);
    for(const value of [ts,native]){
      expect(value.errors).toEqual([]);
      for(const name of ["R","E","S"])expect(value.computedGeometry.find(row=>row.name===name),name).toMatchObject(select==="0"?{kind:"point",x:23,y:41}:{kind:"point",x:31,y:47});
    }
 });

 for(const scope of ["root","example","module"] as const)for(const index of ["0","I"] as const)it(`${scope} selected geometry field measurement ${index}`,async()=>{
   const body=["const A:point=coordinate(x:23,y:41)","const B:point=coordinate(x:31,y:47)","const L:line=segment(start:A,end:B)","const M:line=segment(start:B,end:A)","const C:Q[]=[Q(p:A,l:L),Q(p:B,l:M)]","const I:number=0",
      `const D:number=distance(C[${index}].p,C[${index}+1].p)`,
      `const E:number=distance(C[${index}].l#start,C[${index}+1].l#start)`,
      `const P:number=pathDistance(path:C[${index}].l,point1:C[${index}].l#start,point2:C[${index}].l#end)`,
      `const Raw:number=C[${index}].l#length`,
      `const Angle:number=lineAngle(C[${index}].l#start,C[${index}+1].l#end)`,
      `const V:Q=C[${index}]`,`const W:Q=C[${index}+1]`, "const AliasAngle:number=lineAngle(V.l#start,W.l#end)",
      "point R=coordinate(x:D,y:E)","point T=coordinate(x:P,y:Raw)","point AngleResult=coordinate(x:Angle,y:AliasAngle)","point Control=coordinate(x:lineAngle(L#start,M#end),y:lineAngle(L#start,M#end))"];
   const raw=["nui 1","record Q(p:point,l:line)",...(scope==="root"?body:[scope==="module"?"module Scan(){":"example {",...body,"}",...(scope==="module"?["instance A=Scan()"]:[])])].join("\n");
   const f=fixtureFromSource(raw,true,true),opts=optionsFor(f);
   for(const value of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
     expect(value.errors).toEqual([]);expect(value.computedGeometry.find(row=>row.name==="R")).toMatchObject({x:10,y:10});expect(value.computedGeometry.find(row=>row.name==="T")).toMatchObject({x:10,y:10});
     const control=value.computedGeometry.find(row=>row.name==="Control");expect(control?.kind).toBe("point");
     if(control?.kind==="point")expect(value.computedGeometry.find(row=>row.name==="AngleResult")).toMatchObject({x:control.x,y:control.y});
   }
 });
 it("saved conditional selected geometry measurements in two actual instances",async()=>{
   const lib=["nui 1","record Q(p:point,l:line)","export module Scan(flag:boolean,N:number){","const A:point=coordinate(x:N,y:0)","const B:point=coordinate(x:N+10,y:0)","const L:line=segment(start:A,end:B)","const M:line=segment(start:B,end:A)","const F:Q[]=[Q(p:A,l:L)]","const G:Q[]=[Q(p:B,l:M)]","const C:Q[]=if(flag){F}else{G}","const I:number=0","const D:number=distance(A,C[I].p)","const E:number=distance(A,C[I].l#start)","const Alias:Q=C[I]","const K:number=distance(A,Alias.l#start)","point R=coordinate(x:D,y:E)","point S=coordinate(x:K,y:0)","const Angle:number=lineAngle(C[I].l#start,Alias.l#end)","const Control:number=if(flag){lineAngle(L#start,L#end)}else{lineAngle(M#start,M#end)}","point U=coordinate(x:Angle,y:Control)","export {R,S,U}","}"].join("\n");
   const source=["nui 1",'import "./lib.nui" as lib',"instance A=lib::Scan(flag:true,N:23)","instance B=lib::Scan(flag:false,N:67)"].join("\n");
   const graph=await buildRecordImport(source,{"lib.nui":lib},undefined,true);expect(graph.errors).toEqual([]);
   const c=graph.compiled;if(!isLastGoodDslDocument(c))throw Error("Missing saved graph");
   const opts=buildEvaluationOptions({compiledDocument:c,evaluationLimitIndex:c.document.evaluationLimitIndex});
   for(const value of [evaluateElementsReferencePayload(c.document.elements,opts),await rust.evaluate(c.document.elements,opts)]){
     expect(value.errors).toEqual([]);expect(value.computedGeometry.filter(row=>row.name==="R").map(row=>row.kind==="point"?[row.x,row.y]:null)).toEqual([[0,0],[10,10]]);
     expect(value.computedGeometry.filter(row=>row.name==="S").map(row=>row.kind==="point"?row.x:null)).toEqual([0,10]);
     const points=value.computedGeometry.filter(row=>row.name==="U");expect(points).toHaveLength(2);
     for(const point of points){expect(point.kind).toBe("point");if(point.kind==="point")expect(point.x).toBe(point.y);}
   }
 });
 it("ordinary immutable collection uses the same conditional controller frontier",async()=>{
   const f=fixtureFromSource(["nui 1","const A:point=coordinate(x:23,y:41)","const B:point=coordinate(x:31,y:47)","const L:point[]=[A]","const M:point[]=[B]","const Flag:boolean=true","const Choice:point[]=if(Flag){M}else{L}","point R=from(source:Choice[0])"].join("\n"),true,true),opts=optionsFor(f);
   for(const payload of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
    expect(payload.errors).toEqual([]);expect(payload.computedGeometry.find(g=>g.name==="R")).toMatchObject({x:31,y:47});
   }
 });
 const conditionalBody=(condition:string,alias:boolean)=>[
    "const A:point=coordinate(x:23,y:41)","const B:point=coordinate(x:31,y:47)",
    "const L:Q[]=[Q(p:A)]","const M:Q[]=[Q(p:B)]",`const Choice:Q[]=if(${condition}){L}else{M}`,
    "const I:number=0",...(alias?["const Selected:Q=Choice[I]"]:[]),
    `point R=from(source:${alias?"Selected":"Choice[I]"}.p)`,
    `point S=coordinate(x:${alias?"Selected":"Choice[I]"}.p#x,y:${alias?"Selected":"Choice[I]"}.p#y)`
 ];
 for(const scope of ["root","example","module","saved"] as const)for(const alias of [false,true])it(`${scope} conditional record geometry alias=${alias}`,async()=>{
   for(const present of [true,false]){
     let fixture:ReturnType<typeof fixtureFromSource>|undefined;
     let compiled, elements, opts;
     if(scope==="saved"){
       const lib=["nui 1","record Q(p:point)","export module Pattern(flag:boolean){",...conditionalBody("flag",alias),"export {R,S}","}"].join("\n");
       const root=["nui 1",'import "./lib.nui" as lib',`instance One=lib::Pattern(flag:${present})`].join("\n");
       const graph=await buildRecordImport(root,{"lib.nui":lib},undefined,true);expect(graph.errors).toEqual([]);
       compiled=graph.compiled;if(!isLastGoodDslDocument(compiled))throw Error("Missing saved graph");
       elements=compiled.document.elements;opts=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex});
     }else{
       const body=conditionalBody(String(present),alias);
       const source=["nui 1","record Q(p:point)",...(scope==="root"?body:[scope==="example"?"example {":"module Pattern(){",...body,"}",...(scope==="module"?["instance One=Pattern()"]:[])])].join("\n");
       fixture=fixtureFromSource(source,true,true);elements=fixture.elements;opts=optionsFor(fixture);
     }
     const ts=evaluateElementsReferencePayload(elements,opts), native=await rust.evaluate(elements,opts);

     for(const v of [ts,native]){
       expect(v.errors).toEqual([]);for(const name of ["R","S"])expect(v.computedGeometry.find(row=>row.name===name)).toMatchObject(present?{x:23,y:41}:{x:31,y:47});
     }
   }
 });

 for(const index of ["4","-1","0.5","I + 4"] as const)it(`rejects invalid geometry Record index ${index}`,async()=>{
   const source=["nui 1","record Q(p:point)","const A:point=coordinate(x:23,y:41)","const C:Q[]=[Q(p:A)]","const I:number=0",`point R=from(source:C[${index}].p)`].join("\n");
   let fixture;
   try{fixture=fixtureFromSource(source,true,true);}catch(error){expect(String(error)).toContain("failed to compile");return;}
   const opts=optionsFor(fixture);
   for(const v of [evaluateElementsReferencePayload(fixture.elements,opts),await rust.evaluate(fixture.elements,opts)]){
     expect(v.errors.length).toBeGreaterThan(0);expect(v.computedGeometry.some(row=>row.name==="R")).toBe(false);
   }
 });
 for(const operand of ["C[0].missing","C[0].n","C[0].p#start","C[0].optional"] as const)it(`rejects invalid geometry member ${operand}`,()=>{
   const source=["nui 1","record Q(p:point,n:number,optional:point?)","const A:point=coordinate(x:23,y:41)","const C:Q[]=[Q(p:A,n:2,optional:none)]",`point R=from(source:${operand})`].join("\n");
   expect(()=>fixtureFromSource(source,true,true)).toThrow();
 });
 it("typed geometry const selected field and path endpoint",async()=>{
   const source=["nui 1","record Q(p:point,l:line)","const A:point=coordinate(x:23,y:41)","const B:point=coordinate(x:31,y:47)","const L:line=segment(start:A,end:B)","const C:Q[]=[Q(p:A,l:L),Q(p:B,l:L)]","const I:number=1","const P:point=C[I].p","const Line:line=C[I].l","point R=from(source:P)","point E=onLine(from:Line#end,distance:0)"].join("\n");
   const f=fixtureFromSource(source,true,true),opts=optionsFor(f);
   for(const v of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
     expect(v.errors).toEqual([]);expect(v.computedGeometry.find(row=>row.name==="R")).toMatchObject({x:31,y:47});expect(v.computedGeometry.find(row=>row.name==="E")).toMatchObject({x:31,y:47});
   }
 });
 for(const alias of [false,true])it(`saved simultaneous asymmetric selected occurrences alias=${alias}`,async()=>{
   const lib=["nui 1","record Q(p:point)","export module Pattern(flag:boolean){",...conditionalBody("flag",alias),"export {R,S}","}"].join("\n");
   const root=["nui 1",'import "./lib.nui" as lib',"instance One=lib::Pattern(flag:true)","instance Two=lib::Pattern(flag:false)"].join("\n");
   const graph=await buildRecordImport(root,{"lib.nui":lib},undefined,true);expect(graph.errors).toEqual([]);
   const compiled=graph.compiled;if(!isLastGoodDslDocument(compiled))throw Error("Missing saved graph");
   const elements=compiled.document.elements,opts=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex});
   for(const v of [evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)]){
     expect(v.errors).toEqual([]);for(const name of ["R","S"])expect(v.computedGeometry.filter(row=>row.name===name).map(row=>row.kind==="point"?[row.x,row.y]:null)).toEqual([[23,41],[31,47]]);
   }
 });

 for(const scope of ["root","module","saved"] as const)it(`${scope} conditional geometry-only consumer without any scalar property read`,async()=>{
   const body=conditionalBody(scope==="root"?"true":"flag",true).filter(line=>!line.startsWith("point S="));
   let elements,opts;
   if(scope==="saved"){
     const lib=["nui 1","record Q(p:point)","export module Pattern(flag:boolean){",...body,"export {R}","}"].join("\n");
     const root=["nui 1",'import "./lib.nui" as lib',"instance One=lib::Pattern(flag:true)","instance Two=lib::Pattern(flag:false)"].join("\n");
     const graph=await buildRecordImport(root,{"lib.nui":lib},undefined,true);expect(graph.errors).toEqual([]);
     const compiled=graph.compiled;if(!isLastGoodDslDocument(compiled))throw Error("Missing saved graph");
     elements=compiled.document.elements;opts=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex});
   }else{
     const source=["nui 1","record Q(p:point)",...(scope==="root"?body:["module Pattern(flag:boolean){",...body,"}","instance One=Pattern(flag:true)","instance Two=Pattern(flag:false)"])].join("\n");
     const f=fixtureFromSource(source,true,true);elements=f.elements;opts=optionsFor(f);
   }
   for(const v of [evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)]){
     expect(v.errors).toEqual([]);expect(v.computedGeometry.filter(row=>row.name==="R").map(row=>row.kind==="point"?[row.x,row.y]:null)).toEqual(scope==="root"?[[23,41]]:[[23,41],[31,47]]);
   }
 });

});

describe("#3187 nominal loop field remains an ordinary member",()=>{
  let rust:ReturnType<typeof createRustStdioParityClient>;
  beforeAll(()=>{const binary=inject("rustStdioParityBinaryPath" as never) as unknown;if(typeof binary!=="string")throw Error("Missing native binary");rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});});
  afterAll(()=>rust?.dispose());
  for(const scope of ["root","example","module"] as const)it(scope,async()=>{
    const body=["const P:point=coordinate(x:3,y:4)","const V:Inner=Inner(item:P)","const C:Outer[]=[Outer(loop:V)]",
      "point Origin=coordinate(x:0,y:0)","const D:number=distance(C[0].loop.item,Origin)","point R=coordinate(x:D,y:0)",
      "point Direct=coordinate(x:distance(C[0].loop.item,Origin),y:1)",
      "if (distance(C[0].loop.item,Origin)==5){","point Gated=coordinate(x:5,y:2)","}",
      ...(scope==="module"?['text Label=label(text:"${distance(C[0].loop.item,Origin)}",anchor:none,size:3)']:[])];
    const source=["nui 1","record Inner(item:point)","record Outer(loop:Inner)",
      ...(scope==="root"?body:[scope==="example"?"example {":"module Pattern(){",...body,"}",...(scope==="module"?["instance One=Pattern()"]:[])])].join("\n");
    const fixture=fixtureFromSource(source,true,true),opts=optionsFor(fixture);
    for(const payload of [evaluateElementsReferencePayload(fixture.elements,opts),await rust.evaluate(fixture.elements,opts)]){
      expect(payload.errors).toEqual([]);
      expect(payload.computedGeometry).toContainEqual(expect.objectContaining({kind:"point",name:"R",x:5,y:0}));
      expect(payload.computedGeometry).toContainEqual(expect.objectContaining({kind:"point",name:"Direct",x:5,y:1}));
      expect(payload.computedGeometry).toContainEqual(expect.objectContaining({kind:"point",name:"Gated",x:5,y:2}));
      if(scope==="module")expect(payload.computedGeometry).toContainEqual(expect.objectContaining({kind:"text",name:"Label",text:"5"}));
    }
  });
});
