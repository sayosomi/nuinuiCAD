import {expect,it} from "vitest";
import type {ScalarExpressionType} from "../scalars/types";
import type {ScalarExpressionCompletionContext} from "../scalars/scalarExpressionPositionClassifier";
import type {ScalarExpressionAst} from "../scalars/expressionAst";
import type {DslCompletionContext} from "./dslCompletionContext";
import {compileDslDocument,createNuiLanguageSession,parseDslSnapshot} from "../index";
const scalarTypes={number:["Count"],string:["Caption"],boolean:["Flag"],choice:["Side"],optional:["Count","Maybe"]} as const satisfies Record<ScalarExpressionType["kind"],readonly string[]>;
const expressionRoles={argumentName:"labels only",operand:"compatible names",operator:"operators only"} as const satisfies Record<ScalarExpressionCompletionContext["kind"],string>;
const contexts={layerReference:"layer",layerVisibilityOperand:"retired",publicLayerMember:"layer",exportLayerTarget:"layer",knotArgument:"label",transformCopyArgument:"label",keyword:"keyword",construction:"geometry",argument:"label",parameter:"scalar or geometry parameter",elementParameter:"member property",declaredType:"type",typedInitializer:"scalar expression",geometryValueInitializer:"geometry",recordInitializer:"record",geometryArrayValue:"geometry collection",conditionExpression:"scalar expression",numericLiteralOption:"literal",propertyScalarValue:"scalar expression",templateHole:"scalar expression",moduleCallee:"callee",moduleParameterType:"type",moduleArgumentLabel:"label",moduleArgumentValue:"scalar or typed argument",moduleQualifiedMember:"qualified member",moduleReference:"module reference",transformationTarget:"geometry",transformationAs:"stage",transformationStageName:"stage",transformationStageReference:"geometry",modifierReference:"style",modifierProperty:"style",modifierValue:"style"} as const satisfies Record<NonNullable<DslCompletionContext>["kind"],string>;
const common=["nui 1","const Count:number=2",'const Caption:string="hello"',"const Flag:boolean=true","const Maybe:number?=none","const MaybeText:string?=none","const Side:choice(left,right)=@left"].join("\n");
const typeCases={number:"const Result:number=|Count",string:"const Result:string=|Caption",boolean:"const Result:boolean=|Flag",choice:"const Result:choice(left,right)=|Side",optional:"const Result:number?=|Maybe"} as const satisfies Record<keyof typeof scalarTypes,string>;
const ownerCases={typedInitializer:{text:"const Result:number=|Count",labels:["Count"]},conditionExpression:{text:"if (|Flag) {\npoint X=coordinate(x:0,y:0)\n}",labels:["Flag"]},templateHole:{text:'text T=label(text:"${|Count}",anchor:none,size:1)',labels:["Count","Caption","Flag"]},moduleArgumentValue:{text:"module M(width:number) {\n}\ninstance I=M(width:|Count)",labels:["Count"]},parameter:{text:'text T=label(text:"x",anchor:none,size:Co|unt)',labels:["Count"]},propertyScalarValue:{text:"text T=label(text:Ca|ption,anchor:none,size:1)",labels:["Caption"]}} as const;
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
// Canonical AST role classification makes nested/optional witnesses part of
// the same executable gate as the top-level completion contexts.
const astRoles={
 numberLiteral:"literal",stringLiteral:"literal",booleanLiteral:"literal",noneLiteral:"literal",unresolvedChoiceLiteral:"choice literal",
 reference:["directOptional","required","optionalModuleArgument"],
 group:["groupedOptional","groupedCoalesce","groupedModuleArgument","groupedModuleBody"],
 binary:["arithmetic","coalesce","numericCompareCoalesce","stringCompareCoalesce","lexicalRhsCoalesce","templateDirectCoalesce","wrongTypedLeft","partialCoalesce"],call:["nestedCoalesce","nestedRequired","nestedModuleArgument","nestedGroupedTemplate"],
 unary:"operator operand covered by expression classifier",referenceAccess:"member role owned separately",collectionIndex:"collection selector owned separately",
 geometryProperty:"geometry property owned separately",recordFieldCollectionIndex:"record selector owned separately",optionalMember:"member role owned separately",
 pointOffset:"geometry calculation owner",valueIf:["conditionalValue","conditionalCoalesceThen","conditionalCoalesceElse","conditionalStringCoalesce"],valueMatch:["matchedValue"]
} as const satisfies Record<ScalarExpressionAst["kind"],string|readonly string[]>;
const operandCases={
 directOptional:{text:"const Result:number?=Ma|ybe",allow:["Maybe"],deny:[],insert:"Maybe"},
 required:{text:"const Result:number=Co|unt",allow:["Count"],deny:["Maybe"],insert:"Count"},
 groupedOptional:{text:"const Result:number?=(Ma|ybe)",allow:["Maybe"],deny:[],insert:"Maybe"},
 groupedCoalesce:{text:"const Result:number=(Ma|ybe??0)",allow:["Maybe"],deny:["Count"],insert:"Maybe"},
 arithmetic:{text:"const Result:number?=Co|unt+1",allow:["Count"],deny:["Maybe"],insert:"Count"},
 coalesce:{text:"const Result:number=Ma|ybe??0",allow:["Maybe"],deny:["Count","MaybeText"],insert:"Maybe"},
 numericCompareCoalesce:{text:"const Result:boolean=(Ma|ybe??0)>0",allow:["Maybe"],deny:["MaybeText","Count","Flag"],insert:"Maybe"},
 stringCompareCoalesce:{text:'const Result:boolean=(MaybeT|ext??"x")=="hi"',allow:["MaybeText"],deny:["Maybe","Caption","Flag"],insert:"MaybeText"},
 lexicalRhsCoalesce:{text:"const Result:boolean=(Ma|ybe??Count)>0",allow:["Maybe"],deny:["MaybeText","Count","Flag"],insert:"Maybe"},
 wrongTypedLeft:{text:"const Result:boolean=(MaybeT|ext??Count)>0",allow:["Maybe"],deny:["MaybeText","Count"],insert:"Maybe",expected:"const Result:boolean=(Maybe??Count)>0"},
 partialCoalesce:{text:"const Result:boolean=(Ma|??Count)>0",allow:["Maybe"],deny:["MaybeText","Count"],insert:"Maybe",expected:"const Result:boolean=(Maybe??Count)>0"},
 templateDirectCoalesce:{text:'text T=label(text:"${(Ma|ybe??0)}",anchor:none,size:1)',allow:["Maybe"],deny:["MaybeText","Count","Caption"],insert:"Maybe"},
 nestedCoalesce:{text:"const Result:number=round(Ma|ybe??0)",allow:["Maybe"],deny:["Count"],insert:"Maybe"},
 nestedRequired:{text:'module M(width:number?) {\n const Input:number=2\n text T=label(text:"${round(In|put)}",anchor:none,size:1)\n}',allow:["Input"],deny:["width"],insert:"Input"},
 optionalModuleArgument:{text:"module M(width:number?) {\n}\ninstance I=M(width:Ma|ybe)",allow:["Maybe"],deny:[],insert:"Maybe"},
 groupedModuleArgument:{text:"module M(width:number?) {\n}\ninstance I=M(width:(Ma|ybe))",allow:["Maybe"],deny:[],insert:"Maybe"},
 nestedModuleArgument:{text:"module M(width:number?) {\n}\ninstance I=M(width:round(Co|unt))",allow:["Count"],deny:["Maybe"],insert:"Count"},
 groupedModuleBody:{text:"module M(width:number?) {\n const Result:number?=(wi|dth)\n}\ninstance I=M()",allow:["width"],deny:["Maybe"],insert:"width"},
 conditionalCoalesceThen:{text:"const Result:number=(if (Flag) { Ma|ybe } else { Maybe })??0",allow:["Maybe"],deny:["MaybeText","Count"],insert:"Maybe"},
 conditionalCoalesceElse:{text:"const Result:number=(if (Flag) { Maybe } else { Ma|ybe })??0",allow:["Maybe"],deny:["MaybeText","Count"],insert:"Maybe"},
 conditionalStringCoalesce:{text:"const Result:string=(if (Flag) { MaybeT|ext } else { MaybeText })??Caption",allow:["MaybeText"],deny:["Maybe","Caption"],insert:"MaybeText"},
 conditionalValue:{text:"const Result:number?=if (Flag) { Ma|ybe } else { Count }",allow:["Maybe"],deny:["Flag"],insert:"Maybe"},
 matchedValue:{text:"const Result:number?=match Side { @left => Ma|ybe @right => Count }",allow:["Maybe"],deny:["Side"],insert:"Maybe"},
 nestedGroupedTemplate:{text:'text T=label(text:"${round((Ma|ybe??0))}",anchor:none,size:2)',allow:["Maybe"],deny:["Count","MaybeText"],insert:"Maybe"}
} as const;
const requiredOperands=Object.values(astRoles).flatMap(roles=>typeof roles==="string"?[]:[...roles]);
const missingOperands=(table:Partial<typeof operandCases>)=>requiredOperands.filter(role=>!Object.hasOwn(table,role));

