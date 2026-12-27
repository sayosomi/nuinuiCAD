import { afterAll,expect,it } from "vitest";
import { authoredInventory } from "../../packages/nui-language/test-support/identifierAuthoredInventory";
import { stage2MoveTargetTables,verifyMoveTargetLedger } from "../../packages/nui-language/test-support/moveNamespaceRoleLedger";
import { compileDslDocument, createModuleRuntimeContext, parseDslSnapshot, queryMoveElementSource, queryMoveElementDestinations,namespaceMoveInsertionBoundaries } from "@nuinuicad/nui-language";
import { analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph,documentIdFromHost,moduleDeclarationContributor,savedSourceFingerprintFromHost } from "@nuinuicad/nui-language/workspace";
import type { CadElement } from "../types/geometry";

/** The expected target categories are independently authored; do not
 * discover supported cases from the move query's own output. */
const admissionCases=[
 ["freePoint","point Result=coordinate(x:1,y:2)",true,true,true],
 ["offsetPoint","point Result=offset(from:P,dx:1,dy:0)",true,true,true],
 ["polarOffsetPoint","point Result=polar(from:P,angle:10,distance:4)",true,true,true],
 ["divisionPoint","point Result=between(start:P,end:Q,ratio:0.5)",true,true,true],
 ["lineDivisionPoint","point Result=onLine(from:Edge#start,distance:5)",true,true,true],
 ["lineTangentOffsetPoint","point Result=tangentOffset(line:Edge,base:P,angle:90,distance:4)",true,true,true],
 ["intersectionPoint","point Result=intersection(line1:Edge,line2:Cross)",true,true,true],
 ["bezierExtremePoint","point Result=bezierExtremePoint(source:Curve,direction:90)",true,true,true],
 ["bezierBulgePoint","point Result=bezierBulgePoint(source:Curve)",true,true,true],
 ["materializedPoint","point Result=from(source:P)",false,true,true],
 ["line","line Result=segment(start:P,end:Q)",true,true,true],
 ["angleLengthLine","line Result=polar(start:P,angle:30,length:10)",true,true,true],
 ["commonTangentLine","line Result=commonTangent(first:Circle,second:OtherCircle,kind:@external,side:@left)",true,true,true],
 ["splitLine","line Result=split(source:Edge,at:Mid)",true,true,true],
 ["joinedPath","line Result=join(paths:[Edge,Right],closed:false)",true,true,true],
 ["offsetLine","line Result=offset(sources:[Edge],distance:1,side:@left)",true,true,true],
 ["polyline","line Result=polyline(points:[P,Q,R],closed:false)",true,true,true],
 ["symmetricCopyLine","line Result=mirrorCopy(axis1:P,axis2:R,baseLines:[Edge])",true,true,true],
 ["bezierCurve","curve Result=bezier(start:P,end:Q,startAngle:90,startLength:5,endAngle:90,endLength:5)",true,true,false],
 ["arcLine","arc Result=arc(center:P,radius:3,start:0,end:180)",true,true,false],
 ["threePointArcLine","arc Result=through(point1:P,point2:R,point3:Q)",true,true,false],
 ["cornerRadiusArcLine","arc Result=corner(end1:Edge#end,end2:Right#start,radius:2)",true,true,false],
 ["materializedLine","line Result=from(source:Edge)",false,false,false],
 ["materializedPath","path Result=from(source:Curve)",false,false,false],
 ["text",'text Result=label(text:"Text",anchor:P,size:3)',true,true,true],
 ["image",'image Result=image(source:"guide.png",origin:P,naturalWidthPx:30,naturalHeightPx:20,sourceDpi:300)',true,true,false]
] as const satisfies readonly (readonly [CadElement["type"],string,boolean,boolean,boolean])[];

const base=["point P=coordinate(x:0,y:0)","point Q=coordinate(x:20,y:0)","point R=coordinate(x:0,y:20)","point Mid=coordinate(x:10,y:0)","point S=coordinate(x:20,y:20)",
 "line Edge=segment(start:P,end:Q)","line Cross=segment(start:Mid,end:(10,20))","line Right=segment(start:Q,end:S)",
 "curve Curve=bezier(start:P,end:Q,startAngle:90,startLength:8,endAngle:90,endLength:8)",
 "arc Circle=arc(center:P,radius:3,start:0,end:360)","arc OtherCircle=arc(center:Q,radius:3,start:0,end:360)"];
