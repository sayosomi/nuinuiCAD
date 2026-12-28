import {
  AutomationDocument,
  type AutomationDocumentState
} from "./document/automationDocument";
import { reconcileStatements } from "./document/statementReconciler";
import {
  queryDslCompletion,
  type DslCompletionQueryResult,
  type DslCompletionRecoveryInput,
  type DslCompletionSemanticSnapshot
} from "./dsl/dslCompletionQuery";
import {
  queryDslConstructionCategoryQuickFixes,
  type DslConstructionCategoryQuickFixPlan
} from "./dsl/dslConstructionCategoryQuickFixQuery";
import {
  queryDslDefinition,
  type DslDefinitionQueryResult,
  type DslDefinitionSemanticSnapshot
} from "./dsl/dslDefinitionQuery";
import {
  queryDslDocumentSymbols,
  type DslDocumentSymbol
} from "./dsl/dslDocumentSymbolQuery";
import { createDslHoverQueryView } from "./dsl/dslHoverQueryView";
import { queryDslFixedColors, queryDslSourceColorSwatches, type DslFixedColorResult } from "./dsl/dslFixedColorQuery";
import { queryDslFolding, type DslFoldingRange } from "./dsl/dslFoldingQuery";
import {
  queryDslGeometryHoverDeclarationRange,
  queryDslGeometryHoverTarget,
  queryDslPlaceMirrorHoverTarget,
  queryDslLocalArgumentHoverTarget,
  queryDslComputedRecordHoverTarget,
  queryDslIterationBinderHoverTarget,
  queryDslNumericConstructionInputHoverTarget,
  queryDslTransformationHoverTarget,
  type DslPlaceMirrorHoverTarget,
  type DslGeometryHoverRange,
  type DslGeometryHoverTarget,
  type DslTransformationHoverTarget,
  type DslHoverSemanticSnapshot
} from "./dsl/dslHoverQuery";
import {
  planDslRenameEditsResult,
  queryDslRenameTarget,
  type DslRenameEditPlanResult,
  type DslRenameSemanticSnapshot,
  type DslRenameTarget
} from "./dsl/dslRenameQuery";
import {
  queryDslReferences,
  type DslReferencesQueryResult,
  type DslReferencesSemanticSnapshot
} from "./dsl/dslReferencesQuery";
import {
  queryDslSignatureHelp,
  type DslSignatureHelpQueryResult,
  type DslSignatureHelpSemanticSnapshot
} from "./dsl/dslSignatureHelpQuery";
import {
  queryDslSourceValueStep,
  queryDslSourceValueStepIntent,
  type DslSourceValueStepIntent,
  type DslSourceValueStepPlan
} from "./dsl/dslSourceValueStepQuery";
import {
  queryDslRandomNumberSourceEdit,
  type DslRandomNumberSourceEditPlan
} from "./dsl/dslRandomNumberSourceEditQuery";
import { queryDslThemeRoleColors, type DslThemeRoleColor } from "./dsl/dslThemeRoleColorQuery";
import {
  isDslTypoSuggestionDiagnosticCode,
  queryDslTypoSuggestions,
  type DslTypoSuggestionCandidate
} from "./dsl/dslTypoSuggestionQuery";
import type { DslDiagnostic } from "./dsl/dslTypes";
import {
  type SourceSnapshot
} from "./dsl/logicalStatementSourceMap";
import { MISSING_DECLARED_TYPE_CODE } from "./dsl/dslDeclarationParser";
import { CONSTRUCTION_CATEGORY_MISMATCH_CODE } from "./dsl/dslCallParser";
import {
  typedVariableQuickFixes,
  type TypedVariableQuickFixDescriptor
} from "./scalars/typedVariableQuickFixes";
import type { CompiledDslDocument } from "./dsl/dslDocument";
import type { LastGoodDslDocument } from "./document/canonicalDocument";
import {
  nuiDiagnosticsForState,
  toNuiDiagnostic,
  type NuiDiagnostic
} from "./nuiDiagnostics";
import { sameNuiDiagnosticFingerprint, type NuiDiagnosticFingerprint } from "./nuiDiagnosticFingerprint";
import { registerNuiLanguageSessionDocument } from "./internal/nuiLanguageSessionDocument";

const normalizedSourceFor = (sourceText: string): string => sourceText.replace(/\r\n/g, "\n");

export type NuiEvaluableDocumentSnapshot = {
  sourceRevision: number;
  sourceText: string;
  documentRevision: number;
  compiledDocumentRevision: number;
  compiled: LastGoodDslDocument;
};

