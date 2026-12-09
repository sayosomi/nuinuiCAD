import { codeFolding, foldGutter, foldService } from "@codemirror/language";
import { openSearchPanel, closeSearchPanel, search, searchKeymap } from "@codemirror/search";
import {
  Annotation,
  Compartment,
  EditorSelection,
  EditorState,
  Text,
  Transaction
} from "@codemirror/state";
import { defaultKeymap, deleteLine, history, isolateHistory, redo, redoDepth, undo, undoDepth } from "@codemirror/commands";
import {
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  type KeyBinding,
  type ViewUpdate
} from "@codemirror/view";
import { completionStatus } from "@codemirror/autocomplete";
import { forceLinting, setDiagnostics } from "@codemirror/lint";
import { dispatchCommand } from "../commands/commands";
import type { CommandContext } from "../commands/commandTypes";
import {
  bindingMatchesEvent,
  crossFocusShortcutBindings,
  sourceEditorShortcutBindings
} from "../keyboard/shortcutRegistry";
import type { KeyChord } from "../keyboard/shortcutTypes";
import { creationPlacementForTarget } from "../model/elementCreationPlacement";
import { isConditionalGroupElement, isFoldTargetExpanded, isStatementExpanded } from "@nuinuicad/nui-language";
import { getParameterDefinitions } from "@nuinuicad/nui-language";
import { parameterPickCommandId } from "../commands/parameterPickCommand";
import { pickCandidates } from "../model/pickCandidates";
import { matchingPickModeSessionForTargets } from "../model/pickModeSession";
import { isRuntimeBindingDisplayFresh } from "../model/runtimeBindingFreshness";
import { runtimeScalarDiagnostics } from "../scalars/runtimeScalarDiagnostics";
import type { BindingId } from "@nuinuicad/nui-language";
import type { ElementId, EvaluationResult } from "../types/geometry";
import type { StatementIdentity } from "@nuinuicad/nui-language/document";
import { compileCanonicalText } from "@nuinuicad/nui-language/document";
import { sourceOwnerByRuntimeElementId } from "@nuinuicad/nui-language";
import { useCadDocumentStore, type CadDocumentState } from "../state/cadDocumentStore";
import { useCadUiStore, type CadUiState } from "../state/cadUiStore";
import { dslCmLanguageExtension } from "./cmLanguage";
import { dslAutocompleteExtension, isElementParameterRetryContext, type DslAutocompleteOptions } from "./cmAutocomplete";
import type { ModuleCompletionSite } from "@nuinuicad/nui-language";
import {
  captureSourceEditorViewport,
  cursorAtSnapshotLocation,
  restoreSourceEditorViewport,
  selectionAfterModelPatch,
  type SourceEditorViewportSnapshot
} from "./sourceEditorViewportStability";
import { lineSplicesToSourceTextChanges } from "./lineSpliceChanges";
import { registerSourceEditSession, type FlushReason, type SourceEditFlushResult, type FoldedSourceMove } from "./sourceEditSession";
import {
  beginSourceComposition,
  createSourceUpdateProtocol,
  endSourceComposition,
  receiveSourceUpdate,
  type PendingSourceUpdate,
  type SourceUpdateProtocolAction,
  type SourceUpdateProtocolState
} from "./sourceUpdateProtocol";
import { normalizeSourceTextForEditor, serializeEditorText, sourceTextFormat } from "./sourceTextFormat";
import type { ModuleSemanticCursorResolution, SourceEditorControllerOptions, SourceEditorHandle, SourceEvaluationPublication, SourceTextFormat } from "./sourceEditorTypes";
import {
  elementIdAtCursor,
  createPropertyBindingRangeIndex,
  createScopeBodyRangeIndex,
  createStatementRangeIndex,
  createTemplateHoleRangeIndex,
  createTypedDeclarationFieldRangeIndex,
  createTypedDeclarationRangeIndex,
  mapPropertyBindingRangeIndex,
  mapModuleSemanticRangeIndex,
  mapScopeBodyRangeIndex,
  mapStatementRangeIndex,
  mapTemplateHoleRangeIndex,
  mapTypedDeclarationFieldRangeIndex,
  mapTypedDeclarationRangeIndex,
  propertyBindingSpanAt,
  templateHoleAtPosition,
  typedDeclarationBindingIdAtCursor,
  type PropertyBindingRangeIndex,
  type ScopeBodyRangeIndex,
  type StatementRangeIndex,
  type TemplateHoleRangeIndex,
  type TypedDeclarationFieldRangeIndex,
  type TypedDeclarationRangeIndex
} from "./statementRangeIndex";
import {
  collapsedFoldTargetAtLine,
  createExpressionFoldTargets,
  type ExpressionFoldTarget,
  foldProjectionTransaction,
  foldTargetAtLine,
  foldTargets,
  moduleDefinitionFoldTargetAtLine,
  moduleDefinitionFoldTargets,
  type ModuleDefinitionFoldTarget
} from "./sourceEditorFolding";
import { secondarySelectionEffect, sourceEditorSelectionExtension } from "./sourceEditorSelection";
import { patchHighlightPayloadForChanges, setPatchHighlight, sourceEditorPatchHighlightExtension } from "./sourceEditorPatchHighlight";
import { createDiagnosticsExtension, diagnosticsForCurrentView, type DiagnosticsExtensionSource } from "./sourceEditorDiagnosticsExtension";
import { mapPositionedDiagnostics, toStaleDiagnostics, type PositionedDiagnostic } from "./sourceEditorDiagnostics";
import { createEvaluationExtension, evaluationChanged } from "./sourceEditorEvaluationExtension";
import { createEvaluationDecorationIndex, type EvaluationDecorationIndex } from "./sourceEditorEvaluationIndex";
import { dslDocumentValueSpansAt, type DslValueSpanDirection } from "@nuinuicad/nui-language";
import type { DslPhysicalSpan } from "@nuinuicad/nui-language";
import { resolveParameterValueSpan } from "@nuinuicad/nui-language";
import { propertyBindingOccurrenceKey } from "@nuinuicad/nui-language";
import { logicalOffsetForPhysicalPosition, logicalTextForProjection, physicalSpanForStatementRange, singlePhysicalSegment, statementProjectionAt } from "@nuinuicad/nui-language";

const pickModeSessionForUi = (ui: Pick<CadUiState,
  "activePickModeSession" | "activePointPickTarget" | "activeNumericReferencePickTarget" | "activeLinePickTarget"
>) => matchingPickModeSessionForTargets(ui.activePickModeSession, {
  point: ui.activePointPickTarget,
  numericReference: ui.activeNumericReferencePickTarget,
  line: ui.activeLinePickTarget
});

const pickModeIsActive = (ui: Pick<CadUiState,
  "activePickModeSession" | "activePointPickTarget" | "activeNumericReferencePickTarget" | "activeLinePickTarget"
>) => Boolean(pickModeSessionForUi(ui));
import { resolveDslValueStep, type DslValueStepDirection } from "@nuinuicad/nui-language";
import { resolveTypedValueStep, typedValueStepTargetForBinding } from "@nuinuicad/nui-language";
import { scanDslSource, splitDslTerms } from "@nuinuicad/nui-language";
import type { ScalarType } from "@nuinuicad/nui-language";
import {
  sameValueStepGesture,
  valueStepDirectionForCommand,
  valueStepGestureEndsOnKeyup,
  valueStepGestureForKeyboardEvent,
  type SourceEditorValueStepGesture
} from "./sourceEditorValueStepGesture";
import { typedRenameTargetBindingIdAtCursor } from "./typedRenameTargetAtCursor";
import {
  createModuleSemanticRangeIndex,
  moduleSemanticDeclarationRange,
  moduleSemanticTargetAt,
  type ModuleSemanticRangeIndex,
  type ModuleSemanticTarget
} from "@nuinuicad/nui-language";

type SourceStore = {
  getState: () => CadDocumentState;
  subscribe: (listener: (state: CadDocumentState, previous: CadDocumentState) => void) => () => void;
};

type UiStore = {
  getState: () => CadUiState;
  subscribe: (listener: (state: CadUiState, previous: CadUiState) => void) => () => void;
};

const COMMIT_DELAY_MS = 300;
const modelPatchOrigin = Annotation.define<"model-patch">();
const textInsertionOrigin = Annotation.define<"text-insertion">();
const resetOrigin = Annotation.define<"reset">();
const canvasCursorOrigin = Annotation.define<"canvas-cursor">();
const foldProjectionOrigin = Annotation.define<"fold-projection">();
/** External statement snapshots do not alter CM state, so explicitly refresh its gutter markers. */
const foldGutterRefresh = Annotation.define<"fold-gutter-refresh">();
const emptyDecorationIndex = (): EvaluationDecorationIndex => ({
  statuses: [],
  statusByLineFrom: new Map(),
  generatedWidgets: [],
  pickLines: []
});

const codeMirrorKeyForChord = (chord: KeyChord): string | null => {
  if (chord.mod === "any" || chord.alt === "any" || chord.shift === "any") return null;
  const prefixes = [
    ...(chord.mod ? ["Mod"] : []),
    ...(chord.alt ? ["Alt"] : []),
    ...(chord.shift ? ["Shift"] : [])
  ];
  const key = chord.key === " " ? "Space" : chord.key;
  return [...prefixes, key].join("-");
};

const moduleCompletionSiteAt = (
  ranges: ModuleSemanticRangeIndex,
  position: number,
  purpose: "moduleCall" | "moduleBody"
): ModuleCompletionSite | null => {
  if (ranges.moduleStructureStable === false) return null;
  const anchors = ranges.statementAnchors;
  if (!anchors) return null;
  const containingScopes = (ranges.lexicalScopeRanges ?? [])
    .filter((range) => position >= range.from && position <= range.to)
    .sort((left, right) => (left.to - left.from) - (right.to - right.from));
  const scopeId = containingScopes[0]?.scopeId ?? "root";
  const moduleBodyRange = containingScopes.find((range) => ranges.moduleBodyScopeIds?.has(range.scopeId));
  const exact = [...(ranges.statementRanges ?? [])]
    .filter(([, range]) => position >= range.from && position <= range.to)
    .sort((left, right) => (left[1].to - left[1].from) - (right[1].to - right[1].from))[0];
  if (exact) {
    const [statementIndex, range] = exact;
    const statementAnchor = anchors.get(statementIndex);
    const isScopeContainer = containingScopes.some((scope) =>
      scope.from === range.from && statementAnchor?.scopeId !== scope.scopeId &&
      position > (scope.anchors[0]?.to ?? scope.from) &&
      !scope.anchors.some((anchor) => position >= anchor.from && position <= anchor.to)
    );
    if (!isScopeContainer) {
      const anchor = anchors.get(statementIndex);
      return anchor ? { statementIndex, scopeId: anchor.scopeId, sourceOrderIndex: statementIndex } : null;
    }
  }
  if (purpose === "moduleBody" && (!moduleBodyRange || moduleBodyRange.anchors.some((anchor) => position >= anchor.from && position <= anchor.to))) return null;
  if (purpose === "moduleCall" && moduleBodyRange?.anchors.some((anchor) => position >= anchor.from && position <= anchor.to)) return null;
  const anchorRange = purpose === "moduleBody" ? moduleBodyRange : containingScopes[0];
  const scopedAnchors = [...anchors.entries()]
    .filter(([, anchor]) => !anchorRange || (anchor.from >= anchorRange.from && anchor.to <= anchorRange.to))
    .sort((left, right) => left[1].from - right[1].from);
  const next = scopedAnchors.find(([, anchor]) => anchor.from >= position);
  if (next) return { statementIndex: next[0], scopeId, sourceOrderIndex: next[0] };
  const previous = [...scopedAnchors].reverse().find(([, anchor]) => anchor.to <= position);
  if (previous) return { statementIndex: previous[0], scopeId, sourceOrderIndex: previous[0] + 1 };
  return null;
};

