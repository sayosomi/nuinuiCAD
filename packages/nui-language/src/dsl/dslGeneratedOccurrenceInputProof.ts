import type { GeometryInputTarget,GeometryValueOccurrence } from "../model/cadDocumentTypes";
import type { CompiledDslDocument } from "./dslDocument";
import type {GeometryValueProgramEntry,GeometryValueProgramNode} from "./moduleGeometryValueProgram";
import {geometryValueOccurrenceKey} from "../model/geometryValueOccurrence";
import type { SourceSnapshot } from "./logicalStatementSourceMap";
import type { DslCanvasRevealSourceTarget } from "./dslCanvasRevealQuery";
import { authoredGeometryValueOperands,authoredCarryScalarSites, authoredGeometryReadOnlyAuthority, authoredGeometrySiteOwner } from "./dslAuthoredGeometrySemanticSites";
import { exactPhysicalSpan } from "./dslDiagnosticSpan";
import { projectDslRevealRuntimeStatementOwner, isGeneratedRevealDeclaration } from "./dslRevealRuntimeProjection";
import { semanticInstancePaths,isGeneratedPublicScalarOperand } from "./dslRevealOccurrencePaths";
import { sourceOwnerForRuntimeElementId,authoredRuntimeSourceOccurrences,exactAuthoredRuntimeSourceOccurrenceFor } from "./sourceOwnership";
import {moduleParameterScalarBindingIdFor,moduleScalarBindingIdFor,moduleScalarDeclarationVersionIdFor,moduleIterationIdFor} from "../scalars/moduleScalarRuntime";
import {sourceCarryStatementIdFor} from "../scalars/immutableCarryIdentity";
import {materializedRuntimeElementId,moduleOwnerIdFor} from "./moduleMaterialization";
import {publicSlotTarget} from "./moduleSemanticEditor";
import {resolveExactModuleGeometryExportOccurrence} from "./dslModuleExportPickSource";
import {moduleCarryBindingIdFor,type GeneratedOccurrenceAuthoredInputSite} from "./moduleGeometryRuntimeLowering";
import {propertyBindingOccurrenceKey} from "../scalars/propertyBindingCompiler";
import type {BindingControlMetadata} from "../scalars/bindingVersions";
import type {CompiledNumericBinding} from "../scalars/numericBindingCompiler";
import {bindingIdForStableStatementId} from "../scalars/bindingCatalog";
import {sameAuthoredScalarTree} from "../scalars/authoredScalarTree";
import {projectAuthoredIndexedGeometryProperty,projectAuthoredConstructionInput,type ScalarExpressionAst} from "../scalars/expressionAst";
import type {ModuleScalarExpressionSemantic,ModuleDefinitionSemantic,ModuleGeometryBuiltinArgumentSemantic} from "./moduleSemanticTypes";
import {inheritedCallLocalArgument,type TypedScalarExpression,type TypedBuiltinArgument} from "../scalars/typedExpressionAst";

/** A selected authored direct geometry operand and its actual compiler-lowered
 * singleton slots. This is not a native occurrence selection: an index may
 * select a different generated geometry in each execution of the consumer. */
export type GeneratedOccurrenceInputProof = {
  site: NonNullable<ReturnType<typeof authoredGeometrySiteOwner>>;
  role: string;
  addresses: readonly {
    consumerTemplateId: string;
    parameterKey: string;
    targetMemberIndex: number;
    expectedParameterTargets?:readonly GeometryInputTarget[];
    scalarVersion?:{
      bindingId:string;sourceOrder:number;
      localControl?:BindingControlMetadata;
      loopOwners?:readonly {ownerStatementId:string;templateForGroupId:string;scopeId:string;iterationBindingId:string;generic?:true}[];
    };
    expectedScalarInitializer?:TypedScalarExpression;
    geometryValue?:{occurrence:GeometryValueOccurrence};
    expectedGeometryValueEntry?:GeometryValueProgramEntry;
    numericParameter?:string;
    /** Standalone public-slot read, with no ordinary consumer. */
    publicExport?:{sourceOrder:number};
    expectedNumericBinding?:CompiledNumericBinding;
    carryVersion?:{
      ownerStatementId:string;ownerTemplateId:string;bindingId:string;nextBindingId:string;nextSourceOrder:number;phase:"seed"|"next";
      ownerChain:readonly {ownerStatementId:string;templateForGroupId:string}[];
      loopOwners?:readonly {ownerStatementId:string;templateForGroupId:string;scopeId:string;iterationBindingId:string;generic?:true}[];
    };
    targetTemplateId: string;
    /** Additional physical-slot spellings that must be present and agree in the actual native wire. */
    aliasParameterKeys?: readonly string[];
    /** Compiler wire comparison, not a second scalar or geometry evaluator. */
    expectedTarget: Extract<GeometryInputTarget, {kind:"forGroupOccurrence"}>;
  }[];
};

const singletonGeneratedTarget = (value: GeometryInputTarget | readonly GeometryInputTarget[] | undefined) =>
  value && "kind" in value && value.kind === "forGroupOccurrence" && value.index !== null ? value : undefined;
const withoutSourceText = <T extends GeometryInputTarget>(target:T):T => {
  const wire={...target} as T & {sourceText?:string};
  delete wire.sourceText;
  return wire;
};

/** Scalar builtin operands are authored call slots, including endpoint
 * projections. Match the canonical semantic operand, not a spelling or a
 * same-template index elsewhere in the same scalar expression. */
const authoredScalarExpressionsAt=(compiled:CompiledDslDocument,index:number):ModuleScalarExpressionSemantic[]=>{
  const analysis=compiled.moduleSemanticAnalysis??compiled.sourceSemanticAnalysis;
  if(!analysis)return [];
  const id=compiled.statementMap?.statementIdByStatementIndex?.get(index);
  if(!id)return [];
  return [
    ...[analysis.rootScalarExpressionsByStatementId.get(id)?.expression].filter((row):row is ModuleScalarExpressionSemantic=>!!row),
    ...(analysis.rootElementScalarExpressionsByStatementId.get(id)??[]).map(row=>row.expression),
    ...analysis.definitions.flatMap(definition=>definition.bodyStatements.filter(row=>row.statementIndex===index&&row.statementId===id)
      .flatMap(row=>row.scalarExpressions.map(site=>site.expression))),
    ...(authoredGeometryValueOperands(analysis,index)?.scalars??[]),
    ...authoredCarryScalarSites(compiled,analysis).filter(row=>row.sourceIndex===index).map(row=>row.expression)
  ];
};
const selectedBuiltinArgument=(compiled:CompiledDslDocument,semantic:Extract<import("./dslAuthoredGeometrySemanticSites").DslAuthoredGeometrySemanticTarget,{kind:"geometry-reference"}>)=>{
  const expressions=authoredScalarExpressionsAt(compiled,semantic.sourceStatementIndex);
  const candidates=new Map<string,ModuleGeometryBuiltinArgumentSemantic>();
  for(const expression of expressions)for(const arg of expression.geometryBuiltinArguments){
    if(JSON.stringify(arg.reference)!==JSON.stringify(semantic.reference)||arg.endpointKey!==semantic.authoredEndpoint?.key)continue;
    candidates.set(JSON.stringify(arg),arg);
  }
  return candidates.size===1?[...candidates.values()][0]!:null;
};
const scalarOccurrenceSelection=(selection:DslCanvasRevealSourceTarget,compiled:CompiledDslDocument|undefined)=>{
  if(selection.kind!=="semantic")return null;
  const semantic=selection.semantic;
  if(semantic.kind==="geometry-property"){
    const target=semantic.reference.target;
    return target?.kind==="forGroupOccurrenceProperty"&&target.index!==null&&semantic.reference.resolution==="resolved"?
      {target,span:semantic.reference.span,role:"geometry-property",referenceText:semantic.referenceText,builtin:undefined}:null;
  }
  if(semantic.kind==="geometry-reference"&&!semantic.exactOccurrence&&compiled){
    const target=semantic.reference.target;
    if(target?.kind!=="forGroupOccurrence"||target.index===null||semantic.reference.resolution!=="resolved")return null;
    const builtin=selectedBuiltinArgument(compiled,semantic);
    if(!builtin)return null;
    return {target,span:builtin.endpointKey?builtin.span:semantic.reference.span,role:semantic.reference.role,
      referenceText:semantic.referenceText,builtin};
  }
  return null;
};
const selectedPublicScalarOccurrence=(selection:DslCanvasRevealSourceTarget,compiled:CompiledDslDocument|undefined)=>{
  if(selection.kind!=="semantic"||!compiled)return null;
  const semantic=selection.semantic;
  if(semantic.kind==="geometry-property"){
    const target=semantic.reference.target;
    if(target?.kind!=="deferredModuleExportProperty"||!["resolved","deferred"].includes(semantic.reference.resolution))return null;
    if(!authoredScalarExpressionsAt(compiled,semantic.sourceStatementIndex).some(expression=>expression.geometryProperties.some(ref=>JSON.stringify(ref)===JSON.stringify(semantic.reference))))return null;
    return {target,span:semantic.reference.span,role:"geometry-property",referenceText:semantic.referenceText,builtin:undefined};
  }
  if(semantic.kind==="geometry-reference"&&!semantic.exactOccurrence){
    const target=semantic.reference.target,builtin=selectedBuiltinArgument(compiled,semantic);
    if(target?.kind!=="deferredModuleExport"||!builtin||!["resolved","deferred"].includes(semantic.reference.resolution))return null;
    return {target,span:builtin.endpointKey?builtin.span:semantic.reference.span,role:semantic.reference.role,referenceText:semantic.referenceText,builtin};
  }
  return null;
};
type ScalarOperandSelection=NonNullable<ReturnType<typeof scalarOccurrenceSelection>|ReturnType<typeof selectedPublicScalarOccurrence>>;
const generatedScalarSelection=(selection:DslCanvasRevealSourceTarget,compiled:CompiledDslDocument|undefined)=>
  scalarOccurrenceSelection(selection,compiled)??selectedPublicScalarOccurrence(selection,compiled);

