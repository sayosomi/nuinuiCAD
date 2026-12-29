import {afterAll,beforeAll,describe,expect,inject,it} from "vitest";
import {fixtureFromSource,optionsFor,createRustStdioParityClient} from "./evaluationParitySupport";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
import {buildRecordImport} from "./issue1439Support";
import {isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";

describe("#3186 optional nested Record field selection",()=>{
 let rust:ReturnType<typeof createRustStdioParityClient>;
 beforeAll(()=>{const binary=inject("rustStdioParityBinaryPath" as never) as unknown;if(typeof binary!=="string")throw Error("Missing native binary");rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});},120000);
 afterAll(()=>rust?.dispose());
 for(const scope of ["root","example","module"] as const)for(const direct of [true,false])for(const computed of [false,true])it(`${scope} direct=${direct} dynamic=${computed}`,async()=>{
   const index0=computed?"I":"0",index1=computed?"I + 1":"1";
   const body=["const C:P[]=[P(q:Q(n:23)),P(q:none)]","const I:number=0",...(direct?[]:[`const First:P=C[${index0}]`,`const Second:P=C[${index1}]`]),`point R=coordinate(x:${direct?`C[${index0}]`:"First"}.q?.n ?? 0,y:${direct?`C[${index1}]`:"Second"}.q?.n ?? 41)`];
   const raw=["nui 1","record Q(n:number)","record P(q:Q?)",...(scope==="root"?body:[scope==="module"?"module Scan(){":"example {",...body,"}",...(scope==="module"?["instance A=Scan()"]:[])])].join("\n");
   const f=fixtureFromSource(raw,true,true),opts=optionsFor(f);
   for(const payload of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
    expect(payload.errors).toEqual([]);expect(payload.computedGeometry.find(g=>g.name==="R")).toMatchObject({x:23,y:41});
   }
 });
 for(const sourceForm of ["alias","conditional"] as const)for(const direct of [true,false])it(`${sourceForm} dynamic selected optional field direct=${direct}`,async()=>{
   const raw=["nui 1","record Q(n:number)","record P(q:Q?)","const B:P[]=[P(q:Q(n:23)),P(q:none)]","const C:P[]=[P(q:Q(n:67)),P(q:none)]",sourceForm==="alias"?"const Choice:P[]=B":"const Choice:P[]=if(false){C}else{B}","const I:number=0",...(direct?[]:["const First:P=Choice[I]","const Second:P=Choice[I+1]"]),`point R=coordinate(x:${direct?"Choice[I]":"First"}.q?.n ?? 0,y:${direct?"Choice[I+1]":"Second"}.q?.n ?? 41)`].join("\n");
   const f=fixtureFromSource(raw,true,true),opts=optionsFor(f);
   for(const payload of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
    expect(payload.errors).toEqual([]);expect(payload.computedGeometry.find(g=>g.name==="R")).toMatchObject({x:23,y:41});
   }
 });
 for(const access of ["C[0].q.n","C[0]?.q","C[0].q?.missing","C[0].n?.n","C[true].q?.n"] as const)it(`refuse invalid guarded record read ${access}`,()=>{
   const raw=["nui 1","record Q(n:number)","record P(q:Q?,n:number)","const C:P[]=[P(q:Q(n:23),n:3)]",`point R=coordinate(x:${access} ?? 41,y:0)`].join("\n");
   expect(()=>fixtureFromSource(raw,true,true)).toThrow();
 });
 for(const scope of ["root","example","module"] as const)for(const direct of [true,false])for(const binder of [true,false])it(`${scope} map direct=${direct} binder=${binder}`,async()=>{
   const body=[`const B:P[]=[P(q:${binder?"Q(n:23)":"none"}),P(q:none)]`,`const C:P[]=for p in B {P(q:${binder?"p.q":"Q(n:23)"})}`,"const I:number=0",...(direct?[]:["const First:P=C[I]","const Second:P=C[I+1]"]),`point R=coordinate(x:${direct?"C[I]":"First"}.q?.n ?? 0,y:${direct?"C[I+1]":"Second"}.q?.n ?? 41)`];
   const raw=["nui 1","record Q(n:number)","record P(q:Q?)",...(scope==="root"?body:[scope==="module"?"module Scan(){":"example {",...body,"}",...(scope==="module"?["instance A=Scan()"]:[])])].join("\n");
   const f=fixtureFromSource(raw,true,true),opts=optionsFor(f);
   for(const payload of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
    expect(payload.errors).toEqual([]);expect(payload.computedGeometry.find(g=>g.name==="R")).toMatchObject({x:23,y:binder?41:23});
   }
 });
 for(const direct of [true,false])for(const binder of [true,false])it(`saved mapped independent actuals direct=${direct} binder=${binder}`,async()=>{
   const types=["nui 1","export record Q(n:number)","export record P(q:Q?)"].join("\n");
   const lib=["nui 1",'import "./types.nui" as t',"export module Scan(N:number){",`const B:t::P[]=[t::P(q:${binder?"t::Q(n:N)":"none"}),t::P(q:none)]`,`const C:t::P[]=for p in B {t::P(q:${binder?"p.q":"t::Q(n:N)"})}`,"const I:number=0",...(direct?[]:["const First:t::P=C[I]","const Second:t::P=C[I+1]"]),`point R=coordinate(x:${direct?"C[I]":"First"}.q?.n ?? 0,y:${direct?"C[I+1]":"Second"}.q?.n ?? 41)`,"export {R}","}"].join("\n");
   const source=["nui 1",'import "./lib.nui" as lib',"instance A=lib::Scan(N:23)","instance B=lib::Scan(N:67)"].join("\n");
   const graph=await buildRecordImport(source,{"lib.nui":lib,"types.nui":types},undefined,true);expect(graph.errors).toEqual([]);
   const c=graph.compiled;if(!isLastGoodDslDocument(c))throw Error("Missing saved graph");
   const opts=buildEvaluationOptions({compiledDocument:c,evaluationLimitIndex:c.document.evaluationLimitIndex});
   for(const payload of [evaluateElementsReferencePayload(c.document.elements,opts),await rust.evaluate(c.document.elements,opts)]){
    expect(payload.errors).toEqual([]);expect(payload.computedGeometry.filter(g=>g.name==="R").map(g=>g.kind==="point"?[g.x,g.y]:null)).toEqual([[23,binder?41:23],[67,binder?41:67]]);
   }
 });
 for(const scope of ["root","example","module"] as const)for(const select of [true,false])it(`${scope} computed self optional selection=${select}`,async()=>{
   const body=select?["const C:P[]=[P(q:Q(n:23)),P(q:none)]","const First:P=C[0]","const Second:P=C[1]"]:
    ["const First:P=P(q:Q(n:23))","const Second:P=P(q:none)"];
   const raw=["nui 1","record Q(n:number)","record P(q:Q?){const value:number=self.q?.n ?? 41}",...(scope==="root"?[...body,"point R=coordinate(x:First.value,y:Second.value)"]:[scope==="module"?"module Scan(){":"example {",...body,"point R=coordinate(x:First.value,y:Second.value)","}",...(scope==="module"?["instance A=Scan()"]:[])])].join("\n");
   const f=fixtureFromSource(raw,true,true),opts=optionsFor(f);
   for(const payload of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
    expect(payload.errors).toEqual([]);expect(payload.computedGeometry.find(g=>g.name==="R")).toMatchObject({x:23,y:41});
   }
 });
 for(const mode of ["direct","fixed","dynamic","mapped"] as const)it(`saved computed self optional ${mode}`,async()=>{
   const types=["nui 1","export record Q(n:number)","export record P(q:Q?){const value:number=self.q?.n ?? 41}"].join("\n");
   const body=mode==="direct"?["const First:t::P=t::P(q:t::Q(n:N))","const Second:t::P=t::P(q:none)"]:
    ["const C:t::P[]=[t::P(q:t::Q(n:N)),t::P(q:none)]",...(mode==="mapped"?["const M:t::P[]=for p in C {p}"]:[]),"const I:number=0",
     `const First:t::P=${mode==="mapped"?"M":"C"}[${mode==="fixed"?"0":"I"}]`,`const Second:t::P=${mode==="mapped"?"M":"C"}[${mode==="fixed"?"1":"I+1"}]`];
   const lib=["nui 1",'import "./types.nui" as t',"export module Scan(N:number){",...body,"point R=coordinate(x:First.value,y:Second.value)","export {R}","}"].join("\n");
   const source=["nui 1",'import "./lib.nui" as lib',"instance A=lib::Scan(N:23)","instance B=lib::Scan(N:67)"].join("\n");
   const graph=await buildRecordImport(source,{"lib.nui":lib,"types.nui":types},undefined,true);expect(graph.errors).toEqual([]);
   const c=graph.compiled;if(!isLastGoodDslDocument(c))throw Error("Missing saved graph");
   const opts=buildEvaluationOptions({compiledDocument:c,evaluationLimitIndex:c.document.evaluationLimitIndex});
   for(const payload of [evaluateElementsReferencePayload(c.document.elements,opts),await rust.evaluate(c.document.elements,opts)]){
    expect(payload.errors).toEqual([]);expect(payload.computedGeometry.filter(g=>g.name==="R").map(g=>g.kind==="point"?[g.x,g.y]:null)).toEqual([[23,41],[67,41]]);
   }
 });
 for(const access of ["self.q.n","self.q?.missing","self.n?.n"] as const)it(`refuse invalid computed self read ${access}`,()=>{
   const raw=["nui 1","record Q(n:number)",`record P(q:Q?,n:number){const value:number=${access} ?? 41}`,"const First:P=P(q:Q(n:23),n:3)","point R=coordinate(x:First.value,y:0)"].join("\n");
   expect(()=>fixtureFromSource(raw,true,true)).toThrow();
 });
 for(const direct of [true,false])it(`saved independent actuals direct=${direct}`,async()=>{
   const types=["nui 1","export record Q(n:number)","export record P(q:Q?)"].join("\n");
   const lib=["nui 1",'import "./types.nui" as t',"export module Scan(N:number){","const C:t::P[]=[t::P(q:t::Q(n:N)),t::P(q:none)]",...(direct?[]:["const First:t::P=C[0]","const Second:t::P=C[1]"]),`point R=coordinate(x:${direct?"C[0]":"First"}.q?.n ?? 0,y:${direct?"C[1]":"Second"}.q?.n ?? 41)`,"export {R}","}"].join("\n");
   const source=["nui 1",'import "./lib.nui" as lib',"instance A=lib::Scan(N:23)","instance B=lib::Scan(N:67)"].join("\n");
   const graph=await buildRecordImport(source,{"lib.nui":lib,"types.nui":types},undefined,true);expect(graph.errors).toEqual([]);
   const c=graph.compiled;if(!isLastGoodDslDocument(c))throw Error("Missing saved graph");
   const opts=buildEvaluationOptions({compiledDocument:c,evaluationLimitIndex:c.document.evaluationLimitIndex});
   for(const payload of [evaluateElementsReferencePayload(c.document.elements,opts),await rust.evaluate(c.document.elements,opts)]){
    expect(payload.errors).toEqual([]);expect(payload.computedGeometry.filter(g=>g.name==="R").map(g=>g.kind==="point"?[g.x,g.y]:null)).toEqual([[23,41],[67,41]]);
   }
 });
});

