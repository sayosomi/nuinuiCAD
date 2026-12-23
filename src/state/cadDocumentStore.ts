import { measureNativeReleaseWork } from "../performance/nativeCanvasReleaseWebviewTiming";
import { create } from "zustand";
import { NEW_DOCUMENT_DSL_MAJOR_VERSION, type DslDocumentData } from "@nuinuicad/nui-language";
import type {
  CompiledDslDocument,
  DslDiagnostic } from "@nuinuicad/nui-language";
import type { TypedDependencyGraph } from "@nuinuicad/nui-language";
import {
  applyLineSplices,
  commitLineSplicePatch,
  commitModelBridge,
  compileCanonicalText,
  compileFreshCanonicalText,
  regenerateCanonicalFromModel,
  type CanonicalDocumentValue,
  type LastGoodDslDocument,
  type LineSplicePatchOptions,
  type TextCompileResult
} from "@nuinuicad/nui-language/document";
import { assertReconcileSane,
  assertShadowEquivalent,
  shadowAssertEnabled } from "../document/shadowTextAssert";
import { initialGroupFoldForLoadedDocument } from "@nuinuicad/nui-language";
import type { LineSplice } from "@nuinuicad/nui-language/document";
import type { SourceUpdate } from "../editor/sourceEditorTypes";
import { normalizeSourceTextForEditor } from "../editor/sourceTextFormat";
import { sourceEditSession } from "../editor/sourceEditSession";
import {
  beginPreviewMutation,
  beginSourceChange,
  bindElementsToActiveSample,
  measureCompile
} from "../performance/benchmarkInstrumentation";
import type {
  CadElement,
  DrawingModifierDefinition,
  ElementId,
  Layout,
  PrintOutput,
  SvgOutput,
} from "../types/geometry";
import { canvasSelectionMemberId, orderedCanvasSelection, useCadUiStore, type CadElementSelection, type CadSelectionSubject } from "./cadUiStore";

export type SelectionSnapshot = CadElementSelection;

export type TextSnapshot = {
  text: string;
  selection: SelectionSnapshot;
  selectionPast: SelectionSnapshot[];
  selectionFuture: SelectionSnapshot[];
  cursorLine: number | null;
};

export type DocumentMutationResult =
  | { status: "applied" | "noop" }
  | { status: "rejected"; reason: "pending-text" | "composition" | "invalid-change" };

export type CommitTextOrigin = "editor" | "file" | "test" | "bridge-internal" | "command";

export type CadDocumentState = {
  /** The only canonical document value. */
  sourceText: string;
  /** Monotonic notification sequence for source editor adapters. */
  sourceRevision: number;
  /** DSL source-map revision for the current source compilation attempt,
   * including fatal source text whose last-good document is retained. */
  currentSourceRevision: number;
  /** Exact-current authoring product, including fatal Source. Never a rendering fallback. */
  currentCompiled: CompiledDslDocument;
  /** Uses the exact current parser mode, even after a fatal source attempt. */
  stagedRootScalarReferenceRoles?: true;
  /** Metadata for the latest source revision. Subscribers receive every transition synchronously. */
  sourceUpdate: SourceUpdate;
  /** Last successful compile; never null. */
  doc: LastGoodDslDocument;
  /** Text represented by doc. A mismatch means sourceText currently has fatal diagnostics. */
  docText: string;
  /** Monotonic identity of the last-good compiled document. It is independent from
   * sourceRevision && remains stable while fatal sourceText keeps the prior document. */
  compiledDocumentRevision: number;
  /** Diagnostics for sourceText, including fatal diagnostics while doc remains last-good. */
  diagnostics: DslDiagnostic[];
  /** Task 48: BindingAnalysis.issues adapted to DslDiagnostic, for sourceText,
   * same current/fatal-inclusive lifecycle as `diagnostics` above. Kept
   * separate from `diagnostics` deliberately - see
   * CompiledDslDocument.bindingIssueDiagnostics for why it must never gate
   * compilation. Display surfaces (gutter, Problems popover) concatenate
   * both arrays themselves. */
  bindingIssueDiagnostics: readonly DslDiagnostic[];
  /** Static dependency graph for the current sourceText, including fatal compile attempts. */
  typedDependencyGraph?: TypedDependencyGraph;
  /** @deprecated Derived compatibility views. sourceText remains canonical. */
  elements: CadElement[];
  /** @deprecated Derived compatibility view. sourceText remains canonical. */
  transformationRecipes: NonNullable<DslDocumentData["transformationRecipes"]>;
  /** @deprecated Derived compatibility view. sourceText remains canonical. */
  modifiers?: DrawingModifierDefinition[];
  /** @deprecated Derived compatibility views. sourceText remains canonical. */
  layouts: Layout[];
  printOutputs: PrintOutput[];
  svgOutputs: SvgOutput[];
  /** @deprecated Derived compatibility views. sourceText remains canonical. */
  evaluationLimitIndex: number | undefined;
  previewElements: CadElement[] | null;
  /** Matching compiled metadata for a valid Source Editor preview. */
  previewCompiledDocument: LastGoodDslDocument | null;
  /** Evaluation divider paired with previewElements when a preview changes insertion order. */
  previewEvaluationLimitIndex: number | undefined | null;
  past: TextSnapshot[];
  future: TextSnapshot[];
  currentFilePath: string | null;
  /** sourceText at the last successful save/load; null means an unsaved import. */
  savedSourceText: string | null;
  dirtySinceSave: boolean;
  /** VS Code Canvas-only selection history inside the current source checkpoint. */
  selectionPast: SelectionSnapshot[];
  selectionFuture: SelectionSnapshot[];
  commitText: (
    nextText: string,
    origin: CommitTextOrigin,
    options?: { cursorLineAtBurstStart: number | null }
  ) => void;
  /** Ephemeral valid DSL projection used while a source-editor gesture is still uncommitted. */
  setSourceEditorPreviewText: (sourceText: string | null) => void;
  previewDocumentChange: (change: Partial<DslDocumentData>) => DocumentMutationResult;
  clearPreviewDocumentChange: () => void;
  commitDocumentChange: (change: Partial<DslDocumentData>) => DocumentMutationResult;
  /** Commits precomputed line splices directly (no element-model diff), tagged
   * "model-patch" so the Source Editor maps existing selection through the
   * change instead of resetting to a line-only cursor restore. Used by
   * non-element text mutations such as the typed binding rename command. */
  commitLineSplices: (
    splices: readonly LineSplice[],
    options?: LineSplicePatchOptions
  ) => DocumentMutationResult;
  /** Applies graph-proven line splices only while the exact canonical Source
   * text and store revision still match. This is used by VS Code's current
   * imported-Module Canvas projection when the local compile is fatal. */
  commitAuthoritativeSourceSplices: (
    expected: { sourceText: string; sourceRevision: number },
    splices: readonly LineSplice[],
    options?: { createdElementIds?: readonly ElementId[] }
  ) => DocumentMutationResult;
  /** Exact-offset root Source insertion guarded by the captured canonical text and revision. */
  commitAuthoritativeSourceInsertion: (
    expected: { sourceText: string; sourceRevision: number },
    offset: number,
    insertedText: string,
    options?: { createdElementIds?: readonly ElementId[] }
  ) => DocumentMutationResult;
  setElements: (elements: CadElement[]) => void;
  updateElement: (id: ElementId, patch: Partial<CadElement>) => void;
  replaceDocument: (document: DslDocumentData, filePath: string | null) => void;
  replaceTextDocument: (
    sourceText: string,
    options: { currentFilePath: string | null; dirtySinceSave: boolean; stagedRootScalarReferenceRoles?: true; namespaceTransition?: true }
  ) => void;
  markDocumentSaved: (filePath: string, savedSourceText: string) => void;
  recordCanvasSelection: (previousSelection: SelectionSnapshot) => void;
  undoCanvasSelection: () => boolean;
  redoCanvasSelection: () => boolean;
  reconcileAuthoritativeHistory: (
    sourceText: string,
    direction: "undo" | "redo",
    options?: { requireReset?: boolean }
  ) => "reconciled" | "reset";
  undo: () => void;
  redo: () => void;
};