it("#3058 canonical scalar types, contexts and nested operands have executable witnesses",()=>{
 expect(expressionRoles).toEqual({argumentName:"labels only",operand:"compatible names",operator:"operators only"});
 expect(missing(ownerCases)).toEqual([]);expect(missingOperands(operandCases)).toEqual([]);
 for(const [kind,fixture] of Object.entries(typeCases)){
  const res=query(fixture);
  expect(res?.candidates.filter(row=>row.kind==="binding").map(row=>row.label).sort(),kind).toEqual([...scalarTypes[kind as keyof typeof scalarTypes]].sort());
 }
 for(const [kind,fixture] of Object.entries(ownerCases)){
  const res=query(fixture.text);expect(res?.category,kind).toBe(kind);
  expect(res?.candidates.filter(row=>row.kind==="binding").map(row=>row.label).sort(),kind).toEqual([...fixture.labels].sort());
  if(kind==="parameter"||kind==="propertyScalarValue"){const raw=queryInput(fixture.text).raw;expect(insertAndCheck(fixture.text,fixture.labels[0]),kind).toBe(raw);}
 }
 for(const [kind,fixture] of Object.entries(operandCases)){
  const names=query(fixture.text)?.candidates.filter(row=>row.kind==="binding").map(row=>row.label);
  for(const name of fixture.allow)expect(names,kind).toContain(name);
  for(const name of fixture.deny)expect(names,kind).not.toContain(name);
  expect(insertAndCheck(fixture.text,fixture.insert),kind).toBe("expected" in fixture?common+"\n"+fixture.expected:queryInput(fixture.text).raw);
 }
 expect(query("const Result:number=Count |")?.candidates.filter(row=>row.kind==="binding")??[]).toEqual([]);
});
it("#3058 removal of any actual owner or nested/optional operand witness fails coverage",()=>{
 for(const role of requiredOwners){
  const reduced:Partial<typeof ownerCases>={...ownerCases};delete reduced[role as keyof typeof ownerCases];
  expect(missing(reduced)).toEqual([role]);
 }
 for(const role of requiredOperands){
  const reduced:Partial<typeof operandCases>={...operandCases};delete reduced[role as keyof typeof operandCases];
  expect(missingOperands(reduced)).toEqual([role]);
 }
});

