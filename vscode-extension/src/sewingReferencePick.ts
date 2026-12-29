import * as vscode from "vscode";
import { sewingPickOptions, type DslReferencePickTarget } from "@nuinuicad/nui-language";
import type {
  VscodeMultiDocumentHost,
  VscodeMultiDocumentLanguageSemanticSnapshot,
} from "./multiDocumentHost";
import { nativeShowQuickPick } from "./nativeQuickInput";
import { referencePickTranslatorFor } from "./referencePickLocalization";
import { vscodeRangeForNormalized } from "./sourceOffsetAdapter";

/** A seam, material or scalar has no drawable of its own. Pick its
 * compiler-proven name using the same command and graph edit verifier. */
export async function pickSewingValue(
  editor: vscode.TextEditor,
  target: DslReferencePickTarget,
  semantic: VscodeMultiDocumentLanguageSemanticSnapshot,
  host: VscodeMultiDocumentHost,
  current: () => boolean,
  language: string
) {
  const slot = target.sewing;
  if (!slot || !current()) return;
  const direct = slot.role === "geometry" || slot.role === "point";
  const options = sewingPickOptions(semantic.compiled, target);
  if (direct && !options.length) return "canvas";
  const canvas = direct || slot.role === "order" || options.some((o) => o.geometry?.length);
  if (
    (slot.role === "outline" || slot.role === "internal" || slot.role === "marks") &&
    canvas &&
    options.every((o) => o.geometry?.length)
  )
    return "canvas";
  const translate = referencePickTranslatorFor(language);
  if (!options.length) {
    void vscode.window.showInformationMessage(translate("referencePick.noSewingValues"));
    return;
  }
  const items = options.map((o) => ({ label: o.text, canvas: false }));
  if (canvas) items.unshift({ label: translate("referencePick.sewingCanvas"), canvas: true });
  const picked = await nativeShowQuickPick(items, { placeHolder: slot.key });
  if (!picked || !current()) return;
  if (canvas && picked.canvas) return "canvas";
  const replacement = picked.label;
  if (!options.some((o) => o.text === replacement)) return;
  const { document } = editor;
  const { range } = target;
  if (semantic.sourceText.slice(range.from, range.to) === replacement) return;
  let valid: (() => boolean) | undefined;
  const verified = await host.verifyCompletedReferencePickAuthoringEdit(
    document,
    { range, replacement },
    "sewing",
    (fence) => {
      valid = fence;
    }
  );
  if (!current()) return;
  if (!verified || !valid?.()) {
    void vscode.window.showErrorMessage(translate("referencePick.confirmGraphChanged"));
    return;
  }
  const editRange = vscodeRangeForNormalized(document, document.getText(), range);
  if (
    !(await editor.edit((builder) => builder.replace(editRange, replacement), {
      undoStopBefore: true,
      undoStopAfter: true,
    }))
  )
    void vscode.window.showErrorMessage(translate("referencePick.confirmWriteFailed"));
}
