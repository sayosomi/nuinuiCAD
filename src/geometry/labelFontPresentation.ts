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
}>;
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
