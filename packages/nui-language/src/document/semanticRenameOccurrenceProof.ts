import type { CompiledDslDocument } from "../dsl/dslDocument";
import {
  createDslSemanticOccurrenceIndex, dslSemanticIdentityKey, semanticIdentityForModuleTarget
} from "../dsl/dslSemanticOccurrenceIndex";
import { moduleExportShorthandSlotAt, moduleShorthandParameterTargetAt } from "../dsl/moduleSemanticEditor";
import { exactRenameEditsMatchSource, type ExactRenameEdit } from "./typedRenameSplice";

/** Compare the entire canonical occurrence set after a token-only rename;
 * not only occurrences of the selected declaration. The candidate compiler
 * must preserve the exact bindings of all untouched identifiers. Shorthand
 * edits may separate two canonical roles; structural moves use their separate
 * physical relocation proof. */
export const semanticRenameOccurrencesRemainStable = (
  before: CompiledDslDocument,
  after: CompiledDslDocument,
  edits: readonly ExactRenameEdit[]
): boolean => {
  if (!exactRenameEditsMatchSource(before.spans.sourceMap.source, edits)) return false;
  const orderedEdits = [...edits].sort((left, right) => left.from - right.from || left.to - right.to);
  const candidateText = orderedEdits.reduceRight((text, edit) =>
    text.slice(0, edit.from) + edit.newText + text.slice(edit.to), before.spans.sourceMap.source);
  if (candidateText !== after.spans.sourceMap.source) return false;
  const mapOffset = (offset: number): number | null => {
    let delta = 0;
    for (const edit of orderedEdits) {
      if (edit.to <= offset) {
        delta += edit.newText.length - (edit.to - edit.from);
        continue;
      }
      if (edit.from < offset) return null;
      break;
    }
    return offset + delta;
  };
  const beforeOccurrences = createDslSemanticOccurrenceIndex(before).occurrences;
  const afterOccurrences = createDslSemanticOccurrenceIndex(after).occurrences;
  const projected = [] as Array<{ from: number; to: number; kind: string; identity: string }>;

  for (const occurrence of beforeOccurrences) {
    const matchingEdit = orderedEdits.find((edit) => edit.from === occurrence.from && edit.to === occurrence.to);
    let from: number | null;
    let to: number | null;
    if (matchingEdit) {
      from = mapOffset(matchingEdit.from);
      to = from === null ? null : from + matchingEdit.newText.length;
      const slot = moduleExportShorthandSlotAt(before, occurrence.from, occurrence.to);
      const label = slot ?? moduleShorthandParameterTargetAt(before, occurrence.from, occurrence.to);
      if (label && from !== null && to !== null && matchingEdit.newText.includes(":")) {
        const labelIdentity = semanticIdentityForModuleTarget(before, label);
        if (!labelIdentity) return false;
        const overlapping = beforeOccurrences.filter(item =>
          item.from === occurrence.from && item.to === occurrence.to);
        const labelKey = dslSemanticIdentityKey(labelIdentity);
        if (overlapping.length !== 2 || overlapping.filter(item =>
          dslSemanticIdentityKey(item.identity) === labelKey).length !== 1) return false;
        const suffix = slot?.namespace === "layer" ? "layer " : "";
        const leftUnchanged = `${matchingEdit.expectedText}: ${suffix}`;
        const rightUnchanged = `: ${suffix}${matchingEdit.expectedText}`;
        const keepLeft = matchingEdit.newText.startsWith(leftUnchanged);
        const keepRight = matchingEdit.newText.endsWith(rightUnchanged);
        if (keepLeft === keepRight) return false;
        const leftLength = keepLeft ? matchingEdit.expectedText.length
          : matchingEdit.newText.length - rightUnchanged.length;
        if (leftLength <= 0 || leftLength + 2 + suffix.length >= matchingEdit.newText.length) return false;
        if (dslSemanticIdentityKey(occurrence.identity) === labelKey) to = from + leftLength;
        else from += leftLength + 2 + suffix.length;
      } else if (matchingEdit.newText.includes(":")) {
        // Only the serializer's canonical shorthand widening can split an
        // identifier into two authored token ranges. Relocation is separate.
        return false;
      }
    } else {
      if (orderedEdits.some((edit) => occurrence.from < edit.to && edit.from < occurrence.to)) return false;
      from = mapOffset(occurrence.from);
      to = mapOffset(occurrence.to);
    }
    if (from === null || to === null) return false;
    projected.push({
      from,
      to,
      kind: occurrence.kind,
      identity: dslSemanticIdentityKey(occurrence.identity)
    });
  }

  const order = (left: typeof projected[number], right: typeof projected[number]) =>
    left.from - right.from || left.to - right.to || left.kind.localeCompare(right.kind) || left.identity.localeCompare(right.identity);
  projected.sort(order);
  const actual = afterOccurrences.map((occurrence) => ({
    from: occurrence.from,
    to: occurrence.to,
    kind: occurrence.kind,
    identity: dslSemanticIdentityKey(occurrence.identity)
  })).sort(order);
  return projected.length === actual.length && projected.every((occurrence, index) => {
    const candidate = actual[index];
    return candidate !== undefined &&
      occurrence.from === candidate.from &&
      occurrence.to === candidate.to &&
      occurrence.kind === candidate.kind &&
      occurrence.identity === candidate.identity;
  });
};
