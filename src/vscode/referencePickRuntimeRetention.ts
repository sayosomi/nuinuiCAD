import {
  bindingIdForStableStatementId, geometryValueOccurrenceKey, sourceOwnerForRuntimeElementId, dslValueTypesEqual, scalarExpressionTypesEqual, scalarValueMatchesType,
  typedDependencyEndpointId, authoredReferenceSlotOwnerFor, staticModuleOccurrencesFor, type CompiledDslDocument, type ScalarEvaluation, type ScalarExpressionType
} from "@nuinuicad/nui-language";
import type { PreparedRustEvaluation } from "../geometry/rustEvaluationRunner";
import type { EvaluationResult } from "../types/geometry";

/** Both native static schedules are compiler-owned: the versioned runtime
 * and the ordinary immutable scalar program. The latter publishes a
 * binding, not a fabricated runtime version; its stable authored declaration
 * identity comes from the canonical catalog and actual program statement. */
export const runtimeBindingPublicationPlan = (
  compiled:CompiledDslDocument,prepared:PreparedRustEvaluation,bindingId:string
) => {
  const versions=prepared.input.bindingVersions?.versions;
  if(versions){
    const matches=versions.filter(version=>version.bindingId===bindingId),version=matches[0];
    if(matches.length!==1||!version||typeof version.versionId!=="string"||typeof version.sourceOrder!=="number")return null;
    const canonical=compiled.bindingVersions?.versionsById.get(version.versionId);
    if(!canonical||canonical.bindingId!==bindingId||canonical.sourceOrder!==version.sourceOrder||
       canonical.initializer!==version.initializer||canonical.declaredType!==version.declaredType)return null;
    return {declarationId:canonical.id,sourceOrder:canonical.sourceOrder,initializer:canonical.initializer,
      declaredType:canonical.declaredType,linear:canonical.control.kind==="linear"};
  }
  const binding=compiled.bindingAnalysis?.catalog.bindingsById.get(bindingId);
  const declarationId=binding && compiled.statementMap?.statementIdByStatementIndex?.get(binding.statementIndex);
  const program=prepared.input.scalarProgram;
  const matches=program?.statements.filter(statement=>statement.bindingId===bindingId);
  const statement=matches?.[0];
  if(!binding||binding.kind!=="typed"||binding.mutability!=="const"||!declarationId||
     bindingId!==bindingIdForStableStatementId(declarationId)||!statement||matches?.length!==1||
     program!==compiled.scalarProgram||statement.scopeId!==binding.effectiveScopeId||statement.iterationOwnerBindingId||
     !binding.declaredType||!dslValueTypesEqual(binding.declaredType,statement.declaration.declaredType))return null;
  return {declarationId,sourceOrder:statement.sourceOrder,initializer:statement.declaration.initializer,
    declaredType:statement.declaration.declaredType,linear:true};
};

/** A native result may be internally valid (for example number? with a
 * present number) while claiming the wrong authored declaration type. Bind
 * the status, actual type and value to the independently checked compiler
 * declaration, not merely to the result's own type tag. */
export const checkedScalarPublication = (
  actual:ScalarEvaluation|undefined,declaredType:ScalarExpressionType,
  equal:(a:ScalarExpressionType,b:ScalarExpressionType)=>boolean=scalarExpressionTypesEqual
):Extract<ScalarEvaluation,{status:"ok"}>|null =>
  actual?.status==="ok"&&equal(actual.type,declaredType)&&scalarValueMatchesType(declaredType,actual.value)&&
  (actual.value.kind!=="number"||Number.isFinite(actual.value.value))?actual:null;

/** Immutable member values publish before their matching drawable. Seed
 * those independently enumerated compiler occurrences alongside the actual
 * receivers, rather than discovering keys from evaluation output. */
