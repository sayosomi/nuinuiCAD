import {afterAll,beforeAll,describe,expect,inject,it} from "vitest";
import {compileDslDocument,parseDslSnapshot} from "@nuinuicad/nui-language";
import {createRustStdioParityClient,fixtureFromSource,optionsFor} from "./evaluationParitySupport";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
import {buildRecordImport} from "./issue1439Support";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";
import {isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {projectVscodeModuleDiagnostics} from "../vscode-extension/src/moduleMultiDocumentHost";
import {resolveSourceLexicalDeclaration} from "../packages/nui-language/src/dsl/sourceLexicalNamespaceIndex";
import {recordFieldValueSourceFor} from "../packages/nui-language/src/dsl/moduleGeometryRuntimeLowering";
import type {ModuleRecordSourceTarget,ModuleRecordValueSemantic} from "../packages/nui-language/src/dsl/moduleSemanticTypes";
import {findDirectedDependencyComponents} from "../packages/nui-language/src/document/dependencyComponents";

describe("#3213 whole Record alias dependency cycles",()=>{
 let rust:ReturnType<typeof createRustStdioParityClient>;
 beforeAll(()=>{
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
  if(typeof binary!=="string")throw Error("missing native evaluator");
  rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
 });
 afterAll(()=>rust?.dispose());
 const header=["nui 1","record Q(p:point,n:number)"];
 const scopes=["root","example","module","saved"] as const;
 const wrap=(scope:typeof scopes[number],body:readonly string[])=>[...header,...(scope==="root"?["const N:number=23",...body]:scope==="example"?["example {","const N:number=23",...body,"}"]:["module M(N:number){",...body,"}","instance I=M(N:23)","instance J=M(N:31)"])].join("\n");
 const local=(text:string)=>{
  const source={normalizedSource:text,sourceRevision:1},preparsed=parseDslSnapshot(source,true,true);
  const compiled=compileDslDocument(text,{preparsed,stagedRootScalarReferenceRoles:true,sourceRevision:1,assignedStatementIds:new Map(preparsed.statements.map((_,i)=>[i,`3213:${i}`]))});
  return {source,compiled,semantic:{sourceRevision:1,compiled}};
 };
 const variants={
  bare:{body:["const C:Q=B","const B:Q=C"],names:["C","B"]},
  self:{body:["const B:Q=B","point R=from(source:B.p)"],names:["B"]},
  geometry:{body:["const C:Q=B","const B:Q=C","const E:Q=B","point R=from(source:E.p)"],names:["C","B"]},
  property:{body:["const C:Q=B","const B:Q=C","const E:Q=B","point R=coordinate(x:E.p#x,y:E.p#y)"],names:["C","B"]},
  scalar:{body:["const C:Q=B","const B:Q=C","const E:Q=B","point R=coordinate(x:E.n,y:41)"],names:["C","B"]},
  array:{body:["const C:Q=B","const B:Q=C","const E:Q=B","const L:Q[]=[E]","point R=coordinate(x:L[0].n,y:41)"],names:["C","B"]},
  cycle3:{body:["const X:Q=Z","const Y:Q=X","const Z:Q=Y","point R=from(source:X.p)"],names:["X","Y","Z"]},
 } as const;
 for(const scope of scopes)for(const [mode,v] of Object.entries(variants))it(`${scope} ${mode} has exact Source cycle diagnostics and no compiler exception`,async()=>{
  const body=[...v.body,"point Independent=coordinate(x:N,y:59)","point Read=from(source:Independent)"];
  if(scope==="saved"){
   const definition=[...header,"export module M(N:number){",...body,"}"].join("\n");
   const {graph,compiled}=await buildRecordImport('nui 1\nimport "./provider.nui" as lib\ninstance I=lib::M(N:23)\ninstance J=lib::M(N:31)\npoint Unrelated=coordinate(x:1,y:2)',{"provider.nui":definition},undefined,true);
   expect(compiled.document).toBeNull();
   const diagnostics=projectVscodeModuleDiagnostics({graph,compiled:null},true).filter(d=>d.code==="dependency-cycle");
   expect(diagnostics).toHaveLength(v.names.length);
   for(const diagnostic of diagnostics){
    expect(diagnostic.location.source).toMatchObject({kind:"dependency-saved",documentId:"/issue1439/provider.nui"});
    const token=definition.slice(diagnostic.location.range.from,diagnostic.location.range.to);
    expect(v.names).toContain(token);
   }
   const saved=[...graph.nodes.values()].find(node=>node.documentId.endsWith("provider.nui"))!;
   expect(saved.artifact.sourceLexicalNamespace.allDeclarations.some(row=>row.name==="Independent")).toBe(true);
   return;
  }
  const raw=wrap(scope,body),current=local(raw);
  expect(current.compiled.document).toBeNull();
  const diagnostics=current.compiled.diagnostics.filter(row=>row.code==="dependency-cycle");
  expect(diagnostics).toHaveLength(v.names.length);
  const actual=diagnostics.map(d=>{const span=d.physicalSpan?.segments[0];return span?raw.slice(span.from,span.to):"";});
  expect(actual.toSorted()).toEqual([...v.names].sort());
  expect(current.compiled.sourceLexicalNamespace?.recordSemanticAnalysis?.recordAliasDependencies?.length).toBeGreaterThanOrEqual(v.names.length);
  expect(current.compiled.sourceLexicalNamespace?.allDeclarations.some(row=>row.name==="Independent")).toBe(true);
  const namespace=current.compiled.sourceLexicalNamespace!;
  const read=namespace.allDeclarations.find(row=>row.name==="Read")!;
  const resolved=resolveSourceLexicalDeclaration(namespace,read.statementIndex,"Independent");
  expect(resolved).toMatchObject({kind:"resolved",declaration:{name:"Independent",kind:"geometry"}});
 });
 for(const scope of scopes)for(const forward of [true,false])it(`${scope} noncyclic three-hop aliases forward=${forward}`,async()=>{
  const alias=["const X:Q=Y","const Y:Q=Z","const Z:Q=Q(p:coordinate(x:N,y:41),n:N)"];
  const body=[...(forward?alias:[...alias].reverse()),"point R=from(source:X.p)","point Independent=coordinate(x:N,y:59)"];
  let elements,opts;
  if(scope==="saved"){
   const {compiled,errors}=await buildRecordImport('nui 1\nimport "./provider.nui" as lib\ninstance I=lib::M(N:23)\ninstance J=lib::M(N:31)',{"provider.nui":[...header,"export module M(N:number){",...body,"}"].join("\n")},undefined,true);
   expect(errors).toEqual([]);if(!isLastGoodDslDocument(compiled))throw Error("missing graph");
   elements=compiled.document.elements;opts=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex});
  }else{const f=fixtureFromSource(wrap(scope,body),true,true);elements=f.elements;opts=optionsFor(f);}
  for(const result of [evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)]){
   expect(result.errors).toEqual([]);
   expect(result.computedGeometry.flatMap(g=>g.kind==="point"&&g.name==="R"?[[g.x,g.y]]:[]))
     .toEqual((scope==="module"||scope==="saved"?[23,31]:[23]).map(n=>[n,41]));
  }
 });

 for(const path of ["ns::A","::ns::A"] as const)for(const cyclic of [false,true])it(`namespace alias ${path} cycle=${cyclic}`,async()=>{
  const raw=["nui 1","record Q(p:point)","namespace ns {",cyclic?"const A:Q=::B":"const A:Q=Q(p:coordinate(x:23,y:41))","}",`const B:Q=${path}`,"point R=from(source:B.p)"].join("\n");
  if(cyclic){
   const {compiled}=local(raw);expect(compiled.document).toBeNull();expect(compiled.diagnostics.filter(row=>row.code==="dependency-cycle")).toHaveLength(2);
   expect(compiled.sourceLexicalNamespace?.recordSemanticAnalysis?.recordAliasDependencies).toHaveLength(2);
  }else{
   const f=fixtureFromSource(raw,true,true),opts=optionsFor(f);
   for(const result of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
    expect(result.errors).toEqual([]);expect(result.computedGeometry.flatMap(g=>g.kind==="point"&&g.name==="R"?[[g.x,g.y]]:[])).toEqual([[23,41]]);
   }
  }
 });
 for(const cyclic of [false,true])it(`nested relative namespace graph cycle=${cyclic}`,async()=>{
  const raw=["nui 1","record Q(p:point)","namespace ns {","namespace inner {",cyclic?"const A:Q=::ns::B":"const A:Q=Q(p:coordinate(x:23,y:41))","}","const B:Q=inner::A","point R=from(source:B.p)","}"].join("\n");
  if(cyclic){
   const {compiled}=local(raw);expect(compiled.document).toBeNull();expect(compiled.diagnostics.filter(row=>row.code==="dependency-cycle")).toHaveLength(2);
  }else{
   const f=fixtureFromSource(raw,true,true),opts=optionsFor(f);
   for(const result of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
    expect(result.errors).toEqual([]);expect(result.computedGeometry.flatMap(g=>g.kind==="point"&&g.name==="R"?[[g.x,g.y]]:[])).toEqual([[23,41]]);
   }
  }
 });
 it("shared cycle analysis supports long chains without recursion and visits each owner once",()=>{
  const ids=Array.from({length:5000},(_,i)=>String(i)); const visited=new Set<string>();
  const components=findDirectedDependencyComponents(ids,id=>{expect(visited.has(id)).toBe(false);visited.add(id);return [String((Number(id)+1)%ids.length)];});
  expect(components).toEqual([{ids,isCycle:true}]);expect(visited.size).toBe(ids.length);
 });
 it("runtime owner walk is cycle-safe even for malformed semantic input, and resolves a deep noncyclic owner chain",()=>{
  const target=(i:number):Extract<ModuleRecordSourceTarget,{kind:"recordValue"}>=>({kind:"recordValue",statementId:String(i),statementIndex:i,typeIdentity:"Q"});
  const make=(n:number,cycle:boolean)=>{
   const values=new Map<string,ModuleRecordValueSemantic>();
   for(let i=0;i<n;i++){
    const last=i===n-1;
    const value:ModuleRecordValueSemantic={
     value:{statementId:String(i),statementIndex:i,name:`R${i}`,typeIdentity:"Q",typeReference:{sourceName:"Q",span:{start:0,end:1},typeIdentity:"Q",resolution:"resolved"},constructor:null,reference:null,valueExpression:null},
     target:target(last&&cycle?0:i+1),fields:[],fieldExpressions:[],valueExpression:last&&!cycle?{kind:"none",span:{start:0,end:1}}:null
    };
    values.set(String(i),value);
   }
   return values;
  };
  const field={recordStatementId:"Q",fieldIndex:0};
  expect(recordFieldValueSourceFor(target(0),[field],[],new Map(),make(5000,true)).recordValueExpression).toBeNull();
  const resolved=recordFieldValueSourceFor(target(0),[field],[],new Map(),make(5000,false));
  expect(resolved.recordValueExpression?.kind).toBe("none");
  expect(resolved.fieldRecordTarget).toMatchObject({kind:"recordValue",statementId:"4999"});
 });
});