it("#3058 complete scalar operand type, incompatible result and token-start safety",()=>{
 for(const [marked,allow,deny] of [
  ["const Result:number?=if (Fl|ag) { Count } else { Count }","Flag","Count"],
  ["const Result:boolean=(Maybe??Count)==Co|unt","Count","Flag"],
  ["const Result:number=|Count","Count","Flag"],
  ["module M(width:number) {\n}\ninstance I=M(width:|Count)","Count","Flag"]
 ] as const){const r=query(marked);expect(r?.candidates.filter(x=>x.kind==="binding").map(x=>x.label),marked).toContain(allow);expect(r?.candidates.filter(x=>x.kind==="binding").map(x=>x.label),marked).not.toContain(deny);expect(insertAndCheck(marked,allow)).toBe(queryInput(marked).raw);}
 const vacant=query("const Result:number?=if (|) { Count } else { Count }")?.candidates.filter(x=>x.kind==="binding").map(x=>x.label);
 expect(vacant).toContain("Flag");expect(vacant).not.toContain("Count");
 const localVacant=query("module M(flag:boolean, count:number) {\nconst Result:number?=if (|) { count } else { count }\n}")?.candidates.filter(x=>x.kind==="binding").map(x=>x.label);
 expect(localVacant).toContain("flag");expect(localVacant).not.toContain("count");
 expect(query('const Result:number=MaybeT|ext??"s"')?.candidates.filter(x=>x.kind==="binding")).toEqual([]);
 expect(query("module M(width:number) {\n}\ninstance I=M(width:Count |)")?.candidates.filter(x=>x.kind==="binding")??[]).toEqual([]);
});