export class SourceEditorController implements SourceEditorHandle {
  private readonly store: SourceStore;
  private readonly unsubscribe: () => void;
  private readonly uiStore: UiStore;
  private readonly unsubscribeUi: () => void;
  private readonly unregisterSession: () => void;
  private readonly foldedSourceMoveContexts = new WeakMap<object, FoldedSourceMove>();
  private readonly historyCompartment = new Compartment();
  private readonly sourceEditorShortcutCompartment = new Compartment();
  private readonly options: SourceEditorControllerOptions;
  private protocol: SourceUpdateProtocolState;
  private format: SourceTextFormat;
  private committedLogicalText: string;
  private committedDoc: Text;
  private commitTimer: number | null = null;
  private flushAfterComposition = false;
  private burstStartCursorLine: number | null = null;
  private statementRanges: StatementRangeIndex = new Map();
  private typedDeclarationRanges: TypedDeclarationRangeIndex = new Map();
  private typedDeclarationFieldRanges: TypedDeclarationFieldRangeIndex = new Map();
  private templateHoleRanges: TemplateHoleRangeIndex = new Map();
  private propertyBindingRanges: PropertyBindingRangeIndex = new Map();
  private scopeBodyRanges: ScopeBodyRangeIndex = [];
  private moduleSemanticRanges: ModuleSemanticRangeIndex = { tokens: [], declarationByTarget: new Map() };
  /** Source-only presentation state; never enters groupFoldById || hierarchy state. */
  private collapsedModuleDefinitionIds = new Set<StatementIdentity>();
  private expressionFoldTargets = new Map<StatementIdentity, ExpressionFoldTarget>();
  private collapsedExpressionIds = new Set<StatementIdentity>();
  /** Parameter-list folding is independent from module-body folding. */
  private collapsedModuleDefinitionParameterIds = new Set<StatementIdentity>();
  /** True only while the compiled typed-binding metadata describes the exact live CM buffer. */
  private typedSemanticMetadataFresh = false;
  private staleDiagnosticBaseline: PositionedDiagnostic[] = [];
  /** At most two newest compiled-document revisions are retained; older results can never become current. */
  private pendingEvaluations = new Map<number, { evaluation: EvaluationResult; evaluationRequestRevision: number; evaluationIsCurrent: boolean }>();
  private appliedEvaluation: {
    evaluation: EvaluationResult;
    compiledDocumentRevision: number;
    evaluationRequestRevision: number;
    /** The publisher's own evaluationStateIsCurrentFor result, carried
     * through unchanged - never re-derived here (see setEvaluation). Element-
     * property completion's evaluationIsCurrent getter reads this directly. */
    evaluationIsCurrent: boolean;
  } | null = null;
  /** Bridges the autocompleteOptions() object used both to construct the
   * CodeMirror extension && to probe retry eligibility from
   * tryApplyPendingEvaluation, without importing any CodeMirror type here. */
  private autocompleteOptions = (): DslAutocompleteOptions => ({
    elements: () => this.store.getState().elements,
    statementRanges: () => this.statementRanges,
    isComposing: () => this.protocol.composing,
    computedGeometry: () => this.appliedEvaluation?.evaluation.computedGeometry,
    forGroupGeneratedRows: () => this.appliedEvaluation?.evaluation.forGroupGeneratedRows,
    effectiveEnabledElementIds: () => this.appliedEvaluation?.evaluation.effectiveEnabledElementIds,
    evaluationErrors: () => this.appliedEvaluation?.evaluation.errors,
    evaluationIsCurrent: () => this.appliedEvaluation?.evaluationIsCurrent ?? false,
    bindingAnalysis: () => this.store.getState().doc.bindingAnalysis,
    typedDeclarationRanges: () => this.typedDeclarationRanges,
    scopeBodyRanges: () => this.scopeBodyRanges,
    statementInfoByElementId: () => this.store.getState().doc.statementMap.byElementId,
    statementInfoByKey: () => this.store.getState().doc.statementMap.byKey,
    moduleSemanticMetadata: () => this.store.getState().doc,
    currentSourceSemanticMetadata: (source) => {
      const state = this.store.getState();
      return state.currentCompiled.spans.sourceMap.source === source
        ? state.currentCompiled
        : compileCanonicalText(state, source).currentCompiled;
    },
    semanticMetadataFresh: () => this.typedSemanticMetadataFresh,
    moduleCompletionStatementIndexAt: (position) => {
      for (const [statementIndex, range] of this.moduleSemanticRanges.statementRanges ?? []) {
        if (position >= range.from && position <= range.to) return statementIndex;
      }
      return null;
    },
    moduleCompletionSiteAt: (position, purpose) => moduleCompletionSiteAt(this.moduleSemanticRanges, position, purpose)
  });
  private decorationIndex: EvaluationDecorationIndex = emptyDecorationIndex();
  private pendingDecorationRefresh = false;
  private pendingSelectionSync = false;
  private pendingPrimaryCursorProjection = false;
  private deferredExternalCursor: SourceEditorViewportSnapshot | null = null;
  private pendingFoldProjection = false;
  private applyingUiSync = false;
  private publishingCanvasSelection = false;
  /** A physical registry shortcut held down across browser key-repeat events. */
  private activeValueStepGesture: SourceEditorValueStepGesture | null = null;
  /** Set by the DOM observer, then consumed by the registry keymap's command dispatch. */
  private pendingKeyboardValueStep: SourceEditorValueStepGesture | null = null;
  /** A controller-authored typed initializer edit may repeat before a new compile rebuilds semantic spans. */
  private repeatingTypedInitializerStep: {
    bindingId: BindingId;
    span: { from: number; to: number };
    declaredType: ScalarType | null;
  } | null = null;
  private applyingTypedInitializerStep = false;
  private destroyed = false;
  private view: EditorView;

  constructor(
    parent: HTMLElement,
    store: SourceStore = useCadDocumentStore,
    uiStore: UiStore = useCadUiStore,
    options: SourceEditorControllerOptions = {}
  ) {
    this.store = store;
    this.uiStore = uiStore;
    this.options = options;
    const initial = store.getState();
    this.format = sourceTextFormat(initial.sourceText);
    this.committedLogicalText = normalizeSourceTextForEditor(initial.sourceText);
    this.committedDoc = Text.of(this.committedLogicalText.split("\n"));
    this.protocol = createSourceUpdateProtocol(initial.sourceRevision);
    this.view = new EditorView({
      parent,
      state: EditorState.create({
        doc: this.committedLogicalText,
        extensions: [
          lineNumbers({
            domEventHandlers: {
              mousedown: (_view, line, event) => this.handleSelectionGutterMouseDown(line.from, event as MouseEvent)
            }
          }),
          highlightActiveLine(),
          highlightActiveLineGutter(),
          dslCmLanguageExtension,
          dslAutocompleteExtension(this.autocompleteOptions()),
          sourceEditorSelectionExtension,
          sourceEditorPatchHighlightExtension,
          codeFolding({
            placeholderDOM: (view) => this.createFoldPlaceholder(view)
          }),
          foldService.of((state, lineStart) => {
            const target = foldTargetAtLine(this.statementRanges, this.store.getState().elements, lineStart) ??
              moduleDefinitionFoldTargetAtLine(this.moduleSemanticRanges, lineStart);
            return target ? { from: target.from, to: target.to } : this.expressionFoldAtLine(lineStart);
          }),
          foldGutter({
            foldingChanged: (update) => update.transactions.some(
              (transaction) => transaction.annotation(foldGutterRefresh)
            ),
            domEventHandlers: {
              click: (_view, line, event) => this.handleFoldGutterClick(line.from, event as MouseEvent)
            }
          }),
          createDiagnosticsExtension(this.diagnosticsExtensionSource()),
          createEvaluationExtension({
            index: () => this.decorationIndex,
            pickCursorElementId: () => this.uiStore.getState().activePickCursor?.elementId ?? null,
            isLastGood: () => this.isShowingLastGoodEvaluation(),
            onGutterAction: (lineFrom) => this.handleElementStateGutterAction(lineFrom)
          }),
          search(),
          this.historyCompartment.of(history()),
          this.sourceEditorShortcutCompartment.of(keymap.of(this.editorShortcutBindings())),
          keymap.of([
            { key: "Mod-z", run: () => this.runUndo() },
            { key: "Mod-y", run: () => this.runRedo() },
            { key: "Mod-Shift-z", run: () => this.runRedo() },
            { key: "Enter", run: () => this.runPickApply() },
            { key: "Enter", run: (view) => this.autoContinueAtTermBoundary(view) },
            { key: "ArrowDown", run: () => this.runPickNavigation("selectNextPickCandidate") },
            { key: "ArrowUp", run: () => this.runPickNavigation("selectPreviousPickCandidate") },
            { key: "ArrowRight", run: () => this.runPickNavigation("selectNextPickOption") },
            { key: "ArrowLeft", run: () => this.runPickNavigation("selectPreviousPickOption") },
            { key: "Ctrl-Shift-[", mac: "Mod-Alt-[", run: () => this.changeFoldAtCursor("fold") },
            { key: "Ctrl-Shift-]", mac: "Mod-Alt-]", run: () => this.changeFoldAtCursor("unfold") },
            { key: "Ctrl-Alt-[", run: () => this.changeAllFolds(false) },
            { key: "Ctrl-Alt-]", run: () => this.changeAllFolds(true) },
            ...searchKeymap,
            { key: "Escape", run: () => this.runEscape() },
            { key: "Tab", run: () => this.navigateValueSpan("next") },
            { key: "Shift-Tab", run: () => this.navigateValueSpan("previous") },
            ...defaultKeymap
          ] satisfies KeyBinding[]),
          EditorView.domEventHandlers({
            contextmenu: (event, view) => this.handleContextMenu(event as MouseEvent, view),
            mouseup: (event, view) => this.handleValueClick(event as MouseEvent, view)
          }),
          EditorView.domEventObservers({
            keydown: (event, view) => this.observeValueStepKeydown(event as KeyboardEvent, view),
            keyup: (event) => this.observeValueStepKeyup(event as KeyboardEvent)
          }),
          EditorView.updateListener.of((update) => this.handleViewUpdate(update)),
          EditorView.domEventHandlers({
            compositionstart: () => {
              this.beginComposition();
              return false;
            },
            compositionend: () => {
              this.endComposition();
              return false;
            },
            blur: () => {
              this.flush("blur");
              return false;
            },
            focus: () => {
              this.restoreDeferredExternalCursor();
              return false;
            }
          })
        ]
      })
    });
    this.unregisterSession = registerSourceEditSession({
      hasPendingText: () => this.hasPendingText(),
      isComposing: () => this.protocol.composing,
      flush: (reason) => this.flush(reason),
      stepValue: (direction) => this.stepSourceValue(direction),
      startPickFromSelection: () => this.startPickFromSelection(),
      consumeFoldedSourceMove: (context, direction) => {
        const proof = this.foldedSourceMoveContexts.get(context);
        this.foldedSourceMoveContexts.delete(context);
        return proof?.direction === direction ? proof : undefined;
      }
    });
    this.unsubscribe = store.subscribe((next, previous) => {
      if (next.sourceRevision === previous.sourceRevision) return;
      const update = next.sourceUpdate;
      this.receive({
        update,
        resetText: update.kind === "reset" ? next.sourceText : undefined
      });
    });
    this.unsubscribeUi = uiStore.subscribe((next, previous) => {
      const primarySelectionChanged = next.selectedElementId !== previous.selectedElementId;
      const selectionChanged = primarySelectionChanged || next.selectedElementIds !== previous.selectedElementIds;
      const foldChanged = next.groupFoldById !== previous.groupFoldById;
      const decorationChanged = foldChanged ||
        next.activePickCursor !== previous.activePickCursor ||
        next.activePointPickTarget !== previous.activePointPickTarget ||
        next.activeNumericReferencePickTarget !== previous.activeNumericReferencePickTarget ||
        next.activeLinePickTarget !== previous.activeLinePickTarget;
      if (selectionChanged) {
        this.pendingSelectionSync = true;
        // Canvas selection should move the source cursor once. A model patch for
        // the already-selected element must only refresh decorations, otherwise
        // its scrollIntoView call visibly snaps the editor on every drag update.
        this.pendingPrimaryCursorProjection ||= primarySelectionChanged && !this.publishingCanvasSelection;
      }
      if (foldChanged) this.pendingFoldProjection = true;
      if (next.shortcutSettings !== previous.shortcutSettings) {
        this.view.dispatch({
          effects: [
            this.sourceEditorShortcutCompartment.reconfigure(keymap.of(this.editorShortcutBindings()))
          ],
          annotations: Transaction.addToHistory.of(false)
        });
      }
      if (decorationChanged) this.requestDecorationRefresh();
      this.applyPendingUiSync();
    });
    this.refreshStatementRanges();
    this.refreshDecorationIndex();
    this.pendingSelectionSync = true;
    this.pendingPrimaryCursorProjection = true;
    this.pendingFoldProjection = true;
    this.applyPendingUiSync();
  }

  focus = () => this.view.focus();

  currentCursorElementId = () =>
    elementIdAtCursor(this.statementRanges, this.view.state.selection.main.head);

  currentSourceCursor = () => {
    const head = this.view.state.selection.main.head;
    return {
      sourceRevision: this.store.getState().sourceRevision,
      line: this.view.state.doc.lineAt(head).number,
      lineCount: this.view.state.doc.lines,
      elementId: elementIdAtCursor(this.statementRanges, head)
    };
  };

  /** Typed-span counterpart to currentCursorElementId, gated by the same
   * typedSemanticMetadataFresh contract as stepTypedSourceValue: the tracked
   * physical spans && doc.scalarProgram/propertyBindings/
   * textTemplates must describe the exact live buffer, not just survive an
   * unrelated edit via mapPos. */
  currentCursorTypedRenameTargetBindingId = (): BindingId | null => {
    if (!this.typedSemanticMetadataFresh) return null;
    const doc = this.store.getState().doc;
    return typedRenameTargetBindingIdAtCursor(
      {
        typedDeclarationRanges: this.typedDeclarationRanges,
        typedDeclarationFieldRanges: this.typedDeclarationFieldRanges,
        propertyBindingRanges: this.propertyBindingRanges,
        templateHoleRanges: this.templateHoleRanges,
        doc: {
          statements: doc.statements,
          scalarProgram: doc.scalarProgram,
          propertyBindings: doc.propertyBindings,
          textTemplates: doc.textTemplates,
          numericBindings: doc.numericBindings
        }
      },
      this.view.state.selection.main.head
    );
  };

  currentCursorModuleSemanticTarget = (): ModuleSemanticTarget | null => {
    if (!this.typedSemanticMetadataFresh) return null;
    return moduleSemanticTargetAt(this.moduleSemanticRanges, this.view.state.selection.main.head);
  };

  currentCursorModuleSemanticResolution = (): ModuleSemanticCursorResolution => {
    const target = moduleSemanticTargetAt(this.moduleSemanticRanges, this.view.state.selection.main.head);
    if (!this.typedSemanticMetadataFresh) {
      const position = this.view.state.selection.main.head;
      const staleModuleSite = [
        ...this.moduleSemanticRanges.statementRanges?.values() ?? [],
        ...this.moduleSemanticRanges.staleStatementRanges?.values() ?? []
      ]
        .some((range) => position >= range.from && position <= range.to);
      if (target || staleModuleSite) return { kind: "stale", message: "Moduleのsemantic metadataが古いため、安全な対象を確定できません。compile完了後に再実行してください。" };
      return { kind: "none" };
    }
    if (!target) return { kind: "none" };
    return { kind: "target", target };
  };

