import type { AutomationDocumentState } from "./document/automationDocument";
import type { DslDiagnostic, DslDiagnosticPresentation } from "./dsl/dslTypes";

export type NuiDiagnosticPosition = {
  line: number;
  character: number;
};

export type NuiDiagnosticRange = {
  start: NuiDiagnosticPosition;
  end: NuiDiagnosticPosition;
};

export type NuiDiagnosticRelatedInformation = {
  message: string;
  range: NuiDiagnosticRange;
  presentation?: DslDiagnosticPresentation;
};

/** Host-neutral diagnostic projection. Ranges use normalized-LF UTF-16 offsets. */
export type NuiDiagnostic = {
  severity: DslDiagnostic["severity"];
  message: string;
  presentation?: DslDiagnosticPresentation;
  /** A separately localized suffix, such as the typo suggestion hint. */
  suffixPresentation?: DslDiagnosticPresentation;
  range: NuiDiagnosticRange;
  relatedInformation?: readonly NuiDiagnosticRelatedInformation[];
  code?: string;
  source: "nuinuiCAD";
};

type LineIndex = {
  starts: readonly number[];
  ends: readonly number[];
};

const normalizedSourceFor = (sourceText: string): string => sourceText.replace(/\r\n/g, "\n");

const lineIndexFor = (normalizedSource: string): LineIndex => {
  const starts = [0];
  const ends: number[] = [];
  for (let index = 0; index < normalizedSource.length; index += 1) {
    if (normalizedSource[index] !== "\n") continue;
    ends.push(index);
    starts.push(index + 1);
  }
  ends.push(normalizedSource.length);
  return { starts, ends };
};

const positionAt = (index: LineIndex, offset: number): NuiDiagnosticPosition | null => {
  if (!Number.isInteger(offset) || offset < 0 || offset > index.ends.at(-1)!) return null;

  let low = 0;
  let high = index.starts.length - 1;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    if (index.starts[middle]! > offset) high = middle - 1;
    else low = middle + 1;
  }
  const line = Math.max(0, high);
  return { line, character: offset - index.starts[line]! };
};

const rangeForSegment = (
  index: LineIndex,
  normalizedSource: string,
  segment: { from: number; to: number }
): NuiDiagnosticRange | null => {
  if (
    !Number.isInteger(segment.from) ||
    !Number.isInteger(segment.to) ||
    segment.from < 0 ||
    segment.to < segment.from ||
    segment.to > normalizedSource.length
  ) return null;
  const start = positionAt(index, segment.from);
  const end = positionAt(index, segment.to);
  return start && end ? { start, end } : null;
};

const rangeForPhysicalSpan = (
  index: LineIndex,
  normalizedSource: string,
  physicalSpan: NonNullable<DslDiagnostic["physicalSpan"]>
): NuiDiagnosticRange | null => {
  for (const segment of physicalSpan.segments) {
    const range = rangeForSegment(index, normalizedSource, segment);
    if (range) return range;
  }
  return null;
};

const rangeForLegacyPosition = (
  index: LineIndex,
  line: number,
  column: number
): NuiDiagnosticRange | null => {
  if (!Number.isInteger(line) || !Number.isInteger(column) || line < 1 || column < 1) return null;
  const lineIndex = line - 1;
  const lineStart = index.starts[lineIndex];
  const lineEnd = index.ends[lineIndex];
  if (lineStart === undefined || lineEnd === undefined) return null;

  const from = lineStart + column - 1;
  if (from < lineStart || from > lineEnd) return null;
  const to = Math.min(from + 1, lineEnd);
  const start = positionAt(index, from);
  const end = positionAt(index, to);
  return start && end ? { start, end } : null;
};

