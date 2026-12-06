import { scalarTypeOfDslValueType } from "./dslValueTypes";
import type { ScalarType } from "../scalars/types";
import { choiceAfterStep, resolveDslNumericLiteralStep, type DslValueStepDirection } from "./dslValueStep";
import type { DslSpan } from "./dslTypes";
import type { CompiledDslDocument } from "./dslDocument";
import type { BindingId } from "../scalars/bindingCatalog";

export type TypedValueEdit = {
  from: number;
  to: number;
  insert: string;
  selection: DslSpan;
};

export type TypedValueStepTarget = {
  declaredType: ScalarType;
};

/** Resolve the type through the compiler's proven binding identity. */
export const typedValueStepTargetForBinding = (
  compiled: CompiledDslDocument,
  bindingId: BindingId
): TypedValueStepTarget | null => {
  const binding = compiled.bindingAnalysis?.catalog.bindingsById.get(bindingId);
  if (!binding?.declaredType) return null;
  const declaredType = scalarTypeOfDslValueType(binding.declaredType);
  if (!declaredType) return null;
  const declaration = compiled.statements[binding.statementIndex];
  if (!declaration || declaration.kind !== "typedDeclaration") return null;
  return { declaredType };
};

/** Exact source statement -> its unique compiler-owned typed binding. */
export const typedValueStepTargetForStatement = (
  compiled: CompiledDslDocument,
  statementIndex: number
): TypedValueStepTarget | null => {
  const bindings = compiled.bindingAnalysis?.catalog.bindings.filter(
    (binding) =>
      binding.kind === "typed" &&
      binding.statementIndex === statementIndex &&
      binding.resolutionMode !== "preResolvedOnly"
  ) ?? [];
  return bindings.length === 1
    ? typedValueStepTargetForBinding(compiled, bindings[0]!.id)
    : null;
};

/**
 * Resolves a typed value edit for a declaration initializer
 * literal. Pure: the caller has already sliced
 * `value` from a tracked physical span && resolved `declaredType` from
 * BindingAnalysis - this never re-parses source || re-resolves a name.
 *
 * Mirrors resolveDslValueStep's numeric/boolean/choice behavior
 * (dslValueStep.ts), generalized from ParameterDefinition to ScalarType.
 * Numeric policy comes from the selected literal, not its type. Strings remain out of scope.
 */
export const resolveTypedValueStep = (
  value: string,
  declaredType: ScalarType | null,
  span: { from: number; to: number },
  selection: { start: number; end: number },
  direction: DslValueStepDirection
): TypedValueEdit | null => {
  if (!declaredType) return null;
  if (declaredType.kind === "number") {
    const change = resolveDslNumericLiteralStep(value, {
      start: selection.start - span.from,
      end: selection.end - span.from
    }, direction);
    if (!change) return null;
    const from = span.from + change.start;
    const to = span.from + change.end;
    return { from, to, insert: change.insert, selection: { start: from, end: from + change.insert.length } };
  }
  if (declaredType.kind !== "boolean" && declaredType.kind !== "choice") return null;
  if (selection.start !== selection.end && (selection.start !== span.from || selection.end !== span.to)) return null;

  let insert: string | null;
  if (declaredType.kind === "boolean") {
    insert = value === "true" ? "false" : value === "false" ? "true" : null;
  } else if (!value.startsWith("@")) {
    insert = null;
  } else {
    const option = choiceAfterStep(value.slice(1), declaredType.options, direction);
    insert = option === null ? null : `@${option}`;
  }
  if (insert === null || insert === value) return null;

  return {
    from: span.from,
    to: span.to,
    insert,
    selection: { start: span.from, end: span.from + insert.length }
  };
};
