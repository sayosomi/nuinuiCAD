import { planLexicalCaptureRename } from "../document/lexicalCaptureRename";
import { changesSewingLayerFilter } from "./sewingSourceEdit";
import { findPanelField } from "./sewingLanguage";
import { semanticRenameOccurrencesRemainStable } from "../document/semanticRenameOccurrenceProof";
import { sourceDeclarationsInNamespace, sourceNamespaceForKind } from "./sourceLexicalNamespaceIndex";
import { moduleExportShorthandSlotAt, moduleShorthandParameterTargetAt } from "./moduleSemanticEditor";
import { collectionMappedValuesOf } from "./geometryArraySemantics";
import { exactPhysicalSpan } from "./dslDiagnosticSpan";
import { compileDslDocument, sourceInterpretationFor, type CompiledDslDocument } from "./dslDocument";
import {
  createDslSemanticOccurrenceIndex, dslSemanticOccurrenceSet,
  dslSemanticIdentityKey,
  dslSemanticReferenceOccurrenceAt,
  type DslSemanticIdentity,
  type DslSemanticOccurrenceIndex
} from "./dslSemanticOccurrenceIndex";
import type { SourceRevision, SourceSnapshot } from "./logicalStatementSourceMap";
import type { BindingAnalysis } from "../scalars/bindingAnalysis";
import { isBuiltinConstantName } from "../scalars/builtinConstants";
import { tokenizeScalarExpression } from "../scalars/expressionTokenizer";
import { IDENTIFIER_PATTERN } from "../scalars/literalScanner";
import {
  analyzeTypedBindingRenameInDocument,
  type TypedRenameAnalysisRejected
} from "../document/typedRenameAnalysis";
import {
  projectTypedRenameEdits, exactRenameEditsMatchSource, exactRenameEditsCoverOccurrences, directConstEditsExactlyCover, type DirectConstRelocation,
  type TypedRenameSpliceEntry
} from "../document/typedRenameSplice";
import {
  analyzeModuleSemanticRename,
  analyzeRecordSemanticRename,
  moduleSemanticStableFingerprint,
  type ModuleRenameAnalysisRejected,
  type RecordRenameAnalysisRejected
} from "../document/moduleSemanticRenameAnalysis";
import {
  analyzeRename,
  projectElementRenameEdits,
  validateElementRenameRequest,
  validateRenameReferenceStability,
  type RenameAnalysisRejected
} from "../document/renameAnalysis";
import { compileSourceSemanticRenameCandidate } from "../document/sourceSemanticRenameCandidate";
import { sourceOwnerForRuntimeElementId } from "./sourceOwnership";
import { formatDslName, isAuthoredDslName } from "./dslTokens";
import type { ElementId } from "../types/geometry";

export type DslRenameTarget = {
  sourceRevision: SourceRevision;
  oldName: string;
  range: { from: number; to: number };
};

export type DslRenameEdit = {
  from: number;
  to: number;
  expectedText: string;
  newText: string;
};

export type DslRenameEditPlan = {
  sourceRevision: SourceRevision;
  target: DslRenameTarget;
  edits: readonly DslRenameEdit[];
};

export type DslRenameRejection =
  | { reason: "invalid-name"; message: string }
  | { reason: "same-scope-collision"; conflictingName: string; conflictingLine?: number;
      conflictingGroup?: { statementId: string; sourceRevision: SourceRevision; range: { from: number; to: number } } }
  | { reason: "reference-resolution-change"; family: "typed"; referencedName: string }
  | { reason: "reference-resolution-change"; family: "element"; line?: number }
  | { reason: "reference-resolution-change"; family: "module" }
  | { reason: "reference-resolution-change"; family: "record" }
  | { reason: "unavailable" };

export type DslRenameEditPlanResult =
  | { status: "ok"; plan: DslRenameEditPlan }
  | { status: "rejected"; rejection: DslRenameRejection };

// Only the unqualified planner can produce this internal result, after
// validating the target and constructing the exact authored candidate.
// It distinguishes a failed hypothetical compilation from unavailable input.
type UnqualifiedRenameRejection = DslRenameRejection | { reason: "candidate-semantic-failure" };
type UnqualifiedRenameResult = Extract<DslRenameEditPlanResult, { status: "ok" }>
  | { status: "rejected"; rejection: UnqualifiedRenameRejection };
const candidateSemanticFailure = (): UnqualifiedRenameRejection => ({ reason: "candidate-semantic-failure" });

export type DslRenameSemanticSnapshot = {
  sourceRevision: SourceRevision;
  sourceText?: string;
  compiled?: CompiledDslDocument;
  bindingAnalysis?: BindingAnalysis;
};

export type DslRenameSnapshot = {
  source: SourceSnapshot;
  semantic?: DslRenameSemanticSnapshot;
};

type RenameIdentity = DslSemanticIdentity;
type RenameCandidate = { from: number; to: number; identity: RenameIdentity };
type ExactSnapshot = { source: SourceSnapshot; compiled: CompiledDslDocument };

const semanticSourceText = (semantic: DslRenameSemanticSnapshot) =>
  semantic.sourceText ?? semantic.compiled?.spans.sourceMap.source;

const exactSnapshot = (snapshot: DslRenameSnapshot): ExactSnapshot | null => {
  const { source, semantic } = snapshot;
  if (
    source.normalizedSource.includes("\r") ||
    !semantic?.compiled ||
    semantic.sourceRevision !== source.sourceRevision ||
    semanticSourceText(semantic) !== source.normalizedSource
  ) return null;
  const compiled = semantic.bindingAnalysis && semantic.compiled.bindingAnalysis !== semantic.bindingAnalysis
    ? { ...semantic.compiled, bindingAnalysis: semantic.bindingAnalysis }
    : semantic.compiled;
  if (
    compiled.spans.sourceMap.sourceRevision !== source.sourceRevision ||
    compiled.spans.sourceMap.source !== source.normalizedSource ||
    compiled.diagnostics.some((diagnostic) => diagnostic.severity === "error")
  ) return null;
  return { source, compiled };
};

const physicalRange = (
  compiled: CompiledDslDocument,
  statementIndex: number,
  span: { start: number; end: number }
) => {
  const statement = compiled.statements[statementIndex];
  if (!statement) return null;
  const physical = exactPhysicalSpan(compiled.spans, statement, span);
  return physical?.segments.length === 1 ? physical.segments[0] ?? null : null;
};

const lineNumberAtOffset = (source: string, offset: number): number | undefined => {
  if (!Number.isInteger(offset) || offset < 0 || offset > source.length) return undefined;
  let line = 1;
  for (let index = 0; index < offset; index += 1) {
    if (source[index] === "\n") line += 1;
  }
  return line;
};

const renameOccurrences = (index: DslSemanticOccurrenceIndex) =>
  index.occurrences.filter(({ identity }) => {
    return identity.kind !== "module" || identity.target.kind !== "moduleElementLocalVariable";
  });

const candidatesFor = (compiled: CompiledDslDocument): RenameCandidate[] =>
  renameOccurrences(createDslSemanticOccurrenceIndex(compiled));

const candidateAt = (compiled: CompiledDslDocument, position: number): { candidate: RenameCandidate; target: DslRenameTarget; occurrenceIndex:DslSemanticOccurrenceIndex } | null => {
  const index = createDslSemanticOccurrenceIndex(compiled);
  const occurrences = renameOccurrences(index);
  const candidate = dslSemanticReferenceOccurrenceAt(compiled, { ...index, occurrences }, position, compiled.spans.sourceMap.source.length);
  if (!candidate) return null;
  const oldName = candidate.identity.kind === "modifier"
    ? candidate.identity.name
    : compiled.spans.sourceMap.source.slice(candidate.from, candidate.to);
  if (!oldName) return null;
  return {
    candidate,
    occurrenceIndex:index,
    target: {
      sourceRevision: compiled.spans.sourceMap.sourceRevision,
      oldName,
      range: { from: candidate.from, to: candidate.to }
    }
  };
};

