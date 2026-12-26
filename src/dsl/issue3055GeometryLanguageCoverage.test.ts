import { expect,it } from "vitest";
import {
 compileDslDocument,parseDslSnapshot,queryDslCompletion,queryDslDefinition,queryDslGeometryHoverTarget,
 queryDslGeometryHoverDeclarationRange,dslCompletionInsertionTextFor,geometryConstructionReferenceInventory,
 elementTypeCategories,isSupportedNamedGeometry,sourceOwnerByRuntimeElementId,type CadElement,type CadElementType,type DslGeometryReferenceKind,type CadElementCategory
} from "@nuinuicad/nui-language";
import { createDslHoverQueryView } from "@nuinuicad/nui-language/workspace";

const compile=(raw:string,revision=7)=>{
 const source={normalizedSource:raw,sourceRevision:revision},parsed=parseDslSnapshot(source,true,true);
 const compiled=compileDslDocument(raw,{preparsed:parsed,sourceRevision:revision,stagedRootScalarReferenceRoles:true,
  assignedStatementIds:new Map(parsed.statements.map((_,index)=>[index,"3055:"+index]))});
 return {source,compiled,semantic:{compiled,sourceRevision:revision}};
};
const prelude=["nui 1","point A=coordinate(x:0,y:0)","point B=coordinate(x:20,y:0)","point C=coordinate(x:20,y:20)",
 "line Rail=segment(start:A,end:B)","line Side=segment(start:B,end:C)","curve Curve=bezier(start:A,end:B,startLength:2,endLength:2)",
 "arc Circle=arc(center:A,radius:3,start:0,end:90)","arc Circle2=arc(center:B,radius:3,start:0,end:180)"].join("\n");

