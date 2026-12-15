import { forGroupGeneratedElementId } from "../geometry/forGroupExpansion";
import { sameLoopCollectionIdentity, type LoopCollectionIdentity, type LoopRangeAncestorIdentity, type LoopScalarInspectionSelector, type LoopScalarInspectionResult, type LoopWireWitness, type LoopWireProducer } from "@nuinuicad/nui-language";
import type {
  CadElement, ScalarEvaluation, ScalarInspectionNode, ScalarInspectionResult, ScalarInspectionRole,
  ScalarInspectionSelector, ScalarValue, TypedScalarExpression
} from "@nuinuicad/nui-language";
import { canInspectOrdinaryGeometryCall, canInspectOrdinaryGeometryProperty, isDrawableNumericInspectionKey, isInspectionCollectionLength, isLocalOptionalInspectionAddress, isPrimitiveOptionalInspectionWitness, isPrimitiveInspectionCollectionIndex, isStaticDrawableNumericInspectionNode, scalarExpressionTypesEqual, scalarValueMatchesType } from "@nuinuicad/nui-language";

const MAX_NODES = 20_000;
const MAX_BYTES = 1_048_576;
type Value = Extract<ScalarValue, { kind: "number" | "boolean" | "string" }>;
type Span = ScalarInspectionSelector["rootSpan"];
type Child = { role: ScalarInspectionRole; node: TypedScalarExpression };

const keys = (value: unknown, expected: readonly string[]): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value) &&
  Object.keys(value).length === expected.length && expected.every(key => Object.hasOwn(value, key));

const natural = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

const spanValid = (value: unknown): value is Span =>
  keys(value, ["start", "end"]) && natural(value.start) && natural(value.end) && value.start < value.end;

const sameSpan = (a: Span, b: Span) => a.start === b.start && a.end === b.end;
const sameRole = (a: ScalarInspectionRole, b: ScalarInspectionRole) =>
  a.role === b.role && (!("index" in a) || "index" in b && a.index === b.index);

const roleValid = (value: unknown): value is ScalarInspectionRole => {
  if (keys(value, ["role", "index"])) return (value.role === "argument" || value.role === "arm") && natural(value.index) && value.index < MAX_NODES;
  return keys(value, ["role"]) &&
    (value.role === "operand" || value.role === "left" || value.role === "right" || value.role === "expression" ||
      value.role === "condition" || value.role === "then" || value.role === "else" || value.role === "index");
};

// Conservative JSON sizes include field names, delimiters and the selector
// echo. Account before retaining a path/row; the final byte check is separate.
const jsonStringBytes = (text: string) => 2 + 6 * text.length;
const jsonObjectBytes = (fields: readonly (readonly [key: string, bytes: number])[]) =>
  2 + Math.max(0, fields.length - 1) + fields.reduce((size, [key, bytes]) => size + jsonStringBytes(key) + 1 + bytes, 0);
const jsonNumberBytes = 32;
const spanBytes = jsonObjectBytes([["start", jsonNumberBytes], ["end", jsonNumberBytes]]);
const roleBytes = (role: ScalarInspectionRole) => "index" in role
  ? jsonObjectBytes([["role", jsonStringBytes(role.role)], ["index", jsonNumberBytes]])
  : jsonObjectBytes([["role", jsonStringBytes(role.role)]]);
const appendedRoleBytes = (pathBytes: number, role: ScalarInspectionRole, depth: number) =>
  pathBytes + (depth > 0 ? 1 : 0) + roleBytes(role);
const selectorBytes = (selector: ScalarInspectionSelector) => jsonObjectBytes([
  ["mode", jsonStringBytes(selector.mode)], ["rootSpan", spanBytes], ["targetSpan", spanBytes],
  ["targetPath", selector.targetPath.reduce((size, role, index) => appendedRoleBytes(size, role, index), 2)],
  ...(selector.ownerKind !== undefined
    ? [["ownerKind", jsonStringBytes(selector.ownerKind)], ["elementId", jsonStringBytes(selector.elementId)],
        ["parameterKey", jsonStringBytes(selector.parameterKey)]] as const
    : [["bindingId", jsonStringBytes(selector.bindingId)], ["sourceOrder", jsonNumberBytes],
        ...(selector.mode === "ordered" ? [
          ["versionId", jsonStringBytes(selector.versionId)], ["statementId", jsonStringBytes(selector.statementId)]
        ] as const : [])] as const)
]);
const valueBytes = (value: Value) => jsonObjectBytes([
  ["kind", jsonStringBytes(value.kind)],
  ["value", value.kind === "string" ? jsonStringBytes(value.value) :
    value.kind === "number" ? jsonNumberBytes : value.value ? 4 : 5]
]);
const resultShellBytes = (selector: ScalarInspectionSelector, owner: Value) => jsonObjectBytes([
  ["selector", selectorBytes(selector)], ["status", jsonStringBytes("ok")], ["ownerRoot", valueBytes(owner)], ["nodes", 2]
]);
const unavailableBytes = (selector: ScalarInspectionSelector) => jsonObjectBytes([
  ["selector", selectorBytes(selector)], ["status", jsonStringBytes("unavailable")], ["reason", jsonStringBytes("not-provable")]
]);
const rowBytes = (pathBytes: number, value: Value) =>
  jsonObjectBytes([["path", pathBytes], ["span", spanBytes], ["value", valueBytes(value)]]);

