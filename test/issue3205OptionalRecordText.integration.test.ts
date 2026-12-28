import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { buildRecordImport } from "./issue1439Support";
import { fixtureFromSource, optionsFor, createRustStdioParityClient } from "./evaluationParitySupport";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";

type Scope = "directRoot" | "graphRootLocal" | "graphRootImported" | "directModule" | "graphModule" | "savedModule";
type Route = "hole" | "point" | "constHole" | "ordinaryHole";
const record = "record Pack(xs:number,other:number=5)";
const provider = ["nui 1","export "+record].join("\n");
const casesFor = (scope: Scope, route: Route, present: boolean) => {
  const imported = scope === "graphRootImported" || scope === "graphModule" || scope === "savedModule";
  const module = scope.endsWith("Module");
  const type = imported ? "lib::Pack" : "Pack";
  const value = route==="ordinaryHole" || present ? `${type}(xs:${module?"N":"7"})` : "none";
  const expression = route==="ordinaryHole" ? "V.xs" : "V?.xs ?? 0";
  const body=[`const V:${type}${route==="ordinaryHole"?"":"?"}=${value}`,
    ...(route==="constHole"?[`const Read:number=${expression}`]:[]),
    route==="point"?`point Marker=coordinate(x:${expression},y:${module?"N":"0"})`:
      'text Marker=label(text:"${'+(route==="constHole"?"Read":expression)+'}",anchor:none,size:3)'];
  const head = ["nui 1",...(imported?['import "./lib.nui" as lib']:[record])];
  const moduleSource=[...head,"export module M(N:number){",...body,"}"].join("\n");
  if(scope==="savedModule")return {source:["nui 1",'import "./consumer.nui" as consumer',"instance One=consumer::M(N:7)","instance Two=consumer::M(N:23)"].join("\n"),saved:{"consumer.nui":moduleSource,"lib.nui":provider}};
  return {source:[...head,...(module?["module M(N:number){",...body,"}","instance One=M(N:7)","instance Two=M(N:23)"]:body)].join("\n"),saved:imported?{"lib.nui":provider}:{}};
};

