import { expect,it } from "vitest";
import type { DslStatement } from "./dslTypes";
import { DSL_GEOMETRY_DECLARATION_CATEGORIES, type DslConstructionCategory, type DslGeometryDeclarationCategory, type DslPureValueInterface } from "./dslConstructions";

// Every authored statement family must classify its Style-selector ownership.
// The table is compiled with the real DSL union, not with the examples that
// happened to return completion results.
const owners={
 sewing:"no style selector",moduleExportBlock:"direct geometry const only",example:"header",namespace:"names only",geometrySet:"geometry operands only",geometrySetApply:"style argument",layerDeclaration:"layer configuration",layout:"placement only",print:"output only",svg:"output only",import:"import path",fileReExport:"re-export name",moduleDefinition:"definition only",recordDefinition:"record type",recordComputedField:"scalar value",modifierDefinition:"style definition",modifierProfileBlock:"profile expression",modifierProperty:"style property",moduleInstance:"header",extract:"header and part",group:"legacy non-nui1",element:"drawable header",transformation:"transformation operand",version:"version",place:"placement",typedDeclaration:"geometry const header",next:"carry value",blockEnd:"delimiter",blockElse:"delimiter"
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

import {compileDslDocument,parseDslSnapshot,queryDslCompletion,queryDslDefinition,dslCompletionInsertionTextFor} from "../index";
const fixtureRoot=["nui 1","style Ink {"," width:1px,","}","line L=segment(start:(0,0),end:(10,0))","point Base=coordinate(x:0,y:0)","module Pattern() {","point End=coordinate(x:1,y:1)","}","group Set=[L]"].join("\n");
// Independently authored valid construction bodies, keyed by the canonical
// drawable category. Every category owns both a named and anonymous header.
const drawBodies={
 point:"coordinate(x:1,y:1)",line:"segment(start:(1,1),end:(3,2))",arc:"arc(center:(0,0),radius:5,start:0,end:90)",
 curve:"bezier(start:(0,0),end:(3,4),startLength:1,endLength:1)",path:"from(source:L)",
 text:'label(text:"x",anchor:(0,0),size:1)',image:'image(source:"fixture.png",origin:(0,0),naturalWidthPx:10,naturalHeightPx:20,sourceDpi:72,targetPixelsPerMm:10,scale:1)'
} as const satisfies Record<DslGeometryDeclarationCategory,string>;
const constBodies={point:"coordinate(x:1,y:1)",line:"segment(start:(0,0),end:(1,2))",path:"polyline(points:[(0,0),(1,2)],closed:false)"} as const satisfies Record<DslPureValueInterface,string>;
const variantKeys=[
 ...DSL_GEOMETRY_DECLARATION_CATEGORIES.flatMap(category=>[`element:${category}:named`,`element:${category}:anonymous`]),
 ...Object.keys(constBodies).flatMap(type=>[`typedDeclaration:${type}`,`moduleExportBlock:${type}`]),
 ...Object.keys(generated).flatMap(kind=>[`extract:${kind}:header`,`extract:${kind}:part`]),
 "example:header","geometrySetApply:style","moduleInstance:header","moduleInstance:constHeader"
];
const ownerFixtures:Record<string,string>={
 "example:header":"example [I|nk] {\npoint Mark=coordinate(x:1,y:2)\n}",
 "geometrySetApply:style":"apply Set(style:I|nk)",
 "moduleInstance:header":"instance I[I|nk]=Pattern()",
 "moduleInstance:constHeader":"const instance I[I|nk]=Pattern()",
 "extract:extract:header":"extract E[I|nk](source:L,parts:[P:start..end])",
 "extract:extract:part":"extract E(source:L,parts:[P[I|nk]:start..end])",
 "extract:transformCopy:header":"transformCopy C[I|nk](startPoint:Base,parts:[P:L])",
 "extract:transformCopy:part":"transformCopy C(startPoint:Base,parts:[P[I|nk]:L])",
 ...Object.fromEntries(Object.entries(drawBodies).flatMap(([category,body])=>[
  [`element:${category}:named`,`${category} Mark[I|nk]=${body}`],
  [`element:${category}:anonymous`,`${category} [I|nk]=${body}`]
 ])),
 ...Object.fromEntries(Object.entries(constBodies).flatMap(([type,body])=>[
  [`typedDeclaration:${type}`,`const Mark:${type}[I|nk]=${body}`],
  [`moduleExportBlock:${type}`,`module M() {\n style Ink {\n  width:4px,\n }\n export { const Mark:${type}[I|nk]=${body} }\n}`]
 ]))
};
const missingFixtures=(fixtures:Readonly<Record<string,string|undefined>>)=>variantKeys.filter(role=>!fixtures[role]);
it("#3059 every canonical selector owner variant has an executable, independent fixture",()=>{
 expect(missingFixtures(ownerFixtures)).toEqual([]);
 expect(Object.keys(ownerFixtures).sort()).toEqual([...variantKeys].sort());
 for(const [variant,fixture] of Object.entries(ownerFixtures)){
   const marked=fixtureRoot+"\n"+fixture,normalizedSource=marked.replace("|",""),position=marked.indexOf("|"),source={normalizedSource,sourceRevision:1};
   const preparsed=parseDslSnapshot(source,true,true),compiled=compileDslDocument(normalizedSource,{preparsed,assignedStatementIds:new Map(preparsed.statements.map((_,i)=>[i,`3059-gate:${i}`]))});
   expect(compiled.diagnostics.filter(d=>d.severity==="error"),variant).toEqual([]);
   const result=queryDslCompletion({source,semantic:{sourceRevision:1,compiled},position});expect(result?.category,variant).toBe("modifierReference");
   const expectedLine=variant.startsWith("moduleExportBlock:")?12:2;
   const expectedIndex=preparsed.statements.findIndex(row=>row.kind==="modifierDefinition"&&row.line===expectedLine);expect(expectedIndex).toBeGreaterThan(0);
   expect(result?.candidates,variant).toEqual([expect.objectContaining({kind:"style",label:"Ink",identity:`3059-gate:${expectedIndex}`})]);
   expect(result?.replacementRange,variant).toEqual({from:position-1,to:position+2});
   expect(normalizedSource.slice(result!.replacementRange.from,result!.replacementRange.to),variant).toBe("Ink");
   const range=result!.replacementRange,insert=dslCompletionInsertionTextFor(result!.candidates[0]!,result!.category,range,normalizedSource);
   const edited=normalizedSource.slice(0,range.from)+insert+normalizedSource.slice(range.to);
   expect(edited,variant).toBe(normalizedSource);
   const afterSource={normalizedSource:edited,sourceRevision:2},afterParsed=parseDslSnapshot(afterSource,true,true);
   const after=compileDslDocument(edited,{preparsed:afterParsed,assignedStatementIds:new Map(afterParsed.statements.map((_,i)=>[i,`3059-after:${i}`]))});
   const declaration=queryDslDefinition({source:afterSource,semantic:{sourceRevision:2,compiled:after},position:range.from+1});
   const expectedPosition=edited.split("\n").slice(0,expectedLine-1).reduce((sum,row)=>sum+row.length+1,0)+edited.split("\n")[expectedLine-1]!.indexOf("Ink");
   expect(declaration?.declarationRange,variant).toEqual({from:expectedPosition,to:expectedPosition+3});
 }
});
it("#3059 removing any individual executable category/position witness is detected",()=>{
 for(const variant of variantKeys){const shortened={...ownerFixtures};delete shortened[variant];expect(missingFixtures(shortened)).toEqual([variant]);}
});
