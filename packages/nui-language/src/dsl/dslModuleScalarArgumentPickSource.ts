import type { CompiledDslDocument } from "./dslDocument";
import type { DslReferencePickTarget } from "./dslReferencePickQuery";
import { moduleCallSourceAuthority } from "./moduleUnassignedReference";
import { sourceOwnerForRuntimeElementId } from "./sourceOwnership";
import { exactPhysicalSpan } from "./dslDiagnosticSpan";
import { staticModuleOccurrencesFor } from "./referencePickExampleOccurrenceScope";
import { isModuleShorthandArgument } from "./dslModuleParser";
import { dslValueTypesEqual, scalarTypeOfDslValueType } from "./dslValueTypes";
import { moduleParameterScalarBindingIdFor } from "../scalars/moduleScalarRuntime";

/** Numeric references in Module arguments use an exact supplied formal slot,
 * and the compiler's argument AST owns the particular editable operand. */
export const completedModuleScalarArgumentPickSource=(compiled:CompiledDslDocument,target:DslReferencePickTarget)=>{
  const anchor=target.sourceAnchor,context=compiled.moduleRuntimeContext;
  if(!compiled.document||compiled.unassignedReferenceDraft||!context||target.role!=="numericPropertyBase"||
    target.multiplicity!=="single"||!target.numericProperty||target.range.from===target.range.to||
    compiled.statementMap?.statementIdByStatementIndex?.get(anchor.statementIndex)!==anchor.statementId||
    compiled.spans.sourceMap.sourceRevision!==anchor.sourceRevision)return null;
  const parsed=context.graph.nodes.get(context.rootDocumentId)?.artifact.parsed;
  const authority=parsed&&moduleCallSourceAuthority(parsed,context,anchor.statementIndex);
  if(!authority)return null;
  const {statement,instance,definition,definitionId}=authority;
  const candidates=instance.parameterBindings.flatMap(binding=>{
    if(binding.state!=="supplied"||binding.usesDefault||binding.value?.kind!=="scalar"||binding.argumentIndex===null||
      !binding.argumentSpan||!binding.parameterValueType||scalarTypeOfDslValueType(binding.parameterValueType)?.kind!=="number")return [];
    const parameter=definition.parameters[binding.parameterIndex],argument=statement.arguments[binding.argumentIndex];
    const physical=argument?.valuePhysicalSpan?.segments[0],label=argument?.labelPhysicalSpan?.segments[0];
    if(!parameter||!parameter.valueType||scalarTypeOfDslValueType(parameter.valueType)?.kind!=="number"||
      !dslValueTypesEqual(binding.parameterValueType,parameter.valueType)||!argument||!argument.label||isModuleShorthandArgument(argument)||
      statement.arguments.filter(row=>row.label===argument.label).length!==1||
      binding.parameterName!==parameter.name||binding.argumentLabel!==argument.label||
      binding.argumentSpan.start!==argument.valueSpan.start||binding.argumentSpan.end!==argument.valueSpan.end||
      !physical||!label||argument.labelPhysicalSpan?.segments.length!==1||argument.labelPhysicalSpan.sourceRevision!==anchor.sourceRevision||
      argument.valuePhysicalSpan?.segments.length!==1||argument.valuePhysicalSpan.sourceRevision!==anchor.sourceRevision||label.to>physical.from||
      authority.source.normalizedSource.slice(label.from,label.to)!==argument.label||authority.source.normalizedSource.slice(physical.from,physical.to)!==argument.value||
      target.range.from<physical.from||target.range.to>physical.to)return [];
    // Enumerate the exact source AST node; a resolved property token may
    // initially be the authored referenceAccess representation.
    const leafSpans:{start:number;end:number}[]=[];
    const visit=(node:unknown)=>{
      if(!node||typeof node!=="object")return;
      const record=node as Record<string,unknown>,span=record.span as {start:number;end:number}|undefined;
      if(span&&["numberLiteral","reference","geometryProperty","referenceAccess","collectionIndex"].includes(String(record.kind))){
        const range=exactPhysicalSpan(compiled.spans,statement,span);
        if(range?.segments.length===1&&range.segments[0]?.from===target.range.from&&range.segments[0]?.to===target.range.to)leafSpans.push(span);
      }
      for(const value of Object.values(record)){
        if(Array.isArray(value))value.forEach(visit);
        else if(value&&typeof value==="object")visit(value);
      }
    };
    visit(binding.value.expression.ast);
    if(leafSpans.length!==1)return [];
    return [{binding,parameter,argument,leafSpan:leafSpans[0]!,definitionId}];
  });
  if(candidates.length!==1)return null;
  const slot=candidates[0]!;
  const parents=instance.callerModuleDefinitionIdentity?staticModuleOccurrencesFor(context,instance.callerModuleDefinitionIdentity).map(row=>row.runtimeInstancePath):[[]];
  const calls=parents.map(path=>context.runtimePathForInstance(path,instance));
  if(!calls.length||new Set(calls.map(path=>JSON.stringify(path))).size!==calls.length)return null;
  if(!compiled.statementMap||!compiled.moduleMaterialization)return null;
  const expected=new Set(calls.map(path=>JSON.stringify(path)));
  for(const snapshot of compiled.moduleMaterialization.instanceBaseGeometrySnapshots){
    const owner=sourceOwnerForRuntimeElementId({...compiled,statementMap:compiled.statementMap},snapshot.instanceId);
    if(owner?.sourceStatementId!==instance.statementId||owner.sourceDocumentId!==context.rootDocumentId)continue;
    if(owner.kind!=="moduleInstance"||owner.origin?.moduleDefinitionIdentity?.documentId!==definitionId.documentId||
      owner.origin.moduleDefinitionIdentity.localIdentity!==definitionId.localIdentity||
      !expected.delete(JSON.stringify(snapshot.instancePath)))return null;
  }
  if(expected.size)return null;

  const bindings=calls.map(path=>({path,bindingId:moduleParameterScalarBindingIdFor(path,definitionId.localIdentity,String(slot.binding.parameterIndex))}));
  const siblingBindings=calls.flatMap(path=>definition.parameters.filter(parameter=>parameter.parameterIndex!==slot.binding.parameterIndex&&
    scalarTypeOfDslValueType(parameter.valueType)!==null).map(parameter=>moduleParameterScalarBindingIdFor(path,definitionId.localIdentity,String(parameter.parameterIndex))));

  return {...slot,bindings,siblingBindings,instanceId:instance.statementId};
};
