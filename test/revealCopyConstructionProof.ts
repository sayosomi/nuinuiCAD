import { expect,inject } from "vitest";
import { compileDslDocument,parseDslSnapshot,geometryConstructionReferenceInventory,queryDslCanvasRevealSourceTarget,
  queryDslOutputPreviewRevealSourceTarget,queryDslSourceGeometryReferenceCopy,
  projectDslRevealRuntimeTarget,projectDslRevealImmutableGeometry,projectDslOutputPreviewRevealRuntimeTarget,isDslOutputPreviewRevealSourceTargetStructurallyAvailable,
  createModuleRuntimeContext,parseDslSourceReference,parseDslAuthoredGeometryOperandReference,resolveAuthoredSourceGeometryDeclaration } from "@nuinuicad/nui-language";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { prepareRustEvaluation } from "../src/geometry/rustEvaluationRunner";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { evaluationPayloadToResult } from "../src/geometry/evaluationPayload";
import { createRustStdioParityClient } from "./evaluationParitySupport";
import { currentImmutableRevealGeometry,immutableRevealGeometryBounds } from "../src/vscode/canvasImmutableGeometryReveal";
import { referencePickCandidateForSelectedElement } from "../src/model/referencePickCandidates";
import { canvasReferenceCopyLeavesForCandidate } from "../src/vscode/canvasReferenceCopy";
import { buildMultiDocumentImportGraph,analyzeMultiDocumentModuleSemantics,documentIdFromHost,moduleDeclarationContributor,savedSourceFingerprintFromHost } from "@nuinuicad/nui-language/workspace";

