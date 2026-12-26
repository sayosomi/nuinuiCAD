// Task 48: adapts BindingAnalysis.issues (Task 13's duplicate-binding/
// binding-cycle/self-initialization/undefined-binding/forward-binding-reference)
// into the same central DslDiagnostic shape the gutter/Problems popover/
// Quick Fix already consume, with an exact projected span reusing Task 48's
// shared exactPhysicalSpan helper - never a whole-statement span, never a
// second message implementation (formatBindingIssue is reused verbatim).
//
// Deliberately NOT merged into compileDslDocument's gating `diagnostics`
// array by this module's caller: see CompiledDslDocument.bindingIssueDiagnostics
// in dslDocument.ts for why (a BindingIssue-only document must keep
// compiling today's way - per-binding degradation, not whole-document
// failure).
import { exactPhysicalSpan, type DiagnosticSpanContext } from "../dsl/dslDiagnosticSpan";
import type { DslDiagnostic, DslStatement } from "../dsl/dslTypes";
import type { BindingAnalysis, BindingIssue } from "./bindingAnalysis";
import { formatBindingIssue } from "./bindingDiagnostics";

/** Adapt the same resolved failure for both non-gating runtime bindings and
 * validation-only source owners. The caller determines which diagnostic
 * stream owns the result; this does not change compilation eligibility. */
export const bindingIssueDiagnosticAt = (
  bindingAnalysis: BindingAnalysis, issue: BindingIssue,
  statement: DslStatement | undefined, spans: DiagnosticSpanContext
): DslDiagnostic => {
  const formatted = formatBindingIssue(bindingAnalysis, issue);
  const binding = bindingAnalysis.catalog.bindingsById.get(issue.bindingId);
  const physicalSpan = statement && issue.span ? exactPhysicalSpan(spans, statement, issue.span) : null;
  // A cycle may fall back to an actual reference span when the declaration
  // has none. Reference-origin issues always navigate to their own marker.
  const pointsAtOwnDeclaration = issue.origin.kind === "declaration" &&
    issue.span !== null && binding?.nameSpan === issue.span;
  const navigationTarget = pointsAtOwnDeclaration
    ? ({ kind: "binding" as const, bindingId: issue.bindingId })
    : physicalSpan
      ? ({ kind: "sourceSpan" as const, physicalSpan })
      : undefined;
  const name = binding?.name ?? issue.bindingId;
  const parameters: Readonly<Record<string, string>> = issue.code === "binding-cycle"
    ? { name, cycle: issue.relatedBindingIds.map((id) => bindingAnalysis.catalog.bindingsById.get(id)?.name ?? id).join(" → ") }
    : { name, referencedName: issue.origin.kind === "reference" ? issue.origin.reference.name : name };
  return {
    severity: "error",
    line: statement?.line ?? 1,
    column: (issue.span?.start ?? 0) + 1,
    code: issue.code,
    message: formatted.message,
    presentation: { key: `diagnostic.${issue.code}`, parameters },
    exactSpanOnly: true,
    ...(physicalSpan ? { physicalSpan } : {}),
    bindingId: issue.bindingId,
    ...(navigationTarget ? { navigationTarget } : {})
  };
};

export const bindingIssuesToDiagnostics = (
  bindingAnalysis: BindingAnalysis,
  statements: readonly DslStatement[],
  spans: DiagnosticSpanContext
): readonly DslDiagnostic[] =>
  // The normal binding analyzer has already established deterministic order.
  bindingAnalysis.issues.map(issue => {
    const binding = bindingAnalysis.catalog.bindingsById.get(issue.bindingId);
    return bindingIssueDiagnosticAt(bindingAnalysis, issue, binding ? statements[binding.statementIndex] : undefined, spans);
  });