export const isScalarInspectionSelector = (value: unknown): value is ScalarInspectionSelector => {
  const spans = ["mode", "rootSpan", "targetPath", "targetSpan"];
  const binding = [...spans, "bindingId", "sourceOrder"];
  const exactKeys = (shape: readonly string[]): boolean => keys(value, shape);
  const drawable = exactKeys([...spans, "ownerKind", "elementId", "parameterKey"]);
  if (!(drawable || exactKeys(binding) || exactKeys([...binding, "versionId", "statementId"]))) return false;
  const wire = value as Record<string, unknown>;
  if (wire.mode !== "ordinary" && wire.mode !== "ordered" ||
      !spanValid(wire.rootSpan) || !spanValid(wire.targetSpan) ||
      wire.targetSpan.start < wire.rootSpan.start || wire.targetSpan.end > wire.rootSpan.end ||
      !Array.isArray(wire.targetPath) || wire.targetPath.length >= MAX_NODES) return false;
  if (drawable) {
    if (wire.ownerKind !== "drawableNumeric" && wire.ownerKind !== "drawableNumericLiteral" || typeof wire.elementId !== "string" || !wire.elementId ||
        !isDrawableNumericInspectionKey(wire.parameterKey)) return false;
    if (wire.ownerKind === "drawableNumericLiteral" &&
        (wire.rootSpan.start !== 0 || !sameSpan(wire.rootSpan, wire.targetSpan) || wire.targetPath.length)) return false;
  } else if (typeof wire.bindingId !== "string" || !wire.bindingId || !natural(wire.sourceOrder) ||
      wire.mode === "ordinary" && Object.hasOwn(wire, "statementId") ||
      wire.mode === "ordered" &&
        (typeof wire.versionId !== "string" || !wire.versionId || typeof wire.statementId !== "string" || !wire.statementId)) {
    return false;
  }
  for (const role of wire.targetPath) {
    if (!roleValid(role) || role.role === "index" && (drawable || wire.mode !== "ordered")) return false;
  }
  if (selectorBytes(value as ScalarInspectionSelector) > MAX_BYTES) return false;
  return new TextEncoder().encode(JSON.stringify(value)).length <= MAX_BYTES;
};

const valueFor = (evaluation: ScalarEvaluation, node: TypedScalarExpression): Value | null => {
  if (evaluation.status !== "ok" || evaluation.type.kind !== node.type?.kind ||
      evaluation.value.kind !== evaluation.type.kind) return null;
  const value = evaluation.value;
  if (value.kind === "boolean" || value.kind === "string" ||
      value.kind === "number" && Number.isFinite(value.value)) return value;
  return null;
};

const sameValue = (a: Value, b: ScalarValue) =>
  b.kind !== "none" && a.kind === b.kind && Object.is(a.value, b.value);

type DrawableProof = (id: string) => boolean;

const runtimeDrawableProof = (elements: ReadonlyMap<string, CadElement> | undefined): DrawableProof => {
  const checked = new Map<string, boolean>();
  let remaining = MAX_NODES;
  return id => {
    const cached = checked.get(id);
    if (cached !== undefined) return cached;
    let element = elements?.get(id);
    let valid = !!element && element.type !== "moduleInstance" && element.type !== "forGroup" &&
      element.type !== "conditionalGroup" && element.type !== "group";
    while (valid && element?.parentGroupId != null) {
      element = elements?.get(element.parentGroupId);
      valid = --remaining >= 0 && element?.type === "group";
    }
    checked.set(id, valid);
    return valid;
  };
};

const childrenFor = (
  node: TypedScalarExpression, proveDrawable: DrawableProof | undefined, allowCollection: boolean, allowOptional: boolean
): Child[] | null => {
  if (node.type?.kind !== "number" && node.type?.kind !== "boolean" && node.type?.kind !== "string") return null;
  switch (node.kind) {
    case "numberLiteral": case "booleanLiteral": case "stringLiteral": return [];
    case "reference": return node.bindingId && !node.optionalCollectionMatch ? [] : null;
    case "unary": return [{ role: { role: "operand" }, node: node.operand }];
    case "binary": return node.operator === "??"
      ? node.left.type?.kind === "optional" && (node.left.kind === "reference" || node.left.kind === "noneLiteral" ||
        allowOptional && isPrimitiveOptionalInspectionWitness(node.left))
        ? [{ role: { role: "right" }, node: node.right }] : null
      : [{ role: { role: "left" }, node: node.left }, { role: { role: "right" }, node: node.right }];
    case "group": return [{ role: { role: "expression" }, node: node.expression }];
    case "valueIf": return [
      { role: { role: "condition" }, node: node.condition },
      { role: { role: "then" }, node: node.thenBranch },
      { role: { role: "else" }, node: node.elseBranch }
    ];
    case "call": {
      if (!node.target || node.args.length >= MAX_NODES) return null;
      if (node.args.some(argument => argument.kind !== "scalar") &&
          (!proveDrawable || !canInspectOrdinaryGeometryCall(node) ||
            node.args.some(argument => argument.kind !== "scalar" && argument.target &&
              argument.target.kind !== "geometryValue" && !proveDrawable(argument.target.statementId)))) return null;
      const children: Child[] = [];
      for (const [index, argument] of node.args.entries()) {
        if (argument.kind === "scalar") children.push({ role: { role: "argument", index }, node: argument.expression });
      }
      return children;
    }
    case "collectionIndex":
      return allowCollection && isPrimitiveInspectionCollectionIndex(node)
        ? [{ role: { role: "index" }, node: node.index }] : null;
    case "geometryProperty":
      if (allowCollection && isInspectionCollectionLength(node)) return [];
      if (proveDrawable) return canInspectOrdinaryGeometryProperty(node) &&
        (node.elementId === null || proveDrawable(node.elementId)) ? [] : null;
      return node.elementId && !node.collectionValueId && !node.forGroupOccurrenceTemplateElementId &&
        !node.geometryCollectionPropertyArgument && !node.geometryValueOccurrence && !node.geometryValueBinderId &&
        !node.geometryCarryBindingId ? [] : null;
    case "valueMatch":
      if (!["optional", "choice"].includes(node.scrutinee.type?.kind ?? "") ||
          !["reference", "choiceLiteral", "noneLiteral"].includes(node.scrutinee.kind) ||
          !node.arms.length || node.arms.length >= MAX_NODES) return null;
      return node.arms.map((arm, index) => ({ role: { role: "arm", index }, node: arm.expression }));
    default: return null;
  }
};

