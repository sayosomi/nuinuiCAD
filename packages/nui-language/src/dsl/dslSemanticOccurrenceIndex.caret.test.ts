import { describe, expect, it } from "vitest";
import { createNuiLanguageSession } from "../nuiLanguageSession";
import {
  dslSemanticOccurrenceAt,
  dslSemanticReferenceOccurrenceAt,
  type DslSemanticOccurrence
} from "./dslSemanticOccurrenceIndex";

describe("#2141 local semantic occurrence selection", () => {
  const source = "nui 1\nconst Example: number = 1";
  const from = source.indexOf("Example");
  const caret = from + 2;
  // Inject overlapping owner ranges directly: the parser need not fabricate
  // these collisions to exercise the production occurrence selectors.
  const inside: DslSemanticOccurrence = {
    kind: "reference", from, to: from + 7,
    identity: { kind: "source", statementId: "inside" }
  };
  const terminal: DslSemanticOccurrence = {
    ...inside, to: caret, identity: { kind: "source", statementId: "other" }
  };
  const tied = { ...terminal, to: inside.to };

  const resolve = (occurrences: readonly DslSemanticOccurrence[]) => {
    const index = { occurrences, declarationsByIdentity: new Map() };
    const snapshot = createNuiLanguageSession(source).runtimeEvaluationSnapshot();
    if (!snapshot) throw new Error("expected compiled fixture");
    return [
      dslSemanticOccurrenceAt(index, caret, source.length),
      dslSemanticReferenceOccurrenceAt(snapshot.compiled, index, caret, source.length)
    ];
  };

  it("prefers an inside hit even when the terminal hit has a shorter range", () => {
    expect(resolve([terminal])).toEqual([terminal, terminal]);
    expect(resolve([terminal, inside])).toEqual([inside, inside]);
    expect(resolve([inside, terminal])).toEqual([inside, inside]);
  });

  it("refuses an equal-priority, equal-length tie between different identities", () => {
    expect(resolve([tied])).toEqual([tied, tied]);
    expect(resolve([inside, tied])).toEqual([null, null]);
    expect(resolve([tied, inside])).toEqual([null, null]);
  });
});
