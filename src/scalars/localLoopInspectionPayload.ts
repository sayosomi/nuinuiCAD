import type { ModuleLoopInspectionBatchResult, ModuleLoopTerminalCount, SiblingGroupCompletion, SiblingIterationCounts } from "./localLoopInspectionBatch";
import { localLoopAncestorIds, type LocalLoopInspectionResult, type LocalLoopInspectionSelector } from "./localLoopInspectionCapture";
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
type MemberType = NonNullable<LocalLoopInspectionSelector["collection"]>["valueType"];
const exactMemberType = (value: unknown): value is MemberType => {
  if (valueKinds.some(kind => kind === value)) return true;
  if (!record(value)) return false;
  if (value.kind === "optional") {
    return shape(value, ["kind", "valueType"]) && record(value.valueType) &&
      shape(value.valueType, ["kind"]) && value.valueType.kind === "number";
  }
  if (value.kind === "geometryMember") return shape(value, ["kind", "geometryKind"]) &&
    (value.geometryKind === "point" || value.geometryKind === "line" || value.geometryKind === "path");
  if (value.kind === "recordField") return shape(value, ["kind", "bindingId", "recordStatementId", "fieldIndex"]) &&
    id(value.bindingId) && id(value.recordStatementId) && natural(value.fieldIndex);
  if (value.kind !== "choice" || !shape(value, ["kind", "options"]) || !Array.isArray(value.options) ||
      !value.options.length || value.options.length > 256) return false;
  let remaining = maxBytes;
  return value.options.every(option => id(option) && (remaining -= option.length) >= 0) &&
    new Set(value.options).size === value.options.length;
};

const sameMemberType = (left: MemberType | undefined, right: MemberType | undefined): boolean =>
  left === right || typeof left === "object" && typeof right === "object" &&
    (left.kind === "optional" ? right.kind === "optional" && left.valueType.kind === right.valueType.kind
      : left.kind === "recordField" ? right.kind === "recordField" && left.bindingId === right.bindingId &&
        left.recordStatementId === right.recordStatementId && left.fieldIndex === right.fieldIndex
      : left.kind === "geometryMember" ? right.kind === "geometryMember" && left.geometryKind === right.geometryKind
      : right.kind === "choice" && left.options.length === right.options.length &&
        left.options.every((option, index) => option === right.options[index]));

