import { type CadElement, type ScalarExpressionResolvedGeometryTarget, scalarTypesEqual, scalarValueMatchesType, type DslLocalRangeInspectionSite, type ScalarEvaluation,
  type ScalarValue, type TypedScalarExpression } from "@nuinuicad/nui-language";
import { createScalarInspectionCapture, type ScalarInspectionCapture, type ScalarInspectionFrame } from "./scalarInspection";

const rowLimit = 1_000;
const nodeLimit = 20_000;
const byteLimit = 1_048_576;
type PrimitiveValue = Extract<ScalarValue, { kind: "number" | "boolean" | "string" }>;
type MemberType = NonNullable<DslLocalRangeInspectionSite["collection"]>["valueType"];
export type LocalLoopInspectionSelector = Omit<DslLocalRangeInspectionSite, "token" | "expression" | "sourceRevision" | "carrySourceStatementId" | "generatedInput">;
export const localLoopInspectionSelectorFor = (site: DslLocalRangeInspectionSite): LocalLoopInspectionSelector => ({
  ownerStatementId: site.ownerStatementId,
  ownerElementId: site.ownerElementId,
  scopeId: site.scopeId,
  iterationBindingId: site.iterationBindingId,
  requiresExecutionOrdering: site.requiresExecutionOrdering,
  ...(site.moduleInstanceId ? { moduleInstanceId: site.moduleInstanceId } : {}),
  ...(site.collection ? { collection: site.collection } : {}),
  ...(site.ancestor ? { ancestor: site.ancestor } : {}),
  ...(site.carryPhase ? { carryPhase: site.carryPhase } : {}),
  selected: site.selected
});
type Route = "generic" | "ordered";
type Terminal =
  | { route: "generic"; terminal: "retired" }
  | { route: "ordered"; terminal: "committed" };
type Skip = { kind: "unreached" | "failed" | "budget"; nodes?: number };
type Success = { kind: "success"; value: PrimitiveValue; nodes: number; probed?: true };
type Outcome = Skip | Success;

export type LocalLoopInspectionRow = Terminal & {
  ordinal: number;
  binder: number;
  nodes: number;
  member?: ScalarValue;
  path?: readonly { ordinal: number; binder: number }[];
  value: PrimitiveValue;
};

export type LocalLoopInspectionResult = {
  selector: LocalLoopInspectionSelector;
  status: "complete" | "truncated";
  unreached: boolean;
  failed: boolean;
  nodeCount: number;
  rows: readonly LocalLoopInspectionRow[];
  /** Actual ordered invocation, not an occurrence row or a next commit. */
  seedInvocation?: { terminal: "completed"; iterationCount: number; value: Extract<PrimitiveValue,{kind:"number"}> };
};

const encoder = new TextEncoder();
const bytesOf = (value: unknown) => encoder.encode(JSON.stringify(value)).length;
// JSON engines print finite floats differently. Give every runtime numeric
// field the same cross-engine bound, then measure the identical string keys.
const measuredRowBytes = (row: LocalLoopInspectionRow): number => {
  const bound = (value: number) => 32 - bytesOf(value);
  return bytesOf(row) + bound(row.binder) + (row.value.kind === "number" ? bound(row.value.value) : 0) +
    (row.member?.kind === "number" ? bound(row.member.value) : 0) +
    (row.path?.reduce((size, step) => size + bound(step.binder), 0) ?? 0);
};
const natural = (value: number) => Number.isSafeInteger(value) && value >= 0;
const validValue = (value: PrimitiveValue, expected: PrimitiveValue["kind"]) => value.kind === expected &&
  (value.kind === "number" ? Number.isFinite(value.value) :
    value.kind === "string" ? typeof value.value === "string" : typeof value.value === "boolean");

export const localLoopMemberTypeMatches = (
  expected: MemberType, actual: ScalarEvaluation["type"] | undefined
): boolean => typeof expected === "string" ? actual?.kind === expected
  : expected.kind === "optional" ? actual?.kind === "optional" && actual.valueType.kind === "number"
    : expected.kind === "recordField" ? actual?.kind === "number"
      : expected.kind === "choice" && actual?.kind === "choice" && scalarTypesEqual(expected, actual);

