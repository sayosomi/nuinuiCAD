import { createCadElement } from "../model/elementFactory";
import { dslValueTypeForParameterDefinition, findParameterDefinition } from "../parameters/parameterDefinitions";
import { constructionFor, isGeometryDeclarationCategory } from "./dslConstructions";
import { MISSING_ATTRIBUTE_VALUE_CODE } from "./dslArgScanner";
import type { DslAttribute, DslDiagnostic, DslStatement, ParseDslResult } from "./dslTypes";

export const UNASSIGNED_GEOMETRY_REFERENCE_TOKEN = "<?>";

export const unassignedReferenceForOrdinaryArgument = (
  statement: Extract<DslStatement, { kind: "element" }>,
  attribute: DslAttribute
): DslAttribute["unassignedReference"] => {
  if (attribute.value !== UNASSIGNED_GEOMETRY_REFERENCE_TOKEN || statement.extractPart ||
      !statement.type || !isGeometryDeclarationCategory(statement.category)) return undefined;
  const argument = constructionFor(statement.category, statement.construction)?.args.find(
    candidate => candidate.arg === attribute.key && !candidate.positional && !candidate.special
  );
  if (!argument) return undefined;
  const template = createCadElement(statement.type, [], { createId: () => "unassigned-reference-parameter-schema" });
  const parameter = findParameterDefinition(template, argument.parameterKey ?? argument.arg);
  if (parameter?.kind !== "reference" && parameter?.kind !== "lineReference" &&
      parameter?.kind !== "lineEndpointReference") return undefined;
  const valueType = dslValueTypeForParameterDefinition(parameter);
  if (valueType?.kind !== "point" && valueType?.kind !== "line" && valueType?.kind !== "path") return undefined;
  return {
    kind: "unassignedReference",
    geometryInterface: valueType.kind,
    role: parameter.kind === "lineEndpointReference" ? "endpoint" : "geometry"
  };
};


export const UNASSIGNED_GEOMETRY_REFERENCE_CODE = "unassigned-geometry-reference";

/**
 * The declaration/binding pass may see incomplete values, but this is never
 * an execution artifact. Preserve the parsed current Source for publishing
 * locations and issue a distinct marker diagnostic from its exact span.
 */
export const unassignedReferenceBindingInput = (authored: ParseDslResult) => {
  if (!authored.unassignedReferenceStatementIndexes?.length) return null;
  const seeds: number[] = [];
  const diagnostics: DslDiagnostic[] = [];
  const statements = [...authored.statements];
  for (const statementIndex of authored.unassignedReferenceStatementIndexes) {
    const statement = authored.statements[statementIndex];
    if (!statement?.attrs.some(attr => attr.unassignedReference)) continue;
    seeds.push(statementIndex);
    statements[statementIndex] = { ...statement, attrs: statement.attrs.map(attr => {
      if (!attr.unassignedReference) return attr;
      diagnostics.push({
        severity: "error",
        code: UNASSIGNED_GEOMETRY_REFERENCE_CODE,
        message: `引数「${attr.key}」の参照が未指定です。`,
        line: statement.line,
        column: 1,
        statementIndex,
        logicalSpan: { start: attr.valueStart, end: attr.valueEnd },
        physicalSpan: attr.physicalSpan,
        exactSpanOnly: true,
        presentation: { key: `diagnostic.${UNASSIGNED_GEOMETRY_REFERENCE_CODE}`, parameters: { parameter: attr.key } }
      });
      return { ...attr, unassignedReference: undefined, value: "" };
    }) };
  }
  if (!seeds.length) return null;
  return {
    seeds,
    diagnostics,
    parsed: { ...authored, unassignedReferenceStatementIndexes: undefined, statements, diagnostics: [
      ...authored.diagnostics,
      ...diagnostics.map(diagnostic => ({ ...diagnostic, code: MISSING_ATTRIBUTE_VALUE_CODE }))
    ] } satisfies ParseDslResult
  };
};