export const parseLocalLoopInspectionSelector = (value: unknown): LocalLoopInspectionSelector | undefined => {
  if (!record(value) || !shape(value, [
    "ownerElementId", "ownerStatementId", "scopeId", "iterationBindingId", "requiresExecutionOrdering", "selected",
    ...(Object.hasOwn(value, "collection") ? ["collection"] : []),
    ...(Object.hasOwn(value, "ancestor") ? ["ancestor"] : []),
    ...(Object.hasOwn(value, "moduleInstanceId") ? ["moduleInstanceId"] : []),
    ...(Object.hasOwn(value, "carryPhase") ? ["carryPhase"] : [])
  ]) || !id(value.ownerStatementId) || !id(value.ownerElementId) || !id(value.scopeId) || !id(value.iterationBindingId) ||
      typeof value.requiresExecutionOrdering !== "boolean" || !record(value.selected)) return undefined;
  const selected = value.selected;
  const moduleOwner = Object.hasOwn(value, "moduleInstanceId");
  if (moduleOwner) {
    if (!id(value.moduleInstanceId) || value.moduleInstanceId === value.ownerElementId ||
        value.moduleInstanceId === value.ownerStatementId || value.ownerElementId === value.ownerStatementId ||
        !value.requiresExecutionOrdering || Object.hasOwn(value, "collection") ||
        Object.hasOwn(selected, "lexical") ||
        (selected.kind === "binder" ? !natural(selected.sourceOrder)
          : !valueKinds.some(kind=>kind===selected.valueType) ||
            (Object.hasOwn(value, "ancestor") && selected.valueType !== "number") ||
            (selected.kind !== "const-name" && selected.kind !== "const-expression"))) return undefined;
  } else if (value.ownerElementId !== value.ownerStatementId || value.scopeId !== `for:${value.ownerStatementId}` ||
      value.iterationBindingId !== `binding:iteration:${value.ownerStatementId}`) return undefined;
  const carryPhase=value.carryPhase;
  if(Object.hasOwn(value,"carryPhase")){
    if(!record(carryPhase)||!shape(carryPhase,["kind","carryBindingId","nextBindingId","nextSourceOrder"])||
        !["seed","local","next"].includes(carryPhase.kind as string)||!id(carryPhase.carryBindingId)||!id(carryPhase.nextBindingId)||
        carryPhase.carryBindingId===carryPhase.nextBindingId||!natural(carryPhase.nextSourceOrder)||!value.requiresExecutionOrdering||
        moduleOwner||Object.hasOwn(value,"ancestor")||
        (Object.hasOwn(value,"collection")&&(carryPhase.kind!=="seed"||!record(value.collection)||value.collection.valueType!=="number"))||
        Object.hasOwn(selected,"lexical")||
        selected.kind!=="const-expression"||selected.valueType!=="number"||!Array.isArray(selected.targetPath)||selected.targetPath.length||
        !record(selected.rootSpan)||!record(selected.targetSpan)||selected.rootSpan.start!==selected.targetSpan.start||selected.rootSpan.end!==selected.targetSpan.end||
        (carryPhase.kind==="seed"?(selected.bindingId!==carryPhase.carryBindingId||selected.statementId!==value.ownerStatementId)
          :carryPhase.kind==="next"?(selected.bindingId!==carryPhase.nextBindingId||selected.statementId!==carryPhase.nextBindingId||selected.sourceOrder!==carryPhase.nextSourceOrder)
          :selected.bindingId!==`binding:${selected.statementId}`))return undefined;
  }
  if (Object.hasOwn(value, "collection")) {
    if (!record(value.collection) || !shape(value.collection, ["valueId", "valueType"]) ||
        !id(value.collection.valueId) || !exactMemberType(value.collection.valueType)) return undefined;
    if (typeof value.collection.valueType === "object" &&
        ((selected.kind !== "const-name" && selected.kind !== "const-expression") ||
          Object.hasOwn(value, "ancestor") || Object.hasOwn(selected, "lexical"))) return undefined;
    if (typeof value.collection.valueType === "object" && value.collection.valueType.kind === "recordField" &&
        (!value.requiresExecutionOrdering || selected.valueType !== "number")) return undefined;
    if (typeof value.collection.valueType === "object" && value.collection.valueType.kind === "geometryMember" &&
        ((selected.kind !== "const-name" && selected.kind !== "const-expression") ||
          selected.valueType !== "number")) return undefined;
  }
  if (Object.hasOwn(value, "ancestor")) {
    const ancestor = value.ancestor;
    if (!record(ancestor) || !shape(ancestor, ["ownerId", ...(Object.hasOwn(ancestor, "lineage") ? ["lineage"] : [])]) ||
        !id(ancestor.ownerId) || ancestor.ownerId === value.ownerStatementId ||
        moduleOwner && (Object.hasOwn(ancestor, "lineage") || ancestor.ownerId === value.ownerElementId ||
          ancestor.ownerId === value.moduleInstanceId) ||
        (record(value.collection) && (value.collection.valueType !== "number" || Object.hasOwn(ancestor, "lineage")))) return undefined;
    if (Object.hasOwn(ancestor, "lineage") && (!Array.isArray(ancestor.lineage) || ancestor.lineage.length < 2 ||
        ancestor.lineage.length >= maxNodes || ancestor.lineage.at(-1) !== ancestor.ownerId ||
        !ancestor.lineage.every(entry => id(entry) && entry !== value.ownerStatementId) ||
        new Set(ancestor.lineage).size !== ancestor.lineage.length)) return undefined;
  }
  if (selected.kind === "binder") {
    if (!shape(selected, moduleOwner ? ["kind","sourceOrder"] : ["kind"]) ||
        (value.ancestor && value.collection)) return undefined;
  } else if (selected.kind === "condition") {
    if (Object.hasOwn(value, "ancestor") !== Object.hasOwn(value, "collection") ||
        !shape(selected, ["kind", "elementId", "valueType", "rootSpan", "targetSpan", "targetPath"]) ||
        !id(selected.elementId) || selected.elementId === value.ownerStatementId ||
        !valueKinds.some(kind => kind === selected.valueType) ||
        !isScalarInspectionSelector({
          mode: "ordered", bindingId: selected.elementId, sourceOrder: 0,
          versionId: selected.elementId, statementId: selected.elementId, rootSpan: selected.rootSpan,
          targetSpan: selected.targetSpan, targetPath: selected.targetPath
        })) return undefined;
  } else {
    if ((selected.kind !== "const-name" && selected.kind !== "const-expression") ||
        !shape(selected, ["kind", "bindingId", "statementId", "sourceOrder", "valueType", "rootSpan", "targetSpan", "targetPath",
          ...(Object.hasOwn(selected, "lexical") ? ["lexical"] : [])]) ||
        !id(selected.bindingId) || !id(selected.statementId) || (!moduleOwner && !carryPhase && selected.bindingId !== `binding:${selected.statementId}`) ||
        !valueKinds.some(kind => kind === selected.valueType) || !Array.isArray(selected.targetPath) ||
        selected.targetPath.length > maxNodes) return undefined;
    if (Object.hasOwn(selected, "lexical")) {
      if (value.ancestor && value.collection) return undefined;
      const lexical = selected.lexical;
      if (!record(lexical) || !id(lexical.ownerId) || lexical.ownerId === value.ownerStatementId ||
        (lexical.kind === "namespace"
          ? !shape(lexical, ["kind", "ownerId", "scopeId", ...(Object.hasOwn(lexical,"conditional")?["conditional"]:[])]) ||
            lexical.scopeId !== `namespace:${lexical.ownerId}` ||
            (Object.hasOwn(lexical,"conditional") && (!record(lexical.conditional) ||
              !shape(lexical.conditional,["ownerId","branch"]) || !id(lexical.conditional.ownerId) ||
              lexical.conditional.ownerId===lexical.ownerId || lexical.conditional.ownerId===value.ownerStatementId ||
              (lexical.conditional.branch!=="then" && lexical.conditional.branch!=="else")))
          : lexical.kind !== "if" || !shape(lexical, ["kind", "ownerId", "scopeId", "branch"]) ||
            (lexical.branch !== "then" && lexical.branch !== "else") ||
            lexical.scopeId !== `if:${lexical.ownerId}:${lexical.branch}`)) return undefined;
    }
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

type ModuleLoopSelector = LocalLoopInspectionSelector & {
  moduleInstanceId: string;
  selected: (Extract<LocalLoopInspectionSelector["selected"], {kind:"binder"}> & {sourceOrder:number}) |
    Extract<LocalLoopInspectionSelector["selected"], { kind: "const-name" | "const-expression" }>;
};

export type ModuleLoopInspectionBatchSelector = {
  kind: "module-instances";
  instances: readonly ModuleLoopSelector[];
};

/** One selected authored expression, addressed in distinct direct, ordered
 * runtime owners. The evaluator must still prove each live frame and commit. */
export const parseModuleLoopInspectionBatchSelector = (
  value: unknown
): ModuleLoopInspectionBatchSelector | undefined => {
  if (!record(value) || !shape(value, ["kind", "instances"]) || value.kind !== "module-instances" ||
      !Array.isArray(value.instances) || value.instances.length === 0 || value.instances.length > 256) return undefined;
  const owners = new Set<string>();
  const elements = new Set<string>();
  const instances = new Set<string>();
  const scopes = new Set<string>();
  const binders = new Set<string>();
  const versions = new Set<string>();
  const bindings = new Set<string>();
  let remaining = maxBytes - bytes({kind: "module-instances", instances: []});
  let generatedOuter: string | undefined;
  let generatedCount = 0;
  const result: ModuleLoopSelector[] = [];
  for (const entry of value.instances) {
    const candidate = parseLocalLoopInspectionSelector(entry);
    const selected = candidate?.selected;
    const prior = result.at(-1)?.selected;
    const base = result[0]?.selected;
    if (!candidate?.moduleInstanceId ||
        (candidate.ancestor && (candidate.ancestor.lineage || generatedCount >= 2 ||
          generatedOuter !== undefined && generatedOuter !== candidate.ancestor.ownerId)) ||
        !selected || selected.kind === "condition" || !natural(selected.sourceOrder) ||
        owners.has(candidate.ownerStatementId) || elements.has(candidate.ownerElementId) ||
        instances.has(candidate.moduleInstanceId) || scopes.has(candidate.scopeId) ||
        binders.has(candidate.iterationBindingId) ||
        (selected.kind !== "binder" && (versions.has(selected.statementId) || bindings.has(selected.bindingId))) ||
        (prior && prior.sourceOrder >= selected.sourceOrder) ||
        (base && base.kind !== selected.kind) ||
        (base && base.kind !== "binder" && selected.kind !== "binder" && (base.valueType !== selected.valueType ||
          base.rootSpan.start !== selected.rootSpan.start || base.rootSpan.end !== selected.rootSpan.end ||
          base.targetSpan.start !== selected.targetSpan.start || base.targetSpan.end !== selected.targetSpan.end ||
          base.targetPath.length !== selected.targetPath.length ||
          base.targetPath.some((step, index) => {
            const other = selected.targetPath[index]!;
            return step.role !== other.role || ("index" in step && (!("index" in other) || step.index !== other.index));
          })))) return undefined;
    remaining -= bytes(candidate) + (result.length ? 1 : 0);
    if (remaining < 0) return undefined;
    if (candidate.ancestor) {
      generatedOuter = candidate.ancestor.ownerId;
      generatedCount++;
    }
    owners.add(candidate.ownerStatementId);
    elements.add(candidate.ownerElementId);
    instances.add(candidate.moduleInstanceId);
    scopes.add(candidate.scopeId);
    binders.add(candidate.iterationBindingId);
    if (selected.kind !== "binder") {
      versions.add(selected.statementId);
      bindings.add(selected.bindingId);
    }
    result.push({...candidate, moduleInstanceId: candidate.moduleInstanceId, selected:{...selected,sourceOrder:selected.sourceOrder}});
  }
  if (generatedCount === 2 && (result.length !== 3 ||
      result[1]!.ancestor === undefined ||
      result.some(instance => instance.selected.kind !== "binder" && instance.selected.valueType !== "number"))) return undefined;
  return {kind: "module-instances", instances: result};
};

/** Untrusted Rust/host payloads must have a closed shape, exact route/terminal
 * pairs and a bounded, strictly increasing prefix. The caller still checks
 * request echo and current editor/compiled state before displaying anything. */
export const parseLocalLoopInspectionResult = (value: unknown): LocalLoopInspectionResult | undefined => {
  if (!record(value) || !shape(value, ["selector", "status", "unreached", "failed", "nodeCount", "rows", ...(Object.hasOwn(value,"seedInvocation")?["seedInvocation"]:[])]) ||
      (value.status !== "complete" && value.status !== "truncated") ||
      typeof value.unreached !== "boolean" || typeof value.failed !== "boolean" ||
      !natural(value.nodeCount) || value.nodeCount > maxNodes || !Array.isArray(value.rows) || value.rows.length > maxRows) return undefined;
  const selector = parseLocalLoopInspectionSelector(value.selector);
  if (!selector) return undefined;
  if(Object.hasOwn(value,"seedInvocation")){
    const seed=value.seedInvocation;
    if(selector.carryPhase?.kind!=="seed"||!record(seed)||!shape(seed,["terminal","iterationCount","value"])||
        seed.terminal!=="completed"||!natural(seed.iterationCount)||seed.iterationCount===1||
        !selector.collection&&(seed.iterationCount===0||seed.iterationCount>1000)||
        value.status!=="complete"||value.unreached||value.failed||value.rows.length!==0||value.nodeCount!==1||
        !record(seed.value)||!shape(seed.value,["kind","value"])||seed.value.kind!=="number"||
        typeof seed.value.value!=="number"||!Number.isFinite(seed.value.value)||
        bytes(value)>maxBytes)return undefined;
    return value as LocalLoopInspectionResult;
  }
  if(selector.carryPhase&&selector.collection&&value.rows.length)return undefined;
  if(selector.carryPhase&&(value.rows.length>1||value.rows.length===1&&(value.status!=="complete"||value.unreached||value.failed)))return undefined;
  // A generated Module can retain complete binder rows from healthy outer frames.
  if (!selector.collection && selector.selected.kind === "binder" &&
      (value.unreached || value.failed && (!selector.moduleInstanceId || (!selector.ancestor && value.rows.length !== 0)))) return undefined;
  let total = bytes({ selector, status: value.status, unreached: value.unreached, failed: value.failed, nodeCount: value.nodeCount, rows: [] });
  if (total > maxBytes) return undefined;
  let rowNodes = 0;
  let previousOrdinal = -1;
  let previousPath: LocalLoopInspectionResult["rows"][number]["path"];
  const depth = localLoopAncestorIds(selector).length + 1;
  let route: unknown;
  const memberType = selector.collection?.valueType;
  const geometryMember = typeof memberType === "object" && memberType.kind === "geometryMember";
  const expected = selector.selected.kind === "binder"
    ? typeof memberType === "string" ? memberType : "number"
    : selector.selected.valueType;
  const validValue = (candidate: unknown, kind: typeof valueKinds[number], remaining: number): candidate is Record<string, unknown> =>
    record(candidate) && shape(candidate, ["kind", "value"]) && candidate.kind === kind && typeof candidate.value === kind &&
      (kind !== "number" || Number.isFinite(candidate.value)) &&
      (kind !== "string" || (candidate.value as string).length <= remaining);
  const validMember = (candidate: unknown, type: MemberType, remaining: number): boolean => {
    if (typeof type === "string") return validValue(candidate, type, remaining);
    if (!record(candidate)) return false;
    if (type.kind === "optional") {
      return candidate.kind === "none" ? shape(candidate, ["kind"]) : validValue(candidate, "number", remaining);
    }
    if (type.kind === "recordField") return validValue(candidate, "number", remaining);
    if (type.kind === "geometryMember") return false;
    return shape(candidate, ["kind", "value", "options"]) && candidate.kind === "choice" &&
      typeof candidate.value === "string" && type.options.includes(candidate.value) &&
      Array.isArray(candidate.options) && candidate.options.length === type.options.length &&
      type.options.every((option, index) => option === (candidate.options as unknown[])[index]);
  };
  for (const row of value.rows) {
    if (!record(row) || !shape(row, [
      "route", "terminal", "ordinal", "binder", "value", "nodes", ...(selector.collection && !geometryMember ? ["member"] : []), ...(selector.ancestor ? ["path"] : [])
    ]) ||
        !natural(row.ordinal) || row.ordinal <= previousOrdinal || selector.carryPhase&&(row.ordinal!==0||row.route!=="ordered") || !natural(row.nodes) ||
        row.nodes < 2 + (selector.collection ? 1 : 0) + (selector.ancestor ? depth : 0) ||
        (rowNodes += row.nodes) > value.nodeCount ||
        (row.ordinal !== previousOrdinal + 1 && !value.unreached && !value.failed) ||
        typeof row.binder !== "number" || !Number.isFinite(row.binder) ||
        (route !== undefined && row.route !== route) ||
        ((selector.moduleInstanceId !== undefined || typeof memberType === "object" && memberType.kind === "recordField") &&
          row.route !== "ordered") ||
        !(row.route === "generic" ? row.terminal === "retired" :
          row.route === "ordered" && row.terminal === "committed" && selector.requiresExecutionOrdering) ||
        !validValue(row.value, expected, maxBytes - total) ||
        (selector.collection && ((!geometryMember && !validMember(row.member, selector.collection.valueType, maxBytes - total)) ||
          (!selector.ancestor && row.binder !== row.ordinal))) ||
        (selector.selected.kind === "binder" &&
          row.value.value !== (record(row.member) ? row.member.value : row.binder))) return undefined;
    if (selector.ancestor) {
      const step = (part: unknown): part is { ordinal: number; binder: number } =>
        record(part) && shape(part, ["ordinal", "binder"]) && natural(part.ordinal) &&
        typeof part.binder === "number" && Number.isFinite(part.binder);
      if (!Array.isArray(row.path) || row.path.length !== depth || !row.path.every(step) ||
          row.path.at(-1)?.binder !== row.binder ||
          (selector.collection && row.path.at(-1)?.ordinal !== row.binder)) return undefined;
      const change = previousPath ? row.path.findIndex((part, i) => part.ordinal !== previousPath?.[i]?.ordinal) : 0;
      if (change < 0 || (previousPath && (row.path[change]!.ordinal <= previousPath[change]!.ordinal ||
        row.path.slice(0, change).some((part, i) => part.binder !== previousPath?.[i]?.binder)))) return undefined;
      const incomplete = value.unreached || value.failed;
      const expectedLeaf = previousPath && change === depth - 1 ? previousPath[change]!.ordinal + 1 : 0;
      if (!incomplete && row.path.at(-1)?.ordinal !== expectedLeaf) return undefined;
      previousPath = row.path;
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
      left.moduleInstanceId !== right.moduleInstanceId || left.iterationBindingId !== right.iterationBindingId ||
      left.requiresExecutionOrdering !== right.requiresExecutionOrdering ||
      left.carryPhase?.kind!==right.carryPhase?.kind||left.carryPhase?.carryBindingId!==right.carryPhase?.carryBindingId||
      left.carryPhase?.nextBindingId!==right.carryPhase?.nextBindingId||left.carryPhase?.nextSourceOrder!==right.carryPhase?.nextSourceOrder||
      left.collection?.valueId !== right.collection?.valueId || !sameMemberType(left.collection?.valueType, right.collection?.valueType) ||
      left.ancestor?.ownerId !== right.ancestor?.ownerId ||
      left.ancestor?.lineage?.length !== right.ancestor?.lineage?.length ||
      left.ancestor?.lineage?.some((id, index) => id !== right.ancestor?.lineage?.[index]) ||
      left.selected.kind !== right.selected.kind) return false;
  const a = left.selected;
  const b = right.selected;
  if (a.kind === "binder" || b.kind === "binder") {
    return a.kind === "binder" && b.kind === "binder" && a.sourceOrder === b.sourceOrder;
  }
  const sameAddress = a.valueType === b.valueType &&
    a.rootSpan.start === b.rootSpan.start && a.rootSpan.end === b.rootSpan.end &&
    a.targetSpan.start === b.targetSpan.start && a.targetSpan.end === b.targetSpan.end &&
    a.targetPath.length === b.targetPath.length && a.targetPath.every((role, index) => {
      const other = b.targetPath[index]!;
      return role.role === other.role && (!("index" in role) || "index" in other && role.index === other.index);
    });
  if (!sameAddress) return false;
  if (a.kind === "condition" || b.kind === "condition") {
    return a.kind === "condition" && b.kind === "condition" && a.elementId === b.elementId;
  }
  return a.bindingId === b.bindingId && a.statementId === b.statementId &&
    a.sourceOrder === b.sourceOrder &&
    a.lexical?.kind === b.lexical?.kind && a.lexical?.ownerId === b.lexical?.ownerId && a.lexical?.scopeId === b.lexical?.scopeId &&
    (a.lexical?.kind !== "if" || b.lexical?.kind === "if" && a.lexical.branch === b.lexical.branch) &&
    (a.lexical?.kind !== "namespace" || b.lexical?.kind === "namespace" &&
      a.lexical.conditional?.ownerId === b.lexical.conditional?.ownerId && a.lexical.conditional?.branch === b.lexical.conditional?.branch);
};

export const parseModuleLoopInspectionBatchResult = (
  value: unknown
): ModuleLoopInspectionBatchResult | undefined => {
  if (!record(value) || !shape(value, ["selector", "status", "unreached", "failed", "nodeCount", "results",
    ...(Object.hasOwn(value, "siblingGroup") ? ["siblingGroup"] : [])]) ||
      (value.status !== "complete" && value.status !== "truncated") ||
      typeof value.unreached !== "boolean" || typeof value.failed !== "boolean" ||
      !natural(value.nodeCount) || value.nodeCount > maxNodes || !Array.isArray(value.results)) return undefined;
  const selector = parseModuleLoopInspectionBatchSelector(value.selector);
  if (!selector || value.results.length !== selector.instances.length) return undefined;
  const generated = selector.instances.flatMap((instance, index) => instance.ancestor ? [index] : []);
  const grouped = generated.length === 2;
  let siblingGroup: SiblingGroupCompletion | undefined;
  if (grouped) {
    const outerId = selector.instances[generated[0]!]!.ancestor!.ownerId;
    const proof = value.siblingGroup;
    if (!record(proof) || !shape(proof, ["outerId", "outerCount", "firstTruncated", "terminals", "perOuter"]) ||
        // The validated parent is an ordinary numeric range (existing 1,000-iteration ceiling).
        proof.outerId !== outerId || !natural(proof.outerCount) || proof.outerCount > 1_000) return undefined;
    const stop = proof.firstTruncated;
    let firstTruncated: SiblingGroupCompletion["firstTruncated"] = null;
    if (stop !== null) {
      if (!record(stop) || !shape(stop, ["outerOrdinal", "site"]) ||
          !natural(stop.outerOrdinal) || stop.outerOrdinal >= proof.outerCount ||
          (stop.site !== 0 && stop.site !== 1)) return undefined;
      firstTruncated = { outerOrdinal: stop.outerOrdinal, site: stop.site };
    }
    const terminal = (input: unknown, maxAttempts: number): ModuleLoopTerminalCount | undefined =>
      record(input) && shape(input, ["attempted", "retained"]) && natural(input.attempted) &&
      input.attempted <= maxAttempts && natural(input.retained) && input.retained <= input.attempted &&
      input.retained <= maxRows ? { attempted: input.attempted, retained: input.retained } : undefined;
    if (!Array.isArray(proof.terminals) || proof.terminals.length !== 3) return undefined;
    const direct = terminal(proof.terminals[0], 1_000);
    const first = terminal(proof.terminals[1], 1_000 * proof.outerCount);
    const second = terminal(proof.terminals[2], 1_000 * proof.outerCount);
    if (!direct || !first || !second) return undefined;
    if (!Array.isArray(proof.perOuter) || proof.perOuter.length !== proof.outerCount) return undefined;
    const perOuter: SiblingIterationCounts[] = [];
    for (const counts of proof.perOuter) {
      if (!Array.isArray(counts) || counts.length !== 4) return undefined;
      const [a, ar, b, br] = counts;
      if (!natural(a) || a < 1 || a > 1_000 || !natural(ar) || ar > a ||
          !natural(b) || b < 1 || b > 1_000 || !natural(br) || br > b) return undefined;
      perOuter.push([a, ar, b, br]);
    }
    siblingGroup = { outerId, outerCount: proof.outerCount, firstTruncated, terminals: [direct, first, second], perOuter };
  } else if (Object.hasOwn(value, "siblingGroup")) return undefined;
  let remainingBytes = maxBytes - bytes({...value, results: []}) - (value.results.length - 1);
  let rows = 0, nodes = 0, truncated = false, failed = false, unreached = false;
  const results: LocalLoopInspectionResult[] = [];
  for (const [index, entry] of value.results.entries()) {
    const child = parseLocalLoopInspectionResult(entry);
    if (!child || !sameLocalLoopInspectionSelector(child.selector, selector.instances[index]) ||
        (!grouped && truncated && child.rows.length > 0)) return undefined;
    remainingBytes -= bytes(child);
    rows += child.rows.length;
    nodes += child.nodeCount;
    if (remainingBytes < 0 || rows > maxRows || nodes > maxNodes) return undefined;
    truncated ||= child.status === "truncated";
    failed ||= child.failed;
    unreached ||= child.unreached;
    results.push(child);
  }
  if (siblingGroup) {
    const [first, second] = generated;
    const firstResult = results[first!]!;
    const secondResult = results[second!]!;
    const directResult = results[first === 0 ? 2 : 0]!;
    for (const [index, child] of [directResult, firstResult, secondResult].entries()) {
      const receipt = siblingGroup.terminals[index]!;
      if (child.rows.length !== receipt.retained ||
          (child.rows.at(-1)?.ordinal ?? -1) >= receipt.attempted ||
          (!child.failed && !child.unreached && child.status === "complete" &&
            (receipt.attempted !== receipt.retained || child.rows.reduce((sum, row) => sum + row.nodes, 0) !== child.nodeCount)) ||
          child.status === "truncated" && receipt.attempted === receipt.retained) return undefined;
    }
    const stop = siblingGroup.firstTruncated;
    const stopped = [firstResult.status, secondResult.status];
    if (Boolean(stop) !== stopped.includes("truncated") ||
        stop && stopped[stop.site] !== "truncated" ||
        first === 0 && stop && results[2]!.rows.length > 0 ||
        first === 1 && results[0]!.status === "truncated" && (firstResult.rows.length > 0 || secondResult.rows.length > 0)) return undefined;
    const binders = new Map<number, number>();
    for (const [site, child] of [firstResult, secondResult].entries()) {
      const attemptedOffsets: number[] = [];
      const retained = new Array<number>(siblingGroup.outerCount).fill(0);
      let attemptedCount = 0, retainedCount = 0;
      for (const counts of siblingGroup.perOuter) {
        attemptedOffsets.push(attemptedCount);
        attemptedCount += counts[site === 0 ? 0 : 2];
        retainedCount += counts[site === 0 ? 1 : 3];
      }
      const receipt = siblingGroup.terminals[site + 1]!;
      if (attemptedCount !== receipt.attempted || retainedCount !== receipt.retained) return undefined;
      for (const row of child.rows) {
        const [step, inner] = row.path!;
        const counts = step && siblingGroup.perOuter[step.ordinal];
        if (!step || !inner || !counts || inner.ordinal >= counts[site === 0 ? 0 : 2] ||
            row.ordinal !== attemptedOffsets[step.ordinal]! + inner.ordinal) return undefined;
        const old = binders.get(step.ordinal);
        if (old !== undefined && old !== step.binder ||
            stop && (step.ordinal > stop.outerOrdinal || step.ordinal === stop.outerOrdinal && site > stop.site)) return undefined;
        binders.set(step.ordinal, step.binder);
        retained[step.ordinal] = retained[step.ordinal]! + 1;
      }
      if (retained.some((count, index) => count !== siblingGroup.perOuter[index]![site === 0 ? 1 : 3])) return undefined;
    }
  }
  if (value.status !== (truncated ? "truncated" : "complete") || value.nodeCount !== nodes ||
      value.failed !== failed || value.unreached !== unreached) return undefined;
  return {selector, status:value.status, nodeCount:nodes, failed, unreached, results, ...(siblingGroup ? { siblingGroup } : {})};
};

/** Merge only the already-validated bounded prefix. The grouped capture has
 * charged rows in actual outer/child execution order, not in storage order. */
export const orderedModuleLoopBatchRows = (result: ModuleLoopInspectionBatchResult) => {
  type Row = LocalLoopInspectionResult["rows"][number];
  const ordered: { childIndex: number; row: Row }[] = [];
  for (let childIndex = 0; childIndex < result.results.length; childIndex++) {
    const child = result.results[childIndex]!;
    if (!result.siblingGroup || !child.selector.ancestor) {
      for (const row of child.rows) ordered.push({ childIndex, row });
      continue;
    }
    const sibling = result.results[childIndex + 1]!;
    let first = 0, second = 0;
    while (first < child.rows.length || second < sibling.rows.length) {
      const left = child.rows[first];
      const right = sibling.rows[second];
      if (left && (!right || left.path![0]!.ordinal <= right.path![0]!.ordinal)) {
        ordered.push({ childIndex, row: left });
        first++;
      } else {
        ordered.push({ childIndex: childIndex + 1, row: right! });
        second++;
      }
    }
    childIndex++;
  }
  return ordered;
};

export const sameModuleLoopInspectionBatchSelector = (
  left: ModuleLoopInspectionBatchSelector | undefined, right: ModuleLoopInspectionBatchSelector | undefined
): boolean => left === right || !!left && !!right && left.instances.length === right.instances.length &&
  left.instances.every((member, index) => sameLocalLoopInspectionSelector(member, right.instances[index]));
