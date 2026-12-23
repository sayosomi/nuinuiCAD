import { describe, expect, it } from "vitest";
import { compileDslDocument } from "@nuinuicad/nui-language";
import { parseDslSnapshot } from "@nuinuicad/nui-language";
import { queryDslReferencePickTarget } from "@nuinuicad/nui-language";
import {
  isCanonicalReferencePickReference,
  referencePickReplacementText,
  referencePickAuthoredText,
  referencePickNumericPropertyDraftFor,
  referencePickReferenceKey,
  referencePickSeedReferences,
  referencePickSourceForReference,
  referencePickTargetMatchesProof,
  referencePickTargetProofFor
} from "./referencePickProtocol";

const REVISION = 71;

const targetAt = (source: string, fragment: string, authored?: true) => {
  const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: REVISION }, authored);
  const compiled = compileDslDocument(source, {
    preparsed: parsed,
    stagedRootScalarReferenceRoles: authored,
    assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `pick-protocol:${index}`]))
  });
  const fragmentStart = source.indexOf(fragment);
  const caret = fragmentStart + Math.min(fragment.length, 1);
  const target = queryDslReferencePickTarget({
    source: { normalizedSource: source, sourceRevision: REVISION },
    position: caret,
    semantic: { sourceRevision: REVISION, sourceText: source, compiled }
  });
  if (!target) throw new Error(`missing target: ${fragment}`);
  return { target, compiled, caret };
};

