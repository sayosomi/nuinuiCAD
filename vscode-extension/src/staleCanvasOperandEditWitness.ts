// A bounded, Host-local transcript of text edits. This does not establish
// compiler ownership of the operand or grant Canvas or clipboard authority.
const maxChanges = 32;
const maxOperandLength = 512;
// Permit ASCII name fragments and simple direct-reference punctuation only.
// The final negative lookahead insists on true end-of-input (unlike JS '$'
// before a trailing newline). This is containment, not a DSL parser.
const directOperand = /^(?:[A-Za-z_][A-Za-z0-9_]*(?:(?:\.|::)[A-Za-z_][A-Za-z0-9_]*)*(?:(?:\.|::?)|#(?:[A-Za-z_][A-Za-z0-9_]*)?)?)?(?![\s\S])/;

export type StaleCanvasOperandTextChange = Readonly<{
  rangeOffset: number;
  rangeLength: number;
  text: string;
}>;

export type StaleCanvasOperandEdit = Readonly<{
  version: number;
  source: string;
  changes: readonly StaleCanvasOperandTextChange[];
  isHistoryReplay: boolean;
}>;

const witnessedSlot: unique symbol = Symbol("staleCanvasOperandEditWitness");
export type StaleCanvasOperandEditSnapshot = Readonly<{
  [witnessedSlot]: true;
  from: number;
  to: number;
  initialVersion: number;
  version: number;
  changes: number;
  isCurrent: () => boolean;
}>;

/**
 * The Host supplies the raw text and one exact, compiler-owned operand from its
 * last-good root. Keep this witness with that last-good incarnation. Any
 * invalid observation permanently retires it; only a new last-good root can
 * replace it. Consumers must separately prove the final compiler slot.
 */
export const createStaleCanvasOperandEditWitness = (
  baseline: Readonly<{ version: number; rawSource: string; from: number; to: number }>
) => {
  const { version: initialVersion, rawSource, from, to } = baseline;
  if (![initialVersion, from, to].every(Number.isSafeInteger) ||
      initialVersion < 0 || from < 0 || to <= from || to > rawSource.length ||
      to - from > maxOperandLength) return null;
  let operand = rawSource.slice(from, to);
  if (!directOperand.test(operand)) return null;
  const prefix = rawSource.slice(0, from);
  const suffix = rawSource.slice(to);
  let lastVersion = initialVersion;
  let count = 0;
  let active = true;
  const retire = () => { active = false; };
  const sourceMatches = (source: string, value: string) =>
    source.length === prefix.length + value.length + suffix.length &&
    source.startsWith(prefix) && source.endsWith(suffix) && source.startsWith(value, from);
  return {
    retire,
    observe({ version, source, changes, isHistoryReplay }: StaleCanvasOperandEdit): boolean {
      const refuse = () => { retire(); return false; };
      if (!active || isHistoryReplay || count >= maxChanges || !Number.isSafeInteger(version) ||
          version !== lastVersion + 1 || changes.length !== 1) return refuse();
      const change = changes[0];
      if (!change || typeof change.text !== "string" || !Number.isSafeInteger(change.rangeOffset) ||
          !Number.isSafeInteger(change.rangeLength) || change.rangeOffset < from || change.rangeLength < 0 ||
          change.rangeOffset - from + change.rangeLength > operand.length ||
          operand.length - change.rangeLength + change.text.length > maxOperandLength) return refuse();
      const relative = change.rangeOffset - from;
      const next = operand.slice(0, relative) + change.text + operand.slice(relative + change.rangeLength);
      if (next === operand || !directOperand.test(next) || !sourceMatches(source, next)) return refuse();
      operand = next;
      lastVersion = version;
      count += 1;
      return true;
    },
    snapshot(version: number, source: string): StaleCanvasOperandEditSnapshot | null {
      if (!active || count === 0 || version !== lastVersion || !sourceMatches(source, operand)) return null;
      return {
        [witnessedSlot]: true,
        from, to: from + operand.length, initialVersion, version, changes: count,
        isCurrent: () => active && version === lastVersion
      };
    }
  };
};