const sameSpan=(a:{start:number;end:number}|undefined,b:{start:number;end:number}|undefined)=>!!a&&!!b&&a.start===b.start&&a.end===b.end;
const scalarOccurrenceNodes=(root:TypedScalarExpression,template:string,site:{kind:"property"|"builtin";property?:string;index:ModuleScalarExpressionSemantic;span:{start:number;end:number};builtin?:ModuleGeometryBuiltinArgumentSemantic},offset=0,indexOffset=offset)=>{
  const matches=(runtime:{start:number;end:number}|undefined,authored:{start:number;end:number}|undefined)=>!!runtime&&!!authored&&
    runtime.start===authored.start+offset&&runtime.end===authored.end+offset;
  const matchesIndex=(runtime:{start:number;end:number}|undefined)=>!!runtime&&runtime.start===site.index.ast.span.start+indexOffset&&runtime.end===site.index.ast.span.end+indexOffset;
  const found:{path:string[];index:TypedScalarExpression;sourceOrder:number}[]=[];
  const work:{node:TypedScalarExpression;path:string[]}[]=[{node:root,path:[]}];
  let remaining=20_000;
  while(work.length){
    if(--remaining<0)return [];
    const {node,path}=work.pop()!;
    if(path.length>256)return [];
    const visit=(child:TypedScalarExpression|null|undefined,...steps:string[])=>{if(child)work.push({node:child,path:[...path,...steps]});};
    if(node.kind==="geometryProperty"){
      const index=node.forGroupOccurrenceIndex;
      if(site.kind==="property"&&node.forGroupOccurrenceTemplateElementId===template&&
        node.property===site.property&&matches(node.span,site.span)&&index&&matchesIndex(index.span)&&
        node.targetSourceOrder!==null)found.push({path:[...path,"property"],index,sourceOrder:node.targetSourceOrder});
      if(index)visit(index,"occurrenceIndex");
    }else if(node.kind==="call"){
      for(const [ordinal,arg] of node.args.entries()){
        if(arg.kind==="scalar")visit(arg.expression,"arg",String(ordinal));
        else if(site.kind==="builtin"&&arg.target?.kind==="forGroupOccurrence"&&
          arg.target.templateElementId===template&&arg.target.index&&matchesIndex(arg.target.index.span)&&
          site.builtin?.builtinName===node.name&&site.builtin.argumentIndex===ordinal&&matches(node.span,site.builtin.callSpan)&&
          (site.builtin.endpointKey?arg.kind==="geometryEndpoint"&&arg.endpointKey===site.builtin.endpointKey:arg.kind==="geometryReference")){
          found.push({path:[...path,"geometryArg",String(ordinal)],index:arg.target.index,sourceOrder:arg.target.targetSourceOrder});
        }
        if(arg.kind!=="scalar"&&arg.target?.kind==="forGroupOccurrence"&&arg.target.index)visit(arg.target.index,"geometryArgIndex",String(ordinal));
      }
    }else if(node.kind==="binary"){visit(node.left,"left");visit(node.right,"right");}
    else if(node.kind==="unary")visit(node.operand,"operand");
    else if(node.kind==="group"&&!node[inheritedCallLocalArgument])visit(node.expression,"group");
    else if(node.kind==="valueIf"){visit(node.condition,"condition");visit(node.thenBranch,"then");visit(node.elseBranch,"else");}
    else if(node.kind==="valueMatch"){visit(node.scrutinee,"scrutinee");node.arms.forEach((arm,i)=>visit(arm.expression,"arm",String(i)));}
  }
  return found;
};

/** Decode the exact compiler-owned child path from a prepared typed version.
 * Shared by wire admission, not a second scalar evaluator. */
export const selectedScalarGeneratedIndexAtPath=(root:TypedScalarExpression,encoded:string)=>{
  let path:unknown;
  try{path=JSON.parse(encoded);}catch{return null;}
  if(!Array.isArray(path)||!path.length||path.length>256||!path.every(step=>typeof step==="string")||JSON.stringify(path)!==encoded)return null;
  const ordinalFor=(value:unknown)=>typeof value==="string"&&/^(0|[1-9]\d*)$/.test(value)&&Number.isSafeInteger(Number(value))&&Number(value)<20_000?Number(value):null;
  let node:TypedScalarExpression|undefined=root;
  for(let i=0;i<path.length&&node;i++){
    const step=path[i];
    if(step==="property"&&node.kind==="geometryProperty"&&i===path.length-1&&node.forGroupOccurrenceIndex&&
       node.forGroupOccurrenceTemplateElementId&&node.targetSourceOrder!==null)
      return {index:node.forGroupOccurrenceIndex,template:node.forGroupOccurrenceTemplateElementId,sourceOrder:node.targetSourceOrder};
    if(step==="geometryArg"&&node.kind==="call"&&i+1===path.length-1){
      const ordinal=ordinalFor(path[i+1]);
      if(ordinal===null)return null;
      const arg=node.args[ordinal];
      if(arg&&arg.kind!=="scalar"&&arg.target?.kind==="forGroupOccurrence"&&arg.target.index)
        return {index:arg.target.index,template:arg.target.templateElementId,sourceOrder:arg.target.targetSourceOrder};
      return null;
    }
    if(step==="occurrenceIndex"&&node.kind==="geometryProperty")node=node.forGroupOccurrenceIndex??undefined;
    else if(step==="geometryArgIndex"&&node.kind==="call"){
      const ordinal=ordinalFor(path[++i]);if(ordinal===null)return null;
      const arg:TypedBuiltinArgument|undefined=node.args[ordinal];
      node=arg&&arg.kind!=="scalar"&&arg.target?.kind==="forGroupOccurrence"?arg.target.index??undefined:undefined;
    }
    else if(step==="left"&&node.kind==="binary")node=node.left;
    else if(step==="right"&&node.kind==="binary")node=node.right;
    else if(step==="operand"&&node.kind==="unary")node=node.operand;
    else if(step==="group"&&node.kind==="group"&&!node[inheritedCallLocalArgument])node=node.expression;
    else if(step==="condition"&&node.kind==="valueIf")node=node.condition;
    else if(step==="then"&&node.kind==="valueIf")node=node.thenBranch;
    else if(step==="else"&&node.kind==="valueIf")node=node.elseBranch??undefined;
    else if(step==="scrutinee"&&node.kind==="valueMatch")node=node.scrutinee;
    else if(step==="arm"&&node.kind==="valueMatch"){
      const ordinal=ordinalFor(path[++i]);if(ordinal===null)return null;node=node.arms[ordinal]?.expression;
    }
    else if(step==="arg"&&node.kind==="call"){
      const ordinal=ordinalFor(path[++i]);if(ordinal===null)return null;
      const argument:TypedBuiltinArgument|undefined=node.args[ordinal];
      node=argument?.kind==="scalar"?argument.expression:undefined;
    }else return null;
  }
  return null;
};

/** The index can itself read generated geometry. Reuse the typed tree proof
 * with compiler-owned semantic receiver identities at every nested node. */