describe("reference pick VS Code protocol proof", () => {
  it("writes staged geometry selectors from structured selections without changing the lexical path or index", () => {
    const body = { base: "Pattern::Guide", occurrenceIndex: 2 };
    expect(referencePickAuthoredText(body, "length", true)).toBe("Pattern::Guide[2]#length");
    expect(referencePickAuthoredText(body, "startPoint.x", true)).toBe("Pattern::Guide[2]#start#x");
    expect(referencePickAuthoredText(body, "endPoint.y", true)).toBe("Pattern::Guide[2]#end#y");
    expect(referencePickAuthoredText(body, "intermediatePoints[1].x", true)).toBe("Pattern::Guide[2]#intermediatePoints[1]#x");
    expect(referencePickAuthoredText({ ...body, pointKey: "end" }, undefined, true)).toBe("Pattern::Guide[2]#end");
    expect(referencePickAuthoredText({ base: "Sector", pointKey: "center" }, undefined, true)).toBe("Sector#center");
    expect(referencePickAuthoredText(body, undefined, true)).toBe("Pattern::Guide[2]");
  });

  it("recovers a staged numeric draft without mistaking members for geometry or old aliases for selectors", () => {
    const text = [
      "nui 1", "line Edge = segment(start: (0, 0), end: (10, 0))",
      "point Result = coordinate(x: Edge#length, y: 0)"
    ].join("\n");
    const { target } = targetAt(text, "Edge#length", true);
    const proof = referencePickTargetProofFor(text, target)!;
    expect(referencePickNumericPropertyDraftFor({ ...proof, oldText: "::G::Use.Edge#end#x" }, true))
      .toEqual({ reference: { base: "::G::Use::Edge", authoredMember: { receiver: "::G::Use", name: "Edge" } }, property: "endPoint.x" });
    expect(referencePickNumericPropertyDraftFor({ ...proof, oldText: "C[2]#intermediatePoints[1]#x" }, true))
      .toEqual({ reference: { base: "C", occurrenceIndex: "2" }, property: "intermediatePoints[1].x" });
    for (const oldText of ["R.width", "Edge.length", "Edge#endPoint#x", "Edge?#length", "Edge#length + 1"]) {
      expect(referencePickNumericPropertyDraftFor({ ...proof, oldText }, true)).toBeNull();
    }
  });

  it("admits only member proof spelling consistent with the existing canonical path", () => {
    const base = "::G::I::Out";
    expect(isCanonicalReferencePickReference({ base })).toBe(true);
    expect(isCanonicalReferencePickReference({ base, authoredMember: { receiver: "::G::I", name: "Out" } })).toBe(true);
    expect(isCanonicalReferencePickReference({ base, authoredMember: { receiver: "G::I", name: "Out" } })).toBe(false);
    expect(isCanonicalReferencePickReference({ base, authoredMember: { receiver: "::G", name: "I::Out" } })).toBe(false);
    expect(isCanonicalReferencePickReference({ base, authoredMember: { receiver: "::G::I", name: "Other" } })).toBe(false);
  });

  it("keeps a qualified bare Source seed and its short lexical alias syntactically distinct", () => {
    const source = `nui 1
namespace Outer {
  point Anchor = coordinate(x: 0, y: 0)
  point Other = coordinate(x: 10, y: 0)
  namespace Inner {
    line L = segment(start: Outer::Anchor, end: Outer::Other)
    line S = segment(start: Anchor, end: Other)
  }
}
`;
    const { target } = targetAt(source, "Outer::Other");
    const proof = referencePickTargetProofFor(source, target)!;

    expect(proof.oldText).toBe("Outer::Other");
    expect(source.slice(proof.range.from, proof.range.to)).toBe("Outer::Other");
    expect(referencePickSeedReferences(proof)).toEqual([{ base: "Outer::Other" }]);
    expect(referencePickReferenceKey({ base: "Outer::Other" }))
      .not.toBe(referencePickReferenceKey({ base: "Other" }));
  });

  it("captures cross-process-stable target identity and old source text", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "line Base = segment(start: A, end: B)",
      "point P = onLine(from: Base#start, distance: 2)"
    ].join("\n");
    const { target } = targetAt(source, "Base#start", true);
    const proof = referencePickTargetProofFor(source, target);

    expect(proof).not.toBeNull();
    expect(proof?.oldText).toBe("Base#start");
    expect(referencePickTargetMatchesProof(source, target, proof!)).toBe(true);

    const equivalentTargetFromAnotherCompilerSession = {
      ...target,
      sourceAnchor: {
        ...target.sourceAnchor,
        sourceRevision: target.sourceAnchor.sourceRevision + 1000,
        statementId: "other-session-statement",
        sourceOrderIndex: target.sourceAnchor.sourceOrderIndex + 1000,
        scopeId: "other-session-scope"
      }
    };
    expect(referencePickTargetMatchesProof(source, equivalentTargetFromAnotherCompilerSession, proof!)).toBe(true);

    expect(referencePickTargetMatchesProof(`${source} `, target, proof!)).toBe(true);
    expect(referencePickTargetMatchesProof(source.replace("Base#start", "Base.start"), target, proof!)).toBe(false);
    expect(referencePickTargetMatchesProof(
      source.slice(0, target.range.from) + "A" + source.slice(target.range.to),
      target,
      proof!
    )).toBe(false);
  });

  it("proves the complete numeric property operand as its editable range", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "line Base = segment(start: A, end: B)",
      "point P = offset(from: A, dx: Base#length, dy: 0)"
    ].join("\n");
    const { target } = targetAt(source, "Base#length", true);
    const proof = referencePickTargetProofFor(source, target)!;

    expect(proof.range).toEqual({ from: target.range.from, to: target.range.to });
    expect(source.slice(proof.range.from, proof.range.to)).toBe("Base#length");
    expect(source.slice(proof.activationRange.from, proof.activationRange.to)).toBe(" dx: Base#length");
    expect(proof.numericProperty).toEqual({ kind: "propertySelectionRequired" });
    expect(referencePickTargetMatchesProof(source, target, proof)).toBe(true);
    expect(referencePickTargetMatchesProof(source.replace("length", "endAngleDeg"), target, proof)).toBe(false);
    expect(referencePickTargetMatchesProof(source, target, {
      ...proof,
      numericProperty: null
    })).toBe(false);

    expect(referencePickNumericPropertyDraftFor(proof, true)).toEqual({
      reference: { base: "Base" },
      property: "length"
    });
    expect(referencePickNumericPropertyDraftFor({ ...proof, oldText: "20" }, true)).toBeNull();
    expect(referencePickNumericPropertyDraftFor({ ...proof, oldText: "scalarValue" }, true)).toBeNull();
  });

  it("preserves an occurrence selector through numeric pick proofs and replacements", () => {
    const source = [
      "nui 1",
      "line Mark = segment(start: (0, 0), end: (10, 0))",
      "point P = offset(from: Mark[0]#start, dx: Mark[1]#length, dy: 0)"
    ].join("\n");
    const { target } = targetAt(source, "Mark[1]#length", true);
    const proof = referencePickTargetProofFor(source, target)!;

    expect(proof.oldText).toBe("Mark[1]#length");
    expect(referencePickNumericPropertyDraftFor(proof, true)).toEqual({
      reference: { base: "Mark", occurrenceIndex: "1" },
      property: "length"
    });
    expect(referencePickSourceForReference({ base: "Mark", occurrenceIndex: 1, pointKey: "start" }))
      .toBe("Mark[1].start");
    expect(referencePickReplacementText("single", [{ base: "Mark", occurrenceIndex: 1, pointKey: "start" }], true))
      .toBe("Mark[1]#start");
  });

  it("parses current list references as draft seed without losing Japanese names", () => {
    const source = [
      "nui 1",
      "line A = segment(start: (0, 0), end: (10, 0))",
      "line B縫い = segment(start: (0, 10), end: (10, 10))",
      "line Seam = offset(sources: [A, B縫い], distance: 1, side: @left, closed: false, suppressTrimWarnings: false)"
    ].join("\n");
    const { target } = targetAt(source, "[A, B縫い]");
    const proof = referencePickTargetProofFor(source, target)!;

    expect(referencePickSeedReferences(proof)).toEqual([
      { base: "A" },
      { base: "B縫い" }
    ]);
    expect(referencePickReplacementText("multiple", referencePickSeedReferences(proof)!))
      .toBe("[A, B縫い]");
  });

  it("formats structured derived-point references without string splitting", () => {
    expect(referencePickReplacementText("single", [{ base: "Front::Seam", pointKey: "start" }], true))
      .toBe("Front::Seam#start");
    expect(referencePickReplacementText("multiple", [{ base: "A" }, { base: "B" }]))
      .toBe("[A, B]");
    expect(referencePickReplacementText("single", [])).toBeNull();
    for (const pointKey of ["startPoint", "intermediate:knot1", "intermediatePoints[1]"]) {
      const ref = { base: "Front::Seam", pointKey };
      expect(isCanonicalReferencePickReference(ref)).toBe(false);
      expect(referencePickReplacementText("single", [ref])).toBeNull();
    }
  });

  it.each([
    ["[]", []],
    ["A", [{ base: "A" }]],
    ["", []],
    [" \t ", []],
    ["[A]", [{ base: "A" }]],
    ["[A,]", [{ base: "A" }]],
    ["[A, ]", [{ base: "A" }]],
    ["[A,", [{ base: "A" }]],
    ["[A,  ", [{ base: "A" }]],
    ["[B, A, ]", [{ base: "B" }, { base: "A" }]],
    ["[A.end, B.start, ]", [{ base: "A", pointKey: "end" }, { base: "B", pointKey: "start" }]],
    ["[Front::裾, Mark[1].shifted, ]", [{ base: "Front::裾" }, { base: "Mark", occurrenceIndex: "1", pointKey: "shifted" }]]
  ])("#1538 retains the complete ordered prefix of %s", (list, expected) => {
    const source = "nui 1\nline A = segment(start: (0, 0), end: (10, 0))\nline Seam = offset(sources: [A], distance: 1, side: @left, closed: false, suppressTrimWarnings: false)";
    const { target } = targetAt(source, "[A]");
    const proof = referencePickTargetProofFor(source, target)!;
    expect(referencePickSeedReferences({ ...proof, oldText: String(list) })).toEqual(expected);
  });

  it.each(['[A, "B, C"]', "[A,, ]", "[A..bad, ]", "[A, B", "[A, @]", "[A, ] junk", "[A B, ]"])(
    "#1538 distinguishes malformed target text from an empty seed: %s", text => {
      const source = "nui 1\nline A = segment(start: (0, 0), end: (10, 0))\nmove [A](from: (0, 0), to: (1, 0))";
      const { target } = targetAt(source, "[A]");
      const proof = referencePickTargetProofFor(source, target)!;
      expect(referencePickSeedReferences({ ...proof, oldText: text })).toBeNull();
    }
  );

  it("keeps ordinary coordinate expressions replaceable without an initial reference", () => {
    const source = "nui 1\nline A = segment(start: (0, 0), end: (10, 0))";
    const { target } = targetAt(source, "(0, 0)");
    expect(referencePickSeedReferences(referencePickTargetProofFor(source, target)!)).toEqual([]);
  });

  it("preserves single-target incomplete-list authoring without truncating multiple valid prefixes", () => {
    const source = "nui 1\nline A = segment(start: (0, 0), end: (10, 0))\nreverse A()";
    const { target } = targetAt(source, "A()");
    const proof = referencePickTargetProofFor(source, target)!;
    expect(referencePickSeedReferences({ ...proof, oldText: "[A, ]" })).toEqual([{ base: "A" }]);
    expect(referencePickSeedReferences({ ...proof, oldText: "[A.end, ]" })).toEqual([{ base: "A", pointKey: "end" }]);
    expect(referencePickSeedReferences({ ...proof, oldText: "[A, B, ]" })).toBeNull();
  });
});