const mapsMatch = <Value>(before: ReadonlyMap<number, Value>, after: ReadonlyMap<number, Value>) =>
  before.size === after.size && [...before].every(([index, value]) => after.get(index) === value);


const unavailableRenameRejection = (): DslRenameRejection => ({ reason: "unavailable" });

const typedRenameRejection = (
  analysis: TypedRenameAnalysisRejected,
  compiled: CompiledDslDocument
): DslRenameRejection => {
  switch (analysis.reason) {
    case "invalid-name":
      return { reason: "invalid-name", message: analysis.detail.message };
    case "same-scope-collision": {
      const conflictingBinding = compiled.bindingAnalysis?.catalog.bindingsById.get(analysis.detail.conflictingBindingId);
      const conflictingPhysical = conflictingBinding?.nameSpan
        ? physicalRange(compiled, conflictingBinding.statementIndex, conflictingBinding.nameSpan)
        : null;
      const conflictingLine = conflictingPhysical
        ? lineNumberAtOffset(compiled.spans.sourceMap.source, conflictingPhysical.from)
        : undefined;
      return {
        reason: "same-scope-collision",
        conflictingName: analysis.detail.conflictingName,
        ...(conflictingLine === undefined ? {} : { conflictingLine })
      };
    }
    case "capture":
      return { reason: "reference-resolution-change", family: "typed", referencedName: analysis.detail.name };
    case "target-not-found":
      return unavailableRenameRejection();
  }
};

const moduleRenameRejection = (
  analysis: ModuleRenameAnalysisRejected,
  newName: string,
  compiled: CompiledDslDocument
): DslRenameRejection => {
  switch (analysis.reason) {
    case "invalid-name":
      return { reason: "invalid-name", message: analysis.detail ?? "名前をDSL識別子として安全に表現できません。" };
    case "same-scope-collision": {
      const conflictingLine = analysis.conflictingRange
        ? lineNumberAtOffset(compiled.spans.sourceMap.source, analysis.conflictingRange.from)
        : undefined;
      return {
        reason: "same-scope-collision",
        conflictingName: analysis.detail ?? newName,
        ...(conflictingLine === undefined ? {} : { conflictingLine }),
        ...(analysis.conflictingGroup ? { conflictingGroup: {
          ...analysis.conflictingGroup, sourceRevision: compiled.spans.sourceMap.sourceRevision
        } } : {})
      };
    }
    case "capture":
      return { reason: "reference-resolution-change", family: "module" };
    case "target-not-found":
    case "stale":
    case "span-mismatch":
    case "overlap":
      return unavailableRenameRejection();
  }
};

const recordRenameRejection = (
  analysis: RecordRenameAnalysisRejected,
  compiled: CompiledDslDocument
): DslRenameRejection => {
  switch (analysis.reason) {
    case "invalid-name":
      return { reason: "invalid-name", message: analysis.detail ?? "名前をDSL識別子として安全に表現できません。" };
    case "same-scope-collision": {
      const conflictingLine = analysis.conflictingRange
        ? lineNumberAtOffset(compiled.spans.sourceMap.source, analysis.conflictingRange.from)
        : undefined;
      return {
        reason: "same-scope-collision",
        conflictingName: analysis.detail,
        ...(conflictingLine === undefined ? {} : { conflictingLine })
      };
    }
    case "capture":
      return { reason: "reference-resolution-change", family: "record" };
    case "target-not-found":
    case "stale":
    case "span-mismatch":
    case "overlap":
      return unavailableRenameRejection();
  }
};

const elementRenameRejection = (analysis: RenameAnalysisRejected): DslRenameRejection => {
  switch (analysis.reason) {
    case "invalid-name":
      return { reason: "invalid-name", message: analysis.detail.message };
    case "same-scope-conflict":
      return {
        reason: "same-scope-collision",
        conflictingName: analysis.detail.conflictingElementName,
        conflictingLine: analysis.detail.conflictingLine
      };
    case "resolution-change":
      return {
        reason: "reference-resolution-change",
        family: "element",
        ...(analysis.detail.changes[0] ? { line: analysis.detail.changes[0].line } : {})
      };
    case "invalid-source":
    case "target-not-found":
    case "analysis-incomplete":
      return unavailableRenameRejection();
  }
};

const elementRenameEdit = (
  sourceText: string,
  compiled: CompiledDslDocument,
  candidate: RenameCandidate,
  replacementIdentifier: string
): DslRenameEdit => {
  const regular = {
    from: candidate.from,
    to: candidate.to,
    expectedText: sourceText.slice(candidate.from, candidate.to),
    newText: replacementIdentifier
  };
  const exportSlot = moduleExportShorthandSlotAt(compiled, candidate.from, candidate.to);
  if (!exportSlot && !moduleShorthandParameterTargetAt(compiled, candidate.from, candidate.to)) return regular;
  return { ...regular, newText: `${regular.expectedText}: ${exportSlot?.namespace === "layer" ? "layer " : ""}${replacementIdentifier}` };
};

