import type { ScalarProgramCollection } from "./scalarProgram";
import {recordIterationBinderValueIdFor} from "./bindingVersions";
import {encodeIdentityTuple} from "../document/identityTuple";
import {inlineRecordCollectionMemberId} from "../dsl/recordSemanticAnalysis";
import {recordValueCollectionIdentityFor,recordScalarBindingIdForPath} from "./recordScalarLowering";

/** The compiler's source-owned loop receipt. Both evaluators derive the same
 * ordered Record projection and reject divergence instead of borrowing a
 * second list of member values. */
export type RecordIterationLeafReceipt = {
  literalValueId:string;
  declarationValueId:string;
  literalOrdinal:number;
  memberValueIds:readonly string[];
  memberOrigins:readonly ("named"|"inline"|"none")[];
  explicitNoneOrdinals:readonly number[];
  absentMemberOrdinals:readonly number[];
};
export type RecordIterationFrameReceipt = {
  binderValueId:string;
  sourceValueId:string;
  literalValueId?:string;
  typeIdentity:string;
  sourceOrder:number;
  memberValueIds:readonly string[];
  memberOrigins:readonly ("named"|"inline"|"none")[];
  explicitNoneOrdinals:readonly number[];
  absentMemberOrdinals:readonly number[];
  consumerValueIds:readonly string[];
  /** The static fields keep their legacy shape; selected sources carry
   * candidate rosters, never an invented preselected literal or count. */
  selectedLeaves?:readonly RecordIterationLeafReceipt[];
};

/** Authored source contract is kept with the compiler's owner graph, not
 * reconstructed from an untrusted element receipt or runtime collection. */
export type RecordIterationSourceAuthority={
  ownerElementId:string;
  source:string;
  sourceValueId:string;
  sourceOrder:number;
  typeIdentity:string;
  memberValueIds:readonly string[];
  memberOrigins:readonly ("named"|"inline"|"none")[];
  /** A detached singleton graph proof; no aliases into the editable receipt or executable graph. */
  memberSources:readonly ScalarProgramCollection[];
  selectedLeaves?:readonly RecordIterationLeafReceipt[];
};
export const recordIterationSourceAuthorityFor=(ownerElementId:string,source:string,frame:RecordIterationFrameReceipt,memberSources:readonly ScalarProgramCollection[]):RecordIterationSourceAuthority=>({
  ownerElementId,source,sourceValueId:frame.sourceValueId,sourceOrder:frame.sourceOrder,typeIdentity:frame.typeIdentity,
  memberValueIds:[...frame.memberValueIds],memberOrigins:[...frame.memberOrigins],memberSources,
  ...(frame.selectedLeaves?{selectedLeaves:frame.selectedLeaves.map(leaf=>({...leaf,memberValueIds:[...leaf.memberValueIds],memberOrigins:[...leaf.memberOrigins],explicitNoneOrdinals:[...leaf.explicitNoneOrdinals],absentMemberOrdinals:[...leaf.absentMemberOrdinals]}))}:{})
});
export const recordIterationSourceProofIds=(frame:RecordIterationFrameReceipt):readonly string[]=>
  frame.selectedLeaves?[frame.sourceValueId,...frame.selectedLeaves.flatMap(leaf=>leaf.memberValueIds)]:frame.memberValueIds;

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

/** Identity census independent of receipt presence. A conflicting collection
 * ID cannot be resolved by arbitrarily picking the first or last row. */
