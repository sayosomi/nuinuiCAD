import { needsModuleDemandControls, verifyModuleDemandControls } from "./nativeModuleDemandCensus";
import { createModuleDemandExecution } from "./moduleDemandExecution";
import { nativeScalarFrameCensus } from "./nativeScalarFrameCensus";
import { isComputedGeometryValuePublicationShape, isMirrorCopyPreviewPublicationShape } from "./evaluationPayload";
import {
  effectiveEvaluationElementIds, effectiveDrawElementIds, effectiveDrawingModifierRuntimeById, runtimeElementPublicationContract,
  moduleDemandGraphWithTemporal, geometryValueOccurrenceKey, transformationStageKey, typedDependencyEndpointId, typedDependencyEdgeIsActive, typedDependencyControllerCandidates, checkRuntimeDependencyActivationSelections, typedDependencyScalarControllerBranch, scalarValueMatchesType, type ScalarEvaluation, type TypedScalarExpression, type ScalarExpressionType, type GeometryValueOccurrence, type RuntimeDrawablePublicationKind
} from "@nuinuicad/nui-language";
import type { LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { buildEvaluationOptions } from "./productionEvaluationContext";
import { prepareRustEvaluation, type PreparedRustEvaluation } from "./rustEvaluationRunner";
import type { EvaluationResult } from "./evaluationTypes";
import { equalFinite } from "./runtimePublicationEquality";
import { conditionTraceMatchesExpression } from "./runtimeConditionPublication";
import { resolveDocumentGeometryProperty, resolveDocumentGeometryTarget, resolveDependentStylePaint } from "./scalarProgramEvaluation";
import { evaluateTypedExpression, type ScalarEvaluationEnvironment } from "../scalars/expressionEvaluator";
import { forGroupTemplateDescendantIds } from "./forGroupExpansion";
import { nativeScalarCollectionCaptures } from "./nativeScalarCollectionCaptures";
import { nativeModuleParameterCensus } from "./nativeModuleParameterCensus";
import { nativeTransformationCensus } from "./nativeTransformationCensus";
import { nativeGeometryValueCensus, nativeGeometryControllerSelections } from "./nativeGeometryValueCensus";
import { nativeGeometryCarryCensus } from "./nativeGeometryCarryCensus";
import { nativeFrameLedger } from "./nativeFrameLedger";
import type { NativeScheduleReceipt } from "../node/nativeScheduleReceipt";
import { runtimeRangePublicationCensus } from "./runtimeRangePublicationCensus";
import { verifyRuntimePreviewCensus } from "./runtimePreviewCensus";
import { effectiveDrawingModifierResolutionsFromResult } from "../model/drawingModifierInspection";
import { checkedScalarPublication } from "./runtimePublicationOwners";

/** A compiler-projected static frame census. This deliberately does not
 * authorize edits or extrapolate across dynamic schedules. Later impact
 * proof owns conditional, generated, staged and scalar-history transitions.
 * Expected rows are derived from compiler input, never from native output. */
const issuedCensuses=new WeakMap<StaticCensus,StaticCensus>();
type StaticCensus = {
  readonly drawn: ReadonlyMap<string, readonly RuntimeDrawablePublicationKind[]>;
  readonly previews: ReadonlySet<string>;
  readonly values: ReadonlyMap<string,{ occurrence: GeometryValueOccurrence; interface: "point"|"line"|"path" }>;
  readonly calculationOnly?:ReadonlySet<string>;
  readonly unavailableCarries?:ReadonlyMap<string,ScalarEvaluation>;
  readonly publishedBindings?:ReadonlySet<string>;
  readonly sparseBindings?:ReadonlySet<string>;
  readonly omittedBindings?:ReadonlySet<string>;
  readonly evaluated: ReadonlySet<string>;
  readonly enabled?:ReadonlySet<string>;
  readonly inactive?:ReadonlySet<string>;
  readonly visible: ReadonlySet<string>;
  readonly instances: ReadonlyMap<string,ReadonlySet<string>>;
  readonly evaluationLimitIndex: number;
  readonly nativeScheduleCoverage?:true;
};
export type StaticRuntimeCensusResult =
  | {status:"static-census";census:StaticCensus}
  | {status:"input-mismatch"|"unsupported-runtime-control"|"ambiguous-compiler-publication"};

const compilerRuntimePublicationCensus = (compiled:LastGoodDslDocument,prepared:PreparedRustEvaluation,purpose?:"canvas-authoring",native?:EvaluationResult,nativeCustody=false,scheduleReceipt?:NativeScheduleReceipt):StaticRuntimeCensusResult => {
  const options=buildEvaluationOptions({
    compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex,purpose
  });
  const expected=prepareRustEvaluation(compiled.document.elements,options);
  if(!prepared.rustEligible||!expected.rustEligible||!equalFinite(expected.input,prepared.input))return {status:"input-mismatch"};
  const input=prepared.input;
  const templates=forGroupTemplateDescendantIds(input.elements);
  let demand:ReturnType<typeof createModuleDemandExecution>;
  try{
    if(options.calculationOnlyModuleIds?.size)demand=createModuleDemandExecution(options,compiled.document.elements);
  }catch{return {status:"ambiguous-compiler-publication"};}
  const generatedInstance=(id:string)=>templates.has(id)&&demand?.sparseInstanceIds.has(id)===true;
  const generatedBinding=(id:string)=>{
    const owner=demand?.bindingOwner(id);
    return owner!==undefined&&generatedInstance(owner)||demand?.frameBindingRequiresDemand(id)===true;
  };
  const ledger=scheduleReceipt&&nativeCustody?nativeFrameLedger(input,scheduleReceipt,compiled.bindingVersions,generatedBinding,native):undefined;
  if(scheduleReceipt&&(!ledger||!options.calculationOnlyModuleIds?.size&&scheduleReceipt.events.some(event=>event.kind==="moduleDemand")))return {status:"ambiguous-compiler-publication"};
  const unsupported=(input.evaluationLimitIndex??input.elements.length)!==input.elements.length||
     input.propertyBindings?.some(entry=>["activity","enabled","visible"].includes(entry.parameterKey))||
     !ledger&&input.geometryValueProgram?.some(entry=>entry.frameOwnerIds?.length||
       entry.occurrence.mappedMemberIndex!==undefined||entry.occurrence.runtimeGeneration!==undefined);
  const recipes=compiled.runtimeTransformationRecipes??compiled.transformationRecipes??[];
  const unsupportedStage=recipes.some(recipe=>!recipe.enabled||recipe.targets.some(target=>target.occurrenceIndex!==undefined));
  const legacyMutation=input.elements.some(element=>["edge","extendTrim","pathReverse","move","symmetricMove"].includes(element.type));
  const hasRangeLoops=input.elements.some(element=>element.type==="forGroup");
  const dynamicDemand=!!ledger&&needsModuleDemandControls(input);
  const controlled=dynamicDemand||hasRangeLoops||input.elements.some(element=>element.type==="conditionalGroup")||
    input.conditionExpressions?.length||input.bindingVersions?.conditionalOwners.length||
    input.geometryValueProgram?.some(entry=>entry.lazy);
  if(unsupported||controlled&&(!native||!ledger&&unsupportedStage||legacyMutation))return {status:"unsupported-runtime-control"};
  const elements=new Map(input.elements.map(element=>[element.id,element]));
  if(elements.size!==input.elements.length)return {status:"ambiguous-compiler-publication"};
  const evaluated=effectiveEvaluationElementIds(input.elements,input.drawingModifiers);
  let visible:ReadonlySet<string>=effectiveDrawElementIds(input.elements,input.drawingModifiers);
  let range:Extract<ReturnType<typeof runtimeRangePublicationCensus>,{status:"matched"}>|undefined;
  let enabled:ReadonlySet<string>=evaluated;
  // Reuse the compiler projection only. No geometry or scalar evaluation.
  // A dynamic selector needs additional evidence before it can justify omission.
  let calculationOnly:ReadonlySet<string>|undefined;
  let omittedBindings:ReadonlySet<string>|undefined;
  if(options.calculationOnlyModuleIds?.size){
    try{
      const projection=demand;
      if(!projection||!options.typedDependencyGraph||!dynamicDemand&&(input.conditionExpressions?.length||
         options.typedDependencyGraph.edges.some(edge=>edge.requiredness==="conditional"||edge.demandIndexAlternatives?.length)))
        return {status:"ambiguous-compiler-publication"};
      const scope=projection.calculationOnlyElementIds([]);
      calculationOnly=scope;
      if(!dynamicDemand&&[...projection.sparseInstanceIds].some(id=>templates.has(id)))
        return {status:"ambiguous-compiler-publication"};
      projection.refresh(compiled.document.elements,evaluated,templates,new Map(),new Map(),()=>true);
      if(!dynamicDemand&&projection.pendingIndices().length)return {status:"ambiguous-compiler-publication"};
      enabled=new Set([...evaluated].filter(id=>projection.allowsElement(id)));
      if(!dynamicDemand&&input.elements.some(element=>element.type==="forGroup"&&scope.has(element.id)&&enabled.has(element.id)))
        return {status:"ambiguous-compiler-publication"};
      visible=new Set([...visible].filter(id=>!scope.has(id)));
      omittedBindings=new Set([...projection.sparseBindingIds].filter(id=>!projection.allowsBinding(id)));
    }catch{return {status:"ambiguous-compiler-publication"};}
  }
  const unavailableCarries=new Map<string,ScalarEvaluation>();
  let publishedBindings:ReadonlySet<string>|undefined;
  let inactive:ReadonlySet<string>|undefined;
  let allowedValues=demand?new Set(options.geometryValueProgram?.filter(demand.allowsGeometryValue)
    .map(entry=>geometryValueOccurrenceKey(entry.occurrence))):undefined;
  let demandedValues:ReadonlySet<string>|undefined;
  let runtimeValueCensus:ReturnType<typeof nativeGeometryValueCensus>|undefined;
  if(controlled&&native){
    // A condition decision is a native receipt for one compiler-owned AST.
    // Its declared scope (not the result's own inactive roster) decides
    // which element, preview and instance publications must be present.
    const expressions=new Map((input.conditionExpressions??[]).map(row=>[row.elementId,row.expression]));
    if(expressions.size!==(input.conditionExpressions?.length??0)||
       [...expressions.keys()].some(id=>elements.get(id)?.type!=="conditionalGroup"))return {status:"ambiguous-compiler-publication"};
    // Read already-published values through the ordinary typed scalar
    // reader. No geometry creation or second geometry scheduler is run.
    let controls:Exclude<ReturnType<typeof verifyModuleDemandControls>,false>|undefined;
    let controlRows:readonly import("./evaluationTypes").ForGroupGeneratedRow[]|undefined;
    let resolveRows:(()=>typeof controlRows)|undefined;
    const geometry={get forGroupGeneratedRows(){return controlRows;},computedGeometry:native.computedGeometry,baseTransformationGeometry:native.preMutationGeometry,
      transformationStageGeometry:native.transformationStageGeometry,computedGeometryValues:native.computedGeometryValues,
      elementsById:elements,activities:new Map()};
    const lookupProperty:NonNullable<ScalarEvaluationEnvironment["lookupGeometryProperty"]>=node=>{
      if(node.forGroupOccurrenceTemplateElementId&&!controlRows)resolveRows?.();
      // The control receipt is checked against exact already-published
      // geometry and compiler-owned row identities, not a live read at the
      // target's own event position.
      return resolveDocumentGeometryProperty(geometry,node,node.targetSourceOrder??0,undefined,
        expression=>evaluateTypedExpression(expression,controlEnvironment),undefined,undefined,"verified-publication");
    };
    const environment:ScalarEvaluationEnvironment={lookupBinding:id=>native.computedScalarBindings?.get(id)??
      {status:"error",type:{kind:"number"},issueCode:"evaluation-binding-unavailable"},lookupGeometryProperty:lookupProperty,
      lookupGeometryTarget:target=>resolveDocumentGeometryTarget(geometry,target,0,undefined,"verified-publication")};
    // Resolve only scalar prerequisites *actually reached by control* from
    // their typed compiler initializers, with native geometry as leaf input.
    // A derived number in the response is not itself authority for deciding
    // which rows should exist. Memoize this scalar-only graph, and compare
    // discrete control decisions rather than unrelated numeric roundoff.
    const initializers=new Map<string,{initializer:TypedScalarExpression|undefined;type:ScalarExpressionType}>();
    if(input.bindingVersions){
      for(const row of compiled.bindingVersions?.versions??[]){
        if(ledger&&row.control.ownerChain.some(owner=>owner.kind==="forGroup"))continue;
        if((row.control.kind!=="linear"&&!ledger)||initializers.has(row.bindingId))return {status:"unsupported-runtime-control"};
        initializers.set(row.bindingId,{initializer:row.initializer,type:row.declaredType});
      }
    }else for(const row of input.scalarProgram?.statements??[]){
      if(ledger&&row.iterationOwnerBindingId)continue;
      if(row.kind!=="declare"||!row.declaration.declaredType||initializers.has(row.bindingId))return {status:"unsupported-runtime-control"};
      initializers.set(row.bindingId,{initializer:row.declaration.initializer,type:row.declaration.declaredType});
    }
    const scalarCaptures=ledger&&scheduleReceipt?nativeScalarCollectionCaptures(input,scheduleReceipt,ledger,environment):undefined;
    if(scalarCaptures&&scalarCaptures.status!=="matched")return {status:scalarCaptures.status==="unsupported"?"unsupported-runtime-control":"ambiguous-compiler-publication"};
    const controlValues=new Map<string,ScalarEvaluation>(),reading=new Set<string>();
    const lookupControlBinding=(id:string):ScalarEvaluation=>{
      const cached=controlValues.get(id)??ledger?.finalCarries.get(id);if(cached)return cached;
      const declaration=initializers.get(id);
      const unavailable:ScalarEvaluation={status:"error",type:declaration?.type??{kind:"number"},issueCode:"evaluation-binding-unavailable"};
      if(!declaration?.initializer||reading.has(id))return unavailable;
      reading.add(id);
      let value:ScalarEvaluation;
      try{
        const result=evaluateTypedExpression(declaration.initializer,controlEnvironment);
        value=result.status==="ok"&&scalarValueMatchesType(declaration.type,result.value)?{...result,type:declaration.type}:unavailable;
      }catch{value=unavailable;}finally{reading.delete(id);}
      controlValues.set(id,value);return value;
    };
    // Geometry leaves can control roster admission only with the genuine
    // current native wire receipt. An ordinary callback that supplies matching
    // result shape cannot authorize its own branch/loop membership. The old
    // independent witness remains for unproved geometry control.
    const controlEnvironment:ScalarEvaluationEnvironment={...(nativeCustody?environment:{}),...scalarCaptures?.collectionResolver?.environmentFor(0,new Map(),scalarCaptures.finalSnapshots),lookupBinding:lookupControlBinding};
    const controllerEvaluation=(expression:TypedScalarExpression)=>{
      try{return evaluateTypedExpression(expression,controlEnvironment);}catch{return undefined;}
    };
    const decisions=new Map<string,"then"|"else">();
    const missed=new Set<string>();
    const expectedTraceIds=new Set<string>();
    const visited=new Set<string>(),visiting=new Set<string>();
    let unsupportedCondition=false;
    const visit=(id:string):boolean=>{
      if(visited.has(id))return true;
      if(visiting.has(id))return false;
      const element=elements.get(id);if(!element)return false;
      visiting.add(id);
      if(element.parentGroupId){
        if(!visit(element.parentGroupId))return false;
        const parent=elements.get(element.parentGroupId);
        if(!parent)return false;
        if(missed.has(parent.id)||parent.type==="conditionalGroup"&&decisions.has(parent.id)&&decisions.get(parent.id)!==(element.conditionalBranch??"then"))missed.add(id);
      }
      if(element.type==="conditionalGroup"&&!missed.has(id)&&!templates.has(id)&&(!demand||demand.allowsElement(id))){
        if(!evaluated.has(id))return false;
        const expression=expressions.get(id),trace=native.conditionEvaluationTraces?.get(id);
        if(!expression||!trace)return false;
        const evaluatedCondition=controllerEvaluation(expression);
        if(!evaluatedCondition||evaluatedCondition.status!=="ok"){unsupportedCondition=true;return false;}
        if(!conditionTraceMatchesExpression(expression,trace,native.computedScalarBindings,lookupProperty)||
           !equalFinite(evaluatedCondition,trace.finalEvaluation)||trace.finalEvaluation.status!=="ok"||trace.finalEvaluation.value.kind!=="boolean")return false;
        decisions.set(id,trace.finalEvaluation.value.value?"then":"else");
        expectedTraceIds.add(id);
      }
      visiting.delete(id);visited.add(id);return true;
    };
    if([...elements.keys()].some(id=>!visit(id)))
      return {status:unsupportedCondition?"unsupported-runtime-control":"ambiguous-compiler-publication"};
    if(demand&&ledger&&scheduleReceipt){
      try{
        const rows=()=>{
          if(!controlRows){
            resolveRows=undefined;
            const roots=new Set([...evaluated].filter(id=>!missed.has(id)&&(templates.has(id)||demand!.allowsElement(id))));
            const expansion=runtimeRangePublicationCensus(input,native,controlEnvironment,roots,visible,compiled.scalarProgram,ledger,scalarCaptures,demand);
            if(expansion.status!=="matched")throw Error("Unverified demand frame");
            controlRows=expansion.rows;
          }
          return controlRows;
        };
        resolveRows=rows;
        const verified=verifyModuleDemandControls(demand,compiled,evaluated,templates,decisions,missed,ledger,scheduleReceipt,
          controlEnvironment,native.dependencyActivationSelections??new Map(),rows);
        if(!verified)return {status:"ambiguous-compiler-publication"};
        controls=verified;
        resolveRows=undefined;
      }catch{return {status:"ambiguous-compiler-publication"};}
      enabled=new Set([...evaluated].filter(id=>templates.has(id)||demand!.allowsElement(id)));
      omittedBindings=new Set([...demand.sparseBindingIds].filter(id=>!demand!.allowsBinding(id)));
      allowedValues=new Set(options.geometryValueProgram?.filter(demand.allowsGeometryValue).map(entry=>geometryValueOccurrenceKey(entry.occurrence)));
    }
    inactive=missed;
    enabled=new Set([...enabled].filter(id=>!missed.has(id)));
    const graph=compiled.typedDependencyGraph;
    if(!graph)return {status:"unsupported-runtime-control"};
    // For this independent census, prove the scalar roster from exact
    // compiler statements as well. A dynamic binding mutation frame has
    // separate execution semantics and is not guessed from the result.
    const scalarSeeds=new Set<string>();
    // Literal and exact discrete scalar declarations have an independent
    // source witness. Numeric computed values remain Rust-owned (as in the
    // prior schedule projection); do not compare cross-kernel rounding.
    const checkInitializer=(initializer:Parameters<typeof evaluateTypedExpression>[0]|undefined,actual:import("@nuinuicad/nui-language").ScalarEvaluation|undefined)=>{
      if(!initializer||actual?.status!=="ok")return "unsupported" as const;
      if(actual.value.kind==="number"&&initializer.kind!=="numberLiteral"&&initializer.kind!=="reference")return "match" as const;
      const expected=actual.value.kind==="number"?evaluateTypedExpression(initializer,environment):controllerEvaluation(initializer);
      if(!expected||expected.status!=="ok")return "unsupported" as const;
      return equalFinite(expected.value,actual.value)?"match" as const:"mismatch" as const;
    };
    // Ordinary caller frames select generated Module parameters independently
    // of root demand. The range census verifies their exact version slots.
    const versions=input.bindingVersions?.versions.filter(row=>typeof row.bindingId!=="string"||generatedBinding(row.bindingId)||!omittedBindings?.has(row.bindingId));
    if(versions){
      const canonicalVersions=compiled.bindingVersions?.versionsById;
      if(!canonicalVersions||versions.some(row=>typeof row.versionId!=="string"||row.kind!=="declare"||
        !canonicalVersions.has(row.versionId)||
        canonicalVersions.get(row.versionId)?.control.kind!=="linear"&&!ledger))
        return {status:"unsupported-runtime-control"};
      const localVersion=(id:string)=>canonicalVersions.get(id)?.control.ownerChain.some(owner=>owner.kind==="forGroup")===true;
      const versionIds=new Set(versions.flatMap(row=>typeof row.versionId==="string"&&(!localVersion(row.versionId)||ledger?.latestVersions.has(row.versionId))?[row.versionId]:[]));
      if(!equalFinite(versionIds,new Set(native.computedScalarBindingVersions?.keys()??[])))
        return {status:"ambiguous-compiler-publication"};
      for(const row of versions){
        if(typeof row.versionId!=="string"||typeof row.bindingId!=="string")return {status:"ambiguous-compiler-publication"};
        const canonical=canonicalVersions.get(row.versionId);
        const actual=native.computedScalarBindingVersions?.get(row.versionId);
        if(ledger&&localVersion(row.versionId)){
          if(!equalFinite(actual,ledger.latestVersions.get(row.versionId)))return {status:"ambiguous-compiler-publication"};
          continue;
        }
        if(canonical?.control.kind==="conditionalBranch"&&ledger){
          const owners=new Map(input.bindingVersions?.conditionalOwners.map(owner=>[owner.ownerStatementId,owner.elementId]));
          let active=true;
          for(const owner of canonical.control.ownerChain){
            if(owner.kind!=="conditionalBranch")return {status:"unsupported-runtime-control"};
            const id=owners.get(owner.ownerStatementId);
            if(!id)return {status:"ambiguous-compiler-publication"};
            const branch=decisions.get(id);
            if(branch!==owner.branch){active=false;break;}
          }
          if(!actual||actual.statementId!==row.statementId||actual.bindingId!==row.bindingId||
            native.computedScalarBindings?.has(row.bindingId))return {status:"ambiguous-compiler-publication"};
          if(active){
            if(actual.status!=="executed"||!checkedScalarPublication(actual.evaluation,canonical.declaredType))return {status:"ambiguous-compiler-publication"};
            const initializer=checkInitializer(canonical.initializer,actual.evaluation);
            if(initializer!=="match")return {status:initializer==="unsupported"?"unsupported-runtime-control":"ambiguous-compiler-publication"};
          }else if(actual.status!=="inactive-control"||actual.evaluation!==undefined)return {status:"ambiguous-compiler-publication"};
          continue;
        }
        if(canonical?.control.kind!=="linear")return {status:"unsupported-runtime-control"};
        if(!canonical||canonical.bindingId!==row.bindingId||!actual||actual.statementId!==row.statementId||actual.bindingId!==row.bindingId||
           actual.status!=="executed"||!checkedScalarPublication(actual.evaluation,canonical.declaredType)||
           scalarSeeds.has(row.bindingId)||!equalFinite(actual.evaluation,native.computedScalarBindings?.get(row.bindingId)))
          return {status:"ambiguous-compiler-publication"};
        const initializer=checkInitializer(canonical.initializer,actual.evaluation);
        if(initializer!=="match")return {status:initializer==="unsupported"?"unsupported-runtime-control":"ambiguous-compiler-publication"};
        scalarSeeds.add(row.bindingId);
      }
    }else{
      for(const row of input.scalarProgram?.statements??[]){
        if(ledger&&row.iterationOwnerBindingId)continue;
        if(omittedBindings?.has(row.bindingId))continue;
        if(row.kind!=="declare"||!row.declaration.declaredType||scalarSeeds.has(row.bindingId))
          return {status:"unsupported-runtime-control"};
        const actual=checkedScalarPublication(native.computedScalarBindings?.get(row.bindingId),row.declaration.declaredType);
        if(!actual)return {status:"ambiguous-compiler-publication"};
        const initializer=checkInitializer(row.declaration.initializer,actual);
        if(initializer!=="match")return {status:initializer==="unsupported"?"unsupported-runtime-control":"ambiguous-compiler-publication"};
        scalarSeeds.add(row.bindingId);
      }
    }
    for(const [id,value] of ledger?.finalCarries??[]){
      if(scalarSeeds.has(id)||!equalFinite(value,native.computedScalarBindings?.get(id)))return {status:"ambiguous-compiler-publication"};
      if(demand&&value.status==="error"&&value.issueCode==="evaluation-binding-unavailable"&&
        omittedBindings?.has(id))unavailableCarries.set(id,value);
      scalarSeeds.add(id);
    }
    publishedBindings=scalarSeeds;
    if(!equalFinite(scalarSeeds,new Set(native.computedScalarBindings?.keys()??[])))
      return {status:"ambiguous-compiler-publication"};
    if(hasRangeLoops){
      const expansion=runtimeRangePublicationCensus(input,native,controlEnvironment,enabled,visible,compiled.scalarProgram,ledger,scalarCaptures,demand);
      if(expansion.status!=="matched")return {status:expansion.status==="unsupported"?"unsupported-runtime-control":"ambiguous-compiler-publication"};
      range=expansion;
      if(controlRows&&!equalFinite(controlRows,range.rows))return {status:"ambiguous-compiler-publication"};
      controlRows=range.rows;
      if(demand){
        // Caller-local branches are resolved by ordinaryFrame from verified
        // iteration bindings. Keep each conjunction in its runtime invocation.
        for(const [key,branches] of range.callerBranches){
          if(!controls||controls.frames.has(key))return {status:"ambiguous-compiler-publication"};
          controls.frames.set(key,branches);
          for(const id of branches.keys())controls.controllerIds.add(id);
        }
        calculationOnly=demand.calculationOnlyElementIds(range.rows);
        const occurrences=new Map<string,string[]>();
        for(const row of range.rows){
          const ids=occurrences.get(row.templateElementId)??[];
          ids.push(row.generatedElementId);
          occurrences.set(row.templateElementId,ids);
        }
        for(const selected of demand.generatedSelections()){
          const id=occurrences.get(selected.templateElementId)?.[selected.selectedIndex];
          if(!id||!range.enabled.has(id))return {status:"ambiguous-compiler-publication"};
        }
      }
      enabled=range.enabled;visible=range.visible;
      for(const id of range.inactive)missed.add(id);
      for(const id of range.traceIds)expectedTraceIds.add(id);
    }
    if(!equalFinite(expectedTraceIds,new Set(native.conditionEvaluationTraces?.keys()??[])))return {status:"ambiguous-compiler-publication"};
    // Lazy immutable values are demanded by active authored readers, not
    // by an atomic Module-completion edge that inventories all descendants.
    // Walk the compiler's actual typed graph from the active elements and
    // eager value program. Native geometry does not enumerate its own roster.
    const activation=checkRuntimeDependencyActivationSelections(demand?moduleDemandGraphWithTemporal(graph):graph,native.dependencyActivationSelections??new Map<string,string>());
    if(activation.status!=="activation-census")return {status:"ambiguous-compiler-publication"};
    const selections=activation.selections;
    const frameSelections=ledger&&scheduleReceipt?nativeGeometryControllerSelections(input,scheduleReceipt):new Map<string,Set<string>>();
    // A conjunction of guards must hold in one verified occurrence. Never
    // combine opposite branches observed in different iterations.
    const edgeActive=(edge:Parameters<typeof typedDependencyEdgeIsActive>[0],frame?:{runtimeForGroupId:string;ordinal:number})=>{
      if(!edge.activation||!controls||!edge.activation.guards.some(g=>controls?.controllerIds.has(g.controllerId))){
        return typedDependencyEdgeIsActive(edge,selections)||edge.requiredness==="conditional"&&!!edge.activation&&
          edge.activation.guards.every(guard=>guard.staticSelection==="selected"||guard.staticSelection!=="unselected"&&
            (selections.get(guard.controllerId)===guard.branch||frameSelections.get(guard.controllerId)?.has(guard.branch)));
      }
      if(frame){
        const local=controls.frame(frame.runtimeForGroupId,frame.ordinal);
        return !!local&&typedDependencyEdgeIsActive(edge,new Map([...selections,...local]));
      }
      for(const local of controls.frames.values()){
        if(typedDependencyEdgeIsActive(edge,new Map([...selections,...local])))return true;
      }
      return false;
    };
    const inactiveInstancePaths=(input.moduleMaterialization?.instances??[]).filter(row=>missed.has(row.instanceId))
      .flatMap(row=>row.instancePath?[row.instancePath]:[]);
    const absentOccurrence=(entry:NonNullable<typeof input.geometryValueProgram>[number])=>
      inactiveInstancePaths.some(path=>path.length>0&&path.every((part,index)=>entry.occurrence.instancePath[index]===part));
    const demanded=new Set((input.geometryValueProgram??[]).filter(entry=>!entry.lazy&&!absentOccurrence(entry)&&(!allowedValues||allowedValues.has(geometryValueOccurrenceKey(entry.occurrence))))
      .map(entry=>geometryValueOccurrenceKey(entry.occurrence)));
    const pending=[...enabled].map(id=>"element:"+(range?.generated.get(id)?.id??id));
    for(const id of scalarSeeds)pending.push("binding:"+id);
    for(const id of demanded)pending.push("geometry-value:"+id);
    const seen=new Set<string>();
    while(pending.length){
      const id=pending.pop()!;if(seen.has(id))continue;seen.add(id);
      for(const edge of graph.directByEndpointId.get(id)??[]){
        if(edge.from.kind==="module-occurrence"||edge.from.kind==="element"&&missed.has(edge.from.id))continue;
        if(demand&&!demand.allowsEdge(edge)||!edgeActive(edge))continue;
        if(edge.reason)return {status:"unsupported-runtime-control"};
        if(edge.to.kind==="element"&&missed.has(edge.to.id))continue;
        if(edge.to.kind==="geometry-value")demanded.add(edge.to.id as ReturnType<typeof geometryValueOccurrenceKey>);
        pending.push(typedDependencyEndpointId(edge.to));
      }
    }
    for(const controller of typedDependencyControllerCandidates(graph,selections)){
      if(!seen.has(controller.sourceEndpointId))continue;
      const selected=selections.get(controller.controllerId);
      if(selected!==undefined){
        const evaluated=controller.expression&&controllerEvaluation(controller.expression);
        const branch=evaluated&&typedDependencyScalarControllerBranch(evaluated,controller.branches);
        if(!branch)return {status:"unsupported-runtime-control"};
        if(branch!==selected)return {status:"ambiguous-compiler-publication"};
        continue;
      }
      const guards=(graph.directByEndpointId.get(controller.sourceEndpointId)??[]).flatMap(edge=>
        edge.activation?.guards.filter(guard=>guard.controllerId===controller.controllerId)??[]);
      if(guards.some(guard=>!guard.staticSelection)&&!frameSelections.has(controller.controllerId)&&!controls?.controllerIds.has(controller.controllerId))return {status:"unsupported-runtime-control"};
    }
    demandedValues=demanded;
    if(ledger&&scheduleReceipt){
      const frameDemand=new Set<string>();
      const entriesByKey=new Map((input.geometryValueProgram??[]).map(entry=>[geometryValueOccurrenceKey(entry.occurrence),entry]));
      const owners=new Map(input.bindingVersions?.forGroupOwners.map(row=>[row.iterationBindingId,row.ownerStatementId]));
      const localDeclarations=new Map((input.scalarProgram?.statements??[]).filter(row=>row.iterationOwnerBindingId).map(row=>[row.bindingId,row]));
      const localVersionOwners=new Map((compiled.bindingVersions?.versions??[]).filter(row=>row.control.ownerChain.some(owner=>owner.kind==="forGroup")).map(row=>[row.bindingId,row]));
      // For each actual active reader frame, derive demanded immutable values
      // from compiler dependency edges, then select the nearest owning frame.
      // A single successful occurrence must not hide another frame's omission.
      for(const [reader,frame] of range?.frameByElementId??[]){
        if(!enabled.has(reader))continue;
        const invocation=ledger.byRuntime.get(frame.runtimeForGroupId),template=range?.generated.get(reader);
        if(!invocation||!template)return {status:"ambiguous-compiler-publication"};
        const stack=[`element:${template.id}`],visited=new Set<string>();
        const frameAncestors=[...invocation.enter.ancestorOccurrencePath,{templateForGroupId:invocation.enter.templateForGroupId,iterationIndex:frame.ordinal}];
        while(stack.length){
          const endpoint=stack.pop()!;if(visited.has(endpoint))continue;visited.add(endpoint);
          for(const edge of graph.directByEndpointId.get(endpoint)??[]){
            if(edge.from.kind==="module-occurrence"||!edgeActive(edge,frame))continue;
            if(edge.to.kind==="binding"){
              const declaration=localDeclarations.get(edge.to.id);
              if(declaration&&!input.bindingVersions){
                const actual=invocation.frames.get(frame.ordinal)?.locals.get(declaration.bindingId)?.at(-1);
                if(!actual||actual.transient||actual.evaluation.status!=="ok")return {status:"ambiguous-compiler-publication"};
              }else if(localVersionOwners.has(edge.to.id)&&input.bindingVersions){
                const owner=localVersionOwners.get(edge.to.id)!.control.ownerChain.filter(row=>row.kind==="forGroup").at(-1);
                // Ordered versions are already proven exactly once for every frame by nativeFrameLedger.
                if(!owner)return {status:"ambiguous-compiler-publication"};
              }
            }
            if(edge.to.kind==="geometry-value"){
              const entry=entriesByKey.get(edge.to.id as ReturnType<typeof geometryValueOccurrenceKey>);
              if(entry?.frameOwnerIds?.length){
                const candidates=[...ledger.byId.values()].filter(candidate=>{
                  const owner=owners.get(candidate.enter.iterationBindingId)??candidate.enter.templateForGroupId;
                  const path=candidate.enter.ancestorOccurrencePath;
                  return !!owner&&entry.frameOwnerIds!.includes(owner)&&path.length<frameAncestors.length&&
                    equalFinite(path,frameAncestors.slice(0,path.length))&&candidate.enter.templateForGroupId===frameAncestors[path.length]?.templateForGroupId;
                }).sort((a,b)=>b.enter.ancestorOccurrencePath.length-a.enter.ancestorOccurrencePath.length);
                const candidate=candidates[0];
                if(!candidate)return {status:"unsupported-runtime-control"};
                const ordinal=frameAncestors[candidate.enter.ancestorOccurrencePath.length]?.iterationIndex;
                if(ordinal===undefined)return {status:"ambiguous-compiler-publication"};
                frameDemand.add(JSON.stringify([candidate.enter.invocationId,ordinal,edge.to.id]));
              }
            }
            if(!edge.reason&&edge.to.kind!=="element"&&edge.to.kind!=="module-occurrence")stack.push(typedDependencyEndpointId(edge.to));
          }
        }
      }
      const scalarFrameCensus=nativeScalarFrameCensus(input,compiled.bindingVersions,ledger,range?.rows??[],native,controlEnvironment,scalarCaptures,demand);
      if(scalarFrameCensus!=="matched")return {status:scalarFrameCensus==="unsupported"?"unsupported-runtime-control":"ambiguous-compiler-publication"};
      const carryCensus=nativeGeometryCarryCensus(input,scheduleReceipt,ledger,range?.rows??[],native,controlEnvironment);
      if(typeof carryCensus==="string")return {status:carryCensus==="unsupported"?"unsupported-runtime-control":"ambiguous-compiler-publication"};
      runtimeValueCensus=nativeGeometryValueCensus(input,scheduleReceipt,ledger,demanded,inactiveInstancePaths,controlEnvironment,frameDemand,carryCensus.constructions);
      if(runtimeValueCensus.status!=="matched")return {status:runtimeValueCensus.status==="unsupported"?"unsupported-runtime-control":"ambiguous-compiler-publication"};
    }
    // The graph owns recorded checkpoints. The root final alias is served
    // by computedGeometry, never an additional published stage row.
    const guardReached=(recipe:typeof recipes[number])=>{
      for(const guard of recipe.runtimeConditionalGuards??[]){
        const branch=decisions.get(guard.controllerId);
        if(!branch)return false;
        if(branch!==guard.branch)return true; // skipped recipes publish unchanged checkpoints
      }
      return true;
    };
    let stageKeys:Set<string>;
    if(ledger&&scheduleReceipt){
      const stageCensus=nativeTransformationCensus({recipes,plans:graph.transformationPlans,receipt:scheduleReceipt,ledger,native,
        elements,generated:range?.generated??new Map(),rows:range?.rows??[],enabled,decisions});
      if(stageCensus.status!=="matched")return {status:stageCensus.status==="unsupported"?"unsupported-runtime-control":"ambiguous-compiler-publication"};
      stageKeys=new Set(stageCensus.stageOwners.keys());
    }else{
    if(graph.transformationPlans.length!==recipes.length||recipes.some(recipe=>!guardReached(recipe))||
      graph.transformationPlans.some((plan,index)=>plan.recipeId!==recipes[index]?.id||plan.ownerIds.some(id=>!enabled.has(id))))
      return {status:"unsupported-runtime-control"};
    const stages=new Map(graph.transformationPlans.flatMap(plan=>plan.outputStages.flatMap(stage=>
      stage.stagePath.length===1&&stage.stagePath[0]==="final"?[]:[[transformationStageKey(stage.ownerId,stage.occurrenceIndex,stage.stagePath),stage.ownerId] as const])));
    stageKeys=new Set(stages.keys());
    for(const [key,owner] of stages){
      const element=elements.get(owner),row=native.transformationStageGeometry?.get(key);
      if(!element||!row||row.elementId!==owner)return {status:"ambiguous-compiler-publication"};
      const contract=runtimeElementPublicationContract(element.type);
      if(contract.kind!=="drawable"||!contract.allowedKinds.includes(row.kind))return {status:"ambiguous-compiler-publication"};
    }
    }
    const preview=verifyRuntimePreviewCensus(input,native,enabled,ledger&&range?{generated:range.generated,frameByElementId:range.frameByElementId,ledger,environment:controlEnvironment}:undefined);
    if(preview==="unsupported")return {status:"unsupported-runtime-control"};
    if(preview==="mismatch")return {status:"ambiguous-compiler-publication"};
    const modifiers=new Map(effectiveDrawingModifierRuntimeById(input.elements,input.drawingModifiers));
    for(const row of range?.rows??[]){
      const template=modifiers.get(row.templateElementId);
      if(!template)return {status:"unsupported-runtime-control"};
      modifiers.set(row.generatedElementId,template);
    }
    const strokes=new Set([...modifiers].filter(([,row])=>row.hasModifier).map(([id])=>id));
    const resolutions=effectiveDrawingModifierResolutionsFromResult(native);
    if(!equalFinite(new Set(modifiers.keys()),new Set(resolutions.keys()))||
       !equalFinite(strokes,new Set(native.effectiveDrawingModifierStrokes?.keys()??[])))return {status:"ambiguous-compiler-publication"};
    const paintGeometry={...geometry,forGroupGeneratedRows:range?.rows,resolveEffectiveStyle:(id:string)=>modifiers.get(id),resolveStyleBinding:controlEnvironment.lookupBinding};
    for(const [id,expected] of modifiers){
      const actual=resolutions.get(id)!;
      for(const key of Object.keys(expected.resolution) as (keyof typeof expected.resolution)[]){
        let property=expected.resolution[key];
        if((key==="color"||key==="fill")&&expected.paintReads[key]&&
           (native.computedGeometry.has(id)||native.mirrorCopyPreviews?.has(id))){
          const selected=resolveDependentStylePaint({geometry:paintGeometry,sourceOrder:0,
            resolveOccurrenceIndex:expression=>evaluateTypedExpression(expression,controlEnvironment)},id,expected,key);
          if(!selected.ok)return {status:"unsupported-runtime-control"};
          if(key==="fill"||selected.paint&&selected.paint.kind!=="none")property={value:selected.paint,winner:selected.winner} as typeof property;
        }
        if(!equalFinite(property,actual[key]))return {status:"ambiguous-compiler-publication"};
      }
      const stroke=native.effectiveDrawingModifierStrokes?.get(id);
      if(stroke&&!equalFinite(stroke,{widthPx:actual.widthPx.value,style:actual.lineType.value,color:actual.color.value}))
        return {status:"ambiguous-compiler-publication"};
    }
    if(ledger){
      const parameterCensus=nativeModuleParameterCensus(input,range?.rows??[],native,enabled,controlEnvironment);
      if(parameterCensus!=="matched")return {status:parameterCensus==="unsupported"?"unsupported-runtime-control":"ambiguous-compiler-publication"};
    }
    if(!equalFinite(stageKeys,new Set(native.transformationStageGeometry?.keys()??[]))||
       native.geometryMutationExecutions?.length||!ledger&&native.moduleParameterOccurrences?.size||
       !range&&native.forGroupGeneratedRows?.length||native.inspectionResult||native.localLoopInspectionResult||
       native.generatedLegacyRangeInspectionResult||native.moduleLoopInspectionBatchResult)
      return {status:"ambiguous-compiler-publication"};
  }
  const drawn=new Map<string,readonly RuntimeDrawablePublicationKind[]>(),previews=new Set<string>();
  for(const element of input.elements){
    if(!enabled.has(element.id))continue;
    const contract=runtimeElementPublicationContract(element.type);
    if(contract.kind==="drawable")drawn.set(element.id,contract.allowedKinds);
    else if(contract.kind==="mirror-preview")previews.add(element.id);
  }
  for(const [id,element] of range?.generated??[]){
    if(!enabled.has(id))continue;
    const contract=runtimeElementPublicationContract(element.type);
    if(contract.kind==="drawable")drawn.set(id,contract.allowedKinds);
    else if(contract.kind==="mirror-preview")previews.add(id);
  }
  const values=runtimeValueCensus?.status==="matched"?runtimeValueCensus.values:new Map<string,{occurrence:GeometryValueOccurrence;interface:"point"|"line"|"path"}>();
  if(!runtimeValueCensus)for(const entry of input.geometryValueProgram??[]){
    const key=geometryValueOccurrenceKey(entry.occurrence);
    if(allowedValues&&!allowedValues.has(key))continue;
    if(demandedValues&&!demandedValues.has(key))continue;
    if(values.has(key))return {status:"ambiguous-compiler-publication"};
    values.set(key,{occurrence:entry.occurrence,interface:entry.declaredInterfaceType});
  }
  if(!runtimeValueCensus&&demandedValues&&values.size!==demandedValues.size)return {status:"ambiguous-compiler-publication"};
  const instances=new Map<string,ReadonlySet<string>>();
  for(const snapshot of input.moduleMaterialization?.instances??[]){
    if(instances.has(snapshot.instanceId)||elements.get(snapshot.instanceId)?.type!=="moduleInstance"||
       snapshot.descendantIds.some(id=>!elements.has(id))||new Set(snapshot.descendantIds).size!==snapshot.descendantIds.length){
      return {status:"ambiguous-compiler-publication"};
    }
    // Generated sparse calls publish their selected geometry, but never
    // capture a base snapshot for the shared instance template.
    if(!generatedInstance(snapshot.instanceId)&&!inactive?.has(snapshot.instanceId)&&(!demand||demand.requestsInstance(snapshot.instanceId))){
      const descendants=new Set(snapshot.descendantIds);
      instances.set(snapshot.instanceId,new Set([...snapshot.descendantIds.filter(id=>drawn.has(id)),
        ...[...range?.generated??[]].flatMap(([id,template])=>descendants.has(template.id)&&drawn.has(id)?[id]:[])]));
    }
  }
  const census:StaticCensus=Object.freeze({drawn,previews,values,evaluated,visible,instances,
    ...(inactive?{enabled,inactive}:{}),
    ...(calculationOnly?{calculationOnly,enabled,omittedBindings,sparseBindings:demand?.sparseBindingIds,publishedBindings,unavailableCarries}:{}),
    ...(controlled&&ledger?{nativeScheduleCoverage:true as const}:{}),evaluationLimitIndex:input.elements.length});
  issuedCensuses.set(census,structuredClone(census));
  return {status:"static-census",census};
};

export const staticRuntimePublicationCensus = (compiled:LastGoodDslDocument,prepared:PreparedRustEvaluation,purpose?:"canvas-authoring")=>
  compilerRuntimePublicationCensus(compiled,prepared,purpose);

/** Use the official native control receipts against the compiler roster.
 * Only supported, independently enumerated frame forms earn this proof. */
export const nativeRuntimePublicationCensus = (compiled:LastGoodDslDocument,prepared:PreparedRustEvaluation,native:EvaluationResult,purpose?:"canvas-authoring",nativeCustody=false,scheduleReceipt?:NativeScheduleReceipt)=>
  compilerRuntimePublicationCensus(compiled,prepared,purpose,native,nativeCustody,scheduleReceipt);

type CensusField = "computedScalarBindings"|"calculationOnlyElementIds"|"computedGeometry"|"preMutationGeometry"|"mirrorCopyPreviews"|"computedGeometryValues"|
  "evaluatedElementIds"|"effectiveEnabledElementIds"|"effectiveVisibleElementIds"|"instanceBaseGeometry"|
  "evaluationLimitIndex"|"errors";
export type StaticCensusCheck = {status:"static-census-matches"} | {status:"unissued-or-modified-census"} |
  {status:"missing-publication"|"unexpected-publication"|"publication-type-mismatch"|"evaluation-failed";field:CensusField;key?:string};

const keysMatch=(expected:ReadonlySet<string>|ReadonlyMap<string,unknown>,actual:ReadonlySet<string>|ReadonlyMap<string,unknown>|undefined,
  field:CensusField): StaticCensusCheck=>{
  for(const key of expected.keys())if(!actual?.has(key))return {status:"missing-publication",field,key};
  for(const key of actual?.keys()??[])if(!expected.has(key))return {status:"unexpected-publication",field,key};
  return {status:"static-census-matches"};
};

/** Exact required roster and interface evidence for the static channels
 * above. No arithmetic tolerance, no reliance on a result proving that its
 * own omitted occurrence was unnecessary. Does not prove scalar, stage or
 * operation-specific semantics. */
export const verifyStaticRuntimePublicationCensus = (census:StaticCensus,evaluation:EvaluationResult):StaticCensusCheck => {
  const original=issuedCensuses.get(census);
  if(!original||!equalFinite(original,census))return {status:"unissued-or-modified-census"};
  if(evaluation.errors.length||evaluation.geometryValueErrors?.length)return {status:"evaluation-failed",field:"errors"};
  if(evaluation.evaluationLimitIndex!==census.evaluationLimitIndex)return {status:"publication-type-mismatch",field:"evaluationLimitIndex"};
  for(const key of census.sparseBindings??[]){
    const expected=census.publishedBindings?.has(key)??!census.omittedBindings?.has(key);
    if(expected!==!!evaluation.computedScalarBindings?.has(key))
      return {status:expected?"missing-publication":"unexpected-publication",field:"computedScalarBindings",key};
  }
  for(const field of ["computedGeometry","preMutationGeometry"] as const){
    const table=evaluation[field];
    const check=keysMatch(census.drawn,table,field);if(check.status!=="static-census-matches")return check;
    for(const [id,kinds] of census.drawn){
      const row=table?.get(id);
      if(!row||row.elementId!==id||!kinds.includes(row.kind))return {status:"publication-type-mismatch",field,key:id};
    }
  }
  const channelPairs=[
    [census.previews,evaluation.mirrorCopyPreviews,"mirrorCopyPreviews"],
    [census.values,evaluation.computedGeometryValues,"computedGeometryValues"],
    [census.calculationOnly??new Set<string>(),evaluation.calculationOnlyElementIds,"calculationOnlyElementIds"],
    [census.evaluated,evaluation.evaluatedElementIds,"evaluatedElementIds"],
    [census.enabled??census.evaluated,evaluation.effectiveEnabledElementIds,"effectiveEnabledElementIds"],
    [census.visible,evaluation.effectiveVisibleElementIds,"effectiveVisibleElementIds"],
    [census.instances,evaluation.instanceBaseGeometry,"instanceBaseGeometry"]
  ] as const;
  for(const [expected,actual,field] of channelPairs){
    const check=keysMatch(expected,actual,field);if(check.status!=="static-census-matches")return check;
  }
  if(census.inactive&&!equalFinite(census.inactive,evaluation.conditionInactiveElementIds??new Set()))
    return {status:"publication-type-mismatch",field:"evaluatedElementIds"};
  for(const id of census.previews)if(!isMirrorCopyPreviewPublicationShape(evaluation.mirrorCopyPreviews?.get(id)))
    return {status:"publication-type-mismatch",field:"mirrorCopyPreviews",key:id};
  for(const [key,expected] of census.values){
    const value=evaluation.computedGeometryValues?.get(key as ReturnType<typeof geometryValueOccurrenceKey>);
    const kind=value?.value?.kind;
    const contract=runtimeElementPublicationContract(expected.interface==="point"?"materializedPoint":
      expected.interface==="line"?"materializedLine":"materializedPath");
    if(!value||!isComputedGeometryValuePublicationShape(value.value)||!equalFinite(value.occurrence,expected.occurrence)||contract.kind!=="drawable"||
       !kind||!contract.allowedKinds.includes(kind))return {status:"publication-type-mismatch",field:"computedGeometryValues",key};
  }
  for(const [instanceId,ids] of census.instances){
    const rows=evaluation.instanceBaseGeometry?.get(instanceId)??[];
    const rowIds=new Set(rows.map(row=>row.elementId));
    if(rowIds.size!==rows.length)return {status:"unexpected-publication",field:"instanceBaseGeometry",key:instanceId};
    const check=keysMatch(ids,rowIds,"instanceBaseGeometry");if(check.status!=="static-census-matches")return check;
    for(const row of rows)if(!census.drawn.get(row.elementId)?.includes(row.kind)){
      return {status:"publication-type-mismatch",field:"instanceBaseGeometry",key:row.elementId};
    }
  }
  return {status:"static-census-matches"};
};

/** In dynamic or diagnostic-bearing documents, the full static census is not
 * available. Independently require the unconditional compiler-owned root
 * drawable/preview subset. This deliberately does not claim a complete
 * dynamic schedule or infer generated membership from the native response. */
export const verifyUnconditionalRuntimePublicationSubset = (
  compiled:LastGoodDslDocument,prepared:PreparedRustEvaluation,evaluation:EvaluationResult
):boolean=>{
  const expected=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({
    compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex
  }));
  if(!prepared.rustEligible||!expected.rustEligible||!equalFinite(expected.input,prepared.input))return false;
  const input=prepared.input,limit=input.evaluationLimitIndex??input.elements.length;
  const active=effectiveEvaluationElementIds(input.elements,input.drawingModifiers);
  const diagnosed=new Set(evaluation.errors.map(row=>row.elementId));
  const dynamicActivity=new Set(input.propertyBindings?.filter(row=>["activity","enabled","visible"].includes(row.parameterKey)).map(row=>row.elementId));
  for(const element of input.elements.slice(0,limit)){
    if(element.parentGroupId||element.conditionalBranch||dynamicActivity.has(element.id)||!active.has(element.id))continue;
    const contract=runtimeElementPublicationContract(element.type);
    if(diagnosed.has(element.id))continue; // the caller independently retains attributable diagnostics
    if(contract.kind==="drawable"){
      for(const table of [evaluation.computedGeometry,evaluation.preMutationGeometry]){
        const row=table?.get(element.id);
        if(!row||row.elementId!==element.id||!contract.allowedKinds.includes(row.kind))return false;
      }
    }else if(contract.kind==="mirror-preview"&&!isMirrorCopyPreviewPublicationShape(evaluation.mirrorCopyPreviews?.get(element.id)))return false;
  }
  return true;
};