const projectModuleElementRenameEdits = (
  sourceText: string,
  compiled: CompiledDslDocument,
  elementId: ElementId,
  candidateRanges: readonly RenameCandidate[],
  newName: string
): { ok: true; edits: readonly DslRenameEdit[] } | { ok: false; rejection: UnqualifiedRenameRejection } => {
  if (!compiled.statementMap) return { ok: false, rejection: unavailableRenameRejection() };
  const owner = sourceOwnerForRuntimeElementId({ ...compiled, statementMap: compiled.statementMap }, elementId);
  if (!owner || owner.kind !== "ordinary") return { ok: false, rejection: unavailableRenameRejection() };
  const validation = validateElementRenameRequest({ compiled, targetElementId: elementId, newName });
  if (!validation.ok) return { ok: false, rejection: elementRenameRejection(validation.rejection) };

  const targetIdentifier = formatDslName(validation.target.name);
  const replacementIdentifier = formatDslName(validation.newName);
  if (targetIdentifier === replacementIdentifier) return { ok: true, edits: [] };

  const replacements = new Map<string, DslRenameEdit>();
  for (const candidate of candidateRanges) {
    if (candidate.identity.kind !== "element" || candidate.identity.elementId !== elementId) continue;
    if (candidate.from < 0 || candidate.to <= candidate.from || candidate.to > sourceText.length) {
      return { ok: false, rejection: unavailableRenameRejection() };
    }
    if (sourceText.slice(candidate.from, candidate.to) !== targetIdentifier) continue;
    const edit = elementRenameEdit(sourceText, compiled, candidate, replacementIdentifier);
    replacements.set(`${edit.from}:${edit.to}`, edit);
  }
  if (replacements.size === 0) return { ok: false, rejection: unavailableRenameRejection() };
  const declarationStatement = compiled.statements[owner.sourceStatementIndex];
  const declarationPhysical = declarationStatement?.nameSpan
    ? physicalRange(compiled, owner.sourceStatementIndex, declarationStatement.nameSpan)
    : null;
  if (!declarationPhysical || !replacements.has(`${declarationPhysical.from}:${declarationPhysical.to}`)) {
    return { ok: false, rejection: unavailableRenameRejection() };
  }

  const orderedReplacements = [...replacements.values()].sort((left, right) => left.from - right.from || left.to - right.to);
  if (!exactRenameEditsMatchSource(compiled.spans.sourceMap.source, orderedReplacements)) return { ok: false, rejection: unavailableRenameRejection() };
  const candidateSource = orderedReplacements.reduceRight(
    (source, edit) => `${source.slice(0, edit.from)}${edit.newText}${source.slice(edit.to)}`,
    sourceText
  );
  const beforeStatementMap = compiled.statementMap;
  if (
    !beforeStatementMap ||
    !beforeStatementMap.statementIdByStatementIndex ||
    !compiled.sourceLexicalNamespace ||
    !compiled.moduleSemanticAnalysis ||
    (compiled.moduleRuntimeContext && !compiled.moduleRuntimeContext.valid) ||
    !compiled.moduleMaterialization
  ) {
    return { ok: false, rejection: unavailableRenameRejection() };
  }
  const nextSourceRevision = compiled.spans.sourceMap.sourceRevision + 1;
  if (!Number.isSafeInteger(nextSourceRevision)) return { ok: false, rejection: unavailableRenameRejection() };
  const after = compiled.moduleRuntimeContext
    ? compileSourceSemanticRenameCandidate(candidateSource, compiled)
    : compileDslDocument(candidateSource, {
        ...sourceInterpretationFor(compiled),
        sourceRevision: nextSourceRevision,
        assignedElementIds: beforeStatementMap.elementIdByStatementIndex,
        assignedStatementIds: beforeStatementMap.statementIdByStatementIndex
      });
  if (
    !after ||
    after.diagnostics.some((diagnostic) => diagnostic.severity === "error") ||
    !after.document ||
    !after.statementMap ||
    !after.sourceLexicalNamespace ||
    !after.moduleSemanticAnalysis ||
    (compiled.moduleRuntimeContext && (
      !after.moduleRuntimeContext?.valid ||
      !after.moduleRuntimeContext.graph.valid ||
      after.moduleRuntimeContext.rootDocumentId !== compiled.moduleRuntimeContext.rootDocumentId
    )) ||
    !after.moduleMaterialization ||
    after.spans.sourceMap.source !== candidateSource ||
    after.spans.sourceMap.sourceRevision !== nextSourceRevision ||
    after.sourceLexicalNamespace.diagnostics.some((diagnostic) => diagnostic.severity === "error") ||
    !mapsMatch(beforeStatementMap.elementIdByStatementIndex, after.statementMap.elementIdByStatementIndex) ||
    !after.statementMap.statementIdByStatementIndex ||
    !mapsMatch(beforeStatementMap.statementIdByStatementIndex, after.statementMap.statementIdByStatementIndex) ||
    !after.document.elements.some((element) => element.id === elementId && element.name === validation.newName)
  ) return { ok: false, rejection: candidateSemanticFailure() };

  const referenceStability = validateRenameReferenceStability({ before: compiled, after });
  if (referenceStability.verdict !== "ok") {
    return {
      ok: false,
      rejection: referenceStability.reason === "resolution-change"
        ? {
            reason: "reference-resolution-change",
            family: "element",
            ...(referenceStability.detail.changes[0] ? { line: referenceStability.detail.changes[0].line } : {})
          }
        : unavailableRenameRejection()
    };
  }
  const beforeFingerprint = moduleSemanticStableFingerprint(compiled);
  const afterFingerprint = moduleSemanticStableFingerprint(after);
  if (!beforeFingerprint || !afterFingerprint || beforeFingerprint !== afterFingerprint) {
    return { ok: false, rejection: unavailableRenameRejection() };
  }

  if (!semanticRenameOccurrencesRemainStable(compiled, after, orderedReplacements)) {
    return { ok: false, rejection: { reason: "reference-resolution-change", family: "element" } };
  }
  return { ok: true, edits: orderedReplacements };
};

const projectElementSemanticRenameEdits = (
  sourceText: string,
  compiled: CompiledDslDocument,
  elementId: ElementId,
  newName: string
): { ok: true; edits: readonly DslRenameEdit[] } | { ok: false; rejection: UnqualifiedRenameRejection } => {
  const beforeStatementMap = compiled.statementMap;
  if (!beforeStatementMap || !compiled.sourceLexicalNamespace) {
    return { ok: false, rejection: unavailableRenameRejection() };
  }

  const validation = validateElementRenameRequest({ compiled, targetElementId: elementId, newName });
  if (!validation.ok) return { ok: false, rejection: elementRenameRejection(validation.rejection) };
  const { target, newName: validatedName } = validation;

  const targetIdentifier = formatDslName(target.name);
  const replacementIdentifier = formatDslName(validatedName);
  if (targetIdentifier === replacementIdentifier) return { ok: true, edits: [] };

  const replacements = new Map<string, DslRenameEdit>();
  for (const candidate of candidatesFor(compiled)) {
    if (candidate.identity.kind !== "element" || candidate.identity.elementId !== elementId) continue;
    if (candidate.from < 0 || candidate.to <= candidate.from || candidate.to > sourceText.length) {
      return { ok: false, rejection: unavailableRenameRejection() };
    }
    if (sourceText.slice(candidate.from, candidate.to) !== targetIdentifier) continue;
    const edit = elementRenameEdit(sourceText, compiled, candidate, replacementIdentifier);
    replacements.set(`${edit.from}:${edit.to}`, edit);
  }
  if (replacements.size === 0) return { ok: false, rejection: unavailableRenameRejection() };

  const declarationStatement = compiled.statements[beforeStatementMap.byElementId.get(elementId)?.statementIndex ?? -1];
  const declarationPhysical = declarationStatement?.nameSpan
    ? physicalRange(compiled, beforeStatementMap.byElementId.get(elementId)?.statementIndex ?? -1, declarationStatement.nameSpan)
    : null;
  if (!declarationPhysical || !replacements.has(`${declarationPhysical.from}:${declarationPhysical.to}`)) {
    return { ok: false, rejection: unavailableRenameRejection() };
  }

  const orderedReplacements = [...replacements.values()].sort((left, right) => left.from - right.from || left.to - right.to);
  if (!exactRenameEditsMatchSource(compiled.spans.sourceMap.source, orderedReplacements)) return { ok: false, rejection: unavailableRenameRejection() };
  const candidateSource = orderedReplacements.reduceRight(
    (source, edit) => `${source.slice(0, edit.from)}${edit.newText}${source.slice(edit.to)}`,
    sourceText
  );
  // A graph can supply fabrics even when it has no Module instances.
  // Keep those dependencies when a panel or texture reads local geometry.
  const after = compiled.moduleRuntimeContext
    ? compileSourceSemanticRenameCandidate(candidateSource, compiled)
    : compileDslDocument(candidateSource, {
        ...sourceInterpretationFor(compiled),
        assignedElementIds: beforeStatementMap.elementIdByStatementIndex,
        assignedStatementIds: beforeStatementMap.statementIdByStatementIndex
      });
  if (
    !after ||
    after.diagnostics.some((diagnostic) => diagnostic.severity === "error") ||
    !after.document ||
    !after.statementMap ||
    !after.sourceLexicalNamespace ||
    !after.document.elements.some((element) => element.id === elementId && element.name === validatedName) ||
    !mapsMatch(beforeStatementMap.elementIdByStatementIndex, after.statementMap.elementIdByStatementIndex) ||
    (beforeStatementMap.statementIdByStatementIndex !== undefined &&
      (!after.statementMap.statementIdByStatementIndex ||
        !mapsMatch(beforeStatementMap.statementIdByStatementIndex, after.statementMap.statementIdByStatementIndex)))
  ) return { ok: false, rejection: candidateSemanticFailure() };

  const referenceStability = validateRenameReferenceStability({ before: compiled, after });
  if (referenceStability.verdict !== "ok") {
    return {
      ok: false,
      rejection: referenceStability.reason === "resolution-change"
        ? {
            reason: "reference-resolution-change",
            family: "element",
            ...(referenceStability.detail.changes[0] ? { line: referenceStability.detail.changes[0].line } : {})
          }
        : unavailableRenameRejection()
    };
  }

  if (!semanticRenameOccurrencesRemainStable(compiled, after, orderedReplacements)) {
    return { ok: false, rejection: { reason: "reference-resolution-change", family: "element" } };
  }
  return { ok: true, edits: orderedReplacements };
};

