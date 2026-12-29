import { isPanelGroup } from "./dslSewingSyntax";
import { scanCallArgs } from "./dslArgScanner";
import { isAuthoredDslIdentifierChar } from "./dslTokens";
import type { DslStatement } from "./dslTypes";

/** "all Ink" is a name filter across instances. It cannot be rewritten
 * as a reference to one layer without affecting other layers. */
export const changesSewingLayerFilter = (statements: readonly DslStatement[], oldName: string, newName: string) =>
  statements.some(statement => {
    if (statement.kind !== "sewing" || statement.operation !== "texture") return false;
    const list = statement.attrs.find(attr => attr.key === "layers")?.value;
    if (!list) return false;
    return scanCallArgs(list, { start: 1, end: list.length - 1 }).args.some(({ value }) => {
      if (!/^all\s/u.test(value)) return false;
      const name = value.slice(3).trim();
      return name === oldName || name === newName;
    });
  });

/** Moving into a namespace still needs its own rewrite proof. Guard
 * whole authored names, including digit-leading geometry names. */
export const mayAffectSewingOperand = (statements: readonly DslStatement[], names: ReadonlySet<string>) =>
  statements.some(statement => {
    if (statement.kind !== "sewing") return false;
    const values = statement.attrs.filter(a => !isPanelGroup(a.key)).map(a => a.value);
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