type RoleFixture={id:string;statement:string;arg:string;operand:string;expected:string;role:string};
// Each row explicitly identifies the authored operand and the independently
// chosen declaration. No runtime ID is inferred from the current geometry list.
const roleFixtures:RoleFixture[]=[
 {id:"point.from.source",statement:"point P=from(source: A)",arg:"source",operand:"A",expected:"B",role:"point"},
 {id:"point.offset.from",statement:"point P=offset(from: A,dx:1,dy:2)",arg:"from",operand:"A",expected:"B",role:"point"},
 {id:"point.polar.from",statement:"point P=polar(from: A,angle:30,distance:2)",arg:"from",operand:"A",expected:"B",role:"point"},
 {id:"point.between.start",statement:"point P=between(start: A,end: C,ratio:0.5)",arg:"start",operand:"A",expected:"B",role:"point"},
 {id:"point.between.end",statement:"point P=between(start: A,end: C,ratio:0.5)",arg:"end",operand:"C",expected:"B",role:"point"},
 {id:"point.onLine.from",statement:"point P=onLine(from: Rail#start,distance:2)",arg:"from",operand:"Rail#start",expected:"Side#start",role:"endpoint"},
 {id:"point.intersection.line1",statement:"point P=intersection(line1: Rail,line2: Side)",arg:"line1",operand:"Rail",expected:"Curve",role:"path"},
 {id:"point.intersection.line2",statement:"point P=intersection(line1: Rail,line2: Side)",arg:"line2",operand:"Side",expected:"Curve",role:"path"},
 {id:"point.tangentOffset.line",statement:"point P=tangentOffset(line: Curve,base: A,angle:30,distance:2)",arg:"line",operand:"Curve",expected:"Rail",role:"path"},
 {id:"point.tangentOffset.base",statement:"point P=tangentOffset(line: Curve,base: A,angle:30,distance:2)",arg:"base",operand:"A",expected:"B",role:"point"},
 {id:"point.bezierExtremePoint.source",statement:"point P=bezierExtremePoint(source: Curve,segmentIndex:0,direction:10)",arg:"source",operand:"Curve",expected:"Curve",role:"path"},
 {id:"point.bezierBulgePoint.source",statement:"point P=bezierBulgePoint(source: Curve,segmentIndex:0)",arg:"source",operand:"Curve",expected:"Curve",role:"path"},
 {id:"line.segment.start",statement:"line P=segment(start: A,end: C)",arg:"start",operand:"A",expected:"B",role:"point"},
 {id:"line.segment.end",statement:"line P=segment(start: A,end: C)",arg:"end",operand:"C",expected:"B",role:"point"},
 {id:"line.from.source",statement:"line P=from(source: Rail)",arg:"source",operand:"Rail",expected:"Side",role:"line"},
 {id:"line.polar.start",statement:"line P=polar(start: A,angle:30,length:2)",arg:"start",operand:"A",expected:"B",role:"point"},
 {id:"line.commonTangent.first",statement:"line P=commonTangent(first: Circle,second: Circle2,kind:@external,side:@left)",arg:"first",operand:"Circle",expected:"Circle",role:"path"},
 {id:"line.commonTangent.second",statement:"line P=commonTangent(first: Circle,second: Circle2,kind:@external,side:@left)",arg:"second",operand:"Circle2",expected:"Circle2",role:"path"},
 {id:"line.offset.sources",statement:"line P=offset(sources: [Rail],distance:2,side:@left)",arg:"sources",operand:"Rail",expected:"Side",role:"path-list"},
 {id:"line.join.paths",statement:"line P=join(paths: [Rail, Side])",arg:"paths",operand:"Rail",expected:"Curve",role:"path-list"},
 {id:"line.polyline.points",statement:"line P=polyline(points: [A, C])",arg:"points",operand:"A",expected:"B",role:"point-list"},
 {id:"line.split.source",statement:"line P=split(source: Rail,at: B)",arg:"source",operand:"Rail",expected:"Rail",role:"path"},
 {id:"line.split.at",statement:"line P=split(source: Rail,at: B)",arg:"at",operand:"B",expected:"A",role:"point"},
 {id:"line.mirrorCopy.axis1",statement:"line P=mirrorCopy(axis1: A,axis2: C,baseLines: [Rail])",arg:"axis1",operand:"A",expected:"B",role:"point"},
 {id:"line.mirrorCopy.axis2",statement:"line P=mirrorCopy(axis1: A,axis2: C,baseLines: [Rail])",arg:"axis2",operand:"C",expected:"B",role:"point"},
 {id:"line.mirrorCopy.baseLines",statement:"line P=mirrorCopy(axis1: A,axis2: C,baseLines: [Rail])",arg:"baseLines",operand:"Rail",expected:"Side",role:"path-list"},
 {id:"path.from.source",statement:"path P=from(source: Rail)",arg:"source",operand:"Rail",expected:"Curve",role:"path"},
 {id:"curve.bezier.start",statement:"curve P=bezier(start: A,end: C)",arg:"start",operand:"A",expected:"B",role:"point"},
 {id:"curve.bezier.end",statement:"curve P=bezier(start: A,end: C)",arg:"end",operand:"C",expected:"B",role:"point"},
 {id:"curve.bezier.intermediates",statement:"curve P=bezier(start:A,end:C,intermediates:[knot(point: A,angle:0,incoming:2,outgoing:2)])",arg:"point",operand:"A",expected:"B",role:"knot"},
 {id:"arc.arc.center",statement:"arc P=arc(center: A,radius:2,start:0,end:90)",arg:"center",operand:"A",expected:"B",role:"point"},
 {id:"arc.through.point1",statement:"arc P=through(point1: A,point2: B,point3: C)",arg:"point1",operand:"A",expected:"A",role:"point"},
 {id:"arc.through.point2",statement:"arc P=through(point1: A,point2: B,point3: C)",arg:"point2",operand:"B",expected:"B",role:"point"},
 {id:"arc.through.point3",statement:"arc P=through(point1: A,point2: B,point3: C)",arg:"point3",operand:"C",expected:"C",role:"point"},
 {id:"arc.corner.end1",statement:"arc P=corner(end1: Rail#end,end2: Side#start,radius:2)",arg:"end1",operand:"Rail#end",expected:"Rail#end",role:"endpoint"},
 {id:"arc.corner.end2",statement:"arc P=corner(end1: Rail#end,end2: Side#start,radius:2)",arg:"end2",operand:"Side#start",expected:"Side#start",role:"endpoint"},
 {id:"text.label.anchor",statement:'text P=label(text:"label",anchor: A)',arg:"anchor",operand:"A",expected:"B",role:"optional-point"},
 {id:"image.image.origin",statement:'image P=image(source:"guide.png",origin: A)',arg:"origin",operand:"A",expected:"B",role:"point"}
];