const projectSourceRenameEdits = (
  sourceText: string,
  compiled: CompiledDslDocument,
  statementId: string,
  newName: string
): { ok: true; edits: readonly DslRenameEdit[] } | { ok: false; rejection: UnqualifiedRenameRejection } => {
  if (!isAuthoredDslName(newName.trim())) {
    return { ok: false, rejection: { reason: "invalid-name", message: "名前には単一の識別子が必要です。" } };
  }
  const declarations = compiled.sourceLexicalNamespace?.allDeclarations ?? [];
  const { owner, field } = findPanelField(declarations, statementId) ?? {};
  const declaration = owner ?? declarations.find(
    (candidate) => candidate.statementId === statementId && (
      candidate.kind === "sewing" ||
      candidate.kind === "extract" ||
      (compiled.namespaceTransition && (candidate.kind === "namespace" || candidate.kind === "geometrySet")) ||
      candidate.kind === "layer" ||
      candidate.kind === "layout" ||
      candidate.kind === "print" ||
      candidate.kind === "svg"
    )
  );
  const beforeStatementMap = compiled.statementMap;
  if (!declaration || !beforeStatementMap || !beforeStatementMap.statementIdByStatementIndex) {
    return { ok: false, rejection: unavailableRenameRejection() };
  }
  if (declaration.kind === "layer" && changesSewingLayerFilter(compiled.statements, declaration.name, newName.trim()))
    return { ok: false, rejection: unavailableRenameRejection() };
  if (declaration.kind === "sewing" && newName.trim().includes(".")) {
    return { ok: false, rejection: { reason: "invalid-name", message: "名前には単一の識別子が必要です。" } };
  }
  if (field && declaration.statement.kind === "sewing" &&
      declaration.statement.members.some(m => m !== field && m.name === newName.trim())) {
    return { ok: false, rejection: { reason: "same-scope-collision", conflictingName: newName.trim(), conflictingLine: declaration.statement.line } };
  }
  const conflicts=field ? [] : sourceDeclarationsInNamespace(
    compiled.sourceLexicalNamespace?.declarationsByScopeAndName.get(declaration.scopeId)?.get(newName.trim())??[],
    sourceNamespaceForKind(declaration.kind)
  ).filter(item=>item.statementId!==statementId);
  if(conflicts.length){
    const conflict=conflicts[0]!;
    const range=conflict.nameSpan?physicalRange(compiled,conflict.statementIndex,conflict.nameSpan):null;
    return{ok:false,rejection:{reason:"same-scope-collision",conflictingName:conflict.name,
      conflictingLine:conflict.statement.line,
      ...(conflicts.length===1&&range&&declaration.kind==="namespace"&&conflict.kind==="namespace"
        ?{conflictingGroup:{statementId:conflict.statementId,sourceRevision:compiled.spans.sourceMap.sourceRevision,range}}:{})
    }};
  }
  const occurrenceIndex = createDslSemanticOccurrenceIndex(compiled);
  const identityKey = dslSemanticIdentityKey({ kind: "source", statementId });
  const occurrences = occurrenceIndex.occurrences.filter(
    (occurrence) => dslSemanticIdentityKey(occurrence.identity) === identityKey
  );
  const nameSpan = field?.nameSpan ?? declaration.nameSpan;
  const declarationRange = nameSpan ? physicalRange(compiled, declaration.statementIndex, nameSpan) : null;
  if (!declarationRange || !occurrences.some(
    (occurrence) => occurrence.kind === "declaration" && occurrence.from === declarationRange.from && occurrence.to === declarationRange.to
  )) return { ok: false, rejection: unavailableRenameRejection() };

  const replacementIdentifier = formatDslName(newName);
  const edits = occurrences.map((occurrence) => {
    const expectedText = sourceText.slice(occurrence.from, occurrence.to);
    const slot = declaration.kind === "layer" && moduleExportShorthandSlotAt(compiled, occurrence.from, occurrence.to);
    return {
      from: occurrence.from, to: occurrence.to, expectedText,
      newText: slot && slot.namespace === "layer" ? `${expectedText}: layer ${replacementIdentifier}` : replacementIdentifier
    };
  });
  if (!exactRenameEditsMatchSource(compiled.spans.sourceMap.source, edits)) return { ok: false, rejection: unavailableRenameRejection() };
  const candidateSource = [...edits]
    .sort((left, right) => right.from - left.from || right.to - left.to)
    .reduce((source, edit) => `${source.slice(0, edit.from)}${edit.newText}${source.slice(edit.to)}`, sourceText);
  const nextSourceRevision = compiled.spans.sourceMap.sourceRevision + 1;
  if (!Number.isSafeInteger(nextSourceRevision)) return { ok: false, rejection: unavailableRenameRejection() };
  const after = compiled.moduleRuntimeContext
    ? compileSourceSemanticRenameCandidate(candidateSource, compiled)
    : compileDslDocument(candidateSource, {
        ...sourceInterpretationFor(compiled),
        sourceRevision: nextSourceRevision,
        assignedElementIds: beforeStatementMap.elementIdByStatementIndex,
        assignedStatementIds: beforeStatementMap.statementIdByStatementIndex
      });
  if(after?.statementMap&&after.sourceLexicalNamespace&&
    after.statementMap.statementIdByStatementIndex&&
    mapsMatch(beforeStatementMap.statementIdByStatementIndex,after.statementMap.statementIdByStatementIndex)&&
    !semanticRenameOccurrencesRemainStable(compiled,after,edits))
    return{ok:false,rejection:{reason:"reference-resolution-change",family:"element"}};
  if (
    !after ||
    after.diagnostics.some((diagnostic) => diagnostic.severity === "error") ||
    !after.document ||
    !after.statementMap ||
    !after.sourceLexicalNamespace ||
    after.sourceLexicalNamespace.diagnostics.some((diagnostic) => diagnostic.severity === "error") ||
    after.spans.sourceMap.source !== candidateSource ||
    after.spans.sourceMap.sourceRevision !== nextSourceRevision ||
    !after.statementMap.statementIdByStatementIndex ||
    !mapsMatch(beforeStatementMap.statementIdByStatementIndex, after.statementMap.statementIdByStatementIndex) ||
    !mapsMatch(beforeStatementMap.elementIdByStatementIndex, after.statementMap.elementIdByStatementIndex) ||
    (compiled.moduleRuntimeContext && (
      !compiled.moduleRuntimeContext.valid ||
      !after.moduleRuntimeContext?.valid ||
      !after.moduleRuntimeContext.graph.valid ||
      after.moduleRuntimeContext.rootDocumentId !== compiled.moduleRuntimeContext.rootDocumentId
    ))
  ) return { ok: false, rejection: candidateSemanticFailure() };
  // A sewing document can import just fabrics. The graph, stable IDs and
  // occurrences above are still required when neither side has Modules.
  const withoutModules = (doc: CompiledDslDocument) => !doc.moduleSemanticAnalysis &&
    !doc.statements.some(s => s.kind === "moduleDefinition" || s.kind === "moduleInstance");
  if (compiled.moduleRuntimeContext && !(withoutModules(compiled) && withoutModules(after))) {
    if (!compiled.moduleSemanticAnalysis || !after.moduleSemanticAnalysis) {
      return { ok: false, rejection: unavailableRenameRejection() };
    }
    const beforeFingerprint = moduleSemanticStableFingerprint(compiled);
    const afterFingerprint = moduleSemanticStableFingerprint(after);
    if (!beforeFingerprint || !afterFingerprint || beforeFingerprint !== afterFingerprint) {
      return { ok: false, rejection: unavailableRenameRejection() };
    }
  }
  return { ok: true, edits };
};

const isBareScalarRenameName = (name: string): boolean => {
  if (IDENTIFIER_PATTERN.exec(name)?.[0] !== name || isBuiltinConstantName(name)) return false;
  const { tokens, error } = tokenizeScalarExpression(name, { start: 0, end: name.length });
  return !error && tokens.length === 1 && tokens[0]?.kind === "reference";
};