describe("#3205 exact direct optional Record field text observation",()=>{
  let rust:ReturnType<typeof createRustStdioParityClient>;
  beforeAll(()=>{
    const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
    if(typeof binary!=="string")throw Error("missing native stdio");
    rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  });
  afterAll(()=>rust?.dispose());
  for(const scope of ["directRoot","graphRootLocal","graphRootImported","directModule","graphModule","savedModule"] as const)
    for(const route of ["hole","point","constHole","ordinaryHole"] as const)
      for(const present of route==="ordinaryHole"?[true]:[true,false])it(`${scope} ${route} present=${present}`,async()=>{
        const {source,saved}=casesFor(scope,route,present);
        const compile=scope.startsWith("direct")?fixtureFromSource(source,true,true):null;
        const graph=compile?null:await buildRecordImport(source,saved,undefined,true);
        if(graph)expect(graph.errors).toEqual([]);
        const doc=compile?.compiled?.doc??graph!.compiled;
        if(!isLastGoodDslDocument(doc))throw Error(JSON.stringify(doc.diagnostics));
        const options=compile?optionsFor(compile):buildEvaluationOptions({compiledDocument:doc,evaluationLimitIndex:doc.document.evaluationLimitIndex});
        const elements=doc.document.elements;
        const outputs=[evaluateElementsReferencePayload(elements,options),await rust.evaluate(elements,options)];
        const expected=scope.endsWith("Module")?(present?[7,23]:[0,0]):[present?7:0];
        for(const [i,payload] of outputs.entries()){
          const engine=i===0?"TS":"Rust";
          expect.soft(payload.errors,engine).toEqual([]);
          expect.soft(payload.geometryValueErrors??[],engine).toEqual([]);
          if(route==="point"){
            const pts=payload.computedGeometry.filter(g=>g.kind==="point");
            expect.soft(pts.map(g=>[g.x,g.y]),engine).toEqual(expected.map((x,i)=>[x,expected.length===2?[7,23][i]:0]));
          }else expect.soft(payload.computedGeometry.flatMap(g=>g.kind==="text"?[g.text]:[]),engine).toEqual(expected.map(String));
        }
      });
  const checkGraph = async (source:string,saved:Record<string,string>) => {
    const {compiled,errors}=await buildRecordImport(source,saved,undefined,true);
    expect(errors).toEqual([]);
    if(!isLastGoodDslDocument(compiled))throw Error(JSON.stringify(compiled.diagnostics));
    const elements=compiled.document.elements,options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex});
    return [evaluateElementsReferencePayload(elements,options),await rust.evaluate(elements,options)];
  };
  for(const scope of ["local","saved"] as const)for(const origin of ["parameter","conditional","alias","selectedPoison","unselectedPoison"] as const)
    for(const route of ["hole","point"] as const)it(`separate instance frame ${scope} ${origin} ${route}`,async()=>{
      const parameters=origin==="parameter"?"V:Pack?":"N:number";
      const receiver=origin==="alias"?"W":"V";
      const declaration=origin==="parameter"?[]:origin==="conditional"?["const V:Pack?=if(N>0){Pack(xs:N)}else{none}"]:
        [`const V:Pack?=Pack(xs:${origin==="selectedPoison"?"1/N":"N"})`,...(origin==="alias"?["const W:Pack?=V"]:[])];
      const expression=`${receiver}?.xs ?? ${origin==="unselectedPoison"?"(1/0)":"0"}`;
      const label='text Marker=label(text:"${'+expression+'}",anchor:none,size:3)';
      const consumer=[...declaration,route==="hole"?label:`point Marker=coordinate(x:${expression},y:0)`];
      const module=["nui 1","export "+record,`export module Reader(${parameters}){`,...consumer,"}"];
      const type=scope==="saved"?"lib::Pack":"Pack",name=scope==="saved"?"lib::Reader":"Reader";
      const calls=origin==="parameter"?[
        `const Left:${type}?=${type}(xs:7)`,`const Middle:${type}?=none`,`const Right:${type}?=${type}(xs:23)`,
        `instance A=${name}(V:Left)`,`instance B=${name}(V:Middle)`,`instance C=${name}(V:Right)`]:
        (origin==="selectedPoison"?[0,1]:origin==="conditional"?[7,0,23]:[7,23]).map((value,index)=>`instance ${["A","B","C"][index]}=${name}(N:${value})`);
      const source=[...(scope==="saved"?["nui 1",'import "./lib.nui" as lib']:module),...calls].join("\n");
      const outputs=await checkGraph(source,scope==="saved"?{"lib.nui":module.join("\n")}:{});
      const expected=origin==="selectedPoison"?[1]:origin==="parameter"||origin==="conditional"?[7,0,23]:[7,23];
      for(const payload of outputs){
        expect(payload.errors).toHaveLength(origin==="selectedPoison"?1:0);
        if(origin==="selectedPoison")expect(payload.errors[0]?.elementName).toBe("Marker");
        if(origin==="selectedPoison"&&route==="hole")expect(payload.errors[0]?.message).toContain("evaluation-divide-by-zero");
        expect(payload.geometryValueErrors??[]).toEqual([]);
        expect(payload.computedGeometry.flatMap(g=>g.kind==="text"?[g.text]:g.kind==="point"?[g.x]:[])).toEqual(route==="hole"?expected.map(String):expected);
      }
    });

  it.each([true,false])("distinct fields and distinct holes of the same saved nominal Record (present=%s)",async present=>{
    const source=["nui 1",'import "./lib.nui" as lib',
      `const V:lib::Pack?=${present?"lib::Pack(xs:7)":"none"}`,
      'text Marker=label(text:"${V?.xs ?? 0}/${V?.other ?? 0}/${(V?.xs ?? 0)+(V?.other ?? 0)}",anchor:none,size:3)'].join("\n");
    for(const payload of await checkGraph(source,{"lib.nui":provider})){
      expect(payload.errors).toEqual([]);
      expect(payload.computedGeometry.flatMap(g=>g.kind==="text"?[g.text]:[])).toEqual([present?"7/5/12":"0/0/0"]);
    }
  });

  for(const scope of ["root","module","saved"] as const)for(const invalid of ["unknown field","unsafe optional","wrong nominal"] as const)it(`rejects ${invalid} in ${scope} text hole`,async()=>{
    const declarations=["nui 1","export "+record,"export record Other(xs:number,other:number=5)"];
    const value=invalid==="wrong nominal"?"Other(xs:7)":scope==="root"&&invalid==="unsafe optional"?"none":"Pack(xs:7)";
    const expression=invalid==="unknown field"?"V?.missing ?? 0":invalid==="unsafe optional"?"V.xs":"V?.xs ?? 0";
    const body=[`const V:Pack?=${value}`,'text Marker=label(text:"${'+expression+'}",anchor:none,size:3)'];
    const module=[...declarations,"export module Reader(){",...body,"}"];
    const source=(scope==="root"?[...declarations,...body]:scope==="module"?[...module,"instance A=Reader()"]:["nui 1",'import "./lib.nui" as lib',"instance A=lib::Reader()"]).join("\n");
    const {compiled,errors}=await buildRecordImport(source,scope==="saved"?{"lib.nui":module.join("\n")}:{},undefined,true);
    expect(errors.length).toBeGreaterThan(0);
    expect(isLastGoodDslDocument(compiled)).toBe(false);
  });

  it("#3344 rejects ordinary reads even for a known-present optional Record",async()=>{
    const source=["nui 1",record,"const V:Pack?=Pack(xs:7)",
      'text Marker=label(text:"${V.xs}",anchor:none,size:3)',"point Witness=coordinate(x:V.xs,y:0)"].join("\n");
    const {compiled,errors}=await buildRecordImport(source,{},undefined,true);
    expect(errors.map(error=>error.code)).toEqual(expect.arrayContaining(["text-template-hole-invalid","numeric-binding-unresolved"]));
    expect(isLastGoodDslDocument(compiled)).toBe(false);
    expect(compiled.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({code:"text-template-hole-invalid"}),
      expect.objectContaining({code:"numeric-binding-unresolved"})
    ]));
  });

});