export type NuiSourceValueStepResult = {
  sourceRevision: number;
  forward: DslSourceValueStepPlan | null;
  backward: DslSourceValueStepPlan | null;
};

export type NuiQuickFixInput = NuiDiagnosticFingerprint;

export type NuiQuickFixDiagnosticFingerprint = NuiQuickFixInput;

type NuiQuickFixEdit = {
  from: number;
  to: number;
  expectedText: string;
  newText: string;
};

export type NuiQuickFixPlan =
  | {
      kind: "typo-suggestion";
      diagnostic: NuiQuickFixDiagnosticFingerprint;
      sourceRevision: number;
      candidate: DslTypoSuggestionCandidate;
      edit: NuiQuickFixEdit;
    }
  | {
      kind: "typed-variable";
      diagnostic: NuiQuickFixDiagnosticFingerprint;
      sourceRevision: number;
      descriptor: TypedVariableQuickFixDescriptor;
      edit: NuiQuickFixEdit;
    }
  | {
      kind: "construction-category";
      diagnostic: NuiQuickFixDiagnosticFingerprint;
      sourceRevision: number;
      targetCategory: string;
      edit: NuiQuickFixEdit;
    };

/** Canonical native Quick Fix routes. Core dispatch and host coverage share
 * this registry so a new diagnostic under an existing plan cannot disappear. */
export const nuiNativeQuickFixPlanKinds={
  [MISSING_DECLARED_TYPE_CODE]:"typed-variable",
  "invalid-choice-literal":"typed-variable",
  [CONSTRUCTION_CATEGORY_MISMATCH_CODE]:"construction-category"
} as const satisfies Record<string,Exclude<NuiQuickFixPlan["kind"],"typo-suggestion">>;
export type NuiNativeQuickFixDiagnosticCode=keyof typeof nuiNativeQuickFixPlanKinds;
export const nuiNativeQuickFixDiagnosticCodes=Object.keys(nuiNativeQuickFixPlanKinds) as NuiNativeQuickFixDiagnosticCode[];
export const isNuiNativeQuickFixDiagnosticCode=(code:string):code is NuiNativeQuickFixDiagnosticCode=>Object.hasOwn(nuiNativeQuickFixPlanKinds,code);

type CurrentSemantic = DslCompletionSemanticSnapshot & {
  sourceText: string;
  compiled: CompiledDslDocument;
};

type TypoSuggestionResult = ReturnType<typeof queryDslTypoSuggestions>;

type TypoSuggestionCache = {
  sourceRevision: number;
  rawSourceText: string;
  normalizedSource: string;
  compiled: CompiledDslDocument;
  resultByDiagnostic: Map<DslDiagnostic, TypoSuggestionResult>;
};

const exactSourceFor = (sourceText: string, sourceRevision: number): SourceSnapshot => ({
  normalizedSource: normalizedSourceFor(sourceText),
  sourceRevision
});

const dslDiagnosticsFor = (compiled: CompiledDslDocument): readonly DslDiagnostic[] => [
  ...compiled.diagnostics,
  ...(compiled.bindingIssueDiagnostics ?? [])
];

const editForDescriptor = (descriptor: TypedVariableQuickFixDescriptor): NuiQuickFixEdit => ({
  from: descriptor.action.from,
  to: descriptor.action.to,
  expectedText: descriptor.action.expectedOldText,
  newText: descriptor.action.insert
});

const editForCategoryPlan = (plan: DslConstructionCategoryQuickFixPlan): NuiQuickFixEdit => ({
  from: plan.edit.from,
  to: plan.edit.to,
  expectedText: plan.edit.expectedText,
  newText: plan.edit.newText
});

const completionEditFor = (
  source: SourceSnapshot,
  result: ReturnType<typeof queryDslTypoSuggestions>,
  candidate: DslTypoSuggestionCandidate
): NuiQuickFixEdit | null => {
  if (!result) return null;
  const { from, to } = result.replacementRange;
  if (from < 0 || to <= from || to > source.normalizedSource.length) return null;
  return {
    from,
    to,
    expectedText: source.normalizedSource.slice(from, to),
    newText: candidate.label
  };
};