const projectValueForBinderRenameEdits = (
  sourceText: string,
  compiled: CompiledDslDocument,
  bindingId: string,
  newName: string
): { ok: true; edits: readonly DslRenameEdit[] } | { ok: false; rejection: DslRenameRejection } => {
  if (!isBareScalarRenameName(newName)) {
    return { ok: false, rejection: { reason: "invalid-name", message: "value-for binder は有効な識別子である必要があります。" } };
  }
  const collectionAnalysis = compiled.sourceLexicalNamespace?.geometryArraySemanticAnalysis;
  const matches = [
    ...(collectionAnalysis?.genericValues ?? []),
    ...(collectionAnalysis?.values ?? [])
  ].flatMap(candidate => collectionMappedValuesOf(candidate.value)
    .filter(mapped => mapped.binderId === bindingId)
    .map(mapped => ({ mapped, statementIndex: candidate.statementIndex })));
  const value = matches[0];
  if (matches.length !== 1 || !value || !compiled.statementMap) {
    return { ok: false, rejection: unavailableRenameRejection() };
  }
  const occurrenceIndex = createDslSemanticOccurrenceIndex(compiled);
  const occurrences = occurrenceIndex.occurrences.filter((occurrence) =>
    dslSemanticIdentityKey(occurrence.identity) === dslSemanticIdentityKey({ kind: "typed", bindingId })
  );
  if (occurrences.filter((occurrence) => occurrence.kind === "declaration").length !== 1) {
    return { ok: false, rejection: unavailableRenameRejection() };
  }
  const bodySpan = value.mapped.body?.span ?? value.mapped.bodySpan;
  const bodyPhysical = exactPhysicalSpan(compiled.spans, compiled.statements[value.statementIndex]!, bodySpan);
  if (!bodyPhysical) return { ok: false, rejection: unavailableRenameRejection() };
  const inBody = (from: number, to: number) => bodyPhysical.segments.some((segment) => from >= segment.from && to <= segment.to);
  if (newName !== value.mapped.binder) {
    const captured = occurrenceIndex.occurrences.find((occurrence) =>
      occurrence.kind === "reference" &&
      inBody(occurrence.from, occurrence.to) &&
      dslSemanticIdentityKey(occurrence.identity) !== dslSemanticIdentityKey({ kind: "typed", bindingId }) &&
      sourceText.slice(occurrence.from, occurrence.to) === newName
    );
    if (captured) {
      return { ok: false, rejection: { reason: "reference-resolution-change", family: "typed", referencedName: newName } };
    }
  }
  const edits = occurrences.map((occurrence) => ({
    from: occurrence.from,
    to: occurrence.to,
    expectedText: sourceText.slice(occurrence.from, occurrence.to),
    newText: newName
  }));
  if (!exactRenameEditsMatchSource(compiled.spans.sourceMap.source, edits)) return { ok: false, rejection: unavailableRenameRejection() };
  const candidateSource = [...edits]
    .sort((left, right) => right.from - left.from || right.to - left.to)
    .reduce((source, edit) => `${source.slice(0, edit.from)}${edit.newText}${source.slice(edit.to)}`, sourceText);
  const after = compiled.moduleRuntimeContext ? compileSourceSemanticRenameCandidate(candidateSource, compiled) : compileDslDocument(candidateSource, {
    ...sourceInterpretationFor(compiled),
    assignedElementIds: compiled.statementMap.elementIdByStatementIndex,
    assignedStatementIds: compiled.statementMap.statementIdByStatementIndex
  });
  if (
    !after || after.diagnostics.some((diagnostic) => diagnostic.severity === "error") ||
    !after.document ||
    !after.statementMap ||
    !after.sourceLexicalNamespace ||
    ![
      ...(after.sourceLexicalNamespace.geometryArraySemanticAnalysis?.genericValues ?? []),
      ...(after.sourceLexicalNamespace.geometryArraySemanticAnalysis?.values ?? [])
    ].some(
      (candidate) => collectionMappedValuesOf(candidate.value).some(mapped => mapped.binderId === bindingId && mapped.binder === newName)
    ) ||
    !mapsMatch(compiled.statementMap.statementIdByStatementIndex!, after.statementMap.statementIdByStatementIndex!)
  ) return { ok: false, rejection: unavailableRenameRejection() };
  if (!semanticRenameOccurrencesRemainStable(compiled, after, edits)) {
    return { ok: false, rejection: { reason: "reference-resolution-change", family: "typed", referencedName: newName } };
  }
  return { ok: true, edits };
};

/** The declaration and all references already belong to the common
 * authored occurrence index. Recompile the proposed edit against the same
 * saved graph and prove every original resolved occurrence, including
 * previously unrelated free names, is unchanged. */
const projectOptionalMatchBinderRenameEdits = (
  sourceText:string,compiled:CompiledDslDocument,index:DslSemanticOccurrenceIndex,bindingId:string,newName:string
):{ok:true;edits:readonly DslRenameEdit[]}|{ok:false;rejection:DslRenameRejection}=>{
  if(!isBareScalarRenameName(newName))return {ok:false,rejection:{reason:"invalid-name",message:"match binder は有効な識別子である必要があります。"}};
  const slot=index.localMatchBindersById?.get(bindingId);
  if(!slot||!compiled.statementMap?.statementIdByStatementIndex)return {ok:false,rejection:unavailableRenameRejection()};
  if(newName===slot.name)return {ok:true,edits:[]};
  const key=dslSemanticIdentityKey({kind:"typed",bindingId});
  const occurrences=index.occurrences.filter(occurrence=>dslSemanticIdentityKey(occurrence.identity)===key);
  if(occurrences.filter(occurrence=>occurrence.kind==="declaration").length!==1||
    occurrences.some(occurrence=>sourceText.slice(occurrence.from,occurrence.to)!==slot.name))
    return {ok:false,rejection:unavailableRenameRejection()};
  const edits=occurrences.map(({from,to})=>({from,to,expectedText:slot.name,newText:newName}));
  if(!exactRenameEditsMatchSource(sourceText,edits))return {ok:false,rejection:unavailableRenameRejection()};
  const candidateSource=[...edits].sort((a,b)=>b.from-a.from).reduce((text,edit)=>text.slice(0,edit.from)+edit.newText+text.slice(edit.to),sourceText);
  const after=compiled.moduleRuntimeContext?compileSourceSemanticRenameCandidate(candidateSource,compiled):compileDslDocument(candidateSource,{
    ...sourceInterpretationFor(compiled),assignedElementIds:compiled.statementMap.elementIdByStatementIndex,
    assignedStatementIds:compiled.statementMap.statementIdByStatementIndex
  });
  if(!after||!after.document||!after.statementMap?.statementIdByStatementIndex||
     after.diagnostics.some(diagnostic=>diagnostic.severity==="error")||
     !mapsMatch(compiled.statementMap.statementIdByStatementIndex,after.statementMap.statementIdByStatementIndex)||
     createDslSemanticOccurrenceIndex(after).localMatchBindersById?.get(bindingId)?.name!==newName||
     !semanticRenameOccurrencesRemainStable(compiled,after,edits)){
    return {ok:false,rejection:{reason:"reference-resolution-change",family:"typed",referencedName:newName}};
  }
  return {ok:true,edits};
};

/** A statement-for binder and its selected occurrence member are the same
 * authored declaration even though runtime frames are distinct. Reuse the
 * exact Source occurrence proof, including unrelated identities, after the
 * candidate is compiled. */