export type ScalarInspectionFrame = {
  observe: (node: TypedScalarExpression, evaluation: ScalarEvaluation) => void;
  finish: (published: ScalarEvaluation, wireShellBytes?: (owner: Value) => number) => ScalarInspectionResult | null;
};

export type ScalarInspectionCapture = {
  beginDrawableAttempt: (elementId: string) => boolean;
  canObserveLiteral: () => boolean;
  frame: (owner: { bindingId: string; sourceOrder: number; versionId?: string; statementId?: string } |
    { elementId: string; parameterKey: string },
    node: TypedScalarExpression) => ScalarInspectionFrame | undefined;
  accept: (frame: ScalarInspectionFrame, stable: boolean) => void;
  result: (published?: ScalarEvaluation) => ScalarInspectionResult | undefined;
};

export const createScalarInspectionCapture = (
  selector: ScalarInspectionSelector,
  elements?: ReadonlyMap<string, CadElement>,
  loopRetentionShell?: number
): ScalarInspectionCapture => {
  let accepted: ScalarInspectionFrame | undefined;
  let drawableAttempts = 0;
  let requestedDrawableFrame = false;
  let ambiguousDrawable = false;
  const unavailable = { selector, status: "unavailable", reason: "not-provable" } as const;
  return {
    beginDrawableAttempt: (elementId) => {
      if (selector.ownerKind === undefined || selector.elementId !== elementId) return false;
      drawableAttempts = Math.min(2, drawableAttempts + 1);
      if (drawableAttempts !== 1) accepted = undefined;
      return drawableAttempts === 1;
    },
    canObserveLiteral: () => selector.ownerKind === "drawableNumericLiteral" && drawableAttempts === 1 &&
      runtimeDrawableProof(elements)(selector.elementId),
    frame: (owner, root) => {
      if (selector.ownerKind === "drawableNumericLiteral") return undefined;
      if (selector.ownerKind === "drawableNumeric") {
        if (!("elementId" in owner) || owner.elementId !== selector.elementId ||
            owner.parameterKey !== selector.parameterKey || drawableAttempts !== 1) return undefined;
        if (requestedDrawableFrame) { ambiguousDrawable = true; accepted = undefined; return undefined; }
        requestedDrawableFrame = true;
        if (root.type?.kind !== "number" || !runtimeDrawableProof(elements)(owner.elementId)) return undefined;
      } else if (!("bindingId" in owner) || owner.bindingId !== selector.bindingId || owner.sourceOrder !== selector.sourceOrder ||
          (selector.mode === "ordered" &&
            (owner.versionId !== selector.versionId || owner.statementId !== selector.statementId))) return undefined;
      accepted = undefined;
      if (!sameSpan(root.span, selector.rootSpan)) return undefined;

      // Index only this owner. Parent paths are not copied during discovery.
      const allowOptional = selector.ownerKind === undefined && isLocalOptionalInspectionAddress(selector);
      const childrenByNode = new Map<TypedScalarExpression, readonly Child[]>();
      const pending = [root];
      const proveDrawable = root.type?.kind === "number" ? runtimeDrawableProof(elements) : undefined;
      const controlWitnesses = new Map<TypedScalarExpression, { present: boolean } | { choice: string } | null>();
      while (pending.length) {
        const node = pending.pop()!;
        if (childrenByNode.size + controlWitnesses.size >= MAX_NODES || childrenByNode.has(node) || controlWitnesses.has(node) || !spanValid(node.span) ||
            node.span.start < root.span.start || node.span.end > root.span.end) return undefined;
        if (selector.ownerKind === "drawableNumeric" && !isStaticDrawableNumericInspectionNode(node)) return undefined;
        const children = childrenFor(node, proveDrawable, selector.ownerKind === undefined && selector.mode === "ordered", allowOptional);
        if (!children || children.some(child => child.node.span.start < node.span.start ||
            child.node.span.end > node.span.end)) return undefined;
        const witness = node.kind === "valueMatch" ? node.scrutinee :
          node.kind === "binary" && node.operator === "??" ? node.left : null;
        if (witness) {
          if (!spanValid(witness.span) || witness.span.start < node.span.start || witness.span.end > node.span.end ||
              childrenByNode.has(witness) || controlWitnesses.has(witness)) return undefined;
          controlWitnesses.set(witness, null);
        }
        childrenByNode.set(node, children);
        if (childrenByNode.size + controlWitnesses.size + pending.length + children.length > MAX_NODES) return undefined;
        for (const child of children) pending.push(child.node);
      }
      let target = root;
      const enclosingOptional: Array<{ owner: TypedScalarExpression; witness: TypedScalarExpression; right: TypedScalarExpression }> = [];
      for (const role of selector.targetPath) {
        const child = childrenByNode.get(target)?.find(candidate => sameRole(candidate.role, role));
        if (!child) return undefined;
        if (target.kind === "binary" && target.operator === "??" && target.left.kind === "optionalMember") {
          enclosingOptional.push({ owner: target, witness: target.left, right: target.right });
        }
        target = child.node;
      }
      if (!sameSpan(target.span, selector.targetSpan)) return undefined;
      const values = new Map<TypedScalarExpression, Value>();
      let retained = loopRetentionShell ?? 0;
      if (retained > MAX_BYTES) return undefined;
      let invalid = false;
      return {
        observe: (node, evaluation) => {
          if (invalid) return;
          if (controlWitnesses.has(node)) {
            if (controlWitnesses.get(node) !== null || evaluation.status !== "ok" || !node.type ||
                !scalarExpressionTypesEqual(evaluation.type, node.type) ||
                !scalarValueMatchesType(evaluation.type, evaluation.value)) { invalid = true; return; }
            if (evaluation.type.kind === "optional") {
              controlWitnesses.set(node, { present: evaluation.value.kind !== "none" });
            } else if (evaluation.type.kind === "choice" && evaluation.value.kind === "choice") {
              retained += jsonStringBytes(evaluation.value.value);
              if (retained > MAX_BYTES) { invalid = true; return; }
              controlWitnesses.set(node, { choice: evaluation.value.value });
            } else invalid = true;
            return;
          }
          const value = valueFor(evaluation, node);
          if (!value || !childrenByNode.has(node) || values.has(node)) { invalid = true; return; }
          const bytes = valueBytes(value);
          retained += (loopRetentionShell === undefined ? bytes : rowBytes(2, value) + (node === root ? bytes : 0)) +
            (values.size ? 1 : 2);
          if (retained > MAX_BYTES) { invalid = true; return; }
          values.set(node, value);
        },
        finish: (published, wireShellBytes) => {
          const ownerRoot = values.get(root);
          if (invalid || !ownerRoot || published.status !== "ok" ||
              published.type.kind !== ownerRoot.kind || !sameValue(ownerRoot, published.value)) return null;
          for (const { owner, witness, right } of enclosingOptional) {
            const observation = controlWitnesses.get(witness);
            if (!values.has(owner) || !observation || !("present" in observation) || observation.present || !values.has(right)) return null;
          }

          const rows: ScalarInspectionNode[] = [];
          type Row = { node: TypedScalarExpression; parent: Row | null; role?: ScalarInspectionRole; depth: number; pathBytes: number };
          const work: Row[] = [{ node: target, parent: null, depth: 0, pathBytes: 2 }];
          let bytes = wireShellBytes?.(ownerRoot) ?? resultShellBytes(selector, ownerRoot);
          if (bytes > MAX_BYTES) return null;
          while (work.length) {
            const row = work.pop()!;
            const value = values.get(row.node);
            if (!value || rows.length >= MAX_NODES) return null;
            bytes += (rows.length ? 1 : 0) + rowBytes(row.pathBytes, value);
            if (bytes > MAX_BYTES) return null;
            const path: ScalarInspectionRole[] = [];
            for (let current: Row | null = row; current?.role; current = current.parent) path.push(current.role);
            path.reverse();
            rows.push({ path, span: row.node.span, value });
            const children = childrenByNode.get(row.node)!;
            let reached = children.length;
            if (row.node.kind === "binary" && (row.node.operator === "&&" || row.node.operator === "||")) {
              const left = values.get(row.node.left);
              if (!left || left.kind !== "boolean") return null;
              if (left.value === (row.node.operator === "||")) {
                if (values.has(row.node.right)) return null;
                reached = 1;
              }
            }
            if (row.node.kind === "binary" && row.node.operator === "??") {
              const witness = controlWitnesses.get(row.node.left);
              if (!witness || !("present" in witness) || values.has(row.node.right) === witness.present) return null;
              reached = witness.present ? 0 : 1;
            }
            let first = 0;
            if (row.node.kind === "valueMatch") {
              const witness = controlWitnesses.get(row.node.scrutinee);
              if (!witness) return null;
              const label = "choice" in witness ? witness.choice : witness.present ? "some" : "none";
              const matches = row.node.arms.flatMap((arm, i) => arm.label === label ? [i] : []);
              if (matches.length !== 1) return null;
              first = matches[0]!;
              if (children.some((child, i) => i !== first && values.has(child.node))) return null;
              reached = first + 1;
            }
            let unreached = -1;
            if (row.node.kind === "valueIf") {
              const reachedCondition = values.get(row.node.condition);
              if (reachedCondition?.kind !== "boolean") return null;
              unreached = reachedCondition.value ? 2 : 1;
              if (values.has(children[unreached]!.node)) return null;
            }
            for (let i = reached - 1; i >= first; i--) {
              if (i === unreached) continue;
              const child = children[i]!;
              work.push({
                node: child.node, parent: row, role: child.role, depth: row.depth + 1,
                pathBytes: appendedRoleBytes(row.pathBytes, child.role, row.depth)
              });
            }
          }
          const result = { selector, status: "ok", ownerRoot, nodes: rows } as const;
          return new TextEncoder().encode(JSON.stringify(result)).length <= MAX_BYTES ? result : null;
        }
      };
    },
    accept: (frame, stable) => { accepted = stable ? frame : undefined; },
    result: (published) => {
      const absent = () => unavailableBytes(selector) <= MAX_BYTES &&
        new TextEncoder().encode(JSON.stringify(unavailable)).length <= MAX_BYTES ? unavailable : undefined;
      if (selector.ownerKind === "drawableNumericLiteral") {
        if (drawableAttempts !== 1 || published?.status !== "ok" || published.type.kind !== "number" ||
            published.value.kind !== "number" || !Number.isFinite(published.value.value)) return absent();
        const value = published.value;
        const literal = { selector, status: "ok", ownerRoot: value,
          nodes: [{ path: [], span: selector.rootSpan, value }] } as const;
        return new TextEncoder().encode(JSON.stringify(literal)).length <= MAX_BYTES ? literal : absent();
      }
      return (!ambiguousDrawable && (selector.ownerKind === undefined || drawableAttempts === 1) &&
        published && accepted?.finish(published)) || absent();
    }
  };
};

