import { wholeMeasurementCheckedSourceAtTarget, wholeMeasurementDraftSourceAtTarget } from "@nuinuicad/nui-language";
import { shadowedModuleLinePickScope } from "../model/sourceAnchoredModuleSemanticCandidate";
import { candidateReferenceForSeed } from "./referencePickSeedIdentity";
import { rootStageSlotForPick } from "./referencePickDraftExecution";
import { localTerminalGeometryCompletionIsValid, proveTerminalTangentLineHole, type TerminalGeometryHoleParserEvidence } from "./referencePickTerminalGeometryHole";
import type { CompiledDslDocument } from "@nuinuicad/nui-language";
import {
  pureConstructionDraftSourceAt, pureConstructionPickTargetRequiresReceipt,
  queryDslReferencePickTarget,
  concreteEdgeOperandOrdinalAtPickTarget,
  occupiedModuleStagePointSlotForTarget,
  completedStagePointSlotForTarget, completedModuleArgumentSourceAt, moduleArgumentDraftSourceAt, occupiedConstructionPickSource, ordinaryConstructionDraftSource,
  compileDslDocument, sourceInterpretationFor,
  createLogicalStatementSourceMap,
  parseDslSourceReferenceAt,
  type SourceSnapshot
} from "@nuinuicad/nui-language";
import { referencePickSourceIdentityAtTarget } from "../model/referencePickCandidates";
import type { CanonicalGeometrySourceReference } from "../model/moduleSemanticCandidateBoundary";
import { isNumericComputedGeometryProperty } from "../geometry/numericExpressions";
import {
  isCanonicalReferencePickReference,
  multilineReferencePickList,
  referencePickAuthoredText,
  referencePickReferenceKey,
  referencePickAuthoredReferenceKey,
  referencePickReplacementText,
  referencePickSeedReferences,
  referencePickTargetMatchesProof,
  type VscodeReferencePickNumericCandidate,
  type VscodeReferencePickNumericPropertyDraft,
  type VscodeReferencePickTargetProof
} from "./referencePickProtocol";

export type VscodeReferencePickSourceEditPlan = {
  range: { from: number; to: number };
  replacement: string;
  caretNormalizedOffset: number;
  preserveWhitespace?: true;
};

const referenceMatchesTargetShape = (
  proof: VscodeReferencePickTargetProof,
  reference: CanonicalGeometrySourceReference
): boolean => {
  if (!isCanonicalReferencePickReference(reference)) return false;
  if (proof.role === "endpoint") return reference.pointKey !== undefined;
  // Header branches are carried in the canonical reference's dotted suffix.
  // Exact candidate membership below remains authoritative for legal stages.
  if (proof.syntax === "transformationTarget") return true;
  if (proof.expectedGeometryInterface !== "point") return reference.pointKey === undefined;
  return true;
};