const compile = async(form:string,module:boolean)=>{
 const normalizedSource=["nui 1",...(module?["module Pattern(X:number) {"]:[]),...base,
   "namespace Destination {","point Mark=coordinate(x:100,y:100)","}","namespace Origin {",form,"}",
   ...(module?["}","instance One=Pattern(X:1)","instance Two=Pattern(X:30)"]:[])].join("\n");
 const source={normalizedSource,sourceRevision:31};
 const parsed=parseDslSnapshot(source,true);
 let graph,context;
 if(module){
  graph=await buildMultiDocumentImportGraph({root:{...source,kind:"root-current",documentId:documentIdFromHost("file:///move-admission/root.nui")},
    stagedAuthoredEndpoint:true,declarationContributors:[moduleDeclarationContributor],loader:{loadSavedDependency:async()=>({status:"failed",reason:"missing"})}});
  context=createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}));
 }
 const artifact=graph?.nodes.get(graph.rootDocumentId)?.artifact;
 const compiled=compileDslDocument(normalizedSource,{preparsed:artifact?.parsed??parsed,
  assignedStatementIds:artifact?.statementIdByStatementIndex??new Map(parsed.statements.map((_,i)=>[i,"move-target:"+i])),
  sourceRevision:31,stagedRootScalarReferenceRoles:true,moduleRuntimeContext:context});
 expect(compiled.diagnostics.filter(row=>row.severity==="error"),form).toEqual([]);
 return {source,compiled};
};
const receipts=new Map<string,ReadonlySet<string>>();
const adjacentPublicFrom=async(kind:"line"|"path")=>{
 const declaration=kind==="line"?"line Seed=segment(start:(7,9),end:(13,9))":"const Seed:path=polyline(points:[(7,9),(13,9),(13,12)],closed:false)";
 const saved=["nui 1","export module Face() {",declaration,"export { Seed }","}"].join("\n");
 const normalizedSource=["nui 1",'import "./lib.nui" as lib',"module Pattern() {",
   "instance FaceRef=lib::Face()","namespace Outer {","namespace Destination {","point Marker=coordinate(x:17,y:19)","}",
   kind+" Result=from(source:FaceRef.Seed)","}","point Use=offset(from:Outer::Result#start,dx:1,dy:0)","}",
   "example {","instance One=Pattern()","instance Two=Pattern()","}"].join("\n");
 const source={normalizedSource,sourceRevision:31};
 const graph=await buildMultiDocumentImportGraph({root:{...source,kind:"root-current",documentId:documentIdFromHost("file:///adjacent/root.nui")},
   stagedAuthoredEndpoint:true,declarationContributors:[moduleDeclarationContributor],loader:{loadSavedDependency:async()=>({status:"loaded",snapshot:{kind:"dependency-saved",documentId:documentIdFromHost("file:///adjacent/lib.nui"),normalizedSource:saved,savedSourceFingerprint:savedSourceFingerprintFromHost(saved)}})}});
 const artifact=graph.nodes.get(graph.rootDocumentId)!.artifact;
 const compiled=compileDslDocument(normalizedSource,{preparsed:artifact.parsed,assignedStatementIds:artifact.statementIdByStatementIndex,sourceRevision:31,
   stagedRootScalarReferenceRoles:true,moduleRuntimeContext:createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}))});
 expect(compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
 const target=queryMoveElementSource(source,compiled,normalizedSource.indexOf("Result"))!;
 expect(target).not.toBeNull();
 expect(target.runtimeElementIds).toHaveLength(2);
 expect(queryMoveElementDestinations(compiled,target).map(row=>row.path.join("::"))).toEqual(["Outer::Destination"]);
};

