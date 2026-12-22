import { geometryReferenceRoleForBuiltinParameter } from "./dslGeometryReferenceRole";
import { BUILTIN_FUNCTIONS } from "../scalars/builtinFunctions";
import { exactPhysicalSpan, type DiagnosticSpanContext } from "./dslDiagnosticSpan";
import type { DslSpan, DslStatement } from "./dslTypes";
import { matchingDslDelimiter, scanCallArgs } from "./dslArgScanner";

export const isUnassignedScalarGeometryName = (value: string) => /^[\p{ID_Start}_][\p{ID_Continue}]*$/u.test(value);

/** Shape and source ranges only. The caller proves the owner, marker and retained bindings. */
export const scanMeasurementGeometryOperands = (source: string, requiredBuiltin?: "distance") => {
  const open = /^(angle|pathDistance|distance)\s*\(/u.exec(source);
  if (!open || (requiredBuiltin ? open[1] !== requiredBuiltin : open[1] === "distance")) return null;
  const close = matchingDslDelimiter(source, open[0].length - 1);
  if (close !== source.length - 1) return null;
  const { args, errors } = scanCallArgs(source, { start: open[0].length, end: close });
  const builtin = open[1] === "distance" ? "distance" : open[1] === "pathDistance" ? "pathDistance" : "angle";
  const signatures = BUILTIN_FUNCTIONS.get(builtin)?.signatures;
  const signature = signatures?.[0];
  if (errors.length || signatures?.length !== 1 || !signature || args.length !== signature.parameters.length) return null;
  const operands: { arg: typeof args[number]; ordinal: number; geometryInterface: "point" | "path" }[] = [];
  const seen = new Set<number>();
  for (const [indexInSource, arg] of args.entries()) {
    const ordinal = signature.callingStyle === "named"
      ? signature.parameters.findIndex(parameter => parameter.name === arg.key)
      : arg.key === null ? indexInSource : -1;
    if (ordinal < 0 || seen.has(ordinal) || arg.optionalSpan) return null;
    seen.add(ordinal);
    const parameter = signature.parameters[ordinal];
    const role = parameter && geometryReferenceRoleForBuiltinParameter(parameter.type);
    if (!role || role.role !== "geometry" || role.multiplicity !== "single" || role.optional ||
        role.expectedGeometryInterface === "line") return null;
    const geometryInterface = role.expectedGeometryInterface;
    operands.push({ arg, ordinal, geometryInterface });
  }
  return operands;
};

/** Project the same signature operand whether it contains a marker or a
 * value. The canonical parser substatement, not a re-parsed enclosing line
 * (including export tables), owns the initializer and its physical range.
 * This is source evidence only: a caller still proves candidacy and commit.
 */
export const scalarGeometryCallOperandSlot = (
  spans: DiagnosticSpanContext,
  statement: DslStatement,
  initializer: DslSpan,
  expression: string,
  operand: NonNullable<ReturnType<typeof scanMeasurementGeometryOperands>>[number]
) => {
  const logical = spans.logicalStatementByRangeFrom.get(statement.documentRange.from);
  if (!logical || statement.sourceRevision !== spans.sourceMap.sourceRevision ||
      logical.range.sourceRevision !== spans.sourceMap.sourceRevision || logical.range.to !== statement.documentRange.to ||
      logical.logicalText.slice(initializer.start, initializer.end) !== expression ||
      operand.arg.valueSpan.start < 0 || operand.arg.valueSpan.end > expression.length) return null;
  const logicalSpan = { start: initializer.start + operand.arg.valueSpan.start, end: initializer.start + operand.arg.valueSpan.end };
  const physicalSpan = exactPhysicalSpan(spans, statement, logicalSpan);
  const range = physicalSpan?.segments[0];
  if (!physicalSpan || physicalSpan.sourceRevision !== spans.sourceMap.sourceRevision ||
      physicalSpan.segments.length !== 1 || !range ||
      spans.sourceMap.source.slice(range.from, range.to) !== operand.arg.value) return null;
  return { logicalSpan, physicalSpan, range, geometryInterface: operand.geometryInterface, role: "geometry" as const };
};
