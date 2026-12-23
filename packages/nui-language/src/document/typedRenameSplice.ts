// Task 38: projects Task 37's statement-logical-text rename spans into
// physical `LineSplice`s, ready for `commitLineSplicePatch`. Pure - never
// re-runs typed rename safety analysis, never re-resolves any binding.
//
// The exact current compiler already owns the logical/physical projections,
// including projected declarations inside direct export entries. Re-parsing
// would lose that projection and permit disagreement with the analyzed source.
import type { CompiledDslDocument } from "../dsl/dslDocument";
import { authoredLogicalStatementIndexForRange } from "../dsl/sourceOwnership";
import type { DslSpan } from "../dsl/dslTypes";
import { physicalSpanForLogicalRange } from "../dsl/logicalStatementSourceMap";
import type { DslPhysicalSpan } from "../dsl/logicalStatementSourceMap";
import type { LineSplice } from "./textPatch";

export type TypedRenameSpliceEntry = {
  readonly statementIndex: number;
  readonly span: DslSpan;
  readonly oldName: string;
  readonly newName: string;
  readonly physicalSpan?: DslPhysicalSpan;
};

export type TypedRenameSpliceResult =
  | { ok: true; splices: LineSplice[] }
  | { ok: false; reason: string };

/** Neutral source-semantic names used by module rename. Keeping the original
 * typed aliases preserves the reviewed typed-rename API while both paths share
 * exactly the same projection, overlap, && atomic LineSplice implementation. */
export type SourceSemanticRenameSpliceEntry = TypedRenameSpliceEntry;
export type SourceSemanticRenameSpliceResult = TypedRenameSpliceResult;

type PhysicalReplacement = { from: number; to: number; text: string };

export type ExactRenameEdit = {
  readonly from: number;
  readonly to: number;
  readonly expectedText: string;
  readonly newText: string;
};

/** Shared final physical edit fence. A structural insertion is admitted
 * only when its caller has proved that operation's explicit relocation. */
export const exactRenameEditsMatchSource=(source:string,edits:readonly ExactRenameEdit[],allowInsertion=false):boolean=>{
  if(source.includes("\r"))return false;
  const ordered=[...edits].sort((a,b)=>a.from-b.from||a.to-b.to);
  return ordered.every((edit,index)=>Number.isSafeInteger(edit.from)&&Number.isSafeInteger(edit.to)&&
    edit.from>=0&&edit.to>=edit.from&&edit.to<=source.length&&(allowInsertion||edit.to>edit.from)&&
    source.slice(edit.from,edit.to)===edit.expectedText&&
    (index===0||(ordered[index-1]!.to<=edit.from&&
      (ordered[index-1]!.from!==edit.from||ordered[index-1]!.to!==edit.to))));
};

/** A token-only rename must edit every and only the exact occurrences of the
 * canonical identity. Semantic candidate proof is separate. */
export const exactRenameEditsCoverOccurrences=(source:string,edits:readonly ExactRenameEdit[],
  occurrences:readonly {from:number;to:number}[]):boolean=>{
  if(!exactRenameEditsMatchSource(source,edits)||edits.length!==occurrences.length)return false;
  const keys=new Set(edits.map(edit=>`${edit.from}:${edit.to}`));
  return occurrences.every(occurrence=>keys.delete(`${occurrence.from}:${occurrence.to}`))&&keys.size===0;
};

export type ExactRenameEditProjectionResult =
  | { ok: true; edits: readonly ExactRenameEdit[] }
  | { ok: false; reason: string };

const lineStartOffsets = (sourceText: string): number[] => {
  const starts = [0];
  for (const match of sourceText.matchAll(/\r?\n/g)) starts.push((match.index ?? 0) + match[0].length);
  return starts;
};

/** Index of the last `lineStarts[i] <= offset` - the 0-based line containing `offset`. */
const lineIndexForOffset = (lineStarts: readonly number[], offset: number): number => {
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (lineStarts[mid] <= offset) lo = mid; else hi = mid - 1;
  }
  return lo;
};

/**
 * Builds one `LineSplice` per physical line touched by `entries` (declaration
 * + every affected occurrence from a Task 37 "ok" verdict). Every entry is
 * independently verified against the live `sourceText` before any splice is
 * built - a single mismatch, duplicate, overlap, || non-contiguous/
 * cross-line projection fails the whole batch atomically; no partial
 * application is ever returned.
 */
