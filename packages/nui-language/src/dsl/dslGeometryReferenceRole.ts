import { dslValueTypeForParameterDefinition, type ParameterDefinition } from "../parameters/parameterDefinitions";
import type { BuiltinParameterType } from "../scalars/builtinFunctions";
import type { DslValueType } from "./dslValueTypes";
import type { ModuleGeometryInterfaceType } from "./moduleGeometryInterfaces";

/** Type-level role of an authored geometry input. This is not a Source
 * range, a resolved reference, or authorization to pick/mutate a drawable.
 * The parser/compiler and the runtime occurrence proof remain those owners. */
export type DslGeometryReferenceRole = {
  expectedGeometryInterface: ModuleGeometryInterfaceType;
  role: "geometry" | "endpoint";
  multiplicity: "single" | "multiple";
  optional: boolean;
};

export const geometryReferenceRoleForValueType = (
  type: DslValueType | null | undefined,
  role: DslGeometryReferenceRole["role"] = "geometry"
): DslGeometryReferenceRole | null => {
  const optional = type?.kind === "optional";
  const required = optional ? type.valueType : type;
  const aggregate = required?.kind === "array";
  const member = aggregate ? required.elementType : required;
  if (member?.kind !== "point" && member?.kind !== "line" && member?.kind !== "path") return null;
  return { expectedGeometryInterface: member.kind, role,
    multiplicity: aggregate ? "multiple" : "single", optional };
};

/** The canonical parameter type applies equally to an existing reference and
 * to a marker. Callers independently prove the authored slot and whether
 * the current legacy execution route supports that slot's state. */
export const geometryReferenceRoleForParameter = (
  parameter: ParameterDefinition | undefined
): DslGeometryReferenceRole | null => geometryReferenceRoleForValueType(
  dslValueTypeForParameterDefinition(parameter),
  parameter?.kind === "lineEndpointReference" ? "endpoint" : "geometry"
);

/** A builtin endpoint is a path receiver plus its separate selector; the
 * existing Pick receiver range is not permission to rewrite that selector. */
export const geometryReferenceRoleForBuiltinParameter = (
  type: BuiltinParameterType
): DslGeometryReferenceRole | null => typeof type === "string"
  ? geometryReferenceRoleForValueType({ kind: type })
  : type.kind === "geometryEndpoint" ? geometryReferenceRoleForValueType({ kind: "path" }) : null;
