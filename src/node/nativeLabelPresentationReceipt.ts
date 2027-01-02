import { matchesTextLayoutReceipt, type LabelFontIdentity, type LabelPresentation, type LabelTextReceipt } from "../geometry/labelFontPresentation";

export const LABEL_PREVIEW_POLICY = "native-label-preview-v1" as const;
export const LABEL_PREVIEW_MAX_REQUEST_BYTES = 65_536;
export const LABEL_PREVIEW_MAX_REPLY_BYTES = 2 * 1024 * 1024;
export const LABEL_PREVIEW_MAX_TEXTS = 64;
export type NativeLabelPreviewRequest = Readonly<{
  kind: "preview-text-v1";
  texts: readonly string[];
  expectedFace?: LabelFontIdentity;
}>;
export type NativeLabelPreviewPayload = Readonly<{
  kind: "preview-text-v1";
  policy: typeof LABEL_PREVIEW_POLICY;
  qualification: "session-pinned";
  presentation: LabelPresentation & { readonly face: LabelFontIdentity; readonly error: null; readonly numericProjectionSafe: boolean };
}>;
const record = (value: unknown, keys: readonly string[]): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value) &&
  Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
const dense = (value: unknown): value is unknown[] =>
  Array.isArray(value) && Object.keys(value).length === value.length && Object.keys(value).every((key,index)=>key===String(index));
const strings = (value: unknown): value is string[] => dense(value) && value.every(item => typeof item === "string");
export const validLabelPreviewTexts = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.length <= LABEL_PREVIEW_MAX_TEXTS && strings(value) &&
  value.every(text => Buffer.byteLength(text) <= LABEL_PREVIEW_MAX_REQUEST_BYTES && Buffer.from(text).toString("utf8") === text);
const validFace = (value: unknown): value is LabelFontIdentity =>
  record(value, ["family", "postScriptName", "fingerprint"]) &&
  typeof value.family === "string" && value.family.length > 0 &&
  typeof value.postScriptName === "string" && value.postScriptName.length > 0 &&
  typeof value.fingerprint === "string" && /^[0-9a-f]{64}$/u.test(value.fingerprint);
const textReceipt = (value: unknown): value is LabelTextReceipt =>
  record(value, ["text", "lines"]) && typeof value.text === "string" && dense(value.lines) &&
  value.lines.every(line => dense(line) && line.every(cluster =>
    record(cluster, ["text", "advancesEm"]) && typeof cluster.text === "string" && cluster.text.length > 0 &&
    dense(cluster.advancesEm) && cluster.advancesEm.every(advance => typeof advance === "number"))) &&
  value.lines.length === value.text.replace(/\r\n?/g, "\n").split("\n").length &&
  matchesTextLayoutReceipt(value.text, value as LabelTextReceipt);

const freeze = (value: unknown): void => {
  if (typeof value !== "object" || value === null) return;
  for (const item of Object.values(value)) freeze(item);
  Object.freeze(value);
};

/** Private wire admission only: exact selected strings/receipts and full
 * process-qualified face. Never produces an evaluation or export receipt. */
export function parseNativeLabelPreviewPayload(value: unknown, expectedTexts: readonly string[]): NativeLabelPreviewPayload | undefined {
  if (!record(value, ["kind", "policy", "qualification", "presentation"]) ||
      value.kind !== "preview-text-v1" || value.policy !== LABEL_PREVIEW_POLICY || value.qualification !== "session-pinned") return;
  const p = value.presentation;
  if (!record(p, ["face","texts","unsupported","error","numericProjectionSafe"]) ||
      !validFace(p.face) || p.error !== null || typeof p.numericProjectionSafe !== "boolean" ||
      !dense(p.texts) || !p.texts.every(textReceipt) || !strings(p.unsupported)) return;
  const expected = new Set(expectedTexts);
  for (const text of [...p.texts.map(row => row.text), ...p.unsupported]) {
    if (!expected.delete(text)) return;
  }
  if (expected.size) return;
  freeze(value);
  return value as unknown as NativeLabelPreviewPayload;
}
