import { isGeometryDeclarationCategory, type DslConstructionSpec } from "../dsl/dslConstructions";
import type { CadElement } from "../types/geometry";
import { getParameterDefinitions } from "../parameters/parameterDefinitions";
import { parseScalarExpression } from "./expressionParser";
import { collectScalarExpressionReferences } from "./expressionReferenceCollector";

/** Only parameters named by the selected geometry signature are call-local slots. */
export const geometryLocalArgumentParameters = (
  spec: DslConstructionSpec,
  element?: CadElement
) => {
  const slots = new Map<string, string>();
  if (!isGeometryDeclarationCategory(spec.category) || (element && spec.elementType !== element.type)) return slots;
  const numberKeys = new Set(getParameterDefinitions(element ?? { type: spec.elementType, intermediatePoints: [] } as never)
    .filter(definition => definition.kind === "number")
    .map(definition => definition.key));
  for (const arg of spec.args) {
    const key = arg.parameterKey ?? arg.arg;
    if (!arg.special && numberKeys.has(key)) slots.set(arg.arg, key);
  }
  return slots;
};

// Only the direct Bezier intermediates list inherits these authored numeric slots.
const bezierParentNumberKeys = new Set(["startAngle", "startLength", "endAngle", "endLength"]);

export const bezierPriorParentSlots = <T extends { readonly key?: string | null }>(
  args: readonly T[],
  intermediatesStart: number,
  valueStart: (arg: T) => number
): T[] => args.filter(arg => arg.key && bezierParentNumberKeys.has(arg.key) &&
  valueStart(arg) < intermediatesStart && args.filter(other => other.key === arg.key).length === 1);

export const parseCallLocalArgumentExpression = (source: string, span = { start: 0, end: source.length }, rolePostfix?: true) =>
  parseScalarExpression(source, span, { allowLocalArgumentReference: true, rolePostfix });

export const containsCallLocalArgument = (parsed: ReturnType<typeof parseScalarExpression>): boolean =>
  parsed.ast !== null
    ? collectScalarExpressionReferences(parsed.ast, { includeCallLocalArguments: true })
      .some(reference => reference.callLocalArgument && !reference.nestedCallLocalArgument)
    : parsed.diagnostics.some(diagnostic => diagnostic.code === "local-argument-nested-call");


export const hasBezierParentLocalArgument = (source: string, rolePostfix?: true): boolean => {
  if (!source.includes(".")) return false;
  const { ast } = parseCallLocalArgumentExpression(source, undefined, rolePostfix);
  return ast !== null && collectScalarExpressionReferences(ast, { includeCallLocalArguments: true })
    .some(reference => reference.callLocalArgument && !reference.nestedCallLocalArgument &&
      bezierParentNumberKeys.has(reference.name));
};

/** The scalar compiler, not the enclosing construction, owns these names. */
export const hasNamedBuiltinLocalArgument = (source: string, rolePostfix?: true): boolean => {
  if (!source.includes(".")) return false;
  const parsed = parseCallLocalArgumentExpression(source, undefined, rolePostfix);
  return parsed.ast !== null && collectScalarExpressionReferences(parsed.ast, { includeCallLocalArguments: true })
    .some(reference => reference.nestedCallLocalArgument);
};
