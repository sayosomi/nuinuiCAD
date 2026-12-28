import { isAuthoredDslIdentifierChar } from "./dslTokens";
import type { DslStatement } from "./dslTypes";

/** Sewing operands do not yet participate in editor occurrence rewrites.
 * Guard whole authored names, including digit-leading geometry names and
 * qualified members. Scalar tokenization can split a name such as 1本目. */
export const mayAffectSewingOperand = (statements: readonly DslStatement[], names: ReadonlySet<string>) =>
  statements.some(statement => {
    if (statement.kind !== "sewing") return false;
    const values = statement.attrs.filter(a => a.key !== "marks" && a.key !== "outline").map(a => a.value);
    values.push(...statement.members.map(m => m.value));
    return values.some(value => {
      let name = "";
      for (const ch of value) {
        if (ch !== "." && isAuthoredDslIdentifierChar(ch)) name += ch;
        else {
          if (name && names.has(name)) return true;
          name = "";
        }
      }
      return !!name && names.has(name);
    });
  });
