import { runtimeGeometryStagePublication } from "../geometry/runtimeGeometryStagePublication";
import { sameConstructionPublication } from "../geometry/runtimeArithmeticPublication";
import { affectedRuntimeFromSeeds, retainedAffectedRuntimeMatches } from "./referencePickRuntimeRetention";
import { ownedRuntimeValueSeeds, authoredImmutableValueKeys, generatedOccurrenceTemplateIndex, runtimeBindingPublicationPlan, checkedScalarPublication } from "../geometry/runtimePublicationOwners";
import {
  staticModuleOccurrencesFor,bindingIdForStableStatementId, moduleScalarBindingIdFor,
  wholeMeasurementCheckedSourceAtTarget,parameterMeasurementCheckedSourceAtTarget,
  moduleScalarDeclarationVersionIdFor, wholeMeasurementCheckedSourceFor, wholeMeasurementSourceOwnerFor, measurementCheckedSourceFor,measurementSourceOwnersFor,propertyBindingOccurrenceKey, sourceOwnerForRuntimeElementId,
  type CompiledDslDocument, type DslReferencePickTarget,
  type ScalarExpressionResolvedGeometryTarget, type WholeMeasurementSourceOwner, type ScalarEvaluation,type TypedScalarExpression,
  effectiveElementActivityById, activityAllowsDrawing, activityAllowsEvaluation, canonicalTransformationStageIdentity,
  isPointElement, isLineLikeElement, geometryValueOccurrenceKey, generatedMemberCensus, transformationStageKey,
  getParameterDefinitions,getParameterValue,setParameterValue
} from "@nuinuicad/nui-language";
import type { EvaluationResult, ComputedGeometry, ComputedGeometryValue } from "../types/geometry";
import type { PreparedRustEvaluation } from "../geometry/rustEvaluationRunner";
import { pathDistance } from "../geometry/extractPathInterval";
import { referencePickCandidates, referencePickLocalValueStageAt, referencePickSourceIdentityAtTarget, type ReferencePickCandidate } from "../model/referencePickCandidates";
import { referencePickReferenceKey, referencePickAuthoredText } from "./referencePickProtocol";
import { resolveDocumentGeometryTarget,resolveDocumentGeometryProperty } from "../geometry/scalarProgramEvaluation";
import { evaluateTypedExpression } from "../scalars/expressionEvaluator";
import { materializePropertyBoundElement } from "../geometry/propertyBindingRuntime";
import { materializeNumericBindingElement } from "../geometry/numericBindingRuntime";
import { evaluateNumericValue } from "../geometry/numericExpressionsRuntime";
import { evaluatePointElement } from "../geometry/pointEvaluators";
import { evaluateLineElement } from "../geometry/lineEvaluators";
import { isPointAnchorInput,pointAnchorForGeometryInputTarget } from "../model/pointAnchorsRuntime";

type DrawableTarget = Extract<ScalarExpressionResolvedGeometryTarget, { kind?: "drawable" }>;
type OperandReceipt = {
  ordinal: number;
  documentId: string;
  sourceStatementId: string;
  runtimeTarget: DrawableTarget;
  expectedInterface: "point" | "line" | "path";
  endpointKey?:"start"|"end";
};
type MeasurementTupleOccurrence = {
  sourceInstancePath: readonly string[];
  runtimeInstancePath: readonly string[];
  bindingId: string;
  declarationId: string;
  sourceOrder: number;
  operands: readonly OperandReceipt[];
};
export type MeasurementOccurrenceReceipt = MeasurementTupleOccurrence & { expectedValue: number };
type MeasurementTupleReceipt = {
  source: WholeMeasurementSourceOwner;
  documentId: string;
  definitionId?: string;
  occurrences: readonly MeasurementTupleOccurrence[];
};
export type MeasurementExecutionReceipt = Omit<MeasurementTupleReceipt, "occurrences"> & { occurrences: readonly MeasurementOccurrenceReceipt[] };

const record = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
const samePath = (a: readonly string[] | undefined, b: readonly string[] | undefined) =>
  a !== undefined && b !== undefined && a.length === b.length && a.every((part, index) => part === b[index]);
const isPath = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.every(part => typeof part === "string");

const checkedRuntimeTarget = (value: unknown): DrawableTarget | null => {
  const target = record(value);
  if (!target || (target.kind !== undefined && target.kind !== "drawable") ||
      typeof target.statementId !== "string" || !Number.isInteger(target.statementIndex) ||
      (target.geometryType !== "point" && target.geometryType !== "line" && target.geometryType !== "path") ||
      (target.pointKey !== undefined && typeof target.pointKey !== "string") || !isPath(target.stagePath)) return null;
  return { ...(target.kind === "drawable" ? { kind: "drawable" as const } : {}), statementId: target.statementId,
    statementIndex: target.statementIndex as number, geometryType: target.geometryType,
    ...(typeof target.pointKey === "string" ? { pointKey: target.pointKey } : {}), stagePath: target.stagePath };
};

const measurementOperandValueResolver = (prepared: PreparedRustEvaluation,evaluation: EvaluationResult) => {
  const runtime = {
    computedGeometry: evaluation.computedGeometry, baseTransformationGeometry: evaluation.preMutationGeometry,
    transformationStageGeometry: evaluation.transformationStageGeometry,
    elementsById: new Map(prepared.input.elements.map(element => [element.id, element])),
    activities: new Map()
  };
  return (operand: OperandReceipt,sourceOrder:number): ComputedGeometry | ComputedGeometryValue | null => {
    const target = operand.runtimeTarget;
    if (!evaluation.effectiveEnabledElementIds?.has(target.statementId)) return null;
    const value = resolveDocumentGeometryTarget(runtime,target,sourceOrder);
    if (!value || value.kind==="unavailable" ||
        (operand.expectedInterface==="point" ? value.kind!=="point" : operand.expectedInterface==="line" ? value.kind!=="line" : value.kind==="point"))return null;
    return value as ComputedGeometry | ComputedGeometryValue;
  };
};

const checkedValueFromResolved = (
  source: WholeMeasurementSourceOwner,
  operands: readonly OperandReceipt[],
  resolve: (operand:OperandReceipt)=>ComputedGeometry|ComputedGeometryValue|null
): number | null => {
  const ordered=[...operands].sort((a,b)=>a.ordinal-b.ordinal);
  if (ordered.length!==source.slots.length||ordered.some((operand,index)=>operand.ordinal!==index)) return null;
  const values=new Map<ScalarExpressionResolvedGeometryTarget, ComputedGeometry | ComputedGeometryValue>();
  const args=[];
  for(const operand of ordered){
    const value=resolve(operand);
    if(!value)return null;
    // The candidate receipt identifies the drawable and accessor separately;
    // the typed expression consumes the selected endpoint as a point.
    const target=operand.endpointKey?{...operand.runtimeTarget,geometryType:"path" as const}:
      operand.expectedInterface==="point"&&operand.runtimeTarget.pointKey!==undefined
        ? {...operand.runtimeTarget,geometryType:"point" as const}:operand.runtimeTarget;
    values.set(target,value);
    args.push(operand.endpointKey?{kind:"geometryEndpoint" as const,endpointKey:operand.endpointKey,target}:
      {kind:"geometryReference" as const,expectedGeometryType:operand.expectedInterface,target});
  }
  // The actual scalar evaluator is the authority for every registered plain
  // geometry builtin: no separate Pick arithmetic or syntax-specific formula.
  const span={start:0,end:0};
  const actual=evaluateTypedExpression({
    kind:"call",name:source.builtin,target:{kind:"builtin",name:source.builtin},span,nameSpan:span,type:{kind:"number"},
    args
  },{lookupBinding:()=>({status:"error",type:{kind:"number"},issueCode:"missing-measurement-binding"}),
    lookupGeometryTarget:target=>values.get(target)});
  return actual.status==="ok"&&actual.value.kind==="number"&&Number.isFinite(actual.value.value)?actual.value.value:null;
};

const checkedValue=(source:WholeMeasurementSourceOwner,operands:readonly OperandReceipt[],
  prepared:PreparedRustEvaluation,evaluation:EvaluationResult,sourceOrder:number)=>{
  const resolve=measurementOperandValueResolver(prepared,evaluation);
  return checkedValueFromResolved(source,operands,operand=>resolve(operand,sourceOrder));
};

type CheckedMeasurementSource=NonNullable<ReturnType<typeof measurementCheckedSourceFor>>;
type MeasurementOccurrenceIdentity={sourceInstancePath:readonly string[];runtimeInstancePath:readonly string[]};

/** Both scalar and parameter publications consume the same lowered operand
 * and source occurrence proof. */
const measurementOperandsForLoweredCall=(
  compiled:CompiledDslDocument,checked:CheckedMeasurementSource,occurrence:MeasurementOccurrenceIdentity,
  lowered:readonly unknown[],prepared:PreparedRustEvaluation
):OperandReceipt[]|null=>{
  const {source,documentId,definition,args}=checked;
  const origins=compiled.moduleMaterialization?.originByRuntimeElementId;
  const operands: OperandReceipt[] = [];
  for (const slot of source.slots) {
      const arg = args.get(slot.ordinal);
      const authored = arg?.reference.target;
      const endpoint=slot.target.role==="endpoint";
      const expectedInterface=endpoint?"path":slot.target.expectedGeometryInterface;
      const actual=record(lowered[slot.ordinal]);
      const runtimeTarget=checkedRuntimeTarget(actual?.target);
      const endpointKey=endpoint?arg?.endpointKey:undefined;
      if(authored?.kind!=="sourceGeometry"||(expectedInterface!=="path"&&expectedInterface!=="point"&&expectedInterface!=="line")||
        (endpoint?actual?.kind!=="geometryEndpoint"||!endpointKey||actual.endpointKey!==endpointKey:
          actual?.kind!=="geometryReference"||actual.expectedGeometryType!==expectedInterface)||
        !runtimeTarget||endpoint&&runtimeTarget.pointKey!==undefined||!samePath(authored.stagePath,runtimeTarget.stagePath)||
        authored.pointKey!==runtimeTarget.pointKey||!prepared.input.elements.some(element=>element.id===runtimeTarget.statementId))return null;
      if (definition) {
        const origin = origins?.get(runtimeTarget.statementId);
        if (origin?.kind !== "moduleBody" || origin.sourceIdentity?.documentId !== documentId ||
            origin.sourceIdentity.localIdentity !== authored.statementId || origin.sourceStatementIndex !== authored.statementIndex ||
            origin.moduleDefinitionIdentity?.documentId !== documentId || origin.moduleDefinitionIdentity.localIdentity !== definition.statementId ||
            !samePath(origin.instancePath, occurrence.sourceInstancePath) || !samePath(origin.runtimeInstancePath, occurrence.runtimeInstancePath)) return null;
      } else if (compiled.sourceElementsByStatementIndex.get(authored.statementIndex)?.id !== runtimeTarget.statementId ||
          origins?.has(runtimeTarget.statementId)) return null;
      operands.push({ ordinal: slot.ordinal, documentId, sourceStatementId: authored.statementId, runtimeTarget, expectedInterface, ...(endpointKey?{endpointKey}:{}) });
    }
  return operands;
};

/** Exact checked whole-scalar read receipt. The real Rust lowering, source
 * operand identity, selected stage/accessor, and every executing occurrence
 * must agree. It is not itself authorization to mutate Source. */
