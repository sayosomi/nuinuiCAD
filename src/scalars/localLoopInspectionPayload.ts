import type { LocalLoopInspectionResult, LocalLoopInspectionSelector } from "./localLoopInspectionCapture";
import { isScalarInspectionSelector } from "./scalarInspection";

const maxBytes = 1_048_576;
const maxRows = 1_000;
const maxNodes = 20_000;
const encoder = new TextEncoder();
const bytes = (value: unknown) => encoder.encode(JSON.stringify(value)).length;
const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const shape = (value: Record<string, unknown>, keys: readonly string[]) =>
  Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
const id = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= maxBytes;
const valueKinds = ["number", "boolean", "string"] as const;
const natural = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

export const parseLocalLoopInspectionSelector = (value: unknown): LocalLoopInspectionSelector | undefined => {
  if (!record(value) || !shape(value, [
    "ownerElementId", "ownerStatementId", "scopeId", "iterationBindingId", "requiresExecutionOrdering", "selected",
    ...(Object.hasOwn(value, "collection") ? ["collection"] : []),
    ...(Object.hasOwn(value, "ancestor") ? ["ancestor"] : [])
  ]) || !id(value.ownerStatementId) || value.ownerElementId !== value.ownerStatementId ||
      value.scopeId !== `for:${value.ownerStatementId}` || value.iterationBindingId !== `binding:iteration:${value.ownerStatementId}` ||
      typeof value.requiresExecutionOrdering !== "boolean" || !record(value.selected)) return undefined;
  if (Object.hasOwn(value, "collection") && (!record(value.collection) || !shape(value.collection, ["valueId", "valueType"]) ||
      !id(value.collection.valueId) || !valueKinds.some(kind => kind === (value.collection as Record<string, unknown>).valueType))) return undefined;
  const selected = value.selected;
  if (Object.hasOwn(value, "ancestor") && (!record(value.ancestor) || !shape(value.ancestor, ["ownerId"]) ||
      !id(value.ancestor.ownerId) || value.ancestor.ownerId === value.ownerStatementId || value.collection !== undefined)) return undefined;
  if (selected.kind === "binder") {
    if (!shape(selected, ["kind"])) return undefined;
  } else {
    if ((selected.kind !== "const-name" && selected.kind !== "const-expression") ||
        !shape(selected, ["kind", "bindingId", "statementId", "sourceOrder", "valueType", "rootSpan", "targetSpan", "targetPath"]) ||
        !id(selected.bindingId) || !id(selected.statementId) ||
        !valueKinds.some(kind => kind === selected.valueType) || !Array.isArray(selected.targetPath) ||
        selected.targetPath.length > maxNodes) return undefined;
    const { rootSpan, sourceOrder, targetSpan, targetPath, bindingId } = selected;
    if (!isScalarInspectionSelector({
      ...(value.requiresExecutionOrdering ? { mode: "ordered", versionId: selected.statementId, statementId: selected.statementId }
        : { mode: "ordinary" }),
      bindingId, sourceOrder, rootSpan, targetSpan, targetPath
    })) return undefined;
    if (selected.kind === "const-name" && (targetPath.length || !record(rootSpan) || !record(targetSpan) ||
      rootSpan.start !== targetSpan.start || rootSpan.end !== targetSpan.end)) return undefined;
  }
  return bytes(value) <= maxBytes ? value as LocalLoopInspectionSelector : undefined;
};

/** Untrusted Rust/host payloads must have a closed shape, exact route/terminal
 * pairs and a bounded, strictly increasing prefix. The caller still checks
 * request echo and current editor/compiled state before displaying anything. */
