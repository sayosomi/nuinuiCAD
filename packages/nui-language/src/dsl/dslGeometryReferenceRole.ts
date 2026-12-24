import { createCadElement } from "../model/elementFactory";
import { findParameterDefinition, getParameterDefinitions } from "../parameters/parameterDefinitions";
import { allConstructionSpecs, constructionFor, isGeometryDeclarationCategory, type DslConstructionSpec } from "./dslConstructions";
import type { DslStatement } from "./dslTypes";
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

/** The construction registry owns the geometry role independent of
 * whether its authored result is drawable or an immutable geometry value. */
export const geometryReferenceRoleForConstructionSpec = (construction:DslConstructionSpec,key:string)=>{
  const argument=construction.args.find(candidate=>candidate.arg===key&&!candidate.positional);
  if(!argument)return null;
  const template=createCadElement(construction.elementType,[],{createId:()=>"geometry-reference-schema"});
  const role=geometryReferenceRoleForParameter(findParameterDefinition(template,argument.parameterKey??key));
  return role&&{construction,argument,role};
};

/** Canonical construction argument schema for a drawable statement. Empty
 * markers and occupied operands share the same registry owner. */
export const geometryReferenceRoleForConstructionArgument = (
  statement:Extract<DslStatement,{kind:"element"}>,key:string
)=>{
  if(!statement.type||statement.extractPart)return null;
  const construction=constructionFor(statement.category,statement.construction);
  if(!construction||construction.elementType!==statement.type)return null;
  return geometryReferenceRoleForConstructionSpec(construction,key);
};

/** Direct geometry value slots include a list of point expressions; knot
 * records only expose their typed member fields, not the whole record list. */
export const directConstructionGeometryArgument=(statement:Extract<DslStatement,{kind:"element"}>,key:string)=>{
  const schema=geometryReferenceRoleForConstructionArgument(statement,key);
  return schema&&(!schema.argument.special||schema.argument.special==="points")?schema:null;
};

/** A typed endpoint is a path receiver with a required start/end selector.
 * Authoring selects an endpoint; execution proves the underlying path and selector. */
export const geometryReferenceRoleForBuiltinParameter = (
  type: BuiltinParameterType
): DslGeometryReferenceRole | null => typeof type === "string"
  ? geometryReferenceRoleForValueType({ kind: type })
  : type.kind === "geometryEndpoint" ? geometryReferenceRoleForValueType({ kind: "point" }, "endpoint") : null;

/** Canonical inventory used by the role ledger and registered execution
 * fixture census. A future argument cannot silently inherit test coverage.
 */
export const geometryConstructionReferenceInventory=()=>allConstructionSpecs().flatMap(spec=>{
  if(!isGeometryDeclarationCategory(spec.category))return [];
  const definitions=getParameterDefinitions(createCadElement(spec.elementType,[],{createId:()=>"geometry-reference-inventory"}));
  return spec.args.flatMap(arg=>{
    const role=geometryReferenceRoleForParameter(definitions.find(item=>item.key===(arg.parameterKey??arg.arg)));
    if(!role&&arg.special!=="intermediates")return [];
    return [{id:[spec.category,spec.construction,arg.arg].join("."),role,structure:arg.special??null}];
  });
});


/** Pure-owner census derived from the same registry, rather than inferred
 * from the presence of a drawable fixture. */
export const geometryPureConstructionReferenceInventory=()=>{
  const pure=new Set(allConstructionSpecs().filter(spec=>spec.pureValueInterface).map(spec=>`${spec.category}.${spec.construction}`));
  return geometryConstructionReferenceInventory().filter(row=>pure.has(row.id.slice(0,row.id.lastIndexOf("."))));
};
