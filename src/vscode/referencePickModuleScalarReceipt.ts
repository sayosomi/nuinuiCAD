import { isModuleGeometryInterfaceAssignable, completedModuleScalarArgumentPickSource, createDslSemanticOccurrenceIndex, dslSemanticIdentityKey, typedDependencyTopologyChangedSources, type DslReferencePickTarget, type RuntimeImpactSeeds } from "@nuinuicad/nui-language";
import type { LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { equalFinite } from "../geometry/runtimePublicationEquality";

type Measurement=NonNullable<NonNullable<ReturnType<typeof completedModuleScalarArgumentPickSource>>["measurement"]>;
type MeasurementTarget=NonNullable<ReturnType<typeof completedModuleScalarArgumentPickSource>>["measurementTargets"] extends ReadonlyMap<string,infer Target> ? Target : never;
const measurementTargetMatches=(actual:unknown,expected:MeasurementTarget|undefined)=>{
  if(!actual||typeof actual!=="object"||!expected)return false;
  const row=actual as import("@nuinuicad/nui-language").ScalarExpressionResolvedGeometryTarget;
  if(!isModuleGeometryInterfaceAssignable(row.geometryType,expected.geometryType)||row.pointKey!==expected.pointKey||
    !equalFinite(row.stagePath,expected.stagePath))return false;
  return expected.kind==="drawable"?(row.kind===undefined||row.kind==="drawable")&&row.statementId===expected.elementId:
    expected.kind==="geometryValue"&&row.kind==="geometryValue"&&equalFinite(row.occurrence,expected.occurrence);
};
const scalarOperandProjection=(expression:unknown,span:{start:number;end:number},shift:number,masked:boolean,measurement?:Measurement,expectedTarget?:MeasurementTarget)=>{
  let matches=0;
  const visit=(value:unknown):unknown=>{
    if(value===null||typeof value!=="object")return value;
    if(Array.isArray(value))return value.map(visit);
    const record=value as Record<string,unknown>,nodeSpan=record.span as {start:number;end:number}|undefined;
    const type=record.type as {kind:string}|undefined;
    if(masked&&measurement&&record.kind==="call"&&record.name===measurement.builtin&&
      nodeSpan?.start===measurement.callSpan.start&&nodeSpan?.end===measurement.callSpan.end&&Array.isArray(record.args)){
      const arg=record.args[measurement.ordinal] as Record<string,unknown>|undefined;
      if(!arg||!measurementTargetMatches(arg.target,expectedTarget)||(measurement.endpointKey?arg.kind!=="geometryEndpoint"||arg.endpointKey!==measurement.endpointKey:
        arg.kind!=="geometryReference"||arg.expectedGeometryType!==measurement.geometryType))return {kind:"unproved-measurement-operand"};
      matches++;
      return Object.fromEntries(Object.entries(record).map(([key,child])=>[key,key==="args"?
        (child as readonly unknown[]).map((row,index)=>index===measurement.ordinal?{kind:"selected-measurement-operand"}:visit(row)):visit(child)]));
    }
    if(masked&&!measurement&&nodeSpan?.start===span.start&&nodeSpan.end===span.end&&type?.kind==="number"&&
       ["numberLiteral","reference","geometryProperty","collectionIndex"].includes(String(record.kind))){
      matches++;
      return {kind:"selected-scalar-operand"};
    }
    if(typeof record.start==="number"&&typeof record.end==="number"&&Object.keys(record).length===2)
      return {start:record.start>=span.end?record.start+shift:record.start,end:record.end>=span.end?record.end+shift:record.end};
    return Object.fromEntries(Object.entries(record).map(([key,child])=>[key,visit(child)]));
  };
  const projected=visit(expression);
  return matches===Number(masked)?projected:null;
};

/** The only writable semantic runtime input is the selected formal scalar
 * initializer in each exact occurrence. Its retained AST, sibling arguments
 * and all other source identities must survive the operand change. */
export const moduleScalarArgumentPickTransitionSeeds=(before:LastGoodDslDocument,after:LastGoodDslDocument,
  oldTarget:DslReferencePickTarget,newTarget:DslReferencePickTarget):RuntimeImpactSeeds|null=>{
  const a=completedModuleScalarArgumentPickSource(before,oldTarget),b=completedModuleScalarArgumentPickSource(after,newTarget);
  if(!a||!b||a.instanceId!==b.instanceId||!equalFinite(a.definitionId,b.definitionId)||
    a.binding.parameterIndex!==b.binding.parameterIndex||!equalFinite(a.bindings,b.bindings)||!equalFinite(a.siblingBindings,b.siblingBindings))return null;
  const old=before.spans.sourceMap.source,next=after.spans.sourceMap.source;
  if(oldTarget.range.from!==newTarget.range.from||old.slice(0,oldTarget.range.from)!==next.slice(0,newTarget.range.from)||
    old.slice(oldTarget.range.to)!==next.slice(newTarget.range.to))return null;
  const delta=oldTarget.range.to-newTarget.range.to;
  if(!!a.measurement!==!!b.measurement)return null;
  if(a.measurement&&b.measurement&&(
    a.measurement.builtin!==b.measurement.builtin||a.measurement.ordinal!==b.measurement.ordinal||
    a.measurement.geometryType!==b.measurement.geometryType||!!a.measurement.endpointKey!==!!b.measurement.endpointKey||
    a.measurement.callSpan.start!==b.measurement.callSpan.start||a.measurement.callSpan.end!==b.measurement.callSpan.end+delta))return null;
  const identities=(doc:LastGoodDslDocument,range:{from:number;to:number},shift:number)=>{
    const result:string[]=[];
    for(const row of createDslSemanticOccurrenceIndex(doc).occurrences){
      if(row.from>=range.from&&row.to<=range.to)continue;
      if(row.from<range.to&&row.to>range.from)return null;
      const offset=row.from>=range.to?shift:0;
      result.push(JSON.stringify([row.from+offset,row.to+offset,row.kind,dslSemanticIdentityKey(row.identity)]));
    }
    return result.sort();
  };
  const oldIds=identities(before,oldTarget.range,0),newIds=identities(after,newTarget.range,delta);
  if(!oldIds||!newIds||!equalFinite(oldIds,newIds))return null;
  const bindings:string[]=[],versions:string[]=[];
  const oldGraph=before.typedDependencyGraph,newGraph=after.typedDependencyGraph;
  if(!oldGraph||!newGraph)return null;
  for(const {bindingId} of a.bindings){
    const oldVersions=before.bindingVersions?.versionIdsByBindingId.get(bindingId),newVersions=after.bindingVersions?.versionIdsByBindingId.get(bindingId);
    if(oldVersions?.length!==1||!equalFinite(oldVersions,newVersions))return null;
    const versionId=oldVersions[0]!;
    const oldVersion=before.bindingVersions?.versionsById.get(versionId),newVersion=after.bindingVersions?.versionsById.get(versionId);
    if(!oldVersion?.initializer||!newVersion?.initializer||oldVersion.bindingId!==bindingId||newVersion.bindingId!==bindingId||
      oldVersion.declaredType.kind!=="number"||newVersion.declaredType.kind!=="number")return null;
    const left=scalarOperandProjection(oldVersion.initializer,a.leafSpan,0,true,a.measurement,a.measurementTargets.get(bindingId)),right=scalarOperandProjection(newVersion.initializer,b.leafSpan,delta,true,b.measurement,b.measurementTargets.get(bindingId));
    if(!left||!right||!equalFinite(left,right))return null;
    bindings.push(bindingId);versions.push(versionId);
  }
  const retained=(old:unknown,next:unknown,bindingId:string)=>{
    if(bindings.includes(bindingId))return equalFinite(scalarOperandProjection(old,a.leafSpan,0,true,a.measurement,a.measurementTargets.get(bindingId)),scalarOperandProjection(next,b.leafSpan,delta,true,b.measurement,b.measurementTargets.get(bindingId)))&&
      scalarOperandProjection(old,a.leafSpan,0,true,a.measurement,a.measurementTargets.get(bindingId))!==null;
    if(a.siblingBindings.includes(bindingId))return equalFinite(old,scalarOperandProjection(next,b.leafSpan,delta,false));
    return equalFinite(old,next);
  };
  // Both scalar carriers are compiler authorities. Bind the exact selected
  // initializer in each, and retain every other version/program statement,
  // including sibling arguments whose logical span moves after the edit.
  const oldAll=before.bindingVersions?.versionsById,newAll=after.bindingVersions?.versionsById;
  if(!oldAll||!newAll||oldAll.size!==newAll.size)return null;
  for(const [id,row] of oldAll){
    const next=newAll.get(id);if(!next)return null;
    const {initializer:old,...oldMetadata}=row,{initializer:current,...newMetadata}=next;
    if(!equalFinite(oldMetadata,newMetadata)||!retained(old,current,row.bindingId))return null;
  }
  const oldStatements=before.scalarProgram?.statements??[],newStatements=after.scalarProgram?.statements??[];
  if(oldStatements.length!==newStatements.length)return null;
  for(let i=0;i<oldStatements.length;i++){
    const a=oldStatements[i]!,b=newStatements[i]!;
    const {declaration:old,...oldMetadata}=a,{declaration:next,...newMetadata}=b;
    const {initializer:oldExpression,...oldDeclaration}=old,{initializer:newExpression,...newDeclaration}=next;
    if(!equalFinite(oldMetadata,newMetadata)||!equalFinite(oldDeclaration,newDeclaration)||
      !retained(oldExpression,newExpression,a.bindingId))return null;
  }
  if(!equalFinite(before.scalarProgram?.collectionValues,after.scalarProgram?.collectionValues))return null;
  const changed=typedDependencyTopologyChangedSources(oldGraph,newGraph);
  if([...changed].some(id=>!bindings.some(binding=>"binding:"+binding===id)&&!versions.some(version=>"version:"+version===id)))return null;
  return {bindings,versions};
};
