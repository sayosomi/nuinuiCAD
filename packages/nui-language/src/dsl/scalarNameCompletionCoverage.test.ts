import {expect,it} from "vitest";
import type {ScalarType} from "../scalars/types";
import type {ScalarExpressionCompletionContext} from "../scalars/scalarExpressionPositionClassifier";
import type {DslCompletionContext} from "./dslCompletionContext";
import {createNuiLanguageSession} from "../index";
const scalarTypes={number:"Count",string:"Caption",boolean:"Flag",choice:"Side"} as const satisfies Record<ScalarType["kind"],string>;
const expressionRoles={argumentName:"labels only",operand:"compatible names",operator:"operators only"} as const satisfies Record<ScalarExpressionCompletionContext["kind"],string>;
const contexts={layerReference:"layer",layerVisibilityOperand:"retired",publicLayerMember:"layer",exportLayerTarget:"layer",knotArgument:"label",transformCopyArgument:"label",keyword:"keyword",construction:"geometry",argument:"label",parameter:"typed parameter",elementParameter:"member property",declaredType:"type",typedInitializer:"scalar expression",geometryValueInitializer:"geometry",recordInitializer:"record",geometryArrayValue:"geometry collection",conditionExpression:"scalar expression",numericLiteralOption:"literal",propertyScalarValue:"scalar expression",templateHole:"scalar expression",moduleCallee:"callee",moduleParameterType:"type",moduleArgumentLabel:"label",moduleArgumentValue:"typed parameter",moduleQualifiedMember:"qualified member",moduleReference:"module reference",transformationTarget:"geometry",transformationAs:"stage",transformationStageName:"stage",transformationStageReference:"geometry",modifierReference:"style",modifierProperty:"style",modifierValue:"style"} as const satisfies Record<NonNullable<DslCompletionContext>["kind"],string>;
const common=["nui 1","const Count:number=2",'const Caption:string="hello"',"const Flag:boolean=true","const Side:choice(left,right)=@left"].join("\n");
const typeCases={number:"const Result:number=|Count",string:"const Result:string=|Caption",boolean:"const Result:boolean=|Flag",choice:"const Result:choice(left,right)=|Side"} as const satisfies Record<keyof typeof scalarTypes,string>;
const ownerCases={typedInitializer:{text:"const Result:number=|Count",labels:["Count"]},conditionExpression:{text:"if (|Flag) {\npoint X=coordinate(x:0,y:0)\n}",labels:["Flag"]},templateHole:{text:'text T=label(text:"${|Count}",anchor:none,size:1)',labels:["Count","Caption"]},moduleArgumentValue:{text:"module M(width:number) {\n}\ninstance I=M(width:|Count)",labels:["Count"]},parameter:{text:"point X=coordinate(x:|Count,y:0)",labels:["Count"]}} as const;
const requiredOwners=["typedInitializer","conditionExpression","templateHole","moduleArgumentValue","parameter"] as const;
const missing=(table:Partial<typeof ownerCases>)=>requiredOwners.filter(role=>!Object.hasOwn(table,role));
const query=(marked:string)=>{const raw=common+"\n"+marked.replace("|",""),position=common.length+1+marked.indexOf("|");return createNuiLanguageSession(raw,{stagedRootScalarReferenceRoles:true}).completion(position);};
it("#3058 canonical scalar types and context classification have independent executable type and role witnesses",()=>{
 expect(expressionRoles).toEqual({argumentName:"labels only",operand:"compatible names",operator:"operators only"});expect(contexts.typedInitializer).toBe("scalar expression");expect(missing(ownerCases)).toEqual([]);
 for(const [kind,fixture] of Object.entries(typeCases)){const res=query(fixture);expect(res?.candidates.filter(row=>row.kind==="binding").map(row=>row.label),kind).toEqual([scalarTypes[kind as keyof typeof scalarTypes]]);}
 for(const [kind,fixture] of Object.entries(ownerCases)){const res=query(fixture.text);expect(res?.candidates.filter(row=>row.kind==="binding").map(row=>row.label).sort(),kind).toEqual([...fixture.labels].sort());}
 expect(query("const Result:number=Count |")?.candidates.filter(row=>row.kind==="binding")??[]).toEqual([]);
});
it("#3058 removed executable role fixture cannot pass the coverage gate",()=>{for(const role of requiredOwners){const reduced:Partial<typeof ownerCases>={...ownerCases};delete reduced[role];expect(missing(reduced)).toEqual([role]);}});