export const createRecordIterationSourceIndex=(values:readonly ScalarProgramCollection[])=>{
  const nodes=new Map<string,ScalarProgramCollection>();
  let duplicate=false;
  for(const row of values){if(nodes.has(row.valueId))duplicate=true;nodes.set(row.valueId,row);}
  const requiresFrame=(sourceId:string,nominal:string):boolean=>{
    const seen=new Set<string>();let row=nodes.get(sourceId);
    while(row?.kind==="alias"&&!seen.has(row.valueId)){seen.add(row.valueId);row=nodes.get(row.targetValueId);}
    // The native decoder's nonempty whole-record frame admission. A name
    // or the absence of both receipt and authority cannot bypass it.
    if(row?.kind==="literal")return row.members.length>0&&row.members.every(member=>member.kind==="recordReference"&&member.typeIdentity===nominal);
    const pending=row?[row.valueId]:[],visited=new Set<string>();let found=false;
    while(pending.length){const id=pending.pop()!;if(visited.has(id))continue;visited.add(id);const node=nodes.get(id);if(!node)return false;
      if(node.kind==="literal"){if(!node.members.every(member=>member.kind==="recordReference"&&member.typeIdentity===nominal&&member.origin))return false;found=true;}
      else if(node.kind==="alias"||node.kind==="if"||node.kind==="match"||node.kind==="coalesce")pending.push(...collectionEdges(node));
      else if(node.kind!=="none")return false;
    }
    return found;
  };
  return {nodes,duplicate,requiresFrame};
};

/** Shared by compiler and TS verifier. Preserve the actual nominal singleton
 * graph, including alias destinations, absence and typed field bindings.
 * Geometry projection receipts are a separate authority, not Record values. */
export const createRecordIterationMemberSourceResolver=(values:readonly ScalarProgramCollection[])=>{
  const {nodes}=createRecordIterationSourceIndex(values);
  return (ids:readonly string[]):ScalarProgramCollection[]=>{
    const matched=new Map<string,ScalarProgramCollection>(),pending=[...ids];
    while(pending.length){
      const id=pending.pop()!;
      if(matched.has(id))continue;
      const row=nodes.get(id);
      if(!row)continue;
      const snapshot=JSON.parse(JSON.stringify(row,(key,value)=>key==="geometryLeafTargets"||key==="geometryFieldViews"?undefined:value)) as ScalarProgramCollection;
      matched.set(id,snapshot);
      pending.push(...collectionEdges(row));
    }
    return [...matched.values()].sort((left,right)=>left.valueId<right.valueId?-1:left.valueId>right.valueId?1:0);
  };
};

const literalSourceIdentity=(id:string):{path:string[];statementId:string}|null=>{
  const modulePrefix="module-collection:",documentPrefix="module-document-collection:";
  if(!id.startsWith(modulePrefix)&&!id.startsWith(documentPrefix))return {path:[],statementId:id};
  const document=id.startsWith(documentPrefix);
  let tail=id.slice((document?documentPrefix:modulePrefix).length);
  const parts:string[]=[];
  while(tail.length){
    const colon=tail.indexOf(":");
    if(colon<1||!/^\d+$/.test(tail.slice(0,colon)))return null;
    const count=Number(tail.slice(0,colon));
    if(!Number.isSafeInteger(count)||count>tail.length-colon-1)return null;
    const part=tail.slice(colon+1,colon+1+count);
    if(encodeIdentityTuple([part])!==tail.slice(0,colon+1+count))return null;
    parts.push(part);tail=tail.slice(colon+1+count);
  }
  const statementId=parts.pop();
  return statementId&&(!document||parts.length===1)?{path:document?[]:parts,statementId}:null;
};

/** All loops in one compiled/evaluated document share the collection
 * index and lazily-built reverse dependency graph. */