const HISTORY_LIMIT = 200;
type DocumentCompatibilityView = Pick<
  CadDocumentState,
  | "elements"
  | "transformationRecipes"
  | "modifiers"
  | "doc"
  | "layouts"
  | "printOutputs"
  | "svgOutputs"
  | "evaluationLimitIndex"
>;

const documentOf = (state: DocumentCompatibilityView): DslDocumentData => ({
  elements: state.elements,
  transformationRecipes: state.transformationRecipes,
  modifiers: state.modifiers ?? [],
  sourceLayerDeclarations: state.doc.document.sourceLayerDeclarations,
  sourceLayerVisibilityValues: state.doc.document.sourceLayerVisibilityValues,
  sourceNamedLayerVisibilitySettings: state.doc.document.sourceNamedLayerVisibilitySettings,
  sourceDefaultLayerVisibilityLiteral: state.doc.document.sourceDefaultLayerVisibilityLiteral,
  sourceLayerMembershipsBySourceStatementId: state.doc.document.sourceLayerMembershipsBySourceStatementId,
  sourceLayerMembershipsByElementId: state.doc.document.sourceLayerMembershipsByElementId,
  requiresAuthoredSource: state.doc.document.requiresAuthoredSource,
  ...(state.doc.document.sourceStylePlacements ? { sourceStylePlacements: state.doc.document.sourceStylePlacements } : {}),
  layouts: state.layouts,
  printOutputs: state.printOutputs,
  svgOutputs: state.svgOutputs,
  evaluationLimitIndex: state.evaluationLimitIndex
});

const compatibilityViewMatchesDoc = (state: CadDocumentState) => {
  const document = state.doc.document;
  return state.elements === document.elements &&
    state.transformationRecipes === (document.transformationRecipes ?? []) &&
    state.modifiers === document.modifiers &&
    state.layouts === document.layouts &&
    state.printOutputs === document.printOutputs &&
    state.svgOutputs === document.svgOutputs &&
    state.evaluationLimitIndex === document.evaluationLimitIndex;
};

export const effectiveElements = (
  state: Pick<CadDocumentState, "elements" | "previewElements">
) => state.previewElements ?? state.elements;

/** Compiled metadata paired with a valid Source Editor element preview. */
export const effectiveCompiledDocument = (
  state: Pick<CadDocumentState, "doc" | "previewCompiledDocument">
) => state.previewCompiledDocument ?? state.doc;

/** Keeps preview-only insertion/removal evaluation semantics out of canonical document state. */
export const effectiveEvaluationLimitIndex = (
  state: Pick<CadDocumentState, "evaluationLimitIndex" | "previewEvaluationLimitIndex" | "previewElements">
): number | undefined => state.previewElements === null
  ? state.evaluationLimitIndex
  : state.previewEvaluationLimitIndex === null
    ? state.evaluationLimitIndex
    : state.previewEvaluationLimitIndex;

const clearedPreviewState = () => ({
  previewElements: null,
  previewCompiledDocument: null,
  previewEvaluationLimitIndex: null
});

const cloneSelection = (selection: SelectionSnapshot): SelectionSnapshot => ({
  selectedElementId: selection.selectedElementId,
  selectedElementIds: [...selection.selectedElementIds],
  selectionAnchorElementId: selection.selectionAnchorElementId,
  ...(selection.generatedSelection ? { generatedSelection: selection.generatedSelection } : {}),
  ...(selection.canvasMembers ? {
    canvasMembers: [...selection.canvasMembers],
    canvasPrimaryId: selection.canvasPrimaryId,
    canvasAnchorId: selection.canvasAnchorId
  } : {})
});