// Independent concrete witnesses for every registered ordinary/list/knot
// construction reference role. Each expected declaration is authored here;
// neither the query's successful result nor snippet inventory selects cases.
export const revealCopyConstructionCases=[
 ["point Work=offset(from:A,dx:3,dy:2)","from","A"],
 ["point Work=polar(from:A,angle:45,distance:5)","from","A"],
 ["point Work=between(start:A,end:B,ratio:0.4)","start","A"],
 ["point Work=between(start:A,end:B,ratio:0.4)","end","B"],
 ["point Work=onLine(from:L#start,distance:5)","from","L#start"],
 ["point Work=intersection(line1:L,line2:Rail)","line1","L"],
 ["point Work=intersection(line1:L,line2:Rail)","line2","Rail"],
 ["point Work=tangentOffset(line:L,base:Mid,angle:90,distance:4)","line","L"],
 ["point Work=tangentOffset(line:L,base:Mid,angle:90,distance:4)","base","Mid"],
 ["point Work=bezierExtremePoint(source:Curve1,direction:90)","source","Curve1"],
 ["point Work=bezierBulgePoint(source:Curve1)","source","Curve1"],
 ["point Work=from(source:A)","source","A"],
 ["line Work=segment(start:A,end:B)","start","A"],
 ["line Work=segment(start:A,end:B)","end","B"],
 ["line Work=polar(start:A,angle:45,length:5)","start","A"],
 ["line Work=commonTangent(first:Circle1,second:Circle2,kind:@external,side:@left)","first","Circle1"],
 ["line Work=commonTangent(first:Circle1,second:Circle2,kind:@external,side:@left)","second","Circle2"],
 ["line Work=from(source:L)","source","L"],
 ["path Work=from(source:L)","source","L"],
 ["line Work=split(source:L,at:Mid)","source","L"],
 ["line Work=split(source:L,at:Mid)","at","Mid"],
 ["line Work=mirrorCopy(axis1:A,axis2:C,baseLines:[L])","axis1","A"],
 ["line Work=mirrorCopy(axis1:A,axis2:C,baseLines:[L])","axis2","C"],
 ["line Work=mirrorCopy(axis1:A,axis2:C,baseLines:[L])","baseLines","L"],
 ["line Work=offset(sources:[L],distance:1,side:@left)","sources","L"],
 ["line Work=join(paths:[L,Right],closed:false)","paths","L"],
 ["line Work=polyline(points:[A,B],closed:false)","points","A"],
 ["curve Work=bezier(start:A,end:B,startAngle:45,startLength:5,endAngle:45,endLength:5)","start","A"],
 ["curve Work=bezier(start:A,end:B,startAngle:45,startLength:5,endAngle:45,endLength:5)","end","B"],
 ["curve Work=bezier(start:A,end:B,startAngle:45,startLength:5,endAngle:45,endLength:5,intermediates:[knot(point:High,angle:0,incoming:5,outgoing:5)])","intermediates","High"],
 ["arc Work=arc(center:A,radius:3,start:0,end:180)","center","A"],
 ["arc Work=through(point1:A,point2:C,point3:B)","point1","A"],
 ["arc Work=through(point1:A,point2:C,point3:B)","point2","C"],
 ["arc Work=through(point1:A,point2:C,point3:B)","point3","B"],
 ["arc Work=corner(end1:L#end,end2:Right#start,radius:2)","end1","L#end"],
 ["arc Work=corner(end1:L#end,end2:Right#start,radius:2)","end2","Right#start"],
 ['image Work=image(source:"guide.png",origin:A,naturalWidthPx:300,naturalHeightPx:150,sourceDpi:300)',"origin","A"],
 ['text Work=label(text:"X",anchor:A,size:3)',"anchor","A"]
] as const;
const fixture=async(line:string,saved:boolean)=>{
 const normalizedSource=["nui 1",...(saved?['import "./lib.nui" as lib','instance Saved=lib::Mark()']:[]),"namespace Body {","point A=coordinate(x:0,y:0)","point B=coordinate(x:50,y:0)",
   "point C=coordinate(x:0,y:20)","point D=coordinate(x:50,y:20)","point Mid=coordinate(x:25,y:0)","point High=coordinate(x:25,y:20)",
   "line L=segment(start:A,end:B)","line Rail=segment(start:Mid,end:High)","line Right=segment(start:B,end:D)",
   "curve Curve1=bezier(start:A,end:B,startAngle:90,startLength:8,endAngle:90,endLength:8)",
   "arc Circle1=arc(center:A,radius:3,start:0,end:360)","arc Circle2=arc(center:B,radius:4,start:0,end:360)",line,"}",
   "group Pieces=Body::*","layout Sheet {","place Pieces(at:(0,0))","}","svg S(layout:Sheet,layers:[default])"].join("\n");
 const source={normalizedSource,sourceRevision:1};
 const parsed=parseDslSnapshot(source,true);
 const ids=new Map(parsed.statements.map((_,i)=>[i,"role:"+i]));
 const graph=saved?await buildMultiDocumentImportGraph({root:{...source,kind:"root-current",documentId:documentIdFromHost("file:///role-matrix/root.nui")},
   stagedAuthoredEndpoint:true,rootStatementIdByStatementIndex:ids,declarationContributors:[moduleDeclarationContributor],
   loader:{loadSavedDependency:async()=>({status:"loaded",snapshot:{kind:"dependency-saved",documentId:documentIdFromHost("file:///role-matrix/lib.nui"),
     normalizedSource:"nui 1\nexport module Mark() {\npoint M=coordinate(x:100,y:100)\n}",savedSourceFingerprint:savedSourceFingerprintFromHost("mark-v1")}})}}):undefined;
 const compiled=compileDslDocument(normalizedSource,{preparsed:graph?.nodes.get(graph.rootDocumentId)?.artifact.parsed??parsed,sourceRevision:1,stagedRootScalarReferenceRoles:true,
   assignedStatementIds:ids,...(graph?{moduleRuntimeContext:createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}))}:{})});
 return{source,compiled};
};
export const revealCopyConstructionRoleId=(form:string,key:string)=>{
 const parsed=parseDslSnapshot({normalizedSource:"nui 1\n"+form,sourceRevision:1},true);
 const row=parsed.statements.find(item=>item.name==="Work");
 if(row?.kind!=="element")throw Error("Missing exact typed witness: "+form);
 return [row.category,row.construction,key].join(".");
};
export const verifyRevealCopyConstructionRoleCensus=()=>{
 const expected=geometryConstructionReferenceInventory().map(row=>row.id).sort();
 expect(revealCopyConstructionCases.map(([form,key])=>revealCopyConstructionRoleId(form,key)).sort()).toEqual(expected);
};
export const revealCopyBuiltinCases=[
 ["distance",0,"const Work:number=distance(A,B)","A"],["distance",1,"const Work:number=distance(A,B)","B"],
 ["angle",0,"const Work:number=angle(A,B)","A"],["angle",1,"const Work:number=angle(A,B)","B"],
 ["pathDistance",0,"const Work:number=pathDistance(path:L,point1:A,point2:B)","L"],
 ["pathDistance",1,"const Work:number=pathDistance(path:L,point1:A,point2:B)","A"],
 ["pathDistance",2,"const Work:number=pathDistance(path:L,point1:A,point2:B)","B"],
 ["tangentAngle",0,"const Work:number=tangentAngle(path:L,point:Mid)","L"],
 ["tangentAngle",1,"const Work:number=tangentAngle(path:L,point:Mid)","Mid"],
 ["lineDistance",0,"const Work:number=lineDistance(C,L)","C"],
 ["lineDistance",1,"const Work:number=lineDistance(C,L)","L"],
 ["lineAngle",0,"const Work:number=lineAngle(L#end,Right#start)","L#end"],
 ["lineAngle",1,"const Work:number=lineAngle(L#end,Right#start)","Right#start"]
] as const;
export const proveRevealCopyConstructionRole=async({form,key,token,saved}:{form:string;key:string;token:string;saved:boolean})=>
  proveOperand({form,token,saved,localOffset:form.indexOf(token,form.indexOf(key+":")+key.length+1),ownerOnly:key==="points"&&form.includes("polyline(")});
