import { styleOriginSelector, styleRuntimePropertyType } from "../model/drawingModifierInspection";
// Static typechecker for typed scalar expressions. Consumes a parsed
// ScalarExpressionAst plus already-resolved BindingResolution values &&
// produces a typed AST with per-node types, resolved choice literals, &&
// reference binding IDs.
//
// This module never re-resolves a binding name && never re-derives the
// cross-binding diagnostics (undefined/forward/self/duplicate/cycle):
// it only reacts to the BindingResolution it is handed, marking a node
// invalid (`type: null`) without adding a new diagnostic when that
// resolution isn't "resolved", || when it resolves to a typed binding whose
// declaredType is itself null (a malformed type annotation already diagnosed).
// Every other type-vs-type comparison goes through the shared value-type
// boundary; optional widening is allowed only where the expected type is
// optional, never the property choice-subset rule used by property binding.

import {
  matchesAuthoredIndexedGeometryProperty,
  projectAuthoredCollectionIndex,
  projectAuthoredLoopMember,
  projectAuthoredIndexedGeometryProperty,
  projectAuthoredGuardedScalarAccess,
  type ScalarCallArgumentNode,
  type ScalarBinaryExpressionNode,
  type ScalarExpressionAst
} from "./expressionAst";
import type { ScalarSpan } from "./expressionAst";
import type { BindingResolution } from "./bindingResolution";
import {
  formatBuiltinCallingStyleMismatch,
  getBuiltinFunctionDefinition,
  isScalarBuiltinParameterType,
  type BuiltinParameterType,
  type BuiltinScalarParameterType
} from "./builtinFunctions";
import { inheritedCallLocalArgument, type TypedScalarGroupExpressionNode } from "./typedExpressionAst";
import type {
  ScalarExpressionResolvedGeometryTarget,
  ScalarExpressionResolvedGeometryProperty,
  ScalarExpressionResolvedCollectionIndex,
  ScalarExpressionResolvedOptionalMember,
  ScalarExpressionResolvedReference,
  ScalarExpressionTypecheckContext,
  ScalarExpressionTypecheckDiagnostic,
  ScalarExpressionTypecheckResult,
  TypedBuiltinArgument,
  TypedScalarExpression
} from "./typedExpressionAst";
import { isChoiceOptionMember, isScalarExpressionTypeAssignable } from "./scalarAssignability";
import { dslCoalesceResultType, dslRequiredValueTypeOf, dslValueTypeName, isDslArrayValueType, isDslGeometryValueType, isDslOptionalValueType, isDslRecordValueType, scalarExpressionTypeOfDslValueType, scalarTypeOfDslValueType } from "../dsl/dslValueTypes";
import { isChoiceScalarType, type ChoiceScalarType, type ScalarExpressionType, type ScalarType } from "./types";
import { isModuleGeometryInterfaceAssignable } from "../dsl/moduleGeometryInterfaces";
import { optionalMatchBinderId } from "./optionalMatchBinder";

const NUMBER_TYPE: Extract<ScalarType, { kind: "number" }> = { kind: "number" };
const BOOLEAN_TYPE: Extract<ScalarType, { kind: "boolean" }> = { kind: "boolean" };

/** Project a resolved whole optional collection reference to the optional
 * length value used solely as an optional-match presence signal. */
export const optionalCollectionMatchPresenceProjection = (
  expression: TypedScalarExpression
): TypedScalarExpression => {
  const original = expression;
  while (expression.kind === "group") expression = expression.expression;
  if (expression.kind !== "reference") return original;
  if (expression.optionalGeometryMatch !== undefined) {
    if (expression.optionalGeometryMatchExplicitNone) return { kind:"noneLiteral",span:expression.span,type:{kind:"optional",valueType:BOOLEAN_TYPE} };
    return { kind: "optionalMember", span: expression.span, receiverSpan: expression.span,
      operatorSpan: { start: expression.span.end, end: expression.span.end },
      memberSpan: { start: expression.span.end, end: expression.span.end }, member: "presence",
      target: expression.optionalGeometryMatch ? {kind:"geometryPresence",target:expression.optionalGeometryMatch} : null,
      type: {kind:"optional",valueType:BOOLEAN_TYPE} };
  }
  if (!expression.optionalCollectionMatch) return original;
  const match = expression.optionalCollectionMatch;
  return {
    kind: "optionalMember",
    span: expression.span,
    receiverSpan: expression.span,
    operatorSpan: { start: expression.span.end, end: expression.span.end },
    memberSpan: { start: expression.span.end, end: expression.span.end },
    member: "length",
    target: {
      kind: "collectionLength",
      collectionValueId: match.collectionValueId,
      collectionLength: match.collectionLength,
      // The compiler has already resolved this optional-match dependency.
      // Collection nodes use document statement positions, while scalar
      // binding versions can use a reduced execution order.
      targetSourceOrder: -1
    },
    type: { kind: "optional", valueType: NUMBER_TYPE }
  };
};

interface TraversalState {
  readonly references: readonly (BindingResolution | ScalarExpressionResolvedReference)[];
  readonly geometryBuiltinArguments?: ReadonlyMap<number, ScalarExpressionResolvedGeometryTarget | null>;
  readonly geometryEndpointArguments?: ReadonlyMap<number, {
    readonly endpointKey: "start" | "end";
    readonly target: ScalarExpressionResolvedGeometryTarget | null;
  }>;
  readonly geometryPropertyReferences?: ReadonlyMap<number, ScalarExpressionResolvedGeometryProperty | null>;
  readonly loopMemberReferences?: ScalarExpressionTypecheckContext["loopMemberReferences"];
  readonly loopMemberRuntimeFor?: ScalarExpressionTypecheckContext["loopMemberRuntimeFor"];
  readonly optionalMemberReferences?: ReadonlyMap<number, ScalarExpressionResolvedOptionalMember | null>;
  cursor: number;
  readonly diagnostics: ScalarExpressionTypecheckDiagnostic[];
  readonly resolveChoiceLiteral?: ScalarExpressionTypecheckContext["resolveChoiceLiteral"];
  resolveLocalArgument?: ScalarExpressionTypecheckContext["resolveLocalArgument"];
  readonly resolveSourceName?: ScalarExpressionTypecheckContext["resolveSourceName"];
  readonly observeProjectedOperand?: ScalarExpressionTypecheckContext["observeProjectedOperand"];
  readonly localBindings: Map<string, { id: string; type: ScalarType } | { id: string; collectionValueType: import("../dsl/dslValueTypes").DslArrayValueType } | {invalid:true}>;
}

type ScalarCallArgumentStyle = "positional" | "named" | "mixed";

const scalarCallArgumentStyle = (args: readonly { kind: "positional" | "named" }[]): ScalarCallArgumentStyle => {
  const hasPositional = args.some((argument) => argument.kind === "positional");
  const hasNamed = args.some((argument) => argument.kind === "named");
  return hasPositional && hasNamed ? "mixed" : hasNamed ? "named" : "positional";
};

/** Exported for reuse by other diagnostic-message producers (e.g. the
 * property binding compiler) that need the same type description text -
 * kept as one implementation rather than a duplicated formatter. */
export const describeScalarType = (type: ScalarExpressionType): string => dslValueTypeName(type);

/**
 * Validate the closed-world cases of a choice match without depending on the
 * typed scalar tree. Geometry-valued expressions use the same parser envelope
 * but deliberately keep their branch values outside TypedScalarExpression;
 * this helper keeps the exhaustiveness contract shared by both owners.
 */
export const validateChoiceMatchExhaustiveness = ({
  scrutineeType,
  scrutineeSpan,
  matchSpan,
  arms,
  addDiagnostic: emit
}: {
  scrutineeType: ScalarType | null;
  scrutineeSpan: ScalarSpan;
  matchSpan: ScalarSpan;
  arms: readonly { label: string; labelSpan: ScalarSpan; choiceMarker?: true }[];
  addDiagnostic: (diagnostic: ScalarExpressionTypecheckDiagnostic) => void;
}): { scrutineeIsChoice: boolean; exhaustive: boolean } => {
  if (scrutineeType === null) return { scrutineeIsChoice: false, exhaustive: false };
  if (!isChoiceScalarType(scrutineeType)) {
    emit({
      code: "non-choice-match-scrutinee",
      span: scrutineeSpan,
      message: `match のscrutineeはchoice(...)型である必要があります(実際: ${describeScalarType(scrutineeType)})。`,
      presentation: {
        key: "diagnostic.non-choice-match-scrutinee",
        parameters: { actual: describeScalarType(scrutineeType) }
      },
      actualType: scrutineeType
    });
    return { scrutineeIsChoice: false, exhaustive: false };
  }

  const seen = new Set<string>();
  for (const arm of arms) {
    if (!arm.choiceMarker || !scrutineeType.options.includes(arm.label)) {
      emit({
        code: "impossible-match-case",
        span: arm.labelSpan,
        message: `match ケース「${arm.label}」はscrutineeのchoice(${scrutineeType.options.join(", ")})には存在しません。`,
        presentation: {
          key: "diagnostic.impossible-match-case",
          parameters: { option: arm.label, expected: describeScalarType(scrutineeType) }
        },
        expectedType: scrutineeType
      });
      continue;
    }
    if (seen.has(arm.label)) {
      emit({
        code: "duplicate-match-case",
        span: arm.labelSpan,
        message: `match ケース「${arm.label}」が重複しています。`,
        presentation: {
          key: "diagnostic.duplicate-match-case",
          parameters: { option: arm.label }
        }
      });
      continue;
    }
    seen.add(arm.label);
  }

  const missing = scrutineeType.options.filter((option) => !seen.has(option));
  if (missing.length > 0) {
    emit({
      code: "missing-match-case",
      span: matchSpan,
      message: `match に必要なchoiceケースがありません: ${missing.join(", ")}。`,
      presentation: {
        key: "diagnostic.missing-match-case",
        parameters: { options: missing.join(", ") }
      },
      expectedType: scrutineeType
    });
  }
  return { scrutineeIsChoice: true, exhaustive: missing.length === 0 };
};