  jumpToModuleSemanticTarget = (target: ModuleSemanticTarget): boolean => {
    if (this.protocol.composing || !this.typedSemanticMetadataFresh) return false;
    if (target.kind === "documentBinding") return this.jumpToBindingDeclaration(target.bindingId);
    const range = moduleSemanticDeclarationRange(this.moduleSemanticRanges, target);
    if (!range) return false;
    this.view.dispatch({
      selection: EditorSelection.single(range.from, range.to),
      scrollIntoView: true,
      annotations: [canvasCursorOrigin.of("canvas-cursor"), Transaction.addToHistory.of(false)]
    });
    this.view.focus();
    return true;
  };

  goToSourceDefinitionAtCursor = (): boolean => {
    const target = this.currentCursorModuleSemanticTarget();
    return target ? this.jumpToModuleSemanticTarget(target) : false;
  };

  getText = () => serializeEditorText(this.view.state.doc.toString(), this.format);

  /**
   * Uses CM6's structural Text.eq instead of toString() so a fresh full-string
   * allocation is not made on every check (e.g. on every preview pointermove).
   */
  hasPendingText = () => !this.view.state.doc.eq(this.committedDoc);

  /**
   * Whether `candidate` should replace `applied` (or a queued pending entry
   * of the same shape) for a single compiledDocumentRevision. A strictly
   * higher evaluationRequestRevision always supersedes - the existing,
   * preserved semantics for a genuinely newer (or out-of-order/stale)
   * response. At the *same* revision+request, only a pending -> current
   * upgrade counts as new information: parity mode's
   * deferScalarReferenceEvaluation path (useEvaluationEngine.ts) republishes
   * the "evaluating" placeholder && the later resolved shadow-reference
   * result under the identical (compiledDocumentRevision,
   * evaluationRequestRevision) pair - unlike Rust-first mode's
   * stale-asyncEvaluation republication, which carries an older revision
   * that the earlier `compiledDocumentRevision < current` check already
   * rejects, so it never collides this way. Any other same-revision+request
   * publication (current -> pending, || current -> current) is a true
   * duplicate && must not re-apply - this is what keeps
   * retryElementParameterCompletionIfNewlyCurrent from ever looping.
   */
  private supersedesApplied(
    candidate: { evaluationRequestRevision: number; evaluationIsCurrent: boolean },
    applied: { evaluationRequestRevision: number; evaluationIsCurrent: boolean } | undefined
  ): boolean {
    if (!applied) return true;
    if (candidate.evaluationRequestRevision !== applied.evaluationRequestRevision) {
      return candidate.evaluationRequestRevision > applied.evaluationRequestRevision;
    }
    return candidate.evaluationIsCurrent && !applied.evaluationIsCurrent;
  }

  /** Results are keyed by the compiled document revision captured at request start.
   * Keep at most the two newest future revisions; lower revisions are permanently stale. */
  setEvaluation = (publication: SourceEvaluationPublication) => {
    const current = this.store.getState().compiledDocumentRevision;
    if (publication.compiledDocumentRevision < current) return;
    const candidate = {
      evaluationRequestRevision: publication.evaluationRequestRevision,
      evaluationIsCurrent: publication.evaluationIsCurrent ?? true
    };
    if (this.appliedEvaluation?.compiledDocumentRevision === publication.compiledDocumentRevision &&
      !this.supersedesApplied(candidate, this.appliedEvaluation)) return;
    const pending = this.pendingEvaluations.get(publication.compiledDocumentRevision);
    if (pending && !this.supersedesApplied(candidate, pending)) return;
    this.pendingEvaluations.set(publication.compiledDocumentRevision, {
      evaluation: publication.evaluation,
      evaluationRequestRevision: candidate.evaluationRequestRevision,
      evaluationIsCurrent: candidate.evaluationIsCurrent
    });
    for (const revision of [...this.pendingEvaluations.keys()].sort((left, right) => left - right)) {
      if (revision < current || this.pendingEvaluations.size > 2) this.pendingEvaluations.delete(revision);
    }
    this.tryApplyPendingEvaluation();
  };

  jumpToElement = (elementId: ElementId) => {
    const range = this.statementRanges.get(elementId);
    if (!range) return;
    this.view.dispatch({
      selection: EditorSelection.cursor(range.from),
      scrollIntoView: true,
      annotations: [canvasCursorOrigin.of("canvas-cursor"), Transaction.addToHistory.of(false)]
    });
    this.uiStore.getState().setSelectedElementId(elementId);
  };

  jumpToBindingDeclaration = (bindingId: BindingId): boolean => {
    if (this.protocol.composing) return false;
    const range = this.typedDeclarationRanges.get(bindingId);
    if (!range) return false;
    this.view.dispatch({
      selection: EditorSelection.cursor(range.from),
      scrollIntoView: true,
      annotations: [canvasCursorOrigin.of("canvas-cursor"), Transaction.addToHistory.of(false)]
    });
    this.uiStore.getState().setSelectedBindingId(bindingId);
    this.view.focus();
    return true;
  };

  /**
   * Task 43: same shape as jumpToBindingDeclaration, but selects the declaration's
   * type annotation or initializer sub-span instead of
   * just moving the cursor to the statement's start. Returns false - without moving the
   * cursor at all - when the binding no longer resolves to a typed declaration || that
   * particular field's span is not currently trackable (e.g. a multi-line initializer,
   * || a dirty edit that fully replaced it); callers can fall back to
   * jumpToBindingDeclaration for a whole-statement jump in that case.
   */
  jumpToBindingDeclarationPart = (bindingId: BindingId, part: "type" | "initializer"): boolean => {
    if (this.protocol.composing) return false;
    const span = this.typedDeclarationFieldRanges.get(bindingId)?.[part];
    if (!span) return false;
    this.view.dispatch({
      selection: EditorSelection.single(span.from, span.to),
      scrollIntoView: true,
      annotations: [canvasCursorOrigin.of("canvas-cursor"), Transaction.addToHistory.of(false)]
    });
    this.uiStore.getState().setSelectedBindingId(bindingId);
    this.view.focus();
    return true;
  };

  /**
   * Task 45: selects a resolved property/control-flow `@name` binding's own
   * value span via Task 43's plain PropertyBindingRangeIndex (`occurrenceKey`
   * is Task 22's `propertyBindingOccurrenceKey(statementIndex, parameterKey)`).
   * Never re-parses the line && never guesses a position - returns false
   * without moving anything when the occurrence's span isn't currently
   * trackable (dirty-dropped, || the occurrence no longer compiles), so a
   * caller never lands on a stale/wrong location. Does not touch selection;
   * callers own selecting the consuming element first (mirroring
   * jumpToParameterValue).
   */
  jumpToPropertyBindingValue = (occurrenceKey: string): boolean => {
    if (this.protocol.composing) return false;
    const range = this.propertyBindingRanges.get(occurrenceKey);
    if (!range) return false;
    this.view.dispatch({
      selection: EditorSelection.single(range.span.from, range.span.to),
      scrollIntoView: true,
      annotations: [canvasCursorOrigin.of("canvas-cursor"), Transaction.addToHistory.of(false)]
    });
    this.view.focus();
    return true;
  };

  /**
   * Task 48 correction: selects a diagnostic's own already-resolved,
   * revision-stamped physicalSpan directly - for a reference occurrence
   * (undefined-binding/forward-binding-reference/self-initialization/a
   * reference-origin duplicate-binding) there is no dedicated Task 43 index
   * keyed by anything narrower than a whole binding's declaration, so this
   * is the only exact target. Re-validates at click time rather than
   * trusting the span was computed a moment ago: false (no-op, no movement)
   * on IME composition, a dirty/uncommitted buffer, a source revision that
   * has since moved on, || an out-of-bounds/empty segment. Never falls back
   * to any other position (e.g. the owning binding's declaration).
   */
  selectSourceSpan = (span: DslPhysicalSpan): boolean => {
    if (this.protocol.composing) return false;
    if (this.hasPendingText()) return false;
    const state = this.store.getState();
    if (span.sourceRevision !== state.doc.statementMap.sourceRevision) return false;
    const segment = span.segments[0];
    if (!segment || segment.from < 0 || segment.to < segment.from || segment.to > this.view.state.doc.length) return false;
    this.view.dispatch({
      selection: EditorSelection.single(segment.from, segment.to),
      scrollIntoView: true,
      annotations: [canvasCursorOrigin.of("canvas-cursor"), Transaction.addToHistory.of(false)]
    });
    this.view.focus();
    return true;
  };

  /**
   * Task 45: selects one text-template hole's brace-interior (`inner`) span
   * via Task 43's plain TemplateHoleRangeIndex. `holeIndex` is the hole's
   * position among Task 26's TextTemplateAst hole segments (all hole kinds
   * counted, in source order) - callers resolve it once against the compiled
   * TextTemplateAst's `dependencies`/`segments`, never here. Returns false
   * without moving anything if the occurrence/hole isn't currently
   * trackable.
   */
  jumpToTemplateHole = (occurrenceKey: string, holeIndex: number): boolean => {
    if (this.protocol.composing) return false;
    const hole = this.templateHoleRanges.get(occurrenceKey)?.holes[holeIndex];
    if (!hole) return false;
    this.view.dispatch({
      selection: EditorSelection.single(hole.inner.from, hole.inner.to),
      scrollIntoView: true,
      annotations: [canvasCursorOrigin.of("canvas-cursor"), Transaction.addToHistory.of(false)]
    });
    this.view.focus();
    return true;
  };

  jumpToElementEnd = (elementId: ElementId) => {
    if (this.protocol.composing) return false;
    const range = this.statementRanges.get(elementId);
    if (!range) return false;
    const doc = this.view.state.doc;
    if (
      !Number.isInteger(range.from) ||
      !Number.isInteger(range.to) ||
      range.from < 0 ||
      range.to < range.from ||
      range.to > doc.length
    ) return false;
    // Statement metadata owns the matching close brace even when the editor's
    // fold range intentionally omits an inline-header fallback. A creation
    // return belongs after the whole block, including its else branch.
    const closingBraceLine = range.statement.closeBraceLine;
    const mappedClosingBraceFrom = range.foldTargets
      .map((target) => target.foldTo)
      .sort((left, right) => right - left)[0];
    const canUseClosingBraceLine =
      closingBraceLine !== undefined &&
      closingBraceLine >= 1 &&
      closingBraceLine <= doc.lines &&
      mappedClosingBraceFrom !== undefined &&
      mappedClosingBraceFrom >= range.from &&
      mappedClosingBraceFrom <= doc.length &&
      doc.line(closingBraceLine).from === mappedClosingBraceFrom;
    const cursor = canUseClosingBraceLine ? doc.line(closingBraceLine).to : range.to;
    // Publish the external selection first, under the same guard as parameter
    // navigation, so its subscription cannot project this deliberate end
    // cursor back to the statement header.
    this.deferredExternalCursor = null;
    this.pendingPrimaryCursorProjection = false;
    this.publishingCanvasSelection = true;
    try {
      this.uiStore.getState().setSelectedElementId(elementId);
    } finally {
      this.publishingCanvasSelection = false;
    }
    this.view.dispatch({
      selection: EditorSelection.cursor(cursor),
      scrollIntoView: true,
      annotations: [canvasCursorOrigin.of("canvas-cursor"), Transaction.addToHistory.of(false)]
    });
    this.view.focus();
    return true;
  };

  /** Moves the cursor to the end of a physical line without touching Canvas
   * selection - used to focus an inserted draft statement that has no
   * corresponding CadElement/statement range yet (see jumpToElementEnd,
   * which does own the selection side effect for a real element). */
  jumpToLineEnd = (line: number): boolean => {
    if (this.protocol.composing) return false;
    const doc = this.view.state.doc;
    if (!Number.isInteger(line) || line < 1 || line > doc.lines) return false;
    const cursor = doc.line(line).to;
    this.deferredExternalCursor = null;
    this.pendingPrimaryCursorProjection = false;
    this.view.dispatch({
      selection: EditorSelection.cursor(cursor),
      scrollIntoView: true,
      annotations: [canvasCursorOrigin.of("canvas-cursor"), Transaction.addToHistory.of(false)]
    });
    this.view.focus();
    return true;
  };

  jumpToParameterValue = (elementId: ElementId, parameterKey: string): boolean => {
    if (this.protocol.composing) return false;
    const range = this.statementRanges.get(elementId);
    const element = this.store.getState().elements.find((candidate) => candidate.id === elementId);
    if (!range || !element) return false;
    const snapshot = { normalizedSource: this.view.state.doc.toString(), sourceRevision: this.store.getState().sourceRevision };
    const projection = statementProjectionAt(snapshot, range.from);
    if (!projection.ok || !projection.value) return false;
    const logicalText = logicalTextForProjection(projection.value);
    const committedSnapshot = { normalizedSource: this.committedDoc.toString(), sourceRevision: range.statement.sourceRevision };
    const committed = statementProjectionAt(committedSnapshot, range.from);
    const committedLineText = committed.ok && committed.value ? logicalTextForProjection(committed.value) ?? undefined : undefined;
    const target = logicalText ? resolveParameterValueSpan(logicalText, element, parameterKey, { committedLineText }) : null;
    const targetRange = target ? singlePhysicalSegment(snapshot, physicalSpanForStatementRange(projection.value, target)) : { ok: true as const, value: null };
    if (!targetRange.ok || !targetRange.value) {
      this.jumpToElement(elementId);
      this.view.focus();
      return false;
    }
    // If the destination sits inside the element's own folded statement range,
    // expand it first so the synchronous store subscription unfolds the text
    // before the cursor is dispatched into it, instead of landing on hidden text.
    const statementTarget = range.foldTargets.find((foldTarget) => foldTarget.branch === "statement");
    if (
      statementTarget &&
      statementTarget.foldFrom < targetRange.value.from &&
      targetRange.value.from < statementTarget.foldTo &&
      !isStatementExpanded(elementId, this.uiStore.getState().groupFoldById)
    ) {
      this.uiStore.getState().setFoldTargetExpanded({ elementId, branch: "statement" }, true);
    }
    // Store selection subscriptions project Canvas selection to line starts. Publish
    // this external selection under the existing loop guard before selecting the span.
    this.deferredExternalCursor = null;
    this.pendingPrimaryCursorProjection = false;
    this.publishingCanvasSelection = true;
    try {
      this.uiStore.getState().setSelectedElementId(elementId);
    } finally {
      this.publishingCanvasSelection = false;
    }
    this.view.dispatch({
      selection: EditorSelection.single(targetRange.value.from, targetRange.value.to),
      scrollIntoView: true,
      annotations: [canvasCursorOrigin.of("canvas-cursor"), Transaction.addToHistory.of(false)]
    });
    this.view.focus();
    return true;
  };

