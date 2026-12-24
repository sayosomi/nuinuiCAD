import { describe, expect, it } from "vitest";
import { compileDslDocument } from "../dsl/dslDocument";
import { semanticRenameOccurrencesRemainStable } from "./semanticRenameOccurrenceProof";
import type { ExactRenameEdit } from "./typedRenameSplice";

const text = [
  "nui 1",
  "point Base = coordinate(x: 1, y: 2)",
  "namespace Inner {",
  "  point Near = coordinate(x: 10, y: 20)",
  "  point Reader = offset(from: Base, dx: 3, dy: 4)",
  "  point Other = offset(from: Near, dx: 5, dy: 6)",
  "}",
  "point Outside = offset(from: Base, dx: 3, dy: 4)"
].join("\n");

const editAt = (source: string, from: number, expectedText: string, newText: string): ExactRenameEdit => {
  expect(source.slice(from, from + expectedText.length)).toBe(expectedText);
  return { from, to: from + expectedText.length, expectedText, newText };
};

const apply = (source: string, edits: readonly ExactRenameEdit[]) => [...edits]
  .sort((a, b) => b.from - a.from)
  .reduce((value, edit) => value.slice(0, edit.from) + edit.newText + value.slice(edit.to), source);

const initial = () => compileDslDocument(text, { sourceRevision: 7 });
const next = (before: ReturnType<typeof initial>, source: string) => compileDslDocument(source, {
  sourceRevision: 8,
  assignedStatementIds: before.statementMap!.statementIdByStatementIndex,
  assignedElementIds: before.statementMap!.elementIdByStatementIndex
});

const baseEdits = (replacement: string) => [...text.matchAll(/\bBase\b/g)].map(match =>
  editAt(text, match.index!, "Base", replacement));

describe("whole-source rename occurrence proof", () => {
  it("preserves both the edited target and the untouched distinct declaration", () => {
    const before = initial();
    const edits = baseEdits("Anchor");
    const after = next(before, apply(text, edits));
    expect(before.diagnostics).toEqual([]);
    expect(after.diagnostics).toEqual([]);
    expect(semanticRenameOccurrencesRemainStable(before, after, edits)).toBe(true);
  });

  it("rejects a valid candidate that silently captures the selected or an untouched reference", () => {
    const before = initial();
    // The Inner.Near name shadows the new root name only for the first reader.
    // Both candidate documents compile; a name/string or diagnostics-only test
    // would accept them although the bound point (and its coordinates) changed.
    const capture = baseEdits("Near");
    const unrelated = [
      ...baseEdits("Anchor"),
      editAt(text, text.indexOf("from: Near") + 6, "Near", "Anchor")
    ];
    for (const edits of [capture, unrelated]) {
      const after = next(before, apply(text, edits));
      expect(after.diagnostics).toEqual([]);
      expect(semanticRenameOccurrencesRemainStable(before, after, edits)).toBe(false);
    }
  });

  it("#2991 proves a qualification only for its exact old declaration and authored reference",()=>{
    const before=initial();
    const reader=text.indexOf("from: Base")+6;
    const edits=baseEdits("Near").map(edit=>edit.from===reader?{...edit,newText:"::Near"}:edit);
    const after=next(before,apply(text,edits));
    const root=before.sourceLexicalNamespace!.allDeclarations.find(item=>item.name==="Base")!;
    const inner=before.sourceLexicalNamespace!.allDeclarations.find(item=>item.name==="Near")!;
    const qualification={from:reader,to:reader+4,declarationStatementId:root.statementId};
    expect(after.diagnostics).toEqual([]);
    expect(semanticRenameOccurrencesRemainStable(before,after,edits,[qualification])).toBe(true);
    expect(semanticRenameOccurrencesRemainStable(before,after,edits)).toBe(false);
    expect(semanticRenameOccurrencesRemainStable(before,after,edits,[{...qualification,declarationStatementId:inner.statementId}])).toBe(false);
    expect(semanticRenameOccurrencesRemainStable(before,after,edits,[{...qualification,from:reader+1}])).toBe(false);
    expect(semanticRenameOccurrencesRemainStable(before,after,edits,[qualification,qualification])).toBe(false);
    const captured=baseEdits("Near");
    expect(semanticRenameOccurrencesRemainStable(before,next(before,apply(text,captured)),captured,[qualification])).toBe(false);
  });

  it("rejects missing, overlapping, stale or different-candidate edit receipts", () => {
    const before = initial();
    const edits = baseEdits("Anchor");
    const after = next(before, apply(text, edits));
    expect(semanticRenameOccurrencesRemainStable(before, after, edits.slice(1))).toBe(false);
    expect(semanticRenameOccurrencesRemainStable(before, after, [...edits, edits[0]!])).toBe(false);
    expect(semanticRenameOccurrencesRemainStable(before, after,
      edits.map((edit, index) => index === 0 ? { ...edit, expectedText: "Baze" } : edit))).toBe(false);
    const candidateWithExtraComment = next(before, apply(text, edits) + "\n// unrelated");
    expect(semanticRenameOccurrencesRemainStable(before, candidateWithExtraComment, edits)).toBe(false);
  });
});
