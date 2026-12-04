import type { CompileDslContext, DslDiagnostic } from "./dslTypes";

// Private to the two compiler passes. Diagnostics keep their public shape;
// identity here proves who emitted them, not what their code or text says.
export const independentCompilerDiagnostics = Symbol("independentCompilerDiagnostics");

export type IndependentDiagnosticContext = CompileDslContext & {
  [independentCompilerDiagnostics]?: Set<DslDiagnostic>;
};