  /** Changes one proven value in the live source line. Keyboard repeats commit on keyup. */
  private stepSourceValue(direction: DslValueStepDirection) {
    if (this.protocol.composing) return false;
    const ui = this.uiStore.getState();
    if (pickModeIsActive(ui)) return false;
    const selection = this.view.state.selection;
    if (selection.ranges.length !== 1) return false;
    const main = selection.main;
    const elementId = elementIdAtCursor(this.statementRanges, main.from);
    const range = elementId ? this.statementRanges.get(elementId) : null;
    const element = elementId
      ? this.store.getState().elements.find((candidate) => candidate.id === elementId)
      : undefined;
    if (!range || !element) return this.stepTypedSourceValue(direction, main);
    const line = this.view.state.doc.lineAt(main.from);
    // Gate on whether the *statement* is a single physical line, not whether the
    // (usually collapsed) selection happens to sit within one line — a collapsed
    // cursor always has main.from === main.to, so it would otherwise always look
    // "same line" even while parked on a continuation row of a multi-line call.
    const sameLine = range.statement.line === range.statement.endLine;
    let change: ReturnType<typeof resolveDslValueStep>;
    let replaceRange: { from: number; to: number } | null = null;
    let selectionRange: { from: number; to: number } | null = null;
    if (sameLine) {
      const committedLineText = range.statement.line <= this.committedDoc.lines
        ? this.committedDoc.line(range.statement.line).text
        : undefined;
      change = resolveDslValueStep(line.text, element, { start: main.from - line.from, end: main.to - line.from }, direction, { committedLineText });
      if (change) {
        replaceRange = { from: line.from + change.from, to: line.from + change.to };
        selectionRange = { from: line.from + change.selection.start, to: line.from + change.selection.end };
      }
    } else {
      const snapshot = { normalizedSource: this.view.state.doc.toString(), sourceRevision: this.store.getState().sourceRevision };
      const projection = statementProjectionAt(snapshot, main.from);
      if (!projection.ok || !projection.value) return false;
      const logicalText = logicalTextForProjection(projection.value);
      if (!logicalText) return false;
      const logicalFrom = logicalOffsetForPhysicalPosition(projection.value, main.from);
      const logicalTo = logicalOffsetForPhysicalPosition(projection.value, main.to);
      if (logicalFrom === null || logicalTo === null) return false;
      const committedSnapshot = { normalizedSource: this.committedDoc.toString(), sourceRevision: range.statement.sourceRevision };
      const committed = statementProjectionAt(committedSnapshot, range.from);
      const committedLineText = committed.ok && committed.value ? logicalTextForProjection(committed.value) ?? undefined : undefined;
      change = resolveDslValueStep(logicalText, element, { start: logicalFrom, end: logicalTo }, direction, { committedLineText });
      if (change) {
        const replace = singlePhysicalSegment(snapshot, physicalSpanForStatementRange(projection.value, { start: change.from, end: change.to }));
        const nextSelection = singlePhysicalSegment(snapshot, physicalSpanForStatementRange(projection.value, change.selection));
        if (!replace.ok || !nextSelection.ok || !replace.value || !nextSelection.value) return false;
        replaceRange = replace.value;
        selectionRange = nextSelection.value;
      }
    }
    if (!change) {
      if (this.activeValueStepGesture) this.flush("command");
      return false;
    }
    if (!replaceRange || !selectionRange) return false;
    return this.commitStepChange(replaceRange, selectionRange, change.insert, direction);
  }

  /**
   * Dispatches one value-step edit && decides preview-vs-commit, shared by
   * every value-step source (legacy element attribute, typed declaration
   * initializer). This is the sole owner of the editorTransaction
   * commit/undo behavior for Alt+←/→: keyboard-repeat gesture coalescing
   * (`pendingKeyboardValueStep`/`activeValueStepGesture`) && the
   * one-commitText-per-burst Undo grouping apply identically regardless of
   * which caller resolved the edit, so a new steppable kind never needs its
   * own transaction/undo path - only its own edit-resolution branch above.
   */
  private commitStepChange(
    replaceRange: { from: number; to: number },
    selectionRange: { from: number; to: number },
    insert: string,
    direction: DslValueStepDirection
  ): boolean {
    this.view.dispatch({
      changes: { from: replaceRange.from, to: replaceRange.to, insert },
      selection: EditorSelection.single(selectionRange.from, selectionRange.to),
      annotations: Transaction.userEvent.of("input.stepValue")
    });
    const keyboardGesture = this.pendingKeyboardValueStep;
    this.pendingKeyboardValueStep = null;
    if (keyboardGesture && keyboardGesture.direction === direction && this.activeValueStepGesture) {
      this.cancelCommitTimer();
      // The store history remains untouched until keyup, while effectiveElements
      // still receives this valid projection so Canvas && evaluation keep pace.
      this.store.getState().setSourceEditorPreviewText(this.getText());
      return true;
    }
    return this.flush("command") !== "blocked-composition";
  }

  /**
   * Typed-span counterpart to the legacy branch above, tried only when the
   * cursor is not inside a CadElement statement (typedDeclaration
   * statements never have an elementId - see dslParser.ts's nonElementKinds).
   * Requires typed semantic metadata to be proven current for
   * the exact live buffer (typedSemanticMetadataFresh) before reading either
   * one - an expression RHS span can remain untouched &&
   * position-valid while an earlier, unrelated edit (not yet recompiled)
   * changes what its target should resolve to, && that staleness cannot be
   * detected from the span alone. No source re-parse || re-resolution here:
   * every lookup is an existing O(1) map already rebuilt on compile.
   */
  private stepTypedSourceValue(direction: DslValueStepDirection, main: { from: number; to: number }): boolean {
    const repeating = this.repeatingTypedInitializerStep;
    if (repeating && this.activeValueStepGesture) {
      if (main.from >= repeating.span.from && main.to <= repeating.span.to) {
        return this.stepTypedDeclarationInitializer(
          repeating.bindingId,
          repeating.span,
          repeating.declaredType,
          { start: main.from, end: main.to },
          direction
        );
      }
    }
    if (!this.typedSemanticMetadataFresh) return false;
    const doc = this.store.getState().doc;
    const selection = { start: main.from, end: main.to };

    const bindingId = typedDeclarationBindingIdAtCursor(this.typedDeclarationRanges, main.from);
    if (bindingId) {
      const span = this.typedDeclarationFieldRanges.get(bindingId)?.initializer;
      if (span && main.from >= span.from && main.from <= span.to) {
        const target = typedValueStepTargetForBinding(doc, bindingId);
        return this.stepTypedDeclarationInitializer(
          bindingId,
          span,
          target?.declaredType ?? null,
          selection,
          direction
        );
      }
      return false;
    }

    return false;
  }

  /** Preserves only a controller-authored declaration initializer target across held-key repeats. */
  private stepTypedDeclarationInitializer(
    bindingId: BindingId,
    span: { from: number; to: number },
    declaredType: ScalarType | null,
    selection: { start: number; end: number },
    direction: DslValueStepDirection
  ): boolean {
    const lengthBefore = this.view.state.doc.length;
    this.applyingTypedInitializerStep = true;
    try {
      const handled = this.stepTypedSpan(span, declaredType, selection, direction);
      if (handled && this.activeValueStepGesture) {
        this.repeatingTypedInitializerStep = {
          bindingId,
          span: { from: span.from, to: span.to + this.view.state.doc.length - lengthBefore },
          declaredType
        };
      }
      return handled;
    } finally {
      this.applyingTypedInitializerStep = false;
    }
  }

  /** Resolves && commits one typed literal step for a span already
   * proven position-valid && semantically fresh by the caller. */
  private stepTypedSpan(
    span: { from: number; to: number },
    declaredType: ScalarType | null,
    selection: { start: number; end: number },
    direction: DslValueStepDirection
  ): boolean {
    const value = this.view.state.doc.sliceString(span.from, span.to);
    const change = resolveTypedValueStep(value, declaredType, span, selection, direction);
    if (!change) {
      if (this.activeValueStepGesture) this.flush("command");
      return false;
    }
    return this.commitStepChange(
      { from: change.from, to: change.to },
      { from: change.selection.start, to: change.selection.end },
      change.insert,
      direction
    );
  }

  /**
   * Resolves only an exact, complete parameter-value selection before delegating
   * to the shared point/line/numeric pick commands. The outer
   * command flushes first, so this always runs against the current committed DSL.
   */
  private startPickFromSelection(): boolean {
    if (this.protocol.composing) return false;
    const ui = this.uiStore.getState();
    if (
      pickModeIsActive(ui)
    ) return false;

    const selection = this.view.state.selection;
    if (selection.ranges.length !== 1 || selection.main.empty) return false;
    const main = selection.main;
    const elementId = elementIdAtCursor(this.statementRanges, main.from);
    const range = elementId ? this.statementRanges.get(elementId) : null;
    const element = elementId
      ? this.store.getState().elements.find((candidate) => candidate.id === elementId)
      : undefined;
    if (!range || !element) return false;

    const snapshot = { normalizedSource: this.view.state.doc.toString(), sourceRevision: this.store.getState().sourceRevision };
    const projection = statementProjectionAt(snapshot, main.from);
    if (!projection.ok || !projection.value) return false;
    const logicalText = logicalTextForProjection(projection.value);
    if (!logicalText) return false;
    const committed = statementProjectionAt({ normalizedSource: this.committedDoc.toString(), sourceRevision: range.statement.sourceRevision }, range.from);
    const committedLineText = committed.ok && committed.value ? logicalTextForProjection(committed.value) ?? undefined : undefined;
    const target = getParameterDefinitions(element)
      .map((definition) => ({ definition, span: resolveParameterValueSpan(logicalText, element, definition.key, { committedLineText }) }))
      .find(({ span }) => {
        const physical = span ? singlePhysicalSegment(snapshot, physicalSpanForStatementRange(projection.value!, span)) : null;
        return physical?.ok && physical.value?.from === main.from && physical.value.to === main.to;
      });
    if (!target) return false;
    const commandId = parameterPickCommandId(target.definition.kind);
    return commandId ? dispatchCommand(commandId, { elementId: element.id, parameterKey: target.definition.key }) !== false : false;
  }

  private observeValueStepKeydown(event: KeyboardEvent, view: EditorView) {
    if (this.destroyed || this.protocol.composing || view.compositionStarted) return;
    const ui = this.uiStore.getState();
    if (pickModeIsActive(ui)) return;
    const binding = sourceEditorShortcutBindings(ui.shortcutSettings).find((candidate) => {
      const direction = valueStepDirectionForCommand(candidate.commandId);
      return direction !== null && bindingMatchesEvent(candidate, event) &&
        candidate.chords.some((chord) => codeMirrorKeyForChord(chord) !== null);
    });
    if (!binding) {
      if (!event.repeat && this.activeValueStepGesture) this.flush("command");
      return;
    }
    const direction = valueStepDirectionForCommand(binding.commandId);
    if (!direction) return;
    const candidate = valueStepGestureForKeyboardEvent(direction, event);
    if (this.activeValueStepGesture &&
      (!event.repeat || !sameValueStepGesture(this.activeValueStepGesture, candidate))) {
      this.flush("command");
    }
    this.activeValueStepGesture = candidate;
    this.pendingKeyboardValueStep = candidate;
    this.cancelCommitTimer();
  }

  private observeValueStepKeyup(event: KeyboardEvent) {
    const gesture = this.activeValueStepGesture;
    if (!gesture || !valueStepGestureEndsOnKeyup(gesture, event)) return;
    this.pendingKeyboardValueStep = null;
    this.flush("command");
  }

  private beginComposition() {
    if (this.activeValueStepGesture) this.flush("command");
    this.protocol = beginSourceComposition(this.protocol);
  }

  private endComposition() {
    this.drainCompositionQueue();
    this.publishCursorLine();
    if (this.flushAfterComposition) {
      this.flushAfterComposition = false;
      this.flush("blur");
    } else if (this.hasPendingText()) {
      this.scheduleCommit();
    }
  }

  pickCandidateElementIds = () => this.decorationIndex.pickLines.map((line) => line.elementId);

  applyPickCandidate = (elementId: ElementId) => {
    if (this.protocol.composing || this.flush("command") === "blocked-composition") return false;
    const candidate = this.currentPickCandidates().find((item) => item.elementId === elementId);
    if (!candidate) return false;
    this.uiStore.getState().setActivePickCursor({ elementId: candidate.elementId, optionIndex: 0 });
    return dispatchCommand("applySelectedPickCandidate", { completeCommandLineSession: true }) !== false;
  };

  openTextSearch = () => {
    openSearchPanel(this.view);
  };

  closeTextSearch = () => {
    closeSearchPanel(this.view);
  };

