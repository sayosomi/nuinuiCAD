import type { CompiledDslDocument, DslDiagnostic } from "@nuinuicad/nui-language";

const normalizedSourceFor = (sourceText: string): string =>
  sourceText.replace(/\r\n/g, "\n");

export const outputPreviewPhysicalSpanFor = (
  sourceText: string,
  currentSourceRevision: number | null,
  range: { from: number; to: number } | null
): { sourceRevision: number; segments: readonly { from: number; to: number }[] } | null => {
  if (currentSourceRevision === null || !range) return null;
  const normalizedSource = normalizedSourceFor(sourceText);
  if (
    !Number.isSafeInteger(currentSourceRevision) ||
    currentSourceRevision < 0 ||
    !Number.isInteger(range.from) ||
    !Number.isInteger(range.to) ||
    range.from < 0 ||
    range.to <= range.from ||
    range.to > normalizedSource.length
  ) return null;
  return { sourceRevision: currentSourceRevision, segments: [{ ...range }] };
};

export const outputPreviewLayoutSourceRangeFor = (
  sourceText: string,
  currentSourceRevision: number | null,
  compiled: Pick<CompiledDslDocument, "spans" | "statements" | "statementMap">,
  layoutId: string
): { from: number; to: number } | null => {
  if (currentSourceRevision === null || !Number.isSafeInteger(currentSourceRevision) || currentSourceRevision < 0) return null;
  const normalizedSource = normalizedSourceFor(sourceText);
  if (compiled.spans.sourceMap.source !== normalizedSource ||
      compiled.spans.sourceMap.sourceRevision !== currentSourceRevision ||
      compiled.statementMap?.sourceRevision !== currentSourceRevision) return null;
  const layout = compiled.statementMap.byKey.get(`layout:${layoutId}`);
  if (!layout || layout.kind !== "layout" || layout.sourceRevision !== currentSourceRevision) return null;
  const statement = compiled.statements[layout.statementIndex];
  const range = statement?.documentRange;
  if (!statement || statement.kind !== "layout" || statement.sourceRevision !== currentSourceRevision ||
      range.sourceRevision !== currentSourceRevision || !Number.isInteger(range.from) ||
      !Number.isInteger(range.to) || range.from < 0 || range.to <= range.from ||
      range.to > normalizedSource.length) return null;
  return { from: range.from, to: range.to };
};

export const outputPreviewDiagnosticSourceRangeFor = (
  sourceText: string,
  currentSourceRevision: number | null,
  diagnostic: DslDiagnostic | undefined
): { from: number; to: number } | null => {
  if (!diagnostic) return null;

  const navigationTarget = diagnostic.navigationTarget;
  const physicalSpan = navigationTarget?.kind === "sourceSpan"
    ? navigationTarget.physicalSpan
    : diagnostic.physicalSpan;

  if (
    !physicalSpan ||
    currentSourceRevision === null ||
    physicalSpan.sourceRevision !== currentSourceRevision ||
    physicalSpan.segments.length !== 1
  ) return null;

  const segment = physicalSpan.segments[0];
  return outputPreviewPhysicalSpanFor(sourceText, currentSourceRevision, segment)?.segments[0] ?? null;
};
