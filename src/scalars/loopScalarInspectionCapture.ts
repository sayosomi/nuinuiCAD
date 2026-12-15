import type { BindingVersionRuntimeHistory } from "./linearMutationEvaluator";
import { bindingIdForStableStatementId, type BindingVersion, type CadElement, type ScalarEvaluation, type ScalarProgramStatement, type LoopCollectionIdentity, type LoopWireProducer, type LoopWireWitness } from "@nuinuicad/nui-language";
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

/** Observe the actual generic frame; never resolve a binding to supply an inspection value. */
export const createGenericLoopInspectionCapture = (
  selector: LoopScalarInspectionSelector, elements: ReadonlyMap<string, CadElement>
) => {
  let roots = 0;
  let starts = 0;
  let producerStarts = 0;
  let value: LoopBinderValue | undefined;
  let completed = false;
  let root: { ownerElementId: string; instanceElementId: string; scopeId: string; iterationBindingId: string; collection?: LoopCollectionIdentity } | undefined;
  let selected: Extract<ReturnType<ScalarInspectionFrame["finish"]>, { status: "ok" }> | undefined;
  return {
    beginRoot(ownerElementId: string, instanceElementId: string, iterationBindingId: string, collection?: LoopCollectionIdentity): boolean {
      const scopeId = `for:${ownerElementId}`;
      if (selector.route !== "generic" || ownerElementId !== selector.ownerElementId ||
          ownerElementId !== selector.ownerStatementId || instanceElementId !== ownerElementId ||
          scopeId !== selector.scopeId || iterationBindingId !== selector.iterationBindingId) return false;
      roots = Math.min(2, roots + 1);
      if (roots !== 1) return false;
      root = { ownerElementId, instanceElementId, scopeId, iterationBindingId, ...(collection ? { collection } : {}) };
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
          if (producerStarts !== 1 || !["number", "boolean", "string"].includes(statement.declaration.declaredType.kind)) {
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
      const witness = root && roots === 1 && starts === 1 && completed && value !== undefined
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
  let binderValue: LoopBinderValue | undefined;
  let collection: LoopCollectionIdentity | undefined;
  let completed = false;
  let accepted: { capture: ScalarInspectionFrame; evaluation: ScalarEvaluation } | undefined;
  return {
    beginRoot(
      ownerStatementId: string, ownerElementId: string, instanceElementId: string, scopeId: string, iterationBindingId: string,
      plan: readonly { kind: "element" | "exit"; sourceOrder: number; templateElementId?: string }[],
      actualCollection?: LoopCollectionIdentity
    ): boolean {
      if (selector.route !== "ordered" || selector.ownerStatementId !== ownerStatementId ||
          selector.ownerElementId !== ownerElementId || instanceElementId !== ownerElementId ||
          selector.scopeId !== scopeId || selector.iterationBindingId !== iterationBindingId ||
          plan.length !== selector.templateSequence.length + 1 || plan.at(-1)?.kind !== "exit" ||
          plan.at(-1)?.sourceOrder !== selector.exitSourceOrder ||
          !selector.templateSequence.every((entry, index) => plan[index]?.kind === "element" &&
            plan[index]?.sourceOrder === entry.sourceOrder && plan[index]?.templateElementId === entry.elementId)) return false;
      roots = Math.min(2, roots + 1);
      if (roots === 1) collection = actualCollection;
      return roots === 1;
    },
    beginIteration(index: number, value: number, actual?: ScalarEvaluation): void {
      starts = Math.min(2, starts + 1);
      binderValue = starts === 1 && index === 0 ? admittedIterationValue(collection, value, actual) : undefined;
    },
    beginVersion(version: BindingVersion, statementId: string) {
      if (selector.route !== "ordered" || selector.kind === "loop-binder" || starts !== 1 || binderValue === undefined ||
          version.bindingId !== selector.bindingId || version.id !== selector.versionId ||
          statementId !== selector.statementId || version.scopeId !== selector.scopeId ||
          version.sourceOrder !== selector.sourceOrder || version.control.ownerChain.length !== 1 ||
          version.control.ownerChain[0]?.kind !== "forGroup" ||
          version.control.ownerChain[0].ownerStatementId !== selector.ownerStatementId) return undefined;
      producerStarts = Math.min(2, producerStarts + 1);
      accepted = undefined;
      if (producerStarts !== 1 || !version.initializer ||
          !["number", "boolean", "string"].includes(version.declaredType.kind)) return undefined;
      const witness: LoopWireWitness = { route: "ordered", ownerElementId: selector.ownerElementId,
        instanceElementId: selector.ownerElementId, scopeId: selector.scopeId, iterationBindingId: selector.iterationBindingId,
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
          binderValue === undefined) return unavailable();
      const witness: LoopWireWitness = { route: "ordered", ownerElementId: selector.ownerElementId,
        instanceElementId: selector.ownerElementId, scopeId: selector.scopeId, iterationBindingId: selector.iterationBindingId,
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