export const ownedRuntimeValueSeeds=(compiled:CompiledDslDocument,prepared:PreparedRustEvaluation,receivers:readonly string[],equal:(a:unknown,b:unknown)=>boolean)=>{
  if(!compiled.statementMap)return null;
  const owners=receivers.map(id=>sourceOwnerForRuntimeElementId({...compiled,statementMap:compiled.statementMap!},id));
  const values=new Set<string>();
  for(const entry of compiled.geometryValueProgram??[]){
    const matches=owners.filter(owner=>owner?.sourceStatementId===entry.sourceStatementId&&owner.sourceStatementIndex===entry.sourceStatementIndex&&
      (!owner.sourceDocumentId||owner.sourceDocumentId===compiled.moduleRuntimeContext?.rootDocumentId)&&
      equal(owner.origin?.runtimeInstancePath??[],entry.occurrence.instancePath));
    if(!matches.length)continue;
    const key=geometryValueOccurrenceKey(entry.occurrence);
    if(matches.length!==1||entry.lazy||entry.occurrence.mappedMemberIndex!==undefined||entry.occurrence.runtimeGeneration!==undefined||
       values.has(key)||prepared.input.geometryValueProgram?.filter(candidate=>geometryValueOccurrenceKey(candidate.occurrence)===key).length!==1||
       !prepared.input.geometryValueProgram.includes(entry))return null;
    values.add(key);
  }
  return [...values];
};

/** Independently enumerate every static immutable geometry declaration
 * publication (no fabricated drawable or native-derived occurrence census). */
export const authoredImmutableValueKeys=(execution:CompiledDslDocument,prepared:PreparedRustEvaluation,statementId:string,equal:(a:unknown,b:unknown)=>boolean)=>{
  const context=execution.moduleRuntimeContext,map=execution.statementMap;
  const index=map?.statementIndexByStatementId?.get(statementId);
  const statement=index===undefined?undefined:execution.statements[index];
  const value=index===undefined?undefined:(execution.moduleSemanticAnalysis??execution.sourceSemanticAnalysis)?.geometryValuesByStatementIndex.get(index);
  const scope=statement&&authoredReferenceSlotOwnerFor(execution.statements,statement);
  if(!context?.valid||!map||index===undefined||map.statementIdByStatementIndex?.get(index)!==statementId||
    statement?.kind!=="typedDeclaration"||statement.bindingKind!=="const"||!scope||!value||value.statementId!==statementId||!prepared.rustEligible)return null;
  const definitionId=scope.kind==="module"?map.statementIdByStatementIndex?.get(scope.definitionIndex):undefined;
  if(scope.kind==="module"&&(!definitionId||value.ownerModuleDefinitionStatementId!==definitionId))return null;
  if(scope.kind!=="module"&&value.ownerModuleDefinitionStatementId!==null)return null;
  const paths=definitionId?staticModuleOccurrencesFor(context,{documentId:context.rootDocumentId,localIdentity:definitionId}).map(row=>row.runtimeInstancePath):[[]];
  if(!paths.length||new Set(paths.map(path=>JSON.stringify(path))).size!==paths.length)return null;
  if(definitionId){
    const actual=execution.moduleMaterialization?.instanceBaseGeometrySnapshots.filter(snapshot=>{
      const origin=sourceOwnerForRuntimeElementId({...execution,statementMap:map},snapshot.instanceId)?.origin;
      return origin?.moduleDefinitionIdentity?.documentId===context.rootDocumentId&&origin.moduleDefinitionIdentity.localIdentity===definitionId;
    })??[];
    if(actual.length!==paths.length||paths.some(path=>actual.filter(snapshot=>equal(snapshot.instancePath,path)).length!==1))return null;
  }
  const rows=execution.geometryValueProgram?.filter(row=>row.sourceStatementId===statementId&&row.sourceStatementIndex===index)??[];
  if(rows.length!==paths.length)return null;
  const keys=paths.map(path=>{
    const matches=rows.filter(row=>equal(row.occurrence.instancePath,path));
    const row=matches.length===1?matches[0]:undefined;
    if(!row||row.lazy||row.frameOwnerIds?.length||row.occurrence.sourceStatementId!==statementId||
      row.occurrence.mappedMemberIndex!==undefined||row.occurrence.runtimeGeneration!==undefined||row.declaredInterfaceType!==value.declaredInterfaceType)return null;
    const key=geometryValueOccurrenceKey(row.occurrence);
    return prepared.input.geometryValueProgram?.filter(item=>geometryValueOccurrenceKey(item.occurrence)===key).length===1&&
      prepared.input.geometryValueProgram.includes(row)?key:null;
  });
  return keys.every(key=>key!==null)?keys as string[]:null;
};