const selectionSnapshot = (selection: CadElementSelection & { selectionSubject?: CadSelectionSubject }): SelectionSnapshot =>
  cloneSelection({ ...selection, ...orderedCanvasSelection(selection) });

const selectionEqual = (left: SelectionSnapshot, right: SelectionSnapshot) =>
  left.canvasPrimaryId === right.canvasPrimaryId &&
  left.canvasAnchorId === right.canvasAnchorId &&
  (left.canvasMembers?.length ?? 0) === (right.canvasMembers?.length ?? 0) &&
  (left.canvasMembers?.every((member, index) => {
    const other = right.canvasMembers?.[index];
    return other?.kind === member.kind && canvasSelectionMemberId(other) === canvasSelectionMemberId(member) &&
      (member.kind !== "generated" || (other.kind === "generated" &&
        member.frame === other.frame && member.visibilityToken === other.visibilityToken));
  }) ?? true) &&
  left.selectedElementId === right.selectedElementId &&
  left.selectionAnchorElementId === right.selectionAnchorElementId &&
  left.selectedElementIds.length === right.selectedElementIds.length &&
  left.selectedElementIds.every((id, index) => id === right.selectedElementIds[index]);

const cloneSelectionHistory = (history: readonly SelectionSnapshot[]) => history.map(cloneSelection);

const appendSelectionPast = (past: SelectionSnapshot[], snapshot: SelectionSnapshot) =>
  [...past, cloneSelection(snapshot)].slice(-HISTORY_LIMIT);

const textSnapshot = (
  state: Pick<CadDocumentState, "sourceText">,
  selection: CadElementSelection & { sourceCursorLine: number | null },
  selectionPast: readonly SelectionSnapshot[] = [],
  selectionFuture: readonly SelectionSnapshot[] = []
): TextSnapshot => ({
  text: state.sourceText,
  selection: selectionSnapshot(selection),
  selectionPast: cloneSelectionHistory(selectionPast),
  selectionFuture: cloneSelectionHistory(selectionFuture),
  cursorLine: selection.sourceCursorLine
});

const appendPast = (past: TextSnapshot[], snapshot: TextSnapshot) =>
  [...past, snapshot].slice(-HISTORY_LIMIT);

const dirtyForText = (state: Pick<CadDocumentState, "savedSourceText">, text: string) =>
  state.savedSourceText !== text;

const canonicalFields = (value: CanonicalDocumentValue | TextCompileResult) => {
  const document = value.doc.document;
  const currentCompiled = "currentCompiled" in value ? value.currentCompiled : value.doc;
  return {
    sourceText: value.sourceText,
    currentCompiled,
    stagedRootScalarReferenceRoles: currentCompiled.stagedRootScalarReferenceRoles,
    currentSourceRevision: currentCompiled.spans.sourceMap.sourceRevision,
    doc: value.doc,
    docText: value.docText,
    diagnostics: value.diagnostics,
    bindingIssueDiagnostics: value.bindingIssueDiagnostics,
    typedDependencyGraph: value.typedDependencyGraph,
    elements: document.elements,
    transformationRecipes: document.transformationRecipes ?? [],
    modifiers: document.modifiers ?? [],
    layouts: document.layouts,
    printOutputs: document.printOutputs,
    svgOutputs: document.svgOutputs,
    evaluationLimitIndex: document.evaluationLimitIndex
  };
};

type RevisionSourceUpdateKind = "editor" | "model-patch" | "reset";

const sourceUpdateFields = (
  state: Pick<CadDocumentState, "sourceRevision">,
  kind: RevisionSourceUpdateKind,
  splices: readonly LineSplice[] = []
) => {
  const revision = state.sourceRevision + 1;
  const sourceUpdate: SourceUpdate =
    kind === "model-patch"
      ? { revision, kind, splices }
      : { revision, kind };
  return { sourceRevision: revision, sourceUpdate };
};

const canonicalRevisionFields = (
  state: Pick<CadDocumentState, "sourceRevision" | "compiledDocumentRevision" | "doc">,
  value: Pick<CanonicalDocumentValue, "sourceText" | "docText" | "doc">,
  kind: RevisionSourceUpdateKind,
  splices: readonly LineSplice[] = []
) => {
  const update = sourceUpdateFields(state, kind, splices);
  return {
    ...update,
    compiledDocumentRevision: value.doc === state.doc ? state.compiledDocumentRevision : state.compiledDocumentRevision + 1
  };
};

const documentFromChange = (
  state: CadDocumentState,
  change: Partial<DslDocumentData>
): DslDocumentData => {
  const before = documentOf(state);
  return {
    elements: change.elements ?? before.elements,
    transformationRecipes: change.transformationRecipes ?? before.transformationRecipes ?? [],
    modifiers: change.modifiers ?? before.modifiers ?? [],
    sourceStylePlacements: change.sourceStylePlacements ?? before.sourceStylePlacements,
    sourceLayerDeclarations: before.sourceLayerDeclarations,
    sourceLayerVisibilityValues: before.sourceLayerVisibilityValues,
    sourceNamedLayerVisibilitySettings: before.sourceNamedLayerVisibilitySettings,
    sourceDefaultLayerVisibilityLiteral: before.sourceDefaultLayerVisibilityLiteral,
    sourceLayerMembershipsBySourceStatementId: before.sourceLayerMembershipsBySourceStatementId,
    sourceLayerMembershipsByElementId: before.sourceLayerMembershipsByElementId,
    requiresAuthoredSource: before.requiresAuthoredSource,
    layouts: change.layouts ?? before.layouts,
    printOutputs: change.printOutputs ?? before.printOutputs,
    svgOutputs: change.svgOutputs ?? before.svgOutputs,
    evaluationLimitIndex: Object.hasOwn(change, "evaluationLimitIndex")
      ? change.evaluationLimitIndex
      : before.evaluationLimitIndex
  };
};