export const proveRevealCopyBuiltinRole=async({form,token,saved}:{form:string;token:string;saved:boolean})=>
  proveOperand({form,token,saved,localOffset:form.indexOf(token,form.indexOf("(")+1),ownerOnly:false});
const proveOperand=async({form,token,saved,localOffset,ownerOnly,copyUnavailable=false}:{form:string;token:string;saved:boolean;localOffset:number;ownerOnly:boolean;copyUnavailable?:boolean})=>{
 const {source,compiled}=await fixture(form,saved);
 expect(compiled.diagnostics).toEqual([]);
 if(!isLastGoodDslDocument(compiled))throw Error("Missing complete construction "+form);
 const from=source.normalizedSource.indexOf(form)+localOffset;
 expect(source.normalizedSource.slice(from,from+token.length)).toBe(token);
 const position=from+1;
 const providerName=token.split("#")[0]!;
 const provider=compiled.document.elements.find(element=>element.name===providerName)!;
 const owner=compiled.document.elements.find(element=>element.name==="Work");
 const use=compiled.statements.findIndex(statement=>statement.documentRange.from<=position&&statement.documentRange.to>=position);
 expect(use).toBeGreaterThanOrEqual(0);
 const expectedOwnerId=owner?.id??(form.startsWith("extract Work(")?compiled.document.elements.find(element=>element.name==="Lower")?.id:undefined);
 expect(provider).toBeDefined();
 const canvas=queryDslCanvasRevealSourceTarget({source,compiled,position});
 const output=queryDslOutputPreviewRevealSourceTarget({source,compiled,position});
 const copy=queryDslSourceGeometryReferenceCopy(source,compiled,position);
 if(canvas.status!=="resolved"||output.status!=="resolved")throw Error("Expected existing source operation");
 // The existing polyline list-member route uses containing-owner fallback
 // in Canvas, but Output directly projects the authored point. These are
 // different command semantics, never one result borrowed from the other.
 const expectedRole=form.startsWith("point Work=offset(")?(token.includes("#")?"derivedPoint":"pointReference"):form.startsWith("point Work=intersection(")?"lineReference":form.startsWith("line Work=offset(")?"lineReferenceList":form.startsWith("point Work=onLine(")?"lineEndpointReference":null;
 if(expectedRole&&canvas.target.kind==="semantic"&&canvas.target.semantic.kind==="geometry-reference"){
   expect(canvas.target.semantic.reference.role,form).toBe(expectedRole);
 }
 expect(canvas.target.kind,JSON.stringify({form,token,canvas:canvas.target,output:output.target,copy})).toBe(ownerOnly?"statement-owner":"semantic");
 const runtime=projectDslRevealRuntimeTarget({target:canvas.target,compiled,elements:compiled.document.elements,moduleGeometryRuntime:compiled.moduleGeometryRuntime});
 expect(runtime.candidates).toEqual([ownerOnly?expectedOwnerId:provider.id]);
 expect(output.target.kind).toBe(ownerOnly?"geometry":"semantic");
 if(output.target.kind!=="geometry"&&output.target.kind!=="semantic")throw Error("Wrong output source target");
 expect(projectDslOutputPreviewRevealRuntimeTarget({target:output.target,compiled,elements:compiled.document.elements,moduleGeometryRuntime:compiled.moduleGeometryRuntime}))
   .toMatchObject({status:"resolved",target:{runtimeElementIds:[provider.id]}});
 expect(isDslOutputPreviewRevealSourceTargetStructurallyAvailable({target:output.target,compiled})).toBe(true);
 const expected=[{text:"::Body::"+token,kind:"full"},{text:"Body::"+token,kind:"equivalent"},{text:token,kind:"equivalent"},
   ...(token.includes("#")?[{text:"::Body::"+providerName,kind:"whole"}]:[])];
 expect(copy,JSON.stringify({form,token})).toEqual(copyUnavailable?[]:expected);
 for(const choice of copy){
   const ordinary=parseDslSourceReference(choice.text);
   const parsed=parseDslAuthoredGeometryOperandReference(choice.text)??(ordinary.kind==="valid"?ordinary.reference:null);
   if(!parsed)throw Error("Non-DSL copy string");
   const declaration=resolveAuthoredSourceGeometryDeclaration(compiled.sourceLexicalNamespace!,use,parsed.path);
   expect(declaration?.statementId).toBe(compiled.statementMap.statementIdByStatementIndex?.get(compiled.statementMap.byElementId.get(provider.id)!.statementIndex));
   expect(parsed.property??null).toBe(choice.kind==="whole"?null:token.split("#")[1]??null);
 }
};


