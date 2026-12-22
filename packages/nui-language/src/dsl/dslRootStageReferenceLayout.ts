import { createCadElement } from "../model/elementFactory";
import { getParameterDefinitions } from "../parameters/parameterDefinitions";
import { bareConstructionFor, constructionFor } from "./dslConstructions";
import { geometryReferenceRoleForParameter, type DslGeometryReferenceRole } from "./dslGeometryReferenceRole";

/** Stage headers and named arguments are two spellings of the same
 * mutation registry's inputs. This type-level projection is not permission
 * to replace an authored range or to execute a draft. */
type StageReferenceArgument = {
  label: string;
  parameterKey: string;
  role: DslGeometryReferenceRole;
};

type StageReferenceLayout = {
  headerArguments: readonly StageReferenceArgument[];
  pointArguments: readonly StageReferenceArgument[];
  headerRole: "geometry" | "endpoint";
  headerGeometryInterface: "point" | "path";
  headerList: boolean;
  pointParameters: readonly string[];
  selectionCount: { min: number; max?: number };
  multiplicity: "single" | "multiple";
};

const layouts = new Map<string, StageReferenceLayout | undefined>();

export const stageReferenceLayoutFor = (operation: string): StageReferenceLayout | undefined => {
  if (layouts.has(operation)) return layouts.get(operation);
  const mutation = bareConstructionFor(operation);
  const named = constructionFor("transformation", operation);
  if (!mutation || !named || mutation.elementType !== named.elementType) return;
  const definitions = getParameterDefinitions(createCadElement(mutation.elementType, [], { createId: () => "stage-reference-schema" }));
  const argument = (label: string, parameterKey: string): StageReferenceArgument | undefined => {
    const role = geometryReferenceRoleForParameter(definitions.find(definition => definition.key === parameterKey));
    return role ? { label, parameterKey, role } : undefined;
  };
  const headerSpecs = mutation.args.filter(arg => !named.args.some(candidate => candidate.arg === arg.arg));
  const headerArguments = headerSpecs.flatMap(arg => argument(arg.arg, arg.parameterKey ?? arg.arg) ?? []);
  const head = headerArguments[0]?.role;
  if (!head || headerArguments.length !== headerSpecs.length ||
      (head.expectedGeometryInterface !== "point" && head.expectedGeometryInterface !== "path") ||
      headerArguments.some(arg => arg.role.expectedGeometryInterface !== head.expectedGeometryInterface ||
        arg.role.role !== head.role || arg.role.multiplicity !== head.multiplicity) ||
      (headerArguments.length > 1 && head.multiplicity !== "single")) return;
  const namedArguments = named.args.flatMap(arg => argument(arg.arg, arg.parameterKey ?? arg.arg) ?? []);
  if (namedArguments.some(arg => arg.role.expectedGeometryInterface !== "point" ||
      arg.role.role !== "geometry" || arg.role.multiplicity !== "single")) return;
  const list = head.multiplicity === "multiple";
  const headerList = list || headerArguments.length > 1;
  const layout: StageReferenceLayout = {
    headerArguments, pointArguments: namedArguments,
    headerRole: head.role, headerGeometryInterface: head.expectedGeometryInterface,
    headerList, pointParameters: namedArguments.map(arg => arg.label),
    multiplicity: headerList ? "multiple" : "single",
    selectionCount: list ? { min: 1 } : { min: headerArguments.length, max: headerArguments.length }
  };
  layouts.set(operation, layout);
  return layout;
};

/** Preserve the existing standalone marker admission boundary. New
 * registry stages must receive an explicit execution disposition. */
export const rootStageReferenceLayoutFor = (operation: string) =>
  operation === "edge" || operation === "extend" || operation === "move" || operation === "mirrorMove"
    ? stageReferenceLayoutFor(operation) : undefined;