export const measurementExecutionReceiptFor = (
  compiled: CompiledDslDocument, statementIndex: number,
  prepared: PreparedRustEvaluation, evaluation: EvaluationResult
): MeasurementExecutionReceipt | null => {
  const checked = wholeMeasurementCheckedSourceFor(compiled, statementIndex);
  if (!checked || !prepared.rustEligible) return null;
  const { source, documentId, definition, calls } = checked;
  const ownerId = source.sourceAnchor.statementId;
  const occurrences: Omit<MeasurementOccurrenceReceipt, "operands" | "expectedValue" | "sourceOrder">[] = [];
  const origins = compiled.moduleMaterialization?.originByRuntimeElementId;
  if (definition) {
    if (!origins) return null;
    const materializedCalls = [...origins.values()].filter(origin => origin.kind === "moduleInstance" &&
      origin.moduleDefinitionIdentity?.documentId === documentId &&
      origin.moduleDefinitionIdentity.localIdentity === definition.statementId);
    if (!calls.length || materializedCalls.length !== calls.length) return null;
    for (const instance of calls) {
      const {runtimeInstancePath,sourceInstancePath}=instance;
      const actual = materializedCalls.filter(origin => origin.sourceIdentity?.documentId === instance.instanceDocumentId &&
        origin.sourceIdentity.localIdentity === instance.instanceId &&
        samePath(origin.instancePath, sourceInstancePath) && samePath(origin.runtimeInstancePath, runtimeInstancePath));
      if (actual.length !== 1) return null;
      occurrences.push({ sourceInstancePath, runtimeInstancePath,
        bindingId: moduleScalarBindingIdFor(runtimeInstancePath, definition.statementId, ownerId),
        declarationId: moduleScalarDeclarationVersionIdFor(runtimeInstancePath, definition.statementId, ownerId) });
    }
  } else {
    occurrences.push({ sourceInstancePath: [], runtimeInstancePath: [],
      bindingId: bindingIdForStableStatementId(ownerId), declarationId: ownerId });
  }
  const receipts: MeasurementOccurrenceReceipt[] = [];
  for (const occurrence of occurrences) {
    const version=runtimeBindingPublicationPlan(compiled,prepared,occurrence.bindingId);
    const initializer = record(version?.initializer);
    const builtin = record(initializer?.target);
    const lowered = initializer?.args;
    if (version?.declarationId !== occurrence.declarationId || typeof version.sourceOrder !== "number" ||
        version.declaredType.kind!=="number" || initializer?.kind !== "call" || builtin?.kind !== "builtin" || builtin.name !== source.builtin ||
        !Array.isArray(lowered) || lowered.length !== source.slots.length) return null;
    const operands=measurementOperandsForLoweredCall(compiled,checked,occurrence,lowered,prepared);
    if(!operands)return null;
    const expectedValue = checkedValue(source, operands, prepared, evaluation, version.sourceOrder);
    const actual = checkedScalarPublication(evaluation.computedScalarBindings?.get(occurrence.bindingId),version.declaredType);
    if (expectedValue === null || !actual || actual.value.kind !== "number" ||
        Math.abs(expectedValue - actual.value.value) > 1e-10) return null;
    receipts.push({ ...occurrence, operands, expectedValue, sourceOrder: version.sourceOrder });
  }
  return { source, documentId, ...(definition ? { definitionId: definition.statementId } : {}), occurrences: receipts };
};

/** A typed numeric parameter publication is a construction receipt, not
 * two native maps agreeing on a selected value. Reuse the canonical numeric
 * materializer and ordinary construction kernels against real retained
 * runtime inputs. The omitted receiver is never used as its own witness.
 * This direct adapter deliberately excludes transformed receivers and
 * dynamically remapped geometry-input sidecars. */
const numericParameterPublication=(compiled:CompiledDslDocument,parameterKey:string,elementId:string,sourceOrder:number,
  prepared:PreparedRustEvaluation,evaluation:EvaluationResult):number|null=>{
  const element=prepared.input.elements.find(item=>item.id===elementId);
  const capture=evaluation.preMutationGeometry?.get(elementId),final=evaluation.computedGeometry.get(elementId);
  if(!element||!capture||!final||capture.elementId!==elementId||final.elementId!==elementId||
     !evaluation.effectiveEnabledElementIds?.has(elementId)||!evaluation.evaluatedElementIds?.has(elementId)||
     compiled.document?.elements.find(item=>item.id===elementId)!==element||
     compiled.typedDependencyGraph?.transformationPlans.some(plan=>plan.ownerIds.includes(elementId))||
     JSON.stringify(capture)!==JSON.stringify(final))return null;
  if(!(element.type==="freePoint"&&capture.kind==="point"&&(parameterKey==="x"||parameterKey==="y")||
       element.type==="bezierCurve"&&capture.kind==="bezierCurve"&&
       (parameterKey==="startHandleAngleDeg"||parameterKey==="endHandleAngleDeg")))return null;
  const authoredIndex=compiled.statementMap?.byElementId.get(elementId)?.statementIndex;
  const canonicalLocal=authoredIndex!==undefined&&compiled.statementMap?.elementIdByStatementIndex.get(authoredIndex)===elementId
    ? [...compiled.numericBindings?.entries()??[]].filter(([key,binding])=>
      key===propertyBindingOccurrenceKey(authoredIndex,binding.parameterKey)).map(([,binding])=>binding):[];
  const canonical=[...canonicalLocal,...(compiled.materializedNumericBindings??[]).filter(row=>row.elementId===elementId).map(row=>row.binding)];
  const entries=prepared.input.scalarExpressionPayload?.numericBindings.filter(row=>row.elementId===elementId)??[];
  if(canonical.length!==entries.length||new Set(entries.map(row=>row.parameterKey)).size!==entries.length||
     entries.some(entry=>{
       const matches=canonical.filter(binding=>binding.parameterKey===entry.parameterKey);
       return matches.length!==1||matches[0]!.expression!==entry.expression||!entry.typedExpression||
         matches[0]!.typedExpression!==entry.typedExpression;
     }))return null;
  const elementsById=new Map(prepared.input.elements.map(item=>[item.id,item]));
  const retainedGeometry=new Map(evaluation.computedGeometry);retainedGeometry.delete(elementId);
  const runtime={computedGeometry:retainedGeometry,baseTransformationGeometry:evaluation.preMutationGeometry,
    transformationStageGeometry:evaluation.transformationStageGeometry,computedGeometryValues:evaluation.computedGeometryValues,
    elementsById,activities:new Map()};
  const resolveBinding=(id:string):ScalarEvaluation=>{
    const plan=runtimeBindingPublicationPlan(compiled,prepared,id);
    return (plan?.linear&&checkedScalarPublication(evaluation.computedScalarBindings?.get(id),plan.declaredType))||
      {status:"error",type:{kind:"number"},issueCode:"missing-measurement-construction-binding"};
  };
  const materialized=materializeNumericBindingElement(element,entries,resolveBinding,
    reference=>reference.elementId===elementId?
      {status:"error",type:{kind:"number"},issueCode:"self-measurement-construction-property"}:
      resolveDocumentGeometryProperty(runtime,reference,sourceOrder),
    target=>{
      const checked=checkedRuntimeTarget(target);
      return checked&&checked.statementId!==elementId&&evaluation.effectiveEnabledElementIds?.has(checked.statementId)?
        resolveDocumentGeometryTarget(runtime,checked,sourceOrder):undefined;
    });
  if(!materialized.ok)return null;
  let receiver=materialized.element;
  // Any remaining numeric expression must be independent of runtime names;
  // typed geometry/binding reads were materialized above. The existing
  // numeric evaluator handles literal arithmetic without a second resolver.
  for(const definition of getParameterDefinitions(receiver)){
    if(definition.kind!=="number")continue;
    const raw=getParameterValue(receiver,definition.key);
    if(typeof raw==="number"){if(!Number.isFinite(raw))return null;continue;}
    if(typeof raw!=="object"||raw===null||!("kind" in raw)||raw.kind!=="expression")return null;
    const literal=evaluateNumericValue({value:raw as import("../types/geometry").NumericValue,
      computedGeometry:new Map(),elementsById:new Map()});
    if(literal.value===undefined||!Number.isFinite(literal.value))return null;
    receiver=setParameterValue(receiver,definition.key,literal.value);
  }
  // Static anchor sidecars use the very same converter as ordinary
  // evaluation. Accept only exact compiler-owned prepared targets; a
  // dynamic remapping is not a static owner and cannot fall back to final.
  const canonicalTargets=compiled.geometryInputTargetsByElementId?.get(elementId);
  const targetRows=prepared.input.geometryInputTargets?.filter(row=>row.elementId===elementId)??[];
  const receivedTargets=targetRows[0]?.parameters??[];
  if(targetRows.length>1||receivedTargets.length!==(canonicalTargets?.size??0)||
     new Set(receivedTargets.map(row=>row.parameterKey)).size!==receivedTargets.length)return null;
  for(const {parameterKey,target} of receivedTargets){
    const canonical=canonicalTargets?.get(parameterKey);
    if(!canonical||!("kind" in canonical)||!("kind" in target)||
       (canonical.kind!=="drawable"&&canonical.kind!=="geometryValue"&&canonical.kind!=="coordinate")||
       !isPointAnchorInput(receiver,parameterKey))return null;
    const {sourceText: _sourceText,...nativeTarget}=canonical;
    void _sourceText;
    if(JSON.stringify(nativeTarget)!==JSON.stringify(target))return null;
    const anchor=pointAnchorForGeometryInputTarget(canonical,true);
    if(!anchor)return null;
    if(canonical.kind==="geometryValue"){
      receiver=setParameterValue(receiver,parameterKey,anchor);
    }else{
      // Direct static targets are already represented by the canonical
      // element. Ordinary evaluation leaves these inputs in place.
      const existing=record(getParameterValue(element,parameterKey));
      if(!existing)return null;
      // An omitted stage is the evaluator's canonical final-stage spelling,
      // not identity equivalence between distinct named checkpoints.
      const explicitFinal=(value:Record<string,unknown>)=>value.mode==="reference"||value.mode==="derived"?
        {...value,stagePath:value.stagePath??["final"]}:value;
      const expected=explicitFinal(anchor),actual=explicitFinal(existing);
      if(JSON.stringify(expected)!==JSON.stringify(actual))return null;
    }
  }
  if(receiver.type==="bezierCurve"){
    const stages=new Map<string,readonly string[]>();
    for(const anchor of [receiver.startPoint,...receiver.intermediatePoints.map(point=>point.point),receiver.endPoint]){
      if(anchor.mode==="geometryValue"){
        // The immutable value is already materialized in the exact native
        // program, not a drawable alias guessed from geometry or its name.
        const key=geometryValueOccurrenceKey(anchor.occurrence);
        const canonical=compiled.geometryValueProgram?.filter(entry=>geometryValueOccurrenceKey(entry.occurrence)===key)??[];
        const lowered=prepared.input.geometryValueProgram?.filter(entry=>geometryValueOccurrenceKey(entry.occurrence)===key)??[];
        const native=evaluation.computedGeometryValues?.get(key);
        if(canonical.length!==1||lowered.length!==1||canonical[0]!==lowered[0]||canonical[0]!.lazy||
           !native||geometryValueOccurrenceKey(native.occurrence)!==key||
           (canonical[0]!.declaredInterfaceType==="point")!==(native.value.kind==="point"))return null;
        continue;
      }
      if(anchor.mode!=="reference"&&anchor.mode!=="derived")continue;
      const id=anchor.mode==="reference"?anchor.pointId:anchor.elementId;
      const path=anchor.stagePath??["final"];
      if(id===elementId||!evaluation.effectiveEnabledElementIds?.has(id)||!elementsById.has(id)||
         (stages.has(id)&&!samePath(stages.get(id),path)))return null;
      stages.set(id,path);
      const statementIndex=compiled.moduleMaterialization?.originByRuntimeElementId.get(id)?.sourceStatementIndex??
        compiled.statementMap?.byElementId.get(id)?.statementIndex;
      if(statementIndex===undefined)return null;
      const actual=resolveDocumentGeometryTarget(runtime,{statementId:id,statementIndex,
        geometryType:anchor.mode==="reference"?"point":"path",stagePath:path},sourceOrder);
      if(!actual||actual.kind==="unavailable"||!("elementId" in actual))return null;
      retainedGeometry.set(id,actual);
    }
  }
  const geometry=new Map(retainedGeometry);
  const context={computedGeometry:geometry,elementsById,computedGeometryValues:new Map(evaluation.computedGeometryValues),
    errors:[],warnings:[],disabledByGroupId:new Map(),localVariables:{localVariableValues:new Map(),localVariableNames:new Map()}};
  if(receiver.type==="freePoint")evaluatePointElement(receiver,context);
  else if(receiver.type==="bezierCurve")evaluateLineElement(receiver,context);
  else return null;
  const expected=geometry.get(elementId);
  if(context.errors.length||!expected||!sameConstructionPublication(expected,capture)||!sameConstructionPublication(expected,final))return null;
  const value=record(expected)?.[parameterKey];
  return typeof value==="number"&&Number.isFinite(value)?value:null;
};
const loweredMeasurementCall=(root:TypedScalarExpression,source:WholeMeasurementSourceOwner,shift:number)=>{
  const found:Extract<TypedScalarExpression,{kind:"call"}>[]=[];
  const visit=(node:TypedScalarExpression):void=>{
    switch(node.kind){
      case "call":
        if(node.target?.kind==="builtin"&&node.target.name===source.builtin&&
           node.span.start+shift===source.callSpan.start&&node.span.end+shift===source.callSpan.end)found.push(node);
        for(const arg of node.args)if(arg.kind==="scalar")visit(arg.expression);break;
      case "binary":visit(node.left);visit(node.right);break;
      case "unary":visit(node.operand);break;
      case "group":visit(node.expression);break;
      default:break;
    }
  };
  visit(root);return found.length===1?found[0]:undefined;
};