export const revealCopyDeclarationCases=[
 ["point","point Work=coordinate(x:11,y:12)",true,"freePoint","point"],
 ["line","line Work=segment(start:A,end:B)",true,"line","line"],
 ["path","path Work=from(source:L)",true,"materializedPath","line"],
 ["curve","curve Work=bezier(start:A,end:B,startAngle:45,startLength:5,endAngle:45,endLength:5)",true,"bezierCurve","bezierCurve"],
 ["arc","arc Work=arc(center:A,radius:3,start:0,end:180)",true,"arcLine","arcLine"],
 ["text",'text Work=label(text:"X",anchor:A,size:3)',false,"text","text"],
 ["image",'image Work=image(source:"guide.png",origin:A,naturalWidthPx:300,naturalHeightPx:150,sourceDpi:300)',false,"image","image"]
] as const;
export const proveRevealCopyDeclarationRole=async({form,saved,geometryCopy,elementType,computedKind}:{form:string;saved:boolean;geometryCopy:boolean;elementType:string;computedKind:string})=>{
 const {source,compiled}=await fixture(form,saved);
 expect(compiled.diagnostics).toEqual([]);
 if(!isLastGoodDslDocument(compiled))throw Error("Missing complete declaration "+form);
 const selected=compiled.document.elements.find(row=>row.name==="Work")!;
 expect(selected.type).toBe(elementType);
 const from=source.normalizedSource.indexOf(form)+form.indexOf("Work")+1;
 const canvas=queryDslCanvasRevealSourceTarget({source,compiled,position:from});
 const output=queryDslOutputPreviewRevealSourceTarget({source,compiled,position:from});
 if(canvas.status!=="resolved"||output.status!=="resolved"||output.target.kind!=="geometry")throw Error("Missing declaration target");
 expect(canvas.target).toMatchObject({kind:"statement-owner"});
 expect(projectDslRevealRuntimeTarget({target:canvas.target,compiled,elements:compiled.document.elements,moduleGeometryRuntime:compiled.moduleGeometryRuntime}).candidates).toEqual([selected.id]);
 expect(projectDslOutputPreviewRevealRuntimeTarget({target:output.target,compiled,elements:compiled.document.elements,moduleGeometryRuntime:compiled.moduleGeometryRuntime}))
   .toMatchObject({status:"resolved",target:{runtimeElementIds:[selected.id]}});
 expect(isDslOutputPreviewRevealSourceTargetStructurallyAvailable({target:output.target,compiled})).toBe(true);
 expect(queryDslSourceGeometryReferenceCopy(source,compiled,from)).toEqual(geometryCopy?[
   {text:"::Body::Work",kind:"full"},{text:"Body::Work",kind:"equivalent"},{text:"Work",kind:"equivalent"}]:[]);
 const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
 expect(prepared.rustEligible).toBe(true);
 const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
 if(typeof binary!=="string")throw Error("Missing actual Rust declaration proof");
 const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
 try{
   const evaluation=evaluationPayloadToResult(await rust.evaluateInput(prepared.input));
   const geometry=evaluation.computedGeometry.get(selected.id);
   expect(geometry?.elementId).toBe(selected.id);
   expect(geometry?.kind).toBe(computedKind);
   const candidate=referencePickCandidateForSelectedElement({compiled,evaluation,selectedElementId:selected.id,
     canvasEligibleElementIds:new Set([selected.id]),singleCanvasCopy:true,stagedAuthoredMembers:true});
   const leaves=canvasReferenceCopyLeavesForCandidate(candidate,true);
   if(geometryCopy){
     expect(candidate?.identity.sourceStatementId).toBe(compiled.statementMap.statementIdByStatementIndex?.get(compiled.statementMap.byElementId.get(selected.id)!.statementIndex));
     expect(leaves.some(leaf=>leaf.reference.base==="Body::Work"||leaf.reference.base==="::Body::Work")).toBe(true);
   }else expect(leaves).toEqual([]);
 }finally{rust.dispose();}
};