  focusSearch = () => this.view.focus();

  private tryApplyPendingEvaluation() {
    if (this.destroyed) return;
    const state = this.store.getState();
    const pending = this.pendingEvaluations.get(state.compiledDocumentRevision);
    if (!pending) return;
    if (!this.sourceIsApplied()) return;
    if (this.appliedEvaluation?.compiledDocumentRevision === state.compiledDocumentRevision &&
      !this.supersedesApplied(pending, this.appliedEvaluation)) return;
    const wasCurrent = this.appliedEvaluation?.evaluationIsCurrent ?? false;
    this.appliedEvaluation = {
      evaluation: pending.evaluation,
      compiledDocumentRevision: state.compiledDocumentRevision,
      evaluationRequestRevision: pending.evaluationRequestRevision,
      evaluationIsCurrent: pending.evaluationIsCurrent
    };
    this.pendingEvaluations.delete(state.compiledDocumentRevision);
    this.options.onEvaluationPresentationChange?.({ isLastGood: this.isShowingLastGoodEvaluation() });
    this.refreshDecorationIndex();
    // Evaluation changes don't re-arm CodeMirror's linter. Refresh the actual
    // diagnostic state every time, including recovery/re-error sequences.
    // refreshDiagnosticsNow selects the dirty-buffer layer when needed, so an
    // evaluation arriving during an edit cannot project committed diagnostics
    // onto shifted text.
    this.refreshDiagnosticsNow();
    this.retryElementParameterCompletionIfNewlyCurrent(wasCurrent, pending.evaluationIsCurrent);
  }

  /**
   * Element-property completion reports no candidates while evaluation is
   * not current (see cmAutocomplete.ts's elementParameter branch), so a
   * popup withheld purely for that reason never reopens on its own once
   * evaluation catches up - the user would have to retype. This fires
   * exactly once per pending -> current transition, && only when nothing
   * else is already showing (never interrupts an open, unrelated popup) &&
   * the cursor is still at an elementParameter position whose candidates
   * (computed from the now-current evaluation) are non-empty - otherwise
   * there is nothing worth reopening, && this must not loop || duplicate.
   */
  private retryElementParameterCompletionIfNewlyCurrent(wasCurrent: boolean, isCurrent: boolean) {
    if (wasCurrent || !isCurrent) return;
    if (this.protocol.composing || this.view.compositionStarted) return;
    if (completionStatus(this.view.state) !== null) return;
    if (!isElementParameterRetryContext(this.autocompleteOptions(), this.view)) return;
    this.view.dispatch({ annotations: Transaction.userEvent.of("input.type") });
  }

  private currentPickCandidates() {
    const ui = this.uiStore.getState();
    const documentState = this.store.getState();
    const evaluation = this.appliedEvaluation?.evaluation;
    if (!evaluation) return [];
    return pickCandidates(documentState.elements, evaluation, {
      activePointPickTarget: ui.activePointPickTarget,
      activeNumericReferencePickTarget: ui.activeNumericReferencePickTarget,
      activeLinePickTarget: ui.activeLinePickTarget,
      pickModeDraft: pickModeSessionForUi(ui)?.draft,
      commandLineSession: ui.commandLineSession,
      commandLinePickParentGroupId: ui.commandLineSession
        ? creationPlacementForTarget(
            documentState.elements,
            ui.commandLineSession.insertionTarget,
            documentState.evaluationLimitIndex
          ).parentGroupId
        : undefined,
      moduleSemanticContext: {
        moduleMaterialization: documentState.doc.moduleMaterialization,
        moduleSemanticAnalysis: documentState.doc.moduleSemanticAnalysis,
        sourceLexicalNamespace: documentState.doc.sourceLexicalNamespace,
        statementInfoByElementId: documentState.doc.statementMap?.byElementId
      }
    });
  }

  private runSave() {
    if (this.flush("save") === "blocked-composition") return true;
    dispatchCommand("saveDocument");
    return true;
  }

  private runPickApply() {
    const ui = this.uiStore.getState();
    if (!pickModeIsActive(ui)) return false;
    if (this.protocol.composing || this.flush("command") === "blocked-composition") return true;
    const cursor = ui.activePickCursor;
    if (!cursor || !this.currentPickCandidates().some((candidate) => candidate.elementId === cursor.elementId)) return false;
    return dispatchCommand("applySelectedPickCandidate", { completeCommandLineSession: true }) !== false;
  }

  private runPickNavigation(commandId: "selectNextPickCandidate" | "selectPreviousPickCandidate" | "selectNextPickOption" | "selectPreviousPickOption") {
    if (this.protocol.composing) return true;
    const ui = this.uiStore.getState();
    if (!pickModeIsActive(ui)) return false;
    dispatchCommand(commandId);
    return true;
  }

  /**
   * Escape never assumes IME composition is intercepted upstream: it checks the
   * controller's own composing flag first. `searchKeymap`'s own Escape binding
   * (registered ahead of this entry) already consumes the key when CM's search panel
   * is open, so this only runs when that panel is closed.
   */
  private runEscape() {
    if (this.protocol.composing) return false;
    if (this.options.isSourceSearchOpen?.()) {
      this.options.closeSourceSearch?.();
      return true;
    }
    const ui = this.uiStore.getState();
    if (ui.commandLineSession) {
      dispatchCommand("cancelCommandLineSession");
      return true;
    }
    const pickModeSession = pickModeSessionForUi(ui);
    if (pickModeSession) {
      dispatchCommand("cancelPickMode");
      return true;
    }
    this.flush("command");
    this.options.onRequestCanvasFocus?.();
    return true;
  }

  private handleContextMenu(event: MouseEvent, view: EditorView) {
    const ui = this.uiStore.getState();
    if (this.protocol.composing || pickModeIsActive(ui)) return false;
    const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
    if (pos === null) return false;
    const lineFrom = view.state.doc.lineAt(pos).from;
    if (this.flush("command") === "blocked-composition") return true;
    const elementId = elementIdAtCursor(this.statementRanges, lineFrom);
    if (!elementId || !this.store.getState().elements.some((element) => element.id === elementId) || !this.options.onRequestContextMenu) return false;
    event.preventDefault();
    if (this.uiStore.getState().selectedElementId !== elementId) {
      if (dispatchCommand("selectElement", { elementId }) === false) return true;
      if (!this.store.getState().elements.some((element) => element.id === elementId)) return true;
    }
    this.options.onRequestContextMenu(elementId, event.clientX, event.clientY);
    return true;
  }

  /**
   * Task 43: the ordered typed sub-spans (declaration name/type/initializer,
   * target/expression) for whichever typed statement's whole-line range contains `pos`,
   * if any. Reads only the compile-time-built, dirty-mapped field indices - never
   * re-parses. Empty when `pos` is not inside a typedDeclaration/set statement, || that
   * statement's fields are not currently resolvable (dirty-dropped, || a fail-closed
   * multi-segment span).
   */
  private typedFieldSpansAtCursor(pos: number): readonly { from: number; to: number }[] {
    const isSpan = (span: { from: number; to: number } | null): span is { from: number; to: number } => span !== null;
    const bindingId = typedDeclarationBindingIdAtCursor(this.typedDeclarationRanges, pos);
    if (bindingId) {
      const fields = this.typedDeclarationFieldRanges.get(bindingId);
      if (fields) return [fields.name, fields.type, fields.initializer].filter(isSpan).sort((a, b) => a.from - b.from);
    }
    return [];
  }

  /**
   * Task 43: narrows a text-template attribute's whole-value legacy span to the
   * specific hole `pos` falls inside, when one is tracked (most-specific-wins, mirroring
   * resolveParameterTargetAt's existing convention). Explicitly selects the hole's
   * `inner` (brace-interior) span, not `outer` - the click target is the bound
   * name/expression itself, not its delimiting braces. Falls back to the legacy span
   * itself - never guessed, never re-parsed - when no compiled hole index is available
   * (no template at this occurrence, || dirty-dropped).
   */
  private narrowToTemplateHole(pos: number, legacySpan: { from: number; to: number }): { from: number; to: number } {
    const elementId = elementIdAtCursor(this.statementRanges, pos);
    const statementIndex = elementId ? this.statementRanges.get(elementId)?.statement.statementIndex : undefined;
    if (statementIndex === undefined) return legacySpan;
    const hole = templateHoleAtPosition(this.templateHoleRanges, propertyBindingOccurrenceKey(statementIndex, "text"), pos);
    return hole ? hole.inner : legacySpan;
  }

  /**
   * Selects the whole editable value under a plain click that ended without a drag.
   * Runs on `mouseup` so CodeMirror's own pointer handling (drag-select, Mod-click
   * multi-selection) has already resolved `view.state.selection`; this only acts when
   * that outcome is a single collapsed cursor with no style keys held, otherwise it
   * defers entirely.
   *
   * A click on a typed property binding (Task 22's `@name` value) resolves solely
   * through the compile-time `propertyBindingRanges` index && returns before ever
   * calling `dslDocumentValueSpansAt` - that legacy path re-parses the clicked line on
   * every call (via `statementProjectionAt`/`parseDslSnapshot`), which Task 43's
   * plain-offset-index contract forbids for typed navigation. Every other click (an
   * ordinary literal value, a typed declaration/set field, a text-template hole) is
   * unchanged: legacy re-derives spans from the live buffer's line text on every call,
   * so it stays correct while dirty || while the document is fatal, && a click inside a
   * typed declaration/set statement || a text-template hole resolves through the other
   * compile-time typed span indices (Task 43), which stay accurate under dirty edits via
   * CM's own change mapping rather than a re-parse.
   */
  private handleValueClick(event: MouseEvent, view: EditorView) {
    if (event.button !== 0) return false;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return false;
    if (this.protocol.composing) return false;
    const selection = view.state.selection;
    if (selection.ranges.length !== 1 || !selection.main.empty) return false;
    const pos = selection.main.head;
    const propertySpan = propertyBindingSpanAt(this.propertyBindingRanges, pos);
    if (propertySpan) {
      view.dispatch({
        selection: EditorSelection.single(propertySpan.from, propertySpan.to),
        annotations: Transaction.addToHistory.of(false)
      });
      return true;
    }
    const result = dslDocumentValueSpansAt(
      { normalizedSource: view.state.doc.toString(), sourceRevision: this.store.getState().sourceRevision },
      pos
    );
    const legacySpan = result.ok ? result.value.find((candidate) => pos >= candidate.from && pos < candidate.to) : undefined;
    const span = legacySpan
      ? this.narrowToTemplateHole(pos, legacySpan)
      : this.typedFieldSpansAtCursor(pos).find((candidate) => pos >= candidate.from && pos < candidate.to);
    if (!span) return false;
    view.dispatch({
      selection: EditorSelection.single(span.from, span.to),
      annotations: Transaction.addToHistory.of(false)
    });
    return true;
  }

  /**
   * Tab/Shift-Tab cycles the selection between editable value spans within the current
   * statement (always one line — see dslParser.ts). Reuses dslLineValueSpans/
   * adjacentDslValueSpan, the exact same span source handleValueClick uses, so click &&
   * Tab always agree on what's a value && what isn't for an ordinary element statement's
   * own attrs/payload spans - that path && its order/count are unchanged. A
   * typedDeclaration/set statement line (which dslDocumentValueSpansAt always reports as
   * having no spans, see dslParser.ts's nonElementKinds) instead cycles through Task 43's
   * compile-time typed field spans. During IME composition the key is fully consumed (no
   * value-jump, no fallthrough to defaultKeymap's indentMore/indentLess either, since
   * letting that mutate the document mid-composition is unsafe); when there are no spans
   * of either kind || the selection crosses lines, this falls through so Tab keeps its
   * ordinary indent behavior.
   */
  private navigateValueSpan(direction: DslValueSpanDirection): boolean {
    if (this.protocol.composing) return true;
    const main = this.view.state.selection.main;
    if (this.view.state.doc.lineAt(main.from).number !== this.view.state.doc.lineAt(main.to).number) return false;
    const result = dslDocumentValueSpansAt(
      { normalizedSource: this.view.state.doc.toString(), sourceRevision: this.store.getState().sourceRevision },
      main.from
    );
    const spans = result.ok && result.value.length > 0 ? result.value : this.typedFieldSpansAtCursor(main.from);
    if (spans.length === 0) return false;
    const current = spans.find((span) => main.from >= span.from && main.from < span.to);
    const index = current ? spans.indexOf(current) : -1;
    const target = index >= 0
      ? spans[(index + (direction === "next" ? 1 : spans.length - 1)) % spans.length]
      : direction === "next"
        ? spans.find((span) => span.from > main.from) ?? spans[0]
        : [...spans].reverse().find((span) => span.to <= main.from) ?? spans.at(-1)!;
    if (!target) return false;
    this.view.dispatch({
      selection: EditorSelection.single(target.from, target.to),
      annotations: Transaction.addToHistory.of(false)
    });
    return true;
  }