const proveGeneratedIndexTree=(compiled:CompiledDslDocument,index:ModuleScalarExpressionSemantic,runtime:TypedScalarExpression,
  path:readonly string[],definition:ModuleDefinitionSemantic|undefined,offset=0):boolean=>{
  const contexts:ModuleScalarExpressionSemantic[]=[index];
  const visited=new Set<ModuleScalarExpressionSemantic>(contexts);
  for(let i=0;i<contexts.length;i++){
    if(contexts.length>20_000)return false;
    const row=contexts[i]!;
    for(const target of [...row.geometryProperties.map(p=>p.target),...row.geometryBuiltinArguments.map(a=>a.reference.target)]){
      const nested=target?.kind==="forGroupOccurrence"||target?.kind==="forGroupOccurrenceProperty"?target.index:null;
      if(nested&&!visited.has(nested)){visited.add(nested);contexts.push(nested);}
    }
  }
  const unique=<T,>(rows:readonly T[])=>{
    const byKey=new Map(rows.map(row=>[JSON.stringify(row),row]));return byKey.size===1?[...byKey.values()][0]:undefined;
  };
  const canonicalElement=(statementId:string,statementIndex:number)=>{
    const ownership={...compiled,statementMap:compiled.statementMap!};
    const candidates=compiled.moduleRuntimeContext&&definition?.identity?
      authoredRuntimeSourceOccurrences(ownership,statementIndex,definition.identity.documentId)?.map(row=>row.owner.runtimeElementId)??[]:
      projectDslRevealRuntimeStatementOwner(compiled,statementIndex).candidates;
    const ids=candidates.filter(id=>{
      if(id===null)return false;
      const owner=sourceOwnerForRuntimeElementId({...compiled,statementMap:compiled.statementMap!},id);
      return owner?.sourceStatementId===statementId&&owner.sourceStatementIndex===statementIndex&&
        JSON.stringify(owner.origin?.runtimeInstancePath??owner.origin?.instancePath??[])===JSON.stringify(path);
    });
    return ids.length===1?ids[0]:undefined;
  };
  return sameAuthoredScalarTree(index.ast,runtime,(sourceRef,runtimeRef)=>{
    const binding=unique(contexts.flatMap(row=>row.references.filter(ref=>ref.name===sourceRef.name&&sameSpan(ref.span,sourceRef.span)&&
      sameSpan(ref.nameSpan,sourceRef.nameSpan)&&ref.resolution==="resolved").map(ref=>ref.target)));
    const expected=binding?.kind==="parameter"&&definition&&binding.definitionStatementId===definition.statementId
      ?moduleParameterScalarBindingIdFor(path,definition.statementId,String(binding.parameterIndex)):
      binding?.kind==="moduleLocal"&&definition&&!binding.carryBindingId?moduleScalarBindingIdFor(path,definition.statementId,binding.statementId):
      binding?.kind==="documentBinding"?binding.bindingId:binding?.kind==="iteration"?(definition?moduleIterationIdFor(path,binding.statementId):`binding:iteration:${binding.statementId}`):undefined;
    return !!expected&&runtimeRef.bindingId===expected;
  },offset,(source,node)=>{
    if(node.kind!=="geometryProperty")return undefined;
    const syntax=source.kind==="geometryProperty"?source:source.kind==="referenceAccess"?
      projectAuthoredIndexedGeometryProperty(source)??projectAuthoredConstructionInput(source):null;
    if(!syntax&&source.kind!=="referenceAccess")return null;
    const reference=unique(contexts.flatMap(row=>row.geometryProperties.filter(ref=>sameSpan(ref.span,source.span)&&ref.resolution==="resolved")));
    const target=reference?.target;
    if(!target||target.kind!=="forGroupOccurrenceProperty"&&target.kind!=="sourceGeometryProperty"||
      target.property!==node.property||syntax&&(syntax.property!==reference.property||reference.geometryName!==syntax.elementName)||
      node.targetSourceOrder===null)return null;
    const canonical=canonicalElement(target.statementId,target.statementIndex);
    if(!canonical)return null;
    if(target.kind==="sourceGeometryProperty")return node.elementId===canonical&&!node.forGroupOccurrenceIndex?[]:null;
    if(node.forGroupOccurrenceTemplateElementId!==canonical||!node.forGroupOccurrenceIndex||!target.index||
       !syntax?.occurrenceIndex||!sameSpan(syntax.occurrenceIndex.span,target.index.ast.span)||
       (target.pointKey??null)!==(node.forGroupOccurrencePointKey??null))return null;
    return [[target.index.ast,node.forGroupOccurrenceIndex]] satisfies [ScalarExpressionAst,TypedScalarExpression][];
  },(source,argument)=>{
    const selected=unique(contexts.flatMap(row=>row.geometryBuiltinArguments.filter(arg=>
      (sameSpan(arg.span,source.span)||sameSpan(arg.reference.span,source.span))&&
      arg.reference.resolution==="resolved")));
    const target=selected?.reference.target,actual=argument.target;
    if(!target||!actual||target.kind!=="forGroupOccurrence"&&target.kind!=="sourceGeometry"||
       (selected.endpointKey??target.pointKey??null)!==(actual.pointKey??null))return null;
    const canonical=canonicalElement(target.statementId,target.statementIndex);
    if(!canonical)return null;
    if(target.kind==="sourceGeometry")return (!actual.kind||actual.kind==="drawable")&&actual.statementId===canonical?[]:null;
    if(actual.kind!=="forGroupOccurrence"||actual.templateElementId!==canonical||!actual.index||!target.index)return null;
    return [[target.index.ast,actual.index]] satisfies [ScalarExpressionAst,TypedScalarExpression][];
  });
};

/** Both local operands and exported aliases use their actual compiler-owned
 * producer and index lexical context. The consumer version is independent. */
const generatedScalarOperand=(compiled:CompiledDslDocument,selected:{target:ScalarOperandSelection["target"];span:{start:number;end:number};role:string;referenceText:string;builtin?:ModuleGeometryBuiltinArgumentSemantic},
  path:readonly string[],definition:ModuleDefinitionSemantic|undefined)=>{
  const target=selected.target,statementMap=compiled.statementMap;
  if(!statementMap)return null;
  const ownership={...compiled,statementMap};
  const samePath=(a:readonly string[],b:readonly string[])=>JSON.stringify(a)===JSON.stringify(b);
  const context=compiled.moduleRuntimeContext;
  let template:string,index:ModuleScalarExpressionSemantic,indexPath:readonly string[],indexDefinition:ModuleDefinitionSemantic|undefined,geometryType:"point"|"line"|"path",publicAlias=false;
  if(target.kind==="forGroupOccurrence"||target.kind==="forGroupOccurrenceProperty"){
    if(!target.index||!isGeneratedRevealDeclaration(compiled,target.statementIndex)||
      context&&(target.identity?.documentId!==context.rootDocumentId||target.identity.localIdentity!==target.statementId))return null;
    const templates=projectDslRevealRuntimeStatementOwner(compiled,target.statementIndex).candidates;
    if(!templates.length||templates.some(id=>id===null)||new Set(templates).size!==templates.length||templates.length>1000)return null;
    const matches=templates.filter(id=>{
      if(id===null)return false;
      const owner=sourceOwnerForRuntimeElementId(ownership,id);
      return owner?.sourceStatementId===target.statementId&&owner.sourceStatementIndex===target.statementIndex&&
        samePath(owner.origin?.runtimeInstancePath??owner.origin?.instancePath??[],path);
    });
    if(matches.length!==1||!matches[0])return null;
    template=matches[0];index=target.index;indexPath=path;indexDefinition=definition;geometryType=target.category==="point"?"point":"line";
  }else{
    const published=compiled.moduleGeometryRuntime?.resolvePublishedGeometryInput?.(target,path);
    const alias=published?.input;
    if(!published||alias?.kind!=="forGroupOccurrenceSource"||!alias.index||
      context&&(!target.instanceIdentity||!target.exportedIdentity||
        published.exported.exportedIdentity?.documentId!==target.exportedIdentity.documentId||
        published.exported.exportedIdentity?.localIdentity!==target.exportedIdentity.localIdentity))return null;
    const producer=sourceOwnerForRuntimeElementId(ownership,alias.templateElementId);
    if(!producer||!samePath(alias.templateOwnerPath??[],producer.origin?.runtimeInstancePath??producer.origin?.instancePath??[])||
      context&&!exactAuthoredRuntimeSourceOccurrenceFor(ownership,alias.templateElementId))return null;
    template=alias.templateElementId;index=alias.index;indexPath=alias.currentPath??published.instancePath;geometryType=alias.geometryType;publicAlias=true;
    const rows=compiled.moduleMaterialization?.executionStatements.filter(row=>row.type==="moduleInstance"&&samePath(row.instancePath,indexPath))??[];
    if(indexPath.length){
      if(rows.length!==1)return null;
      const origin=rows[0]!.origin;
      indexDefinition=context?context.definitionFor(origin?.moduleDefinitionIdentity):
        (compiled.moduleSemanticAnalysis??compiled.sourceSemanticAnalysis)?.definitionsByStatementId.get(origin?.moduleDefinitionStatementId??"");
      if(!indexDefinition)return null;
    }
  }
  const site={kind:selected.builtin?"builtin" as const:"property" as const,
    ...("property" in target?{property:target.property}:{}),index,span:selected.span,builtin:selected.builtin};
  return {template,index,indexPath,indexDefinition,geometryType,site,publicAlias};
};

/** A typed const declaration, including each materialized Module instance.
 * For controlled declarations retain the compiler's exact owner chain; the
 * native scheduler supplies actual execution contexts, never lexical guesses. */
export const proveGeneratedScalarVersionSite=(source:SourceSnapshot,compiled:CompiledDslDocument,selection:DslCanvasRevealSourceTarget):GeneratedOccurrenceInputProof|null=>{
  const selected=generatedScalarSelection(selection,compiled);
  if(!selected||selection.kind!=="semantic"||!compiled.statementMap)return null;
  const sourceIndex=selection.semantic.sourceStatementIndex,statement=compiled.statements[sourceIndex];
  const authority=authoredGeometryReadOnlyAuthority(source,compiled);
  if(!authority||statement?.kind!=="typedDeclaration"||statement.bindingKind!=="const")return null;
  const physical=exactPhysicalSpan(compiled.spans,statement,selected.span);
  if(physical?.sourceRevision!==source.sourceRevision||physical.segments.length!==1)return null;
  const site=authoredGeometrySiteOwner(authority,sourceIndex,physical.segments[0]!);
  if(!site||site.expectedText!==selected.referenceText)return null;
  const definitions=[...(compiled.moduleSemanticAnalysis??compiled.sourceSemanticAnalysis)?.definitionsByStatementId.values()??[]]
    .filter(definition=>definition.localScalars.some(local=>local.statementIndex===sourceIndex&&local.statementId===site.statementId));
  if(definitions.length>1)return null;
  const definition=definitions[0];
  const paths=semanticInstancePaths(compiled,sourceIndex,true);
  if(!paths?.length||paths.length>1000)return null;
  const addresses:GeneratedOccurrenceInputProof["addresses"][number][]=[];
  for(const row of paths){
    const path=row.runtime;
    if(definition?!path.length:path.length>0)return null;
    const operand=generatedScalarOperand(compiled,selected,path,definition);
    if(!operand)return null;
    const {template,index,indexPath,indexDefinition,geometryType,site:operandSite}=operand;
    const versionId=definition?moduleScalarDeclarationVersionIdFor(path,definition.statementId,site.statementId):site.statementId;
    const bindingId=definition?moduleScalarBindingIdFor(path,definition.statementId,site.statementId):bindingIdForStableStatementId(site.statementId);
    const version=compiled.bindingVersions?.versionsById.get(versionId);
    const canonical=compiled.bindingVersions?.versions.filter(row=>row.id===versionId);
    if(canonical?.length!==1||canonical[0]!==version&&JSON.stringify(canonical[0])!==JSON.stringify(version)||
       version?.kind!=="declare"||version.id!==versionId||version.bindingId!==bindingId||
       version.initialState.kind==="poisoned"||!version.initializer)return null;
    if(version.control.ownerChain.length>256||version.control.ownerChain.some(owner=>owner.kind!=="forGroup"&&owner.kind!=="conditionalBranch"))return null;
    const found=scalarOccurrenceNodes(version.initializer,template,operandSite);
    if(found.length!==1)return null;
    const node=found[0]!;
    if(!proveGeneratedIndexTree(compiled,index,node.index,indexPath,indexDefinition))return null;
    addresses.push({consumerTemplateId:versionId,parameterKey:JSON.stringify(node.path),targetMemberIndex:0,targetTemplateId:template,
      scalarVersion:{bindingId,sourceOrder:version.sourceOrder,...(version.control.ownerChain.length?{localControl:version.control}:{})},
      expectedScalarInitializer:version.initializer,
      expectedTarget:{kind:"forGroupOccurrence",templateElementId:template,geometryType,
        targetSourceOrder:node.sourceOrder,index:node.index}});
  }
  const proof={site,role:selected.role,addresses};
  return JSON.stringify(proof).length<=1_048_576?proof:null;
};

