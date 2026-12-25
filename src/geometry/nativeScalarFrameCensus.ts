import { scalarValueMatchesType, type BindingVersionGraph, type ScalarEvaluation, type ScalarExpressionType, type TypedScalarExpression } from "@nuinuicad/nui-language";
import type { EvaluateDocumentInput } from "./rustEvaluationInput";
import type { EvaluationResult, ForGroupGeneratedRow } from "./evaluationTypes";
import type { nativeFrameLedger } from "./nativeFrameLedger";
import type { nativeScalarCollectionCaptures } from "./nativeScalarCollectionCaptures";
import { evaluateTypedExpression, type ScalarEvaluationEnvironment } from "../scalars/expressionEvaluator";
import { resolveDocumentGeometryProperty, resolveDocumentGeometryTarget } from "./scalarProgramEvaluation";
import { forGroupGeneratedElementId } from "./forGroupExpansion";
import { equalFinite } from "./runtimePublicationEquality";
import { witnessedArithmeticSanityMatches } from "./runtimeArithmeticPublication";

type Ledger=NonNullable<ReturnType<typeof nativeFrameLedger>>;
type Invocation=NonNullable<ReturnType<Ledger["byId"]["get"]>>;

/** Ordered frame versions and simultaneous scalar commits are distinct from
 * final history. A later valid result cannot establish the earlier execution.
 * Reuse the typed expression reader over the exact native scalar/geometry
 * leaves; numerical cross-kernel arithmetic is only a sanity witness, never
 * an equality rule for reference identity, branch, or retained publications. */
