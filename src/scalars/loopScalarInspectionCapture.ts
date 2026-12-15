import { forGroupGeneratedElementId } from "../geometry/forGroupExpansion";
import type { ForGroupGeneratedOccurrenceStep } from "../types/geometry";
import type { BindingVersionRuntimeHistory } from "./linearMutationEvaluator";
import { bindingIdForStableStatementId, type BindingVersion, type CadElement, type ScalarEvaluation, type ScalarProgramStatement, type LoopCollectionIdentity, type LoopWireProducer, type LoopWireWitness, type LoopRangeAncestorWitness } from "@nuinuicad/nui-language";
import {
  createScalarInspectionCapture,
  loopConstResultShellBytes,
  parseLoopScalarInspectionResult,
  type LoopScalarInspectionResult,
  type LoopScalarInspectionSelector,
  type ScalarInspectionFrame
} from "./scalarInspection";

export type IterationScalarInspection = {
  bindStableCache(peek: (bindingId: string) => ScalarEvaluation | undefined): void;
  retire(): void;
  begin(statement: ScalarProgramStatement): {
    observe: ScalarInspectionFrame["observe"];
    finish(evaluation: ScalarEvaluation, stable: boolean): void;
  } | undefined;
};

type LoopBinderValue = Extract<Extract<ScalarEvaluation, { status: "ok" }>["value"], { kind: "number" | "boolean" | "string" }>;

const admittedIterationValue = (
  collection: LoopCollectionIdentity | undefined, ordinalOrRangeValue: number, actual: ScalarEvaluation | undefined
): LoopBinderValue | undefined => {
  if (!collection) return actual === undefined && Number.isFinite(ordinalOrRangeValue)
    ? { kind: "number", value: ordinalOrRangeValue } : undefined;
  if (actual?.status !== "ok" || actual.type.kind !== collection.elementType || actual.value.kind !== collection.elementType ||
      (actual.value.kind === "number" && !Number.isFinite(actual.value.value))) return undefined;
  return actual.value;
};

/** Request-scoped lifecycle proof for the selected two-level range only. */
const trackLoopAncestor = (selector: LoopScalarInspectionSelector) => {
  const ancestor = selector.ancestor;
  if (!ancestor) return undefined;
  let invocations = 0;
  let starts = 0;
  let exits = 0;
  let completed = false;
  return {
    begin(ownerId: string, instanceId: string, binderId: string) {
      if (ownerId !== ancestor.ownerElementId || ownerId !== ancestor.ownerStatementId ||
          instanceId !== ownerId || binderId !== ancestor.iterationBindingId || ancestor.scopeId !== `for:${ownerId}`) return false;
      invocations = Math.min(2, invocations + 1);
      return true;
    },
    start(index: number) {
      if (index !== 0 || starts !== 0) starts = 2;
      else starts = 1;
    },
    matchChild(actualInstance: string, path: readonly ForGroupGeneratedOccurrenceStep[]): LoopRangeAncestorWitness | undefined {
      if (completed || invocations !== 1 || starts !== 1 || path.length !== 1 ||
          path[0]?.templateForGroupId !== ancestor.ownerElementId || path[0].iterationIndex !== 0 ||
          actualInstance !== forGroupGeneratedElementId({
            forGroupId: ancestor.ownerElementId, templateElementId: selector.ownerElementId, iterationIndex: 0
          })) return undefined;
      return { ...ancestor, instanceElementId: ancestor.ownerElementId, iterationIndex: 0,
        invocations: 1, iterationStarts: 1, terminal: "completed" };
    },
    exit() { exits = Math.min(2, exits + 1); },
    complete() { completed = true; },
    isComplete() { return completed && invocations === 1 && starts === 1 &&
      (selector.route !== "ordered" || exits === 1); }
  };
};

