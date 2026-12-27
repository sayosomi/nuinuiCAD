import type { NumericBindingRuntimeEntry } from "../geometry/numericBindingRuntime";
import { sourceOwnerForRuntimeElementId, staticSourceOwnerForStatement, numericConstructionInputBindingIdFor, moduleNumericConstructionInputSlotIdFor, moduleScalarBindingIdFor, authoredRuntimeSourceOccurrences, exactMaterializedExecutionRoster, moduleDemandGraphWithTemporal, walkTypedValuePrerequisites, type CompiledDslDocument } from "@nuinuicad/nui-language";
import { geometryDragSourceProofFor } from "@nuinuicad/nui-language/document";
import { polarPointGeometryKernel } from "../geometry/geometryValueKernels";
import type { MixedPolarDragConstraint } from "../model/mixedPolarDrag";
import type { CadElement, EvaluationResult } from "../types/geometry";

export type MixedPolarInputInvariantProof = {
  elementId:string;sourceStatementId:string;ownerKind:"ordinary"|"moduleBody";originId:string;freeKey:"distance"|"angleDeg";
};

/** The complete compiler graph is the authority; the saved-graph Host
 * transports this narrow identity proof rather than reconstructing graph
 * dependencies in the Webview. */
export const mixedPolarInputInvariantFor=(compiled:CompiledDslDocument,point:CadElement):MixedPolarInputInvariantProof|null=>{
  if(point.type!=="polarOffsetPoint"||point.fromPoint?.mode!=="reference"||!compiled.statementMap)return null;
  const angleLiteral=typeof point.angleDeg==="number",distanceLiteral=typeof point.distance==="number";
  if(angleLiteral===distanceLiteral)return null;
  const owner=sourceOwnerForRuntimeElementId({...compiled,statementMap:compiled.statementMap},point.id);
  if(!owner||owner.kind==="moduleInstance"||owner.source?.kind==="dependency-saved")return null;
  const context=compiled.moduleRuntimeContext;
  if(owner.kind==="moduleBody"){
    const origin=owner.origin,materialization=compiled.moduleMaterialization;
    if(!origin||!materialization)return null;
    // The authored literal is shared by every materialized call. A Source
    // edit can affect only one actual occurrence under this drag contract.
    if(context){
      if(!context.valid||owner.sourceDocumentId!==context.rootDocumentId)return null;
      const occurrences=authoredRuntimeSourceOccurrences({...compiled,statementMap:compiled.statementMap},owner.sourceStatementIndex,context.rootDocumentId);
      if(occurrences?.length!==1||occurrences[0]?.owner.runtimeElementId!==point.id)return null;
    }else{
      if(compiled.statements.some(statement=>statement.kind==="import")||owner.sourceDocumentId!==undefined)return null;
      const rows=exactMaterializedExecutionRoster(materialization,entry=>entry.sourceStatementId===owner.sourceStatementId&&entry.moduleDefinitionStatementId===origin.moduleDefinitionStatementId);
      if(rows?.length!==1||rows[0]?.runtimeElementId!==point.id)return null;
    }
  }
  const freeKey=angleLiteral?"angleDeg":"distance",originId=point.fromPoint.pointId;
  // Only one operand is a literal; every numeric dependency of the point
  // belongs to the fixed operand or the origin. The editable #input value
  // is exposed under its canonical compiler backing identity when read.
  // Follow all possibly selected branches: an inactive dynamic branch can
  // become active while the free operand changes.
  const graph=compiled.typedDependencyGraph;
  const freeBindingId=owner.kind==="moduleBody"&&owner.origin?
    moduleScalarBindingIdFor(owner.origin.runtimeInstancePath??owner.origin.instancePath,owner.origin.moduleDefinitionStatementId,
      moduleNumericConstructionInputSlotIdFor(owner.sourceStatementId,freeKey)):
    numericConstructionInputBindingIdFor(owner.sourceStatementId,freeKey);
  if(!graph||!graph.directByEndpointId.has(`element:${point.id}`))return null;
  const prerequisites=walkTypedValuePrerequisites(moduleDemandGraphWithTemporal(graph),[`element:${point.id}`,`element:${originId}`],
    edge=>edge.reason?"reject":edge.activation?.guards.some(guard=>guard.staticSelection==="unselected")?"skip":"follow");
  if(prerequisites.status!=="reached"||prerequisites.endpointIds.has(`binding:${freeBindingId}`)||
    prerequisites.reached.some(endpoint=>endpoint.kind==="version"&&endpoint.bindingId===freeBindingId))return null;
  return {elementId:point.id,sourceStatementId:owner.sourceStatementId,ownerKind:owner.kind,originId,freeKey};
};