export const validateOptionalMatchExhaustiveness = ({
  scrutineeType,
  scrutineeSpan,
  matchSpan,
  arms,
  addDiagnostic: emit
}: {
  scrutineeType: ScalarExpressionType | null;
  scrutineeSpan: ScalarSpan;
  matchSpan: ScalarSpan;
  arms: readonly { label: string; labelSpan: ScalarSpan; choiceMarker?: true; binder?: string; binderSpan?: ScalarSpan }[];
  addDiagnostic: (diagnostic: ScalarExpressionTypecheckDiagnostic) => void;
}): { scrutineeIsOptional: boolean; exhaustive: boolean; underlyingType: import("../dsl/dslValueTypes").DslRequiredValueType | null } => {
  const underlyingType = scrutineeType && isDslOptionalValueType(scrutineeType)
    ? dslRequiredValueTypeOf(scrutineeType)
    : null;
  if (!underlyingType) {
    if (scrutineeType !== null) {
      emit({
        code: "optional-match-non-optional-scrutinee",
        span: scrutineeSpan,
        message: `optional match のscrutineeは T? 型である必要があります(実際: ${describeScalarType(scrutineeType)})。`,
        presentation: { key: "diagnostic.optional-match-non-optional-scrutinee", parameters: { actual: describeScalarType(scrutineeType) } },
        ...(plainScalarType(scrutineeType) ? { actualType: plainScalarType(scrutineeType) } : {})
      });
    }
    return { scrutineeIsOptional: false, exhaustive: false, underlyingType: null };
  }
  let noneCount = 0;
  let someCount = 0;
  let valid = true;
  for (const arm of arms) {
    if (!arm.choiceMarker && arm.label === "none") {
      noneCount += 1;
      if (arm.binder !== undefined) {
        valid = false;
        emit({ code: "optional-match-unexpected-binder", span: arm.binderSpan ?? arm.labelSpan, message: "none arm には binder を指定できません。", presentation: { key: "diagnostic.optional-match-unexpected-binder" } });
      }
      if (noneCount > 1) {
        valid = false;
        emit({ code: "optional-match-duplicate-none", span: arm.labelSpan, message: "optional match の none arm が重複しています。", presentation: { key: "diagnostic.optional-match-duplicate-none" } });
      }
      continue;
    }
    if (!arm.choiceMarker && arm.label === "some") {
      someCount += 1;
      if (!arm.binder) {
        valid = false;
        emit({ code: "optional-match-missing-binder", span: arm.labelSpan, message: "some arm には binder 名が必要です。", presentation: { key: "diagnostic.optional-match-missing-binder" } });
      }
      if (someCount > 1) {
        valid = false;
        emit({ code: "optional-match-duplicate-some", span: arm.labelSpan, message: "optional match の some arm が重複しています。", presentation: { key: "diagnostic.optional-match-duplicate-some" } });
      }
      continue;
    }
    valid = false;
    emit({ code: "optional-match-impossible-case", span: arm.labelSpan, message: `optional match にケース「${arm.label}」は指定できません。none または some を指定してください。`, presentation: { key: "diagnostic.optional-match-impossible-case", parameters: { option: arm.label } } });
  }
  if (noneCount === 0) {
    valid = false;
    emit({ code: "optional-match-missing-none", span: matchSpan, message: "optional match に none arm がありません。", presentation: { key: "diagnostic.optional-match-missing-none" } });
  }
  if (someCount === 0) {
    valid = false;
    emit({ code: "optional-match-missing-some", span: matchSpan, message: "optional match に some arm がありません。", presentation: { key: "diagnostic.optional-match-missing-some" } });
  }
  return { scrutineeIsOptional: true, exhaustive: valid, underlyingType };
};

const addDiagnostic = (state: TraversalState, diagnostic: ScalarExpressionTypecheckDiagnostic): void => {
  state.diagnostics.push(diagnostic);
};

const nextReferenceResolution = (
  state: TraversalState,
  name: string,
  offset: number
): BindingResolution | ScalarExpressionResolvedReference => {
  if (state.cursor >= state.references.length) {
    throw new Error(`expressionTypecheck: no BindingResolution supplied for reference "@${name}" at offset ${offset}`);
  }
  const resolution = state.references[state.cursor];
  state.cursor += 1;
  return resolution;
};

/**
 * Shared operand-vs-required-kind check for unary && non-equality binary
 * operators. A null operand type (already invalid - unresolved reference ||
 * an already-mismatched subexpression) is silently treated as "not ok"
 * without adding a diagnostic - this is the cascade-suppression rule: one
 * root cause, not a diagnostic per ancestor.
 */
const checkOperandType = (state: TraversalState, operand: TypedScalarExpression, requiredType: ScalarType): boolean => {
  if (operand.type === null) return false;
  if (isScalarExpressionTypeAssignable(operand.type, requiredType)) return true;
  addDiagnostic(state, {
    code: "scalar-type-mismatch",
    span: operand.span,
    message: `型が一致しません(期待: ${describeScalarType(requiredType)}, 実際: ${describeScalarType(operand.type)})。`,
    presentation: {
      key: "diagnostic.scalar-type-mismatch",
      parameters: { expected: describeScalarType(requiredType), actual: describeScalarType(operand.type) }
    },
    expectedType: requiredType,
    ...(plainScalarType(operand.type) ? { actualType: plainScalarType(operand.type) } : {})
  });
  return false;
};

const checkExpressionOperandType = (
  state: TraversalState,
  operand: TypedScalarExpression,
  requiredType: ScalarExpressionType
): boolean => {
  if (operand.type === null) return false;
  if (isScalarExpressionTypeAssignable(operand.type, requiredType)) return true;
  addDiagnostic(state, {
    code: "scalar-type-mismatch",
    span: operand.span,
    message: `型が一致しません(期待: ${describeScalarType(requiredType)}, 実際: ${describeScalarType(operand.type)})。`,
    presentation: {
      key: "diagnostic.scalar-type-mismatch",
      parameters: { expected: describeScalarType(requiredType), actual: describeScalarType(operand.type) }
    },
    ...(plainScalarType(requiredType) ? { expectedType: plainScalarType(requiredType) } : {}),
    ...(plainScalarType(operand.type) ? { actualType: plainScalarType(operand.type) } : {})
  });
  return false;
};

/** Builtin-only matcher for constraints that are intentionally broader than a concrete ScalarType. */
const checkBuiltinOperandType = (
  state: TraversalState,
  operand: TypedScalarExpression,
  requiredType: BuiltinScalarParameterType
): boolean => {
  if (requiredType.kind === "namedReference") return false;
  if (requiredType.kind !== "anyChoice") return checkOperandType(state, operand, requiredType);
  if (operand.type === null) return false;
  if (operand.type.kind === "choice") return true;
  addDiagnostic(state, {
    code: "scalar-type-mismatch",
    span: operand.span,
    message: `型が一致しません(期待: choice(...), 実際: ${describeScalarType(operand.type)})。`,
    presentation: {
      key: "diagnostic.scalar-type-mismatch",
      parameters: { expected: "choice(...)" , actual: describeScalarType(operand.type) }
    },
    ...(plainScalarType(operand.type) ? { actualType: plainScalarType(operand.type) } : {})
  });
  return false;
};

type SimpleBinaryOperator = Exclude<ScalarBinaryExpressionNode["operator"], "+" | "==" | "!=" | "??">;

