import type { DslSpan } from "./dslTypes";

/** The parser/resolver chooses the failure and physical owner. These small
 * constructors keep its stable code, presentation parameters and logical
 * token together, without using display text to infer the failure. */
const unknownNameDiagnostic = <Code extends string, Parameters extends Readonly<Record<string, string>>>(
  code: Code, span: DslSpan, message: string, parameters: Parameters
) => ({ code, span, message, presentation: { key: `diagnostic.${code}`, parameters } });

export const unknownTypeDiagnostic = (type: string, span: DslSpan, message: string) =>
  unknownNameDiagnostic("unknown-type", span, message, { type });

export const unknownConstructionDiagnostic = (
  category: string, construction: string, span: DslSpan, message: string, candidates?: string
) => unknownNameDiagnostic("unknown-construction", span, message,
  { category, construction, ...(candidates !== undefined ? { candidates } : {}) });

export const unknownConstructionArgumentDiagnostic = (
  construction: string, argument: string, candidates: readonly string[], span: DslSpan, message: string
) => unknownNameDiagnostic("unknown-construction-argument", span, message,
  { construction, argument, candidates: candidates.join(", ") });
