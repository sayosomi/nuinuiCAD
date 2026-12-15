import type { Binding, BindingId } from "./bindingCatalog";
import type { BindingResolution } from "./bindingResolution";
import type { ScalarExpressionAst } from "./expressionAst";

export type ScalarSourceOriginStep = { readonly kind: "name"; readonly name: string }
  | { readonly kind: "alias"; readonly bindingId: BindingId }
  | { readonly kind: "anonymous" };

/** Classify exact authored initializer syntax; the owner supplies the
 * binding/slot proof for a simple alias. Neither side sees runtime values. */
export const unwrapScalarInitializer = (initializer: ScalarExpressionAst): ScalarExpressionAst => {
  let expression = initializer;
  while (expression.kind === "group") expression = expression.expression;
  return expression;
};

export const classifyScalarInitializer = (
  initializer: ScalarExpressionAst,
  literalOwnerName: string | null,
  resolveAlias: (reference: Extract<ScalarExpressionAst, { kind: "reference" | "referenceAccess" | "geometryProperty" }>) =>
    ScalarSourceOriginStep | undefined
): ScalarSourceOriginStep | undefined => {
  const node = unwrapScalarInitializer(initializer);
  if (node.kind === "reference" || node.kind === "referenceAccess" || node.kind === "geometryProperty") return resolveAlias(node);
  if ((node.kind === "numberLiteral" || node.kind === "booleanLiteral" ||
      node.kind === "unresolvedChoiceLiteral" || (node.kind === "stringLiteral" && !node.staticNameReference) ||
      (node.kind === "unary" && (node.operator === "-" || node.operator === "+") && node.operand.kind === "numberLiteral")) &&
      literalOwnerName !== null) return { kind: "name", name: literalOwnerName };
  return { kind: "anonymous" };
};

export const scalarSourceOriginStep = (
  binding: Binding,
  initializer: ScalarExpressionAst,
  references: readonly BindingResolution[]
): ScalarSourceOriginStep | undefined => classifyScalarInitializer(initializer, binding.name, node => {
  const resolved = references[0];
  return node.kind === "reference" && !node.localArgumentDotSpan && references.length === 1 && resolved?.kind === "resolved"
    ? { kind: "alias", bindingId: resolved.binding.id } : undefined;
});

/** Undefined is an unresolved/cyclic proof; null is a proven unnamed value. */
export const createScalarSourceNameLookup = (
  steps: ReadonlyMap<BindingId, ScalarSourceOriginStep>,
  external?: (bindingId: BindingId) => string | null | undefined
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
      if (!step) { result = external?.(current); break; }
      if (step.kind === "alias") { current = step.bindingId; continue; }
      result = step.kind === "name" ? step.name : null;
      break;
    }
    for (const id of visited) memo.set(id, result);
    return result;
  };
};