export const sameScalarInspectionSelector = (
  left: ScalarInspectionSelector | undefined, right: ScalarInspectionSelector | undefined
): boolean =>
  left === right || !!left && !!right &&
  left.mode === right.mode &&
  (left.ownerKind !== undefined
    ? right.ownerKind === left.ownerKind && left.elementId === right.elementId && left.parameterKey === right.parameterKey
    : right.ownerKind === undefined && left.bindingId === right.bindingId && left.sourceOrder === right.sourceOrder &&
      (left.mode !== "ordered" || right.mode === "ordered" &&
        left.versionId === right.versionId && left.statementId === right.statementId)) &&
  sameSpan(left.rootSpan, right.rootSpan) && sameSpan(left.targetSpan, right.targetSpan) &&
  left.targetPath.length === right.targetPath.length &&
  left.targetPath.every((role, index) => sameRole(role, right.targetPath[index]!));

const valueValid = (value: unknown): value is Value => {
  if (!keys(value, ["kind", "value"])) return false;
  if (value.kind === "boolean") return typeof value.value === "boolean";
  if (value.kind === "string") return typeof value.value === "string";
  return value.kind === "number" && typeof value.value === "number" && Number.isFinite(value.value);
};

export const parseScalarInspectionResult = (value: unknown): ScalarInspectionResult | undefined => {
  if (keys(value, ["selector", "status", "reason"])) {
    const { selector, status, reason } = value;
    if (status !== "unavailable" || reason !== "not-provable" || !isScalarInspectionSelector(selector)) return undefined;
    return unavailableBytes(selector) <= MAX_BYTES && new TextEncoder().encode(JSON.stringify(value)).length <= MAX_BYTES
      ? { selector, status, reason } : undefined;
  }
  if (!keys(value, ["selector", "status", "ownerRoot", "nodes"])) return undefined;
  const { selector, status, ownerRoot, nodes } = value;
  if (status !== "ok" || !isScalarInspectionSelector(selector) || !valueValid(ownerRoot) ||
      (selector.ownerKind !== undefined && ownerRoot.kind !== "number") ||
      !Array.isArray(nodes) || !nodes.length || nodes.length > MAX_NODES) return undefined;
  let bytes = resultShellBytes(selector, ownerRoot);
  const seen = new Set<string>();
  const retained: ScalarInspectionNode[] = [];
  for (const node of nodes) {
    if (!keys(node, ["path", "span", "value"]) || !spanValid(node.span) ||
        node.span.start < selector.targetSpan.start || node.span.end > selector.targetSpan.end ||
        !valueValid(node.value) || !Array.isArray(node.path) || node.path.length >= MAX_NODES) return undefined;
    let pathBytes = 2;
    for (let index = 0; index < node.path.length; index++) {
      const role = node.path[index];
      if (!roleValid(role) || role.role === "index" && (selector.ownerKind !== undefined || selector.mode !== "ordered")) return undefined;
      pathBytes = appendedRoleBytes(pathBytes, role, index);
      if (pathBytes > MAX_BYTES) return undefined;
    }
    bytes += (retained.length ? 1 : 0) + rowBytes(pathBytes, node.value);
    if (bytes > MAX_BYTES) return undefined;
    const path: ScalarInspectionRole[] = [];
    const codes: string[] = [];
    for (const role of node.path as ScalarInspectionRole[]) {
      path.push(role);
      codes.push("index" in role ? `${role.role}:${role.index}` : role.role);
    }
    const identity = codes.join("/");
    if (seen.has(identity) || (!path.length
      ? retained.length > 0 || !sameSpan(node.span, selector.targetSpan)
      : retained.length === 0 || !seen.has(codes.slice(0, -1).join("/")))) return undefined;
    seen.add(identity);
    retained.push({ path, span: node.span, value: node.value });
  }
  if (selector.ownerKind === "drawableNumericLiteral" &&
      (retained.length !== 1 || retained[0]!.path.length || !sameValue(ownerRoot, retained[0]!.value))) return undefined;
  const result = { selector, status, ownerRoot, nodes: retained } as const;
  return new TextEncoder().encode(JSON.stringify(result)).length <= MAX_BYTES ? result : undefined;
};