// Structured forms are not ordinary construction registry entries, but use
// the same authored operand resolver and the same independent owner oracle.
export const revealCopyStructuredCases=[
 ["argument.transformation.extend.to","extend L#end(to:B)","to:","B"],
 ["argument.transformation.move.from","move Rail(from:A,to:B)","from:","A"],
 ["argument.transformation.move.to","move Rail(from:A,to:B)","to:","B"],
 ["argument.transformation.mirrorMove.axis1","mirrorMove L(axis1:A,axis2:C)","axis1:","A"],
 ["argument.transformation.mirrorMove.axis2","mirrorMove L(axis1:A,axis2:C)","axis2:","C"],
] as const;
export const proveRevealCopyStructuredRole=async({form,prefix,token,saved}:{form:string;prefix:string;token:string;saved:boolean})=>
  proveOperand({form,token,saved,localOffset:form.indexOf(token,form.indexOf(prefix)+prefix.length),ownerOnly:false});

// Existing generated head Source Copy gaps, independently reproduced on
// protected main and tracked in #3027. Reveal itself remains applicable.
export const revealCopyGeneratedHeadCases=[
 ["generated.extract.source","extract Work(source:L,parts:[Lower:start..Mid,Upper:Mid..end])","source:","L",true],
 ["generated.extract.parts","extract Work(source:L,parts:[Lower:start..Mid,Upper:Mid..end])","start..","Mid",false],
 ["generated.transformCopy.startPoint","transformCopy Work(startPoint:A,endPoint:C,parts:[Copy:L])","startPoint:","A",false],
 ["generated.transformCopy.endPoint","transformCopy Work(startPoint:A,endPoint:C,parts:[Copy:L])","endPoint:","C",false],
 ["generated.transformCopy.parts","transformCopy Work(startPoint:A,endPoint:C,parts:[Copy:L])","Copy:","L",false]
] as const;
export const proveRevealCopyGeneratedHeadRole=async({form,prefix,token,saved,ownerOnly}:{form:string;prefix:string;token:string;saved:boolean;ownerOnly:boolean})=>
  proveOperand({form,token,saved,localOffset:form.indexOf(token,form.indexOf(prefix)+prefix.length),ownerOnly,copyUnavailable:true});