const projectIterationBinderRenameEdits = (
  sourceText:string,compiled:CompiledDslDocument,index:DslSemanticOccurrenceIndex,identity:DslSemanticIdentity,newName:string
):{ok:true;edits:readonly DslRenameEdit[]}|{ok:false;rejection:DslRenameRejection}=>{
  if(!isBareScalarRenameName(newName))return {ok:false,rejection:{reason:"invalid-name",message:"for binder は有効な識別子である必要があります。"}};
  const ids=compiled.statementMap?.statementIdByStatementIndex;
  if(!ids)return {ok:false,rejection:unavailableRenameRejection()};
  const occurrences=dslSemanticOccurrenceSet(index,identity);
  if(occurrences.status!=="ready")return {ok:false,rejection:unavailableRenameRejection()};
  const declaration=occurrences.occurrences.filter(item=>item.kind==="declaration");
  if(declaration.length!==1)return {ok:false,rejection:unavailableRenameRejection()};
  const moduleOwner=identity.kind==="module"&&identity.target.kind==="moduleIteration"?identity.target.statementId:undefined;
  const ownerIndex=identity.kind==="typed"
    ?compiled.bindingAnalysis?.catalog.bindingsById.get(identity.bindingId)?.statementIndex
    :moduleOwner!==undefined?[...ids].find(([,id])=>id===moduleOwner)?.[0]:undefined;
  if(ownerIndex===undefined)return {ok:false,rejection:unavailableRenameRejection()};
  const owner=compiled.statements[ownerIndex];
  const variable=owner?.kind==="element"&&owner.type==="forGroup"&&owner.payloadSpans.variable;
  const range=variable&&physicalRange(compiled,ownerIndex,variable);
  if(!range||range.from!==declaration[0]!.from||range.to!==declaration[0]!.to)
    return {ok:false,rejection:unavailableRenameRejection()};
  const oldName=sourceText.slice(range.from,range.to);
  if(newName===oldName)return {ok:true,edits:[]};
  if(occurrences.occurrences.some(item=>sourceText.slice(item.from,item.to)!==oldName))
    return {ok:false,rejection:unavailableRenameRejection()};
  const edits=occurrences.occurrences.map(({from,to})=>({from,to,expectedText:oldName,newText:newName}));
  if(!exactRenameEditsMatchSource(sourceText,edits))return {ok:false,rejection:unavailableRenameRejection()};
  const candidateSource=[...edits].sort((a,b)=>b.from-a.from).reduce((text,edit)=>
    text.slice(0,edit.from)+edit.newText+text.slice(edit.to),sourceText);
  const after=compiled.moduleRuntimeContext?compileSourceSemanticRenameCandidate(candidateSource,compiled):compileDslDocument(candidateSource,{
    ...sourceInterpretationFor(compiled),assignedElementIds:compiled.statementMap!.elementIdByStatementIndex,assignedStatementIds:ids
  });
  if(!after?.document||!after.statementMap?.statementIdByStatementIndex||
     after.diagnostics.some(d=>d.severity==="error")||
     !mapsMatch(ids,after.statementMap.statementIdByStatementIndex)||
     !semanticRenameOccurrencesRemainStable(compiled,after,edits))
    return {ok:false,rejection:{reason:"reference-resolution-change",family:"typed",referencedName:newName}};
  return {ok:true,edits};
};

const projectCarryRenameEdits = (
  sourceText: string,
  compiled: CompiledDslDocument,
  bindingId: string,
  newName: string
): { ok: true; edits: readonly DslRenameEdit[] } | { ok: false; rejection: DslRenameRejection } => {
  if (!isBareScalarRenameName(newName)) {
    return { ok: false, rejection: { reason: "invalid-name", message: "carry 名は有効な識別子である必要があります。" } };
  }
  const declaration = compiled.sourceLexicalNamespace?.allDeclarations.find((candidate) =>
    candidate.kind === "carry" && `binding:${candidate.statementId}` === bindingId
  );
  if (!declaration || !compiled.statementMap) return { ok: false, rejection: unavailableRenameRejection() };
  const conflict = sourceDeclarationsInNamespace(compiled.sourceLexicalNamespace?.declarationsByScopeAndName
    .get(declaration.scopeId)?.get(newName) ?? [])
    .find((candidate) => candidate.statementId !== declaration.statementId);
  if (conflict) {
    return {
      ok: false,
      rejection: {
        reason: "same-scope-collision",
        conflictingName: newName,
        conflictingLine: conflict.statement.line
      }
    };
  }
  const identity = dslSemanticIdentityKey({ kind: "typed", bindingId });
  const occurrences = createDslSemanticOccurrenceIndex(compiled).occurrences.filter((occurrence) =>
    dslSemanticIdentityKey(occurrence.identity) === identity
  );
  if (occurrences.filter((occurrence) => occurrence.kind === "declaration").length !== 1) {
    return { ok: false, rejection: unavailableRenameRejection() };
  }
  const edits = occurrences.map((occurrence) => ({
    from: occurrence.from,
    to: occurrence.to,
    expectedText: sourceText.slice(occurrence.from, occurrence.to),
    newText: newName
  }));
  if (!exactRenameEditsMatchSource(compiled.spans.sourceMap.source, edits)) return { ok: false, rejection: unavailableRenameRejection() };
  const candidateSource = [...edits]
    .sort((left, right) => right.from - left.from || right.to - left.to)
    .reduce((source, edit) => `${source.slice(0, edit.from)}${edit.newText}${source.slice(edit.to)}`, sourceText);
  const after = compiled.moduleRuntimeContext ? compileSourceSemanticRenameCandidate(candidateSource,compiled) : compileDslDocument(candidateSource, {
    ...sourceInterpretationFor(compiled),
    assignedElementIds: compiled.statementMap.elementIdByStatementIndex,
    assignedStatementIds: compiled.statementMap.statementIdByStatementIndex
  });
  const renamed = after?.sourceLexicalNamespace?.allDeclarations.some((candidate) =>
    candidate.kind === "carry" && candidate.statementIndex === declaration.statementIndex && candidate.name === newName
  );
  if (!after || after.diagnostics.some((diagnostic) => diagnostic.severity === "error") || !renamed) {
    return { ok: false, rejection: unavailableRenameRejection() };
  }
  if (!semanticRenameOccurrencesRemainStable(compiled, after, edits)) {
    return { ok: false, rejection: { reason: "reference-resolution-change", family: "typed", referencedName: newName } };
  }
  return { ok: true, edits };
};

const projectModifierRenameEdits = (
  sourceText: string,
  compiled: CompiledDslDocument,
  statementId: string,
  newName: string
): { ok: true; edits: readonly DslRenameEdit[] } | { ok: false; rejection: UnqualifiedRenameRejection } => {
  const normalizedName = newName.trim();
  if (!isAuthoredDslName(normalizedName)) {
    return { ok: false, rejection: { reason: "invalid-name", message: "Style名には単一の識別子が必要です。" } };
  }
  const namespace = compiled.sourceLexicalNamespace;
  const original = namespace?.styleDeclarations.find(declaration => declaration.statementId === statementId);
  if (!namespace || !original || !compiled.statementMap) return { ok: false, rejection: unavailableRenameRejection() };
  if (sourceDeclarationsInNamespace(namespace.declarationsByScopeAndName.get(original.scopeId)?.get(normalizedName) ?? [], "style")
      .some(item => item.statementId !== statementId)) {
    return { ok: false, rejection: { reason: "same-scope-collision", conflictingName: normalizedName } };
  }
  const occurrences = createDslSemanticOccurrenceIndex(compiled).occurrences.filter((occurrence) =>
    occurrence.identity.kind === "modifier" && occurrence.identity.statementId === statementId
  );
  if (occurrences.filter((occurrence) => occurrence.kind === "declaration").length !== 1) {
    return { ok: false, rejection: unavailableRenameRejection() };
  }
  const edits = occurrences.map((occurrence) => ({
    from: occurrence.from, to: occurrence.to,
    expectedText: sourceText.slice(occurrence.from, occurrence.to), newText: normalizedName
  }));
  if (!exactRenameEditsMatchSource(compiled.spans.sourceMap.source, edits)) return { ok: false, rejection: unavailableRenameRejection() };
  const candidateSource = [...edits]
    .sort((left, right) => right.from - left.from || right.to - left.to)
    .reduce((source, edit) => `${source.slice(0, edit.from)}${edit.newText}${source.slice(edit.to)}`, sourceText);
  const after = compileSourceSemanticRenameCandidate(candidateSource, compiled);
  const next = after?.sourceLexicalNamespace;
  if (!after?.document || after.statements.length !== compiled.statements.length || !next ||
    after.diagnostics.some(diagnostic => diagnostic.severity === "error") ||
    !next.styleDeclarations.some(declaration => declaration.statementId === statementId && declaration.name === normalizedName)
  ) return { ok: false, rejection: candidateSemanticFailure() };
  // An otherwise-valid rename can capture an existing outer Style or be
  // captured by an inner Style. Prove each authored slot still has its owner.
  const before = namespace.styleSelectorsByStatementIndex, afterBindings = next.styleSelectorsByStatementIndex;
  if (before.size !== afterBindings.size || [...before].some(([index, selectors]) => {
    const updated = afterBindings.get(index);
    return !updated || updated.length !== selectors.length || selectors.some((selector, slot) => {
      const candidate = updated[slot]!;
      return candidate.partIndex !== selector.partIndex || candidate.slot !== selector.slot ||
        candidate.declaration?.statementId !== selector.declaration?.statementId;
    });
  })) return { ok: false, rejection: unavailableRenameRejection() };
  if (!semanticRenameOccurrencesRemainStable(compiled, after, edits)) {
    return { ok: false, rejection: { reason: "reference-resolution-change", family: "element" } };
  }
  return { ok: true, edits };
};

