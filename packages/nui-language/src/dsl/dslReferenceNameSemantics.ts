import type { ScalarExpressionAst } from "../scalars/expressionAst";
import { scopeChain } from "../scalars/lexicalScopeIndex";
import { parseDslReferenceToken } from "./dslReferenceTokens";
import {
  resolveSourceLexicalPath,
  type SourceLexicalDeclaration,
  type SourceLexicalNamespaceIndex
} from "./sourceLexicalNamespaceIndex";
import { dslRequiredValueTypeOf, isDslGeometryValueType, isDslScalarValueType } from "./dslValueTypes";

export type ReferenceNameCall = Extract<ScalarExpressionAst, { kind: "call" }> & {
  readonly name: "nameOf" | "sourceName";
};

export const isReferenceNameCall = (node: ScalarExpressionAst): node is ReferenceNameCall =>
  node.kind === "call" && (node.name === "nameOf" || node.name === "sourceName");

/**
 * Resolves local named values at ordinary root/Group use sites. The lexical index owns lookup,
 * including shadowing and qualification; scalar order and runtime geometry
 * are deliberately not used for nameOf. A public member or a Module body
 * needs its closed semantic frontend and cannot fall back to this result.
 */
export const resolveLocalReferenceNameDeclaration = (
  namespace: SourceLexicalNamespaceIndex,
  statementIndex: number,
  operand: ScalarExpressionAst
): SourceLexicalDeclaration | null => {
  if (operand.kind !== "reference" || operand.localArgumentDotSpan) return null;
  const scope = namespace.scopeIndex.scopeOfStatement.get(statementIndex);
  if (!scope || scopeChain(namespace.scopeIndex, scope).some(id => {
    const kind = namespace.scopeIndex.scopes.get(id)?.kind;
    return kind !== "root" && kind !== "group";
  })) {
    return null;
  }
  const lookup = resolveSourceLexicalPath(namespace, statementIndex, parseDslReferenceToken(operand.name), { authoredRolePath: true });
  if (lookup.kind !== "resolved") return null;
  const declaration = lookup.declaration;
  if (scopeChain(namespace.scopeIndex, declaration.scopeId).some(id => namespace.scopeIndex.scopes.get(id)?.kind === "module")) {
    return null;
  }
  if (declaration.kind === "geometry") return declaration;
  if (declaration.kind !== "typedDeclaration" || declaration.statement.kind !== "typedDeclaration") return null;
  const type = dslRequiredValueTypeOf(declaration.statement.valueType);
  return isDslScalarValueType(type) || isDslGeometryValueType(type) ? declaration : null;
};

export const projectLocalNameOfCall = (
  namespace: SourceLexicalNamespaceIndex,
  statementIndex: number,
  call: Extract<ScalarExpressionAst, { kind: "call" }>,
  localBinders: ReadonlySet<string>
): Extract<ScalarExpressionAst, { kind: "stringLiteral" }> | null => {
  if (!isReferenceNameCall(call) || call.name !== "nameOf" || call.args.length !== 1) return null;
  const arg = call.args[0]!;
  if (arg.kind !== "positional" || arg.expression.kind !== "reference" || localBinders.has(arg.expression.name)) return null;
  const declaration = resolveLocalReferenceNameDeclaration(namespace, statementIndex, arg.expression);
  return declaration ? {
    kind: "stringLiteral", span: call.span, value: declaration.name,
    staticNameReference: { statementId: declaration.statementId, nameSpan: arg.expression.nameSpan, name: arg.expression.name }
  } : null;
};
