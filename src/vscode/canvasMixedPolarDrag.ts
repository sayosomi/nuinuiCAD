import type { NumericBindingRuntimeEntry } from "../geometry/numericBindingRuntime";
import { sourceOwnerForRuntimeElementId, staticSourceOwnerForStatement, numericConstructionInputBindingIdFor, walkTypedDependencyPrerequisites, type CompiledDslDocument } from "@nuinuicad/nui-language";
import { geometryDragSourceProofFor } from "@nuinuicad/nui-language/document";
import { polarPointGeometryKernel } from "../geometry/geometryValueKernels";
import type { MixedPolarDragConstraint } from "../model/mixedPolarDrag";
import type { CadElement, EvaluationResult } from "../types/geometry";

const bareName = /^[\p{L}_][\p{L}\p{N}_]*$/u;

export type MixedPolarInputInvariantProof = {
  elementId:string;sourceStatementId:string;originId:string;freeKey:"distance"|"angleDeg";
};

/** The complete compiler graph is the authority; the saved-graph Host
 * transports this narrow identity proof rather than reconstructing graph
 * dependencies in the Webview. */
export const mixedPolarInputInvariantFor=(compiled:CompiledDslDocument,point:CadElement):MixedPolarInputInvariantProof|null=>{
  if(point.type!=="polarOffsetPoint"||point.fromPoint?.mode!=="reference"||!compiled.statementMap)return null;
  const angleLiteral=typeof point.angleDeg==="number",distanceLiteral=typeof point.distance==="number";
  if(angleLiteral===distanceLiteral)return null;
  const owner=sourceOwnerForRuntimeElementId({...compiled,statementMap:compiled.statementMap},point.id);
  if(owner?.kind!=="ordinary"||owner.source?.kind==="dependency-saved")return null;
  const freeKey=angleLiteral?"angleDeg":"distance",originId=point.fromPoint.pointId;
  // Only one operand is a literal; every numeric dependency of the point
  // belongs to the fixed operand or the origin. The editable #input value
  // is exposed under its canonical compiler backing identity when read.
  // Follow all possibly selected branches: an inactive dynamic branch can
  // become active while the free operand changes.
  const graph=compiled.typedDependencyGraph;
  const freeBindingId=numericConstructionInputBindingIdFor(owner.sourceStatementId,freeKey);
  if(!graph||!graph.directByEndpointId.has(`element:${point.id}`))return null;
  const prerequisites=walkTypedDependencyPrerequisites(graph,[`element:${point.id}`,`element:${originId}`],
    edge=>edge.reason?"reject":edge.activation?.guards.some(guard=>guard.staticSelection==="unselected")?"skip":"follow");
  if(prerequisites.status!=="reached"||prerequisites.endpointIds.has(`binding:${freeBindingId}`)||
    prerequisites.reached.some(endpoint=>endpoint.kind==="version"&&endpoint.bindingId===freeBindingId))return null;
  return {elementId:point.id,sourceStatementId:owner.sourceStatementId,originId,freeKey};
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

  const ownerDocument = { ...compiled, statementMap: map };
  const sourceOf = (id: string) => {
    const owner = sourceOwnerForRuntimeElementId(ownerDocument, id);
    if (owner?.kind !== "ordinary" || owner.source?.kind === "dependency-saved") return null;
    const statement = compiled.statements[owner.sourceStatementIndex];
    return statement?.kind === "element" && !statement.extractPart &&
      statement.sourceRevision === map.sourceRevision &&
      map.elementIdByStatementIndex.get(owner.sourceStatementIndex) === id
      ? { statement, index: owner.sourceStatementIndex, statementId: owner.sourceStatementId } : null;
  };
  const target = sourceOf(point.id);
  if (target?.statement.construction !== "polar") return null;
  const scope = target.statement.enclosing;
  const namespace = compiled.namespaceTransition ? compiled.sourceLexicalNamespace : undefined;
  const targetScope = namespace?.scopeIndex.scopeOfStatement.get(target.index);
  if (namespace) {
    // An ordinary root-owned Source declaration can live at any named lexical
    // depth. The shared static owner rejects dynamic/control/module scopes.
    if (!targetScope || staticSourceOwnerForStatement(namespace, target.index)?.boundary.kind !== "root") return null;
  } else if (scope) {
    const group = compiled.statements[scope.statementIndex];
    if (scope.branch !== "then" || group?.kind !== "group" || group.enclosing) return null;
  }
  const sameScope = (id: string) => {
    const source = sourceOf(id);
    if (!source) return null;
    if (namespace) return namespace.scopeIndex.scopeOfStatement.get(source.index) === targetScope ? source : null;
    return source.statement.enclosing?.statementIndex === scope?.statementIndex &&
      source.statement.enclosing?.branch === scope?.branch ? source : null;
  };
  const namedPoint = (id: string) => {
    const source = sameScope(id);
    const geometry = evaluation.computedGeometry.get(id);
    return source?.statement.category === "point" && geometry?.kind === "point" && geometry.name &&
      Number.isFinite(geometry.x) && Number.isFinite(geometry.y) ? geometry : null;
  };
  const attr = (name: string) => {
    const matches = target.statement.attrs.filter(attribute => attribute.key === name);
    const value = matches.length === 1 ? matches[0] : undefined;
    return value?.physicalSpan?.sourceRevision === map.sourceRevision &&
      value.physicalSpan.segments.length > 0 ? value.value : undefined;
  };

  const originId=point.fromPoint.pointId;
  const origin = namedPoint(originId);
  const start = namedPoint(point.id);
  if (!origin || !start || !bareName.test(attr("from") ?? "") || attr("from") !== origin.name) return null;
  const fixed = typeof point.angleDeg === "number" ? "distance" : "angle";
  const freeKey = fixed === "angle" ? "distance" : "angleDeg";
  const fixedKey = fixed === "angle" ? "angleDeg" : "distance";
  const initialValue = point[freeKey];
  const fixedInput = point[fixedKey];
  const fixedText = attr(fixed);
  if (typeof initialValue !== "number" || !Number.isFinite(initialValue) || fixed === "angle" && initialValue <= 0 ||
      !attr(fixed === "angle" ? "distance" : "angle") ||
      !geometryDragSourceProofFor(compiled, "module")(point, [freeKey]) ||
      typeof fixedInput !== "object" || fixedInput.kind !== "expression" || !fixedText) return null;

  const graphEntries = graphBindings?.filter(entry => entry.elementId === point.id && entry.parameterKey === fixedKey);
  const binding = graphBindings
    ? graphEntries?.length === 1 ? graphEntries[0] : undefined
    : compiled.numericBindings?.get(`${target.index}:${fixedKey}`);
  const expression = binding?.typedExpression;
  if (binding?.expression !== fixedInput.expression || expression?.type?.kind !== "number") return null;
  const invariantRows=graphInvariants?.filter(proof=>proof.elementId===point.id);
  const invariant = graphInvariants === undefined ? mixedPolarInputInvariantFor(compiled, point) :
    invariantRows?.length===1?invariantRows[0]:null;
  if (!invariant||invariant.sourceStatementId!==target.statementId||invariant.originId!==originId||invariant.freeKey!==freeKey) return null;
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
  if (fixed === "distance" && boundValue <= 0) return null;

  const distance = fixed === "distance" ? boundValue : initialValue;
  const angle = fixed === "angle" ? boundValue : initialValue;
  const expected = polarPointGeometryKernel(origin, angle, distance);
  if (!Number.isFinite(expected.x) || !Number.isFinite(expected.y) ||
      Math.hypot(expected.x - start.x, expected.y - start.y) > distance * 1e-10 ||
      (start.x === origin.x && start.y === origin.y)) return null;
  return fixed === "angle" ? { fixed, angleDeg: angle, origin, start, initialValue } :
    { fixed, distance, origin, start, initialValue };
};
