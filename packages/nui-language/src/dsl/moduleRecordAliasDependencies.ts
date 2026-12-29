import { findDirectedDependencyComponents } from "../document/dependencyComponents";
import { exactPhysicalSpan, type DiagnosticSpanContext } from "./dslDiagnosticSpan";
import type { DslDiagnostic, DslSpan, DslStatement } from "./dslTypes";
import type { ModuleRecordReferenceSemantic, ModuleRecordSourceTarget, ModuleRecordValueSemantic, ModuleSemanticAnalysis, ModuleDefinitionSemantic, ModuleInstanceSemantic } from "./moduleSemanticTypes";
import type { DslValueType } from "./dslValueTypes";
import type { DocumentQualifiedSemanticIdentity } from "../document/multiDocumentPrimitives";

type Owner = { analysis: ModuleSemanticAnalysis; statements: readonly DslStatement[]; spans: DiagnosticSpanContext };
type Site = { owner: Owner; index: number; span: DslSpan };
type Node = { id: string; name: string; boundary: boolean };
type Edge = { to: string; site: Site };
type QualifiedId = readonly [string | null, string];
type Definition = {owner: Owner; definition: ModuleDefinitionSemantic; key: string};
type CallSite = {caller: Owner; instance: ModuleInstanceSemantic; callee: Definition; mandatory: boolean};
type ValueFrame = {
  owner: Owner;
  path: readonly QualifiedId[];
  caption: string;
  values: ReadonlyMap<string,ModuleRecordValueSemantic>;
  children: Map<string,CallFrame>;
};
type CallFrame = ValueFrame & {site: CallSite; parent: ValueFrame};
type Participant = {owner: Owner; diagnostic: DslDiagnostic};
export type ModuleRecordAliasCycle = Participant & {participants: readonly Participant[]};

const requiredRecord = (type: DslValueType | null | undefined, nominal: string | null | undefined) =>
  Boolean(nominal && type?.kind === "record" && type.identity === nominal);

const referenceTarget = (ref: ModuleRecordReferenceSemantic | null | undefined, nominal: string | null | undefined) =>
  ref?.resolution === "resolved" && !ref.constructor && !ref.fieldProjection &&
  ref.typeIdentity === nominal && requiredRecord(ref.valueType,nominal) && ref.target?.typeIdentity === nominal ? ref.target : null;

const hasMandatoryRecordArgument = (instance:ModuleInstanceSemantic) => instance.parameterBindings.some(binding =>
  binding.state==="supplied" && binding.value?.kind==="record" &&
  requiredRecord(binding.parameterValueType,binding.value.reference.typeIdentity) &&
  referenceTarget(binding.value.reference,binding.value.reference.typeIdentity)!==null);

const ownerKey = (owner: Owner) => owner.analysis.documentId ?? null;
const qualified = (owner: Owner, id: string, identity?: DocumentQualifiedSemanticIdentity<string>):QualifiedId =>
  [identity?.documentId ?? ownerKey(owner), identity?.localIdentity ?? id];
const identityKey = (owner:Owner,id:string,identity?:DocumentQualifiedSemanticIdentity<string>) =>
  JSON.stringify(qualified(owner,id,identity));