const completionSemanticFor = (
  state: AutomationDocumentState,
  source: SourceSnapshot
): CurrentSemantic | null => {
  const normalizedSource = normalizedSourceFor(state.sourceText);
  const compiled = state.currentCompiled;
  if (
    source.normalizedSource !== normalizedSource ||
    source.sourceRevision !== compiled.spans.sourceMap.sourceRevision ||
    compiled.spans.sourceMap.source !== normalizedSource
  ) return null;
  return {
    sourceRevision: source.sourceRevision,
    sourceText: normalizedSource,
    compiled,
    ...(compiled.bindingAnalysis ? { bindingAnalysis: compiled.bindingAnalysis } : {})
  };
};

const completionRecoveryFor = (
  state: AutomationDocumentState
): DslCompletionRecoveryInput | undefined => {
  if (state.currentCompiled.statementMap || !state.doc.statementMap?.statementIndexByStatementId) return undefined;

  try {
    const reconciled = reconcileStatements({
      namespaceTransition: state.doc.namespaceTransition,
      oldStatements: state.doc.statements,
      oldLines: state.doc.sourceLines,
      oldElementIds: state.doc.statementMap.elementIdByStatementIndex,
      oldStatementIds: state.doc.statementMap.statementIdByStatementIndex,
      newStatements: state.currentCompiled.statements,
      newLines: state.currentCompiled.sourceLines
    });
    const mappedStatementIds = new Map<number, string>();
    for (const [liveStatementIndex, statementId] of reconciled.assignedIds) {
      if (state.doc.statementMap.statementIndexByStatementId.has(statementId)) {
        mappedStatementIds.set(liveStatementIndex, statementId);
      }
    }
    if (mappedStatementIds.size === 0) return undefined;
    return {
      liveCompiled: state.currentCompiled,
      lastGoodCompiled: state.doc,
      mappedStatementIds
    };
  } catch {
    return undefined;
  }
};

export class NuiLanguageSession {
  private readonly document: AutomationDocument;
  private typoSuggestionCache: TypoSuggestionCache | null = null;

  constructor(sourceText: string, options?: { stagedRootScalarReferenceRoles?: true; namespaceTransition?: true }) {
    this.document = AutomationDocument.fromSource(sourceText, options?.stagedRootScalarReferenceRoles, options?.namespaceTransition);
    registerNuiLanguageSessionDocument(this, this.document);
  }

  getSource(): string {
    return this.document.getSource();
  }

  getSourceRevision(): number {
    return this.document.getState().currentCompiled.spans.sourceMap.sourceRevision;
  }

  replaceSource(sourceText: string): void {
    const previousState = this.document.getState();
    this.document.replaceSource(sourceText);
    const nextState = this.document.getState();
    if (
      previousState.sourceText !== nextState.sourceText ||
      previousState.currentCompiled !== nextState.currentCompiled ||
      previousState.currentCompiled.spans.sourceMap.sourceRevision !==
        nextState.currentCompiled.spans.sourceMap.sourceRevision
    ) {
      this.typoSuggestionCache = null;
    }
  }

  private typoSuggestionsFor(
    state: AutomationDocumentState,
    rawSourceText: string,
    source: SourceSnapshot,
    diagnostic: DslDiagnostic
  ): TypoSuggestionResult | undefined {
    const semantic = completionSemanticFor(state, source);
    if (
      !semantic ||
      rawSourceText !== state.sourceText ||
      normalizedSourceFor(rawSourceText) !== source.normalizedSource
    ) {
      this.typoSuggestionCache = null;
      return undefined;
    }

    let cached = this.typoSuggestionCache;
    if (
      !cached ||
      cached.sourceRevision !== source.sourceRevision ||
      cached.rawSourceText !== rawSourceText ||
      cached.normalizedSource !== source.normalizedSource ||
      cached.compiled !== state.currentCompiled
    ) {
      cached = {
        sourceRevision: source.sourceRevision,
        rawSourceText,
        normalizedSource: source.normalizedSource,
        compiled: state.currentCompiled,
        resultByDiagnostic: new Map()
      };
      this.typoSuggestionCache = cached;
    }

    const resultByDiagnostic = cached.resultByDiagnostic;
    if (resultByDiagnostic.has(diagnostic)) return resultByDiagnostic.get(diagnostic);

    const result = queryDslTypoSuggestions({ source, diagnostic, semantic });
    resultByDiagnostic.set(diagnostic, result);
    return result;
  }

  diagnostics(): readonly NuiDiagnostic[] {
    const state = this.document.getState();
    return nuiDiagnosticsForState(state.sourceText, state);
  }

  /** Identity of the current quick-fix authority, including recoverable errors. */
  quickFixCompilationIdentity(): object {
    return this.document.getState().currentCompiled;
  }