  /** Inserts a continuation only at a complete top-level term boundary. */
  private autoContinueAtTermBoundary(view: EditorView): boolean {
    if (this.protocol.composing || view.compositionStarted) return false;
    const ui = this.uiStore.getState();
    if (pickModeIsActive(ui)) return true;
    const selection = view.state.selection;
    if (selection.ranges.length !== 1 || !selection.main.empty) return false;
    const pos = selection.main.head;
    const line = view.state.doc.lineAt(pos);
    const local = pos - line.from;
    const lexedLine = scanDslSource(view.state.doc.toString()).lines[line.number - 1]!;
    if (lexedLine.comments.some((comment) => local >= comment.start && local < comment.end)) return false;
    const code = lexedLine.code;
    if (local > code.length) return false;
    let from = local;
    let to = local;
    while (from > 0 && /[ \t]/.test(code[from - 1])) from -= 1;
    while (to < code.length && /[ \t]/.test(code[to])) to += 1;
    if (from === to) return false;
    const terms = splitDslTerms(code);
    const left = terms.find((term) => term.end === from);
    const right = terms.find((term) => term.start === to);
    if (!left || !right || left.text.includes("{") || right.text.includes("}")) return false;
    const elementId = elementIdAtCursor(this.statementRanges, pos);
    const statementStart = elementId ? this.statementRanges.get(elementId)?.from : line.from;
    const baseLine = view.state.doc.lineAt(statementStart ?? line.from);
    const indentation = baseLine.text.match(/^[ \t]*/)?.[0] ?? "";
    const insert = ` \\\n${indentation}  `;
    view.dispatch({
      changes: { from: line.from + from, to: line.from + to, insert },
      selection: EditorSelection.cursor(line.from + from + insert.length),
      annotations: [
        Transaction.userEvent.of("input.continuation"),
        isolateHistory.of("full")
      ]
    });
    return true;
  }

  flush = (reason: FlushReason): SourceEditFlushResult => {
    if (this.destroyed) return "clean";
    this.activeValueStepGesture = null;
    this.pendingKeyboardValueStep = null;
    this.repeatingTypedInitializerStep = null;
    if (!this.hasPendingText()) {
      this.store.getState().setSourceEditorPreviewText(null);
      return "clean";
    }
    if (this.protocol.composing) {
      this.flushAfterComposition ||= reason === "blur";
      return "blocked-composition";
    }
    this.cancelCommitTimer();
    const nextText = this.getText();
    const cursorLineAtBurstStart = this.burstStartCursorLine;
    this.burstStartCursorLine = null;
    this.store.getState().commitText(nextText, "editor", { cursorLineAtBurstStart });
    // A no-op source commit does not produce a source revision, but still closes the local burst.
    this.syncCommittedText(this.store.getState().sourceText);
    this.clearCmHistory();
    return "flushed";
  };

  destroy = () => {
    if (this.destroyed) return;
    // IME composition state is tied to a live, focused, attached DOM node: once
    // view.destroy() detaches it, there is no JS-level way to recover the
    // in-progress input. The app-level close guards (unsavedChangesGuard) already
    // refuse to close/unmount while composing, so this path should not be
    // reachable in practice; if it is, fail loudly in dev instead of silently
    // losing the composition.
    if (this.protocol.composing) {
      if (import.meta.env.DEV) {
        console.error(
          "SourceEditorController destroyed while an IME composition was active; " +
            "the in-progress input could not be recovered."
        );
      }
    } else if (this.hasPendingText()) {
      this.cancelCommitTimer();
      const nextText = this.getText();
      const cursorLineAtBurstStart = this.burstStartCursorLine;
      this.store.getState().commitText(nextText, "editor", { cursorLineAtBurstStart });
    }
    this.destroyed = true;
    this.unregisterSession();
    this.unsubscribe();
    this.unsubscribeUi();
    this.view.destroy();
  };

  /** CodeMirror-owned keys never enter this registry. An editor transaction may
   * decline && fall through; an app-exclusive match always consumes its key. */
  private sourceEditorShortcutKeymap(): KeyBinding[] {
    return sourceEditorShortcutBindings(this.uiStore.getState().shortcutSettings).flatMap((binding) =>
      binding.chords.flatMap((chord) => {
        const key = codeMirrorKeyForChord(chord);
        if (!key) return [];
        return [{
          key,
          run: (view) => {
            if (this.protocol.composing || view.compositionStarted) return true;
            const ui = this.uiStore.getState();
            if (pickModeIsActive(ui)) return false;
            const handled = dispatchCommand(binding.commandId, {
              currentCursorElementId: this.currentCursorElementId,
              currentSourceCursor: this.currentSourceCursor,
              currentCursorTypedRenameTargetBindingId: this.currentCursorTypedRenameTargetBindingId,
              currentCursorModuleSemanticTarget: this.currentCursorModuleSemanticTarget
            }) !== false;
            return binding.owner === "editorTransaction" ? handled : true;
          }
        } satisfies KeyBinding];
      })
    );
  }

  private crossFocusShortcutKeymap(): KeyBinding[] {
    return crossFocusShortcutBindings(this.uiStore.getState().shortcutSettings).flatMap((binding) =>
      binding.chords.flatMap((chord) => {
        const key = codeMirrorKeyForChord(chord);
        if (!key) return [];
        return [{
          key,
          run: (view) => {
            if (this.protocol.composing || view.compositionStarted) return true;
            if (binding.commandId === "saveDocument") this.runSave();
            else if (binding.commandId === "focusElementSearch") this.options.onRequestElementSearch?.();
            else dispatchCommand(binding.commandId);
            return true;
          },
          // CodeMirror's matcher treats an extra Shift as compatible with
          // `Mod-k`. Preserve its standard Shift-Mod-k delete-line command
          // instead of opening the app palette.
          ...(binding.commandId === "openCommandPalette"
            ? { shift: () => deleteLine(this.view) }
            : {})
        } satisfies KeyBinding];
      })
    );
  }

  private editorShortcutKeymap(): KeyBinding[] {
    // `Mod-k` opens the app palette, but `Mod-Shift-k` remains CodeMirror's
    // current-line deletion. CM treats the extra Shift as compatible with the
    // shorter binding, so reserve the exact owned chord ahead of cross-focus.
    return [
      { key: "Shift-Mod-k", run: () => deleteLine(this.view) },
      ...this.crossFocusShortcutKeymap(),
      ...this.sourceEditorShortcutKeymap()
    ];
  }

  private editorShortcutBindings(): KeyBinding[] {
    return [
      {
        key: "Alt-ArrowUp",
        run: (view) => this.moveCollapsedFoldedElement(view, "moveSelectedElementUp")
      },
      {
        key: "Alt-ArrowDown",
        run: (view) => this.moveCollapsedFoldedElement(view, "moveSelectedElementDown")
      },
      {
        any: (view, event) =>
          event.shiftKey && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k"
            ? deleteLine(view)
            : false
      },
      ...this.editorShortcutKeymap()
    ];
  }

  /** Lets CodeMirror keep its normal Option line move unless a collapsed element owns the visible row. */
  private moveCollapsedFoldedElement(
    view: EditorView,
    commandId: "moveSelectedElementUp" | "moveSelectedElementDown"
  ) {
    const foldedTargetForCurrentRow = () => {
      if (this.destroyed || !view.hasFocus || this.protocol.composing || view.compositionStarted ||
          view.state.selection.ranges.length !== 1) return null;
      const ui = this.uiStore.getState();
      if (pickModeIsActive(ui)) return null;
      const lineFrom = view.state.doc.lineAt(view.state.selection.main.head).from;
      return collapsedFoldTargetAtLine(this.statementRanges, this.store.getState().elements, ui.groupFoldById, lineFrom);
    };
    const initialTarget = foldedTargetForCurrentRow();
    if (!initialTarget) return false;
    if (this.flush("command") === "blocked-composition") return true;
    const target = foldedTargetForCurrentRow();
    const { sourceRevision, sourceText, docText } = this.store.getState();
    if (target?.elementId !== initialTarget.elementId || docText !== sourceText ||
        view.state.doc.toString() !== sourceText) return true;
    const head = view.state.selection.main.head;
    const context: CommandContext = {};
    this.foldedSourceMoveContexts.set(context, {
      direction: commandId === "moveSelectedElementUp" ? -1 : 1,
      elementId: target.elementId, sourceRevision, sourceText,
      isCurrent: () => this.store.getState().sourceRevision === sourceRevision &&
        view.state.selection.main.head === head && view.state.doc.toString() === sourceText &&
        foldedTargetForCurrentRow()?.elementId === target.elementId
    });
    try {
      dispatchCommand(commandId, context);
    } finally {
      this.foldedSourceMoveContexts.delete(context);
    }
    // Once the folded move owns the gesture, a rejected proof must not fall
    // through to CodeMirror's line-only move and split the folded block.
    return true;
  }

  private handleViewUpdate(update: ViewUpdate) {
    if (this.destroyed) return;
    const isExternal = update.transactions.some((transaction) =>
      transaction.annotation(modelPatchOrigin) ||
      transaction.annotation(textInsertionOrigin) ||
      transaction.annotation(resetOrigin)
    );
    if (update.docChanged) {
      // Task 48 correction: notify before any commit debounce, so a runtime
      // diagnostic marker becomes dirty/hidden on this exact keystroke.
      this.options.onEditorBufferChanged?.();
      // Any doc change anywhere invalidates typed set/declaration semantic
      // metadata currency immediately; only a fresh compile (refreshStatementRanges)
      // proves the typed binding metadata describes this exact buffer again.
      this.typedSemanticMetadataFresh = false;
      this.moduleSemanticRanges = mapModuleSemanticRangeIndex(this.moduleSemanticRanges, update.changes);
      if (!this.applyingTypedInitializerStep) this.repeatingTypedInitializerStep = null;
      this.statementRanges = mapStatementRangeIndex(this.statementRanges, update.changes);
      this.typedDeclarationRanges = mapTypedDeclarationRangeIndex(this.typedDeclarationRanges, update.changes);
      this.typedDeclarationFieldRanges = mapTypedDeclarationFieldRangeIndex(this.typedDeclarationFieldRanges, update.changes);
      this.templateHoleRanges = mapTemplateHoleRangeIndex(this.templateHoleRanges, update.changes);
      this.propertyBindingRanges = mapPropertyBindingRangeIndex(this.propertyBindingRanges, update.changes);
      this.scopeBodyRanges = mapScopeBodyRangeIndex(this.scopeBodyRanges, update.changes);
      this.staleDiagnosticBaseline = mapPositionedDiagnostics(this.staleDiagnosticBaseline, update.changes);
      // A dirty edit may have shifted an intact target || invalidated one of
      // its delimiter anchors. Reconcile CM's replacement set immediately;
      // range discovery itself still waits for a valid compiled snapshot.
      this.pendingFoldProjection = true;
      this.requestDecorationRefresh();
      // Do not leave an old runtime marker mapped through the text change for
      // the linter delay. This applies the same dirty-buffer layer the linter
      // will later compute, synchronously after the stale baseline was mapped.
      this.refreshDiagnosticsNow();
    }
    if (update.docChanged && !isExternal && !this.protocol.composing) {
      const wasPendingBeforeThisUpdate = !update.startState.doc.eq(this.committedDoc);
      if (!wasPendingBeforeThisUpdate) {
        this.burstStartCursorLine = useCadUiStore.getState().sourceCursorLine;
      }
      if (this.hasPendingText() && this.activeValueStepGesture) this.cancelCommitTimer();
      else if (this.hasPendingText()) this.scheduleCommit();
      else {
        this.burstStartCursorLine = null;
        this.cancelCommitTimer();
        this.clearCmHistory();
      }
    }
    if (update.selectionSet && !this.protocol.composing) {
      this.publishCursorLine();
      const cursorWasProjected = update.transactions.some((transaction) => transaction.annotation(canvasCursorOrigin));
      if (!isExternal && !cursorWasProjected && this.view.state.selection.ranges.length === 1) {
        const head = this.view.state.selection.main.head;
        const elementId = elementIdAtCursor(this.statementRanges, head);
        if (elementId && this.uiStore.getState().selectedElementId !== elementId) {
          this.publishingCanvasSelection = true;
          try {
            this.uiStore.getState().setSelectedElementId(elementId);
          } finally {
            this.publishingCanvasSelection = false;
          }
        }
        // A cursor position can never be inside both an element statement && a
        // typed declaration statement, so this never races with the branch above.
        const bindingId = typedDeclarationBindingIdAtCursor(this.typedDeclarationRanges, head);
        if (bindingId) {
          const subject = this.uiStore.getState().selectionSubject;
          if (subject.kind !== "binding" || subject.bindingId !== bindingId) {
            this.uiStore.getState().setSelectedBindingId(bindingId);
          }
        }
      }
    }
    if (update.docChanged) this.applyPendingUiSync();
  }

  private runUndo() {
    if (this.protocol.composing) return true;
    if (this.cancelActivePickForHistory()) return true;
    if (this.activeValueStepGesture) this.flush("command");
    // The editor owns only its uncommitted buffer. Never infer ownership from
    // CodeMirror's history depth || command result: a stale/local entry must
    // not prevent a clean editor from reaching the document history, while a
    // dirty buffer must never be flushed || discarded by document Undo.
    if (this.hasPendingText()) {
      undo(this.view);
      this.finishLocalHistoryAtCommitBoundary();
      return true;
    }
    dispatchCommand("undo");
    return true;
  }

  private runRedo() {
    if (this.protocol.composing) return true;
    if (this.cancelActivePickForHistory()) return true;
    if (this.activeValueStepGesture) this.flush("command");
    if (this.hasPendingText()) {
      redo(this.view);
      this.finishLocalHistoryAtCommitBoundary();
      return true;
    }
    dispatchCommand("redo");
    return true;
  }

  /** Restores the clean editor boundary after a local Undo/Redo reaches the
   * committed text. This is deliberately independent from the boolean result
   * of CodeMirror's command. */
  private finishLocalHistoryAtCommitBoundary() {
    if (this.hasPendingText()) return;
    this.cancelCommitTimer();
    this.burstStartCursorLine = null;
    this.activeValueStepGesture = null;
    this.pendingKeyboardValueStep = null;
    this.store.getState().setSourceEditorPreviewText(null);
    this.clearCmHistory();
    this.requestDecorationRefresh();
    forceLinting(this.view);
  }