// This graph only joins already resolved semantic facts. No name lookup,
// runtime occurrence allocation, scalar field expansion or branch selection.
export const moduleRecordAliasCycles = (owners: readonly Owner[],
  observeFrame?: (instance:ModuleInstanceSemantic,path:readonly QualifiedId[])=>void
): readonly ModuleRecordAliasCycle[] => {
  if (!owners.some(owner => owner.analysis.instances.some(hasMandatoryRecordArgument))) return [];

  const staticSites=new Map<Owner,Map<number,boolean>>();
  const staticSite=(owner:Owner,index:number)=>{
    let cache=staticSites.get(owner);if(!cache){cache=new Map();staticSites.set(owner,cache);}
    const previous=cache.get(index);if(previous!==undefined)return previous;
    let allowed=Boolean(owner.statements[index]),cursor=owner.statements[index]?.enclosing;
    while(allowed&&cursor){
      const parent=owner.statements[cursor.statementIndex];
      if(!parent||parent.kind==="element"&&(parent.type==="forGroup"||parent.type==="conditionalGroup")){allowed=false;break;}
      cursor=parent.enclosing;
    }
    cache.set(index,allowed);return allowed;
  };
  const definitions=new Map<string,Definition>();
  for(const owner of owners)for(const definition of owner.analysis.definitions){
    const key=identityKey(owner,definition.statementId,definition.identity);
    definitions.set(key,{owner,definition,key});
  }
  const bodyMembers=new Map<Definition,Map<string,number>>();
  const bodyContains=(definition:Definition,instance:ModuleInstanceSemantic)=>{
    let members=bodyMembers.get(definition);
    if(!members){members=new Map(definition.definition.bodyStatements.map(body=>[body.statementId,body.statementIndex]));bodyMembers.set(definition,members);}
    return members.get(instance.statementId)===instance.statementIndex;
  };
  const roots=new Map<Owner,CallSite[]>();
  const children=new Map<string,CallSite[]>();
  const parents=new Map<string,Set<string>>();
  const relevant=new Set<string>();
  const mark=(key:string)=>{if(!relevant.has(key)){relevant.add(key);pending.push(key);}};
  const pending:string[]=[];
  const addSite=(caller:Owner,instance:ModuleInstanceSemantic):CallSite|null=>{
    if(instance.calleeResolution!=="resolved"||!instance.callee||
      caller.analysis.instancesByStatementId.get(instance.statementId)!==instance||
      caller.statements[instance.statementIndex]?.kind!=="moduleInstance"||!staticSite(caller,instance.statementIndex))return null;
    const callee=definitions.get(identityKey(caller,instance.callee.definitionStatementId,instance.callee.definitionIdentity));
    return callee?{caller,instance,callee,mandatory:hasMandatoryRecordArgument(instance)}:null;
  };
  for(const owner of owners){
    // Root instances have no caller edge. Nested instances are indexed only
    // from the existing checked call edges and matching authored body member.
    roots.set(owner,owner.analysis.instances.flatMap(instance=>{
      if(instance.callerModuleDefinitionStatementId)return [];
      const site=addSite(owner,instance);return site?[site]:[];
    }));
    for(const callEdge of owner.analysis.callEdges){
      const instance=owner.analysis.instancesByStatementId.get(callEdge.instanceStatementId);
      const caller=definitions.get(identityKey(owner,callEdge.callerModuleDefinitionStatementId,callEdge.callerIdentity));
      if(!instance||!caller||caller.owner!==owner||
        identityKey(owner,instance.statementId,instance.identity)!==identityKey(owner,callEdge.instanceStatementId,callEdge.instanceIdentity)||
        !instance.callerModuleDefinitionStatementId||
        identityKey(owner,instance.callerModuleDefinitionStatementId,instance.callerModuleDefinitionIdentity??undefined)!==caller.key||
        !bodyContains(caller,instance))continue;
      const site=addSite(owner,instance);
      if(!site||site.callee.key!==identityKey(owner,callEdge.calleeModuleDefinitionStatementId,callEdge.calleeIdentity))continue;
      const siblings=children.get(caller.key)??[];siblings.push(site);children.set(caller.key,siblings);
      const predecessors=parents.get(site.callee.key)??new Set<string>();predecessors.add(caller.key);parents.set(site.callee.key,predecessors);
      if(site.mandatory)mark(caller.key);
    }
  }
  // A parameterless Outer can contain a relevant Inner. Compute the source
  // reverse closure once; never expand an unrelated geometry-only subtree.
  for(let index=0;index<pending.length;index++)for(const parent of parents.get(pending[index]!)??[])mark(parent);
  const shouldVisit=(site:CallSite)=>site.mandatory||relevant.has(site.callee.key);
  const localValues=new Map<Definition,ReadonlyMap<string,ModuleRecordValueSemantic>>();
  const valuesFor=(definition:Definition)=>{
    let values=localValues.get(definition);
    if(!values){values=new Map(definition.definition.recordValues.map(value=>[value.value.statementId,value]));localValues.set(definition,values);}
    return values;
  };
  const rootFrames:ValueFrame[]=[];
  const frames:CallFrame[]=[];
  const addFrame=(parent:ValueFrame,site:CallSite)=>{
    if(!shouldVisit(site))return;
    // Existing module recursion diagnostics own recursive definitions.
    // Retire this branch rather than invent a finite runtime call depth.
    let ancestor=parent;
    while("site" in ancestor){
      const frame=ancestor as CallFrame;
      if(frame.site.callee.key===site.callee.key)return;
      ancestor=frame.parent;
    }
    const key=identityKey(site.caller,site.instance.statementId,site.instance.identity);
    if(parent.children.has(key))return;
    const path=[...parent.path,qualified(site.caller,site.instance.statementId,site.instance.identity)];
    const frame:CallFrame={site,parent,owner:site.callee.owner,path,
      caption:parent.caption?parent.caption+"/"+site.instance.name:site.instance.name,
      values:valuesFor(site.callee),children:new Map()};
    parent.children.set(key,frame);frames.push(frame);observeFrame?.(site.instance,path);
  };
  for(const [owner,sites] of roots){
    const root:ValueFrame={owner,path:[],caption:"",values:owner.analysis.rootRecordValuesByStatementId,children:new Map()};
    for(const site of sites)addFrame(root,site);
    if(root.children.size)rootFrames.push(root);
  }
  for(let index=0;index<frames.length;index++){
    const frame=frames[index]!;
    for(const site of children.get(frame.site.callee.key)??[])addFrame(frame,site);
  }

  const nodes = new Map<string, Node>();
  const edges = new Map<string, Edge>();
  const ensure = (id: string,name: string,boundary=false) => {
    if (!nodes.has(id)) nodes.set(id,{id,name,boundary});
    return id;
  };
  const edge = (from: string | null, to: string | null, site: Site) => {
    if (from && to && !edges.has(from)) edges.set(from,{to,site});
  };
  const display=(frame:ValueFrame,name:string)=>frame.caption?frame.caption+" ("+name+")":name;
  const valueId = (frame:ValueFrame,value: ModuleRecordValueSemantic) =>
    requiredRecord(value.declaredValueType ?? value.value.declaredValueType,value.value.typeIdentity) &&
    !value.value.inlineCollectionMember && staticSite(frame.owner,value.value.statementIndex)
      ? ensure(JSON.stringify(["value",frame.path,qualified(frame.owner,value.value.statementId,value.identity),value.value.typeIdentity]),display(frame,value.value.name))
      : null;
  const paramId=(frame:CallFrame,index:number,nominal:string)=>{
    const definition=frame.site.callee.definition,parameter=definition.parameters[index];
    return parameter&&parameter.parameterIndex===index&&requiredRecord(parameter.valueType,nominal)&&parameter.recordTypeIdentity===nominal
      ? ensure(JSON.stringify(["parameter",frame.path,frame.site.callee.key,index,nominal]),display(frame,parameter.name),true):null;
  };
  type RecordExport=Extract<ModuleDefinitionSemantic["exports"][number],{kind:"record"}>;
  const exportId=(frame:CallFrame,entry:RecordExport)=>{
    const slot=entry.sourceSlot;
    return requiredRecord(entry.valueType,entry.typeIdentity)?
      ensure(JSON.stringify(["export",frame.path,qualified(frame.owner,entry.exportedStatementId,entry.exportedIdentity),
        slot?[slot.blockStatementId,slot.entryIndex]:null,entry.name,entry.typeIdentity]),frame.caption+"."+entry.name,true):null;
  };
  const targetId=(frame:ValueFrame,target:ModuleRecordSourceTarget|null):string|null=>{
    if(!target)return null;
    switch(target.kind){
      case "recordValue":{
        const value=frame.values.get(target.statementId);
        return value&&value.value.statementIndex===target.statementIndex&&value.value.typeIdentity===target.typeIdentity&&
          identityKey(frame.owner,value.value.statementId,value.identity)===identityKey(frame.owner,target.statementId,target.identity)
          ?valueId(frame,value):null;
      }
      case "recordParameter":{
        if(!("site" in frame))return null;
        const call=frame as CallFrame,definition=call.site.callee.definition;
        return target.definitionStatementId===definition.statementId&&
          identityKey(frame.owner,target.definitionStatementId,target.definitionIdentity)===call.site.callee.key
          ?paramId(call,target.parameterIndex,target.typeIdentity):null;
      }
      case "deferredModuleRecordExport":{
        const child=frame.children.get(identityKey(frame.owner,target.instanceStatementId,target.instanceIdentity));
        if(!child||child.site.instance.statementIndex!==target.instanceStatementIndex)return null;
        const entries=child.site.callee.definition.exports.filter((entry):entry is RecordExport=>
          entry.kind==="record"&&entry.name===target.exportName&&entry.exportedStatementIndex===target.exportedStatementIndex&&
          entry.typeIdentity===target.typeIdentity&&
          identityKey(child.owner,entry.ownerModuleDefinitionStatementId,entry.ownerModuleDefinitionIdentity)===child.site.callee.key&&
          identityKey(child.owner,entry.exportedStatementId,entry.exportedIdentity)===identityKey(child.owner,target.exportedStatementId,target.exportedIdentity));
        return entries.length===1?exportId(child,entries[0]!):null;
      }
      default:return null;
    }
  };
  for(const frame of [...rootFrames,...frames]){
    for(const value of frame.values.values()){
      const nominal=value.value.typeIdentity;if(!nominal)continue;
      const expression=value.valueExpression,authored=value.value.reference;
      const site={owner:frame.owner,index:value.value.statementIndex};
      if(expression?.kind==="reference"){
        edge(valueId(frame,value),targetId(frame,referenceTarget(expression.reference,nominal)),{...site,span:expression.reference.span});
      }else if(authored&&!expression&&!authored.optionalMatchBinder&&!authored.deferredLoopMember){
        // The preliminary lexical pass intentionally defers a Module export.
        // Only the completed nominal Module target supplies the actual edge.
        const target=value.target;
        if(authored.deferredAuthoredModuleExport&&target?.kind==="deferredModuleRecordExport"&&target.typeIdentity===nominal&&
          target.referenceSpan.start===authored.span.start&&target.memberSpan.end===authored.span.end){
          edge(valueId(frame,value),targetId(frame,target),{...site,span:authored.span});
        }else if(authored.targetTypeIdentity===nominal&&requiredRecord(authored.valueType,nominal)){
          // Keep each authored alias rather than taking a flattened backing.
          const next=authored.targetValueStatementId?frame.values.get(authored.targetValueStatementId):null;
          const to=authored.targetValueStatementId
            ?next?.value.typeIdentity===nominal?valueId(frame,next):null
            :target?.typeIdentity===nominal?targetId(frame,target):null;
          edge(valueId(frame,value),to,{...site,span:authored.span});
        }
      }
    }
    if(!("site" in frame))continue;
    const call=frame as CallFrame,{instance,caller,callee}=call.site;
    for(const entry of callee.definition.exports){
      if(entry.kind!=="record"||!entry.typeIdentity)continue;
      const value=frame.values.get(entry.exportedStatementId),slot=entry.sourceSlot;
      const site=slot?{owner:frame.owner,index:slot.blockStatementIndex,span:slot.targetSpan}
        :value?.value.reference?{owner:frame.owner,index:value.value.statementIndex,span:value.value.reference.span}:null;
      if(site)edge(exportId(call,entry),value?valueId(frame,value):targetId(frame,entry.backingTarget),site);
    }
    for(const binding of instance.parameterBindings){
      if(binding.state!=="supplied"||binding.value?.kind!=="record"||!binding.argumentSpan)continue;
      const nominal=binding.value.reference.typeIdentity;
      if(!nominal||!requiredRecord(binding.parameterValueType,nominal))continue;
      edge(paramId(call,binding.parameterIndex,nominal),targetId(call.parent,referenceTarget(binding.value.reference,nominal)),
        {owner:caller,index:instance.statementIndex,span:binding.value.reference.span});
    }
  }

  // Keep SCC identity until Source presentation. Shared provider tokens can
  // participate in separate actual calls; report every related caller, but
  // never merge the underlying value/parameter/export graph nodes.
  type Aggregate={owner:Owner;physicalSpan:NonNullable<DslDiagnostic["physicalSpan"]>;line:number;column:number;names:string[];related:Set<string>};
  const aggregates=new Map<string,Aggregate>();
  for(const component of findDirectedDependencyComponents([...nodes.keys()],id=>edges.has(id)?[edges.get(id)!.to]:[])){
    if(!component.isCycle||!component.ids.some(id=>nodes.get(id)?.boundary))continue;
    const cycle:string[]=[];let member=component.ids[0]!;
    do{cycle.push(member);member=edges.get(member)!.to;}while(member!==component.ids[0]);
    const names=cycle.map(id=>nodes.get(id)!.name).join(" -> ");
    const participants=new Set<string>();
    for(const id of cycle){
      const {owner,index,span}=edges.get(id)!.site,statement=owner.statements[index];
      const physicalSpan=statement&&exactPhysicalSpan(owner.spans,statement,span);
      if(!statement||!physicalSpan)continue;
      const key=JSON.stringify([ownerKey(owner),physicalSpan]);
      if(!aggregates.has(key))aggregates.set(key,{owner,physicalSpan,line:statement.line,column:span.start+1,names:[],related:new Set()});
      participants.add(key);
    }
    for(const key of participants){
      const aggregate=aggregates.get(key)!;aggregate.names.push(names);
      for(const related of participants)aggregate.related.add(related);
    }
  }
  return [...aggregates.entries()].map(([key,aggregate])=>{
    const names=aggregate.names.join(" ; ");
    const diagnostic:DslDiagnostic={severity:"error",line:aggregate.line,column:aggregate.column,code:"dependency-cycle",
      message:`依存関係 cycle: ${names}`,presentation:{key:"diagnostic.dependency-cycle",parameters:{names}},exactSpanOnly:true,
      physicalSpan:aggregate.physicalSpan};
    const participants=[...aggregate.related].map(related=>{
      const row=aggregates.get(related)!;
      return {owner:row.owner,diagnostic:related===key?diagnostic:{...diagnostic,line:row.line,column:row.column,physicalSpan:row.physicalSpan}};
    });
    return {owner:aggregate.owner,diagnostic,participants};
  });
};