  completion(offset: number): DslCompletionQueryResult | null {
    const state = this.document.getState();
    const source = exactSourceFor(this.getSource(), this.getSourceRevision());
    const semantic = completionSemanticFor(state, source);
    const recovery = completionRecoveryFor(state);
    return queryDslCompletion({
      source,
      position: offset,
      ...(semantic ? { semantic } : {}),
      ...(recovery ? { recovery } : {})
    });
  }

  definition(offset: number): DslDefinitionQueryResult | null {
    const state = this.document.getState();
    const source = exactSourceFor(this.getSource(), this.getSourceRevision());
    const semantic = completionSemanticFor(state, source) as DslDefinitionSemanticSnapshot | null;
    return queryDslDefinition({ source, position: offset, ...(semantic ? { semantic } : {}) });
  }

  /** Called by the open-document producer before publishing its current entry. */
  prepareSourceHoverQueryView() {
    const state = this.document.getState();
    const source = exactSourceFor(state.sourceText, state.currentCompiled.spans.sourceMap.sourceRevision);
    const semantic = completionSemanticFor(state, source) as DslHoverSemanticSnapshot | null;
    return createDslHoverQueryView(source, state.currentCompiled, semantic ?? undefined);
  }

  hover(offset: number): DslGeometryHoverTarget | null {
    const state = this.document.getState();
    const source = exactSourceFor(this.getSource(), this.getSourceRevision());
    const semantic = completionSemanticFor(state, source) as DslHoverSemanticSnapshot | null;
    return queryDslGeometryHoverTarget({ source, position: offset, ...(semantic ? { semantic } : {}) });
  }

  transformationHover(offset: number): DslTransformationHoverTarget | null {
    const state = this.document.getState();
    const source = exactSourceFor(this.getSource(), this.getSourceRevision());
    const semantic = completionSemanticFor(state, source) as DslHoverSemanticSnapshot | null;
    return queryDslTransformationHoverTarget({ source, position: offset, ...(semantic ? { semantic } : {}) });
  }

  iterationBinderHover(offset: number): DslPlaceMirrorHoverTarget | null {
    const state = this.document.getState();
    const source = exactSourceFor(this.getSource(), this.getSourceRevision());
    const semantic = completionSemanticFor(state, source) as DslHoverSemanticSnapshot | null;
    return queryDslIterationBinderHoverTarget({ source, position: offset, ...(semantic ? { semantic } : {}) });
  }

  computedRecordHover(offset: number): DslPlaceMirrorHoverTarget | null {
    const state = this.document.getState();
    const source = exactSourceFor(this.getSource(), this.getSourceRevision());
    const semantic = completionSemanticFor(state, source) as DslHoverSemanticSnapshot | null;
    return queryDslComputedRecordHoverTarget({ source, position: offset, ...(semantic ? { semantic } : {}) });
  }

  numericConstructionInputHover(offset: number): DslPlaceMirrorHoverTarget | null {
    const state = this.document.getState();
    const source = exactSourceFor(this.getSource(), this.getSourceRevision());
    const semantic = completionSemanticFor(state, source) as DslHoverSemanticSnapshot | null;
    return queryDslNumericConstructionInputHoverTarget({ source, position: offset, ...(semantic ? { semantic } : {}) });
  }

  localArgumentHover(offset: number): DslPlaceMirrorHoverTarget | null {
    const source = exactSourceFor(this.getSource(), this.getSourceRevision());
    const semantic = completionSemanticFor(this.document.getState(), source);
    return queryDslLocalArgumentHoverTarget({ source, position: offset, ...(semantic ? { semantic } : {}) });
  }

  placeMirrorHover(offset: number): DslPlaceMirrorHoverTarget | null {
    const source = exactSourceFor(this.getSource(), this.getSourceRevision());
    return queryDslPlaceMirrorHoverTarget({ source, position: offset });
  }

  hoverDeclarationRange(elementId: string): DslGeometryHoverRange | null {
    const state = this.document.getState();
    const source = exactSourceFor(this.getSource(), this.getSourceRevision());
    const semantic = completionSemanticFor(state, source) as DslHoverSemanticSnapshot | null;
    return queryDslGeometryHoverDeclarationRange({ source, elementId, ...(semantic ? { semantic } : {}) });
  }

  references(offset: number): DslReferencesQueryResult | null {
    const state = this.document.getState();
    const source = exactSourceFor(this.getSource(), this.getSourceRevision());
    const semantic = completionSemanticFor(state, source) as DslReferencesSemanticSnapshot | null;
    return queryDslReferences({ source, position: offset, ...(semantic ? { semantic } : {}) });
  }