export const localLoopMemberMatches = (expected: MemberType, value: ScalarValue): boolean => {
  if (value.kind === "number" && !Number.isFinite(value.value)) return false;
  if (typeof expected === "string") {
    return (value.kind === "number" || value.kind === "boolean" || value.kind === "string") && validValue(value, expected);
  }
  return expected.kind === "recordField" ? value.kind === "number" :
    expected.kind !== "geometryMember" && scalarValueMatchesType(expected, value);
};

const numericInspectionRootReads = (
  root: TypedScalarExpression | undefined, readsSelected: (node: TypedScalarExpression) => boolean,
  allowsGeometry = false
): boolean => {
  if (!root) return false;
  const pending = [root];
  let count = 0;
  let found = false;
  while (pending.length) {
    const node = pending.pop()!;
    if (++count + pending.length > nodeLimit || node.type?.kind !== "number") return false;
    switch (node.kind) {
      case "numberLiteral": break;
      case "reference":
        if (!node.bindingId) return false;
        found ||= readsSelected(node);
        break;
      case "geometryProperty":
        if (!allowsGeometry || !readsSelected(node)) return false;
        found = true;
        break;
      case "unary": pending.push(node.operand); break;
      case "group": pending.push(node.expression); break;
      case "binary": pending.push(node.right, node.left); break;
      default: return false;
    }
  }
  return found;
};

/** Runtime independently verifies the selected initializer reads the projected field. */
export const orderedRecordInspectionRootMatches = (root: TypedScalarExpression | undefined, bindingId: string): boolean =>
  numericInspectionRootReads(root, node => node.kind === "reference" && node.bindingId === bindingId);

type LoopGeometryKind = Extract<NonNullable<LocalLoopInspectionSelector["collection"]>["valueType"],
  { kind: "geometryMember" }>["geometryKind"];

const isLoopGeometryProperty = (node: TypedScalarExpression, binderId: string, geometryKind: LoopGeometryKind): boolean =>
  node.kind === "geometryProperty" && node.geometryValueBinderId === binderId && node.elementId === null &&
  node.geometryValueOccurrence === undefined && node.geometryCollectionPropertyArgument === undefined &&
  node.geometryCarryBindingId === undefined && node.forGroupOccurrenceTemplateElementId === undefined &&
  (geometryKind === "point" ? node.property === "x" || node.property === "y" : node.property === "length");

export const geometryInspectionRootMatches = (root: TypedScalarExpression | undefined, binderId: string,
  geometryKind: LoopGeometryKind): boolean =>
  numericInspectionRootReads(root, node => isLoopGeometryProperty(node, binderId, geometryKind), true);

export const localLoopInspectionResultShellBytes = (selector: LocalLoopInspectionSelector) =>
  bytesOf({ selector, status: "truncated", unreached: false, failed: false, nodeCount: nodeLimit, rows: [] });

/**
 * Collect from a single canonical root range invocation, not from its generated
 * geometry or final binding history. The owner supplies the actual preparation
 * count and calls retire only after the matching frame retires or commits.
 * A failure in the invocation proof withholds the whole result. A value budget
 * stops retaining a prefix, not the evaluator and not proof of terminal exit.
 */