it("#3055 every registered named geometry input role has an independently classified example",()=>{
 const actual=geometryConstructionReferenceInventory();
 expect(actual.map(row=>row.id).sort()).toEqual(roleFixtures.map(row=>row.id).sort());
 for(const row of actual){
  const role=roleFixtures.find(f=>f.id===row.id)!.role;
  if(role==="knot"){expect(row.role).toBeNull();expect(row.structure).toBe("intermediates");continue;}
  expect(row.role).toEqual({
   expectedGeometryInterface:role==="line"?"line":role.startsWith("path")?"path":"point",
   role:role==="endpoint"?"endpoint":"geometry",multiplicity:role.endsWith("-list")?"multiple":"single",
   optional:role.startsWith("optional")
  });
 }
});

const declarationName=(operand:string)=>operand.split("#")[0]!;
it.each(roleFixtures)("#3055 authored role $id resolves inserted or existing reference to the exact named geometry",row=>{
 const original=prelude+"\n"+row.statement;
 const at=prelude.length+1+row.statement.indexOf(row.operand,row.statement.indexOf(row.arg+":"));
 expect(original.slice(at,at+row.operand.length)).toBe(row.operand);
 const label=row.expected,name=declarationName(label);
 const partial=label.includes("#")?label:label.slice(0,Math.max(1,label.length-1));
 const raw=original.slice(0,at)+partial+original.slice(at+row.operand.length);
 const query=compile(raw);
 const result=queryDslCompletion({...query,position:at+partial.length,stagedAuthoredReferenceRoles:true});
 const selector=label.includes("#")?label.split("#")[1]:label;
 const selected=result?.candidates.find(candidate=>candidate.label===label||candidate.sourceText===label||candidate.label===selector);
 expect(selected,row.id+" "+JSON.stringify(result)).toBeDefined();
 const insertion=dslCompletionInsertionTextFor(selected!,result!.category,result!.replacementRange,raw);
 const edited=raw.slice(0,result!.replacementRange.from)+insertion+raw.slice(result!.replacementRange.to);
 expect(edited,row.id).toBe(original.slice(0,at)+label+original.slice(at+row.operand.length));
 const completed=compile(edited,8);
 expect(completed.compiled.diagnostics.filter(d=>d.severity==="error"),edited).toEqual([]);
 const refAt=at,expectedAt=prelude.indexOf(" "+name+"=")+1,position=refAt+Math.floor(name.length/2);
 expect(queryDslDefinition({...completed,position})?.declarationRange).toEqual({from:expectedAt,to:expectedAt+name.length});
 const direct=queryDslGeometryHoverTarget({...completed,position});
 const view=createDslHoverQueryView(completed.source,completed.compiled,completed.semantic);
 expect(direct,row.id).toMatchObject({range:{from:refAt,to:refAt+name.length}});
 expect(view?.geometry(position)).toEqual(direct);
 expect(direct?.elementId).toBe(completed.compiled.document?.elements.find(element=>element.name===name)?.id);
 expect(queryDslGeometryHoverDeclarationRange({...completed,elementId:direct!.elementId})).toEqual({from:expectedAt,to:expectedAt+name.length});
});