export const buildTypedRenameSplices = (
  sourceText: string,
  compiled: CompiledDslDocument,
  entries: readonly TypedRenameSpliceEntry[]
): TypedRenameSpliceResult => {
  if (entries.length === 0) return { ok: true, splices: [] };

  const projected = projectTypedRenameEdits(sourceText, compiled, entries);
  if (!projected.ok) return projected;
  return buildExactRenameSplices(sourceText, projected.edits);
};

/** Builds line patches from identifier edits already proved against current source. */
export const buildExactRenameSplices = (
  sourceText: string,
  edits: readonly ExactRenameEdit[]
): TypedRenameSpliceResult => {
  const normalizedSource = sourceText.replace(/\r\n/g, "\n");
  if (edits.some(edit => edit.from < 0 || edit.from >= edit.to || edit.to > normalizedSource.length ||
    normalizedSource.slice(edit.from, edit.to) !== edit.expectedText)) {
    return { ok: false, reason: "rename edits do not match the live source text" };
  }
  const replacements: PhysicalReplacement[] = edits.map((edit) => ({
    from: edit.from,
    to: edit.to,
    text: edit.newText
  }));

  const byStart = [...replacements].sort((a, b) => a.from - b.from);
  for (let index = 1; index < byStart.length; index += 1) {
    if (byStart[index].from < byStart[index - 1].to) {
      return { ok: false, reason: "two entries project onto duplicate or overlapping source ranges" };
    }
  }

  const lineStarts = lineStartOffsets(sourceText);
  const byLine = new Map<number, PhysicalReplacement[]>();
  for (const replacement of byStart) {
    const fromLine = lineIndexForOffset(lineStarts, replacement.from);
    const toLine = replacement.to > replacement.from ? lineIndexForOffset(lineStarts, replacement.to - 1) : fromLine;
    if (fromLine !== toLine) {
      return { ok: false, reason: `projected span for "${replacement.text}" crosses a physical line boundary` };
    }
    const list = byLine.get(fromLine) ?? [];
    list.push(replacement);
    byLine.set(fromLine, list);
  }

  const lines = sourceText.split(/\r?\n/);
  const splices: LineSplice[] = [];
  for (const lineIndex of [...byLine.keys()].sort((a, b) => a - b)) {
    const lineStart = lineStarts[lineIndex];
    const lineReplacements = [...byLine.get(lineIndex)!].sort((a, b) => b.from - a.from);
    let newLine = lines[lineIndex];
    for (const replacement of lineReplacements) {
      const localFrom = replacement.from - lineStart;
      const localTo = replacement.to - lineStart;
      newLine = `${newLine.slice(0, localFrom)}${replacement.text}${newLine.slice(localTo)}`;
    }
    splices.push({ startLine: lineIndex + 1, endLine: lineIndex + 1, replacementLines: [newLine] });
  }

  return { ok: true, splices };
};

/** Projects analysis-approved logical spans into exact identifier edits. */
export const projectTypedRenameEdits = (
  sourceText: string,
  compiled: CompiledDslDocument,
  entries: readonly TypedRenameSpliceEntry[]
): ExactRenameEditProjectionResult => {
  if (entries.length === 0) return { ok: true, edits: [] };

  const normalizedSource = sourceText.replace(/\r\n/g, "\n");
  const sourceMap = compiled.spans.sourceMap;
  if (sourceMap.source !== normalizedSource) return { ok: false, reason: "rename source is stale" };
  const edits: ExactRenameEdit[] = [];
  for (const entry of entries) {
    const statement = compiled.statements[entry.statementIndex];
    if (!statement) return { ok: false, reason: `statementIndex ${entry.statementIndex} is out of range` };
    const logical = compiled.spans.logicalStatementByRangeFrom.get(statement.documentRange.from);
    if (!logical || logical.range.to !== statement.documentRange.to)
      return { ok: false, reason: `no logical statement projection for statementIndex ${entry.statementIndex}` };
    const physical = entry.physicalSpan ?? physicalSpanForLogicalRange(sourceMap, logical, entry.span);
    if (!physical || physical.segments.length !== 1 || physical.sourceRevision !== sourceMap.sourceRevision) {
      return { ok: false, reason: `non-contiguous or stale physical projection for "${entry.oldName}"` };
    }
    const { from, to } = physical.segments[0];
    // A separately proved semantic token can have several equivalent parser
    // projections, but none may escape its actual authored statement.
    if (entry.physicalSpan) {
      const owner = authoredLogicalStatementIndexForRange({ normalizedSource, sourceRevision: sourceMap.sourceRevision }, compiled, {from,to});
      const envelope = owner === null ? undefined : compiled.statements[owner];
      if (!envelope || envelope.documentRange.from !== statement.documentRange.from ||
          envelope.documentRange.to !== statement.documentRange.to) {
        return { ok: false, reason: "rename token is outside its proved authored statement" };
      }
    }
    if (normalizedSource.slice(from, to) !== entry.oldName) {
      return { ok: false, reason: `projected span for "${entry.oldName}" does not match the live source text` };
    }
    edits.push({ from, to, expectedText: entry.oldName, newText: entry.newName });
  }

  const ordered = [...edits].sort((left, right) => left.from - right.from || left.to - right.to);
  for (let index = 1; index < ordered.length; index += 1) {
    if (ordered[index].from < ordered[index - 1].to) {
      return { ok: false, reason: "two entries project onto duplicate or overlapping source ranges" };
    }
  }
  return { ok: true, edits: ordered };
};