  /** A command/pick session captures insertion state. Never mutate its source buffer
   * through CodeMirror history while it remains active. Cmd/Ctrl+Z/Y first cancel the
   * session && are consumed; a later press can edit text normally. */
  private cancelActivePickForHistory() {
    const ui = this.uiStore.getState();
    if (ui.commandLineSession) return dispatchCommand("cancelCommandLineSession") !== false;
    const pickModeSession = pickModeSessionForUi(ui);
    if (pickModeSession) {
      return dispatchCommand("cancelPickMode") !== false;
    }
    return false;
  }

  private scheduleCommit() {
    this.cancelCommitTimer();
    this.commitTimer = window.setTimeout(() => {
      this.commitTimer = null;
      this.flush("command");
    }, COMMIT_DELAY_MS);
  }

  private cancelCommitTimer() {
    if (this.commitTimer === null) return;
    window.clearTimeout(this.commitTimer);
    this.commitTimer = null;
  }

  private receive(envelope: PendingSourceUpdate) {
    if (this.destroyed) return;
    const result = receiveSourceUpdate(this.protocol, envelope, this.store.getState().sourceRevision);
    this.protocol = result.state;
    this.apply(result.action);
  }

  private drainCompositionQueue() {
    const result = endSourceComposition(this.protocol, this.store.getState().sourceRevision);
    this.protocol = result.state;
    for (const action of result.actions) this.apply(action);
    if (this.pendingDecorationRefresh) {
      this.pendingDecorationRefresh = false;
      this.refreshDecorationIndex();
    }
    this.applyPendingUiSync();
  }

  private apply(action: SourceUpdateProtocolAction) {
    if (!action || this.destroyed) return;
    if (action.kind === "consume-editor") {
      this.syncCommittedText(this.store.getState().sourceText);
      this.clearCmHistory();
      this.afterSourceUpdate();
      return;
    }
    if (action.kind === "apply-model-patch") {
      const changes = lineSplicesToSourceTextChanges(this.view.state.doc.toString(), action.update.splices);
      const changeSet = this.view.state.changes(changes);
      const viewport = captureSourceEditorViewport(
        this.view,
        this.uiStore.getState().selectedElementId,
        this.hasSourceFocus()
      );
      const mappedSelection = viewport.hadFocus
        ? selectionAfterModelPatch(this.view, changeSet)
        : null;
      this.view.dispatch({
        changes,
        ...(mappedSelection ? { selection: mappedSelection } : {}),
        effects: [setPatchHighlight.of(patchHighlightPayloadForChanges(this.view.state.doc, changeSet))],
        annotations: [modelPatchOrigin.of("model-patch"), Transaction.addToHistory.of(false)]
      });
      if (!viewport.hadFocus) this.deferredExternalCursor = viewport;
      restoreSourceEditorViewport(this.view, viewport);
      this.syncCommittedText(this.store.getState().sourceText);
      this.clearCmHistory();
      this.afterSourceUpdate();
      return;
    }
    if (action.kind === "apply-text-insertion") {
      const { update } = action;
      const current = this.store.getState();
      const beforeText = normalizeSourceTextForEditor(update.originalSourceText);
      const expectedText = `${beforeText.slice(0, update.editorFrom)}${update.editorInsert}${beforeText.slice(update.editorFrom)}`;
      if (
        this.view.state.doc.toString() !== beforeText ||
        !Number.isInteger(update.editorFrom) ||
        update.editorFrom < 0 ||
        update.editorFrom > beforeText.length ||
        normalizeSourceTextForEditor(current.sourceText) !== expectedText
      ) {
        this.reset(current.sourceText);
        this.protocol = createSourceUpdateProtocol(current.sourceRevision);
        this.afterSourceUpdate();
        return;
      }
      const changeSet = this.view.state.changes({
        from: update.editorFrom,
        to: update.editorFrom,
        insert: update.editorInsert
      });
      const viewport = captureSourceEditorViewport(
        this.view,
        this.uiStore.getState().selectedElementId,
        this.hasSourceFocus()
      );
      const mappedSelection = viewport.hadFocus
        ? selectionAfterModelPatch(this.view, changeSet)
        : null;
      this.view.dispatch({
        changes: changeSet,
        ...(mappedSelection ? { selection: mappedSelection } : {}),
        effects: [setPatchHighlight.of(patchHighlightPayloadForChanges(this.view.state.doc, changeSet))],
        annotations: [textInsertionOrigin.of("text-insertion"), Transaction.addToHistory.of(false)]
      });
      if (!viewport.hadFocus) this.deferredExternalCursor = viewport;
      restoreSourceEditorViewport(this.view, viewport);
      this.syncCommittedText(current.sourceText);
      this.clearCmHistory();
      this.afterSourceUpdate();
      return;
    }
    if (action.reason === "gap" || action.text === undefined) {
      const current = this.store.getState();
      this.reset(current.sourceText);
      this.protocol = createSourceUpdateProtocol(current.sourceRevision);
      this.afterSourceUpdate();
      return;
    }
    this.reset(action.text);
    this.afterSourceUpdate();
  }

  private reset(sourceText: string) {
    this.cancelCommitTimer();
    this.burstStartCursorLine = null;
    this.syncCommittedText(sourceText);
    // Clear before the doc-replace transaction dispatches, so no intermediate frame
    // shows the previous document's evaluation decorations over the new text.
    this.pendingEvaluations.clear();
    this.appliedEvaluation = null;
    this.decorationIndex = emptyDecorationIndex();
    this.options.onEvaluationPresentationChange?.({ isLastGood: false });
    const cursorLine = useCadUiStore.getState().sourceCursorLine;
    const cursorOffset = cursorLine === null
      ? null
      : this.cursorOffsetForLine(this.committedLogicalText, cursorLine);
    this.view.dispatch({
      changes: { from: 0, to: this.view.state.doc.length, insert: this.committedLogicalText },
      ...(cursorOffset === null ? {} : { selection: EditorSelection.cursor(cursorOffset) }),
      effects: [evaluationChanged.of(null), setPatchHighlight.of(null)],
      annotations: [resetOrigin.of("reset"), Transaction.addToHistory.of(false)]
    });
    this.clearCmHistory();
  }

  private restoreDeferredExternalCursor() {
    const snapshot = this.deferredExternalCursor;
    if (!snapshot) return;
    this.deferredExternalCursor = null;
    if (snapshot.primaryElementId !== this.uiStore.getState().selectedElementId) return;
    this.view.dispatch({
      selection: cursorAtSnapshotLocation(this.view, snapshot),
      annotations: Transaction.addToHistory.of(false)
    });
  }

  /**
   * A UI projection is allowed only after the matching source revision is in the CM document &&
   * its fresh (or safely mapped) ranges have been selected. This is the ordering gate for Canvas
   * selection && fold changes that arrive during source updates.
   */
  private afterSourceUpdate() {
    this.refreshStatementRanges();
    this.reconcileEvaluationForSource();
    this.refreshDecorationIndex();
    this.pendingSelectionSync = true;
    this.pendingFoldProjection = true;
    this.applyPendingUiSync();
    this.tryApplyPendingEvaluation();
    // Diagnostics may need to switch between the dirty layered view && the clean
    // store-diagnostics view even when this update carried no CM doc change (e.g. a
    // no-op text commit that only cleared history).
    forceLinting(this.view);
  }

  private refreshStatementRanges() {
    const state = this.store.getState();
    if (state.docText !== state.sourceText) {
      // sourceText currently has fatal diagnostics; doc is last-good from before
      // it, so its typed binding metadata no longer describes sourceText.
      this.typedSemanticMetadataFresh = false;
      return;
    }
    if (this.view.state.doc.toString() !== normalizeSourceTextForEditor(state.sourceText)) {
      // Never project a stale committed statement/span into another CM state.
      this.statementRanges = new Map();
      this.moduleSemanticRanges = { tokens: [], declarationByTarget: new Map() };
      this.typedDeclarationRanges = new Map();
      this.typedDeclarationFieldRanges = new Map();
      this.templateHoleRanges = new Map();
      this.propertyBindingRanges = new Map();
      this.scopeBodyRanges = [];
      this.typedSemanticMetadataFresh = false;
      this.refreshFoldGutter();
      return;
    }
    this.statementRanges = createStatementRangeIndex(
      this.view.state.doc,
      state.doc.statementMap,
      sourceOwnerByRuntimeElementId(state.doc)
    );
    this.typedDeclarationRanges = createTypedDeclarationRangeIndex(this.view.state.doc, state.doc.statementMap);
    this.typedDeclarationFieldRanges = createTypedDeclarationFieldRangeIndex(this.view.state.doc, state.doc.statementMap, state.doc.statements);
    this.templateHoleRanges = createTemplateHoleRangeIndex(this.view.state.doc, state.doc.statementMap, state.doc.statements, state.doc.textTemplates);
    this.propertyBindingRanges = createPropertyBindingRangeIndex(this.view.state.doc, state.doc.statementMap, state.doc.statements, state.doc.propertyBindings);
    this.scopeBodyRanges = state.doc.bindingAnalysis
      ? createScopeBodyRangeIndex(this.view.state.doc, state.doc.statementMap, state.doc.bindingAnalysis.catalog.scopeIndex)
      : [];
    this.moduleSemanticRanges = createModuleSemanticRangeIndex(state.doc);
    this.expressionFoldTargets = createExpressionFoldTargets(this.view.state.doc, state.doc);
    for (const id of this.collapsedExpressionIds) {
      if (!this.expressionFoldTargets.has(id)) this.collapsedExpressionIds.delete(id);
    }
    const liveModuleDefinitionIds = new Set(this.moduleSemanticRanges.moduleDefinitionFoldRanges?.keys() ?? []);
    for (const statementId of this.collapsedModuleDefinitionIds) {
      if (!liveModuleDefinitionIds.has(statementId)) this.collapsedModuleDefinitionIds.delete(statementId);
    }
    const liveModuleDefinitionParameterIds = new Set(this.moduleSemanticRanges.moduleDefinitionParameterFoldRanges?.keys() ?? []);
    for (const statementId of this.collapsedModuleDefinitionParameterIds) {
      if (!liveModuleDefinitionParameterIds.has(statementId)) this.collapsedModuleDefinitionParameterIds.delete(statementId);
    }
    this.staleDiagnosticBaseline = toStaleDiagnostics(this.view.state.doc, state.diagnostics);
    // doc.bindingAnalysis was just rebuilt from exactly this
    // live buffer's text - proven current until the next doc-changing transaction.
    this.typedSemanticMetadataFresh = true;
    this.refreshFoldGutter();
  }

  private refreshFoldGutter() {
    this.view.dispatch({
      annotations: [foldGutterRefresh.of("fold-gutter-refresh"), Transaction.addToHistory.of(false)]
    });
  }

  private reconcileEvaluationForSource() {
    const state = this.store.getState();
    for (const revision of this.pendingEvaluations.keys()) {
      if (revision < state.compiledDocumentRevision) this.pendingEvaluations.delete(revision);
    }
    // A Canvas model patch advances the compiled-document revision before its
    // asynchronous evaluation result returns. Keep the previous evaluation in
    // that interval so every element line keeps its gutter, line class, &&
    // generated-row widget instead of disappearing for one render frame.
    // refreshDecorationIndex rebuilds positions && model-owned state from the
    // current document, while evaluation-owned state is atomically replaced by
    // tryApplyPendingEvaluation once the matching result arrives.
    this.options.onEvaluationPresentationChange?.({ isLastGood: this.isShowingLastGoodEvaluation() });
  }

  private isShowingLastGoodEvaluation() {
    const state = this.store.getState();
    return Boolean(this.appliedEvaluation && state.docText !== state.sourceText && this.appliedEvaluation.compiledDocumentRevision === state.compiledDocumentRevision);
  }

  /** Extracted so tryApplyPendingEvaluation can recompute the exact same
   * diagnostics the CM linter itself would produce (see the comment there
   * for why forceLinting alone is not reliable for a second push within the
   * same document revision). */
  private diagnosticsExtensionSource(): DiagnosticsExtensionSource {
    return {
      isComposing: () => this.protocol.composing,
      hasPendingText: () => this.hasPendingText(),
      committedDiagnostics: () => [...this.store.getState().diagnostics, ...this.store.getState().bindingIssueDiagnostics],
      runtimeDiagnostics: () => this.runtimeDiagnostics(),
      staleBaseline: () => this.staleDiagnosticBaseline
    };
  }

  /** Imperative counterpart to the linter source. Unlike forceLinting this
   * always replaces CodeMirror's diagnostic state, including two evaluation
   * updates in the same document revision. Never runs during composition,
   * where the lint extension intentionally preserves its last result. */
  private refreshDiagnosticsNow() {
    if (this.destroyed || this.protocol.composing) return;
    this.view.dispatch(setDiagnostics(this.view.state, diagnosticsForCurrentView(this.view, this.diagnosticsExtensionSource())));
  }

  /** Read current source and evaluation freshness for the gutter and runtime
   * diagnostics. Pending CodeMirror text counts as dirty immediately, before
   * the edit reaches the document store; both callers use the shared predicate. */
  private currentRuntimeFreshnessInput() {
    const state = this.store.getState();
    return {
      isSourceDirty: state.docText !== state.sourceText || this.hasPendingText(),
      isEvaluationStale: !this.appliedEvaluation || this.appliedEvaluation.compiledDocumentRevision !== state.compiledDocumentRevision
    };
  }

  private isRuntimeBindingDisplayFreshForGutter() {
    return isRuntimeBindingDisplayFresh(this.currentRuntimeFreshnessInput());
  }