type ParameterMeasurementOccurrence=MeasurementOccurrenceIdentity&{
  elementId:string;parameterKey:string;sourceOrder:number;operands:readonly OperandReceipt[];
  expectedValue:number;expressionValue:number;allCalls:readonly {ordinal:number;operands:readonly OperandReceipt[]}[];
};
export type ParameterMeasurementExecutionReceipt={
  source:WholeMeasurementSourceOwner;documentId:string;definitionId?:string;
  occurrences:readonly ParameterMeasurementOccurrence[];
};

/** Numeric-parameter read receipt: resolve each actual static occurrence,
 * verify the exact compiler-owned native input AST and every geometry operand,
 * then compare the entire expression result against its native construction
 * publication. No synthetic scalar declaration is introduced. */
export const measurementParameterExecutionReceiptFor=(
  compiled:CompiledDslDocument,source:WholeMeasurementSourceOwner,prepared:PreparedRustEvaluation,evaluation:EvaluationResult
):ParameterMeasurementExecutionReceipt|null=>{
  const checked=measurementCheckedSourceFor(compiled,source);
  if(!checked||checked.source.site.kind!=="parameter"||!compiled.document||!prepared.rustEligible||
     evaluation.errors.length||evaluation.geometryValueErrors?.length)return null;
  const {definition,documentId,calls}=checked;
  const key=checked.source.site.parameterKey;
  const index=checked.source.sourceAnchor.statementIndex,sourceId=checked.source.sourceAnchor.statementId;
  const sameParameter=measurementSourceOwnersFor(compiled,index).filter(other=>other.site.kind==="parameter"&&other.site.parameterKey===key);
  const checkedCalls=sameParameter.map(other=>measurementCheckedSourceFor(compiled,other));
  if(!checkedCalls.length||checkedCalls.some(other=>!other||other.definition?.statementId!==definition?.statementId))return null;
  const origins=compiled.moduleMaterialization?.originByRuntimeElementId;
  const runtimeOwners=definition?[...(origins??[])].filter(([,origin])=>origin.kind==="moduleBody"&&
    origin.sourceIdentity?.documentId===documentId&&origin.sourceIdentity.localIdentity===sourceId&&origin.sourceStatementIndex===index&&
    origin.moduleDefinitionIdentity?.documentId===documentId&&origin.moduleDefinitionIdentity.localIdentity===definition.statementId):[];
  if(definition&&runtimeOwners.length!==calls.length)return null;
  const occurrences:ParameterMeasurementOccurrence[]=[];
  for(const call of definition?calls:[undefined]){
    const sourceInstancePath=call?.sourceInstancePath??[],runtimeInstancePath=call?.runtimeInstancePath??[];
    const occurrence={sourceInstancePath,runtimeInstancePath};
    let elementId:string|undefined;
    if(definition){
      const owners=runtimeOwners.filter(([,origin])=>samePath(origin.instancePath,sourceInstancePath)&&samePath(origin.runtimeInstancePath,runtimeInstancePath));
      if(owners.length!==1)return null;elementId=owners[0]![0];
    }else{
      elementId=compiled.sourceElementsByStatementIndex.get(index)?.id;
      if(!elementId||origins?.has(elementId))return null;
    }
    const runtime=prepared.input.scalarExpressionPayload?.numericBindings.filter(entry=>entry.elementId===elementId&&entry.parameterKey===key);
    // The same canonical runtime entry builder may materialize a saved
    // root parameter as well as Module body parameters. Select the exact
    // occurrence key/element ID, never a family guess or matching text.
    const local=compiled.statementMap?.elementIdByStatementIndex.get(index)===elementId?
      compiled.numericBindings?.get(propertyBindingOccurrenceKey(index,key)):undefined;
    const canonical=[...(local?[local]:[]),...(compiled.materializedNumericBindings??[]).filter(row=>
      row.elementId===elementId&&row.binding.parameterKey===key).map(row=>row.binding)];
    const entry=runtime?.length===1?runtime[0]:undefined,binding=canonical?.length===1?canonical[0]:undefined;
    const root=entry?.typedExpression;
    if(!entry||!binding||!root||entry.expression!==binding.expression||root!==binding.typedExpression||root.type?.kind!=="number")return null;
    const span=checked.source.expressionSpan;
    // The canonical lowering owns either a logical statement span (saved
    // graph and Module lowering) or the exact parameter-local scalar span
    // (ordinary immutable document). Require the entire expression extent,
    // not a source name or a matching inner call guessed by offset.
    const shift=root.span.start===span.start&&root.span.end===span.end?0:
      root.span.start===0&&root.span.end===span.end-span.start?span.start:null;
    if(shift===null)return null;
    const sourceOrder=compiled.scalarExecutionPositionByRuntimeElementId?.get(elementId)??index;
    const allOperands:OperandReceipt[]=[];
    const allCalls:{ordinal:number;operands:readonly OperandReceipt[]}[]=[];
    let selected:{operands:OperandReceipt[];expectedValue:number}|undefined;
    for(const other of checkedCalls){
      if(!other)return null;
      const lowered=loweredMeasurementCall(root,other.source,shift);
      if(!lowered||lowered.type?.kind!=="number"||lowered.args.length!==other.source.slots.length)return null;
      const operands=measurementOperandsForLoweredCall(compiled,other,occurrence,lowered.args,prepared);
      if(!operands)return null;
      const expectedValue=checkedValue(other.source,operands,prepared,evaluation,sourceOrder);
      if(expectedValue===null)return null;
      allOperands.push(...operands);allCalls.push({ordinal:other.source.callOrdinal,operands});
      if(other.source.callOrdinal===source.callOrdinal)selected={operands,expectedValue};
    }
    if(!selected)return null;
    const resolve=measurementOperandValueResolver(prepared,evaluation);
    const actual=evaluateTypedExpression(root,{
      lookupBinding:id=>{
        const plan=runtimeBindingPublicationPlan(compiled,prepared,id);
        return (plan?.linear&&checkedScalarPublication(evaluation.computedScalarBindings?.get(id),plan.declaredType))||
          {status:"error",type:{kind:"number"},issueCode:"missing-measurement-parameter-binding"};
      },
      lookupGeometryTarget:target=>{
        const runtime=checkedRuntimeTarget(target);
        const operand=runtime&&allOperands.find(candidate=>candidate.runtimeTarget.statementId===runtime.statementId&&
          candidate.runtimeTarget.pointKey===runtime.pointKey&&samePath(candidate.runtimeTarget.stagePath,runtime.stagePath));
        return operand?resolve(operand,sourceOrder)??undefined:undefined;
      }
    });
    const published=numericParameterPublication(compiled,key,elementId,sourceOrder,prepared,evaluation);
    if(actual.status!=="ok"||actual.type.kind!=="number"||actual.value.kind!=="number"||!Number.isFinite(actual.value.value)||
       published===null||Math.abs(published-actual.value.value)>
       (checked.source.builtin==="distance"?Math.max(1e-10,Math.abs(actual.value.value)*Number.EPSILON*4):1e-10))return null;
    occurrences.push({...occurrence,elementId,parameterKey:key,sourceOrder,...selected,expressionValue:published,allCalls});
  }
  return {source:checked.source,documentId,...(definition?{definitionId:definition.statementId}:{}),occurrences};
};

export type MeasurementReplacementProposal = {
  replacement: string;
  ordinal: number;
  occurrences: readonly MeasurementOccurrenceReceipt[];
  candidateIds: ReadonlySet<string>;
};

/** Reuse ordinary source-anchored candidates. A spelling survives only if
 * every authorized occurrence has one real runtime owner/stage/accessor and
 * the entire proposed tuple is feasible. */
type RuntimeMeasurementTuple=MeasurementOccurrenceIdentity&{sourceOrder:number;operands:readonly OperandReceipt[]};
type RuntimeMeasurementReceipt<T extends RuntimeMeasurementTuple>={
  source:WholeMeasurementSourceOwner;documentId:string;definitionId?:string;occurrences:readonly T[]
};
type Representative<T extends RuntimeMeasurementTuple=MeasurementTupleOccurrence> = {candidateId:string;operand:OperandReceipt;occurrence:T;replacement:string;presented:boolean};
const measurementCandidateRows = <T extends RuntimeMeasurementTuple>(
  compiled:CompiledDslDocument,receipt:RuntimeMeasurementReceipt<T>,target:DslReferencePickTarget,
  candidates:readonly ReferencePickCandidate[],prepared:PreparedRustEvaluation,evaluation:EvaluationResult,completeUnpresentedOccurrences=false
) => {
  const byReference = new Map<string, Representative<T>[]>();
  const slot = receipt.source.slots.find(slot=>slot.target.range.from===target.range.from && slot.target.range.to===target.range.to);
  if (!slot || target.sourceAnchor.statementId!==receipt.source.sourceAnchor.statementId ||
      target.sourceAnchor.sourceRevision!==receipt.source.sourceAnchor.sourceRevision)return byReference;
  const resolve=measurementOperandValueResolver(prepared,evaluation);
  // A shared authored definition is evaluated by formal as well as Example
  // callers. A formal occurrence may be absent from the Canvas presentation
  // while still having a genuine, enabled, evaluated native geometry row.
  // Independently prove its tuple without creating a selectable option or
  // restoring a missing visible candidate. The selected spelling must come
  // from a real presented option; all execution occurrences still must agree.
  const graph=compiled.moduleRuntimeContext;
  const scope=completeUnpresentedOccurrences&&receipt.definitionId&&graph
    ?staticModuleOccurrencesFor(graph,{documentId:graph.rootDocumentId,localIdentity:receipt.definitionId}):[];
  const formal=scope.filter(call=>call.rootScope!=="example");
  const isFormal=(candidate:ReferencePickCandidate)=>{
    const origin=compiled.moduleMaterialization?.originByRuntimeElementId.get(candidate.elementId);
    return formal.some(call=>samePath(call.sourceInstancePath,origin?.instancePath)&&samePath(call.runtimeInstancePath,origin?.runtimeInstancePath));
  };
  // An Example is the selectable authoring occurrence; a formal root call
  // is execution-only, even if its native visibility flags permit drawing.
  const presented=candidates.filter(candidate=>!isFormal(candidate));
  const visibleKeys=new Set(presented.flatMap(candidate=>candidate.options.map(option=>referencePickReferenceKey(option.reference))));
  const other=formal.length?referencePickCandidates({compiled,evaluation,target,includeHidden:true,
    excludeCyclicSourceReferences:true,stagedAuthoredMembers:compiled.stagedRootScalarReferenceRoles})
    .filter(isFormal):[];
  const proofCandidates=[...presented.map(candidate=>({candidate,presented:true})),
    ...other.map(candidate=>({candidate,presented:false}))];
  for (const {candidate,presented} of proofCandidates) {
    const origin = compiled.moduleMaterialization?.originByRuntimeElementId.get(candidate.elementId);
    const mapOwner = compiled.statementMap?.byElementId.get(candidate.elementId);
    const sourceId = receipt.definitionId ? origin?.sourceStatementId :
      mapOwner === undefined ? undefined : compiled.statementMap?.statementIdByStatementIndex?.get(mapOwner.statementIndex);
    const sourceIndex = sourceId === undefined ? undefined : compiled.statementMap?.statementIndexByStatementId?.get(sourceId);
    if (sourceIndex === undefined || !sourceId) continue;
    if (receipt.definitionId ? origin?.kind !== "moduleBody" || origin.sourceIdentity?.documentId !== receipt.documentId ||
        origin.sourceIdentity.localIdentity !== sourceId || origin.moduleDefinitionIdentity?.documentId !== receipt.documentId ||
        origin.moduleDefinitionIdentity.localIdentity !== receipt.definitionId :
      origin || compiled.sourceElementsByStatementIndex.get(sourceIndex)?.id !== candidate.elementId) continue;
    const occurrence = receipt.occurrences.filter(o => receipt.definitionId
      ? samePath(o.sourceInstancePath, origin?.instancePath) && samePath(o.runtimeInstancePath, origin?.runtimeInstancePath)
      : o.sourceInstancePath.length === 0);
    if (occurrence.length !== 1) continue;
    const stagePath = referencePickLocalValueStageAt(compiled, target, sourceId, sourceIndex);
    if (!stagePath) continue;
    for (const option of candidate.options) {
      if ((slot.target.expectedGeometryInterface === "point" ? option.kind !== "point" : option.kind !== "geometry") ||
          option.reference.occurrenceIndex !== undefined) continue;
      const endpoint=slot.target.role==="endpoint";
      const endpointKey=endpoint&&(option.reference.pointKey==="start"||option.reference.pointKey==="end")?option.reference.pointKey:undefined;
      if(endpoint&&!endpointKey)continue;
      const expectedInterface=endpoint?"path":slot.target.expectedGeometryInterface;
      if(expectedInterface!=="point"&&expectedInterface!=="path"&&expectedInterface!=="line")continue;
      const identity = referencePickSourceIdentityAtTarget(compiled, target, option.reference);
      if (identity?.declarationStatementId !== sourceId || identity.moduleInstanceStatementIds.length ||
          (identity.declarationDocumentId !== undefined && identity.declarationDocumentId !== receipt.documentId)) continue;
      const key = referencePickReferenceKey(option.reference);
      if(!presented&&!visibleKeys.has(key))continue;
      const replacement = referencePickAuthoredText(option.reference, undefined, compiled.stagedRootScalarReferenceRoles);
      const operand: OperandReceipt = { ordinal: slot.ordinal, documentId: receipt.documentId, sourceStatementId: sourceId,
        runtimeTarget: { statementId: candidate.elementId, statementIndex: sourceIndex, geometryType:
          candidate.actualGeometryInterface === "point" ? "point" : "line", stagePath,
          ...(endpointKey||option.reference.pointKey === undefined ? {} : { pointKey: option.reference.pointKey }) }, expectedInterface, ...(endpointKey?{endpointKey}:{}) };
      const value=resolve(operand,occurrence[0]!.sourceOrder);
      const pickedPoint=endpointKey?resolve({...operand,expectedInterface:"point",runtimeTarget:{...operand.runtimeTarget,pointKey:endpointKey}},occurrence[0]!.sourceOrder):value;
      const bodyTarget:DrawableTarget={statementId:operand.runtimeTarget.statementId,statementIndex:operand.runtimeTarget.statementIndex,
        geometryType:operand.runtimeTarget.geometryType,stagePath:operand.runtimeTarget.stagePath};
      const body=resolve({...operand,runtimeTarget:bodyTarget,expectedInterface:
        candidate.actualGeometryInterface==="point"?"point":"path"},occurrence[0]!.sourceOrder);
      // The actual evaluated frame must also be the one presented by the
      // existing candidate generator, not a similarly shaped final stage.
      if(!value || body!==candidate.geometry || (option.kind==="point" &&
        (pickedPoint?.kind!=="point" || pickedPoint.x!==option.point.x || pickedPoint.y!==option.point.y)))continue;
      const rows = byReference.get(key) ?? [];
      rows.push({ candidateId: candidate.elementId, operand, occurrence: occurrence[0]!, replacement,presented });
      byReference.set(key, rows);
    }
  }
  for(const [key,rows] of byReference) {
    if(!rows.some(row=>row.presented)||rows.length!==receipt.occurrences.length || new Set(rows.map(row=>JSON.stringify([row.occurrence.sourceInstancePath,row.occurrence.runtimeInstancePath]))).size!==receipt.occurrences.length ||
       new Set(rows.map(row=>row.operand.sourceStatementId)).size!==1 || new Set(rows.map(row=>row.replacement)).size!==1) byReference.delete(key);
  }
  return byReference;
};

