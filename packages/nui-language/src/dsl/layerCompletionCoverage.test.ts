import {expect,it} from "vitest";
import type {DslStatement} from "./dslTypes";
import {DSL_GEOMETRY_DECLARATION_CATEGORIES,type DslConstructionCategory,type DslGeometryDeclarationCategory,type DslPureValueInterface} from "./dslConstructions";
import {compileDslDocument,parseDslSnapshot,queryDslCompletion,queryDslDefinition,dslCompletionInsertionTextFor} from "../index";
const owners={sewing:"texture layer selection",moduleExportBlock:"direct geometry const only",example:"scope only",namespace:"scope only",geometrySet:"geometry operands only",geometrySetApply:"layer argument",layerDeclaration:"declaration only",layout:"placement only",print:"layers list",svg:"layers list",import:"import path",fileReExport:"re-export",moduleDefinition:"definition only",recordDefinition:"record type",recordComputedField:"scalar",modifierDefinition:"style",modifierProfileBlock:"style profile",modifierProperty:"style property",moduleInstance:"header",extract:"header and part",group:"legacy",element:"drawable header",transformation:"geometry operation",version:"version",place:"placement",typedDeclaration:"geometry const header",next:"carry",blockEnd:"delimiter",blockElse:"delimiter"} as const satisfies Record<DslStatement["kind"],string>;
const categories={point:"in",line:"in",path:"in",curve:"in",arc:"in",text:"in",image:"in",group:"legacy",if:"control",for:"control",transformation:"operation",mutation:"operation"} as const satisfies Record<DslConstructionCategory,string>;
const applicable={moduleExportBlock:"direct geometry const only",geometrySetApply:"layer argument",print:"layers list",svg:"layers list",moduleInstance:"header",extract:"header and part",element:"drawable header",typedDeclaration:"geometry const header"} as const;

