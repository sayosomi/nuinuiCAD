import { createDslSemanticOccurrenceIndex, dslSemanticDeclarationRange, planDslRenameEditsResult } from "@nuinuicad/nui-language";
import { analyzeRename, applyLineSplices, buildExactRenameSplices, buildTextPatch, UnappliedTextPatchError, type RenameAnalysisRejected } from "@nuinuicad/nui-language/document";
import { shadowAssertEnabled } from "../document/shadowTextAssert";
import { sourceEditSession } from "../editor/sourceEditSession";
import { useCadDocumentStore } from "../state/cadDocumentStore";
import { useCadUiStore } from "../state/cadUiStore";
import type { ElementId } from "../types/geometry";
import { assertRenameBridgeCommit } from "./renameBridgeDevAssert";

const compositionError = "日本語入力の確定中はコマンドを実行できません。入力を確定してから再操作してください。";
const invalidSourceError = "DSLテキストにエラーまたは未解決参照があるため、リネームできません。エラーを修正してから再操作してください。";

const analysisError = (analysis: RenameAnalysisRejected) => {
  switch (analysis.reason) {
    case "same-scope-conflict":
      return `${analysis.detail.conflictingLine}行目の「${analysis.detail.conflictingElementName}」と同じ名前は使えません。`;
    case "resolution-change": {
      const first = analysis.detail.changes[0];
      return first
        ? `${first.line}行目の参照先が変わるため、リネームできません。`
        : "参照先が変わるため、リネームできません。";
    }
    case "invalid-name":
      return analysis.detail.message;
    case "target-not-found":
      return "リネーム対象の要素が見つかりません。";
    case "invalid-source":
    case "analysis-incomplete":
      return `リネームの安全性を確認できません: ${analysis.detail.message}`;
  }
};

const hasCleanCanonicalSource = () => {
  const document = useCadDocumentStore.getState();
  return document.docText === document.sourceText &&
    Boolean(document.doc.document && document.doc.statementMap) &&
    document.diagnostics.length === 0;
};

/**
 * Safely renames one compiled element through the existing model-to-text bridge.
 * This is intentionally not registered as a palette command until Phase 5g.
 */
export const renameElementWithPropagation = (elementId: ElementId, requestedName: string) => {
  if (sourceEditSession.flush("command") === "blocked-composition") {
    useCadUiStore.getState().setCommandErrorMessage(compositionError);
    return false;
  }
  if (!hasCleanCanonicalSource()) {
    useCadUiStore.getState().setCommandErrorMessage(invalidSourceError);
    return false;
  }

  const before = useCadDocumentStore.getState();
  const target = before.elements.find((element) => element.id === elementId);
  const authoredNamed = before.doc.stagedRootScalarReferenceRoles === true && Boolean(target?.name);
  // Authored property references live in canonical Source, not in the legacy
  // model serializer's logical references. Use the same exact rename plan as F2.
  const analysis = authoredNamed ? null : analyzeRename({
    sourceText: before.sourceText,
    compiled: before.doc,
    targetElementId: elementId,
    newName: requestedName
  });
  if (analysis?.verdict === "rejected") {
    useCadUiStore.getState().setCommandErrorMessage(analysisError(analysis));
    return false;
  }
  if (!target) {
    useCadUiStore.getState().setCommandErrorMessage("リネーム対象の要素が見つかりません。");
    return false;
  }
  if (analysis && analysis.newName === target.name) {
    useCadUiStore.getState().setCommandErrorMessage(null);
    return true;
  }

  const newName = analysis?.newName ?? requestedName.trim();
  let result;
  let expectedPatchedLines = analysis?.expectedPatchedLines ?? [];
  if (target.name) {
    const compiled = before.doc;
    const sourceRevision = compiled.spans.sourceMap.sourceRevision;
    const range = dslSemanticDeclarationRange(createDslSemanticOccurrenceIndex(compiled), { kind: "element", elementId });
    const plan = range && planDslRenameEditsResult({
      source: { normalizedSource: before.sourceText, sourceRevision },
      semantic: { sourceRevision, compiled }
    }, range.from, newName);
    if (!plan || plan.status !== "ok") {
      const rejection = plan?.rejection;
      let message = "リネームを安全に適用できません。";
      if (rejection?.reason === "reference-resolution-change") {
        const line = rejection.family === "element" ? rejection.line : undefined;
        message = `${line ? `${line}行目の` : ""}参照先が変わるため、リネームできません。`;
      } else if (authoredNamed && rejection?.reason === "invalid-name") {
        message = rejection.message;
      } else if (authoredNamed && rejection?.reason === "same-scope-collision") {
        const line = rejection.conflictingLine;
        message = `${line ? `${line}行目の` : ""}「${rejection.conflictingName}」と同じ名前は使えません。`;
      }
      useCadUiStore.getState().setCommandErrorMessage(message);
      return false;
    }
    const exact = buildExactRenameSplices(before.sourceText, plan.plan.edits);
    if (!exact.ok) {
      useCadUiStore.getState().setCommandErrorMessage("リネームを安全に適用できません。");
      return false;
    }
    if (exact.splices.length === 0) {
      useCadUiStore.getState().setCommandErrorMessage(null);
      return true;
    }
    const elements = before.elements.map(element => element.id === elementId ? { ...element, name: newName } : element);
    let modelSplices;
    try {
      modelSplices = buildTextPatch({ old: compiled, newDocument: { ...compiled.document, elements } });
    } catch (error) {
      if (!authoredNamed || !(error instanceof UnappliedTextPatchError)) throw error;
      // An exact authored plan does not require a model projection.
    }
    if (modelSplices && applyLineSplices(before.sourceText, modelSplices) ===
      applyLineSplices(before.sourceText, exact.splices)) {
      if (authoredNamed) {
        expectedPatchedLines = modelSplices.flatMap(splice =>
          Array.from({ length: splice.endLine - splice.startLine + 1 }, (_, index) => splice.startLine + index));
      }
      result = before.commitLineSplices(modelSplices);
    } else {
      expectedPatchedLines = exact.splices.map(splice => splice.startLine);
      result = before.commitLineSplices(exact.splices);
    }
  } else {
    const elements = before.elements.map(element => element.id === elementId ? { ...element, name: newName } : element);
    result = before.commitDocumentChange({ elements });
  }
  if (result.status === "rejected") {
    return false;
  }
  if (result.status === "applied" && shadowAssertEnabled) {
    const after = useCadDocumentStore.getState();
    assertRenameBridgeCommit({
      before: before.doc,
      after: after.doc,
      expectedPatchedLines,
      beforeSourceRevision: before.sourceRevision,
      afterSourceRevision: after.sourceRevision,
      sourceUpdate: after.sourceUpdate
    });
  }

  useCadUiStore.getState().setCommandErrorMessage(null);
  return true;
};
