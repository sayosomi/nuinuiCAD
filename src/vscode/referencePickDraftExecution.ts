import { isStaticNamedAuthoredScope, authoredReferenceSlotOwnerFor, isModuleGeometryInterfaceAssignable, moduleGeometryInterfaceTypeOfElement, parseDslSourceReferenceAt, resolveSourceLexicalPath, rootStageSlotForPick, typecheckScalarExpression } from "@nuinuicad/nui-language";
export { rootStageSlotForPick };
import type { CompiledDslDocument, DslReferencePickTarget } from "@nuinuicad/nui-language";
import { evaluateTypedExpression } from "../scalars/expressionEvaluator";
import { referencePickLiteralListSpellings } from "./referencePickProtocol";
import type { ElementId } from "../types/geometry";

export const ordinaryScopedPickSlotFor = (compiled: CompiledDslDocument, target: DslReferencePickTarget) =>
  compiled.graphUnassignedReferenceTargets?.get(target.sourceAnchor.statementIndex)?.find(slot =>
    (slot.ordinaryExampleCandidatesOnly && slot.authoredExampleStatementId || slot.coordinateDistanceFixedPointId) &&
    slot.range.from === target.range.from && slot.range.to === target.range.to);

export const ordinaryScopedPickOwnerForReference = (
  compiled: CompiledDslDocument, target: DslReferencePickTarget, spelling: string
): string | null => {
  const slot = ordinaryScopedPickSlotFor(compiled, target);
  const namespace = compiled.sourceLexicalNamespace;
  const parsed=parseDslSourceReferenceAt(spelling,0,spelling.length,{rolePostfix:compiled.stagedRootScalarReferenceRoles});
  if (!slot || !namespace || parsed.kind !== "valid" || parsed.end!==spelling.length||parsed.reference.occurrenceIndex !== null) return null;
  const resolved = resolveSourceLexicalPath(namespace, target.sourceAnchor.statementIndex, parsed.reference.path,
    { authoredRolePath: true });
  if (resolved.kind !== "resolved" || resolved.declaration.kind !== "geometry") return null;
  const coordinateReceiver = slot.structuredSlot?.field === "coordinateReceiver" || slot.structuredSlot?.field === "coordinateAngle" ||
    slot.structuredSlot?.field === "coordinateDistance";
  if (coordinateReceiver && (parsed.reference.property!==null || parsed.reference.path.absolute || parsed.reference.path.moduleBody ||
      parsed.reference.path.segments.length !== 1 || parsed.reference.postfix?.length)) return null;
  const id = resolved.declaration.statementId;
  const index = resolved.declaration.statementIndex;
  if (compiled.statementMap?.statementIdByStatementIndex?.get(index) !== id) return null;
  const owner = compiled.statements[index];
  if (owner?.kind !== "element" || owner.extractPart) return null;
  const actual=moduleGeometryInterfaceTypeOfElement(owner);
  const postfix=parsed.reference.postfix??[];
  const selector=postfix.length===1&&postfix[0]?.kind==="geometry"&&!postfix[0].optional?postfix[0].name:null;
  if(postfix.length&&!selector)return null;
  const property=selector??parsed.reference.property;
  const endpoint=property==="start"||property==="end";
  if((slot.role==="endpoint"&&!endpoint) ||
     (endpoint?(slot.geometryInterface!=="point"||actual!=="line"&&actual!=="path"):
      property!==null||!isModuleGeometryInterfaceAssignable(actual,slot.geometryInterface)&&!(target.copySource&&actual==="point")))return null;
  const consumer = compiled.statements[target.sourceAnchor.statementIndex];
  const parent = consumer?.enclosing;
  // A grouped segment end only accepts ordinary points from the exact same
  // innermost Group, both when listing candidates and on confirmation.
  if (consumer?.kind === "element" && consumer.construction === "segment" &&
      slot.label === "end" && parent?.branch === "then" &&
      isStaticNamedAuthoredScope(compiled.statements[parent.statementIndex]) &&
      (owner.exported || owner.enclosing?.branch !== "then" ||
        owner.enclosing.statementIndex !== parent.statementIndex)) return null;
  let enclosing = owner.enclosing;
  if (coordinateReceiver && (!owner.nameSpan || owner.exported ||
      enclosing?.statementIndex !== parent?.statementIndex || id === target.sourceAnchor.statementId ||
      compiled.unassignedReferenceDraft?.excludedStatementIds.has(id))) return null;
  // The ordinary candidate's authored owner is the same canonical scope
  // used to admit its target and independently confirm its native edit.
  // Legacy coordinate/measurement receivers keep their distinct proof.
  if(!coordinateReceiver){
    const scope=authoredReferenceSlotOwnerFor(compiled.statements,owner,true);
    return scope?.kind==="example"&&compiled.statementMap?.statementIdByStatementIndex?.get(scope.exampleIndex)===slot.authoredExampleStatementId?id:null;
  }
  while (enclosing?.branch === "then" && isStaticNamedAuthoredScope(compiled.statements[enclosing.statementIndex])) {
    enclosing = compiled.statements[enclosing.statementIndex]?.enclosing;
  }
  if (slot.coordinateDistanceFixedPointId && !slot.authoredExampleStatementId) return enclosing ? null : id;
  if (enclosing?.branch !== "then" || compiled.statements[enclosing.statementIndex]?.kind !== "example" ||
      compiled.statementMap?.statementIdByStatementIndex?.get(enclosing.statementIndex) !== slot.authoredExampleStatementId) return null;
  return id;
};