export const nativeScalarFrameCensus=(input:EvaluateDocumentInput,graph:BindingVersionGraph|undefined,ledger:Ledger,
  rows:readonly ForGroupGeneratedRow[],native:EvaluationResult,rootEnvironment:ScalarEvaluationEnvironment,
  captures?:Extract<ReturnType<typeof nativeScalarCollectionCaptures>,{status:"matched"}>,
  demand?:ReturnType<typeof import("./moduleDemandExecution").createModuleDemandExecution>)=>{
  const conditions=new Map(input.bindingVersions?.conditionalOwners.map(owner=>[owner.ownerStatementId,owner.elementId]));
  const elements=new Map(input.elements.map(element=>[element.id,element]));
  const declarations=new Map((input.scalarProgram?.statements??[]).map(row=>[row.bindingId,row]));
  const pathKey=(path:ForGroupGeneratedRow["occurrencePath"])=>JSON.stringify(path.map(step=>[step.templateForGroupId,step.iterationIndex]));
  const invocationKey=(template:string,path:ForGroupGeneratedRow["occurrencePath"])=>JSON.stringify([template,pathKey(path)]);
  const invocations=new Map([...ledger.byId.values()].map(row=>[invocationKey(row.enter.templateForGroupId,row.enter.ancestorOccurrencePath),row]));
  // A completed nested invocation publishes its carry to the enclosing
  // frame before that frame's next expressions run. Keep the result keyed
  // by the actual parent occurrence (not the last invocation of a template).
  const completedCarriesByFrame=new Map<string,Map<string,ScalarEvaluation>>();
  for(const invocation of ledger.byId.values()){
    const path=invocation.enter.ancestorOccurrencePath;
    if(!path.length)continue;
    const last=invocation.enter.members.length-1;
    const carry=last<0?invocation.seeds.get("scalar"):invocation.frames.get(last)?.commits.get("scalar");
    if(carry?.kind!=="scalarCarryCommit"&&carry?.kind!=="scalarCarrySeed")continue;
    const key=pathKey(path),values=completedCarriesByFrame.get(key)??new Map();
    for(const row of carry.values){if(values.has(row.bindingId))return "mismatch" as const;values.set(row.bindingId,row.evaluation);}
    completedCarriesByFrame.set(key,values);
  }
  const rowsByPath=new Map<string,Map<string,string>>();
  for(const row of rows){
    const key=pathKey(row.occurrencePath),scope=rowsByPath.get(key)??new Map();
    scope.set(row.templateElementId,row.generatedElementId);rowsByPath.set(key,scope);
  }
  const scopes=new Map<string,Map<string,string>>();
  const pathFor=(invocation:Invocation,ordinal:number|null)=>[...invocation.enter.ancestorOccurrencePath,
    ...(ordinal===null?[]:[{templateForGroupId:invocation.enter.templateForGroupId,iterationIndex:ordinal}])];
  const framesFor=(invocation:Invocation,ordinal:number|null)=>{
    const path=pathFor(invocation,ordinal),facts=new Map<string,ScalarEvaluation>();
    for(const [depth,step] of path.entries()){
      const owner=invocations.get(invocationKey(step.templateForGroupId,path.slice(0,depth)));
      const values=owner&&ledger.frameBindings(owner.enter.runtimeForGroupId,step.iterationIndex);
      if(!values)return undefined;
      for(const [id,value] of values)facts.set(id,value);
      // Lexical binding IDs already select the correct declaration. A
      // nested carry can be visible only in the matching enclosing frame;
      // do not import a later sibling invocation or previous ordinal.
      for(const [id,value] of completedCarriesByFrame.get(pathKey(path.slice(0,depth+1)))??[])facts.set(id,value);
    }
    return facts;
  };
  const scopeFor=(invocation:Invocation,ordinal:number|null)=>{
    const path=pathFor(invocation,ordinal),cacheKey=pathKey(path),cached=scopes.get(cacheKey);
    if(cached)return cached;
    const scope=new Map<string,string>();
    for(let depth=1;depth<=path.length;depth++){
      for(const [id,runtimeId] of rowsByPath.get(pathKey(path.slice(0,depth)))??[])scope.set(id,runtimeId);
    }
    scopes.set(cacheKey,scope);return scope;
  };
  const versionActive=(version:NonNullable<BindingVersionGraph["versions"]>[number],invocation:Invocation,ordinal:number)=>{
    const path=pathFor(invocation,ordinal);
    for(const owner of version.control.ownerChain){
      if(owner.kind!=="conditionalBranch")continue;
      const id=conditions.get(owner.ownerStatementId);if(!id)return undefined;
      let runtimeId=id;
      // Conditional containers have no drawable row. Their canonical generated
      // identity is derived from the owning loop, not from a trace key scan.
      let parent=elements.get(id)?.parentGroupId;
      while(parent&&elements.get(parent)?.type!=="forGroup")parent=elements.get(parent)?.parentGroupId;
      if(parent){
        const depth=path.findIndex(step=>step.templateForGroupId===parent);
        if(depth<0)return undefined;
        const frame=invocations.get(invocationKey(parent,path.slice(0,depth)));
        if(!frame)return undefined;
        runtimeId=forGroupGeneratedElementId({forGroupId:frame.enter.runtimeForGroupId,templateElementId:id,iterationIndex:path[depth]!.iterationIndex});
      }
      const evaluation=native.conditionEvaluationTraces?.get(runtimeId)?.finalEvaluation;
      if(evaluation?.status!=="ok"||evaluation.value.kind!=="boolean")return undefined;
      if((evaluation.value.value?"then":"else")!==owner.branch)return false;
    }
    return true;
  };
  const geometryByScope=new Map<ReadonlyMap<string,string>,ReturnType<typeof geometryFor>>();
  const geometryFor=(scope:ReadonlyMap<string,string>)=>{
    const frameElements=new Map(elements);
    for(const [template,id] of scope){const element=elements.get(template);if(element)frameElements.set(id,{...element,id});}
    return {computedGeometry:native.computedGeometry,baseTransformationGeometry:native.preMutationGeometry,
      transformationStageGeometry:native.transformationStageGeometry,computedGeometryValues:native.computedGeometryValues,
      forGroupGeneratedRows:rows,elementsById:frameElements,activities:new Map()};
  };
  const envFor=(invocation:Invocation,ordinal:number|null,facts:ReadonlyMap<string,ScalarEvaluation>,sourceOrder:number)=>{
    const scope=scopeFor(invocation,ordinal);
    const geometry=()=>{const cached=geometryByScope.get(scope);if(cached)return cached;const value=geometryFor(scope);geometryByScope.set(scope,value);return value;};
    const snapshot=ordinal===null?captures?.invocationSnapshots.get(invocation.enter.runtimeForGroupId):
      captures?.frameSnapshots.get(JSON.stringify([invocation.enter.runtimeForGroupId,ordinal]));
    const env:ScalarEvaluationEnvironment={...rootEnvironment,...captures?.collectionResolver?.environmentFor(sourceOrder,facts,snapshot),
      lookupBinding:id=>facts.get(id)??rootEnvironment.lookupBinding(id),
      lookupGeometryProperty:reference=>resolveDocumentGeometryProperty(geometry(),reference,sourceOrder,undefined,
        expression=>evaluateTypedExpression(expression,env),scope),
      lookupGeometryTarget:target=>{
        if(target.kind==="forGroupOccurrence"&&target.index===null&&scope.has(target.templateElementId)){
          return resolveDocumentGeometryTarget(geometry(),{...target,kind:"drawable",statementId:scope.get(target.templateElementId)!},sourceOrder);
        }
        if((target.kind===undefined||target.kind==="drawable")&&scope.has(target.statementId))
          return resolveDocumentGeometryTarget(geometry(),{...target,statementId:scope.get(target.statementId)!},sourceOrder);
        return resolveDocumentGeometryTarget(geometry(),target,sourceOrder,expression=>evaluateTypedExpression(expression,env));
      }};
    return env;
  };
  const containsHistoricalGeometry=(expression:TypedScalarExpression):boolean=>{
    // Scalar history may read a retired immutable value, whose geometry is
    // intentionally not in the final publication. No second geometry pass is
    // permitted; its native frame result remains authoritative.
    const visit=(value:unknown):boolean=>{
      if(!value||typeof value!=="object")return false;
      if(Array.isArray(value))return value.some(visit);
      const row=value as Record<string,unknown>;
      if(row.kind==="geometryProperty"||row.kind==="geometryEndpoint"||row.kind==="geometryReference")return true;
      return Object.values(row).some(visit);
    };
    return visit(expression);
  };
  const matches=(expression:TypedScalarExpression|undefined,type:ScalarExpressionType,actual:ScalarEvaluation,env:ScalarEvaluationEnvironment)=>{
    if(!expression||!equalFinite(type,actual.type))return false;
    let value:ScalarEvaluation;
    try{value=evaluateTypedExpression(expression,env);}catch{return false;}
    if(value.status!=="ok"){
      if(actual.status==="error")return value.issueCode===actual.issueCode;
      return containsHistoricalGeometry(expression)&&value.issueCode.includes("unavailable");
    }
    if(actual.status!=="ok"||!scalarValueMatchesType(type,value.value))return false;
    if(value.value.kind==="number"&&actual.value.kind==="number"&&expression.kind!=="reference"&&expression.kind!=="numberLiteral")
      return witnessedArithmeticSanityMatches(value.value.value,actual.value.value);
    return equalFinite(value.value,actual.value);
  };
  for(const invocation of ledger.byId.values()){
    const owner=input.bindingVersions?.forGroupOwners.find(row=>row.elementId===invocation.enter.templateForGroupId);
    const plan=owner&&graph?.immutableForGroups?.get(owner.ownerStatementId);
    const seed=invocation.seeds.get("scalar"),seedFacts=framesFor(invocation,null);
    if(!seedFacts)return "mismatch" as const;
    for(const carry of plan?.carries??[])seedFacts.delete(carry.bindingId);
    const runtimeOwner=invocation.enter.runtimeForGroupId;
    const seeds=plan?.carries.filter(c=>!demand||demand.allowsCarrySeed(runtimeOwner,c.bindingId))??[];
    if(!equalFinite(seeds.map(c=>c.bindingId),seed?.values.map(v=>v.bindingId)??[]))return "mismatch" as const;
    if(seed?.kind==="scalarCarrySeed"){
      for(const [index,carry] of seeds.entries()){
        const actual=seed.values[index];
        if(!actual||!matches(carry.initializer,carry.declaredType,actual.evaluation,envFor(invocation,null,seedFacts,0)))return "mismatch" as const;
        seedFacts.set(carry.bindingId,actual.evaluation);
      }
    }
    for(const [ordinal,frame] of invocation.frames){
      const facts=framesFor(invocation,ordinal);if(!facts)return "mismatch" as const;
      for(const [id,version] of frame.versions){
        const canonical=graph?.versionsById.get(id);if(!canonical)return "mismatch" as const;
        const active=versionActive(canonical,invocation,ordinal);
        if(active===undefined)return "unsupported" as const;
        if(!active){if(version.status!=="inactive-control"||version.evaluation!==undefined)return "mismatch" as const;continue;}
        if(!version.evaluation||version.status!==(version.evaluation.status==="ok"?"executed":"poisoned"))return "mismatch" as const;
        if(canonical.initialState.kind==="poisoned"){if(version.status!=="poisoned")return "mismatch" as const;continue;}
        if(!matches(canonical.initializer,canonical.declaredType,version.evaluation,envFor(invocation,ordinal,facts,canonical.sourceOrder)))return "mismatch" as const;
      }
      for(const [id,observations] of frame.locals){
        const declaration=declarations.get(id),observation=observations.at(-1);
        if(!declaration||!observation)return "mismatch" as const;
        if(observation.transient)continue;
        const type=declaration.declaration.declaredType;
        if(!type||!matches(declaration.declaration.initializer,type,observation.evaluation,envFor(invocation,ordinal,facts,declaration.sourceOrder)))return "mismatch" as const;
      }
      const commit=frame.commits.get("scalar");
      const next=plan?.carries.filter(c=>!demand||demand.allowsCarryNext(runtimeOwner,ordinal,c.bindingId))??[];
      if(!equalFinite(next.map(c=>c.bindingId),commit?.values.map(v=>v.bindingId)??[]))return "mismatch" as const;
      if(commit?.kind==="scalarCarryCommit"){
        for(const [index,carry] of next.entries()){
          const actual=commit.values[index];
          if(!actual||!matches(carry.nextExpression,carry.declaredType,actual.evaluation,envFor(invocation,ordinal,facts,carry.nextSourceOrder)))return "mismatch" as const;
        }
      }
    }
  }
  return "matched" as const;
};