export const proveRevealCopyNamedBuiltinLabel=async(saved:boolean)=>{
 const form="const Work:number=pathDistance(path:L,point1:A,point2:B)";
 const {source,compiled}=await fixture(form,saved);
 expect(compiled.diagnostics).toEqual([]);
 for(const [label,token] of [["path","L"],["point1","A"],["point2","B"]] as const){
   const position=source.normalizedSource.indexOf(form)+form.indexOf(label+":")+1;
   expect(queryDslSourceGeometryReferenceCopy(source,compiled,position)).toEqual([
    {text:"::Body::"+token,kind:"full"},{text:"Body::"+token,kind:"equivalent"},{text:token,kind:"equivalent"}
   ]);
 }
 const scalar="point Work=offset(from:A,dx:3,dy:2)";
 const control=await fixture(scalar,saved);
 expect(control.compiled.diagnostics).toEqual([]);
 expect(queryDslSourceGeometryReferenceCopy(control.source,control.compiled,control.source.normalizedSource.indexOf(scalar)+scalar.indexOf("dx:")+1)).toEqual([]);
};

export const proveRevealCopyGeometryProperty=async(saved:boolean)=>{
 const form="const Work:number=L#length";
 const {source,compiled}=await fixture(form,saved);
 expect(compiled.diagnostics).toEqual([]);
 if(!isLastGoodDslDocument(compiled))throw Error("Missing complete property source");
 const provider=compiled.document.elements.find(row=>row.name==="L");
 expect(provider).toBeDefined();
 for(const offset of [0,2,5]){
   const position=source.normalizedSource.indexOf(form)+form.indexOf("L#length")+offset;
   const canvas=queryDslCanvasRevealSourceTarget({source,compiled,position});
   const output=queryDslOutputPreviewRevealSourceTarget({source,compiled,position});
   if(canvas.status!=="resolved"||canvas.target.kind!=="semantic"||output.status!=="resolved"||output.target.kind!=="semantic")throw Error("Expected semantic property");
   expect(canvas.target.semantic).toMatchObject({kind:"geometry-property",reference:{target:{kind:"sourceGeometryProperty",statementIndex:compiled.statementMap.byElementId.get(provider!.id)!.statementIndex,property:"length"}}});
   expect(projectDslRevealRuntimeTarget({target:canvas.target,compiled,elements:compiled.document.elements,moduleGeometryRuntime:compiled.moduleGeometryRuntime}).candidates).toEqual([provider!.id]);
   expect(projectDslOutputPreviewRevealRuntimeTarget({target:output.target,compiled,elements:compiled.document.elements,moduleGeometryRuntime:compiled.moduleGeometryRuntime})).toMatchObject({status:"resolved",target:{runtimeElementIds:[provider!.id]}});
   expect(queryDslSourceGeometryReferenceCopy(source,compiled,position)).toEqual([]);
 }
};