  /** Task 48: fresh TS/Rust ScalarEvaluation runtime errors adapted to
   * DslDiagnostic, for the gutter linter && the Problems popover. Computed
   * fresh on every call - never cached/pushed - so a dirty keystroke || a
   * stale evaluation makes this empty on the very next read, without waiting
   * for the next evaluation round-trip. Never re-parses: reuses this exact
   * compiled document's own Task 48 span context (state.doc.spans) and the
   * compile-owned property/numeric consumer indexes, both already O(1)/O(bindings). */
  public runtimeDiagnostics() {
    const state = this.store.getState();
    if (!state.doc.bindingAnalysis) return [];
    return runtimeScalarDiagnostics({
      computedScalarBindings: this.appliedEvaluation?.evaluation.computedScalarBindings,
      bindingAnalysis: state.doc.bindingAnalysis,
      statements: state.doc.statements,
      spans: state.doc.spans,
      elementIdByStatementIndex: state.doc.statementMap.elementIdByStatementIndex,
      propertySourcesByOccurrenceKey: state.doc.propertyBindings ?? new Map(),
      occurrenceKeysByBindingId: state.doc.occurrenceKeysByBindingId ?? new Map(),
      numericConsumerReferencesByBindingId: state.doc.numericConsumerReferencesByBindingId ?? new Map(),
      elements: state.elements,
      freshness: this.currentRuntimeFreshnessInput()
    });
  }

  private refreshDecorationIndex() {
    const state = this.store.getState();
    this.decorationIndex = createEvaluationDecorationIndex({
      ranges: this.statementRanges,
      elements: state.elements,
      evaluation: this.appliedEvaluation?.evaluation ?? null,
      groupFoldById: this.uiStore.getState().groupFoldById,
      pickCandidates: this.currentPickCandidates()
    });
    if (!this.destroyed && !this.protocol.composing) this.view.dispatch({ effects: evaluationChanged.of(null) });
    else this.pendingDecorationRefresh = true;
  }

  private requestDecorationRefresh() {
    if (this.protocol.composing) {
      this.pendingDecorationRefresh = true;
      return;
    }
    this.refreshDecorationIndex();
  }

  private handleElementStateGutterAction(lineFrom: number) {
    if (this.protocol.composing || this.flush("command") === "blocked-composition") return false;
    const elementId = elementIdAtCursor(this.statementRanges, lineFrom);
    if (!elementId || !this.store.getState().elements.some((element) => element.id === elementId)) return false;
    return dispatchCommand("cycleElementActivity", { elementId }) !== false;
  }

  private sourceIsApplied() {
    return this.protocol.appliedRevision === this.store.getState().sourceRevision;
  }

  private hasSourceFocus() {
    return this.view.hasFocus;
  }

  private applyPendingUiSync() {
    if (
      this.destroyed ||
      this.protocol.composing ||
      !this.sourceIsApplied() ||
      this.applyingUiSync ||
      (!this.pendingSelectionSync && !this.pendingFoldProjection)
    ) return;

    this.applyingUiSync = true;
    try {
      if (this.pendingSelectionSync) {
        this.pendingSelectionSync = false;
        this.expandSelectionAncestors();
        this.updateSecondarySelection();
        if (this.pendingPrimaryCursorProjection) {
          this.pendingPrimaryCursorProjection = false;
          this.projectPrimaryCursor();
        }
      }
      if (this.pendingFoldProjection) {
        this.pendingFoldProjection = false;
        this.projectFolds();
      }
    } finally {
      this.applyingUiSync = false;
    }
    // Expanding ancestors writes groupFoldById synchronously. Apply the single latest request only
    // after that write has completed, never against the preceding CM revision.
    if ((this.pendingSelectionSync || this.pendingFoldProjection) && this.sourceIsApplied()) {
      this.applyPendingUiSync();
    }
  }

  private updateSecondarySelection() {
    const ui = this.uiStore.getState();
    this.view.dispatch({
      effects: secondarySelectionEffect(ui.selectedElementIds, ui.selectedElementId, this.statementRanges),
      annotations: Transaction.addToHistory.of(false)
    });
  }

  private projectPrimaryCursor() {
    if (this.publishingCanvasSelection) return;
    // A Canvas selection always supersedes any deferred cursor snapshot left over from
    // an earlier unfocused model patch; otherwise a later focus() would restore the
    // stale snapshot over the cursor this projection is about to place.
    this.deferredExternalCursor = null;
    const primaryId = this.uiStore.getState().selectedElementId;
    const range = primaryId ? this.statementRanges.get(primaryId) : undefined;
    if (!range || this.view.state.selection.main.head === range.from) return;
    this.view.dispatch({
      selection: EditorSelection.cursor(range.from),
      scrollIntoView: true,
      annotations: [canvasCursorOrigin.of("canvas-cursor"), Transaction.addToHistory.of(false)]
    });
  }

  private expandSelectionAncestors() {
    const selectedId = this.uiStore.getState().selectedElementId;
    if (!selectedId) return;
    const elements = this.store.getState().elements;
    const byId = new Map(elements.map((element) => [element.id, element]));
    let current = byId.get(selectedId);
    while (current?.parentGroupId) {
      const parent = byId.get(current.parentGroupId);
      if (!parent) break;
      const target = {
        elementId: parent.id,
        branch: isConditionalGroupElement(parent) && current.conditionalBranch === "else"
          ? "else" as const
          : "primary" as const
      };
      if (!isFoldTargetExpanded(target, this.uiStore.getState().groupFoldById)) {
        this.uiStore.getState().setFoldTargetExpanded(target, true);
      }
      current = parent;
    }
  }

  private projectFolds() {
    const state = this.store.getState();
    const desired = [
      ...foldTargets(this.statementRanges, state.elements, this.uiStore.getState().groupFoldById),
      ...(this.typedSemanticMetadataFresh ? [...this.expressionFoldTargets.values()].filter(target => this.collapsedExpressionIds.has(target.statementId)) : []),
      ...moduleDefinitionFoldTargets(
        this.moduleSemanticRanges,
        this.collapsedModuleDefinitionIds,
        this.collapsedModuleDefinitionParameterIds
      )
    ]
      .sort((left, right) => left.from - right.from || right.to - left.to);
    const projection = foldProjectionTransaction(this.view.state, desired);
    if (!projection) return;
    this.view.dispatch({
      ...projection,
      annotations: [foldProjectionOrigin.of("fold-projection"), Transaction.addToHistory.of(false)]
    });
  }

  /** Keeps placeholder clicks on the same UI-state path as gutter && keyboard folds. */
  private createFoldPlaceholder(view: EditorView) {
    const placeholder = document.createElement("span");
    placeholder.textContent = "…";
    placeholder.setAttribute("aria-label", view.state.phrase("folded code"));
    placeholder.title = view.state.phrase("unfold");
    placeholder.className = "cm-foldPlaceholder";
    placeholder.onclick = (event) => {
      if (!(event.target instanceof Node)) return;
      const position = view.posAtDOM(event.target);
      const target = foldTargets(
        this.statementRanges,
        this.store.getState().elements,
        this.uiStore.getState().groupFoldById
      ).find((candidate) => candidate.from === position);
      if (target) this.changeFold(target, "unfold");
      else {
        const moduleTarget = moduleDefinitionFoldTargets(
          this.moduleSemanticRanges,
          this.collapsedModuleDefinitionIds,
          this.collapsedModuleDefinitionParameterIds
        ).find((candidate) => candidate.from === position);
        if (moduleTarget) this.changeModuleDefinitionFold(moduleTarget, "unfold");
        else {
          const expression = [...this.expressionFoldTargets.values()].find(target => target.from === position);
          if (expression) this.changeExpressionFold(expression, "unfold");
        }
      }
      event.preventDefault();
    };
    return placeholder;
  }

  private handleSelectionGutterMouseDown(lineFrom: number, event: MouseEvent) {
    if (!event.metaKey && !event.ctrlKey && !event.shiftKey) return false;
    const elementId = elementIdAtCursor(this.statementRanges, lineFrom);
    if (!elementId) return false;
    event.preventDefault();
    dispatchCommand("selectElement", {
      elementId,
      selectionMode: event.metaKey || event.ctrlKey ? "toggle" : "range"
    });
    return true;
  }

  /** Always consumes the click: @codemirror/language's built-in foldGutter click
   * fallback would otherwise mutate CM fold state directly when this returns false,
   * bypassing the app store entirely. */
  private handleFoldGutterClick(lineFrom: number, event: MouseEvent) {
    event.preventDefault();
    const target = foldTargetAtLine(this.statementRanges, this.store.getState().elements, lineFrom);
    if (target) this.changeFold(target, "toggle");
    else {
      const moduleTarget = moduleDefinitionFoldTargetAtLine(this.moduleSemanticRanges, lineFrom);
      if (moduleTarget) this.changeModuleDefinitionFold(moduleTarget, "toggle");
      else {
        const expression = this.expressionFoldAtLine(lineFrom);
        if (expression) this.changeExpressionFold(expression, "toggle");
      }
    }
    return true;
  }

  private changeFoldAtCursor(mode: "fold" | "unfold") {
    const lineFrom = this.view.state.doc.lineAt(this.view.state.selection.main.head).from;
    const target = foldTargetAtLine(this.statementRanges, this.store.getState().elements, lineFrom);
    if (target) return this.changeFold(target, mode);
    const moduleTarget = moduleDefinitionFoldTargetAtLine(this.moduleSemanticRanges, lineFrom);
    if (moduleTarget) return this.changeModuleDefinitionFold(moduleTarget, mode);
    const expression = this.expressionFoldAtLine(lineFrom);
    return expression ? this.changeExpressionFold(expression, mode) : false;
  }

  private expressionFoldAtLine(lineFrom: number): ExpressionFoldTarget | null {
    return this.typedSemanticMetadataFresh
      ? [...this.expressionFoldTargets.values()].find(target => target.lineFrom === lineFrom) ?? null : null;
  }

  private changeExpressionFold(target: ExpressionFoldTarget, mode: "fold" | "unfold" | "toggle") {
    if (this.protocol.composing) return true;
    if (!this.typedSemanticMetadataFresh) return false;
    const expanded = mode === "unfold" || (mode === "toggle" && this.collapsedExpressionIds.has(target.statementId));
    if (expanded) this.collapsedExpressionIds.delete(target.statementId);
    else this.collapsedExpressionIds.add(target.statementId);
    this.pendingFoldProjection = true;
    this.applyPendingUiSync();
    return true;
  }

  private changeFold(target: { elementId: string; branch: "statement" | "primary" | "else" }, mode: "fold" | "unfold" | "toggle") {
    if (this.protocol.composing) return true;
    const currentExpanded = isFoldTargetExpanded(target, this.uiStore.getState().groupFoldById);
    const expanded = mode === "toggle" ? !currentExpanded : mode === "unfold";
    this.uiStore.getState().setFoldTargetExpanded(target, expanded);
    return true;
  }

  private changeModuleDefinitionFold(
    target: ModuleDefinitionFoldTarget,
    mode: "fold" | "unfold" | "toggle"
  ) {
    if (this.protocol.composing) return true;
    const collapsedIds = target.branch === "parameters"
      ? this.collapsedModuleDefinitionParameterIds
      : this.collapsedModuleDefinitionIds;
    const branchCurrentlyExpanded = !collapsedIds.has(target.statementId);
    const expanded = mode === "toggle" ? !branchCurrentlyExpanded : mode === "unfold";
    if (expanded) collapsedIds.delete(target.statementId);
    else collapsedIds.add(target.statementId);
    this.pendingFoldProjection = true;
    this.applyPendingUiSync();
    return true;
  }

  private changeAllFolds(expanded: boolean) {
    if (this.protocol.composing) return true;
    for (const id of this.expressionFoldTargets.keys()) {
      if (expanded) this.collapsedExpressionIds.delete(id);
      else this.collapsedExpressionIds.add(id);
    }
    const moduleTargets = [...(this.moduleSemanticRanges.moduleDefinitionFoldRanges?.keys() ?? [])];
    for (const statementId of moduleTargets) {
      if (expanded) this.collapsedModuleDefinitionIds.delete(statementId);
      else this.collapsedModuleDefinitionIds.add(statementId);
    }
    const moduleParameterTargets = [...(this.moduleSemanticRanges.moduleDefinitionParameterFoldRanges?.keys() ?? [])];
    for (const statementId of moduleParameterTargets) {
      if (expanded) this.collapsedModuleDefinitionParameterIds.delete(statementId);
      else this.collapsedModuleDefinitionParameterIds.add(statementId);
    }
    const targets = [...this.statementRanges.values()].flatMap((range) => range.foldTargets);
    this.uiStore.getState().setFoldTargetsExpanded(targets, expanded);
    this.pendingFoldProjection = true;
    this.applyPendingUiSync();
    return true;
  }

  private syncCommittedText(sourceText: string) {
    this.format = sourceTextFormat(sourceText);
    this.committedLogicalText = normalizeSourceTextForEditor(sourceText);
    this.committedDoc = Text.of(this.committedLogicalText.split("\n"));
  }

  private publishCursorLine() {
    const line = this.view.state.doc.lineAt(this.view.state.selection.main.head).number;
    useCadUiStore.getState().setSourceCursorLine(line);
  }

  private cursorOffsetForLine(text: string, requestedLine: number) {
    const lines = text.split("\n");
    const lineIndex = Math.min(Math.max(requestedLine, 1), lines.length) - 1;
    let offset = 0;
    for (let index = 0; index < lineIndex; index += 1) offset += lines[index].length + 1;
    return offset;
  }

  private clearCmHistory() {
    this.view.dispatch({
      effects: this.historyCompartment.reconfigure([]),
      annotations: Transaction.addToHistory.of(false)
    });
    this.view.dispatch({
      effects: this.historyCompartment.reconfigure(history()),
      annotations: Transaction.addToHistory.of(false)
    });
    if (import.meta.env.DEV && (undoDepth(this.view.state) !== 0 || redoDepth(this.view.state) !== 0)) {
      throw new Error("CodeMirror history clear failed.");
    }
  }
}