/** Scope guard for a whole collection uses the same exact member proof
 * as the single selection. The caller decides whether it needs one ID or a
 * list; a wrong member cannot be hidden by a correct neighbour. */
export const ordinaryScopedPickOwnersForReplacement=(compiled:CompiledDslDocument,target:DslReferencePickTarget,spelling:string)=>{
  const spellings=target.multiplicity==="multiple"?referencePickLiteralListSpellings(spelling,compiled.stagedRootScalarReferenceRoles):[spelling];
  if(!spellings?.length)return null;
  const ids=spellings.map(text=>ordinaryScopedPickOwnerForReference(compiled,target,text));
  return ids.every(id=>!!id)?ids.map(id=>id!):null;
};

/** Look up the completed receiver through the typed coordinate, not the
 * result's name or position. The stable authoring ID must survive recompile. */
export const completedExampleCoordinateReceiver = (
  execution: CompiledDslDocument, statementId: string, selectedPointId: string, parameterKey: string,
  propertyKey: "x" | "y" | undefined
): { receiverId: ElementId; pickedId: ElementId; axis: "x" | "y"; propertyKey: "x" | "y"; fixedAxis: "x" | "y"; fixed: number } | undefined => {
  if ((parameterKey !== "x" && parameterKey !== "y") || !propertyKey) return undefined;
  const fixedAxis = parameterKey === "x" ? "y" : "x";
  const map = execution.statementMap;
  const index = map?.statementIndexByStatementId?.get(statementId);
  const analysis = execution.moduleSemanticAnalysis;
  const sites = analysis?.rootElementScalarExpressionsByStatementId.get(statementId)?.filter(site => site.parameterKey === parameterKey);
  const expression = sites?.length === 1 ? sites[0]?.expression : undefined;
  const property = expression?.geometryProperties.length === 1 ? expression.geometryProperties[0] : undefined;
  const ast = expression?.ast;
  const member = ast?.kind === "referenceAccess" && ast.postfix.length === 1 ? ast.postfix[0] : undefined;
  const point = property?.target;
  if (index === undefined || expression?.type?.kind !== "number" ||
      ast?.kind !== "referenceAccess" || ast.receiver.kind !== "reference" ||
      member?.kind !== "geometry" || member.optional || member.name !== propertyKey ||
      property?.resolution !== "resolved" || property.property !== propertyKey ||
      point?.kind !== "sourceGeometryProperty" || point.category !== "point" || point.property !== propertyKey ||
      point.statementId !== selectedPointId || point.identity?.localIdentity !== selectedPointId ||
      point.identity.documentId !== analysis?.documentId ||
      map?.statementIdByStatementIndex?.get(point.statementIndex) !== selectedPointId ||
      point.stagePath?.length !== 1 || point.stagePath[0] !== "final") return undefined;
  const receiverId = map?.elementIdByStatementIndex.get(index);
  const pickedId = map?.elementIdByStatementIndex.get(point.statementIndex);
  const receiver = execution.document?.elements.find(element => element.id === receiverId);
  const fixed = receiver?.type === "freePoint" ? receiver[fixedAxis] : undefined;
  return receiverId && pickedId && typeof fixed === "number" && Number.isFinite(fixed)
    ? { receiverId, pickedId, axis: parameterKey, propertyKey, fixedAxis, fixed } : undefined;
};