  prepareRename(offset: number): DslRenameTarget | null {
    const state = this.document.getState();
    const source = exactSourceFor(this.getSource(), this.getSourceRevision());
    const semantic = completionSemanticFor(state, source) as DslRenameSemanticSnapshot | null;
    return queryDslRenameTarget({ source, ...(semantic ? { semantic } : {}) }, offset);
  }

  rename(offset: number, newName: string): DslRenameEditPlanResult {
    const state = this.document.getState();
    const source = exactSourceFor(this.getSource(), this.getSourceRevision());
    const semantic = completionSemanticFor(state, source) as DslRenameSemanticSnapshot | null;
    return planDslRenameEditsResult(
      { source, ...(semantic ? { semantic } : {}) },
      offset,
      newName
    );
  }

  signatureHelp(offset: number): DslSignatureHelpQueryResult | null {
    const state = this.document.getState();
    const source = exactSourceFor(this.getSource(), this.getSourceRevision());
    const semantic = completionSemanticFor(state, source) as DslSignatureHelpSemanticSnapshot | null;
    return queryDslSignatureHelp({ source, position: offset, ...(semantic ? { semantic } : {}) });
  }

  foldingRanges(): readonly DslFoldingRange[] {
    const state = this.document.getState();
    const source = exactSourceFor(this.getSource(), this.getSourceRevision());
    const compiled = completionSemanticFor(state, source)?.compiled;
    return compiled
      ? queryDslFolding({ source, statements: compiled.statements, sourceMap: compiled.spans.sourceMap })
      : [];
  }

  documentSymbols(): readonly DslDocumentSymbol[] {
    const state = this.document.getState();
    const source = exactSourceFor(this.getSource(), this.getSourceRevision());
    const compiled = completionSemanticFor(state, source)?.compiled;
    return compiled
      ? queryDslDocumentSymbols({ source, statements: compiled.statements, sourceMap: compiled.spans.sourceMap })
      : [];
  }

  fixedColors(): readonly DslFixedColorResult[] {
    const state = this.document.getState();
    const source = exactSourceFor(this.getSource(), this.getSourceRevision());
    const semantic = completionSemanticFor(state, source);
    return queryDslFixedColors({ source, semantic: semantic ?? undefined });
  }

  sourceColorSwatches(): readonly DslFixedColorResult[] {
    const state = this.document.getState();
    const source = exactSourceFor(this.getSource(), this.getSourceRevision());
    const semantic = completionSemanticFor(state, source);
    return queryDslSourceColorSwatches({ source, semantic: semantic ?? undefined });
  }

  themeRoleColors(): readonly DslThemeRoleColor[] {
    const state = this.document.getState();
    const source = exactSourceFor(this.getSource(), this.getSourceRevision());
    const semantic = completionSemanticFor(state, source);
    return queryDslThemeRoleColors({ source, semantic: semantic ?? undefined });
  }

  sourceValueStep(offset: number): NuiSourceValueStepResult | null {
    const forward = this.sourceValueStepForSelection({ start: offset, end: offset }, 1);
    const backward = this.sourceValueStepForSelection({ start: offset, end: offset }, -1);
    if (!forward && !backward) return null;
    return { sourceRevision: this.getSourceRevision(), forward, backward };
  }

  sourceValueStepForSelection(
    selection: { start: number; end: number },
    direction: 1 | -1
  ): DslSourceValueStepPlan | null {
    const state = this.document.getState();
    const source = exactSourceFor(this.getSource(), this.getSourceRevision());
    const semantic = completionSemanticFor(state, source);
    return queryDslSourceValueStep({
      source,
      semantic: semantic ?? undefined,
      selections: [selection],
      direction
    });
  }

  sourceValueStepIntentForSelection(
    selection: { start: number; end: number },
    direction: 1 | -1
  ): DslSourceValueStepIntent {
    const source = exactSourceFor(this.getSource(), this.getSourceRevision());
    const semantic = completionSemanticFor(this.document.getState(), source);
    return queryDslSourceValueStepIntent({ source, semantic: semantic ?? undefined, selections: [selection], direction });
  }

  randomNumberSourceEditForSelections(
    selections: readonly { start: number; end: number }[],
    generatedLiteral: string
  ): DslRandomNumberSourceEditPlan | null {
    const state = this.document.getState();
    const source = exactSourceFor(this.getSource(), this.getSourceRevision());
    const semantic = completionSemanticFor(state, source);
    return queryDslRandomNumberSourceEdit({
      source,
      semantic: semantic ?? undefined,
      selections,
      generatedLiteral
    });
  }

