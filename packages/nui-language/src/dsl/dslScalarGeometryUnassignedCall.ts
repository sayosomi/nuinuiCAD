import { BUILTIN_FUNCTIONS } from "../scalars/builtinFunctions";
import { matchingDslDelimiter, scanCallArgs } from "./dslArgScanner";

export const isUnassignedScalarGeometryName = (value: string) => /^[\p{ID_Start}_][\p{ID_Continue}]*$/u.test(value);

/** Shape and source ranges only. The caller proves the owner, marker and retained bindings. */
export const scanUnassignedScalarGeometryCall = (source: string, requiredBuiltin?: "distance") => {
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
    const geometryInterface = signature.parameters[ordinal]?.type;
    if (geometryInterface !== "point" && geometryInterface !== "path") return null;
    operands.push({ arg, ordinal, geometryInterface });
  }
  return operands;
};