const modelCommit = (
  state: CadDocumentState,
  change: Partial<DslDocumentData>
): {
  state: Partial<CadDocumentState>;
  result: DocumentMutationResult;
} => {
  const previousSelection = useCadUiStore.getState();
  let current = state;
  let rebased = false;
  if (!compatibilityViewMatchesDoc(state)) {
    if (state.doc.moduleMaterialization || state.doc.document.requiresAuthoredSource) {
      console.error("[canonicalDocument] Authored runtime view is not source-compatible; refusing model rebase.");
      useCadUiStore.getState().clearPickMode();
      useCadUiStore.getState().setCommandErrorMessage("Sourceとruntimeが同期していないため操作を適用できません。");
      return { state: clearedPreviewState(), result: { status: "rejected", reason: "invalid-change" } };
    }
    // Legacy tests && transitional facade callers may seed the derived view directly.
    // Rebase that setup into canonical text before creating the real history entry.
    try {
      const regenerated = regenerateCanonicalFromModel(documentOf(state), state.doc.majorVersion);
      current = { ...state, ...canonicalFields(regenerated) };
    } catch (error) {
      console.error(`[canonicalDocument] Sourceを保持できないため操作を適用しません: ${String(error)}`);
      useCadUiStore.getState().clearPickMode();
      useCadUiStore.getState().setCommandErrorMessage("現在のSourceを保持できないため操作を適用できません。");
      return { state: clearedPreviewState(), result: { status: "rejected", reason: "invalid-change" } };
    }
    rebased = true;
  }
  const afterDocument = documentFromChange(current, change);
  // `current` is the committed snapshot selected by this mutation boundary.
  // Callers that hold an independently captured snapshot use the optional
  // source-map guard on commitModelBridge; this store path has already chosen
  // the current canonical snapshot (including compatibility rebases).
  const result = commitModelBridge(current, afterDocument);

  if (result.status === "rejected") {
    console.error(`[canonicalDocument] ${result.reason}`);
    useCadUiStore.getState().clearPickMode();
    useCadUiStore.getState().setCommandErrorMessage("現在のDSLテキストにはこの操作を適用できません。");
    return { state: clearedPreviewState(), result: { status: "rejected", reason: "invalid-change" } };
  }
  if (result.status === "unapplied") {
    // Fail closed: do not regenerate a whole document || mutate either source
    // snapshot when a multi-line structural patch cannot preserve layout.
    console.error(`[canonicalDocument] ${result.reason}`);
    useCadUiStore.getState().clearPickMode();
    useCadUiStore.getState().setCommandErrorMessage(result.reason);
    return { state: clearedPreviewState(), result: { status: "rejected", reason: "invalid-change" } };
  }
  if (result.status === "noop") {
    return {
      state: {
        ...canonicalFields(current),
        ...clearedPreviewState()
      },
      result: { status: "noop" }
    };
  }

  let value: CanonicalDocumentValue;
  let updateKind: SourceUpdate["kind"] = "model-patch";
  let splices: readonly LineSplice[] = [];
  if (result.status === "failed") {
    if (current.doc.moduleMaterialization || current.doc.document.requiresAuthoredSource) {
      console.error(`[canonicalDocument] Authored source patchを適用できないため変更を破棄します: ${result.reason}`);
      useCadUiStore.getState().clearPickMode();
      useCadUiStore.getState().setCommandErrorMessage("Sourceを安全に更新できないため操作を適用できません。");
      return { state: clearedPreviewState(), result: { status: "rejected", reason: "invalid-change" } };
    }
    updateKind = "reset";
    if (shadowAssertEnabled) {
      console.error(`[canonicalDocument] 行パッチを適用できないため全体再生成します: ${result.reason}`);
    }
    try {
      value = regenerateCanonicalFromModel(afterDocument, current.doc.majorVersion);
    } catch (error) {
      console.error(`[canonicalDocument] 全体再生成にも失敗したため変更を破棄します: ${String(error)}`);
      useCadUiStore.getState().clearPickMode();
      useCadUiStore.getState().setCommandErrorMessage("現在のDSLテキストにはこの操作を適用できません。");
      return { state: clearedPreviewState(), result: { status: "rejected", reason: "invalid-change" } };
    }
  } else {
    value = result.value;
    splices = result.splices;
  }

  if (shadowAssertEnabled && !current.doc.moduleMaterialization && !current.doc.document.requiresAuthoredSource) {
    if (!assertShadowEquivalent(afterDocument, value.doc.document, current.doc.majorVersion)) {
      updateKind = "reset";
      try {
        value = regenerateCanonicalFromModel(afterDocument, current.doc.majorVersion);
      } catch (error) {
        console.error(`[canonicalDocument] 等価assert後の全体再生成に失敗したため変更を破棄します: ${String(error)}`);
        useCadUiStore.getState().clearPickMode();
        useCadUiStore.getState().setCommandErrorMessage("現在のDSLテキストにはこの操作を適用できません。");
      return { state: clearedPreviewState(), result: { status: "rejected", reason: "invalid-change" } };
      }
    }
    assertReconcileSane(current.doc, value.sourceText, afterDocument);
  }

  return {
    state: {
      ...canonicalFields(value),
      ...clearedPreviewState(),
      past: appendPast(
        state.past,
        textSnapshot(current, previousSelection, state.selectionPast, state.selectionFuture)
      ),
      future: [],
      selectionPast: [],
      selectionFuture: [],
      dirtySinceSave: dirtyForText(current, value.sourceText),
      ...canonicalRevisionFields(state, value, rebased ? "reset" : updateKind, splices)
    },
    result: { status: "applied" }
  };
};

const initialSnapshot = (): DslDocumentData => ({
  elements: [],
  modifiers: [],
  layouts: [],
  printOutputs: [],
  svgOutputs: [],
  evaluationLimitIndex: undefined
});

