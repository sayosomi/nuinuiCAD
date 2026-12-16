import type { DslLocalRangeInspectionSite, ScalarEvaluation, ScalarValue } from "@nuinuicad/nui-language";
import { createScalarInspectionCapture } from "./scalarInspection";

const rowLimit = 1_000;
const nodeLimit = 20_000;
const byteLimit = 1_048_576;
type PrimitiveValue = Extract<ScalarValue, { kind: "number" | "boolean" | "string" }>;
export type LocalLoopInspectionSelector = Omit<DslLocalRangeInspectionSite, "token" | "expression" | "sourceRevision">;
export const localLoopInspectionSelectorFor = (site: DslLocalRangeInspectionSite): LocalLoopInspectionSelector => ({
  ownerStatementId: site.ownerStatementId,
  ownerElementId: site.ownerElementId,
  scopeId: site.scopeId,
  iterationBindingId: site.iterationBindingId,
  requiresExecutionOrdering: site.requiresExecutionOrdering,
  ...(site.collection ? { collection: site.collection } : {}),
  ...(site.ancestor ? { ancestor: site.ancestor } : {}),
  selected: site.selected
});
type Route = "generic" | "ordered";
type Terminal =
  | { route: "generic"; terminal: "retired" }
  | { route: "ordered"; terminal: "committed" };
type Skip = { kind: "unreached" | "failed" | "budget"; nodes?: number };
type Success = { kind: "success"; value: PrimitiveValue; nodes: number };
type Outcome = Skip | Success;

export type LocalLoopInspectionRow = Terminal & {
  ordinal: number;
  binder: number;
  member?: PrimitiveValue;
  path?: readonly [{ ordinal: number; binder: number }, { ordinal: number; binder: number }];
  value: PrimitiveValue;
};

export type LocalLoopInspectionResult = {
  selector: LocalLoopInspectionSelector;
  status: "complete" | "truncated";
  unreached: boolean;
  failed: boolean;
  rows: readonly LocalLoopInspectionRow[];
};

const encoder = new TextEncoder();
const bytesOf = (value: unknown) => encoder.encode(JSON.stringify(value)).length;
const natural = (value: number) => Number.isSafeInteger(value) && value >= 0;
const validValue = (value: PrimitiveValue, expected: PrimitiveValue["kind"]) => value.kind === expected &&
  (value.kind === "number" ? Number.isFinite(value.value) :
    value.kind === "string" ? typeof value.value === "string" : typeof value.value === "boolean");

/**
 * Collect from a single canonical root range invocation, not from its generated
 * geometry or final binding history. The owner supplies the actual preparation
 * count and calls retire only after the matching frame retires or commits.
 * A failure in the invocation proof withholds the whole result. A value budget
 * stops retaining a prefix, not the evaluator and not proof of terminal exit.
 */
export const createLocalLoopInspectionCapture = (
  selector: LocalLoopInspectionSelector,
  prepared: { route: Route; iterationCount?: number }
) => {
  if ((prepared.iterationCount !== undefined && !natural(prepared.iterationCount)) ||
      (prepared.iterationCount === undefined && !selector.ancestor) || (prepared.route === "ordered" && !selector.requiresExecutionOrdering) ||
      bytesOf(selector) > byteLimit) return undefined;
  const rows: LocalLoopInspectionRow[] = [];
  const shell = bytesOf({ selector, status: "truncated", unreached: false, failed: false, rows });
  if (shell > byteLimit) return undefined;
  let remainingBytes = byteLimit - shell;
  let remainingNodes = nodeLimit;
  let attempted = 0;
  let valid = true;
  let completed = false;
  let truncated = false;
  let unreached = false;
  let failed = false;
  const expected = selector.selected.kind === "binder" ? selector.collection?.valueType ?? "number" : selector.selected.valueType;

  return {
    /** The observer must not allocate a frame larger than this request budget. */
    budgetForNext: () => valid && !completed && !truncated && rows.length < rowLimit && remainingBytes > 0 && remainingNodes > 0
      ? { nodes: remainingNodes, bytes: remainingBytes } : undefined,
    retire(ordinal: number, binder: number, witness: Terminal, outcome: Outcome, member?: PrimitiveValue, path?: LocalLoopInspectionRow["path"]) {
      if (!valid || completed || !natural(ordinal) || ordinal !== attempted ||
          (prepared.iterationCount !== undefined && ordinal >= prepared.iterationCount) ||
          !Number.isFinite(binder) || witness.route !== prepared.route ||
          (witness.route === "ordered" ? witness.terminal !== "committed" : witness.terminal !== "retired")) {
        valid = false;
        return;
      }
      attempted++;
      if (outcome.kind === "unreached" || outcome.kind === "failed") {
        const spent = outcome.nodes ?? 0;
        if (!natural(spent) || spent > remainingNodes) { valid = false; return; }
        remainingNodes -= spent;
        if (outcome.kind === "unreached") unreached = true;
        else failed = true;
        return;
      }
      if (outcome.kind === "budget") { truncated = true; return; }
      if (outcome.kind !== "success" || !validValue(outcome.value, expected) ||
          !natural(outcome.nodes) || outcome.nodes === 0 ||
          (selector.collection ? (!member || !validValue(member, selector.collection.valueType) || binder !== ordinal)
            : member !== undefined) ||
          Boolean(path) !== Boolean(selector.ancestor) ||
          (path && (!natural(path[0].ordinal) || !natural(path[1].ordinal) ||
            !Number.isFinite(path[0].binder) || path[1].binder !== binder)) ||
          (selector.selected.kind === "binder" && (member ? outcome.value.value !== member.value : outcome.value.value !== binder))) {
        valid = false;
        return;
      }
      if (truncated || rows.length === rowLimit || outcome.nodes > remainingNodes ||
          (outcome.value.kind === "string" && outcome.value.value.length > remainingBytes) ||
          (member?.kind === "string" && member.value.length > remainingBytes)) {
        truncated = true;
        return;
      }
      const row: LocalLoopInspectionRow = { ...witness, ordinal, binder, ...(member ? { member } : {}), ...(path ? { path } : {}), value: outcome.value };
      const bytes = bytesOf(row) + (rows.length ? 1 : 0);
      if (bytes > remainingBytes) {
        truncated = true;
        return;
      }
      remainingBytes -= bytes;
      remainingNodes -= outcome.nodes;
      rows.push(row);
    },
    finish(completion: "complete" | "aborted", nestedCount?: number): LocalLoopInspectionResult | undefined {
      if (!valid || completed || completion !== "complete" || attempted !== (prepared.iterationCount ?? nestedCount)) {
        valid = false;
        return undefined;
      }
      completed = true;
      return { selector, status: truncated ? "truncated" : "complete", unreached, failed, rows };
    }
  };
};

