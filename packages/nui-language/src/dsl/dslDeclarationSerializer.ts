import type { DslStatement } from "./dslTypes";
import type { DslValueType } from "./dslValueTypes";
import { formatDslName } from "./dslTokens";

// Canonical, statement-level serializer for the typed declaration statement.
// Only the declaration's outer shape (keyword, spacing, name, type text) is
// canonicalized here. The initializer is re-emitted byte-for-byte from its
// raw source text: no re-quoting, re-escaping, || whitespace normalization
// is performed, because the declaration serializer does not parse the
// initializer as an expression.
//
// This statement only exists in nui 1 - there is no v2 form - so no
// majorVersion branching is needed here.

const typeText = (type: DslValueType): string => {
  if (type.kind === "choice") return `choice(${type.options.join(", ")})`;
  if (type.kind === "array") return `${type.elementType.kind}[]`;
  if (type.kind === "record") return type.name;
  return type.kind;
};

export const serializeTypedDeclaration = (
  statement: Extract<DslStatement, { kind: "typedDeclaration" }>
): string => {
  const type = statement.valueType ? typeText(statement.valueType) : "";
  const exportPrefix = statement.exported ? "export " : "";
  const styles = statement.modifierNames?.length ? `[${statement.modifierNames.map(formatDslName).join(", ")}]` : "";
  const layer = statement.layerReference === undefined ? "" : ` in ${formatDslName(statement.layerReference)}`;
  return `${exportPrefix}${statement.bindingKind} ${formatDslName(statement.name)}: ${type}${styles}${layer} = ${statement.initializer}`;
};