export const initialCadDocumentState = (): Omit<CadDocumentState, keyof CadDocumentActions> => {
  const snapshot = initialSnapshot();
  const canonical = regenerateCanonicalFromModel(snapshot, NEW_DOCUMENT_DSL_MAJOR_VERSION);
  return {
    ...canonicalFields(canonical),
    sourceRevision: 0,
    sourceUpdate: { revision: 0, kind: "reset" },
    compiledDocumentRevision: 0,
    ...clearedPreviewState(),
    past: [],
    future: [],
    selectionPast: [],
    selectionFuture: [],
    currentFilePath: null,
    savedSourceText: canonical.sourceText,
    dirtySinceSave: false
  };
};

type CadDocumentActions = Pick<
  CadDocumentState,
  | "commitText"
  | "setSourceEditorPreviewText"
  | "previewDocumentChange"
  | "clearPreviewDocumentChange"
  | "commitDocumentChange"
  | "commitLineSplices"
  | "commitAuthoritativeSourceSplices"
  | "commitAuthoritativeSourceInsertion"
  | "setElements"
  | "updateElement"
  | "replaceDocument"
  | "replaceTextDocument"
  | "markDocumentSaved"
  | "recordCanvasSelection"
  | "undoCanvasSelection"
  | "redoCanvasSelection"
  | "reconcileAuthoritativeHistory"
  | "undo"
  | "redo"
>;

const rejectDocumentMutation = (
  reason: Extract<DocumentMutationResult, { status: "rejected" }>["reason"]
): DocumentMutationResult => {
  const ui = useCadUiStore.getState();
  ui.clearPickMode();
  ui.setCommandErrorMessage(
    reason === "composition"
      ? "日本語入力の確定中は文書を変更できません。入力を確定してから再操作してください。"
      : reason === "pending-text"
        ? "DSL入力を確定しました。最新の文書で操作をもう一度実行してください。"
        : "現在のDSLテキストにはこの操作を適用できません。"
  );
  return { status: "rejected", reason };
};

const guardDocumentMutation = (): DocumentMutationResult | null => {
  if (sourceEditSession.isComposing()) return rejectDocumentMutation("composition");
  if (!sourceEditSession.hasPendingText()) return null;
  const flushResult = sourceEditSession.flush("model-mutation");
  return rejectDocumentMutation(flushResult === "blocked-composition" ? "composition" : "pending-text");
};

const rejectExternalDocumentReset = () => {
  if (!sourceEditSession.isComposing()) return false;
  useCadUiStore.getState().setCommandErrorMessage(
    "日本語入力の確定中は文書を置き換えられません。入力を確定してから再操作してください。"
  );
  return true;
};

