import {runtimeElementPublicationContract,transformationStageKey,type TransformationRecipe,type TypedTransformationDependencyPlan} from "@nuinuicad/nui-language";
import type {CadElement} from "../types/geometry";
import type {EvaluationResult,ForGroupGeneratedRow} from "./evaluationTypes";
import type {NativeScheduleReceipt} from "../node/nativeScheduleReceipt";
import type {nativeFrameLedger} from "./nativeFrameLedger";
import {forGroupGeneratedElementId} from "./forGroupExpansion";
import {equalFinite} from "./runtimePublicationEquality";

/** Recipe target/stage inventory from the compiler and the separately
 * verified generated roster. Skipped branch checkpoints are genuine outputs,
 * not omissions. Geometry itself is never recomputed here. */
export const nativeTransformationCensus=(input:{
  recipes:readonly TransformationRecipe[];plans:readonly TypedTransformationDependencyPlan[];
  receipt:NativeScheduleReceipt;ledger:NonNullable<ReturnType<typeof nativeFrameLedger>>;
  native:EvaluationResult;elements:ReadonlyMap<string,CadElement>;
  generated:ReadonlyMap<string,CadElement>;rows:readonly ForGroupGeneratedRow[];
  enabled:ReadonlySet<string>;decisions:ReadonlyMap<string,"then"|"else">;
})=>{
  const {recipes,plans,receipt,ledger,native,elements,generated,rows,enabled,decisions}=input;
  if(recipes.length!==plans.length||recipes.some((recipe,index)=>recipe.id!==plans[index]?.recipeId))return {status:"mismatch" as const};
  const recipesById=new Map(recipes.map(recipe=>[recipe.id,recipe]));
  const rowsByTemplate=new Map<string,ForGroupGeneratedRow[]>();
  const rowById=new Map(rows.map(row=>[row.generatedElementId,row]));
  for(const row of rows){
    const selected=rowsByTemplate.get(row.templateElementId)??[];
    selected.push(row);rowsByTemplate.set(row.templateElementId,selected);
  }
  const expected=new Map<string,{status:"executed"|"skipped";keys:readonly string[]}>();
  const stageOwners=new Map<string,string>();
  const expectedPrefixes=new Map<string,string>();
  const key=(recipeId:string,ownerId:string,runtimeOwnerId:string,stagePath:readonly string[],endpointKey:string|null)=>
    JSON.stringify([recipeId,ownerId,runtimeOwnerId,stagePath,endpointKey]);
  const guardFor=(recipe:TransformationRecipe,runtimeId:string)=>{
    const row=rowById.get(runtimeId);
    for(const guard of recipe.runtimeConditionalGuards??[]){
      let branch=decisions.get(guard.controllerId);
      if(!branch&&row){
        const ancestry=row.occurrencePath;
        for(let depth=ancestry.length-1;depth>=0&&!branch;depth--){
          const step=ancestry[depth]!;
          const frame=[...ledger.byRuntime.values()].find(candidate=>candidate.enter.templateForGroupId===step.templateForGroupId&&
            equalFinite(candidate.enter.ancestorOccurrencePath,ancestry.slice(0,depth)));
          if(!frame)continue;
          const id=forGroupGeneratedElementId({forGroupId:frame.enter.runtimeForGroupId,templateElementId:guard.controllerId,iterationIndex:step.iterationIndex});
          if(!generated.has(id))continue;
          const trace=native.conditionEvaluationTraces?.get(id)?.finalEvaluation;
          if(trace?.status==="ok"&&trace.value.kind==="boolean")branch=trace.value.value?"then":"else";
        }
      }
      if(!branch)return undefined;
      if(branch!==guard.branch)return "skipped" as const;
    }
    return recipe.enabled?"executed" as const:"skipped" as const;
  };
  for(const [index,recipe] of recipes.entries()){
    const plan=plans[index]!;
    const indexed=recipe.targets.some(target=>target.occurrenceIndex!==undefined);
    const targets=recipe.targets.map(target=>{
      const rows=rowsByTemplate.get(target.ownerId);
      const selected=target.occurrenceIndex!==undefined?rows?.[Number(target.occurrenceIndex)]:undefined;
      return {target,rows,selected};
    });
    if(targets.some(({target,selected})=>target.occurrenceIndex!==undefined&&!selected))return {status:"unsupported" as const};
    const register=(target:typeof recipe.targets[number],runtimeId:string)=>{
      if(!enabled.has(runtimeId))return true;
      const status=guardFor(recipe,runtimeId);
      if(!status)return false;
      const identity=key(recipe.id,target.ownerId,runtimeId,target.stagePath,target.endpointKey??null);
      if(expected.has(identity))return false;
      const paths=plan.outputStages.filter(stage=>stage.ownerId===target.ownerId&&stage.occurrenceIndex===target.occurrenceIndex&&
        !(stage.stagePath.length===1&&stage.stagePath[0]==="final"));
      const keys=paths.map(stage=>transformationStageKey(runtimeId,undefined,stage.stagePath));
      expected.set(identity,{status,keys});
      for(const checkpoint of keys)stageOwners.set(checkpoint,runtimeId);
      return true;
    };
    if(indexed&&recipe.stageName&&targets.every(target=>target.rows)){
      // The scheduler admits the whole recipe within a current occurrence
      // scope, or publishes an unchanged prefix for every scoped target.
      // Match the tuple of compiler-owned runtime occurrences, not each
      // indexed target's selected ordinal in isolation.
      const frameKey=(row:ForGroupGeneratedRow)=>JSON.stringify(row.occurrencePath);
      const frames=new Map<string,Map<string,ForGroupGeneratedRow>>();
      for(const {target,rows} of targets)for(const row of rows!){
        const key=frameKey(row),scope=frames.get(key)??new Map();
        scope.set(target.ownerId,row);frames.set(key,scope);
      }
      if([...frames.values()].some(scope=>targets.some(({target})=>!scope.has(target.ownerId))))return {status:"unsupported" as const};
      for(const scope of frames.values()){
        const noop=targets.some(({target,selected})=>selected&&scope.get(target.ownerId)!.generatedElementId!==selected.generatedElementId);
        for(const {target} of targets){
          const row=scope.get(target.ownerId)!;
          if(!enabled.has(row.generatedElementId))continue;
          if(noop){
            const identity=key(recipe.id,target.ownerId,row.generatedElementId,[],target.endpointKey??null);
            const checkpoint=transformationStageKey(row.generatedElementId,undefined,[recipe.stageName]);
            expectedPrefixes.set(identity,checkpoint);stageOwners.set(checkpoint,row.generatedElementId);
          }else if(!register(target,row.generatedElementId))return {status:"unsupported" as const};
        }
      }
    }else{
      for(const {target,rows,selected} of targets){
        const owners=selected?[selected.generatedElementId]:rows?.map(row=>row.generatedElementId)??[target.ownerId];
        for(const runtimeId of owners)if(!register(target,runtimeId))return {status:"unsupported" as const};
      }
    }
  }
  const seen=new Set<string>(),seenPrefixes=new Set<string>(),observedStages=new Set<string>();
  for(const event of receipt.events){
    if(event.kind!=="transformation")continue;
    const recipe=recipesById.get(event.recipeId);
    if(!recipe||event.status==="failed")return {status:"mismatch" as const};
    if(event.status==="prefix"){
      if(event.invocationId===null||event.ordinal===null||event.targets.length!==1)return {status:"mismatch" as const};
      const target=event.targets[0]!,identity=key(recipe.id,target.ownerId,target.runtimeOwnerId,target.stagePath,target.endpointKey);
      const checkpoint=expectedPrefixes.get(identity),invocation=ledger.byId.get(event.invocationId),row=rowById.get(target.runtimeOwnerId);
      if(!checkpoint||seenPrefixes.has(identity)||!equalFinite([checkpoint],event.checkpoints)||!invocation||!row||
        row.forGroupId!==invocation.enter.runtimeForGroupId||row.iterationIndex!==event.ordinal)return {status:"mismatch" as const};
      seenPrefixes.add(identity);observedStages.add(checkpoint);continue;
    }
    const checkpoints=new Set<string>();
    for(const target of event.targets){
      const identity=key(recipe.id,target.ownerId,target.runtimeOwnerId,target.stagePath,target.endpointKey);
      const match=expected.get(identity);
      if(!match||seen.has(identity)||match.status!==event.status)return {status:"mismatch" as const};
      if(event.invocationId!==null){
        const invocation=ledger.byId.get(event.invocationId);
        const row=rowById.get(target.runtimeOwnerId);
        if(!invocation||!row||!row.occurrencePath.some((step,index)=>step.templateForGroupId===invocation.enter.templateForGroupId&&
          step.iterationIndex===event.ordinal&&equalFinite(row.occurrencePath.slice(0,index),invocation.enter.ancestorOccurrencePath)))
          return {status:"mismatch" as const};
      }
      seen.add(identity);
      for(const checkpoint of match.keys)checkpoints.add(checkpoint);
    }
    // Multiple target slots can share a checkpoint. The actual kernel can
    // emit the same key twice; publication remains a single owner row.
    if(!equalFinite(new Set(event.checkpoints),checkpoints))return {status:"mismatch" as const};
    for(const checkpoint of checkpoints)observedStages.add(checkpoint);
  }
  if(!equalFinite(seen,new Set(expected.keys()))||!equalFinite(seenPrefixes,new Set(expectedPrefixes.keys()))||!equalFinite(observedStages,new Set(stageOwners.keys()))||
    !equalFinite(new Set(native.transformationStageGeometry?.keys()??[]),observedStages))return {status:"mismatch" as const};
  for(const [stageId,id] of stageOwners){
    const row=native.transformationStageGeometry?.get(stageId),element=generated.get(id)??elements.get(id);
    if(!row||row.elementId!==id||!element)return {status:"mismatch" as const};
    const contract=runtimeElementPublicationContract(element.type);
    if(contract.kind!=="drawable"||!contract.allowedKinds.includes(row.kind))return {status:"mismatch" as const};
  }
  return {status:"matched" as const,stageOwners};
};