describe("#3197 authored Record member chains preserve the nominal path and optional lift", () => {
  let rust: ReturnType<typeof createRustStdioParityClient>;
  beforeAll(() => {
    const binary = inject("rustStdioParityBinaryPath");
    if (typeof binary !== "string" || !binary) throw Error("missing native evaluator");
    rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  });
  afterAll(() => rust.dispose());

  const header = ["record Q(n:number)", "record Mid(q:Q?,plain:Q)", "record P(m:Mid,opt:Mid?)"];
  const declarations = [
    "const Present:Q?=Q(n:N)", "const Absent:Q?=none",
    "const A:P=P(m:Mid(q:Q(n:N),plain:Q(n:N+1)),opt:Mid(q:Q(n:N+2),plain:Q(n:N+3)))",
    "const B:P=P(m:Mid(q:none,plain:Q(n:N+1)),opt:none)",
    "const D:P=P(m:Mid(q:none,plain:Q(n:N+1)),opt:Mid(q:none,plain:Q(n:N+4)))",
    "const Alias:P=A", "const Empty:P=B",
    "const C:P[]=[A,B,D]", "const Copy:P[]=C", "const I:number=0", "const J:number=1"
  ];
  for (const scope of ["root", "example", "local", "saved"] as const) {
    for (const cell of [
      { label: "required prefix", present: "Alias.m.q?.n", absent: "Empty.m.q?.n", path: [0,0,0], dx: 0 },
      { label: "two guards", present: "A.opt?.q?.n", absent: "B.opt?.q?.n", path: [1,0,0], dx: 2 },
      { label: "indexed guards", present: "Copy[I].opt?.q?.n", absent: "Copy[J].opt?.q?.n", path: [1,0,0], dx: 2 },
      { label: "required field lifted by prior guard", present: "A.opt?.plain?.n", absent: "B.opt?.plain?.n", path: [1,1,0], dx: 3 },
      { label: "single guard control", present: "Present?.n", absent: "Absent?.n", path: [0], dx: 0 },
      { label: "indexed required prefix control", present: "C[I].m.q?.n", absent: "C[J].m.q?.n", path: [0,0,0], dx: 0 }
    ]) {
      it(`${scope}: ${cell.label}`, async () => {
        // A present read must never execute a poisoned fallback. The absent
        // cases use a distinct ordinary fallback; Inner tests an absent
        // intermediate inside a present outer record.
        const body = [
          ...declarations,
          `point R=coordinate(x:${cell.present} ?? (1/0),y:${cell.absent} ?? 71)`,
          "point Ordinary=coordinate(x:A.m.plain.n,y:B.m.plain.n)",
          "point Inner=coordinate(x:D.opt?.q?.n ?? 73,y:D.opt?.plain?.n ?? 71)"
        ];
        const verify = async (elements: ReturnType<typeof fixtureFromSource>["elements"], opts: ReturnType<typeof optionsFor>, values: number[]) => {
          const ids = new Set(elements.filter(element => element.name === "R").map(element => element.id));
          const typed = (opts.numericBindingEntries ?? []).filter(row => ids.has(row.elementId));
          expect(typed).toHaveLength(values.length * 2);
          const collectionIds = new Set<string>();
          for (const entry of typed) {
            const node = entry.typedExpression;
            if (node?.kind !== "binary" || node.left.kind !== "optionalMember" || node.left.target?.kind !== "recordField") {
              throw Error("missing typed nominal guarded field target");
            }
            const target = node.left.target, fieldPath = target.field.fieldPath ?? [target.field];
            expect(fieldPath.map(field => field.fieldIndex)).toEqual(cell.path);
            expect(new Set(fieldPath.map(field => field.recordStatementId)).size).toBe(cell.path.length);
            expect(node.left.type).toEqual({ kind: "optional", valueType: { kind: "number" } });
            collectionIds.add(target.collectionValueId);
          }
          expect(collectionIds.size).toBe(typed.length);
          for (const payload of [evaluateElementsReferencePayload(elements, opts), await rust.evaluate(elements, opts)]) {
            expect(payload.errors).toEqual([]);
            const rowsFor = (name: string) => payload.computedGeometry.flatMap(row =>
              row.kind === "point" && row.name === name ? [[row.x, row.y]] : []);
            expect(rowsFor("R")).toEqual(values.map(n => [n+cell.dx,71]));
            expect(rowsFor("Ordinary")).toEqual(values.map(n => [n+1,n+1]));
            expect(rowsFor("Inner")).toEqual(values.map(n => [73,n+4]));
          }
        };
        if (scope === "saved") {
          const {compiled, errors} = await buildRecordImport([
            "nui 1", 'import "./lib.nui" as lib', "instance One=lib::M(N:23)", "instance Two=lib::M(N:67)"
          ].join("\n"), {"lib.nui": ["nui 1", ...header, "export module M(N:number){", ...body, "}"].join("\n")}, undefined, true);
          expect(errors).toEqual([]);
          if (!isLastGoodDslDocument(compiled)) throw Error("missing saved graph");
          await verify(compiled.document.elements, buildEvaluationOptions({compiledDocument:compiled}), [23,67]);
        } else {
          const rows = scope === "root" ? ["const N:number=23", ...body]
            : scope === "example" ? ["example {", "const N:number=23", ...body, "}"]
            : ["module M(N:number){", ...body, "}", "instance One=M(N:23)", "instance Two=M(N:67)"];
          const fixture = fixtureFromSource(["nui 1", ...header, ...rows].join("\n"), true, true);
          expect(fixture.compiled?.diagnostics.filter(d => d.severity === "error")).toEqual([]);
          await verify(fixture.elements, optionsFor(fixture), scope === "local" ? [23,67] : [23]);
        }
      });
    }
  }
  it("resolves the same guarded path through a proven public Record export", async () => {
    const lib = ["nui 1", ...header, "export module M(N:number){", ...declarations.slice(0,5), "export { Value:A }", "}"].join("\n");
    const {compiled, errors} = await buildRecordImport([
      "nui 1", 'import "./lib.nui" as lib',
      "instance First=lib::M(N:23)", "instance Second=lib::M(N:67)",
      "point Required=coordinate(x:First.Value.m.q?.n ?? 71,y:Second.Value.m.q?.n ?? 71)",
      "point Multiple=coordinate(x:First.Value.opt?.q?.n ?? 71,y:Second.Value.opt?.q?.n ?? 71)",
      "point Lifted=coordinate(x:First.Value.opt?.plain?.n ?? 71,y:Second.Value.opt?.plain?.n ?? 71)"
    ].join("\n"), {"lib.nui":lib}, undefined, true);
    expect(errors).toEqual([]);
    if (!isLastGoodDslDocument(compiled)) throw Error("missing saved graph");
    const opts = buildEvaluationOptions({compiledDocument:compiled});
    for (const payload of [evaluateElementsReferencePayload(compiled.document.elements, opts), await rust.evaluate(compiled.document.elements,opts)]) {
      expect(payload.errors).toEqual([]);
      expect(payload.computedGeometry.flatMap(row => row.kind === "point" ? [[row.name,row.x,row.y]] : [])).toEqual([
        ["Required",23,67], ["Multiple",25,69], ["Lifted",26,70]
      ]);
    }
  });
  it("accepts an optional root only when it is also guarded", async () => {
    const fixture = fixtureFromSource([
      "nui 1", ...header, "const N:number=23", ...declarations,
      "const Optional:P?=A", "const Missing:P?=none",
      "point R=coordinate(x:Optional?.opt?.q?.n ?? (1/0),y:Missing?.opt?.q?.n ?? 71)"
    ].join("\n"), true, true);
    const opts = optionsFor(fixture);
    for (const payload of [evaluateElementsReferencePayload(fixture.elements,opts), await rust.evaluate(fixture.elements,opts)]) {
      expect(payload.errors).toEqual([]);
      expect(payload.computedGeometry.find(row => row.name === "R")).toMatchObject({x:25,y:71});
    }
  });

  it.each([
    "A.opt?.plain.n", "A.m.q.n", "A.m?.q?.n", "A.m.plain?.n",
    "A.opt?.q?.missing", "C[true].opt?.q?.n", "A.opt?.plain?.n?.x",
    "Optional.opt?.q?.n", "Optional.m.q?.n", "OptionalItems[I].m.q?.n"
  ])("rejects a chain with invalid guard, field or index: %s", access => {
    expect(() => fixtureFromSource([
      "nui 1", ...header, "const N:number=23", ...declarations,
      "const Optional:P?=A", "const OptionalItems:P?[]=[A,none]",
      `point R=coordinate(x:${access} ?? 71,y:0)`
    ].join("\n"), true, true)).toThrow();
  });
});
