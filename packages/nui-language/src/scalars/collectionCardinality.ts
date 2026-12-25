import type { GeometryInputCollectionNode } from "../types/geometry";
import type { ImmutableCollectionCarry, ImmutableGeometryCollectionCarry, ImmutableGeometryCollectionSource } from "./bindingVersions";
import type { ScalarProgramCollection } from "./scalarProgram";
import { ascendingRangeValues, MAX_ASCENDING_RANGE_VALUES } from "./rangeValues";

type ValueRoot={kind:"scalar"|"geometry";id:string};
type Work=ValueRoot|{kind:"node";node:GeometryInputCollectionNode};
export type CollectionCardinalitySources={
  scalar:(id:string)=>ScalarProgramCollection|undefined;
  geometry:(id:string)=>GeometryInputCollectionNode|undefined;
  scalarCarry:(id:string)=>ImmutableCollectionCarry|undefined;
  geometryCarry:(id:string)=>ImmutableGeometryCollectionCarry|undefined;
};

/** A collection forwards, selects or maps one-to-one, or constructs a
 * literal/range. The maximum reachable leaf cardinality bounds all members
 * of a recurrence; visit each descriptor once, irrespective of diamonds or
 * cyclic carry references. No value/member evaluation is needed. */
export const collectionCardinalityUpperBound=(root:ValueRoot,sources:CollectionCardinalitySources):number|undefined=>{
  const work:Work[]=[root],seen=new Set<string>(),seenNodes=new Set<GeometryInputCollectionNode>();
  let bound=0;
  const scalar=(id:string)=>work.push({kind:"scalar",id});
  const geometry=(id:string)=>work.push({kind:"geometry",id});
  const node=(value:GeometryInputCollectionNode)=>work.push({kind:"node",node:value});
  const include=(value:number)=>{bound=Math.max(bound,value);};
  const geometrySource=(source:ImmutableGeometryCollectionSource)=>source.kind==="value"?geometry(source.valueId):node(source.node);
  while(work.length){
    const item=work.pop()!;
    if(item.kind==="node"){
      const value=item.node;if(seenNodes.has(value))continue;seenNodes.add(value);
      switch(value.kind){
        case "none":break;
        case "leaf":include(value.targets.length);break;
        case "carryReference":geometry(value.collectionValueId);break;
        case "geometryValueMap":
          if(value.source.kind==="scalar"){
            if(value.source.capturedMembers)include(value.source.capturedMembers.length);
            else scalar(value.source.valueId);
          }else if(value.source.kind==="value")geometry(value.source.valueId);
          else node(value.source.node);
          break;
        case "if":node(value.thenBranch);node(value.elseBranch);break;
        case "match":for(const arm of value.arms)node(arm.value);break;
        case "coalesce":node(value.leftBranch);node(value.rightBranch);break;
      }
      continue;
    }
    const key=`${item.kind}:${item.id}`;
    if(seen.has(key))continue;seen.add(key);
    if(item.kind==="geometry"){
      const carry=sources.geometryCarry(item.id);
      if(carry){geometrySource(carry.initializer);geometrySource(carry.next);continue;}
      const value=sources.geometry(item.id);if(!value)return undefined;node(value);continue;
    }
    const carry=sources.scalarCarry(item.id);
    if(carry){scalar(carry.initializerValueId);scalar(carry.nextValueId);continue;}
    const value=sources.scalar(item.id);if(!value)return undefined;
    switch(value.kind){
      case "none":break;
      case "literal":include(value.members.length);break;
      case "alias":scalar(value.targetValueId);break;
      case "range":{
        const {min,max,step}=value;
        if(min.kind==="numberLiteral"&&max.kind==="numberLiteral"&&step.kind==="numberLiteral"){
          const result=ascendingRangeValues(min.value,max.value,step.value);
          if("values" in result)include(result.values.length);
        }else include(MAX_ASCENDING_RANGE_VALUES);
        break;
      }
      case "map":case "recordMap":case "recordField":scalar(value.sourceValueId);break;
      case "if":scalar(value.thenValueId);scalar(value.elseValueId);break;
      case "match":for(const arm of value.arms)scalar(arm.valueId);break;
      case "coalesce":scalar(value.leftValueId);scalar(value.rightValueId);break;
    }
  }
  return bound;
};