/** A generated occurrence is not merely a provenance row: whenever the
 * actual schedule reports that occurrence as evaluated, its compiler-owned
 * publication kind must be present in both corresponding live channels.
 * Callers separately validate the generated template and dynamic schedule. */
export const verifyGeneratedRuntimePublicationMembership=(evaluation:EvaluationResult):boolean=>{
  const diagnosed=new Set(evaluation.errors.map(issue=>issue.elementId));
  for(const row of evaluation.forGroupGeneratedRows??[]){
    const id=row.generatedElementId;
    if(diagnosed.has(id)||evaluation.conditionInactiveElementIds?.has(id)||
      (!evaluation.evaluatedElementIds?.has(id)&&!evaluation.effectiveEnabledElementIds?.has(id)))continue;
    const contract=runtimeElementPublicationContract(row.elementType);
    if(contract.kind==="drawable"){
      for(const table of [evaluation.computedGeometry,evaluation.preMutationGeometry]){
        const value=table?.get(id);
        if(!value||value.elementId!==id||!contract.allowedKinds.includes(value.kind))return false;
      }
    }else if(contract.kind==="mirror-preview"&&!isMirrorCopyPreviewPublicationShape(evaluation.mirrorCopyPreviews?.get(id)))return false;
  }
  return true;
};
