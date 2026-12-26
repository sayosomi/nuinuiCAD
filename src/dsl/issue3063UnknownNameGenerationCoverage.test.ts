import { readFileSync } from "node:fs";
import ts from "typescript";
import { expect, it } from "vitest";
import { parseDslSnapshot, parseDslConstructionInvocation, parseDslScalarType } from "@nuinuicad/nui-language";

type Receipt = {code?:string;presentation?:{key:string;parameters?:Readonly<Record<string,unknown>>};span:{from:number;to:number}};
const parse=(source:string,code:string):Receipt[]=>parseDslSnapshot({normalizedSource:source,sourceRevision:17}).diagnostics
  .filter(row=>row.code===code).map(row=>{
    expect(row.physicalSpan?.sourceRevision).toBe(17);
    expect(row.physicalSpan?.segments).toHaveLength(1);
    return {...row,span:row.physicalSpan!.segments[0]!};
  });
const invocation=(source:string,code:string):Receipt[]=>parseDslConstructionInvocation(source).diagnostics
  .filter(row=>row.code===code).map(row=>({...row,span:{from:row.span.start,to:row.span.end}}));
const type=(source:string,code:string):Receipt[]=>{
  const diagnostics:Parameters<typeof parseDslScalarType>[2]=[];
  parseDslScalarType(source,{start:0,end:source.length},diagnostics);
  return diagnostics.filter(row=>row.code===code).map(row=>({...row,span:{from:row.span.start,to:row.span.end}}));
};
type Fixture = { producer:string;source:string;code:string;token:string;parameters?:Readonly<Record<string,unknown>>;
  query:(source:string,code:string)=>Receipt[] };
const fixtures:readonly Fixture[]=[
  {producer:"dslParserCore.ts:unknown-dsl-keyword",source:"nui 1\npont P=coordinate(x:0,y:0)",code:"unknown-dsl-keyword",token:"pont",query:parse},
  {producer:"dslParser.ts:unknownTypeDiagnostic",source:"nui 1\nconst V:numbr=1",code:"unknown-type",token:"numbr",parameters:{type:"numbr"},query:parse},
  {producer:"dslParser.ts:unknownTypeDiagnostic",source:"nui 1\nmodule M(value:numbr) {\n}",code:"unknown-type",token:"numbr",parameters:{type:"numbr"},query:parse},
  {producer:"dslParser.ts:unknownTypeDiagnostic",source:"nui 1\nconst V:numbr   ?=1",code:"unknown-type",token:"numbr",parameters:{type:"numbr"},query:parse},
  {producer:"dslParser.ts:unknownTypeDiagnostic",source:"nui 1\nmodule M(value:numbr   ?) {\n}",code:"unknown-type",token:"numbr",parameters:{type:"numbr"},query:parse},
  {producer:"dslTypeParser.ts:unknownTypeDiagnostic",source:"numbr",code:"unknown-type",token:"numbr",parameters:{type:"numbr"},query:type},
  {producer:"dslCallParser.ts:unknownConstructionDiagnostic",source:"nui 1\nline L=segmnt(start:A,end:B)",code:"unknown-construction",token:"segmnt",parameters:{category:"line",construction:"segmnt"},query:parse},
  {producer:"dslCallParser.ts:unknownConstructionDiagnostic",source:"segmnt(start:A,end:B)",code:"unknown-construction",token:"segmnt",parameters:{category:"geometry",construction:"segmnt"},query:invocation},
  {producer:"dslCallParser.ts:unknownConstructionArgumentDiagnostic",source:"nui 1\npoint A=coordinate(xx:0,y:1)",code:"unknown-construction-argument",token:"xx",parameters:{construction:"coordinate",argument:"xx"},query:parse},
  {producer:"dslCallParser.ts:unknownConstructionArgumentDiagnostic",source:"coordinate(xx:0,y:1)",code:"unknown-construction-argument",token:"xx",parameters:{construction:"coordinate",argument:"xx"},query:invocation},
  {producer:"dslBezierKnots.ts:unknownConstructionArgumentDiagnostic",source:"nui 1\ncurve C=bezier(start:A,end:B,intermediates:[knot(point:A,angle:0,incoming:1,outgoing:2,wrong:3)])",code:"unknown-construction-argument",token:"wrong",parameters:{construction:"knot",argument:"wrong",candidates:"point, angle, incoming, outgoing"},query:parse},
  {producer:"dslBezierKnots.ts:unknownConstructionArgumentDiagnostic",source:"nui 1\ncurve C=bezier(start:A,end:B,intermediates:[knot(point:A,angle:0,incoming:1,outgoing:2,999)])",code:"unknown-construction-argument",token:"999",parameters:{construction:"knot",argument:"",candidates:"point, angle, incoming, outgoing"},query:parse}
];