/** Observe the actual generic frame; never resolve a binding to supply an inspection value. */
export const createGenericLoopInspectionCapture = (
  selector: LoopScalarInspectionSelector, elements: ReadonlyMap<string, CadElement>
) => {
  const ancestorCapture = trackLoopAncestor(selector);
  let roots = 0;
  let starts = 0;
  let producerStarts = 0;
  let value: LoopBinderValue | undefined;
  let completed = false;
  let root: { ownerElementId: string; instanceElementId: string; scopeId: string; iterationBindingId: string;
    collection?: LoopCollectionIdentity; ancestor?: LoopRangeAncestorWitness } | undefined;
  let selected: Extract<ReturnType<ScalarInspectionFrame["finish"]>, { status: "ok" }> | undefined;
  return {
    ancestorCapture,
    beginRoot(ownerElementId: string, instanceElementId: string, iterationBindingId: string, collection?: LoopCollectionIdentity,
      path: readonly ForGroupGeneratedOccurrenceStep[] = []): boolean {
      const scopeId = `for:${ownerElementId}`;
      const parent = ancestorCapture?.matchChild(instanceElementId, path);
      if (selector.route !== "generic" || ownerElementId !== selector.ownerElementId ||
          ownerElementId !== selector.ownerStatementId || (ancestorCapture ? !parent : instanceElementId !== ownerElementId) ||
          scopeId !== selector.scopeId || iterationBindingId !== selector.iterationBindingId) return false;
      roots = Math.min(2, roots + 1);
      if (roots !== 1) return false;
      root = { ownerElementId, instanceElementId, scopeId, iterationBindingId,
        ...(collection ? { collection } : {}), ...(parent ? { ancestor: parent } : {}) };
      return true;
    },
    beginIteration(index: number, actualBindingId: string, actualValue: number, actual?: ScalarEvaluation): IterationScalarInspection | undefined {
      starts = Math.min(2, starts + 1);
      value = starts === 1 && index === 0 && root && actualBindingId === root.iterationBindingId
        ? admittedIterationValue(root.collection, actualValue, actual) : undefined;
      if (value === undefined || selector.kind === "loop-binder" || !root) return undefined;
      const witness: LoopWireWitness = { ...root, route: "generic", iterationIndex: 0,
        rootInvocations: 1, iterationStarts: 1, terminal: "completed" };
      const producer: LoopWireProducer = { scopeId: selector.scopeId, bindingId: selector.bindingId,
        sourceOrder: selector.sourceOrder, starts: 1, outcome: "stable" };
      let peekStable: ((bindingId: string) => ScalarEvaluation | undefined) | undefined;
      let candidate: { frame: ScalarInspectionFrame; evaluation: ScalarEvaluation } | undefined;
      return {
        bindStableCache(peek) { peekStable = peek; },
        retire() {
          const stable = candidate && peekStable?.(selector.bindingId);
          if (candidate && stable === candidate.evaluation && producerStarts === 1) {
            const result = candidate.frame.finish(stable, owner => loopConstResultShellBytes(selector, witness, producer, owner));
            selected = result?.status === "ok" ? result : undefined;
          }
          peekStable = undefined;
          candidate = undefined;
        },
        begin(statement) {
          if (statement.bindingId !== selector.bindingId || statement.scopeId !== selector.scopeId ||
              statement.sourceOrder !== selector.sourceOrder ||
              statement.bindingId !== bindingIdForStableStatementId(selector.statementId)) return undefined;
          producerStarts = Math.min(2, producerStarts + 1);
          selected = undefined;
          candidate = undefined;
          if (producerStarts !== 1 || !["number", "boolean", "string"].includes(statement.declaration.declaredType.kind) ||
              (witness.ancestor && statement.declaration.declaredType.kind !== "number")) {
            return undefined;
          }
          const capture = createScalarInspectionCapture({ mode: "ordinary", bindingId: selector.bindingId,
            sourceOrder: selector.sourceOrder, rootSpan: selector.rootSpan,
            targetSpan: selector.targetSpan, targetPath: selector.targetPath }, elements,
            loopConstResultShellBytes(selector, witness, producer));
          const frame = capture.frame(statement, statement.declaration.initializer);
          if (!frame) return undefined;
          return {
            observe: frame.observe,
            finish(evaluation, stable) {
              if (!stable || producerStarts !== 1) return;
              candidate = { frame, evaluation };
            }
          };
        }
      };
    },
    completeRoot(): void { completed = true; },
    result(): LoopScalarInspectionResult | undefined {
      const witness = root && roots === 1 && starts === 1 && completed && value !== undefined &&
        (!ancestorCapture || ancestorCapture.isComplete())
        ? { ...root, route: "generic", iterationIndex: 0, rootInvocations: roots,
            iterationStarts: starts, terminal: "completed" }
        : undefined;
      const success = witness && (selector.kind === "loop-binder"
        ? parseLoopScalarInspectionResult({ selector, status: "ok", witness, value })
        : selected && producerStarts === 1
          ? parseLoopScalarInspectionResult({ selector, status: "ok",
              witness: { ...witness, producer: { scopeId: selector.scopeId, bindingId: selector.bindingId,
                sourceOrder: selector.sourceOrder, starts: producerStarts, outcome: "stable" } },
              ownerRoot: selected.ownerRoot, nodes: selected.nodes })
          : undefined);
      return success ?? parseLoopScalarInspectionResult({ selector, status: "unavailable", reason: "not-provable" });
    }
  };
};