const root=["nui 1","layer Seam","line L=segment(start:(0,0),end:(10,0))","point Base=coordinate(x:0,y:0)","module Pattern() {","point End=coordinate(x:1,y:1)","}","group Set=[L]","layout Layout {","place Set(at:(0,0))","}"].join("\n");
const drawBodies={
 point:"coordinate(x:1,y:1)",line:"segment(start:(1,1),end:(3,2))",arc:"arc(center:(0,0),radius:5,start:0,end:90)",
 curve:"bezier(start:(0,0),end:(3,4),startLength:1,endLength:1)",path:"from(source:L)",
 text:'label(text:"x",anchor:(0,0),size:1)',image:'image(source:"fixture.png",origin:(0,0),naturalWidthPx:10,naturalHeightPx:20,sourceDpi:72,targetPixelsPerMm:10,scale:1)'
} as const satisfies Record<DslGeometryDeclarationCategory,string>;
const constBodies={point:"coordinate(x:1,y:1)",line:"segment(start:(0,0),end:(1,2))",path:"polyline(points:[(0,0),(1,2)],closed:false)"} as const satisfies Record<DslPureValueInterface,string>;
const generated={extract:"header and part",transformCopy:"header and part"} as const satisfies Record<Extract<DslStatement,{kind:"extract"}>["declaration"],string>;
const required=[
 ...DSL_GEOMETRY_DECLARATION_CATEGORIES.flatMap(category=>[`element:${category}:named`,`element:${category}:anonymous`]),
 ...Object.keys(constBodies).flatMap(type=>[`typedDeclaration:${type}`,`moduleExportBlock:${type}`]),
 ...Object.keys(generated).flatMap(kind=>[`extract:${kind}:header`,`extract:${kind}:part`]),
 "geometrySetApply:layer","moduleInstance:header","moduleInstance:constHeader","print:layers","svg:layers"
];
const fixtures:Record<string,string>={
 "geometrySetApply:layer":"apply Set(layer:Se|am)",
 "print:layers":"print P(layout:Layout,layers:[Se|am],paper:a4,overlap:10)",
 "svg:layers":"svg S(layout:Layout,layers:[Se|am],margin:0)",
 "moduleInstance:header":"instance I in Se|am=Pattern()",
 "moduleInstance:constHeader":"const instance I in Se|am=Pattern()",
 "extract:extract:header":"extract E in Se|am(source:L,parts:[P:start..end])",
 "extract:extract:part":"extract E(source:L,parts:[P in Se|am:start..end])",
 "extract:transformCopy:header":"transformCopy C in Se|am(startPoint:Base,parts:[P:L])",
 "extract:transformCopy:part":"transformCopy C(startPoint:Base,parts:[P in Se|am:L])",
 ...Object.fromEntries(Object.entries(drawBodies).flatMap(([category,body])=>[
  [`element:${category}:named`,`${category} Mark in Se|am=${body}`],
  [`element:${category}:anonymous`,`${category} in Se|am=${body}`]
 ])),
 ...Object.fromEntries(Object.entries(constBodies).flatMap(([type,body])=>[
  [`typedDeclaration:${type}`,`const Mark:${type} in Se|am=${body}`],
  [`moduleExportBlock:${type}`,`module M() {\n layer Seam\n export { const Mark:${type} in Se|am=${body} }\n}`]
 ]))
};
const missingOwners=(table:Partial<typeof owners>)=>Object.entries(applicable).filter(([key,role])=>table[key as keyof typeof applicable]!==role).map(([key])=>key);
const missingFixtures=(examples:Readonly<Record<string,string|undefined>>)=>required.filter(role=>!examples[role]);
it("#3060 canonical Layer owners and executable cases independent from completion results",()=>{
 expect(missingOwners(owners)).toEqual([]);expect(Object.values(categories).filter(role=>role==="in")).toHaveLength(7);
 expect(Object.keys(fixtures).sort()).toEqual([...required].sort());expect(missingFixtures(fixtures)).toEqual([]);
 for(const [role,fixture] of Object.entries(fixtures)){
  const marked=root+"\n"+fixture,normalizedSource=marked.replace("|",""),position=marked.indexOf("|"),source={normalizedSource,sourceRevision:1};
  const preparsed=parseDslSnapshot(source,true,true),compiled=compileDslDocument(normalizedSource,{preparsed,assignedStatementIds:new Map(preparsed.statements.map((_,i)=>[i,`3060-gate:${i}`]))});
  expect(compiled.diagnostics.filter(d=>d.severity==="error"),role).toEqual([]);
  const expectedLine=role.startsWith("moduleExportBlock:")?13:2;const expectedIndex=preparsed.statements.findIndex(row=>row.kind==="layerDeclaration"&&row.line===expectedLine);expect(expectedIndex,role).toBeGreaterThan(0);
  const result=queryDslCompletion({source,semantic:{sourceRevision:1,compiled},position});expect(result?.category,role).toBe("layerReference");expect(result?.candidates,role).toEqual([expect.objectContaining({kind:"layer",label:"Seam",identity:`3060-gate:${expectedIndex}`})]);
  expect(result?.replacementRange,role).toEqual({from:position-2,to:position+2});
  const range=result!.replacementRange,insert=dslCompletionInsertionTextFor(result!.candidates[0]!,result!.category,range,normalizedSource),edited=normalizedSource.slice(0,range.from)+insert+normalizedSource.slice(range.to);
  expect(edited,role).toBe(normalizedSource);
  const afterSource={normalizedSource:edited,sourceRevision:2},afterParsed=parseDslSnapshot(afterSource,true,true);
  const after=compileDslDocument(edited,{preparsed:afterParsed,assignedStatementIds:new Map(afterParsed.statements.map((_,i)=>[i,`3060-after:${i}`]))});
  const definition=queryDslDefinition({source:afterSource,semantic:{sourceRevision:2,compiled:after},position:range.from+1});
  const expected=edited.split("\n").slice(0,expectedLine-1).reduce((sum,row)=>sum+row.length+1,0)+edited.split("\n")[expectedLine-1]!.indexOf("Seam");
  expect(definition?.declarationRange,role).toEqual({from:expected,to:expected+4});
 }
});
it("#3060 deletion of each owner classification or individual behavioral fixture is detected",()=>{
 for(const owner of Object.keys(applicable) as (keyof typeof applicable)[]){const table:Partial<typeof owners>={...owners};delete table[owner];expect(missingOwners(table)).toEqual([owner]);}
 for(const role of required){const shortened={...fixtures};delete shortened[role];expect(missingFixtures(shortened)).toEqual([role]);}
});
