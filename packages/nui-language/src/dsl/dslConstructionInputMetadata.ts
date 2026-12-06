import { dslValueTypeForParameterDefinition, getParameterDefinitions } from "../parameters/parameterDefinitions";
import type { CadElement } from "../types/geometry";
import { commonArgSpecs, constructionFor, isGeometryDeclarationCategory } from "./dslConstructions";
import type { DslSpan, DslStatement } from "./dslTypes";

type AuthoredArgument = { source: string; sourceSpan: DslSpan };
export type ConstructionInputMetadata =
  | { kind: "unknown" }
  | { kind: "unsupported"; parameterKey: string }
  | { kind: "number"; parameterKey: string; authored?: AuthoredArgument }
  | {
      kind: "geometry";
      parameterKey: string;
      interfaceType: "point" | "line" | "path";
      allowCoordinate?: boolean;
      authored?: AuthoredArgument;
    };

/**
 * Classify a member of an already resolved drawable's construction interface.
 * The caller owns lexical/occurrence access and evaluation. Never manufacture
 * an authored expression from defaults or computed geometry.
 */
export const constructionInputMetadata = (
  statement: DslStatement | undefined,
  argument: string,
  element?: CadElement
): ConstructionInputMetadata => {
  if (statement?.kind !== "element" || !isGeometryDeclarationCategory(statement.category)) return { kind: "unknown" };
  const construction = constructionFor(statement.category, statement.construction);
  const constructionArg = construction?.args.find(candidate => candidate.arg === argument);
  const argumentSpec = constructionArg ?? commonArgSpecs.find(candidate => candidate.arg === argument);
  if (!argumentSpec) return { kind: "unknown" };

  // Before materialization the same interface is available from the parser's
  // element type. Only named construction keys from that interface are read.
  const schemaElement = element ?? ({ type: statement.type, intermediatePoints: [] } as never);
  const parameterKey = argumentSpec.parameterKey ?? argumentSpec.arg;
  const definition = getParameterDefinitions(schemaElement).find(candidate => candidate.key === parameterKey);
  const valueType = dslValueTypeForParameterDefinition(definition);
  const attribute = statement.attrs.find(candidate => candidate.key === argument);
  const authored = attribute
    ? { source: attribute.value, sourceSpan: { start: attribute.valueStart, end: attribute.valueEnd } }
    : undefined;
  const source = authored ? { authored } : {};

  if (constructionArg && !constructionArg.special && definition?.kind === "number" && valueType?.kind === "number") {
    return { kind: "number", parameterKey, ...source };
  }
  if (
    definition &&
    (definition.kind === "reference" || definition.kind === "lineEndpointReference" || definition.kind === "lineReference") &&
    (valueType?.kind === "point" || valueType?.kind === "line" || valueType?.kind === "path")
  ) {
    return { kind: "geometry", parameterKey, interfaceType: valueType.kind, allowCoordinate: definition.allowCoordinate, ...source };
  }
  return { kind: "unsupported", parameterKey };
};
