// @vitest-environment node
import { afterAll, beforeAll, expect, inject, it } from "vitest";
import { compileFreshCanonicalText, isLastGoodDslDocument, type LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { createRustStdioParityClient } from "./evaluationParitySupport";
import { buildRecordImport } from "./issue1439Support";

let rust: ReturnType<typeof createRustStdioParityClient>;
beforeAll(() => {
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
  if(typeof binary!=="string")throw Error("Expected real Rust stdio");
  rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
});
afterAll(()=>rust?.dispose());
const record="record Q(p:point?,q:point)";
const setup=["const Maybe:Q?=if(Present){Q(p:none,q:coordinate(x:N,y:19))}","const Captured:number?=N+100"];
const choice=(coalesce:boolean)=>[
  ...setup,
  `const Selected:Q=match Captured {none=>Q(p:none,q:coordinate(x:1/0,y:0)) some V=>${coalesce?"Maybe ?? ":""}Q(p:coordinate(x:V,y:17),q:coordinate(x:V+9,y:31))}`,
  "const P:point=Selected.p ?? coordinate(x:N+7,y:41)","point R=from(source:P)","point S=from(source:Selected.q)"
];
const root=(body:string[],n=37,present=false,example=false)=>["nui 1",record,...(example?["example {"]:[]),
  `const N:number=${n}`,`const Present:boolean=${present}`,...body,...(example?["}"]:[])].join("\n");
const moduleSource=(body:string[],exported=false)=>["nui 1",record,`${exported?"export ":""}module M(N:number,Present:boolean){`,...body,"}"].join("\n");
const instances=(prefix="")=>[`instance One=${prefix}M(N:13,Present:true)`,`instance Two=${prefix}M(N:37,Present:false)`].join("\n");
const checked=(source:string)=>{
  const c=compileFreshCanonicalText(source,true,true).currentCompiled;
  expect(c.diagnostics).toEqual([]);
  if(!isLastGoodDslDocument(c))throw Error("Expected canonical document");
  return c;
};
const checkPoints=async(c:LastGoodDslDocument,expected:readonly (readonly [string,number,number])[])=>{
  expect(c.diagnostics).toEqual([]);
  const options=buildEvaluationOptions({compiledDocument:c,evaluationLimitIndex:undefined});
  for(const payload of [evaluateElementsReferencePayload(c.document.elements,options),await rust.evaluate(c.document.elements,options)]){
    expect(payload.errors).toEqual([]);
    expect(payload.geometryValueErrors??[]).toEqual([]);
    const actual=payload.computedGeometry.flatMap(g=>g.kind==="point"?[[g.name,g.x,g.y] as const]:[]);
    expect(actual.sort((a,b)=>a[0].localeCompare(b[0])||a[1]-b[1]||a[2]-b[2])).toEqual([...expected].sort((a,b)=>a[0].localeCompare(b[0])||a[1]-b[1]||a[2]-b[2]));
  }
};
type Node=Record<string,unknown>;
const records=(v:unknown):Node[]=>Array.isArray(v)?v.flatMap(records):v&&typeof v==="object"?[v as Node,...Object.values(v).flatMap(records)]:[];

// Each geometry projection must use its active runtime arm binding, not a
// same-spelled Root/Module value. Distinct per-instance/per-field remaps are
// allowed, but the reference must be joined to the exact nearest arm.
const runtimeBinderUses=(c:LastGoodDslDocument)=>{
  const uses:string[]=[];
  const walk=(v:unknown,ids:readonly string[])=>{
    if(Array.isArray(v)){for(const child of v)walk(child,ids);return;}
    if(!v||typeof v!=="object")return;
    const row=v as Node;
    const scoped=row.label==="some"&&typeof row.binderId==="string"?[...ids,row.binderId]:ids;
    if(row.kind==="reference"&&row.name==="V"){
      expect(row.bindingId).toBe(scoped.at(-1));
      expect(typeof row.bindingId).toBe("string");
      uses.push(row.bindingId as string);
    }
    for(const child of Object.values(row))walk(child,scoped);
  };
  for(const entry of c.geometryValueProgram??[])walk(entry.construction,[]);
  return uses;
};

it.each([false,true].flatMap(coalesce=>[137,999].map(outer=>({coalesce,outer}))))(
  "same-spelling equal/different outer field captures use exact source and runtime arm ($coalesce $outer)",async({coalesce,outer})=>{
    const c=checked(root([`const V:number=${outer}`,...choice(coalesce)]));
    const analysis=c.moduleSemanticAnalysis??c.sourceSemanticAnalysis;
    const selected=[...analysis!.rootRecordValuesByStatementId.values()].find(v=>v.value.name==="Selected")!;
    const match=selected.valueExpression;
    if(match?.kind!=="match")throw Error("Missing Record match");
    const arm=match.arms.find(a=>a.label==="some")!;
    const refs=records(arm.expression).filter(v=>v.name==="V"&&v.resolution==="resolved");
    expect(refs).toHaveLength(2);
    const outerId=c.bindingAnalysis!.catalog.bindings.find(b=>b.name==="V")!.id;
    const sourceBinderIds=new Set<unknown>();
    for(const ref of refs){
      expect(ref.target).toMatchObject({kind:"valueForBinder",statementId:selected.value.statementId,sourceElementType:{kind:"number"}});
      const binderId=(ref.target as Node).binderId;
      expect(typeof binderId).toBe("string");
      expect(binderId).not.toBe(outerId);
      sourceBinderIds.add(binderId);
    }
    expect(sourceBinderIds.size).toBe(1);
    const uses=runtimeBinderUses(c);
    expect(uses).toHaveLength(2);
    expect(uses).not.toContain(outerId);
    await checkPoints(c,[["R",137,17],["S",146,31]]);
  }
);

it.each([false,true].flatMap(coalesce=>[false,true].map(present=>({coalesce,present}))))(
  "Root and Example Record match preserve selected branch and poison laziness ($coalesce $present)",async({coalesce,present})=>{
    for(const example of [false,true]){
      const c=checked(root(choice(coalesce),present?13:37,present,example));
      const expected=coalesce&&present?[["R",20,41],["S",13,19]] as const:
        present?[["R",113,17],["S",122,31]] as const:[["R",137,17],["S",146,31]] as const;
      await checkPoints(c,expected);
    }
  }
);

it.each([false,true].flatMap(coalesce=>[false,true].map(saved=>({coalesce,saved}))))(
  "two actual Module instances preserve exact independent arm remaps ($coalesce $saved)",async({coalesce,saved})=>{
    const lines=["const V:number=999",...choice(coalesce)];
    const c=saved?(await buildRecordImport(["nui 1",'import "./lib.nui" as lib',instances("lib::")].join("\n"),
      {"lib.nui":moduleSource(lines,true)},undefined,true)).compiled:checked([moduleSource(lines),instances()].join("\n"));
    if(!isLastGoodDslDocument(c))throw Error(JSON.stringify(c.diagnostics));
    const uses=runtimeBinderUses(c);
    expect(uses).toHaveLength(4);
    // Two materialized caller identities, not the same runtime capture.
    const entries=c.geometryValueProgram!.filter(entry=>records(entry.construction).some(row=>row.kind==="reference"&&row.name==="V"));
    const idsByInstance=new Map<string,Set<unknown>>();
    for(const entry of entries){
      const key=JSON.stringify(entry.occurrence.instancePath);
      const ids=idsByInstance.get(key)??new Set();
      for(const row of records(entry.construction))if(row.kind==="reference"&&row.name==="V")ids.add(row.bindingId);
      idsByInstance.set(key,ids);
    }
    expect(idsByInstance.size).toBe(2);
    const [one,two]=[...idsByInstance.values()];
    expect([...one!].some(id=>two!.has(id))).toBe(false);
    await checkPoints(c,coalesce?[["R",20,41],["S",13,19],["R",137,17],["S",146,31]]:
      [["R",113,17],["S",122,31],["R",137,17],["S",146,31]]);
  }
);

it("nearest nested Record match scopes use the inner arm and do not leak",async()=>{
  const c=checked(root(["const V:number=999","const Captured:number?=N+100","const Inner:number?=N+200",
    "const Selected:Q=match Captured {none=>Q(p:none,q:coordinate(x:1/0,y:0)) some V=>match Inner {none=>Q(p:none,q:coordinate(x:1/0,y:0)) some V=>Q(p:none,q:coordinate(x:V,y:31))}}",
    "point S=from(source:Selected.q)","point Outer=coordinate(x:V,y:0)"]));
  expect(runtimeBinderUses(c)).toHaveLength(1);
  await checkPoints(c,[["S",237,31],["Outer",999,0]]);
});

it.each(["line","path"])("Record %s constructor endpoint scalars use exact local binder", async type=>{
  const c=checked(["nui 1",`record T(g:${type})`,"const Captured:number?=137",
    "const Selected:T=match Captured {none=>T(g:segment(start:(0,0),end:(1,1))) some V=>T(g:segment(start:(V,17),end:(V+9,31)))}",
    `${type} Read=from(source:Selected.g)`,"point Start=from(source:Read#start)","point End=from(source:Read#end)"].join("\n"));
  expect(runtimeBinderUses(c)).toHaveLength(2);
  await checkPoints(c,[["Start",137,17],["End",146,31]]);
});

it("retains ordinary scalar/geometry match and Record scalar fields",async()=>{
  const c=checked(["nui 1","record T(n:number)","const V:number=999","const Captured:number?=137","const Inner:number?=237",
    "const S:number=match Captured {none=>1/0 some V=>V+9}",
    "const G:point=match Captured {none=>coordinate(x:1/0,y:0) some V=>match Inner {none=>coordinate(x:1/0,y:0) some V=>coordinate(x:V,y:S)}}",
    "const Data:T=match Captured {none=>T(n:1/0) some V=>T(n:V+9)}",
    "point R=from(source:G)","point Scalar=coordinate(x:Data.n,y:0)"].join("\n"));
  await checkPoints(c,[["R",237,146],["Scalar",146,0]]);
});

it.each([
  {code:"module-scalar-type-mismatch", lines:["const V:number=999","const Captured:string?=\"yes\"","const Selected:Q=match Captured {none=>Q(p:none,q:coordinate(x:0,y:0)) some V=>Q(p:none,q:coordinate(x:V,y:31))}"]},
  {code:"module-undefined-reference",lines:["const Captured:number?=137","const Selected:Q=match Captured {none=>Q(p:none,q:coordinate(x:V,y:0)) some V=>Q(p:none,q:coordinate(x:V,y:31))}"]},
  {code:"optional-match-missing-none",lines:["const Captured:number?=137","const Selected:Q=match Captured {some V=>Q(p:none,q:coordinate(x:V,y:31))}"]},
  {code:"numeric-binding-unresolved",lines:[...choice(true),"point Outside=coordinate(x:V,y:0)"]}
])("rejects invalid binder site without fallback: $code",({code,lines})=>{
  const c=compileFreshCanonicalText(root(lines),true,true).currentCompiled;
  expect(c.diagnostics.some(d=>d.code===code)).toBe(true);
  expect(c.document).toBeNull();
});

it("Record geometry field if and nested geometry match retain nearest typed scope",async()=>{
  const c=checked(root(["const V:number=999","const Captured:number?=137","const Inner:number?=237",
    "const Selected:Q=match Captured {none=>Q(p:none,q:coordinate(x:1/0,y:0)) some V=>Q(p:if(V>0){coordinate(x:V,y:17)},q:match Inner {none=>coordinate(x:1/0,y:0) some V=>coordinate(x:V,y:31)})}",
    "const P:point=Selected.p ?? coordinate(x:0,y:0)","point R=from(source:P)","point S=from(source:Selected.q)","point Outer=coordinate(x:V,y:0)"]));
  expect(runtimeBinderUses(c)).toHaveLength(3);
  await checkPoints(c,[["R",137,17],["S",237,31],["Outer",999,0]]);
});

it("absent numeric match selects only none arm; poison some arm is not evaluated",async()=>{
  const c=checked(root(["const Captured:number?=none",
    "const Selected:Q=match Captured {none=>Q(p:none,q:coordinate(x:31,y:19)) some V=>Q(p:none,q:coordinate(x:V/0,y:31))}",
    "point S=from(source:Selected.q)"]));
  await checkPoints(c,[["S",31,19]]);
});

it("definition-owned geometry default is not captured by caller some binder",async()=>{
  const c=checked(["nui 1","const V:number=999","record Q(p:point=coordinate(x:V,y:19),q:point)",
    "const Captured:number?=137","const Selected:Q=match Captured {none=>Q(q:coordinate(x:0,y:0)) some V=>Q(q:coordinate(x:V,y:31))}",
    "point P=from(source:Selected.p)","point S=from(source:Selected.q)"].join("\n"));
  await checkPoints(c,[["P",999,19],["S",137,31]]);
});