/** A scalar drawing parameter has an exact compiler-owned numeric carrier,
 * distinct from a linear const initializer or a direct geometry field. */
export const proveGeneratedNumericParameterSite=(source:SourceSnapshot,compiled:CompiledDslDocument,selection:DslCanvasRevealSourceTarget):GeneratedOccurrenceInputProof|null=>{
  const selected=generatedScalarSelection(selection,compiled);
  if(!selected||selection.kind!=="semantic"||!compiled.statementMap||!compiled.document)return null;
  const sourceIndex=selection.semantic.sourceStatementIndex,statement=compiled.statements[sourceIndex];
  const authority=authoredGeometryReadOnlyAuthority(source,compiled);
  if(!authority||statement?.kind!=="element"||statement.extractPart)return null;
  const physical=exactPhysicalSpan(compiled.spans,statement,selected.span);
  if(physical?.sourceRevision!==source.sourceRevision||physical.segments.length!==1)return null;
  const site=authoredGeometrySiteOwner(authority,sourceIndex,physical.segments[0]!);
  if(!site||site.expectedText!==selected.referenceText)return null;
  const analysis=compiled.moduleSemanticAnalysis??compiled.sourceSemanticAnalysis;
  if(!analysis)return null;
  const definitions=analysis.definitions.filter(d=>d.bodyStatements.some(b=>b.statementIndex===sourceIndex&&b.statementId===site.statementId));
  if(definitions.length>1)return null;
  const definition=definitions[0];
  const authoredSites=definition?definition.bodyStatements.find(b=>b.statementIndex===sourceIndex)?.scalarExpressions:
    analysis.rootElementScalarExpressionsByStatementId.get(site.statementId);
  const matching=authoredSites?.filter(row=>row.parameterKey!==null&&(
    selection.semantic.kind==="geometry-property"?row.expression.geometryProperties.some(p=>JSON.stringify(p)===JSON.stringify(selection.semantic.reference)):
    row.expression.geometryBuiltinArguments.some(arg=>JSON.stringify(arg.reference)===JSON.stringify(selection.semantic.reference))));
  if(matching?.length!==1)return null;
  const carrier=matching[0]!,key=carrier.parameterKey;
  if(!key)return null;
  const consumers=projectDslRevealRuntimeStatementOwner(compiled,sourceIndex).candidates;
  if(!consumers.length||consumers.length>1000||consumers.some(id=>id===null)||
    new Set(consumers).size!==consumers.length)return null;
  const addresses:GeneratedOccurrenceInputProof["addresses"][number][]=[];
  for(const consumer of consumers){
    if(consumer===null)return null;
    const owner=sourceOwnerForRuntimeElementId({...compiled,statementMap:compiled.statementMap},consumer);
    if(!owner||owner.sourceStatementId!==site.statementId||owner.sourceStatementIndex!==sourceIndex)return null;
    const path=owner.origin?.runtimeInstancePath??owner.origin?.instancePath??[];
    if(definition?(!path.length||owner.origin?.moduleDefinitionStatementId!==definition.statementId):path.length>0)return null;
    const operand=generatedScalarOperand(compiled,selected,path,definition);
    if(!operand)return null;
    const {template,index,indexPath,indexDefinition,geometryType,site:operandSite,publicAlias}=operand;
    const bindings=[
      ...(!definition?[compiled.numericBindings?.get(propertyBindingOccurrenceKey(sourceIndex,key))]:[]),
      ...compiled.materializedNumericBindings?.filter(row=>row.elementId===consumer&&row.binding.parameterKey===key).map(row=>row.binding)??[]
    ].filter((binding):binding is CompiledNumericBinding=>!!binding);
    if(bindings?.length!==1||!bindings[0]?.typedExpression)return null;
    const binding=bindings[0],initializer=binding.typedExpression!;
    // The two existing numeric lowerers use statement-local or expression-
    // local spans. Prove one complete affine coordinate frame by the entire
    // carrier extent, then require the exact selected child/index in it.
    const span=carrier.expression.ast.span,offset=initializer.span.start-span.start;
    if(initializer.span.end!==span.end+offset||offset!==0&&offset!==-span.start)return null;
    const found=scalarOccurrenceNodes(initializer,template,operandSite,offset,publicAlias?0:offset);
    if(found.length!==1)return null;
    const node=found[0]!;
    if(!proveGeneratedIndexTree(compiled,index,node.index,indexPath,indexDefinition,publicAlias?0:offset))return null;
    addresses.push({consumerTemplateId:consumer,parameterKey:JSON.stringify(node.path),targetMemberIndex:0,targetTemplateId:template,
      numericParameter:key,expectedNumericBinding:binding,expectedTarget:{kind:"forGroupOccurrence",templateElementId:template,
        geometryType,targetSourceOrder:node.sourceOrder,index:node.index}});
  }
  const proof={site,role:selected.role,addresses};
  return JSON.stringify(proof).length<=1_048_576?proof:null;
};

/** Exact immutable scalar carry initializer or next, with explicit source
 * owner and ancestor execution frames. The native scheduler owns execution. */
export const proveGeneratedCarrySite=(source:SourceSnapshot,compiled:CompiledDslDocument,selection:DslCanvasRevealSourceTarget):GeneratedOccurrenceInputProof|null=>{
  const selected=generatedScalarSelection(selection,compiled),analysis=compiled.moduleSemanticAnalysis??compiled.sourceSemanticAnalysis;
  if(!selected||selection.kind!=="semantic"||!compiled.statementMap||!analysis||!compiled.bindingVersions)return null;
  const sourceIndex=selection.semantic.sourceStatementIndex,statement=compiled.statements[sourceIndex];
  if(!statement)return null;
  const authority=authoredGeometryReadOnlyAuthority(source,compiled);
  if(!authority)return null;
  const physical=exactPhysicalSpan(compiled.spans,statement,selected.span);
  if(physical?.sourceRevision!==source.sourceRevision||physical.segments.length!==1)return null;
  const site=authoredGeometrySiteOwner(authority,sourceIndex,physical.segments[0]!);
  if(!site||site.expectedText!==selected.referenceText)return null;
  const matches=authoredCarryScalarSites(compiled,analysis).filter(row=>row.sourceIndex===sourceIndex&&
    (selection.semantic.kind==="geometry-property"?row.expression.geometryProperties.some(ref=>JSON.stringify(ref)===JSON.stringify(selection.semantic.reference)):
      row.expression.geometryBuiltinArguments.some(arg=>JSON.stringify(arg.reference)===JSON.stringify(selection.semantic.reference))));
  if(matches.length!==1)return null;
  const chosen=matches[0]!,definition=chosen.definition,owner=compiled.statements[chosen.ownerIndex];
  const ownerId=compiled.statementMap.statementIdByStatementIndex?.get(chosen.ownerIndex);
  if(owner?.kind!=="element"||owner.type!=="forGroup"||!ownerId||!owner.forCarries?.[chosen.carryIndex])return null;
  const chain:number[]=[];
  let enclosing=owner.enclosing;
  while(enclosing){
    if(chain.length>256)return null;
    const ancestor=compiled.statements[enclosing.statementIndex];
    if(!ancestor||enclosing.statementIndex>=chosen.ownerIndex)return null;
    if(ancestor.kind==="moduleDefinition"||ancestor.kind==="example")break;
    if(ancestor.kind==="element"&&ancestor.type==="forGroup")chain.unshift(enclosing.statementIndex);
    enclosing=ancestor.enclosing;
  }
  if(chosen.phase==="next")chain.push(chosen.ownerIndex);
  const paths=semanticInstancePaths(compiled,chosen.ownerIndex,true);
  if(!paths?.length||paths.length>1000)return null;
  const addresses:GeneratedOccurrenceInputProof["addresses"][number][]=[];
  const sourceBindingId=bindingIdForStableStatementId(sourceCarryStatementIdFor(ownerId,chosen.carryIndex));
  if(chosen.bindingId&&chosen.bindingId!==sourceBindingId)return null;
  for(const row of paths){
    const path=row.runtime;
    if(definition?!path.length:path.length>0)return null;
    const operand=generatedScalarOperand(compiled,selected,path,definition);
    if(!operand)return null;
    const {template,index,indexPath,indexDefinition,geometryType,site:operandSite,publicAlias}=operand;
    const resolveOwner=(index:number)=>{
      const id=compiled.statementMap?.statementIdByStatementIndex?.get(index);
      if(!id)return null;
      const candidates=projectDslRevealRuntimeStatementOwner(compiled,index).candidates.filter(element=>{
        if(element===null)return false;
        const runtime=sourceOwnerForRuntimeElementId({...compiled,statementMap:compiled.statementMap!},element);
        return runtime?.sourceStatementId===id&&runtime.sourceStatementIndex===index&&
          JSON.stringify(runtime.origin?.runtimeInstancePath??runtime.origin?.instancePath??[])===JSON.stringify(path);
      });
      return candidates.length===1&&candidates[0]?{ownerStatementId:definition?moduleOwnerIdFor(path,id):id,templateForGroupId:candidates[0]}:null;
    };
    const runtimeOwner=resolveOwner(chosen.ownerIndex);
    const ownerChain=chain.map(resolveOwner);
    if(!runtimeOwner||ownerChain.some(row=>!row))return null;
    const plan=compiled.bindingVersions.immutableForGroups?.get(runtimeOwner.ownerStatementId);
    const bindingId=definition?moduleCarryBindingIdFor(path,sourceBindingId):sourceBindingId;
    const carries=plan?.carries.filter(c=>c.bindingId===bindingId);
    if(plan?.ownerStatementId!==runtimeOwner.ownerStatementId||carries?.length!==1||!carries[0]?.nextBindingId)return null;
    const carry=carries[0]!,initializer=chosen.phase==="seed"?carry.initializer:carry.nextExpression;
    const offset=initializer.span.start-chosen.expression.ast.span.start;
    if(initializer.span.end!==chosen.expression.ast.span.end+offset||offset!==0&&offset!==-chosen.expression.ast.span.start)return null;
    const found=scalarOccurrenceNodes(initializer,template,operandSite,offset,publicAlias?0:offset);
    if(found.length!==1)return null;
    const node=found[0]!;
    if(!proveGeneratedIndexTree(compiled,index,node.index,indexPath,indexDefinition,publicAlias?0:offset))return null;
    addresses.push({consumerTemplateId:chosen.phase==="seed"?bindingId:carry.nextBindingId!,parameterKey:JSON.stringify(node.path),targetMemberIndex:0,targetTemplateId:template,
      expectedScalarInitializer:initializer,carryVersion:{ownerStatementId:runtimeOwner.ownerStatementId,ownerTemplateId:runtimeOwner.templateForGroupId,
        bindingId,nextBindingId:carry.nextBindingId!,nextSourceOrder:carry.nextSourceOrder,phase:chosen.phase,
        ownerChain:ownerChain.filter((row):row is NonNullable<typeof row>=>!!row)},
      expectedTarget:{kind:"forGroupOccurrence",templateElementId:template,geometryType,targetSourceOrder:node.sourceOrder,index:node.index}});
  }
  const proof={site,role:selected.role,addresses};
  return JSON.stringify(proof).length<=1_048_576?proof:null;
};

