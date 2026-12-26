import {expect,it} from "vitest";
import type {DslModuleExportEntry,DslStatement} from "./dslTypes";
import type {DslCompletionContext} from "./dslCompletionContext";
import type {OutputLayerSelector} from "../model/cadDocumentTypes";
import {compileDslDocument,parseDslSnapshot,queryDslCompletion,queryDslDefinition,dslCompletionInsertionTextFor} from "../index";
type ExportLayerToken=Extract<keyof DslModuleExportEntry,`${string}ayerKeywordSpan`>;
const exportTokens={publicLayerKeywordSpan:"public family",layerKeywordSpan:"typed target"} as const satisfies Record<ExportLayerToken,string>;
type OutputKind=Exclude<OutputLayerSelector["kind"],undefined>|"reference";
const outputKinds={allByName:"name-wide, not declaration",reference:"exact Layer declaration or public instance slot"} as const satisfies Record<OutputKind,string>;
type ApplicableContext=Extract<NonNullable<DslCompletionContext>["kind"],`${string}Layer${string}`|`layer${string}`>;
const contexts={publicLayerMember:"public instance selection",exportLayerTarget:"export RHS terminal",layerReference:"simple declaration only",layerVisibilityOperand:"retired"} as const satisfies Record<ApplicableContext,string>;
type OutputFamily=Extract<DslStatement["kind"],"print"|"svg">;
const outputFamilies={print:"paper",svg:"margin"} as const satisfies Record<OutputFamily,string>;
type ReferenceRole="rootAbsolute"|"namespaceQualified"|"publicInstance";
const referenceRoles={rootAbsolute:"root declaration",namespaceQualified:"nested declaration",publicInstance:"public receiver"} as const satisfies Record<ReferenceRole,string>;
type Witness=`context:${ApplicableContext}`|`export:${ExportLayerToken}`|`output:${OutputFamily}:${Exclude<OutputKind,"reference">}`|`output:${OutputFamily}:reference:${ReferenceRole}`;
const expectedCases:Witness[]=[
 ...Object.keys(contexts).map(key=>`context:${key}` as Witness),
 ...Object.keys(exportTokens).map(key=>`export:${key}` as Witness),
 ...Object.keys(outputFamilies).flatMap(family=>Object.keys(outputKinds).flatMap(kind=>kind==="reference"
  ?Object.keys(referenceRoles).map(role=>`output:${family}:reference:${role}` as Witness)
  :[`output:${family}:${kind}` as Witness]))
];
const root=["nui 1","layer Outline","namespace Detail {","layer Outline","}","module M() {","namespace Inner {","layer Outline","point Mark in Outline=coordinate(x:1,y:1)","}","export {layer seam:layer Inner::Outline,Mark:Inner::Mark}","}","instance A=M()","instance B=M()","group Parts=[A.Mark,B.Mark]","layout L {","place Parts(at:(0,0))","}"].join("\n");
const output=(family:OutputFamily,selector:string)=>root+"\n"+(family==="svg"?`svg S(layout:L,layers:[${selector}],margin:0)`:`print S(layout:L,layers:[${selector}],paper:a4,overlap:10)`);
type Fixture={marked:string;category?:ApplicableContext;labels:readonly string[];output?:OutputFamily;target?:"rootAbsolute"|"namespaceQualified"|"publicInstance"|"allByName";declLine?:number;token?:string};
const actualCases={
 "context:exportLayerTarget":{marked:root.replace("layer Inner::Outline,","layer Inner::O|utline,"),category:"exportLayerTarget",labels:["Outline"],declLine:8,token:"Outline"},
 "context:publicLayerMember":{marked:output("svg","A.se|am"),category:"publicLayerMember",labels:["seam"],output:"svg",target:"publicInstance",token:"seam"},
 "context:layerReference":{marked:output("svg","::Ou|tline"),labels:[],output:"svg",target:"rootAbsolute"},
 "context:layerVisibilityOperand":{marked:root+"\nlayer A.se|am(visible:true)",labels:[]},
 "export:publicLayerKeywordSpan":{marked:root.replace("layer seam:","layer se|am:"),labels:[]},
 "export:layerKeywordSpan":{marked:root.replace("layer Inner::Outline,","layer Inner::Ou|tline,"),category:"exportLayerTarget",labels:["Outline"],declLine:8,token:"Outline"},
 "output:svg:allByName":{marked:output("svg","all Ou|tline"),labels:[],output:"svg",target:"allByName"},
 "output:print:allByName":{marked:output("print","all Ou|tline"),labels:[],output:"print",target:"allByName"},
 "output:svg:reference:rootAbsolute":{marked:output("svg","::Ou|tline"),labels:[],output:"svg",target:"rootAbsolute"},
 "output:print:reference:rootAbsolute":{marked:output("print","::Ou|tline"),labels:[],output:"print",target:"rootAbsolute"},
 "output:svg:reference:namespaceQualified":{marked:output("svg","Detail::Ou|tline"),labels:[],output:"svg",target:"namespaceQualified"},
 "output:print:reference:namespaceQualified":{marked:output("print","Detail::Ou|tline"),labels:[],output:"print",target:"namespaceQualified"},
 "output:svg:reference:publicInstance":{marked:output("svg","A.se|am"),category:"publicLayerMember",labels:["seam"],output:"svg",target:"publicInstance",token:"seam"},
 "output:print:reference:publicInstance":{marked:output("print","B.se|am"),category:"publicLayerMember",labels:["seam"],output:"print",target:"publicInstance",token:"seam"}
} as const satisfies Record<Witness,Fixture>;
const missing=(table:Partial<Record<Witness,Fixture>>)=>expectedCases.filter(key=>!Object.hasOwn(table,key));
it("#3062 canonical export tokens, output selector kinds and owner fixtures",()=>{
 expect(exportTokens).toEqual({publicLayerKeywordSpan:"public family",layerKeywordSpan:"typed target"});
 expect(outputKinds).toEqual({allByName:"name-wide, not declaration",reference:"exact Layer declaration or public instance slot"});
 expect(contexts.layerVisibilityOperand).toBe("retired");
 expect(missing(actualCases)).toEqual([]);expect(Object.keys(actualCases).sort()).toEqual([...expectedCases].sort());
});
it("#3062 execute each classified witness and recompile admitted candidates",()=>{
 for(const [owner,fixture] of Object.entries(actualCases) as [Witness,Fixture][]){
  const {marked}=fixture,normalizedSource=marked.replace("|",""),position=marked.indexOf("|"),source={normalizedSource,sourceRevision:1};
  const preparsed=parseDslSnapshot(source,true,true),compiled=compileDslDocument(normalizedSource,{preparsed,assignedStatementIds:new Map(preparsed.statements.map((_,i)=>[i,`3062-gate:${i}`]))});
  const result=queryDslCompletion({source,semantic:{sourceRevision:1,compiled},position}),layers=result?.candidates.filter(c=>c.kind==="layer")??[];
  expect(layers.map(c=>c.label),owner).toEqual(fixture.labels);
  if(fixture.category){
   expect(compiled.diagnostics.filter(d=>d.severity==="error"),owner).toEqual([]);expect(result?.category,owner).toBe(fixture.category);
   const range=result!.replacementRange;expect(normalizedSource.slice(range.from,range.to),owner).toBe(fixture.token);
   const edited=normalizedSource.slice(0,range.from)+dslCompletionInsertionTextFor(layers[0]!,result!.category,range,normalizedSource)+normalizedSource.slice(range.to);expect(edited,owner).toBe(normalizedSource);
   const afterSource={normalizedSource:edited,sourceRevision:2},afterParsed=parseDslSnapshot(afterSource,true,true);
   const after=compileDslDocument(edited,{preparsed:afterParsed,assignedStatementIds:new Map(afterParsed.statements.map((_,i)=>[i,`3062-after:${i}`]))});
   expect(after.diagnostics.filter(d=>d.severity==="error"),owner).toEqual([]);
   if(fixture.declLine){
    const expected=edited.split("\n").slice(0,fixture.declLine-1).reduce((sum,row)=>sum+row.length+1,0)+edited.split("\n")[fixture.declLine-1]!.indexOf("Outline");
    expect(queryDslDefinition({source:afterSource,semantic:{sourceRevision:2,compiled:after},position:range.from+1})?.declarationRange,owner).toEqual({from:expected,to:expected+7});
   }
  }
  if(fixture.output){
   const selectors=(fixture.output==="svg"?compiled.document?.svgOutputs[0]:compiled.document?.printOutputs[0])?.layers;
   expect(selectors,owner).toHaveLength(1);
   const selector=selectors![0]!;
   if(fixture.target==="allByName")expect(selector,owner).toMatchObject({kind:"allByName",name:"Outline"});
   if(fixture.target==="rootAbsolute"||fixture.target==="namespaceQualified"){
    const expected=compiled.sourceLexicalNamespace!.layerDeclarations.find(row=>row.statement.line===(fixture.target==="rootAbsolute"?2:4))!;
    expect(selector.identity,owner).toBe(expected.statementId);expect(selector.publicLayer,owner).toBeUndefined();
   }
   if(fixture.target==="publicInstance"){
    const receiver=compiled.sourceLexicalNamespace!.allDeclarations.find(row=>row.kind==="moduleInstance"&&row.name===(fixture.output==="svg"?"A":"B"))!;
    expect(selector.publicLayer,owner).toMatchObject({slotName:"seam",receiverStatementId:receiver.statementId});
   }
  }
 }
});
it("#3062 individual fixture deletion is detected by canonical context/selector census",()=>{
 for(const key of expectedCases){const cases:Partial<Record<Witness,Fixture>>={...actualCases};delete cases[key];expect(missing(cases)).toEqual([key]);}
});