// Direct-body loop capture has its own fail-closed wire protocol. It is not a
// declaration selector: a binder has no authored initializer address.
export type { LoopScalarInspectionSelector, LoopScalarInspectionResult } from "@nuinuicad/nui-language";

const nonEmptyString = (value: unknown): value is string => typeof value === "string" && value.length > 0;
const loopIdentityKeys = ["ownerStatementId", "ownerElementId", "scopeId", "iterationBindingId", "bindingId"] as const;
const loopAddressKeys = ["statementId", "sourceOrder", "rootSpan", "targetSpan", "targetPath"] as const;
const loopWitnessKeys = [
  "route", "ownerElementId", "instanceElementId", "scopeId", "iterationBindingId",
  "iterationIndex", "rootInvocations", "iterationStarts", "terminal"
] as const;
const loopProducerKeys = ["bindingId", "scopeId", "sourceOrder", "starts", "outcome"] as const;

const boundedLoopPathBytes = (path: unknown, route: "generic" | "ordered"): number | undefined => {
  if (!Array.isArray(path) || path.length >= MAX_NODES) return undefined;
  let size = 2;
  for (const [index, role] of path.entries()) {
    if (!roleValid(role) || (role.role === "index" && route !== "ordered")) return undefined;
    size = appendedRoleBytes(size, role, index);
    if (size > MAX_BYTES) return undefined;
  }
  return size;
};