const SIMPLE_BINARY_RULES: Record<SimpleBinaryOperator, { requiredType: ScalarType; resultType: ScalarType }> = {
  "-": { requiredType: NUMBER_TYPE, resultType: NUMBER_TYPE },
  "*": { requiredType: NUMBER_TYPE, resultType: NUMBER_TYPE },
  "/": { requiredType: NUMBER_TYPE, resultType: NUMBER_TYPE },
  "%": { requiredType: NUMBER_TYPE, resultType: NUMBER_TYPE },
  "^": { requiredType: NUMBER_TYPE, resultType: NUMBER_TYPE },
  "<": { requiredType: NUMBER_TYPE, resultType: BOOLEAN_TYPE },
  "<=": { requiredType: NUMBER_TYPE, resultType: BOOLEAN_TYPE },
  ">": { requiredType: NUMBER_TYPE, resultType: BOOLEAN_TYPE },
  ">=": { requiredType: NUMBER_TYPE, resultType: BOOLEAN_TYPE },
  "&&": { requiredType: BOOLEAN_TYPE, resultType: BOOLEAN_TYPE },
  "||": { requiredType: BOOLEAN_TYPE, resultType: BOOLEAN_TYPE }
};

/** Non-null only when `type` is a concrete choice type - used as an
 * equality-operand hint for a bare choice literal on the opposite side. */
const choiceHint = (type: ScalarExpressionType | null): ChoiceScalarType | null =>
  type !== null && !isDslOptionalValueType(type) && isChoiceScalarType(type) ? type : null;

const plainScalarType = (type: ScalarExpressionType | null | undefined): ScalarType | undefined =>
  type && !isDslOptionalValueType(type) ? type : undefined;

const describeValueType = (type: import("../dsl/dslValueTypes").DslValueType): string => dslValueTypeName(type);

const optionalResultType = (memberType: ScalarExpressionType | null): ScalarExpressionType | null => {
  if (!memberType) return null;
  return isDslOptionalValueType(memberType)
    ? memberType
    : { kind: "optional", valueType: memberType };
};

const isNoneEqualityOperand = (operand: ScalarExpressionAst): boolean => {
  while (operand.kind === "group") operand = operand.expression;
  return operand.kind === "noneLiteral";
};

const optionalScalarHint = (type: ScalarExpressionType | null): ScalarExpressionType | null =>
  isDslOptionalValueType(type) && scalarTypeOfDslValueType(type.valueType) ? type : null;

/**
 * In equality, a bare choice literal or a parenthesized or bare none literal
 * can get its type from the other operand. These operands contain no
 * references, so checking them second never changes reference cursor order.
 * The typed operands always retain their original positions for evaluation.
 */
const checkEqualityBinary = (
  node: ScalarBinaryExpressionNode,
  state: TraversalState,
  checkNode: (node: ScalarExpressionAst, expectedType: ScalarExpressionType | null, state: TraversalState) => TypedScalarExpression
): TypedScalarExpression => {
  const leftIsBareChoice = node.left.kind === "unresolvedChoiceLiteral";
  const rightIsBareChoice = node.right.kind === "unresolvedChoiceLiteral";

  let left: TypedScalarExpression;
  let right: TypedScalarExpression;
  if (leftIsBareChoice && !rightIsBareChoice) {
    right = checkNode(node.right, null, state);
    left = checkNode(node.left, choiceHint(right.type), state);
  } else if (rightIsBareChoice && !leftIsBareChoice) {
    left = checkNode(node.left, null, state);
    right = checkNode(node.right, choiceHint(left.type), state);
  } else if (isNoneEqualityOperand(node.left) && !isNoneEqualityOperand(node.right)) {
    right = checkNode(node.right, null, state);
    left = checkNode(node.left, optionalScalarHint(right.type), state);
  } else if (isNoneEqualityOperand(node.right) && !isNoneEqualityOperand(node.left)) {
    left = checkNode(node.left, null, state);
    right = checkNode(node.right, optionalScalarHint(left.type), state);
  } else {
    left = checkNode(node.left, null, state);
    right = checkNode(node.right, null, state);
  }

  let type: ScalarType | null = null;
  if (left.type !== null && right.type !== null) {
    if (isScalarExpressionTypeAssignable(left.type, right.type)) {
      type = BOOLEAN_TYPE;
    } else {
      addDiagnostic(state, {
        code: "scalar-type-mismatch",
        span: node.span,
        message: `equality演算子の両辺の型が一致しません(${describeScalarType(left.type)} vs ${describeScalarType(right.type)})。`,
        presentation: {
          key: "diagnostic.scalar-type-mismatch",
          parameters: { expected: describeScalarType(left.type), actual: describeScalarType(right.type) }
        },
        ...(plainScalarType(left.type) ? { expectedType: plainScalarType(left.type) } : {}),
        ...(plainScalarType(right.type) ? { actualType: plainScalarType(right.type) } : {})
      });
    }
  }
  return { kind: "binary", span: node.span, operator: node.operator, left, right, type };
};