const filterMeasurementAuthoringCandidates=<T extends RuntimeMeasurementTuple>(
  candidates:readonly ReferencePickCandidate[],rows:ReadonlyMap<string,readonly Representative<T>[]>
):ReferencePickCandidate[]=>candidates.flatMap(candidate=>{
  const options=candidate.options.filter(option=>rows.get(referencePickReferenceKey(option.reference))?.some(row=>row.presented&&row.candidateId===candidate.elementId));
  return options.length?[{...candidate,options}]:[];
});

/** The completed authoring path needs only the canonical occurrence and
 * execution position of the selected source call. Neither the existing
 * measurement nor the prospective tuple must yield a number. */
export const measurementCompletedAuthoringCandidates=(
  compiled:CompiledDslDocument,target:DslReferencePickTarget,prepared:PreparedRustEvaluation,
  evaluation:EvaluationResult,candidates:readonly ReferencePickCandidate[]
):ReferencePickCandidate[]=>{
  const checked=parameterMeasurementCheckedSourceAtTarget(compiled,target)??wholeMeasurementCheckedSourceAtTarget(compiled,target);
  if(!checked||!prepared.rustEligible||!compiled.document)return [];
  const {source,documentId,definition,calls}=checked;
  const ownerId=source.sourceAnchor.statementId,index=source.sourceAnchor.statementIndex;
  const origins=compiled.moduleMaterialization?.originByRuntimeElementId;
  const occurrences:RuntimeMeasurementTuple[]=[];
  const callOwners=definition?[...(origins?.values()??[])].filter(origin=>origin.kind==="moduleInstance"&&origin.moduleDefinitionIdentity?.documentId===documentId&&origin.moduleDefinitionIdentity.localIdentity===definition.statementId):[];
  if(definition&&(!calls.length||callOwners.length!==calls.length))return [];
  for(const call of definition?calls:[undefined]){
    const sourceInstancePath=call?.sourceInstancePath??[],runtimeInstancePath=call?.runtimeInstancePath??[];
    if(call&&callOwners.filter(origin=>origin.sourceIdentity?.documentId===call.instanceDocumentId&&origin.sourceIdentity.localIdentity===call.instanceId&&
      samePath(origin.instancePath,sourceInstancePath)&&samePath(origin.runtimeInstancePath,runtimeInstancePath)).length!==1)return [];
    let sourceOrder:number;
    if(source.site.kind==="binding"){
      const bindingId=definition?moduleScalarBindingIdFor(runtimeInstancePath,definition.statementId,ownerId):bindingIdForStableStatementId(ownerId);
      const declarationId=definition?moduleScalarDeclarationVersionIdFor(runtimeInstancePath,definition.statementId,ownerId):ownerId;
      const version=runtimeBindingPublicationPlan(compiled,prepared,bindingId);
      if(!version||version.declarationId!==declarationId||version.declaredType.kind!=="number"||typeof version.sourceOrder!=="number")return [];
      sourceOrder=version.sourceOrder;
    }else{
      const key=source.site.parameterKey;
      const hits=definition?[...(origins??[])].filter(([,origin])=>origin.kind==="moduleBody"&&origin.sourceIdentity?.documentId===documentId&&origin.sourceIdentity.localIdentity===ownerId&&origin.sourceStatementIndex===index&&
        origin.moduleDefinitionIdentity?.documentId===documentId&&origin.moduleDefinitionIdentity.localIdentity===definition.statementId&&
        samePath(origin.instancePath,sourceInstancePath)&&samePath(origin.runtimeInstancePath,runtimeInstancePath)):[];
      const elementId=definition?(hits.length===1?hits[0]?.[0]:undefined):compiled.sourceElementsByStatementIndex.get(index)?.id;
      if(!elementId||!definition&&origins?.has(elementId)||prepared.input.scalarExpressionPayload?.numericBindings.filter(row=>row.elementId===elementId&&row.parameterKey===key).length!==1)return [];
      sourceOrder=compiled.scalarExecutionPositionByRuntimeElementId?.get(elementId)??index;
    }
    occurrences.push({sourceInstancePath,runtimeInstancePath,sourceOrder,operands:[]});
  }
  const rows=measurementCandidateRows(compiled,{source,documentId,...(definition?{definitionId:definition.statementId}:{}),occurrences},target,candidates,prepared,evaluation,true);
  return filterMeasurementAuthoringCandidates(candidates,rows);
};

export const measurementReplacementProposals = (
  compiled: CompiledDslDocument, receipt: MeasurementExecutionReceipt, target: DslReferencePickTarget,
  prepared: PreparedRustEvaluation, evaluation: EvaluationResult, candidates: readonly ReferencePickCandidate[]
): ReadonlyMap<string, MeasurementReplacementProposal> => {
  const slot = receipt.source.slots.find(slot => slot.target.range.from === target.range.from && slot.target.range.to === target.range.to);
  const result = new Map<string, MeasurementReplacementProposal>();
  if (!slot || target.sourceAnchor.statementId !== receipt.source.sourceAnchor.statementId ||
      target.sourceAnchor.sourceRevision !== receipt.source.sourceAnchor.sourceRevision) return result;
  for (const [key, rows] of measurementCandidateRows(compiled,receipt,target,candidates,prepared,evaluation,true)) {
    const occurrences: MeasurementOccurrenceReceipt[] = [];
    for (const row of rows) {
      const operands = row.occurrence.operands.map(operand => operand.ordinal === slot.ordinal ? row.operand : operand);
      const expectedValue = checkedValue(receipt.source, operands, prepared, evaluation, row.occurrence.sourceOrder);
      if (expectedValue !== null) occurrences.push({ ...row.occurrence, operands, expectedValue });
    }
    if (occurrences.length === rows.length) result.set(key, {
      replacement: rows[0]!.replacement, ordinal: slot.ordinal, occurrences,
      candidateIds: new Set(rows.filter(row=>row.presented).map(row => row.candidateId))
    });
  }
  return result;
};

/** An authored replacement changes exactly one slot, and keeps every
 * independent occurrence/binding version and retained operand identity. */
const sameMeasurementSourceReplacement=(
  before:RuntimeMeasurementReceipt<RuntimeMeasurementTuple>,proposal:{replacement:string;ordinal:number;occurrences:readonly RuntimeMeasurementTuple[]},
  after:RuntimeMeasurementReceipt<RuntimeMeasurementTuple>
):boolean=>!(before.documentId!==after.documentId || before.definitionId!==after.definitionId ||
    before.source.builtin!==after.source.builtin || before.source.site.kind!==after.source.site.kind ||
    before.source.callOrdinal!==after.source.callOrdinal || (before.source.site.kind==="parameter"&&
      (after.source.site.kind!=="parameter"||before.source.site.parameterKey!==after.source.site.parameterKey)) ||
    before.source.sourceAnchor.statementId!==after.source.sourceAnchor.statementId ||
    before.source.sourceAnchor.scopeId!==after.source.sourceAnchor.scopeId ||
    before.source.slots.length!==after.source.slots.length || proposal.occurrences.length!==after.occurrences.length ||
    !before.source.slots.every(slot=>{
      const next=after.source.slots.find(candidate=>candidate.ordinal===slot.ordinal);
      return next?.source===(slot.ordinal===proposal.ordinal?proposal.replacement:slot.source) &&
        next.target.expectedGeometryInterface===slot.target.expectedGeometryInterface&&next.target.role===slot.target.role;
    }));

const sameOperandReceipts=(expected:readonly OperandReceipt[],actual:readonly OperandReceipt[])=>expected.length===actual.length&&
  expected.every(operand=>{
    const next=actual.find(candidate=>candidate.ordinal===operand.ordinal);
    return next?.documentId===operand.documentId&&next.sourceStatementId===operand.sourceStatementId&&
      next.expectedInterface===operand.expectedInterface&&next.endpointKey===operand.endpointKey&&next.runtimeTarget.statementId===operand.runtimeTarget.statementId&&
      next.runtimeTarget.pointKey===operand.runtimeTarget.pointKey&&samePath(next.runtimeTarget.stagePath,operand.runtimeTarget.stagePath);
  });

const measurementReplacementIdentityMatches = (
  before: MeasurementTupleReceipt,
  proposal: {replacement:string;ordinal:number;occurrences:readonly MeasurementTupleOccurrence[]},
  after: MeasurementTupleReceipt
):boolean => {
  if(!sameMeasurementSourceReplacement(before,proposal,after))return false;
  return proposal.occurrences.every(expected=>{
    const matches=after.occurrences.filter(actual=>actual.bindingId===expected.bindingId);
    const actual=matches[0];
    return matches.length===1 && !!actual && actual.declarationId===expected.declarationId &&
      samePath(actual.sourceInstancePath,expected.sourceInstancePath) && samePath(actual.runtimeInstancePath,expected.runtimeInstancePath) &&
      sameOperandReceipts(expected.operands,actual.operands);
  });
};

export const measurementReplacementMatches = (
  before: MeasurementTupleReceipt, proposal: MeasurementReplacementProposal, after: MeasurementExecutionReceipt
):boolean => measurementReplacementIdentityMatches(before,proposal,after) && proposal.occurrences.every(expected=>{
  const actual=after.occurrences.find(actual=>actual.bindingId===expected.bindingId);
  return !!actual && Math.abs(actual.expectedValue-expected.expectedValue)<=1e-10;
});

