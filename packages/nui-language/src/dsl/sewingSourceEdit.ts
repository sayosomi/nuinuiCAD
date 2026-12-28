import { tokenizeScalarExpression } from "../scalars/expressionTokenizer";
import type { DslStatement } from "./dslTypes";

/** Sewing operands do not yet participate in editor occurrence rewrites.
 * Refuse edits which could strand one, including capture by the new name.
 * Do not reject unrelated edits just because the document has an assembly. */
export const mayAffectSewingOperand = (statements: readonly DslStatement[], names: ReadonlySet<string>) =>
  statements.some(statement => {
    if (statement.kind !== "sewing") return false;
    const values = statement.attrs.filter(a => a.key !== "marks" && a.key !== "outline").map(a => a.value);
    values.push(...statement.members.map(m => m.value));
    return values.some(value => {
      const scan = tokenizeScalarExpression(value, { start: 0, end: value.length }, { rolePostfix: true });
      if (scan.error) return [...names].some(name => name && value.includes(name));
      return scan.tokens.some(token => {
        if (token.kind === "reference") return token.name.split("::").some(n => names.has(n));
        if (token.kind === "rolePostfixProperty" && token.role === "member") return names.has(token.property);
        return false;
      });
    });
  });
