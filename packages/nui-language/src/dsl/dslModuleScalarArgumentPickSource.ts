import type { DslModuleArgument, DslSpan } from "./dslTypes";
import type { DocumentQualifiedSemanticIdentity } from "../document/multiDocumentPrimitives";
import type { ModuleGeometryInterfaceType } from "./moduleGeometryInterfaces";
import type { ModuleGeometrySourceTarget, ResolvedModuleParameter, ResolvedModuleParameterBinding } from "./moduleSemanticTypes";
import type { CompiledDslDocument } from "./dslDocument";
import type { DslReferencePickTarget } from "./dslReferencePickQuery";
import { moduleCallSourceAuthority } from "./moduleCallSourceAuthority";
import { sourceOwnerForRuntimeElementId } from "./sourceOwnership";
import { exactAuthoredValuePhysicalSpan, exactAuthoredValueSpan, exactPhysicalSpan } from "./dslDiagnosticSpan";
import { staticModuleOccurrencesFor } from "./referencePickExampleOccurrenceScope";
import { isModuleShorthandArgument } from "./dslModuleParser";
import { dslValueTypesEqual, scalarTypeOfDslValueType } from "./dslValueTypes";
import { moduleParameterScalarBindingIdFor } from "../scalars/moduleScalarRuntime";

type ScalarModuleArgumentSlot={
  binding:ResolvedModuleParameterBinding;
  parameter:ResolvedModuleParameter;
  argument:DslModuleArgument;
  leafSpan:DslSpan;
  definitionId:DocumentQualifiedSemanticIdentity;
  measurement?:{
    callSpan:DslSpan;builtin:string;ordinal:number;geometryType:ModuleGeometryInterfaceType;
    endpointKey?:"start"|"end";sourceTarget:ModuleGeometrySourceTarget;
  };
};

/** Numeric references in Module arguments use an exact supplied formal slot,
 * and the compiler's argument AST owns the particular editable operand. */
export const moduleScalarArgumentPickTarget=(compiled:CompiledDslDocument,target:DslReferencePickTarget)=>{
  const context=compiled.moduleRuntimeContext,anchor=target.sourceAnchor;
  if(!compiled.document||compiled.unassignedReferenceDraft||!context||target.range.from===target.range.to||
    compiled.statementMap?.statementIdByStatementIndex?.get(anchor.statementIndex)!==anchor.statementId||
    compiled.spans.sourceMap.sourceRevision!==anchor.sourceRevision)return false;
  const parsed=context.graph.nodes.get(context.rootDocumentId)?.artifact.parsed;
  const authority=parsed&&moduleCallSourceAuthority(parsed,context,anchor.statementIndex);
  return !!authority?.instance.parameterBindings.some(binding=>{
    const argument=binding.argumentIndex===null?undefined:authority.statement.arguments[binding.argumentIndex];
    const cell=argument&&exactAuthoredValuePhysicalSpan(compiled.spans,authority.statement,argument.valueSpan,argument.value,argument.valuePhysicalSpan??null);
    return binding.state==="supplied"&&binding.value?.kind==="scalar"&&
      !!cell?.segments.some(range=>target.range.from>=range.from&&target.range.to<=range.to);
  });
};

