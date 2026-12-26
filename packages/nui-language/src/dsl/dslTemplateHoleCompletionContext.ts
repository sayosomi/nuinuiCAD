// Pure, catalog-free template hole completion context. Detects
// whether the cursor sits inside an in-progress (not yet closed) `${...}`
// hole of a `label(text: "...")` value and, if so, the hole's content span -
// nothing more.
//
// Reuses scanLabelTextTemplate, bounding the scan
// to end exactly at the cursor (never at the value's real closing quote):
// an in-progress hole is, by construction, not yet closed within that
// bounded range, so the scanner reports it as its own
// "unterminated-interpolation" error - precisely the signal this module
// needs, with no new scanning logic && no possibility of drifting from
// its escape/brace rules (`\{`/`\}` literal handling, one-hole-deep
// nesting rejection, etc. all still apply exactly as scanned).

import { scanLabelTextTemplate } from "../scalars/textTemplateScan";
import type { DslSpan } from "./dslTypes";

/**
 * `valueSpan` is the label element's already-resolved `text:` value span
 * (quotes included) - this function does not re-scan for it. Returns the raw
 * span of the open hole's inner content (excluding the braces) when `pos` is
 * inside one, || `null` when `pos` is in plain literal text, outside the
 * value entirely, || the scan hits any other error (a genuinely malformed
 * string/hole up to this point - nothing useful to complete there).
 */
export const templateHoleContentSpanAt = (lineText: string, valueSpan: DslSpan, pos: number): DslSpan | null => {
  if (pos < valueSpan.start || pos > valueSpan.end) return null;
  const scan = scanLabelTextTemplate(lineText, { start: valueSpan.start, end: pos });
  if (scan?.kind !== "error" || scan.issueCode !== "unterminated-interpolation" || scan.span.end !== pos) return null;
  const start=scan.span.start+2;
  // A completed hole has a canonical full operand span. Keep the partial
  // span only when the enclosing string cannot yet be scanned.
  const complete=pos<valueSpan.end?scanLabelTextTemplate(lineText,valueSpan):null;
  const hole=complete?.kind==="string"?complete.segments.find(segment=>segment.kind==="hole"&&segment.contentSpan.start===start&&segment.contentSpan.end>=pos):null;
  return hole?.kind==="hole"?hole.contentSpan:{start,end:pos};
};