export const proveRevealCopyNamedModuleLabel=async(saved:boolean)=>{
 const definition=["module Use(Guide:line,Width:number) {","point P=onLine(from:Guide#start,distance:Width)","}"];
 const call="instance Work="+(saved?"lib::":"")+"Use(Guide:L,Width:3)";
 const normalizedSource=["nui 1",...(saved?['import "./lib.nui" as lib']:definition),
  "namespace Body {","point A=coordinate(x:0,y:0)","point B=coordinate(x:20,y:0)","line L=segment(start:A,end:B)",call,"}","group Pieces=Body::*",
  "layout Sheet {","place Pieces(at:(0,0))","}","svg S(layout:Sheet,layers:[default])"].join("\n");
 const source={normalizedSource,sourceRevision:1};
 const parsed=parseDslSnapshot(source,true);
 const ids=new Map(parsed.statements.map((_,i)=>[i,"module-label:"+i]));
 const graph=saved?await buildMultiDocumentImportGraph({root:{...source,kind:"root-current",documentId:documentIdFromHost("file:///module-label/root.nui")},
   stagedAuthoredEndpoint:true,rootStatementIdByStatementIndex:ids,declarationContributors:[moduleDeclarationContributor],
   loader:{loadSavedDependency:async()=>({status:"loaded",snapshot:{kind:"dependency-saved",documentId:documentIdFromHost("file:///module-label/lib.nui"),
     normalizedSource:["nui 1","export "+definition[0],...definition.slice(1)].join("\n"),savedSourceFingerprint:savedSourceFingerprintFromHost("module-label-v1")}})}}):undefined;
 const compiled=compileDslDocument(normalizedSource,{preparsed:graph?.nodes.get(graph.rootDocumentId)?.artifact.parsed??parsed,sourceRevision:1,stagedRootScalarReferenceRoles:true,
   assignedStatementIds:ids,...(graph?{moduleRuntimeContext:createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}))}:{})});
 expect(compiled.diagnostics).toEqual([]);
 if(!isLastGoodDslDocument(compiled))throw Error("Missing complete call");
 const provider=compiled.document.elements.find(row=>row.name==="L")!;
 const position=normalizedSource.indexOf(call)+call.indexOf("Guide:")+1;
 const canvas=queryDslCanvasRevealSourceTarget({source,compiled,position});
 if(canvas.status!=="resolved"||canvas.target.kind!=="semantic")throw Error("Expected named Module geometry operand");
 expect(canvas.target.semantic).toMatchObject({kind:"geometry-reference",exactOccurrence:"argument-label",reference:{target:{kind:"sourceGeometry",statementIndex:compiled.statementMap.byElementId.get(provider.id)!.statementIndex}}});
 expect(projectDslRevealRuntimeTarget({target:canvas.target,compiled,elements:compiled.document.elements,moduleGeometryRuntime:compiled.moduleGeometryRuntime}).candidates).toEqual([provider.id]);
 expect(queryDslSourceGeometryReferenceCopy(source,compiled,position)).toEqual([{text:"::Body::L",kind:"full"},{text:"Body::L",kind:"equivalent"},{text:"L",kind:"equivalent"}]);
 const scalar=normalizedSource.indexOf(call)+call.indexOf("Width:")+1;
 expect(queryDslCanvasRevealSourceTarget({source,compiled,position:scalar})).toMatchObject({status:"resolved",target:{kind:"statement-owner"}});
 expect(queryDslSourceGeometryReferenceCopy(source,compiled,scalar)).toEqual([]);
};

// Independent runtime type census witnesses, using valid ordinary forms.
// Each branch verifies its own selected drawable and actual computed kind.
export const revealCopyRuntimeConstructionCases=[
 ["offsetPoint","point","point Work=offset(from:A,dx:3,dy:2)"],
 ["polarOffsetPoint","point","point Work=polar(from:A,angle:45,distance:5)"],
 ["divisionPoint","point","point Work=between(start:A,end:B,ratio:0.4)"],
 ["lineDivisionPoint","point","point Work=onLine(from:L#start,distance:5)"],
 ["intersectionPoint","point","point Work=intersection(line1:L,line2:Rail)"],
 ["lineTangentOffsetPoint","point","point Work=tangentOffset(line:L,base:Mid,angle:90,distance:4)"],
 ["bezierExtremePoint","point","point Work=bezierExtremePoint(source:Curve1,direction:90)"],
 ["bezierBulgePoint","point","point Work=bezierBulgePoint(source:Curve1)"],
 ["materializedPoint","point","point Work=from(source:A)"],
 ["angleLengthLine","line","line Work=polar(start:A,angle:45,length:5)"],
 ["commonTangentLine","line","line Work=commonTangent(first:Circle1,second:Circle2,kind:@external,side:@left)"],
 ["materializedLine","line","line Work=from(source:L)"],
 ["splitLine","line","line Work=split(source:L,at:Mid)"],
 ["offsetLine","offsetLine","line Work=offset(sources:[L],distance:1,side:@left)"],
 ["joinedPath","joinedPath","line Work=join(paths:[L,Right],closed:false)"],
 ["polyline","polyline","line Work=polyline(points:[A,B],closed:false)"],
 ["threePointArcLine","arcLine","arc Work=through(point1:A,point2:C,point3:B)"],
 ["cornerRadiusArcLine","arcLine","arc Work=corner(end1:L#end,end2:Right#start,radius:2)"]
] as const;

