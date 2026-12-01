import type { CompiledDslDocument, DslDiagnostic } from "@nuinuicad/nui-language";

const normalizedSourceFor = (sourceText: string): string =>
  sourceText.replace(/\r\n/g, "\n");

const canonicalIdentityValueFor = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(canonicalIdentityValueFor);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => [key, canonicalIdentityValueFor(item)]));
  }
  return value;
};

const outputPreviewSourceDiagnosticIdentityPayloadFor = (diagnostic: unknown): string => {
  const value = diagnostic && typeof diagnostic === "object"
    ? diagnostic as Record<string, unknown>
    : {};
  const presentation = value.presentation;
  const identity = {
    severity: value.severity,
    ...(value.code === undefined ? {} : { code: value.code }),
    ...(presentation === undefined ? {} : { presentation: canonicalIdentityValueFor(presentation) }),
    ...(presentation === undefined && typeof value.message === "string" ? { message: value.message } : {})
  };
  return JSON.stringify(identity);
};

export const outputPreviewSourceDiagnosticIdentityFor = (
  documentUri: string,
  sourceRevision: number,
  diagnostic: unknown
): string => JSON.stringify([
  documentUri,
  sourceRevision,
  JSON.parse(outputPreviewSourceDiagnosticIdentityPayloadFor(diagnostic)) as unknown
]);

/**
 * Compares a Webview diagnostic identity to current Host diagnostic content
 * while keeping the two independently allocated source revision domains
 * explicit. The supplied identity must still be bound to the acknowledged
 * Webview revision and document URI.
 */
export const outputPreviewSourceDiagnosticIdentityMatchesFor = (
  documentUri: string,
  webviewSourceRevision: number,
  diagnosticIdentity: string,
  hostDiagnostic: unknown
): boolean => {
  if (!Number.isSafeInteger(webviewSourceRevision) || webviewSourceRevision < 0) return false;
  try {
    const identity = JSON.parse(diagnosticIdentity) as unknown;
    return Array.isArray(identity) && identity.length === 3 &&
      identity[0] === documentUri && identity[1] === webviewSourceRevision &&
      JSON.stringify(canonicalIdentityValueFor(identity[2])) ===
        JSON.stringify(canonicalIdentityValueFor(JSON.parse(
          outputPreviewSourceDiagnosticIdentityPayloadFor(hostDiagnostic)
        ) as unknown));
  } catch {
    return false;
  }
};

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