/** Standalone authored export RHS has no ordinary consumer. Its
 * canonical public-slot occurrence and compiler lowering authorize a
 * selected-only read; an unused export must not create a normal consumer. */
export const proveGeneratedExportOccurrenceSite=(
  source:SourceSnapshot,compiled:CompiledDslDocument,selection:DslCanvasRevealSourceTarget
)=>{
  if(selection.kind!=="semantic"||selection.semantic.kind!=="geometry-reference"||
    selection.semantic.exactOccurrence!=="export-entry"||selection.semantic.authoredEndpoint)return null;
  const semantic=selection.semantic,reference=semantic.reference,target=reference.target;
  if(target?.kind!=="forGroupOccurrence"||!target.index||reference.resolution!=="resolved")return null;
  const authority=authoredGeometryReadOnlyAuthority(source,compiled),runtime=compiled.moduleGeometryRuntime;
  const sourceIndex=semantic.sourceStatementIndex,statement=compiled.statements[sourceIndex];
  if(!authority||!compiled.document||!compiled.statementMap||!runtime?.lowerSelectedGeneratedExportInput||
    statement?.kind!=="moduleExportBlock"||authority.root&&(target.identity?.documentId!==authority.root.documentId||
    target.identity.localIdentity!==target.statementId)||!isGeneratedRevealDeclaration(compiled,target.statementIndex))return null;
  const matches=compiled.moduleSemanticAnalysis?.definitions.flatMap(definition=>definition.exports.flatMap(entry=>{
    const slot=entry.sourceSlot;
    return entry.kind==="geometry"&&slot&&slot.blockStatementIndex===sourceIndex&&
      definition.sourceExportEntries?.[slot.entryIndex]===slot&&JSON.stringify(slot.geometryOperand)===JSON.stringify(reference)
      ?[{definition,slot}]:[];
  }))??[];
  const matched=matches.length===1?matches[0]:undefined;
  if(!matched||authority.root&&matched.definition.identity?.documentId!==authority.root.documentId)return null;
  const {definition,slot}=matched,identity=publicSlotTarget(slot,definition.statementId);
  const physical=slot.targetPhysicalSpan,segment=physical?.segments[0];
  if(physical?.sourceRevision!==source.sourceRevision||physical.segments.length!==1||!segment)return null;
  const site=authoredGeometrySiteOwner(authority,sourceIndex,segment);
  if(!site||site.statementId!==slot.blockStatementId||site.expectedText.trim()!==reference.source.trim())return null;
  const paths=semanticInstancePaths(compiled,sourceIndex,true);
  if(!paths?.length||paths.length>1000)return null;
  const addresses:GeneratedOccurrenceInputProof["addresses"][number][]=[];
  for(const path of paths){
    const resolved=resolveExactModuleGeometryExportOccurrence(compiled,authority.root?.documentId,identity,path.runtime,false);
    const alias=resolved?.binding.input;
    if(alias?.kind!=="forGroupOccurrenceSource"||!alias.index||JSON.stringify(alias.index)!==JSON.stringify(target.index)||
      JSON.stringify(alias.templateOwnerPath??[])!==JSON.stringify(path.runtime))return null;
    const lowered=runtime.lowerSelectedGeneratedExportInput(alias,sourceIndex);
    const actual=lowered?.target;
    if(!lowered||!actual?.index||actual.templateElementId!==alias.templateElementId)return null;
    const producer=sourceOwnerForRuntimeElementId({...compiled,statementMap:compiled.statementMap},actual.templateElementId);
    if(!producer||producer.sourceStatementId!==target.statementId||producer.sourceStatementIndex!==target.statementIndex||
      JSON.stringify(producer.origin?.runtimeInstancePath??producer.origin?.instancePath??[])!==JSON.stringify(path.runtime))return null;
    const instanceId=materializedRuntimeElementId("moduleInstance",path.runtime);
    if(!compiled.document.elements.some(element=>element.id===instanceId&&element.type==="moduleInstance"))return null;
    addresses.push({consumerTemplateId:instanceId,parameterKey:JSON.stringify([identity.moduleStatementId,identity.statementId,identity.entryIndex]),
      targetMemberIndex:0,targetTemplateId:actual.templateElementId,publicExport:{sourceOrder:lowered.sourceOrder},expectedTarget:withoutSourceText(actual)});
  }
  const result={site,role:reference.role,addresses};
  return JSON.stringify(result).length<=1_048_576?result:null;
};

/** Exact structural path in the immutable geometry program. No source names
 * or synthesized runtime IDs are used by the wire validator. */
export const selectedGeometryValueGeneratedIndexAtPath=(root:GeometryValueProgramNode,encoded:string)=>{
  let path:unknown;try{path=JSON.parse(encoded);}catch{return null;}
  if(!Array.isArray(path)||!path.length||path.length>256||!path.every(step=>typeof step==="string")||JSON.stringify(path)!==encoded)return null;
  const terminal=path.at(-1);
  let node:unknown=root;
  for(const key of path.slice(0,-1)){
    if(!node||typeof node!=="object"||!Object.prototype.hasOwnProperty.call(node,key))return null;
    if(Array.isArray(node)&&(!/^(0|[1-9]\d*)$/.test(key)||Number(key)>=node.length))return null;
    node=(node as Record<string,unknown>)[key];
  }
  if(!node||typeof node!=="object"||!("kind" in node))return null;
  if(terminal==="index"&&node.kind==="forGroupOccurrence"&&"index" in node&&node.index&&
     "templateElementId" in node&&typeof node.templateElementId==="string"&&"targetSourceOrder" in node&&typeof node.targetSourceOrder==="number")
    return {index:node.index as TypedScalarExpression,template:node.templateElementId,sourceOrder:node.targetSourceOrder};
  if(terminal==="forGroupOccurrenceIndex"&&node.kind==="geometryProperty"&&"forGroupOccurrenceIndex" in node&&node.forGroupOccurrenceIndex&&
     "forGroupOccurrenceTemplateElementId" in node&&typeof node.forGroupOccurrenceTemplateElementId==="string"&&"targetSourceOrder" in node&&typeof node.targetSourceOrder==="number")
    return {index:node.forGroupOccurrenceIndex as TypedScalarExpression,template:node.forGroupOccurrenceTemplateElementId,sourceOrder:node.targetSourceOrder};
  return null;
};

/** The same recorded, actually lowered geometry field/member receipt is
 * used by direct selections and transparent immutable-alias selections. */
