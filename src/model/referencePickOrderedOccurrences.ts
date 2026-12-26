import {
  referencePickReferenceKey,
  type CanonicalGeometrySourceReference
} from "./moduleSemanticCandidateBoundary";

/** Geometry identity is used to select a candidate. Source occurrence
 * identity is used to edit an ordered list. They must never be conflated. */
export type ReferencePickOccurrenceSelection = {
  reference: CanonicalGeometrySourceReference;
  /** Exact original member ordinal, relative to the current target proof.
   * Null means a new candidate, not an existing source occurrence. */
  sourceOrdinal: number | null;
};

export type ReferencePickOccurrenceRow = ReferencePickOccurrenceSelection & {
  /** Session-local presentation identity, never accepted as source authority. */
  rowKey: string;
  /** Exact original spelling for row presentation, not authorization. */
  authoredText?: string;
};

export type ReferencePickOccurrenceDraft = {
  rows: readonly ReferencePickOccurrenceRow[];
  nextNewRow: number;
};

export const seedReferencePickOccurrenceDraft = (
  references: readonly CanonicalGeometrySourceReference[],
  preserveOccurrences: boolean,
  originalSpellings?: readonly string[]
): ReferencePickOccurrenceDraft => {
  const seen = new Set<string>();
  const rows: ReferencePickOccurrenceRow[] = [];
  references.forEach((reference, sourceOrdinal) => {
    const key = referencePickReferenceKey(reference);
    if (!preserveOccurrences && seen.has(key)) return;
    seen.add(key);
    const authoredText = originalSpellings?.length === references.length ? originalSpellings[sourceOrdinal] : undefined;
    rows.push({ rowKey: `seed:${sourceOrdinal}`, reference, sourceOrdinal, ...(authoredText ? {authoredText} : {}) });
  });
  return { rows, nextNewRow: 0 };
};

export const referencePickOccurrenceReferences = (
  draft: ReferencePickOccurrenceDraft
): readonly CanonicalGeometrySourceReference[] => draft.rows.map(row => row.reference);

export const referencePickOccurrenceSelections = (
  draft: ReferencePickOccurrenceDraft
): readonly ReferencePickOccurrenceSelection[] =>
  draft.rows.map(({ reference, sourceOrdinal }) => ({ reference, sourceOrdinal }));

export const toggleReferencePickOccurrence = (
  draft: ReferencePickOccurrenceDraft,
  reference: CanonicalGeometrySourceReference
): ReferencePickOccurrenceDraft => {
  const key = referencePickReferenceKey(reference);
  const matches = draft.rows.filter(row => referencePickReferenceKey(row.reference) === key);
  // A Canvas candidate cannot identify which of two authored occurrences
  // to remove. The ordered list is the only editing surface for that choice.
  if (matches.length > 1) return draft;
  if (matches.length === 1) return removeReferencePickOccurrence(draft, matches[0]!.rowKey);
  const row: ReferencePickOccurrenceRow = {
    rowKey: `new:${draft.nextNewRow}`,
    reference,
    sourceOrdinal: null
  };
  return { rows: [...draft.rows, row], nextNewRow: draft.nextNewRow + 1 };
};

export const removeReferencePickOccurrence = (
  draft: ReferencePickOccurrenceDraft,
  rowKey: string
): ReferencePickOccurrenceDraft => {
  const index = draft.rows.findIndex(row => row.rowKey === rowKey);
  if (index < 0) return draft;
  return { ...draft, rows: draft.rows.filter((_, rowIndex) => rowIndex !== index) };
};

export const moveReferencePickOccurrence = (
  draft: ReferencePickOccurrenceDraft,
  rowKey: string,
  toIndex: number
): ReferencePickOccurrenceDraft => {
  const fromIndex = draft.rows.findIndex(row => row.rowKey === rowKey);
  if (fromIndex < 0 || !Number.isInteger(toIndex)) return draft;
  const destination = Math.max(0, Math.min(draft.rows.length - 1, toIndex));
  if (destination === fromIndex) return draft;
  const rows = [...draft.rows];
  const [row] = rows.splice(fromIndex, 1);
  rows.splice(destination, 0, row!);
  return { ...draft, rows };
};

/** The terminal host supplies exact current canonical seed/candidate
 * authority. Only original ordinals can retain duplicates; a client cannot
 * mint a new repeated member or reuse another member's authorization.
 * Return the authority's reference, never client-supplied spelling metadata.
 * Source formatting is recovered separately from the proved original ordinal. */
export const authorizeReferencePickOccurrences = ({
  selections,
  originalReferences,
  candidates
}: {
  selections: readonly ReferencePickOccurrenceSelection[];
  originalReferences: readonly CanonicalGeometrySourceReference[];
  candidates: readonly CanonicalGeometrySourceReference[];
}): readonly ReferencePickOccurrenceSelection[] | null => {
  const available = new Map(candidates.map(reference => [referencePickReferenceKey(reference), reference]));
  const usedOrdinals = new Set<number>();
  const retainedKeys = new Set<string>();
  const newKeys = new Set<string>();
  const result: ReferencePickOccurrenceSelection[] = [];
  for (const selection of selections) {
    const key = referencePickReferenceKey(selection.reference);
    const ordinal = selection.sourceOrdinal;
    if (ordinal !== null) {
      if (!Number.isSafeInteger(ordinal) || ordinal < 0 || usedOrdinals.has(ordinal)) return null;
      const authorized = originalReferences[ordinal];
      if (!authorized || referencePickReferenceKey(authorized) !== key || newKeys.has(key)) return null;
      usedOrdinals.add(ordinal);
      retainedKeys.add(key);
      result.push({ reference: authorized, sourceOrdinal: ordinal });
      continue;
    }
    const authorized = available.get(key);
    if (!authorized || retainedKeys.has(key) || newKeys.has(key)) return null;
    newKeys.add(key);
    result.push({ reference: authorized, sourceOrdinal: null });
  }
  return result;
};