const checkNode = (
  node: ScalarExpressionAst,
  expectedType: ScalarExpressionType | null,
  state: TraversalState
): TypedScalarExpression => {
  switch (node.kind) {
    case "pointOffset":
      addDiagnostic(state, {
        code: "scalar-type-mismatch",
        span: node.span,
        message: "point オフセットは scalar 式では使用できません。"
      });
      return { kind: "noneLiteral", span: node.span, type: null };

    case "numberLiteral":
      return { kind: "numberLiteral", span: node.span, value: node.value, type: NUMBER_TYPE };

    case "stringLiteral":
      return { kind: "stringLiteral", span: node.span, value: node.value, type: { kind: "string" } };

    case "booleanLiteral":
      return { kind: "booleanLiteral", span: node.span, value: node.value, type: BOOLEAN_TYPE };

    case "noneLiteral": {
      const optionalType = expectedType && isDslOptionalValueType(expectedType) && scalarTypeOfDslValueType(expectedType.valueType)
        ? expectedType
        : null;
      if (optionalType) return { kind: "noneLiteral", span: node.span, type: optionalType };
      addDiagnostic(state, {
        code: "none-requires-optional-type",
        span: node.span,
        message: "none は基底型が確定した optional 型の文脈でのみ使用できます。",
        presentation: { key: "diagnostic.none-requires-optional-type" }
      });
      return { kind: "noneLiteral", span: node.span, type: null };
    }

    case "unresolvedChoiceLiteral": {
      const resolvedByFrontend = state.resolveChoiceLiteral?.(
        node.raw,
        expectedType && !isDslOptionalValueType(expectedType) ? expectedType : null,
        node.span
      );
      if (resolvedByFrontend !== undefined) {
        if (resolvedByFrontend !== null) {
          return { kind: "choiceLiteral", span: node.span, value: node.raw, type: resolvedByFrontend.kind === "choice" ? resolvedByFrontend : null };
        }
        return { kind: "choiceLiteral", span: node.span, value: node.raw, type: null };
      }
      const expectedChoice = choiceHint(expectedType);
      if (expectedChoice !== null && isChoiceScalarType(expectedChoice) && isChoiceOptionMember(expectedChoice, node.raw)) {
        return { kind: "choiceLiteral", span: node.span, value: node.raw, type: expectedChoice };
      }
      const choiceHintType: ChoiceScalarType | null = expectedChoice;
      addDiagnostic(state, {
        code: "invalid-choice-literal",
        span: node.span,
        message:
          choiceHintType !== null
            ? `choice literal "${node.raw}" はchoice(${choiceHintType.options.join(", ")})の要素ではありません。`
            : `choice literal "${node.raw}" を解決できるchoice型の文脈がありません。`,
        presentation: {
          key: "diagnostic.invalid-choice-literal",
          parameters: { value: node.raw, expected: choiceHintType ? describeScalarType(choiceHintType) : "choice" }
        },
        ...(choiceHintType !== null ? { expectedType: choiceHintType } : {})
      });
      return { kind: "choiceLiteral", span: node.span, value: node.raw, type: null };
    }

    case "reference": {
      if (node.localArgumentDotSpan) {
        const prior = state.resolveLocalArgument?.(node.name, node.span);
        if (prior?.type?.kind === "number") {
          // The transparent group records the use span without turning the
          // earlier subtree's external references into new source occurrences.
          return {
            kind: "group", span: node.span, expression: prior, type: prior.type, [inheritedCallLocalArgument]: true
          } satisfies TypedScalarGroupExpressionNode;
        }
        addDiagnostic(state, {
          code: "local-argument-unavailable",
          span: node.span,
          message: `同じ呼び出し内で先に記述された数値引数「${node.name}」を指定してください。`
        });
        return { kind: "noneLiteral", span: node.span, type: null };
      }
      const local = state.localBindings.get(node.name);
      if (local) {
        // The authored match arm owns even an ill-typed local binder.
        // Its scrutinee already carries the root diagnostic; never consume
        // an external resolution for this syntactically local reference.
        if("invalid" in local)return {kind:"reference",span:node.span,nameSpan:node.nameSpan,name:node.name,bindingId:null,type:null};
        if ("collectionValueType" in local) {
          addDiagnostic(state, {
            code: "scalar-type-mismatch",
            span: node.span,
            message: `collection value ${dslValueTypeName(local.collectionValueType)} はscalar expressionとして使用できません。`,
            presentation: { key: "diagnostic.scalar-type-mismatch", parameters: { expected: "scalar", actual: dslValueTypeName(local.collectionValueType) } }
          });
          return { kind: "reference", span: node.span, nameSpan: node.nameSpan, name: node.name, bindingId: null, type: null };
        }
        return { kind: "reference", span: node.span, nameSpan: node.nameSpan, name: node.name, bindingId: local.id, type: local.type };
      }
      const resolution = nextReferenceResolution(state, node.name, node.span.start);
      if (resolution.kind === "resolvedGeometry") {
        return { kind: "reference", span: node.span, nameSpan: node.nameSpan, name: node.name, bindingId: null, type: null };
      }
      if (resolution.kind === "resolvedType") {
        return { kind: "reference", span: node.span, nameSpan: node.nameSpan, name: node.name, bindingId: resolution.bindingId, type: resolution.type };
      }
      if (resolution.kind === "resolvedOptionalGeometryMatch") {
        return {kind:"reference",span:node.span,nameSpan:node.nameSpan,name:node.name,bindingId:null,
          type:resolution.type,optionalGeometryMatch:resolution.target,...(resolution.explicitNone?{optionalGeometryMatchExplicitNone:true as const}:{})};
      }
      if (resolution.kind === "resolvedOptionalCollectionMatch") {
        return {
          kind: "reference",
          span: node.span,
          nameSpan: node.nameSpan,
          name: node.name,
          bindingId: null,
          type: resolution.type,
          optionalCollectionMatch: {
            collectionValueId: resolution.collectionValueId,
            collectionLength: resolution.collectionLength,
            targetSourceOrder: resolution.targetSourceOrder,
            valueType: resolution.valueType
          }
        };
      }
      if (resolution.kind !== "resolved") {
        return { kind: "reference", span: node.span, nameSpan: node.nameSpan, name: node.name, bindingId: null, type: null };
      }
      const binding = resolution.binding;
      const declaredType = scalarExpressionTypeOfDslValueType(binding.declaredType);
      const type = binding.kind === "typed" ? declaredType : (declaredType ?? NUMBER_TYPE);
      return { kind: "reference", span: node.span, nameSpan: node.nameSpan, name: node.name, bindingId: binding.id, type };
    }

    case "referenceAccess": {
      const loopMember = state.loopMemberReferences?.get(node.span.start);
      const loopAccess = loopMember ? projectAuthoredLoopMember(node) : null;
      if (loopMember && loopAccess) {
        const index = loopAccess.ordinal ? checkNode(loopAccess.ordinal, NUMBER_TYPE, state) : null;
        const indexOk = index === null || checkOperandType(state, index, NUMBER_TYPE);
        const type = indexOk ? scalarExpressionTypeOfDslValueType(loopMember.projectedType) : null;
        if (!type) addDiagnostic(state,{code:"scalar-type-mismatch",span:node.span,message:"このループ変数の値はスカラー式では利用できません。"});
        const runtime=state.loopMemberRuntimeFor?.(loopMember);
        return {kind:"loopMember",span:node.span,source:loopMember,index,type,...(runtime?{runtime}:{})};
      }
      const resolved = state.geometryPropertyReferences?.get(node.span.start);
      const leading = node.postfix[0];
      const collectionIndex = projectAuthoredCollectionIndex(node);
      if (collectionIndex) return checkNode(collectionIndex, expectedType, state);
      const guarded = projectAuthoredGuardedScalarAccess(node);
      if (guarded) {
        const optional = state.optionalMemberReferences?.get(node.span.start);
        const receiver = optional?.receiverType;
        const value = isDslOptionalValueType(receiver) ? dslRequiredValueTypeOf(receiver) : null;
        const target = optional?.target;
        const admitted = guarded.role === "geometry"
          ? isDslGeometryValueType(value) && target?.kind === "geometryProperty" &&
            (!guarded.endpoint || ("pointKey" in target.reference &&
              target.reference.pointKey === guarded.endpoint.name && target.reference.property === guarded.endpoint.axis) ||
              ("elementId" in target.reference && target.reference.property === `${guarded.endpoint.name}Point.${guarded.endpoint.axis}`)) &&
            (!guarded.recordGeometry || ("property" in target.reference && target.reference.property === guarded.recordGeometry.property))
          : (isDslRecordValueType(value) && (target?.kind === "recordField" || optional?.iterationFieldBindingId !== undefined)) ||
            (isDslArrayValueType(value) && target?.kind === "collectionLength" && guarded.access.member === "length");
        if (admitted || optional?.pendingRuntimeTarget === true ||
            (guarded.role === "geometry" && isDslGeometryValueType(value) && optional?.provenAbsent === true)) {
          return checkNode(guarded.access, expectedType, state);
        }
      }
      const indexed = projectAuthoredIndexedGeometryProperty(node);
      if (indexed) {
        if ((resolved?.kind === "geometryCollectionIndex" || resolved?.kind === "forGroupOccurrence") &&
            matchesAuthoredIndexedGeometryProperty(indexed, resolved)) {
          return checkNode(indexed, expectedType, state);
        }
        if (indexed.occurrenceIndex) checkNode(indexed.occurrenceIndex, NUMBER_TYPE, state);
      }
      const member = leading?.kind === "member" && !leading.optional ? leading : undefined;
      if (resolved?.kind === "collection" && node.receiver.kind === "reference" &&
          !node.receiver.localArgumentDotSpan && member?.name === "length" && node.postfix.length === 1) {
        return checkNode({
          kind: "geometryProperty", span: node.span, elementName: node.receiver.name,
          elementNameSpan: node.receiver.nameSpan, property: "length", propertySpan: member.nameRange
        }, expectedType, state);
      }
      const first = node.postfix[member ? 1 : 0];
      if (resolved && ("elementId" in resolved || resolved.kind === "geometryValue" || resolved.kind === "pendingAuthoredModuleProperty" ||
          resolved.kind === "geometryCarry" || (!member && (resolved.kind === "geometryValueForBinder" ||
          resolved.kind === "forGroupOccurrence" && resolved.index === null))) &&
          node.receiver.kind === "reference" && first?.kind === "geometry" && !first.optional) {
        return checkNode({
          kind: "geometryProperty", span: node.span,
          elementName: member ? `${node.receiver.name}.${member.name}` : node.receiver.name,
          elementNameSpan: member ? { start: node.receiver.nameSpan.start, end: member.nameRange.end } : node.receiver.nameSpan,
          property: resolved.property, propertySpan: { start: first.nameRange.start, end: node.span.end }
        }, expectedType, state);
      }
      addDiagnostic(state, { code: "scalar-type-mismatch", span: node.span, message: "参照のアクセス形式を解決できません。" });
      return { kind: "noneLiteral", span: node.span, type: null };
    }

    case "collectionIndex": {
      const local=state.localBindings.get(node.name);
      if(local&&!("collectionValueType" in local)){
        // An authored local shadows every outer value, even when it has
        // the wrong type. No ordinary binding receipt belongs to this base.
        checkNode(node.index,NUMBER_TYPE,state);
        addDiagnostic(state,{code:"scalar-type-mismatch",span:node.nameSpan,message:"配列ではない局所束縛に添字を指定できません。"});
        return {kind:"noneLiteral",span:node.span,type:null};
      }
      const resolution = nextReferenceResolution(state, node.name, node.span.start);
      const index = checkNode(node.index, NUMBER_TYPE, state);
      const indexOk = checkOperandType(state, index, NUMBER_TYPE);
      const collection = resolution.kind === "resolvedCollectionIndex"
        ? resolution as ScalarExpressionResolvedCollectionIndex
        : null;
      return {
        kind: "collectionIndex",
        span: node.span,
        nameSpan: node.nameSpan,
        name: node.name,
        collectionValueId: collection?.collectionValueId ?? null,
        collectionLength: collection?.collectionLength ?? null,
        targetSourceOrder: collection?.targetSourceOrder ?? null,
        index,
        type: collection && indexOk ? collection.type : null
      };
    }

    case "recordFieldCollectionIndex": {
      const receiver = node.receiver;
      const occurrenceIndex = receiver.occurrenceIndex
        ? checkNode(receiver.occurrenceIndex, NUMBER_TYPE, state)
        : null;
      const occurrenceIndexOk = occurrenceIndex === null || checkOperandType(state, occurrenceIndex, NUMBER_TYPE);
      if (occurrenceIndex && occurrenceIndexOk) state.observeProjectedOperand?.(node.span, occurrenceIndex);
      const name = `${receiver.elementName}.${receiver.property}`;
      const resolution = nextReferenceResolution(state, name, node.span.start);
      const index = checkNode(node.index, NUMBER_TYPE, state);
      const indexOk = checkOperandType(state, index, NUMBER_TYPE);
      const collection = resolution.kind === "resolvedCollectionIndex"
        ? resolution as ScalarExpressionResolvedCollectionIndex
        : null;
      return {
        kind: "collectionIndex",
        span: node.span,
        nameSpan: { start: receiver.elementNameSpan.start, end: receiver.propertySpan.end },
        name,
        collectionValueId: collection?.collectionValueId ?? null,
        collectionLength: collection?.collectionLength ?? null,
        targetSourceOrder: collection?.targetSourceOrder ?? null,
        index,
        type: collection && occurrenceIndexOk && indexOk ? collection.type : null
      };
    }

    case "geometryProperty": {
      const resolved = state.geometryPropertyReferences?.get(node.span.start) ?? null;
      const occurrenceIndex = node.occurrenceIndex
        ? checkNode(node.occurrenceIndex, NUMBER_TYPE, state)
        : null;
      const occurrenceIndexOk = occurrenceIndex === null || checkOperandType(state, occurrenceIndex, NUMBER_TYPE);
      const local=state.localBindings.get(node.elementName);
      if(local&&"type" in local){
        addDiagnostic(state,{code:"scalar-type-mismatch",span:node.elementNameSpan,message:"数値・文字列・真偽値の局所束縛には図形属性を指定できません。"});
        return {kind:"noneLiteral",span:node.span,type:null};
      }
      return {
        kind: "geometryProperty",
        span: node.span,
        elementNameSpan: node.elementNameSpan,
        propertySpan: node.propertySpan,
        elementName: node.elementName,
        elementId: resolved && "elementId" in resolved ? resolved.elementId : null,
        ...(resolved?.kind === "collection" ? {
          collectionValueId: resolved.collectionValueId,
          collectionLength: resolved.collectionLength
        } : {}),
        ...(resolved && resolved.kind === "geometryValue" ? { geometryValueOccurrence: resolved.occurrence } : {}),
        ...(resolved && resolved.kind === "geometryValue" && resolved.pointKey ? { geometryValuePointKey: resolved.pointKey } : {}),
        ...(resolved?.kind === "geometryCarry" ? {
          geometryCarryBindingId: resolved.bindingId,
          ...(resolved.pointKey ? { geometryCarryPointKey: resolved.pointKey } : {})
        } : {}),
        ...(resolved?.kind === "geometryValueForBinder" ? { geometryValueBinderId: resolved.binderId,
          ...(resolved.pointKey ? { geometryValuePointKey: resolved.pointKey } : {}) } : {}),
        ...(resolved?.kind === "forGroupOccurrence" ? {
          forGroupOccurrenceTemplateElementId: resolved.templateElementId,
          forGroupOccurrenceIndex: occurrenceIndex,
          ...(resolved.inputBindingId ? { forGroupInputBindingId: resolved.inputBindingId } : {}),
          ...(resolved.pointKey ? { forGroupOccurrencePointKey: resolved.pointKey } : {})
        } : {}),
        ...(resolved?.kind === "geometryCollectionIndex" ? {
          geometryCollectionPropertyArgument: {
            kind: "geometryReference" as const,
            expectedGeometryType: resolved.target.geometryType,
            target: { ...resolved.target, index: occurrenceIndex ?? resolved.target.index }
          },
          targetSourceOrder: resolved.targetSourceOrder,
          geometryCollectionDeclaredMemberType: resolved.declaredMemberGeometryType,
          ...(resolved.pointKey ? { geometryCollectionPointKey: resolved.pointKey } : {}),
          ...(resolved.target.stagePath ? { stagePath: resolved.target.stagePath } : {})
        } : {}),
        ...(resolved && resolved.kind !== "collection" && resolved.kind !== "geometryCollectionIndex" && resolved.stagePath ? { stagePath: resolved.stagePath } : {}),
        property: resolved?.kind === "collection" ? "length" : resolved?.property ?? node.property,
        targetSourceOrder: resolved?.targetSourceOrder ?? null,
        type: occurrenceIndexOk ? resolved?.type ?? null : null
      };
    }

    case "optionalMember": {
      const resolved = state.optionalMemberReferences?.get(node.span.start) ?? null;
      const receiverType = resolved?.receiverType ?? null;
      const receiverIsOptional = receiverType !== null && isDslOptionalValueType(receiverType);
      if (receiverType !== null && !receiverIsOptional) {
        addDiagnostic(state, {
          code: "optional-member-non-optional-receiver",
          span: node.receiver.span,
          message: `optional member access の receiver は T? 型である必要があります(実際: ${describeValueType(receiverType)})。`,
          presentation: { key: "diagnostic.optional-member-non-optional-receiver", parameters: { actual: describeValueType(receiverType) } }
        });
      }
      const type = receiverIsOptional ? optionalResultType(resolved?.memberType ?? null) : null;
      if (resolved?.iterationFieldBindingId && type && isDslOptionalValueType(type)) {
        return {
          kind: "reference", span: node.span, nameSpan: node.memberSpan, name: node.member,
          bindingId: resolved.iterationFieldBindingId, type
        };
      }
      if (resolved?.provenAbsent && type && isDslOptionalValueType(type)) {
        return { kind: "noneLiteral", span: node.span, type };
      }
      return {
        kind: "optionalMember",
        span: node.span,
        receiverSpan: node.receiver.span,
        operatorSpan: node.operatorSpan,
        memberSpan: node.memberSpan,
        member: node.member,
        target: receiverIsOptional ? resolved?.target ?? null : null,
        type
      };
    }

    case "unary": {
      const requiredType = node.operator === "!" ? BOOLEAN_TYPE : NUMBER_TYPE;
      const operand = checkNode(node.operand, null, state);
      const ok = checkOperandType(state, operand, requiredType);
      return { kind: "unary", span: node.span, operator: node.operator, operand, type: ok ? requiredType : null };
    }

    case "binary": {
      if (node.operator === "==" || node.operator === "!=") return checkEqualityBinary(node, state, checkNode);
      if (node.operator === "??") {
        const left = checkNode(node.left, null, state);
        const underlying = isDslOptionalValueType(left.type)
          ? scalarTypeOfDslValueType(dslRequiredValueTypeOf(left.type))
          : null;
        if (!underlying) {
          if (left.type !== null) {
            addDiagnostic(state, {
              code: "coalesce-left-not-optional",
              span: left.span,
              message: `?? の左辺は基底型が確定した optional 型である必要があります(実際: ${describeScalarType(left.type)})。`,
              presentation: { key: "diagnostic.coalesce-left-not-optional", parameters: { actual: describeScalarType(left.type) } },
              ...(plainScalarType(left.type) ? { actualType: plainScalarType(left.type) } : {})
            });
          }
          const right = checkNode(node.right, null, state);
          return { kind: "binary", span: node.span, operator: node.operator, left, right, type: null };
        }
        const right = checkNode(node.right, underlying, state);
        const resultType = right.type?.kind === "optional" &&
          dslCoalesceResultType(left.type, right.type.valueType) !== null ? right.type
          : dslCoalesceResultType(left.type, right.type) !== null ? underlying : null;
        if (right.type !== null && !resultType) {
          addDiagnostic(state, {
            code: "coalesce-rhs-type-mismatch",
            span: right.span,
            message: `?? の右辺の型が一致しません(期待: ${describeScalarType(underlying)}, 実際: ${describeScalarType(right.type)})。`,
            presentation: {
              key: "diagnostic.coalesce-rhs-type-mismatch",
              parameters: { expected: describeScalarType(underlying), actual: describeScalarType(right.type) }
            },
            expectedType: underlying,
            ...(plainScalarType(right.type) ? { actualType: plainScalarType(right.type) } : {})
          });
        }
        return { kind: "binary", span: node.span, operator: node.operator, left, right, type: resultType };
      }
      const left = checkNode(node.left, null, state);
      const right = checkNode(node.right, null, state);
      const additionType = left.type?.kind === "string" ? left.type
        : left.type?.kind === "number" ? NUMBER_TYPE
        : right.type?.kind === "string" ? right.type
        : NUMBER_TYPE;
      const rule = node.operator === "+"
        ? { requiredType: additionType, resultType: additionType }
        : SIMPLE_BINARY_RULES[node.operator as SimpleBinaryOperator];
      const leftOk = checkOperandType(state, left, rule.requiredType);
      const rightOk = checkOperandType(state, right, rule.requiredType);
      return { kind: "binary", span: node.span, operator: node.operator, left, right, type: leftOk && rightOk ? rule.resultType : null };
    }

    case "group": {
      const expression = checkNode(node.expression, expectedType, state);
      return { kind: "group", span: node.span, expression, type: expression.type };
    }

    case "valueIf": {
      const condition = checkNode(node.condition, BOOLEAN_TYPE, state);
      const conditionOk = checkOperandType(state, condition, BOOLEAN_TYPE);
      const thenBranch = checkNode(node.thenBranch, expectedType, state);
      const elseBranch = node.elseBranch === null
        ? (expectedType && isDslOptionalValueType(expectedType)
          ? checkNode({ kind: "noneLiteral", span: { start: node.span.end, end: node.span.end } }, expectedType, state)
          : { kind: "noneLiteral" as const, span: { start: node.span.end, end: node.span.end }, type: null })
        : checkNode(node.elseBranch, expectedType, state);
      let type: ScalarExpressionType | null = null;
      const implicitElse = node.elseBranch === null;
      if (expectedType !== null) {
        const thenOk = checkExpressionOperandType(state, thenBranch, expectedType);
        const elseOk = checkExpressionOperandType(state, elseBranch, expectedType);
        if (implicitElse && !isDslOptionalValueType(expectedType)) {
          addDiagnostic(state, {
            code: "scalar-type-mismatch",
            span: node.span,
            message: "else を省略できる value-if の結果型は optional である必要があります。",
            presentation: { key: "diagnostic.value-if-missing-else" },
            ...(plainScalarType(expectedType) ? { expectedType: plainScalarType(expectedType) } : {})
          });
        }
        if (conditionOk && thenOk && elseOk && (!implicitElse || isDslOptionalValueType(expectedType))) type = expectedType;
      } else if (thenBranch.type !== null && elseBranch.type !== null) {
        if (isScalarExpressionTypeAssignable(thenBranch.type, elseBranch.type)) type = thenBranch.type;
        else {
          addDiagnostic(state, {
            code: "scalar-type-mismatch",
            span: node.span,
            message: `value-ifの両ブランチの型が一致しません(${describeScalarType(thenBranch.type)} vs ${describeScalarType(elseBranch.type)})。`,
            presentation: {
              key: "diagnostic.scalar-type-mismatch",
              parameters: { expected: describeScalarType(thenBranch.type), actual: describeScalarType(elseBranch.type) }
            },
            ...(plainScalarType(thenBranch.type) ? { expectedType: plainScalarType(thenBranch.type) } : {}),
            ...(plainScalarType(elseBranch.type) ? { actualType: plainScalarType(elseBranch.type) } : {})
          });
        }
      }
      return { kind: "valueIf", span: node.span, condition, thenBranch, elseBranch, type };
    }

    case "valueMatch": {
      const checkedScrutinee = checkNode(node.scrutinee, null, state);
      const optional = checkedScrutinee.type && isDslOptionalValueType(checkedScrutinee.type)
        ? validateOptionalMatchExhaustiveness({
            scrutineeType: checkedScrutinee.type,
            scrutineeSpan: node.scrutinee.span,
            matchSpan: node.span,
            arms: node.arms,
            addDiagnostic: (diagnostic) => addDiagnostic(state, diagnostic)
          })
        : { scrutineeIsOptional: false, exhaustive: false, underlyingType: null };
      const choice = optional.scrutineeIsOptional ? { scrutineeIsChoice: false, exhaustive: false } : validateChoiceMatchExhaustiveness({
        scrutineeType: plainScalarType(checkedScrutinee.type) ?? null,
        scrutineeSpan: node.scrutinee.span,
        matchSpan: node.span,
        arms: node.arms,
        addDiagnostic: (diagnostic) => addDiagnostic(state, diagnostic)
      });

      let referenceScrutinee = checkedScrutinee;
      while (referenceScrutinee.kind === "group") referenceScrutinee = referenceScrutinee.expression;
      const collectionMatch = referenceScrutinee.kind === "reference" ? referenceScrutinee.optionalCollectionMatch : undefined;
      const geometryMatch = referenceScrutinee.kind === "reference" && referenceScrutinee.optionalGeometryMatch !== undefined;
      const scrutinee = optionalCollectionMatchPresenceProjection(checkedScrutinee);

      const armResults = node.arms.map((arm) => {
        const someValueType = optional.scrutineeIsOptional && arm.label === "some" && arm.binder
          ? scalarTypeOfDslValueType(optional.underlyingType)
          : null;
        const isCollectionBinder = Boolean(collectionMatch && optional.scrutineeIsOptional && arm.label === "some" && arm.binder);
        const binderId = optional.scrutineeIsOptional && arm.label === "some" && arm.binder && (someValueType || isCollectionBinder || geometryMatch)
          ? optionalMatchBinderId(node.span.start, arm.labelSpan.start, arm.binderSpan?.start ?? arm.labelSpan.end)
          : undefined;
        const binderEntry = binderId && someValueType
          ? { id: binderId, type: someValueType }
          : binderId && isCollectionBinder && collectionMatch
            ? { id: binderId, collectionValueType: collectionMatch.valueType }
            : undefined;
        const binderName = arm.binder;
        const previous = binderName ? state.localBindings.get(binderName) : undefined;
        if (binderName) state.localBindings.set(binderName, binderEntry??{invalid:true});
        try {
          const expression = checkNode(arm.expression, expectedType, state);
          return { arm, expression, ...(binderId ? { binderId } : {}), ...(someValueType ? { binderType: someValueType } : {}) };
        } finally {
          if (binderName) {
            if (previous === undefined) state.localBindings.delete(binderName);
            else state.localBindings.set(binderName, previous);
          }
        }
      });
      let armResultsValid = armResults.every(({ expression }) => expression.type !== null);
      let type: ScalarExpressionType | null = null;
      if (expectedType !== null) {
        for (const { expression } of armResults) {
          if (!checkExpressionOperandType(state, expression, expectedType)) armResultsValid = false;
        }
        if (armResultsValid) type = expectedType;
      } else {
        const firstTyped = armResults.find(({ expression }) => expression.type !== null)?.expression.type ?? null;
        if (firstTyped !== null) {
          type = firstTyped;
          for (const { arm, expression } of armResults) {
            if (expression.type === null) {
              armResultsValid = false;
              continue;
            }
            if (!isScalarExpressionTypeAssignable(expression.type, firstTyped)) {
              armResultsValid = false;
              addDiagnostic(state, {
                code: "scalar-type-mismatch",
                span: arm.expression.span,
                message: `match ケースの型が一致しません(期待: ${describeScalarType(firstTyped)}, 実際: ${describeScalarType(expression.type)})。`,
                presentation: {
                  key: "diagnostic.scalar-type-mismatch",
                  parameters: { expected: describeScalarType(firstTyped), actual: describeScalarType(expression.type) }
                },
                ...(plainScalarType(firstTyped) ? { expectedType: plainScalarType(firstTyped) } : {}),
                ...(plainScalarType(expression.type) ? { actualType: plainScalarType(expression.type) } : {})
              });
            }
          }
        } else {
          armResultsValid = false;
        }
      }
      if (!(optional.scrutineeIsOptional ? optional.exhaustive : choice.scrutineeIsChoice && choice.exhaustive) || !armResultsValid || checkedScrutinee.type === null) type = null;
      return {
        kind: "valueMatch",
        span: node.span,
        scrutinee,
        arms: armResults.map(({ arm, expression, binderId, binderType }) => ({
          label: arm.label,
          labelSpan: arm.labelSpan,
          ...(arm.binder ? { binder: arm.binder, binderSpan: arm.binderSpan } : {}),
          ...(binderId ? { binderId } : {}),
          ...(binderType ? { binderType } : {}),
          expression
        })),
        type
      };
    }

    case "call": {
      if (node.name === "nameOf") {
        const args = node.args.map(arg => ({ kind: "scalar" as const, expression: checkNode(arg.expression, null, state) }));
        addDiagnostic(state, { code: "source-name-unresolved", span: node.nameSpan,
          message: "nameOf には、アクセスできる名前付きの宣言を指定してください。" });
        return { kind: "call", span: node.span, nameSpan: node.nameSpan, name: node.name, target: null, args, type: null };
      }
      if (node.name === "sourceName") {
        const args = node.args.map(arg => ({ kind: "scalar" as const, expression: checkNode(arg.expression, null, state) }));
        const operand = args.length === 1 && node.args[0]?.kind === "positional" ? args[0]?.expression : undefined;
        if (operand?.kind === "geometryProperty" && operand.type) {
          const property = styleOriginSelector(operand.property);
          const type = property && styleRuntimePropertyType(property);
          if (property && type) return { ...operand, span: node.span, property, type };
        }
        const provenance = operand && operand.type ? state.resolveSourceName?.(operand) : undefined;
        if (operand?.type && provenance !== undefined) {
          const span = node.span;
          const type = { kind: "optional", valueType: { kind: "string" } } as const;
          // Preserve the ordinary demand and its runtime failure. Match a
          // required scalar after lifting it into the existing optional lane.
          const optional = isDslOptionalValueType(operand.type) ? operand.type : { kind: "optional" as const, valueType: operand.type };
          const scrutinee: TypedScalarExpression = isDslOptionalValueType(operand.type) ? operand : {
            kind: "valueIf", span,
            condition: { kind: "booleanLiteral", span, value: true, type: BOOLEAN_TYPE },
            thenBranch: operand,
            elseBranch: { kind: "noneLiteral", span, type: optional },
            type: optional
          };
          const none = { kind: "noneLiteral", span, type } as const;
          return {
            kind: "valueMatch", span, type, scrutinee,
            arms: [
              { label: "none", labelSpan: node.nameSpan, expression: none },
              { label: "some", labelSpan: node.nameSpan, expression: provenance === null ? none
                : { kind: "stringLiteral", span, type: { kind: "string" }, value: provenance } }
            ]
          };
        }
        addDiagnostic(state, {
          code: "source-name-unresolved", span: node.nameSpan,
          message: "sourceName には、由来を確認できる名前付きの値を指定してください。"
        });
        return { kind: "call", span: node.span, nameSpan: node.nameSpan, name: node.name, target: null, args, type: null };
      }
      const definition = getBuiltinFunctionDefinition(node.name);
      if (definition === null) {
        const args: TypedBuiltinArgument[] = node.args.map((arg) => ({ kind: "scalar", expression: checkNode(arg.expression, null, state) }));
        addDiagnostic(state, {
          code: "unknown-function",
          span: node.nameSpan,
          message: `未知の組み込み関数「${node.name}」です。`,
          presentation: { key: "diagnostic.unknown-function", parameters: { name: node.name } }
        });
        return { kind: "call", span: node.span, nameSpan: node.nameSpan, name: node.name, target: null, args, type: null };
      }

      const sourceStyle = scalarCallArgumentStyle(node.args);
      const hasNamedSignature = definition.signatures.some((candidate) => candidate.callingStyle === "named");
      const effectiveStyle = node.args.length === 0 && hasNamedSignature ? "named" : sourceStyle;
      const positionalRecoverySignature = definition.signatures.find((candidate) => candidate.callingStyle === "positional");
      const recoverInvalidCallArguments = (): TypedBuiltinArgument[] => node.args.map((arg, argumentIndex) => {
        const parameterType = positionalRecoverySignature?.parameters[argumentIndex]?.type;
        const sourceArgument = arg.expression;
        if (parameterType && typeof parameterType !== "string" && parameterType.kind === "geometryEndpoint") {
          const endpoint = state.geometryEndpointArguments?.get(sourceArgument.span.start);
          if (sourceArgument.kind === "geometryProperty" && sourceArgument.occurrenceIndex) {
            checkNode(sourceArgument.occurrenceIndex, NUMBER_TYPE, state);
          } else if (!endpoint?.target) {
            checkNode(sourceArgument, null, state);
          }
          return {
            kind: "geometryEndpoint",
            endpointKey: endpoint?.endpointKey ?? "start",
            target: endpoint?.target ?? null
          };
        }
        if (
          arg.kind === "positional" &&
          (parameterType === "point" || parameterType === "line")
        ) {
          if (sourceArgument.kind === "reference" || sourceArgument.kind === "collectionIndex" || sourceArgument.kind === "geometryProperty") {
            const localGeometry = sourceArgument.kind !== "geometryProperty" && state.localBindings.has(sourceArgument.name);
            const resolution = sourceArgument.kind === "geometryProperty" || localGeometry
              ? null
              : nextReferenceResolution(state, sourceArgument.name, sourceArgument.span.start);
            let target = sourceArgument.kind === "geometryProperty" || localGeometry
              ? state.geometryBuiltinArguments?.get(sourceArgument.span.start) ?? null
              : resolution?.kind === "resolvedGeometry" ? resolution.target : null;
            if (sourceArgument.kind === "collectionIndex") {
              const index = checkNode(sourceArgument.index, NUMBER_TYPE, state);
              checkOperandType(state, index, NUMBER_TYPE);
              if (target?.kind === "forGroupOccurrence" || target?.kind === "geometryCollectionIndex") target = { ...target, index };
            } else if (sourceArgument.kind === "geometryProperty" && sourceArgument.occurrenceIndex) {
              const index = checkNode(sourceArgument.occurrenceIndex, NUMBER_TYPE, state);
              checkOperandType(state, index, NUMBER_TYPE);
              if (target?.kind === "forGroupOccurrence" || target?.kind === "geometryCollectionIndex") target = { ...target, index };
            }
            return {
              kind: "geometryReference",
              expectedGeometryType: parameterType,
              target
            };
          }
          checkNode(sourceArgument, null, state);
          return { kind: "geometryReference", expectedGeometryType: parameterType, target: null };
        }
        return { kind: "scalar", expression: checkNode(sourceArgument, null, state) };
      });
      const styleMatches = effectiveStyle !== "mixed" && definition.signatures.some((candidate) => candidate.callingStyle === effectiveStyle);
      if (!styleMatches) {
        const args = recoverInvalidCallArguments();
        addDiagnostic(state, {
          code: "function-call-style-mismatch",
          span: node.nameSpan,
          message: formatBuiltinCallingStyleMismatch(definition)
        });
        return {
          kind: "call",
          span: node.span,
          nameSpan: node.nameSpan,
          name: node.name,
          target: { kind: "builtin", name: definition.name },
          args,
          type: null
        };
      }

      const signature = effectiveStyle === "named"
        ? definition.signatures.find((candidate) => candidate.callingStyle === "named")
        : definition.signatures.find((candidate) => candidate.callingStyle === "positional" && candidate.parameters.length === node.args.length);
      if (signature === undefined) {
        const acceptedArities = definition.signatures
          .filter((candidate) => candidate.callingStyle === "positional")
          .map((candidate) => candidate.parameters.length);
        const arityText = acceptedArities.length === 1 ? `${acceptedArities[0]}` : acceptedArities.join("または");
        const args = recoverInvalidCallArguments();
        addDiagnostic(state, {
          code: "function-arity-mismatch",
          span: node.nameSpan,
          message: `組み込み関数「${node.name}」の引数の数が一致しません(期待: ${arityText}, 実際: ${args.length})。`,
          presentation: { key: "diagnostic.function-arity-mismatch", parameters: { name: node.name, expected: arityText, actual: args.length } }
        });
        return {
          kind: "call",
          span: node.span,
          nameSpan: node.nameSpan,
          name: node.name,
          target: { kind: "builtin", name: definition.name },
          args,
          type: null
        };
      }

      let argumentsAreValid = true;
      const checkLoopGeometry=(argument:ScalarExpressionAst,expected:"point"|"line"|"path",endpoint=false):ScalarExpressionResolvedGeometryTarget|null=>{
        if(argument.kind!=="referenceAccess")return null;
        const source=state.loopMemberReferences?.get(argument.span.start);
        if(!source)return null;
        const access=projectAuthoredLoopMember(argument);
        if(!access)return null;
        const index=access.ordinal?checkNode(access.ordinal,NUMBER_TYPE,state):null;
        const type=source.projectedType;
        const valid=isDslGeometryValueType(type)&&(!endpoint||!!source.geometryPointKey)&&
          (endpoint||isModuleGeometryInterfaceAssignable(type.kind,expected))&&(!index||checkOperandType(state,index,NUMBER_TYPE));
        if(!valid){
          addDiagnostic(state,{code:"scalar-type-mismatch",span:argument.span,message:"ループ変数の型が図形の要求型と一致しません。"});
          argumentsAreValid=false;
          return null;
        }
        const runtime=state.loopMemberRuntimeFor?.(source);
        return {kind:"loopMemberGeometry",source,index,...(runtime?{runtime}:{}),statementId:source.binderOwnerStatementId,
          statementIndex:source.binderStatementIndex,geometryType:endpoint?"path":type.kind};
      };
      const checkArgument = (nodeArgument: ScalarCallArgumentNode, parameterType: BuiltinParameterType | undefined): TypedBuiltinArgument => {
        if (!parameterType) {
          argumentsAreValid = false;
          return { kind: "scalar", expression: checkNode(nodeArgument.expression, null, state) };
        }
        if (typeof parameterType !== "string" && parameterType.kind === "geometryEndpoint") {
          const sourceArgument = nodeArgument.expression;
          const endpoint = state.geometryEndpointArguments?.get(sourceArgument.span.start);
          let target = endpoint?.target ?? null;
          if(sourceArgument.kind==="referenceAccess"&&state.loopMemberReferences?.has(sourceArgument.span.start)){
            target=checkLoopGeometry(sourceArgument,"path",true);
            const key=target?.kind==="loopMemberGeometry"?target.source.geometryPointKey:undefined;
            if(!target||!key)argumentsAreValid=false;
            return {kind:"geometryEndpoint",endpointKey:key??"start",target};
          }
          if (sourceArgument.kind === "geometryProperty" && sourceArgument.occurrenceIndex) {
            const occurrenceIndex = checkNode(sourceArgument.occurrenceIndex, NUMBER_TYPE, state);
            if (!checkOperandType(state, occurrenceIndex, NUMBER_TYPE)) argumentsAreValid = false;
            if (target?.kind === "forGroupOccurrence") target = { ...target, index: occurrenceIndex };
            if (target?.kind === "geometryCollectionIndex") target = { ...target, index: occurrenceIndex };
          } else if (!endpoint?.target) {
            checkNode(sourceArgument, null, state);
          }
          const endpointKey = endpoint?.endpointKey ?? "start";
          if (!endpoint || !target || target.geometryType !== "path") argumentsAreValid = false;
          return { kind: "geometryEndpoint", endpointKey, target };
        }
        if (isScalarBuiltinParameterType(parameterType)) {
          const argument = checkNode(nodeArgument.expression, null, state);

          if (!checkBuiltinOperandType(state, argument, parameterType)) argumentsAreValid = false;
          return { kind: "scalar", expression: argument };
        }

        let target: ScalarExpressionResolvedGeometryTarget | null = null;
        const sourceArgument = nodeArgument.expression;
        if(sourceArgument.kind==="referenceAccess"&&state.loopMemberReferences?.has(sourceArgument.span.start)){
          target=checkLoopGeometry(sourceArgument,parameterType);
          if(!target)argumentsAreValid=false;
          return {kind:"geometryReference",expectedGeometryType:parameterType,target};
        }
        if (sourceArgument.kind === "reference" && sourceArgument.localArgumentDotSpan) {
          checkNode(sourceArgument, null, state);
          argumentsAreValid = false;
          return { kind: "geometryReference", expectedGeometryType: parameterType, target };
        }
        if (sourceArgument.kind === "reference" || sourceArgument.kind === "collectionIndex" || sourceArgument.kind === "geometryProperty") {
          const localGeometry = sourceArgument.kind !== "geometryProperty" && state.localBindings.has(sourceArgument.name);
          const resolution = sourceArgument.kind === "geometryProperty" || localGeometry
            ? null
            : nextReferenceResolution(state, sourceArgument.name, sourceArgument.span.start);
          target = sourceArgument.kind === "geometryProperty" || localGeometry
            ? state.geometryBuiltinArguments?.get(sourceArgument.span.start) ?? null
            : resolution?.kind === "resolvedGeometry" ? resolution.target : null;
          if (sourceArgument.kind === "collectionIndex") {
            const index = checkNode(sourceArgument.index, NUMBER_TYPE, state);
            if (!checkOperandType(state, index, NUMBER_TYPE)) argumentsAreValid = false;
            if (target?.kind === "forGroupOccurrence" || target?.kind === "geometryCollectionIndex") target = { ...target, index };
          } else if (sourceArgument.kind === "geometryProperty" && sourceArgument.occurrenceIndex) {
            const index = checkNode(sourceArgument.occurrenceIndex, NUMBER_TYPE, state);
            if (!checkOperandType(state, index, NUMBER_TYPE)) argumentsAreValid = false;
            if (target?.kind === "forGroupOccurrence" || target?.kind === "geometryCollectionIndex") target = { ...target, index };
          }
          if (target === null) {
            argumentsAreValid = false;
          } else if (target && !isModuleGeometryInterfaceAssignable(target.geometryType, parameterType)) {
            argumentsAreValid = false;
          }
        } else {
          checkNode(sourceArgument, null, state);
          argumentsAreValid = false;
        }
        return { kind: "geometryReference", expectedGeometryType: parameterType, target };
      };

      if (signature.callingStyle === "named") {
        const sourceArgs: TypedBuiltinArgument[] = [];
        const argumentByParameter = new Map<number, TypedBuiltinArgument>();
        const argumentNames = new Set<string>();
        const sourceNameCounts = new Map<string, number>();
        for (const arg of node.args) {
          if (arg.kind === "named") sourceNameCounts.set(arg.name, (sourceNameCounts.get(arg.name) ?? 0) + 1);
        }
        const priorNumbers = new Map<string, TypedScalarExpression>();
        const isNamedOnly = definition.signatures.every(candidate => candidate.callingStyle === "named");

        for (const nodeArgument of node.args) {
          if (nodeArgument.kind !== "named") continue;
          const parameterIndex = signature.parameters.findIndex((parameter) => parameter.name === nodeArgument.name);
          const parameter = signature.parameters[parameterIndex];
          const outer = state.resolveLocalArgument;
          state.resolveLocalArgument = isNamedOnly ? name => priorNumbers.get(name) : undefined;
          let argument: TypedBuiltinArgument;
          try {
            argument = checkArgument(nodeArgument, parameter?.type);
          } finally {
            state.resolveLocalArgument = outer;
          }
          sourceArgs.push(argument);
          if (argumentNames.has(nodeArgument.name)) {
            argumentsAreValid = false;
            addDiagnostic(state, {
              code: "duplicate-function-argument",
              span: nodeArgument.nameSpan,
              message: `組み込み関数「${node.name}」の引数「${nodeArgument.name}」が重複しています。`,
              presentation: { key: "diagnostic.duplicate-function-argument", parameters: { name: node.name, argument: nodeArgument.name } }
            });
            continue;
          }
          argumentNames.add(nodeArgument.name);
          if (parameterIndex < 0) {
            argumentsAreValid = false;
            addDiagnostic(state, {
              code: "unknown-function-argument",
              span: nodeArgument.nameSpan,
              message: `組み込み関数「${node.name}」に引数「${nodeArgument.name}」はありません。`,
              presentation: { key: "diagnostic.unknown-function-argument", parameters: { name: node.name, argument: nodeArgument.name } }
            });
            continue;
          }
          argumentByParameter.set(parameterIndex, argument);
          if (parameter?.type && typeof parameter.type !== "string" && parameter.type.kind === "number" &&
              sourceNameCounts.get(nodeArgument.name) === 1 && argument.kind === "scalar" &&
              argument.expression.type?.kind === "number") {
            priorNumbers.set(nodeArgument.name, argument.expression);
          }
        }

        for (const [parameterIndex, parameter] of signature.parameters.entries()) {
          if (argumentByParameter.has(parameterIndex)) continue;
          argumentsAreValid = false;
          addDiagnostic(state, {
            code: "missing-function-argument",
            span: node.span,
            message: `組み込み関数「${node.name}」の引数「${parameter.name}」が不足しています。`,
            presentation: { key: "diagnostic.missing-function-argument", parameters: { name: node.name, parameter: parameter.name } }
          });
        }

        const canonicalArgs = signature.parameters.flatMap((_parameter, index) => {
          const argument = argumentByParameter.get(index);
          return argument ? [argument] : [];
        });
        return {
          kind: "call",
          span: node.span,
          nameSpan: node.nameSpan,
          name: node.name,
          target: { kind: "builtin", name: definition.name },
          args: argumentsAreValid ? canonicalArgs : sourceArgs,
          type: argumentsAreValid ? signature.returnType : null
        };
      }

      const args = node.args.map((argument, index) => checkArgument(argument, signature.parameters[index]?.type));
      return {
        kind: "call",
        span: node.span,
        nameSpan: node.nameSpan,
        name: node.name,
        target: { kind: "builtin", name: definition.name },
        args,
        type: argumentsAreValid ? signature.returnType : null
      };
    }
  }
};