export const revealCopyImmutableCases=[
 ["point","point","coordinate(x:11,y:12)"],
 ["line","line","segment(start:A,end:B)"],
 ["bezierCurve","path","bezier(start:A,end:B,startAngle:45,startLength:5,endAngle:45,endLength:5)"],
 ["arcLine","path","arc(center:A,radius:3,start:0,end:180)"],
 ["offsetLine","path","offset(sources:[L],distance:1,side:@left)"],
 ["joinedPath","path","join(paths:[L,Right],closed:false)"],
 ["polyline","path","polyline(points:[A,B],closed:false)"]
] as const;
export const proveRevealCopyImmutableRole=async({kind,type,construction,saved}:{kind:string;type:string;construction:string;saved:boolean})=>{
 const form="const Work:"+type+"="+construction+"\n"+type+" Draw=from(source:Work)";
 const {source,compiled}=await fixture(form,saved);
 expect(compiled.diagnostics).toEqual([]);
 if(!isLastGoodDslDocument(compiled))throw Error("Missing complete immutable fixture");
 const elements=compiled.document.elements;
 expect(elements.find(row=>row.name==="Work")).toBeUndefined();
 const draw=elements.find(row=>row.name==="Draw")!;
 const index=compiled.statements.findIndex(row=>row.kind==="typedDeclaration"&&row.name==="Work");
 const statementId=compiled.statementMap.statementIdByStatementIndex?.get(index);
 expect(statementId).toBeDefined();
 const position=source.normalizedSource.indexOf(form)+form.lastIndexOf("source:Work")+"source:".length+1;
 const canvas=queryDslCanvasRevealSourceTarget({source,compiled,position}),output=queryDslOutputPreviewRevealSourceTarget({source,compiled,position});
 if(canvas.status!=="resolved"||canvas.target.kind!=="semantic"||output.status!=="resolved"||output.target.kind!=="semantic")throw Error("Missing immutable source role");
 expect(canvas.target.semantic.reference.target?.kind).toBe("geometryValue");
 expect(projectDslRevealRuntimeTarget({target:canvas.target,compiled,elements,moduleGeometryRuntime:compiled.moduleGeometryRuntime})).toEqual({candidates:[null],ownerCandidates:[draw.id]});
 expect(projectDslOutputPreviewRevealRuntimeTarget({target:output.target,compiled,elements,moduleGeometryRuntime:compiled.moduleGeometryRuntime})).toMatchObject({status:"resolved",target:{runtimeElementIds:[draw.id]}});
 const prepared=prepareRustEvaluation(elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
 expect(prepared.rustEligible).toBe(true);
 const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
 if(typeof binary!=="string")throw Error("Missing actual Rust immutable proof");
 const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
 try{
   const evaluation=evaluationPayloadToResult(await rust.evaluateInput(prepared.input));
   expect(evaluation.errors).toEqual([]);
   const matching=[...(evaluation.computedGeometryValues?.values()??[])].filter(row=>row.occurrence.sourceStatementId===statementId);
   expect(matching).toHaveLength(1);
   expect(matching[0]!.occurrence.instancePath).toEqual([]);
   expect(matching[0]!.value.kind).toBe(kind);
   const expected={occurrence:matching[0]!.occurrence,interfaceType:type,displayName:"Body::Work"};
   for(const target of [canvas.target,queryDslCanvasRevealSourceTarget({source,compiled,position:source.normalizedSource.indexOf(form)+"const ".length+1})]){
     const selected="status" in target?(target.status==="resolved"?target.target:null):target;
     if(!selected)throw Error("Missing authored const declaration target");
     const projected=projectDslRevealImmutableGeometry({target:selected,compiled,elements,moduleGeometryRuntime:compiled.moduleGeometryRuntime});
     expect(projected).toEqual(expected);
     const shape=projected&&currentImmutableRevealGeometry(evaluation,projected);
     expect(shape).not.toBeNull();
     const bounds=shape&&immutableRevealGeometryBounds(shape);
     expect(bounds).not.toBeNull();
     if(kind==="point")expect(bounds).toEqual({minX:11,maxX:11,minY:12,maxY:12});
     if(kind==="line")expect(bounds).toEqual({minX:0,maxX:50,minY:0,maxY:0});
     if(kind==="arcLine")expect(bounds).toEqual({minX:-3,maxX:3,minY:0,maxY:3});
   }
   expect(evaluation.computedGeometry.get(draw.id)?.kind).toBe(kind);
   expect(evaluation.computedGeometry.has(statementId!)).toBe(false);
 }finally{rust.dispose();}
};