const loopTemplateEntryBytes = (elementId: string): number =>
  jsonObjectBytes([["elementId", jsonStringBytes(elementId)], ["sourceOrder", jsonNumberBytes]]);

const collectionIdentityKeys = ["valueId", "sourceOrder", "elementType"] as const;
const collectionIdentityValid = (value: unknown): value is LoopCollectionIdentity =>
  keys(value, collectionIdentityKeys) && nonEmptyString(value.valueId) && natural(value.sourceOrder) &&
  (value.elementType === "number" || value.elementType === "boolean" || value.elementType === "string");

const collectionIdentityBudget = (identity: LoopCollectionIdentity): number => jsonObjectBytes([
  ["valueId", jsonStringBytes(identity.valueId)], ["sourceOrder", jsonNumberBytes],
  ["elementType", jsonStringBytes(identity.elementType)]
]);

const ancestorIdentityKeys = ["ownerStatementId", "ownerElementId", "scopeId", "iterationBindingId"] as const;
const ancestorIdentityStrings = (value: Record<string, unknown>): boolean =>
  ancestorIdentityKeys.every(key => nonEmptyString(value[key]));

const ancestorIdentityBudget = (ancestor: LoopRangeAncestorIdentity) =>
  ancestorIdentityKeys.map(key => [key, jsonStringBytes(ancestor[key])] as const);

const loopSelectorBudget = (selector: LoopScalarInspectionSelector): number => {
  let sequenceBytes = 2;
  if (selector.route === "ordered") {
    for (const [index, entry] of selector.templateSequence.entries()) {
      sequenceBytes += (index > 0 ? 1 : 0) + loopTemplateEntryBytes(entry.elementId);
      if (sequenceBytes > MAX_BYTES) return sequenceBytes;
    }
  }
  const pathBytes = selector.kind === "loop-binder" ? 0 : boundedLoopPathBytes(selector.targetPath, selector.route);
  if (pathBytes === undefined) return Infinity;
  return jsonObjectBytes([
    ["kind", jsonStringBytes(selector.kind)], ["mode", jsonStringBytes(selector.mode)], ["route", jsonStringBytes(selector.route)],
    ...loopIdentityKeys.map(key => [key, jsonStringBytes(selector[key])] as const),
    ...(selector.collection ? [["collection", collectionIdentityBudget(selector.collection)]] as const : []),
    ...(selector.ancestor ? [["ancestor", jsonObjectBytes(ancestorIdentityBudget(selector.ancestor))]] as const : []),
    ...(selector.kind === "loop-binder" ? [] : [
      ["statementId", jsonStringBytes(selector.statementId)], ["sourceOrder", jsonNumberBytes],
      ["rootSpan", spanBytes], ["targetSpan", spanBytes], ["targetPath", pathBytes]
    ] as const),
    ...(selector.route === "ordered" ? [["templateSequence", sequenceBytes], ["exitSourceOrder", jsonNumberBytes]] as const : []),
    ...("versionId" in selector ? [["versionId", jsonStringBytes(selector.versionId)]] as const : [])
  ]);
};

