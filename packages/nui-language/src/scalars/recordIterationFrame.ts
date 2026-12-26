import type { ScalarProgramCollection } from "./scalarProgram";
import {recordIterationBinderValueIdFor} from "./bindingVersions";

/** The compiler's source-owned loop receipt. Both evaluators derive the same
 * ordered Record projection and reject divergence instead of borrowing a
 * second list of member values. */
export type RecordIterationFrameReceipt = {
  binderValueId:string;
  literalValueId:string;
  typeIdentity:string;
  sourceOrder:number;
  memberValueIds:readonly string[];
  memberOrigins:readonly ("named"|"inline"|"none")[];
  explicitNoneOrdinals:readonly number[];
  absentMemberOrdinals:readonly number[];
  consumerValueIds:readonly string[];
};

const collectionEdges=(value:ScalarProgramCollection):readonly string[]=>{
  switch(value.kind){
    case "alias":return [value.targetValueId];
    case "recordField":case "map":case "recordMap":return [value.sourceValueId];
    case "if":return [value.thenValueId,value.elseValueId];
    case "match":return value.arms.map(arm=>arm.valueId);
    case "coalesce":return [value.leftValueId,value.rightValueId];
    case "literal":return value.members.flatMap(member=>member.kind==="recordReference"?[member.targetValueId]:[]);
    default:return [];
  }
};

export const recordIterationFrameReceiptFor=(
  values:readonly ScalarProgramCollection[],sourceValueId:string,sourceOrder:number,iterationBindingId:string,typeIdentity:string
):RecordIterationFrameReceipt|null=>{
  const nodes=new Map(values.map(node=>[node.valueId,node]));
  let source=nodes.get(sourceValueId);
  const seen=new Set<string>();
  while(source?.kind==="alias"&&!seen.has(source.valueId)){
    seen.add(source.valueId);source=nodes.get(source.targetValueId);
  }
  if(source?.kind!=="literal"||!source.members.length)return null;
  const ids:string[]=[],memberOrigins:("named"|"inline"|"none")[]=[],explicitNoneOrdinals:number[]=[],absentMemberOrdinals:number[]=[];
  for(const [ordinal,member] of source.members.entries()){
    if(member.kind!=="recordReference"||member.typeIdentity!==typeIdentity)return null;
    const target=nodes.get(member.targetValueId);
    if(!target||!member.origin)return null;
    if(member.origin==="none"&&target.kind!=="none"||member.origin==="inline"&&target.kind==="none")return null;
    ids.push(member.targetValueId);memberOrigins.push(member.origin);
    if(member.origin==="none")explicitNoneOrdinals.push(ordinal);
    if(target.kind==="none")absentMemberOrdinals.push(ordinal);
  }
  const binderValueId=recordIterationBinderValueIdFor(iterationBindingId);
  if(nodes.has(binderValueId))return null;
  const reverse=new Map<string,string[]>();
  for(const node of values)for(const dependency of collectionEdges(node)){
    const group=reverse.get(dependency)??[];group.push(node.valueId);reverse.set(dependency,group);
  }
  const consumers=new Set<string>(),pending=[binderValueId];
  while(pending.length){
    for(const consumer of reverse.get(pending.pop()!)??[]){
      if(!consumers.has(consumer)){consumers.add(consumer);pending.push(consumer);}
    }
  }
  return {binderValueId,literalValueId:source.valueId,typeIdentity,sourceOrder,
    memberValueIds:ids,memberOrigins,explicitNoneOrdinals,absentMemberOrdinals,consumerValueIds:[...consumers].sort()};
};