export const useCadDocumentStore = create<CadDocumentState>((set, get) => ({
  ...initialCadDocumentState(),
  commitText: (nextText, origin, options) => {
    const sourceChangeTiming = origin === "editor" ? beginSourceChange() : null;
    if (sourceEditSession.isComposing()) {
      useCadUiStore.getState().setCommandErrorMessage(
        "日本語入力の確定中はDSL入力をcommitできません。入力を確定してから再操作してください。"
      );
      return;
    }
    let selectionElements: CadElement[] | null = null;
    set((state) => {
      if (nextText === state.sourceText) return clearedPreviewState();
      const previousSelection = useCadUiStore.getState();
      const result = measureCompile(sourceChangeTiming, () => compileCanonicalText(state, nextText));
      if (sourceChangeTiming && result.docText === result.sourceText) {
        bindElementsToActiveSample(result.doc.document.elements, sourceChangeTiming);
      }
      selectionElements = result.doc.document.elements;
      // A typing burst can move the cursor before it commits; the snapshot must
      // pair the pre-burst text with the pre-burst cursor line, not wherever the
      // cursor ended up after the burst.
      const snapshotCursorLine = options ? options.cursorLineAtBurstStart : previousSelection.sourceCursorLine;
      return {
        ...canonicalFields(result),
        ...clearedPreviewState(),
        past: appendPast(
          state.past,
          textSnapshot(
            state,
            { ...previousSelection, sourceCursorLine: snapshotCursorLine },
            state.selectionPast,
            state.selectionFuture
          )
        ),
        future: [],
        selectionPast: [],
        selectionFuture: [],
        dirtySinceSave: dirtyForText(state, result.sourceText),
        ...canonicalRevisionFields(state, result, origin === "editor" ? "editor" : "reset")
      };
    });
    if (selectionElements) useCadUiStore.getState().reconcileSelectionWithElements(selectionElements);
  },
  setSourceEditorPreviewText: (sourceText) => {
    set((state) => {
      if (sourceText === null || sourceText === state.sourceText) return clearedPreviewState();
      const result = compileCanonicalText(state, sourceText);
      // Preserve the last-good canonical document for invalid live text, matching
      // the normal editor behavior. Value stepping itself always produces valid DSL.
      return result.docText === result.sourceText
        ? {
            previewElements: result.doc.document.elements,
            previewCompiledDocument: result.doc,
            previewEvaluationLimitIndex: null
          }
        : clearedPreviewState();
    });
  },
  previewDocumentChange: (change) => {
    const previewMutationTiming = beginPreviewMutation();
    const guarded = guardDocumentMutation();
    if (guarded) {
      set(clearedPreviewState());
      return guarded;
    }
    if (change.elements === undefined) return { status: "noop" };
    set({
      previewElements: change.elements,
      previewCompiledDocument: null,
      previewEvaluationLimitIndex: Object.hasOwn(change, "evaluationLimitIndex")
        ? change.evaluationLimitIndex
        : null
    });
    if (previewMutationTiming) bindElementsToActiveSample(change.elements, previewMutationTiming);
    return { status: "applied" };
  },
  clearPreviewDocumentChange: () => set(clearedPreviewState()),
  commitDocumentChange: (change) => {
    const guarded = guardDocumentMutation();
    if (guarded) {
      set(clearedPreviewState());
      return guarded;
    }
    let result: DocumentMutationResult = { status: "noop" };
    set((state) => {
      const outcome = measureNativeReleaseWork("root-model-commit", () => modelCommit(state, change));
      result = outcome.result;
      return outcome.state;
    });
    return result;
  },
  commitLineSplices: (splices, options) => {
    const guarded = guardDocumentMutation();
    if (guarded) {
      set(clearedPreviewState());
      return guarded;
    }
    let result: DocumentMutationResult = { status: "noop" };
    set((state) => {
      const previousSelection = useCadUiStore.getState();
      const outcome = commitLineSplicePatch(state, splices, options);
      if (outcome.status === "noop") {
        result = { status: "noop" };
        return { ...canonicalFields(state), ...clearedPreviewState() };
      }
      if (outcome.status === "failed") {
        console.error(`[canonicalDocument] ${outcome.reason}`);
        useCadUiStore.getState().setCommandErrorMessage("現在のDSLテキストにはこの操作を適用できません。");
        result = { status: "rejected", reason: "invalid-change" };
        return clearedPreviewState();
      }
      result = { status: "applied" };
      return {
        ...canonicalFields(outcome.value),
        ...clearedPreviewState(),
        past: appendPast(
          state.past,
          textSnapshot(state, previousSelection, state.selectionPast, state.selectionFuture)
        ),
        future: [],
        selectionPast: [],
        selectionFuture: [],
        dirtySinceSave: dirtyForText(state, outcome.value.sourceText),
        ...canonicalRevisionFields(state, outcome.value, "model-patch", outcome.splices)
      };
    });
    return result;
  },
  commitAuthoritativeSourceSplices: (expected, splices, options) => {
    const guarded = guardDocumentMutation();
    if (guarded) {
      set(clearedPreviewState());
      return guarded;
    }
    let result: DocumentMutationResult = { status: "noop" };
    set((state) => {
      if (
        state.sourceRevision !== expected.sourceRevision ||
        state.sourceText.replace(/\r\n/g, "\n") !== expected.sourceText.replace(/\r\n/g, "\n")
      ) {
        result = { status: "rejected", reason: "invalid-change" };
        return clearedPreviewState();
      }
      let nextText: string;
      try {
        nextText = applyLineSplices(state.sourceText, splices);
      } catch (error) {
        console.error(`[canonicalDocument] authoritative Source patch rejected: ${String(error)}`);
        useCadUiStore.getState().setCommandErrorMessage("現在のSource範囲にはこの操作を安全に適用できません。");
        result = { status: "rejected", reason: "invalid-change" };
        return clearedPreviewState();
      }
      if (nextText === state.sourceText) {
        result = { status: "noop" };
        return { ...canonicalFields(state), ...clearedPreviewState() };
      }

      const previousSelection = useCadUiStore.getState();
      const compiled = measureNativeReleaseWork("canonical-compile", () => compileCanonicalText(state, nextText, {
        ...(options?.createdElementIds ? { createdElementIds: options.createdElementIds } : {})
      }));
      result = { status: "applied" };
      return {
        ...canonicalFields(compiled),
        ...clearedPreviewState(),
        past: appendPast(
          state.past,
          textSnapshot(state, previousSelection, state.selectionPast, state.selectionFuture)
        ),
        future: [],
        selectionPast: [],
        selectionFuture: [],
        dirtySinceSave: dirtyForText(state, compiled.sourceText),
        ...canonicalRevisionFields(state, compiled, "model-patch", splices)
      };
    });
    return result;
  },
  commitAuthoritativeSourceInsertion: (expected, offset, insertedText, options) => {
    const guarded = guardDocumentMutation();
    if (guarded) {
      set(clearedPreviewState());
      return guarded;
    }
    let result: DocumentMutationResult = { status: "noop" };
    set((state) => {
      if (
        state.sourceRevision !== expected.sourceRevision ||
        state.sourceText !== expected.sourceText ||
        !Number.isInteger(offset) ||
        offset < 0 ||
        offset > state.sourceText.length ||
        insertedText.length === 0
      ) {
        result = { status: "rejected", reason: "invalid-change" };
        return clearedPreviewState();
      }

      const nextText = `${state.sourceText.slice(0, offset)}${insertedText}${state.sourceText.slice(offset)}`;
      const previousSelection = useCadUiStore.getState();
      let compiled: ReturnType<typeof compileCanonicalText>;
      try {
        compiled = compileCanonicalText(state, nextText, {
          ...(options?.createdElementIds ? { createdElementIds: options.createdElementIds } : {})
        });
      } catch (error) {
        console.error(`[canonicalDocument] exact Source insertion rejected: ${String(error)}`);
        result = { status: "rejected", reason: "invalid-change" };
        return clearedPreviewState();
      }
      const revision = state.sourceRevision + 1;
      const editorFrom = normalizeSourceTextForEditor(expected.sourceText.slice(0, offset)).length;
      const editorInsert = normalizeSourceTextForEditor(insertedText);
      result = { status: "applied" };
      return {
        ...canonicalFields(compiled),
        ...clearedPreviewState(),
        past: appendPast(
          state.past,
          textSnapshot(state, previousSelection, state.selectionPast, state.selectionFuture)
        ),
        future: [],
        selectionPast: [],
        selectionFuture: [],
        dirtySinceSave: dirtyForText(state, compiled.sourceText),
        ...canonicalRevisionFields(state, compiled, "reset"),
        sourceRevision: revision,
        sourceUpdate: {
          revision,
          kind: "text-insertion",
          originalSourceText: expected.sourceText,
          offset,
          insertedText,
          editorFrom,
          editorInsert
        }
      };
    });
    return result;
  },
  setElements: (elements) => get().commitDocumentChange({ elements }),
  updateElement: (id, patch) => {
    const elements = documentOf(get()).elements;
    if (!elements.some((element) => element.id === id)) return;
    get().commitDocumentChange({
      elements: elements.map((element) =>
        element.id === id ? ({ ...element, ...patch } as CadElement) : element
      )
    });
  },
  replaceDocument: (snapshot, currentFilePath) => {
    if (rejectExternalDocumentReset()) return;
    let selectionElements: CadElement[] | null = null;
    set((state) => {
      try {
        const canonical = regenerateCanonicalFromModel(snapshot, NEW_DOCUMENT_DSL_MAJOR_VERSION);
        selectionElements = canonical.doc.document.elements;
        return {
          ...canonicalFields(canonical),
          ...clearedPreviewState(),
          past: [],
          future: [],
          selectionPast: [],
          selectionFuture: [],
          currentFilePath,
          savedSourceText: canonical.sourceText,
          dirtySinceSave: false,
          ...canonicalRevisionFields(state, canonical, "reset")
        };
      } catch (error) {
        console.error(`[canonicalDocument] 文書読込の正準化に失敗したため現在の文書を維持します: ${String(error)}`);
        return clearedPreviewState();
      }
    });
    if (selectionElements) {
      useCadUiStore.getState().replaceGroupFoldById(initialGroupFoldForLoadedDocument(selectionElements));
      useCadUiStore.getState().applySelection(selectionElements, {
        selectedElementId: null,
        selectedElementIds: [],
        selectionAnchorElementId: null
      });
      useCadUiStore.getState().setSourceCursorLine(null);
    }
  },
  replaceTextDocument: (sourceText, options) => {
    if (rejectExternalDocumentReset()) return;
    let selectionElements: CadElement[] | null = null;
    const emptySelection: CadElementSelection = {
      selectedElementId: null,
      selectedElementIds: [],
      selectionAnchorElementId: null
    };
    set((state) => {
      const compiled = compileFreshCanonicalText(sourceText, options.stagedRootScalarReferenceRoles, options.namespaceTransition);
      selectionElements = compiled.doc.document.elements;
      return {
        ...canonicalFields(compiled),
        ...clearedPreviewState(),
        past: [],
        future: [],
        selectionPast: [],
        selectionFuture: [],
        currentFilePath: options.currentFilePath,
        savedSourceText: options.dirtySinceSave ? null : compiled.sourceText,
        dirtySinceSave: options.dirtySinceSave,
        ...canonicalRevisionFields(state, compiled, "reset")
      };
    });
    if (selectionElements) {
      useCadUiStore.getState().replaceGroupFoldById(initialGroupFoldForLoadedDocument(selectionElements));
      useCadUiStore.getState().applySelection(selectionElements, emptySelection);
      useCadUiStore.getState().setSourceCursorLine(null);
    }
  },
  markDocumentSaved: (currentFilePath, savedSourceText) =>
    set((state) => ({
      currentFilePath,
      savedSourceText,
      dirtySinceSave: state.sourceText !== savedSourceText
    })),
  recordCanvasSelection: (previousSelection) => {
    const nextSelection = selectionSnapshot(useCadUiStore.getState());
    if (selectionEqual(previousSelection, nextSelection)) return;
    set((state) => ({
      selectionPast: appendSelectionPast(state.selectionPast, previousSelection),
      selectionFuture: []
    }));
  },
  undoCanvasSelection: () => {
    let restoredSelection: SelectionSnapshot | null = null;
    set((state) => {
      const previous = state.selectionPast.at(-1);
      if (!previous) return {};
      restoredSelection = cloneSelection(previous);
      return {
        selectionPast: state.selectionPast.slice(0, -1),
        selectionFuture: [selectionSnapshot(useCadUiStore.getState()), ...state.selectionFuture]
      };
    });
    if (!restoredSelection) return false;
    useCadUiStore.getState().applySelection(useCadDocumentStore.getState().elements, restoredSelection);
    return true;
  },
  redoCanvasSelection: () => {
    let restoredSelection: SelectionSnapshot | null = null;
    set((state) => {
      const next = state.selectionFuture[0];
      if (!next) return {};
      restoredSelection = cloneSelection(next);
      return {
        selectionPast: appendSelectionPast(state.selectionPast, selectionSnapshot(useCadUiStore.getState())),
        selectionFuture: state.selectionFuture.slice(1)
      };
    });
    if (!restoredSelection) return false;
    useCadUiStore.getState().applySelection(useCadDocumentStore.getState().elements, restoredSelection);
    return true;
  },
  reconcileAuthoritativeHistory: (sourceText, direction, options) => {
    let outcome: "reconciled" | "reset" = "reset";
    const selectionResult: {
      value: {
        elements: CadElement[];
        selection: SelectionSnapshot;
        cursorLine: number | null;
      } | null;
    } = { value: null };
    set((state) => {
      const adjacent = direction === "undo" ? state.past.at(-1) : state.future[0];
      if (options?.requireReset || !adjacent || adjacent.text !== sourceText) {
        const authoritative = compileFreshCanonicalText(sourceText, state.currentCompiled.stagedRootScalarReferenceRoles, state.currentCompiled.namespaceTransition);
        selectionResult.value = {
          elements: authoritative.doc.document.elements,
          selection: {
            selectedElementId: null,
            selectedElementIds: [],
            selectionAnchorElementId: null
          },
          cursorLine: null
        };
        return {
          ...canonicalFields(authoritative),
          ...clearedPreviewState(),
          past: [],
          future: [],
          selectionPast: [],
          selectionFuture: [],
          dirtySinceSave: dirtyForText(state, authoritative.sourceText),
          ...canonicalRevisionFields(state, authoritative, "reset")
        };
      }

      const currentSelection = useCadUiStore.getState();
      const currentSnapshot = textSnapshot(
        state,
        currentSelection,
        state.selectionPast,
        state.selectionFuture
      );
      const currentIds = new Set(state.doc.document.elements.map((element) => element.id));
      const restored = compileCanonicalText(state, adjacent.text, {
        restoreKnotHistory: true,
        createdElementIds: adjacent.selection.selectedElementIds.filter((id) => !currentIds.has(id))
      });
      selectionResult.value = {
        elements: restored.doc.document.elements,
        selection: cloneSelection(adjacent.selection),
        cursorLine: adjacent.cursorLine
      };
      outcome = "reconciled";
      return {
        ...canonicalFields(restored),
        ...clearedPreviewState(),
        past: direction === "undo"
          ? state.past.slice(0, -1)
          : appendPast(state.past, currentSnapshot),
        future: direction === "undo"
          ? [currentSnapshot, ...state.future]
          : state.future.slice(1),
        selectionPast: cloneSelectionHistory(adjacent.selectionPast),
        selectionFuture: cloneSelectionHistory(adjacent.selectionFuture),
        dirtySinceSave: dirtyForText(state, restored.sourceText),
        ...canonicalRevisionFields(state, restored, "reset")
      };
    });
    if (selectionResult.value) {
      useCadUiStore.getState().applySelection(selectionResult.value.elements, selectionResult.value.selection);
      useCadUiStore.getState().setSourceCursorLine(selectionResult.value.cursorLine);
    }
    return outcome;
  },
  undo: () => {
    if (sourceEditSession.isComposing()) {
      useCadUiStore.getState().setCommandErrorMessage(
        "日本語入力の確定中はUndoできません。入力を確定してから再操作してください。"
      );
      return;
    }
    if (sourceEditSession.hasPendingText()) {
      sourceEditSession.flush("command");
    }
    const selectionResult: {
      value: { elements: CadElement[]; snapshot: CadElementSelection; cursorLine: number | null } | null;
    } = { value: null };
    set((state) => {
      const previous = state.past.at(-1);
      if (!previous) return clearedPreviewState();
      const previousSelection = useCadUiStore.getState();
      const currentIds = new Set(state.doc.document.elements.map((element) => element.id));
      const restored = compileCanonicalText(state, previous.text, {
        restoreKnotHistory: true,
        createdElementIds: previous.selection.selectedElementIds.filter((id) => !currentIds.has(id))
      });
      const restoredSelection: CadElementSelection = previous.selection;
      selectionResult.value = { elements: restored.doc.document.elements, snapshot: restoredSelection, cursorLine: previous.cursorLine };
      return {
        ...canonicalFields(restored),
        ...clearedPreviewState(),
        past: state.past.slice(0, -1),
        future: [textSnapshot(state, previousSelection, state.selectionPast, state.selectionFuture), ...state.future],
        selectionPast: previous.selectionPast,
        selectionFuture: previous.selectionFuture,
        dirtySinceSave: dirtyForText(state, restored.sourceText),
        ...canonicalRevisionFields(state, restored, "reset")
      };
    });
    if (selectionResult.value) {
      useCadUiStore.getState().applySelection(selectionResult.value.elements, selectionResult.value.snapshot);
      useCadUiStore.getState().setSourceCursorLine(selectionResult.value.cursorLine);
    }
  },
  redo: () => {
    if (sourceEditSession.isComposing()) {
      useCadUiStore.getState().setCommandErrorMessage(
        "日本語入力の確定中はRedoできません。入力を確定してから再操作してください。"
      );
      return;
    }
    if (sourceEditSession.hasPendingText()) {
      sourceEditSession.flush("command");
    }
    const selectionResult: {
      value: { elements: CadElement[]; snapshot: CadElementSelection; cursorLine: number | null } | null;
    } = { value: null };
    set((state) => {
      const next = state.future[0];
      if (!next) return clearedPreviewState();
      const previousSelection = useCadUiStore.getState();
      const currentIds = new Set(state.doc.document.elements.map((element) => element.id));
      const restored = compileCanonicalText(state, next.text, {
        restoreKnotHistory: true,
        createdElementIds: next.selection.selectedElementIds.filter((id) => !currentIds.has(id))
      });
      const restoredSelection: CadElementSelection = next.selection;
      selectionResult.value = { elements: restored.doc.document.elements, snapshot: restoredSelection, cursorLine: next.cursorLine };
      return {
        ...canonicalFields(restored),
        ...clearedPreviewState(),
        past: appendPast(state.past, textSnapshot(state, previousSelection, state.selectionPast, state.selectionFuture)),
        future: state.future.slice(1),
        selectionPast: next.selectionPast,
        selectionFuture: next.selectionFuture,
        dirtySinceSave: dirtyForText(state, restored.sourceText),
        ...canonicalRevisionFields(state, restored, "reset")
      };
    });
    if (selectionResult.value) {
      useCadUiStore.getState().applySelection(selectionResult.value.elements, selectionResult.value.snapshot);
      useCadUiStore.getState().setSourceCursorLine(selectionResult.value.cursorLine);
    }
  }
}));

useCadDocumentStore.subscribe((state, previous) => {
  const elementsChanged = state.elements !== previous.elements;
  const drawingModifiersChanged = state.modifiers !== previous.modifiers;
  const canvasPresentationInputsChanged =
    state.doc !== previous.doc ||
    state.elements !== previous.elements ||
    state.modifiers !== previous.modifiers ||
    state.evaluationLimitIndex !== previous.evaluationLimitIndex ||
    state.compiledDocumentRevision !== previous.compiledDocumentRevision ||
    state.previewElements !== previous.previewElements ||
    state.previewCompiledDocument !== previous.previewCompiledDocument ||
    state.previewEvaluationLimitIndex !== previous.previewEvaluationLimitIndex;
  if (canvasPresentationInputsChanged) {
    useCadUiStore.getState().invalidateCanvasSelectionEligibility();
  }
  if (!elementsChanged && !drawingModifiersChanged) return;
  useCadUiStore.getState().pruneGroupFold(new Set(state.elements.map((element) => element.id)));
  useCadUiStore.getState().reconcileSelectionWithElements(state.elements);
});