const admitRecordedGeometryInputSlot=(compiled:CompiledDslDocument,id:string,siteKey:string,proof:GeneratedOccurrenceAuthoredInputSite)=>{
  if(!compiled.statementMap||!compiled.document)return null;
  const runtime=compiled.moduleGeometryRuntime;
  const owner=sourceOwnerForRuntimeElementId({...compiled,statementMap:compiled.statementMap},id);
  if(!runtime||!owner||owner.sourceStatementIndex!==proof.statementIndex)return null;
  const key=proof.wireMember?.parameterKey??siteKey;
  const targetMemberIndex=proof.wireMember?.index??0;
  const raw=runtime.geometryInputTargetsByRuntimeElementId.get(id)?.get(key);
  const expectedParameterTargets=proof.wireMember&&Array.isArray(raw)?raw.map(withoutSourceText):undefined;
  if(proof.wireMember&&(!expectedParameterTargets||key!==proof.parameterKey||
    siteKey!==JSON.stringify([key,targetMemberIndex])||!Number.isSafeInteger(targetMemberIndex)||targetMemberIndex<0||targetMemberIndex>=expectedParameterTargets.length))return null;
  const actual=singletonGeneratedTarget(expectedParameterTargets?.[targetMemberIndex]??raw);
  if(!actual||!proof.loweredTarget||
    JSON.stringify(withoutSourceText(actual))!==JSON.stringify(withoutSourceText(proof.loweredTarget))||
    JSON.stringify(expectedParameterTargets)!==JSON.stringify(proof.loweredParameterTargets?.map(withoutSourceText)))return null;
  const aliasParameterKeys:string[]=[];
  const knot=/^intermediates:(0|[1-9]\d*):point$/.exec(proof.parameterKey);
  if(proof.wireMember){
    const rootTarget=compiled.geometryInputTargetsByElementId?.get(id)?.get(key);
    if(rootTarget!==undefined&&(!Array.isArray(rootTarget)||JSON.stringify(rootTarget.map(withoutSourceText))!==JSON.stringify(expectedParameterTargets)))return null;
  }else if(knot){
    const element=compiled.document.elements.find(element=>element.id===id);
    const knots=element?.type==="bezierCurve"?element.intermediatePoints:undefined;
    const member=knots?.[Number(knot[1])];
    if(!member||knots?.filter(k=>k.id===member.id).length!==1||key!==`intermediate:${member.id}:point`)return null;
    const rootAlias=compiled.geometryInputTargetsByElementId?.get(id)?.get(proof.parameterKey);
    if(owner.kind==="ordinary"&&rootAlias===undefined)return null;
    if(rootAlias!==undefined){
      const alias=singletonGeneratedTarget(rootAlias);
      if(!alias||JSON.stringify(withoutSourceText(alias))!==JSON.stringify(withoutSourceText(actual)))return null;
      aliasParameterKeys.push(proof.parameterKey);
    }
  }else{
    const pointSlot=/^points:(0|[1-9]\d*)$/.exec(key);
    const consumer=compiled.document.elements.find(element=>element.id===id);
    if(key!==proof.parameterKey&&!(proof.parameterKey==="points"&&pointSlot&&consumer?.type==="polyline"&&Number(pointSlot[1])<consumer.points.length))return null;
    const rootTarget=compiled.geometryInputTargetsByElementId?.get(id)?.get(key);
    if(rootTarget!==undefined){
      const duplicate=singletonGeneratedTarget(rootTarget);
      // Root's earlier authored alias sidecar can deliberately retain the
      // immutable value. The ordinary producer merges the recorded lowered
      // runtime slot over that exact key. Only the actual origin chain may
      // authorize that known representation difference.
      const rootAlias=!Array.isArray(rootTarget)&&"kind" in rootTarget&&rootTarget.kind==="geometryValue"&&
        proof.immutableAliasOrigins?.some(origin=>geometryValueOccurrenceKey(origin.occurrence)===geometryValueOccurrenceKey(rootTarget.occurrence))&&
        rootTarget.geometryType===actual.geometryType&&(rootTarget.pointKey??null)===(actual.pointKey??null)&&
        (rootTarget.stagePath===undefined||JSON.stringify(rootTarget.stagePath)===JSON.stringify(actual.stagePath))&&
        (rootTarget.sourceText===undefined||rootTarget.sourceText===proof.source);
      if(!rootAlias&&(!duplicate||JSON.stringify(withoutSourceText(duplicate))!==JSON.stringify(withoutSourceText(actual))))return null;
    }
  }
  return {actual,key,targetMemberIndex,expectedParameterTargets,aliasParameterKeys};
};

