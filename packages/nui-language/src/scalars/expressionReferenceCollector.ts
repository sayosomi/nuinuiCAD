import type { ScalarExpressionAst } from "./expressionAst";

export type ScalarExpressionReference = {
  name: string;
  span: { start: number; end: number };
  /** Present only when the occurrence is resolved by a scalar expression-local binder. */
  localBindingName?: string;
  callLocalArgument?: true;
  /** The scalar call itself owns this occurrence (not the containing construction). */
  nestedCallLocalArgument?: true;
};

/** Collects scalar `@name` references without binding || runtime knowledge. */
export const collectScalarExpressionReferences = (
  ast: ScalarExpressionAst,
  options: { includeLocalBindings?: boolean; includeCallLocalArguments?: boolean; authoredReceiversAreBoundSeparately?: boolean } = {}
): readonly ScalarExpressionReference[] => {
  const references: ScalarExpressionReference[] = [];
  let insideCall = false;
  const visit = (node: ScalarExpressionAst, boundNames: ReadonlySet<string> = new Set()): void => {
    switch (node.kind) {
      case "reference": {
        if (node.localArgumentDotSpan) {
          if (options.includeCallLocalArguments) references.push({ name: node.name, span: node.span, callLocalArgument: true, ...(insideCall ? { nestedCallLocalArgument: true } : {}) });
          return;
        }
        const localBindingName = boundNames.has(node.name) ? node.name : undefined;
        if (localBindingName === undefined || options.includeLocalBindings) {
          references.push({ name: node.name, span: node.span, ...(localBindingName === undefined ? {} : { localBindingName }) });
        }
        return;
      }
      case "referenceAccess":
        if (!options.authoredReceiversAreBoundSeparately) {
          visit(node.receiver, boundNames);
        }
        for (const part of node.postfix) {
          if (part.kind === "index") visit(part.index, boundNames);
        }
        return;
      case "collectionIndex":
        references.push({ name: node.name, span: { start: node.span.start, end: node.nameSpan.end + 1 } });
        visit(node.index, boundNames);
        return;
      case "geometryProperty":
        if (node.occurrenceIndex) visit(node.occurrenceIndex, boundNames);
        return;
      case "recordFieldCollectionIndex":
        if (node.receiver.occurrenceIndex) visit(node.receiver.occurrenceIndex, boundNames);
        visit(node.index, boundNames);
        return;
      case "optionalMember":
        visit(node.receiver, boundNames);
        return;
      case "unary":
        visit(node.operand, boundNames);
        return;
      case "binary":
        visit(node.left, boundNames);
        visit(node.right, boundNames);
        return;
      case "group":
        visit(node.expression, boundNames);
        return;
      case "valueIf":
        visit(node.condition, boundNames);
        visit(node.thenBranch, boundNames);
        if (node.elseBranch) visit(node.elseBranch, boundNames);
        return;
      case "valueMatch":
        visit(node.scrutinee, boundNames);
        node.arms.forEach((arm) => {
          const armBoundNames = arm.binder ? new Set([...boundNames, arm.binder]) : boundNames;
          visit(arm.expression, armBoundNames);
        });
        return;
      case "call": {
        const outer = insideCall;
        insideCall = true;
        try { node.args.forEach((argument) => visit(argument.expression, boundNames)); }
        finally { insideCall = outer; }
        return;
      }
      default:
        return;
    }
  };
  visit(ast);
  return references;
};
