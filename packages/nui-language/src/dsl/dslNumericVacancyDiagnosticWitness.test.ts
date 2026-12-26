import { expect,it } from "vitest";
import { projectDiagnosticWitnessSpan } from "./dslNumericVacancyDiagnostics";
import type { DslPhysicalSpan } from "./logicalStatementSourceMap";

// Two inserted private values shift authored tokens; none of the inserted
// characters is eligible to become a diagnostic or related source range.
const source="x:,y:bad\nz:,a:false",witness="x:1,y:bad\nz:2,a:false";
const replacements=[{from:2,to:3,delta:1},{from:12,to:13,delta:1}];
const project=(from:number,to:number,revision=8)=>projectDiagnosticWitnessSpan(
  {sourceRevision:revision,segments:[{from,to}]},source,witness,7,8,replacements);

it("#3063 inverts authored witness spans and rejects private or stale positions",()=>{
  const bad=witness.indexOf("bad"), fals=witness.indexOf("false");
  expect(project(bad,bad+3)).toEqual({sourceRevision:7,segments:[{from:source.indexOf("bad"),to:source.indexOf("bad")+3}]});
  expect(project(fals,fals+5)).toEqual({sourceRevision:7,segments:[{from:source.indexOf("false"),to:source.indexOf("false")+5}]});
  expect(project(2,3)).toBeNull();
  expect(project(1,5)).toBeNull();
  expect(project(bad,bad+3,9)).toBeNull();
  expect(project(bad,bad)).toBeNull();
  expect(project(50,51)).toBeNull();
  expect(projectDiagnosticWitnessSpan(undefined,source,witness,7,8,replacements)).toBeNull();
  expect(projectDiagnosticWitnessSpan({sourceRevision:8,segments:[]},source,witness,7,8,replacements)).toBeNull();
  expect(projectDiagnosticWitnessSpan({sourceRevision:8,segments:[{from:bad,to:bad+3}]},source.replace("bad","new"),witness,7,8,replacements)).toBeNull();
  const both:DslPhysicalSpan={sourceRevision:8,segments:[{from:bad,to:bad+3},{from:fals,to:fals+5}]};
  expect(projectDiagnosticWitnessSpan(both,source,witness,7,8,replacements)?.segments).toEqual([
    {from:source.indexOf("bad"),to:source.indexOf("bad")+3},{from:source.indexOf("false"),to:source.indexOf("false")+5}
  ]);
});