const projectTransformationStageRenameEdits = (
  sourceText: string,
  compiled: CompiledDslDocument,
  recipeId: string,
  newName: string
): { ok: true; edits: readonly DslRenameEdit[] } | { ok: false; rejection: DslRenameRejection } => {
  const normalizedName = newName.trim();
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(normalizedName)) {
    return { ok: false, rejection: { reason: "invalid-name", message: "stage name は有効な識別子である必要があります。" } };
  }
    const recipe = compiled.transformationRecipes?.find((candidate) => candidate.id === recipeId);
  if (!recipe || !recipe.stageName) return { ok: false, rejection: unavailableRenameRejection() };
  const identityKey = dslSemanticIdentityKey({ kind: "transformationStage", recipeId });
  const occurrences = createDslSemanticOccurrenceIndex(compiled).occurrences.filter((occurrence) =>
    dslSemanticIdentityKey(occurrence.identity) === identityKey
  );
  if (occurrences.length === 0 || !occurrences.some((occurrence) => occurrence.kind === "declaration")) {
    return { ok: false, rejection: unavailableRenameRejection() };
  }
  const edits = occurrences.map((occurrence) => ({
    from: occurrence.from,
    to: occurrence.to,
    expectedText: sourceText.slice(occurrence.from, occurrence.to),
    newText: normalizedName
  }));
  if (!exactRenameEditsMatchSource(compiled.spans.sourceMap.source, edits)) return { ok: false, rejection: unavailableRenameRejection() };
  const candidateSource = [...edits]
    .sort((left, right) => right.from - left.from || right.to - left.to)
    .reduce((source, edit) => `${source.slice(0, edit.from)}${edit.newText}${source.slice(edit.to)}`, sourceText);
  const after = compileDslDocument(candidateSource, {
    ...sourceInterpretationFor(compiled),
    assignedElementIds: compiled.statementMap?.elementIdByStatementIndex,
    assignedStatementIds: compiled.statementMap?.statementIdByStatementIndex
  });
    const renamed = after.transformationRecipes?.find((candidate) => candidate.id === recipeId)?.stageName;
  if (
    after.diagnostics.some((diagnostic) => diagnostic.severity === "error") ||
    renamed !== normalizedName ||
    (compiled.statementMap?.statementIdByStatementIndex && (!after.statementMap?.statementIdByStatementIndex ||
      !mapsMatch(compiled.statementMap.statementIdByStatementIndex, after.statementMap.statementIdByStatementIndex)))
  ) return { ok: false, rejection: unavailableRenameRejection() };
  if (!semanticRenameOccurrencesRemainStable(compiled, after, edits)) {
    return { ok: false, rejection: { reason: "reference-resolution-change", family: "element" } };
  }
  return { ok: true, edits };
};

export const queryDslRenameTarget = (snapshot: DslRenameSnapshot, sourceOffset: number): DslRenameTarget | null => {
  const exact = exactSnapshot(snapshot);
  if (!exact || sourceOffset < 0 || sourceOffset > exact.source.normalizedSource.length) return null;
  return candidateAt(exact.compiled, sourceOffset)?.target ?? null;
};