// Inventory the actual call sites in the bounded unknown-name producers.
// New calls to these constructors or direct emission of the same codes
// need an explicit witness decision, not a rendered-diagnostic count.
const inventory=(overrides:Readonly<Record<string,string>>={})=>{
  const result:Record<string,number>={};
  const ownerFiles=["dslParserCore.ts","dslParser.ts","dslTypeParser.ts","dslCallParser.ts","dslBezierKnots.ts"];
  const helpers=new Set(["unknownTypeDiagnostic","unknownConstructionDiagnostic","unknownConstructionArgumentDiagnostic"]);
  const codes=new Set(["unknown-dsl-keyword","unknown-type","unknown-construction","unknown-construction-argument"]);
  for(const file of ownerFiles){
    const root=ts.createSourceFile(file,overrides[file]??readFileSync(new URL("../../packages/nui-language/src/dsl/"+file,import.meta.url),"utf8"),ts.ScriptTarget.Latest,true);
    const visit=(node:ts.Node)=>{
      if(ts.isCallExpression(node)){
        const key=ts.isIdentifier(node.expression)&&helpers.has(node.expression.text)?node.expression.text:
          node.arguments.find(arg=>ts.isStringLiteral(arg)&&codes.has(arg.text))?.getText(root).slice(1,-1);
        if(key){const id=file+":"+key;result[id]=(result[id]??0)+1;}
      }
      if(ts.isObjectLiteralExpression(node)){
        for(const property of node.properties){
          if(!ts.isPropertyAssignment(property))continue;
          const name=property.name;
          if((ts.isIdentifier(name)||ts.isStringLiteral(name))&&name.text==="code"&&ts.isStringLiteral(property.initializer)&&codes.has(property.initializer.text)){
            const id=file+":direct:"+property.initializer.text;result[id]=(result[id]??0)+1;
          }
        }
      }
      ts.forEachChild(node,visit);
    };
    visit(root);
  }
  return result;
};
const expectedSites={
  "dslParserCore.ts:unknown-dsl-keyword":1,
  "dslParser.ts:unknownTypeDiagnostic":1,
  "dslTypeParser.ts:unknownTypeDiagnostic":1,
  "dslCallParser.ts:unknownConstructionDiagnostic":2,
  "dslCallParser.ts:unknownConstructionArgumentDiagnostic":1,
  "dslBezierKnots.ts:unknownConstructionArgumentDiagnostic":1
};
// Some source sites need two distinct positive witnesses (declaration vs
// Module parameter, drawing vs pure construction, named vs positional knot).
const expectedWitnessCounts={
  "dslParserCore.ts:unknown-dsl-keyword":1,
  "dslParser.ts:unknownTypeDiagnostic":4,
  "dslTypeParser.ts:unknownTypeDiagnostic":1,
  "dslCallParser.ts:unknownConstructionDiagnostic":2,
  "dslCallParser.ts:unknownConstructionArgumentDiagnostic":2,
  "dslBezierKnots.ts:unknownConstructionArgumentDiagnostic":2
};
const requireWitnesses=(receipts:Readonly<Record<string,number>>)=>{
  expect(receipts).toEqual(expectedWitnessCounts);
};

it("#3063 checks all actual unknown-name generator call sites and independent authored receipts",()=>{
  expect(inventory()).toEqual(expectedSites);
  const covered:Record<string,number>={};
  for(const fixture of fixtures){
    const rows=fixture.query(fixture.source,fixture.code);
    expect(rows,fixture.source).toHaveLength(1);
    const start=fixture.source.indexOf(fixture.token);
    expect(rows[0]).toMatchObject({code:fixture.code,span:{from:start,to:start+fixture.token.length},
      presentation:{key:`diagnostic.${fixture.code}`,...(fixture.parameters?{parameters:fixture.parameters}:{})}});
    covered[fixture.producer]=(covered[fixture.producer]??0)+1;
  }
  requireWitnesses(covered);
  const missing={...covered,"dslBezierKnots.ts:unknownConstructionArgumentDiagnostic":1};
  expect(()=>requireWitnesses(missing)).toThrow();
  const file="dslParser.ts",original=readFileSync(new URL("../../packages/nui-language/src/dsl/"+file,import.meta.url),"utf8");
  const mutated=inventory({[file]:original+'\nfunction unclassified(){diagnostics.push({code:"unknown-type",span:typeSpan,message:text});}'});
  expect(mutated[`${file}:direct:unknown-type`]).toBe(1);
  expect(()=>expect(mutated).toEqual(expectedSites)).toThrow();
});

it("#3063 distinguishes missing keyword, known nominal and wrong-category controls",()=>{
  const missing=parseDslSnapshot({normalizedSource:"nui 1\n??",sourceRevision:17}).diagnostics;
  expect(missing.some(row=>row.code==="missing-statement-keyword")).toBe(true);
  expect(missing.some(row=>row.code==="unknown-dsl-keyword")).toBe(false);
  const nominal=["nui 1","record Named(value:number)","const R:Named=Named(value:1)","module M(input:Named) {","}"].join("\n");
  expect(parse(nominal,"unknown-type")).toEqual([]);
  const qualified=["nui 1","const R:Lib::Named=Lib::Named(value:1)"].join("\n");
  expect(parse(qualified,"unknown-type")).toEqual([]);
  const category="nui 1\npoint P=segment(start:A,end:B)";
  expect(parse(category,"unknown-construction")).toEqual([]);
  expect(parse(category,"construction-category-mismatch")).toMatchObject([{span:{from:category.indexOf("segment"),to:category.indexOf("segment")+7}}]);
  const pure="segmnt(start:A,end:B)";
  expect(parseDslConstructionInvocation(pure,{spanOffset:31}).diagnostics.filter(row=>row.code==="unknown-construction"))
    .toMatchObject([{span:{start:31,end:37},presentation:{key:"diagnostic.unknown-construction",parameters:{category:"geometry",construction:"segmnt"}}}]);
});
