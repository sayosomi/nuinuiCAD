import type { CompiledDslDocument } from "@nuinuicad/nui-language";
import {
  queryDslReferencePickTarget,
  createLogicalStatementSourceMap,
  parseDslSourceReference,
  type SourceSnapshot
} from "@nuinuicad/nui-language";
import type { CanonicalGeometrySourceReference } from "../model/moduleSemanticCandidateBoundary";
import { isNumericComputedGeometryProperty } from "../geometry/numericExpressions";
import {
  isCanonicalReferencePickReference,
  multilineReferencePickList,
  referencePickAuthoredText,
  referencePickReferenceKey,
  referencePickReplacementText,
  referencePickSeedReferences,
  referencePickTargetMatchesProof,
  referencePickSourceForReference,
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
  references: readonly CanonicalGeometrySourceReference[]
): string | null => {
  const list = multilineReferencePickList(proof);
  if (!list) return null;
  const { text, code, entries, hasComments } = list;
  const keys = entries.map(entry => referencePickReferenceKey(entry.reference));
  const desired = references.map(referencePickReferenceKey);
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
    const matched = keys.findIndex((key, candidate) => key === desired[index] && !used.has(candidate));
    if (matched < 0) continue;
    selection[index] = matched;
    used.add(matched);
    if (matched < previous) reordered = true;
    previous = matched;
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
      replace(entry.from, entry.to, referencePickSourceForReference(references[index]!));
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
    const needsComma = selectedIndex < desired.length - 1 || trailing;
    if (needsComma && entry.comma === null) insert(entry.to, ",");
    if (!needsComma && entry.comma !== null) removeToken(entry.comma, entry.comma + 1);
  }
  let added: string[] = [];
  for (const [index, reference] of references.entries()) {
    const matched = selection[index]!;
    if (matched < 0) {
      added.push(referencePickSourceForReference(reference));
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
  const checked = multilineReferencePickList({ ...proof, oldText: replacement });
  return checked?.entries.length === desired.length &&
    checked.entries.every((entry, index) => referencePickReferenceKey(entry.reference) === desired[index])
    ? replacement : null;
};

/**
 * Revalidates the exact current Source target immediately before the Extension
 * Host applies a confirmed Canvas pick. Candidate references are accepted only
 * from the Canvas candidate snapshot captured for this request. Existing
 * multi-value value references can also be retained; transformation header
 * seeds must belong to that authorized snapshot before any replacement.
 */
export const planVscodeReferencePickSourceEdit = ({
  source,
  compiled,
  normalizedSourceOffset,
  targetProof,
  references,
  allowedCandidateReferences,
  numericProperty,
  allowedNumericCandidates
}: {
  source: SourceSnapshot;
  compiled: CompiledDslDocument;
  normalizedSourceOffset: number;
  targetProof: VscodeReferencePickTargetProof | null;
  references: readonly CanonicalGeometrySourceReference[];
  allowedCandidateReferences: readonly CanonicalGeometrySourceReference[];
  numericProperty?: VscodeReferencePickNumericPropertyDraft;
  allowedNumericCandidates?: readonly VscodeReferencePickNumericCandidate[];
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
  const authoredRoles = (compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis)?.stagedRootScalarReferenceRoles;
  if (target.role === "numericPropertyBase") {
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
    return {
      range: { ...target.range },
      replacement,
      caretNormalizedOffset: target.range.from + replacement.length
    };
  }
  if (numericProperty) return null;
  if (target.selectionCount && (
    references.length < target.selectionCount.min ||
    (target.selectionCount.max !== undefined && references.length > target.selectionCount.max)
  )) return null;
  if (!references.every((reference) => referenceMatchesTargetShape(targetProof, reference))) return null;

  const authoredSeeds = referencePickSeedReferences(targetProof);
  const candidateKeys = new Set(allowedCandidateReferences.map(referencePickReferenceKey));
  if (target.syntax === "transformationTarget" && (!authoredSeeds || authoredSeeds.some(reference =>
    !candidateKeys.has(referencePickReferenceKey(reference))
  ))) return null;
  const allowed = new Map<string, CanonicalGeometrySourceReference>();
  if (target.syntax !== "transformationTarget" && target.multiplicity === "multiple") {
    for (const seed of authoredSeeds ?? []) allowed.set(referencePickReferenceKey(seed), seed);
  }
  for (const candidate of allowedCandidateReferences) allowed.set(referencePickReferenceKey(candidate), candidate);
  const selected: CanonicalGeometrySourceReference[] = [];
  for (const reference of references) {
    const authorized = allowed.get(referencePickReferenceKey(reference));
    if (!authorized || !referenceMatchesTargetShape(targetProof, authorized)) return null;
    selected.push(authorized);
  }
  const isMultilineList = target.multiplicity === "multiple" && target.syntax !== "transformationTarget" &&
    targetProof.oldText.startsWith("[") && targetProof.oldText.endsWith("]") && targetProof.oldText.includes("\n");
  // The staged seed parser for physical multiline lists and transformation
  // headers is not switched here. Do not write legacy spelling through it.
  const specialSyntax = isMultilineList || target.syntax === "transformationTarget";
  if (authoredRoles && specialSyntax && selected.some(reference =>
    referencePickAuthoredText(reference, undefined, true) !== referencePickSourceForReference(reference))) return null;
  const selectedText = referencePickReplacementText(target.multiplicity, selected, authoredRoles && !specialSyntax ? true : undefined);
  if (selectedText === null) return null;
  const replacement = isMultilineList ? multilineReplacement(targetProof, selected) :
    target.syntax === "transformationTarget" && /^as\b/.test(source.normalizedSource.slice(target.range.to))
      ? `${selectedText} ` : selectedText;
  if (replacement === null) return null;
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
  return {
    range: { ...target.range },
    replacement,
    caretNormalizedOffset: target.range.from + replacement.length,
    ...(isMultilineList ? { preserveWhitespace: true } : {})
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
    current.source.slice(from, to) !== proof.oldText || proof.replacement !== current.canonicalText ||
    parseDslSourceReference(proof.replacement).kind !== "valid") return null;
  return { range: { from, to }, replacement: proof.replacement, caretNormalizedOffset: from + proof.replacement.length };
};
