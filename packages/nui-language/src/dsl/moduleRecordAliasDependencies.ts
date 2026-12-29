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
export type ModuleRecordAliasCycle = { owner: Owner; diagnostic: DslDiagnostic; participants: readonly { owner: Owner; diagnostic: DslDiagnostic }[] };

const requiredRecord = (type: DslValueType | null | undefined, nominal: string | null | undefined) =>
  Boolean(nominal && type?.kind === "record" && type.identity === nominal);

// A static direct call, never a statement-for or conditional template. The
// nested call's concrete ancestor path is a separate semantic phase.
const staticSite = (owner: Owner, index: number) => {
  let cursor = owner.statements[index]?.enclosing;
  while (cursor) {
    const parent = owner.statements[cursor.statementIndex];
    if (!parent || parent.kind === "element" && (parent.type === "forGroup" || parent.type === "conditionalGroup")) return false;
    cursor = parent.enclosing;
  }
  return Boolean(owner.statements[index]);
};

// This graph only joins already resolved semantic facts. No name lookup,
// runtime occurrence allocation, scalar field expansion or branch selection.
export const directModuleRecordAliasCycles = (owners: readonly Owner[]): readonly ModuleRecordAliasCycle[] => {
  if (!owners.some(owner => owner.analysis.instances.some(instance =>
    !instance.callerModuleDefinitionStatementId && instance.parameterBindings.some(binding =>
      binding.state==="supplied" && binding.value?.kind === "record" && requiredRecord(binding.parameterValueType,binding.value.reference.typeIdentity))))) return [];
  const ownerKey = (owner: Owner) => owner.analysis.documentId ?? null;
  const qualified = (owner: Owner, id: string, identity?: DocumentQualifiedSemanticIdentity<string>) =>
    [identity?.documentId ?? ownerKey(owner), identity?.localIdentity ?? id] as const;
  const definitionMap = new Map<string, {owner: Owner; definition: ModuleDefinitionSemantic}>();
  for (const owner of owners) for (const definition of owner.analysis.definitions)
    definitionMap.set(JSON.stringify(qualified(owner,definition.statementId,definition.identity)),{owner,definition});

  const nodes = new Map<string, Node>();
  const edges = new Map<string, Edge>();
  const ensure = (id: string,name: string,boundary=false) => {
    if (!nodes.has(id)) nodes.set(id,{id,name,boundary});
    return id;
  };
  const edge = (from: string | null, to: string | null, site: Site) => {
    if (from && to && !edges.has(from)) edges.set(from,{to,site});
  };
  const valueId = (owner: Owner, value: ModuleRecordValueSemantic, path: readonly unknown[]) =>
    requiredRecord(value.declaredValueType ?? value.value.declaredValueType,value.value.typeIdentity) &&
    !value.value.inlineCollectionMember && staticSite(owner,value.value.statementIndex)
      ? ensure(JSON.stringify(["value",path,qualified(owner,value.value.statementId,value.identity),value.value.typeIdentity]),value.value.name)
      : null;
  for (const caller of owners) {
    const rootValues = caller.analysis.rootRecordValuesByStatementId;
    const calls = new Map<string,{instance:ModuleInstanceSemantic; owner:Owner; definition:ModuleDefinitionSemantic; path:readonly unknown[]}>();
    for (const instance of caller.analysis.instances) {
      if (instance.callerModuleDefinitionStatementId || instance.calleeResolution !== "resolved" || !instance.callee ||
          !staticSite(caller,instance.statementIndex) || !instance.parameterBindings.some(binding=>
            binding.state==="supplied" && binding.value?.kind==="record" && requiredRecord(binding.parameterValueType,binding.value.reference.typeIdentity))) continue;
      const callee = definitionMap.get(JSON.stringify(qualified(caller,instance.callee.definitionStatementId,instance.callee.definitionIdentity)));
      if (!callee) continue;
      calls.set(instance.statementId,{instance,...callee,path:[qualified(caller,instance.statementId,instance.identity)]});
    }
    type Call = NonNullable<ReturnType<typeof calls.get>>;
    const paramId = (call: Call,index: number,nominal: string) => {
      const parameter = call.definition.parameters[index];
      return parameter && parameter.parameterIndex === index &&
        requiredRecord(parameter.valueType,nominal) && parameter.recordTypeIdentity === nominal
        ? ensure(JSON.stringify(["parameter",call.path,qualified(call.owner,call.definition.statementId,call.definition.identity),index,nominal]),parameter.name,true)
        : null;
    };
    const exportId = (call: Call,entry: Extract<ModuleDefinitionSemantic["exports"][number],{kind:"record"}>) =>
      requiredRecord(entry.valueType,entry.typeIdentity) ?
        ensure(JSON.stringify(["export",call.path,qualified(call.owner,entry.exportedStatementId,entry.exportedIdentity),entry.name,entry.typeIdentity]),entry.name,true):null;
    const referenceTarget = (ref: ModuleRecordReferenceSemantic | null | undefined, nominal: string | null | undefined) =>
      ref?.resolution === "resolved" && !ref.constructor && !ref.fieldProjection &&
      ref.typeIdentity === nominal && requiredRecord(ref.valueType,nominal) && ref.target?.typeIdentity === nominal ? ref.target : null;
    const rootTarget = (target: ModuleRecordSourceTarget | null): string | null => {
      if (!target) return null;
      if (target.kind === "recordValue") {
        const value = rootValues.get(target.statementId);
        return value && value.value.statementIndex === target.statementIndex && value.value.typeIdentity === target.typeIdentity &&
          JSON.stringify(qualified(caller,value.value.statementId,value.identity))===JSON.stringify(qualified(caller,target.statementId,target.identity))
          ? valueId(caller,value,[]) : null;
      }
      if (target.kind !== "deferredModuleRecordExport") return null;
      const call = calls.get(target.instanceStatementId);
      if (!call || call.instance.statementIndex !== target.instanceStatementIndex ||
        JSON.stringify(qualified(caller,call.instance.statementId,call.instance.identity))!==JSON.stringify(qualified(caller,target.instanceStatementId,target.instanceIdentity))) return null;
      const entries = call.definition.exports.filter((entry): entry is Extract<typeof entry,{kind:"record"}> =>
        entry.kind==="record" && entry.name===target.exportName && entry.exportedStatementIndex===target.exportedStatementIndex &&
        entry.typeIdentity===target.typeIdentity &&
        JSON.stringify(qualified(call.owner,entry.exportedStatementId,entry.exportedIdentity))===JSON.stringify(qualified(call.owner,target.exportedStatementId,target.exportedIdentity)));
      return entries.length===1 ? exportId(call,entries[0]!) : null;
    };
    for (const value of rootValues.values()) {
      const expression = value.valueExpression;
      if (expression?.kind !== "reference") continue;
      edge(valueId(caller,value,[]),rootTarget(referenceTarget(expression.reference,value.value.typeIdentity)),
        {owner:caller,index:value.value.statementIndex,span:expression.reference.span});
    }
    for (const call of calls.values()) {
      const {instance,owner,definition,path}=call;
      const values = new Map(definition.recordValues.map(value=>[value.value.statementId,value]));
      const localTarget = (target:ModuleRecordSourceTarget | null,nominal:string):string|null => {
        if (target?.kind==="recordParameter" && target.definitionStatementId===definition.statementId && target.typeIdentity===nominal &&
          JSON.stringify(qualified(owner,definition.statementId,definition.identity))===JSON.stringify(qualified(owner,target.definitionStatementId,target.definitionIdentity)))
          return paramId(call,target.parameterIndex,nominal);
        if (target?.kind==="recordValue" && target.typeIdentity===nominal) {
          const value=values.get(target.statementId);
          if(value?.value.typeIdentity===nominal && value.value.statementIndex===target.statementIndex &&
            JSON.stringify(qualified(owner,value.value.statementId,value.identity))===JSON.stringify(qualified(owner,target.statementId,target.identity)))
            return valueId(owner,value,path);
        }
        return null;
      };
      for (const value of values.values()) {
        const nominal=value.value.typeIdentity;
        if(!nominal)continue;
        const expression=value.valueExpression;
        const authored=value.value.reference;
        // The canonical Module-local alias may be flattened to its parameter
        // backing. Keep each authored lexical alias edge when available.
        if (authored && !expression && !authored.optionalMatchBinder && !authored.deferredLoopMember &&
            authored.targetTypeIdentity===nominal && requiredRecord(authored.valueType,nominal)) {
          const next=authored.targetValueStatementId ? values.get(authored.targetValueStatementId):null;
          const target=authored.targetValueStatementId
            ? next?.value.typeIdentity===nominal?valueId(owner,next,path):null
            : localTarget(value.target,nominal);
          edge(valueId(owner,value,path),target,{owner,index:value.value.statementIndex,span:authored.span});
        } else if (expression?.kind==="reference") {
          edge(valueId(owner,value,path),localTarget(referenceTarget(expression.reference,nominal),nominal),
            {owner,index:value.value.statementIndex,span:expression.reference.span});
        }
      }
      for (const entry of definition.exports) {
        if(entry.kind!=="record" || !entry.typeIdentity)continue;
        const value=values.get(entry.exportedStatementId);
        const slot=entry.sourceSlot;
        const site=slot ? {owner,index:slot.blockStatementIndex,span:slot.targetSpan}
          : value?.value.reference ? {owner,index:value.value.statementIndex,span:value.value.reference.span}:null;
        if(site)edge(exportId(call,entry),value ? valueId(owner,value,path):localTarget(entry.backingTarget,entry.typeIdentity),site);
      }
      for (const binding of instance.parameterBindings) {
        if(binding.state!=="supplied" || binding.value?.kind!=="record" || !binding.argumentSpan)continue;
        const nominal=binding.value.reference.typeIdentity;
        if(!nominal || !requiredRecord(binding.parameterValueType,nominal))continue;
        edge(paramId(call,binding.parameterIndex,nominal),rootTarget(referenceTarget(binding.value.reference,nominal)),
          {owner:caller,index:instance.statementIndex,span:binding.value.reference.span});
      }
    }
  }

  const result:ModuleRecordAliasCycle[]=[];
  for(const component of findDirectedDependencyComponents([...nodes.keys()],id=>edges.has(id)?[edges.get(id)!.to]:[])){
    if(!component.isCycle || !component.ids.some(id=>nodes.get(id)?.boundary))continue;
    const cycle:string[]=[];let member=component.ids[0]!;
    do{cycle.push(member);member=edges.get(member)!.to;}while(member!==component.ids[0]);
    const names=cycle.map(id=>nodes.get(id)!.name).join(" -> ");
    const participants=cycle.flatMap(id=>{
      const {owner,index,span}=edges.get(id)!.site;
      const statement=owner.statements[index];
      const physicalSpan=statement&&exactPhysicalSpan(owner.spans,statement,span);
      if(!statement||!physicalSpan)return [];
      const diagnostic:DslDiagnostic={severity:"error",line:statement.line,column:span.start+1,code:"dependency-cycle",
        message:`依存関係 cycle: ${names}`,presentation:{key:"diagnostic.dependency-cycle",parameters:{names}},exactSpanOnly:true,physicalSpan};
      return [{owner,diagnostic}];
    });
    for(const row of participants)if(!result.some(existing=>existing.owner===row.owner &&
      JSON.stringify(existing.diagnostic.physicalSpan)===JSON.stringify(row.diagnostic.physicalSpan)))result.push({...row,participants});
  }
  return result;
};