it("#3055 canonical declaration categories and all eight input interface classes are classified without broadening Hover",()=>{
 const categories={
  group:["group","conditionalGroup","forGroup"],
  container:["moduleInstance"],
  point:["freePoint","materializedPoint","offsetPoint","polarOffsetPoint","divisionPoint","lineDivisionPoint","intersectionPoint","lineTangentOffsetPoint","bezierExtremePoint","bezierBulgePoint"],
  line:["materializedLine","materializedPath","line","angleLengthLine","commonTangentLine","arcLine","threePointArcLine","cornerRadiusArcLine","bezierCurve","offsetLine","joinedPath","polyline","splitLine","copyLine","symmetricCopyLine"],
  modification:["edge","extendTrim","pathReverse","move","symmetricMove","image","text"]
 } as const satisfies Record<CadElementCategory,readonly CadElementType[]>;
 expect(Object.values(categories).flat().sort()).toEqual(Object.keys(elementTypeCategories).sort());
 for(const [category,types] of Object.entries(categories)){
  for(const type of types){
   expect(elementTypeCategories[type],type).toBe(category);
   expect(isSupportedNamedGeometry({type,name:"Target"} as CadElement),type).toBe(category==="line"||category==="point");
   expect(isSupportedNamedGeometry({type,name:""} as CadElement),type).toBe(false);
  }
 }
 const interfaceCases={
  point:"point.offset.from",
  strictLine:"line.from.source",
  path:"path.from.source",
  lineReference:"point.intersection.line1",
  lineReferenceList:"line.join.paths",
  pointReferenceList:"line.polyline.points",
  lineEndpointReference:"point.onLine.from",
  line:"legacy path-compatible reference-kind alias; no distinct current named construction slot"
 } as const satisfies Record<DslGeometryReferenceKind,string>;
 for(const [kind,id] of Object.entries(interfaceCases)){
  if(kind==="line")expect(id).toContain("no distinct");
  else expect(roleFixtures.some(row=>row.id===id),kind).toBe(true);
 }
});