export const createRecordIterationFrameResolver=(values:readonly ScalarProgramCollection[])=>{
  const {nodes,duplicate}=createRecordIterationSourceIndex(values);
  const nominalMemo=new Map<string,boolean>();
  const validSingleton=(id:string,nominal:string,allowNone:boolean,active=new Set<string>()):boolean=>{
    const key=JSON.stringify([id,nominal,allowNone]);
    if(nominalMemo.has(key))return nominalMemo.get(key)!;
    if(active.has(id))return false;
    const next=new Set([...active,id]),node=nodes.get(id);
    const visit=(target:string,type=nominal,allow=allowNone)=>validSingleton(target,type,allow,next);
    let result=false;
    if(node?.kind==="none")result=allowNone;
    else if(node?.kind==="alias")result=visit(node.targetValueId);
    else if(node?.kind==="literal"&&node.members.length===1){
      const member=node.members[0]!;
      result=member.kind==="record"?member.typeIdentity===nominal:
        member.kind==="recordReference"&&member.typeIdentity===nominal&&visit(member.targetValueId);
    }else if(node?.kind==="if")result=visit(node.thenValueId)&&visit(node.elseValueId);
    else if(node?.kind==="match")result=node.arms.length>0&&node.arms.every(arm=>visit(arm.valueId));
    else if(node?.kind==="coalesce")result=visit(node.leftValueId,nominal,true)&&visit(node.rightValueId);
    else if(node?.kind==="recordMap")result=node.resultTypeIdentity===nominal&&visit(node.sourceValueId,node.sourceTypeIdentity);
    nominalMemo.set(key,result);return result;
  };
  const proveLeaf=(source:Extract<ScalarProgramCollection,{kind:"literal"}>,declarationValueId:string,literalOrdinal:number,typeIdentity:string,optional:boolean):RecordIterationLeafReceipt|null=>{
    const sourceIdentity=literalSourceIdentity(declarationValueId);
    if(!sourceIdentity)return null;
    const ids:string[]=[],memberOrigins:("named"|"inline"|"none")[]=[],explicitNoneOrdinals:number[]=[],absentMemberOrdinals:number[]=[];
    for(const [ordinal,member] of source.members.entries()){
      if(member.kind!=="recordReference"||member.typeIdentity!==typeIdentity)return null;
      const target=nodes.get(member.targetValueId);
      const identity=recordValueCollectionIdentityFor(member.targetValueId);
      if(!target||!member.origin||!identity||!validSingleton(member.targetValueId,typeIdentity,optional))return null;
      const synthetic=identity.statementId.startsWith("record-array-member:");
      if(member.origin==="named"?synthetic:
        identity.statementId!==inlineRecordCollectionMemberId(sourceIdentity.statementId,literalOrdinal,ordinal)||
        JSON.stringify(identity.path)!==JSON.stringify(sourceIdentity.path))return null;
      if(member.origin==="inline"){
        const valid=target.kind==="literal"&&target.members.length===1&&target.members[0]?.kind==="record"&&target.members[0].typeIdentity===typeIdentity&&target.members[0].fields.every(field=>{
          const path=field.fieldPath??[{recordStatementId:field.recordStatementId,fieldIndex:field.fieldIndex}];
          const expected=identity.path.length?`module-record-binding:${encodeIdentityTuple(["value",...identity.path,identity.statementId,...path.flatMap(part=>[part.recordStatementId,String(part.fieldIndex)])])}`:recordScalarBindingIdForPath(identity.statementId,path);
          return field.bindingId===expected;
        })||target.kind==="recordMap"&&target.sourceValueId===`${member.targetValueId}:constructor-seed`&&target.sourceTypeIdentity===typeIdentity&&target.resultTypeIdentity===typeIdentity&&target.binderFields.length===0&&target.binderId===`${member.targetValueId}:constructor-binder`;
        if(!valid)return null;
      }
      if(member.origin==="none"&&target.kind!=="none"||member.origin==="inline"&&target.kind==="none")return null;
      ids.push(member.targetValueId);memberOrigins.push(member.origin);
      if(member.origin==="none")explicitNoneOrdinals.push(ordinal);
      if(target.kind==="none")absentMemberOrdinals.push(ordinal);
    }
    return {literalValueId:source.valueId,declarationValueId,literalOrdinal,memberValueIds:ids,memberOrigins,explicitNoneOrdinals,absentMemberOrdinals};
  };
  let reverse:Map<string,string[]>|undefined;
  return (
    sourceValueId:string,sourceOrder:number,iterationBindingId:string,typeIdentity:string,hasFieldProjection=false,optional=false,
    requiresLiteralCardinality=false
  ):RecordIterationFrameReceipt|null=>{
    if(duplicate)return null;
    let source=nodes.get(sourceValueId);
    const seen=new Set<string>();
    while(source?.kind==="alias"&&!seen.has(source.valueId)){
      seen.add(source.valueId);source=nodes.get(source.targetValueId);
    }
    let selectedLeaves:RecordIterationLeafReceipt[]|undefined;
    let leaf:RecordIterationLeafReceipt|null=null;
    if(source?.kind==="literal")leaf=proveLeaf(source,source.valueId,0,typeIdentity,optional);
    else if(source&&(source.kind==="if"||source.kind==="match"||source.kind==="coalesce")&&!optional){
      selectedLeaves=[];
      const complete=new Set<string>(),active=new Set<string>();
      const declaration=(id:string):boolean=>{
        if(active.has(id))return false;
        if(complete.has(id))return true;
        const node=nodes.get(id);if(!node)return false;
        active.add(id);
        const valid=node.kind==="alias"?declaration(node.targetValueId):visit(id,id,{ordinal:0});
        active.delete(id);if(valid)complete.add(id);return valid;
      };
      const visitedLeaves=new Set<string>(),activeValues=new Set<string>(),visitedValues=new Set<string>();
      const visit=(id:string,declarationValueId:string,cursor:{ordinal:number}):boolean=>{
        const node=nodes.get(id);if(!node||activeValues.has(id)||visitedValues.has(id))return false;
        activeValues.add(id);visitedValues.add(id);
        try{switch(node.kind){
          case "alias":return declaration(node.targetValueId);
          case "none":return true;
          case "literal":{
            const proof=proveLeaf(node,declarationValueId,cursor.ordinal++,typeIdentity,false);
            if(!proof||visitedLeaves.has(id))return false;
            visitedLeaves.add(id);selectedLeaves!.push(proof);return true;
          }
          case "if":return visit(node.thenValueId,declarationValueId,cursor)&&visit(node.elseValueId,declarationValueId,cursor);
          case "match":return !!node.arms.length&&node.arms.every(arm=>visit(arm.valueId,declarationValueId,cursor));
          case "coalesce":return visit(node.leftValueId,declarationValueId,cursor)&&visit(node.rightValueId,declarationValueId,cursor);
          default:return false;
        }}finally{activeValues.delete(id);}
      };
      if(!declaration(source.valueId)||!selectedLeaves.length)return null;
    }else return null;
    if(!leaf&&!selectedLeaves)return null;
    // A required static parent of a nested Record frame has its own
    // authored cardinality, including zero, independently of any consumer.
    if(requiresLiteralCardinality&&(optional||leaf?.literalValueId!==sourceValueId))return null;
    const binderValueId=recordIterationBinderValueIdFor(iterationBindingId);
    if(nodes.has(binderValueId))return null;
    if(!reverse){
      reverse=new Map();
      for(const node of values)for(const dependency of collectionEdges(node)){
        const group=reverse.get(dependency)??[];group.push(node.valueId);reverse.set(dependency,group);
      }
    }
    const consumers=new Set<string>(),pending=[binderValueId];
    while(pending.length){
      for(const consumer of reverse.get(pending.pop()!)??[]){
        if(!consumers.has(consumer)){consumers.add(consumer);pending.push(consumer);}
      }
    }
    if(leaf&&!leaf.memberValueIds.length&&!consumers.size&&!hasFieldProjection&&!requiresLiteralCardinality)return null;
    if(selectedLeaves)return {binderValueId,sourceValueId,typeIdentity,sourceOrder,
      memberValueIds:[],memberOrigins:[],explicitNoneOrdinals:[],absentMemberOrdinals:[],consumerValueIds:[...consumers].sort(),selectedLeaves};
    return {binderValueId,sourceValueId,literalValueId:leaf!.literalValueId,typeIdentity,sourceOrder,
      memberValueIds:leaf!.memberValueIds,memberOrigins:leaf!.memberOrigins,explicitNoneOrdinals:leaf!.explicitNoneOrdinals,absentMemberOrdinals:leaf!.absentMemberOrdinals,consumerValueIds:[...consumers].sort()};
  };
};