export const typecheckScalarExpression = (
  ast: ScalarExpressionAst,
  context: ScalarExpressionTypecheckContext
): ScalarExpressionTypecheckResult => {
  const state: TraversalState = {
    references: context.references,
    geometryBuiltinArguments: context.geometryBuiltinArguments,
    geometryEndpointArguments: context.geometryEndpointArguments,
    geometryPropertyReferences: context.geometryPropertyReferences,
    loopMemberReferences: context.loopMemberReferences,
    loopMemberRuntimeFor: context.loopMemberRuntimeFor,
    optionalMemberReferences: context.optionalMemberReferences,
    cursor: 0,
    diagnostics: [],
    resolveChoiceLiteral: context.resolveChoiceLiteral,
    resolveLocalArgument: context.resolveLocalArgument,
    resolveSourceName: context.resolveSourceName,
    observeProjectedOperand: context.observeProjectedOperand,
    localBindings: new Map(context.initialLocalBindings)
  };
  const typed = checkNode(ast, context.expectedType, state);
  if (state.cursor !== state.references.length) {
    throw new Error(
      `expressionTypecheck: ${state.references.length - state.cursor} unconsumed reference resolution(s) supplied to typecheckScalarExpression`
    );
  }

  let type = typed.type;
  if (type !== null && context.expectedType !== null && !isScalarExpressionTypeAssignable(type, context.expectedType)) {
    state.diagnostics.push({
      code: "scalar-type-mismatch",
      span: ast.span,
      message: `宣言された型と一致しません(期待: ${describeScalarType(context.expectedType)}, 実際: ${describeScalarType(type)})。`,
      presentation: {
        key: "diagnostic.scalar-type-mismatch",
        parameters: { expected: describeScalarType(context.expectedType), actual: describeScalarType(type) }
      },
      ...(plainScalarType(context.expectedType) ? { expectedType: plainScalarType(context.expectedType) } : {}),
      ...(plainScalarType(type) ? { actualType: plainScalarType(type) } : {})
    });
    type = null;
  }

  return { typed, diagnostics: state.diagnostics, type };
};