export type ParameterMeasurementReplacementProposal={
  replacement:string;ordinal:number;occurrences:readonly ParameterMeasurementOccurrence[];
  candidateIds:ReadonlySet<string>;
};
export const measurementParameterReplacementProposals=(
  compiled:CompiledDslDocument,receipt:ParameterMeasurementExecutionReceipt,target:DslReferencePickTarget,
  prepared:PreparedRustEvaluation,evaluation:EvaluationResult,candidates:readonly ReferencePickCandidate[]
):ReadonlyMap<string,ParameterMeasurementReplacementProposal>=>{
  const result=new Map<string,ParameterMeasurementReplacementProposal>();
  const slot=receipt.source.slots.find(candidate=>candidate.target.range.from===target.range.from&&candidate.target.range.to===target.range.to);
  if(!slot)return result;
  for(const [key,rows] of measurementCandidateRows(compiled,receipt,target,candidates,prepared,evaluation,true)){
    const occurrences=rows.flatMap(row=>{
      const operands=row.occurrence.operands.map(operand=>operand.ordinal===slot.ordinal?row.operand:operand);
      const expectedValue=checkedValue(receipt.source,operands,prepared,evaluation,row.occurrence.sourceOrder);
      if(expectedValue===null)return [];
      return [{...row.occurrence,operands,expectedValue,allCalls:row.occurrence.allCalls.map(call=>
        call.ordinal===receipt.source.callOrdinal?{...call,operands}:call)}];
    });
    if(occurrences.length===rows.length)result.set(key,{ordinal:slot.ordinal,replacement:rows[0]!.replacement,
      occurrences,candidateIds:new Set(rows.filter(row=>row.presented).map(row=>row.candidateId))});
  }
  return result;
};

export const measurementParameterReplacementMatches=(
  before:ParameterMeasurementExecutionReceipt,proposal:ParameterMeasurementReplacementProposal,after:ParameterMeasurementExecutionReceipt
):boolean=>sameMeasurementSourceReplacement(before,proposal,after)&&proposal.occurrences.every(expected=>{
  const matches=after.occurrences.filter(actual=>actual.elementId===expected.elementId&&actual.parameterKey===expected.parameterKey&&
    samePath(actual.sourceInstancePath,expected.sourceInstancePath)&&samePath(actual.runtimeInstancePath,expected.runtimeInstancePath));
  const actual=matches[0];
  return matches.length===1&&!!actual&&sameOperandReceipts(expected.operands,actual.operands)&&
    Math.abs(expected.expectedValue-actual.expectedValue)<=1e-10&&expected.allCalls.length===actual.allCalls.length&&
    expected.allCalls.every(call=>{const next=actual.allCalls.find(candidate=>candidate.ordinal===call.ordinal);
      return !!next&&sameOperandReceipts(call.operands,next.operands);});
});

const measurementAffectedRuntime=(compiled:CompiledDslDocument,receipt:MeasurementExecutionReceipt)=>
  affectedRuntimeFromSeeds(compiled,{bindings:receipt.occurrences.map(o=>o.bindingId),versions:receipt.occurrences.map(o=>o.declarationId)});

export const measurementRetainedEvaluationMatches=(
  beforeCompiled:CompiledDslDocument,beforeReceipt:MeasurementExecutionReceipt,beforePrepared:PreparedRustEvaluation,before:EvaluationResult,
  afterCompiled:CompiledDslDocument,afterReceipt:MeasurementExecutionReceipt,afterPrepared:PreparedRustEvaluation,after:EvaluationResult,
  equal:(a:unknown,b:unknown)=>boolean
)=>retainedAffectedRuntimeMatches(beforeCompiled,beforePrepared,before,afterCompiled,afterPrepared,after,
  measurementAffectedRuntime(beforeCompiled,beforeReceipt),measurementAffectedRuntime(afterCompiled,afterReceipt),equal);

/** The receiver's complete construction has already been checked against
 * canonical inputs in both receipts. Other numeric parameters may
 * legitimately re-evaluate through an authored dependency on the selected
 * parameter; a raw before/after field equality is neither necessary nor
 * sufficient proof. Retain all independent runtime publications here. */
export const measurementParameterRetainedEvaluationMatches=(
  beforeCompiled:CompiledDslDocument,beforeReceipt:ParameterMeasurementExecutionReceipt,beforePrepared:PreparedRustEvaluation,before:EvaluationResult,
  afterCompiled:CompiledDslDocument,afterReceipt:ParameterMeasurementExecutionReceipt,afterPrepared:PreparedRustEvaluation,after:EvaluationResult,
  equal:(a:unknown,b:unknown)=>boolean
)=>retainedAffectedRuntimeMatches(beforeCompiled,beforePrepared,before,afterCompiled,afterPrepared,after,
  affectedRuntimeFromSeeds(beforeCompiled,{elements:beforeReceipt.occurrences.map(row=>row.elementId)}),
  affectedRuntimeFromSeeds(afterCompiled,{elements:afterReceipt.occurrences.map(row=>row.elementId)}),equal);

export type MeasurementDraftReceipt<T extends RuntimeMeasurementTuple=MeasurementTupleOccurrence> = RuntimeMeasurementReceipt<T> & {
  excludedStatementIds: ReadonlySet<string>;
  /** Positional native checkpoint keys of the execution-only root. */
  stageIdentity?: ReadonlyMap<string,string>;
};

/** Use the original authored lexical/index facts and only the projected
 * current execution geometry. The omitted scalar never becomes a drawable
 * or a formal Source document. */
export const measurementDraftCandidateCompiled = (compiled: CompiledDslDocument): CompiledDslDocument | null => {
  const draft=compiled.unassignedReferenceDraft;
  if(!draft || !(draft.measurementSource||draft.parameterMeasurementSource) || compiled.document!==null || !draft.compiled.document)return null;
  return {...compiled,document:draft.compiled.document,
    moduleMaterialization:draft.compiled.moduleMaterialization,moduleGeometryRuntime:draft.compiled.moduleGeometryRuntime};
};

const measurementDraftRuntimeTupleFor = (
  compiled:CompiledDslDocument,prepared:PreparedRustEvaluation,evaluation:EvaluationResult,authoringSourceOnly=false
):MeasurementDraftReceipt<RuntimeMeasurementTuple>|null=>{
  const draft=compiled.unassignedReferenceDraft;
  const proof=draft?.measurementSource??draft?.parameterMeasurementSource;
  const execution=draft?.compiled;
  const context=compiled.moduleRuntimeContext;
  const ownerId=proof&&("scalarId" in proof?proof.scalarId:proof.ownerStatementId);
  const index=ownerId===undefined?undefined:compiled.statementMap?.statementIndexByStatementId?.get(ownerId);
  const source=index===undefined||!proof?undefined:"scalarId" in proof?wholeMeasurementSourceOwnerFor(compiled,index):
    measurementSourceOwnersFor(compiled,index).find(candidate=>candidate.site.kind==="parameter"&&
      candidate.site.parameterKey===proof.parameterKey&&candidate.callOrdinal===proof.callOrdinal);
  if(!draft||!proof||index===undefined||!execution?.document||!context?.graph.valid||!source||!prepared.rustEligible||
     compiled.document!==null||context.rootDocumentId!==proof.documentId||source.builtin!==proof.builtin||
     source.sourceAnchor.scopeId!==proof.scopeId||source.sourceAnchor.statementId!==ownerId||
     ownerId===undefined||!draft.excludedStatementIds.has(ownerId)|| source.slots.filter(slot=>slot.state==="hole").length!==proof.slots.length ||
     source.slots.filter(slot=>slot.state==="occupied").length!==proof.fixedOperands.length||!authoringSourceOnly&&evaluation.errors.length)return null;
  const origins=execution.moduleMaterialization?.originByRuntimeElementId;
  const calls=[...(origins?.values()??[])].filter(origin=>origin.kind==="moduleInstance" &&
    origin.moduleDefinitionIdentity?.documentId===proof.documentId && origin.moduleDefinitionIdentity.localIdentity===proof.definitionId);
  if(proof.definitionId?(calls.length!==proof.calls.length||!proof.calls.length):proof.calls.length!==0)return null;
  const resolve=measurementOperandValueResolver(prepared,evaluation);
  const occurrences:RuntimeMeasurementTuple[]=[];
  for(const call of proof.definitionId?proof.calls:[undefined]){
    const sourceInstancePath=call?.sourceInstancePath??[],runtimeInstancePath=call?.runtimeInstancePath??[];
    if(call){
      const actual=calls.filter(origin=>origin.sourceIdentity?.documentId===call.instanceDocumentId &&
        origin.sourceIdentity.localIdentity===call.instanceId && samePath(origin.instancePath,sourceInstancePath) &&
        samePath(origin.runtimeInstancePath,runtimeInstancePath));
      if(actual.length!==1)return null;
    }
    const operands:OperandReceipt[]=[];
    for(const fixed of proof.fixedOperands){
      const authoredIndex=compiled.statementMap?.statementIndexByStatementId?.get(fixed.sourceStatementId);
      if(authoredIndex===undefined)return null;
      let runtimeId:string|undefined;
      if(proof.definitionId){
        const hits=[...(origins??[])].filter(([,origin])=>origin.kind==="moduleBody" &&
          origin.sourceIdentity?.documentId===proof.documentId && origin.sourceIdentity.localIdentity===fixed.sourceStatementId &&
          origin.moduleDefinitionIdentity?.documentId===proof.documentId && origin.moduleDefinitionIdentity.localIdentity===proof.definitionId &&
          samePath(origin.instancePath,sourceInstancePath) && samePath(origin.runtimeInstancePath,runtimeInstancePath));
        const projectedIndex=execution.statementMap?.statementIndexByStatementId?.get(fixed.sourceStatementId);
        if(hits.length!==1||projectedIndex===undefined||hits[0]?.[1].sourceStatementIndex!==projectedIndex)return null;
        runtimeId=hits[0]?.[0];
      }else{
        runtimeId=compiled.sourceElementsByStatementIndex.get(authoredIndex)?.id;
        const projectedIndex=execution.statementMap?.statementIndexByStatementId?.get(fixed.sourceStatementId);
        if(!runtimeId||origins?.has(runtimeId)||projectedIndex===undefined||
           execution.sourceElementsByStatementIndex.get(projectedIndex)?.id!==runtimeId)return null;
      }
      const slot=source.slots.find(slot=>slot.ordinal===fixed.ordinal);
      if(!runtimeId||!fixed.stagePath||slot?.state!=="occupied"||slot.source!==fixed.source||
         slot.target.expectedGeometryInterface!==fixed.geometryInterface||
         !prepared.input.elements.some(element=>element.id===runtimeId))return null;
      const operand:OperandReceipt={ordinal:fixed.ordinal,documentId:proof.documentId,sourceStatementId:fixed.sourceStatementId,
        runtimeTarget:{statementId:runtimeId,statementIndex:authoredIndex,geometryType:
          fixed.geometryInterface==="point"&&!fixed.pointKey&&!fixed.endpointKey?"point":"line",stagePath:fixed.stagePath,
          ...(fixed.pointKey?{pointKey:fixed.pointKey}:{})},expectedInterface:fixed.endpointKey?"path":fixed.geometryInterface,...(fixed.endpointKey?{endpointKey:fixed.endpointKey}:{})};
      if(!authoringSourceOnly&&!resolve(operand,index))return null;
      operands.push(operand);
    }
    occurrences.push({sourceInstancePath,runtimeInstancePath,sourceOrder:index,operands});
  }

  const stageIdentity=proof.definitionId?undefined:canonicalTransformationStageIdentity(execution);
  if(!proof.definitionId&&!stageIdentity)return null;
  return {source,documentId:proof.documentId,...(proof.definitionId?{definitionId:proof.definitionId}:{}),occurrences,
    excludedStatementIds:draft.excludedStatementIds,...(stageIdentity?{stageIdentity}:{})};
};

/** Source-only authoring still requires the exact selected operand and
 * every current runtime occurrence. The existing candidate row owner
 * validates geometry/stage/identity; it does not evaluate the future tuple. */