export const buildSourceSemanticRenameSplices = buildTypedRenameSplices;

/** Only this operation can replace a multiline authored export entry and
 * insert a declaration at a separate zero-width anchor. The two shapes do not
 * enter the ordinary identifier splice lane. */
export type DirectConstRelocation = {
  readonly blockIndex: number;
  readonly declarationIndex: number;
  readonly entryIndex: number;
  readonly renameRole: "backing" | "public";
  readonly oldName: string;
  readonly newName: string;
  readonly nameRange: { from: number; to: number };
  readonly declarationRange: { from: number; to: number };
  readonly insertion: ExactRenameEdit;
  readonly mapping: ExactRenameEdit;
};

export const planDirectConstRelocation = ({
  sourceText, compiled, blockIndex, entryIndex, declarationIndex, renameRole, newName, internalEdits = []
}: {
  sourceText: string;
  compiled: CompiledDslDocument;
  blockIndex: number;
  entryIndex: number;
  declarationIndex: number;
  renameRole: DirectConstRelocation["renameRole"];
  newName: string;
  internalEdits?: readonly ExactRenameEdit[];
}): DirectConstRelocation | null => {
  const snapshot = compiled.spans.sourceMap;
  if (sourceText !== snapshot.source || sourceText.includes("\r")) return null;
  const block = compiled.statements[blockIndex];
  const declaration = compiled.statements[declarationIndex];
  if (block?.kind !== "moduleExportBlock" || declaration?.kind !== "typedDeclaration" || !declaration.directModuleExportConst ||
      block.enclosing?.statementIndex === undefined || block.enclosing.statementIndex !== declaration.enclosing?.statementIndex ||
      compiled.statements[block.enclosing.statementIndex]?.kind !== "moduleDefinition" ||
      block.sourceRevision !== snapshot.sourceRevision || declaration.sourceRevision !== snapshot.sourceRevision) return null;
  const entry = block.entries[entryIndex];
  const ep = entry?.directConstPhysicalSpan;
  const slotName = entry?.namePhysicalSpan;
  const ownName = declaration.namePhysicalSpan;
  const start = ep?.segments[0], end = ep?.segments.at(-1);
  const shared = slotName?.segments[0];
  if (!entry || !entry.shorthand || !entry.directConstSpan || !start || !end || !shared ||
      ep?.sourceRevision !== snapshot.sourceRevision || slotName?.sourceRevision !== snapshot.sourceRevision ||
      ownName?.sourceRevision !== snapshot.sourceRevision || slotName.segments.length !== 1 || ownName.segments.length !== 1 ||
      shared.from !== ownName.segments[0]?.from || shared.to !== ownName.segments[0]?.to ||
      start.from !== declaration.documentRange.from || end.to !== declaration.documentRange.to ||
      sourceText.slice(shared.from, shared.to) !== entry.name || entry.name !== declaration.name ||
      !/^const[ \t]+/.test(sourceText.slice(start.from, end.to))) return null;

  const insertAt = block.documentRange.from;
  const indent = /^[ \t]*/.exec(sourceText.slice(insertAt))?.[0] ?? "";
  if (insertAt >= start.from || (insertAt > 0 && sourceText[insertAt - 1] !== "\n") ||
      !/^export[ \t]*\{/.test(sourceText.slice(insertAt + indent.length))) return null;
  const original = sourceText.slice(start.from, end.to);
  if (!original.trimEnd() || original.trimEnd().endsWith(",")) return null;
  if (renameRole === "public" && internalEdits.length) return null;
  const edits = renameRole === "backing"
    ? [...internalEdits, { from: shared.from, to: shared.to, expectedText: entry.name, newText: newName }]
    : [];
  edits.sort((a, b) => a.from - b.from);
  if (edits.some((edit, index) => edit.from < start.from || edit.to > end.to || edit.from >= edit.to ||
      sourceText.slice(edit.from, edit.to) !== edit.expectedText ||
      (index > 0 && edits[index - 1]!.to > edit.from))) return null;
  const moved = edits.reduceRight((body, edit) =>
    body.slice(0, edit.from - start.from) + edit.newText + body.slice(edit.to - start.from), original);

  // If another entry originally followed on a newline, a direct const
  // needed no comma; an explicit mapping does. Keep an existing delimiter
  // on the table side, and do not attach it to the moved declaration.
  const next = block.entries[entryIndex + 1]?.namePhysicalSpan?.segments[0];
  const trailingLine = sourceText.slice(end.to).split("\n", 1)[0] ?? "";
  const needsComma = Boolean(next && next.from > end.to && !/^\s*,/.test(trailingLine));
  const mapped = renameRole === "public" ? `${newName}: ${entry.name}` : `${entry.name}: ${newName}`;
  return {
    blockIndex, declarationIndex, entryIndex, renameRole, oldName: entry.name, newName,
    nameRange: shared, declarationRange: { from: start.from, to: end.to },
    insertion: { from: insertAt, to: insertAt, expectedText: "", newText: indent + moved + "\n" },
    mapping: { from: start.from, to: end.to, expectedText: original, newText: mapped + (needsComma ? "," : "") }
  };
};

/** Coverage for the two exceptional edit shapes, after the semantic owner has
 * proved the actual direct-const plan and the recompiled candidate. Normal
 * token-only callers never enter this branch. */
export const directConstEditsExactlyCover = (
  source: string, edits: readonly ExactRenameEdit[], plan: DirectConstRelocation,
  occurrences: readonly { kind: "declaration" | "reference"; from: number; to: number }[]
): boolean => {
  const is = (edit: ExactRenameEdit, expected: ExactRenameEdit) =>
    edit.from === expected.from && edit.to === expected.to &&
    edit.expectedText === expected.expectedText && edit.newText === expected.newText;
  const inserts = edits.filter(edit => is(edit, plan.insertion));
  const maps = edits.filter(edit => is(edit, plan.mapping));
  if (inserts.length !== 1 || maps.length !== 1 ||
      plan.insertion.from !== plan.insertion.to || plan.insertion.expectedText !== "" ||
      plan.insertion.from >= plan.mapping.from ||
      plan.mapping.from !== plan.declarationRange.from || plan.mapping.to !== plan.declarationRange.to ||
      !occurrences.some(occurrence => occurrence.kind === "declaration" &&
        occurrence.from === plan.nameRange.from && occurrence.to === plan.nameRange.to)) return false;
  const ordered = [...edits].sort((a, b) => a.from - b.from || a.to - b.to);
  const plain = ordered.filter(edit => !is(edit, plan.insertion) && !is(edit, plan.mapping));
  if (ordered.some((edit, index) =>
    !Number.isSafeInteger(edit.from) || !Number.isSafeInteger(edit.to) ||
    edit.from < 0 || edit.to > source.length || edit.from > edit.to ||
    (edit.from === edit.to && !is(edit, plan.insertion)) ||
    source.slice(edit.from, edit.to) !== edit.expectedText ||
    (index > 0 && ordered[index - 1]!.to > edit.from))) return false;
  const contained = (occurrence: { from: number; to: number }) =>
    plan.mapping.from <= occurrence.from && occurrence.to <= plan.mapping.to;
  const outside = occurrences.filter(occurrence => !contained(occurrence));
  if (plain.length !== outside.length || !outside.every(occurrence =>
    plain.filter(edit => edit.from === occurrence.from && edit.to === occurrence.to &&
      edit.expectedText === plan.oldName && edit.newText === plan.newName).length === 1)) return false;
  return occurrences.every(occurrence =>
    !contained(occurrence) || (occurrence.kind === "declaration" &&
      occurrence.from === plan.nameRange.from && occurrence.to === plan.nameRange.to) ||
    (plan.renameRole === "backing" && occurrence.kind === "reference"));
};
