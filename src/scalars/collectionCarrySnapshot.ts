import type {BindingId,ScalarEvaluation,ScalarProgramCollection} from "@nuinuicad/nui-language";
import type {createScalarProgramCollectionResolver,ScalarProgramCollectionSnapshot} from "./declarationEvaluator";
type CollectionSnapshotContext={
  collectionValuesById:ReadonlyMap<string,ScalarProgramCollection>;
  collectionResolver:ReturnType<typeof createScalarProgramCollectionResolver>;
  resolveCurrent:(bindingId:BindingId)=>ScalarEvaluation;
  evaluateTypedExpression:typeof import("./expressionEvaluator").evaluateTypedExpression;
  reads?: import("./actualReads").ActualReads;
  bindingIsPending:(bindingId:BindingId)=>boolean;
};

/** Immutable scoped collection snapshots shared by actual TS execution and
 * the native schedule census; no drawable evaluation or name lookup. */
export const resolveCollectionCarrySnapshot = (
    valueId: string,
    _sourceOrder: number,
    snapshots: ReadonlyMap<string, ScalarProgramCollectionSnapshot>,
    localBindings: ReadonlyMap<BindingId, ScalarEvaluation> = new Map(),
    inheritedSnapshots?: ReadonlyMap<string, ScalarProgramCollectionSnapshot>
  ): ScalarProgramCollectionSnapshot | undefined => {
    let current = valueId;
    let found = false;
    let capturedSnapshots = inheritedSnapshots;
    const bindings = new Map(localBindings);
    const seen = new Set<string>();
    while (!seen.has(current)) {
      seen.add(current);
      const snapshot = snapshots.get(current);
      if (!snapshot) break;
      found = true;
      for (const [bindingId, value] of snapshot.localBindings) {
        if (!bindings.has(bindingId)) bindings.set(bindingId, value);
      }
      capturedSnapshots = snapshot.collectionCarrySnapshots ?? capturedSnapshots;
      if (snapshot.error) {
        return {
          valueId: snapshot.valueId,
          localBindings: bindings,
          ...(capturedSnapshots ? { collectionCarrySnapshots: capturedSnapshots } : {}),
          error: snapshot.error
        };
      }
      current = snapshot.valueId;
    }
    return found ? {
      valueId: current,
      localBindings: bindings,
      ...(capturedSnapshots ? { collectionCarrySnapshots: capturedSnapshots } : {})
    } : undefined;
  };

export const materializeCollectionCarrySnapshot = (
    valueId: string,
    snapshot: ReadonlyMap<string, ScalarProgramCollectionSnapshot>,
    iterationBindings: ReadonlyMap<BindingId, ScalarEvaluation>,
    context: CollectionSnapshotContext
  ): ScalarProgramCollectionSnapshot | undefined => {
    const {collectionValuesById,collectionResolver,resolveCurrent,evaluateTypedExpression,bindingIsPending}=context;
    let current = valueId;
    let localBindings: ReadonlyMap<BindingId, ScalarEvaluation> = new Map();
    let inheritedSnapshots: ReadonlyMap<string, ScalarProgramCollectionSnapshot> | undefined;
    const seen = new Set<string>();
    while (!seen.has(current)) {
      seen.add(current);
      const redirected = resolveCollectionCarrySnapshot(current, 0, snapshot, localBindings, inheritedSnapshots);
      if (redirected) {
        context.reads?.forwardCollection(current);
        localBindings = redirected.localBindings;
        inheritedSnapshots = redirected.collectionCarrySnapshots ?? inheritedSnapshots;
        if (redirected.error) {
          return {
            valueId: current,
            localBindings,
            ...(inheritedSnapshots ? { collectionCarrySnapshots: inheritedSnapshots } : {}),
            error: redirected.error
          };
        }
      }
      if (redirected && redirected.valueId !== current) {
        current = redirected.valueId;
        continue;
      }
      const value = collectionValuesById.get(current);
      if (!value) return { valueId: current, localBindings };
      if (value.kind === "alias") {
        current = value.targetValueId;
        continue;
      }
      if (value.kind === "if") {
        const environment = collectionResolver?.environmentFor(value.sourceOrder, localBindings, inheritedSnapshots);
        if (!environment) return undefined;
        const condition = evaluateTypedExpression(value.condition, {
          ...environment,
          lookupBinding: (bindingId) => {
            context.reads?.read(`binding:${bindingId}`);
            return localBindings.get(bindingId) ?? resolveCurrent(bindingId);
          }
        });
        if (condition.status === "error") return { valueId: current, localBindings, error: condition };
        if (condition.type.kind !== "boolean" || condition.value.kind !== "boolean") {
          return {
            valueId: current,
            localBindings,
            error: { status: "error", type: condition.type, issueCode: "evaluation-runtime-value-type-mismatch" }
          };
        }
        current = condition.value.value ? value.thenValueId : value.elseValueId;
        continue;
      }
      if (value.kind === "match") {
        const selected = collectionResolver?.selectMatchCollectionValue(current, localBindings, inheritedSnapshots);
        if (!selected) return undefined;
        if (selected.kind === "error") {
          const bindingId = selected.evaluation.status === "error" &&
            selected.evaluation.issueCode === "evaluation-binding-unavailable"
            ? selected.evaluation.bindingId
            : undefined;
          const pending = bindingId !== undefined && bindingIsPending(bindingId);
          if (!pending) return { valueId: current, localBindings, error: selected.evaluation };

          // A later source-order binding can be a valid Module-local match
          // scrutinee even when the loop boundary runs before that version.
          // Keep the compiler-resolved match node and this iteration's local
          // environment so the collection resolver can select its arm once
          // the binding has been advanced.
          const capturedBindings = new Map(iterationBindings);
          for (const [localBindingId, localValue] of localBindings) {
            capturedBindings.set(localBindingId, localValue);
          }
          return {
            valueId: current,
            localBindings: capturedBindings,
            collectionCarrySnapshots: inheritedSnapshots ?? snapshot
          };
        }
        localBindings = selected.localBindings;
        current = selected.valueId;
        continue;
      }
      if (value.kind !== "literal" && value.kind !== "none") {
        const capturedBindings = new Map(localBindings);
        const excludedBindings = value.kind === "map"
          ? new Set([value.binderId])
          : value.kind === "recordMap"
            ? new Set(value.binderFields.map((field) => field.bindingId))
            : new Set<string>();
        for (const [bindingId, bindingValue] of iterationBindings) {
          if (!excludedBindings.has(bindingId) && !capturedBindings.has(bindingId)) {
            capturedBindings.set(bindingId, bindingValue);
          }
        }
        return {
          valueId: current,
          localBindings: capturedBindings,
          collectionCarrySnapshots: inheritedSnapshots ?? snapshot
        };
      }
      if (value.kind === "literal") {
        // Literal members can name body-local immutable scalars. Freeze those
        // values before the iteration frame is discarded, just as map inputs
        // retain their captured environment.
        const capturedBindings = new Map(localBindings);
        for (const member of value.members) {
          if (member.kind !== "binding" || capturedBindings.has(member.bindingId)) continue;
          const evaluation = iterationBindings.get(member.bindingId);
          if (evaluation) capturedBindings.set(member.bindingId, evaluation);
        }
        return { valueId: current, localBindings: capturedBindings };
      }
      return { valueId: current, localBindings };
    }
    return { valueId: current, localBindings };
  };