export const measurementDraftAuthoringCandidates=(
  authored:CompiledDslDocument,candidate:CompiledDslDocument,target:DslReferencePickTarget,
  prepared:PreparedRustEvaluation,evaluation:EvaluationResult,candidates:readonly ReferencePickCandidate[]
):ReferencePickCandidate[]=>{
  const receipt=measurementDraftRuntimeTupleFor(authored,prepared,evaluation,true);
  if(!receipt)return [];
  const rows=measurementCandidateRows(candidate,receipt,target,candidates,prepared,evaluation,true);
  return filterMeasurementAuthoringCandidates(candidates,rows);
};

/** Exact source/runtime occurrence proof is common. Only a scalar owner
 * acquires its real declaration/binding identity; a withheld parameter has
 * no synthetic scalar or native drawable receipt. */
export const measurementDraftTupleReceiptFor=(
  compiled:CompiledDslDocument,prepared:PreparedRustEvaluation,evaluation:EvaluationResult
):MeasurementDraftReceipt|null=>{
  const proof=compiled.unassignedReferenceDraft?.measurementSource;
  if(!proof)return null;
  const common=measurementDraftRuntimeTupleFor(compiled,prepared,evaluation);
  if(!common)return null;
  const occurrences:MeasurementTupleOccurrence[]=[];
  for(const row of common.occurrences){
    const bindingId=proof.definitionId?moduleScalarBindingIdFor(row.runtimeInstancePath,proof.definitionId,proof.scalarId):bindingIdForStableStatementId(proof.scalarId);
    const declarationId=proof.definitionId?moduleScalarDeclarationVersionIdFor(row.runtimeInstancePath,proof.definitionId,proof.scalarId):proof.scalarId;
    if(prepared.input.bindingVersions?.versions.some(version=>version.bindingId===bindingId)||
       prepared.input.scalarProgram?.statements.some(statement=>statement.bindingId===bindingId)||
       evaluation.computedScalarBindings?.has(bindingId))return null;
    occurrences.push({...row,bindingId,declarationId});
  }
  return {...common,occurrences};
};
export const parameterMeasurementDraftTupleReceiptFor=(
  compiled:CompiledDslDocument,prepared:PreparedRustEvaluation,evaluation:EvaluationResult
):MeasurementDraftReceipt<RuntimeMeasurementTuple>|null=>{
  const draft=compiled.unassignedReferenceDraft,proof=draft?.parameterMeasurementSource;
  if(!draft||!proof||draft.measurementSource)return null;
  const common=measurementDraftRuntimeTupleFor(compiled,prepared,evaluation);
  if(!common||draft.compiled.statementMap?.statementIndexByStatementId?.has(proof.ownerStatementId))return null;
  const origins=draft.compiled.moduleMaterialization?.originByRuntimeElementId;
  if([...origins?.values()??[]].some(origin=>origin.sourceIdentity?.documentId===proof.documentId&&
     origin.sourceIdentity.localIdentity===proof.ownerStatementId))return null;
  const projectedElements=draft.compiled.document?.elements;
  if(!projectedElements||prepared.input.elements!==projectedElements)return null;
  return common;
};

type DraftCompletionProposal<T extends RuntimeMeasurementTuple> = {
  replacement:string;ordinal:number;occurrences:readonly (T & {expectedValue:number})[];candidateIds:ReadonlySet<string>;
};
export type MeasurementDraftProposal<T extends RuntimeMeasurementTuple=MeasurementTupleOccurrence> = {
  replacement:string;
  ordinal:number;
  occurrences:readonly T[];
  candidateIds:ReadonlySet<string>;
  completion?:DraftCompletionProposal<T>;
};
/** The authored/runtime instance path pair is the shared tuple identity.
 * A scalar publication also has a binding/version; a withheld drawable
 * parameter has no scalar identity at all. Never synthesize one. */
const measurementOccurrenceKey=(occurrence:MeasurementOccurrenceIdentity)=>
  JSON.stringify([occurrence.sourceInstancePath,occurrence.runtimeInstancePath]);

/** Evaluate partial-tuple existence by testing the common path/point
 * incidence in every occurrence. Fixed roles are preserved; no independent
 * choice per occurrence and no Cartesian search over both point slots. */
export const measurementDraftReplacementProposals = <T extends RuntimeMeasurementTuple>(
  candidateCompiled:CompiledDslDocument,receipt:MeasurementDraftReceipt<T>,target:DslReferencePickTarget,
  prepared:PreparedRustEvaluation,evaluation:EvaluationResult,catalogs:ReadonlyMap<number,readonly ReferencePickCandidate[]>
):ReadonlyMap<string,MeasurementDraftProposal<T>>=>{
  const selected=receipt.source.slots.find(slot=>slot.target.range.from===target.range.from && slot.target.range.to===target.range.to);
  const result=new Map<string,MeasurementDraftProposal<T>>();
  if(!selected)return result;
  const rowsByOrdinal=new Map(receipt.source.slots.map(slot=>[slot.ordinal,
    measurementCandidateRows(candidateCompiled,receipt,slot.target,catalogs.get(slot.ordinal)??[],prepared,evaluation)]));
  const resolve=measurementOperandValueResolver(prepared,evaluation);
  type Choice=ReadonlyMap<string,OperandReceipt>;
  const catalogChoices=new Map([...rowsByOrdinal].map(([ordinal,byKey])=>[ordinal,new Map([...byKey].map(
    ([key,rows])=>[key,new Map(rows.map(row=>[measurementOccurrenceKey(row.occurrence),row.operand])) as Choice]))]));
  const fixedChoices=new Map<number,Choice>();
  for(const slot of receipt.source.slots){
    if(slot.ordinal===selected.ordinal || slot.state==="hole")continue;
    const entries=receipt.occurrences.flatMap(occurrence=>{
      const operand=occurrence.operands.find(operand=>operand.ordinal===slot.ordinal);
      return operand?[[measurementOccurrenceKey(occurrence),operand] as const]:[];
    });
    if(entries.length!==receipt.occurrences.length)return result;
    fixedChoices.set(slot.ordinal,new Map(entries));
  }
  const choicesFor=(ordinal:number,selectedChoice:Choice):readonly Choice[]=>
    ordinal===selected.ordinal?[selectedChoice]:fixedChoices.has(ordinal)?[fixedChoices.get(ordinal)!]:
      [...catalogChoices.get(ordinal)?.values()??[]];
  const valueByOperand=new Map<OperandReceipt,ComputedGeometry | ComputedGeometryValue | null>();
  const valueFor=(operand:OperandReceipt|undefined,sourceOrder:number)=>{
    if(!operand)return null;
    if(!valueByOperand.has(operand))valueByOperand.set(operand,resolve(operand,sourceOrder));
    return valueByOperand.get(operand)??null;
  };
  const membership=new Map<Choice,Map<Choice,boolean>>();
  const onPath=(path:Choice,point:Choice)=>{
    const byPoint=membership.get(path)??new Map<Choice,boolean>();
    if(!membership.has(path))membership.set(path,byPoint);
    if(!byPoint.has(point))byPoint.set(point,receipt.occurrences.every(o=>{
      const geometry=valueFor(path.get(measurementOccurrenceKey(o)),o.sourceOrder);
      const position=valueFor(point.get(measurementOccurrenceKey(o)),o.sourceOrder);
      return !!geometry && position?.kind==="point" && pathDistance(geometry,position,position).ok;
    }));
    return byPoint.get(point)===true;
  };
  for(const [key,rows] of rowsByOrdinal.get(selected.ordinal)??[]){
    const selectedChoice=catalogChoices.get(selected.ordinal)?.get(key);
    if(!selectedChoice)continue;
    const feasible=receipt.source.builtin==="pathDistance"
      ? choicesFor(0,selectedChoice).some(path=>choicesFor(1,selectedChoice).some(point=>onPath(path,point)) &&
          choicesFor(2,selectedChoice).some(point=>onPath(path,point)))
      : (() => {
        const ordered=[...receipt.source.slots].sort((a,b)=>a.ordinal-b.ordinal);
        const tuple:Choice[]=[];
        const search=(index:number):boolean=>{
          if(index===ordered.length)return receipt.occurrences.every(occurrence=>{
            const key=measurementOccurrenceKey(occurrence);
            const entries=tuple.map(choice=>choice.get(key));
            return entries.every((entry):entry is OperandReceipt=>!!entry)&&
              checkedValueFromResolved(receipt.source,entries,operand=>valueFor(operand,occurrence.sourceOrder))!==null;
          });
          return choicesFor(ordered[index]!.ordinal,selectedChoice).some(choice=>{
            tuple[index]=choice;return search(index+1);
          });
        };
        return search(0);
      })();
    if(!feasible)continue;
    const occurrences=receipt.occurrences.map(occurrence=>({...occurrence,operands:[
      ...occurrence.operands.filter(operand=>operand.ordinal!==selected.ordinal),selectedChoice.get(measurementOccurrenceKey(occurrence))!
    ]}));
    const candidateIds=new Set(rows.map(row=>row.candidateId));
    let completion:DraftCompletionProposal<T>|undefined;
    if(occurrences.every(occurrence=>occurrence.operands.length===receipt.source.slots.length)){
      const complete:(T & {expectedValue:number})[]=[];
      for(const occurrence of occurrences){
        const expectedValue=checkedValue(receipt.source,occurrence.operands,prepared,evaluation,occurrence.sourceOrder);
        if(expectedValue!==null)complete.push({...occurrence,expectedValue});
      }
      if(complete.length!==occurrences.length)continue;
      completion={replacement:rows[0]!.replacement,ordinal:selected.ordinal,occurrences:complete,candidateIds};
    }
    result.set(key,{replacement:rows[0]!.replacement,ordinal:selected.ordinal,occurrences,candidateIds,...(completion?{completion}:{})});
  }
  return result;
};

/** Check that a second partial projection changed only the selected authored
 * operand, retained every fixed identity and withheld the same closure. */
export const measurementDraftTransitionMatches = (
  before:MeasurementDraftReceipt,proposal:MeasurementDraftProposal,after:MeasurementDraftReceipt,
  beforeEvaluation:EvaluationResult,afterEvaluation:EvaluationResult,equal:(a:unknown,b:unknown)=>boolean
):boolean => {
  if(proposal.completion || !equal(before.excludedStatementIds,after.excludedStatementIds) ||
    !measurementReplacementIdentityMatches(before,proposal,after))return false;
  return measurementDraftRetainedRuntimeMatches(beforeEvaluation,afterEvaluation,equal);
};

const parameterDraftOccurrenceMatches=(expected:RuntimeMeasurementTuple,actual:RuntimeMeasurementTuple)=>
  measurementOccurrenceKey(expected)===measurementOccurrenceKey(actual)&&sameOperandReceipts(expected.operands,actual.operands);
export const parameterMeasurementDraftTransitionMatches=(
  before:MeasurementDraftReceipt<RuntimeMeasurementTuple>,proposal:MeasurementDraftProposal<RuntimeMeasurementTuple>,
  after:MeasurementDraftReceipt<RuntimeMeasurementTuple>,beforeEvaluation:EvaluationResult,afterEvaluation:EvaluationResult,
  equal:(a:unknown,b:unknown)=>boolean
):boolean=>!proposal.completion&&equal(before.excludedStatementIds,after.excludedStatementIds)&&
  sameMeasurementSourceReplacement(before,proposal,after)&&proposal.occurrences.every(expected=>
    after.occurrences.filter(actual=>parameterDraftOccurrenceMatches(expected,actual)).length===1)&&
  measurementDraftRetainedRuntimeMatches(beforeEvaluation,afterEvaluation,equal);
export const parameterMeasurementDraftCompletionMatches=(
  before:MeasurementDraftReceipt<RuntimeMeasurementTuple>,proposal:DraftCompletionProposal<RuntimeMeasurementTuple>,
  after:ParameterMeasurementExecutionReceipt
):boolean=>sameMeasurementSourceReplacement(before,proposal,after)&&proposal.occurrences.every(expected=>
  after.occurrences.filter(actual=>parameterDraftOccurrenceMatches(expected,actual)&&
    Math.abs(expected.expectedValue-actual.expectedValue)<=1e-10).length===1);

/** Same private runtime frame when a typed source operand changes but its
 * owning expression is still withheld. */