it.each([false,true])("#3055 nested namespace completion and Hover choose the actual definition root (Module=%s)",inModule=>{
 const names=["N1","N2","N3","N4","N5"];
 const prefix=["nui 1","point Same=coordinate(x:99,y:0)",...(inModule?["module Pattern() {","point Same=coordinate(x:10,y:0)"]:[]),
  "namespace Left {","point Same=coordinate(x:20,y:0)","}","namespace Right {","point Same=coordinate(x:30,y:0)","}",
  ...names.map(name=>"namespace "+name+" {"),"point Same=coordinate(x:40,y:0)"].join("\n");
 const suffix=[...names.map(()=>"}"),...(inModule?["}","instance One=Pattern()"]:[])].join("\n");
 for(const [operand,selected,decl] of [
  ["Sam","Same","point Same=coordinate(x:40"],
  ["::Sam","Same",inModule?"point Same=coordinate(x:10":"point Same=coordinate(x:99"],
  ["Left::Sam","Same","point Same=coordinate(x:20"],
  ["Right::Sam","Same","point Same=coordinate(x:30"]
 ] as const){
  const raw=prefix+"\npoint Use=offset(from: "+operand+",dx:1,dy:0)\n"+suffix,at=raw.indexOf("from: ")+6;
  const state=compile(raw);
  const result=queryDslCompletion({...state,position:at+operand.length,stagedAuthoredReferenceRoles:true});
  const candidate=result?.candidates.find(row=>row.label===selected||row.label===operand+"e"||row.sourceText===operand+"e");
  expect(candidate,operand+" "+JSON.stringify(result)).toBeDefined();
  const edit=dslCompletionInsertionTextFor(candidate!,result!.category,result!.replacementRange,raw);
  const edited=raw.slice(0,result!.replacementRange.from)+edit+raw.slice(result!.replacementRange.to);
  expect(edited).toBe(raw.slice(0,at)+operand+"e"+raw.slice(at+operand.length));
  const compiled=compile(edited,9),reference=at+operand.lastIndexOf("Sam"),declAt=edited.indexOf(decl)+6;
  expect(compiled.compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  expect(queryDslDefinition({...compiled,position:reference+1})?.declarationRange).toEqual({from:declAt,to:declAt+4});
  const direct=queryDslGeometryHoverTarget({...compiled,position:reference+1});
  const view=createDslHoverQueryView(compiled.source,compiled.compiled,compiled.semantic);
  expect(view?.geometry(reference+1)).toEqual(direct);
  if(inModule){
   // In the existing public Source Hover lane a Module-local semantic
   // occurrence is not an element occurrence, even for a singleton.
   expect(direct,operand).toBeNull();
   // The companion authored declaration link still proves one current
   // runtime source owner, and must reject both on repeated materialization.
   const owners=sourceOwnerByRuntimeElementId({...compiled.compiled,statementMap:compiled.compiled.statementMap!});
   const owner=[...owners.values()].find(row=>compiled.compiled.statements[row.sourceStatementIndex]?.namePhysicalSpan?.segments[0]?.from===declAt);
   expect(owner).toBeDefined();
   expect(queryDslGeometryHoverDeclarationRange({...compiled,elementId:owner!.runtimeElementId})).toEqual({from:declAt,to:declAt+4});
   expect(view?.declarationRange(owner!.runtimeElementId)).toEqual({from:declAt,to:declAt+4});
   const twice=compile(edited+"\ninstance Two=Pattern()",10);
   const q=createDslHoverQueryView(twice.source,twice.compiled,twice.semantic);
   expect(queryDslGeometryHoverTarget({...twice,position:reference+1})).toBeNull();
   expect(q?.geometry(reference+1)).toBeNull();
   const repeated=[...sourceOwnerByRuntimeElementId({...twice.compiled,statementMap:twice.compiled.statementMap!}).values()].filter(row=>twice.compiled.statements[row.sourceStatementIndex]?.namePhysicalSpan?.segments[0]?.from===declAt);
   expect(repeated).toHaveLength(2);
   for(const row of repeated){
    expect(queryDslGeometryHoverDeclarationRange({...twice,elementId:row.runtimeElementId})).toBeNull();
    expect(q?.declarationRange(row.runtimeElementId)).toBeNull();
   }
  }else{
   expect(direct,operand).toMatchObject({range:{from:reference,to:reference+4}});
   expect(view?.declarationRange(direct!.elementId)).toEqual({from:declAt,to:declAt+4});
  }
 }
});

it("#3055 definition-root endpoint and geometry-value input use the same lexical proof",()=>{
 const prefix=["nui 1","point Base=coordinate(x:0,y:0)","line Rail=segment(start:(0,0),end:(10,0))",
  "namespace Inside {","point Base=coordinate(x:50,y:0)","line Rail=segment(start:(50,0),end:(60,0))"].join("\n");
 for(const [statement,token,selected] of [
  ["point Result=onLine(from: ::Ra,distance:2)","::Ra","::Rail#start"],
  ["const Result:point = ::Ba","::Ba","::Base"],
  ["const Result:point[] = [::Ba]","::Ba","::Base"],
  ["const Result:line[] = [::Ra]","::Ra","::Rail"],
  ["const Result:path[] = [::Ra]","::Ra","::Rail"]
 ] as const){
  const raw=prefix+"\n"+statement+"\n}",offset=raw.lastIndexOf(token)+token.length;
  const state=compile(raw);
  const result=queryDslCompletion({...state,position:offset,stagedAuthoredReferenceRoles:true});
  const candidate=result?.candidates.find(row=>row.label===selected||row.sourceText===selected);
  expect(candidate,JSON.stringify(result)).toBeDefined();
  const insertion=dslCompletionInsertionTextFor(candidate!,result!.category,result!.replacementRange,raw);
  const edited=raw.slice(0,result!.replacementRange.from)+insertion+raw.slice(result!.replacementRange.to);
  expect(edited).toBe(raw.replace(token,selected));
  const completed=compile(edited,8),at=edited.lastIndexOf(selected)+2,name=declarationName(selected.slice(2)),definition=prefix.indexOf(" "+name+"=")+1;
  expect(completed.compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  expect(queryDslDefinition({...completed,position:at+1})?.declarationRange).toEqual({from:definition,to:definition+name.length});
  expect(queryDslGeometryHoverTarget({...completed,position:at+1})?.range).toEqual({from:at,to:at+name.length});
 }
});

it("#3055 property name, namespace name, generated body, nongeometry and stale revision do not manufacture Hover",()=>{
 const raw=["nui 1","namespace Deep {","line Rail=segment(start:(0,0),end:(10,0))","}","const Len:number = Deep::Rail#length",
   "for i in range(min:0,max:1,step:1) {","point P=coordinate(x:i,y:0)","}",
   'text Label=label(text:"Rail",anchor:(0,0))','image Image=image(source:"x.png",origin:(0,0))',"// Rail"].join("\n");
 const state=compile(raw);
 const view=createDslHoverQueryView(state.source,state.compiled,state.semantic);
 const at=raw.indexOf("Deep::Rail#length")+6;
 const direct=queryDslGeometryHoverTarget({...state,position:at+1});
 expect(direct?.range).toEqual({from:at,to:at+4});
 for(const pos of [raw.indexOf("Deep::Rail#length")+1,raw.indexOf("#length")+2,raw.indexOf("point P")+6,raw.indexOf("text Label")+5,raw.indexOf("image Image")+6,raw.lastIndexOf("Rail")+1]){
  expect(queryDslGeometryHoverTarget({...state,position:pos})).toBeNull();
  expect(view?.geometry(pos)).toBeNull();
 }
 expect(queryDslGeometryHoverTarget({...state,source:{...state.source,sourceRevision:8},position:at+1})).toBeNull();
 expect(queryDslGeometryHoverTarget({...state,source:{...state.source,normalizedSource:raw.replace("Rail","Other")},position:at+1})).toBeNull();
});

it("#3055 rooted array candidates preserve member type and whole-array mode",()=>{
 const prefix=["nui 1","point A=coordinate(x:0,y:0)","point B=coordinate(x:3,y:0)","line Rail=segment(start:A,end:B)","curve Curve=bezier(start:A,end:B,startLength:2,endLength:2)","const LineSet:line[]=[Rail]","namespace Inner {","line Rail=segment(start:(20,0),end:(23,0))"].join("\n");
 for(const [statement,token,expected,rejected] of [
  ["const Result:line[]=[::]","::","::Rail","::Curve"],
  ["const Result:path[]=[::]","::","::Curve","::A"],
  ["const Result:line[]=::","::","::LineSet","::Rail"]
 ] as const){
  const raw=prefix+"\n"+statement+"\n}",state=compile(raw);
  const result=queryDslCompletion({...state,position:raw.lastIndexOf(token)+token.length,stagedAuthoredReferenceRoles:true});
  const labels=result?.candidates.map(row=>row.sourceText??row.label)??[];
  expect(labels,JSON.stringify(result)).toContain(expected);
  expect(labels).not.toContain(rejected);
 }
});

it("#3055 direct Module argument completion uses the exact typed root owner",()=>{
 const prefix=["nui 1","point Same=coordinate(x:9,y:0)","point B=coordinate(x:0,y:0)","line Rail=segment(start:Same,end:B)","curve Curve=bezier(start:Same,end:B,startLength:2,endLength:2)","module Use(p:point,l:line,n:number) {","}","namespace Inside {","point Same=coordinate(x:1,y:0)","line Rail=segment(start:(1,0),end:(2,0))"].join("\n");
 for(const [statement,token,selected,unwanted] of [
  ["instance U=Use(p: ::Sa,l:Rail,n:0)","::Sa","::Same","::Rail"],
  ["instance U=Use(p: ::Ra,l:Rail,n:0)","::Ra","::Rail#start","::Curve"],
  ["instance U=Use(p:Same,l: ::Ra,n:0)","::Ra","::Rail","::Curve"]
 ] as const){
  const raw=prefix+"\n"+statement+"\n}",state=compile(raw),offset=raw.lastIndexOf(token)+token.length;
  const result=queryDslCompletion({...state,position:offset,stagedAuthoredReferenceRoles:true});
  const candidate=result?.candidates.find(row=>row.sourceText===selected||row.label===selected);
  expect(candidate,JSON.stringify(result)).toBeDefined();
  expect(result?.candidates.map(row=>row.sourceText??row.label)).not.toContain(unwanted);
  const insertion=dslCompletionInsertionTextFor(candidate!,result!.category,result!.replacementRange,raw);
  const edited=raw.slice(0,result!.replacementRange.from)+insertion+raw.slice(result!.replacementRange.to);
  expect(edited).toEqual(raw.replace(token,selected));
  const completed=compile(edited,8),name=declarationName(selected.slice(2)),definition=prefix.indexOf(" "+name+"=")+1,at=edited.lastIndexOf(selected)+2;
  expect(completed.compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
  expect(queryDslDefinition({...completed,position:at+1})?.declarationRange).toEqual({from:definition,to:definition+name.length});
 }
 const raw=prefix+"\ninstance U=Use(p:Same,l:Rail,n: ::)\n}",state=compile(raw);
 const result=queryDslCompletion({...state,position:raw.lastIndexOf("::")+2,stagedAuthoredReferenceRoles:true});
 expect(result?.candidates.map(row=>row.sourceText??row.label)??[]).not.toContain("::Same");
});

it.each(["Ra","::Ra","::Rail#st"])("#3055 array endpoint completion inserts canonical authored selector (%s)",token=>{
 const raw=["nui 1","line Rail=segment(start:(0,0),end:(10,0))","namespace Inner {","line Rail=segment(start:(30,0),end:(40,0))",`const Result:point[]=[${token}]`,"}"].join("\n");
 const state=compile(raw),offset=raw.lastIndexOf(token)+token.length;
 const selected=token.startsWith("::")?"::Rail#start":"Rail#start";
 const result=queryDslCompletion({...state,position:offset,stagedAuthoredReferenceRoles:true});
 const candidate=result?.candidates.find(row=>row.label===selected||row.sourceText===selected||row.label==="start");
 expect(candidate,JSON.stringify(result)).toBeDefined();
 const insertion=dslCompletionInsertionTextFor(candidate!,result!.category,result!.replacementRange,raw);
 const edited=raw.slice(0,result!.replacementRange.from)+insertion+raw.slice(result!.replacementRange.to);
 expect(edited).toBe(raw.replace(`[${token}]`,`[${selected}]`));
 const completed=compile(edited,8),definition=selected.startsWith("::")?raw.indexOf("line Rail")+5:raw.lastIndexOf("line Rail")+5;
 expect(completed.compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
 // This existing endpoint-array role is not currently a Source F12 target;
 // verify the checked array member instead, including exact endpoint selector.
 const sourceIndex=completed.compiled.statements.findIndex(row=>row.namePhysicalSpan?.segments[0]?.from===definition);
 const memberValue=completed.compiled.sourceLexicalNamespace?.geometryArraySemanticAnalysis?.values.find(row=>row.name==="Result")?.value;
 expect(memberValue).toMatchObject({kind:"literal",members:[{target:{kind:"geometry",statementIndex:sourceIndex,pointKey:"start"}}]});
});

it("#3055 Module collection argument literal uses the same typed member root proof",()=>{
 const prefix=["nui 1","point Same=coordinate(x:9,y:0)","point B=coordinate(x:0,y:0)","line Rail=segment(start:Same,end:B)","const Set:point[]=[Same]","module Use(arr:point[]) {","}","namespace Inside {","point Same=coordinate(x:1,y:0)"].join("\n");
 for(const [operand,token,selected] of [["[::Sa]","::Sa","::Same"],["[::Ra]","::Ra","::Rail#start"]] as const){
  const raw=prefix+`\ninstance U=Use(arr:${operand})\n}`,state=compile(raw),offset=raw.lastIndexOf(token)+token.length;
  const result=queryDslCompletion({...state,position:offset,stagedAuthoredReferenceRoles:true});
  const candidate=result?.candidates.find(row=>row.sourceText===selected||row.label===selected);
  expect(candidate,operand+" "+JSON.stringify(result)).toBeDefined();
  const insertion=dslCompletionInsertionTextFor(candidate!,result!.category,result!.replacementRange,raw);
  const edited=raw.slice(0,result!.replacementRange.from)+insertion+raw.slice(result!.replacementRange.to);
  expect(edited).toEqual(raw.slice(0,offset-token.length)+selected+raw.slice(offset));
  expect(compile(edited,8).compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
 }
 // Whole-array Module argument has a separate collection slot. Do not offer
 // an individual geometry or endpoint even when its source spelling matches.
 const raw=prefix+"\ninstance U=Use(arr: ::Sa)\n}",state=compile(raw);
 const result=queryDslCompletion({...state,position:raw.lastIndexOf("::Sa")+4,stagedAuthoredReferenceRoles:true});
 expect(result?.candidates.filter(row=>row.kind==="geometry")??[]).toEqual([]);
});

it.each(["Module argument","point array","onLine"] as const)("#3055 endpoint completion replaces an existing endpoint as one reference (%s)",role=>{
 const prefix=["nui 1","line Axis=segment(start:(0,0),end:(7,2))","module Fit(anchor:point) {","}","namespace Mid {","line Axis=segment(start:(0,0),end:(9,5))"].join("\n");
 for(const [typed,caret] of [["::Ax",4],["::Axis",6],["::Axis",4]] as const){
  for(const existing of ["#start","#end"]){
   const operand=typed+existing,statement=role==="Module argument"?`instance U=Fit(anchor: ${operand})`:role==="point array"?`const Points:point[]=[${operand},(1,2)]`:`point P=onLine(from: ${operand},distance:1)`;
   const raw=prefix+"\n"+statement+"\n}",position=raw.lastIndexOf(operand)+caret;
   const result=queryDslCompletion({...compile(raw),position,stagedAuthoredReferenceRoles:true});
   const candidate=result?.candidates.find(row=>row.label==="::Axis#end"||row.sourceText==="::Axis#end");
   expect(candidate,JSON.stringify(result)).toBeDefined();
   const insertion=dslCompletionInsertionTextFor(candidate!,result!.category,result!.replacementRange,raw);
   const edited=raw.slice(0,result!.replacementRange.from)+insertion+raw.slice(result!.replacementRange.to);
   expect(edited).toBe(raw.replace(operand,"::Axis#end"));
   const completed=compile(edited,8),declaration=prefix.indexOf("line Axis")+5,reference=edited.lastIndexOf("::Axis#end")+2;
   expect(completed.compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
   if(role==="point array"){
    const array=completed.compiled.sourceLexicalNamespace?.geometryArraySemanticAnalysis?.values.find(row=>row.name==="Points")?.value;
    expect(array?.kind).toBe("literal");
    if(array?.kind!=="literal")throw Error("expected geometry array");
    expect(array.members[0]?.target).toMatchObject({kind:"geometry",statementIndex:1,pointKey:"end"});
   }else{
    expect(queryDslDefinition({...completed,position:reference+1})?.declarationRange).toEqual({from:declaration,to:declaration+4});
   }
  }
 }
});
