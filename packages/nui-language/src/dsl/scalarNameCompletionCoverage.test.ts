import {expect,it} from "vitest";
import type {ScalarType} from "../scalars/types";
import type {ScalarExpressionCompletionContext} from "../scalars/scalarExpressionPositionClassifier";
import type {DslCompletionContext} from "./dslCompletionContext";
import {compileDslDocument,createNuiLanguageSession,parseDslSnapshot} from "../index";
const scalarTypes={number:"Count",string:"Caption",boolean:"Flag",choice:"Side"} as const satisfies Record<ScalarType["kind"],string>;
const expressionRoles={argumentName:"labels only",operand:"compatible names",operator:"operators only"} as const satisfies Record<ScalarExpressionCompletionContext["kind"],string>;
const contexts={layerReference:"layer",layerVisibilityOperand:"retired",publicLayerMember:"layer",exportLayerTarget:"layer",knotArgument:"label",transformCopyArgument:"label",keyword:"keyword",construction:"geometry",argument:"label",parameter:"scalar or geometry parameter",elementParameter:"member property",declaredType:"type",typedInitializer:"scalar expression",geometryValueInitializer:"geometry",recordInitializer:"record",geometryArrayValue:"geometry collection",conditionExpression:"scalar expression",numericLiteralOption:"literal",propertyScalarValue:"scalar expression",templateHole:"scalar expression",moduleCallee:"callee",moduleParameterType:"type",moduleArgumentLabel:"label",moduleArgumentValue:"scalar or typed argument",moduleQualifiedMember:"qualified member",moduleReference:"module reference",transformationTarget:"geometry",transformationAs:"stage",transformationStageName:"stage",transformationStageReference:"geometry",modifierReference:"style",modifierProperty:"style",modifierValue:"style"} as const satisfies Record<NonNullable<DslCompletionContext>["kind"],string>;
const common=["nui 1","const Count:number=2",'const Caption:string="hello"',"const Flag:boolean=true","const Maybe:number?=none","const Side:choice(left,right)=@left"].join("\n");
const typeCases={number:"const Result:number=|Count",string:"const Result:string=|Caption",boolean:"const Result:boolean=|Flag",choice:"const Result:choice(left,right)=|Side"} as const satisfies Record<keyof typeof scalarTypes,string>;
const ownerCases={typedInitializer:{text:"const Result:number=|Count",labels:["Count"]},conditionExpression:{text:"if (|Flag) {\npoint X=coordinate(x:0,y:0)\n}",labels:["Flag"]},templateHole:{text:'text T=label(text:"${|Count}",anchor:none,size:1)',labels:["Count","Caption"]},moduleArgumentValue:{text:"module M(width:number) {\n}\ninstance I=M(width:|Count)",labels:["Count"]},parameter:{text:'text T=label(text:"x",anchor:none,size:Co|unt)',labels:["Count"]},propertyScalarValue:{text:"text T=label(text:Ca|ption,anchor:none,size:1)",labels:["Caption"]}} as const;
const requiredOwners=Object.entries(contexts).filter(([,role])=>role.startsWith("scalar")).map(([key])=>key);
const missing=(table:Partial<typeof ownerCases>)=>requiredOwners.filter(role=>!Object.hasOwn(table,role));
const queryInput=(marked:string)=>({raw:common+"\n"+marked.replace("|",""),position:common.length+1+marked.indexOf("|")});
const query=(marked:string)=>{const {raw,position}=queryInput(marked);return createNuiLanguageSession(raw,{stagedRootScalarReferenceRoles:true}).completion(position);};
const insertAndCheck=(marked:string,label:string)=>{
 const {raw}=queryInput(marked),result=query(marked);
 expect(result).toBeDefined();
 const candidate=result!.candidates.find(row=>row.kind==="binding"&&row.label===label);
 expect(candidate).toBeDefined();
 const {from,to}=result!.replacementRange;
 const updated=raw.slice(0,from)+(candidate!.sourceText??candidate!.label)+raw.slice(to);
 const preparsed=parseDslSnapshot({normalizedSource:updated,sourceRevision:1},true,true);
 expect(compileDslDocument(updated,{preparsed,stagedRootScalarReferenceRoles:true,assignedStatementIds:new Map(preparsed.statements.map((_,i)=>[i,`optional:${i}`]))}).diagnostics.filter(row=>row.severity==="error")).toEqual([]);
 return updated;
};
it("#3058 canonical scalar types and context classification have independent executable type and role witnesses",()=>{
 expect(expressionRoles).toEqual({argumentName:"labels only",operand:"compatible names",operator:"operators only"});expect(contexts.typedInitializer).toBe("scalar expression");expect(missing(ownerCases)).toEqual([]);
 for(const [kind,fixture] of Object.entries(typeCases)){const res=query(fixture);expect(res?.candidates.filter(row=>row.kind==="binding").map(row=>row.label),kind).toEqual([scalarTypes[kind as keyof typeof scalarTypes]]);}
 for(const [kind,fixture] of Object.entries(ownerCases)){const res=query(fixture.text);expect(res?.category,kind).toBe(kind);expect(res?.candidates.filter(row=>row.kind==="binding").map(row=>row.label).sort(),kind).toEqual([...fixture.labels].sort());}
 expect(query("const Result:number=Count |")?.candidates.filter(row=>row.kind==="binding")??[]).toEqual([]);
});
it("#3058 removed executable role fixture cannot pass the coverage gate",()=>{for(const role of requiredOwners){const reduced:Partial<typeof ownerCases>={...ownerCases};delete reduced[role as keyof typeof ownerCases];expect(missing(reduced)).toEqual([role]);}});

it("#3058 optional references use canonical assignability at whole operands only",()=>{
 const optional=query("const Result:number?=Ma|ybe");
 expect(optional?.candidates.filter(row=>row.kind==="binding").map(row=>row.label)).toContain("Maybe");
 expect(insertAndCheck("const Result:number?=Ma|ybe","Maybe")).toContain("const Result:number?=Maybe");
 expect(query("const Result:number?=Co|unt+1")?.candidates.filter(row=>row.kind==="binding").map(row=>row.label)).not.toContain("Maybe");
 const coalesce=query("const Result:number=Ma|ybe??0");
 expect(coalesce?.candidates.filter(row=>row.kind==="binding").map(row=>row.label)).toEqual(["Maybe"]);
 const required=query("const Result:number=|Count");
 expect(required?.candidates.filter(row=>row.kind==="binding").map(row=>row.label)).not.toContain("Maybe");
 const nested=query("module M(width:number?) {\n const Input:number=2\n text T=label(text:\"${round(In|put)}\",anchor:none,size:1)\n}");
 expect(nested?.candidates.filter(row=>row.kind==="binding").map(row=>row.label)).toContain("Input");
 expect(nested?.candidates.filter(row=>row.kind==="binding").map(row=>row.label)).not.toContain("width");
 const arg=query("module M(width:number?) {\n}\ninstance I=M(width:Ma|ybe)");
 expect(arg?.candidates.filter(row=>row.kind==="binding").map(row=>row.label)).toContain("Maybe");
 expect(insertAndCheck("module M(width:number?) {\n}\ninstance I=M(width:Ma|ybe)","Maybe")).toContain("instance I=M(width:Maybe)");
});
