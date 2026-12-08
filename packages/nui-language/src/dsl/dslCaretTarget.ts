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

/** The caller supplies eligible, identity-distinct candidates at its chosen specificity.
 * Never search outside the exact caret, or settle an identity tie by iteration order. */
export const selectDslCaretTarget = <Target extends { span: TargetSpan }>(
  candidates: readonly Target[],
  caret: number,
  sourceLength: number
): Target | undefined => {
  let best: Target | undefined;
  let rank = 0;
  for (const candidate of candidates) {
    const hit = classifyDslCaretHit(candidate.span, caret, sourceLength);
    const nextRank = hit === "inside" ? 2 : hit === "terminal" ? 1 : 0;
    if (nextRank > rank) {
      best = candidate;
      rank = nextRank;
    } else if (nextRank === rank && nextRank > 0) {
      best = undefined;
    }
  }
  return best;
};