export const measurementDraftRetainedRuntimeMatches=(
  beforeEvaluation:EvaluationResult,afterEvaluation:EvaluationResult,equal:(a:unknown,b:unknown)=>boolean
):boolean=>!beforeEvaluation.errors.length && !afterEvaluation.errors.length && !beforeEvaluation.geometryValueErrors?.length && !afterEvaluation.geometryValueErrors?.length &&
    equal(beforeEvaluation.computedGeometry,afterEvaluation.computedGeometry)&&
    equal(beforeEvaluation.preMutationGeometry,afterEvaluation.preMutationGeometry)&&
    equal(beforeEvaluation.consumedGeometryInputs,afterEvaluation.consumedGeometryInputs)&&
    equal(beforeEvaluation.transformationStageGeometry,afterEvaluation.transformationStageGeometry)&&
    equal(beforeEvaluation.computedGeometryValues,afterEvaluation.computedGeometryValues)&&
    equal(beforeEvaluation.computedScalarBindings,afterEvaluation.computedScalarBindings)&&
    equal(beforeEvaluation.effectiveVisibleElementIds,afterEvaluation.effectiveVisibleElementIds)&&
    equal(beforeEvaluation.effectiveEnabledElementIds,afterEvaluation.effectiveEnabledElementIds)&&
    equal(beforeEvaluation.evaluatedElementIds,afterEvaluation.evaluatedElementIds)&&
    equal(beforeEvaluation.conditionInactiveElementIds,afterEvaluation.conditionInactiveElementIds);

/** A release is a required publication, not merely permission for an extra
 * result row. The compiler's completed runtime plan supplies the census;
 * evaluator status/geometry rows must independently agree with that census. */
type ReleasedGeneratedRows=ReadonlyMap<string,NonNullable<EvaluationResult["forGroupGeneratedRows"]>[number]>;

const requiredReleasedPublicationsMatch = (
  completed:CompiledDslDocument,prepared:PreparedRustEvaluation,
  affected:NonNullable<ReturnType<typeof measurementAffectedRuntime>>,
  excludedOwner:(id:string)=>boolean,before:EvaluationResult,after:EvaluationResult,
  equal:(a:unknown,b:unknown)=>boolean, previewIds?: ReadonlySet<string>, generated?:ReleasedGeneratedRows
):boolean=>{
  if(!prepared.rustEligible || !completed.document || !after.evaluatedElementIds ||
    !after.effectiveEnabledElementIds || !after.effectiveVisibleElementIds)return false;
  const input=prepared.input;
  const elements=new Map(input.elements.map(element=>[element.id,element]));
  const gates=(input.propertyBindings??[]).filter(entry=>entry.parameterKey==="enabled"||entry.parameterKey==="visible");
  const released=input.elements.filter(element=>excludedOwner(element.id));
  if(released.some(element=>!affected.elements.has(element.id)))return false;
  const relevant=new Set<string>();
  const generatedTemplates=new Set([...generated?.values()??[]].map(row=>row.templateElementId));
  for(const {id} of released){
    if(generatedTemplates.has(id))continue;
    let element=elements.get(id);
    if(!element)return false;
    while(element){
      if(relevant.has(element.id))break;
      relevant.add(element.id);
      if(element.type==="forGroup")return false;
      if(!element.parentGroupId)break;
      element=elements.get(element.parentGroupId);
      if(!element)return false;
    }
  }
  // Gate expressions are evaluated by the existing typed property
  // materializer using the actual immutable native binding publications. A
  // deferred/mutable/dynamic binding without a linear version is not proof.
  const resolveBinding=(id:string):ScalarEvaluation=>{
    const binding=runtimeBindingPublicationPlan(completed,prepared,id);
    const actual=binding?.linear&&checkedScalarPublication(after.computedScalarBindings?.get(id),binding.declaredType,equal);
    if(actual)return actual;
    return {status:"error",type:{kind:"boolean"},issueCode:"missing-release-gate-binding"};
  };
  const gated=[];
  for(const element of input.elements){
    const entries=relevant.has(element.id)?gates.filter(gate=>gate.elementId===element.id):[];
    const materialized=materializePropertyBoundElement(element,entries,resolveBinding);
    if(!materialized.ok)return false;
    gated.push(materialized.element);
  }
  const activities=effectiveElementActivityById(gated,input.drawingModifiers);
  const geometryMatches=(id:string,value:ComputedGeometry|undefined)=>{
    const element=elements.get(id);
    return !!element && !!value && value.elementId===id && value.name===element.name &&
      (isPointElement(element) ? value.kind==="point"&&Number.isFinite(value.x)&&Number.isFinite(value.y) :
        element.type==="text"?value.kind==="text"&&typeof value.text==="string"&&Number.isFinite(value.fontSize)&&
          (value.anchor===null||Number.isFinite(value.anchor.x)&&Number.isFinite(value.anchor.y)):
        element.type==="image"?value.kind==="image"&&value.sourcePath===element.sourcePath&&
          Number.isFinite(value.origin.x)&&Number.isFinite(value.origin.y)&&Number.isFinite(value.angleDeg)&&
          [value.naturalWidthPx,value.naturalHeightPx,value.sourceDpi,value.targetPixelsPerMm,value.scale,value.widthMm,value.heightMm]
            .every(n=>Number.isFinite(n)&&n>0):
        isLineLikeElement(element)&&value.kind!=="point"&&value.kind!=="text"&&value.kind!=="image"&&Number.isFinite(value.length));
  };
  for(const {id} of released){
    const element=elements.get(id),activity=activities.get(id)?.activity;
    if(!element||!activity)return false;
    if(generatedTemplates.has(id)){
      // The caller has checked actual generated values, status and complete
      // occurrence roster against the independent frame. A loop template
      // must not itself acquire a second ordinary geometry publication.
      if(after.computedGeometry.has(id)||after.preMutationGeometry?.has(id))return false;
      continue;
    }
    // A retained conditional controller must publish the same proven branch
    // as the execution-only projection. A newly released controlling branch
    // requires a separate activation proof. Native visibility and condition
    // inactivity are independent receipts (inactive children may be visible).
    let inactive=false;
    for(let child=element;child.parentGroupId;){
      const parent=elements.get(child.parentGroupId);
      if(!parent)return false;
      if(parent.type==="conditionalGroup"){
        const prior=before.conditionEvaluationTraces?.get(parent.id);
        const next=after.conditionEvaluationTraces?.get(parent.id);
        if(!prior||!next||!equal(prior,next)||prior.finalEvaluation.status!=="ok"||prior.finalEvaluation.value.kind!=="boolean")return false;
        if((child.conditionalBranch??"then")!==(prior.finalEvaluation.value.value?"then":"else"))inactive=true;
      }
      child=parent;
    }
    const enabled=activityAllowsEvaluation(activity)&&!inactive;
    if(!after.evaluatedElementIds.has(id)||!after.conditionInactiveElementIds||after.conditionInactiveElementIds.has(id)!==inactive ||
       after.effectiveEnabledElementIds.has(id)!==enabled ||
       after.effectiveVisibleElementIds.has(id)!==activityAllowsDrawing(activity))return false;
    const geometry=after.computedGeometry.get(id),capture=after.preMutationGeometry?.get(id);
    if(previewIds?.has(id)){
      if(element.type!=="symmetricCopyLine" || geometry || capture || after.mirrorCopyPreviews?.has(id)!==enabled)return false;
      continue;
    }
    if(!enabled){if(geometry||capture)return false;continue;}
    // Runtime containers have a required activity receipt but no drawable.
    if(element.type==="moduleInstance"||element.type==="group"){if(geometry||capture)return false;continue;}
    if(!geometryMatches(id,geometry)||!geometryMatches(id,capture))return false;
    const plans=completed.typedDependencyGraph?.transformationPlans.filter(plan=>plan.ownerIds.includes(id))??[];
    if(!plans.length&&!equal(geometry,capture))return false;
  }
  for(const id of affected.bindings){
    if(before.computedScalarBindings?.has(id))continue;
    const binding=runtimeBindingPublicationPlan(completed,prepared,id);
    if(!binding)return false;
    if(!checkedScalarPublication(after.computedScalarBindings?.get(id),binding.declaredType,equal))return false;
  }
  for(const id of affected.values){
    const entry=input.geometryValueProgram?.find(entry=>geometryValueOccurrenceKey(entry.occurrence)===id);
    if(!entry)return false;
    const key=geometryValueOccurrenceKey(entry.occurrence);
    if(before.computedGeometryValues?.has(key))continue;
    const actual=after.computedGeometryValues?.get(key);
    if(entry.lazy||!actual||!equal(actual.occurrence,entry.occurrence)||
       (entry.declaredInterfaceType==="point")!==(actual.value.kind==="point"))return false;
  }
  for(const plan of completed.typedDependencyGraph?.transformationPlans??[]){
    for(const stage of plan.outputStages){
      const key=transformationStageKey(stage.ownerId,stage.occurrenceIndex,stage.stagePath);
      if(!affected.stages.has(key)||before.transformationStageGeometry?.has(key))continue;
      if(!geometryMatches(stage.ownerId,runtimeGeometryStagePublication(after,stage.ownerId,stage.stagePath,stage.occurrenceIndex)))return false;
    }
  }
  return true;
};

/** Completing the last hole may release only the authored withheld closure
 * independently reached from the real completed scalar bindings. Retained
 * geometry and values cannot change during that release. */
const draftReleaseRetentionMatches=(
  previous:{excludedStatementIds:ReadonlySet<string>;stageIdentity?:ReadonlyMap<string,string>},
  beforeEvaluation:EvaluationResult,completed:CompiledDslDocument,
  affected:NonNullable<ReturnType<typeof affectedRuntimeFromSeeds>>,prepared:PreparedRustEvaluation,after:EvaluationResult,
  equal:(a:unknown,b:unknown)=>boolean, previewIds?: ReadonlySet<string>,
  retainedChange?: {before:NonNullable<ReturnType<typeof affectedRuntimeFromSeeds>>;after:NonNullable<ReturnType<typeof affectedRuntimeFromSeeds>>},
  releasedRuntimeIds?:ReadonlySet<string>, generated?:ReleasedGeneratedRows
):boolean=>{
  if(!completed.statementMap||beforeEvaluation.errors.length||after.errors.length||
     beforeEvaluation.geometryValueErrors?.length||after.geometryValueErrors?.length)return false;
  const excludedOwner=(id:string)=>{
    const owner=sourceOwnerForRuntimeElementId({...completed,statementMap:completed.statementMap!},id);
    return releasedRuntimeIds?.has(id)||!!owner&&previous.excludedStatementIds.has(owner.sourceStatementId);
  };
  const releasedElement=(id:string)=>{const template=generated?.get(id)?.templateElementId??id;return affected.elements.has(template)&&excludedOwner(template);};
  const retain=<K extends string,V>(old:ReadonlyMap<K,V>|undefined,next:ReadonlyMap<K,V>|undefined,
    release:(key:K)=>boolean,change:(key:K)=>boolean=()=>false)=>{
    if(!next)return !old;
    return [...old??[]].every(([key,value])=>next.has(key)&&(change(key)||equal(value,next.get(key))))&&
      [...next.keys()].every(key=>!!old?.has(key)||release(key));
  };
  const retainSet=(old:ReadonlySet<string>|undefined,next:ReadonlySet<string>|undefined)=>{
    if(!old||!next)return old===next;
    return [...old].every(id=>next.has(id))&&[...next].every(id=>old.has(id)||releasedElement(id));
  };
  const changed=(kind:"elements"|"bindings"|"values",id:string)=>!!retainedChange?.before[kind].has(id)&&retainedChange.after[kind].has(id);
  let retainedStages:boolean;
  if(previous.stageIdentity){
    const finalIdentity=canonicalTransformationStageIdentity(completed);
    if(!finalIdentity)return false;
    const project=(map:EvaluationResult["transformationStageGeometry"],identity:ReadonlyMap<string,string>)=>{
      if(!map)return null;
      const result=new Map<string,ComputedGeometry>();
      for(const [key,value] of map){
        const canonical=identity.get(key);
        if(!canonical||result.has(canonical))return null;
        result.set(canonical,value);
      }
      return result;
    };
    const old=project(beforeEvaluation.transformationStageGeometry,previous.stageIdentity),next=project(after.transformationStageGeometry,finalIdentity);
    const allowed=new Set([...affected.stages].map(key=>finalIdentity.get(key)).filter((key):key is string=>!!key));
    retainedStages=!!old&&!!next&&retain(old,next,key=>allowed.has(key));
  }else retainedStages=retain(beforeEvaluation.transformationStageGeometry,after.transformationStageGeometry,key=>affected.stages.has(key));
  return retainedStages&&requiredReleasedPublicationsMatch(completed,prepared,affected,excludedOwner,beforeEvaluation,after,equal,previewIds,generated)&&
    retain(beforeEvaluation.computedGeometry,after.computedGeometry,releasedElement,key=>changed("elements",key))&&
    retain(beforeEvaluation.preMutationGeometry,after.preMutationGeometry,releasedElement,key=>changed("elements",key))&&
    retain(beforeEvaluation.consumedGeometryInputs,after.consumedGeometryInputs,releasedElement,key=>changed("elements",key))&&
    retain(beforeEvaluation.computedGeometryValues,after.computedGeometryValues,key=>affected.values.has(key),key=>changed("values",key))&&
    retain(beforeEvaluation.computedScalarBindings,after.computedScalarBindings,key=>affected.bindings.has(key),key=>changed("bindings",key))&&
    retainSet(beforeEvaluation.evaluatedElementIds,after.evaluatedElementIds)&&
    retainSet(beforeEvaluation.effectiveEnabledElementIds,after.effectiveEnabledElementIds)&&
    retainSet(beforeEvaluation.effectiveVisibleElementIds,after.effectiveVisibleElementIds)&&
    retainSet(beforeEvaluation.conditionInactiveElementIds,after.conditionInactiveElementIds);
};


