import {afterAll,beforeAll,describe,expect,inject,it} from "vitest";
import {createRustStdioParityClient,fixtureFromSource,optionsFor} from "./evaluationParitySupport";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
import {prepareRustEvaluation} from "../src/geometry/rustEvaluationRunner";
import {buildRecordImport} from "./issue1439Support";
import {isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";

describe("#3190 saved Record geometry occurrence identity",()=>{
 let rust:ReturnType<typeof createRustStdioParityClient>;
 beforeAll(()=>{
   const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
   if(typeof binary!=="string")throw Error("missing native evaluator");
   rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
 });
 afterAll(()=>rust?.dispose());
 for(const family of ["point","line"] as const)for(const mode of ["inline","nested","named","alias"] as const)
 it(`${family} ${mode} two saved Module instances and distinct field owners`,async()=>{
   const point=family==="point";
   const construct=(dx:number,dy:number)=>point?`coordinate(x:N+${dx},y:${dy})`:`segment(start:(N+${dx},${dy}),end:(N+${dx+3},${dy+6}))`;
   // Use authored coordinate points for line constructor to keep the existing
   // supported immutable segment operand form independent of this regression.
   const geometry=(dx:number,dy:number,index:number)=>point?construct(dx,dy):`segment(start:P${index},end:Q${index})`;
   const members=mode==="nested"?["record Outer(inner:Pack)"]: [];
   const pre=point?[]:["const P1:point=coordinate(x:N,y:41)","const Q1:point=coordinate(x:N+3,y:47)",
     "const P2:point=coordinate(x:N+8,y:53)","const Q2:point=coordinate(x:N+11,y:59)"];
   const named=mode==="named"?[`const G1:${family}=${geometry(0,41,1)}`,`const G2:${family}=${geometry(8,53,2)}`]:[];
   const args=mode==="named"?"p:G1,q:G2":`p:${geometry(0,41,1)},q:${geometry(8,53,2)}`;
   const definition=["nui 1",`record Pack(p:${family},q:${family})`,...members,"export module M(N:number){",...pre,...named,
     mode==="nested"?`const A:Outer=Outer(inner:Pack(${args}))`:`const A:Pack=Pack(${args})`,
     ...(mode==="alias"?["const B:Pack=A"]:[]),
     `${family} R=from(source:${mode==="nested"?"A.inner":mode==="alias"?"B":"A"}.p)`,
     `${family} S=from(source:${mode==="nested"?"A.inner":mode==="alias"?"B":"A"}.q)`,"}"].join("\n");
   const root=["nui 1",'import "./provider.nui" as lib',"instance I=lib::M(N:23)","instance J=lib::M(N:31)"].join("\n");
   const {compiled,errors}=await buildRecordImport(root,{"provider.nui":definition},undefined,true);
   expect(errors).toEqual([]);
   if(!isLastGoodDslDocument(compiled))throw Error("missing graph");
   const elements=compiled.document.elements,opts=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex});
   const prepared=prepareRustEvaluation(elements,opts);
   const fieldIds=new Set(elements.filter(el=>el.name==="R"||el.name==="S").map(el=>el.id));
   for(const row of prepared.input.geometryInputTargets??[])if(fieldIds.has(row.elementId)){
     for(const param of row.parameters)if("kind" in param.target&&param.target.kind==="geometryValue"){
       const occurrence=param.target.occurrence;
       expect(prepared.input.geometryValueProgram?.some(entry=>JSON.stringify(entry.occurrence)===JSON.stringify(occurrence)),JSON.stringify(occurrence)).toBe(true);
     }
   }
   for(const payload of [evaluateElementsReferencePayload(elements,opts),await rust.evaluateInput(prepared.input)]){
     expect(payload.errors).toEqual([]);
     expect(payload.geometryValueErrors??[]).toEqual([]);
     const found=payload.computedGeometry.filter(row=>fieldIds.has(row.elementId));
     expect(found).toHaveLength(4);
     const coordinates=found.flatMap(g=>g.kind==="point"?[[g.name,g.x,g.y]]:g.kind==="line"?[[g.name,g.start.x,g.start.y,g.end.x,g.end.y]]:[]);
     expect(coordinates).toEqual([23,31].flatMap(n=>point?[["R",n,41],["S",n+8,53]]:[["R",n,41,n+3,47],["S",n+8,53,n+11,59]]));
   }
 });
 it("same names in distinct saved definitions retain separate producer documents",async()=>{
   const definition=(offset:number)=>["nui 1","record Q(p:point)","export module M(N:number){",
     `const A:Q=Q(p:coordinate(x:N+${offset},y:41))`,"point R=from(source:A.p)","}"].join("\n");
   const root=["nui 1",'import "./a.nui" as a','import "./b.nui" as b',
     "instance I=a::M(N:23)","instance J=b::M(N:23)"].join("\n");
   const {compiled,errors}=await buildRecordImport(root,{"a.nui":definition(0),"b.nui":definition(50)},undefined,true);
   expect(errors).toEqual([]);if(!isLastGoodDslDocument(compiled))throw Error("missing graph");
   const elements=compiled.document.elements,opts=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex});
   const prepared=prepareRustEvaluation(elements,opts);
   const occurrences=prepared.input.geometryValueProgram?.map(entry=>entry.occurrence.sourceStatementId)??[];
   expect(occurrences.some(id=>id.includes("/a.nui"))).toBe(true);expect(occurrences.some(id=>id.includes("/b.nui"))).toBe(true);
   for(const payload of [evaluateElementsReferencePayload(elements,opts),await rust.evaluateInput(prepared.input)]){
     expect(payload.errors).toEqual([]);expect(payload.geometryValueErrors??[]).toEqual([]);
     expect(payload.computedGeometry.flatMap(g=>g.kind==="point"&&g.name==="R"?[g.x]:[])).toEqual([23,73]);
   }
 });
 for(const scope of ["root","example","module"] as const)it(scope+" independent ordinary control",async()=>{
   const body=["const A:Pack=Pack(p:coordinate(x:23,y:41))","point R=from(source:A.p)","point Read=coordinate(x:A.p#x,y:A.p#y)"];
   const source=["nui 1","record Pack(p:point)",...(scope==="root"?body:[scope==="module"?"module M(){":"example {",...body,"}",...(scope==="module"?["instance I=M()","instance J=M()"]:[])])].join("\n");
   const f=fixtureFromSource(source,true,true),opts=optionsFor(f);
   expect(f.compiled?.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
   for(const payload of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
     expect(payload.errors).toEqual([]);expect(payload.geometryValueErrors??[]).toEqual([]);
     expect(payload.computedGeometry.flatMap(g=>g.kind==="point"&&["R","Read"].includes(g.name??"")?[[g.x,g.y]]:[]))
       .toEqual(Array.from({length:scope==="module"?4:2},()=>[23,41]));
   }
 });
 it("rejects an unknown field or wrong geometry type in a saved definition",async()=>{
   for(const body of ["point R=from(source:A.missing)","line R=from(source:A.p)"]){
     const invalid=await buildRecordImport('nui 1\nimport "./p.nui" as p\ninstance I=p::M()',{"p.nui":["nui 1","record Pack(p:point)","export module M(){","const A:Pack=Pack(p:coordinate(x:23,y:41))",body,"}"].join("\n")},undefined,true);
     expect(invalid.errors.length).toBeGreaterThan(0);
   }
 });
});