it.each(admissionCases)("#2946 target %s separates single/namespace and Root/Module admission",async(kind,form,rootSingle,moduleSingle,moduleSubtree)=>{
 for(const [module,expected] of [[false,rootSingle],[true,moduleSingle]] as const){
  const {source,compiled}=await compile(form,module);
  const pos=source.normalizedSource.indexOf("Result");
  const statement=compiled.statements.find(row=>row.name==="Result");
  expect(statement).toMatchObject({kind:"element",type:kind});
  const target=queryMoveElementSource(source,compiled,pos);
  expect(target!==null,form+" module="+module).toBe(expected);
  if(target){
   expect(queryMoveElementDestinations(compiled,target).some(row=>row.path.join("::")==="Destination")).toBe(true);
   if(module)expect(target.runtimeElementIds).toHaveLength(2);
  }
  const scope=queryMoveElementSource(source,compiled,source.normalizedSource.indexOf("namespace Origin")+10);
  expect(scope!==null,form+" namespace module="+module).toBe(module&&moduleSubtree);
  if(scope){
   expect(scope.subtreeStatementIndices?.map(index=>compiled.statements[index]?.name)).toEqual(["Origin","Result"]);
   expect(scope.runtimeElementIds).toHaveLength(2);
   // The target-admission ledger proves structural ownership, separately
   // from the now fully verified destination offer. This fixture deliberately
   // spans all construction roles; it is not a full move-equivalence oracle.
   const dest=compiled.sourceLexicalNamespace!.allDeclarations.find(row=>row.kind==="namespace"&&row.name==="Destination")!;
   const marker=source.normalizedSource.split("\n").findIndex(line=>line.includes("point Mark=coordinate"));
   expect(namespaceMoveInsertionBoundaries(compiled,scope,dest.statementId)).toEqual([marker,marker+1]);
  }
 }
 if(kind==="materializedLine"||kind==="materializedPath")await adjacentPublicFrom(kind==="materializedLine"?"line":"path");
 const links=new Set<string>();
 // The executed witnesses, not the ledger under verification, own receipts.
 if(rootSingle||moduleSingle||kind==="materializedLine"||kind==="materializedPath")links.add("target/runtime/"+kind+"/single");
 if(moduleSubtree)links.add("target/runtime/"+kind+"/namespace");
 receipts.set("target-admission:"+kind,links);
 if(kind==="freePoint")receipts.set("target-admission-census",new Set([
   "target/statement/element/single","target/statement/element/namespace","target/statement/namespace/namespace"]));
});
it("#2946 non-target declarations and recipe/generated owners do not become movable drawables",()=>{
 const normalizedSource=["nui 1","point A=coordinate(x:0,y:0)","line L=segment(start:A,end:(20,0))","const N:number=2",
  "namespace Dest {","point Other=coordinate(x:2,y:3)","}","group Pieces=[L]","layer Draft","style Ink {","width:2px","}",
  "extract Split(source:L,parts:[Part:start..end])","transformCopy Copy(startPoint:A,parts:[Generated:L])","reverse L()",
  "if (true) {","point Conditional=coordinate(x:2,y:2)","}","for i in range(min:0,max:1,step:1) {","point Repeated=coordinate(x:i,y:3)","}",
  "record R(value:number)","module M() {","point Internal=coordinate(x:1,y:2)","}","instance One=M()",
  "layout Sheet {","place Pieces(at:(0,0))","}","svg Output(layout:Sheet,layers:[default])","example {","point E=coordinate(x:3,y:4)","}"].join("\n");
 const source={normalizedSource,sourceRevision:31},preparsed=parseDslSnapshot(source,true);
 const compiled=compileDslDocument(normalizedSource,{preparsed,sourceRevision:31,stagedRootScalarReferenceRoles:true,
  assignedStatementIds:new Map(preparsed.statements.map((_,i)=>[i,"non-target:"+i]))});
 expect(compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
 for(const [token,offset] of [
  ["N:number",0],["namespace Dest",10],["group Pieces",6],["layer Draft",6],["style Ink",6],
  ["extract Split",8],["Part:start",0],["transformCopy Copy",14],["Generated:L",0],["reverse L",8],
  ["if (true)",0],["Conditional=",0],["for i",0],["Repeated=",0],["record R",7],["module M",7],["instance One",9],
  ["layout Sheet",7],["place Pieces",1],["svg Output",4],["example {",0],["point E=",6]
 ] as const)expect(queryMoveElementSource(source,compiled,normalizedSource.indexOf(token)+offset),token).toBeNull();
 receipts.set("non-target-admission",new Set());
});
afterAll(()=>{
 expect(admissionCases.every(([kind])=>receipts.has("target-admission:"+kind))).toBe(true);
 expect(receipts.has("non-target-admission")).toBe(true);
 expect(()=>verifyMoveTargetLedger(authoredInventory(),stage2MoveTargetTables,receipts,true)).not.toThrow();
 const downgraded={...stage2MoveTargetTables,runtime:{...stage2MoveTargetTables.runtime,
   freePoint:[{status:"not-applicable" as const,reason:"False downgrade"},stage2MoveTargetTables.runtime.freePoint![1]!]}};
 expect(()=>verifyMoveTargetLedger(authoredInventory(),downgraded,receipts,true)).toThrow("Unclaimed/mismatched move target proof target/runtime/freePoint/single");
});
