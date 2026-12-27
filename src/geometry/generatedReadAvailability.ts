import {staticGeneratedReadOwnership,typedDependencyEdgeIsActive,typedDependencyEndpointId,transformationStageKey,type TypedDependencyEdge,type TypedDependencyGraph,type BindingVersionGraph,type ModuleMaterialization} from "@nuinuicad/nui-language";
import type {CadElement,ElementId} from "../types/geometry";
import type {ForGroupGeneratedRow} from "./evaluationTypes";

type GeneratedDemand = {sourceEndpointId:string;generationEndpointId:string;templateElementId:ElementId;stagePath:readonly string[];selectedIndex:number};
/** The TS reference route mirrors native: a lexical order violation can only
 * be resolved by an exact active data prerequisite in an independent,
 * completed producer instance. No evaluation or guessed ordinal is added. */
export const createGeneratedReadAvailability = (input:{
  elements:ReadonlyMap<ElementId,CadElement>;
  snapshots:readonly ModuleMaterialization["instanceBaseGeometrySnapshots"][number][];
  graph:TypedDependencyGraph;
  versions?:BindingVersionGraph;
  bindingIds:ReadonlySet<string>;
  orderedBindingIds:ReadonlySet<string>;
  facts:()=>ReadonlyMap<string,string>;
  isCompleted:(group:ElementId,instance:ElementId)=>boolean;
  isDemandEdgeActive?:(edge:TypedDependencyEdge)=>boolean;
  selectedDemands?:()=>readonly GeneratedDemand[];
})=>{
  const ownership=staticGeneratedReadOwnership(input.elements,input.snapshots);
  if(!ownership)return undefined;
  let consumer:string|undefined;
  const rootOwner=(id:string,kind:"element"|"binding")=>{
    if(kind==="element")return input.elements.get(id)?.type==="forGroup"?undefined:ownership.elementConsumerOwner(id);
    if(!input.bindingIds.has(id)||input.orderedBindingIds.has(id))return undefined;
    return ownership.staticBindingOwner(input.graph.moduleBindingOwnerById?.get(id));
  };
  const byConsumer=new Map<string,TypedDependencyEdge[]>();
  for(const edge of input.graph.edges){
    if((edge.kind!=="geometry"&&edge.kind!=="geometry-property")||
      (edge.from.kind!=="element"&&edge.from.kind!=="binding")||
      (edge.to.kind!=="element"&&edge.to.kind!=="geometry-stage")||
      (!((edge.requiredness==="required"&&!edge.activation?.guards.length)||(edge.requiredness==="conditional"&&edge.activation?.guards.length)))||
      edge.temporalCarryDemand||edge.moduleCarryDemandOnly||edge.moduleConservativeSchedulingOwner)continue;
    const key=typedDependencyEndpointId(edge.from),rows=byConsumer.get(key)??[];
    rows.push(edge);byConsumer.set(key,rows);
  }
  const enter=(kind:"element"|"binding",id:string)=>{
    const previous=consumer;
    consumer=rootOwner(id,kind)!==undefined?`${kind}:${id}`:undefined;
    return ()=>{consumer=previous;};
  };
  const withBinding=<T>(id:string,callback:()=>T):T=>{const restore=enter("binding",id);try{return callback();}finally{restore();}};
  const eligible=(template:ElementId,stage:readonly string[]|undefined,row?:ForGroupGeneratedRow,ordinal?:number)=>{
    if(!consumer)return false;
    const producer=ownership.producer(template);
    if(!producer||!input.isCompleted(producer.group,producer.instance))return false;
    const edges=byConsumer.get(consumer)??[];
    const source=edges[0]?.from;
    if(source?.kind!=="binding"&&source?.kind!=="element")return false;
    const reader=rootOwner(source.id,source.kind);
    if(reader===undefined||reader===producer.instance)return false;
    const fact=input.facts(),path=stage?.length?stage:["final"];
    const equals=(a:readonly string[],b:readonly string[])=>a.length===b.length&&a.every((value,index)=>value===b[index]);
    const groups=edges.filter(edge=>edge.to.kind==="element"&&edge.to.id===producer.group&&
      typedDependencyEdgeIsActive(edge,fact)&&(!input.isDemandEdgeActive||input.isDemandEdgeActive(edge)));
    if(!groups.length)return false;
    if(row&&(row.templateElementId!==template||row.occurrencePath[0]?.templateForGroupId!==producer.group))return false;
    return edges.some(edge=>{
      if(edge.to.kind!=="geometry-stage"||edge.to.ownerId!==template||!equals(edge.to.stagePath,path)||
        !typedDependencyEdgeIsActive(edge,fact)||edge.to.id!==transformationStageKey(template,undefined,path))return false;
      if(!input.selectedDemands||!edge.generatedSelectionStage)return true;
      return input.selectedDemands().some(request=>request.sourceEndpointId===consumer&&
        request.generationEndpointId===`element:${producer.group}`&&request.templateElementId===template&&equals(request.stagePath,path)&&
        (ordinal===undefined||request.selectedIndex===ordinal));
    });
  };
  const suspend=()=>{const previous=consumer;consumer=undefined;return ()=>{consumer=previous;};};
  return {enter,withBinding,suspend,mayRead:(id:ElementId,stage?:readonly string[])=>eligible(id,stage),
    allowsRow:(id:ElementId,stage:readonly string[]|undefined,row:ForGroupGeneratedRow,ordinal:number)=>eligible(id,stage,row,ordinal)};
};
export type GeneratedReadAvailability = NonNullable<ReturnType<typeof createGeneratedReadAvailability>>;