it("#3058 excludes semantically invalid Module-local binding",()=>{
 const value=query('module M(){\nconst Good:number=2\nconst Invalid:number="not number"\nconst Result:number=|Good\n}');
 const names=value?.candidates.filter(x=>x.kind==="binding").map(x=>x.label);
 expect(names).toContain("Good");
 expect(names).not.toContain("Invalid");
});

it("#3058 canonical mixed-operand type proofs and vacant required/optional scalar declarations",()=>{
 const mixed=[
  ["point P=coordinate(x:0,y:0)\nconst Result:boolean=(P#x==Co|unt)","Count","Flag"],
  ["point P=coordinate(x:0,y:0)\nconst Result:number=if (Fl|ag) {P#x} else {Count}","Flag","Count"],
  ["module M(width:boolean) {\n}\npoint P=coordinate(x:0,y:0)\ninstance I=M(width:P#x==Co|unt)","Count","Flag"],
  ["point P=coordinate(x:0,y:0)\ntext T=label(text:\"${P#x+Co|unt}\",anchor:none,size:1)","Count","Flag"]
 ] as const;
 for(const [marked,allow,deny] of mixed){const labels=query(marked)?.candidates.filter(row=>row.kind==="binding").map(row=>row.label);expect(labels,marked).toContain(allow);expect(labels,marked).not.toContain(deny);expect(insertAndCheck(marked,allow)).toBe(queryInput(marked).raw);}
 expect(insertAndCheck('text T=label(text:"${Fl|ag}",anchor:none,size:1)',"Flag")).toContain("${Flag}");
 for(const [marked,allow] of [["const Result:number?=|","Maybe"],["const Result:boolean=|","Flag"],["const Result:string=|","Caption"],["module M(width:number?) {\nconst Result:number?=|\n}","width"],["const Result:number=|??0","Maybe"]] as const){
  expect(query(marked)?.candidates.filter(row=>row.kind==="binding").map(row=>row.label),marked).toContain(allow);
 }
});

it("#3058 exact template comparisons and vacant mixed geometry operands",()=>{
 const base="point P=coordinate(x:0,y:0)\n";
 const template=base+'text T=label(text:"${P#x==Co|unt}",anchor:none,size:1)';
 const names=query(template)?.candidates.filter(row=>row.kind==="binding").map(row=>row.label)??[];expect(names).toContain("Count");expect(names).not.toContain("Flag");expect(names).not.toContain("Caption");for(const name of names)insertAndCheck(template,name);
 for(const [marked,allow,deny] of [
  ["const Result:number=if (|) {P#x} else {Count}","Flag","Count"],
  ["const Result:number=if (Flag) {P#x} else {|}","Count","Flag"],
  ["const Result:number=if (P#x==|) {Count} else {Count}","Count","Flag"],
  ["const Result:number=|??P#x","Maybe","Count"],
  ["const Result:boolean=P#x==|","Count","Flag"],
  ["const Result:boolean=|==P#x","Count","Flag"],
  ["const Result:boolean=if (Flag) {Count==P#x} else {|}","Flag","Count"]
 ] as const){const names=query(base+marked)?.candidates.filter(row=>row.kind==="binding").map(row=>row.label);expect(names,marked).toContain(allow);expect(names,marked).not.toContain(deny);}
});

it("#3058 vacant mixed operands in uninstantiated Module definitions",()=>{
 const cases=[
  ["const Result:number=if (|) {Q#x} else {count}","flag","count"],
  ["const Result:boolean=Q#x==|","count","flag"],
  ["const Result:boolean=|==Q#x","count","flag"],
  ["const Result:number=if (flag) {Q#x} else {|}","count","flag"]
 ] as const;
 for(const [expression,allow,deny] of cases){
  const marked="module M(flag:boolean,count:number) {\npoint Q=coordinate(x:0,y:0)\n"+expression+"\n}";
  const names=query(marked)?.candidates.filter(row=>row.kind==="binding").map(row=>row.label);
  expect(names,marked).toContain(allow);expect(names,marked).not.toContain(deny);insertAndCheck(marked,allow);
 }
});
