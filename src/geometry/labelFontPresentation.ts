/** Native presentation receipt. No installed font bytes or font file paths
 * are exposed to the Webview; source/evaluator geometry remains independent. */
export type LabelFontIdentity = Readonly<{ family: string; postScriptName: string; fingerprint: string }>;
export type LabelClusterReceipt = Readonly<{ text: string; advancesEm: readonly number[] }>;
export type LabelTextReceipt = Readonly<{ text: string; lines: readonly (readonly LabelClusterReceipt[])[] }>;
export type LabelPresentation = Readonly<{
  face: LabelFontIdentity | null;
  texts: readonly LabelTextReceipt[];
  unsupported: readonly string[];
  error: string | null;
  numericProjectionSafe?: boolean;
}>;
// Shared exact native receipt semantics. Wire consumers validate the
// descriptor/array shapes before using this same text and advance check.
export const matchesTextLayoutReceipt = (text: string, receipt: LabelTextReceipt): boolean =>
  receipt.text === text &&
  receipt.lines.map(line => line.map(cluster => cluster.text).join("")).join("\n") === text.replace(/\r\n?/g, "\n") &&
  !receipt.lines.some(line => line.some(c => c.advancesEm.length !== [...c.text].length ||
    c.advancesEm.some(a => ![0, 0.5, 1].includes(a))));

const receiptIndexes = new WeakMap<LabelPresentation, ReadonlyMap<string, LabelTextReceipt>>();
export const labelReceiptForText = (presentation: LabelPresentation | undefined, text: string): LabelTextReceipt | undefined => {
  if (!presentation) return undefined;
  let index = receiptIndexes.get(presentation);
  if (!index) {
    index = new Map(presentation.texts.map(receipt => [receipt.text, receipt]));
    receiptIndexes.set(presentation, index);
  }
  return index.get(text);
};

/** Joining guides contain only ASCII digits and uppercase alphabet letters,
 * included in the native face qualification matrix. The native exporter
 * verifies their actual selected-font advances once the pages are known. */
export const joiningLabelReceipt = (text: string): LabelTextReceipt =>
  ({ text, lines: [[...text].map(char => ({text: char, advancesEm: [0.5]}))] });

/** A Bezier live preview has no newly evaluated native whole-string receipt.
 * Only substitute decimal runs covered by the native independent-cell proof;
 * all other clusters must remain byte-identical and on their original bounds.
 * A static combining cluster straddling a changed run is not composable. */
export const labelReceiptForNumericProjection = (presentation: LabelPresentation | undefined, formal: string, projected: string): LabelTextReceipt | undefined => {
  const exact = labelReceiptForText(presentation, projected);
  if (exact) return exact;
  if (!presentation?.face || !presentation.numericProjectionSafe || presentation.unsupported.includes(projected)) return undefined;
  const original = labelReceiptForText(presentation, formal);
  if (!original) return undefined;
  const oldLines = formal.replace(/\r\n?/g, "\n").split("\n");
  const newLines = projected.replace(/\r\n?/g, "\n").split("\n");
  if (oldLines.length !== newLines.length || oldLines.length !== original.lines.length) return undefined;
  const lines: LabelClusterReceipt[][] = [];
  for (const [index, oldLine] of oldLines.entries()) {
    const oldParts = oldLine.split(/([0-9]+(?:\.[0-9]+)?)/);
    const newParts = newLines[index]!.split(/([0-9]+(?:\.[0-9]+)?)/);
    if (oldParts.length !== newParts.length) return undefined;
    const clusters = original.lines[index]!;
    let at = 0;
    const result: LabelClusterReceipt[] = [];
    for (const [i, oldPart] of oldParts.entries()) {
      const next = newParts[i]!;
      const start = at;
      let consumed = "";
      while (consumed.length < oldPart.length && at < clusters.length) consumed += clusters[at++]!.text;
      if (consumed !== oldPart) return undefined;
      const part = clusters.slice(start, at);
      if (oldPart === next) { result.push(...part); continue; }
      if (i % 2 === 0 || part.some(c => !/^[0-9.]$/.test(c.text) || c.advancesEm.length !== 1 || c.advancesEm[0] !== 0.5)) return undefined;
      result.push(...[...next].map(text => ({ text, advancesEm: [0.5] })));
    }
    if (at !== clusters.length) return undefined;
    lines.push(result);
  }
  return { text: projected, lines };
};