/** Moving a stage checkpoint between owner geometries rebinds an existing
 * reader's canonical prefix, without changing its authored reference. The
 * changed root owner roster and each compiler graph must independently
 * prove that exact before/after stage edge. No other lowered input value or
 * reference identity is allowed to change (including unrelated stages). */
export const retainedStageReaderInputsMatch=(
  before:CompiledDslDocument,after:CompiledDslDocument,oldRows:PreparedRustEvaluation["input"]["elements"],
  newRows:PreparedRustEvaluation["input"]["elements"],changedOwners:ReadonlySet<string>,
  equal:(a:unknown,b:unknown)=>boolean
)=>{
  const record=(value:unknown):Record<string,unknown>|null=>{
    if(!value||typeof value!=="object"||Array.isArray(value))return null;
    const prototype=Object.getPrototypeOf(value);
    return prototype===Object.prototype||prototype===null?value as Record<string,unknown>:null;
  };
  const owner=(value:Record<string,unknown>)=>
    value.mode==="reference"&&typeof value.pointId==="string"?value.pointId:
    typeof value.elementId==="string"?value.elementId:null;
  const path=(value:unknown):readonly string[]|null=>
    value===undefined?["final"]:Array.isArray(value)&&value.length>0&&value.every(part=>typeof part==="string")?value:null;
  const proves=(compiled:CompiledDslDocument,consumer:string,id:string,stage:readonly string[])=>{
    const edges=compiled.typedDependencyGraph?.directByEndpointId.get("element:"+consumer)?.filter(edge=>
      edge.from.kind==="element"&&edge.from.id===consumer&&edge.to.kind==="geometry-stage"&&edge.to.ownerId===id);
    // Multiple reads of the same owner can share one stage. Distinct or
    // conditionally selected stages require a finer source-site receipt;
    // membership in a union is not an identity proof.
    return !!edges?.length&&edges.every(edge=>!edge.reason&&edge.requiredness==="required"&&!edge.activation&&
      edge.to.kind==="geometry-stage"&&edge.to.occurrenceIndex===undefined&&equal(edge.to.stagePath,stage));
  };
  const compare=(left:unknown,right:unknown,consumer:string):boolean=>{
    if(equal(left,right))return true;
    if(Array.isArray(left)||Array.isArray(right))return Array.isArray(left)&&Array.isArray(right)&&
      left.length===right.length&&left.every((value,index)=>compare(value,right[index],consumer));
    const a=record(left),b=record(right);
    if(!a||!b)return false;
    if(!equal(a.stagePath,b.stagePath)){
      const id=owner(a),oldPath=path(a.stagePath),nextPath=path(b.stagePath);
      if(!id||id!==owner(b)||!changedOwners.has(id)||!oldPath||!nextPath||
        !proves(before,consumer,id,oldPath)||!proves(after,consumer,id,nextPath))return false;
      const {stagePath:old,...oldIdentity}=a,{stagePath:next,...newIdentity}=b;
      void old;void next;
      return equal(oldIdentity,newIdentity);
    }
    const keys=Object.keys(a);
    return keys.length===Object.keys(b).length&&keys.every(key=>Object.hasOwn(b,key)&&compare(a[key],b[key],consumer));
  };
  return oldRows.length===newRows.length&&oldRows.every((row,index)=>{
    const next=newRows[index];
    return !!next&&row.id===next.id&&compare(row,next,row.id);
  });
};

/** Static dependency closure from the canonical runtime graph, not a read
 * of source names or a geometry-equality heuristic. Dynamic control closure
 * is outside this static completion proof. */