export const parseLocalLoopInspectionResult = (value: unknown): LocalLoopInspectionResult | undefined => {
  if (!record(value) || !shape(value, ["selector", "status", "unreached", "failed", "rows"]) ||
      (value.status !== "complete" && value.status !== "truncated") ||
      typeof value.unreached !== "boolean" || typeof value.failed !== "boolean" ||
      !Array.isArray(value.rows) || value.rows.length > maxRows) return undefined;
  const selector = parseLocalLoopInspectionSelector(value.selector);
  if (!selector || !selector.collection && selector.selected.kind === "binder" && (value.unreached || value.failed)) return undefined;
  let total = bytes({ selector, status: value.status, unreached: value.unreached, failed: value.failed, rows: [] });
  if (total > maxBytes) return undefined;
  let previousOrdinal = -1;
  let previousOuter: { ordinal: number; binder: number } | undefined;
  let previousInner = -1;
  let route: unknown;
  const expected = selector.selected.kind === "binder" ? selector.collection?.valueType ?? "number" : selector.selected.valueType;
  const validValue = (candidate: unknown, kind: typeof valueKinds[number], remaining: number): candidate is Record<string, unknown> =>
    record(candidate) && shape(candidate, ["kind", "value"]) && candidate.kind === kind && typeof candidate.value === kind &&
      (kind !== "number" || Number.isFinite(candidate.value)) &&
      (kind !== "string" || (candidate.value as string).length <= remaining);
  for (const row of value.rows) {
    if (!record(row) || !shape(row, [
      "route", "terminal", "ordinal", "binder", "value", ...(selector.collection ? ["member"] : []), ...(selector.ancestor ? ["path"] : [])
    ]) ||
        !natural(row.ordinal) || row.ordinal <= previousOrdinal ||
        (row.ordinal !== previousOrdinal + 1 && !value.unreached && !value.failed) ||
        typeof row.binder !== "number" || !Number.isFinite(row.binder) ||
        (route !== undefined && row.route !== route) ||
        !(row.route === "generic" ? row.terminal === "retired" :
          row.route === "ordered" && row.terminal === "committed" && selector.requiresExecutionOrdering) ||
        !validValue(row.value, expected, maxBytes - total) ||
        (selector.collection && (!validValue(row.member, selector.collection.valueType, maxBytes - total) || row.binder !== row.ordinal)) ||
        (selector.selected.kind === "binder" &&
          row.value.value !== (record(row.member) ? row.member.value : row.binder))) return undefined;
    if (selector.ancestor) {
      const step = (part: unknown): part is { ordinal: number; binder: number } =>
        record(part) && shape(part, ["ordinal", "binder"]) && natural(part.ordinal) &&
        typeof part.binder === "number" && Number.isFinite(part.binder);
      if (!Array.isArray(row.path) || row.path.length !== 2 || !step(row.path[0]) || !step(row.path[1])) return undefined;
      const [outer, inner] = row.path;
      const incomplete = value.unreached || value.failed;
      if (inner.binder !== row.binder ||
          (previousOuter?.ordinal === outer.ordinal
            ? previousOuter.binder !== outer.binder || inner.ordinal <= previousInner ||
              (!incomplete && inner.ordinal !== previousInner + 1)
            : (previousOuter && previousOuter.ordinal > outer.ordinal) || (!incomplete && inner.ordinal !== 0))) return undefined;
      previousOuter = outer;
      previousInner = inner.ordinal;
    }
    total += (previousOrdinal < 0 ? 0 : 1) + bytes(row);
    if (total > maxBytes) return undefined;
    route = row.route;
    previousOrdinal = row.ordinal;
  }
  return value as LocalLoopInspectionResult;
};

export const sameLocalLoopInspectionSelector = (
  left: LocalLoopInspectionSelector | undefined, right: LocalLoopInspectionSelector | undefined
): boolean => {
  if (left === right) return true;
  if (!left || !right || left.ownerElementId !== right.ownerElementId ||
      left.ownerStatementId !== right.ownerStatementId || left.scopeId !== right.scopeId ||
      left.iterationBindingId !== right.iterationBindingId ||
      left.requiresExecutionOrdering !== right.requiresExecutionOrdering ||
      left.collection?.valueId !== right.collection?.valueId || left.collection?.valueType !== right.collection?.valueType ||
      left.ancestor?.ownerId !== right.ancestor?.ownerId ||
      left.selected.kind !== right.selected.kind) return false;
  const a = left.selected;
  const b = right.selected;
  if (a.kind === "binder" || b.kind === "binder") return a.kind === b.kind;
  return a.bindingId === b.bindingId && a.statementId === b.statementId &&
    a.sourceOrder === b.sourceOrder && a.valueType === b.valueType &&
    a.rootSpan.start === b.rootSpan.start && a.rootSpan.end === b.rootSpan.end &&
    a.targetSpan.start === b.targetSpan.start && a.targetSpan.end === b.targetSpan.end &&
    a.targetPath.length === b.targetPath.length && a.targetPath.every((role, index) => {
      const other = b.targetPath[index]!;
      return role.role === other.role && (!("index" in role) || "index" in other && role.index === other.index);
    });
};