export const completedModuleScalarArgumentPickSource=(compiled:CompiledDslDocument,target:DslReferencePickTarget)=>{
  const anchor=target.sourceAnchor,context=compiled.moduleRuntimeContext;
  const numeric=target.role==="numericPropertyBase";
  if(!compiled.document||compiled.unassignedReferenceDraft||!context||
    (!numeric&&target.role!=="geometry"&&target.role!=="endpoint")||
    target.multiplicity!=="single"||(numeric&&!target.numericProperty)||target.range.from===target.range.to||
    compiled.statementMap?.statementIdByStatementIndex?.get(anchor.statementIndex)!==anchor.statementId||
    compiled.spans.sourceMap.sourceRevision!==anchor.sourceRevision)return null;
  const parsed=context.graph.nodes.get(context.rootDocumentId)?.artifact.parsed;
  const authority=parsed&&moduleCallSourceAuthority(parsed,context,anchor.statementIndex);
  if(!authority)return null;
  const {statement,instance,definition,definitionId}=authority;
  const candidates=instance.parameterBindings.flatMap<ScalarModuleArgumentSlot>(binding=>{
    if(binding.state!=="supplied"||binding.usesDefault||binding.value?.kind!=="scalar"||binding.argumentIndex===null||
      !binding.argumentSpan||!binding.parameterValueType||scalarTypeOfDslValueType(binding.parameterValueType)?.kind!=="number")return [];
    const parameter=definition.parameters[binding.parameterIndex],argument=statement.arguments[binding.argumentIndex];
    const physical=argument&&exactAuthoredValuePhysicalSpan(compiled.spans,statement,argument.valueSpan,argument.value,argument.valuePhysicalSpan??null);
    const label=argument?.label&&argument.labelSpan&&exactAuthoredValueSpan(compiled.spans,statement,argument.labelSpan,argument.label,argument.labelPhysicalSpan??null);
    if(!parameter||!parameter.valueType||scalarTypeOfDslValueType(parameter.valueType)?.kind!=="number"||
      !dslValueTypesEqual(binding.parameterValueType,parameter.valueType)||!argument||!argument.label||isModuleShorthandArgument(argument)||
      statement.arguments.filter(row=>row.label===argument.label).length!==1||
      binding.parameterName!==parameter.name||binding.argumentLabel!==argument.label||
      binding.argumentSpan.start!==argument.valueSpan.start||binding.argumentSpan.end!==argument.valueSpan.end||
      !physical?.segments.length||!label||label.range.to>physical.segments[0]!.from||
      !physical.segments.some(range=>target.range.from>=range.from&&target.range.to<=range.to))return [];
    // Enumerate the exact source AST node; a resolved property token may
    // initially be the authored referenceAccess representation.
    // A measurement operand has no typed argument span at runtime. The
    // authored typed geometry-argument semantic supplies its canonical
    // builtin ordinal; pair that with the exact containing call AST span.
    const measurementArgs=numeric?[]:binding.value.expression.geometryBuiltinArguments.filter(operand=>{
      const range=exactPhysicalSpan(compiled.spans,statement,operand.span);
      return range?.segments.length===1&&range.segments[0]?.from===target.range.from&&range.segments[0]?.to===target.range.to&&
        (target.role==="endpoint"?!!operand.endpointKey:!operand.endpointKey)&&
        operand.expectedGeometryType===(target.role==="endpoint"?"path":target.expectedGeometryInterface)&&!!operand.reference.target&&
        (operand.reference.resolution==="resolved"||operand.reference.resolution==="deferred");
    });
    const measurement=measurementArgs.length===1?measurementArgs[0]:undefined;
    if(!numeric&&!measurement)return [];
    const calls:{start:number;end:number}[]=[];
    const leafSpans:{start:number;end:number}[]=[];
    const visit=(node:unknown)=>{
      if(!node||typeof node!=="object")return;
      const record=node as Record<string,unknown>,span=record.span as {start:number;end:number}|undefined;
      if(measurement&&span&&record.kind==="call"&&record.name===measurement.builtinName&&Array.isArray(record.args)&&
        record.args.some((arg:{expression?:{span?:{start:number;end:number}}})=>arg.expression?.span?.start===measurement.span.start&&arg.expression.span.end===measurement.span.end))calls.push(span);
      if(numeric&&span&&["numberLiteral","reference","geometryProperty","referenceAccess","collectionIndex"].includes(String(record.kind))){
        const range=exactPhysicalSpan(compiled.spans,statement,span);
        if(range?.segments.length===1&&range.segments[0]?.from===target.range.from&&range.segments[0]?.to===target.range.to)leafSpans.push(span);
      }
      for(const value of Object.values(record)){
        if(Array.isArray(value))value.forEach(visit);
        else if(value&&typeof value==="object")visit(value);
      }
    };
    visit(binding.value.expression.ast);
    if(numeric){
      if(leafSpans.length!==1)return [];
      return [{binding,parameter,argument,leafSpan:leafSpans[0]!,definitionId,measurement:undefined}];
    }
    if(!measurement||calls.length!==1)return [];
    return [{binding,parameter,argument,leafSpan:measurement.span,definitionId,measurement:{
      callSpan:calls[0]!,builtin:measurement.builtinName,ordinal:measurement.argumentIndex,
      geometryType:measurement.expectedGeometryType,endpointKey:measurement.endpointKey,sourceTarget:measurement.reference.target!
    }}];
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
  // The completed-Pick receipt proves concrete drawable/value ownership,
  // not arbitrary selected collection expressions.
  const measurementTargets=new Map<string,Extract<NonNullable<ReturnType<NonNullable<CompiledDslDocument["moduleGeometryRuntime"]>["resolveBuiltinTarget"]>>,{kind:"drawable"|"geometryValue"}>>();
  if(slot.measurement){
    const runtime=compiled.moduleGeometryRuntime;if(!runtime)return null;
    for(const {path,bindingId} of bindings){
      const lowered=runtime.resolveBuiltinTarget(slot.measurement.sourceTarget,path.slice(0,-1),slot.measurement.geometryType);
      if(!lowered||(lowered.kind!=="drawable"&&lowered.kind!=="geometryValue"))return null;
      measurementTargets.set(bindingId,lowered);
    }
  }


  return {...slot,bindings,siblingBindings,measurementTargets,instanceId:instance.statementId};
};
