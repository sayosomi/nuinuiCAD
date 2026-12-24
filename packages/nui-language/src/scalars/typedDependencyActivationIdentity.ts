import { optionalMatchBinderId } from "./optionalMatchBinder";
import type { TypedDependencyActivation,TypedDependencyGraph } from "./typedDependencyGraph";

/** A Source edit may move the physical token that names a controller without
 * moving or changing the controller's semantic role. Compare its owner and
 * rank among the same owner's controller sites, never its raw source offset.
 * Runtime still uses the original activation IDs; this is a proof projection. */
export const createTypedDependencyActivationIdentity=(graph:Pick<TypedDependencyGraph,"edges">)=>{
  const parse=(id:string)=>{
    const delimiter=id.lastIndexOf("\u0000")+1;
    const offset=/^scalar:(\d+)$/u.exec(id.slice(delimiter))?.[1];
    return offset!==undefined&&Number.isSafeInteger(Number(offset))?{owner:id.slice(0,delimiter),offset}:null;
  };
  const byOwner=new Map<string,Set<number>>();
  for(const edge of graph.edges)for(const guard of edge.activation?.guards??[]){
    const match=parse(guard.controllerId);if(!match)continue;
    const owner=match.owner,offset=Number(match.offset);
    const offsets=byOwner.get(owner)??new Set<number>();offsets.add(offset);byOwner.set(owner,offsets);
  }
  const controllerRanks=new Map<string,number>();
  for(const [owner,offsets] of byOwner)for(const [rank,offset] of [...offsets].sort((a,b)=>a-b).entries())
    controllerRanks.set(owner+"scalar:"+offset,rank);
  const controllerIdentity=(id:string)=>{
    const match=parse(id),rank=controllerRanks.get(id);
    return match&&rank!==undefined?["scalar",match.owner,rank]:["exact",id];
  };
  // These are the typed AST's source provenance fields, not evaluation
  // values. All other fields (operator, literal, type, exact IDs, stages,
  // collection indexes, source execution order, etc.) are retained.
  const sourceSpans=new Set(["span","nameSpan","elementNameSpan","propertySpan","receiverSpan","operatorSpan","memberSpan","labelSpan","binderSpan"]);
  type BinderMap=ReadonlyMap<string,string>;
  const project=(value:unknown,binders:BinderMap,path:string):unknown=>{
    if(Array.isArray(value))return value.map((member,index)=>project(member,binders,`${path}/${index}`));
    if(!value||typeof value!=="object")return value;
    const object=value as Record<string,unknown>;
    const result:Record<string,unknown>={};
    for(const key of Object.keys(object).sort()){
      if(sourceSpans.has(key))continue;
      const child=object[key];
      if(key==="name"&&(object.kind==="reference"&&object.bindingId||object.kind==="collectionIndex"&&object.collectionValueId))continue;
      if(key==="elementName"&&object.kind==="geometryProperty"&&[object.elementId,object.geometryValueOccurrence,object.geometryCarryBindingId,
        object.geometryValueBinderId,object.forGroupOccurrenceTemplateElementId,object.geometryCollectionPropertyArgument,object.collectionValueId].some(Boolean))continue;
      if((key==="bindingId"||key==="binderId"||key==="geometryValueBinderId")&&typeof child==="string"&&binders.has(child)){
        result[key]=["local-binder",binders.get(child)];continue;
      }
      if(object.kind==="valueMatch"&&key==="arms"&&Array.isArray(child)){
        result[key]=child.map((arm,index)=>{
          const local=arm as Record<string,unknown>,next=new Map(binders);
          const start=(span:unknown)=>typeof span==="object"&&span? (span as {start?:number}).start:undefined;
          const matchStart=start(object.span),labelStart=start(local.labelSpan),binderStart=start(local.binderSpan);
          if(local.label==="some"&&typeof local.binderId==="string"&&matchStart!==undefined&&labelStart!==undefined&&binderStart!==undefined&&
            local.binderId===optionalMatchBinderId(matchStart,labelStart,binderStart))next.set(local.binderId,`${path}/arm:${index}`);
          return project(local,next,`${path}/arm:${index}`);
        });continue;
      }
      result[key]=project(child,binders,`${path}/${key}`);
    }
    return result;
  };
  return (activation:TypedDependencyActivation|undefined)=>{
    if(!activation)return null;
    const binders=new Map<string,string>();
    return activation.guards.map(guard=>{
      const controller=controllerIdentity(guard.controllerId);
      const expression=guard.controllerExpression?project(guard.controllerExpression,binders,"controller"):null;
      let binder:string|null=null;
      if(guard.controllerBinderId){
        // Normalize only the known parser-issued positional match local, not
        // arbitrary runtime binding IDs. Its owner and arm are still exact.
        const positional=/^optional-match-binder:(\d+):(\d+):(\d+)$/u.exec(guard.controllerBinderId);
        const match=parse(guard.controllerId);
        if(guard.branch==="match:some"&&positional&&match&&positional[1]===match.offset&&
          Number(positional[1])<=Number(positional[2])&&Number(positional[2])<=Number(positional[3])){
          binder=JSON.stringify([controller,guard.branch]);binders.set(guard.controllerBinderId,binder);
        }else binder=guard.controllerBinderId;
      }
      return [controller,guard.branch,guard.controllerKind??null,guard.staticSelection??null,expression,binder];
    });
  };
};