const planDslRenameEditsWithoutQualification = (
  snapshot: DslRenameSnapshot,
  sourceOffset: number,
  newName: string
): UnqualifiedRenameResult => {
  const exact = exactSnapshot(snapshot);
  if (!exact || sourceOffset < 0 || sourceOffset > exact.source.normalizedSource.length) {
    return { status: "rejected", rejection: unavailableRenameRejection() };
  }
  const selected = candidateAt(exact.compiled, sourceOffset);
  if (!selected) {
    return { status: "rejected", rejection: unavailableRenameRejection() };
  }

  let edits: readonly DslRenameEdit[];
  let relocation: DirectConstRelocation|undefined;
  const selectedIdentity = selected.candidate.identity;
  const directRecordBacking = selectedIdentity.kind === "recordValue" &&
    exact.compiled.statements.some((statement, index) =>
      statement.kind === "typedDeclaration" && statement.directModuleExportConst &&
      exact.compiled.statementMap?.statementIdByStatementIndex?.get(index) === selectedIdentity.statementId);
  const identity = directRecordBacking && selectedIdentity.kind === "recordValue"
    ? { kind: "module" as const, target: { kind: "moduleSource" as const, statementId: selectedIdentity.statementId } }
    : selectedIdentity;
  if ((identity.kind==="typed"&&exact.compiled.bindingAnalysis?.catalog.bindingsById.get(identity.bindingId)?.kind==="iteration")||
      (identity.kind==="module"&&identity.target.kind==="moduleIteration")){
    const projected=projectIterationBinderRenameEdits(exact.source.normalizedSource,exact.compiled,selected.occurrenceIndex,identity,newName);
    if(!projected.ok)return {status:"rejected",rejection:projected.rejection};
    edits=projected.edits;
  } else if (identity.kind === "typed") {
    const valueForBinder = identity.bindingId.startsWith("value-for-binder:") || identity.bindingId.startsWith("geometry-value-for-binder:");
    if(selected.occurrenceIndex.localMatchBindersById?.has(identity.bindingId)){
      const projected=projectOptionalMatchBinderRenameEdits(exact.source.normalizedSource,exact.compiled,selected.occurrenceIndex,identity.bindingId,newName);
      if(!projected.ok)return {status:"rejected",rejection:projected.rejection};
      edits=projected.edits;
    }else if (valueForBinder) {
      const projected = projectValueForBinderRenameEdits(exact.source.normalizedSource, exact.compiled, identity.bindingId, newName);
      if (!projected.ok) return { status: "rejected", rejection: projected.rejection };
      edits = projected.edits;
    } else if (exact.compiled.sourceLexicalNamespace?.allDeclarations.some((declaration) =>
      declaration.kind === "carry" && `binding:${declaration.statementId}` === identity.bindingId
    )) {
      const projected = projectCarryRenameEdits(exact.source.normalizedSource, exact.compiled, identity.bindingId, newName);
      if (!projected.ok) return { status: "rejected", rejection: projected.rejection };
      edits = projected.edits;
    } else {
      const analysis = analyzeTypedBindingRenameInDocument({ compiled: exact.compiled, targetBindingId: identity.bindingId, newName });
      if (analysis.verdict !== "ok") return { status: "rejected", rejection: typedRenameRejection(analysis, exact.compiled) };
      if (!analysis.declarationSpan) return { status: "rejected", rejection: unavailableRenameRejection() };
      const target = exact.compiled.bindingAnalysis?.catalog.bindingsById.get(identity.bindingId);
      if (!target) return { status: "rejected", rejection: unavailableRenameRejection() };
      if (analysis.newName === target.name) {
        edits = [];
      } else {
        const entries: TypedRenameSpliceEntry[] = [
          { statementIndex: target.statementIndex, span: analysis.declarationSpan, oldName: target.name, newName: analysis.newName },
          ...analysis.occurrences
        ];
        const projection = projectTypedRenameEdits(exact.source.normalizedSource, exact.compiled, entries);
        if (!projection.ok) return { status: "rejected", rejection: unavailableRenameRejection() };
        edits = projection.edits.map((edit) => ({ ...edit }));
      }
    }
  } else if (identity.kind === "module") {
    const analysis = analyzeModuleSemanticRename(exact.source.normalizedSource, exact.compiled, identity.target, newName);
    if (analysis.verdict !== "ok") return { status: "rejected", rejection: moduleRenameRejection(analysis, newName, exact.compiled) };
    if (analysis.directEdits) { edits = analysis.directEdits; relocation=analysis.directRelocation?.plan; }
    else {
      const projection = projectTypedRenameEdits(exact.source.normalizedSource, exact.compiled, analysis.entries);
      if (!projection.ok) return { status: "rejected", rejection: unavailableRenameRejection() };
      edits = projection.edits.map((edit) => ({ ...edit }));
    }
  } else if (identity.kind === "recordType" || identity.kind === "recordValue" || identity.kind === "recordField") {
    const analysis = analyzeRecordSemanticRename(exact.source.normalizedSource, exact.compiled, identity, newName);
    if (analysis.verdict !== "ok") return { status: "rejected", rejection: recordRenameRejection(analysis, exact.compiled) };
    const projection = projectTypedRenameEdits(exact.source.normalizedSource, exact.compiled, analysis.entries);
    if (!projection.ok) return { status: "rejected", rejection: unavailableRenameRejection() };
    edits = projection.edits.map((edit) => ({ ...edit }));
  } else if (identity.kind === "source") {
    const projected = projectSourceRenameEdits(
      exact.source.normalizedSource,
      exact.compiled,
      identity.statementId,
      newName
    );
    if (!projected.ok) return { status: "rejected", rejection: projected.rejection };
    edits = projected.edits;
  } else if (identity.kind === "modifier") {
    const projected = projectModifierRenameEdits(exact.source.normalizedSource, exact.compiled, identity.statementId, newName);
    if (!projected.ok) return { status: "rejected", rejection: projected.rejection };
    edits = projected.edits;
  } else if (identity.kind === "transformationStage") {
    const projected = projectTransformationStageRenameEdits(
      exact.source.normalizedSource,
      exact.compiled,
      identity.recipeId,
      newName
    );
    if (!projected.ok) return { status: "rejected", rejection: projected.rejection };
    edits = projected.edits;
  } else {
    const owner = sourceOwnerForRuntimeElementId({ ...exact.compiled, statementMap: exact.compiled.statementMap! }, identity.elementId);
    if (!owner || owner.kind !== "ordinary") return { status: "rejected", rejection: unavailableRenameRejection() };
    if (exact.compiled.moduleMaterialization) {
      const projected = projectModuleElementRenameEdits(
        exact.source.normalizedSource,
        exact.compiled,
        identity.elementId,
        candidatesFor(exact.compiled).filter((candidate) =>
          candidate.identity.kind === "element" && candidate.identity.elementId === identity.elementId
        ),
        newName
      );
      if (!projected.ok) return { status: "rejected", rejection: projected.rejection };
      edits = projected.edits;
    } else if (exact.compiled.sourceSemanticAnalysis?.stagedRootScalarReferenceRoles ||
        exact.compiled.moduleSemanticAnalysis?.stagedRootScalarReferenceRoles) {
      // Authored property expressions retain their spelling in the model.
      // Only exact source occurrences can produce the rename candidate; a
      // legacy serializer snapshot cannot rewrite or verify those tokens.
      const projected = projectElementSemanticRenameEdits(
        exact.source.normalizedSource, exact.compiled, identity.elementId, newName
      );
      if (!projected.ok) return { status: "rejected", rejection: projected.rejection };
      edits = projected.edits;
    } else {
      const analysis = analyzeRename({ sourceText: exact.source.normalizedSource, compiled: exact.compiled, targetElementId: identity.elementId, newName });
      const semanticProjection = projectElementSemanticRenameEdits(
        exact.source.normalizedSource,
        exact.compiled,
        identity.elementId,
        newName.trim()
      );
      if (analysis.verdict !== "ok") {
        if (analysis.reason !== "analysis-incomplete") {
          return { status: "rejected", rejection: elementRenameRejection(analysis) };
        }
        if (!semanticProjection.ok) return { status: "rejected", rejection: semanticProjection.rejection };
        edits = semanticProjection.edits;
      } else {
        const projection = projectElementRenameEdits({ sourceText: exact.source.normalizedSource, compiled: exact.compiled, targetElementId: identity.elementId, analysis });
        const projectionsDiffer = projection.ok && semanticProjection.ok && (
          semanticProjection.edits.length !== projection.edits.length ||
          semanticProjection.edits.some((edit, index) => {
            const ordinary = projection.edits[index];
            return !ordinary || edit.from !== ordinary.from || edit.to !== ordinary.to || edit.newText !== ordinary.newText;
          })
        );
        if (!semanticProjection.ok) {
          if (!projection.ok || semanticProjection.rejection.reason === "reference-resolution-change") {
            return { status: "rejected", rejection: semanticProjection.rejection };
          }
          edits = projection.edits.map((edit) => ({ ...edit }));
        } else if (!projection.ok || projectionsDiffer) {
          edits = semanticProjection.edits;
        } else {
          edits = projection.edits.map((edit) => ({ ...edit }));
        }
      }
    }
  }

  if(edits.length){
    const occurrences=dslSemanticOccurrenceSet(createDslSemanticOccurrenceIndex(exact.compiled),selectedIdentity);
    if(occurrences.status!=="ready"||!(relocation
      ?directConstEditsExactlyCover(exact.source.normalizedSource,edits,relocation,occurrences.occurrences)
      :exactRenameEditsCoverOccurrences(exact.source.normalizedSource,edits,occurrences.occurrences)))
      return {status:"rejected",rejection:unavailableRenameRejection()};
  }
  return {
    status: "ok",
    plan: { sourceRevision: exact.source.sourceRevision, target: selected.target, edits }
  };
};

/** Existing rename analysis owns eligibility. A hypothetical candidate can
 * fail before its new binding can be inspected (e.g. wrong operand type).
 * Try the shared capture proof on that specific post-validation boundary too;
 * genuine unavailable, invalid, colliding, or stale input remains refused. */
export const planDslRenameEditsResult = (
  snapshot: DslRenameSnapshot, sourceOffset: number, newName: string
): DslRenameEditPlanResult => {
  const ordinary=planDslRenameEditsWithoutQualification(snapshot,sourceOffset,newName);
  if(ordinary.status==="ok")return ordinary;
  const failedCandidate=ordinary.rejection.reason==="candidate-semantic-failure";
  const rejected: DslRenameEditPlanResult = {status:"rejected",rejection:ordinary.rejection.reason==="candidate-semantic-failure"
    ? unavailableRenameRejection() : ordinary.rejection};
  if(!failedCandidate&&ordinary.rejection.reason!=="reference-resolution-change")return rejected;
  const exact=exactSnapshot(snapshot);
  const selected=exact&&candidateAt(exact.compiled,sourceOffset);
  if(!exact||!selected)return rejected;
  const edits=planLexicalCaptureRename(exact.compiled,selected.candidate.identity,selected.target.oldName,newName);
  return edits?{status:"ok",plan:{sourceRevision:exact.source.sourceRevision,target:selected.target,edits}}:rejected;
};

export const planDslRenameEdits = (
  snapshot: DslRenameSnapshot,
  sourceOffset: number,
  newName: string
): DslRenameEditPlan | null => {
  const result = planDslRenameEditsResult(snapshot, sourceOffset, newName);
  return result.status === "ok" ? result.plan : null;
};

export type { SourceRevision, SourceSnapshot } from "./logicalStatementSourceMap";
