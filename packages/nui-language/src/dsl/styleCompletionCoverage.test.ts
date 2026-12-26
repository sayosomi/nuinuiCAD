import { expect,it } from "vitest";
import type { DslStatement } from "./dslTypes";
import type { DslConstructionCategory } from "./dslConstructions";

// Every authored statement family must classify its Style-selector ownership.
// The table is compiled with the real DSL union, not with the examples that
// happened to return completion results.
const owners={
 moduleExportBlock:"direct geometry const only",example:"header",namespace:"names only",geometrySet:"geometry operands only",geometrySetApply:"style argument",layerDeclaration:"layer configuration",layout:"placement only",print:"output only",svg:"output only",import:"import path",fileReExport:"re-export name",moduleDefinition:"definition only",recordDefinition:"record type",recordComputedField:"scalar value",modifierDefinition:"style definition",modifierProfileBlock:"profile expression",modifierProperty:"style property",moduleInstance:"header",extract:"header and part",group:"legacy non-nui1",element:"drawable header",transformation:"transformation operand",version:"version",place:"placement",typedDeclaration:"geometry const header",next:"carry value",blockEnd:"delimiter",blockElse:"delimiter"
} as const satisfies Record<DslStatement["kind"],string>;
const constructions={point:"drawable",line:"drawable",arc:"drawable",curve:"drawable",path:"drawable",text:"drawable",image:"drawable",group:"legacy",if:"control",for:"control",transformation:"operation",mutation:"operation"} as const satisfies Record<DslConstructionCategory,string>;
const generated={extract:"header and part",transformCopy:"header and part"} as const satisfies Record<Extract<DslStatement,{kind:"extract"}>["declaration"],string>;
const tested={moduleExportBlock:"direct geometry const only",example:"header",geometrySetApply:"style argument",moduleInstance:"header",extract:"header and part",element:"drawable header",typedDeclaration:"geometry const header"} as const;
const missing=(table:Partial<typeof owners>)=>Object.entries(tested).filter(([kind,role])=>table[kind as keyof typeof tested]!==role).map(([kind])=>kind);
it("#3059 canonical statement and generated Style selector inventory",()=>{
 expect(missing(owners)).toEqual([]);expect(Object.values(constructions).filter(row=>row==="drawable")).toHaveLength(7);expect(generated).toEqual({extract:"header and part",transformCopy:"header and part"});
});
it("#3059 removing any Style owner classification fails the coverage check",()=>{
 for(const kind of Object.keys(tested) as (keyof typeof tested)[]){const removed={...owners};delete (removed as Partial<typeof owners>)[kind];expect(missing(removed)).toEqual([kind]);}
});

import {compileDslDocument,parseDslSnapshot,queryDslCompletion} from "../index";
const fixtureRoot=["nui 1","style Ink {"," width:1px,","}","line L=segment(start:(0,0),end:(10,0))","point Base=coordinate(x:0,y:0)","module Pattern() {","point End=coordinate(x:1,y:1)","}","group Set=[L]"].join("\n");
const ownerFixtures={
 moduleExportBlock:["module M() {\n style Ink {\n  width:4px,\n }\n export { const Mark:point[I|nk]=coordinate(x:1,y:1) }\n}"],
 example:["example [I|nk] {\npoint Mark=coordinate(x:1,y:2)\n}"],
 geometrySetApply:["apply Set(style:I|nk)"],
 moduleInstance:["instance I[I|nk]=Pattern()"],
 extract:["extract E[I|nk](source:L,parts:[P:start..end])","extract E(source:L,parts:[P[I|nk]:start..end])","transformCopy C[I|nk](startPoint:Base,parts:[P:L])","transformCopy C(startPoint:Base,parts:[P[I|nk]:L])"],
 element:["point Mark[I|nk]=coordinate(x:1,y:1)","point [I|nk]=coordinate(x:1,y:1)","image Pic[I|nk]=image(source:\"fixture.png\",origin:(0,0),naturalWidthPx:10,naturalHeightPx:20,sourceDpi:72,targetPixelsPerMm:10,scale:1)"],
 typedDeclaration:["const Mark:point[I|nk]=coordinate(x:1,y:1)"]
} as const satisfies Record<keyof typeof tested,readonly string[]>;
const missingFixtures=(fixtures:Partial<typeof ownerFixtures>)=>Object.keys(tested).filter(role=>!fixtures[role as keyof typeof tested]?.length);
it("#3059 every canonical selector owner has an executable, independent fixture",()=>{
 expect(missingFixtures(ownerFixtures)).toEqual([]);
 for(const [owner,fixtures] of Object.entries(ownerFixtures))for(const fixture of fixtures){
   const marked=fixtureRoot+"\n"+fixture,normalizedSource=marked.replace("|",""),position=marked.indexOf("|"),source={normalizedSource,sourceRevision:1};
   const preparsed=parseDslSnapshot(source,true,true),compiled=compileDslDocument(normalizedSource,{preparsed,assignedStatementIds:new Map(preparsed.statements.map((_,i)=>[i,`3059-gate:${i}`]))});
   expect(compiled.diagnostics.filter(d=>d.severity==="error"),owner).toEqual([]);
   const result=queryDslCompletion({source,semantic:{sourceRevision:1,compiled},position});expect(result?.category,owner).toBe("modifierReference");
   const expectedLine=owner==="moduleExportBlock"?12:2;const expectedIndex=preparsed.statements.findIndex(row=>row.kind==="modifierDefinition"&&row.line===expectedLine);expect(expectedIndex).toBeGreaterThan(0);
   expect(result?.candidates).toEqual([expect.objectContaining({kind:"style",label:"Ink",identity:`3059-gate:${expectedIndex}`})]);
 }
});
it("#3059 removing any executable owner fixture is detected",()=>{
 for(const owner of Object.keys(ownerFixtures) as (keyof typeof ownerFixtures)[]){const shortened:Partial<typeof ownerFixtures>={...ownerFixtures};delete shortened[owner];expect(missingFixtures(shortened)).toEqual([owner]);}
});
