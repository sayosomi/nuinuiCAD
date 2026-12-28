import { describe, expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot } from "@nuinuicad/nui-language";
import { resolveSourceLexicalDeclaration } from "./sourceLexicalNamespaceIndex";
import { recordFieldValueSourceFor } from "./moduleGeometryRuntimeLowering";
import type { ModuleRecordSourceTarget, ModuleRecordValueSemantic } from "./moduleSemanticTypes";
import variants from "../../../../test/fixtures/issue3213-record-alias-cycle.json";

describe("#3213 whole Record alias dependency cycles within Language Core", () => {
 const header=["nui 1","record Q(p:point,n:number)"];
 const scopes=["root","example","module"] as const;
 const wrap=(scope:typeof scopes[number],body:readonly string[])=>[...header,...(scope==="root"?["const N:number=23",...body]:scope==="example"?["example {","const N:number=23",...body,"}"]:["module M(N:number){",...body,"}","instance I=M(N:23)","instance J=M(N:31)"])].join("\n");
 const local=(text:string)=>{
  const source={normalizedSource:text,sourceRevision:1},preparsed=parseDslSnapshot(source,true,true);
  const compiled=compileDslDocument(text,{preparsed,stagedRootScalarReferenceRoles:true,sourceRevision:1,assignedStatementIds:new Map(preparsed.statements.map((_,i)=>[i,`3213:${i}`]))});
  return {source,compiled,semantic:{sourceRevision:1,compiled}};
 };
 for(const scope of scopes)for(const [mode,v] of Object.entries(variants))it(`${scope} ${mode} has exact Source cycle diagnostics and no compiler exception`,()=>{
  const body=[...v.body,"point Independent=coordinate(x:N,y:59)","point Read=from(source:Independent)"];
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