export const isLoopScalarInspectionSelector = (value: unknown): value is LoopScalarInspectionSelector => {
  if (!value || typeof value !== "object" || !("kind" in value) || !("route" in value)) return false;
  const binder = value.kind === "loop-binder";
  if (!binder && value.kind !== "loop-const-name" && value.kind !== "loop-const-expression") return false;
  const ordered = value.route === "ordered";
  if (!ordered && value.route !== "generic") return false;
  if (!keys(value, [
    "kind", "mode", "route", ...loopIdentityKeys, ...(binder ? [] : loopAddressKeys),
    ...("collection" in value ? ["collection"] : []),
    ...("ancestor" in value ? ["ancestor"] : []),
    ...(ordered ? ["templateSequence", "exitSourceOrder", ...(binder ? [] : ["versionId"])] : [])
  ])) return false;
  const wire = value as Record<string, unknown>;
  if ((wire.mode !== "ordered" && (ordered || wire.mode !== "ordinary")) ||
      !loopIdentityKeys.every(key => nonEmptyString(wire[key]))) return false;
  if (("collection" in wire && !collectionIdentityValid(wire.collection)) ||
      (binder ? wire.bindingId !== wire.iterationBindingId : wire.bindingId === wire.iterationBindingId)) return false;
  if ("ancestor" in wire) {
    const ancestor = wire.ancestor;
    if ("collection" in wire || !keys(ancestor, ancestorIdentityKeys) || !ancestorIdentityStrings(ancestor) ||
        ancestorIdentityKeys.some(key => ancestor[key] === wire[key])) return false;
  }
  if (ordered) {
    if (!natural(wire.exitSourceOrder) || !Array.isArray(wire.templateSequence) ||
        wire.templateSequence.length > MAX_NODES || (!binder && !nonEmptyString(wire.versionId))) return false;
    const seen = new Set<string>();
    let previous = -1, bytes = 2;
    for (const [index, entry] of wire.templateSequence.entries()) {
      if (!keys(entry, ["elementId", "sourceOrder"]) || !nonEmptyString(entry.elementId) ||
          !natural(entry.sourceOrder) || entry.sourceOrder <= previous || entry.sourceOrder >= wire.exitSourceOrder ||
          seen.has(entry.elementId)) return false;
      bytes += (index > 0 ? 1 : 0) + loopTemplateEntryBytes(entry.elementId);
      if (bytes > MAX_BYTES) return false;
      previous = entry.sourceOrder;
      seen.add(entry.elementId);
    }
  }
  if (!binder) {
    const pathBytes = boundedLoopPathBytes(wire.targetPath, ordered ? "ordered" : "generic");
    if (!nonEmptyString(wire.statementId) || !natural(wire.sourceOrder) ||
        (ordered && (!natural(wire.exitSourceOrder) || wire.sourceOrder >= wire.exitSourceOrder)) ||
        !spanValid(wire.rootSpan) || !spanValid(wire.targetSpan) ||
        wire.targetSpan.start < wire.rootSpan.start || wire.targetSpan.end > wire.rootSpan.end ||
        pathBytes === undefined || (wire.kind === "loop-const-name" &&
          (pathBytes !== 2 || !sameSpan(wire.rootSpan, wire.targetSpan)))) return false;
  }
  // Exact key sets and all member types were checked before the bounded encoding.
  return loopSelectorBudget(value as LoopScalarInspectionSelector) <= MAX_BYTES &&
    new TextEncoder().encode(JSON.stringify(value)).length <= MAX_BYTES;
};

export { sameLoopScalarInspectionSelector } from "@nuinuicad/nui-language";

const loopWitnessBudget = (witness: LoopWireWitness, producer: LoopWireProducer | undefined): number =>
  jsonObjectBytes([
    ["route", jsonStringBytes(witness.route)], ["ownerElementId", jsonStringBytes(witness.ownerElementId)],
    ["instanceElementId", jsonStringBytes(witness.instanceElementId)], ["scopeId", jsonStringBytes(witness.scopeId)],
    ["iterationBindingId", jsonStringBytes(witness.iterationBindingId)], ["iterationIndex", jsonNumberBytes],
    ["rootInvocations", jsonNumberBytes], ["iterationStarts", jsonNumberBytes], ["terminal", jsonStringBytes(witness.terminal)],
    ...(witness.collection ? [["collection", collectionIdentityBudget(witness.collection)]] as const : []),
    ...(witness.ancestor ? [["ancestor", jsonObjectBytes([
      ...ancestorIdentityBudget(witness.ancestor), ["instanceElementId", jsonStringBytes(witness.ancestor.instanceElementId)],
      ["iterationIndex", jsonNumberBytes], ["invocations", jsonNumberBytes], ["iterationStarts", jsonNumberBytes],
      ["terminal", jsonStringBytes(witness.ancestor.terminal)]
    ])]] as const : []),
    ...(producer ? [["producer", jsonObjectBytes([
      ["bindingId", jsonStringBytes(producer.bindingId)], ["scopeId", jsonStringBytes(producer.scopeId)],
      ["sourceOrder", jsonNumberBytes], ["starts", jsonNumberBytes], ["outcome", jsonStringBytes(producer.outcome)],
      ...(producer.outcome === "committed" ? [
        ["statementId", jsonStringBytes(producer.statementId)], ["versionId", jsonStringBytes(producer.versionId)]
      ] as const : [])
    ])]] as const : [])
  ]);

export const loopConstResultShellBytes = (
  selector: LoopScalarInspectionSelector, witness: LoopWireWitness, producer: LoopWireProducer, ownerRoot?: Value
): number => jsonObjectBytes([
  ["selector", loopSelectorBudget(selector)], ["status", jsonStringBytes("ok")],
  ["witness", loopWitnessBudget(witness, producer)], ["ownerRoot", ownerRoot ? valueBytes(ownerRoot) : 0], ["nodes", 2]
]);