export const createLocalLoopInspectionCapture = (
  selector: LocalLoopInspectionSelector,
  prepared: { route: Route; iterationCount?: number; ordinalOffset?: number },
  limits = { rows: rowLimit, nodes: nodeLimit, bytes: byteLimit }
) => {
  if (!natural(limits.rows) || limits.rows > rowLimit ||
      !natural(limits.nodes) || limits.nodes > nodeLimit ||
      !natural(limits.bytes) || limits.bytes > byteLimit) return undefined;
  const ordinalOffset = prepared.ordinalOffset ?? 0;
  const seedInvocation=selector.carryPhase?.kind==="seed"&&prepared.iterationCount!==1;
  if (selector.carryPhase && (prepared.route !== "ordered" || (!seedInvocation&&prepared.iterationCount !== 1) ||
      ordinalOffset !== 0 || selector.collection&&(!seedInvocation||selector.collection.valueType!=="number") ||
      seedInvocation&&!selector.collection&&(prepared.iterationCount===0||(prepared.iterationCount??0)>1000)) ||
      !natural(ordinalOffset) || (ordinalOffset !== 0 && !selector.ancestor) ||
      (prepared.iterationCount !== undefined && !natural(ordinalOffset + prepared.iterationCount)) ||
      (selector.moduleInstanceId && prepared.route !== "ordered") ||
      (prepared.iterationCount !== undefined && !natural(prepared.iterationCount)) ||
      (prepared.iterationCount === undefined && !selector.ancestor) || (prepared.route === "ordered" && !selector.requiresExecutionOrdering) ||
      bytesOf(selector) > byteLimit) return undefined;
  const rows: LocalLoopInspectionRow[] = [];
  const shell = localLoopInspectionResultShellBytes(selector);
  if (shell > limits.bytes) return undefined;
  let remainingBytes = limits.bytes - shell;
  const ancestorDepth = localLoopAncestorIds(selector).length;
  const identityNodes = 1 + (selector.collection ? 1 : 0) + (ancestorDepth ? ancestorDepth + 1 : 0);
  let remainingNodes = limits.nodes;
  let attempted = 0;
  let valid = true;
  let completed = false;
  let truncated = false;
  let unreached = false;
  let failed = false;
  let observedSeed: ScalarEvaluation | undefined;
  const collectionType = selector.collection?.valueType;
  const geometryMember = typeof collectionType === "object" && collectionType.kind === "geometryMember";
  if (geometryMember && ((selector.selected.kind !== "const-name" && selector.selected.kind !== "const-expression") ||
      selector.selected.valueType !== "number" || selector.ancestor)) return undefined;
  if (selector.selected.kind === "binder" && typeof collectionType === "object") return undefined;
  const expected = selector.selected.kind === "binder"
    ? typeof collectionType === "string" ? collectionType : "number"
    : selector.selected.valueType;

  return {
    observeSeedInvocation(value: ScalarEvaluation) {
      if (!seedInvocation||!valid||completed||observedSeed!==undefined) { valid=false; return; }
      observedSeed=value;
    },
    spent: () => ({rows: rows.length, nodes: limits.nodes - remainingNodes, rowBytes: limits.bytes - shell - remainingBytes}),
    /** The observer must not allocate a frame larger than this request budget. */
    budgetForNext: () => valid && !completed && !truncated && rows.length < limits.rows && remainingBytes > 0 && remainingNodes > identityNodes
      ? { nodes: remainingNodes - identityNodes, bytes: remainingBytes } : undefined,
    retire(ordinal: number, binder: number, witness: Terminal, outcome: Outcome, member?: ScalarValue, ancestry?: { prefix: NonNullable<LocalLoopInspectionRow["path"]>; innerOrdinal: number }) {
      if (seedInvocation || !valid || completed || !natural(ordinal) || ordinal !== attempted ||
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
      if (outcome.kind === "budget") {
        const spent = outcome.nodes ?? 0;
        if (!natural(spent) || spent > remainingNodes) { valid = false; return; }
        remainingNodes -= spent;
        truncated = true;
        return;
      }
      if (outcome.kind !== "success" || !validValue(outcome.value, expected) ||
          !natural(outcome.nodes) || outcome.nodes === 0 ||
          (selector.collection
            ? binder !== (ancestry?.innerOrdinal ?? ordinal) || (geometryMember
              ? member !== undefined
              : !member || !localLoopMemberMatches(selector.collection.valueType, member))
            : member !== undefined) ||
          Boolean(ancestry) !== Boolean(selector.ancestor) ||
          (ancestry && (ancestry.prefix.length !== ancestorDepth || !natural(ancestry.innerOrdinal) ||
            !ancestry.prefix.every(step => natural(step.ordinal) && Number.isFinite(step.binder)))) ||
          (selector.selected.kind === "binder" && (member && member.kind !== "none" ? outcome.value.value !== member.value : outcome.value.value !== binder))) {
        valid = false;
        return;
      }
      const nodes = outcome.nodes + identityNodes;
      if (outcome.probed) {
        if (outcome.nodes > remainingNodes) { valid = false; return; }
        remainingNodes -= outcome.nodes;
      }
      const rowDebit = outcome.probed ? identityNodes : nodes;
      if (truncated || rows.length === limits.rows || rowDebit > remainingNodes ||
          (outcome.value.kind === "string" && outcome.value.value.length > remainingBytes) ||
          (member?.kind === "string" && member.value.length > remainingBytes)) {
        truncated = true;
        return;
      }
      const row: LocalLoopInspectionRow = {
        ...witness, ordinal: ordinal + ordinalOffset, binder, nodes, ...(member ? { member } : {}),
        ...(ancestry ? { path: [...ancestry.prefix, { ordinal: ancestry.innerOrdinal, binder }] } : {}),
        value: outcome.value
      };
      const bytes = measuredRowBytes(row) + (rows.length ? 1 : 0);
      if (bytes > remainingBytes) {
        truncated = true;
        return;
      }
      remainingBytes -= bytes;
      remainingNodes -= rowDebit;
      rows.push(row);
    },
    finish(completion: "complete" | "aborted", nestedCount?: number): LocalLoopInspectionResult | undefined {
      if(seedInvocation){
        if(!valid||completed||completion!=="complete"||!observedSeed||prepared.iterationCount===undefined){valid=false;return undefined;}
        completed=true;
        if(observedSeed.status!=="ok")return {selector,status:"complete",unreached:false,failed:true,nodeCount:0,rows:[]};
        if(observedSeed.type.kind!=="number"||observedSeed.value.kind!=="number"||!Number.isFinite(observedSeed.value.value))return undefined;
        const result:LocalLoopInspectionResult={selector,status:"complete",unreached:false,failed:false,nodeCount:1,rows:[],
          seedInvocation:{terminal:"completed",iterationCount:prepared.iterationCount,value:observedSeed.value}};
        return limits.rows>=1&&limits.nodes>=1&&bytesOf(result)+32-bytesOf(observedSeed.value.value)<=limits.bytes?result:undefined;
      }
      if (!valid || completed || completion !== "complete" || attempted !== (prepared.iterationCount ?? nestedCount)) {
        valid = false;
        return undefined;
      }
      completed = true;
      return { selector, status: truncated ? "truncated" : "complete", unreached, failed, nodeCount: limits.nodes - remainingNodes, rows };
    }
  };
};

type SelectedExpression = Extract<LocalLoopInspectionSelector["selected"], { kind: "const-name" | "const-expression" }>;

type ReachIdentity = { root: TypedScalarExpression; target: TypedScalarExpression };
export const createLocalLoopExpressionProbe = (
  selected: SelectedExpression, route: Route, budget: { nodes: number; bytes: number } | undefined,
  index: { target?: ReachIdentity },
  choiceMember?: { bindingId: string; type: Extract<MemberType, { kind: "choice" }> },
  geometryMember?: { bindingId: string; geometryKind: LoopGeometryKind },
  borrowedGeometry?: { root: TypedScalarExpression; elements: ReadonlyMap<string, CadElement>;
    literalTarget?: ScalarExpressionResolvedGeometryTarget;
    proveMappedProperty?: (node: TypedScalarExpression) => boolean }
) => {
  let nodes = 0;
  let exhausted = !budget;
  let witnessed = false;
  let wrongRoot = false;
  let hit: "unreached" | "failed" | "reached" = "unreached";
  const mark = (evaluation: ScalarEvaluation) => { hit = evaluation.status === "ok" ? "reached" : "failed"; };
  const full = budget ? createScalarInspectionCapture({
    bindingId: selected.bindingId, sourceOrder: selected.sourceOrder,
    rootSpan: selected.rootSpan, targetSpan: selected.targetSpan, targetPath: selected.targetPath,
    ...(route === "ordered" ? { mode: "ordered", versionId: selected.statementId, statementId: selected.statementId }
      : { mode: "ordinary" })
  }, borrowedGeometry?.elements, {
    ...budget, borrowedGeometryRoot: borrowedGeometry?.root,
    proveBorrowedMappedProperty: borrowedGeometry?.proveMappedProperty,
    onNode: () => { nodes++; }, onExhausted: () => { exhausted = true; },
    onTarget: (root, target) => { index.target = { root, target }; witnessed = true; },
    onTargetEvaluation: mark,
    ...(geometryMember ? { isLoopGeometryProperty: (node: TypedScalarExpression) =>
      isLoopGeometryProperty(node, geometryMember.bindingId, geometryMember.geometryKind) } : {}),
    ...(choiceMember ? { isLoopChoiceComparison: (node: TypedScalarExpression) => {
      if (node.kind !== "binary" || node.type?.kind !== "boolean" ||
          (node.operator !== "==" && node.operator !== "!=")) return false;
      const operandsMatch = (ref: TypedScalarExpression, literal: TypedScalarExpression) =>
        ref.kind === "reference" && ref.bindingId === choiceMember.bindingId && ref.type?.kind === "choice" &&
        scalarTypesEqual(ref.type, choiceMember.type) && literal.kind === "choiceLiteral" &&
        literal.type?.kind === "choice" && scalarTypesEqual(literal.type, choiceMember.type) &&
        choiceMember.type.options.includes(literal.value) &&
        [ref, literal].every(operand => operand.span.start >= node.span.start &&
          operand.span.start < operand.span.end && operand.span.end <= node.span.end);
      return operandsMatch(node.left, node.right) || operandsMatch(node.right, node.left);
    } } : {})
  }) : undefined;
  let lightweight: ScalarInspectionFrame | undefined;
  let acceptedLightweight = false;
  const capture: ScalarInspectionCapture = {
    beginDrawableAttempt: () => false,
    beginTransformationAttempt: () => false,
    canObserveLiteral: () => false,
    frame(owner, root) {
      const regular = full?.frame(owner, root);
      if (regular) return regular;
      const known = index.target;
      if (!exhausted || !known || !("bindingId" in owner) ||
          owner.bindingId !== selected.bindingId || owner.sourceOrder !== selected.sourceOrder ||
          (route === "ordered" && (owner.versionId !== selected.statementId || owner.statementId !== selected.statementId))) return undefined;
      if (known.root !== root) { wrongRoot = true; return undefined; }
      witnessed = true;
      hit = "unreached";
      acceptedLightweight = false;
      lightweight = {
        observe: (node, evaluation) => { if (node === known.target) mark(evaluation); },
        ...(borrowedGeometry?.root !== known.root ? {} : borrowedGeometry.literalTarget ? {
          generatedTargetLookup: (target, lookup) => {
            if (target !== borrowedGeometry.literalTarget) return lookup();
            let reached: ScalarEvaluation | undefined;
            const result = lookup((node, evaluation) => { if (node === known.target) reached = evaluation; });
            if (result && result.kind !== "unavailable" && reached) mark(reached);
            return result;
          }
        } : {
          geometryPropertyLookup: (property, lookup) => {
            if (property !== known.root) return lookup();
            let reached: ScalarEvaluation | undefined;
            const result = lookup((node, evaluation) => { if (node === known.target) reached = evaluation; });
            if (result.status === "ok" && reached) mark(reached);
            return result;
          }
        }),
        finish: () => null,
        occurrenceValue: () => undefined,
        targetWasReached: () => hit !== "unreached"
      };
      return lightweight;
    },
    accept(frame, stable) {
      if (frame === lightweight) acceptedLightweight = stable;
      else full?.accept(frame, stable);
    },
    result: published => full?.result(published),
    occurrenceValue: published => full?.occurrenceValue(published),
    targetWasReached: published => acceptedLightweight ? lightweight?.targetWasReached(published) : full?.targetWasReached(published)
  };
  return {
    capture,
    finish: (published: ScalarEvaluation | undefined): Outcome | undefined => {
      if (wrongRoot) return undefined;
      if (!published) return { kind: "unreached", nodes };
      if (published.status !== "ok") return { kind: "failed", nodes };
      const finishBudget = (): Outcome => !witnessed || hit === "reached"
        ? { kind: "budget", nodes }
        : { kind: hit, nodes };
      if (exhausted) return finishBudget();
      if (capture.targetWasReached(published) === false) return { kind: "unreached", nodes };
      const value = capture.occurrenceValue(published);
      if (exhausted) return finishBudget();
      return value?.kind === selected.valueType && nodes > 0 ? { kind: "success", value, nodes, probed: true } : undefined;
    }
  };
};

export const localLoopAncestorIds = (selector: LocalLoopInspectionSelector): readonly string[] =>
  selector.ancestor?.lineage ?? (selector.ancestor ? [selector.ancestor.ownerId] : []);

/** Checked stack of actual nested invocations. A child receipt is consumed
 * by exactly its parent iteration, never inferred from generated geometry. */
export const createNestedNumericLoopInspection = (
  selector: LocalLoopInspectionSelector, limits?: Parameters<typeof createLocalLoopInspectionCapture>[2]
) => {
  const selectedDepth = localLoopAncestorIds(selector).length;
  if (!selectedDepth) return undefined;
  type Path = NonNullable<LocalLoopInspectionRow["path"]>;
  type Invocation = {
    path: Path; count: number; route: Route; next: number;
    child: { ordinal: number; binder: number } | undefined;
  };
  const stack: Invocation[] = [];
  let valid = true;
  let finished = false;
  let seen = 0;
  let capture: ReturnType<typeof createLocalLoopInspectionCapture>;
  let selectedRoute: Route | undefined;
  const invalidate = () => { valid = false; return undefined; };
  return {
    spent: () => capture?.spent() ?? {rows:0,nodes:0,rowBytes:0},
    begin(path: Path, route: Route, count: number) {
      const parent = stack.at(-1);
      const branch = path.at(-1);
      if (!valid || finished || path.length !== stack.length || path.length > selectedDepth || !natural(count) ||
          (parent && (!branch || parent.child || branch.ordinal !== parent.next || branch.ordinal >= parent.count ||
            parent.path.some((step, i) => step.ordinal !== path[i]?.ordinal || step.binder !== path[i]?.binder)))) return invalidate();
      const active: Invocation = { path, count, route, next: 0, child: undefined };
      const selected = path.length === selectedDepth;
      if (selected) {
        if (selectedRoute && selectedRoute !== route) return invalidate();
        selectedRoute ??= route;
        capture ??= createLocalLoopInspectionCapture(selector, { route }, limits);
        if (!capture) return invalidate();
      }
      stack.push(active);
      return {
        budgetForNext: () => selected ? capture?.budgetForNext() : undefined,
        retire(ordinal: number, binder: number, witness: Terminal, value: Outcome, member?: ScalarValue) {
          if (!valid || stack.at(-1) !== active || ordinal !== active.next ||
              ordinal >= active.count || witness.route !== active.route || !Number.isFinite(binder) || (!selected && member !== undefined))
            return invalidate();
          if (selected) {
            capture!.retire(seen++, binder, witness, value, member, { prefix: path, innerOrdinal: ordinal });
          } else {
            if (active.child?.ordinal !== ordinal || active.child.binder !== binder) return invalidate();
            active.child = undefined;
          }
          active.next++;
        },
        finish(completion: "complete" | "aborted") {
          if (!valid || completion !== "complete" || stack.at(-1) !== active ||
              active.next !== active.count || active.child) return invalidate();
          stack.pop();
          if (parent && branch) { parent.child = branch; return undefined; }
          finished = true;
          return capture?.finish("complete", seen) ?? (
            !capture ? { selector, status: "complete" as const, failed: false, unreached: false, nodeCount: 0, rows: [] } : undefined
          );
        }
      };
    }
  };
};