export const measurementDraftCompletionRetentionMatches = (
  before:MeasurementDraftReceipt,beforeEvaluation:EvaluationResult,
  completed:CompiledDslDocument,receipt:MeasurementExecutionReceipt,prepared:PreparedRustEvaluation,after:EvaluationResult,
  equal:(a:unknown,b:unknown)=>boolean
):boolean=>{
  const affected=measurementAffectedRuntime(completed,receipt);
  return !!affected&&draftReleaseRetentionMatches(before,beforeEvaluation,completed,affected,prepared,after,equal);
};

/** A different obligation can release its static owner while the exact
 * measurement remains unpublished. Reuse the same required publication and
 * retained-result census from canonical runtime seeds, never native claims. */
export const releasedDraftPublicationsMatch=(
  beforeCompiled:CompiledDslDocument,beforeExcluded:ReadonlySet<string>,before:EvaluationResult,
  completed:CompiledDslDocument,afterExcluded:ReadonlySet<string>,prepared:PreparedRustEvaluation,after:EvaluationResult,
  equal:(a:unknown,b:unknown)=>boolean, previewIds?: ReadonlySet<string>,
  retainedChange?: {before:NonNullable<ReturnType<typeof affectedRuntimeFromSeeds>>;after:NonNullable<ReturnType<typeof affectedRuntimeFromSeeds>>},
  releasedRuntimeIds?:ReadonlySet<string>, authoredCompleted:CompiledDslDocument=completed, independentGeneratedFrame=false
):boolean=>{
  if(!beforeCompiled.document||!completed.document||!completed.statementMap||
     [...afterExcluded].some(id=>!beforeExcluded.has(id)))return false;
  const releasedSourceIds=new Set([...beforeExcluded].filter(id=>!afterExcluded.has(id)));
  const ownerFor=(id:string)=>sourceOwnerForRuntimeElementId({...completed,statementMap:completed.statementMap!},id);
  const released=completed.document.elements.filter(element=>{
    const owner=ownerFor(element.id);
    return releasedRuntimeIds?.has(element.id)||!!owner&&releasedSourceIds.has(owner.sourceStatementId);
  });
  if(released.some(element=>!prepared.input.elements.some(candidate=>candidate.id===element.id)))return false;
  const pureValues=new Map<string,readonly string[]>();
  for(const id of releasedSourceIds){
    const index=completed.statementMap.statementIndexByStatementId?.get(id);
    const statement=index===undefined?undefined:completed.statements[index];
    if(statement?.kind!=="typedDeclaration"||!["point","line","path"].some(type=>statement.valueType?.kind===type))continue;
    const keys=authoredImmutableValueKeys(completed,prepared,id,equal);
    if(!keys)return false;
    pureValues.set(id,keys);
  }
  const numericBindings:string[]=[];
  for(const id of releasedSourceIds){
    const index=completed.statementMap.statementIndexByStatementId?.get(id);
    const statement=index===undefined?undefined:completed.statements[index];
    if(statement?.kind!=="typedDeclaration"||statement.valueType?.kind!=="number")continue;
    const definition=completed.moduleSemanticAnalysis?.definitions.find(candidate=>
      candidate.localScalars.some(scalar=>scalar.statementId===id&&scalar.statementIndex===index));
    const bindings=definition?[...(completed.moduleMaterialization?.originByRuntimeElementId.values()??[])].filter(origin=>
      origin.kind==="moduleInstance"&&origin.moduleDefinitionIdentity?.documentId===completed.moduleRuntimeContext?.rootDocumentId&&
      origin.moduleDefinitionIdentity?.localIdentity===definition.statementId).flatMap(origin=>origin.runtimeInstancePath?
        [moduleScalarBindingIdFor(origin.runtimeInstancePath,definition.statementId,id)]:[]):[bindingIdForStableStatementId(id)];
    if(!bindings.length||bindings.some(key=>!runtimeBindingPublicationPlan(completed,prepared,key)?.linear))return false;
    numericBindings.push(...bindings);
  }
  if(!released.length&&!pureValues.size&&!numericBindings.length)return false;
  const values=ownedRuntimeValueSeeds(completed,prepared,released.filter(element=>{
    const owner=ownerFor(element.id);
    return !!owner&&releasedSourceIds.has(owner.sourceStatementId);
  }).map(element=>element.id),equal);
  if(!values)return false;
  const affected=affectedRuntimeFromSeeds(completed,{elements:released.map(element=>element.id),values:[...values,...[...pureValues.values()].flat()],bindings:numericBindings});
  if(!affected)return false;
  // Every released authored source owner must be represented by the new
  // executable graph. A scalar dependent reached through the ordinary
  // drawable is required independently of native results.
  for(const id of releasedSourceIds){
    const index=completed.statementMap.statementIndexByStatementId?.get(id);
    const statement=index===undefined?undefined:completed.statements[index];
    if(!statement)return false;
    if(statement.kind==="element"||statement.kind==="moduleInstance"){
      if(!released.some(element=>ownerFor(element.id)?.sourceStatementId===id))return false;
    }else if(statement.kind==="extract"){
      // The generated declaration head is a source-only namespace. Its
      // parser-owned member statements, not a fabricated head drawable,
      // provide the exact runtime release roster. A head is released only
      // when every part has a unique authored ordinal and the same concrete
      // occurrence roster (including previously retained members).
      const authoredIndex=authoredCompleted.statementMap?.statementIndexByStatementId?.get(id);
      const authoredHead=authoredIndex===undefined?undefined:authoredCompleted.statements[authoredIndex];
      const authoredIds=authoredCompleted.statementMap?.statementIdByStatementIndex;
      if(authoredHead?.kind!=="extract"||!authoredIds||authoredIndex===undefined)return false;
      const census=generatedMemberCensus(authoredCompleted.statements,authoredIds,authoredIndex);
      if(!census||census.id!==id)return false;
      let paths:ReadonlySet<string>|undefined,hasRelease=false;
      for(const member of census.members.values()){
        const memberId=member.id;
        const roster=new Set<string>();
        for(const element of completed.document.elements){
          const owner=ownerFor(element.id);
          if(owner?.sourceStatementId!==memberId)continue;
          if(owner.sourceDocumentId&&owner.sourceDocumentId!==completed.moduleRuntimeContext?.rootDocumentId)return false;
          const path=JSON.stringify(owner.origin?.runtimeInstancePath??[]);
          if(roster.has(path)||!prepared.input.elements.some(candidate=>candidate.id===element.id))return false;
          roster.add(path);
          if(releasedSourceIds.has(memberId))hasRelease=true;
          else if(!beforeCompiled.document.elements.some(previous=>previous.id===element.id))return false;
        }
        // The full authored head retains an unfinished member even when
        // the private execution projection has already released siblings.
        if(afterExcluded.has(memberId)){if(roster.size)return false;continue;}
        if(!roster.size||paths&&(paths.size!==roster.size||[...paths].some(path=>!roster.has(path))))return false;
        paths=roster;
      }
      if(!hasRelease)return false;
    }else if(statement.kind==="transformation"){
      // A recipe is not a drawable. Prove its actual compiled publication
      // roster by authored statement and concrete runtime owner, including
      // every released target and stage, rather than requiring a fake row.
      const recipes=completed.runtimeTransformationRecipes??completed.transformationRecipes??[];
      const matches=recipes.filter(recipe=>recipe.sourceStatementId===id);
      const identities=canonicalTransformationStageIdentity(completed);
      if(!matches.length||!identities)return false;
      const paths=new Set<string>(),releasedIds=new Set(released.map(element=>element.id));
      for(const recipe of matches){
        const path=recipe.runtimeInstancePath??[];
        const key=JSON.stringify(path);
        const plans=completed.typedDependencyGraph?.transformationPlans.filter(plan=>plan.recipeId===recipe.id)??[];
        const plan=plans[0];
        if(paths.has(key)||recipe.sourceStatementIndex!==index||recipe.construction!==statement.construction||
           !recipe.targets.length||plans.length!==1||!plan||plan.statementIndex!==index||
           plan.recipeIndex!==recipes.indexOf(recipe)||
           recipe.targets.some(target=>!releasedIds.has(target.ownerId)||!equal(ownerFor(target.ownerId)?.origin?.runtimeInstancePath??[],path))||
           !plan.outputStages.length||plan.outputStages.some(stage=>{
             const stageKey=transformationStageKey(stage.ownerId,stage.occurrenceIndex,stage.stagePath);
             return !releasedIds.has(stage.ownerId)||!affected.stages.has(stageKey)||!identities.has(stageKey);
           }))return false;
        paths.add(key);
      }
      const templateIds=new Set(matches.flatMap(recipe=>recipe.targets.map(target=>ownerFor(target.ownerId)?.sourceStatementId)));
      const expected=new Set(released.filter(element=>templateIds.has(ownerFor(element.id)?.sourceStatementId)).map(element=>
        JSON.stringify(ownerFor(element.id)?.origin?.runtimeInstancePath??[])));
      if(paths.size!==expected.size||[...expected].some(path=>!paths.has(path)))return false;
    }else if(pureValues.has(id)){
      if(!pureValues.get(id)?.every(key=>affected.values.has(key)))return false;
    }else if(statement.kind==="typedDeclaration"&&statement.valueType?.kind==="number"){
      const definition=completed.moduleSemanticAnalysis?.definitions.find(candidate=>
        candidate.localScalars.some(scalar=>scalar.statementId===id&&scalar.statementIndex===index));
      if(definition){
        const calls=[...(completed.moduleMaterialization?.originByRuntimeElementId.values()??[])].filter(origin=>
          origin.kind==="moduleInstance"&&origin.moduleDefinitionIdentity?.documentId===completed.moduleRuntimeContext?.rootDocumentId&&
          origin.moduleDefinitionIdentity?.localIdentity===definition.statementId);
        if(!calls.length||calls.some(origin=>!origin.runtimeInstancePath||
           !affected.bindings.has(moduleScalarBindingIdFor(origin.runtimeInstancePath,definition.statementId,id))))return false;
      }else if(!affected.bindings.has(bindingIdForStableStatementId(id)))return false;
    }else return false;
  }
  let generated:ReleasedGeneratedRows|undefined;
  if(independentGeneratedFrame){
    const oldRows=generatedOccurrenceTemplateIndex(beforeCompiled,before),newRows=generatedOccurrenceTemplateIndex(completed,after);
    if(!oldRows||!newRows||!equal(before.conditionEvaluationTraces,after.conditionEvaluationTraces))return false;
    const ids=new Set(released.map(element=>element.id));
    const releasedRows=new Map([...newRows].filter(([id,row])=>!oldRows.has(id)&&ids.has(row.templateElementId)));
    if(!equal([...oldRows],[...newRows].filter(([id])=>!releasedRows.has(id))))return false;
    generated=releasedRows;
  }
  // Anonymous recipe prefixes depend on physical statement positions.
  // The same canonical stage identity is required when a Module draft
  // omitted a preceding source statement, not just in the document root.
  const recipeBearing=!!(beforeCompiled.runtimeTransformationRecipes?.length||completed.runtimeTransformationRecipes?.length);
  const stageIdentity=!completed.moduleMaterialization||recipeBearing?canonicalTransformationStageIdentity(beforeCompiled):undefined;
  if((!completed.moduleMaterialization||recipeBearing)&&!stageIdentity)return false;
  return draftReleaseRetentionMatches({excludedStatementIds:releasedSourceIds,...(stageIdentity?{stageIdentity}:{})},
    before,completed,affected,prepared,after,equal,previewIds,retainedChange,releasedRuntimeIds,generated);
};
