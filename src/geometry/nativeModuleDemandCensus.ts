import { moduleDemandGraphWithTemporal, typedDependencyControllerCandidates, typedDependencyScalarControllerBranch, type ModuleDemandIndex, type TypedScalarExpression } from "@nuinuicad/nui-language";
import type { LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import type { NativeScheduleReceipt } from "../node/nativeScheduleReceipt";
import { evaluateTypedExpression, type ScalarEvaluationEnvironment } from "../scalars/expressionEvaluator";
import type { createModuleDemandExecution } from "./moduleDemandExecution";
import type { nativeFrameLedger } from "./nativeFrameLedger";
import { equalFinite } from "./runtimePublicationEquality";
import type { ForGroupGeneratedRow } from "./evaluationTypes";
import type { EvaluateDocumentInput } from "./rustEvaluationInput";

export function needsModuleDemandControls(input:EvaluateDocumentInput){
  const graph=input?.scalarExpressionPayload?.conditionalDependencyGraph;
  return !!graph?.moduleDemand&&!!(input.conditionExpressions?.length||input.elements.some(e=>e.type==="forGroup")||
    graph.edges.some(edge=>edge.requiredness==="conditional"||edge.demandIndexAlternatives?.length||edge.generatedOccurrenceDemands?.length));
}

type Demand=NonNullable<ReturnType<typeof createModuleDemandExecution>>;
type Ledger=NonNullable<ReturnType<typeof nativeFrameLedger>>;
type Controller=ReturnType<typeof typedDependencyControllerCandidates>[number];

// Consume only controls reached by the compiler projection. Every successful
// round consumes a distinct journal fact, so no scheduling simulation is needed.
export function verifyModuleDemandControls(
  demand:Demand, compiled:LastGoodDslDocument, evaluated:ReadonlySet<string>, templates:ReadonlySet<string>,
  groups:ReadonlyMap<string,"then"|"else">, missed:ReadonlySet<string>, ledger:Ledger,
  receipt:NativeScheduleReceipt, environment:ScalarEvaluationEnvironment, published:ReadonlyMap<string,string>, rows:()=>readonly ForGroupGeneratedRow[]
){
  const graph=compiled.typedDependencyGraph&&moduleDemandGraphWithTemporal(compiled.typedDependencyGraph);
  if(!graph)return false;
  const facts=new Map<string,string>(), branches=new Map<string,string>();
  const identity=(owner:string|null,ordinal:number|null,key:string)=>JSON.stringify([owner,ordinal,key]);
  for(const event of receipt.events){
    if(event.kind!=="moduleDemand")continue;
    const key=identity(event.owner,event.ordinal,event.key);
    if(facts.has(key))return false;
    facts.set(key,event.selection);
  }
  const localBranches=new Map<string,Map<string,string>>();
  const frameKey=(owner:string,ordinal:number)=>JSON.stringify([owner,ordinal]);
  const scopes=new Map<string,string>();
  for(const [owner,{enter}] of ledger.byRuntime){
    const path=enter.ancestorOccurrencePath;
    const parent=path.at(-1);
    const parentId=parent&&scopes.get(JSON.stringify([path.slice(0,-1),parent.templateForGroupId]));
    if(parent&&!parentId)return false;
    scopes.set(JSON.stringify([path,enter.templateForGroupId]),owner);
    if(demand.isSparseTemplate(enter.templateForGroupId)||demand.hasOrdinaryCarryPhases(enter.templateForGroupId))
      demand.registerCarryFrames(owner,enter.members.length,enter.templateForGroupId,
        parent&&parentId?{owner:parentId,ordinal:parent.iterationIndex}:undefined);
  }
  const consume=(owner:string|null,ordinal:number|null,indices:readonly ModuleDemandIndex[],controllers:readonly Controller[],runtimeOwner=owner,localOrdinal=ordinal)=>{
    if(!indices.length&&!controllers.length)return true;
    const bindings=new Map<string,ReturnType<ScalarEvaluationEnvironment["lookupBinding"]>>();
    if(runtimeOwner!==null){
      const invocation=ledger.byRuntime.get(runtimeOwner);
      if(!invocation)return false;
      const path=invocation.enter.ancestorOccurrencePath;
      for(const [depth,step] of path.entries()){
        const ancestor=scopes.get(JSON.stringify([path.slice(0,depth),step.templateForGroupId]));
        const frame=ancestor&&ledger.frameBindings(ancestor,step.iterationIndex);
        if(!frame)return false;
        for(const [id,value] of frame)bindings.set(id,value);
      }
      if(localOrdinal!==null){
        const frame=ledger.frameBindings(runtimeOwner,localOrdinal);
        if(!frame)return false;
        for(const [id,value] of frame)bindings.set(id,value);
      }
    }
    const evaluate=(expression:TypedScalarExpression)=>evaluateTypedExpression(expression,{
      ...environment,lookupBinding:id=>bindings.get(id)??environment.lookupBinding(id)
    });
    for(const selector of indices){
      const key=identity(owner,ordinal,"module-index:"+selector.id);
      const value=evaluate(selector.expression);
      if(value.status!=="ok"||value.value.kind!=="number"||facts.get(key)!==String(value.value.value))return false;
      if(!(owner===null?demand.recordIndex(selector,value.value.value):
        demand.recordFrameIndex(owner,ordinal??-1,selector,value.value.value)))return false;
      facts.delete(key);
    }
    for(const controller of controllers){
      const key=identity(owner,ordinal,controller.controllerId);
      const branch=controller.expression&&typedDependencyScalarControllerBranch(evaluate(controller.expression),controller.branches);
      if(!branch||facts.get(key)!==branch)return false;
      if(owner===null)branches.set(controller.controllerId,branch);
      else {
        if(!demand.recordFrameSelection(owner,ordinal??-1,controller.controllerId,branch))return false;
        if(runtimeOwner!==null&&localOrdinal!==null){
          const scope=frameKey(runtimeOwner,localOrdinal);
          const selections=localBranches.get(scope)??new Map<string,string>();
          selections.set(controller.controllerId,branch);
          localBranches.set(scope,selections);
        }
      }
      facts.delete(key);
    }
    return true;
  };
  for(;;){
    demand.refresh(compiled.document.elements,evaluated,templates,groups,branches,element=>!missed.has(element.id));
    const before=facts.size;
    const controllers=typedDependencyControllerCandidates(graph,branches).filter(c=>
      demand.allowsController(c.controllerId,c.sourceEndpointId)&&!branches.has(c.controllerId));
    if(!consume(null,null,demand.pendingIndices(),controllers))return false;
    for(const owner of ledger.byRuntime.keys()){
      if(!consume(owner,null,demand.pendingSeedIndices(owner),demand.pendingSeedControllers(owner)))return false;
      const indices=demand.pendingFrameIndices(owner),controls=demand.pendingFrameControllers(owner);
      for(const ordinal of new Set([...indices?.keys()??[],...controls?.keys()??[]])){
        if(!consume(owner,ordinal,indices?.get(ordinal)??[],controls?.get(ordinal)??[]))return false;
      }
    }
    for(const request of demand.pendingNestedFrames()){
      const member=rows().filter(row=>row.templateElementId===request.template)[request.ordinal];
      if(!member||member.occurrencePath.at(-1)?.templateForGroupId!==request.leafOwner)return false;
      const candidates=typedDependencyControllerCandidates(graph,branches).filter(c=>request.controllers.has(c.controllerId));
      if(candidates.length!==request.controllers.size||!consume(request.rootOwner,request.ordinal,[],candidates,member.forGroupId,member.iterationIndex))return false;
    }
    if(before===facts.size){
      if(facts.size||!equalFinite(branches,published))return false;
      return {
        controllerIds:new Set([...localBranches.values()].flatMap(scope=>[...scope.keys()])),
        frame:(owner:string,ordinal:number)=>localBranches.get(frameKey(owner,ordinal)),
        frames:localBranches
      };
    }
  }
}