/** Ordered versions are observed only in the existing version/Exit path. */
export const createOrderedLoopInspectionCapture = (
  selector: LoopScalarInspectionSelector, elements: ReadonlyMap<string, CadElement>
) => {
  let roots = 0;
  let starts = 0;
  let exits = 0;
  let producerStarts = 0;
  const ancestorCapture = trackLoopAncestor(selector);
  let parent: LoopRangeAncestorWitness | undefined;
  let selectedInstanceId: string | undefined;
  let binderValue: LoopBinderValue | undefined;
  let collection: LoopCollectionIdentity | undefined;
  let completed = false;
  let accepted: { capture: ScalarInspectionFrame; evaluation: ScalarEvaluation } | undefined;
  return {
    ancestorCapture,
    beginRoot(
      ownerStatementId: string, ownerElementId: string, instanceElementId: string, scopeId: string, iterationBindingId: string,
      plan: readonly { kind: "element" | "exit"; sourceOrder: number; templateElementId?: string }[],
      actualCollection?: LoopCollectionIdentity, path: readonly ForGroupGeneratedOccurrenceStep[] = []
    ): boolean {
      const actualParent = ancestorCapture?.matchChild(instanceElementId, path);
      if (selector.route !== "ordered" || selector.ownerStatementId !== ownerStatementId ||
          selector.ownerElementId !== ownerElementId || (ancestorCapture ? !actualParent : instanceElementId !== ownerElementId) ||
          selector.scopeId !== scopeId || selector.iterationBindingId !== iterationBindingId ||
          plan.length !== selector.templateSequence.length + 1 || plan.at(-1)?.kind !== "exit" ||
          plan.at(-1)?.sourceOrder !== selector.exitSourceOrder ||
          !selector.templateSequence.every((entry, index) => plan[index]?.kind === "element" &&
            plan[index]?.sourceOrder === entry.sourceOrder && plan[index]?.templateElementId === entry.elementId)) return false;
      roots = Math.min(2, roots + 1);
      if (roots === 1) {
        collection = actualCollection;
        parent = actualParent;
        selectedInstanceId = instanceElementId;
      }
      return roots === 1;
    },
    beginIteration(index: number, value: number, actual?: ScalarEvaluation): void {
      starts = Math.min(2, starts + 1);
      binderValue = starts === 1 && index === 0 ? admittedIterationValue(collection, value, actual) : undefined;
    },
    beginVersion(version: BindingVersion, statementId: string) {
      const chain = version.control.ownerChain;
      const last = chain.at(-1);
      if (selector.route !== "ordered" || selector.kind === "loop-binder" || starts !== 1 || binderValue === undefined ||
          !selectedInstanceId ||
          version.bindingId !== selector.bindingId || version.id !== selector.versionId ||
          statementId !== selector.statementId || version.scopeId !== selector.scopeId ||
          version.sourceOrder !== selector.sourceOrder || chain.length !== (parent ? 2 : 1) ||
          last?.kind !== "forGroup" || last.ownerStatementId !== selector.ownerStatementId ||
          (parent && (chain[0]?.kind !== "forGroup" || chain[0].ownerStatementId !== parent.ownerStatementId ||
            chain[0].scopeId !== parent.scopeId))) return undefined;
      producerStarts = Math.min(2, producerStarts + 1);
      accepted = undefined;
      if (producerStarts !== 1 || !version.initializer ||
          !["number", "boolean", "string"].includes(version.declaredType.kind) ||
          (parent && version.declaredType.kind !== "number")) return undefined;
      const witness: LoopWireWitness = { route: "ordered", ownerElementId: selector.ownerElementId,
        instanceElementId: selectedInstanceId, scopeId: selector.scopeId, iterationBindingId: selector.iterationBindingId,
        ...(parent ? { ancestor: parent } : {}),
        ...(collection ? { collection } : {}),
        iterationIndex: 0, rootInvocations: 1, iterationStarts: 1, terminal: "completed" };
      const producer: LoopWireProducer = { bindingId: version.bindingId, scopeId: selector.scopeId,
        sourceOrder: version.sourceOrder, starts: 1, outcome: "committed", statementId, versionId: version.id };
      const capture = createScalarInspectionCapture({ mode: "ordered", bindingId: version.bindingId,
        versionId: version.id, statementId, sourceOrder: version.sourceOrder,
        rootSpan: selector.rootSpan, targetSpan: selector.targetSpan, targetPath: selector.targetPath }, elements,
        loopConstResultShellBytes(selector, witness, producer))
        .frame({ ...version, versionId: version.id, statementId }, version.initializer);
      return capture ? {
        observe: capture.observe,
        commit(evaluation: ScalarEvaluation) {
          if (producerStarts === 1 && evaluation.status === "ok") accepted = { capture, evaluation };
        }
      } : undefined;
    },
    observeExit(): void { exits = Math.min(2, exits + 1); },
    completeRoot(): void { completed = true; },
    result(history?: ReadonlyMap<string, BindingVersionRuntimeHistory>): LoopScalarInspectionResult | undefined {
      const unavailable = () => parseLoopScalarInspectionResult({ selector, status: "unavailable", reason: "not-provable" });
      if (selector.route !== "ordered" || roots !== 1 || starts !== 1 || exits !== 1 || !completed ||
          binderValue === undefined || !selectedInstanceId || (ancestorCapture && !ancestorCapture.isComplete())) return unavailable();
      const witness: LoopWireWitness = { route: "ordered", ownerElementId: selector.ownerElementId,
        instanceElementId: selectedInstanceId, scopeId: selector.scopeId, iterationBindingId: selector.iterationBindingId,
        ...(parent ? { ancestor: parent } : {}),
        ...(collection ? { collection } : {}),
        iterationIndex: 0, rootInvocations: roots, iterationStarts: starts, terminal: "completed" };
      if (selector.kind === "loop-binder") {
        return parseLoopScalarInspectionResult({ selector, status: "ok", witness,
          value: binderValue }) ?? unavailable();
      }
      const final = history?.get(selector.versionId);
      if (producerStarts !== 1 || !accepted || final?.status !== "executed" || final.versionId !== selector.versionId ||
          final.statementId !== selector.statementId || final.bindingId !== selector.bindingId ||
          final.evaluation !== accepted.evaluation) return unavailable();
      // The canonical history holds the exact accepted object from declareLocal.
      const producer: LoopWireProducer = { bindingId: final.bindingId, scopeId: selector.scopeId,
        sourceOrder: selector.sourceOrder, starts: producerStarts, outcome: "committed",
        statementId: final.statementId, versionId: final.versionId };
      const captured = accepted.capture.finish(final.evaluation, owner => loopConstResultShellBytes(selector, witness, producer, owner));
      return captured?.status === "ok" ? parseLoopScalarInspectionResult({ selector, status: "ok",
        witness: { ...witness, producer },
        ownerRoot: captured.ownerRoot, nodes: captured.nodes
      }) ?? unavailable() : unavailable();
    }
  };
};