export const mixedPolarDragConstraintFor = (
  compiled: CompiledDslDocument,
  evaluation: EvaluationResult,
  point: Extract<CadElement, { type: "polarOffsetPoint" }>,
  graphBindings?: readonly NumericBindingRuntimeEntry[],
  graphInvariants?: readonly MixedPolarInputInvariantProof[]
): MixedPolarDragConstraint | null => {
  const map = compiled.statementMap;
  if (!map || map.sourceRevision !== compiled.spans.sourceMap.sourceRevision ||
      !point.name || point.fromPoint?.mode !== "reference" ||
      evaluation.errors.length || evaluation.geometryValueErrors?.length) return null;

  const owner=sourceOwnerForRuntimeElementId({...compiled,statementMap:map},point.id);
  if(!owner||owner.kind==="moduleInstance"||owner.source?.kind==="dependency-saved")return null;
  const statement=compiled.statements[owner.sourceStatementIndex];
  const target=statement?.kind==="element"&&!statement.extractPart&&statement.sourceRevision===map.sourceRevision&&
    map.statementIdByStatementIndex?.get(owner.sourceStatementIndex)===owner.sourceStatementId&&
    (owner.kind==="moduleBody"||map.elementIdByStatementIndex.get(owner.sourceStatementIndex)===point.id)?
    {statement,index:owner.sourceStatementIndex,statementId:owner.sourceStatementId}:null;
  if(target?.statement.construction!=="polar")return null;
  const namespace=compiled.sourceLexicalNamespace;
  const boundary=namespace&&staticSourceOwnerForStatement(namespace,target.index)?.boundary;
  if(owner.kind==="ordinary"?(boundary?.kind!=="root"&&boundary?.kind!=="example"):boundary?.kind!=="module")return null;
  const runtimePoint=(id:string)=>{
    const geometry=evaluation.computedGeometry.get(id);
    return geometry?.kind==="point"&&Number.isFinite(geometry.x)&&Number.isFinite(geometry.y)?geometry:null;
  };
  const attr = (name: string) => {
    const matches = target.statement.attrs.filter(attribute => attribute.key === name);
    const value = matches.length === 1 ? matches[0] : undefined;
    return value?.physicalSpan?.sourceRevision === map.sourceRevision &&
      value.physicalSpan.segments.length > 0 ? value.value : undefined;
  };

  const originId=point.fromPoint.pointId;
  const origin = runtimePoint(originId);
  const start = runtimePoint(point.id);
  if (!origin || !start || !attr("from")) return null;
  const fixed = typeof point.angleDeg === "number" ? "distance" : "angle";
  const freeKey = fixed === "angle" ? "distance" : "angleDeg";
  const fixedKey = fixed === "angle" ? "angleDeg" : "distance";
  const initialValue = point[freeKey];
  const fixedInput = point[fixedKey];
  const fixedText = attr(fixed);
  if (typeof initialValue !== "number" || !Number.isFinite(initialValue) ||
      !attr(fixed === "angle" ? "distance" : "angle") ||
      !geometryDragSourceProofFor(compiled, "module")(point, [freeKey]) ||
      typeof fixedInput !== "object" || fixedInput.kind !== "expression" || !fixedText) return null;

  const graphEntries = graphBindings?.filter(entry => entry.elementId === point.id && entry.parameterKey === fixedKey);
  const materializedEntries=compiled.materializedNumericBindings?.filter(row=>row.elementId===point.id&&row.binding.parameterKey===fixedKey);
  const binding = graphBindings
    ? graphEntries?.length === 1 ? graphEntries[0] : undefined
    : owner.kind==="moduleBody"?materializedEntries?.length===1?materializedEntries[0]?.binding:undefined:
      compiled.numericBindings?.get(`${target.index}:${fixedKey}`);
  const expression = binding?.typedExpression;
  if (binding?.expression !== fixedInput.expression || expression?.type?.kind !== "number") return null;
  const invariantRows=graphInvariants?.filter(proof=>proof.elementId===point.id);
  const invariant = graphInvariants === undefined ? mixedPolarInputInvariantFor(compiled, point) :
    invariantRows?.length===1?invariantRows[0]:null;
  if (!invariant||invariant.sourceStatementId!==target.statementId||invariant.ownerKind!==owner.kind||invariant.originId!==originId||invariant.freeKey!==freeKey) return null;
  // A fixed operand may be any compiled numeric expression. Only consume
  // the exact values receipted by the successful runtime kernel; do not
  // infer a value from the final coordinates or evaluate the expression again.
  const receipt = evaluation.consumedGeometryInputs?.get(point.id);
  if (receipt?.kind !== "polar" || receipt.elementId !== point.id || receipt.originElementId !== originId ||
      ![receipt.angleDeg,receipt.distance,receipt.origin.x,receipt.origin.y].every(Number.isFinite) ||
      receipt.origin.x !== origin.x || receipt.origin.y !== origin.y ||
      (fixed === "angle" ? receipt.distance : receipt.angleDeg) !== initialValue) return null;
  // The current drawable must still be the geometry that consumed these inputs.
  // A later processing operation can change a point without changing its ID.
  const processed = evaluation.geometryMutationExecutions?.some(row =>
    row.targetElementIds.includes(point.id) || row.targetElementIds.includes(originId));
  const originalPoint = evaluation.preMutationGeometry?.get(point.id);
  if (processed || (originalPoint && (originalPoint.kind !== "point" || originalPoint.x !== start.x || originalPoint.y !== start.y))) return null;
  const boundValue = fixed === "angle" ? receipt.angleDeg : receipt.distance;
  if (fixed === "distance" && boundValue === 0) return null;

  const distance = fixed === "distance" ? boundValue : initialValue;
  const angle = fixed === "angle" ? boundValue : initialValue;
  const expected = polarPointGeometryKernel(origin, angle, distance);
  if (!Number.isFinite(expected.x) || !Number.isFinite(expected.y) ||
      Math.hypot(expected.x - start.x, expected.y - start.y) > Math.abs(distance) * 1e-10) return null;
  return fixed === "angle" ? { fixed, angleDeg: angle, origin, start, initialValue } :
    { fixed, distance, origin, start, initialValue };
};