describe("#3208 nested Record aliases retain the producer-relative nominal field path", () => {
  let rust: ReturnType<typeof createRustStdioParityClient>;
  beforeAll(() => {
    const binary = inject("rustStdioParityBinaryPath");
    if (typeof binary !== "string" || !binary) throw Error("missing native evaluator");
    rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  });
  afterAll(() => rust?.dispose());

  const header = ["record Q(p:point,l:line)", "record P(q:Q,own:Q)", "record T(p:P)"];
  const fields = (n: string) => `Q(p:coordinate(x:${n},y:41),l:segment(start:(${n},0),end:(${n}+7,0)))`;
  const body = (mode: "nested" | "deep" | "inline" | "whole" | "named", offset = 0) => {
    const n = offset ? `N+${offset}` : "N";
    const rows = mode === "inline" || mode === "whole"
      ? mode === "inline"
        ? [`const B:P=P(q:${fields(n)},own:${fields(n+"+100")})`]
        : [`const A:P=P(q:${fields(n)},own:${fields(n+"+100")})`, "const B:P=A"]
      : [
        ...(mode === "named" ? [
          `const Pt:point=coordinate(x:${n},y:41)`,
          `const Ln:line=segment(start:(${n},0),end:(${n}+7,0))`,
          "const A:Q=Q(p:Pt,l:Ln)"
        ] : [`const A:Q=${fields(n)}`]),
        "const Alias:Q=A",
        `const B:P=P(q:Alias,own:${fields(n+"+100")})`
      ];
    const prefix = mode === "deep" ? "C.p" : "B";
    return [
      ...rows,
      ...(mode === "deep" ? ["const C:T=T(p:B)"] : []),
      `point R=from(source:${prefix}.q.p)`,
      `line L=from(source:${prefix}.q.l)`,
      `point Read=coordinate(x:${prefix}.q.p#x,y:${prefix}.q.l#length)`,
      `point S=from(source:${prefix}.own.p)`,
      `point Own=coordinate(x:${prefix}.own.p#x,y:${prefix}.own.l#length)`
    ];
  };
  const verify = async (
    elements: ReturnType<typeof fixtureFromSource>["elements"],
    options: ReturnType<typeof optionsFor>,
    values: readonly number[]
  ) => {
    const prepared = prepareRustEvaluation(elements, options);
    const readers = new Set(elements.filter(element => ["R", "L", "S"].includes(element.name ?? "")).map(element => element.id));
    const occurrences = (prepared.input.geometryInputTargets ?? [])
      .filter(row => readers.has(row.elementId))
      .flatMap(row => row.parameters.flatMap(({target}) =>
        "kind" in target && target.kind === "geometryValue" ? [target.occurrence] : []
      ));
    expect(occurrences).toHaveLength(values.length * 3);
    expect(new Set(occurrences.map(occurrence => JSON.stringify(occurrence))).size).toBe(occurrences.length);
    for (const occurrence of occurrences) {
      expect(prepared.input.geometryValueProgram?.filter(entry =>
        JSON.stringify(entry.occurrence) === JSON.stringify(occurrence))).toHaveLength(1);
    }
    const scalarReaders = new Set(elements.filter(element => ["Read", "Own"].includes(element.name ?? "")).map(element => element.id));
    const propertyOccurrences = (prepared.input.scalarExpressionPayload?.numericBindings ?? prepared.input.numericBindings ?? [])
      .filter(row => scalarReaders.has(row.elementId))
      .flatMap(row => row.typedExpression?.kind === "geometryProperty" && row.typedExpression.geometryValueOccurrence
        ? [row.typedExpression.geometryValueOccurrence] : []);
    expect(propertyOccurrences).toHaveLength(4 * values.length);
    const propertyIds = new Set(propertyOccurrences.map(occurrence => JSON.stringify(occurrence)));
    expect(propertyIds.size).toBe(propertyOccurrences.length);
    for (const occurrence of occurrences) expect(propertyIds.has(JSON.stringify(occurrence))).toBe(true);
    for (const occurrence of propertyOccurrences) {
      expect(prepared.input.geometryValueProgram?.filter(entry =>
        JSON.stringify(entry.occurrence) === JSON.stringify(occurrence))).toHaveLength(1);
    }
    for (const payload of [evaluateElementsReferencePayload(elements, options), await rust.evaluateInput(prepared.input)]) {
      expect(payload.errors).toEqual([]);
      expect(payload.geometryValueErrors ?? []).toEqual([]);
      const actual = payload.computedGeometry.flatMap(row => {
        if (row.kind === "point" && ["R", "Read", "S", "Own"].includes(row.name ?? "")) return [[row.name, row.x, row.y]];
        return row.kind === "line" && row.name === "L" ? [[row.name, row.start.x, row.start.y, row.end.x, row.end.y]] : [];
      });
      // Dependency order may place independent geometry before scalar-driven
      // probes. Their authored source identities and numeric results matter.
      const byNameAndValue = (a: (string | number | undefined)[], b: (string | number | undefined)[]) =>
        String(a[0]).localeCompare(String(b[0])) || Number(a[1]) - Number(b[1]);
      expect(actual.sort(byNameAndValue)).toEqual(values.flatMap(n => [
        ["R", n, 41], ["L", n, 0, n+7, 0], ["Read", n, 7], ["S", n+100, 41], ["Own", n+100, 7]
      ]).sort(byNameAndValue));
    }
  };
  for (const scope of ["root", "example", "module", "saved"] as const) {
    for (const mode of ["nested", "deep", "inline", "whole", "named"] as const) {
      it(`${scope}: ${mode} keeps alias and inline sibling geometry owners distinct`, async () => {
        const local = body(mode);
        if (scope === "saved") {
          const definition = (offset: number) => ["nui 1", ...header, "export module M(N:number){", ...body(mode, offset), "}"].join("\n");
          const {compiled, errors} = await buildRecordImport([
            "nui 1", 'import "./a.nui" as a', 'import "./b.nui" as b',
            "instance First=a::M(N:23)", "instance Second=b::M(N:67)"
          ].join("\n"), {"a.nui": definition(0), "b.nui": definition(10)}, undefined, true);
          expect(errors).toEqual([]);
          if (!isLastGoodDslDocument(compiled)) throw Error("missing saved graph");
          await verify(compiled.document.elements, buildEvaluationOptions({compiledDocument: compiled}), [23,77]);
        } else {
          const rows = scope === "root" ? ["const N:number=23", ...local]
            : scope === "example" ? ["example {", "const N:number=23", ...local, "}"]
            : ["module M(N:number){", ...local, "}", "instance First=M(N:23)", "instance Second=M(N:67)"];
          const fixture = fixtureFromSource(["nui 1", ...header, ...rows].join("\n"), true, true);
          expect(fixture.compiled?.diagnostics.filter(d => d.severity === "error")).toEqual([]);
          await verify(fixture.elements, optionsFor(fixture), scope === "module" ? [23,67] : [23]);
        }
      });
    }
  }
  it.each([
    ["point R=from(source:B.q.missing)", "module-record-value-in-geometry"],
    ["point R=from(source:B.q.l)", "module-geometry-type-mismatch"]
  ])("rejects invalid nested alias operand: %s", (operand, code) => {
    expect(() => fixtureFromSource(["nui 1", ...header, "const N:number=23", ...body("nested").slice(0,3), operand].join("\n"), true, true)).toThrow(code);
  });
});