const projectNuiDiagnostic = (
  normalizedSource: string,
  index: LineIndex,
  diagnostic: DslDiagnostic
): NuiDiagnostic | null => {
  const segments = diagnostic.physicalSpan?.segments ?? [];
  let range: NuiDiagnosticRange | null = null;

  if (segments.length === 1) range = rangeForSegment(index, normalizedSource, segments[0]!);
  if (!range && diagnostic.exactSpanOnly) {
    for (const segment of segments) {
      range = rangeForSegment(index, normalizedSource, segment);
      if (range) break;
    }
    if (!range) return null;
  }
  if (!range) range = rangeForLegacyPosition(index, diagnostic.line, diagnostic.column);
  if (!range) return null;

  const relatedInformation = (diagnostic.relatedInformation ?? [])
    .map((related) => {
      const relatedRange = rangeForPhysicalSpan(index, normalizedSource, related.physicalSpan);
      return relatedRange
        ? {
            message: related.message,
            range: relatedRange,
            ...(related.presentation ? { presentation: related.presentation } : {})
          }
        : null;
    })
    .filter((related): related is NuiDiagnosticRelatedInformation => related !== null);

  return {
    severity: diagnostic.severity,
    message: diagnostic.message,
    ...(diagnostic.presentation ? { presentation: diagnostic.presentation } : {}),
    range,
    ...(relatedInformation.length === 0 ? {} : { relatedInformation }),
    ...(diagnostic.code === undefined ? {} : { code: diagnostic.code }),
    source: "nuinuiCAD"
  };
};

/** One normalized source index for local and document-qualified diagnostic
 * projections. Callers must separately prove the document identity/revision. */
export const createNuiDiagnosticSourceProjection = (sourceText: string) => {
  const source = normalizedSourceFor(sourceText);
  const index = lineIndexFor(source);
  const offsetAt = (position: NuiDiagnosticPosition): number | null => {
    if (!Number.isInteger(position.line) || !Number.isInteger(position.character) ||
        position.line < 0 || position.character < 0) return null;
    const start = index.starts[position.line];
    const end = index.ends[position.line];
    if (start === undefined || end === undefined || position.character > end - start) return null;
    return start + position.character;
  };
  return {
    fromOffsets: (span: { from: number; to: number }): NuiDiagnosticRange | null =>
      rangeForSegment(index, source, span),
    toOffsets: (range: NuiDiagnosticRange): { from: number; to: number } | null => {
      const from = offsetAt(range.start);
      const to = offsetAt(range.end);
      return from === null || to === null || to < from ? null : { from, to };
    },
    toDiagnostic: (diagnostic: DslDiagnostic): NuiDiagnostic | null =>
      projectNuiDiagnostic(source, index, diagnostic),
    toOwnedDiagnostic: (diagnostic: DslDiagnostic, sourceRevision: number): NuiDiagnostic | null => {
      if ((diagnostic.sourceRevision !== undefined && diagnostic.sourceRevision !== sourceRevision) ||
          (diagnostic.physicalSpan && diagnostic.physicalSpan.sourceRevision !== sourceRevision)) return null;
      return projectNuiDiagnostic(source, index, {
        ...diagnostic,
        relatedInformation: diagnostic.relatedInformation?.filter(related =>
          related.physicalSpan.sourceRevision === sourceRevision)
      });
    }
  };
};

export const toNuiDiagnostic = (
  sourceText: string,
  diagnostic: DslDiagnostic
): NuiDiagnostic | null => createNuiDiagnosticSourceProjection(sourceText).toDiagnostic(diagnostic);

export const nuiDiagnosticsFor = (
  sourceText: string,
  diagnostics: readonly DslDiagnostic[],
  bindingIssueDiagnostics: readonly DslDiagnostic[]
): NuiDiagnostic[] => {
  if (diagnostics.length === 0 && bindingIssueDiagnostics.length === 0) return [];
  const projection = createNuiDiagnosticSourceProjection(sourceText);
  return [...diagnostics, ...bindingIssueDiagnostics]
    .map(projection.toDiagnostic)
    .filter((diagnostic): diagnostic is NuiDiagnostic => diagnostic !== null);
};

export const nuiDiagnosticsForState = (
  sourceText: string,
  state: Pick<AutomationDocumentState, "diagnostics" | "bindingIssueDiagnostics">
): NuiDiagnostic[] => nuiDiagnosticsFor(sourceText, state.diagnostics, state.bindingIssueDiagnostics);