const multilineReplacement = (
  proof: VscodeReferencePickTargetProof,
  references: readonly CanonicalGeometrySourceReference[],
  authoredRoles?: true
): string | null => {
  const spell = (reference: CanonicalGeometrySourceReference) => referencePickAuthoredText(reference, undefined, authoredRoles);
  const list = multilineReferencePickList(proof, authoredRoles);
  if (!list) return null;
  const { text, code, entries, hasComments } = list;
  const sourceKey = authoredRoles ? referencePickAuthoredReferenceKey : referencePickReferenceKey;
  const keys = entries.map(entry => sourceKey(entry.reference));
  const desired = references.map(sourceKey);
  if (keys.length === desired.length && keys.every((key, index) => key === desired[index])) return text;
  const edits: { from: number; to: number; value: string }[] = [];
  const insert = (from: number, value: string) => edits.push({ from, to: from, value });
  const replace = (from: number, to: number, value: string) => edits.push({ from, to, value });
  const indentAt = (offset: number) => {
    const start = text.lastIndexOf("\n", offset - 1) + 1;
    const prefix = text.slice(start, offset);
    return /^[ \t]*$/.test(prefix) ? { start, prefix } : null;
  };
  const selection = desired.map(() => -1);
  const used = new Set<number>();
  let reordered = false;
  let previous = -1;
  for (let index = 0; index < desired.length; index += 1) {
    let matched = keys.findIndex((key, candidate) => key === desired[index] && !used.has(candidate));
    if (matched < 0 && authoredRoles) {
      // Explicitly selecting a proven spelling can repair its old separator
      // in place, but must not keep the wrong-role source text verbatim.
      const selected = referencePickReferenceKey(references[index]!);
      matched = entries.findIndex((entry, candidate) =>
        !used.has(candidate) && referencePickReferenceKey(entry.reference) === selected);
    }
    if (matched < 0) continue;
    selection[index] = matched;
    used.add(matched);
    if (matched < previous) reordered = true;
    previous = matched;
  }
  // One-for-one replacement without moving a surviving member preserves
  // the authored ordinal and its attached trivia. A remove+append edit
  // would detach surviving inline comments from those exact slots.
  if(keys.length===desired.length&&!reordered&&selection.every((entry,index)=>entry<0||entry===index)){
    for(const [index,entry] of selection.entries())if(entry<0&&!used.has(index)){
      selection[index]=index;
      used.add(index);
    }
  }
  // Do not guess which entry owns a comment when moving existing entries.
  if (hasComments && (reordered || keys.some((key, index) =>
    keys.indexOf(key) !== index && keys.filter(item => item === key).length !== desired.filter(item => item === key).length))) return null;
  if (reordered) {
    selection.fill(-1);
    used.clear();
    for (let index = 0; index < Math.min(entries.length, desired.length); index += 1) {
      selection[index] = index;
      used.add(index);
      const entry = entries[index]!;
      replace(entry.from, entry.to, spell(references[index]!));
    }
  }
  const trailing = entries.at(-1)?.comma != null;
  const selectedIndexByEntry = new Map(selection.flatMap((entry, index) => entry < 0 ? [] : [[entry, index] as const]));
  for (const [index, entry] of entries.entries()) {
    const selectedIndex = selectedIndexByEntry.get(index);
    const removeToken = (from: number, to: number) => {
      const indent = indentAt(from);
      const lineEnd = text.indexOf("\n", to);
      if (indent && indent.start > 0 && lineEnd >= 0 && !text.slice(to, lineEnd).trim()) {
        replace(indent.start, lineEnd + 1, "");
      } else {
        replace(from, to, "");
      }
    };
    if (selectedIndex === undefined) {
      if (text.slice(entry.from, entry.to) !== code.slice(entry.from, entry.to)) return null;
      if (entry.comma !== null && /^[ \t]*$/.test(text.slice(entry.to, entry.comma))) {
        removeToken(entry.from, entry.comma + 1);
      } else {
        removeToken(entry.from, entry.to);
        if (entry.comma !== null) removeToken(entry.comma, entry.comma + 1);
      }
      continue;
    }
    if (!reordered && keys[index] !== desired[selectedIndex]) {
      if (text.slice(entry.from, entry.to) !== code.slice(entry.from, entry.to)) return null;
      replace(entry.from, entry.to, spell(references[selectedIndex]!));
    }
    const needsComma = selectedIndex < desired.length - 1 || trailing;
    if (needsComma && entry.comma === null) insert(entry.to, ",");
    if (!needsComma && entry.comma !== null) removeToken(entry.comma, entry.comma + 1);
  }
  let added: string[] = [];
  for (const [index, reference] of references.entries()) {
    const matched = selection[index]!;
    if (matched < 0) {
      added.push(spell(reference));
      continue;
    }
    if (added.length === 0) continue;
    const entry = entries[matched]!;
    const indent = indentAt(entry.from);
    if (indent) insert(indent.start, added.map(item => indent.prefix + item + ",\n").join(""));
    else {
      // Inserting between inline comment text and an existing token could
      // silently associate that comment with a different reference.
      const lineStart = text.lastIndexOf("\n", entry.from - 1) + 1;
      if (hasComments && /\*\//.test(text.slice(lineStart, entry.from))) return null;
      insert(entry.from, added.join(", ") + ", ");
    }
    added = [];
  }
  if (added.length > 0) {
    const close = text.length - 1;
    const closeIndent = indentAt(close);
    const tail = trailing ? "," : "";
    if (closeIndent) {
      const itemIndent = entries.map(entry => indentAt(entry.from)?.prefix)
        .find((prefix): prefix is string => prefix !== undefined) ?? closeIndent.prefix + "  ";
      insert(closeIndent.start, added.map((item, index) =>
        itemIndent + item + (index < added.length - 1 ? "," : tail) + "\n").join(""));
    } else {
      // Insert at the bracket, not after an authored reference or its comment.
      insert(close, (entries.length > 0 ? " " : "") + added.join(", ") + tail);
    }
  }
  let replacement = text;
  for (const edit of edits.sort((a, b) => b.from - a.from || b.to - a.to)) {
    replacement = replacement.slice(0, edit.from) + edit.value + replacement.slice(edit.to);
  }
  // Self-check the exact selected sequence through the same scanner used to
  // seed the draft. Unsupported trivia/placement therefore fails closed.
  const checked = multilineReferencePickList({ ...proof, oldText: replacement }, authoredRoles);
  return checked?.entries.length === desired.length &&
    checked.entries.every((entry, index) => sourceKey(entry.reference) === desired[index])
    ? replacement : null;
};

/**
 * Revalidates the exact current Source target immediately before the Extension
 * Host applies a confirmed Canvas pick. Candidate references are accepted only
 * from the Canvas candidate snapshot captured for this request. Existing
 * multi-value value references can also be retained; transformation header
 * seeds must belong to that authorized snapshot before any replacement.
 */
const unassignedDraftReplacementIsValid = (
  source: SourceSnapshot,
  compiled: CompiledDslDocument,
  range: { from: number; to: number },
  replacement: string
): boolean => {
  const markers = (doc: CompiledDslDocument) => doc.diagnostics.filter(
    item => item.code === "unassigned-geometry-reference");
  const before = markers(compiled);
  if (!before.length) return true;
  if (!compiled.unassignedReferenceDraft || compiled.moduleRuntimeContext) return false;
  const replaced = before.filter(item => item.physicalSpan?.segments.length === 1 &&
    item.physicalSpan.segments[0]?.from === range.from && item.physicalSpan.segments[0]?.to === range.to);
  if (replaced.length > 1) return false;
  const result = compileDslDocument(
    source.normalizedSource.slice(0, range.from) + replacement + source.normalizedSource.slice(range.to),
    { ...sourceInterpretationFor(compiled), sourceRevision: source.sourceRevision + 1, assignedStatementIds: compiled.statementMap?.statementIdByStatementIndex,
      assignedElementIds: compiled.statementMap?.elementIdByStatementIndex }
  );
  const remaining = before.length - replaced.length;
  const shift = replacement.length - (range.to - range.from);
  const signature = (doc: CompiledDslDocument, diagnostics: typeof before, beforeEdit: boolean) =>
    diagnostics.map(item => [item.statementIndex === undefined ? undefined :
      doc.statementMap?.statementIdByStatementIndex?.get(item.statementIndex),
      item.physicalSpan?.segments.map(segment => {
        const delta = beforeEdit && segment.from >= range.to ? shift : 0;
        return [segment.from + delta, segment.to + delta];
      })]);
  return markers(result).length === remaining &&
    JSON.stringify(signature(compiled, before.filter(item => !replaced.includes(item)), true)) ===
      JSON.stringify(signature(result, markers(result), false)) &&
    ![...result.diagnostics, ...result.bindingIssueDiagnostics ?? []].some(
      item => item.severity === "error" && item.code !== "unassigned-geometry-reference") &&
    Boolean(remaining ? result.unassignedReferenceDraft : result.document);
};

export const planVscodeReferencePickSourceEdit = ({
  source,
  compiled,
  normalizedSourceOffset,
  targetProof,
  references,
  allowedCandidateReferences,
  retainedImmutableReferences=[],
  numericProperty,
  allowedNumericCandidates,
  terminalGraphRoot,
  requiresGraphDraftValidation = false
}: {
  source: SourceSnapshot;
  compiled: CompiledDslDocument;
  normalizedSourceOffset: number;
  targetProof: VscodeReferencePickTargetProof | null;
  references: readonly CanonicalGeometrySourceReference[];
  allowedCandidateReferences: readonly CanonicalGeometrySourceReference[];
  retainedImmutableReferences?: readonly CanonicalGeometrySourceReference[];
  numericProperty?: VscodeReferencePickNumericPropertyDraft;
  allowedNumericCandidates?: readonly VscodeReferencePickNumericCandidate[];
  terminalGraphRoot?: TerminalGeometryHoleParserEvidence;
  requiresGraphDraftValidation?: boolean;
}): VscodeReferencePickSourceEditPlan | null => {
  const target = queryDslReferencePickTarget({
    source,
    position: normalizedSourceOffset,
    semantic: {
      sourceRevision: source.sourceRevision,
      sourceText: source.normalizedSource,
      compiled
    }
  });
  if (!targetProof || !target || !referencePickTargetMatchesProof(source.normalizedSource, target, targetProof)) return null;
  if ((completedStagePointSlotForTarget(compiled,target)||completedModuleArgumentSourceAt(compiled,target)||
      occupiedConstructionPickSource(compiled,target)?.slotKind==="stageHeader"||pureConstructionPickTargetRequiresReceipt(compiled,target)) && !requiresGraphDraftValidation) return null;
  if (targetProof.oldText === "<?>" && (!compiled.unassignedReferenceDraft ||
      !compiled.diagnostics.some(item => item.code === "unassigned-geometry-reference" &&
        item.physicalSpan?.sourceRevision === source.sourceRevision &&
        item.physicalSpan.segments.length === 1 &&
        item.physicalSpan.segments[0]?.from === target.range.from &&
        item.physicalSpan.segments[0]?.to === target.range.to))) return null;
  const authoredRoles = compiled.stagedRootScalarReferenceRoles;
  if (target.role === "numericPropertyBase") {
    const numericSource=occupiedConstructionPickSource(compiled,target);
    if((numericSource?.slotKind==="numericProperty"||numericSource?.slotKind==="numericBinding"||numericSource?.slotKind==="numericGenerated")&&!requiresGraphDraftValidation)return null;
    if (
      !target.numericProperty ||
      !numericProperty ||
      references.length !== 0 ||
      !isCanonicalReferencePickReference(numericProperty.reference) ||
      numericProperty.reference.pointKey !== undefined ||
      !isNumericComputedGeometryProperty(numericProperty.property)
    ) return null;
    const allowedCandidate = allowedNumericCandidates?.find((candidate) =>
      referencePickReferenceKey(candidate.reference) === referencePickReferenceKey(numericProperty.reference)
    );
    if (!allowedCandidate || !allowedCandidate.properties.includes(numericProperty.property)) return null;
    // Confirmation identifies a published candidate; it cannot supply its
    // own spelling metadata, even when the canonical key is identical.
    const replacement = referencePickAuthoredText(allowedCandidate.reference, numericProperty.property, authoredRoles);
    const exactVacancy=requiresGraphDraftValidation&&compiled.unassignedReferenceDraft&&compiled.graphUnassignedReferenceTargets?.get(target.sourceAnchor.statementIndex)?.some(slot=>slot.numericVacancy&&slot.range.from===target.range.from&&slot.range.to===target.range.to);
    if (!exactVacancy&&!unassignedDraftReplacementIsValid(source, compiled, target.range, replacement)) return null;
    return {
      range: { ...target.range },
      replacement,
      caretNormalizedOffset: target.range.from + replacement.length,
      ...(requiresGraphDraftValidation?{preserveWhitespace:true as const}:{})
    };
  }
  if (numericProperty) return null;
  if (target.selectionCount && (
    references.length < target.selectionCount.min ||
    (target.selectionCount.max !== undefined && references.length > target.selectionCount.max)
  )) return null;
  if (!references.every((reference) => referenceMatchesTargetShape(targetProof, reference))) return null;

  const stageSlot = rootStageSlotForPick(compiled, target);
  const authoredSeeds = stageSlot?.phase === "stageHeader" ? [] : referencePickSeedReferences(targetProof, authoredRoles);
  const sourceKey = authoredRoles ? referencePickAuthoredReferenceKey : referencePickReferenceKey;
  const candidateKeys = new Set(allowedCandidateReferences.map(sourceKey));
  const concreteEdgeOperand = !stageSlot && concreteEdgeOperandOrdinalAtPickTarget(compiled, target) !== null;
  if (target.syntax === "transformationTarget" && (!authoredSeeds || authoredSeeds.some(reference =>
    !candidateKeys.has(sourceKey(reference)) && (!concreteEdgeOperand ||
      !candidateReferenceForSeed(reference, allowedCandidateReferences, compiled, target))
  ))) return null;
  const allowed = new Map<string, CanonicalGeometrySourceReference>();
  const ordinaryList = target.syntax !== "transformationTarget" && target.multiplicity === "multiple";
  if(retainedImmutableReferences.length){
    if(!ordinaryList||!requiresGraphDraftValidation||occupiedConstructionPickSource(compiled,target)?.slotKind!=="pure"||
      !retainedImmutableReferences.every(reference=>isCanonicalReferencePickReference(reference)&&
        authoredSeeds?.some(seed=>referencePickAuthoredReferenceKey(seed)===referencePickAuthoredReferenceKey(reference))))return null;
    for(const reference of retainedImmutableReferences)allowed.set(referencePickReferenceKey(reference),reference);
  }
  if (ordinaryList) {
    for (const seed of authoredSeeds ?? []) {
      if (!authoredRoles || candidateKeys.has(sourceKey(seed)) || referencePickSourceIdentityAtTarget(compiled, target, seed)) {
        allowed.set(referencePickReferenceKey(seed), seed);
      }
    }
  }
  for (const candidate of allowedCandidateReferences) allowed.set(referencePickReferenceKey(candidate), candidate);
  // A multiple-choice Canvas draft toggles references by key. Consume
  // each authorization once so a repeated reply cannot add a second copy.
  const selected: CanonicalGeometrySourceReference[] = [];
  for (const reference of references) {
    const key = referencePickReferenceKey(reference);
    const authorized = allowed.get(key);
    if (!authorized || !referenceMatchesTargetShape(targetProof, authorized)) return null;
    if (ordinaryList) allowed.delete(key);
    selected.push(authorized);
  }
  const isMultilineList = ordinaryList &&
    targetProof.oldText.startsWith("[") && targetProof.oldText.endsWith("]") && targetProof.oldText.includes("\n");
  if (authoredRoles && target.syntax === "transformationTarget" && selected.some(reference =>
    (reference.authoredMember && reference.occurrenceIndex !== undefined) ||
    (reference.pointKey && reference.pointKey !== "start" && reference.pointKey !== "end"))) return null;
  const selectedText = referencePickReplacementText(target.multiplicity, selected, authoredRoles);
  if (selectedText === null) return null;
  const replacement = isMultilineList ? multilineReplacement(targetProof, selected, authoredRoles) :
    target.syntax === "transformationTarget" && /^as\b/.test(source.normalizedSource.slice(target.range.to))
      ? `${selectedText} ` : selectedText;
  if (replacement === null) return null;
  const exactGraphDraftSlot = requiresGraphDraftValidation && compiled.unassignedReferenceDraft &&
    compiled.graphUnassignedReferenceTargets && (target.multiplicity === "single"||!!moduleArgumentDraftSourceAt(compiled,target)||!!pureConstructionDraftSourceAt(compiled,target)||!!ordinaryConstructionDraftSource(compiled,target)) &&
    (target.syntax !== "transformationTarget" || stageSlot?.phase === "stageHeader");
  if (!exactGraphDraftSlot && !unassignedDraftReplacementIsValid(source, compiled, target.range, replacement)) return null;
  const terminalHole = proveTerminalTangentLineHole(source, compiled, target, terminalGraphRoot);
  if (terminalGraphRoot && !terminalHole) return null;
  if (terminalHole && !terminalGraphRoot && !compiled.statements.some(statement => statement.kind === "import") &&
      !localTerminalGeometryCompletionIsValid(source, compiled, target, replacement)) return null;
  if (isMultilineList && replacement !== targetProof.oldText) {
    // The isolated list can parse even when the owning statement's physical
    // continuation breaks. Reprove that boundary before any Source mutation.
    const { from, to } = target.sourceAnchor.statementRange;
    const candidate = source.normalizedSource.slice(from, target.range.from) + replacement +
      source.normalizedSource.slice(target.range.to, to);
    const map = createLogicalStatementSourceMap({ normalizedSource: candidate, sourceRevision: source.sourceRevision });
    if (map.invalidContinuationLines.length || map.statements.length !== 1 ||
        map.statements[0]?.range.from !== 0 || map.statements[0]?.range.to !== candidate.length) return null;
  }
  // Workbench snippet insertion can decline or mirror an already active
  // snippet's placeholders. A proved draft marker is a literal one-cell
  // document transaction, regardless of the construct that owns the slot.
  const literalDraftMarker = (targetProof.oldText === "<?>"||targetProof.oldText === "") && exactGraphDraftSlot &&
    compiled.graphUnassignedReferenceTargets?.get(target.sourceAnchor.statementIndex)?.some(slot =>
      slot.range.from === target.range.from && slot.range.to === target.range.to &&
      slot.role === target.role && slot.geometryInterface === target.expectedGeometryInterface&&(slot.multiplicity??"single")===target.multiplicity);
  const literalOccupiedStage = exactGraphDraftSlot && occupiedModuleStagePointSlotForTarget(compiled, target);
  const literalOccupiedConstruction = exactGraphDraftSlot && (ordinaryConstructionDraftSource(compiled,target)?.state==="occupied"||moduleArgumentDraftSourceAt(compiled,target)?.marker===false||!!pureConstructionDraftSourceAt(compiled,target)||!!ordinaryConstructionDraftSource(compiled,target));
  const literalCompletedReference = requiresGraphDraftValidation && (occupiedConstructionPickSource(compiled,target)||completedModuleArgumentSourceAt(compiled,target));
  const literalMeasurement = wholeMeasurementCheckedSourceAtTarget(compiled,target) || wholeMeasurementDraftSourceAtTarget(compiled,target);
  const literalShadowedModuleLine = shadowedModuleLinePickScope(compiled, target) &&
    allowedCandidateReferences.some(reference => reference.base.startsWith("module::"));
  return {
    range: { ...target.range },
    replacement,
    caretNormalizedOffset: target.range.from + replacement.length,
    ...(requiresGraphDraftValidation || literalShadowedModuleLine || isMultilineList || terminalHole || stageSlot || literalDraftMarker || literalOccupiedStage || literalOccupiedConstruction || literalCompletedReference || literalMeasurement || completedStagePointSlotForTarget(compiled,target) || concreteEdgeOperand ? { preserveWhitespace: true } : {})
  };
};

/** Text insertion has its own authority: exact destination and canonical text,
 * independent of parser/compiler diagnostics or operand compatibility. */
export type VscodeReferencePickExplicitEditProof = {
  documentUri: string;
  documentVersion: number;
  range: { from: number; to: number };
  oldText: string;
  replacement: string;
};

export const planVscodeReferencePickExplicitEdit = (proof: VscodeReferencePickExplicitEditProof, current: {
  documentUri: string; documentVersion: number; source: string; canonicalText: string;
}): VscodeReferencePickSourceEditPlan | null => {
  const { from, to } = proof.range;
  if (proof.documentUri !== current.documentUri || proof.documentVersion !== current.documentVersion ||
    !Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < from || to > current.source.length ||
    current.source.slice(from, to) !== proof.oldText || proof.replacement !== current.canonicalText) return null;
  const parsed = parseDslSourceReferenceAt(proof.replacement, 0, proof.replacement.length, { rolePostfix: true });
  if (parsed.kind !== "valid" || parsed.end !== proof.replacement.length) return null;
  return { range: { from, to }, replacement: proof.replacement, caretNormalizedOffset: from + proof.replacement.length };
};