const proveGeneratedGeometryValueSite=(source:SourceSnapshot,compiled:CompiledDslDocument,selection:DslCanvasRevealSourceTarget):GeneratedOccurrenceInputProof|null=>{
  if(selection.kind!=="semantic"||!compiled.document||!compiled.statementMap)return null;
  const sourceIndex=selection.semantic.sourceStatementIndex,statement=compiled.statements[sourceIndex];
  const analysis=compiled.moduleSemanticAnalysis??compiled.sourceSemanticAnalysis;
  const operands=analysis&&authoredGeometryValueOperands(analysis,sourceIndex);
  const authority=authoredGeometryReadOnlyAuthority(source,compiled);
  if(!analysis||!operands||!authority||statement?.kind!=="typedDeclaration"||statement.bindingKind!=="const")return null;
  const semantic=selection.semantic;
  const scalar=generatedScalarSelection(selection,compiled);
  if(scalar&&!operands.scalars.some(expr=>semantic.kind==="geometry-property"?
    expr.geometryProperties.some(ref=>JSON.stringify(ref)===JSON.stringify(semantic.reference)):
    expr.geometryBuiltinArguments.some(arg=>JSON.stringify(arg.reference)===JSON.stringify(semantic.reference)&&arg.endpointKey===semantic.authoredEndpoint?.key)))return null;
  const direct=semantic.kind==="geometry-reference"&&!semantic.exactOccurrence&&!semantic.authoredEndpoint&&
    (semantic.reference.target?.kind==="forGroupOccurrence"&&semantic.reference.target.index&&semantic.reference.resolution==="resolved"||
     semantic.reference.target?.kind==="deferredModuleExport"&&["resolved","deferred"].includes(semantic.reference.resolution)&&
      isGeneratedPublicScalarOperand(compiled,sourceIndex,semantic.reference.target))&&
    operands.references.some(ref=>JSON.stringify(ref)===JSON.stringify(semantic.reference))
    ?semantic.reference:null;
  const selected=scalar??(direct&&(direct.target?.kind==="forGroupOccurrence"||direct.target?.kind==="deferredModuleExport")?
    {target:direct.target,span:direct.span,role:direct.role,referenceText:direct.source,builtin:undefined}:null);
  if(!selected)return null;
  // onLine's authored from endpoint is represented by the semantic path
  // operand plus the constructor-level endpoint key, not a pointKey on the
  // lowered target. Keep this special slot tied to that exact authored from.
  const endpointOwners=direct?operands.onLineOperands.filter(row=>JSON.stringify(row.from)===JSON.stringify(direct)):[];
  if(endpointOwners.length>1)return null;
  const endpointOwner=endpointOwners[0];
  if(endpointOwner&&(!direct?.target||!("pointKey" in direct.target)||direct.target.pointKey!==endpointOwner.endpointKey))return null;
  const physical=exactPhysicalSpan(compiled.spans,statement,selected.span);
  if(physical?.sourceRevision!==source.sourceRevision||physical.segments.length!==1)return null;
  const site=authoredGeometrySiteOwner(authority,sourceIndex,physical.segments[0]!);
  if(!site||site.expectedText!==selected.referenceText||site.statementId!==operands.value.statementId)return null;
  const definition=operands.value.ownerModuleDefinitionStatementId?analysis.definitionsByStatementId.get(operands.value.ownerModuleDefinitionStatementId):undefined;
  if(operands.value.ownerModuleDefinitionStatementId&&!definition)return null;
  const paths=semanticInstancePaths(compiled,sourceIndex,true);
  if(!paths?.length||paths.length>1000)return null;
  const entries=(compiled.geometryValueProgram??[]).filter(entry=>entry.sourceStatementId===site.statementId&&entry.sourceStatementIndex===sourceIndex&&
    entry.occurrence.sourceStatementId===site.statementId&&entry.declaredInterfaceType===operands.value.declaredInterfaceType&&
    entry.occurrence.mappedMemberIndex===undefined&&entry.occurrence.runtimeGeneration===undefined);
  // The compiler may omit a transparent public generated alias from the
  // geometry-value program entirely; its actual consumer retains the
  // lowered ordinal and the declaration-origin chain. Only a bare authored
  // alias (not a constructor/guard) can use that proof.
  const bare=operands.value.valueExpression?.kind==="reference"?operands.value.valueExpression.reference:
    !operands.value.valueExpression&&!operands.value.construction?operands.value.initializer:null;
  const transparent=!!direct&&!!bare&&JSON.stringify(bare)===JSON.stringify(direct);
  const pathKeys=new Set(paths.map(row=>JSON.stringify(row.runtime)));
  const entryKeys=entries.map(entry=>JSON.stringify(entry.occurrence.instancePath));
  if(pathKeys.size!==paths.length||new Set(entryKeys).size!==entryKeys.length||
    entryKeys.some(key=>!pathKeys.has(key))||(!transparent&&entries.length!==paths.length))return null;
  const proveAliasConsumers=(occurrence:GeometryValueOccurrence,operand:NonNullable<ReturnType<typeof generatedScalarOperand>>)=>{
    if(!direct||!direct.target)return null;
    const {template,index,indexPath,indexDefinition}=operand;
      const producer=sourceOwnerForRuntimeElementId({...compiled,statementMap:compiled.statementMap!},template);
      if(!producer)return null;
      const recorded=compiled.moduleGeometryRuntime?.geometryInputAuthoredOccurrenceSitesByRuntimeElementId;
      const aliasAddresses:GeneratedOccurrenceInputProof["addresses"][number][]=[];
      let work=0;
      for(const [id,slots] of recorded??[])for(const [slot,receipt] of slots){
        if(++work>20_000)return null;
        const origins=receipt.immutableAliasOrigins?.filter(origin=>geometryValueOccurrenceKey(origin.occurrence)===geometryValueOccurrenceKey(occurrence))??[];
        if(!origins.length)continue;
        if(origins.length!==1)return null;
        const origin=origins[0]!,decl=origin.declaration;
        if(decl.statementId!==site.statementId||decl.statementIndex!==sourceIndex||
          (authority.root&&(decl.identity?.documentId!==authority.root.documentId||decl.identity.localIdentity!==site.statementId))||
          decl.ownerModuleDefinitionStatementId!==operands.value.ownerModuleDefinitionStatementId)return null;
        if(direct.target.kind==="deferredModuleExport"){
          const backing=decl.backingTarget,publication=origin.publishedBinding;
          const published=compiled.moduleGeometryRuntime?.resolvePublishedGeometryInput?.(direct.target,occurrence.instancePath);
          if(backing?.kind!=="deferredModuleExport"||!publication||!published||
            JSON.stringify(publication.instancePath)!==JSON.stringify(published.instancePath)||
            publication.instanceStatementId!==direct.target.instanceStatementId||
            (authority.root&&(!direct.target.instanceIdentity||publication.instanceDocumentId!==direct.target.instanceIdentity.documentId||
              publication.instanceStatementId!==direct.target.instanceIdentity.localIdentity||
              !direct.target.exportedIdentity||JSON.stringify(publication.exportedIdentity)!==JSON.stringify(direct.target.exportedIdentity)))||
            JSON.stringify(publication.exportedIdentity)!==JSON.stringify(published.exported.exportedIdentity))return null;
          // The nested semantic alias can omit the instance qualifier. The
          // actual bound publication above must prove it before normalizing
          // only that field; all authored operand fields still match exactly.
          if(backing.instanceIdentity&&JSON.stringify(backing.instanceIdentity)!==JSON.stringify(direct.target.instanceIdentity))return null;
          if(JSON.stringify({...backing,instanceIdentity:direct.target.instanceIdentity})!==JSON.stringify(direct.target))return null;
        }else if(JSON.stringify(decl.backingTarget)!==JSON.stringify(direct.target))return null;
        const consumerOwner=sourceOwnerForRuntimeElementId({...compiled,statementMap:compiled.statementMap!},id);
        if(!consumerOwner)return null;
        const ctx=compiled.moduleRuntimeContext;
        // Ordinary root reverse owners intentionally have no materialized
        // origin/documentId. The current graph's root document is their
        // authority only after its exact statement identity agrees.
        const consumerDocument=ctx?.documentFor(consumerOwner.sourceDocumentId??
          (consumerOwner.kind==="ordinary"?ctx.rootDocumentId:undefined));
        if(ctx&&(!consumerDocument||consumerDocument.statementIdByStatementIndex.get(consumerOwner.sourceStatementIndex)!==consumerOwner.sourceStatementId))return null;
        const consumerAnalysis=ctx?consumerDocument?.moduleSemanticAnalysis:analysis;
        const consumerDefinition=consumerOwner.origin?.moduleDefinitionStatementId?
          ctx?ctx.definitionFor(consumerOwner.origin.moduleDefinitionIdentity):consumerAnalysis?.definitionsByStatementId.get(consumerOwner.origin.moduleDefinitionStatementId):undefined;
        if(consumerOwner.origin?.moduleDefinitionStatementId&&!consumerDefinition)return null;
        const consumerSites=consumerDefinition?.bodyStatements.find(body=>body.statementId===consumerOwner.sourceStatementId)?.geometryReferences??
          consumerAnalysis?.rootGeometryReferencesByStatementId.get(consumerOwner.sourceStatementId)??[];
        const outer=receipt.immutableAliasOrigins?.at(-1);
        const exactConsumer=consumerSites.filter(row=>!row.runtimeOnly&&sameSpan(row.span,receipt.span)&&row.parameterKey===receipt.parameterKey&&
          row.reference.source===receipt.source&&row.reference.role===receipt.role&&
          row.reference.target?.kind==="geometryValue"&&JSON.stringify(row.reference.target)===JSON.stringify(outer?.declaration));
        if(exactConsumer.length!==1)return null;
        const admitted=admitRecordedGeometryInputSlot(compiled,id,slot,receipt);
        if(!admitted||admitted.actual.templateElementId!==template||receipt.targetStatementId!==producer.sourceStatementId||
          (direct.target?.kind==="deferredModuleExport"&&(admitted.actual.pointKey??null)!==(direct.target.pointKey??null))||
          !admitted.actual.index||!proveGeneratedIndexTree(compiled,index,admitted.actual.index,indexPath,indexDefinition))return null;
        const {actual,key,targetMemberIndex,expectedParameterTargets,aliasParameterKeys}=admitted;
        aliasAddresses.push({consumerTemplateId:id,parameterKey:key,targetMemberIndex,targetTemplateId:template,
          ...(expectedParameterTargets?{expectedParameterTargets}:{}),...(aliasParameterKeys.length?{aliasParameterKeys}:{}),expectedTarget:withoutSourceText(actual)});
      }
    return aliasAddresses;
  };
  const addresses:GeneratedOccurrenceInputProof["addresses"][number][]=[];
  for(const row of paths){
    const path=row.runtime;
    if(definition?!path.length:path.length>0)return null;
    const matches=entries.filter(entry=>JSON.stringify(entry.occurrence.instancePath)===JSON.stringify(path));
    if(matches.length>1)return null;
    const entry=matches[0];
    const operand=generatedScalarOperand(compiled,selected,path,definition);
    if(!operand)return null;
    const {template,index,indexPath,indexDefinition}=operand;
    if(endpointOwner){
      const line=endpointOwner.line;
      const target=line.target;
      if(!direct||!sameSpan(line.span,direct.span)||!["resolved","deferred"].includes(line.resolution)||
        (target?.kind!=="forGroupOccurrence"&&target?.kind!=="deferredModuleExport")||target.pointKey!==undefined)return null;
      const lineOperand=generatedScalarOperand(compiled,{target,span:line.span,role:line.role,referenceText:line.source},path,definition);
      if(!lineOperand||lineOperand.template!==template||JSON.stringify(lineOperand.index)!==JSON.stringify(index)||
        JSON.stringify(lineOperand.indexPath)!==JSON.stringify(indexPath)||lineOperand.indexDefinition?.statementId!==indexDefinition?.statementId)return null;
    }
    if(transparent&&(!entry||direct?.target?.kind==="deferredModuleExport"||entry.lazy&&entry.construction.kind==="reference")){
      const aliasAddresses=proveAliasConsumers({sourceStatementId:site.statementId,instancePath:path},operand);
      if(!aliasAddresses)return null;
      if(aliasAddresses.length){
        if(addresses.length+aliasAddresses.length>1000)return null;
        addresses.push(...aliasAddresses);
        continue;
      }
    }
    if(!entry)return null;
    const candidates:{path:string[];index:TypedScalarExpression;sourceOrder:number}[]=[];
    const work:{node:unknown;path:string[];builtin?:{name:string;span:{start:number;end:number};ordinal:number;endpoint?:string};onLineEndpoint?:unknown}[]=[{node:entry.construction,path:[]}];
    let remaining=20_000;
    while(work.length){
      if(--remaining<0)return null;
      const item=work.pop()!,node=item.node;
      if(!node||typeof node!=="object")continue;
      if(item.path.length>255)return null;
      const obj=node as Record<string,unknown>;
      const add=(key:string)=>{
        const encoded=JSON.stringify([...item.path,key]);
        const actual=selectedGeometryValueGeneratedIndexAtPath(entry.construction,encoded);
        if(actual&&actual.template===template&&sameSpan(actual.index.span,index.ast.span)&&
          proveGeneratedIndexTree(compiled,index,actual.index,indexPath,indexDefinition))
          candidates.push({path:[...item.path,key],index:actual.index,sourceOrder:actual.sourceOrder});
      };
      if(obj.kind==="geometryProperty"&&scalar&&!selected.builtin&&"property" in selected.target&&
        obj.property===selected.target.property&&sameSpan(obj.span as {start:number;end:number}|undefined,selected.span))add("forGroupOccurrenceIndex");
      if(obj.kind==="forGroupOccurrence"){
        if(scalar?.builtin&&item.builtin&&item.builtin.name===scalar.builtin.builtinName&&
          item.builtin.ordinal===scalar.builtin.argumentIndex&&sameSpan(item.builtin.span,scalar.builtin.callSpan)&&
          (item.builtin.endpoint??null)===(scalar.builtin.endpointKey??null))add("index");
        else if(!scalar&&direct&&!item.builtin&&(direct.target?.kind==="forGroupOccurrence"||direct.target?.kind==="deferredModuleExport")&&
          (endpointOwner
            ? item.onLineEndpoint===endpointOwner.endpointKey&&obj.pointKey===undefined&&obj.geometryType==="path"
            : item.onLineEndpoint===undefined&&(obj.pointKey??null)===(direct.target.pointKey??null)))add("index");
      }
      // Use the compiler's literal JSON property/array structure. A builtin
      // target is tied to the exact call and argument ordinal, even when two
      // operands have identical authored text or resolve to the same row.
      for(const [key,child] of Object.entries(obj)){
        if(!child||typeof child!=="object")continue;
        if(key==="args"&&obj.kind==="call"&&Array.isArray(child)&&typeof obj.name==="string"){
          for(const [ordinal,arg] of child.entries()){
            if(!arg||typeof arg!=="object")continue;
            if(arg.kind==="scalar")work.push({node:arg.expression,path:[...item.path,"args",String(ordinal),"expression"]});
            else if(arg.target)work.push({node:arg.target,path:[...item.path,"args",String(ordinal),"target"],
              builtin:{name:obj.name,span:obj.span as {start:number;end:number},ordinal,endpoint:arg.kind==="geometryEndpoint"?arg.endpointKey:undefined}});
          }
        }else if(key==="line"&&obj.kind==="onLine"&&"kind" in child&&child.kind==="target"&&"target" in child){
          work.push({node:child.target,path:[...item.path,"line","target"],onLineEndpoint:obj.endpointKey??null});
        }else if(key!=="span"&&key!=="nameSpan"&&key!=="type")work.push({node:child,path:[...item.path,key]});
      }
    }
    if(candidates.length!==1)return null;
    const candidate=candidates[0]!;
    addresses.push({consumerTemplateId:geometryValueOccurrenceKey(entry.occurrence),parameterKey:JSON.stringify(candidate.path),targetMemberIndex:0,targetTemplateId:template,
      geometryValue:{occurrence:entry.occurrence},expectedGeometryValueEntry:entry,
      expectedTarget:{kind:"forGroupOccurrence",templateElementId:template,geometryType:endpointOwner?"path":operand.geometryType,targetSourceOrder:candidate.sourceOrder,index:candidate.index}});
  }
  const proof={site,role:selected.role,addresses};
  return JSON.stringify(proof).length<=1_048_576?proof:null;
};

