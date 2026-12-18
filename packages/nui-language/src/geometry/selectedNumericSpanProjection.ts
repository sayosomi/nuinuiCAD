type NumericSpan = { start: number; end: number };
type NumericReplacement = NumericSpan & { replacementLength: number };

const isBoundary = (text: string, offset: number) => {
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > text.length) return false;
  const before = text.charCodeAt(offset - 1);
  const after = text.charCodeAt(offset);
  return !(before >= 0xd800 && before <= 0xdbff && after >= 0xdc00 && after <= 0xdfff);
};

/** Only for opt-in inspection. Edits come from actual ordered normalization
 * or splice events; unchanged slices are verified, never searched or diffed. */
export const createSelectedNumericSpanProjection = (
  input: string,
  output: string,
  edits: readonly NumericReplacement[]
) => {
  const ordered = [...edits].sort((a, b) => a.start - b.start);
  const intervals: { before: NumericSpan; after: NumericSpan }[] = [];
  let inputCursor = 0;
  let outputCursor = 0;
  for (const edit of ordered) {
    if (edit.start < inputCursor || edit.start >= edit.end ||
        !isBoundary(input, edit.start) || !isBoundary(input, edit.end) ||
        !Number.isSafeInteger(edit.replacementLength) || edit.replacementLength <= 0) return null;
    const afterStart = outputCursor + edit.start - inputCursor;
    const afterEnd = afterStart + edit.replacementLength;
    if (!isBoundary(output, afterStart) || !isBoundary(output, afterEnd) ||
        input.slice(inputCursor, edit.start) !== output.slice(outputCursor, afterStart)) return null;
    intervals.push({
      before: { start: edit.start, end: edit.end },
      after: { start: afterStart, end: afterEnd }
    });
    inputCursor = edit.end;
    outputCursor = afterEnd;
  }
  if (input.slice(inputCursor) !== output.slice(outputCursor)) return null;

  const map = (span: NumericSpan, reverse: boolean) => {
    const text = reverse ? output : input;
    if (span.start >= span.end || !isBoundary(text, span.start) || !isBoundary(text, span.end)) return null;
    const offset = (position: number) => {
      let shift = 0;
      for (const { before, after } of intervals) {
        const source = reverse ? after : before;
        const destination = reverse ? before : after;
        if (position <= source.start) break;
        if (position < source.end) return null;
        shift += destination.end - destination.start - (source.end - source.start);
      }
      return position + shift;
    };
    const start = offset(span.start);
    const end = offset(span.end);
    return start === null || end === null || start >= end ? null : { start, end };
  };
  return {
    project: (span: NumericSpan) => map(span, false),
    reverseProject: (span: NumericSpan) => map(span, true)
  };
};
