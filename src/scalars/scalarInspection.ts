import type {
  CadElement, ScalarProgramCollection, ScalarEvaluation, ScalarInspectionNode, ScalarInspectionResult, ScalarInspectionRole,
  ScalarExpressionResolvedGeometryTarget, ScalarInspectionSelector, OutputNumericInspectionSelector, ScalarValue, TypedScalarExpression
} from "@nuinuicad/nui-language";
import { recordFieldCollectionValueIdFor, recordFieldContentsCollectionValueIdFor, recordValueCollectionIdFor, rawTextArithmeticInput, isNumericArithmeticOperator, sameTextRawNumericInspectionSelector, canInspectOrdinaryGeometryCall, canInspectOrdinaryGeometryProperty, isCanonicalTransformationInspectionSlot, isDrawableNumericInspectionKey, isDrawablePropertyInspectionKey, drawablePropertyInspectionType, isLegacyCoordinateKey, isInspectionCollectionLength, isLocalOptionalInspectionAddress, isPrimitiveOptionalInspectionWitness, isPrimitiveInspectionCollectionIndex, sameTransformationInspectionAddress, isStaticDrawableNumericInspectionNode, isOutputNumericInspectionNode, isStaticTransformationNumericInspectionNode, isTransformationInspectionTargetCount, scalarExpressionTypesEqual, scalarValueMatchesType } from "@nuinuicad/nui-language";

import type { GeometryBuiltinTargetLookupResult } from "./expressionEvaluator";

const MAX_NODES = 20_000;
const MAX_BYTES = 1_048_576;
type Value = Extract<ScalarValue, { kind: "number" | "boolean" | "string" }>;
type CaptureSelector = ScalarInspectionSelector | OutputNumericInspectionSelector;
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
  if (keys(value, ["role", "index"])) return (value.role === "argument" || value.role === "arm" || value.role === "geometryArgumentIndex") && natural(value.index) && value.index < MAX_NODES;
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
const selectorBytes = (selector: CaptureSelector) => jsonObjectBytes([
  ["mode", jsonStringBytes(selector.mode)], ["rootSpan", spanBytes], ["targetSpan", spanBytes],
  ["targetPath", (selector.targetPath as readonly ScalarInspectionRole[]).reduce((size, role, index) => appendedRoleBytes(size, role, index), 2)],
  ...(selector.mode === "transformation"
    ? [["ownerKind", jsonStringBytes(selector.ownerKind)], ["recipeId", jsonStringBytes(selector.recipeId)],
        ["sourceStatementId", jsonStringBytes(selector.sourceStatementId)], ["sourceStatementIndex", jsonNumberBytes],
        ["sourceOrder", jsonNumberBytes], ["construction", jsonStringBytes(selector.construction)],
        ["stageName", jsonStringBytes(selector.stageName)],
        ["targets", selector.targets.reduce((bytes, target, index) => bytes + (index > 0 ? 1 : 0) + jsonObjectBytes([
          ["ownerId", jsonStringBytes(target.ownerId)], ["stagePath", 2],
          ...(target.endpointKey ? [["endpointKey", jsonStringBytes(target.endpointKey)]] as const : [])
        ]), 2)],
        ["parameterPath", jsonStringBytes(selector.parameterPath)], ["parameterKey", jsonStringBytes(selector.parameterKey)]] as const
    : selector.mode === "output"
    ? [["ownerKind", jsonStringBytes(selector.ownerKind)], ["statementIndex",jsonNumberBytes],
        ["statementId",jsonStringBytes(selector.statementId)],["parameterKey",jsonStringBytes(selector.parameterKey)]] as const
    : selector.ownerKind !== undefined
    ? [["ownerKind", jsonStringBytes(selector.ownerKind)], ["elementId", jsonStringBytes(selector.elementId)],
        ["parameterKey", jsonStringBytes(selector.parameterKey)],
        ...(selector.ownerKind === "textRawNumeric" ? [["ordinal", jsonNumberBytes], ["raw", jsonStringBytes(selector.raw)], ["sourceRevision", jsonNumberBytes], ["contentSpan", spanBytes]] as const : []),
        ...(selector.ownerKind === "drawableProperty"?[["sourceKind",jsonStringBytes(selector.sourceKind)],
          ...(selector.sourceKind==="binding"?[["bindingId",jsonStringBytes(selector.bindingId)]] as const:[])] as const:[])] as const
    : [["bindingId", jsonStringBytes(selector.bindingId)], ["sourceOrder", jsonNumberBytes],
        ...(selector.graphLineCallerId ? [["graphLineCallerId", jsonStringBytes(selector.graphLineCallerId)]] as const : []),
        ...(selector.mode === "ordered" ? [
          ["versionId", jsonStringBytes(selector.versionId)], ["statementId", jsonStringBytes(selector.statementId)]
        ] as const : [])] as const)
]);
const valueBytes = (value: Value) => jsonObjectBytes([
  ["kind", jsonStringBytes(value.kind)],
  ["value", value.kind === "string" ? jsonStringBytes(value.value) :
    value.kind === "number" ? jsonNumberBytes : value.value ? 4 : 5]
]);
const resultShellBytes = (selector: CaptureSelector, owner: Value) => jsonObjectBytes([
  ["selector", selectorBytes(selector)], ["status", jsonStringBytes("ok")], ["ownerRoot", valueBytes(owner)], ["nodes", 2]
]);
const unavailableBytes = (selector: CaptureSelector) => jsonObjectBytes([
  ["selector", selectorBytes(selector)], ["status", jsonStringBytes("unavailable")], ["reason", jsonStringBytes("not-provable")]
]);
const rowBytes = (pathBytes: number, value: Value) =>
  jsonObjectBytes([["path", pathBytes], ["span", spanBytes], ["value", valueBytes(value)]]);