export const isGeneratedOccurrenceInputSelection=(selection:DslCanvasRevealSourceTarget,compiled?:CompiledDslDocument):boolean=>{
  if(selection.kind==="semantic"){
    if(compiled&&!["element","typedDeclaration","next","moduleExportBlock"].includes(compiled.statements[selection.semantic.sourceStatementIndex]?.kind??""))return false;
    if(selection.semantic.kind==="geometry-reference"&&selection.semantic.exactOccurrence==="export-entry"&&
      selection.semantic.reference.target?.kind==="forGroupOccurrence"&&selection.semantic.reference.target.index!==null)return true;
    const kind=compiled?.statements[selection.semantic.sourceStatementIndex]?.kind;
    const scalar=generatedScalarSelection(selection,compiled);
    if(scalar&&compiled&&(kind==="typedDeclaration"||kind==="next"||kind==="element")){
      const target=scalar.target;
      if(target.kind==="forGroupOccurrence"||target.kind==="forGroupOccurrenceProperty")return true;
      if(isGeneratedPublicScalarOperand(compiled,selection.semantic.sourceStatementIndex,target))return true;
    }
  }
  if(selection.kind!=="semantic"||selection.semantic.kind!=="geometry-reference"||selection.semantic.exactOccurrence||selection.semantic.authoredEndpoint)return false;
  const target=selection.semantic.reference.target;
  if(target?.kind==="forGroupOccurrence")return target.index!==null;
  if(target?.kind!=="deferredModuleExport"||!compiled)return false;
  const sourceIndex=selection.semantic.sourceStatementIndex;
  if(compiled.statements[sourceIndex]?.kind==="typedDeclaration"&&
    (compiled.moduleSemanticAnalysis??compiled.sourceSemanticAnalysis)?.geometryValuesByStatementIndex.has(sourceIndex)&&
    isGeneratedPublicScalarOperand(compiled,sourceIndex,target))return true;
  const site=selection.semantic.reference;
  // Only an actually lowered generated export triggers selected inspection;
  // ordinary exports retain their established Reveal path.
  return projectDslRevealRuntimeStatementOwner(compiled,selection.semantic.sourceStatementIndex).candidates.some(id=>
    id!==null&&[...compiled.moduleGeometryRuntime?.geometryInputAuthoredOccurrenceSitesByRuntimeElementId?.get(id)?.values()??[]].some(proof=>
      proof.statementIndex===selection.semantic.sourceStatementIndex&&proof.span.start===site.span.start&&proof.span.end===site.span.end&&
      JSON.stringify(proof.publishedTarget)===JSON.stringify(target)));
};

export const proveGeneratedOccurrenceInputSite = (
  source: SourceSnapshot, compiled: CompiledDslDocument, selection: DslCanvasRevealSourceTarget
): GeneratedOccurrenceInputProof | null => {
  if(selection.kind==="semantic"&&selection.semantic.kind==="geometry-reference"&&selection.semantic.exactOccurrence==="export-entry")
    return proveGeneratedExportOccurrenceSite(source,compiled,selection);
  if(selection.kind==="semantic"&&compiled.statements[selection.semantic.sourceStatementIndex]?.kind==="typedDeclaration")
    return proveGeneratedGeometryValueSite(source,compiled,selection)??proveGeneratedScalarVersionSite(source,compiled,selection);
  const carry=proveGeneratedCarrySite(source,compiled,selection);
  if(carry)return carry;
  const numeric=proveGeneratedNumericParameterSite(source,compiled,selection);
  if(numeric)return numeric;
  if (selection.kind !== "semantic" || selection.semantic.kind !== "geometry-reference" ||
      selection.semantic.sourceStatementIndex !== selection.ownerSourceStatementIndex ||
      selection.semantic.exactOccurrence || selection.semantic.authoredEndpoint || !compiled.statementMap || !compiled.document) return null;
  const reference=selection.semantic.reference;
  const target=reference.target;
  if(!target||!(target.kind==="forGroupOccurrence"&&target.index!==null&&reference.resolution==="resolved"||
      target.kind==="deferredModuleExport"&&reference.resolution==="deferred"))return null;
  const sourceIndex=selection.semantic.sourceStatementIndex, statement=compiled.statements[sourceIndex];
  const authority=authoredGeometryReadOnlyAuthority(source,compiled);
  if (!authority || statement?.kind !== "element" || statement.extractPart ||
      target.kind==="forGroupOccurrence"&&!isGeneratedRevealDeclaration(compiled,target.statementIndex)) return null;
  if (authority.root && target.kind==="forGroupOccurrence" && (target.identity?.documentId!==authority.root.documentId || target.identity.localIdentity!==target.statementId)) return null;
  if(authority.root&&target.kind==="deferredModuleExport"&&
      (target.instanceIdentity?.documentId!==authority.root.documentId||target.instanceIdentity.localIdentity!==target.instanceStatementId))return null;
  const physical=exactPhysicalSpan(compiled.spans,statement,reference.span);
  const segment=physical?.segments[0];
  if (physical?.sourceRevision!==source.sourceRevision || physical.segments.length!==1 || !segment) return null;
  const site=authoredGeometrySiteOwner(authority,sourceIndex,segment);
  if (!site || site.expectedText!==reference.source || (target.kind==="forGroupOccurrence"?
      compiled.statementMap.statementIdByStatementIndex?.get(target.statementIndex)!==target.statementId:
      compiled.statementMap.statementIdByStatementIndex?.get(target.instanceStatementIndex)!==target.instanceStatementId)) return null;
  const candidateIds=projectDslRevealRuntimeStatementOwner(compiled,sourceIndex).candidates;
  const targetIds=target.kind==="forGroupOccurrence"?projectDslRevealRuntimeStatementOwner(compiled,target.statementIndex).candidates:[];
  if (!candidateIds.length || candidateIds.some(id=>id===null) || new Set(candidateIds).size!==candidateIds.length ||
      target.kind==="forGroupOccurrence"&&(!targetIds.length || targetIds.some(id=>id===null) || new Set(targetIds).size!==targetIds.length) ||
      candidateIds.length+targetIds.length>20_000) return null;
  const targets=new Set(targetIds);
  const runtime=compiled.moduleGeometryRuntime;
  if (!runtime?.geometryInputAuthoredOccurrenceSitesByRuntimeElementId) return null;
  const addresses: GeneratedOccurrenceInputProof["addresses"][number][]=[];
  for(const id of candidateIds){
    if(id===null)return null;
    const owner=sourceOwnerForRuntimeElementId({...compiled,statementMap:compiled.statementMap},id);
    if(!owner || owner.sourceStatementId!==site.statementId || owner.sourceStatementIndex!==sourceIndex ||
       (authority.root&&owner.sourceDocumentId!==undefined&&owner.sourceDocumentId!==authority.root.documentId))return null;
    const proven=[...(runtime.geometryInputAuthoredOccurrenceSitesByRuntimeElementId.get(id)??[])].filter(([,proof])=>
      proof.statementIndex===sourceIndex&&proof.span.start===reference.span.start&&proof.span.end===reference.span.end&&
      proof.role===reference.role&&proof.source===reference.source&&
      (target.kind==="forGroupOccurrence"?proof.targetStatementId===target.statementId&&!proof.publishedTarget:
        JSON.stringify(proof.publishedTarget)===JSON.stringify(target)));
    if(proven.length!==1)return null;
    const [siteKey,proof]=proven[0]!;
    const admitted=admitRecordedGeometryInputSlot(compiled,id,siteKey,proof);
    if(!admitted)return null;
    const {actual,key,targetMemberIndex,expectedParameterTargets,aliasParameterKeys}=admitted;
    const producer=sourceOwnerForRuntimeElementId({...compiled,statementMap:compiled.statementMap},actual.templateElementId);
    if(!producer||producer.sourceStatementId!==proof.targetStatementId)return null;
    const ownerPath=owner.origin?.runtimeInstancePath??owner.origin?.instancePath??[];
    const producerPath=producer.origin?.runtimeInstancePath??producer.origin?.instancePath??[];
    if(target.kind==="forGroupOccurrence"){
      if(!targets.has(actual.templateElementId)||producer.sourceStatementIndex!==target.statementIndex||
         JSON.stringify(producerPath)!==JSON.stringify(ownerPath))return null;
    }else{
      const published=runtime.resolvePublishedGeometryInput?.(target,ownerPath);
      const alias=published?.input;
      if(!published||alias?.kind!=="forGroupOccurrenceSource"||alias.index===null||
        alias.templateElementId!==actual.templateElementId||
        JSON.stringify(alias.templateOwnerPath??[])!==JSON.stringify(producerPath)||
        (authority.root&&(!target.exportedIdentity||published.exported.exportedIdentity?.documentId!==target.exportedIdentity.documentId||
          published.exported.exportedIdentity?.localIdentity!==target.exportedIdentity.localIdentity)))return null;
    }
    addresses.push({consumerTemplateId:id,parameterKey:key,targetMemberIndex,targetTemplateId:actual.templateElementId,
      ...(expectedParameterTargets?{expectedParameterTargets}:{}),
      ...(aliasParameterKeys.length?{aliasParameterKeys}:{}),expectedTarget:withoutSourceText(actual)});
  }
  const result={site,role:reference.role,addresses};
  return JSON.stringify(result).length<=1_048_576?result:null;
};