export const affectedRuntimeFromSeeds=(compiled:CompiledDslDocument,seeds:{
  bindings?:readonly string[];versions?:readonly string[];elements?:readonly string[];values?:readonly string[];recipes?:readonly string[];
})=>{
  const graph=compiled.typedDependencyGraph;
  if(!graph)return null;
  const bindings=new Set(seeds.bindings),versions=new Set(seeds.versions),elements=new Set(seeds.elements);
  const stages=new Set<string>(),values=new Set(seeds.values),recipes=new Set(seeds.recipes);
  if([...recipes].some(id=>graph.transformationPlans.filter(plan=>plan.recipeId===id).length!==1))return null;
  const queue=[...bindings].map(id=>`binding:${id}`).concat([...versions].map(id=>`version:${id}`),[...elements].map(id=>`element:${id}`),[...values].map(id=>`geometry-value:${id}`),[...recipes].map(id=>`transformation-recipe:recipe:${id}`));
  const seen = new Set(queue);
  for (let i = 0; i < queue.length; i++) {
    for (const edge of graph.reverseByEndpointId.get(queue[i]!) ?? []) {
      if (edge.reason) return null;
      if (edge.requiredness === "conditional") {
        if (edge.activation?.guards.some(guard => guard.staticSelection === "unselected")) continue;
        if (!edge.activation?.guards.every(guard => guard.staticSelection === "selected")) return null;
      }
      const key = typedDependencyEndpointId(edge.from);
      if (seen.has(key)) continue;
      seen.add(key); queue.push(key);
      if (edge.from.kind === "binding") bindings.add(edge.from.id);
      else if (edge.from.kind === "version") { versions.add(edge.from.id); bindings.add(edge.from.bindingId); }
      else if (edge.from.kind === "element") elements.add(edge.from.id);
      else if (edge.from.kind === "geometry-stage") { elements.add(edge.from.ownerId); stages.add(edge.from.id); }
      else if (edge.from.kind === "geometry-value") values.add(edge.from.id);
      else if (edge.from.kind === "transformation-recipe") {
        const id=edge.from.id;
        if(!id.startsWith("recipe:")||graph.transformationPlans.filter(plan=>plan.recipeId===id.slice(7)).length!==1)return null;
        recipes.add(id.slice(7));
      }
    }
  }
  return { bindings, versions, elements, stages, values, recipes };
};

/** Canonical generated occurrence ownership. Callers first independently
 * verify the native frame, then use this projection only for transitions. */
export const generatedOccurrenceTemplateIndex=(compiled:CompiledDslDocument,evaluation:EvaluationResult)=>{
  if(!compiled.document)return null;
  const elements=new Map(compiled.document.elements.map(element=>[element.id,element]));
  const rows=new Map<string,NonNullable<EvaluationResult["forGroupGeneratedRows"]>[number]>();
  for(const row of evaluation.forGroupGeneratedRows??[]){
    const template=elements.get(row.templateElementId);
    if(!template||template.type!==row.elementType||rows.has(row.generatedElementId)||elements.has(row.generatedElementId)||
       !row.occurrencePath.length||row.occurrencePath.some(step=>elements.get(step.templateForGroupId)?.type!=="forGroup"))return null;
    rows.set(row.generatedElementId,row);
  }
  return rows;
};

/** Only the actual static dependent closure may change after a typed
 * reference replacement. All unaffected publications remain identical. */
