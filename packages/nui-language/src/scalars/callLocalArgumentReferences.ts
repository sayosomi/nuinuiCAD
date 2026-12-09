import { constructionSpecsFor } from "../dsl/dslConstructions";
import { getParameterDefinitions } from "../parameters/parameterDefinitions";
import { parseScalarExpression } from "./expressionParser";
import { collectScalarExpressionReferences } from "./expressionReferenceCollector";

const numericBezierParameters = new Set(getParameterDefinitions({ type: "bezierCurve", intermediatePoints: [] } as never)
  .filter(parameter => parameter.kind === "number").map(parameter => parameter.key));
const bezierSlots = new Map(constructionSpecsFor("bezier").find(spec => spec.elementType === "bezierCurve")?.args
  .filter(arg => arg.parameterKey && numericBezierParameters.has(arg.parameterKey))
  .map(arg => [arg.arg, arg.parameterKey!] as const));

export const bezierLocalArgumentParameter = (sourceName: string) => bezierSlots.get(sourceName);

export const parseBezierLocalArgumentExpression = (source: string, span = { start: 0, end: source.length }) =>
  parseScalarExpression(source, span, { allowLocalArgumentReference: true });

export const containsCallLocalArgument = (parsed: ReturnType<typeof parseScalarExpression>): boolean =>
  parsed.ast !== null
    ? collectScalarExpressionReferences(parsed.ast, { includeCallLocalArguments: true })
      .some(reference => reference.callLocalArgument)
    : parsed.diagnostics.some(diagnostic => diagnostic.code === "local-argument-nested-call");