const loopWitnessMatches = (value: unknown, selector: LoopScalarInspectionSelector): value is LoopWireWitness => {
  if (!keys(value, [...loopWitnessKeys, ...(selector.collection ? ["collection"] : []),
      ...(selector.ancestor ? ["ancestor"] : []), ...(selector.kind === "loop-binder" ? [] : ["producer"])]) ||
      (selector.collection && (!collectionIdentityValid(value.collection) ||
        !sameLoopCollectionIdentity(value.collection, selector.collection))) ||
      value.route !== selector.route || value.ownerElementId !== selector.ownerElementId ||
      value.scopeId !== selector.scopeId ||
      value.iterationBindingId !== selector.iterationBindingId || value.iterationIndex !== 0 ||
      value.rootInvocations !== 1 || value.iterationStarts !== 1 || value.terminal !== "completed") return false;
  if (selector.ancestor) {
    const ancestor = value.ancestor;
    if (!keys(ancestor, [...ancestorIdentityKeys, "instanceElementId", "iterationIndex", "invocations",
      "iterationStarts", "terminal"]) ||
        ancestorIdentityKeys.some(key => ancestor[key] !== selector.ancestor?.[key]) ||
        ancestor.instanceElementId !== selector.ancestor.ownerElementId || ancestor.iterationIndex !== 0 ||
        ancestor.invocations !== 1 || ancestor.iterationStarts !== 1 || ancestor.terminal !== "completed" ||
        value.instanceElementId !== forGroupGeneratedElementId({
          forGroupId: selector.ancestor.ownerElementId, templateElementId: selector.ownerElementId, iterationIndex: 0
        })) return false;
  } else if (value.instanceElementId !== selector.ownerElementId) return false;
  if (selector.kind === "loop-binder") return true;
  const producer = value.producer;
  return keys(producer, selector.route === "ordered" ? [...loopProducerKeys, "statementId", "versionId"] : loopProducerKeys) &&
    producer.bindingId === selector.bindingId && producer.scopeId === selector.scopeId &&
    producer.sourceOrder === selector.sourceOrder && producer.starts === 1 &&
    (selector.route === "ordered" ? producer.outcome === "committed" && producer.statementId === selector.statementId &&
      producer.versionId === selector.versionId : producer.outcome === "stable");
};

export const parseLoopScalarInspectionResult = (value: unknown): LoopScalarInspectionResult | undefined => {
  if (!value || typeof value !== "object" || !("selector" in value) || !isLoopScalarInspectionSelector(value.selector)) return undefined;
  const selector = value.selector;
  const wire = value as Record<string, unknown>;
  const exactKeys = (expected: readonly string[]): boolean => keys(value, expected);
  const selectorSize = loopSelectorBudget(selector);
  const exactBytesFit = () => new TextEncoder().encode(JSON.stringify(value)).length <= MAX_BYTES;
  if (exactKeys(["selector", "status", "reason"])) {
    return wire.status === "unavailable" && wire.reason === "not-provable" && jsonObjectBytes([
      ["selector", selectorSize], ["status", jsonStringBytes("unavailable")], ["reason", jsonStringBytes("not-provable")]
    ]) <= MAX_BYTES && exactBytesFit() ? { selector, status: wire.status, reason: wire.reason } : undefined;
  }
  if (selector.kind === "loop-binder") {
    if (!exactKeys(["selector", "status", "witness", "value"]) || wire.status !== "ok" ||
        !loopWitnessMatches(wire.witness, selector) || !valueValid(wire.value) ||
        wire.value.kind !== (selector.collection?.elementType ?? "number") ||
        jsonObjectBytes([["selector", selectorSize], ["status", jsonStringBytes("ok")],
          ["witness", loopWitnessBudget(wire.witness, undefined)], ["value", valueBytes(wire.value)]]) > MAX_BYTES ||
        !exactBytesFit()) return undefined;
    return { selector, status: wire.status, witness: wire.witness, value: wire.value };
  }
  if (!exactKeys(["selector", "status", "witness", "ownerRoot", "nodes"]) || wire.status !== "ok" ||
      !loopWitnessMatches(wire.witness, selector) || !valueValid(wire.ownerRoot) ||
      (selector.ancestor && wire.ownerRoot.kind !== "number") ||
      !Array.isArray(wire.nodes) || !wire.nodes.length || wire.nodes.length > MAX_NODES) return undefined;
  const witness = wire.witness as LoopWireWitness & { producer: LoopWireProducer };
  let bytes = loopConstResultShellBytes(selector, witness, witness.producer, wire.ownerRoot);
  if (bytes > MAX_BYTES) return undefined;
  const paths = new Set<string>();
  const retained: ScalarInspectionNode[] = [];
  for (const node of wire.nodes) {
    if (!keys(node, ["path", "span", "value"]) || !spanValid(node.span) || !valueValid(node.value) ||
        node.span.start < selector.targetSpan.start || node.span.end > selector.targetSpan.end) return undefined;
    const size = boundedLoopPathBytes(node.path, selector.route);
    if (size === undefined) return undefined;
    bytes += (retained.length > 0 ? 1 : 0) + rowBytes(size, node.value);
    if (bytes > MAX_BYTES) return undefined;
    const path = node.path as ScalarInspectionRole[];
    const roles = path.map(role => "index" in role ? `${role.role}:${role.index}` : role.role);
    const key = roles.join("/");
    if (paths.has(key) || (roles.length > 0 ? !paths.has(roles.slice(0, -1).join("/")) :
      retained.length > 0 || !sameSpan(node.span, selector.targetSpan) ||
      (selector.targetPath.length === 0 && !sameValue(node.value, wire.ownerRoot)))) return undefined;
    paths.add(key);
    retained.push({ path, span: node.span, value: node.value });
  }
  return exactBytesFit() ? { selector, status: wire.status, witness, ownerRoot: wire.ownerRoot, nodes: retained } : undefined;
};