export const retainedAffectedRuntimeMatches=(
  beforeCompiled:CompiledDslDocument,beforePrepared:PreparedRustEvaluation,before:EvaluationResult,
  afterCompiled:CompiledDslDocument,afterPrepared:PreparedRustEvaluation,after:EvaluationResult,
  a:ReturnType<typeof affectedRuntimeFromSeeds>,b:ReturnType<typeof affectedRuntimeFromSeeds>,equal:(a:unknown,b:unknown)=>boolean,allowAffectedStageRosterChange=false
):boolean=>{
  if (!a || !b || before.errors.length || after.errors.length || before.geometryValueErrors?.length || after.geometryValueErrors?.length) return false;
  // Affected scalar rows may change value, not their independently
  // declared type or validity. Retained unpublished rows still use the
  // existing exact key census; no synthetic publication is required.
  const checkAffected=(compiled:CompiledDslDocument,prepared:PreparedRustEvaluation,evaluation:EvaluationResult,affected:ReadonlySet<string>)=>
    prepared.rustEligible&&[...evaluation.computedScalarBindings??[]].every(([id,actual])=>{
      if(!affected.has(id))return true;
      const plan=runtimeBindingPublicationPlan(compiled,prepared,id);
      return !!plan&&!!checkedScalarPublication(actual,plan.declaredType,equal);
    });
  if(!checkAffected(beforeCompiled,beforePrepared,before,a.bindings)||
     !checkAffected(afterCompiled,afterPrepared,after,b.bindings))return false;
  const retainMap = <K extends string, V>(
    old: ReadonlyMap<K,V> | undefined, next: ReadonlyMap<K,V> | undefined, oldAffected: ReadonlySet<string>, nextAffected: ReadonlySet<string>
  ) => {
    // Individually verified frames may omit an empty optional publication
    // when no runtime program needs it. A newly active scalar expression
    // can publish that empty map without adding or dropping any row.
    if (!old || !next) return (old?.size ?? 0) === 0 && (next?.size ?? 0) === 0;
    if (old.size !== next.size || [...old.keys()].some(key => !next.has(key))) return false;
    return [...old].every(([key,value]) => oldAffected.has(key) && nextAffected.has(key) || equal(value,next.get(key)));
  };
  // Dynamic publications are indexed by the compiler template and exact
  // generated occurrence path. The independent native frame has already
  // checked the complete roster; this transition may not change its
  // schedule, condition decisions, or any unrelated generated row.
  if(!equal(before.forGroupGeneratedRows,after.forGroupGeneratedRows)||
     !equal(before.conditionEvaluationTraces,after.conditionEvaluationTraces))return false;
  const retainStages=()=>{
    const old=before.transformationStageGeometry,next=after.transformationStageGeometry;
    if(!allowAffectedStageRosterChange)return retainMap(old,next,a.stages,b.stages);
    // A source-proved recipe target change may remove its old checkpoint or
    // add the new one. Individual exact frame proofs still require every
    // actual checkpoint; this transition never permits unrelated omissions.
    return [...old??[]].every(([id,row])=>
      next?.has(id)?a.stages.has(id)&&b.stages.has(id)||equal(row,next.get(id)):a.stages.has(id))&&
      [...next?.keys()??[]].every(id=>old?.has(id)||b.stages.has(id));
  };
  const oldElements=new Set(a.elements),nextElements=new Set(b.elements);
  const oldRows=generatedOccurrenceTemplateIndex(beforeCompiled,before),newRows=generatedOccurrenceTemplateIndex(afterCompiled,after);
  if(!oldRows||!newRows)return false;
  for(const [id,row] of oldRows){
    if(a.elements.has(row.templateElementId)&&b.elements.has(row.templateElementId)){
      oldElements.add(id);nextElements.add(id);
    }
  }
  // A linear immutable binding can have an authored declaration history
  // even when the graph uses a binding edge rather than a version edge.
  // Derive the permitted history IDs from the canonical program, not rows.
  const affectedVersions=(compiled:CompiledDslDocument,prepared:PreparedRustEvaluation,closure:NonNullable<ReturnType<typeof affectedRuntimeFromSeeds>>)=>{
    const ids=new Set(closure.versions);
    for(const binding of closure.bindings){
      const plan=runtimeBindingPublicationPlan(compiled,prepared,binding);
      if(plan?.linear)ids.add(plan.declarationId);
    }
    return ids;
  };
  return retainMap(before.computedGeometry, after.computedGeometry, oldElements, nextElements) &&
    retainMap(before.preMutationGeometry, after.preMutationGeometry, oldElements, nextElements) &&
    retainStages() &&
    retainMap(before.computedGeometryValues, after.computedGeometryValues, a.values, b.values) &&
    retainMap(before.computedScalarBindings, after.computedScalarBindings, a.bindings, b.bindings) &&
    retainMap(before.computedScalarBindingVersions, after.computedScalarBindingVersions, affectedVersions(beforeCompiled,beforePrepared,a), affectedVersions(afterCompiled,afterPrepared,b)) &&
    retainMap(before.effectiveDrawingModifierStrokes, after.effectiveDrawingModifierStrokes, oldElements, nextElements) &&
    equal(before.evaluatedElementIds, after.evaluatedElementIds) &&
    equal(before.effectiveEnabledElementIds, after.effectiveEnabledElementIds) &&
    equal(before.effectiveVisibleElementIds, after.effectiveVisibleElementIds);
};