/** Confirm both ordered operands against the exact completed coordinate axis. */
export const completedCoordinateMeasurement = (
  execution: CompiledDslDocument, statementId: string, selectedPointId: string, parameterKey: string,
  operand: number, fixedPointId: string, builtin: "angle" | "distance"
): { receiverId: ElementId; fromId: ElementId; toId: ElementId; axis: "x" | "y"; fixedAxis: "x" | "y"; fixed: number } | undefined => {
  if ((parameterKey !== "x" && parameterKey !== "y") || (operand !== 0 && operand !== 1)) return;
  const fixedAxis = parameterKey === "x" ? "y" : "x";
  const map = execution.statementMap;
  const index = map?.statementIndexByStatementId?.get(statementId);
  const analysis = execution.moduleSemanticAnalysis;
  const sites = analysis?.rootElementScalarExpressionsByStatementId.get(statementId)?.filter(site => site.parameterKey === parameterKey);
  const expression = sites?.length === 1 ? sites[0]?.expression : undefined;
  if (index === undefined || expression?.type?.kind !== "number" ||
      expression.ast.kind !== "call" || expression.ast.name !== builtin ||
      expression.geometryBuiltinArguments.length !== 2) return;
  const points = [0, 1].map(ordinal => {
    const argument = expression.geometryBuiltinArguments.find(candidate => candidate.argumentIndex === ordinal);
    const reference = argument?.reference;
    const point = reference?.target;
    const expected = operand === ordinal ? selectedPointId : fixedPointId;
    if (argument?.builtinName !== builtin || argument.expectedGeometryType !== "point" || argument.endpointKey ||
        reference?.resolution !== "resolved" || point?.kind !== "sourceGeometry" ||
        point.statementId !== expected || point.identity?.localIdentity !== expected ||
        point.identity.documentId !== analysis?.documentId ||
        map?.statementIdByStatementIndex?.get(point.statementIndex) !== expected ||
        point.stagePath?.length !== 1 || point.stagePath[0] !== "final") return;
    return map?.elementIdByStatementIndex.get(point.statementIndex);
  });
  const [fromId, toId] = points;
  const receiverId = map?.elementIdByStatementIndex.get(index);
  const receiver = execution.document?.elements.find(element => element.id === receiverId);
  const fixed = receiver?.type === "freePoint" ? receiver[fixedAxis] : undefined;
  return receiverId && fromId && toId && typeof fixed === "number" && Number.isFinite(fixed)
    ? { receiverId, fromId, toId, axis: parameterKey, fixedAxis, fixed } : undefined;
};

/** An Example draft omits its unfinished drawable, so its independent fixed
 * scalar arguments are not evaluated by the draft's Rust frame. Evaluate only
 * closed Number expressions from the exact authored semantic sites here.
 * Binding-dependent inputs remain the completed Rust evaluation's authority. */
export const hasInvalidClosedExamplePickArgument = (compiled: CompiledDslDocument, target: DslReferencePickTarget) => {
  const anchor = target.sourceAnchor;
  const slot = compiled.graphUnassignedReferenceTargets?.get(anchor.statementIndex)?.find(candidate =>
    candidate.authoredExampleStatementId && candidate.range.from === target.range.from && candidate.range.to === target.range.to);
  if (!slot) return false;
  const byOwner = compiled.moduleSemanticAnalysis?.rootElementScalarExpressionsByStatementId;
  if (!byOwner) return false;
  const sites = [...byOwner.get(anchor.statementId) ?? []];
  if (compiled.statements[anchor.statementIndex]?.kind === "extract") {
    const seen = new Set(sites.map(site => site.span.start));
    for (const [index, statement] of compiled.statements.entries()) {
      if (statement.kind !== "element" || statement.extractPart?.declarationIndex !== anchor.statementIndex) continue;
      const id = compiled.statementMap?.statementIdByStatementIndex?.get(index);
      for (const site of id ? byOwner.get(id) ?? [] : []) {
        if (seen.has(site.span.start)) continue;
        seen.add(site.span.start);
        sites.push(site);
      }
    }
  }
  return sites.some(({ expression }) => {
    if (expression.type?.kind !== "number" || expression.references.length || expression.geometryProperties.length ||
        expression.geometryBuiltinArguments.length || expression.optionalMembers?.length ||
        expression.localArgumentOccurrences?.size || expression.staticNames?.length) return false;
    try {
      const checked = typecheckScalarExpression(expression.ast, { expectedType: expression.type, references: [] });
      if (checked.type?.kind !== "number" || checked.diagnostics.length) return false;
      const result = evaluateTypedExpression(checked.typed, {
        lookupBinding: () => { throw new Error("Fixed Example argument is not closed"); }
      });
      return result.status === "error" || result.value.kind !== "number" || !Number.isFinite(result.value.value);
    } catch {
      // If closure could not be proved, defer to the actual completion.
      return false;
    }
  });
};

