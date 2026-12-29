import {describe,expect,it} from "vitest";
import {compileDslDocument,parseDslSnapshot} from "@nuinuicad/nui-language";
import {moduleRecordAliasCycles} from "./moduleRecordAliasDependencies";

const compile=(raw:string)=>{
 const preparsed=parseDslSnapshot({normalizedSource:raw,sourceRevision:1},true,true);
 return compileDslDocument(raw,{preparsed,sourceRevision:1,stagedRootScalarReferenceRoles:true,
   assignedStatementIds:new Map(preparsed.statements.map((_,i)=>[i,`frame:${i}`]))});
};
const record=["record Q(p:point)","module Inner(arg:Q){"," const V:Q=arg"," export {V:V}","}","module Outer(){"," instance Child=Inner(arg:V)"," const V:Q=Child.V"," export {V:V}","}"];
const noise=["module Leaf(){"," point P=coordinate(x:1,y:2)","}","module Noise(){",...Array.from({length:16},(_,i)=>` instance Leaf${i}=Leaf()`),"}",
 ...Array.from({length:32},(_,i)=>`instance Noise${i}=Noise()`)];
describe("mandatory Record static call frontier",()=>{
 it("only visits the relevant concrete descendant through a parameterless parent, not ordinary geometry-only fanout",()=>{
  const raw=["nui 1",...record,...noise,"instance I=Outer()","instance J=Outer()","point Independent=coordinate(x:83,y:59)"].join("\n");
  const compiled=compile(raw);
  expect(compiled.document).toBeNull();
  const analysis=compiled.moduleSemanticAnalysis!;
  const visited:{name:string;path:readonly (readonly [string|null,string])[]}[]=[];
  const cycles=moduleRecordAliasCycles([{analysis,statements:compiled.statements,spans:compiled.spans}],(instance,path)=>visited.push({name:instance.name,path}));
  expect(visited.map(row=>row.name)).toEqual(["I","J","Child","Child"]);
  expect(visited[2]!.path.slice(0,1)).toEqual(visited[0]!.path);
  expect(visited[3]!.path.slice(0,1)).toEqual(visited[1]!.path);
  expect(visited[2]!.path[1]).toEqual(visited[3]!.path[1]);
  expect(visited[2]!.path).not.toEqual(visited[3]!.path);
  expect(cycles).toHaveLength(4);
  expect(cycles.every(cycle=>cycle.diagnostic.message.includes(" ; "))).toBe(true);
 });
 it("plain geometry-only calls produce no Record frame census",()=>{
  const compiled=compile(["nui 1",...noise].join("\n"));
  expect(compiled.document).not.toBeNull();
  let visited=0;
  const cycles=moduleRecordAliasCycles([{analysis:compiled.moduleSemanticAnalysis!,statements:compiled.statements,spans:compiled.spans}],()=>visited++);
  expect(visited).toBe(0);expect(cycles).toEqual([]);
 });
});