type SelectedExpression = Extract<LocalLoopInspectionSelector["selected"], { kind: "const-name" | "const-expression" }>;

export const createLocalLoopExpressionProbe = (
  selected: SelectedExpression, route: Route, budget: { nodes: number; bytes: number }
) => {
  let nodes = 0;
  let exhausted = false;
  const capture = createScalarInspectionCapture({
    bindingId: selected.bindingId, sourceOrder: selected.sourceOrder,
    rootSpan: selected.rootSpan, targetSpan: selected.targetSpan, targetPath: selected.targetPath,
    ...(route === "ordered" ? { mode: "ordered", versionId: selected.statementId, statementId: selected.statementId }
      : { mode: "ordinary" })
  }, undefined, { ...budget, onNode: () => { nodes++; }, onExhausted: () => { exhausted = true; } });
  return {
    capture,
    finish: (published: ScalarEvaluation | undefined): Outcome | undefined => {
      if (exhausted) return { kind: "budget" };
      if (!published) return { kind: "unreached", nodes };
      if (published.status !== "ok") return { kind: "failed", nodes };
      if (capture.targetWasReached(published) === false) return { kind: "unreached", nodes };
      const proven = capture.result(published);
      if (exhausted) return { kind: "budget" };
      const value = proven?.status === "ok" ? proven.nodes[0]?.value : undefined;
      return value?.kind === selected.valueType && nodes > 0 ? { kind: "success", value, nodes } : undefined;
    }
  };
};

/** Prefix order is proved by matching each actual parent frame and each
 * child invocation in its retirement order. Do not sort generated rows. */
export const createNestedNumericLoopInspection = (selector: LocalLoopInspectionSelector, outerCount: number) => {
  if (!selector.ancestor || !natural(outerCount)) return undefined;
  let valid = true;
  let nextOuter = 0;
  let seen = 0;
  let capture: ReturnType<typeof createLocalLoopInspectionCapture>;
  let route: Route | undefined;
  let inner: { ordinal: number; binder: number; completed: boolean } | undefined;
  const invalidate = () => { valid = false; return undefined; };
  return {
    beginInner(outerOrdinal: number, outerBinder: number, childRoute: Route, count: number) {
      if (!valid || inner || outerOrdinal !== nextOuter || outerOrdinal >= outerCount || !Number.isFinite(outerBinder) ||
          !natural(count) || route && route !== childRoute) return invalidate();
      route ??= childRoute;
      capture ??= createLocalLoopInspectionCapture(selector, { route });
      if (!capture) return invalidate();
      const active = { ordinal: outerOrdinal, binder: outerBinder, completed: false };
      inner = active;
      let nextChild = 0;
      return {
        budgetForNext: capture.budgetForNext,
        retire(childOrdinal: number, binder: number, witness: Terminal, value: Outcome, member?: PrimitiveValue) {
          if (!valid || inner !== active || childOrdinal !== nextChild || childOrdinal >= count || member) return invalidate();
          nextChild++;
          capture!.retire(seen++, binder, witness, value, undefined, [
            { ordinal: outerOrdinal, binder: outerBinder }, { ordinal: childOrdinal, binder }
          ]);
        },
        finish(completion: "complete" | "aborted") {
          if (!valid || completion !== "complete" || nextChild !== count || inner !== active) return invalidate();
          active.completed = true;
          return undefined;
        }
      };
    },
    retireOuter(ordinal: number, binder: number) {
      if (!valid || !inner?.completed || inner.ordinal !== ordinal || inner.binder !== binder || ordinal !== nextOuter) return invalidate();
      inner = undefined;
      nextOuter++;
    },
    finish(completion: "complete" | "aborted"): LocalLoopInspectionResult | undefined {
      if (!valid || completion !== "complete" || inner || nextOuter !== outerCount) return undefined;
      // No parent iteration means no child route and no successful values.
      return capture?.finish("complete", seen) ?? (
        outerCount === 0 ? { selector, status: "complete", failed: false, unreached: false, rows: [] } : undefined
      );
    }
  };
};