type PhaseTarget = Pick<DslReferencePickTarget, "range" | "role" | "syntax" | "expectedGeometryInterface" | "multiplicity"> & {
  sourceAnchor: Pick<DslReferencePickTarget["sourceAnchor"], "statementIndex" | "statementRange">;
};

/** A header needs pre-effect geometry, never the published independent Canvas frame. */
export const referencePickDraftExecutionFor = (compiled: CompiledDslDocument, target: PhaseTarget) => {
  const draft = compiled.unassignedReferenceDraft;
  if (!draft || !draft.rootStagePhase) return draft?.compiled;
  const slot = rootStageSlotForPick(compiled, target);
  if (!slot) {
    const ordinary = [...compiled.graphUnassignedReferenceTargets?.values() ?? []].some(slots => slots.some(candidate =>
      !candidate.phase && candidate.role === target.role && target.syntax !== "transformationTarget" &&
      candidate.range.from === target.range.from && candidate.range.to === target.range.to));
    return ordinary ? draft.compiled : undefined;
  }
  return slot.phase === "stageHeader" ? draft.rootStagePhase.headerCandidate : draft.compiled;
};


/** Match an admitted authored Example call, never an unrelated materialization.
 * Static Groups may enclose the call, but add no runtime Module instance hop. */
export const referencePickDraftExampleOccurrenceMatches = (
  compiled: CompiledDslDocument | undefined,
  elementId: string,
  exampleInstanceIds: ReadonlySet<string>
): boolean => {
  const context = compiled?.moduleRuntimeContext;
  const origin = compiled?.moduleMaterialization?.originByRuntimeElementId.get(elementId);
  if (!context?.valid || origin?.kind !== "moduleBody" || origin.sourceDocumentId !== context.rootDocumentId ||
      origin.instancePath.length !== 1) return false;
  const id = origin.instancePath[0]!;
  if (!exampleInstanceIds.has(id)) return false;
  return origin.runtimeInstancePath
    ? origin.runtimeInstancePath.length === 1 &&
      origin.runtimeInstancePath[0] === context.runtimePathComponent(context.rootDocumentId, id)
    : !context.qualifiesRuntimePaths;
};


/** The existing complete typed-hole roster in source identity/range order.
 * An authored edit removes only its exact slot and shifts following slots. */
export const retainedDraftSlotRoster=(document:CompiledDslDocument,edit?:{range:{from:number;to:number};replacement:string})=>
  [...(document.graphUnassignedReferenceTargets??[])].flatMap(([index,slots])=>
    slots.filter(slot=>!edit||slot.range.from!==edit.range.from||slot.range.to!==edit.range.to).map(slot=>{
      const shift=edit&&slot.range.from>=edit.range.to?edit.replacement.length-(edit.range.to-edit.range.from):0;
      return JSON.stringify([document.statementMap?.statementIdByStatementIndex?.get(index),slot.label,
        slot.geometryInterface,slot.role,slot.multiplicity,slot.moduleArrayMemberIndex,slot.pureConstruction,slot.numericVacancy,
        slot.exampleInstanceIds,slot.exampleRuntimePaths,slot.authoredExampleStatementId,slot.ordinaryExampleCandidatesOnly,
        slot.structuredSlot,slot.phase,slot.stageOrdinal,slot.textLabelAnchor,slot.coordinateReceiverProperty,
        slot.coordinateAngleFixedPointId,slot.coordinateDistanceFixedPointId,slot.range.from+shift,slot.range.to+shift]);
    })).sort();
