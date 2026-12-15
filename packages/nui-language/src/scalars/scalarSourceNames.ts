import type { Binding, BindingId } from "./bindingCatalog";
import type { BindingResolution } from "./bindingResolution";
import type { ScalarExpressionAst } from "./expressionAst";

type OriginStep = { readonly kind: "name"; readonly name: string }
  | { readonly kind: "alias"; readonly bindingId: BindingId }
  | { readonly kind: "anonymous" };

/** Classify exact authored initializer syntax, retaining the compiler's resolved
 * BindingId for simple aliases. This table has no access to runtime values. */
export const scalarSourceOriginStep = (
  binding: Binding,
  initializer: ScalarExpressionAst,
  references: readonly BindingResolution[]
): OriginStep | undefined => {
  let node = initializer;
  while (node.kind === "group") node = node.expression;
  if (node.kind === "reference") {
    const resolved = references[0];
    return !node.localArgumentDotSpan && references.length === 1 && resolved?.kind === "resolved"
      ? { kind: "alias", bindingId: resolved.binding.id } : undefined;
  }
  if (node.kind === "numberLiteral" || node.kind === "booleanLiteral" ||
      node.kind === "unresolvedChoiceLiteral" || (node.kind === "stringLiteral" && !node.staticNameReference) ||
      (node.kind === "unary" && (node.operator === "-" || node.operator === "+") && node.operand.kind === "numberLiteral")) {
    return { kind: "name", name: binding.name };
  }
  return { kind: "anonymous" };
};

/** Undefined is an unresolved/cyclic proof; null is a proven unnamed value. */
export const createScalarSourceNameLookup = (
  steps: ReadonlyMap<BindingId, OriginStep>
): ((bindingId: BindingId) => string | null | undefined) => {
  const memo = new Map<BindingId, string | null | undefined>();
  return (bindingId) => {
    const visited = new Set<BindingId>();
    let current = bindingId;
    let result: string | null | undefined;
    while (!visited.has(current)) {
      if (memo.has(current)) { result = memo.get(current); break; }
      visited.add(current);
      const step = steps.get(current);
      if (!step) break;
      if (step.kind === "alias") { current = step.bindingId; continue; }
      result = step.kind === "name" ? step.name : null;
      break;
    }
    for (const id of visited) memo.set(id, result);
    return result;
  };
};
