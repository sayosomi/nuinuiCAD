/** Caret hits on ranges already proven by a semantic owner in normalized UTF-16 Source.
 * Edit/source ranges stay half-open. Empty insertion anchors belong to their own commands. */
export type DslCaretHit = "inside" | "terminal" | "none";

type TargetSpan = { from: number; to: number };

export const classifyDslCaretHit = ({ from, to }: TargetSpan, caret: number, sourceLength: number): DslCaretHit => {
  if (!Number.isSafeInteger(sourceLength) || !Number.isSafeInteger(caret) ||
      !Number.isSafeInteger(from) || !Number.isSafeInteger(to) ||
      from < 0 || from >= to || to > sourceLength || caret < from || caret > to) return "none";
  return caret === to ? "terminal" : "inside";
};

/** Return only the strongest hits. Owners with nested ranges can still
 * apply their existing specificity and identity rules to this group. */
export const preferredDslCaretHits = <Target>(
  candidates: readonly Target[],
  spanFor: (target: Target) => TargetSpan,
  caret: number,
  sourceLength: number
): Target[] => {
  const inside: Target[] = [];
  const terminal: Target[] = [];
  for (const candidate of candidates) {
    const hit = classifyDslCaretHit(spanFor(candidate), caret, sourceLength);
    if (hit === "inside") inside.push(candidate);
    else if (hit === "terminal" && inside.length === 0) terminal.push(candidate);
  }
  return inside.length ? inside : terminal;
};

/** This narrower form is for eligible, identity-distinct candidates at equal
 * specificity. Never settle an identity tie by iteration order. */
export const selectDslCaretTarget = <Target extends { span: TargetSpan }>(
  candidates: readonly Target[],
  caret: number,
  sourceLength: number
): Target | undefined => {
  const hits = preferredDslCaretHits(candidates, target => target.span, caret, sourceLength);
  return hits.length === 1 ? hits[0] : undefined;
};

/** An authored statement owns its real fragments and only its final end.
 * In particular a continuation gap is not an insertion anchor. */
export const classifyDslAuthoredStatementCaret = (
  fragments: readonly TargetSpan[], caret: number, sourceLength: number
): DslCaretHit => {
  let match: DslCaretHit = "none";
  for (const [index, fragment] of fragments.entries()) {
    const hit = classifyDslCaretHit(fragment, caret, sourceLength);
    if (hit === "inside") return hit;
    if (hit === "terminal" && index === fragments.length - 1) match = hit;
  }
  return match;
};

export const dslAuthoredStatementOwnsCaret = (
  fragments: readonly TargetSpan[], caret: number, sourceLength: number
): boolean => classifyDslAuthoredStatementCaret(fragments, caret, sourceLength) !== "none";