export const isScalarInspectionSelector = (value: unknown): value is ScalarInspectionSelector => {
  const spans = ["mode", "rootSpan", "targetPath", "targetSpan"];
  const binding = [...spans, "bindingId", "sourceOrder"];
  const exactKeys = (shape: readonly string[]): boolean => keys(value, shape);
  const drawableFields = [...spans, "ownerKind", "elementId", "parameterKey"];
  const consumed = exactKeys([...drawableFields, "consumedOperand"]);
  const property=exactKeys([...drawableFields,"sourceKind"])||exactKeys([...drawableFields,"sourceKind","bindingId"]);
  const textRaw = exactKeys([...drawableFields,"ordinal","raw","sourceRevision","contentSpan"]);
  const drawable = consumed || property || textRaw || exactKeys(drawableFields);
  const transformation = exactKeys([...spans, "ownerKind", "recipeId", "sourceStatementId", "sourceStatementIndex",
    "sourceOrder", "construction", "stageName", "targets", "parameterPath", "parameterKey"]);
  const graph = exactKeys([...binding, "graphLineCallerId"]) ||
    exactKeys([...binding, "versionId", "statementId", "graphLineCallerId"]);
  if (!(transformation || drawable || graph || exactKeys(binding) || exactKeys([...binding, "versionId", "statementId"]))) return false;
  const wire = value as Record<string, unknown>;
  if ((transformation ? wire.mode !== "transformation" : wire.mode !== "ordinary" && wire.mode !== "ordered") ||
      !spanValid(wire.rootSpan) || !spanValid(wire.targetSpan) ||
      wire.targetSpan.start < wire.rootSpan.start || wire.targetSpan.end > wire.rootSpan.end ||
      !Array.isArray(wire.targetPath) || wire.targetPath.length >= MAX_NODES) return false;
  if (graph && (typeof wire.graphLineCallerId !== "string" || !wire.graphLineCallerId || wire.targetPath.length !== 0 || !sameSpan(wire.rootSpan, wire.targetSpan))) return false;
  if (transformation) {
    if (wire.ownerKind !== "transformationNumeric" ||
        typeof wire.recipeId !== "string" || !wire.recipeId || wire.recipeId !== wire.sourceStatementId ||
        !natural(wire.sourceStatementIndex) || wire.sourceOrder !== wire.sourceStatementIndex ||
        wire.stageName !== `$prefix:${wire.sourceStatementIndex}` ||
        !isCanonicalTransformationInspectionSlot(wire.construction, wire.parameterPath, wire.parameterKey) ||
        typeof wire.construction !== "string" || !Array.isArray(wire.targets) ||
        !isTransformationInspectionTargetCount(wire.construction, wire.targets.length) ||
        wire.targetPath.length + wire.targets.length >= MAX_NODES) return false;
    const endpoint = wire.construction === "extend" || wire.construction === "edge";
    const owners = new Set<string>();
    let targetBytes = 2;
    for (const target of wire.targets as unknown[]) {
      if (!keys(target, endpoint ? ["ownerId", "stagePath", "endpointKey"] : ["ownerId", "stagePath"]) ||
          typeof target.ownerId !== "string" || !target.ownerId || !Array.isArray(target.stagePath) || target.stagePath.length ||
          endpoint && target.endpointKey !== "start" && target.endpointKey !== "end" || owners.has(target.ownerId)) return false;
      targetBytes += 96 + 6 * target.ownerId.length;
      if (targetBytes > MAX_BYTES) return false;
      owners.add(target.ownerId);
    }
  } else if (drawable) {
    if (consumed && (wire.ownerKind !== "drawableLegacyNumeric" || wire.consumedOperand !== true)) return false;
    if(typeof wire.elementId!=="string"||!wire.elementId)return false;
    if(textRaw){
      if(wire.ownerKind!=="textRawNumeric"||wire.parameterKey!=="text"||!natural(wire.ordinal)||wire.ordinal>=MAX_NODES||
        !natural(wire.sourceRevision)||typeof wire.raw!=="string"||!spanValid(wire.contentSpan)||
        wire.contentSpan.end-wire.contentSpan.start!==wire.raw.length||wire.rootSpan.start!==0||wire.targetPath.length||
        wire.targetSpan.end!==wire.targetSpan.start+1)return false;
      const normalized=rawTextArithmeticInput(wire.raw);
      if(!normalized||normalized.length!==wire.rootSpan.end||!isNumericArithmeticOperator(normalized[wire.targetSpan.start]))return false;
    }else if(property){
      if(wire.ownerKind!=="drawableProperty"||!isDrawablePropertyInspectionKey(wire.parameterKey)||
        (wire.sourceKind!=="literal"&&wire.sourceKind!=="binding"&&wire.sourceKind!=="expression")||
        (wire.sourceKind==="binding"?typeof wire.bindingId!=="string"||!wire.bindingId:Object.hasOwn(wire,"bindingId"))||
        (wire.sourceKind!=="expression"&&(wire.targetPath.length||!sameSpan(wire.rootSpan,wire.targetSpan))))return false;
    }else if (wire.ownerKind !== "drawableNumeric" && wire.ownerKind !== "drawableNumericLiteral" && wire.ownerKind !== "drawableLegacyNumeric" ||
        !(wire.ownerKind === "drawableLegacyNumeric" ? isLegacyCoordinateKey(wire.parameterKey) : isDrawableNumericInspectionKey(wire.parameterKey))) return false;
    if (wire.ownerKind === "drawableNumericLiteral" &&
        (wire.rootSpan.start !== 0 || !sameSpan(wire.rootSpan, wire.targetSpan) || wire.targetPath.length)) return false;
    if (wire.ownerKind === "drawableLegacyNumeric" &&
        (wire.rootSpan.start !== 0 ||
          (!consumed && wire.targetSpan.end !== wire.targetSpan.start + 1) || wire.targetPath.length)) return false;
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

const runtimeDrawableProof = (elements: Pick<ReadonlyMap<string, CadElement>, "get"> | undefined): DrawableProof => {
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

const runtimeGeneratedTemplateProof = (
  elements: Pick<ReadonlyMap<string, CadElement>, "get"> | undefined,
  charge: () => boolean
): DrawableProof => {
  const checked = new Map<string, boolean>();
  return id => {
    const cached = checked.get(id);
    if (cached !== undefined) return cached;
    if (!charge()) return false;
    const element = elements?.get(id);
    let parentId = element?.parentGroupId;
    let sawLoop = false;
    let valid = !!element && element.type !== "moduleInstance" && element.type !== "forGroup" &&
      element.type !== "conditionalGroup" && element.type !== "group";
    while (valid && parentId != null) {
      if (!charge()) return false;
      const parent = elements?.get(parentId);
      if (parent?.type === "forGroup") sawLoop = true;
      valid = parent?.type === "forGroup" || parent?.type === "group";
      parentId = parent?.parentGroupId;
    }
    checked.set(id, valid && sawLoop);
    return valid && sawLoop;
  };
};

/** Request-local -1 sentinel proof, only on the exact ordered declaration.
 * The runtime descriptor owns a collection, not an authored field ordinal.
 * The Source reader separately joins the nominal declaration and field path. */
const recordCollectionSentinelProof = (node: TypedScalarExpression,
  get: (id: string) => ScalarProgramCollection | undefined, charge: () => boolean): boolean => {
  if (node.kind !== "collectionIndex" || node.targetSourceOrder !== -1 || !node.collectionValueId ||
      node.collectionSelection || node.index.type?.kind !== "number" ||
      !["number","boolean","string"].includes(node.type?.kind ?? "") || !charge()) return false;
  const descriptor = get(node.collectionValueId);
  const jsonParts = (id:string,prefix:string): unknown[] | undefined => {
    if (!charge() || !id.startsWith(prefix) || id.length > MAX_BYTES) return undefined;
    try { const parts: unknown = JSON.parse(id.slice(prefix.length)); return Array.isArray(parts) ? parts : undefined; }
    catch { return undefined; }
  };
  const rootRecord = (id:string) => {
    const parts = jsonParts(id,"record-value:");
    return parts?.length === 2 && Array.isArray(parts[0]) && !parts[0].length && typeof parts[1] === "string" && !!parts[1] &&
      recordValueCollectionIdFor([],parts[1]) === id && charge() ? get(id) : undefined;
  };
  const fieldContents = (id:string) => {
    const parts = jsonParts(id,"record-field-contents:");
    if (parts?.length !== 2 || typeof parts[0] !== "string" || !Array.isArray(parts[1]) || !parts[1].length) return false;
    const path: {recordStatementId:string;fieldIndex:number}[] = [];
    for (const field of parts[1]) {
      if (!charge() || !Array.isArray(field) || field.length !== 2 || typeof field[0] !== "string" || !field[0] || !natural(field[1])) return false;
      path.push({recordStatementId:field[0],fieldIndex:field[1] as number});
    }
    // An alias of a Record field is not an arbitrary collection alias. The
    // field-contents and owning whole-Record descriptors must advance through
    // the same canonical owner edge with exactly the same nominal field path.
    let ownerId=parts[0], fieldId=id;
    const seen=new Set<string>();
    while (charge()) {
      if (seen.has(ownerId) || !path.every(()=>charge()) || recordFieldContentsCollectionValueIdFor(ownerId,path)!==fieldId) return false;
      seen.add(ownerId);
      const owner=rootRecord(ownerId), field=get(fieldId);
      if (owner?.kind === "literal") return field?.kind === "literal" && owner.members.length === 1 &&
        owner.members[0]?.kind === "record" && owner.members[0].typeIdentity === path[0]!.recordStatementId;
      if (owner?.kind !== "alias" || owner.geometryMapCardinality || field?.kind !== "alias" || field.geometryMapCardinality || !path.every(()=>charge()) ||
          recordFieldContentsCollectionValueIdFor(owner.targetValueId,path)!==field.targetValueId) return false;
      ownerId=owner.targetValueId; fieldId=field.targetValueId;
    }
    return false;
  };
  if (descriptor?.kind === "literal" || descriptor?.kind === "alias") {
    // The actual scalar lookup proves the reached member's type; inspecting
    // must not eagerly visit all the other members of this field.
    return node.collectionLength === null && node.index.span.start > node.span.start && node.index.span.end < node.span.end && fieldContents(descriptor.valueId);
  }
  if (descriptor?.kind !== "recordField" || descriptor.field.type.kind !== node.type?.kind ||
      recordFieldCollectionValueIdFor(descriptor.sourceValueId,descriptor.field,descriptor.field.fieldPath) !== descriptor.valueId ||
      node.index.kind !== "numberLiteral" || !sameSpan(node.index.span,node.span) || !natural(node.index.value)) return false;
  const owner = rootRecord(descriptor.sourceValueId);
  if (owner) return node.collectionLength === 1 && node.index.value === 0 && (owner.kind === "coalesce" || owner.kind === "match");
  return node.collectionLength === null && fieldContents(descriptor.sourceValueId);
};

const childrenFor = (
  node: TypedScalarExpression, proveDrawable: DrawableProof | undefined, allowCollection: boolean, allowOptional: boolean,
  allowIndexedGeometry: boolean, allowIndexedProperty: boolean, proveCarry?: (id: string) => boolean,
  proveGenerated?: DrawableProof,
  graphArgument?: { slot: number; elementId: string }, proveRecordIndex?: (node: TypedScalarExpression) => boolean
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
      const allowGenerated = node.args.some(argument => argument.kind !== "scalar" &&
        (argument.target?.kind === "geometryCollectionIndex" || argument.target?.kind === "geometryCarry"))
        ? undefined : proveGenerated;
      if (node.args.some(argument => argument.kind !== "scalar") &&
          (!proveDrawable || !canInspectOrdinaryGeometryCall(node, allowIndexedGeometry, Boolean(proveCarry), Boolean(allowGenerated)) ||
            node.args.some((argument, index) => argument.kind !== "scalar" && argument.target &&
              !(graphArgument?.slot === index && graphArgument.elementId === argument.target.statementId) &&
              (argument.target.kind === "geometryCarry" ? !proveCarry?.(argument.target.bindingId)
                : argument.target.kind === "forGroupOccurrence" ? !allowGenerated?.(argument.target.templateElementId)
                : argument.target.kind !== "geometryValue" && argument.target.kind !== "geometryCollectionIndex" &&
                  !proveDrawable(argument.target.statementId))))) return null;
      const children: Child[] = [];
      for (const [index, argument] of node.args.entries()) {
        if (argument.kind === "scalar") children.push({ role: { role: "argument", index }, node: argument.expression });
        else if ((allowIndexedGeometry && argument.target?.kind === "geometryCollectionIndex" ||
          allowGenerated && argument.target?.kind === "forGroupOccurrence") && argument.target.index)
          children.push({ role: { role: "geometryArgumentIndex", index }, node: argument.target.index });
      }
      return children;
    }
    case "collectionIndex":
      return allowCollection && (isPrimitiveInspectionCollectionIndex(node) || proveRecordIndex?.(node))
        ? [{ role: { role: "index" }, node: node.index }] : null;
    case "geometryProperty":
      if (allowCollection && isInspectionCollectionLength(node)) return [];
      if (node.type.kind === "number" && node.elementId === null && node.forGroupOccurrenceTemplateElementId &&
          node.forGroupOccurrenceIndex?.type?.kind === "number" && node.forGroupInputBindingId === undefined &&
          node.collectionValueId === undefined && node.geometryCollectionPropertyArgument === undefined &&
          node.geometryValueOccurrence === undefined && node.geometryValueBinderId === undefined &&
          node.geometryCarryBindingId === undefined && node.targetSourceOrder !== null &&
          Number.isFinite(node.targetSourceOrder) && node.targetSourceOrder >= 0 &&
          (node.stagePath === undefined || node.stagePath.length === 1 && node.stagePath[0] === "final") &&
          proveGenerated?.(node.forGroupOccurrenceTemplateElementId)) {
        return [{ role: { role: "index" }, node: node.forGroupOccurrenceIndex }];
      }
      if (node.type?.kind === "number" && node.elementId === null && node.geometryCarryBindingId &&
          (node.geometryCarryPointKey === undefined || node.geometryCarryPointKey === "start" || node.geometryCarryPointKey === "end") &&
          !node.geometryValueOccurrence && !node.geometryCollectionPropertyArgument && !node.forGroupOccurrenceTemplateElementId &&
          node.stagePath === undefined && proveCarry?.(node.geometryCarryBindingId)) return [];
      if (allowIndexedProperty && node.type?.kind === "number" && node.elementId === null &&
          node.collectionValueId === undefined && node.geometryValueOccurrence === undefined &&
          node.geometryCollectionPointKey === undefined && node.geometryCarryBindingId === undefined &&
          node.forGroupOccurrenceTemplateElementId === undefined) {
        const arg = node.geometryCollectionPropertyArgument;
        const target = arg?.target;
        const kind = node.geometryCollectionDeclaredMemberType;
        if (arg?.kind === "geometryReference" && target?.kind === "geometryCollectionIndex" &&
            target.index?.type?.kind === "number" && target.collectionValueId &&
            target.statementId === target.collectionValueId && target.statementIndex === target.targetSourceOrder &&
            target.targetSourceOrder === node.targetSourceOrder && Number.isFinite(target.targetSourceOrder) &&
            target.targetSourceOrder >= 0 && target.stagePath === undefined && target.pointKey === undefined &&
            (target.collectionLength === null || natural(target.collectionLength)) &&
            arg.expectedGeometryType === target.geometryType &&
            (node.property === "length" ? (kind === "path" || kind === "line") && target.geometryType === "path"
              : (node.property === "x" || node.property === "y") && kind === "point" && target.geometryType === "point"))
          return [{ role: { role: "index" }, node: target.index }];
      }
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

export type ScalarInspectionFrame<S extends CaptureSelector = ScalarInspectionSelector> = {
  observe: (node: TypedScalarExpression, evaluation: ScalarEvaluation) => void;
  geometryPropertyLookup?: (
    property: Extract<TypedScalarExpression, { kind: "geometryProperty" }>,
    lookup: (observeIndex?: ScalarInspectionFrame["observe"]) => ScalarEvaluation
  ) => ScalarEvaluation;
  generatedTargetLookup?: (target: ScalarExpressionResolvedGeometryTarget,
    lookup: (observeIndex?: ScalarInspectionFrame["observe"]) => GeometryBuiltinTargetLookupResult | undefined
  ) => GeometryBuiltinTargetLookupResult | undefined;
  finish: (published: ScalarEvaluation) => ScalarInspectionResult<S> | null;
  occurrenceValue: (published: ScalarEvaluation) => Value | undefined;
  targetWasReached: (published: ScalarEvaluation) => boolean | undefined;
};

type ScalarFrameOwner = { bindingId: string; sourceOrder: number; versionId?: string; statementId?: string; collectionDescriptor?: (id: string) => ScalarProgramCollection | undefined } |
  { elementId: string; parameterKey: string } | { recipeId: string; parameterKey: string };
type OutputFrameOwner = { statementIndex: number; statementId: string; parameterKey: string; generatedProperties?: ReadonlySet<TypedScalarExpression> };
export type ScalarInspectionCapture<S extends CaptureSelector = ScalarInspectionSelector> = {
  beginDrawableAttempt: (elementId: string) => boolean;
  beginTransformationAttempt: (recipeId: string) => boolean;
  beginOutputAttempt?: (statementIndex: number, statementId: string) => boolean;
  canObserveLiteral: () => boolean;
  frame: (owner: S extends OutputNumericInspectionSelector ? OutputFrameOwner : ScalarFrameOwner,
    node: TypedScalarExpression) => ScalarInspectionFrame<S> | undefined;
  accept: (frame: ScalarInspectionFrame<S>, stable: boolean) => void;
  result: (published?: ScalarEvaluation) => ScalarInspectionResult<S> | undefined;
  occurrenceValue: (published: ScalarEvaluation) => Value | undefined;
  targetWasReached: (published: ScalarEvaluation) => boolean | undefined;
};

const createScalarInspectionCaptureInternal = <S extends CaptureSelector>(
  selector: S,
  elements?: Pick<ReadonlyMap<string, CadElement>, "get">,
  limits?: {
    nodes: number;
    bytes: number;
    onNode: () => void;
    onExhausted: () => void;
    onTarget?: (root: TypedScalarExpression, target: TypedScalarExpression) => void;
    onTargetEvaluation?: (evaluation: ScalarEvaluation) => void;
    isLoopChoiceComparison?: (node: TypedScalarExpression) => boolean;
    isLoopGeometryProperty?: (node: TypedScalarExpression) => boolean;
    borrowedGeometryRoot?: TypedScalarExpression;
    proveBorrowedMappedProperty?: (node: TypedScalarExpression) => boolean;
  },
  publishedEscapedCarry?: (bindingId: string, consumerOrder: number, charge: () => boolean) => boolean,
  graphLine?: {
    acceptsFrame: (root: TypedScalarExpression) => boolean;
    elementId: string;
    argumentSlot?: number;
    carryBindingId?: string;
    generated?: boolean;
  }
): ScalarInspectionCapture<S> => {
  let remainingNodes = Math.min(MAX_NODES, limits?.nodes ?? MAX_NODES);
  const byteBudget = Math.min(MAX_BYTES, limits?.bytes ?? MAX_BYTES);
  const exceeded = (used: number) => {
    if (used <= byteBudget) return false;
    limits?.onExhausted();
    return true;
  };
  let accepted: ScalarInspectionFrame<S> | undefined;
  let geometryAttempts = 0;
  let requestedGeometryFrame = false;
  let ambiguousGeometry = false;
  const unavailable = { selector, status: "unavailable", reason: "not-provable" } as const;
  const beginGeometryAttempt = () => {
    geometryAttempts = Math.min(2, geometryAttempts + 1);
    if (geometryAttempts !== 1) accepted = undefined;
    return geometryAttempts === 1;
  };
  const firstGeometryFrame = () => {
    if (requestedGeometryFrame) {
      ambiguousGeometry = true;
      accepted = undefined;
      return false;
    }
    requestedGeometryFrame = true;
    return true;
  };
  return {
    ...(selector.mode === "output" ? {beginOutputAttempt: (statementIndex:number, statementId:string) =>
      selector.statementIndex === statementIndex && selector.statementId === statementId && beginGeometryAttempt()} : {}),
    beginTransformationAttempt: recipeId => selector.mode === "transformation" &&
      selector.recipeId === recipeId && beginGeometryAttempt(),
    beginDrawableAttempt: (elementId) => {
      return (selector.ownerKind === "drawableNumeric" || selector.ownerKind === "drawableNumericLiteral" || selector.ownerKind==="drawableProperty") &&
        selector.elementId === elementId &&
        // Every property carrier shares the same ordinary occurrence admission.
        // A direct binding lookup alone does not prove the consuming drawable.
        (selector.ownerKind !== "drawableProperty" ||
          elements?.get(elementId)?.parentGroupId == null && runtimeDrawableProof(elements)(elementId)) &&
        beginGeometryAttempt();
    },
    canObserveLiteral: () => (selector.ownerKind === "drawableNumericLiteral" || selector.ownerKind==="drawableProperty"&&selector.sourceKind==="literal") && geometryAttempts === 1 &&
      runtimeDrawableProof(elements)(selector.elementId),
    frame: (owner, root) => {
      if (selector.ownerKind === "drawableNumericLiteral" || selector.ownerKind === "drawableLegacyNumeric" || selector.ownerKind === "textRawNumeric" ||
        selector.ownerKind==="drawableProperty"&&selector.sourceKind!=="expression") return undefined;
      if (selector.mode === "output") {
        if (!("statementIndex" in owner) || owner.statementIndex !== selector.statementIndex ||
            owner.statementId !== selector.statementId || owner.parameterKey !== selector.parameterKey ||
            geometryAttempts !== 1 || !firstGeometryFrame() || root.type?.kind !== "number") return undefined;
      } else if (selector.mode === "transformation") {
        if (!("recipeId" in owner) || selector.recipeId !== owner.recipeId || selector.parameterKey !== owner.parameterKey ||
            geometryAttempts !== 1 || !firstGeometryFrame() || root.type?.kind !== "number") return undefined;
      } else if (selector.ownerKind === "drawableNumeric" || selector.ownerKind==="drawableProperty") {
        if (!("elementId" in owner) || owner.elementId !== selector.elementId ||
            owner.parameterKey !== selector.parameterKey || geometryAttempts !== 1) return undefined;
        if (!firstGeometryFrame() || root.type?.kind !== (selector.ownerKind==="drawableProperty"?drawablePropertyInspectionType(selector.parameterKey):"number") ||
            !runtimeDrawableProof(elements)(owner.elementId)) return undefined;
      } else if (!("bindingId" in owner) || owner.bindingId !== selector.bindingId || owner.sourceOrder !== selector.sourceOrder ||
          (selector.mode === "ordered" &&
            (owner.versionId !== selector.versionId || owner.statementId !== selector.statementId))) return undefined;
      accepted = undefined;
      if (!sameSpan(root.span, selector.rootSpan) || selector.ownerKind === undefined &&
          selector.graphLineCallerId && !graphLine?.acceptsFrame(root)) return undefined;

      // Index only this owner. Parent paths are not copied during discovery.
      const allowOptional = selector.ownerKind === undefined && isLocalOptionalInspectionAddress(selector);
      const initialBudget = selector.mode === "transformation" ? remainingNodes - selector.targets.length : remainingNodes;
      const childrenByNode = new Map<TypedScalarExpression, readonly Child[]>();
      const controlWitnesses = new Map<TypedScalarExpression, { present: boolean } | { choice: string } | null>();
      let proofNodes = 0;
      const nodeBudget = () => initialBudget - proofNodes;
      // Provenance is part of the same request work as the AST. Reserve the
      // current AST node before following a generated owner or carry plan.
      const chargeProof = () => {
        if (childrenByNode.size + controlWitnesses.size + 1 >= nodeBudget()) {
          limits?.onExhausted();
          return false;
        }
        proofNodes++;
        if (limits) {
          remainingNodes--;
          limits.onNode();
        }
        return true;
      };
      const proveCarry = graphLine?.carryBindingId
        ? (bindingId: string) => bindingId === graphLine.carryBindingId
        : allowOptional && !limits && publishedEscapedCarry && selector.mode === "ordered"
          ? (bindingId: string) => publishedEscapedCarry(bindingId, selector.sourceOrder, chargeProof) : undefined;
      const proveRecordIndex = allowOptional && selector.ownerKind === undefined && !selector.graphLineCallerId && !limits && "bindingId" in owner && owner.collectionDescriptor
        ? (node: TypedScalarExpression) => recordCollectionSentinelProof(node,owner.collectionDescriptor!,chargeProof) : undefined;
      const generatedIndices = new Map<ScalarExpressionResolvedGeometryTarget, TypedScalarExpression>();
      const pending = [root];
      const boundedGeneratedRoot = limits?.borrowedGeometryRoot === root;
      const boundedGeneratedProperty = boundedGeneratedRoot && root.kind === "geometryProperty";
      let mappedPropertyCount = 0;
      const proveDrawable = (root.type?.kind === "number" || selector.ownerKind==="drawableProperty") && !boundedGeneratedProperty ? runtimeDrawableProof(elements) : undefined;
      const proveGenerated = graphLine?.generated ? (id: string) => id === graphLine.elementId && chargeProof() : allowOptional && (!limits || boundedGeneratedRoot) && selector.mode === "ordered"
        ? runtimeGeneratedTemplateProof(elements, chargeProof) : undefined;
      while (pending.length) {
        const node = pending.pop()!;
        if (childrenByNode.size + controlWitnesses.size >= nodeBudget()) { limits?.onExhausted(); return undefined; }
        if (childrenByNode.has(node) || controlWitnesses.has(node) || !spanValid(node.span) ||
            node.span.start < root.span.start || node.span.end > root.span.end) return undefined;
        if (limits) {
          remainingNodes--;
          limits.onNode();
          const potentialWideChildren = node.kind === "call" ? node.args.length : node.kind === "valueMatch" ? node.arms.length : 0;
          if (potentialWideChildren > remainingNodes) { limits.onExhausted(); return undefined; }
        }
        const outputGenerated=selector.mode==="output"&&"statementIndex" in owner&&owner.generatedProperties?.has(node)&&node.kind==="geometryProperty";
        if ((selector.ownerKind === "drawableNumeric" || selector.ownerKind==="drawableProperty") && !isStaticDrawableNumericInspectionNode(node) ||
            selector.mode === "transformation" && !isStaticTransformationNumericInspectionNode(node) ||
            selector.mode === "output" && !isOutputNumericInspectionNode(node) && !outputGenerated) return undefined;
        const choiceComparison = node.kind === "binary" && limits?.isLoopChoiceComparison?.(node);
        const geometryField = node.kind === "geometryProperty" && limits?.isLoopGeometryProperty?.(node);
        const indexedProperty = boundedGeneratedProperty && limits?.proveBorrowedMappedProperty?.(node);
        if (indexedProperty && ++mappedPropertyCount > 1) return undefined;
        const graphProperty = graphLine && node === root && graphLine.argumentSlot === undefined &&
          node.kind === "geometryProperty" && node.elementId === graphLine.elementId && canInspectOrdinaryGeometryProperty(node);
        const graphArgument = graphLine?.argumentSlot !== undefined && node === root
          ? { elementId: graphLine.elementId, slot: graphLine.argumentSlot } : undefined;
        const children = choiceComparison || geometryField || graphProperty ? [] : childrenFor(node, proveDrawable, selector.ownerKind === undefined && selector.mode === "ordered", allowOptional, allowOptional && !limits,
          indexedProperty || selector.ownerKind === undefined && !limits && (selector.mode === "ordinary" || allowOptional), proveCarry,
          outputGenerated ? id=>id===node.forGroupOccurrenceTemplateElementId : boundedGeneratedRoot && node !== root ? undefined : proveGenerated, graphArgument, proveRecordIndex);
        if (!children || children.some(child => child.node.span.start < node.span.start ||
            child.node.span.end > node.span.end)) return undefined;
        const witnesses = choiceComparison && node.kind === "binary" ? [node.left, node.right]
          : node.kind === "valueMatch" ? [node.scrutinee]
          : node.kind === "binary" && node.operator === "??" ? [node.left] : [];
        for (const witness of witnesses) {
          if (!spanValid(witness.span) || witness.span.start < node.span.start || witness.span.end > node.span.end ||
              childrenByNode.has(witness) || controlWitnesses.has(witness)) return undefined;
          if (childrenByNode.size + controlWitnesses.size + 1 >= nodeBudget()) {
            limits?.onExhausted();
            return undefined;
          }
          if (limits) {
            remainingNodes--;
            limits.onNode();
          }
          controlWitnesses.set(witness, null);
        }
        childrenByNode.set(node, children);
        if (proveGenerated && node.kind === "call") for (const child of children) {
          if (child.role.role !== "geometryArgumentIndex") continue;
          const argument = node.args[child.role.index];
          if (argument?.kind !== "geometryReference" && argument?.kind !== "geometryEndpoint") return undefined;
          const target = argument.target;
          if (target?.kind !== "forGroupOccurrence") continue;
          if (target.index !== child.node || generatedIndices.has(target)) return undefined;
          generatedIndices.set(target, child.node);
        }
        if (childrenByNode.size + controlWitnesses.size + pending.length + children.length > nodeBudget()) {
          limits?.onExhausted();
          return undefined;
        }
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
      limits?.onTarget?.(root, target);
      const values = new Map<TypedScalarExpression, Value>();
      let retained = 0;
      let invalid = false;
      const provenRoot = (published: ScalarEvaluation) => {
        const ownerRoot = values.get(root);
        return !invalid && ownerRoot && published.status === "ok" && published.type.kind === ownerRoot.kind &&
          sameValue(ownerRoot, published.value) ? ownerRoot : undefined;
      };
      const observeLookup = <Result>(
          child: TypedScalarExpression | undefined,
          lookup: (observeIndex?: ScalarInspectionFrame["observe"]) => Result,
          successful: (result: Result) => boolean): Result => {
          if (!child || invalid) return lookup();
          // Never publish an index from a lookup that demanded another binding
          // or geometry. The retry uses the original reader and a fresh scratch.
          const scratch = new Map<TypedScalarExpression, ScalarEvaluation>();
          const scratchWitnesses = new Map<TypedScalarExpression, { present: boolean } | { choice: string }>();
          let scratchBytes = 0;
          let invalidScratch = false;
          const result = lookup((node, evaluation) => {
            if (invalidScratch) return;
            if (controlWitnesses.has(node)) {
              if (controlWitnesses.get(node) !== null || scratchWitnesses.has(node) || evaluation.status !== "ok" ||
                  !node.type || !scalarExpressionTypesEqual(evaluation.type, node.type) ||
                  !scalarValueMatchesType(evaluation.type, evaluation.value)) { invalidScratch = true; return; }
              if (evaluation.type.kind === "optional") scratchWitnesses.set(node, { present: evaluation.value.kind !== "none" });
              else if (evaluation.type.kind === "choice" && evaluation.value.kind === "choice") {
                scratchBytes += jsonStringBytes(evaluation.value.value);
                if (exceeded(retained + scratchBytes)) { invalidScratch = true; return; }
                scratchWitnesses.set(node, { choice: evaluation.value.value });
              } else invalidScratch = true;
              return;
            }
            const value = valueFor(evaluation, node);
            if (!value || !childrenByNode.has(node) || values.has(node) || scratch.has(node) ||
                values.size + scratch.size + controlWitnesses.size >= nodeBudget()) {
              invalidScratch = true;
              return;
            }
            scratchBytes += valueBytes(value) + (scratch.size || values.size ? 1 : 2);
            if (exceeded(retained + scratchBytes)) { invalidScratch = true; return; }
            scratch.set(node, evaluation);
          });
          if (successful(result)) {
            if (invalidScratch || !scratch.has(child)) invalid = true;
            else {
              for (const [node, witness] of scratchWitnesses) {
                scratchWitnesses.delete(node);
                if ("choice" in witness) retained += jsonStringBytes(witness.choice);
                controlWitnesses.set(node, witness);
              }
              for (const [node, evaluation] of scratch) {
                scratch.delete(node);
                frame.observe(node, evaluation);
              }
            }
          }
          return result;
      };
      const frame: ScalarInspectionFrame<S> = {
        geometryPropertyLookup: (property, lookup) => observeLookup(
          childrenByNode.get(property)?.find(entry => entry.role.role === "index")?.node, lookup,
          result => result.status === "ok"),
        generatedTargetLookup: (target, lookup) => observeLookup(generatedIndices.get(target), lookup,
          result => result !== undefined && result.kind !== "unavailable"),
        occurrenceValue: published => {
          if (!provenRoot(published) || enclosingOptional.some(({ owner, witness, right }) => {
            const confirmation = controlWitnesses.get(witness);
            return !values.has(owner) || !confirmation || !("present" in confirmation) || confirmation.present || !values.has(right);
          })) return undefined;
          return values.get(target);
        },
        targetWasReached: published => provenRoot(published) ? values.has(target) : undefined,
        observe: (node, evaluation) => {
          if (node === target) limits?.onTargetEvaluation?.(evaluation);
          if (invalid) return;
          if (controlWitnesses.has(node)) {
            if (controlWitnesses.get(node) !== null || evaluation.status !== "ok" || !node.type ||
                !scalarExpressionTypesEqual(evaluation.type, node.type) ||
                !scalarValueMatchesType(evaluation.type, evaluation.value)) { invalid = true; return; }
            if (evaluation.type.kind === "optional") {
              controlWitnesses.set(node, { present: evaluation.value.kind !== "none" });
            } else if (evaluation.type.kind === "choice" && evaluation.value.kind === "choice") {
              retained += jsonStringBytes(evaluation.value.value);
              if (exceeded(retained)) { invalid = true; return; }
              controlWitnesses.set(node, { choice: evaluation.value.value });
            } else invalid = true;
            return;
          }
          const value = valueFor(evaluation, node);
          if (!value || !childrenByNode.has(node) || values.has(node)) { invalid = true; return; }
          retained += valueBytes(value) + (values.size ? 1 : 2);
          if (exceeded(retained)) { invalid = true; return; }
          values.set(node, value);
        },
        finish: (published) => {
          const ownerRoot = provenRoot(published);
          if (!ownerRoot) return null;
          for (const { owner, witness, right } of enclosingOptional) {
            const observation = controlWitnesses.get(witness);
            if (!values.has(owner) || !observation || !("present" in observation) || observation.present || !values.has(right)) return null;
          }

          const rows: ScalarInspectionNode[] = [];
          type Row = { node: TypedScalarExpression; parent: Row | null; role?: ScalarInspectionRole; depth: number; pathBytes: number };
          const work: Row[] = [{ node: target, parent: null, depth: 0, pathBytes: 2 }];
          let bytes = resultShellBytes(selector, ownerRoot);
          while (work.length) {
            const row = work.pop()!;
            const value = values.get(row.node);
            if (!value || rows.length >= nodeBudget()) return null;
            bytes += (rows.length ? 1 : 0) + rowBytes(row.pathBytes, value);
            if (exceeded(bytes)) return null;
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
          return exceeded(new TextEncoder().encode(JSON.stringify(result)).length) ? null : result;
        }
      };
      return frame;
    },
    accept: (frame, stable) => { accepted = stable ? frame : undefined; },
    occurrenceValue: published => accepted?.occurrenceValue(published),
    targetWasReached: published => accepted?.targetWasReached(published),
    result: (published) => {
      const absent = () => unavailableBytes(selector) <= byteBudget &&
        new TextEncoder().encode(JSON.stringify(unavailable)).length <= byteBudget ? unavailable : undefined;
      if(selector.ownerKind==="drawableProperty"&&selector.sourceKind!=="expression"){
        const type=drawablePropertyInspectionType(selector.parameterKey);
        if(geometryAttempts!==1||published?.status!=="ok"||published.type.kind!==type||
          published.value.kind!==type)return absent();
        const value=published.value;
        if(value.kind!=="boolean"&&value.kind!=="string")return absent();
        const row={selector,status:"ok",ownerRoot:value,nodes:[{path:[],span:selector.rootSpan,value}]} as const;
        return exceeded(new TextEncoder().encode(JSON.stringify(row)).length)?absent():row;
      }
      if (selector.ownerKind === "drawableNumericLiteral") {
        if (geometryAttempts !== 1 || published?.status !== "ok" || published.type.kind !== "number" ||
            published.value.kind !== "number" || !Number.isFinite(published.value.value)) return absent();
        const value = published.value;
        const literal = { selector, status: "ok", ownerRoot: value,
          nodes: [{ path: [], span: selector.rootSpan, value }] } as const;
        return exceeded(new TextEncoder().encode(JSON.stringify(literal)).length) ? absent() : literal;
      }
      return (!ambiguousGeometry && (selector.ownerKind === undefined || geometryAttempts === 1) &&
        published && accepted?.finish(published)) || absent();
    }
  };
};

/** Keep the public document-wire capture type unchanged, and admit the local
 * output owner only to the in-process capture. */
type CaptureArguments = Parameters<typeof createScalarInspectionCaptureInternal> extends [unknown, ...infer Rest] ? Rest : never;
export const createScalarInspectionCapture: {
  (selector: OutputNumericInspectionSelector,...args: CaptureArguments): ScalarInspectionCapture<OutputNumericInspectionSelector>;
  (selector: ScalarInspectionSelector,...args: CaptureArguments): ScalarInspectionCapture;
} = createScalarInspectionCaptureInternal;


export const sameScalarInspectionSelector = (
  left: ScalarInspectionSelector | undefined, right: ScalarInspectionSelector | undefined
): boolean =>
  left === right || !!left && !!right &&
  left.mode === right.mode &&
  (left.mode === "transformation"
    ? right.mode === "transformation" && sameTransformationInspectionAddress(left, right)
    : left.ownerKind !== undefined
    ? right.ownerKind === left.ownerKind && left.elementId === right.elementId && left.parameterKey === right.parameterKey
    : right.ownerKind === undefined && left.bindingId === right.bindingId && left.sourceOrder === right.sourceOrder && left.graphLineCallerId === right.graphLineCallerId &&
      (left.mode !== "ordered" || right.mode === "ordered" &&
        left.versionId === right.versionId && left.statementId === right.statementId)) &&
  (left.ownerKind !== "drawableLegacyNumeric" || right.ownerKind === "drawableLegacyNumeric" &&
    left.consumedOperand === right.consumedOperand) &&
  (left.ownerKind!=="textRawNumeric"||right.ownerKind==="textRawNumeric"&&sameTextRawNumericInspectionSelector(left,right))&&
  (left.ownerKind!=="drawableProperty"||right.ownerKind==="drawableProperty"&&left.sourceKind===right.sourceKind&&left.bindingId===right.bindingId)&&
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
      (selector.ownerKind !== undefined && ownerRoot.kind !== (selector.ownerKind==="drawableProperty"?drawablePropertyInspectionType(selector.parameterKey):"number")) ||
      !Array.isArray(nodes) || !nodes.length || nodes.length +
        (selector.mode === "transformation" ? selector.targets.length : 0) > MAX_NODES) return undefined;
  if (selector.ownerKind === "drawableLegacyNumeric" || selector.ownerKind === "textRawNumeric") {
    const node: unknown = nodes[0];
    if (nodes.length !== 1 || !keys(node, ["path", "span", "value"]) ||
        !Array.isArray(node.path) || node.path.length || !spanValid(node.span) ||
        node.span.start < selector.rootSpan.start || node.span.end > selector.rootSpan.end ||
        (selector.ownerKind === "drawableLegacyNumeric" && selector.consumedOperand ? !sameSpan(node.span, selector.targetSpan) :
          node.span.start > selector.targetSpan.start || node.span.end <= selector.targetSpan.end) ||
        !valueValid(node.value) || node.value.kind !== "number") return undefined;
    return new TextEncoder().encode(JSON.stringify(value)).length <= MAX_BYTES
      ? { selector, status, ownerRoot, nodes: [{ path: [], span: node.span, value: node.value }] } : undefined;
  }
  let bytes = resultShellBytes(selector, ownerRoot);
  const seen = new Map<string, Value["kind"]>();
  // Geometry property evaluation can publish its actual scalar index subtree
  // in an ordinary numeric declaration. This only parses the response shape;
  // the Source reader still proves each returned edge against the authored AST.
  const ordinaryNumeric = selector.mode === "ordinary" && selector.ownerKind === undefined &&
    ownerRoot.kind === "number";
  const retained: ScalarInspectionNode[] = [];
  for (const node of nodes) {
    if (!keys(node, ["path", "span", "value"]) || !spanValid(node.span) ||
        node.span.start < selector.targetSpan.start || node.span.end > selector.targetSpan.end ||
        !valueValid(node.value) || !Array.isArray(node.path) || node.path.length >= MAX_NODES) return undefined;
    let pathBytes = 2;
    for (let index = 0; index < node.path.length; index++) {
      const role = node.path[index];
      if (!roleValid(role) || role.role === "index" &&
          (selector.ownerKind !== undefined || selector.mode !== "ordered" && !ordinaryNumeric)) return undefined;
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
    const parent = seen.get(codes.slice(0, -1).join("/"));
    if (seen.has(identity) || (!path.length
      ? retained.length > 0 || !sameSpan(node.span, selector.targetSpan)
      : retained.length === 0 || parent === undefined)) return undefined;
    if (ordinaryNumeric && path.at(-1)?.role === "index" &&
        (parent !== "number" || node.value.kind !== "number")) return undefined;
    seen.set(identity, node.value.kind);
    retained.push({ path, span: node.span, value: node.value });
  }
  if ((selector.ownerKind === "drawableNumericLiteral" || selector.ownerKind==="drawableProperty"&&selector.sourceKind!=="expression") &&
      (retained.length !== 1 || retained[0]!.path.length || !sameValue(ownerRoot, retained[0]!.value))) return undefined;
  const result = { selector, status, ownerRoot, nodes: retained } as const;
  return new TextEncoder().encode(JSON.stringify(result)).length <= MAX_BYTES ? result : undefined;
};