  quickFixes(input: NuiQuickFixInput): readonly NuiQuickFixPlan[] {
    if (input.source !== "nuinuiCAD") return [];
    const state = this.document.getState();
    const rawSourceText = state.sourceText;
    const source = exactSourceFor(rawSourceText, state.currentCompiled.spans.sourceMap.sourceRevision);
    const semantic = completionSemanticFor(state, source);
    if (!semantic) return [];

    const projectedDiagnostics = this.diagnostics();
    const target = projectedDiagnostics.find((diagnostic) => sameNuiDiagnosticFingerprint(input, diagnostic));
    if (!target) return [];

    const rawDiagnostic = dslDiagnosticsFor(semantic.compiled).find((diagnostic) => {
      const projected = toNuiDiagnostic(rawSourceText, diagnostic);
      return projected ? sameNuiDiagnosticFingerprint(input, projected) : false;
    });
    if (!rawDiagnostic) return [];

    const fingerprint: NuiQuickFixDiagnosticFingerprint = {
      source: target.source,
      code: target.code!,
      range: target.range
    };
    const plans: NuiQuickFixPlan[] = [];

    if (isDslTypoSuggestionDiagnosticCode(rawDiagnostic.code)) {
      const result = this.typoSuggestionsFor(state, rawSourceText, source, rawDiagnostic);
      if (!result) return plans;
      for (const candidate of result.candidates) {
        const edit = completionEditFor(source, result, candidate);
        if (edit) plans.push({
          kind: "typo-suggestion",
          diagnostic: fingerprint,
          sourceRevision: source.sourceRevision,
          candidate,
          edit
        });
      }
    }

    const nativeKind=rawDiagnostic.code&&isNuiNativeQuickFixDiagnosticCode(rawDiagnostic.code)?nuiNativeQuickFixPlanKinds[rawDiagnostic.code]:null;
    if (nativeKind === "typed-variable") {
      const descriptorsByDiagnostic = typedVariableQuickFixes(
        semantic.sourceText,
        semantic.compiled.statements,
        semantic.compiled.diagnostics
      );
      for (const [index, diagnostic] of semantic.compiled.diagnostics.entries()) {
        const projected = toNuiDiagnostic(rawSourceText, diagnostic);
        if (!projected || !sameNuiDiagnosticFingerprint(input, projected)) continue;
        for (const descriptor of descriptorsByDiagnostic[index] ?? []) {
          plans.push({
            kind: "typed-variable",
            diagnostic: fingerprint,
            sourceRevision: source.sourceRevision,
            descriptor,
            edit: editForDescriptor(descriptor)
          });
        }
      }
    }

    if (nativeKind === "construction-category") {
      const categoryPlans = queryDslConstructionCategoryQuickFixes({
        source,
        diagnostic: rawDiagnostic,
        semantic: {
          sourceRevision: source.sourceRevision,
          sourceText: semantic.sourceText,
          compiled: semantic.compiled
        }
      });
      plans.push(...categoryPlans.map((plan) => ({
        kind: "construction-category" as const,
        diagnostic: fingerprint,
        sourceRevision: source.sourceRevision,
        targetCategory: plan.targetCategory,
        edit: editForCategoryPlan(plan)
      })));
    }

    return plans;
  }

  runtimeEvaluationSnapshot(): NuiEvaluableDocumentSnapshot | null {
    const state = this.document.getState();
    const sourceText = this.getSource();
    const normalizedSource = normalizedSourceFor(sourceText);
    const sourceRevision = this.getSourceRevision();
    if (
      state.status === "fatal" ||
      state.docText !== sourceText ||
      state.currentCompiled.spans.sourceMap.source !== normalizedSource ||
      state.currentCompiled.spans.sourceMap.sourceRevision !== sourceRevision ||
      state.doc.spans.sourceMap.source !== normalizedSource ||
      state.doc.spans.sourceMap.sourceRevision !== sourceRevision
    ) return null;
    return {
      sourceRevision,
      sourceText: normalizedSource,
      documentRevision: state.revision,
      compiledDocumentRevision: state.compiledRevision,
      compiled: state.doc
    };
  }
}

export const createNuiLanguageSession = (
  sourceText: string, options?: { stagedRootScalarReferenceRoles?: true; namespaceTransition?: true }
): NuiLanguageSession => new NuiLanguageSession(sourceText, options);
